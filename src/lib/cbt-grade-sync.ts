import prisma from './prisma';
import {
  extractClassLevel,
  isClassTargetMatch,
  parseClassTargets,
} from './cbt-schedule';
import {
  SubjectMatchCandidate,
  findBestSubjectMatch,
  generateSmartSubjectCode,
  resolveSubjectPrefix,
} from './subject-code';
import { computeGradePredicate, computeSmartReportScore } from './subject-seed';
import {
  MinimalAttemptForSusulan,
  SusulanGradePolicy,
  classifyStudentAttempts,
  normalizeSusulanGradePolicy,
  resolveEffectiveScoreForGrade,
} from './cbt-susulan';

export interface GradeSyncSubjectCandidate extends SubjectMatchCandidate {
  kkm: number;
}

export interface GradeSyncExamMeta {
  id: string;
  title: string;
  subject: string;
  classTarget: string;
  authorName?: string | null;
  susulanGradePolicy?: string | null;
}

export interface AttemptForBatchGradeSync extends MinimalAttemptForSusulan {
  studentClass?: string | null;
}

/**
 * Compute normalized 0-100 exam score from saved answers and exam questions.
 */
export function computeAttemptScoreFromQuestions(
  questions: Array<{ id: string; points: number; correctAnswer: string }>,
  answersObj: Record<string, string>
): { score: number; totalCorrect: number; totalQuestions: number } {
  let totalScore = 0;
  let totalCorrect = 0;
  const totalMaxPoints = questions.reduce((sum, q) => sum + q.points, 0) || 100;

  for (const q of questions) {
    const rawAns = answersObj[q.id];
    if (
      rawAns !== undefined &&
      String(rawAns).trim() === String(q.correctAnswer).trim()
    ) {
      totalScore += q.points;
      totalCorrect += 1;
    }
  }

  return {
    score: Math.round((totalScore / totalMaxPoints) * 100),
    totalCorrect,
    totalQuestions: questions.length,
  };
}

/**
 * Tugas (assignment) dan UTS (midExam) murni input manual guru mapel.
 * Seluruh hasil ujian CBT (Reguler maupun Susulan) selalu diarahkan ke kolom UAS (finalExam, 40%).
 */
function buildUasGradeSlotValues(params: {
  uasScore: number;
  existing?: { assignment: number; midExam: number; finalExam: number } | null;
}) {
  const assignment =
    params.existing && params.existing.assignment > 0 ? params.existing.assignment : 0;
  const midExam =
    params.existing && params.existing.midExam > 0 ? params.existing.midExam : 0;
  const finalExam = Math.round(params.uasScore);

  const finalNumeric = computeSmartReportScore(assignment, midExam, finalExam);
  const finalGrade = computeGradePredicate(finalNumeric);
  return { assignment, midExam, finalExam, finalGrade };
}

function resolveCrossExamMaxUas(params: {
  examTitle: string;
  policy: SusulanGradePolicy;
  regulerScore: number | null;
  susulanScore: number | null;
  effectiveScore: number;
  existing?: { finalExam: number; notes: string | null } | null;
}): {
  finalUasScore: number;
  regulerForNote: number | null;
  susulanForNote: number | null;
  preservePrevNote: boolean;
} {
  let finalUasScore = Math.round(params.effectiveScore);
  let regulerForNote = params.regulerScore;
  let susulanForNote = params.susulanScore;
  let preservePrevNote = false;

  // Jika sudah ada nilai UAS hasil sinkron CBT dari paket ujian berbeda (misal paket reguler vs paket susulan terpisah),
  // pastikan kebijakan MAX selalu mempertahankan nilai tertinggi di kolom UAS (40%).
  const prevNote = (params.existing?.notes || '').trim();
  const prevScore =
    params.existing && params.existing.finalExam > 0 ? Math.round(params.existing.finalExam) : 0;
  const isPrevFromDifferentCbtExam =
    prevNote.startsWith('Sinkronisasi Otomatis CBT:') &&
    !prevNote.startsWith(`Sinkronisasi Otomatis CBT: ${params.examTitle} (`);

  if (
    params.policy === 'MAX' &&
    isPrevFromDifferentCbtExam &&
    prevScore > 0 &&
    regulerForNote === null
  ) {
    if (prevScore > finalUasScore || (prevScore === finalUasScore && /susulan/i.test(prevNote))) {
      finalUasScore = prevScore;
      preservePrevNote = true;
    } else {
      const isSusulanExam =
        susulanForNote !== null || /\bsusulan\b/i.test(params.examTitle);
      finalUasScore = Math.max(prevScore, finalUasScore);
      if (isSusulanExam) {
        regulerForNote = prevScore;
        susulanForNote = susulanForNote ?? Math.round(params.effectiveScore);
      }
    }
  }

  return { finalUasScore, regulerForNote, susulanForNote, preservePrevNote };
}

