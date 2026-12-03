'use server';

import prisma from '@/lib/prisma';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { computeSmartReportScore, computeGradePredicate } from '@/lib/subject-seed';
import { isClassTargetMatch } from '@/lib/cbt-schedule';
import { syncExamAttemptsBatchToGrades } from '@/lib/cbt-grade-sync';
import { findBestSubjectMatch } from '@/lib/subject-code';
import {
  EMPTY_COMPETENCY_CONFIG,
  SubjectCompetencyConfig,
  getCompetencySettingKey,
  parseCompetencyConfig,
} from '@/lib/competency';

async function resolveFastGradesForSubject(
  activeSubject: { id: string; classTarget: string },
  teacherName: string
) {
  const compKey = getCompetencySettingKey(activeSubject.id);
  const [allStudents, existingSubjectGrades, competencyRow] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'Siswa', status: 'Aktif' },
      select: { id: true, name: true, nisn: true, username: true, studentClass: true },
      orderBy: { name: 'asc' },
    }),
    prisma.studentGrade.findMany({
      where: { subjectId: activeSubject.id },
      orderBy: { studentName: 'asc' },
    }),
    prisma.setting.findUnique({ where: { key: compKey } }),
  ]);

  const studentByName = new Map(
    allStudents.map((st) => [st.name.trim().toLowerCase(), st])
  );
  const existingByName = new Map(
    existingSubjectGrades.map((g) => [g.studentName.trim().toLowerCase(), g])
  );

  // Filter siswa yang berada di kelas target mapel ini tanpa N+1 query
  const targetStudents = allStudents.filter((st) => {
    const sClass =
      st.studentClass ||
      existingByName.get(st.name.trim().toLowerCase())?.studentClass ||
      '';
    if (!sClass) return true;
    return isClassTargetMatch(activeSubject.classTarget, sClass);
  });

  const missingRowsToCreate = targetStudents
    .filter((st) => !existingByName.has(st.name.trim().toLowerCase()))
    .map((st) => ({
      subjectId: activeSubject.id,
      studentId: st.id,
      studentName: st.name,
      studentNis: st.nisn || st.username,
      studentClass: st.studentClass || activeSubject.classTarget,
      assignment: 0,
      midExam: 0,
      finalExam: 0,
      finalGrade: '-',
      notes: '',
      updatedBy: teacherName,
    }));

  let allGrades = existingSubjectGrades;
  if (missingRowsToCreate.length > 0) {
    await prisma.studentGrade.createMany({
      data: missingRowsToCreate,
      skipDuplicates: true,
    });
    allGrades = await prisma.studentGrade.findMany({
      where: { subjectId: activeSubject.id },
      orderBy: { studentName: 'asc' },
    });
  }

  // Ambil data nilai HANYA untuk siswa aktif ber-role Siswa di kelas terkait
  const validStudentNames = new Set(studentByName.keys());
  const validStudentNisSet = new Set(
    allStudents
      .flatMap((st) => [st.nisn, st.username])
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase())
  );

  const grades = allGrades.filter((g) => {
    const matchedStudent = studentByName.get(g.studentName.trim().toLowerCase());
    const effectiveClass = matchedStudent?.studentClass || g.studentClass;
    const matchesClass = isClassTargetMatch(activeSubject.classTarget, effectiveClass);
    if (!matchesClass) return false;
    const isRealStudentRow =
      validStudentNames.has(g.studentName.trim().toLowerCase()) ||
      (g.studentNis && validStudentNisSet.has(g.studentNis.trim().toLowerCase()));
    return Boolean(isRealStudentRow);
  });

  return {
    grades,
    competencyConfig: parseCompetencyConfig(competencyRow?.value),
  };
}

