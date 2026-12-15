'use server';

import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import {
  getTeacherEReportAccess,
  saveEReportSettingsToDb,
  saveClassRankingConfigToDb,
  saveClassPrintConfigToDb,
  resolveSchoolHeadmaster,
  resolveClassWaliKelas,
  getEReportSettings,
  canAccessBiodataEditForClass,
  buildClassEReportData,
} from '@/lib/eraport-service';
import {
  ExtracurricularItem,
  AchievementItem,
  PklItem,
  P5ProjectItem,
  StudentBiodata,
  EReportSettingsConfig,
  EReportRankingConfig,
  EReportPrintConfig,
  inferFaseFromClass,
  serializePklItems,
  normalizeKokurikulerLevel,
  normalizeExternalPhotoUrl,
  createEmptyStudentBiodata,
} from '@/lib/eraport-types';
import { isClassTargetMatch } from '@/lib/cbt-schedule';
import { syncExamAttemptsBatchToGrades } from '@/lib/cbt-grade-sync';

function getEReportActionErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

async function getCurrentAuthParams() {
  const cookieStore = await cookies();
  const rawAuthUser = cookieStore.get('auth_user')?.value || '';
  const rawAuthName = cookieStore.get('auth_name')?.value || '';
  const authRole = cookieStore.get('auth_token')?.value || '';

  let authUser = rawAuthUser;
  let authName = rawAuthName;
  try { authUser = decodeURIComponent(rawAuthUser).trim(); } catch {}
  try { authName = decodeURIComponent(rawAuthName).trim(); } catch {}

  return { authUser, authName, authRole };
}

export interface SaveEReportInput {
  studentId?: string | null;
  studentName: string;
  studentNis?: string | null;
  studentClass: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  phase?: string;
  sickDays: number;
  permitDays: number;
  absentDays: number;
  attitudeSpiritual: string;
  attitudeSocial: string;
  homeroomNotes: string;
  extracurriculars: ExtracurricularItem[];
  achievements: AchievementItem[];
  pklNotes?: string;
  pklItems?: PklItem[];
  p5Projects?: P5ProjectItem[];
  promotionStatus: string;
  isPublishedToStudent: boolean;
}

export async function getClassEReportFast(params: {
  className: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
}) {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid. Silakan login kembali.' };
    }

    const cleanClass = (params.className || '').trim();
    if (!cleanClass) {
      return { error: 'Kelas belum dipilih.' };
    }

    const access = await getTeacherEReportAccess(auth);
    const isAllowedClass =
      (access.isSuperAdmin || access.isWaliKelas) &&
      (access.isFullSchoolAccess ||
        access.allowedClasses.some((c) => c.trim().toUpperCase() === cleanClass.toUpperCase()));

    if (!isAllowedClass) {
      return { error: `Anda tidak memiliki otorisasi E-Raport untuk kelas ${cleanClass}.` };
    }

    const classData = await buildClassEReportData({
      className: cleanClass,
      academicYear: params.academicYear,
      semester: params.semester,
    });

    return { success: true, classData };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal memuat data E-Raport kelas.') };
  }
}

