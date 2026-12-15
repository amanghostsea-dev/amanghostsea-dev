'use server'

import prisma from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/auth'
import { normalizeReligion } from '@/lib/cbt-religion'
import {
  parseJabatanList,
  serializeJabatanList,
  parseWaliKelasTargets,
  serializeWaliKelasTargets,
  hasJabatan,
  serializeTeacherIdentity,
} from '@/lib/teacher-positions'
import {
  syncTeacherWaliKelasToClasses,
  clearDeletedTeachersFromClasses,
} from '@/lib/teacher-sync-service'
import { isClassTargetMatch } from '@/lib/cbt-schedule'
import { isCorruptedStudentName } from '@/lib/bulk-student-parser'
import { isSubjectMatchingStudentReligion } from '@/lib/eraport-types'

async function reconcileStudentReligionGrades(params: {
  studentId: string;
  studentName: string;
  studentNis: string;
  studentClass?: string | null;
  religion?: string | null;
}) {
  const cleanName = params.studentName.trim();
  const cleanClass = params.studentClass?.trim() || null;
  if (!cleanName) return;

  const existingGrades = await prisma.studentGrade.findMany({
    where: {
      OR: [
        { studentId: params.studentId },
        { studentName: cleanName },
      ],
    },
    select: {
      id: true,
      assignment: true,
      midExam: true,
      finalExam: true,
      subject: {
        select: { id: true, code: true, name: true, classTarget: true },
      },
    },
  });

  const mismatchedEmptyIds = existingGrades
    .filter(
      (g) =>
        g.assignment === 0 &&
        g.midExam === 0 &&
        g.finalExam === 0 &&
        g.subject &&
        !isSubjectMatchingStudentReligion(g.subject, params.religion)
    )
    .map((g) => g.id);

  if (mismatchedEmptyIds.length > 0) {
    await prisma.studentGrade.deleteMany({
      where: { id: { in: mismatchedEmptyIds } },
    });
  }

  if (cleanClass) {
    const activeSubjects = await prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, code: true, name: true, classTarget: true },
    });
    const matchedSubjects = activeSubjects.filter(
      (s) =>
        isClassTargetMatch(s.classTarget, cleanClass) &&
        isSubjectMatchingStudentReligion(s, params.religion)
    );
    if (matchedSubjects.length > 0) {
      await prisma.studentGrade.createMany({
        data: matchedSubjects.map((s) => ({
          subjectId: s.id,
          studentId: params.studentId,
          studentName: cleanName,
          studentNis: params.studentNis,
          studentClass: cleanClass,
          assignment: 0,
          midExam: 0,
          finalExam: 0,
          finalGrade: '-',
          notes: '',
          updatedBy: 'Admin Utama',
        })),
        skipDuplicates: true,
      });
    }
  }
}

