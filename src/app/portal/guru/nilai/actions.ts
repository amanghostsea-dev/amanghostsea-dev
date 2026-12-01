'use server';

import prisma from '@/lib/prisma';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { computeSmartReportScore, computeGradePredicate, ensureDefaultSubjectsAndGrades } from '@/lib/subject-seed';
import { isClassTargetMatch } from '@/lib/cbt-schedule';

async function resolveFastGradesForSubject(
  activeSubject: { id: string; classTarget: string },
  teacherName: string
) {
  const [allStudents, existingSubjectGrades] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'Siswa', status: 'Aktif' },
      select: { id: true, name: true, nisn: true, username: true, studentClass: true },
      orderBy: { name: 'asc' },
    }),
    prisma.studentGrade.findMany({
      where: { subjectId: activeSubject.id },
      orderBy: { studentName: 'asc' },
    }),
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

  return allGrades.filter((g) => {
    const matchedStudent = studentByName.get(g.studentName.trim().toLowerCase());
    const effectiveClass = matchedStudent?.studentClass || g.studentClass;
    const matchesClass = isClassTargetMatch(activeSubject.classTarget, effectiveClass);
    if (!matchesClass) return false;
    const isRealStudentRow =
      validStudentNames.has(g.studentName.trim().toLowerCase()) ||
      (g.studentNis && validStudentNisSet.has(g.studentNis.trim().toLowerCase()));
    return Boolean(isRealStudentRow);
  });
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
  let teacherSubjects: any[] = [];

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
  const grades = await resolveFastGradesForSubject(activeSubject, teacherName);

  return {
    subjects: teacherSubjects,
    activeSubject,
    grades,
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

    const grades = await resolveFastGradesForSubject(subject, teacherName);
    return {
      success: true,
      subjectId: subject.id,
      grades,
    };
  } catch (error) {
    console.error('Error in getSubjectGradesFast:', error);
    return { error: 'Gagal memuat daftar nilai mata pelajaran.' };
  }
}

export async function updateSingleGrade(
  gradeId: string,
  data: {
    assignment: number;
    midExam: number;
    finalExam: number;
    notes?: string;
  }
) {
  const cookieStore = await cookies();
  const updaterName = cookieStore.get('auth_name')?.value || 'Guru Pengampu';

  try {
    const finalScore = computeSmartReportScore(data.assignment, data.midExam, data.finalExam);
    const finalGrade = computeGradePredicate(finalScore);

    const updated = await prisma.studentGrade.update({
      where: { id: gradeId },
      data: {
        assignment: Number(data.assignment),
        midExam: Number(data.midExam),
        finalExam: Number(data.finalExam),
        finalGrade,
        notes: data.notes || '',
        updatedBy: updaterName,
      },
    });

    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    revalidatePath('/admin/mapel');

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
  }[]
) {
  const cookieStore = await cookies();
  const updaterName = cookieStore.get('auth_name')?.value || 'Guru Pengampu';

  try {
    for (const row of gradeRows) {
      const finalScore = computeSmartReportScore(row.assignment, row.midExam, row.finalExam);
      const finalGrade = computeGradePredicate(finalScore);

      await prisma.studentGrade.update({
        where: { id: row.id },
        data: {
          assignment: Number(row.assignment),
          midExam: Number(row.midExam),
          finalExam: Number(row.finalExam),
          finalGrade,
          notes: row.notes || '',
          updatedBy: updaterName,
        },
      });
    }

    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    revalidatePath('/admin/mapel');

    return { success: true, count: gradeRows.length };
  } catch (error) {
    console.error('Error batch saving grades:', error);
    return { error: 'Gagal menyimpan nilai secara massal' };
  }
}