function sanitizeEReportRowPayload(
  input: SaveEReportInput,
  access: Awaited<ReturnType<typeof getTeacherEReportAccess>>,
  meta: {
    settings: Awaited<ReturnType<typeof getEReportSettings>>;
    headmaster: Awaited<ReturnType<typeof resolveSchoolHeadmaster>>;
    wali: Awaited<ReturnType<typeof resolveClassWaliKelas>>;
  },
  existing?: {
    id: string;
    studentId: string | null;
    studentNis: string | null;
    publishedAt: Date | null;
  } | null
) {
  const cleanClass = input.studentClass.trim();
  const cleanName = input.studentName.trim();
  const cleanSick = Math.max(0, Number(input.sickDays) || 0);
  const cleanPermit = Math.max(0, Number(input.permitDays) || 0);
  const cleanAbsent = Math.max(0, Number(input.absentDays) || 0);
  const cleanEkskulJson = JSON.stringify(
    (input.extracurriculars || []).filter((e) => e.name && e.name.trim() !== '')
  );
  const cleanAchievJson = JSON.stringify(
    (input.achievements || []).filter((a) => a.title && a.title.trim() !== '')
  );
  const cleanPklValue =
    input.pklItems !== undefined
      ? serializePklItems(input.pklItems)
      : input.pklNotes?.trim() || '';
  const cleanP5Json = JSON.stringify(
    (input.p5Projects || [])
      .filter((p) => (p.title && p.title.trim() !== '') || (p.theme && p.theme.trim() !== ''))
      .map((p) => ({
        activityType: (p.activityType || 'Pembelajaran Kolaboratif Lintas Disiplin Ilmu').trim(),
        theme: (p.theme || '').trim(),
        title: (p.title || '').trim(),
        dimension: (p.dimension || 'Kolaborasi, Kemandirian').trim(),
        predicate: normalizeKokurikulerLevel(p.predicate),
        description: (p.description || '').trim(),
      }))
  );
  const updatedBy = `${access.userName} (${access.jabatans.join(', ') || access.userRole})`;
  const phase = input.phase || inferFaseFromClass(cleanClass);

  const updateData: Prisma.StudentEReportUncheckedUpdateInput = {
    studentId: input.studentId || existing?.studentId || null,
    studentNis: input.studentNis || existing?.studentNis || null,
    studentClass: cleanClass,
    phase,
    waliKelasId: meta.wali.waliKelasId,
    waliKelasName: meta.wali.waliKelasName,
    waliKelasNip: meta.wali.waliKelasNip,
    headmasterName: meta.headmaster.name,
    headmasterNip: meta.headmaster.nip,
    reportDate: meta.settings.reportDate,
    updatedBy,
  };

  if (access.canEditBKFields) {
    updateData.sickDays = cleanSick;
    updateData.permitDays = cleanPermit;
    updateData.absentDays = cleanAbsent;
    updateData.attitudeSpiritual = input.attitudeSpiritual || 'Baik';
    updateData.attitudeSocial = input.attitudeSocial || 'Baik';
    updateData.homeroomNotes = input.homeroomNotes?.trim() || '';
  }

  if (access.canEditEkskulFields) {
    updateData.extracurriculars = cleanEkskulJson;
  }

  if (access.canEditWaliFields) {
    updateData.achievements = cleanAchievJson;
    updateData.pklNotes = cleanPklValue;
    updateData.p5Projects = cleanP5Json;
    updateData.promotionStatus = input.promotionStatus || 'NAIK_KELAS';
    updateData.isPublishedToStudent = Boolean(input.isPublishedToStudent);
    updateData.publishedAt = input.isPublishedToStudent ? existing?.publishedAt || new Date() : null;
  }

  const createData: Prisma.StudentEReportCreateManyInput = {
    studentId: input.studentId || null,
    studentName: cleanName,
    studentNis: input.studentNis || null,
    studentClass: cleanClass,
    academicYear: input.academicYear,
    semester: input.semester,
    phase,
    sickDays: cleanSick,
    permitDays: cleanPermit,
    absentDays: cleanAbsent,
    attitudeSpiritual: input.attitudeSpiritual || 'Baik',
    attitudeSocial: input.attitudeSocial || 'Baik',
    homeroomNotes: input.homeroomNotes?.trim() || '',
    extracurriculars: cleanEkskulJson,
    achievements: cleanAchievJson,
    pklNotes: cleanPklValue,
    p5Projects: cleanP5Json,
    promotionStatus: input.promotionStatus || 'NAIK_KELAS',
    isPublishedToStudent: access.canEditWaliFields ? Boolean(input.isPublishedToStudent) : false,
    publishedAt: access.canEditWaliFields && input.isPublishedToStudent ? new Date() : null,
    waliKelasId: meta.wali.waliKelasId,
    waliKelasName: meta.wali.waliKelasName,
    waliKelasNip: meta.wali.waliKelasNip,
    headmasterName: meta.headmaster.name,
    headmasterNip: meta.headmaster.nip,
    reportDate: meta.settings.reportDate,
    updatedBy,
  };

  return { cleanName, updateData, createData };
}