async function syncStudentIdentityAcrossRecords(params: {
  userId: string;
  previousUser: { name: string; nisn: string | null; username: string; role: string } | null;
  updatedUser: { id: string; name: string; nisn: string | null; username: string; studentClass: string | null };
}) {
  const { userId, previousUser, updatedUser } = params;
  const newName = updatedUser.name.trim();
  const newNis = updatedUser.nisn || updatedUser.username;
  const newClass = updatedUser.studentClass?.trim() || null;

  const candidateNames = Array.from(
    new Set([previousUser?.name?.trim(), newName].filter((v): v is string => Boolean(v)))
  );
  const candidateNis = Array.from(
    new Set([previousUser?.nisn?.trim(), updatedUser.nisn?.trim()].filter((v): v is string => Boolean(v)))
  );

  const matchingGrades = await prisma.studentGrade.findMany({
    where: {
      OR: [
        { studentId: userId },
        ...(candidateNames.length > 0 ? [{ studentName: { in: candidateNames } }] : []),
        ...(candidateNis.length > 0 ? [{ studentNis: { in: candidateNis } }] : []),
      ],
    },
    select: {
      id: true,
      subjectId: true,
      studentName: true,
      assignment: true,
      midExam: true,
      finalExam: true,
    },
  });

  const cleanRowBySubject = new Map<string, typeof matchingGrades[number]>();
  for (const row of matchingGrades) {
    if (row.studentName.trim().toLowerCase() === newName.toLowerCase()) {
      cleanRowBySubject.set(row.subjectId, row);
    }
  }

  const idsToDelete: string[] = [];
  const idsToRename: string[] = [];

  for (const row of matchingGrades) {
    const isExactNewName = row.studentName.trim() === newName;
    if (isExactNewName) continue;

    const isKnownPreviousName =
      previousUser?.name && row.studentName.trim().toLowerCase() === previousUser.name.trim().toLowerCase();
    if (!isKnownPreviousName && !isCorruptedStudentName(row.studentName)) {
      continue;
    }

    const existingClean = cleanRowBySubject.get(row.subjectId);
    if (existingClean) {
      const oldHasScore = row.assignment > 0 || row.midExam > 0 || row.finalExam > 0;
      const cleanHasScore =
        existingClean.assignment > 0 || existingClean.midExam > 0 || existingClean.finalExam > 0;
      if (oldHasScore && !cleanHasScore) {
        await prisma.studentGrade.update({
          where: { id: existingClean.id },
          data: {
            assignment: row.assignment,
            midExam: row.midExam,
            finalExam: row.finalExam,
          },
        });
      }
      idsToDelete.push(row.id);
    } else {
      idsToRename.push(row.id);
      cleanRowBySubject.set(row.subjectId, { ...row, studentName: newName });
    }
  }

  if (idsToDelete.length > 0) {
    await prisma.studentGrade.deleteMany({ where: { id: { in: idsToDelete } } });
  }

  if (idsToRename.length > 0) {
    await prisma.studentGrade.updateMany({
      where: { id: { in: idsToRename } },
      data: {
        studentId: userId,
        studentName: newName,
        studentNis: newNis,
        ...(newClass ? { studentClass: newClass } : {}),
      },
    });
  }

  await prisma.studentGrade.updateMany({
    where: { studentName: newName },
    data: {
      studentId: userId,
      studentNis: newNis,
      ...(newClass ? { studentClass: newClass } : {}),
    },
  });

  if (previousUser?.name && previousUser.name.trim() !== newName) {
    await prisma.examAttempt.updateMany({
      where: { studentName: previousUser.name.trim() },
      data: {
        studentName: newName,
        studentNis: newNis,
        ...(newClass ? { studentClass: newClass } : {}),
      },
    });
  }
}

export async function getUsers() {
  await requireSuperAdmin();
  return await prisma.user.findMany({
    orderBy: { createdAt: 'desc' }
  });
}

