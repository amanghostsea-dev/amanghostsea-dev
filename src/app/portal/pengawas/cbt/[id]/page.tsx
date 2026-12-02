import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import ProctorLiveConsole, { ProctorAttemptItem } from './ProctorLiveConsole';
import { getKopSuratConfig } from '@/lib/settings';
import {
  isClassTargetMatch,
  isExamTokenActive,
} from '@/lib/cbt-schedule';
import { normalizeReligion, ReligionCode } from '@/lib/cbt-religion';
import { evaluateProctorRoomAccess, isSameTeacherIdentity } from '@/lib/cbt-susulan';
import { findBestSubjectMatch } from '@/lib/subject-code';

export const dynamic = 'force-dynamic';

// Helper deteksi target agama efektif ujian
function getExamEffectiveReligion(targetReligion?: string | null, subject?: string | null, title?: string | null): ReligionCode {
  const norm = normalizeReligion(targetReligion);
  if (norm !== 'ALL') return norm;
  const sub = `${subject || ''} ${title || ''}`.toUpperCase();
  if (sub.includes('ISLAM') || sub.includes('PAI')) return 'ISLAM';
  if (sub.includes('KRISTEN') || sub.includes('PAK') || sub.includes('PROTESTAN')) return 'KRISTEN';
  if (sub.includes('KATOLIK')) return 'KATOLIK';
  if (sub.includes('HINDU')) return 'HINDU';
  if (sub.includes('BUDDHA') || sub.includes('BUDHA')) return 'BUDDHA';
  if (sub.includes('KHONGHUCU') || sub.includes('KONGHUCU')) return 'KHONGHUCU';
  return 'ALL';
}

