'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { computeSmartReportScore, computeGradePredicate, cleanupLegacyDummyAssignments, DUMMY_TEACHER_KEYWORDS } from '@/lib/subject-seed';
import { findBestSubjectMatch } from '@/lib/subject-code';

export async function createAssignment(data: {
  title: string;
  subject: string;
  classTarget: string;
  description: string;
  deadline: string;
  fileUrl?: string;
  authorName?: string;
}) {
  try {
    const cookieStore = await cookies();
    const authRole = cookieStore.get('auth_token')?.value;
    const authName = cookieStore.get('auth_name')?.value;
    const authUser = cookieStore.get('auth_user')?.value;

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

    const resolvedAuthor =
      data.authorName?.trim() && !DUMMY_TEACHER_KEYWORDS.includes(data.authorName.trim())
        ? data.authorName.trim()
        : dbUser?.name || authName || (authRole === 'Super Admin' ? 'Admin Utama' : 'Guru Pengampu');

    const assignment = await prisma.assignment.create({
      data: {
        title: data.title,
        subject: data.subject,
        classTarget: data.classTarget || 'Semua Kelas',
        description: data.description,
        deadline: new Date(data.deadline),
        fileUrl: data.fileUrl?.trim() || null,
        status: 'ACTIVE',
        authorName: resolvedAuthor,
      },
    });

    revalidatePath('/admin/tugas');
    revalidatePath('/portal/siswa/tugas');
    revalidatePath('/portal/siswa');
    return { success: true, data: assignment };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function updateAssignment(
  id: string,
  data: {
    title?: string;
    subject?: string;
    classTarget?: string;
    description?: string;
    deadline?: string;
    fileUrl?: string;
    status?: string;
    authorName?: string;
  }
) {
  try {
    const updated = await prisma.assignment.update({
      where: { id },
      data: {
        ...(data.title && { title: data.title }),
        ...(data.subject && { subject: data.subject }),
        ...(data.classTarget && { classTarget: data.classTarget }),
        ...(data.description && { description: data.description }),
        ...(data.deadline && { deadline: new Date(data.deadline) }),
        ...(data.fileUrl !== undefined && { fileUrl: data.fileUrl?.trim() || null }),
        ...(data.status && { status: data.status }),
        ...(data.authorName && { authorName: data.authorName }),
      },
    });

    revalidatePath('/admin/tugas');
    revalidatePath(`/admin/tugas/${id}`);
    revalidatePath('/portal/siswa/tugas');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteAssignment(id: string) {
  try {
    await prisma.assignment.delete({ where: { id } });
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/siswa/tugas');
    revalidatePath('/portal/siswa');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function purgeDummyAssignments() {
  try {
    await cleanupLegacyDummyAssignments();
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/siswa/tugas');
    revalidatePath('/portal/siswa');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function gradeSubmission(
  submissionId: string,
  assignmentId: string,
  grade: number,
  feedback?: string
) {
  try {
    const updated = await prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        grade: Number(grade),
        feedback: feedback || null,
        status: 'GRADED',
      },
    });

    // 🎓 Otomatis sinkronkan nilai tugas guru ke Rapor / Transkrip Nilai Siswa (StudentGrade)
    try {
      const assignment = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        select: { subject: true, classTarget: true, authorName: true },
      });

      if (assignment && updated.studentName) {
        const allSubjects = await prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, code: true, name: true, classTarget: true, status: true },
        });
        const subject = findBestSubjectMatch(
          allSubjects,
          assignment.subject,
          updated.studentClass || assignment.classTarget
        );

        if (subject) {
          // Hitung rata-rata nilai seluruh tugas siswa pada mapel ini
          const studentSubmissions = await prisma.assignmentSubmission.findMany({
            where: {
              studentName: updated.studentName,
              status: 'GRADED',
              grade: { not: null },
              assignment: {
                subject: assignment.subject,
              },
            },
            select: { grade: true },
          });

          const totalGraded = studentSubmissions.length;
          const avgAssignmentGrade = totalGraded > 0
            ? Math.round(studentSubmissions.reduce((acc, curr) => acc + (curr.grade || 0), 0) / totalGraded)
            : Number(grade);

          const existingGrade = await prisma.studentGrade.findUnique({
            where: {
              subjectId_studentName: {
                subjectId: subject.id,
                studentName: updated.studentName,
              },
            },
          });

          const midExam = existingGrade?.midExam || 0;
          const finalExam = existingGrade?.finalExam || 0;
          const finalScore = computeSmartReportScore(avgAssignmentGrade, midExam, finalExam);
          const finalGradeLetter = computeGradePredicate(finalScore);

          await prisma.studentGrade.upsert({
            where: {
              subjectId_studentName: {
                subjectId: subject.id,
                studentName: updated.studentName,
              },
            },
            update: {
              assignment: avgAssignmentGrade,
              finalGrade: finalGradeLetter,
              updatedBy: assignment.authorName || 'Guru Pengampu',
              updatedAt: new Date(),
            },
            create: {
              subjectId: subject.id,
              studentName: updated.studentName,
              studentNis: updated.studentNis,
              studentClass: updated.studentClass || subject.classTarget,
              assignment: avgAssignmentGrade,
              midExam: 0,
              finalExam: 0,
              finalGrade: finalGradeLetter,
              notes: 'Nilai tugas tersinkronisasi otomatis dari penilaian guru.',
              updatedBy: assignment.authorName || 'Guru Pengampu',
            },
          });
        }
      }
    } catch (syncErr) {
      console.error('Error auto-syncing assignment grade to StudentGrade:', syncErr);
    }

    revalidatePath(`/admin/tugas/${assignmentId}`);
    revalidatePath('/portal/siswa/tugas');
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    return { success: true, data: updated };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteSubmission(submissionId: string, assignmentId: string) {
  try {
    await prisma.assignmentSubmission.delete({ where: { id: submissionId } });
    revalidatePath(`/admin/tugas/${assignmentId}`);
    revalidatePath('/portal/siswa/tugas');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}