export async function createUser(data: {
  name: string;
  username: string;
  role: string;
  status: string;
  nisn?: string | null;
  nipType?: string;
  nip?: string | null;
  jabatan?: string | null;
  jabatanList?: string[];
  waliKelasTarget?: string | null;
  kaprogTarget?: string | null;
  password?: string;
  studentClass?: string | null;
  religion?: string | null;
}) {
  await requireSuperAdmin();
  try {
    const username = data.username.trim();
    const nisn = data.nisn && data.nisn.trim() !== '' ? data.nisn.trim() : null;
    const isTeacher = data.role === 'Guru' || data.role === 'Super Admin';

    if (data.role === 'Siswa' && isCorruptedStudentName(data.name)) {
      return { error: 'Nama siswa tampak tercampur format CSV/kelas/NISN/password. Harap isi hanya nama lengkap siswa.' };
    }

    // Check username uniqueness
    const existingUsername = await prisma.user.findUnique({
      where: { username }
    });
    if (existingUsername) {
      return { error: `Username "${username}" sudah digunakan oleh akun lain.` };
    }

    // Check NISN uniqueness if provided
    if (nisn) {
      const existingNisn = await prisma.user.findUnique({
        where: { nisn }
      });
      if (existingNisn) {
        return { error: `NISN "${nisn}" sudah terdaftar pada pengguna lain (${existingNisn.name}).` };
      }
    }

    const password = data.password && data.password.trim() !== ''
      ? data.password.trim()
      : (nisn || Math.random().toString(36).slice(-8));

    const normalizedJabatan = isTeacher
      ? serializeJabatanList(data.jabatanList ?? parseJabatanList(data.jabatan))
      : null;
    const isWaliKelas = isTeacher && hasJabatan(normalizedJabatan, 'Wali Kelas');
    const isKaprog = isTeacher && hasJabatan(normalizedJabatan, 'Kepala Program Keahlian');

    const normalizedWaliTarget = isWaliKelas
      ? serializeWaliKelasTargets(parseWaliKelasTargets(data.waliKelasTarget))
      : null;
    const normalizedKaprogTarget = isKaprog ? (data.kaprogTarget?.trim() || null) : null;
    const normalizedNip = isTeacher
      ? (data.nipType ? serializeTeacherIdentity(data.nipType, data.nip) : (data.nip?.trim() || null))
      : null;

    if (isWaliKelas && !normalizedWaliTarget) {
      return { error: 'Silakan pilih minimal 1 Kelas Binaan karena jabatan Wali Kelas dipilih.' };
    }

    const newUser = await prisma.user.create({
      data: {
        name: data.name.trim(),
        username,
        role: data.role,
        status: data.status,
        nisn,
        nip: normalizedNip,
        jabatan: normalizedJabatan,
        waliKelasTarget: normalizedWaliTarget,
        kaprogTarget: normalizedKaprogTarget,
        password,
        studentClass: data.role === 'Siswa' ? (data.studentClass?.trim() || null) : null,
        religion: data.role === 'Siswa' ? (data.religion?.trim() || null) : null,
      }
    });

    // Sinkronkan jabatan Wali Kelas <-> Manajemen Kelas & Rombel (2 Arah)
    if (isTeacher) {
      await syncTeacherWaliKelasToClasses({
        userId: newUser.id,
        teacherName: newUser.name,
        isWaliKelas,
        waliKelasTarget: newUser.waliKelasTarget,
      });
    }

    // Jika role Siswa dan ada kelas/jurusan, sinkronkan ke buku nilai rapor (StudentGrade) sesuai classTarget & agama
    if (data.role === 'Siswa' && data.studentClass) {
      try {
        const activeSubjects = await prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, code: true, name: true, classTarget: true },
        });
        const studentReligionValue = data.religion?.trim() || null;
        const matchedSubjects = activeSubjects.filter(
          (s) =>
            isClassTargetMatch(s.classTarget, data.studentClass!) &&
            isSubjectMatchingStudentReligion(s, studentReligionValue)
        );

        if (matchedSubjects.length > 0) {
          const subjectIds = matchedSubjects.map((s) => s.id);
          const studentNameTrimmed = data.name.trim();
          const studentNisValue = nisn || username;

          await prisma.studentGrade.createMany({
            data: subjectIds.map((subjectId) => ({
              subjectId,
              studentId: newUser.id,
              studentName: studentNameTrimmed,
              studentNis: studentNisValue,
              studentClass: data.studentClass!,
              assignment: 0,
              midExam: 0,
              finalExam: 0,
              finalGrade: '-',
              notes: '',
              updatedBy: 'Admin Utama',
            })),
            skipDuplicates: true,
          });

          await prisma.studentGrade.updateMany({
            where: {
              subjectId: { in: subjectIds },
              studentName: studentNameTrimmed,
            },
            data: {
              studentId: newUser.id,
              studentNis: studentNisValue,
              studentClass: data.studentClass,
            },
          });
        }
      } catch (gradeErr) {
        console.error('Error linking student class to StudentGrade in createUser:', gradeErr);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/jurusan');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: newUser };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { error: message };
  }
}

