import prisma from './prisma';
import { isClassTargetMatch } from './cbt-schedule';
import {
  SubjectMatchCandidate,
  findBestSubjectMatch,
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