function buildSusulanSyncNote(params: {
  examTitle: string;
  regulerScore: number | null;
  susulanScore: number | null;
  effectiveScore: number;
  policy: SusulanGradePolicy;
}): string {
  if (params.regulerScore !== null && params.susulanScore !== null) {
    return `Sinkronisasi Otomatis CBT: ${params.examTitle} (Terjadwal: ${Math.round(
      params.regulerScore
    )} | Susulan: ${Math.round(params.susulanScore)} → Final (${params.policy}): ${
      params.effectiveScore
    })`;
  }
  if (params.susulanScore !== null) {
    return `Sinkronisasi Otomatis CBT: ${params.examTitle} (Susulan Murni: ${params.effectiveScore})`;
  }
  return `Sinkronisasi Otomatis CBT: ${params.examTitle} (Skor: ${params.effectiveScore})`;
}

async function findExistingStudentGrade(params: {
  subjectId: string;
  studentId?: string | null;
  studentName: string;
  studentNis?: string | null;
}) {
  const cleanName = (params.studentName || '').trim();
  const cleanNis = (params.studentNis || '').trim();
  return prisma.studentGrade.findFirst({
    where: {
      subjectId: params.subjectId,
      OR: [
        ...(params.studentId ? [{ studentId: params.studentId }] : []),
        ...(cleanName
          ? [{ studentName: { equals: cleanName, mode: 'insensitive' as const } }]
          : []),
        ...(cleanNis ? [{ studentNis: cleanNis }] : []),
      ],
    },
  });
}

/**
 * Sync a single student's submitted CBT attempt(s) into `StudentGrade`,
 * honoring class-aware subject matching and dual-session susulan policy.
 */
export async function syncSingleStudentExamToGrade(params: {
  exam: GradeSyncExamMeta;
  studentName: string;
  studentNis?: string | null;
  studentClass?: string | null;
  updatedByLabel?: string;
}): Promise<boolean> {
  const syncedCount = await syncSingleStudentExamInternal(params);
  return syncedCount;
}

