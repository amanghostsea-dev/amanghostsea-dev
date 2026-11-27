import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import ProctorScheduleClient, { AssignedExamItem } from './ProctorScheduleClient';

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

export default async function ProctorSchedulePage() {
  const cookieStore = await cookies();
  const rawAuthName = cookieStore.get('auth_name')?.value || '';
  const rawAuthUser = cookieStore.get('auth_user')?.value || '';
  const authToken = cookieStore.get('auth_token')?.value || '';

  let authName = rawAuthName;
  let authUser = rawAuthUser;
  try { authName = decodeURIComponent(rawAuthName).trim(); } catch {}
  try { authUser = decodeURIComponent(rawAuthUser).trim(); } catch {}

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
    } catch (e) {
      console.error('Error fetching user for proctoring:', e);
    }
  }

  const adminRoles = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'];
  const isSuperAdmin = adminRoles.includes(currentUser.role) || adminRoles.includes(authToken);

  // If Super Admin, fetch all exams so they can supervise any room as Chief Proctor
  // If regular teacher / proctor, STRICTLY filter ONLY the exams plotted to them by Admin Utama
  let whereCondition: any;
  if (isSuperAdmin) {
    whereCondition = {};
  } else {
    const proctorConditions: any[] = [];
    if (currentUser.id) {
      proctorConditions.push({ proctorId: currentUser.id });
      proctorConditions.push({ proctor2Id: currentUser.id });
    }

    const baseName = cleanTeacherBaseName(currentUser.name);

    if (currentUser.name && currentUser.name !== 'Guru Pengawas') {
      proctorConditions.push({ proctorName: { equals: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctorName: { contains: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { equals: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { contains: currentUser.name, mode: 'insensitive' } });
      // Juga tampilkan ujian yang diampu / dibuat oleh guru ybs
      proctorConditions.push({ authorName: { equals: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ authorName: { contains: currentUser.name, mode: 'insensitive' } });

      if (baseName && baseName.length >= 3 && baseName !== currentUser.name.toLowerCase()) {
        proctorConditions.push({ proctorName: { contains: baseName, mode: 'insensitive' } });
        proctorConditions.push({ proctor2Name: { contains: baseName, mode: 'insensitive' } });
        proctorConditions.push({ authorName: { contains: baseName, mode: 'insensitive' } });
      }
    }

    if (currentUser.username && currentUser.username !== 'pengawas') {
      proctorConditions.push({ proctorName: { contains: currentUser.username, mode: 'insensitive' } });
      proctorConditions.push({ authorName: { contains: currentUser.username, mode: 'insensitive' } });
    }

    // Only matches if teacher was specifically plotted by Admin Utama
    if (proctorConditions.length > 0) {
      whereCondition = { OR: proctorConditions };
    } else {
      whereCondition = { id: '__UNASSIGNED_NO_EXAMS__' };
    }
  }

  const exams = await prisma.exam.findMany({
    where: whereCondition,
    include: {
      _count: {
        select: {
          questions: true,
          attempts: true,
        },
      },
    },
    orderBy: [
      { startTime: 'asc' },
      { createdAt: 'desc' },
    ],
  });

  return (
    <ProctorScheduleClient
      exams={exams as any}
      currentUser={currentUser}
    />
  );
}