export async function updateUser(id: string, data: {
  name: string;
  username: string;
  role: string;
  status: string;
  nisn?: string | null;
  nipType?: string;
  nip?: string | null;
  jabatan?: string | null;
  jabatanList?: string[];
  waliKelasTarget?: string | null;
  kaprogTarget?: string | null;
  password?: string;
  studentClass?: string | null;
  religion?: string | null;
}) {
  await requireSuperAdmin();
  try {
    const username = data.username.trim();
    const nisn = data.nisn && data.nisn.trim() !== '' ? data.nisn.trim() : null;
    const isTeacher = data.role === 'Guru' || data.role === 'Super Admin';

    if (data.role === 'Siswa' && isCorruptedStudentName(data.name)) {
      return { error: 'Nama siswa tampak tercampur format CSV/kelas/NISN/password. Harap isi hanya nama lengkap siswa.' };
    }

    const previousUser = await prisma.user.findUnique({
      where: { id },
      select: { name: true, nisn: true, username: true, role: true },
    });

    // Check username uniqueness
    const existingUser = await prisma.user.findUnique({
      where: { username }
    });
    if (existingUser && existingUser.id !== id) {
      return { error: `Username "${username}" sudah digunakan oleh akun lain.` };
    }

    // Check NISN uniqueness
    if (nisn) {
      const existingNisn = await prisma.user.findUnique({
        where: { nisn }
      });
      if (existingNisn && existingNisn.id !== id) {
        return { error: `NISN "${nisn}" sudah terdaftar pada akun lain (${existingNisn.name}).` };
      }
    }

    const normalizedJabatan = isTeacher
      ? serializeJabatanList(data.jabatanList ?? parseJabatanList(data.jabatan))
      : null;
    const isWaliKelas = isTeacher && hasJabatan(normalizedJabatan, 'Wali Kelas');
    const isKaprog = isTeacher && hasJabatan(normalizedJabatan, 'Kepala Program Keahlian');

    const normalizedWaliTarget = isWaliKelas
      ? serializeWaliKelasTargets(parseWaliKelasTargets(data.waliKelasTarget))
      : null;
    const normalizedKaprogTarget = isKaprog ? (data.kaprogTarget?.trim() || null) : null;
    const normalizedNip = isTeacher
      ? (data.nipType ? serializeTeacherIdentity(data.nipType, data.nip) : (data.nip?.trim() || null))
      : null;

    if (isWaliKelas && !normalizedWaliTarget) {
      return { error: 'Silakan pilih minimal 1 Kelas Binaan karena jabatan Wali Kelas dipilih.' };
    }

    const updateData: {
      name: string;
      username: string;
      role: string;
      status: string;
      nisn: string | null;
      nip: string | null;
      jabatan: string | null;
      waliKelasTarget: string | null;
      kaprogTarget: string | null;
      password?: string;
      studentClass?: string | null;
      religion?: string | null;
    } = {
      name: data.name.trim(),
      username,
      role: data.role,
      status: data.status,
      nisn,
      nip: normalizedNip,
      jabatan: normalizedJabatan,
      waliKelasTarget: normalizedWaliTarget,
      kaprogTarget: normalizedKaprogTarget,
      studentClass: data.role === 'Siswa' ? (data.studentClass?.trim() || null) : null,
      religion: data.role === 'Siswa' ? (data.religion?.trim() || null) : null,
    };

    if (data.password && data.password.trim() !== '') {
      updateData.password = data.password.trim();
    }

    const updated = await prisma.user.update({
      where: { id },
      data: updateData
    });

    // Selalu sinkronkan Manajemen Kelas & Rombel (otomatis membersihkan jika role bukan lagi Guru / jabatan Wali Kelas dicabut)
    await syncTeacherWaliKelasToClasses({
      userId: updated.id,
      teacherName: updated.name,
      isWaliKelas,
      waliKelasTarget: updated.waliKelasTarget,
    });

    // Jika role Siswa, sinkronkan nama/NIS/kelas & kecocokan agama ke StudentGrade & ExamAttempt
    if (data.role === 'Siswa') {
      try {
        await syncStudentIdentityAcrossRecords({
          userId: updated.id,
          previousUser,
          updatedUser: {
            id: updated.id,
            name: updated.name,
            nisn: updated.nisn,
            username: updated.username,
            studentClass: updated.studentClass,
          },
        });
        await reconcileStudentReligionGrades({
          studentId: updated.id,
          studentName: updated.name,
          studentNis: updated.nisn || updated.username,
          studentClass: updated.studentClass,
          religion: updated.religion,
        });
      } catch (gradeErr) {
        console.error('Error syncing student identity in StudentGrade:', gradeErr);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/jurusan');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { error: message };
  }
}

export async function deleteUser(id: string) {
  await requireSuperAdmin();
  try {
    const user = await prisma.user.findUnique({ where: { id } });
    await prisma.user.delete({ where: { id } });

    if (user?.role === 'Guru' || user?.role === 'Super Admin') {
      await clearDeletedTeachersFromClasses([user.id], [user.name]);
    }

    // Hapus juga grade terkait jika siswa dihapus
    if (user?.role === 'Siswa') {
      try {
        await prisma.studentGrade.deleteMany({
          where: {
            OR: [
              { studentName: user.name },
              ...(user.nisn ? [{ studentNis: user.nisn }] : []),
            ]
          }
        });
      } catch { }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/jurusan');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { error: message };
  }
}

export async function deleteBulkUsers(ids: string[]) {
  const admin = await requireSuperAdmin();
  try {
    if (!ids || ids.length === 0) {
      return { error: 'Tidak ada akun yang dipilih untuk dihapus.' };
    }

    const targetUsers = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, nisn: true, role: true }
    });

    if (targetUsers.length === 0) {
      return { error: 'Data akun yang ingin dihapus tidak ditemukan.' };
    }

    // Safety: Cegah menghapus akun Super Admin yang sedang aktif digunakan saat ini
    const safeUsers = targetUsers.filter(u => !(u.role === 'Super Admin' && u.name === admin.name));
    if (safeUsers.length === 0) {
      return { error: 'Anda tidak dapat menghapus akun Super Admin yang sedang aktif digunakan.' };
    }

    const safeIds = safeUsers.map(u => u.id);
    const teacherUsers = safeUsers.filter(u => u.role === 'Guru' || u.role === 'Super Admin');
    const studentNames = safeUsers.filter(u => u.role === 'Siswa').map(u => u.name);
    const studentNisns = safeUsers.filter(u => u.role === 'Siswa' && u.nisn).map(u => u.nisn as string);

    // Hapus users dari database
    const deleteResult = await prisma.user.deleteMany({
      where: { id: { in: safeIds } }
    });

    if (teacherUsers.length > 0) {
      await clearDeletedTeachersFromClasses(
        teacherUsers.map(t => t.id),
        teacherUsers.map(t => t.name)
      );
    }

    // Hapus juga data nilai rapor jika akun siswa dihapus
    if (studentNames.length > 0 || studentNisns.length > 0) {
      try {
        await prisma.studentGrade.deleteMany({
          where: {
            OR: [
              ...(studentNames.length > 0 ? [{ studentName: { in: studentNames } }] : []),
              ...(studentNisns.length > 0 ? [{ studentNis: { in: studentNisns } }] : []),
            ]
          }
        });
      } catch (e) {
        console.error('Error cleaning up student grades in bulk delete:', e);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/jurusan');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return {
      success: true,
      deletedCount: deleteResult.count,
      skippedSelf: safeIds.length < ids.length,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Terjadi kesalahan sistem saat menghapus data massal.';
    return { error: message };
  }
}

export async function updateStudentClass(userId: string, studentClass: string) {
  await requireSuperAdmin();
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, name: true, nisn: true, username: true }
    });

    if (!user) {
      return { error: 'Pengguna tidak ditemukan.' };
    }

    if (user.role !== 'Siswa') {
      return { error: 'Hanya pengguna role Siswa yang memiliki kelas dan jurusan.' };
    }

    const trimmedClass = studentClass.trim();

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        studentClass: trimmedClass || null,
      }
    });

    // Auto-sync StudentGrade jika kelas siswa diatur
    if (trimmedClass) {
      try {
        const activeSubjects = await prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, classTarget: true },
        });

        for (const subj of activeSubjects) {
          if (subj.classTarget === 'Semua Kelas' || subj.classTarget === trimmedClass) {
            await prisma.studentGrade.upsert({
              where: {
                subjectId_studentName: {
                  subjectId: subj.id,
                  studentName: user.name,
                },
              },
              update: {
                studentNis: user.nisn || user.username,
                studentClass: trimmedClass,
              },
              create: {
                subjectId: subj.id,
                studentName: user.name,
                studentNis: user.nisn || user.username,
                studentClass: trimmedClass,
                assignment: 0,
                midExam: 0,
                finalExam: 0,
                finalGrade: '-',
                notes: '',
                updatedBy: 'Admin Utama',
              },
            });
          }
        }
      } catch (err) {
        console.error('Error syncing student grade in updateStudentClass:', err);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');

    return { success: true, user: updated };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui kelas siswa';
    return { error: msg };
  }
}

