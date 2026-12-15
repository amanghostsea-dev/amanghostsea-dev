import prisma from './prisma';
import { getManagedClasses, saveManagedClasses, SchoolClassItem } from './kelas-service';
import { isClassTargetMatch } from './cbt-schedule';
import { normalizeReligion } from './cbt-religion';
import { detectSubjectReligionTag } from './eraport-types';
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

export type TeacherPortalScopeMode = 'ADMIN' | 'WALI_KELAS' | 'MAPEL' | 'NONE';

export interface TeacherPortalScope {
  teacherId: string | null;
  teacherName: string;
  teacherNip: string | null;
  teacherJabatan: string[];
  waliClasses: string[];
  teachingClasses: string[];
  allowedClasses: string[];
  religionScopeByClass?: Record<string, string[]>;
  isUnrestricted: boolean;
  scopeMode: TeacherPortalScopeMode;
}

function sortClassNames(names: string[]): string[] {
  const order = (name: string) => {
    if (/^(X|10)\b/i.test(name)) return 1;
    if (/^(XI|11)\b/i.test(name)) return 2;
    if (/^(XII|12)\b/i.test(name)) return 3;
    return 4;
  };
  return Array.from(new Set(names.filter(Boolean))).sort((a, b) => {
    const diff = order(a) - order(b);
    if (diff !== 0) return diff;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}

/**
 * Menentukan cakupan kelas resmi bagi guru yang sedang login di Portal Guru (/kelas & /presensi).
 * - Super Admin / Kepsek: akses seluruh kelas sekolah.
 * - Guru berstatus Wali Kelas: dikunci HANYA pada kelas yang diwalikan oleh Admin Utama.
 * - Guru Mapel biasa (non-Wali Kelas): dikunci pada kelas dari mata pelajaran yang diampu.
 */
export async function getTeacherStudentClassScope(params: {
  authUser?: string;
  authName?: string;
  authRole?: string;
}): Promise<TeacherPortalScope> {
  const authUser = (params.authUser || '').trim();
  const authName = (params.authName || '').trim();
  const authRole = (params.authRole || '').trim();

  let teacherUser: {
    id: string;
    name: string;
    role: string;
    nip: string | null;
    jabatan: string | null;
    waliKelasTarget: string | null;
  } | null = null;

  if (authUser || authName) {
    try {
      teacherUser = await prisma.user.findFirst({
        where: {
          OR: [
            ...(authUser ? [{ username: { equals: authUser, mode: 'insensitive' as const } }] : []),
            ...(authUser ? [{ nisn: { equals: authUser, mode: 'insensitive' as const } }] : []),
            ...(authName ? [{ name: { equals: authName, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: {
          id: true,
          name: true,
          role: true,
          nip: true,
          jabatan: true,
          waliKelasTarget: true,
        },
      });
    } catch {}
  }

  const teacherName = teacherUser?.name || authName || 'Guru Mata Pelajaran';
  const effectiveRole = teacherUser?.role || authRole;
  const teacherJabatan = parseJabatanList(teacherUser?.jabatan);
  const isAdmin = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'].includes(effectiveRole);
  const isKepsek = teacherJabatan.some((j) => j.toLowerCase() === 'kepala sekolah');

  const managedClasses = await getManagedClasses();
  const allManagedNames = sortClassNames(managedClasses.map((c) => c.name));

  // 1. Kelas binaan Wali Kelas (User.waliKelasTarget + fallback academic_classes)
  const userWaliList = parseWaliKelasTargets(teacherUser?.waliKelasTarget);
  const managedWaliList = managedClasses
    .filter(
      (c) =>
        (teacherUser?.id && c.waliKelasId === teacherUser.id) ||
        (c.waliKelas &&
          teacherName &&
          c.waliKelas.trim().toLowerCase() === teacherName.trim().toLowerCase()) ||
        (c.waliKelasId && authUser && c.waliKelasId === authUser)
    )
    .map((c) => c.name);
  const waliClasses = sortClassNames([...userWaliList, ...managedWaliList]);

  // 2. Kelas dari Mata Pelajaran yang diampu guru (+ filter agama jika guru khusus mengampu mapel agama di kelas tsb)
  let teachingClasses: string[] = [];
  const religionScopeByClass: Record<string, string[]> = {};
  if (teacherUser?.id || (teacherName && teacherName !== 'Guru Mata Pelajaran')) {
    try {
      const subjects = await prisma.subject.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            ...(teacherUser?.id ? [{ teacherId: teacherUser.id }] : []),
            ...(teacherName ? [{ teacherName: { equals: teacherName, mode: 'insensitive' as const } }] : []),
          ],
        },
        select: { code: true, name: true, classTarget: true },
      });

      const expanded = new Set<string>();
      const tagsByClass = new Map<string, Set<string>>();
      const addTagForClass = (clsName: string, tag: string) => {
        const key = clsName.trim().toUpperCase();
        if (!key) return;
        const set = tagsByClass.get(key) || new Set<string>();
        set.add(tag);
        tagsByClass.set(key, set);
      };

      for (const s of subjects) {
        const tag = detectSubjectReligionTag(s.name, s.code);
        for (const clsName of allManagedNames) {
          if (isClassTargetMatch(s.classTarget, clsName)) {
            expanded.add(clsName);
            addTagForClass(clsName, tag);
          }
        }
        // Tambahkan jika classTarget spesifik belum tercatat di managedClasses
        (s.classTarget || '')
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t && !t.toLowerCase().startsWith('semua'))
          .forEach((t) => {
            expanded.add(t);
            addTagForClass(t, tag);
          });
      }
      teachingClasses = sortClassNames(Array.from(expanded));
      for (const [clsKey, tagSet] of tagsByClass.entries()) {
        if (!tagSet.has('ALL') && tagSet.size > 0) {
          religionScopeByClass[clsKey] = Array.from(tagSet);
        }
      }
    } catch {}
  }

  if (isAdmin || isKepsek) {
    return {
      teacherId: teacherUser?.id || null,
      teacherName,
      teacherNip: teacherUser?.nip || null,
      teacherJabatan,
      waliClasses,
      teachingClasses,
      allowedClasses: allManagedNames,
      isUnrestricted: true,
      scopeMode: 'ADMIN',
    };
  }

  if (waliClasses.length > 0) {
    return {
      teacherId: teacherUser?.id || null,
      teacherName,
      teacherNip: teacherUser?.nip || null,
      teacherJabatan,
      waliClasses,
      teachingClasses,
      allowedClasses: waliClasses,
      isUnrestricted: false,
      scopeMode: 'WALI_KELAS',
    };
  }

  if (teachingClasses.length > 0) {
    return {
      teacherId: teacherUser?.id || null,
      teacherName,
      teacherNip: teacherUser?.nip || null,
      teacherJabatan,
      waliClasses,
      teachingClasses,
      allowedClasses: teachingClasses,
      religionScopeByClass,
      isUnrestricted: false,
      scopeMode: 'MAPEL',
    };
  }

  return {
    teacherId: teacherUser?.id || null,
    teacherName,
    teacherNip: teacherUser?.nip || null,
    teacherJabatan,
    waliClasses: [],
    teachingClasses: [],
    allowedClasses: [],
    isUnrestricted: false,
    scopeMode: 'NONE',
  };
}

export async function getScopedStudentsForPortal(scope: TeacherPortalScope) {
  const [rawStudents, studentGrades, examAttempts] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'Siswa' },
      select: {
        id: true,
        name: true,
        username: true,
        nisn: true,
        role: true,
        status: true,
        studentClass: true,
        religion: true,
        createdAt: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.studentGrade.findMany({
      select: {
        studentName: true,
        studentNis: true,
        studentClass: true,
      },
    }),
    prisma.examAttempt.findMany({
      select: {
        studentName: true,
        studentNis: true,
        studentClass: true,
      },
      where: {
        studentClass: { not: null },
      },
    }),
  ]);

  const studentClassMap: Record<string, string> = {};
  for (const u of rawStudents) {
    if (u.studentClass) {
      studentClassMap[u.id] = u.studentClass;
      studentClassMap[u.name] = u.studentClass;
      if (u.username) studentClassMap[u.username] = u.studentClass;
      if (u.nisn) studentClassMap[u.nisn] = u.studentClass;
    }
  }
  for (const ea of examAttempts) {
    if (ea.studentClass) {
      if (ea.studentName && !studentClassMap[ea.studentName]) {
        studentClassMap[ea.studentName] = ea.studentClass;
      }
      if (ea.studentNis && !studentClassMap[ea.studentNis]) {
        studentClassMap[ea.studentNis] = ea.studentClass;
      }
    }
  }
  for (const sg of studentGrades) {
    if (sg.studentName && sg.studentClass && !studentClassMap[sg.studentName]) {
      studentClassMap[sg.studentName] = sg.studentClass;
    }
    if (sg.studentNis && sg.studentClass && !studentClassMap[sg.studentNis]) {
      studentClassMap[sg.studentNis] = sg.studentClass;
    }
  }

  const allowedUpperSet = new Set(scope.allowedClasses.map((c) => c.trim().toUpperCase()));

  const resolvedStudents = rawStudents.map((s) => {
    const resolvedClass =
      s.studentClass ||
      studentClassMap[s.id] ||
      studentClassMap[s.name] ||
      (s.nisn ? studentClassMap[s.nisn] : '') ||
      (s.username ? studentClassMap[s.username] : '') ||
      '';
    return {
      ...s,
      studentClass: resolvedClass || null,
      createdAt: s.createdAt.toISOString(),
    };
  });

  if (scope.isUnrestricted) {
    return resolvedStudents;
  }

  const waliUpperSet = new Set(scope.waliClasses.map((c) => c.trim().toUpperCase()));

  return resolvedStudents.filter((s) => {
    if (!s.studentClass) return false;
    const clsUpper = s.studentClass.trim().toUpperCase();
    if (!allowedUpperSet.has(clsUpper)) return false;

    const scopedReligions = scope.religionScopeByClass?.[clsUpper];
    if (!waliUpperSet.has(clsUpper) && scopedReligions && scopedReligions.length > 0) {
      const stuRel = normalizeReligion(s.religion);
      if (stuRel === 'ALL' || !scopedReligions.includes(stuRel)) return false;
    }
    return true;
  });
}
