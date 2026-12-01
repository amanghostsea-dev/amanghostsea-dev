import { Suspense } from 'react';
import prisma from '@/lib/prisma';
import { cookies } from 'next/headers';
import CbtDashboard from './CbtDashboard';
import { getDynamicClassTargets } from '@/lib/jurusan-service';
import { getKopSuratConfig, getCbtTimezone } from '@/lib/settings';
import { getGlobalSuspendedStudentsAction } from './actions';

export const dynamic = 'force-dynamic';

function cleanTeacherBaseName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/(,\s*(s\.pd|s\.kom|s\.sos|s\.ap|s\.th|s\.pd\.i|s\.sos\.i|m\.pd|m\.kom|m\.m|m\.si)\.?[a-z]*)/gi, '')
    .replace(/^(drs\.|dra\.|dr\.|h\.|hj\.)\s*/gi, '')
    .trim();
}

export default async function AdminCbtPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const sp = searchParams ? await searchParams : undefined;
  const initialTab = sp?.tab === 'jadwal' 
    ? 'schedule' 
    : sp?.tab === 'laporan' 
    ? 'reports' 
    : sp?.tab === 'pengawas' || sp?.tab === 'proctors'
    ? 'proctors'
    : sp?.tab === 'suspend' || sp?.tab === 'suspensi'
    ? 'suspend'
    : sp?.tab === 'logins' || sp?.tab === 'login' || sp?.tab === 'presensi'
    ? 'logins'
    : sp?.tab === 'backup' || sp?.tab === 'cadangan'
    ? 'backup'
    : 'exams';

  const cookieStore = await cookies();
  const rawUserName = cookieStore.get('auth_name')?.value || 'Guru Mapel';
  const rawAuthUser = cookieStore.get('auth_user')?.value || '';
  const userRole = cookieStore.get('auth_token')?.value || 'Guru';

  let userName = rawUserName;
  let authUser = rawAuthUser;
  try { userName = decodeURIComponent(rawUserName).trim(); } catch {}
  try { authUser = decodeURIComponent(rawAuthUser).trim(); } catch {}

  const adminRoles = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'];
  const isSuperAdmin = adminRoles.includes(userRole);
  const cleanUserName = userName.trim();
  const baseName = cleanTeacherBaseName(cleanUserName);

  // Ambil identitas pengguna lengkap dari database untuk matching ID pengawas yang 100% presisi
  let resolvedUser: any = null;
  if (authUser || cleanUserName) {
    try {
      resolvedUser = await prisma.user.findFirst({
        where: {
          OR: [
            ...(authUser ? [{ username: { equals: authUser, mode: 'insensitive' as const } }] : []),
            ...(cleanUserName ? [{ name: { equals: cleanUserName, mode: 'insensitive' as const } }] : []),
            ...(cleanUserName ? [{ name: { contains: cleanUserName, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: { id: true, name: true, username: true, role: true },
      });
    } catch {}
  }

  // Filter paket ujian:
  // - Admin Utama (Super Admin): melihat SELURUH paket ujian sekolah untuk monitoring & kontrol penuh.
  // - Guru Mapel: melihat paket ujian miliknya sendiri (berdasarkan authorName),
  //   serta ujian di mana guru tersebut ditugaskan sebagai pengawas (proctorId / proctorName) untuk tab pengawasan.
  const examWhereClause = isSuperAdmin
    ? undefined
    : {
        OR: [
          ...(resolvedUser?.id ? [
            { proctorId: resolvedUser.id },
            { proctor2Id: resolvedUser.id }
          ] : []),
          { authorName: { equals: cleanUserName, mode: 'insensitive' as const } },
          { authorName: { contains: cleanUserName, mode: 'insensitive' as const } },
          { proctorName: { equals: cleanUserName, mode: 'insensitive' as const } },
          { proctorName: { contains: cleanUserName, mode: 'insensitive' as const } },
          { proctor2Name: { equals: cleanUserName, mode: 'insensitive' as const } },
          { proctor2Name: { contains: cleanUserName, mode: 'insensitive' as const } },
          ...(baseName && baseName.length >= 3 ? [
            { authorName: { contains: baseName, mode: 'insensitive' as const } },
            { proctorName: { contains: baseName, mode: 'insensitive' as const } },
            { proctor2Name: { contains: baseName, mode: 'insensitive' as const } },
          ] : []),
        ],
      };

  const [exams, classTargets, subjects, kopSuratConfig, teachers, cbtTimezone, suspendedStudentsRes] = await Promise.all([
    prisma.exam.findMany({
      where: examWhereClause,
      include: {
        _count: {
          select: {
            questions: true,
            attempts: true,
          },
        },
        attempts: {
          select: {
            id: true,
            studentName: true,
            studentNis: true,
            studentClass: true,
            score: true,
            totalQuestions: true,
            totalCorrect: true,
            status: true,
            tabSwitchCount: true,
            extraTimeMinutes: true,
            isBlocked: true,
            proctorNotes: true,
            startedAt: true,
            submittedAt: true,
          },
          orderBy: { submittedAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    getDynamicClassTargets(),
    prisma.subject.findMany({
      select: { id: true, name: true, kkm: true, classTarget: true, teacherName: true },
      orderBy: { name: 'asc' },
    }),
    getKopSuratConfig(),
    prisma.user.findMany({
      where: {
        role: { in: ['Guru', 'Super Admin', 'Admin Utama'] },
        status: 'Aktif',
      },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        nisn: true,
        nip: true,
      },
      orderBy: { name: 'asc' },
    }),
    getCbtTimezone(),
    isSuperAdmin ? getGlobalSuspendedStudentsAction() : Promise.resolve({ success: true, data: [] }),
  ]);

  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-400">Memuat Smart CBT...</div>}>
      <CbtDashboard 
        exams={exams} 
        currentUser={{ 
          id: resolvedUser?.id || '',
          name: resolvedUser?.name || cleanUserName, 
          username: resolvedUser?.username || authUser,
          role: resolvedUser?.role || userRole 
        }} 
        initialTab={initialTab}
        dynamicClassPresets={classTargets}
        dynamicSubjectPresets={Array.from(new Set(subjects.map(s => s.name)))}
        subjectsWithKkm={subjects}
        kopSuratConfig={kopSuratConfig}
        teachers={teachers}
        initialTimezone={cbtTimezone}
        initialSuspendedStudents={suspendedStudentsRes.data || []}
      />
    </Suspense>
  );
}
