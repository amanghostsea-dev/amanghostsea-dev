import { cookies } from "next/headers";
import prisma from "@/lib/prisma";
import KelasClient from "./KelasClient";
import { getDynamicClassTargets, ensureDefaultJurusans } from "@/lib/jurusan-service";
import { getManagedClasses } from "@/lib/kelas-service";
import { parseJabatanList, parseWaliKelasTargets } from "@/lib/teacher-positions";

export const dynamic = 'force-dynamic';

export default async function GuruKelasPage() {
  const cookieStore = await cookies();
  const rawAuthName = cookieStore.get('auth_name')?.value;
  const rawAuthUser = cookieStore.get('auth_user')?.value;
  let authName = rawAuthName;
  let authUser = rawAuthUser;
  try { if (rawAuthName) authName = decodeURIComponent(rawAuthName); } catch {}
  try { if (rawAuthUser) authUser = decodeURIComponent(rawAuthUser); } catch {}

  let teacherUser: { id: string; name: string; nip: string | null; jabatan: string | null; waliKelasTarget: string | null } | null = null;
  if (authUser || authName) {
    try {
      teacherUser = await prisma.user.findFirst({ 
        where: { 
          OR: [
            ...(authUser ? [{ username: authUser }] : []),
            ...(authUser ? [{ nisn: authUser }] : []),
            ...(authName ? [{ name: authName }] : []),
          ]
        },
        select: { id: true, name: true, nip: true, jabatan: true, waliKelasTarget: true }
      });
    } catch {}
  }
  const teacherName = teacherUser?.name || authName || 'Guru Mata Pelajaran';

  const [rawStudents, classTargets, studentGrades, examAttempts, managedClasses, jurusans] = await Promise.all([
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
        createdAt: true,
      },
      orderBy: { name: 'asc' },
    }),
    getDynamicClassTargets(),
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
    getManagedClasses(),
    ensureDefaultJurusans(),
  ]);

  // Bangun studentClassMap yang 100% konsisten dengan Admin Utama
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

  // Sinkronkan setiap objek siswa dengan studentClass resminya
  const students = rawStudents.map((s) => {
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

  // Cari kelas binaan wali sang guru dari profil Jabatan (User) atau Manajemen Kelas & Rombel
  const userWaliList = parseWaliKelasTargets(teacherUser?.waliKelasTarget);
  const managedWaliList = managedClasses
    .filter((c) =>
      (teacherUser?.id && c.waliKelasId === teacherUser.id) ||
      (c.waliKelas && teacherName && c.waliKelas.trim().toLowerCase() === teacherName.trim().toLowerCase()) ||
      (c.waliKelasId && authUser && c.waliKelasId === authUser)
    )
    .map((c) => c.name);

  const teacherWaliClasses = Array.from(new Set([...userWaliList, ...managedWaliList]));
  const teacherWaliClass = teacherWaliClasses[0] || '';
  const teacherJabatan = parseJabatanList(teacherUser?.jabatan);

  return (
    <main className="p-4 sm:p-6 md:p-10 max-w-7xl mx-auto w-full">
      <KelasClient
        students={students}
        teacherName={teacherName}
        teacherWaliClass={teacherWaliClass}
        teacherWaliClasses={teacherWaliClasses}
        teacherJabatan={teacherJabatan}
        teacherNip={teacherUser?.nip || null}
        classTargets={classTargets}
        jurusans={jurusans}
      />
    </main>
  );
}
