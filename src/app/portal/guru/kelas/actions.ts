'use server';

import prisma from '@/lib/prisma';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { isClassTargetMatch } from '@/lib/cbt-schedule';
import { isSubjectMatchingStudentReligion } from '@/lib/eraport-types';

async function requireGuruOrAdmin() {
  const cookieStore = await cookies();
  const role = cookieStore.get('auth_token')?.value;
  const name = cookieStore.get('auth_name')?.value || 'Guru';

  if (!role || (role !== 'Guru' && role !== 'Super Admin')) {
    throw new Error('Akses ditolak: Hanya Guru atau Super Admin yang diizinkan.');
  }

  return { role, name };
}

export async function createStudentByGuru(data: {
  name: string;
  nisn?: string | null;
  username?: string | null;
  password?: string | null;
  studentClass?: string | null;
}) {
  await requireGuruOrAdmin();

  try {
    const name = data.name.trim();
    if (!name) {
      return { error: 'Nama lengkap siswa wajib diisi.' };
    }

    const nisn = data.nisn && data.nisn.trim() !== '' ? data.nisn.trim() : null;
    let username = data.username && data.username.trim() !== '' ? data.username.trim() : '';

    if (!username) {
      if (nisn) {
        username = nisn;
      } else {
        username = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) + Math.floor(1000 + Math.random() * 9000);
      }
    }

    // Periksa apakah username sudah digunakan
    const existingUsername = await prisma.user.findUnique({
      where: { username },
    });
    if (existingUsername) {
      return { error: `Username "${username}" sudah digunakan oleh akun lain.` };
    }

    // Periksa apakah NISN sudah digunakan
    if (nisn) {
      const existingNisn = await prisma.user.findUnique({
        where: { nisn },
      });
      if (existingNisn) {
        return { error: `NISN "${nisn}" sudah terdaftar atas nama ${existingNisn.name}.` };
      }
    }

    const password = data.password && data.password.trim() !== ''
      ? data.password.trim()
      : (nisn || '123456');

    const newStudent = await prisma.user.create({
      data: {
        name,
        username,
        nisn,
        role: 'Siswa',
        status: 'Aktif',
        password,
        studentClass: data.studentClass?.trim() || null,
      },
    });

    // Otomatis sinkronkan buku nilai siswa baru secara cepat sesuai kelas & agama
    try {
      const activeSubjects = await prisma.subject.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, code: true, name: true, classTarget: true, teacherName: true },
      });
      const assignedClass = data.studentClass?.trim() || '';
      const matchedSubjects = activeSubjects.filter(
        (subj) =>
          (!assignedClass || isClassTargetMatch(subj.classTarget, assignedClass)) &&
          isSubjectMatchingStudentReligion(subj, newStudent.religion)
      );

      if (matchedSubjects.length > 0) {
        await prisma.studentGrade.createMany({
          data: matchedSubjects.map((subj) => ({
            subjectId: subj.id,
            studentId: newStudent.id,
            studentName: name,
            studentNis: nisn || username,
            studentClass: assignedClass || subj.classTarget || 'XI TJKT 1',
            assignment: 0,
            midExam: 0,
            finalExam: 0,
            finalGrade: '-',
            notes: '',
            updatedBy: subj.teacherName || 'Admin',
          })),
          skipDuplicates: true,
        });
      }
    } catch (gradeErr) {
      console.warn('Non-fatal grade seed error for new student:', gradeErr);
    }

    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/admin/users');
    revalidatePath('/admin/mapel');

    return {
      success: true,
      data: {
        id: newStudent.id,
        name: newStudent.name,
        username: newStudent.username,
        nisn: newStudent.nisn,
        role: newStudent.role,
        status: newStudent.status,
        studentClass: newStudent.studentClass,
        createdAt: newStudent.createdAt.toISOString(),
      },
    };
  } catch (error: unknown) {
    console.error('Error creating student by guru:', error);
    const message = error instanceof Error ? error.message : 'Gagal menambahkan data siswa';
    return { error: message };
  }
}