async function syncSingleStudentExamInternal(params: {
  exam: GradeSyncExamMeta;
  studentName: string;
  studentNis?: string | null;
  studentClass?: string | null;
  updatedByLabel?: string;
}): Promise<boolean> {
  const cleanName = (params.studentName || '').trim();
  if (!cleanName) return false;

  const cleanNis = (params.studentNis || '').trim();
  const matchedUser = await prisma.user.findFirst({
    where: {
      role: 'Siswa',
      OR: [
        { name: { equals: cleanName, mode: 'insensitive' } },
        ...(cleanNis ? [{ nisn: cleanNis }, { username: cleanNis }] : []),
      ],
    },
    select: { id: true, name: true, studentClass: true, nisn: true, username: true },
  });

  const resolvedStudentClass =
    matchedUser?.studentClass || params.studentClass || params.exam.classTarget || '';

  const allSubjects = await prisma.subject.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, code: true, name: true, classTarget: true, status: true, kkm: true },
  });

  const matchedSubject = findBestSubjectMatch(
    allSubjects,
    params.exam.subject,
    resolvedStudentClass
  );
  if (!matchedSubject) return false;

  const siblingAttempts = await prisma.examAttempt.findMany({
    where: {
      examId: params.exam.id,
      status: 'SUBMITTED',
      OR: [
        { studentName: { equals: cleanName, mode: 'insensitive' } },
        ...(cleanNis ? [{ studentNis: cleanNis }] : []),
      ],
    },
    select: {
      id: true,
      studentName: true,
      studentNis: true,
      status: true,
      score: true,
      sessionType: true,
      attemptRound: true,
      startedAt: true,
    },
    orderBy: { startedAt: 'desc' },
  });

  if (siblingAttempts.length === 0) return false;

  const policy = normalizeSusulanGradePolicy(params.exam.susulanGradePolicy);
  const { regulerAttempt, susulanAttempt } = classifyStudentAttempts(siblingAttempts);
  const effectiveScore = resolveEffectiveScoreForGrade({
    regulerScore: regulerAttempt?.score ?? null,
    susulanScore: susulanAttempt?.score ?? null,
    policy,
    kkm: matchedSubject.kkm || 75,
  });

  const existingGrade = await findExistingStudentGrade({
    subjectId: matchedSubject.id,
    studentId: matchedUser?.id,
    studentName: cleanName,
    studentNis: cleanNis || matchedUser?.nisn || matchedUser?.username,
  });

  const resolved = resolveCrossExamMaxUas({
    examTitle: params.exam.title,
    policy,
    regulerScore: regulerAttempt?.score ?? null,
    susulanScore: susulanAttempt?.score ?? null,
    effectiveScore,
    existing: existingGrade,
  });

  if (isGradeLockedByTeacherEdit(existingGrade, resolved.finalUasScore)) {
    return false;
  }

  const slots = buildUasGradeSlotValues({
    uasScore: resolved.finalUasScore,
    existing: existingGrade,
  });

  const notes =
    resolved.preservePrevNote && existingGrade?.notes
      ? existingGrade.notes
      : buildSusulanSyncNote({
          examTitle: params.exam.title,
          regulerScore: resolved.regulerForNote,
          susulanScore: resolved.susulanForNote,
          effectiveScore: resolved.finalUasScore,
          policy,
        });

  const updater = params.updatedByLabel || 'Sistem CBT Otomatis';
  const resolvedNis =
    cleanNis || matchedUser?.nisn || matchedUser?.username || existingGrade?.studentNis || undefined;

  if (existingGrade) {
    await prisma.studentGrade.update({
      where: { id: existingGrade.id },
      data: {
        studentId: existingGrade.studentId || matchedUser?.id || null,
        studentClass: resolvedStudentClass || existingGrade.studentClass,
        studentNis: resolvedNis,
        assignment: slots.assignment,
        midExam: slots.midExam,
        finalExam: slots.finalExam,
        finalGrade: slots.finalGrade,
        notes,
        updatedBy: updater,
        updatedAt: new Date(),
      },
    });
  } else {
    await prisma.studentGrade.create({
      data: {
        subjectId: matchedSubject.id,
        studentId: matchedUser?.id || null,
        studentName: matchedUser?.name || cleanName,
        studentNis: resolvedNis,
        studentClass: resolvedStudentClass || 'XI TJKT 1',
        assignment: slots.assignment,
        midExam: slots.midExam,
        finalExam: slots.finalExam,
        finalGrade: slots.finalGrade,
        notes,
        updatedBy: updater,
      },
    });
  }

  return true;
}

/**
 * Sync all submitted attempts for an exam (optionally scoped to one class),
 * grouping Reguler & Susulan attempts per student before updating `StudentGrade`.
 */