export async function getTeacherGradingData(selectedSubjectId?: string) {
  const cookieStore = await cookies();
  const authName = cookieStore.get('auth_name')?.value;
  const authUser = cookieStore.get('auth_user')?.value;
  const authRole = cookieStore.get('auth_token')?.value;

  const isSuperAdmin = authRole === 'Super Admin';

  let dbUser = null;
  if (authUser || authName) {
    dbUser = await prisma.user.findFirst({
      where: {
        OR: [
          ...(authUser ? [{ username: authUser }] : []),
          ...(authName ? [{ name: authName }] : []),
        ],
      },
      select: { id: true, name: true, role: true },
    });
  }

  const userId = dbUser?.id;
  const teacherName = dbUser?.name || authName || 'Guru Pengampu';

  // 1. Ambil HANYA mata pelajaran yang di-plotting ke guru ini (Kecuali SuperAdmin)
  let teacherSubjects: Awaited<ReturnType<typeof prisma.subject.findMany>> = [];

  if (isSuperAdmin) {
    teacherSubjects = await prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      orderBy: [{ classTarget: 'asc' }, { name: 'asc' }],
    });
  } else {
    teacherSubjects = await prisma.subject.findMany({
      where: {
        status: 'ACTIVE',
        OR: [
          ...(userId ? [{ teacherId: userId }] : []),
          ...(teacherName ? [{ teacherName: { equals: teacherName, mode: 'insensitive' as const } }] : []),
          ...(teacherName ? [{ teacherName: { contains: teacherName, mode: 'insensitive' as const } }] : []),
        ],
      },
      orderBy: [{ classTarget: 'asc' }, { name: 'asc' }],
    });
  }

  if (teacherSubjects.length === 0) {
    return {
      subjects: [],
      activeSubject: null,
      grades: [],
      competencyConfig: EMPTY_COMPETENCY_CONFIG,
      teacherName,
      isSuperAdmin,
    };
  }

  // 2. Tentukan subject aktif
  let activeSubject = teacherSubjects[0];
  if (selectedSubjectId) {
    const found = teacherSubjects.find((s) => s.id === selectedSubjectId);
    if (found) {
      activeSubject = found;
    }
  }

  // 3. Ambil & sinkronkan nilai dengan query paralel cepat (tanpa loop N+1)
  const { grades, competencyConfig } = await resolveFastGradesForSubject(activeSubject, teacherName);

  return {
    subjects: teacherSubjects,
    activeSubject,
    grades,
    competencyConfig,
    teacherName,
    isSuperAdmin,
  };
}

/**
 * Fast Server Action khusus perpindahan mata pelajaran di Penilaian Siswa:
 * langsung mengambil nilai mapel target tanpa reload full halaman SSR.
 */
