import { Calendar, Users, FileText, Clock, BookOpen, MonitorPlay, Award, ArrowRight, ShieldCheck, GraduationCap, Briefcase } from "lucide-react";
import Link from "next/link";
import { cookies } from "next/headers";
import prisma from "@/lib/prisma";
import {
  parseJabatanList,
  parseWaliKelasTargets,
  getJabatanOptionMeta,
  formatTeacherIdentityBadge,
} from "@/lib/teacher-positions";
import { getManagedClasses } from "@/lib/kelas-service";

export const dynamic = 'force-dynamic';

type GuruDbUser = {
  id: string;
  name: string;
  role: string;
  nip: string | null;
  jabatan: string | null;
  waliKelasTarget: string | null;
  kaprogTarget: string | null;
};

type GuruActiveExam = {
  id: string;
  title: string;
  classTarget: string;
  duration: number;
  token: string | null;
  _count: {
    questions: number;
    attempts: number;
  };
};

type GuruSubjectRow = {
  id: string;
  name: string;
  classTarget: string;
  credits: number;
  day: string | null;
  time: string | null;
  room: string | null;
  _count: {
    grades: number;
  };
};

type ProctorFilterCondition =
  | { proctorId: string }
  | { proctor2Id: string }
  | { proctorName: { equals: string; mode: 'insensitive' } }
  | { proctor2Name: { equals: string; mode: 'insensitive' } };

