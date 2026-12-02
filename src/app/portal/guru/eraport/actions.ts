'use server';

import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import {
  getTeacherEReportAccess,
  saveEReportSettingsToDb,
  resolveSchoolHeadmaster,
  resolveClassWaliKelas,
  getEReportSettings,
} from '@/lib/eraport-service';
import {
  ExtracurricularItem,
  AchievementItem,
  PklItem,
  P5ProjectItem,
  EReportSettingsConfig,
  inferFaseFromClass,
  serializePklItems,
  normalizeKokurikulerLevel,
} from '@/lib/eraport-types';
import { isClassTargetMatch } from '@/lib/cbt-schedule';
import { findBestSubjectMatch, isUasExamTitle, isUtsExamTitle } from '@/lib/subject-code';
import { computeSmartReportScore, computeGradePredicate } from '@/lib/subject-seed';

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

export async function saveStudentEReportAction(input: SaveEReportInput) {
  try {
    const auth = await getCurrentAuthParams();
    if (!auth.authRole) {
      return { error: 'Sesi login tidak valid. Silakan login kembali.' };
    }

    const access = await getTeacherEReportAccess(auth);
    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === input.studentClass.trim().toUpperCase());

    if (!isAllowedClass) {
      return { error: `Anda tidak memiliki otorisasi E-Raport untuk kelas ${input.studentClass}.` };
    }

    if (!access.canEditBKFields && !access.canEditEkskulFields && !access.canEditWaliFields) {
      return { error: 'Jabatan Anda saat ini hanya memiliki akses lihat (read-only) untuk E-Raport.' };
    }

    const [settings, headmaster, wali] = await Promise.all([
      getEReportSettings(),
      resolveSchoolHeadmaster(),
      resolveClassWaliKelas(input.studentClass),
    ]);

    const existing = await prisma.studentEReport.findUnique({
      where: {
        studentName_academicYear_semester: {
          studentName: input.studentName.trim(),
          academicYear: input.academicYear,
          semester: input.semester,
        },
      },
    });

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

    const updatePayload: Prisma.StudentEReportUncheckedUpdateInput = {
      studentId: input.studentId || existing?.studentId || null,
      studentNis: input.studentNis || existing?.studentNis || null,
      studentClass: input.studentClass.trim(),
      phase: input.phase || inferFaseFromClass(input.studentClass),
      waliKelasId: wali.waliKelasId,
      waliKelasName: wali.waliKelasName,
      waliKelasNip: wali.waliKelasNip,
      headmasterName: headmaster.name,
      headmasterNip: headmaster.nip,
      reportDate: settings.reportDate,
      updatedBy: `${access.userName} (${access.jabatans.join(', ') || access.userRole})`,
    };

    if (access.canEditBKFields) {
      updatePayload.sickDays = cleanSick;
      updatePayload.permitDays = cleanPermit;
      updatePayload.absentDays = cleanAbsent;
      updatePayload.attitudeSpiritual = input.attitudeSpiritual || 'Baik';
      updatePayload.attitudeSocial = input.attitudeSocial || 'Baik';
      updatePayload.homeroomNotes = input.homeroomNotes?.trim() || '';
    }

    if (access.canEditEkskulFields) {
      updatePayload.extracurriculars = cleanEkskulJson;
    }

    if (access.canEditWaliFields) {
      updatePayload.achievements = cleanAchievJson;
      updatePayload.pklNotes = cleanPklValue;
      updatePayload.p5Projects = cleanP5Json;
      updatePayload.promotionStatus = input.promotionStatus || 'NAIK_KELAS';
      updatePayload.isPublishedToStudent = Boolean(input.isPublishedToStudent);
      updatePayload.publishedAt = input.isPublishedToStudent ? existing?.publishedAt || new Date() : null;
    }

    const saved = await prisma.studentEReport.upsert({
      where: {
        studentName_academicYear_semester: {
          studentName: input.studentName.trim(),
          academicYear: input.academicYear,
          semester: input.semester,
        },
      },
      update: updatePayload,
      create: {
        studentId: input.studentId || null,
        studentName: input.studentName.trim(),
        studentNis: input.studentNis || null,
        studentClass: input.studentClass.trim(),
        academicYear: input.academicYear,
        semester: input.semester,
        phase: input.phase || inferFaseFromClass(input.studentClass),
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
        waliKelasId: wali.waliKelasId,
        waliKelasName: wali.waliKelasName,
        waliKelasNip: wali.waliKelasNip,
        headmasterName: headmaster.name,
        headmasterNip: headmaster.nip,
        reportDate: settings.reportDate,
        updatedBy: `${access.userName} (${access.jabatans.join(', ') || access.userRole})`,
      },
    });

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
    const isAllowedClass =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === className.trim().toUpperCase());

    if (!isAllowedClass) {
      return { error: `Anda tidak memiliki izin mengelola E-Raport untuk kelas ${className}.` };
    }

    let savedCount = 0;
    for (const row of rows) {
      const res = await saveStudentEReportAction({
        ...row,
        studentClass: className,
        academicYear,
        semester,
      });
      if (res.success) savedCount++;
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return {
      success: true,
      count: savedCount,
      message: `Berhasil menyimpan data E-Raport untuk ${savedCount} siswa kelas ${className}.`,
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
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === params.className.trim().toUpperCase());

    if (!isAllowedClass || !access.canEditWaliFields) {
      return { error: 'Hanya Wali Kelas terkait, Wakasek, atau Admin Utama yang berwenang menerbitkan E-Raport.' };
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
    if (!access.canEditSettings && !access.isWaliKelas) {
      return { error: 'Akses ditolak: Pengaturan semester hanya dapat diubah oleh Admin / Kepsek / Wakasek.' };
    }
    const updated = await saveEReportSettingsToDb(input);
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyimpan pengaturan E-Raport.') };
  }
}