/**
 * 🕌 Update Agama Siswa Resmi (Islam, Kristen, Katolik, Hindu, Buddha, Khonghucu)
 */
export async function updateStudentReligion(userId: string, religion: string) {
  await requireSuperAdmin();
  try {
    const trimmedReligion = (religion || '').trim().toUpperCase();
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        religion: trimmedReligion && trimmedReligion !== 'ALL' ? trimmedReligion : null,
      },
    });

    if (updated.role === 'Siswa') {
      try {
        await reconcileStudentReligionGrades({
          studentId: updated.id,
          studentName: updated.name,
          studentNis: updated.nisn || updated.username,
          studentClass: updated.studentClass,
          religion: updated.religion,
        });
      } catch (gradeErr) {
        console.error('Error reconciling grades after religion update:', gradeErr);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    revalidatePath('/ujian');

    return { success: true, user: updated };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui agama siswa';
    return { error: msg };
  }
}

export async function updateBulkStudentsClass(userIds: string[], studentClass: string) {
  await requireSuperAdmin();
  try {
    if (!userIds || userIds.length === 0) {
      return { error: 'Tidak ada akun siswa yang dipilih.' };
    }

    const trimmedClass = studentClass.trim();
    if (!trimmedClass) {
      return { error: 'Kelas dan jurusan wajib dipilih.' };
    }

    // Hanya update user dengan role 'Siswa'
    const studentUsers = await prisma.user.findMany({
      where: {
        id: { in: userIds },
        role: 'Siswa',
      },
      select: { id: true, name: true, nisn: true, username: true }
    });

    if (studentUsers.length === 0) {
      return { error: 'Tidak ada akun siswa valid di antara akun yang dipilih.' };
    }

    const targetIds = studentUsers.map(u => u.id);

    await prisma.user.updateMany({
      where: { id: { in: targetIds } },
      data: {
        studentClass: trimmedClass,
      }
    });

    // Auto-sync StudentGrade jika kelas diatur
    try {
      const activeSubjects = await prisma.subject.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, classTarget: true },
      });

      for (const subj of activeSubjects) {
        if (subj.classTarget === 'Semua Kelas' || subj.classTarget === trimmedClass) {
          for (const u of studentUsers) {
            await prisma.studentGrade.upsert({
              where: {
                subjectId_studentName: {
                  subjectId: subj.id,
                  studentName: u.name,
                },
              },
              update: {
                studentNis: u.nisn || u.username,
                studentClass: trimmedClass,
              },
              create: {
                subjectId: subj.id,
                studentName: u.name,
                studentNis: u.nisn || u.username,
                studentClass: trimmedClass,
                assignment: 0,
                midExam: 0,
                finalExam: 0,
                finalGrade: '-',
                notes: '',
                updatedBy: 'Admin Utama',
              },
            });
          }
        }
      }
    } catch (err) {
      console.error('Error syncing student grades in bulk update:', err);
    }

    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');

    return { success: true, count: studentUsers.length };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Gagal memperbarui kelas siswa massal';
    return { error: msg };
  }
}

