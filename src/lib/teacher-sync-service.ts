import prisma from './prisma';
import { getManagedClasses, saveManagedClasses, SchoolClassItem } from './kelas-service';
import {
  parseJabatanList,
  serializeJabatanList,
  parseWaliKelasTargets,
  serializeWaliKelasTargets,
} from './teacher-positions';

/**
 * Sinkronisasi 2 Arah: Dari Profil User (Jabatan Wali Kelas) -> Manajemen Kelas & Rombel (academic_classes)
 * Sekaligus memastikan tidak ada 2 guru berbeda yang mengklaim menjadi Wali Kelas di kelas yang sama.
 */
export async function syncTeacherWaliKelasToClasses(params: {
  userId: string;
  teacherName: string;
  isWaliKelas: boolean;
  waliKelasTarget?: string | null;
}) {
  const { userId, teacherName, isWaliKelas, waliKelasTarget } = params;

  try {
    const targetClasses = isWaliKelas ? parseWaliKelasTargets(waliKelasTarget) : [];
    const targetSetUpper = new Set(targetClasses.map((c) => c.toUpperCase()));

    // 1. Update data rombel di Setting (academic_classes)
    const managedClasses = await getManagedClasses();
    if (managedClasses.length > 0) {
      let classesChanged = false;
      const updatedClasses: SchoolClassItem[] = managedClasses.map((cls) => {
        const clsUpper = cls.name.trim().toUpperCase();
        const shouldBeOwnedByThisTeacher = targetSetUpper.has(clsUpper);

        if (shouldBeOwnedByThisTeacher) {
          if (cls.waliKelasId !== userId || cls.waliKelas !== teacherName) {
            classesChanged = true;
            return {
              ...cls,
              waliKelas: teacherName,
              waliKelasId: userId,
            };
          }
          return cls;
        }

        // Jika kelas ini sebelumnya dipegang oleh guru ini namun sudah tidak dipilih / jabatan dicabut
        const wasOwnedByThisTeacher =
          cls.waliKelasId === userId ||
          (!cls.waliKelasId &&
            cls.waliKelas &&
            cls.waliKelas.trim().toLowerCase() === teacherName.trim().toLowerCase());

        if (wasOwnedByThisTeacher) {
          classesChanged = true;
          return {
            ...cls,
            waliKelas: 'Belum Ditentukan',
            waliKelasId: null,
          };
        }

        return cls;
      });

      if (classesChanged) {
        await saveManagedClasses(updatedClasses);
      }
    }

    // 2. Pastikan guru lain yang sebelumnya memegang kelas yang kini diambil alih tidak mengalami duplikasi waliKelasTarget
    if (targetSetUpper.size > 0) {
      const otherTeachersWithWali = await prisma.user.findMany({
        where: {
          id: { not: userId },
          waliKelasTarget: { not: null },
        },
        select: {
          id: true,
          jabatan: true,
          waliKelasTarget: true,
        },
      });

      for (const other of otherTeachersWithWali) {
        const currentTargets = parseWaliKelasTargets(other.waliKelasTarget);
        const remainingTargets = currentTargets.filter(
          (c) => !targetSetUpper.has(c.toUpperCase())
        );

        if (remainingTargets.length !== currentTargets.length) {
          const nextWaliTarget = serializeWaliKelasTargets(remainingTargets);
          let nextJabatan = other.jabatan;

          // Jika guru tsb tidak lagi memegang satupun kelas binaan, hapus label "Wali Kelas" dari daftar jabatannya
          if (remainingTargets.length === 0) {
            const jList = parseJabatanList(other.jabatan).filter(
              (j) => j.toLowerCase() !== 'wali kelas'
            );
            nextJabatan = serializeJabatanList(jList);
          }

          await prisma.user.update({
            where: { id: other.id },
            data: {
              waliKelasTarget: nextWaliTarget,
              jabatan: nextJabatan,
            },
          });
        }
      }
    }
  } catch (err) {
    console.error('Error in syncTeacherWaliKelasToClasses:', err);
  }
}

/**
 * Sinkronisasi 2 Arah: Dari Manajemen Kelas & Rombel -> Profil Jabatan Akun Guru (User.jabatan & User.waliKelasTarget)
 */