export async function saveStudentEReportAction(input: SaveEReportInput) {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid. Silakan login kembali.' };
    }

    const access = await getTeacherEReportAccess(auth);
    if (!access.isSuperAdmin && !access.isWaliKelas) {
      return { error: 'Akses ditolak: Modul E-Raport hanya aktif untuk Admin Utama dan Wali Kelas.' };
    }

    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === input.studentClass.trim().toUpperCase());

    if (!isAllowedClass) {
      return { error: `Anda tidak memiliki otorisasi E-Raport untuk kelas ${input.studentClass}.` };
    }

    if (!access.canEditBKFields && !access.canEditEkskulFields && !access.canEditWaliFields) {
      return { error: 'Akun Anda tidak memiliki akses edit untuk E-Raport.' };
    }

    const [settings, headmaster, wali, existing] = await Promise.all([
      getEReportSettings(),
      resolveSchoolHeadmaster(),
      resolveClassWaliKelas(input.studentClass),
      prisma.studentEReport.findUnique({
        where: {
          studentName_academicYear_semester: {
            studentName: input.studentName.trim(),
            academicYear: input.academicYear,
            semester: input.semester,
          },
        },
        select: { id: true, studentId: true, studentNis: true, publishedAt: true },
      }),
    ]);

    const { updateData, createData } = sanitizeEReportRowPayload(
      input,
      access,
      { settings, headmaster, wali },
      existing
    );

    const saved = existing
      ? await prisma.studentEReport.update({ where: { id: existing.id }, data: updateData })
      : await prisma.studentEReport.create({ data: createData });

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: saved };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan data E-Raport siswa.') };
  }
}

export async function batchSaveClassEReportsAction(
  className: string,
  academicYear: string,
  semester: 'Ganjil' | 'Genap',
  rows: SaveEReportInput[]
) {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid.' };
    }

    const access = await getTeacherEReportAccess(auth);
    if (!access.isSuperAdmin && !access.isWaliKelas) {
      return { error: 'Akses ditolak: Modul E-Raport hanya aktif untuk Admin Utama dan Wali Kelas.' };
    }

    const cleanClass = className.trim();
    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === cleanClass.toUpperCase());

    if (!isAllowedClass) {
      return { error: `Anda tidak memiliki izin mengelola E-Raport untuk kelas ${className}.` };
    }

    if (!access.canEditBKFields && !access.canEditEkskulFields && !access.canEditWaliFields) {
      return { error: 'Akun Anda tidak memiliki akses edit untuk E-Raport.' };
    }

    const validRows = (rows || []).filter((r) => (r.studentName || '').trim().length > 0);
    if (validRows.length === 0) {
      return { success: true, count: 0, message: `Tidak ada data E-Raport untuk disimpan.` };
    }

    const cleanNames = Array.from(new Set(validRows.map((r) => r.studentName.trim())));
    const [settings, headmaster, wali, existingReports] = await Promise.all([
      getEReportSettings(),
      resolveSchoolHeadmaster(),
      resolveClassWaliKelas(cleanClass),
      prisma.studentEReport.findMany({
        where: {
          academicYear,
          semester,
          studentName: { in: cleanNames },
        },
        select: { id: true, studentName: true, studentId: true, studentNis: true, publishedAt: true },
      }),
    ]);

    const existingByName = new Map(existingReports.map((r) => [r.studentName.trim().toLowerCase(), r]));
    const toCreate: Prisma.StudentEReportCreateManyInput[] = [];
    const toUpdate: Array<{ id: string; data: Prisma.StudentEReportUncheckedUpdateInput }> = [];

    for (const row of validRows) {
      const existing = existingByName.get(row.studentName.trim().toLowerCase()) || null;
      const { updateData, createData } = sanitizeEReportRowPayload(
        { ...row, studentClass: cleanClass, academicYear, semester },
        access,
        { settings, headmaster, wali },
        existing
      );
      if (existing) {
        toUpdate.push({ id: existing.id, data: updateData });
      } else {
        toCreate.push(createData);
      }
    }

    if (toCreate.length > 0) {
      await prisma.studentEReport.createMany({ data: toCreate, skipDuplicates: true });
    }

    const CHUNK_SIZE = 12;
    for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
      const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((u) => prisma.studentEReport.update({ where: { id: u.id }, data: u.data }))
      );
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return {
      success: true,
      count: validRows.length,
      message: `Berhasil menyimpan data E-Raport untuk ${validRows.length} siswa kelas ${className}.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan massal E-Raport.') };
  }
}

export async function togglePublishClassEReportsAction(params: {
  className: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  isPublished: boolean;
  rows: SaveEReportInput[];
}) {
  try {
    const auth = await getCurrentAuthParams();
    const access = await getTeacherEReportAccess(auth);
    const isAllowedClass =
      (access.isSuperAdmin || access.isWaliKelas) &&
      (access.isFullSchoolAccess ||
        access.allowedClasses.some((c) => c.toUpperCase() === params.className.trim().toUpperCase()));

    if (!isAllowedClass || !access.canEditWaliFields) {
      return { error: 'Hanya Wali Kelas terkait atau Admin Utama yang berwenang menerbitkan E-Raport.' };
    }

    let count = 0;
    for (const row of params.rows) {
      const res = await saveStudentEReportAction({
        ...row,
        studentClass: params.className,
        academicYear: params.academicYear,
        semester: params.semester,
        isPublishedToStudent: params.isPublished,
      });
      if (res.success) count++;
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return {
      success: true,
      count,
      message: params.isPublished
        ? `E-Raport resmi untuk ${count} siswa kelas ${params.className} telah DITERBITKAN ke Portal Siswa!`
        : `Penerbitan E-Raport kelas ${params.className} (${count} siswa) ditarik kembali ke mode Draft.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal mengubah status publikasi E-Raport.') };
  }
}