export async function syncExamAttemptsBatchToGrades(params: {
  exam: GradeSyncExamMeta;
  attempts: AttemptForBatchGradeSync[];
  allActiveSubjects: GradeSyncSubjectCandidate[];
  fallbackSubject?: GradeSyncSubjectCandidate | null;
  customSubjectId?: string;
  policyOverride?: SusulanGradePolicy;
  filterClassName?: string;
  updatedByLabel?: string;
}): Promise<number> {
  const activePolicy = params.policyOverride
    ? normalizeSusulanGradePolicy(params.policyOverride)
    : normalizeSusulanGradePolicy(params.exam.susulanGradePolicy);

  const attemptsByStudent = new Map<string, AttemptForBatchGradeSync[]>();
  for (const att of params.attempts) {
    if (att.status !== 'SUBMITTED') continue;
    const key = (att.studentNis || att.studentName || att.id).trim().toLowerCase();
    const group = attemptsByStudent.get(key) || [];
    group.push(att);
    attemptsByStudent.set(key, group);
  }

  let syncedCount = 0;
  const filterUpper = (params.filterClassName || '').trim().toUpperCase();
  const updater =
    params.updatedByLabel || `CBT Sync (${params.exam.authorName || 'Sistem'})`;

  for (const studentAttempts of attemptsByStudent.values()) {
    const { regulerAttempt, susulanAttempt, latestAttempt } =
      classifyStudentAttempts(studentAttempts);
    const representative = latestAttempt || studentAttempts[0];
    if (!representative) continue;

    const studentClass =
      representative.studentClass ||
      params.filterClassName ||
      params.exam.classTarget ||
      'Semua Kelas';

    if (
      filterUpper &&
      representative.studentClass &&
      representative.studentClass.trim().toUpperCase() !== filterUpper &&
      !isClassTargetMatch(params.filterClassName || '', representative.studentClass)
    ) {
      continue;
    }

    const targetSubject = params.customSubjectId
      ? params.fallbackSubject || null
      : findBestSubjectMatch(params.allActiveSubjects, params.exam.subject, studentClass) ||
        params.fallbackSubject ||
        null;
    if (!targetSubject) continue;

    const effectiveScore = resolveEffectiveScoreForGrade({
      regulerScore: regulerAttempt?.score ?? null,
      susulanScore: susulanAttempt?.score ?? null,
      policy: activePolicy,
      kkm: targetSubject.kkm || 75,
    });

    const existingGrade = await findExistingStudentGrade({
      subjectId: targetSubject.id,
      studentName: representative.studentName,
      studentNis: representative.studentNis,
    });

    const resolved = resolveCrossExamMaxUas({
      examTitle: params.exam.title,
      policy: activePolicy,
      regulerScore: regulerAttempt?.score ?? null,
      susulanScore: susulanAttempt?.score ?? null,
      effectiveScore,
      existing: existingGrade,
    });

    // Lindungi nilai UAS yang sudah disesuaikan manual oleh guru mapel agar tidak tertimpa balik ke skor CBT
    if (isGradeLockedByTeacherEdit(existingGrade, resolved.finalUasScore)) {
      continue;
    }

    const slots = buildUasGradeSlotValues({
      uasScore: resolved.finalUasScore,
      existing: existingGrade,
    });

    const notes =
      resolved.preservePrevNote && existingGrade?.notes
        ? existingGrade.notes
        : buildSusulanSyncNote({
            examTitle: params.exam.title,
            regulerScore: resolved.regulerForNote,
            susulanScore: resolved.susulanForNote,
            effectiveScore: resolved.finalUasScore,
            policy: activePolicy,
          });

    if (existingGrade) {
      await prisma.studentGrade.update({
        where: { id: existingGrade.id },
        data: {
          assignment: slots.assignment,
          midExam: slots.midExam,
          finalExam: slots.finalExam,
          finalGrade: slots.finalGrade,
          notes,
          studentClass,
          studentNis: representative.studentNis || existingGrade.studentNis,
          updatedBy: updater,
          updatedAt: new Date(),
        },
      });
    } else {
      await prisma.studentGrade.create({
        data: {
          subjectId: targetSubject.id,
          studentName: representative.studentName,
          studentNis: representative.studentNis,
          studentClass,
          assignment: slots.assignment,
          midExam: slots.midExam,
          finalExam: slots.finalExam,
          finalGrade: slots.finalGrade,
          notes,
          updatedBy: updater,
        },
      });
    }

    syncedCount++;
  }

  return syncedCount;
}