export async function syncClassWaliToTeachers(params: {
  className: string;
  previousClassName?: string | null;
  waliKelasId?: string | null;
  waliKelasName?: string | null;
  isDelete?: boolean;
}) {
  const { className, previousClassName, waliKelasId, waliKelasName, isDelete = false } = params;

  try {
    const targetUpper = className.trim().toUpperCase();
    const prevUpper = previousClassName ? previousClassName.trim().toUpperCase() : null;

    const allTeachers = await prisma.user.findMany({
      where: {
        role: { in: ['Guru', 'Super Admin', 'Admin Utama'] },
      },
      select: {
        id: true,
        name: true,
        jabatan: true,
        waliKelasTarget: true,
      },
    });

    for (const teacher of allTeachers) {
      const currentTargets = parseWaliKelasTargets(teacher.waliKelasTarget);
      const currentJabatans = parseJabatanList(teacher.jabatan);

      const isAssignedTeacher =
        !isDelete &&
        (Boolean(waliKelasId && teacher.id === waliKelasId) ||
          Boolean(
            !waliKelasId &&
              waliKelasName &&
              waliKelasName.trim() !== '' &&
              waliKelasName !== 'Belum Ditentukan' &&
              teacher.name.trim().toLowerCase() === waliKelasName.trim().toLowerCase()
          ));

      if (isAssignedTeacher) {
        // Tambahkan className ke waliKelasTarget & pastikan jabatan "Wali Kelas" aktif
        let nextTargets = currentTargets.filter(
          (c) => !prevUpper || c.toUpperCase() !== prevUpper
        );
        if (!nextTargets.some((c) => c.toUpperCase() === targetUpper)) {
          nextTargets = [...nextTargets, className];
        }

        let nextJabatans = [...currentJabatans];
        if (!nextJabatans.some((j) => j.toLowerCase() === 'wali kelas')) {
          nextJabatans = ['Wali Kelas', ...nextJabatans];
        }

        const nextWaliStr = serializeWaliKelasTargets(nextTargets);
        const nextJabatanStr = serializeJabatanList(nextJabatans);

        if (nextWaliStr !== teacher.waliKelasTarget || nextJabatanStr !== teacher.jabatan) {
          await prisma.user.update({
            where: { id: teacher.id },
            data: {
              jabatan: nextJabatanStr,
              waliKelasTarget: nextWaliStr,
            },
          });
        }
      } else {
        // Jika bukan wali kelas terpilih (atau kelas dihapus), hapus className/previousClassName dari guru ini jika sebelumnya ada
        const hadClass = currentTargets.some(
          (c) => c.toUpperCase() === targetUpper || (prevUpper && c.toUpperCase() === prevUpper)
        );
        if (hadClass) {
          const remaining = currentTargets.filter(
            (c) => c.toUpperCase() !== targetUpper && (!prevUpper || c.toUpperCase() !== prevUpper)
          );
          const nextWaliStr = serializeWaliKelasTargets(remaining);
          let nextJabatanStr = teacher.jabatan;

          if (remaining.length === 0) {
            const filteredJ = currentJabatans.filter((j) => j.toLowerCase() !== 'wali kelas');
            nextJabatanStr = serializeJabatanList(filteredJ);
          }

          await prisma.user.update({
            where: { id: teacher.id },
            data: {
              jabatan: nextJabatanStr,
              waliKelasTarget: nextWaliStr,
            },
          });
        }
      }
    }
  } catch (err) {
    console.error('Error in syncClassWaliToTeachers:', err);
  }
}

/**
 * Menghapus keterkaitan wali kelas dari Manajemen Rombel ketika akun guru dihapus
 */
export async function clearDeletedTeachersFromClasses(teacherIds: string[], teacherNames: string[]) {
  try {
    if (teacherIds.length === 0 && teacherNames.length === 0) return;
    const managedClasses = await getManagedClasses();
    const idSet = new Set(teacherIds);
    const nameSet = new Set(teacherNames.map((n) => n.trim().toLowerCase()));

    let changed = false;
    const updated = managedClasses.map((cls) => {
      const matchId = cls.waliKelasId && idSet.has(cls.waliKelasId);
      const matchName = !cls.waliKelasId && cls.waliKelas && nameSet.has(cls.waliKelas.trim().toLowerCase());
      if (matchId || matchName) {
        changed = true;
        return {
          ...cls,
          waliKelas: 'Belum Ditentukan',
          waliKelasId: null,
        };
      }
      return cls;
    });

    if (changed) {
      await saveManagedClasses(updated);
    }
  } catch (err) {
    console.error('Error clearing deleted teachers from classes:', err);
  }
}