export async function getSubjectGradesFast(subjectId: string) {
  try {
    const cookieStore = await cookies();
    const authName = cookieStore.get('auth_name')?.value;
    const authUser = cookieStore.get('auth_user')?.value;
    const authRole = cookieStore.get('auth_token')?.value;
    if (!authRole) {
      return { error: 'Sesi login tidak valid.' };
    }

    const isSuperAdmin = authRole === 'Super Admin';
    const [subject, dbUser] = await Promise.all([
      prisma.subject.findUnique({ where: { id: subjectId } }),
      authUser || authName
        ? prisma.user.findFirst({
            where: {
              OR: [
                ...(authUser ? [{ username: authUser }] : []),
                ...(authName ? [{ name: authName }] : []),
              ],
            },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ]);

    if (!subject || subject.status !== 'ACTIVE') {
      return { error: 'Mata pelajaran tidak ditemukan.' };
    }

    const teacherName = dbUser?.name || authName || 'Guru Pengampu';
    if (!isSuperAdmin) {
      const isAuthorized =
        (dbUser?.id && subject.teacherId === dbUser.id) ||
        Boolean(
          teacherName &&
            subject.teacherName &&
            subject.teacherName.toLowerCase().includes(teacherName.toLowerCase())
        );
      if (!isAuthorized) {
        return { error: 'Anda tidak memiliki akses ke mata pelajaran ini.' };
      }
    }

    const { grades, competencyConfig } = await resolveFastGradesForSubject(subject, teacherName);
    return {
      success: true,
      subjectId: subject.id,
      grades,
      competencyConfig,
    };
  } catch (error) {
    console.error('Error in getSubjectGradesFast:', error);
    return { error: 'Gagal memuat daftar nilai mata pelajaran.' };
  }
}

function sanitizeCompetencyConfig(input: SubjectCompetencyConfig): SubjectCompetencyConfig {
  const tpList = (input?.tpList || [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 6);

  const overrides: SubjectCompetencyConfig['overrides'] = {};
  if (input?.overrides && typeof input.overrides === 'object') {
    for (const [k, v] of Object.entries(input.overrides)) {
      if (!k) continue;
      const mode = v?.mode === 'manual' ? 'manual' : 'auto';
      const manualText = String(v?.manualText || '').trim();
      if (mode === 'manual' || manualText.length > 0) {
        overrides[k] = { mode, manualText };
      }
    }
  }

  return { tpList, overrides };
}

export async function saveSubjectCompetencyConfigAction(
  subjectId: string,
  config: SubjectCompetencyConfig
) {
  try {
    const cookieStore = await cookies();
    const authRole = cookieStore.get('auth_token')?.value;
    if (!authRole) {
      return { error: 'Sesi login tidak valid.' };
    }

    const cleanConfig = sanitizeCompetencyConfig(config);
    const key = getCompetencySettingKey(subjectId);

    await prisma.setting.upsert({
      where: { key },
      update: { value: JSON.stringify(cleanConfig) },
      create: {
        key,
        value: JSON.stringify(cleanConfig),
        description: `Konfigurasi Tujuan Pembelajaran & Capaian Kompetensi untuk Subject ${subjectId}`,
      },
    });

    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');

    return { success: true, competencyConfig: cleanConfig };
  } catch (error) {
    console.error('Error saving subject competency config:', error);
    return { error: 'Gagal menyimpan pengaturan Capaian Kompetensi.' };
  }
}

const LEGACY_DUMMY_NOTE_SET = new Set([
  '',
  'kemajuan belajar sangat baik, aktif dalam praktikum dan diskusi kelas.',
  'kemajuan belajar sangat baik.',
  'menunggu penilaian guru pengampu.',
  'mata pelajaran baru ditambahkan.',
  'mata pelajaran ditambahkan secara kolektif oleh super admin.',
]);

function clampScore(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, num));
}

function isLegacyDummyGradeRow(row: {
  assignment: number;
  midExam: number;
  finalExam: number;
  finalGrade: string;
  notes: string | null;
}): boolean {
  if (
    row.assignment !== 85 ||
    row.midExam !== 80 ||
    row.finalExam !== 85 ||
    row.finalGrade !== 'A'
  ) {
    return false;
  }
  const normalizedNote = (row.notes || '').trim().toLowerCase();
  if (
    normalizedNote.includes('cbt') ||
    normalizedNote.includes('susulan') ||
    normalizedNote.includes('terjadwal:')
  ) {
    return false;
  }
  return LEGACY_DUMMY_NOTE_SET.has(normalizedNote);
}

async function verifySubjectGradingAuth(subjectId: string) {
  const cookieStore = await cookies();
  const authRole = cookieStore.get('auth_token')?.value;
  const authUser = cookieStore.get('auth_user')?.value;
  const authName = cookieStore.get('auth_name')?.value;
  if (!authRole) {
    return { ok: false as const, error: 'Sesi login tidak valid.' };
  }

  const adminRoles = new Set(['Super Admin', 'Admin Utama', 'ADMIN', 'Admin']);
  const isAdmin = adminRoles.has(authRole);

  const [subject, dbUser] = await Promise.all([
    prisma.subject.findUnique({ where: { id: subjectId } }),
    authUser || authName
      ? prisma.user.findFirst({
          where: {
            OR: [
              ...(authUser ? [{ username: authUser }] : []),
              ...(authName ? [{ name: authName }] : []),
            ],
          },
          select: { id: true, name: true },
        })
      : Promise.resolve(null),
  ]);

  if (!subject || subject.status !== 'ACTIVE') {
    return { ok: false as const, error: 'Mata pelajaran tidak ditemukan.' };
  }

  const updaterName = dbUser?.name || authName || 'Guru Pengampu';
  if (!isAdmin) {
    const isAuthorized =
      (dbUser?.id && subject.teacherId === dbUser.id) ||
      Boolean(
        updaterName &&
          subject.teacherName &&
          subject.teacherName.toLowerCase().includes(updaterName.toLowerCase())
      );
    if (!isAuthorized) {
      return { ok: false as const, error: 'Anda tidak memiliki akses ke mata pelajaran ini.' };
    }
  }

  return { ok: true as const, updaterName, subject };
}

function revalidateGradePaths() {
  revalidatePath('/portal/guru/nilai');
  revalidatePath('/portal/guru/eraport');
  revalidatePath('/portal/siswa');
  revalidatePath('/admin/mapel');
}

export async function updateSingleGrade(
  gradeId: string,
  data: {
    assignment: number;
    midExam: number;
    finalExam: number;
    notes?: string;
    competencyOverride?: {
      subjectId: string;
      studentKey: string;
      altStudentKey?: string;
      mode: 'auto' | 'manual';
      manualText: string;
    };
  }
) {
  const cookieStore = await cookies();
  const updaterName = cookieStore.get('auth_name')?.value || 'Guru Pengampu';

  try {
    const assignment = clampScore(data.assignment);
    const midExam = clampScore(data.midExam);
    const finalExam = clampScore(data.finalExam);
    const finalScore = computeSmartReportScore(assignment, midExam, finalExam);
    const finalGrade = computeGradePredicate(finalScore);

    const updated = await prisma.studentGrade.update({
      where: { id: gradeId },
      data: {
        assignment,
        midExam,
        finalExam,
        finalGrade,
        notes: data.notes || '',
        updatedBy: updaterName,
      },
    });

    if (data.competencyOverride?.subjectId && data.competencyOverride.studentKey) {
      const key = getCompetencySettingKey(data.competencyOverride.subjectId);
      const existingRow = await prisma.setting.findUnique({ where: { key } });
      const parsed = parseCompetencyConfig(existingRow?.value);
      if (data.competencyOverride.altStudentKey) {
        delete parsed.overrides[data.competencyOverride.altStudentKey];
      }
      if (
        data.competencyOverride.mode === 'manual' ||
        data.competencyOverride.manualText.trim().length > 0
      ) {
        parsed.overrides[data.competencyOverride.studentKey] = {
          mode: data.competencyOverride.mode,
          manualText: data.competencyOverride.manualText.trim(),
        };
      } else {
        delete parsed.overrides[data.competencyOverride.studentKey];
      }
      const clean = sanitizeCompetencyConfig(parsed);
      await prisma.setting.upsert({
        where: { key },
        update: { value: JSON.stringify(clean) },
        create: {
          key,
          value: JSON.stringify(clean),
          description: `Konfigurasi Tujuan Pembelajaran & Capaian Kompetensi untuk Subject ${data.competencyOverride.subjectId}`,
        },
      });
    }

    revalidateGradePaths();

    return { success: true, updated };
  } catch (error) {
    console.error('Error updating grade:', error);
    return { error: 'Gagal memperbarui nilai siswa' };
  }
}

export async function batchSaveGrades(
  subjectId: string,
  gradeRows: {
    id: string;
    assignment: number;
    midExam: number;
    finalExam: number;
    notes?: string;
  }[],
  competencyConfig?: SubjectCompetencyConfig
) {
  try {
    const auth = await verifySubjectGradingAuth(subjectId);
    if (!auth.ok) {
      return { error: auth.error };
    }

    const CHUNK_SIZE = 15;
    for (let i = 0; i < gradeRows.length; i += CHUNK_SIZE) {
      const chunk = gradeRows.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((row) => {
          const assignment = clampScore(row.assignment);
          const midExam = clampScore(row.midExam);
          const finalExam = clampScore(row.finalExam);
          const finalScore = computeSmartReportScore(assignment, midExam, finalExam);
          const finalGrade = computeGradePredicate(finalScore);
          return prisma.studentGrade.update({
            where: { id: row.id },
            data: {
              assignment,
              midExam,
              finalExam,
              finalGrade,
              notes: row.notes || '',
              updatedBy: auth.updaterName,
            },
          });
        })
      );
    }

    let cleanComp: SubjectCompetencyConfig | undefined;
    if (competencyConfig) {
      cleanComp = sanitizeCompetencyConfig(competencyConfig);
      const key = getCompetencySettingKey(subjectId);
      await prisma.setting.upsert({
        where: { key },
        update: { value: JSON.stringify(cleanComp) },
        create: {
          key,
          value: JSON.stringify(cleanComp),
          description: `Konfigurasi Tujuan Pembelajaran & Capaian Kompetensi untuk Subject ${subjectId}`,
        },
      });
    }

    revalidateGradePaths();

    return { success: true, count: gradeRows.length, competencyConfig: cleanComp };
  } catch (error) {
    console.error('Error batch saving grades:', error);
    return { error: 'Gagal menyimpan nilai secara massal' };
  }
}

