import React from 'react';
import { cookies } from 'next/headers';
import {
  getTeacherEReportAccess,
  getEReportSettings,
  buildClassEReportData,
} from '@/lib/eraport-service';
import ERaportClient from './ERaportClient';

export const dynamic = 'force-dynamic';

function safeDecode(val?: string): string {
  if (!val) return '';
  try {
    return decodeURIComponent(val).trim();
  } catch {
    return val.trim();
  }
}

export default async function GuruERaportPage({
  searchParams,
}: {
  searchParams?: Promise<{
    kelas?: string;
    semester?: string;
    tahun?: string;
    tab?: string;
  }>;
}) {
  const cookieStore = await cookies();
  const authUser = safeDecode(cookieStore.get('auth_user')?.value);
  const authName = safeDecode(cookieStore.get('auth_name')?.value);
  const authRole = safeDecode(cookieStore.get('auth_token')?.value);

  const resolvedParams = searchParams ? await searchParams : {};

  const [access, defaultSettings] = await Promise.all([
    getTeacherEReportAccess({ authUser, authName, authRole }),
    getEReportSettings(),
  ]);

  const canAccessERaport = access.isSuperAdmin || access.isWaliKelas;
  const requestedClass = (resolvedParams.kelas || '').trim();
  const availableClasses = canAccessERaport
    ? access.isFullSchoolAccess
      ? access.allClasses
      : access.allowedClasses
    : [];

  let selectedClass = '';
  if (canAccessERaport && requestedClass) {
    const matched = availableClasses.find(
      (c) => c.trim().toUpperCase() === requestedClass.toUpperCase()
    );
    if (matched) {
      selectedClass = matched;
    } else if (access.isFullSchoolAccess) {
      selectedClass = requestedClass;
    }
  }
  if (canAccessERaport && !selectedClass) {
    selectedClass = access.waliKelasTargets[0] || availableClasses[0] || '';
  }

  const selectedSemester: 'Ganjil' | 'Genap' =
    resolvedParams.semester === 'Genap'
      ? 'Genap'
      : resolvedParams.semester === 'Ganjil'
      ? 'Ganjil'
      : defaultSettings.semester;

  const selectedYear = (resolvedParams.tahun || defaultSettings.academicYear).trim();

  const initialTab =
    resolvedParams.tab === 'input' ||
    resolvedParams.tab === 'biodata' ||
    resolvedParams.tab === 'cetak' ||
    resolvedParams.tab === 'pengaturan'
      ? resolvedParams.tab
      : 'leger';

  const classData = canAccessERaport && selectedClass
    ? await buildClassEReportData({
        className: selectedClass,
        academicYear: selectedYear,
        semester: selectedSemester,
        preloadedSettings: defaultSettings,
      })
    : null;

  return (
    <ERaportClient
      access={access}
      classData={classData}
      defaultSettings={defaultSettings}
      selectedClass={selectedClass}
      selectedYear={selectedYear}
      selectedSemester={selectedSemester}
      initialTab={initialTab}
    />
  );
}