export async function saveEReportSettingsAction(input: Partial<EReportSettingsConfig>) {
  try {
    const auth = await getCurrentAuthParams();
    const access = await getTeacherEReportAccess(auth);
    if (!access.isSuperAdmin && !access.isWaliKelas) {
      return { error: 'Akses ditolak: Pengaturan E-Raport hanya dapat diubah oleh Admin Utama atau Wali Kelas.' };
    }
    const updated = await saveEReportSettingsToDb(input);
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan pengaturan E-Raport.') };
  }
}

export async function saveClassRankingConfigAction(params: {
  className: string;
  enabled: boolean;
  limit: number;
}): Promise<{ success?: boolean; data?: EReportRankingConfig; error?: string }> {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid.' };
    }
    const access = await getTeacherEReportAccess(auth);
    const cleanClass = (params.className || '').trim();
    if (!cleanClass) {
      return { error: 'Kelas belum dipilih.' };
    }

    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.trim().toUpperCase() === cleanClass.toUpperCase());

    if ((!access.isSuperAdmin && !access.isWaliKelas) || !isAllowedClass) {
      return { error: `Anda tidak memiliki otorisasi mengatur ranking untuk kelas ${cleanClass}.` };
    }

    const updated = await saveClassRankingConfigToDb(cleanClass, {
      enabled: params.enabled,
      limit: params.limit,
    });
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan pengaturan ranking kelas.') };
  }
}

export async function saveClassPrintConfigAction(params: {
  className: string;
  config: Partial<EReportPrintConfig>;
}): Promise<{ success?: boolean; data?: EReportPrintConfig; error?: string }> {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid.' };
    }
    const access = await getTeacherEReportAccess(auth);
    const cleanClass = (params.className || '').trim();
    if (!cleanClass) {
      return { error: 'Kelas belum dipilih.' };
    }

    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.trim().toUpperCase() === cleanClass.toUpperCase());

    if ((!access.isSuperAdmin && !access.isWaliKelas) || !isAllowedClass) {
      return { error: `Anda tidak memiliki otorisasi mengatur format cetak untuk kelas ${cleanClass}.` };
    }

    const updated = await saveClassPrintConfigToDb(cleanClass, params.config || {});
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan pengaturan cetak raport.') };
  }
}