export async function syncClassCbtGradesToEReportAction(className: string) {
  try {
    const auth = await getCurrentAuthParams();
    const access = await getTeacherEReportAccess(auth);
    const isAllowed =
      access.isFullSchoolAccess ||
      access.allowedClasses.some((c) => c.toUpperCase() === className.trim().toUpperCase());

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
      // Cari subject yang cocok secara class-aware (mendukung alias PABP/PAI, spasi, &/DAN)
      const targetSubject = findBestSubjectMatch(
        relevantSubjects,
        exam.subject,
        className
      );
      if (!targetSubject) continue;

      const isUTS = isUtsExamTitle(exam.title);
      const isUAS = isUasExamTitle(exam.title);

      for (const att of exam.attempts) {
        if (att.studentClass && att.studentClass.trim().toUpperCase() !== className.trim().toUpperCase()) {
          continue;
        }

        const score = Math.round(att.score);
        const existingGrade = await prisma.studentGrade.findFirst({
          where: {
            subjectId: targetSubject.id,
            OR: [
              { studentName: att.studentName },
              ...(att.studentNis ? [{ studentNis: att.studentNis }] : []),
            ],
          },
        });

        let assignment = existingGrade?.assignment && existingGrade.assignment > 0 ? existingGrade.assignment : 0;
        let midExam = existingGrade?.midExam && existingGrade.midExam > 0 ? existingGrade.midExam : 0;
        let finalExam = existingGrade?.finalExam && existingGrade.finalExam > 0 ? existingGrade.finalExam : 0;

        if (isUTS) {
          midExam = score;
        } else if (isUAS) {
          finalExam = score;
        } else {
          assignment = score;
        }

        const finalScore = computeSmartReportScore(assignment, midExam, finalExam);
        const predicate = computeGradePredicate(finalScore);
        const notes = `Sinkronisasi Otomatis CBT: ${exam.title} (Skor: ${score})`;

        if (existingGrade) {
          await prisma.studentGrade.update({
            where: { id: existingGrade.id },
            data: {
              assignment,
              midExam,
              finalExam,
              finalGrade: predicate,
              studentClass: className,
              studentNis: att.studentNis || existingGrade.studentNis,
              notes,
              updatedBy: `E-Raport Sync (${access.userName})`,
            },
          });
        } else {
          await prisma.studentGrade.create({
            data: {
              subjectId: targetSubject.id,
              studentName: att.studentName,
              studentNis: att.studentNis,
              studentClass: className,
              assignment,
              midExam,
              finalExam,
              finalGrade: predicate,
              notes,
              updatedBy: `E-Raport Sync (${access.userName})`,
            },
          });
        }
        syncedCount++;
      }
    }

    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/siswa');

    return {
      success: true,
      syncedCount,
      message:
        syncedCount > 0
          ? `Berhasil menyinkronkan ${syncedCount} nilai ujian CBT ke Buku Nilai & E-Raport kelas ${className}!`
          : `Semua data CBT kelas ${className} sudah sinkron atau belum ada paket ujian yang terhubung ke Mata Pelajaran aktif.`,
    };
  } catch (error: unknown) {
    return { error: getEReportActionErrorMessage(error, 'Gagal menyinkronkan nilai CBT.') };
  }
}
