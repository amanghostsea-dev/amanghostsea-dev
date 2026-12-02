import { cookies } from 'next/headers';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import ProctorScheduleClient, { AssignedExamItem } from './ProctorScheduleClient';
import { isExamTokenActive } from '@/lib/cbt-schedule';
import {
  cleanTeacherIdentityName,
  evaluateProctorRoomAccess,
  isSameTeacherIdentity,
} from '@/lib/cbt-susulan';
import { findBestSubjectMatch } from '@/lib/subject-code';

export const dynamic = 'force-dynamic';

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

  const activeSubjects = !isSuperAdmin
    ? await prisma.subject.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, code: true, name: true, classTarget: true, status: true, teacherName: true },
      })
    : [];

  const teacherSubjects = activeSubjects.filter((s) =>
    isSameTeacherIdentity(currentUser, s.teacherName)
  );
  const teacherSubjectNames = Array.from(new Set(teacherSubjects.map((s) => s.name.trim()).filter(Boolean)));

  // If Super Admin, fetch all exams so they can supervise any room as Chief Proctor.
  // If regular teacher / proctor, fetch plotted proctor exams + susulan-active exams taught by this teacher.
  let whereCondition: Prisma.ExamWhereInput;
  if (isSuperAdmin) {
    whereCondition = {};
  } else {
    const proctorConditions: Prisma.ExamWhereInput[] = [];
    if (currentUser.id) {
      proctorConditions.push({ proctorId: currentUser.id });
      proctorConditions.push({ proctor2Id: currentUser.id });
    }

    const baseName = cleanTeacherIdentityName(currentUser.name);

    if (currentUser.name && currentUser.name !== 'Guru Pengawas') {
      proctorConditions.push({ proctorName: { equals: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctorName: { contains: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { equals: currentUser.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { contains: currentUser.name, mode: 'insensitive' } });
      // Kandidat mapel sendiri untuk dicek elijibilitas Susulan-nya di bawah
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

    if (teacherSubjectNames.length > 0) {
      proctorConditions.push({
        susulanActive: true,
        subject: { in: teacherSubjectNames, mode: 'insensitive' },
      });
    }

    if (proctorConditions.length > 0) {
      whereCondition = { OR: proctorConditions };
    } else {
      whereCondition = { id: '__UNASSIGNED_NO_EXAMS__' };
    }
  }

  const rawExams = await prisma.exam.findMany({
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

  // Terapkan aturan akses ketat: Guru Mapel (non-pengawas plotting) hanya muncul saat Sesi Susulan aktif!
  const now = new Date();
  const visibleExams = rawExams
    .map((ex) => {
      if (isSuperAdmin) {
        return { ...ex, proctorAccessRole: 'ADMIN' as const };
      }

      const isAssignedProctor =
        isSameTeacherIdentity(currentUser, ex.proctorName, ex.proctorId) ||
        isSameTeacherIdentity(currentUser, ex.proctor2Name, ex.proctor2Id);
      const isAuthor = isSameTeacherIdentity(currentUser, ex.authorName);
      const matchedSub = findBestSubjectMatch(activeSubjects, ex.subject, ex.classTarget);
      const matchedSubRow = matchedSub
        ? activeSubjects.find((s) => s.id === matchedSub.id)
        : null;
      const isSubjectTeacher = Boolean(
        matchedSubRow && isSameTeacherIdentity(currentUser, matchedSubRow.teacherName)
      );
      const isSusulanSessionActive = isExamTokenActive(ex, now).isSusulan;

      const access = evaluateProctorRoomAccess({
        isSuperAdmin,
        isAssignedProctor,
        isSubjectTeacherOrAuthor: isAuthor || isSubjectTeacher,
        isSusulanSessionActive,
      });

      if (!access.allowed) return null;
      return { ...ex, proctorAccessRole: access.role };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <ProctorScheduleClient
      exams={visibleExams as unknown as AssignedExamItem[]}
      currentUser={currentUser}
    />
  );
}