export async function batchSaveClassPklAction(params: {
  className: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  rows: Array<{
    studentId?: string | null;
    studentName: string;
    studentNis?: string | null;
    pklItems: PklItem[];
  }>;
}) {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid.' };
    }

    const access = await getTeacherEReportAccess(auth);
    const cleanClass = (params.className || '').trim();
    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.trim().toUpperCase() === cleanClass.toUpperCase());

    if ((!access.isSuperAdmin && !access.isWaliKelas) || !isAllowedClass || !access.canEditWaliFields) {
      return { error: `Anda tidak memiliki otorisasi menyimpan nilai Prakerin untuk kelas ${cleanClass}.` };
    }

    const validRows = (params.rows || [])
      .map((row) => ({
        ...row,
        cleanName: (row.studentName || '').trim(),
        cleanPklValue: serializePklItems(row.pklItems || []),
      }))
      .filter((row) => row.cleanName.length > 0);

    if (validRows.length === 0) {
      return {
        success: true,
        count: 0,
        message: 'Tidak ada perubahan data Prakerin untuk disimpan.',
      };
    }

    const cleanNames = Array.from(new Set(validRows.map((r) => r.cleanName)));
    const [settings, headmaster, wali, existingReports] = await Promise.all([
      getEReportSettings(),
      resolveSchoolHeadmaster(),
      resolveClassWaliKelas(cleanClass),
      prisma.studentEReport.findMany({
        where: {
          academicYear: params.academicYear,
          semester: params.semester,
          studentName: { in: cleanNames },
        },
        select: { id: true, studentName: true },
      }),
    ]);

    const existingIdByName = new Map(
      existingReports.map((r) => [r.studentName.trim().toLowerCase(), r.id])
    );
    const phase = inferFaseFromClass(cleanClass);
    const updatedBy = `${access.userName} (${access.jabatans.join(', ') || access.userRole})`;

    const toCreate: Prisma.StudentEReportCreateManyInput[] = [];
    const toUpdate: Array<{ id: string; data: Prisma.StudentEReportUncheckedUpdateInput }> = [];

    for (const row of validRows) {
      const existingId = existingIdByName.get(row.cleanName.toLowerCase());
      if (existingId) {
        toUpdate.push({
          id: existingId,
          data: {
            studentId: row.studentId || undefined,
            studentNis: row.studentNis || undefined,
            studentClass: cleanClass,
            pklNotes: row.cleanPklValue,
            waliKelasId: wali.waliKelasId,
            waliKelasName: wali.waliKelasName,
            waliKelasNip: wali.waliKelasNip,
            headmasterName: headmaster.name,
            headmasterNip: headmaster.nip,
            reportDate: settings.reportDate,
            updatedBy,
          },
        });
      } else {
        toCreate.push({
          studentId: row.studentId || null,
          studentName: row.cleanName,
          studentNis: row.studentNis || null,
          studentClass: cleanClass,
          academicYear: params.academicYear,
          semester: params.semester,
          phase,
          pklNotes: row.cleanPklValue,
          waliKelasId: wali.waliKelasId,
          waliKelasName: wali.waliKelasName,
          waliKelasNip: wali.waliKelasNip,
          headmasterName: headmaster.name,
          headmasterNip: headmaster.nip,
          reportDate: settings.reportDate,
          updatedBy,
        });
      }
    }

    if (toCreate.length > 0) {
      await prisma.studentEReport.createMany({ data: toCreate, skipDuplicates: true });
    }

    const CHUNK_SIZE = 12;
    for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
      const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((u) => prisma.studentEReport.update({ where: { id: u.id }, data: u.data }))
      );
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return {
      success: true,
      count: validRows.length,
      message: `Data & nilai Prakerin untuk ${validRows.length} siswa kelas ${cleanClass} berhasil disimpan.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan nilai Prakerin kelas.') };
  }
}

export async function syncClassCbtGradesToEReportAction(className: string) {
  try {
    const auth = await getCurrentAuthParams();
    const access = await getTeacherEReportAccess(auth);
    const isAllowed =
      (access.isSuperAdmin || access.isWaliKelas) &&
      (access.isFullSchoolAccess ||
        access.allowedClasses.some((c) => c.toUpperCase() === className.trim().toUpperCase()));

    if (!isAllowed) {
      return { error: `Anda tidak memiliki akses sinkronisasi CBT untuk kelas ${className}.` };
    }

    const [classSubjects, exams] = await Promise.all([
      prisma.subject.findMany({
        where: { status: 'ACTIVE' },
      }),
      prisma.exam.findMany({
        where: {
          status: { in: ['PUBLISHED', 'ACTIVE'] },
        },
        include: {
          attempts: {
            where: { status: 'SUBMITTED' },
          },
        },
      }),
    ]);

    const relevantSubjects = classSubjects.filter((s) => isClassTargetMatch(s.classTarget, className));
    const relevantExams = exams.filter(
      (ex) => isClassTargetMatch(ex.classTarget, className) && ex.attempts.length > 0
    );

    let syncedCount = 0;

    for (const exam of relevantExams) {
      const countForExam = await syncExamAttemptsBatchToGrades({
        exam,
        attempts: exam.attempts,
        allActiveSubjects: relevantSubjects,
        filterClassName: className,
        updatedByLabel: `E-Raport Sync (${access.userName})`,
      });
      syncedCount += countForExam;
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/siswa');

    return {
      success: true,
      syncedCount,
      message:
        syncedCount > 0
          ? `Berhasil menyinkronkan ${syncedCount} nilai ujian CBT ke Buku Nilai & E-Raport kelas ${className} (nilai UAS yang sudah diubah guru tetap dilindungi).`
          : `Semua nilai CBT kelas ${className} sudah sinkron atau sudah disesuaikan oleh guru mapel.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyinkronkan nilai CBT.') };
  }
}