export const MANUAL_GRADE_NOTE_PREFIX = 'Penyesuaian Manual Guru';
const SYSTEM_GRADE_UPDATER_RE =
  /^(Sistem CBT|Sinkron CBT|E-Raport Sync|Auto-Repair|Auto-Sync|CBT Sync|Guru Pengampu)/i;

export function extractCbtSyncedScoreFromNotes(notes?: string | null): number | null {
  const raw = (notes || '').trim();
  if (!raw.startsWith('Sinkronisasi Otomatis CBT:') && !raw.startsWith(MANUAL_GRADE_NOTE_PREFIX)) {
    return null;
  }
  const manualMatch = raw.match(/Skor CBT awal:\s*(\d+)/i);
  if (manualMatch) return Number(manualMatch[1]);
  const dualMatch = raw.match(/Final\s*\([A-Z_]+\):\s*(\d+)/i);
  if (dualMatch) return Number(dualMatch[1]);
  const pureMatch = raw.match(/Susulan Murni:\s*(\d+)/i);
  if (pureMatch) return Number(pureMatch[1]);
  const singleMatch = raw.match(/Skor:\s*(\d+)/i);
  if (singleMatch) return Number(singleMatch[1]);
  return null;
}

/**
 * Mengubah catatan otomatis CBT atau catatan kosong menjadi penanda manual saat guru/admin
 * menyimpan nilai UAS > 0 secara langsung, sehingga tidak tertimpa balik oleh sinkronisasi CBT.
 */
export function normalizeNotesOnManualTeacherSave(
  rawNotes: string | null | undefined,
  savedFinalExam: number
): string {
  const trimmed = (rawNotes || '').trim();
  if (trimmed.startsWith(MANUAL_GRADE_NOTE_PREFIX)) return trimmed;
  if (trimmed.startsWith('Sinkronisasi Otomatis CBT:')) {
    const synced = extractCbtSyncedScoreFromNotes(trimmed);
    if (synced !== null && Math.round(savedFinalExam) !== synced) {
      return `${MANUAL_GRADE_NOTE_PREFIX} (Skor CBT awal: ${synced})`;
    }
    return trimmed;
  }
  if (
    Math.round(savedFinalExam) > 0 &&
    (!trimmed || trimmed.startsWith('Menunggu penilaian guru pengampu'))
  ) {
    return `${MANUAL_GRADE_NOTE_PREFIX} (UAS: ${Math.round(savedFinalExam)})`;
  }
  return trimmed;
}

/**
 * Menentukan apakah nilai UAS pada baris nilai sudah disesuaikan secara manual oleh guru/admin
 * sehingga sinkronisasi CBT otomatis / E-Raport Sync tidak boleh menimpanya.
 */
export function isGradeLockedByTeacherEdit(
  existing?: {
    finalExam: number;
    notes: string | null;
    updatedBy?: string | null;
  } | null,
  incomingCbtScore?: number
): boolean {
  if (!existing || existing.finalExam <= 0) return false;
  const note = (existing.notes || '').trim();
  if (note.startsWith(MANUAL_GRADE_NOTE_PREFIX)) return true;

  const syncedNoteScore = extractCbtSyncedScoreFromNotes(note);
  if (note.startsWith('Sinkronisasi Otomatis CBT:')) {
    if (syncedNoteScore !== null && Math.round(existing.finalExam) !== syncedNoteScore) {
      return true;
    }
    return false;
  }

  if (note.length > 0 && !note.startsWith('Menunggu penilaian guru pengampu')) {
    return true;
  }

  const updater = (existing.updatedBy || '').trim();
  const isTeacherOrAdminUpdater = Boolean(updater) && !SYSTEM_GRADE_UPDATER_RE.test(updater);
  if (isTeacherOrAdminUpdater) {
    return true;
  }

  if (Math.round(existing.finalExam) !== 85) {
    return true;
  }
  if (
    incomingCbtScore !== undefined &&
    Math.round(existing.finalExam) > Math.round(incomingCbtScore)
  ) {
    return true;
  }
  return false;
}

