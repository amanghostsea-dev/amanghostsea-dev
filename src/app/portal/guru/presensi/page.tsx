import { cookies } from "next/headers";
import PresensiClient from "./PresensiClient";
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

export default async function GuruPresensiPage({
  searchParams,
}: {
  searchParams?: Promise<{ kelas?: string; nisn?: string }>;
}) {
  const cookieStore = await cookies();
  const authName = safeDecode(cookieStore.get('auth_name')?.value);
  const authUser = safeDecode(cookieStore.get('auth_user')?.value);
  const authRole = safeDecode(cookieStore.get('auth_token')?.value);

  const resolvedParams = searchParams ? await searchParams : {};

  const scope = await getTeacherStudentClassScope({
    authUser,
    authName,
    authRole,
  });

  const students = await getScopedStudentsForPortal(scope);

  const requestedClass = (resolvedParams.kelas || '').trim();
  const matchedInitial =
    requestedClass &&
    scope.allowedClasses.find((c) => c.trim().toUpperCase() === requestedClass.toUpperCase());

  const initialClass =
    matchedInitial || scope.waliClasses[0] || scope.allowedClasses[0] || '';

  return (
    <main className="p-6 md:p-10 max-w-7xl mx-auto w-full">
      <PresensiClient
        students={students}
        teacherName={scope.teacherName}
        allowedClasses={scope.allowedClasses}
        waliClasses={scope.waliClasses}
        scopeMode={scope.scopeMode}
        initialClass={initialClass}
        highlightNisn={resolvedParams.nisn || ''}
      />
    </main>
  );
}