export interface SaveStudentBiodataInput {
  studentId?: string | null;
  studentName: string;
  studentNis?: string;
  studentClass: string;
  biodata: StudentBiodata;
}

function resolveBiodataStorageKey(params: {
  studentId?: string | null;
  studentNis?: string;
  studentName: string;
}): string {
  const cleanId = (params.studentId || '').trim();
  if (cleanId) return `student_biodata_uid_${cleanId}`;
  const cleanNisn = (params.studentNis || '').trim().toLowerCase();
  if (cleanNisn) return `student_biodata_nisn_${cleanNisn}`;
  return `student_biodata_name_${params.studentName.trim().toLowerCase().replace(/\s+/g, '_')}`;
}

function sanitizeBiodataPhotoUrl(raw?: string | null): string {
  return normalizeExternalPhotoUrl(raw);
}

async function verifyStrictWaliKelasForBiodata(className: string) {
  const auth = await getCurrentAuthParams();
  if (!auth.authRole) {
    return { allowed: false as const, error: 'Sesi login tidak valid. Silakan login ulang.' };
  }

  const cleanClass = (className || '').trim();
  if (!cleanClass) {
    return { allowed: false as const, error: 'Kelas siswa belum ditentukan.' };
  }

  const [access, wali] = await Promise.all([
    getTeacherEReportAccess(auth),
    resolveClassWaliKelas(cleanClass),
  ]);

  if (!canAccessBiodataEditForClass(access, cleanClass, wali)) {
    const waliInfo =
      wali.waliKelasName && wali.waliKelasName !== 'Belum Ditentukan'
        ? ` (${wali.waliKelasName})`
        : '';
    return {
      allowed: false as const,
      error: `Akses ditolak: Hanya Admin Utama atau Wali Kelas resmi kelas ${cleanClass}${waliInfo} yang berwenang mengisi dan mengubah Biodata serta NIS siswa.`,
    };
  }

  return { allowed: true as const, access, cleanClass };
}