export interface GradeRowForCbtRepair {
  id: string;
  assignment: number;
  midExam: number;
  finalExam: number;
  finalGrade: string;
  notes: string | null;
}

/**
 * Hanya memperbaiki baris lama yang kolom UAS-nya benar-benar masih 0 sementara skor CBT tersasar di Tugas/UTS.
 * Tidak pernah mengubah Tugas/UTS maupun menurunkan UAS yang sudah terisi (> 0) oleh guru mapel.
 */
export async function repairMisplacedCbtGradesInPlace<T extends GradeRowForCbtRepair>(
  rows: T[],
  updatedByLabel = 'Auto-Repair CBT → UAS'
): Promise<{ rows: T[]; repairedCount: number }> {
  const updates: Array<{
    id: string;
    assignment: number;
    midExam: number;
    finalExam: number;
    finalGrade: string;
  }> = [];
  const updateMap = new Map<string, (typeof updates)[number]>();

  for (const row of rows) {
    const note = (row.notes || '').trim();
    if (!note.startsWith('Sinkronisasi Otomatis CBT:')) continue;
    // Jangan pernah menyentuh baris yang kolom UAS-nya sudah terisi (> 0)
    if (Math.round(row.finalExam) > 0) continue;

    const syncedCbtScore = extractCbtSyncedScoreFromNotes(note);
    if (syncedCbtScore === null || syncedCbtScore <= 0) continue;

    const misplacedInAssignment = Math.round(row.assignment) === syncedCbtScore;
    const misplacedInMidExam = !misplacedInAssignment && Math.round(row.midExam) === syncedCbtScore;

    if (!misplacedInAssignment && !misplacedInMidExam) continue;

    const nextAssignment = misplacedInAssignment ? 0 : row.assignment;
    const nextMidExam = misplacedInMidExam ? 0 : row.midExam;
    const nextFinalExam = syncedCbtScore;
    const nextNumeric = computeSmartReportScore(nextAssignment, nextMidExam, nextFinalExam);

    const patch = {
      id: row.id,
      assignment: nextAssignment,
      midExam: nextMidExam,
      finalExam: nextFinalExam,
      finalGrade: computeGradePredicate(nextNumeric),
    };
    updates.push(patch);
    updateMap.set(row.id, patch);
  }

  if (updates.length === 0) {
    return { rows, repairedCount: 0 };
  }

  const CHUNK_SIZE = 15;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map((u) =>
        prisma.studentGrade.update({
          where: { id: u.id },
          data: {
            assignment: u.assignment,
            midExam: u.midExam,
            finalExam: u.finalExam,
            finalGrade: u.finalGrade,
            updatedBy: updatedByLabel,
          },
        })
      )
    );
  }

  const patchedRows = rows.map((row) => {
    const patch = updateMap.get(row.id);
    return patch ? { ...row, ...patch } : row;
  });

  return { rows: patchedRows, repairedCount: updates.length };
}

export function mergeClassTargetStrings(existingTarget: string, classesToAdd: string[]): string {
  const existingParts = parseClassTargets(existingTarget).filter(
    (c) => !/^(semua kelas|semua siswa|all|seluruh kelas)$/i.test(c)
  );
  const seen = new Set(existingParts.map((c) => c.toUpperCase().replace(/\s+/g, '')));
  const merged = [...existingParts];

  for (const cls of classesToAdd) {
    const trimmed = cls.trim();
    if (!trimmed || /^semua/i.test(trimmed)) continue;
    const key = trimmed.toUpperCase().replace(/\s+/g, '');
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(trimmed);
    }
  }

  return merged.length > 0 ? merged.join(', ') : existingTarget;
}

/**
 * Ensures multi-class CBT exam targets (e.g. "X MPLB 1, X DKV 1") are reflected in the
 * teacher's Subject `classTarget` so classes in combined exam packages never disappear
 * from Penilaian Siswa or E-Raport.
 */