export async function importStudentsByGuru(
  studentsData: { name: string; nisn?: string; username?: string; password?: string; studentClass?: string }[],
  defaultClass: string = 'XI TJKT 1'
) {
  await requireGuruOrAdmin();

  try {
    let successCount = 0;
    const errors: string[] = [];
    const createdStudents: { name: string; nisnOrUser: string; studentClass: string }[] = [];

    for (const item of studentsData) {
      const name = item.name?.trim();
      if (!name) continue;

      const nisn = item.nisn?.trim() || null;
      let username = item.username?.trim() || '';
      if (!username) {
        username = nisn || (name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) + Math.floor(1000 + Math.random() * 9000));
      }

      // Check existence
      const exists = await prisma.user.findFirst({
        where: {
          OR: [
            { username },
            ...(nisn ? [{ nisn }] : []),
          ],
        },
      });

      if (exists) {
        errors.push(`Siswa "${name}" (${nisn || username}) dilewati karena sudah ada.`);
        continue;
      }

      const password = item.password?.trim() || (nisn || '123456');
      const assignedClass = item.studentClass?.trim() || defaultClass.trim() || 'XI TJKT 1';

      await prisma.user.create({
        data: {
          name,
          username,
          nisn,
          role: 'Siswa',
          status: 'Aktif',
          password,
          studentClass: assignedClass,
        },
      });

      createdStudents.push({
        name,
        nisnOrUser: nisn || username,
        studentClass: assignedClass,
      });
      successCount++;
    }

    // Bulk create grades for all created students sesuai kelas & agama
    if (createdStudents.length > 0) {
      try {
        const activeSubjects = await prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, code: true, name: true, classTarget: true, teacherName: true },
        });

        if (activeSubjects.length > 0) {
          const gradesData = [];
          for (const st of createdStudents) {
            for (const subj of activeSubjects) {
              if (!isClassTargetMatch(subj.classTarget, st.studentClass)) continue;
              if (!isSubjectMatchingStudentReligion(subj, null)) continue;
              gradesData.push({
                subjectId: subj.id,
                studentName: st.name,
                studentNis: st.nisnOrUser,
                studentClass: st.studentClass || subj.classTarget || 'XI TJKT 1',
                assignment: 0,
                midExam: 0,
                finalExam: 0,
                finalGrade: '-',
                notes: '',
                updatedBy: subj.teacherName || 'Admin',
              });
            }
          }

          if (gradesData.length > 0) {
            await prisma.studentGrade.createMany({
              data: gradesData,
              skipDuplicates: true,
            });
          }
        }
      } catch (gradeBulkErr) {
        console.warn('Non-fatal bulk grade creation error:', gradeBulkErr);
      }
    }

    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');

    return { success: true, count: successCount, errors };
  } catch (error) {
    console.error('Error importing students by guru:', error);
    return { error: 'Gagal memproses impor siswa massal.' };
  }
}

export async function updateStudentByGuru(data: {
  id: string;
  name: string;
  nisn?: string | null;
  studentClass?: string | null;
}) {
  await requireGuruOrAdmin();

  try {
    const name = data.name.trim();
    if (!name) {
      return { error: 'Nama siswa tidak boleh kosong.' };
    }

    const nisn = data.nisn && data.nisn.trim() !== '' ? data.nisn.trim() : null;
    const studentClass = data.studentClass?.trim() || null;

    // Periksa keunikan NISN jika diisi
    if (nisn) {
      const existing = await prisma.user.findFirst({
        where: {
          nisn,
          NOT: { id: data.id },
        },
      });
      if (existing) {
        return { error: `NISN "${nisn}" sudah digunakan oleh siswa ${existing.name}.` };
      }
    }

    const prevUser = await prisma.user.findUnique({
      where: { id: data.id },
      select: { name: true, nisn: true },
    });

    const updated = await prisma.user.update({
      where: { id: data.id },
      data: {
        name,
        nisn,
        studentClass,
      },
    });

    // Sinkronkan ke studentGrade
    if (studentClass && prevUser) {
      try {
        await prisma.studentGrade.updateMany({
          where: {
            OR: [
              { studentName: prevUser.name },
              ...(prevUser.nisn ? [{ studentNis: prevUser.nisn }] : []),
            ],
          },
          data: {
            studentName: name,
            studentNis: nisn || undefined,
            studentClass: studentClass,
          },
        });
      } catch (e) {
        console.warn('Non-fatal grade sync error:', e);
      }
    }

    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');

    return {
      success: true,
      data: {
        id: updated.id,
        name: updated.name,
        username: updated.username,
        nisn: updated.nisn,
        role: updated.role,
        status: updated.status,
        studentClass: updated.studentClass,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  } catch (error) {
    console.error('Error updating student by guru:', error);
    return { error: 'Gagal memperbarui data siswa.' };
  }
}