export async function resetDummyGradesAction(subjectId: string) {
  try {
    const auth = await verifySubjectGradingAuth(subjectId);
    if (!auth.ok) {
      return { error: auth.error };
    }

    const currentRows = await prisma.studentGrade.findMany({
      where: { subjectId },
      orderBy: { studentName: 'asc' },
    });

    const dummyIds = currentRows
      .filter((r) => isLegacyDummyGradeRow(r))
      .map((r) => r.id);

    if (dummyIds.length > 0) {
      await prisma.studentGrade.updateMany({
        where: { id: { in: dummyIds } },
        data: {
          assignment: 0,
          midExam: 0,
          finalExam: 0,
          finalGrade: '-',
          notes: '',
          updatedBy: auth.updaterName,
        },
      });
      revalidateGradePaths();
    }

    const { grades } = await resolveFastGradesForSubject(auth.subject, auth.updaterName);

    return {
      success: true,
      resetCount: dummyIds.length,
      grades,
    };
  } catch (error) {
    console.error('Error resetting dummy grades:', error);
    return { error: 'Gagal membersihkan nilai dummy bawaan.' };
  }
}

export async function resetTaskAndMidGradesAction(subjectId: string, targetGradeIds?: string[]) {
  try {
    const auth = await verifySubjectGradingAuth(subjectId);
    if (!auth.ok) {
      return { error: auth.error };
    }

    const targetIdSet =
      targetGradeIds && targetGradeIds.length > 0 ? new Set(targetGradeIds) : null;

    const currentRows = await prisma.studentGrade.findMany({
      where: { subjectId },
      orderBy: { studentName: 'asc' },
    });

    const rowsToReset = currentRows.filter((row) => {
      if (targetIdSet && !targetIdSet.has(row.id)) return false;
      return row.assignment > 0 || row.midExam > 0;
    });

    const CHUNK_SIZE = 15;
    for (let i = 0; i < rowsToReset.length; i += CHUNK_SIZE) {
      const chunk = rowsToReset.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((row) => {
          const finalScore = computeSmartReportScore(0, 0, row.finalExam);
          const finalGrade = computeGradePredicate(finalScore);
          return prisma.studentGrade.update({
            where: { id: row.id },
            data: {
              assignment: 0,
              midExam: 0,
              finalGrade,
              updatedBy: auth.updaterName,
            },
          });
        })
      );
    }

    if (rowsToReset.length > 0) {
      revalidateGradePaths();
    }

    const { grades } = await resolveFastGradesForSubject(auth.subject, auth.updaterName);

    return {
      success: true,
      resetCount: rowsToReset.length,
      grades,
    };
  } catch (error) {
    console.error('Error resetting Tugas & UTS grades:', error);
    return { error: 'Gagal mereset nilai Tugas & UTS.' };
  }
}