export async function saveStudentBiodataAction(input: SaveStudentBiodataInput) {
  try {
    const guard = await verifyStrictWaliKelasForBiodata(input.studentClass);
    if (!guard.allowed) {
      return { error: guard.error };
    }

    if (input.studentId) {
      const targetUser = await prisma.user.findUnique({
        where: { id: input.studentId },
        select: { id: true, studentClass: true },
      });
      if (
        targetUser?.studentClass &&
        targetUser.studentClass.trim().toUpperCase() !== guard.cleanClass.toUpperCase()
      ) {
        return {
          error: `Akses ditolak: Siswa ini terdaftar di kelas ${targetUser.studentClass}, bukan kelas binaan Anda (${guard.cleanClass}).`,
        };
      }
    }

    const updaterTag = guard.access.isSuperAdmin
      ? `Admin Utama (${guard.access.userName})`
      : `Wali Kelas ${guard.cleanClass} (${guard.access.userName})`;

    const sanitized = createEmptyStudentBiodata({
      ...input.biodata,
      fullName: input.biodata.fullName || input.studentName,
      nisn: input.biodata.nisn || input.studentNis || '',
      photoUrl: sanitizeBiodataPhotoUrl(input.biodata.photoUrl),
      updatedBy: updaterTag,
      updatedAt: new Date().toISOString(),
    });

    const storageKey = resolveBiodataStorageKey({
      studentId: input.studentId,
      studentNis: sanitized.nisn || input.studentNis,
      studentName: input.studentName,
    });

    await prisma.setting.upsert({
      where: { key: storageKey },
      update: {
        value: JSON.stringify(sanitized),
        description: `Biodata Resmi Rapor Siswa: ${sanitized.fullName} (${guard.cleanClass})`,
      },
      create: {
        key: storageKey,
        value: JSON.stringify(sanitized),
        description: `Biodata Resmi Rapor Siswa: ${sanitized.fullName} (${guard.cleanClass})`,
      },
    });

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');

    return {
      success: true,
      biodata: sanitized,
      message: `Biodata & NIS siswa ${sanitized.fullName} berhasil disimpan oleh Wali Kelas ${guard.cleanClass}.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan biodata siswa.') };
  }
}

export async function batchSaveClassBiodataAction(params: {
  className: string;
  rows: SaveStudentBiodataInput[];
}) {
  try {
    const guard = await verifyStrictWaliKelasForBiodata(params.className);
    if (!guard.allowed) {
      return { error: guard.error };
    }

    const validRows = (params.rows || []).filter((r) => (r.studentName || '').trim() !== '');
    if (validRows.length === 0) {
      return { error: 'Tidak ada data biodata siswa untuk disimpan.' };
    }

    // Verifikasi semua studentId yang dikirim benar-benar berada pada kelas wali bersangkutan
    const studentIds = validRows
      .map((r) => (r.studentId || '').trim())
      .filter(Boolean);
    if (studentIds.length > 0) {
      const dbStudents = await prisma.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, studentClass: true },
      });
      const wrongClass = dbStudents.find(
        (u) => u.studentClass && u.studentClass.trim().toUpperCase() !== guard.cleanClass.toUpperCase()
      );
      if (wrongClass) {
        return {
          error: `Akses ditolak: Ditemukan siswa dari kelas ${wrongClass.studentClass} yang bukan kelas binaan Anda.`,
        };
      }
    }

    const nowIso = new Date().toISOString();
    const updaterTag = guard.access.isSuperAdmin
      ? `Admin Utama (${guard.access.userName})`
      : `Wali Kelas ${guard.cleanClass} (${guard.access.userName})`;

    const CHUNK_SIZE = 10;
    let savedCount = 0;
    for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
      const chunk = validRows.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((row) => {
          const sanitized = createEmptyStudentBiodata({
            ...row.biodata,
            fullName: row.biodata.fullName || row.studentName,
            nisn: row.biodata.nisn || row.studentNis || '',
            photoUrl: sanitizeBiodataPhotoUrl(row.biodata.photoUrl),
            updatedBy: updaterTag,
            updatedAt: nowIso,
          });
          const storageKey = resolveBiodataStorageKey({
            studentId: row.studentId,
            studentNis: sanitized.nisn || row.studentNis,
            studentName: row.studentName,
          });
          return prisma.setting.upsert({
            where: { key: storageKey },
            update: {
              value: JSON.stringify(sanitized),
              description: `Biodata Resmi Rapor Siswa: ${sanitized.fullName} (${guard.cleanClass})`,
            },
            create: {
              key: storageKey,
              value: JSON.stringify(sanitized),
              description: `Biodata Resmi Rapor Siswa: ${sanitized.fullName} (${guard.cleanClass})`,
            },
          });
        })
      );
      savedCount += chunk.length;
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');

    return {
      success: true,
      count: savedCount,
      message: `Berhasil menyimpan Biodata & NIS untuk ${savedCount} siswa kelas ${guard.cleanClass}.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan massal biodata siswa.') };
  }
}