export async function ensureSubjectsCoverExamClasses(params: {
  examSubject: string;
  classTarget: string;
  authorName?: string | null;
}): Promise<{ updatedSubjectId?: string; createdSubjectId?: string }> {
  const cleanSubject = (params.examSubject || '').trim();
  const cleanTarget = (params.classTarget || '').trim();
  if (!cleanSubject || !cleanTarget || /^semua/i.test(cleanTarget)) {
    return {};
  }

  const concreteClasses = parseClassTargets(cleanTarget).filter(
    (c) => c && !/^semua/i.test(c)
  );
  if (concreteClasses.length === 0) {
    return {};
  }

  const cleanAuthor = (params.authorName || '').trim();
  const [activeSubjects, authorUser] = await Promise.all([
    prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      select: {
        id: true,
        code: true,
        name: true,
        classTarget: true,
        teacherId: true,
        teacherName: true,
        status: true,
      },
    }),
    cleanAuthor
      ? prisma.user.findFirst({
          where: {
            role: 'Guru',
            status: 'Aktif',
            OR: [
              { name: { equals: cleanAuthor, mode: 'insensitive' } },
              { name: { contains: cleanAuthor, mode: 'insensitive' } },
            ],
          },
          select: { id: true, name: true },
        })
      : Promise.resolve(null),
  ]);

  const queryPrefix = resolveSubjectPrefix(cleanSubject);
  const isSubjectOwnedByAuthor = (s: (typeof activeSubjects)[number]) => {
    if (!authorUser && !cleanAuthor) return true;
    if (authorUser && s.teacherId === authorUser.id) return true;
    if (s.teacherName && cleanAuthor) {
      const a = s.teacherName.trim().toLowerCase();
      const b = cleanAuthor.toLowerCase();
      return a === b || a.includes(b) || b.includes(a);
    }
    return false;
  };

  // Find which classes from the exam are NOT covered by any matching active Subject
  const uncoveredClasses = concreteClasses.filter(
    (cls) => !findBestSubjectMatch(activeSubjects, cleanSubject, cls)
  );
  if (uncoveredClasses.length === 0) {
    return {};
  }

  const authorSubjects = activeSubjects.filter(isSubjectOwnedByAuthor);
  const matchingAuthorSubjects = authorSubjects.filter((s) => {
    const samePrefix = resolveSubjectPrefix(s.name) === queryPrefix;
    const normSub = s.name.trim().toLowerCase();
    const normQuery = cleanSubject.toLowerCase();
    return samePrefix || normSub.includes(normQuery) || normQuery.includes(normSub);
  });

  if (matchingAuthorSubjects.length > 0) {
    // Group uncovered classes onto an existing same-level subject (preferably one already partially matching exam classes)
    const examLevels = new Set(uncoveredClasses.map((c) => extractClassLevel(c)).filter(Boolean));
    const candidate =
      matchingAuthorSubjects.find((s) =>
        concreteClasses.some((cls) => isClassTargetMatch(s.classTarget, cls))
      ) ||
      matchingAuthorSubjects.find((s) => {
        const sLevel = extractClassLevel(s.classTarget);
        return sLevel && examLevels.has(sLevel);
      });

    if (candidate) {
      const mergedTarget = mergeClassTargetStrings(candidate.classTarget, uncoveredClasses);
      if (mergedTarget !== candidate.classTarget) {
        await prisma.subject.update({
          where: { id: candidate.id },
          data: { classTarget: mergedTarget },
        });
        return { updatedSubjectId: candidate.id };
      }
    }
  }

  // Only auto-create a missing Subject when the exam author resolves to an actual Guru account
  if (authorUser) {
    const newCode = generateSmartSubjectCode(
      cleanSubject,
      uncoveredClasses.join(', '),
      activeSubjects.map((s) => s.code)
    );
    const created = await prisma.subject.create({
      data: {
        code: newCode,
        name: cleanSubject,
        category: 'Muatan Kejuruan',
        classTarget: uncoveredClasses.join(', '),
        teacherId: authorUser.id,
        teacherName: authorUser.name,
        kkm: 75,
        credits: 2,
      },
      select: { id: true },
    });
    return { createdSubjectId: created.id };
  }

  return {};
}