export default async function PortalGuru() {
  const cookieStore = await cookies();
  const rawAuthName = cookieStore.get('auth_name')?.value;
  const rawAuthUser = cookieStore.get('auth_user')?.value;
  let authName = rawAuthName;
  let authUser = rawAuthUser;
  try { if (rawAuthName) authName = decodeURIComponent(rawAuthName); } catch { }
  try { if (rawAuthUser) authUser = decodeURIComponent(rawAuthUser); } catch { }

  let teacherName = authName;
  let dbUser: GuruDbUser | null = null;
  if (authUser || authName) {
    try {
      dbUser = await prisma.user.findFirst({
        where: {
          OR: [
            ...(authUser ? [{ username: authUser }] : []),
            ...(authName ? [{ name: authName }] : []),
          ]
        },
        select: { id: true, name: true, role: true, nip: true, jabatan: true, waliKelasTarget: true, kaprogTarget: true }
      });
      if (dbUser && dbUser.name) teacherName = dbUser.name;
    } catch { }
  }
  if (!teacherName) teacherName = 'Guru Mata Pelajaran';

  let teacherJabatans = parseJabatanList(dbUser?.jabatan);
  let waliKelasList = parseWaliKelasTargets(dbUser?.waliKelasTarget);
  try {
    const managedClasses = await getManagedClasses();
    const fallbackWali = managedClasses
      .filter(
        (c) =>
          (dbUser?.id && c.waliKelasId === dbUser.id) ||
          (c.waliKelas &&
            teacherName &&
            c.waliKelas.trim().toLowerCase() === teacherName.trim().toLowerCase())
      )
      .map((c) => c.name);
    if (fallbackWali.length > 0) {
      waliKelasList = Array.from(new Set([...waliKelasList, ...fallbackWali]));
    }
  } catch {}
  if (
    waliKelasList.length > 0 &&
    !teacherJabatans.some((j) => j.toLowerCase() === 'wali kelas')
  ) {
    teacherJabatans = ['Wali Kelas', ...teacherJabatans];
  }
  const teacherNip = dbUser?.nip || null;

  const isSuperAdmin = dbUser?.role === 'Super Admin' || dbUser?.role === 'Admin Utama';

  const examFilterForGuru = isSuperAdmin ? {} : {
    OR: [
      { authorName: { equals: teacherName, mode: 'insensitive' as const } },
      { authorName: { contains: teacherName, mode: 'insensitive' as const } },
    ]
  };

  // Fetch Live Database Stats
  let schoolExamsCount = 0;
  let myExamsCount = 0;
  let activeExams: GuruActiveExam[] = [];
  let schoolAttemptsCount = 0;
  let myAttemptsCount = 0;
  let unreviewedSubmissions = 0;
  let teacherSubjects: GuruSubjectRow[] = [];
  let assignedProctorCount = 0;

  try {
    const proctorConditions: ProctorFilterCondition[] = [];
    if (dbUser?.id) {
      proctorConditions.push({ proctorId: dbUser.id });
      proctorConditions.push({ proctor2Id: dbUser.id });
    }
    if (teacherName && teacherName !== 'Guru Mata Pelajaran') {
      proctorConditions.push({ proctorName: { equals: teacherName, mode: 'insensitive' as const } });
      proctorConditions.push({ proctor2Name: { equals: teacherName, mode: 'insensitive' as const } });
    }

    const [
      totalSchoolExams,
      guruExams,
      activeList,
      totalSchoolAttempts,
      guruAttempts,
      unreviewedCount,
      subjectsList,
      proctorCount
    ] = await Promise.all([
      prisma.exam.count(),
      prisma.exam.count({
        where: isSuperAdmin ? undefined : examFilterForGuru
      }),
      prisma.exam.findMany({
        where: {
          status: { in: ['ACTIVE', 'PUBLISHED'] },
          ...(isSuperAdmin ? {} : {
            OR: [
              ...(examFilterForGuru.OR || []),
              ...(proctorConditions.length > 0 ? proctorConditions : [])
            ]
          })
        },
        include: {
          _count: {
            select: { questions: true, attempts: true }
          }
        },
        orderBy: { updatedAt: 'desc' },
        take: 2,
      }),
      prisma.examAttempt.count({
        where: { status: 'SUBMITTED' }
      }),
      prisma.examAttempt.count({
        where: isSuperAdmin ? { status: 'SUBMITTED' } : {
          exam: examFilterForGuru,
          status: 'SUBMITTED'
        }
      }),
      prisma.assignmentSubmission.count({
        where: {
          grade: null,
          ...(isSuperAdmin ? {} : {
            assignment: {
              OR: [
                { authorName: { equals: teacherName, mode: 'insensitive' as const } },
                { authorName: { contains: teacherName, mode: 'insensitive' as const } },
              ]
            }
          })
        }
      }),
      prisma.subject.findMany({
        where: {
          status: 'ACTIVE',
          ...(isSuperAdmin ? {} : {
            OR: [
              ...(dbUser?.id ? [{ teacherId: dbUser.id }] : []),
              ...(teacherName ? [{ teacherName: { equals: teacherName, mode: 'insensitive' as const } }] : []),
              ...(teacherName ? [{ teacherName: { contains: teacherName, mode: 'insensitive' as const } }] : []),
            ],
          })
        },
        include: {
          _count: { select: { grades: true } },
        },
        orderBy: [{ day: 'asc' }, { time: 'asc' }],
      }),
      proctorConditions.length > 0 ? prisma.exam.count({ where: { OR: proctorConditions } }) : 0,
    ]);

    schoolExamsCount = totalSchoolExams;
    myExamsCount = guruExams;
    activeExams = activeList;
    schoolAttemptsCount = totalSchoolAttempts;
    myAttemptsCount = guruAttempts;
    unreviewedSubmissions = unreviewedCount;
    teacherSubjects = subjectsList;
    assignedProctorCount = proctorCount;
  } catch (err) {
    console.error('Error fetching guru stats:', err);
  }

  // Hitung jumlah siswa yang secara resmi mengikuti mata pelajaran guru ini
  let enrolledStudentsCount = 0;
  let targetClassLabel = 'Rombel Kelas';
  try {
    const allActiveStudents = await prisma.user.findMany({
      where: { role: 'Siswa', status: 'Aktif' },
      select: { id: true, studentClass: true }
    });

    if (isSuperAdmin) {
      enrolledStudentsCount = allActiveStudents.length;
      targetClassLabel = 'Semua Kelas';
    } else {
      const teacherClassSet = new Set<string>();
      teacherSubjects.forEach((s) => {
        if (s.classTarget) {
          s.classTarget.split(',').forEach((c: string) => {
            const trimmed = c.trim();
            if (trimmed && trimmed !== 'Semua Kelas') teacherClassSet.add(trimmed);
          });
        }
      });

      const teacherExams = await prisma.exam.findMany({
        where: examFilterForGuru,
        select: { classTarget: true }
      });
      teacherExams.forEach((e) => {
        if (e.classTarget) {
          e.classTarget.split(',').forEach((c: string) => {
            const trimmed = c.trim();
            if (trimmed && trimmed !== 'Semua Kelas') teacherClassSet.add(trimmed);
          });
        }
      });

      const matching = allActiveStudents.filter(st => st.studentClass && teacherClassSet.has(st.studentClass));
      enrolledStudentsCount = matching.length;
      targetClassLabel = Array.from(teacherClassSet).join(', ') || 'Kelas Diampu';
    }
  } catch (err) {
    console.error('Error calculating enrolled students:', err);
  }

  const totalTeachingHours = teacherSubjects.reduce((sum: number, s) => sum + (s.credits || 4), 0);

  const classes = teacherSubjects.map((s) => ({
    id: s.id,
    name: s.classTarget || 'XI TJKT 1',
    subject: s.name,
    students: s._count?.grades || 32,
    dayTime: `${s.day || 'Senin'} (${s.time || '07:30 - 10:00'})`,
    room: s.room || 'Lab Komputer 1',
  }));

  return (
    <main className="p-6 md:p-10 max-w-7xl mx-auto w-full">
      {/* Welcome Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            Selamat Datang, {teacherName}! 👋
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm flex flex-wrap items-center gap-2">
            <span>Guru Mata Pelajaran & Pendidik Produktif SMK Garuda Mahadhika</span>
            {formatTeacherIdentityBadge(teacherNip) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs font-semibold border border-slate-200 dark:border-slate-700">
                {formatTeacherIdentityBadge(teacherNip)}
              </span>
            )}
          </p>
          {teacherJabatans.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {teacherJabatans.map((jab) => {
                const meta = getJabatanOptionMeta(jab);
                const isWali = jab === 'Wali Kelas';
                const isKaprog = jab === 'Kepala Program Keahlian';
                return (
                  <span
                    key={jab}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border shadow-2xs ${meta.badgeClass}`}
                    title={meta.description}
                  >
                    {isWali ? <GraduationCap size={13} /> : <Briefcase size={13} />}
                    <span>
                      {meta.label}
                      {isWali && waliKelasList.length > 0 ? `: ${waliKelasList.join(', ')}` : ''}
                      {isKaprog && dbUser?.kaprogTarget ? ` (${dbUser.kaprogTarget})` : ''}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
        <div className="bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-4 py-2 rounded-xl font-bold text-xs border border-amber-200 dark:border-amber-800/60 shadow-sm shrink-0">
          Tahun Ajaran Genap 2026/2027
        </div>
      </div>

      {/* 🛡️ BANNER KHUSUS JABATAN WALI KELAS (Siap E-Raport) */}
      {waliKelasList.length > 0 && (
        <div className="mb-8 p-5 rounded-3xl bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-indigo-500/10 dark:from-amber-950/50 dark:via-orange-950/30 dark:to-indigo-950/40 border border-amber-300/70 dark:border-amber-700/60 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold border border-amber-300 dark:border-amber-700">
              <Award size={12} /> Tugas Tambahan Resmi: Wali Kelas ({waliKelasList.join(', ')})
            </div>
            <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">
              Ruang Pembinaan Wali Kelas &amp; Persiapan E-Raport
            </h3>
            <p className="text-xs text-gray-600 dark:text-gray-300 max-w-2xl">
              Akun Anda memiliki wewenang resmi sebagai Wali Kelas untuk <strong className="text-amber-700 dark:text-amber-300">{waliKelasList.join(', ')}</strong>. Data daftar siswa binaan, NIP, dan pembinaan kelas sudah siap disinkronkan untuk modul E-Raport.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={`/portal/guru/eraport?kelas=${encodeURIComponent(waliKelasList[0])}`}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition-all inline-flex items-center justify-center gap-2 shrink-0"
            >
              <GraduationCap size={15} />
              <span>Kelola E-Raport ({waliKelasList[0]})</span>
              <ArrowRight size={14} />
            </Link>
            <Link
              href="/portal/guru/kelas"
              className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md shadow-amber-600/25 transition-all inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Users size={15} />
              <span>Kelas Binaan</span>
            </Link>
          </div>
        </div>
      )}

      {/* 🎓 BANNER KHUSUS JABATAN E-RAPORT (Kepsek / Wakasek / Kaprog / Guru BK / Ekskul) */}
      {waliKelasList.length === 0 &&
        teacherJabatans.some((j) =>
          [
            'Kepala Sekolah',
            'Wakil Kurikulum',
            'Wakil Kesiswaan',
            'Kepala Program Keahlian',
            'Guru BK',
            'Pembina Ekstrakurikuler',
          ].includes(j)
        ) && (
          <div className="mb-8 p-5 rounded-3xl bg-gradient-to-r from-indigo-500/15 via-sky-500/10 to-emerald-500/10 dark:from-indigo-950/50 dark:via-sky-950/30 dark:to-emerald-950/30 border border-indigo-300/70 dark:border-indigo-700/60 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-[11px] font-bold border border-indigo-300 dark:border-indigo-700">
                <GraduationCap size={12} /> Otorisasi E-Raport: {teacherJabatans.join(', ')}
              </div>
              <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">
                Akses Leger Nilai &amp; Modul E-Raport Terpadu
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-300 max-w-2xl">
                Sesuai jabatan Anda (<strong className="text-indigo-700 dark:text-indigo-300">{teacherJabatans.join(', ')}</strong>), Anda dapat memantau Leger Nilai, menginput presensi/konseling/ekstrakurikuler, atau mencetak dokumen E-Raport resmi.
              </p>
            </div>
            <Link
              href="/portal/guru/eraport"
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/25 transition-all inline-flex items-center justify-center gap-2 shrink-0"
            >
              <GraduationCap size={15} />
              <span>Buka Modul E-Raport</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        )}

      {/* 🌟 PROMINENT CBT EXAM & TOKEN RELEASE WIDGET */}
      <div className="mb-8">
        {activeExams.length > 0 ? (
          <div className="p-6 rounded-3xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white shadow-xl shadow-emerald-600/20 relative overflow-hidden">
            <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-white/5 transform skew-x-12 pointer-events-none"></div>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 bg-emerald-950/40 text-emerald-200 px-3 py-1 rounded-full text-xs font-bold border border-emerald-400/30">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                  Sesi Ujian CBT Sedang Aktif di Kelas
                </div>
                <h3 className="text-2xl font-black tracking-tight text-white">
                  {activeExams[0].title}
                </h3>
                <p className="text-emerald-100 text-xs sm:text-sm max-w-xl">
                  Target: <strong className="text-white">{activeExams[0].classTarget}</strong> •
                  Durasi: <strong className="text-white">{activeExams[0].duration} Menit</strong> •
                  Siswa Sedang Ujian: <strong className="text-white">{activeExams[0]._count.attempts} Siswa</strong>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="bg-white/10 backdrop-blur-md border border-white/20 p-3 px-5 rounded-2xl text-center">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">Token Siswa</div>
                  <div className="text-2xl font-black font-mono tracking-widest text-white mt-0.5">
                    {activeExams[0].token || 'SMK2026'}
                  </div>
                </div>

                <Link
                  href={`/admin/cbt/${activeExams[0].id}`}
                  className="px-5 py-3 bg-white text-emerald-800 hover:bg-emerald-50 rounded-2xl font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2"
                >
                  <span>Buka Monitor & Papan Token</span>
                  <ArrowRight size={14} />
                </Link>

                <Link
                  href="/portal/pengawas/cbt"
                  className="px-4 py-3 bg-emerald-900/40 hover:bg-emerald-900/60 text-white border border-emerald-300/30 rounded-2xl font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck size={14} /> Tugas Pengawas
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-3xl bg-gradient-to-r from-purple-700 via-indigo-700 to-purple-800 text-white shadow-xl shadow-purple-600/20 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 bg-purple-950/40 text-purple-200 px-3 py-1 rounded-full text-xs font-bold border border-purple-400/30">
                <MonitorPlay size={14} /> Modul Smart CBT Guru
              </div>
              <h3 className="text-2xl font-black tracking-tight text-white">
                Kelola Ujian Online & Rilis Token Sesi
              </h3>
              <p className="text-purple-100 text-xs sm:text-sm max-w-xl">
                Buat paket ujian, susun bank soal pilihan ganda, dan rilis token ujian secara instan saat jam pelajaran dimulai di kelas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/portal/pengawas/cbt"
                className="px-5 py-3 bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 text-white rounded-2xl font-bold text-xs shadow-md shadow-blue-500/25 transition-all flex items-center gap-2"
              >
                <ShieldCheck size={16} />
                <span>Tugas Pengawas CBT {assignedProctorCount > 0 ? `(${assignedProctorCount} Jadwal Terplotting)` : '(0 Jadwal)'}</span>
              </Link>

              {isSuperAdmin && (
                <>
                  <Link
                    href="/admin/cbt"
                    className="px-5 py-3 bg-white text-purple-800 hover:bg-purple-50 rounded-2xl font-bold text-xs shadow-md transition-all flex items-center gap-2"
                  >
                    <MonitorPlay size={16} /> Manajemen CBT
                  </Link>
                  <Link
                    href="/admin/cbt?tab=pengawas"
                    className="px-5 py-3 bg-purple-900/40 hover:bg-purple-900/60 text-white border border-purple-300/30 rounded-2xl font-bold text-xs shadow-md transition-all flex items-center gap-2"
                  >
                    <Users size={16} /> Plotting Pengawas (Admin)
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {/* 1. Total Paket CBT */}
        <div className="bg-white dark:bg-gray-900 p-5 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-2xl flex items-center justify-center font-bold">
            <MonitorPlay size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">Total Paket CBT</p>
            <div className="flex items-baseline gap-2">
              <h3 className="text-2xl font-bold text-gray-900 dark:text-white">
                {isSuperAdmin ? `${schoolExamsCount} Ujian` : (myExamsCount > 0 ? `${myExamsCount} Ujian` : `${schoolExamsCount} Ujian`)}
              </h3>
              {!isSuperAdmin && schoolExamsCount > 0 && (
                <span className="text-[10px] font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2 py-0.5 rounded-full whitespace-nowrap">
                  {schoolExamsCount} Total CBT
                </span>
              )}
            </div>
            {!isSuperAdmin && (
              <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                {myExamsCount > 0 ? `${myExamsCount} paket Anda • ${assignedProctorCount} jadwal pengawas` : `${schoolExamsCount} bank soal sekolah siap`}
              </p>
            )}
          </div>
        </div>

        {/* 2. Peserta CBT / Siswa Mengikuti Mapel */}
        <div className="bg-white dark:bg-gray-900 p-5 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center font-bold">
            <Award size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">
              {isSuperAdmin
                ? "Peserta CBT Tuntas"
                : (myAttemptsCount > 0 ? "Peserta CBT Tuntas" : "Siswa Mengikuti Mapel")}
            </p>
            <div className="flex items-baseline gap-2">
              <h3 className="text-2xl font-bold text-gray-900 dark:text-white">
                {isSuperAdmin
                  ? `${schoolAttemptsCount} Siswa`
                  : (myAttemptsCount > 0
                    ? `${myAttemptsCount} Siswa`
                    : `${enrolledStudentsCount} Siswa`)}
              </h3>
              {!isSuperAdmin && (
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full whitespace-nowrap">
                  {enrolledStudentsCount} Siswa Mapel
                </span>
              )}
            </div>
            <p className="text-[11px] text-gray-400 mt-0.5 truncate">
              {isSuperAdmin
                ? `${enrolledStudentsCount} total siswa aktif terdaftar di sekolah`
                : (myAttemptsCount > 0
                  ? `${myAttemptsCount} dari ${enrolledStudentsCount} siswa tuntas di kelas ${targetClassLabel}`
                  : `${enrolledStudentsCount} siswa terdaftar di kelas ${targetClassLabel}`)}
            </p>
          </div>
        </div>

        {/* 3. Tugas Belum Dinilai */}
        <div className="bg-white dark:bg-gray-900 p-5 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center font-bold">
            <FileText size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">Tugas Belum Dinilai</p>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-white">{unreviewedSubmissions} Berkas</h3>
            <p className="text-[11px] text-gray-400 mt-0.5 truncate">
              {unreviewedSubmissions > 0 ? 'Menunggu koreksi nilai' : 'Semua berkas telah dinilai'}
            </p>
          </div>
        </div>

        {/* 4. Jam Mengajar */}
        <div className="bg-white dark:bg-gray-900 p-5 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center font-bold">
            <Clock size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">Jam Mengajar</p>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-white">
              {totalTeachingHours > 0 ? `${totalTeachingHours} JP / Mgg` : `${classes.length > 0 ? classes.length * 4 : 24} Jam / Mgg`}
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5 truncate">
              {classes.length > 0 ? `${classes.length} Rombel Terplotting Aktif` : 'Beban Jam Mengajar Mingguan'}
            </p>
          </div>
        </div>
      </div>

      {/* Schedule Table */}
      <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Calendar className="text-amber-500" size={18} /> Jadwal Mengajar Terdekat
            </h2>
            <p className="text-xs text-gray-500">Jadwal tatap muka dan sesi kelas daring mingguan</p>
          </div>
          <Link
            href="/admin/mapel"
            className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 shadow-sm shadow-blue-500/20 transition-all"
          >
            <BookOpen size={14} />
            <span>Kelola & Tambah Mapel</span>
          </Link>
        </div>
        <div className="p-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800/50 text-gray-600 dark:text-gray-400 text-xs font-semibold uppercase">
              <tr>
                <th className="py-4 px-6">Kelas</th>
                <th className="py-4 px-6">Mata Pelajaran</th>
                <th className="py-4 px-6">Jumlah Siswa</th>
                <th className="py-4 px-6">Jadwal & Ruang</th>
                <th className="py-4 px-6 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {classes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-gray-400 text-xs">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <BookOpen size={28} className="text-gray-300 dark:text-gray-600" />
                      <span className="font-semibold text-gray-600 dark:text-gray-300">
                        Belum ada mata pelajaran yang di-plotting untuk Anda
                      </span>
                      <span className="text-[11px] text-gray-400">
                        Anda dapat menambahkan mata pelajaran baru atau menetapkan jadwal mengajar di menu Mata Pelajaran.
                      </span>
                      <Link
                        href="/admin/mapel"
                        className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <BookOpen size={14} /> Tambah / Plotting Mapel Saya
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                classes.map((cls, i) => (
                  <tr key={i} className="hover:bg-gray-50/80 dark:hover:bg-gray-800/50 transition-colors">
                    <td className="py-4 px-6 font-bold text-gray-900 dark:text-white">{cls.name}</td>
                    <td className="py-4 px-6 text-gray-900 dark:text-white font-bold">{cls.subject}</td>
                    <td className="py-4 px-6 text-gray-600 dark:text-gray-300">{cls.students} Siswa</td>
                    <td className="py-4 px-6 text-xs text-gray-500">
                      <span className="font-semibold text-gray-800 dark:text-gray-200 block">{cls.dayTime}</span>
                      <span>{cls.room}</span>
                    </td>
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-3">
                        <Link
                          href={`/portal/guru/nilai?subjectId=${cls.id}`}
                          className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors"
                        >
                          <Award size={13} /> Input Nilai
                        </Link>
                        <Link href="/admin/cbt" className="text-purple-600 dark:text-purple-400 hover:underline font-bold text-xs inline-flex items-center gap-1">
                          CBT <ArrowRight size={12} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </main>
  );
}