// Helper: Generator password acak bersih (menghindari karakter ambigu seperti 0, O, 1, l, I)
function generateCleanRandomPassword(length = 8): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export interface BulkStudentItem {
  name: string;
  nisn: string;
  username?: string;
  password?: string;
  studentClass?: string;
  religion?: string;
}

export async function createBulkStudents(
  students: BulkStudentItem[],
  options?: {
    defaultPassword?: string;
    useNisnAsPassword?: boolean;
    generateRandomPassword?: boolean;
    useNisnAsUsername?: boolean;
    studentClass?: string;
    religion?: string;
  }
) {
  await requireSuperAdmin();
  try {
    if (!students || students.length === 0) {
      return { error: 'Tidak ada data siswa yang dikirimkan.' };
    }

    const defaultPwd = options?.defaultPassword?.trim() || 'siswa123';
    const useNisnAsPassword = !!options?.useNisnAsPassword;
    const generateRandomPassword = !!options?.generateRandomPassword;
    const useNisnAsUsername = options?.useNisnAsUsername ?? true;
    const fallbackClass = options?.studentClass?.trim() || 'XI TJKT 1';
    const fallbackReligion = options?.religion?.trim() || 'ISLAM';

    // Fetch existing users to check duplicates quickly in memory
    const existingUsers = await prisma.user.findMany({
      select: { username: true, nisn: true }
    });
    const takenUsernames = new Set(existingUsers.map(u => u.username.toLowerCase()));
    const takenNisns = new Set(existingUsers.filter(u => u.nisn).map(u => u.nisn!.toLowerCase()));

    type CreatedStudentRow = Awaited<ReturnType<typeof prisma.user.create>> & {
      studentClass: string;
      religion: string;
    };
    const createdUsers: CreatedStudentRow[] = [];
    const skipped: { name: string; nisn: string; reason: string }[] = [];
    const errors: string[] = [];

    // Track duplicates inside the current batch
    const batchUsernames = new Set<string>();
    const batchNisns = new Set<string>();

    for (let i = 0; i < students.length; i++) {
      const s = students[i];
      const name = s.name?.trim();
      const nisn = s.nisn?.toString().trim();
      const assignedClass = s.studentClass?.trim() || fallbackClass;

      const rawReligion = (s.religion?.trim() || fallbackReligion).toUpperCase();
      const normRel = normalizeReligion(rawReligion);
      const assignedReligion = normRel !== 'ALL' ? normRel : 'ISLAM';

      if (!name) {
        skipped.push({ name: s.name || `Baris ${i + 1}`, nisn: nisn || '-', reason: 'Nama siswa wajib diisi' });
        continue;
      }

      if (isCorruptedStudentName(name)) {
        skipped.push({
          name,
          nisn: nisn || '-',
          reason: 'Nama tampak tercampur format CSV/kelas/NISN/password. Periksa pemisah kolom sebelum impor.',
        });
        continue;
      }

      if (!nisn) {
        skipped.push({ name, nisn: '-', reason: 'NISN siswa wajib diisi' });
        continue;
      }

      const lowerNisn = nisn.toLowerCase();
      if (takenNisns.has(lowerNisn) || batchNisns.has(lowerNisn)) {
        skipped.push({ name, nisn, reason: 'NISN sudah terdaftar di sistem atau duplikat dalam daftar' });
        continue;
      }

      let username = s.username?.trim();
      if (!username || useNisnAsUsername) {
        username = nisn;
      }

      const lowerUsername = username.toLowerCase();
      if (takenUsernames.has(lowerUsername) || batchUsernames.has(lowerUsername)) {
        skipped.push({ name, nisn, reason: `Username "${username}" sudah digunakan` });
        continue;
      }

      let password = s.password?.trim();
      if (!password) {
        if (generateRandomPassword) {
          password = generateCleanRandomPassword(8);
        } else if (useNisnAsPassword) {
          password = nisn;
        } else {
          password = defaultPwd;
        }
      }

      try {
        const created = await prisma.user.create({
          data: {
            name,
            username,
            nisn,
            password,
            role: 'Siswa',
            status: 'Aktif',
            studentClass: assignedClass,
            religion: assignedReligion,
          }
        });
        createdUsers.push({
          ...created,
          studentClass: assignedClass,
          religion: assignedReligion,
        });
        takenUsernames.add(lowerUsername);
        takenNisns.add(lowerNisn);
        batchUsernames.add(lowerUsername);
        batchNisns.add(lowerNisn);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Database error';
        errors.push(`Gagal menyimpan ${name} (${nisn}): ${msg}`);
      }
    }

    // Auto-sync StudentGrade untuk siswa yang baru dibuat massal sesuai kelas & agama masing-masing
    if (createdUsers.length > 0) {
      try {
        const activeSubjects = await prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, code: true, name: true, classTarget: true, teacherName: true },
        });

        if (activeSubjects.length > 0) {
          const gradesData: Array<{
            subjectId: string;
            studentId: string;
            studentName: string;
            studentNis: string;
            studentClass: string;
            assignment: number;
            midExam: number;
            finalExam: number;
            finalGrade: string;
            notes: string;
            updatedBy: string;
          }> = [];
          for (const u of createdUsers) {
            for (const subj of activeSubjects) {
              if (!isClassTargetMatch(subj.classTarget, u.studentClass)) continue;
              if (!isSubjectMatchingStudentReligion(subj, u.religion)) continue;
              gradesData.push({
                subjectId: subj.id,
                studentId: u.id,
                studentName: u.name,
                studentNis: u.nisn || u.username,
                studentClass: u.studentClass,
                assignment: 0,
                midExam: 0,
                finalExam: 0,
                finalGrade: '-',
                notes: '',
                updatedBy: 'Admin Utama',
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
        console.error('Error auto-syncing grades for bulk students:', gradeBulkErr);
      }
    }

    revalidatePath('/admin/users');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/admin/cbt');
    return {
      success: true,
      totalSubmitted: students.length,
      createdCount: createdUsers.length,
      skippedCount: skipped.length,
      skipped,
      errors,
      createdUsers,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { error: message };
  }
}