export default async function ProctorLiveConsolePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const cookieStore = await cookies();
  const rawAuthName = cookieStore.get('auth_name')?.value || '';
  const rawAuthUser = cookieStore.get('auth_user')?.value || '';
  const authToken = cookieStore.get('auth_token')?.value || '';

  let authName = rawAuthName;
  let authUser = rawAuthUser;
  try { authName = decodeURIComponent(rawAuthName).trim(); } catch { }
  try { authUser = decodeURIComponent(rawAuthUser).trim(); } catch { }

  const [exam, kopSuratConfig, activeSubjects] = await Promise.all([
    prisma.exam.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            questions: true,
          },
        },
      },
    }),
    getKopSuratConfig(),
    prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, code: true, name: true, classTarget: true, status: true, teacherName: true },
    }),
  ]);

  if (!exam) {
    notFound();
  }

  let currentUser = {
    name: authName || 'Guru Pengawas',
    username: authUser || 'pengawas',
    role: authToken || 'Guru',
    id: '',
  };

  if (authUser || authName) {
    try {
      const user = await prisma.user.findFirst({
        where: {
          OR: [
            ...(authUser ? [{ username: { equals: authUser, mode: 'insensitive' as const } }] : []),
            ...(authName ? [{ name: { equals: authName, mode: 'insensitive' as const } }] : []),
            ...(authName ? [{ name: { contains: authName, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: { id: true, name: true, username: true, role: true },
      });
      if (user) {
        currentUser = {
          name: user.name,
          username: user.username,
          role: user.role,
          id: user.id,
        };
      }
    } catch { }
  }

  const adminRoles = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'];
  const isSuperAdmin = adminRoles.includes(currentUser.role) || adminRoles.includes(authToken);

  const isAuthor = isSameTeacherIdentity(currentUser, exam.authorName);
  const matchedSubject = findBestSubjectMatch(activeSubjects, exam.subject, exam.classTarget);
  const matchedSubjectRow = matchedSubject
    ? activeSubjects.find((s) => s.id === matchedSubject.id)
    : null;
  const isSubjectTeacher = Boolean(
    matchedSubjectRow && isSameTeacherIdentity(currentUser, matchedSubjectRow.teacherName)
  );
  const isAssignedProctor =
    isSameTeacherIdentity(currentUser, exam.proctorName, exam.proctorId) ||
    isSameTeacherIdentity(currentUser, exam.proctor2Name, exam.proctor2Id);

  const isSusulanSessionActive = isExamTokenActive(exam).isSusulan;
  const proctorAccess = evaluateProctorRoomAccess({
    isSuperAdmin,
    isAssignedProctor,
    isSubjectTeacherOrAuthor: isAuthor || isSubjectTeacher,
    isSusulanSessionActive,
  });

  // Strict check:
  // - Admin Utama & Pengawas yang di-plotting Admin: akses penuh
  // - Guru Mapel pengampu mapelnya sendiri: HANYA aktif saat sesi Susulan berjalan (terkunci pada jadwal reguler)
  if (!proctorAccess.allowed) {
    const isRegularScheduleLock = proctorAccess.reason === 'REGULAR_SCHEDULE_LOCKED';
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6 font-sans">
        <div
          className={`max-w-md w-full bg-slate-900 rounded-3xl p-8 text-center space-y-4 shadow-2xl border ${isRegularScheduleLock ? 'border-amber-500/35' : 'border-rose-500/30'
            }`}
        >
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto text-2xl font-black ${isRegularScheduleLock
              ? 'bg-amber-500/20 text-amber-400'
              : 'bg-rose-500/20 text-rose-400'
              }`}
          >
            {isRegularScheduleLock ? '⏳' : '🔒'}
          </div>
          <h2
            className={`text-xl font-black ${isRegularScheduleLock ? 'text-amber-300' : 'text-rose-300'
              }`}
          >
            {isRegularScheduleLock
              ? 'Ruang Pengawas Khusus Sesi Susulan'
              : 'Akses Pengawas Terbatas'}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isRegularScheduleLock ? (
              <>
                Untuk paket ujian <strong>&quot;{exam.title}&quot;</strong> ({exam.classTarget}), Anda tercatat sebagai <strong>Guru Mapel Pengampu</strong> dan bukan pengawas ruangan yang di-plotting Admin Utama.<br /><br />
                Akses Guru Mapel ke Ruang Pengawas <strong>hanya aktif saat Sesi Ujian Susulan dijalankan</strong>. Pada jadwal reguler, pengawasan dilakukan oleh Pengawas Ruangan resmi
                {exam.proctorName ? ` (${exam.proctorName})` : ''}.
              </>
            ) : exam.proctorName ? (
              <>
                Sesi ujian <strong>&quot;{exam.title}&quot;</strong> ({exam.classTarget}) telah di-plotting oleh Admin Utama kepada <strong>{exam.proctorName}</strong>{exam.proctor2Name ? ` dan ${exam.proctor2Name}` : ''}.<br /><br />
                Akun Anda (<strong>{currentUser.name}</strong>) tidak tercantum sebagai pengawas resmi untuk ruangan ini.
              </>
            ) : (
              <>
                Sesi ujian <strong>&quot;{exam.title}&quot;</strong> ({exam.classTarget}) belum di-plotting oleh Admin Utama. Hanya Admin Utama yang berwenang menetapkan pengawas ruangan.
              </>
            )}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            {isRegularScheduleLock && (
              <Link
                href={`/admin/cbt/${exam.id}`}
                className="inline-block px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition"
              >
                Kelola / Aktifkan Susulan
              </Link>
            )}
            <Link
              href="/portal/pengawas/cbt"
              className="inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
            >
              Lihat Jadwal Tugas Saya
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Deteksi target agama ujian:
  const effectiveTargetReligion = getExamEffectiveReligion(exam.targetReligion, exam.subject, exam.title);

  // 🏢 SESI TERPADU RUANGAN (LEVEL 3): Multi-Jurusan / Multi-Agama / Multi-Paket dalam 1 Ruangan & Jadwal yang Sama
  const partnerExams: Array<{
    id: string;
    title: string;
    subject: string;
    classTarget: string;
    targetReligion?: string | null;
    effectiveReligion: ReligionCode;
    questionsCount: number;
  }> = [];

  if (exam.startTime && exam.endTime) {
    const roomConditions: Prisma.ExamWhereInput[] = [];
    if (exam.roomName && exam.roomName.trim() !== '') {
      roomConditions.push({
        roomName: { equals: exam.roomName.trim(), mode: 'insensitive' as const },
        startTime: exam.startTime,
        endTime: exam.endTime,
      });
    }
    if (exam.sharedSessionId) {
      roomConditions.push({
        sharedSessionId: exam.sharedSessionId,
      });
    }

    if (roomConditions.length > 0) {
      const candidates = await prisma.exam.findMany({
        where: {
          id: { not: id },
          status: { not: 'ARCHIVED' },
          OR: roomConditions,
        },
        include: {
          _count: {
            select: { questions: true },
          },
        },
      });

      for (const cand of candidates) {
        const candRel = getExamEffectiveReligion(cand.targetReligion, cand.subject, cand.title);
        partnerExams.push({
          id: cand.id,
          title: cand.title,
          subject: cand.subject,
          classTarget: cand.classTarget,
          targetReligion: cand.targetReligion,
          effectiveReligion: candRel,
          questionsCount: cand._count.questions,
        });
      }
    }
  }

  const allExamIds = [exam.id, ...partnerExams.map((p) => p.id)];

  // Fetch initial attempts (mendukung gabungan ujian paralel)
  const initialAttempts = await prisma.examAttempt.findMany({
    where: { examId: { in: allExamIds } },
    select: {
      id: true,
      examId: true,
      studentName: true,
      studentNis: true,
      studentClass: true,
      answers: true,
      score: true,
      totalQuestions: true,
      totalCorrect: true,
      status: true,
      tabSwitchCount: true,
      extraTimeMinutes: true,
      isBlocked: true,
      proctorNotes: true,
      sessionType: true,
      attemptRound: true,
      startedAt: true,
      submittedAt: true,
    },
    orderBy: { startedAt: 'desc' },
  });

  // 🎓 Query siswa yang tepat sesuai Jurusan/Kelas Rombel & Mapel yang di-plotting di ruangan ini
  let scheduledStudents: Array<{
    studentName: string;
    studentNis: string;
    studentClass: string;
    religionCode?: string;
    examId?: string;
    examTitle?: string;
  }> = [];

  try {
    const [rawStudents, studentGrades, examAttempts] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: 'Siswa',
          status: 'Aktif',
        },
        select: {
          id: true,
          name: true,
          username: true,
          nisn: true,
          studentClass: true,
          religion: true,
        },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.studentGrade.findMany({
        select: {
          studentName: true,
          studentNis: true,
          studentClass: true,
        },
      }),
      prisma.examAttempt.findMany({
        where: { studentClass: { not: '' } },
        select: {
          studentName: true,
          studentNis: true,
          studentClass: true,
        },
      }),
    ]);

    // Lookup pemetaan kelas alternatif jika data user.studentClass masih kosong
    const studentClassMap: Record<string, string> = {};
    for (const sg of studentGrades) {
      if (sg.studentName && sg.studentClass) {
        studentClassMap[sg.studentName.trim().toLowerCase()] = sg.studentClass.trim();
      }
      if (sg.studentNis && sg.studentClass) {
        studentClassMap[sg.studentNis.trim().toLowerCase()] = sg.studentClass.trim();
      }
    }
    for (const att of examAttempts) {
      if (att.studentName && att.studentClass) {
        const key = att.studentName.trim().toLowerCase();
        if (!studentClassMap[key]) studentClassMap[key] = att.studentClass.trim();
      }
      if (att.studentNis && att.studentClass) {
        const key = att.studentNis.trim().toLowerCase();
        if (!studentClassMap[key]) studentClassMap[key] = att.studentClass.trim();
      }
    }

    const isParallelSession = partnerExams.length > 0;
    const allVariants = [
      { id: exam.id, title: exam.title, subject: exam.subject, classTarget: exam.classTarget, rel: effectiveTargetReligion, questionsCount: exam._count.questions },
      ...partnerExams.map((p) => ({ id: p.id, title: p.title, subject: p.subject, classTarget: p.classTarget, rel: p.effectiveReligion, questionsCount: p.questionsCount })),
    ];

    if (isParallelSession) {
      // 🏢 Sesi Terpadu Ruangan: Gabungkan seluruh siswa yang cocok dengan salah satu paket ujian di ruangan ini
      const matchingStudents = rawStudents.filter((student) => {
        const studentClass =
          student.studentClass ||
          (student.nisn ? studentClassMap[student.nisn.trim().toLowerCase()] : null) ||
          studentClassMap[student.name.trim().toLowerCase()] ||
          studentClassMap[student.username.trim().toLowerCase()] ||
          '';

        return allVariants.some((v) => isClassTargetMatch(v.classTarget, studentClass));
      });

      scheduledStudents = matchingStudents.map((s) => {
        const assignedClass =
          s.studentClass ||
          (s.nisn ? studentClassMap[s.nisn.trim().toLowerCase()] : null) ||
          studentClassMap[s.name.trim().toLowerCase()] ||
          studentClassMap[s.username.trim().toLowerCase()] ||
          exam.classTarget;

        const studentRel = normalizeReligion(s.religion);

        // 1. Cek apakah siswa sudah punya attempt pada salah satu ujian paralel di ruangan ini
        const existingAttempt = initialAttempts.find(
          (att) =>
            att.studentName.trim().toLowerCase() === s.name.trim().toLowerCase() ||
            (s.nisn && att.studentNis && att.studentNis.trim().toLowerCase() === s.nisn.trim().toLowerCase())
        );

        let assignedVariant = existingAttempt
          ? allVariants.find((v) => v.id === existingAttempt.examId)
          : null;

        // 2. Jika belum attempt, cocokkan paket berdasarkan target kelas/jurusan spesifik siswa
        if (!assignedVariant) {
          const classMatchingVariants = allVariants.filter((v) => isClassTargetMatch(v.classTarget, assignedClass));

          if (classMatchingVariants.length === 1) {
            assignedVariant = classMatchingVariants[0];
          } else if (classMatchingVariants.length > 1) {
            // Jika ada beberapa varian yang cocok dengan kelasnya (misal varian agama PAI vs PAK di kelas yang sama):
            if (studentRel !== 'ALL') {
              assignedVariant = classMatchingVariants.find((v) => v.rel === studentRel);
            }
            if (!assignedVariant) {
              assignedVariant = classMatchingVariants.find((v) => v.rel === 'ISLAM') || classMatchingVariants[0];
            }
          }
        }

        // 3. Fallback jika tidak ada yang spesifik
        if (!assignedVariant) {
          assignedVariant = allVariants[0];
        }

        return {
          studentName: s.name,
          studentNis: s.nisn || s.username,
          studentClass: assignedClass,
          religionCode: assignedVariant.rel,
          examId: assignedVariant.id,
          examTitle: assignedVariant.title,
        };
      });
    } else {
      // 📚 Sesi Tunggal Normal (Non-Agama atau Ujian Agama Tunggal): 100% seperti semula
      const filteredStudents = rawStudents.filter((student) => {
        const studentClass =
          student.studentClass ||
          (student.nisn ? studentClassMap[student.nisn.trim().toLowerCase()] : null) ||
          studentClassMap[student.name.trim().toLowerCase()] ||
          studentClassMap[student.username.trim().toLowerCase()] ||
          '';

        const isClassMatch = isClassTargetMatch(exam.classTarget, studentClass);
        if (!isClassMatch) return false;

        if (effectiveTargetReligion !== 'ALL') {
          const studentRel = normalizeReligion(student.religion);
          if (effectiveTargetReligion === 'ISLAM') {
            if (studentRel !== 'ISLAM' && studentRel !== 'ALL') return false;
          } else {
            if (studentRel !== effectiveTargetReligion) return false;
          }
        }

        return true;
      });

      scheduledStudents = filteredStudents.map((s) => {
        const assignedClass =
          s.studentClass ||
          (s.nisn ? studentClassMap[s.nisn.trim().toLowerCase()] : null) ||
          studentClassMap[s.name.trim().toLowerCase()] ||
          studentClassMap[s.username.trim().toLowerCase()] ||
          exam.classTarget;

        return {
          studentName: s.name,
          studentNis: s.nisn || s.username,
          studentClass: assignedClass,
          religionCode: effectiveTargetReligion !== 'ALL' ? effectiveTargetReligion : 'ALL',
          examId: exam.id,
          examTitle: exam.title,
        };
      });
    }
  } catch (err) {
    console.error('Error fetching roster students:', err);
  }

  return (
    <ProctorLiveConsole
      exam={{
        ...exam,
        questionsCount: exam._count.questions,
        targetReligion: exam.targetReligion,
      }}
      scheduledStudents={scheduledStudents}
      initialAttempts={initialAttempts as unknown as ProctorAttemptItem[]}
      kopSuratConfig={kopSuratConfig}
      currentUser={currentUser}
      parallelExams={partnerExams}
      allExamIds={allExamIds}
    />
  );
}