function extractCbtSyncedScoreFromNotes(notes?: string | null): number | null {
  const raw = (notes || '').trim();
  if (!raw.startsWith('Sinkronisasi Otomatis CBT:')) return null;
  const dualMatch = raw.match(/Final\s*\([A-Z_]+\):\s*(\d+)/i);
  if (dualMatch) return Number(dualMatch[1]);
  const pureMatch = raw.match(/Susulan Murni:\s*(\d+)/i);
  if (pureMatch) return Number(pureMatch[1]);
  const singleMatch = raw.match(/Skor:\s*(\d+)/i);
  if (singleMatch) return Number(singleMatch[1]);
  return null;
}

export async function syncSubjectCbtToUasAction(
  subjectId: string,
  options?: { repairMisplacedAndDummy?: boolean }
) {
  try {
    const auth = await verifySubjectGradingAuth(subjectId);
    if (!auth.ok) {
      return { error: auth.error };
    }

    const shouldRepair = options?.repairMisplacedAndDummy ?? true;
    let repairedCount = 0;

    if (shouldRepair) {
      const currentRows = await prisma.studentGrade.findMany({
        where: { subjectId },
        orderBy: { studentName: 'asc' },
      });

      const repairUpdates: Array<{
        id: string;
        assignment: number;
        midExam: number;
        finalExam: number;
        finalGrade: string;
        notes: string | null;
      }> = [];

      for (const row of currentRows) {
        if (isLegacyDummyGradeRow(row)) {
          repairUpdates.push({
            id: row.id,
            assignment: 0,
            midExam: 0,
            finalExam: 0,
            finalGrade: '-',
            notes: '',
          });
          continue;
        }

        const syncedCbtScore = extractCbtSyncedScoreFromNotes(row.notes);
        if (syncedCbtScore === null) continue;

        const hasDummyPair = row.midExam === 80 && row.finalExam === 85;
        const misplacedInAssignment =
          Math.round(row.assignment) === syncedCbtScore &&
          (Math.round(row.finalExam) !== syncedCbtScore || hasDummyPair);
        const misplacedInMidExam =
          !misplacedInAssignment &&
          Math.round(row.midExam) === syncedCbtScore &&
          (Math.round(row.finalExam) !== syncedCbtScore ||
            (row.assignment === 85 && row.finalExam === 85));

        if (misplacedInAssignment || misplacedInMidExam) {
          const nextAssignment =
            misplacedInAssignment || (misplacedInMidExam && row.assignment === 85)
              ? 0
              : row.assignment;
          const nextMidExam =
            misplacedInMidExam || (misplacedInAssignment && row.midExam === 80)
              ? 0
              : row.midExam;
          const nextFinalExam = row.finalExam === 85 ? 0 : row.finalExam;
          const nextNumeric = computeSmartReportScore(nextAssignment, nextMidExam, nextFinalExam);
          repairUpdates.push({
            id: row.id,
            assignment: nextAssignment,
            midExam: nextMidExam,
            finalExam: nextFinalExam,
            finalGrade: computeGradePredicate(nextNumeric),
            notes: row.notes,
          });
        }
      }

      const CHUNK_SIZE = 15;
      for (let i = 0; i < repairUpdates.length; i += CHUNK_SIZE) {
        const chunk = repairUpdates.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map((u) =>
            prisma.studentGrade.update({
              where: { id: u.id },
              data: {
                assignment: u.assignment,
                midExam: u.midExam,
                finalExam: u.finalExam,
                finalGrade: u.finalGrade,
                notes: u.notes,
                updatedBy: auth.updaterName,
              },
            })
          )
        );
      }
      repairedCount = repairUpdates.length;
    }

    const [allActiveSubjects, exams] = await Promise.all([
      prisma.subject.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, code: true, name: true, classTarget: true, status: true, kkm: true },
      }),
      prisma.exam.findMany({
        where: {
          status: { in: ['PUBLISHED', 'ACTIVE', 'CLOSED'] },
        },
        include: {
          attempts: {
            where: { status: 'SUBMITTED' },
            orderBy: { startedAt: 'desc' },
          },
        },
      }),
    ]);

    const matchedExams = exams.filter((ex) => {
      if (!ex.attempts || ex.attempts.length === 0) return false;
      const classOverlap =
        isClassTargetMatch(ex.classTarget, auth.subject.classTarget) ||
        isClassTargetMatch(auth.subject.classTarget, ex.classTarget);
      if (!classOverlap) return false;

      const bestForTarget = findBestSubjectMatch(
        allActiveSubjects,
        ex.subject,
        auth.subject.classTarget
      );
      if (bestForTarget) {
        return bestForTarget.id === auth.subject.id;
      }
      return Boolean(findBestSubjectMatch([auth.subject], ex.subject, auth.subject.classTarget));
    });

    let syncedCount = 0;
    for (const exam of matchedExams) {
      const countForExam = await syncExamAttemptsBatchToGrades({
        exam,
        attempts: exam.attempts,
        allActiveSubjects: [auth.subject],
        fallbackSubject: auth.subject,
        customSubjectId: auth.subject.id,
        filterClassName: auth.subject.classTarget,
        updatedByLabel: `Sinkron CBT Guru (${auth.updaterName})`,
      });
      syncedCount += countForExam;
    }

    if (repairedCount > 0 || syncedCount > 0) {
      revalidateGradePaths();
    }

    const { grades } = await resolveFastGradesForSubject(auth.subject, auth.updaterName);

    return {
      success: true,
      syncedCount,
      repairedCount,
      matchedExamCount: matchedExams.length,
      grades,
    };
  } catch (error) {
    console.error('Error syncing subject CBT to UAS:', error);
    return { error: 'Gagal menyinkronkan nilai CBT ke kolom UAS.' };
  }
}
