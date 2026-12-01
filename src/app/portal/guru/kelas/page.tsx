import { cookies } from "next/headers";
import KelasClient from "./KelasClient";
import { getDynamicClassTargets, ensureDefaultJurusans } from "@/lib/jurusan-service";
import {
  getTeacherStudentClassScope,
  getScopedStudentsForPortal,
} from "@/lib/teacher-sync-service";

export const dynamic = 'force-dynamic';

function safeDecode(val?: string): string {
  if (!val) return '';
  try {
    return decodeURIComponent(val).trim();
  } catch {
    return val.trim();
  }
}

export default async function GuruKelasPage() {
  const cookieStore = await cookies();
  const authName = safeDecode(cookieStore.get('auth_name')?.value);
  const authUser = safeDecode(cookieStore.get('auth_user')?.value);
  const authRole = safeDecode(cookieStore.get('auth_token')?.value);

  const scope = await getTeacherStudentClassScope({
    authUser,
    authName,
    authRole,
  });

  const [students, dynamicClassTargets, jurusans] = await Promise.all([
    getScopedStudentsForPortal(scope),
    scope.isUnrestricted ? getDynamicClassTargets() : Promise.resolve(scope.allowedClasses),
    ensureDefaultJurusans(),
  ]);

  const classTargets = scope.isUnrestricted ? dynamicClassTargets : scope.allowedClasses;

  return (
    <main className="p-4 sm:p-6 md:p-10 max-w-7xl mx-auto w-full">
      <KelasClient
        students={students}
        teacherName={scope.teacherName}
        teacherWaliClass={scope.waliClasses[0] || ''}
        teacherWaliClasses={scope.waliClasses}
        teacherJabatan={scope.teacherJabatan}
        teacherNip={scope.teacherNip}
        classTargets={classTargets}
        jurusans={jurusans}
        scopeMode={scope.scopeMode}
      />
    </main>
  );
}
