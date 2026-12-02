'use server';

import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { isClassOverlap, getEffectiveConflictWindow, CbtTimezone, parseDateTimeInputToIso } from '@/lib/cbt-schedule';
import {
  classifyStudentAttempts,
  normalizeSusulanGradePolicy,
  resolveEffectiveScoreForGrade,
  SusulanGradePolicy,
} from '@/lib/cbt-susulan';
import { findBestSubjectMatch, generateSmartSubjectCode, isUasExamTitle, isUtsExamTitle } from '@/lib/subject-code';
import { computeSmartReportScore, computeGradePredicate } from '@/lib/subject-seed';
import { isReligiousVariantParallel, normalizeReligion } from '@/lib/cbt-religion';
import { getKopSuratConfig, getWebSettings, getCbtTimezone } from '@/lib/settings';
import { getDynamicClassTargets, ensureDefaultJurusans } from '@/lib/jurusan-service';
import { clearDeviceSession, DeviceSessionData } from '@/lib/device-session';

function toSafeDateInTimezone(val?: string | Date | null, tz: CbtTimezone = 'WITA'): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  const iso = parseDateTimeInputToIso(val, tz);
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

// Helper: Generate clean 6-character alphanumeric token without confusing symbols (0, O, 1, I)
function generateRandomCbtToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let res = '';
  for (let i = 0; i < 6; i++) {
    res += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return res;
}

function getActionErrorMessage(error: unknown, fallback = 'Terjadi kesalahan sistem.'): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error.trim() !== '') {
    return error;
  }
  return fallback;
}

// 🔄 Rotate token periodically (every 5 mins or manual refresh by teacher)
export async function rotateExamToken(id: string, customToken?: string) {
  try {
    const current = await prisma.exam.findUnique({
      where: { id },
      select: {
        token: true,
        status: true,
        startTime: true,
        endTime: true,
        roomName: true,
        classTarget: true,
        targetReligion: true,
        subject: true,
        title: true,
        sharedSessionId: true,
      },
    });

    if (!current) {
      return { error: 'Ujian tidak ditemukan.' };
    }

    const currentPrimary = current.token ? current.token.split('|')[0].trim() : '';
    const nextToken = customToken?.trim().toUpperCase() || generateRandomCbtToken();

    // Store new token and keep old primary as fallback for grace period (graceful rotation)
    const combinedToken = currentPrimary && currentPrimary !== nextToken
      ? `${nextToken}|${currentPrimary}`
      : nextToken;

    const updated = await prisma.exam.update({
      where: { id },
      data: {
        token: combinedToken,
      },
    });

    // 🏢 SINKRONISASI LEVEL 3: Sesi Terpadu Ruangan (Multi-Jurusan / Multi-Agama / Multi-Paket Serentak)
    // Jika ujian ini berada di ruangan fisik & jadwal waktu yang sama (atau sharedSessionId),
    // sinkronkan token ke SELURUH ujian aktif di ruangan tersebut secara serentak (atomik)!
    const partnerConditions: Prisma.ExamWhereInput[] = [];
    if (current.startTime && current.endTime && current.roomName && current.roomName.trim() !== '') {
      partnerConditions.push({
        startTime: current.startTime,
        endTime: current.endTime,
        roomName: { equals: current.roomName.trim(), mode: 'insensitive' as const },
      });
    }
    if (current.sharedSessionId) {
      partnerConditions.push({
        sharedSessionId: current.sharedSessionId,
      });
    }

    if (partnerConditions.length > 0) {
      await prisma.exam.updateMany({
        where: {
          id: { not: id },
          status: { not: 'ARCHIVED' },
          OR: partnerConditions,
        },
        data: {
          token: combinedToken,
          updatedAt: new Date(),
        },
      });
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${id}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${id}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${id}`);
    revalidatePath('/ujian');

    return {
      success: true,
      displayToken: nextToken,
      token: combinedToken,
      updatedAt: updated.updatedAt,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function toggleExamSession(
  id: string,
  openSession: boolean,
  customToken?: string,
  extensionMinutes?: number,
  options?: {
    isSusulan?: boolean;
    susulanAllowRetake?: boolean;
    susulanGradePolicy?: SusulanGradePolicy;
  }
) {
  try {
    const current = await prisma.exam.findUnique({
      where: { id },
      select: {
        token: true,
        status: true,
        startTime: true,
        endTime: true,
        roomName: true,
        classTarget: true,
        targetReligion: true,
        subject: true,
        title: true,
        sharedSessionId: true,
        duration: true,
        susulanAllowRetake: true,
        susulanGradePolicy: true,
      },
    });

    if (!current) {
      return { error: 'Ujian tidak ditemukan.' };
    }

    const now = new Date();
    const isPostSchedule = Boolean(
      current.endTime && now.getTime() > new Date(current.endTime).getTime()
    );
    const activateAsSusulan = openSession && Boolean(options?.isSusulan ?? isPostSchedule);

    // 🔑 Jika diaktifkan pasca jadwal / mode susulan / tambah waktu -> buat token baru agar terpisah dari token sebelumnya
    let token = customToken?.trim().toUpperCase();
    if (openSession) {
      if (activateAsSusulan || isPostSchedule || (extensionMinutes && extensionMinutes > 0)) {
        if (!token) token = generateRandomCbtToken();
      } else if (!token) {
        const currentPrimary = current?.token ? current.token.split('|')[0].trim() : '';
        token = currentPrimary || generateRandomCbtToken();
      }
    }

    // Hanya perpanjang endTime jika pengawas secara eksplisit menambah menit waktu (extensionMinutes).
    // Untuk Sesi Susulan, pertahankan endTime jadwal reguler agar saat Tutup Sesi langsung menutup kembali!
    let newEndTime = current.endTime;
    if (openSession && extensionMinutes && extensionMinutes > 0) {
      const baseMs = (current.endTime && new Date(current.endTime).getTime() > now.getTime())
        ? new Date(current.endTime).getTime()
        : now.getTime();
      newEndTime = new Date(baseMs + extensionMinutes * 60 * 1000);
    }

    const currentPrimary = current?.token ? current.token.split('|')[0].trim() : '';
    const combinedToken = token
      ? (currentPrimary && currentPrimary !== token ? `${token} | ${currentPrimary}` : token)
      : current?.token;

    const nextAllowRetake =
      typeof options?.susulanAllowRetake === 'boolean'
        ? options.susulanAllowRetake
        : current.susulanAllowRetake;
    const nextGradePolicy = options?.susulanGradePolicy
      ? normalizeSusulanGradePolicy(options.susulanGradePolicy)
      : normalizeSusulanGradePolicy(current.susulanGradePolicy);

    const sessionPatch = openSession
      ? {
        status: 'ACTIVE',
        updatedAt: now,
        manualClosed: false,
        susulanActive: activateAsSusulan,
        susulanAllowRetake: nextAllowRetake,
        susulanGradePolicy: nextGradePolicy,
        ...(activateAsSusulan ? { susulanOpenedAt: now } : {}),
        ...(token ? { token: combinedToken } : {}),
        ...(newEndTime !== current.endTime ? { endTime: newEndTime } : {}),
      }
      : {
        status: 'PUBLISHED',
        susulanActive: false,
        manualClosed: true,
        updatedAt: now,
      };

    const updated = await prisma.exam.update({
      where: { id },
      data: sessionPatch,
    });

    // 🏢 SINKRONISASI LEVEL 3: Sesi Terpadu Ruangan (Multi-Jurusan / Multi-Agama / Multi-Paket Serentak)
    const partnerConditions: Prisma.ExamWhereInput[] = [];
    if (current.startTime && current.endTime && current.roomName && current.roomName.trim() !== '') {
      partnerConditions.push({
        startTime: current.startTime,
        endTime: current.endTime,
        roomName: { equals: current.roomName.trim(), mode: 'insensitive' as const },
      });
    }
    if (current.sharedSessionId) {
      partnerConditions.push({
        sharedSessionId: current.sharedSessionId,
      });
    }

    if (partnerConditions.length > 0) {
      await prisma.exam.updateMany({
        where: {
          id: { not: id },
          status: { not: 'ARCHIVED' },
          OR: partnerConditions,
        },
        data: sessionPatch,
      });
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${id}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${id}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${id}`);
    revalidatePath('/ujian');
    return {
      success: true,
      data: {
        ...updated,
        displayToken: token || (updated.token ? updated.token.split('|')[0].trim() : ''),
      }
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function updateSusulanSettingsAction(params: {
  examId: string;
  susulanAllowRetake?: boolean;
  susulanGradePolicy?: SusulanGradePolicy;
}) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(params.examId);
    const cookieStore = await cookies();
    const role = cookieStore.get('auth_token')?.value;
    if (!authCheck.allowed && role !== 'Guru' && role !== 'Super Admin') {
      return { error: authCheck.error || 'Tidak memiliki izin mengubah pengaturan susulan.' };
    }

    const current = await prisma.exam.findUnique({
      where: { id: params.examId },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        roomName: true,
        sharedSessionId: true,
      },
    });
    if (!current) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    const patchData: {
      susulanAllowRetake?: boolean;
      susulanGradePolicy?: SusulanGradePolicy;
    } = {};

    if (typeof params.susulanAllowRetake === 'boolean') {
      patchData.susulanAllowRetake = params.susulanAllowRetake;
    }
    if (params.susulanGradePolicy) {
      patchData.susulanGradePolicy = normalizeSusulanGradePolicy(params.susulanGradePolicy);
    }

    const updated = await prisma.exam.update({
      where: { id: params.examId },
      data: patchData,
      select: {
        id: true,
        susulanActive: true,
        susulanAllowRetake: true,
        susulanGradePolicy: true,
      },
    });

    const partnerConditions: Prisma.ExamWhereInput[] = [];
    if (current.startTime && current.endTime && current.roomName && current.roomName.trim() !== '') {
      partnerConditions.push({
        startTime: current.startTime,
        endTime: current.endTime,
        roomName: { equals: current.roomName.trim(), mode: 'insensitive' as const },
      });
    }
    if (current.sharedSessionId) {
      partnerConditions.push({ sharedSessionId: current.sharedSessionId });
    }
    if (partnerConditions.length > 0) {
      await prisma.exam.updateMany({
        where: {
          id: { not: params.examId },
          status: { not: 'ARCHIVED' },
          OR: partnerConditions,
        },
        data: patchData,
      });
    }

    revalidatePath(`/admin/cbt/${params.examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${params.examId}`);
    revalidatePath(`/portal/pengawas/cbt/${params.examId}`);
    revalidatePath('/ujian');

    return { success: true, data: updated };
  } catch (error: unknown) {
    return {
      error: error instanceof Error ? error.message : 'Gagal memperbarui aturan susulan.',
    };
  }
}

/**
 * ⏱️ Tambah Waktu Ujian Ruangan & Rilis Token Baru (Oleh Pengawas / Admin)
 * Sesuai kebutuhan: memperpanjang waktu ujian sekaligus menghasilkan TOKEN BARU.
 */
export async function extendExamRoomSessionAction(
  examId: string,
  additionalMinutes: number = 15
) {
  try {
    const current = await prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        title: true,
        subject: true,
        classTarget: true,
        startTime: true,
        endTime: true,
        token: true,
        roomName: true,
        sharedSessionId: true,
        duration: true,
      },
    });

    if (!current) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    const now = new Date();
    const currentEndMs = current.endTime ? new Date(current.endTime).getTime() : now.getTime();
    const isPostSchedule = Boolean(current.endTime && now.getTime() > currentEndMs);
    const baseTimeMs = Math.max(now.getTime(), currentEndMs);
    const newEndTime = new Date(baseTimeMs + additionalMinutes * 60 * 1000);

    // 🔑 Generate TOKEN BARU acak 6-karakter
    const newToken = generateRandomCbtToken();
    const currentPrimary = current.token ? current.token.split('|')[0].trim() : '';
    const combinedToken = currentPrimary ? `${newToken} | ${currentPrimary}` : newToken;

    // 1. Update paket ujian utama (jika pasca-jadwal, jangan geser endTime lintas hari)
    await prisma.exam.update({
      where: { id: examId },
      data: {
        status: 'ACTIVE',
        manualClosed: false,
        ...(!isPostSchedule ? { endTime: newEndTime } : {}),
        token: combinedToken,
        updatedAt: now,
        ...(isPostSchedule ? { susulanActive: true, susulanOpenedAt: now } : {}),
      },
    });

    // 2. Sinkronkan ke paket ujian paralel di ruangan yang sama
    const partnerConditions: Prisma.ExamWhereInput[] = [];
    if (current.startTime && current.endTime && current.roomName && current.roomName.trim() !== '') {
      partnerConditions.push({
        roomName: { equals: current.roomName.trim(), mode: 'insensitive' as const },
        startTime: current.startTime,
        endTime: current.endTime,
      });
    }
    if (current.sharedSessionId) {
      partnerConditions.push({ sharedSessionId: current.sharedSessionId });
    }

    if (partnerConditions.length > 0) {
      await prisma.exam.updateMany({
        where: {
          id: { not: examId },
          status: { not: 'ARCHIVED' },
          OR: partnerConditions,
        },
        data: {
          status: 'ACTIVE',
          manualClosed: false,
          ...(!isPostSchedule ? { endTime: newEndTime } : {}),
          token: combinedToken,
          updatedAt: now,
          ...(isPostSchedule ? { susulanActive: true, susulanOpenedAt: now } : {}),
        },
      });
    }

    // 3. Tambahkan waktu ekstra ke seluruh siswa yang sedang aktif mengerjakan di sesi ini
    const examIdsToUpdate = [examId];
    if (partnerConditions.length > 0) {
      const partners = await prisma.exam.findMany({
        where: { id: { not: examId }, status: { not: 'ARCHIVED' }, OR: partnerConditions },
        select: { id: true },
      });
      partners.forEach((p) => examIdsToUpdate.push(p.id));
    }

    await prisma.examAttempt.updateMany({
      where: {
        examId: { in: examIdsToUpdate },
        status: 'IN_PROGRESS',
      },
      data: {
        extraTimeMinutes: { increment: additionalMinutes },
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${examId}`);
    revalidatePath('/ujian');

    return {
      success: true,
      displayToken: newToken,
      newEndTime: newEndTime.toISOString(),
      additionalMinutes,
      message: `Waktu ujian berhasil diperpanjang +${additionalMinutes} menit. TOKEN BARU DIRILIS: ${newToken}`,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error, 'Gagal memperpanjang waktu ujian.') };
  }
}

export interface ScheduleConflictExam {
  id: string;
  title: string;
  subject: string;
  classTarget: string;
  startTime: Date | null;
  endTime: Date | null;
  duration: number;
  targetReligion?: string | null;
}

/**
 * 🛡️ Anti-Collision Schedule Checker
 * Detects if an exam schedule overlaps with existing active exams for the same class
 * Mendukung pengecualian cerdas untuk varian agama paralel (misal PAI & PAK serentak di kelas yang sama)
 */
export async function checkExamScheduleConflict(params: {
  examId?: string;
  classTarget: string;
  startTime?: string | Date | null;
  endTime?: string | Date | null;
  targetReligion?: string | null;
}) {
  try {
    if (!params.startTime || !params.endTime) {
      return { hasConflict: false, conflicts: [] };
    }

    const start = new Date(params.startTime);
    const end = new Date(params.endTime);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return { hasConflict: false, conflicts: [] };
    }

    if (start >= end) {
      return {
        hasConflict: true,
        conflicts: [],
        message: 'Jadwal Mulai harus lebih awal dari Jadwal Selesai.',
      };
    }

    // Overlap condition: existing.startTime < newEnd && existing.endTime > newStart
    // Ambil seluruh kandidat ujian aktif pada rentang waktu ini, lalu uji overlap kelas & jurusan secara cerdas
    const timeCandidates = await prisma.exam.findMany({
      where: {
        ...(params.examId ? { id: { not: params.examId } } : {}),
        status: { not: 'ARCHIVED' },
        startTime: { not: null, lt: end },
        endTime: { not: null, gt: start },
      },
      select: {
        id: true,
        title: true,
        subject: true,
        classTarget: true,
        startTime: true,
        endTime: true,
        duration: true,
        targetReligion: true,
      },
    });

    const conflicting = timeCandidates.filter((c) => {
      // 0. Uji overlap rentang waktu efektif (lindungi dari endTime melar > 12 jam)
      const candWin = getEffectiveConflictWindow(c.startTime, c.endTime, c.duration);
      if (!candWin || !(candWin.startMs < end.getTime() && candWin.endMs > start.getTime())) {
        return false;
      }

      // 1. Uji apakah kelas / rombel beririsan
      const overlapsClass = isClassOverlap(c.classTarget, params.classTarget);
      if (!overlapsClass) return false;

      // 2. 🕌 Smart Exemption Varian Agama Paralel:
      // Jika dua ujian memiliki target agama spesifik yang berbeda (misal yang satu Islam dan yang satu Kristen),
      // maka ini BUKAN BENTROK karena memang sengaja dijadwalkan bersamaan untuk siswa yang berbeda agama.
      const candRel = normalizeReligion(c.targetReligion) !== 'ALL'
        ? normalizeReligion(c.targetReligion)
        : (() => {
          const t = `${c.subject || ''} ${c.title || ''}`.toUpperCase();
          if (
            t.includes('ISLAM') ||
            t.includes('PAI') ||
            t.includes('PABP') ||
            t.includes('BTA') ||
            t.includes('BTQ') ||
            t.includes('QURAN') ||
            t.includes("QUR'AN") ||
            t.includes('TAHFIDZ') ||
            t.includes('FIQIH') ||
            t.includes('AQIDAH')
          ) return 'ISLAM';
          if (
            t.includes('KRISTEN') ||
            t.includes('PAK') ||
            t.includes('PROTESTAN')
          ) return 'KRISTEN';
          if (t.includes('KATOLIK')) return 'KATOLIK';
          if (t.includes('HINDU')) return 'HINDU';
          if (t.includes('BUDDHA') || t.includes('BUDHA')) return 'BUDDHA';
          if (t.includes('KHONGHUCU') || t.includes('KONGHUCU')) return 'KHONGHUCU';
          return 'ALL';
        })();

      if (isReligiousVariantParallel(candRel, params.targetReligion)) {
        return false;
      }

      return true;
    });

    if (conflicting.length > 0) {
      return {
        hasConflict: true,
        conflicts: conflicting,
        message: `Terdeteksi ${conflicting.length} jadwal ujian yang bentrok untuk kelas ${params.classTarget}!`,
      };
    }

    return { hasConflict: false, conflicts: [] };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error), hasConflict: false, conflicts: [] };
  }
}

export async function createExam(data: {
  title: string;
  subject: string;
  classTarget: string;
  duration: number;
  token?: string;
  description?: string;
  status?: string;
  shuffleQuestions?: boolean;
  authorName?: string;
  startTime?: string | Date | null;
  endTime?: string | Date | null;
  allowConflict?: boolean;
  targetReligion?: string | null;
  proctorId?: string | null;
  proctorName?: string | null;
  proctorNip?: string | null;
  proctor2Id?: string | null;
  proctor2Name?: string | null;
  roomName?: string | null;
}) {
  try {
    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const userName = cookieStore.get('auth_name')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    // Guru otomatis terikat ke nama akun login miliknya sendiri; Super Admin bebas menentukan authorName
    const finalAuthorName = isSuperAdmin
      ? (data.authorName?.trim() || userName || 'Admin Utama')
      : (userName || data.authorName || 'Guru Pengampu');

    if (data.startTime && data.endTime && !data.allowConflict) {
      const conflictCheck = await checkExamScheduleConflict({
        classTarget: data.classTarget || 'Semua Kelas',
        startTime: data.startTime,
        endTime: data.endTime,
        targetReligion: data.targetReligion || 'ALL',
      });

      if (conflictCheck.hasConflict && conflictCheck.conflicts.length > 0) {
        return {
          error: conflictCheck.message || 'Jadwal ujian bentrok dengan ujian lain!',
          conflict: true,
          conflicts: conflictCheck.conflicts,
        };
      }
    }

    const exam = await prisma.exam.create({
      data: {
        title: data.title,
        subject: data.subject,
        classTarget: data.classTarget || 'Semua Kelas',
        duration: Number(data.duration) || 60,
        token: data.token?.trim() || null,
        description: data.description || null,
        status: data.status || 'PUBLISHED',
        shuffleQuestions: data.shuffleQuestions ?? true,
        authorName: finalAuthorName,
        startTime: toSafeDateInTimezone(data.startTime),
        endTime: toSafeDateInTimezone(data.endTime),
        targetReligion: data.targetReligion || 'ALL',
        proctorId: data.proctorId ?? null,
        proctorName: data.proctorName?.trim() || null,
        proctorNip: data.proctorNip?.trim() || null,
        proctor2Id: data.proctor2Id ?? null,
        proctor2Name: data.proctor2Name?.trim() || null,
        roomName: data.roomName?.trim() || 'Ruang Utama',
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/pengawas/cbt');
    return { success: true, data: exam };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function updateExam(
  id: string,
  data: {
    title?: string;
    subject?: string;
    classTarget?: string;
    duration?: number;
    token?: string;
    description?: string;
    status?: string;
    shuffleQuestions?: boolean;
    authorName?: string;
    startTime?: string | Date | null;
    endTime?: string | Date | null;
    allowConflict?: boolean;
    targetReligion?: string | null;
    proctorId?: string | null;
    proctorName?: string | null;
    proctorNip?: string | null;
    proctor2Id?: string | null;
    proctor2Name?: string | null;
    roomName?: string | null;
  }
) {
  try {
    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const userName = cookieStore.get('auth_name')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    const existingExam = await prisma.exam.findUnique({ where: { id } });
    if (!existingExam) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    // Otorisasi: Guru hanya boleh mengubah paket ujian miliknya sendiri
    if (!isSuperAdmin && existingExam.authorName && userName) {
      const a = existingExam.authorName.trim().toLowerCase();
      const u = userName.trim().toLowerCase();
      if (a !== u && !a.includes(u) && !u.includes(a)) {
        return { error: 'Akses ditolak: Anda hanya dapat mengubah paket ujian milik Anda sendiri.' };
      }
    }

    if (data.startTime && data.endTime && !data.allowConflict) {
      const targetClass =
        data.classTarget ||
        (await prisma.exam.findUnique({ where: { id }, select: { classTarget: true } }))?.classTarget ||
        'Semua Kelas';

      const conflictCheck = await checkExamScheduleConflict({
        examId: id,
        classTarget: targetClass,
        startTime: data.startTime,
        endTime: data.endTime,
        targetReligion: data.targetReligion !== undefined ? data.targetReligion : existingExam.targetReligion,
      });

      if (conflictCheck.hasConflict && conflictCheck.conflicts.length > 0) {
        return {
          error: conflictCheck.message || 'Jadwal ujian bentrok dengan ujian lain!',
          conflict: true,
          conflicts: conflictCheck.conflicts,
        };
      }
    }

    const updated = await prisma.exam.update({
      where: { id },
      data: {
        ...(data.title && { title: data.title }),
        ...(data.subject && { subject: data.subject }),
        ...(data.classTarget && { classTarget: data.classTarget }),
        ...(data.duration && { duration: Number(data.duration) }),
        ...(data.token !== undefined && { token: data.token?.trim() || null }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.status && { status: data.status }),
        // 🔒 authorName bersifat immutable saat update paket ujian demi mencegah kebocoran bank soal
        ...(data.shuffleQuestions !== undefined && { shuffleQuestions: data.shuffleQuestions }),
        ...(data.startTime !== undefined && { startTime: toSafeDateInTimezone(data.startTime) }),
        ...(data.endTime !== undefined && { endTime: toSafeDateInTimezone(data.endTime) }),
        ...((data.startTime !== undefined || data.endTime !== undefined || data.status === 'PUBLISHED') && {
          manualClosed: false,
        }),
        ...(data.targetReligion !== undefined && { targetReligion: data.targetReligion || 'ALL' }),
        ...(data.proctorId !== undefined && { proctorId: data.proctorId }),
        ...(data.proctorName !== undefined && { proctorName: data.proctorName?.trim() || null }),
        ...(data.proctorNip !== undefined && { proctorNip: data.proctorNip?.trim() || null }),
        ...(data.proctor2Id !== undefined && { proctor2Id: data.proctor2Id }),
        ...(data.proctor2Name !== undefined && { proctor2Name: data.proctor2Name?.trim() || null }),
        ...(data.roomName !== undefined && { roomName: data.roomName?.trim() || 'Ruang Utama' }),
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${id}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${id}`);
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/pengawas/cbt');
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 📦 Batch Update Exam Schedules (Kolektif)
 * Allows updating multiple exam start/end times at once with collision verification
 */
export async function batchUpdateExamSchedules(
  schedules: Array<{
    id: string;
    startTime: string | Date | null;
    endTime: string | Date | null;
  }>,
  allowConflict = false
) {
  try {
    if (!schedules || schedules.length === 0) {
      return { success: false, error: 'Tidak ada jadwal yang dipilih untuk diperbarui.' };
    }

    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const userName = cookieStore.get('auth_name')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    // 🔒 Otorisasi Ketat: Guru hanya dapat memperbarui jadwal paket ujian miliknya sendiri
    if (!isSuperAdmin) {
      const examIds = schedules.map((s) => s.id);
      const targetExams = await prisma.exam.findMany({
        where: { id: { in: examIds } },
        select: { id: true, title: true, authorName: true },
      });
      const cleanUser = userName ? userName.trim().toLowerCase() : '';
      for (const ex of targetExams) {
        const cleanAuthor = ex.authorName ? ex.authorName.trim().toLowerCase() : '';
        if (cleanAuthor && cleanUser && cleanAuthor !== cleanUser && !cleanAuthor.includes(cleanUser) && !cleanUser.includes(cleanAuthor)) {
          return {
            error: `Akses ditolak: Anda tidak memiliki izin mengubah jadwal ujian "${ex.title}" milik ${ex.authorName}.`
          };
        }
      }
    }

    // Validasi urutan waktu mulai dan selesai
    for (const item of schedules) {
      if (item.startTime && item.endTime) {
        const s = toSafeDateInTimezone(item.startTime);
        const e = toSafeDateInTimezone(item.endTime);
        if (s && e && s >= e) {
          return { error: 'Jadwal Mulai harus lebih awal daripada Jadwal Selesai.' };
        }
      }
    }

    // Step 1: Pre-validate conflicts if allowConflict is false
    if (!allowConflict) {
      for (const item of schedules) {
        if (item.startTime && item.endTime) {
          const exam = await prisma.exam.findUnique({
            where: { id: item.id },
            select: { id: true, title: true, classTarget: true, targetReligion: true },
          });
          if (exam) {
            const conflictCheck = await checkExamScheduleConflict({
              examId: item.id,
              classTarget: exam.classTarget,
              startTime: item.startTime,
              endTime: item.endTime,
              targetReligion: exam.targetReligion,
            });
            if (conflictCheck.hasConflict && conflictCheck.conflicts.length > 0) {
              return {
                error: `Ujian "${exam.title}" (${exam.classTarget}) bentrok dengan jadwal lain!`,
                conflict: true,
                conflicts: conflictCheck.conflicts,
              };
            }
          }
        }
      }
    }

    // Step 2: Apply updates
    const updatedExams = [];
    for (const item of schedules) {
      const updated = await prisma.exam.update({
        where: { id: item.id },
        data: {
          startTime: toSafeDateInTimezone(item.startTime),
          endTime: toSafeDateInTimezone(item.endTime),
        },
      });
      updatedExams.push(updated);
    }

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/portal/siswa');
    return { success: true, count: updatedExams.length, data: updatedExams };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 📋 Batch Create Exams With Schedule
 * Allows creating multiple scheduled exams at once (e.g. from collective wizard or import)
 */
export async function batchCreateExamsWithSchedule(
  examsData: Array<{
    title: string;
    subject: string;
    classTarget: string;
    duration: number;
    startTime?: string | Date | null;
    endTime?: string | Date | null;
    authorName?: string;
  }>
) {
  try {
    if (!examsData || examsData.length === 0) {
      return { success: false, error: 'Data paket ujian kosong.' };
    }

    const created = [];
    for (const item of examsData) {
      const token = generateRandomCbtToken();
      const exam = await prisma.exam.create({
        data: {
          title: item.title,
          subject: item.subject,
          classTarget: item.classTarget,
          duration: Number(item.duration) || 60,
          token: `${token}|${new Date().toISOString()}`,
          authorName: item.authorName || 'Guru Pengampu',
          status: 'PUBLISHED',
          shuffleQuestions: true,
          startTime: item.startTime ? new Date(item.startTime) : null,
          endTime: item.endTime ? new Date(item.endTime) : null,
        },
      });
      created.push(exam);
    }

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/portal/siswa');
    return { success: true, count: created.length, data: created };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function deleteExam(id: string) {
  try {
    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const userName = cookieStore.get('auth_name')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    const existingExam = await prisma.exam.findUnique({ where: { id } });
    if (!existingExam) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    // Otorisasi: Guru hanya boleh menghapus paket ujian miliknya sendiri; Super Admin bebas menghapus ujian apapun
    if (!isSuperAdmin && existingExam.authorName && userName) {
      const a = existingExam.authorName.trim().toLowerCase();
      const u = userName.trim().toLowerCase();
      if (a !== u && !a.includes(u) && !u.includes(a)) {
        return { error: 'Akses ditolak: Anda hanya dapat menghapus paket ujian milik Anda sendiri.' };
      }
    }

    await prisma.exam.delete({ where: { id } });
    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa/cbt');
    return { success: true };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

async function verifyExamAuthorOrAdmin(examId: string) {
  const cookieStore = await cookies();
  const userRole = cookieStore.get('auth_token')?.value;
  const userName = cookieStore.get('auth_name')?.value;
  const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';
  if (isSuperAdmin) return { allowed: true };

  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: { authorName: true },
  });
  if (!exam) return { allowed: false, error: 'Paket ujian tidak ditemukan.' };

  if (exam.authorName && userName) {
    const a = exam.authorName.trim().toLowerCase();
    const u = userName.trim().toLowerCase();
    if (a === u || a.includes(u) || u.includes(a)) {
      return { allowed: true };
    }
  }

  return {
    allowed: false,
    error: 'Akses ditolak: Anda bertugas sebagai Pengawas dan tidak memiliki wewenang untuk menambah, mengubah, atau menghapus butir soal.'
  };
}

export async function createQuestion(data: {
  examId: string;
  questionText: string;
  imageUrl?: string | null;
  options: string[];
  correctAnswer: string;
  points?: number;
}) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(data.examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    // Ambil order terakhir & total count agar soal baru berada persis di urutan paling bawah secara berurutan
    const [lastQuestion, currentCount] = await Promise.all([
      prisma.examQuestion.findFirst({
        where: { examId: data.examId },
        orderBy: [{ order: 'desc' }, { createdAt: 'desc' }],
        select: { order: true },
      }),
      prisma.examQuestion.count({
        where: { examId: data.examId },
      }),
    ]);
    const nextOrder = Math.max((lastQuestion?.order !== undefined && lastQuestion?.order !== null ? lastQuestion.order + 1 : 0), currentCount);

    const question = await prisma.examQuestion.create({
      data: {
        examId: data.examId,
        questionText: data.questionText,
        imageUrl: data.imageUrl?.trim() || null,
        options: JSON.stringify(data.options),
        correctAnswer: data.correctAnswer,
        points: Number(data.points) || 10,
        order: nextOrder,
      },
    });

    revalidatePath(`/admin/cbt/${data.examId}`);
    return { success: true, data: question };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function createBatchQuestions(
  examId: string,
  questions: Array<{
    questionText: string;
    imageUrl?: string | null;
    options: string[];
    correctAnswer: string;
    points?: number;
  }>
) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    if (!questions || questions.length === 0) {
      return { error: 'Daftar butir soal tidak boleh kosong.' };
    }

    const [lastQuestion, currentCount] = await Promise.all([
      prisma.examQuestion.findFirst({
        where: { examId },
        orderBy: [{ order: 'desc' }, { createdAt: 'desc' }],
        select: { order: true },
      }),
      prisma.examQuestion.count({
        where: { examId },
      }),
    ]);
    const baseOrder = Math.max((lastQuestion?.order !== undefined && lastQuestion?.order !== null ? lastQuestion.order + 1 : 0), currentCount);

    const created = await prisma.$transaction(
      questions.map((q, idx) =>
        prisma.examQuestion.create({
          data: {
            examId,
            questionText: q.questionText.trim(),
            imageUrl: q.imageUrl?.trim() || null,
            options: JSON.stringify(q.options),
            correctAnswer: q.correctAnswer,
            points: Number(q.points) || 10,
            order: baseOrder + idx,
          },
        })
      )
    );

    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/admin/cbt');
    revalidatePath(`/portal/siswa/cbt/${examId}`);
    return { success: true, count: created.length, data: created };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function updateQuestion(
  questionId: string,
  examId: string,
  data: {
    questionText?: string;
    imageUrl?: string | null;
    options?: string[];
    correctAnswer?: string;
    points?: number;
  }
) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    const updated = await prisma.examQuestion.update({
      where: { id: questionId },
      data: {
        ...(data.questionText !== undefined && { questionText: data.questionText.trim() }),
        ...(data.imageUrl !== undefined && { imageUrl: data.imageUrl?.trim() || null }),
        ...(data.options !== undefined && { options: JSON.stringify(data.options) }),
        ...(data.correctAnswer !== undefined && { correctAnswer: data.correctAnswer }),
        ...(data.points !== undefined && { points: Number(data.points) }),
      },
    });

    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true, data: updated };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function deleteQuestion(questionId: string, examId: string) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    await prisma.examQuestion.delete({ where: { id: questionId } });
    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🗑️ Hapus Butir Soal Terpilih Secara Kolektif (Bulk Delete Questions)
 */
export async function deleteBulkQuestions(questionIds: string[], examId: string) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    if (!questionIds || questionIds.length === 0) {
      return { error: 'Tidak ada butir soal yang dipilih untuk dihapus.' };
    }

    const res = await prisma.examQuestion.deleteMany({
      where: {
        id: { in: questionIds },
        examId: examId,
      },
    });

    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true, count: res.count };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🗑️ Hapus Semua Butir Soal Sekaligus (Reset All Questions)
 */
export async function deleteAllQuestions(examId: string) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    const res = await prisma.examQuestion.deleteMany({
      where: { examId: examId },
    });

    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true, count: res.count };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * ⚡ Bagi Rata Nilai Soal Otomatis (Auto-Distribute Question Points)
 * Contoh: 40 butir soal dengan target nilai total 100 -> otomatis 2.5 poin per butir soal.
 */
export async function autoDistributeExamPointsAction(
  examId: string,
  targetTotalPoints: number = 100
) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { success: false, error: authCheck.error };
    }

    if (!targetTotalPoints || targetTotalPoints <= 0) {
      return { success: false, error: 'Target nilai total harus lebih besar dari 0.' };
    }

    const questions = await prisma.examQuestion.findMany({
      where: { examId },
      orderBy: [
        { order: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
    });

    if (questions.length === 0) {
      return { success: false, error: 'Belum ada butir soal dalam ujian ini untuk dibagi nilainya.' };
    }

    const count = questions.length;
    // Calculate points per question rounded to 2 decimals (e.g. 100 / 40 = 2.5)
    const pointsPerQuestion = Math.round((targetTotalPoints / count) * 100) / 100;

    await prisma.$transaction(
      questions.map((q, idx) =>
        prisma.examQuestion.update({
          where: { id: q.id },
          data: {
            points: pointsPerQuestion,
            order: idx, // Normalisasi order agar urutan soal konsisten dan tidak acak
          },
        })
      )
    );

    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/admin/cbt');
    revalidatePath(`/portal/siswa/cbt/${examId}`);

    return {
      success: true,
      pointsPerQuestion,
      targetTotalPoints,
      totalQuestions: count,
      message: `Nilai berhasil dibagi rata! Setiap soal (${count} butir) kini bernilai ${pointsPerQuestion} poin (Total: ${Math.round(pointsPerQuestion * count * 100) / 100} poin).`,
    };
  } catch (error: unknown) {
    console.error('Error auto-distributing exam points:', error);
    return { success: false, error: getActionErrorMessage(error, 'Gagal membagikan nilai soal secara otomatis.') };
  }
}

/**
 * 🔢 Urutkan Ulang Butir Soal Berdasarkan Daftar ID (Batch Reorder Questions)
 */
export async function reorderExamQuestions(examId: string, orderedQuestionIds: string[]) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    if (!orderedQuestionIds || orderedQuestionIds.length === 0) {
      return { error: 'Daftar ID soal tidak valid.' };
    }

    await prisma.$transaction(
      orderedQuestionIds.map((id, index) =>
        prisma.examQuestion.update({
          where: { id },
          data: { order: index },
        })
      )
    );

    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * ⬆️⬇️ Pindahkan Urutan Soal (Move Up / Down)
 */
export async function moveQuestionOrder(
  examId: string,
  questionId: string,
  direction: 'up' | 'down'
) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    const allQuestions = await prisma.examQuestion.findMany({
      where: { examId },
      orderBy: [
        { order: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      select: { id: true, order: true },
    });

    const currentIndex = allQuestions.findIndex((q) => q.id === questionId);
    if (currentIndex === -1) {
      return { error: 'Soal tidak ditemukan.' };
    }

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= allQuestions.length) {
      return { success: true }; // Sudah di posisi paling atas / bawah
    }

    // Tukar posisi di array
    const targetQuestion = allQuestions[targetIndex];
    const currentQuestion = allQuestions[currentIndex];

    // Simpan order baru di transaksi
    await prisma.$transaction([
      prisma.examQuestion.update({
        where: { id: currentQuestion.id },
        data: { order: targetIndex },
      }),
      prisma.examQuestion.update({
        where: { id: targetQuestion.id },
        data: { order: currentIndex },
      }),
    ]);

    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function deleteAttempt(attemptId: string, examId: string) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    await prisma.examAttempt.delete({ where: { id: attemptId } });
    revalidatePath(`/admin/cbt/${examId}`);
    return { success: true };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function deleteBulkAttempts(attemptIds: string[], examId: string) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    const cleanIds = Array.from(new Set(attemptIds.map((id) => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      return { error: 'Pilih minimal satu data nilai siswa untuk dihapus.' };
    }

    const existingAttempts = await prisma.examAttempt.findMany({
      where: {
        id: { in: cleanIds },
        examId,
      },
      select: {
        id: true,
        studentName: true,
        studentNis: true,
      },
    });

    if (existingAttempts.length === 0) {
      return { error: 'Data nilai yang dipilih tidak ditemukan pada paket ujian ini.' };
    }

    const deletedRes = await prisma.examAttempt.deleteMany({
      where: {
        id: { in: existingAttempts.map((a) => a.id) },
        examId,
      },
    });

    // Lepaskan kunci sesi perangkat secara best-effort untuk siswa yang nilainya dihapus
    const nisList = Array.from(
      new Set(existingAttempts.map((a) => (a.studentNis || '').trim()).filter(Boolean))
    );
    const nameList = Array.from(
      new Set(existingAttempts.map((a) => (a.studentName || '').trim()).filter(Boolean))
    );

    if (nisList.length > 0 || nameList.length > 0) {
      try {
        const matchedUsers = await prisma.user.findMany({
          where: {
            role: 'Siswa',
            OR: [
              ...(nisList.length > 0 ? [{ username: { in: nisList } }, { nisn: { in: nisList } }] : []),
              ...(nameList.length > 0 ? [{ name: { in: nameList } }] : []),
            ],
          },
          select: { id: true },
        });
        await Promise.all(matchedUsers.map((u) => clearDeviceSession(u.id).catch(() => undefined)));
      } catch {
        // Non-fatal
      }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${examId}`);
    revalidatePath('/ujian');

    return {
      success: true,
      deletedCount: deletedRes.count,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error, 'Gagal menghapus data nilai secara kolektif.') };
  }
}

export interface ImportExamScoreRowInput {
  studentName: string;
  studentNis?: string;
  studentClass?: string;
  score: number;
  totalCorrect?: number;
  totalQuestions?: number;
}

export async function importExamAttemptScoresAction(params: {
  examId: string;
  rows: ImportExamScoreRowInput[];
  syncToStudentGrade?: boolean;
}) {
  try {
    const authCheck = await verifyExamAuthorOrAdmin(params.examId);
    if (!authCheck.allowed) {
      return { error: authCheck.error };
    }

    if (!Array.isArray(params.rows) || params.rows.length === 0) {
      return { error: 'Tidak ada baris nilai valid untuk diimpor.' };
    }

    // Ambil metadata penting secara paralel agar latency minimal
    const [exam, existingAttempts, activeRoster, activeSubjects] = await Promise.all([
      prisma.exam.findUnique({
        where: { id: params.examId },
        select: {
          id: true,
          title: true,
          subject: true,
          classTarget: true,
          authorName: true,
          _count: { select: { questions: true } },
        },
      }),
      prisma.examAttempt.findMany({
        where: { examId: params.examId },
        select: {
          id: true,
          studentName: true,
          studentNis: true,
          studentClass: true,
          submittedAt: true,
          proctorNotes: true,
        },
      }),
      prisma.user.findMany({
        where: { role: 'Siswa', status: 'Aktif' },
        select: { id: true, name: true, username: true, nisn: true, studentClass: true },
      }),
      params.syncToStudentGrade
        ? prisma.subject.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, code: true, name: true, classTarget: true, status: true },
        })
        : Promise.resolve([] as Array<{ id: string; code: string; name: string; classTarget: string; status: string }>),
    ]);

    if (!exam) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    const rosterByNis = new Map<string, (typeof activeRoster)[number]>();
    const rosterByName = new Map<string, (typeof activeRoster)[number]>();
    for (const s of activeRoster) {
      const u = (s.username || '').trim().toLowerCase();
      const n = (s.nisn || '').trim().toLowerCase();
      const nm = (s.name || '').trim().toLowerCase();
      if (u) rosterByNis.set(u, s);
      if (n) rosterByNis.set(n, s);
      if (nm) rosterByName.set(nm, s);
    }

    const attemptByNis = new Map<string, (typeof existingAttempts)[number]>();
    const attemptByName = new Map<string, (typeof existingAttempts)[number]>();
    for (const att of existingAttempts) {
      const nisKey = (att.studentNis || '').trim().toLowerCase();
      const nameKey = (att.studentName || '').trim().toLowerCase();
      if (nisKey && !attemptByNis.has(nisKey)) attemptByNis.set(nisKey, att);
      if (nameKey && !attemptByName.has(nameKey)) attemptByName.set(nameKey, att);
    }

    const now = new Date();
    const defaultTotalQ = exam._count.questions;

    // Deduplikasi baris upload dalam memori (baris terakhir menang jika siswa sama muncul ganda)
    const createByKey = new Map<
      string,
      {
        examId: string;
        studentName: string;
        studentNis: string | null;
        studentClass: string | null;
        answers: string;
        score: number;
        totalQuestions: number;
        totalCorrect: number;
        status: string;
        startedAt: Date;
        submittedAt: Date;
        proctorNotes: string;
      }
    >();
    const updateById = new Map<
      string,
      {
        id: string;
        studentName: string;
        studentNis: string | null;
        studentClass: string | null;
        score: number;
        totalQuestions: number;
        totalCorrect: number;
        submittedAt: Date;
        proctorNotes: string;
      }
    >();
    const affectedForSync = new Map<
      string,
      {
        studentId?: string;
        studentName: string;
        studentNis: string | null;
        studentClass: string;
        score: number;
      }
    >();

    for (const rawRow of params.rows) {
      const numericScore = Number(rawRow.score);
      if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) {
        continue;
      }
      const normalizedScore = Math.round(numericScore * 100) / 100;

      const nisInput = (rawRow.studentNis || '').trim();
      const nameInput = (rawRow.studentName || '').trim();
      if (!nameInput && !nisInput) continue;

      const matchedStudent =
        (nisInput ? rosterByNis.get(nisInput.toLowerCase()) : undefined) ||
        (nameInput ? rosterByName.get(nameInput.toLowerCase()) : undefined);

      const finalName = matchedStudent?.name || nameInput;
      const finalNis = matchedStudent?.username || nisInput || matchedStudent?.nisn || null;
      const finalClass =
        (rawRow.studentClass || '').trim() ||
        matchedStudent?.studentClass ||
        exam.classTarget ||
        null;

      const totalQuestions = Math.max(
        0,
        Math.round(
          typeof rawRow.totalQuestions === 'number' && Number.isFinite(rawRow.totalQuestions)
            ? rawRow.totalQuestions
            : defaultTotalQ
        )
      );
      const totalCorrect = Math.max(
        0,
        Math.round(
          typeof rawRow.totalCorrect === 'number' && Number.isFinite(rawRow.totalCorrect)
            ? rawRow.totalCorrect
            : totalQuestions > 0
              ? (normalizedScore / 100) * totalQuestions
              : 0
        )
      );

      const existingAttempt =
        (finalNis ? attemptByNis.get(finalNis.toLowerCase()) : undefined) ||
        (nisInput ? attemptByNis.get(nisInput.toLowerCase()) : undefined) ||
        attemptByName.get(finalName.toLowerCase());

      if (existingAttempt) {
        updateById.set(existingAttempt.id, {
          id: existingAttempt.id,
          studentName: finalName,
          studentNis: finalNis || existingAttempt.studentNis,
          studentClass: finalClass || existingAttempt.studentClass,
          score: normalizedScore,
          totalQuestions,
          totalCorrect,
          submittedAt: existingAttempt.submittedAt ?? now,
          proctorNotes: existingAttempt.proctorNotes || 'Diimpor / diperbarui via Upload Nilai',
        });
      } else {
        const dedupKey = (finalNis || finalName).toLowerCase();
        createByKey.set(dedupKey, {
          examId: params.examId,
          studentName: finalName,
          studentNis: finalNis,
          studentClass: finalClass,
          answers: '{}',
          score: normalizedScore,
          totalQuestions,
          totalCorrect,
          status: 'SUBMITTED',
          startedAt: now,
          submittedAt: now,
          proctorNotes: 'Diimpor via Upload Nilai',
        });
      }

      affectedForSync.set(finalName.toLowerCase(), {
        studentId: matchedStudent?.id,
        studentName: finalName,
        studentNis: finalNis,
        studentClass: finalClass || exam.classTarget || 'Semua Kelas',
        score: Math.round(normalizedScore),
      });
    }

    const toCreate = Array.from(createByKey.values());
    const toUpdate = Array.from(updateById.values());

    // Eksekusi bulk createMany & chunked parallel update untuk kecepatan maksimal
    if (toCreate.length > 0) {
      await prisma.examAttempt.createMany({ data: toCreate });
    }

    const CHUNK_SIZE = 10;
    for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
      const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map((item) =>
          prisma.examAttempt.update({
            where: { id: item.id },
            data: {
              studentName: item.studentName,
              studentNis: item.studentNis,
              studentClass: item.studentClass,
              score: item.score,
              totalQuestions: item.totalQuestions,
              totalCorrect: item.totalCorrect,
              status: 'SUBMITTED',
              submittedAt: item.submittedAt,
              proctorNotes: item.proctorNotes,
            },
          })
        )
      );
    }

    const createdCount = toCreate.length;
    const updatedCount = toUpdate.length;
    let syncedCount = 0;

    // Sinkronisasi massal class-aware ke StudentGrade tanpa N+1 query
    if (params.syncToStudentGrade && affectedForSync.size > 0) {
      const allActiveSubjects = [...activeSubjects];
      let fallbackSubject = findBestSubjectMatch(allActiveSubjects, exam.subject, exam.classTarget);

      if (!fallbackSubject) {
        const newCode = generateSmartSubjectCode(
          exam.subject,
          exam.classTarget || 'Semua Kelas',
          allActiveSubjects.map((s) => s.code)
        );
        fallbackSubject = await prisma.subject.create({
          data: {
            code: newCode,
            name: exam.subject.trim(),
            category: 'Muatan Kejuruan',
            classTarget: exam.classTarget || 'Semua Kelas',
            teacherName: exam.authorName || 'Guru Pengampu',
            kkm: 75,
          },
          select: { id: true, code: true, name: true, classTarget: true, status: true },
        });
        allActiveSubjects.push(fallbackSubject);
      }

      const isUTS = isUtsExamTitle(exam.title);
      const isUAS = isUasExamTitle(exam.title);

      const resolvedSyncItems = Array.from(affectedForSync.values())
        .map((item) => {
          const targetSubject =
            findBestSubjectMatch(allActiveSubjects, exam.subject, item.studentClass) || fallbackSubject;
          return targetSubject ? { ...item, subjectId: targetSubject.id } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const targetSubjectIds = Array.from(new Set(resolvedSyncItems.map((x) => x.subjectId)));
      const existingGrades =
        targetSubjectIds.length > 0
          ? await prisma.studentGrade.findMany({
            where: { subjectId: { in: targetSubjectIds } },
          })
          : [];

      const existingGradeMap = new Map<string, (typeof existingGrades)[number]>();
      for (const g of existingGrades) {
        existingGradeMap.set(`${g.subjectId}::${g.studentName.trim().toLowerCase()}`, g);
      }

      const gradesToCreate: Array<{
        subjectId: string;
        studentId?: string;
        studentName: string;
        studentNis: string | null;
        studentClass: string;
        assignment: number;
        midExam: number;
        finalExam: number;
        finalGrade: string;
        notes: string;
        updatedBy: string;
      }> = [];
      const gradesToUpdate: Array<{
        id: string;
        assignment: number;
        midExam: number;
        finalExam: number;
        finalGrade: string;
        notes: string;
        studentClass: string;
        studentNis: string | null;
      }> = [];

      for (const item of resolvedSyncItems) {
        const key = `${item.subjectId}::${item.studentName.trim().toLowerCase()}`;
        const existingGrade = existingGradeMap.get(key);

        let assignment = existingGrade && existingGrade.assignment > 0 ? existingGrade.assignment : 0;
        let midExam = existingGrade && existingGrade.midExam > 0 ? existingGrade.midExam : 0;
        let finalExam = existingGrade && existingGrade.finalExam > 0 ? existingGrade.finalExam : 0;

        if (isUTS) {
          midExam = item.score;
        } else if (isUAS) {
          finalExam = item.score;
        } else {
          assignment = item.score;
        }

        const finalNumeric = computeSmartReportScore(assignment, midExam, finalExam);
        const finalGradeLetter = computeGradePredicate(finalNumeric);
        const notes = `Sinkronisasi Otomatis CBT: ${exam.title} (Skor: ${item.score})`;

        if (existingGrade) {
          gradesToUpdate.push({
            id: existingGrade.id,
            assignment,
            midExam,
            finalExam,
            finalGrade: finalGradeLetter,
            notes,
            studentClass: item.studentClass,
            studentNis: item.studentNis || existingGrade.studentNis,
          });
        } else {
          gradesToCreate.push({
            subjectId: item.subjectId,
            studentId: item.studentId,
            studentName: item.studentName,
            studentNis: item.studentNis,
            studentClass: item.studentClass,
            assignment,
            midExam,
            finalExam,
            finalGrade: finalGradeLetter,
            notes,
            updatedBy: `CBT Sync (${exam.authorName || 'Sistem'})`,
          });
        }
      }

      if (gradesToCreate.length > 0) {
        await prisma.studentGrade.createMany({
          data: gradesToCreate,
          skipDuplicates: true,
        });
      }

      for (let i = 0; i < gradesToUpdate.length; i += CHUNK_SIZE) {
        const chunk = gradesToUpdate.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map((g) =>
            prisma.studentGrade.update({
              where: { id: g.id },
              data: {
                assignment: g.assignment,
                midExam: g.midExam,
                finalExam: g.finalExam,
                finalGrade: g.finalGrade,
                notes: g.notes,
                studentClass: g.studentClass,
                studentNis: g.studentNis,
                updatedBy: `CBT Sync (${exam.authorName || 'Sistem'})`,
              },
            })
          )
        );
      }

      syncedCount = resolvedSyncItems.length;
    }

    const updatedAttempts = await prisma.examAttempt.findMany({
      where: { examId: params.examId },
      orderBy: [{ score: 'desc' }, { submittedAt: 'desc' }],
    });

    // Hindari revalidatePath(`/admin/cbt/${params.examId}`) agar action tidak menunggu
    // re-render RSC penuh karena client sudah menerima attempts terbaru secara langsung.
    revalidatePath('/admin/cbt');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');

    return {
      success: true,
      createdCount,
      updatedCount,
      syncedCount,
      attempts: updatedAttempts,
    };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : 'Gagal mengimpor data nilai ujian.' };
  }
}

export async function resetStudentAttemptAction(attemptId: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { examId: true, studentName: true, studentNis: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan ujian tidak ditemukan.' };
    }

    await prisma.examAttempt.delete({ where: { id: attemptId } });

    // 🛡️ Lepaskan kunci sesi perangkat agar siswa bisa login di perangkat baru
    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
          select: { id: true },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch { }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);
    revalidatePath('/ujian');

    return {
      success: true,
      message: `Pengerjaan ujian siswa "${attempt.studentName}" berhasil di-reset. Siswa kini dapat mengerjakan ulang ujian.`
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function syncCbtScoresToStudentGradesAction(
  examId: string,
  customSubjectId?: string,
  policyOverride?: SusulanGradePolicy
) {
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        attempts: {
          where: { status: 'SUBMITTED' },
          orderBy: { startedAt: 'desc' },
        },
      },
    });

    if (!exam) {
      return { error: 'Paket ujian tidak ditemukan.' };
    }

    if (!exam.attempts || exam.attempts.length === 0) {
      return { error: 'Belum ada siswa yang menyelesaikan (submit) ujian ini.' };
    }

    const activePolicy = policyOverride
      ? normalizeSusulanGradePolicy(policyOverride)
      : normalizeSusulanGradePolicy(exam.susulanGradePolicy);

    const allActiveSubjects = await prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, code: true, name: true, classTarget: true, status: true, kkm: true },
    });

    // Cari subject terkait secara class-aware (cegah nilai masuk ke mapel kelas lain)
    let fallbackSubject = customSubjectId
      ? allActiveSubjects.find((s) => s.id === customSubjectId) || null
      : findBestSubjectMatch(allActiveSubjects, exam.subject, exam.classTarget);

    if (!fallbackSubject && !customSubjectId) {
      // Buat subject baru hanya jika memang belum ada mapel aktif untuk target kelas ini
      const newCode = generateSmartSubjectCode(
        exam.subject,
        exam.classTarget || 'Semua Kelas',
        allActiveSubjects.map((s) => s.code)
      );
      fallbackSubject = await prisma.subject.create({
        data: {
          code: newCode,
          name: exam.subject.trim(),
          category: 'Muatan Kejuruan',
          classTarget: exam.classTarget || 'Semua Kelas',
          teacherName: exam.authorName || 'Guru Pengampu',
          kkm: 75,
        },
        select: { id: true, code: true, name: true, classTarget: true, status: true, kkm: true },
      });
    }

    const isUTS = isUtsExamTitle(exam.title);
    const isUAS = isUasExamTitle(exam.title);

    // Kelompokkan seluruh attempt per siswa agar pasangan Nilai Terjadwal vs Susulan dievaluasi utuh
    const attemptsByStudent = new Map<string, typeof exam.attempts>();
    for (const att of exam.attempts) {
      const key = (att.studentNis || att.studentName || att.id).trim().toLowerCase();
      const group = attemptsByStudent.get(key) || [];
      group.push(att);
      attemptsByStudent.set(key, group);
    }

    let syncedCount = 0;

    for (const studentAttempts of attemptsByStudent.values()) {
      const { regulerAttempt, susulanAttempt, latestAttempt } = classifyStudentAttempts(studentAttempts);
      const representative = latestAttempt || studentAttempts[0];
      if (!representative) continue;

      const studentClass = representative.studentClass || exam.classTarget || 'Semua Kelas';
      const targetSubject = customSubjectId
        ? fallbackSubject
        : findBestSubjectMatch(allActiveSubjects, exam.subject, studentClass) || fallbackSubject;
      if (!targetSubject) continue;

      const score = resolveEffectiveScoreForGrade({
        regulerScore: regulerAttempt?.score ?? null,
        susulanScore: susulanAttempt?.score ?? null,
        policy: activePolicy,
        kkm: targetSubject.kkm || 75,
      });

      // Cari atau buat StudentGrade
      const existingGrade = await prisma.studentGrade.findFirst({
        where: {
          subjectId: targetSubject.id,
          studentName: representative.studentName,
        },
      });

      let assignment = existingGrade && existingGrade.assignment > 0 ? existingGrade.assignment : 0;
      let midExam = existingGrade && existingGrade.midExam > 0 ? existingGrade.midExam : 0;
      let finalExam = existingGrade && existingGrade.finalExam > 0 ? existingGrade.finalExam : 0;

      if (isUTS) {
        midExam = score;
      } else if (isUAS) {
        finalExam = score;
      } else {
        assignment = score;
      }

      const finalNumeric = computeSmartReportScore(assignment, midExam, finalExam);
      const finalGradeLetter = computeGradePredicate(finalNumeric);

      const sessionTag =
        regulerAttempt && susulanAttempt
          ? `Terjadwal: ${Math.round(regulerAttempt.score)} | Susulan: ${Math.round(susulanAttempt.score)} → Final (${activePolicy}): ${score}`
          : susulanAttempt
            ? `Susulan Murni: ${score}`
            : `Skor: ${score}`;
      const notes = `Sinkronisasi Otomatis CBT: ${exam.title} (${sessionTag})`;

      if (existingGrade) {
        await prisma.studentGrade.update({
          where: { id: existingGrade.id },
          data: {
            assignment,
            midExam,
            finalExam,
            finalGrade: finalGradeLetter,
            notes,
            studentClass,
            studentNis: representative.studentNis || existingGrade.studentNis,
            updatedBy: `CBT Sync (${exam.authorName || 'Sistem'})`,
          },
        });
      } else {
        await prisma.studentGrade.create({
          data: {
            subjectId: targetSubject.id,
            studentName: representative.studentName,
            studentNis: representative.studentNis,
            studentClass,
            assignment,
            midExam,
            finalExam,
            finalGrade: finalGradeLetter,
            notes,
            updatedBy: `CBT Sync (${exam.authorName || 'Sistem'})`,
          },
        });
      }

      syncedCount++;
    }

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/guru/kelas');

    return {
      success: true,
      message: `Berhasil menyinkronkan nilai ${syncedCount} siswa dari ujian "${exam.title}" ke Buku Nilai Siswa / Raport Guru!`,
      syncedCount,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

// ==========================================
// 🛡️ FITUR PENGAWAS (PROCTORING) KHUSUS ADMIN
// ==========================================

export interface AssignProctorInput {
  proctorId?: string | null;
  proctorName?: string | null;
  proctorNip?: string | null;
  proctor2Id?: string | null;
  proctor2Name?: string | null;
  roomName?: string | null;
}

/**
 * 🔒 Plotting & Penugasan Pengawas Ruangan oleh Admin Utama
 */
export async function assignExamProctorAction(examId: string, input: AssignProctorInput) {
  try {
    const cookieStore = await cookies();
    const role = cookieStore.get('auth_token')?.value || '';
    if (role !== 'Super Admin' && role !== 'Admin Utama' && role !== 'ADMIN') {
      return {
        success: false,
        error: 'Akses Ditolak: Hanya Admin Utama / Super Admin yang berwenang mem-plotting pengawas ujian!'
      };
    }

    const updated = await prisma.exam.update({
      where: { id: examId },
      data: {
        proctorId: input.proctorId ?? null,
        proctorName: input.proctorName?.trim() || null,
        proctorNip: input.proctorNip?.trim() || null,
        proctor2Id: input.proctor2Id ?? null,
        proctor2Name: input.proctor2Name?.trim() || null,
        roomName: input.roomName?.trim() || 'Ruang Utama',
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${examId}`);

    return {
      success: true,
      message: `Pengawas untuk ujian "${updated.title}" berhasil di-plotting ke ${updated.roomName} (${updated.proctorName || 'Belum dipilih'})!`,
      exam: updated,
    };
  } catch (error: unknown) {
    console.error('Error assigning proctor:', error);
    return { error: getActionErrorMessage(error, 'Gagal menyimpan penugasan pengawas.') };
  }
}

/**
 * 🔓 Buka Kunci / Reset Login Siswa oleh Pengawas
 * Jika siswa logout/mati lampu/ganti HP, pengawas klik ini agar siswa bisa login lagi tanpa hapus jawaban!
 */
export async function proctorResetStudentLoginAction(attemptId: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    // ⛔ JIKA STRIKE 3: Pengawas TIDAK BISA reset/buka blokir, hanya Admin Utama yang berwenang!
    if (attempt.tabSwitchCount >= 3 || attempt.proctorNotes?.includes('[STRIKE_3_BLOKIR]')) {
      return {
        error: 'Siswa telah melanggar tata tertib sebanyak 3 kali (Strike 3) dan di-suspend total oleh sistem. Pengawas Ruangan tidak berwenang membuka blokir ini, siswa wajib melapor ke Admin Utama!'
      };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    let updatedNotes = attempt.proctorNotes || '';

    // 🔓 Buka kunci kecurangan tahap ke-2 (Strike 2) & reset login agar siswa langsung dapat melanjutkan ujian
    const izinP2Tag = `[IZIN_LANJUT_P2] Izin lanjut ujian (Pelanggaran ke-2) & Reset diberikan oleh Pengawas pada ${timeStr} (Tercatat di BAP)`;
    const resetTag = `[RESET_PENGAWAS] Reset login & buka blokir diberikan oleh Pengawas pada ${timeStr}`;

    if (!updatedNotes.includes('[IZIN_LANJUT_P2]')) {
      updatedNotes = updatedNotes ? `${updatedNotes} | ${izinP2Tag}` : izinP2Tag;
    }
    if (!updatedNotes.includes('[RESET_PENGAWAS]')) {
      updatedNotes = `${updatedNotes} | ${resetTag}`;
    }

    // 🛡️ REFRESH STARTED_AT JIKA WAKTU SUDAH HABIS:
    // Jika siswa mati lampu / perangkat rusak dan waktu pengerjaan sudah habis atau status SUBMITTED:
    // Pengawas yang mengklik "Reset Login Siswa" menandakan siswa diberikan kesempatan melanjutkan.
    // Refresh startedAt ke waktu sekarang agar timer tidak langsung 0 detik saat siswa login kembali!
    const examDurationMs = (attempt.exam?.duration || 60) * 60 * 1000;
    const extraMs = (attempt.extraTimeMinutes || 0) * 60 * 1000;
    const totalDurationMs = examDurationMs + extraMs;
    const elapsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    const shouldRefreshStartedAt = elapsedMs >= totalDurationMs || attempt.status === 'SUBMITTED';

    const updateData: Prisma.ExamAttemptUpdateInput = {
      status: 'IN_PROGRESS',
      isBlocked: false,
      proctorNotes: updatedNotes,
    };

    if (shouldRefreshStartedAt) {
      updateData.startedAt = new Date();
      updateData.submittedAt = null;
      updateData.score = 0;
      updateData.totalCorrect = 0;
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: updateData,
    });

    // 🛡️ Lepaskan kunci sesi perangkat siswa agar siswa dapat login ulang jika berganti perangkat/browser
    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
          select: { id: true },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch { }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Siswa "${attempt.studentName}" berhasil di-reset. Kunci pelanggaran dibuka dan siswa dapat langsung melanjutkan ujian!`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * ⏱️ Tambah Waktu Dispensasi (+5, +10, +15 Menit) oleh Pengawas
 */
export async function proctorAddExtraTimeAction(attemptId: string, additionalMinutes: number) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    const nextExtra = (attempt.extraTimeMinutes || 0) + additionalMinutes;

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        extraTimeMinutes: nextExtra,
        proctorNotes: `Dispensasi waktu +${additionalMinutes} menit (Total: +${nextExtra}m) oleh Pengawas pada ${new Date().toLocaleTimeString('id-ID')}`,
      },
    });

    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Berhasil menambahkan waktu dispensasi +${additionalMinutes} menit untuk ${attempt.studentName}. Total tambahan: +${nextExtra} menit.`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🚫 Tegur / Blokir Siswa oleh Pengawas Ruangan
 */
export async function proctorToggleBlockAction(attemptId: string, shouldBlock: boolean, reason?: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    // Jika siswa diblokir karena Strike 3 (3x pelanggaran), pengawas tidak bisa membuka blokir
    if (!shouldBlock && (attempt.tabSwitchCount >= 3 || attempt.proctorNotes?.includes('[STRIKE_3_BLOKIR]'))) {
      return {
        error: 'Siswa diblokir otomatis oleh sistem karena mencapai 3x pelanggaran kecurangan. Pengawas ruangan tidak berwenang membuka blokir ini. Siswa wajib melapor ke Admin Utama!'
      };
    }

    let updatedNotes = attempt.proctorNotes || '';
    if (!shouldBlock) {
      const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const unblockTag = `[UNBLOCK_PENGAWAS] Blokir dicabut oleh pengawas pada ${timeStr}`;
      const izinP2Tag = `[IZIN_LANJUT_P2] Izin lanjut ujian diberikan oleh pengawas pada ${timeStr} (Tercatat di BAP)`;
      if (!updatedNotes.includes('[IZIN_LANJUT_P2]')) {
        updatedNotes = updatedNotes ? `${updatedNotes} | ${izinP2Tag}` : izinP2Tag;
      }
      if (!updatedNotes.includes('[RESET_PENGAWAS]')) {
        updatedNotes = `${updatedNotes} | ${unblockTag}`;
      }
    } else {
      updatedNotes = `Diblokir pengawas: ${reason || 'Pelanggaran tata tertib'}`;
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        status: shouldBlock ? 'SUSPENDED' : 'IN_PROGRESS',
        isBlocked: shouldBlock,
        proctorNotes: updatedNotes,
      },
    });

    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: shouldBlock
        ? `Siswa "${attempt.studentName}" telah diblokir sementara oleh pengawas!`
        : `Blokir untuk siswa "${attempt.studentName}" telah dicabut.`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🔓 Buka Kunci Pengerjaan Ujian (Pelanggaran ke-2 / Strike 2) oleh Pengawas Ruangan
 * Dicatat secara resmi ke Berita Acara Ujian (BAP)
 */
export async function proctorUnlockStrike2Action(attemptId: string, proctorName?: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    if (attempt.tabSwitchCount >= 3 || attempt.proctorNotes?.includes('[STRIKE_3_BLOKIR]')) {
      return {
        error: 'Siswa telah melanggar tata tertib sebanyak 3 kali dan diblokir total oleh sistem. Hanya Admin Utama yang berwenang membuka blokir ini!'
      };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const pName = proctorName?.trim() || 'Pengawas Ruang';
    const noteEntry = `[IZIN_LANJUT_P2] Izin lanjut ujian (Pelanggaran ke-2) diberikan oleh Pengawas (${pName}) pada ${timeStr} (Tercatat di BAP)`;

    // Jangan duplikasi tag jika sudah ada
    let updatedNotes = attempt.proctorNotes || '';
    if (!updatedNotes.includes('[IZIN_LANJUT_P2]')) {
      updatedNotes = updatedNotes ? `${updatedNotes} | ${noteEntry}` : noteEntry;
    }

    // 🛡️ REFRESH STARTED_AT JIKA WAKTU SUDAH HABIS:
    // Jika siswa mati lampu / perangkat rusak dan waktu pengerjaan sudah habis atau status SUBMITTED:
    // Pengawas yang mengklik "Reset Login Siswa" menandakan siswa diberikan kesempatan melanjutkan.
    // Refresh startedAt ke waktu sekarang agar timer tidak langsung 0 detik saat siswa login kembali!
    const examDurationMs = (attempt.exam?.duration || 60) * 60 * 1000;
    const extraMs = (attempt.extraTimeMinutes || 0) * 60 * 1000;
    const totalDurationMs = examDurationMs + extraMs;
    const elapsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    const shouldRefreshStartedAt = elapsedMs >= totalDurationMs || attempt.status === 'SUBMITTED';

    const updateData: Prisma.ExamAttemptUpdateInput = {
      status: 'IN_PROGRESS',
      isBlocked: false,
      proctorNotes: updatedNotes,
    };

    if (shouldRefreshStartedAt) {
      updateData.startedAt = new Date();
      updateData.submittedAt = null;
      updateData.score = 0;
      updateData.totalCorrect = 0;
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: updateData,
    });

    // 🛡️ Lepaskan kunci sesi perangkat agar siswa bisa melanjutkan ujian tanpa kendala sesi
    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch (sessErr) {
        console.warn('Gagal reset activeSessionDevice:', sessErr);
      }
    }

    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Izin melanjutkan ujian berhasil diberikan untuk "${attempt.studentName}". Layar siswa terbuka kembali dan tercatat di Berita Acara (BAP)!`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🚨 Buka Kunci Pelanggaran Fatal ke-4 oleh Pengawas Ruang (Pasca-Dispensasi Admin Utama)
 */
export async function proctorUnlockFatalStrike4Action(attemptId: string, proctorName?: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    if (attempt.tabSwitchCount >= 5 || attempt.proctorNotes?.includes('[DISKUALIFIKASI_FINAL]')) {
      return {
        error: 'Siswa telah melanggar tata tertib sebanyak 5 kali dan didiskualifikasi permanen oleh sistem.'
      };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const pName = proctorName?.trim() || 'Pengawas Ruang';
    const noteEntry = `[FATAL_PROCTOR_UNBLOCKED] Izin Darurat Terakhir Pelanggaran Fatal ke-4 diberikan oleh Pengawas (${pName}) pada ${timeStr} (Tercatat di BAP)`;

    let updatedNotes = attempt.proctorNotes || '';
    if (!updatedNotes.includes('[FATAL_PROCTOR_UNBLOCKED]')) {
      updatedNotes = updatedNotes ? `${updatedNotes} | ${noteEntry}` : noteEntry;
    }

    // 🛡️ REFRESH STARTED_AT JIKA WAKTU SUDAH HABIS:
    // Jika siswa mati lampu / perangkat rusak dan waktu pengerjaan sudah habis atau status SUBMITTED:
    // Pengawas yang mengklik "Reset Login Siswa" menandakan siswa diberikan kesempatan melanjutkan.
    // Refresh startedAt ke waktu sekarang agar timer tidak langsung 0 detik saat siswa login kembali!
    const examDurationMs = (attempt.exam?.duration || 60) * 60 * 1000;
    const extraMs = (attempt.extraTimeMinutes || 0) * 60 * 1000;
    const totalDurationMs = examDurationMs + extraMs;
    const elapsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    const shouldRefreshStartedAt = elapsedMs >= totalDurationMs || attempt.status === 'SUBMITTED';

    const updateData: Prisma.ExamAttemptUpdateInput = {
      status: 'IN_PROGRESS',
      isBlocked: false,
      proctorNotes: updatedNotes,
    };

    if (shouldRefreshStartedAt) {
      updateData.startedAt = new Date();
      updateData.submittedAt = null;
      updateData.score = 0;
      updateData.totalCorrect = 0;
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: updateData,
    });

    // 🛡️ Lepaskan kunci sesi perangkat agar siswa bisa melanjutkan ujian tanpa kendala sesi
    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch (sessErr) {
        console.warn('Gagal reset activeSessionDevice:', sessErr);
      }
    }

    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Izin darurat terakhir berhasil diberikan untuk "${attempt.studentName}". Layar siswa terbuka kembali dan tercatat di Berita Acara (BAP)!`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🛡️ Buka Blokir Akun CBT Siswa oleh Admin Utama (Super Admin)
 * Khusus untuk siswa yang terblokir permanen pada Pelanggaran ke-3 (Strike 3)
 */
export async function adminUnblockStrike3Action(attemptId: string, adminName?: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const aName = adminName?.trim() || 'Admin Utama';
    const noteEntry = `[ADMIN_UNBLOCK] Suspend Pelanggaran ke-3 dicabut oleh Admin Utama (${aName}) pada ${timeStr}. Siswa diberi dispensasi resmi melanjutkan ujian.`;

    // 🧹 Bersihkan tag blokir lama agar tidak memicu deteksi blokir berulang
    const cleanedNotes = (attempt.proctorNotes || '')
      .replace(/\[STRIKE_3_BLOKIR\][^|]*/g, '')
      .replace(/\[STRIKE_4_FATAL\][^|]*/g, '')
      .replace(/\[DISKUALIFIKASI_FINAL\][^|]*/g, '')
      .replace(/\[STRIKE_2_TERKUNCI\][^|]*/g, '')
      .replace(/\[ADMIN_UNBLOCK_ACTIVE\]/g, '')
      .trim();

    const updatedNotes = `${cleanedNotes ? cleanedNotes + ' | ' : ''}${noteEntry} | [IZIN_LANJUT_P2] Dispensasi Admin Utama | [ADMIN_UNBLOCK_ACTIVE]`;

    // 🔓 Buka suspend Admin Utama: Pertahankan tabSwitchCount di 3 dengan tag [ADMIN_UNBLOCK_ACTIVE]
    // agar riwayat 3x pelanggaran tetap tercatat di BAP dan pelanggaran berikutnya menjadi Pelanggaran ke-4!
    const exam = await prisma.exam.findUnique({ where: { id: attempt.examId }, select: { duration: true } });
    const examDurationMs = (exam?.duration || 60) * 60 * 1000;
    const extraMs = (attempt.extraTimeMinutes || 0) * 60 * 1000;
    const totalDurationMs = examDurationMs + extraMs;
    const elapsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    const shouldRefreshStartedAt = elapsedMs >= totalDurationMs || attempt.status === 'SUBMITTED';

    const updateData: Prisma.ExamAttemptUpdateInput = {
      status: 'IN_PROGRESS',
      isBlocked: false,
      tabSwitchCount: 3, // Tetap di angka 3 dengan tag dispensasi aktif [ADMIN_UNBLOCK_ACTIVE]
      proctorNotes: updatedNotes,
    };

    if (shouldRefreshStartedAt) {
      updateData.startedAt = new Date();
      updateData.submittedAt = null;
      updateData.score = 0;
      updateData.totalCorrect = 0;
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: updateData,
    });

    // 🛡️ Lepaskan kunci sesi perangkat agar siswa bisa login di perangkat baru
    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
          select: { id: true },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch { }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);
    revalidatePath('/ujian');

    return {
      success: true,
      message: `Suspend akun siswa "${attempt.studentName}" berhasil dibuka oleh Admin Utama! Siswa dapat langsung melanjutkan ujian.`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🛡️ Buka Suspend SEMUA Siswa Sekaligus dalam Paket Ujian oleh Admin Utama
 */
export async function adminUnblockAllStrike3Action(examId: string, adminName?: string) {
  try {
    const suspendedAttempts = await prisma.examAttempt.findMany({
      where: {
        examId,
        OR: [
          { isBlocked: true },
          { tabSwitchCount: { gte: 3 } },
          { proctorNotes: { contains: '[STRIKE_3_BLOKIR]' } },
          { proctorNotes: { contains: '[STRIKE_4_FATAL]' } },
          { proctorNotes: { contains: '[DISKUALIFIKASI_FINAL]' } },
        ],
        NOT: {
          proctorNotes: { contains: '[ADMIN_UNBLOCK_ACTIVE]' },
        },
      },
      select: { id: true, studentName: true, studentNis: true, proctorNotes: true },
    });

    if (suspendedAttempts.length === 0) {
      return { success: true, count: 0, message: 'Tidak ada siswa yang tersuspend dalam ujian ini saat ini.' };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const aName = adminName?.trim() || 'Admin Utama';

    await prisma.$transaction(
      suspendedAttempts.map((att) => {
        const cleanedNotes = (att.proctorNotes || '')
          .replace(/\[STRIKE_3_BLOKIR\][^|]*/g, '')
          .replace(/\[STRIKE_4_FATAL\][^|]*/g, '')
          .replace(/\[DISKUALIFIKASI_FINAL\][^|]*/g, '')
          .replace(/\[STRIKE_2_TERKUNCI\][^|]*/g, '')
          .replace(/\[ADMIN_UNBLOCK_ACTIVE\]/g, '')
          .trim();
        const updatedNotes = `${cleanedNotes ? cleanedNotes + ' | ' : ''}[ADMIN_UNBLOCK] Suspend dicabut massal oleh Admin Utama (${aName}) pada ${timeStr} | [IZIN_LANJUT_P2] Dispensasi Admin Utama | [ADMIN_UNBLOCK_ACTIVE]`;

        return prisma.examAttempt.update({
          where: { id: att.id },
          data: {
            status: 'IN_PROGRESS',
            isBlocked: false,
            tabSwitchCount: 3,
            proctorNotes: updatedNotes,
          },
        });
      })
    );

    // Lepaskan kunci sesi perangkat untuk seluruh siswa yang di-unblock
    for (const att of suspendedAttempts) {
      if (att.studentNis || att.studentName) {
        try {
          const studentUser = await prisma.user.findFirst({
            where: {
              role: 'Siswa',
              OR: [
                ...(att.studentNis ? [{ username: att.studentNis }, { nisn: att.studentNis }] : []),
                ...(att.studentName ? [{ name: att.studentName }] : []),
              ],
            },
            select: { id: true },
          });
          if (studentUser) {
            await clearDeviceSession(studentUser.id);
          }
        } catch { }
      }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath(`/portal/siswa/cbt/${examId}`);
    revalidatePath('/ujian');

    return {
      success: true,
      count: suspendedAttempts.length,
      message: `Berhasil membuka suspend ${suspendedAttempts.length} siswa sekaligus! Seluruh siswa dapat langsung melanjutkan ujian.`,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export interface SuspendedStudentItem {
  id: string; // attempt id
  examId: string;
  examTitle: string;
  examSubject: string;
  examClassTarget: string;
  examAuthorName: string | null;
  examRoomName: string | null;
  examDuration: number;
  studentName: string;
  studentNis: string | null;
  studentClass: string | null;
  tabSwitchCount: number;
  isBlocked: boolean;
  proctorNotes: string | null;
  startedAt: string;
  submittedAt: string | null;
  status: string;
}

/**
 * 🛡️ Ambil Seluruh Siswa yang Terkena Suspend (Strike 3) di Seluruh Paket Ujian Sekolah
 */
export async function getGlobalSuspendedStudentsAction(): Promise<{
  success: boolean;
  data: SuspendedStudentItem[];
  error?: string;
}> {
  try {
    const attempts = await prisma.examAttempt.findMany({
      where: {
        OR: [
          // 🛑 KASUS 1: Siswa Diskualifikasi Total / Pelanggaran ke-5 (Pasti Tampil di Pusat Suspend)
          { proctorNotes: { contains: '[DISKUALIFIKASI_FINAL]' } },
          { tabSwitchCount: { gte: 5 } },

          // ⛔ KASUS 2: Siswa Suspend Strike 3 / Pelanggaran fatal yang belum dibuka Admin Utama
          {
            AND: [
              {
                OR: [
                  { isBlocked: true },
                  { tabSwitchCount: { in: [3, 4] } },
                  { proctorNotes: { contains: '[STRIKE_3_BLOKIR]' } },
                ],
              },
              {
                NOT: {
                  proctorNotes: { contains: '[ADMIN_UNBLOCK_ACTIVE]' },
                },
              },
            ],
          },
        ],
      },
      include: {
        exam: {
          select: {
            id: true,
            title: true,
            subject: true,
            classTarget: true,
            authorName: true,
            roomName: true,
            proctorName: true,
            duration: true,
          },
        },
      },
      orderBy: { startedAt: 'desc' },
    });

    return {
      success: true,
      data: attempts.map((att) => ({
        id: att.id,
        examId: att.examId,
        examTitle: att.exam.title,
        examSubject: att.exam.subject,
        examClassTarget: att.exam.classTarget,
        examAuthorName: att.exam.authorName,
        examRoomName: att.exam.roomName || att.exam.proctorName,
        examDuration: att.exam.duration,
        studentName: att.studentName,
        studentNis: att.studentNis,
        studentClass: att.studentClass,
        tabSwitchCount: att.tabSwitchCount,
        isBlocked: att.isBlocked,
        proctorNotes: att.proctorNotes,
        startedAt: att.startedAt.toISOString(),
        submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
        status: att.status,
      })),
    };
  } catch (error: unknown) {
    return { success: false, error: getActionErrorMessage(error), data: [] };
  }
}

/**
 * 🛡️ Buka Suspend SEMUA Siswa Sekaligus di SELURUH Paket Ujian Sekolah oleh Admin Utama
 */
export async function adminUnblockGlobalAllStrike3Action(adminName?: string) {
  try {
    const suspendedAttempts = await prisma.examAttempt.findMany({
      where: {
        OR: [
          // 🛑 KASUS 1: Siswa Diskualifikasi Total / Pelanggaran ke-5 (Pasti Tampil di Pusat Suspend)
          { proctorNotes: { contains: '[DISKUALIFIKASI_FINAL]' } },
          { tabSwitchCount: { gte: 5 } },

          // ⛔ KASUS 2: Siswa Suspend Strike 3 / Pelanggaran fatal yang belum dibuka Admin Utama
          {
            AND: [
              {
                OR: [
                  { isBlocked: true },
                  { tabSwitchCount: { in: [3, 4] } },
                  { proctorNotes: { contains: '[STRIKE_3_BLOKIR]' } },
                ],
              },
              {
                NOT: {
                  proctorNotes: { contains: '[ADMIN_UNBLOCK_ACTIVE]' },
                },
              },
            ],
          },
        ],
      },
      select: { id: true, examId: true, studentName: true, studentNis: true, proctorNotes: true },
    });

    if (suspendedAttempts.length === 0) {
      return { success: true, count: 0, message: 'Tidak ada siswa yang tersuspend di seluruh ujian sekolah saat ini.' };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const aName = adminName?.trim() || 'Admin Utama';

    await prisma.$transaction(
      suspendedAttempts.map((att) => {
        const cleanedNotes = (att.proctorNotes || '')
          .replace(/\[STRIKE_3_BLOKIR\][^|]*/g, '')
          .replace(/\[STRIKE_4_FATAL\][^|]*/g, '')
          .replace(/\[DISKUALIFIKASI_FINAL\][^|]*/g, '')
          .replace(/\[STRIKE_2_TERKUNCI\][^|]*/g, '')
          .replace(/\[ADMIN_UNBLOCK_ACTIVE\]/g, '')
          .trim();
        const updatedNotes = `${cleanedNotes ? cleanedNotes + ' | ' : ''}[ADMIN_UNBLOCK] Suspend dicabut massal dari Pusat Suspend oleh Admin Utama (${aName}) pada ${timeStr} | [IZIN_LANJUT_P2] Dispensasi Admin Utama | [ADMIN_UNBLOCK_ACTIVE]`;

        return prisma.examAttempt.update({
          where: { id: att.id },
          data: {
            status: 'IN_PROGRESS',
            isBlocked: false,
            tabSwitchCount: 3,
            proctorNotes: updatedNotes,
          },
        });
      })
    );

    // Lepaskan kunci sesi perangkat untuk seluruh siswa
    for (const att of suspendedAttempts) {
      if (att.studentNis || att.studentName) {
        try {
          const studentUser = await prisma.user.findFirst({
            where: {
              role: 'Siswa',
              OR: [
                ...(att.studentNis ? [{ username: att.studentNis }, { nisn: att.studentNis }] : []),
                ...(att.studentName ? [{ name: att.studentName }] : []),
              ],
            },
            select: { id: true },
          });
          if (studentUser) {
            await clearDeviceSession(studentUser.id);
          }
        } catch { }
      }
    }

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/ujian');

    return {
      success: true,
      count: suspendedAttempts.length,
      message: `Berhasil membuka suspend ${suspendedAttempts.length} siswa di seluruh sekolah sekaligus! Semua akun dapat langsung melanjutkan ujian.`,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export interface StudentLoginItem {
  id: string; // attempt id
  studentName: string;
  studentNis: string | null;
  studentClass: string | null;
  examId: string;
  examTitle: string;
  examSubject: string;
  examClassTarget: string;
  examAuthorName: string | null;
  examRoomName: string | null;
  examDuration: number;
  status: string; // 'IN_PROGRESS' | 'SUBMITTED'
  startedAt: string;
  submittedAt: string | null;
  answeredCount: number;
  totalQuestions: number;
  score: number;
  totalCorrect: number;
  tabSwitchCount: number;
  isBlocked: boolean;
  proctorNotes: string | null;
  deviceInfo?: string | null;
  deviceType?: 'desktop' | 'mobile' | 'tablet' | 'unknown';
}

/**
 * 🟢 Ambil Seluruh Data Siswa yang Login / Mengerjakan CBT (Live Presensi & Aktivitas)
 * Khusus Wewenang Admin Utama untuk pemantauan seluruh rombel dan paket ujian sekolah.
 * Secara default (ACTIVE_ONLY), hanya menampilkan siswa yang SEDANG LOGIN & AKTIF MENGERJAKAN UJIAN.
 * Begitu siswa logout atau submit (selesai ujian), data otomatis hilang dari radar aktif.
 */
export async function getGlobalStudentLoginsAction(options?: {
  scope?: 'ACTIVE_ONLY' | 'SUBMITTED_TODAY' | 'ALL_TODAY';
}): Promise<{
  success: boolean;
  data: StudentLoginItem[];
  activeCount: number;
  submittedCount: number;
  totalCount: number;
  error?: string;
}> {
  try {
    const scope = options?.scope || 'ACTIVE_ONLY';
    const nowMs = Date.now();
    const twentyFourHoursAgo = new Date(nowMs - 24 * 60 * 60 * 1000);

    const [attempts, activeSessions] = await Promise.all([
      prisma.examAttempt.findMany({
        where: {
          OR: [
            { startedAt: { gte: twentyFourHoursAgo } },
            { submittedAt: { gte: twentyFourHoursAgo } },
            { status: 'IN_PROGRESS' },
          ],
        },
        include: {
          exam: {
            select: {
              id: true,
              title: true,
              subject: true,
              classTarget: true,
              authorName: true,
              roomName: true,
              proctorName: true,
              duration: true,
            },
          },
        },
        orderBy: { startedAt: 'desc' },
        take: 1000,
      }),
      prisma.setting.findMany({
        where: { key: { startsWith: 'active_session_' } },
      }),
    ]);

    const sessionMapByName = new Map<string, Partial<DeviceSessionData>>();
    const sessionMapByUserId = new Map<string, Partial<DeviceSessionData>>();
    const activeUserIds: string[] = [];

    const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit toleransi inaktivitas sesi

    for (const s of activeSessions) {
      try {
        if (s.value) {
          const parsed = JSON.parse(s.value);
          const lastActive = parsed.lastActive || (parsed.loggedInAt ? new Date(parsed.loggedInAt).getTime() : 0);
          const isNotTimedOut = (nowMs - lastActive) <= SESSION_TIMEOUT_MS;

          if (isNotTimedOut) {
            if (parsed.userId) {
              sessionMapByUserId.set(parsed.userId, parsed);
              activeUserIds.push(parsed.userId);
            }
            if (parsed.userName) {
              sessionMapByName.set(parsed.userName.trim().toLowerCase(), parsed);
            }
          }
        }
      } catch { }
    }

    // Ambil identitas User siswa yang sedang memiliki sesi aktif untuk pemetaan via NISN
    const sessionMapByNis = new Map<string, Partial<DeviceSessionData>>();
    if (activeUserIds.length > 0) {
      try {
        const users = await prisma.user.findMany({
          where: { id: { in: activeUserIds } },
          select: { id: true, name: true, nisn: true, username: true },
        });
        for (const u of users) {
          const session = sessionMapByUserId.get(u.id);
          if (session) {
            if (u.nisn) sessionMapByNis.set(u.nisn.trim().toLowerCase(), session);
            if (u.username) sessionMapByNis.set(u.username.trim().toLowerCase(), session);
            if (u.name) sessionMapByName.set(u.name.trim().toLowerCase(), session);
          }
        }
      } catch { }
    }

    let activeCount = 0;
    let submittedCount = 0;

    const allMapped: StudentLoginItem[] = [];

    for (const att of attempts) {
      const cleanName = (att.studentName || '').trim().toLowerCase();
      const cleanNis = (att.studentNis || '').trim().toLowerCase();
      const session = sessionMapByName.get(cleanName) || (cleanNis ? sessionMapByNis.get(cleanNis) : undefined);

      const statusUpper = (att.status || '').toUpperCase().trim();
      const isAttemptSubmitted = statusUpper === 'SUBMITTED' || Boolean(att.submittedAt);
      const isAttemptInProgress = statusUpper === 'IN_PROGRESS' && !att.submittedAt;

      // 🎯 Penentuan Siswa Sedang Aktif di Ujian:
      // 1. Status attempt masih 'IN_PROGRESS' (belum submit)
      // 2. Belum logout: memiliki sesi aktif di database ATAU pengerjaan dimulai < 2 jam lalu
      const hasValidSession = Boolean(session);
      const isRecentlyStarted = (nowMs - new Date(att.startedAt).getTime()) < 2 * 60 * 60 * 1000;
      const isTrulyActive = isAttemptInProgress && (hasValidSession || isRecentlyStarted);

      if (isTrulyActive) {
        activeCount++;
      } else if (isAttemptSubmitted) {
        submittedCount++;
      }

      // Filter berdasarkan scope yang dipilih
      if (scope === 'ACTIVE_ONLY' && !isTrulyActive) {
        continue;
      }
      if (scope === 'SUBMITTED_TODAY' && !isAttemptSubmitted) {
        continue;
      }

      let answered = 0;
      try {
        const parsedAns = JSON.parse(att.answers || '{}');
        answered = Object.keys(parsedAns).length;
      } catch { }

      allMapped.push({
        id: att.id,
        studentName: att.studentName,
        studentNis: att.studentNis,
        studentClass: att.studentClass,
        examId: att.examId,
        examTitle: att.exam?.title || '-',
        examSubject: att.exam?.subject || '-',
        examClassTarget: att.exam?.classTarget || '-',
        examAuthorName: att.exam?.authorName || null,
        examRoomName: att.exam?.roomName || att.exam?.proctorName || null,
        examDuration: att.exam?.duration || 0,
        status: isAttemptSubmitted ? 'SUBMITTED' : att.status,
        startedAt: att.startedAt.toISOString(),
        submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
        answeredCount: answered,
        totalQuestions: att.totalQuestions || 0,
        score: att.score || 0,
        totalCorrect: att.totalCorrect || 0,
        tabSwitchCount: att.tabSwitchCount || 0,
        isBlocked: att.isBlocked || false,
        proctorNotes: att.proctorNotes || null,
        deviceInfo: session ? `${session.os || 'OS'} • ${session.browser || 'Browser'}` : null,
        deviceType: session?.deviceType || 'unknown',
      });
    }

    return {
      success: true,
      data: allMapped,
      activeCount,
      submittedCount,
      totalCount: attempts.length,
    };
  } catch (error: unknown) {
    return {
      success: false,
      data: [],
      activeCount: 0,
      submittedCount: 0,
      totalCount: 0,
      error: getActionErrorMessage(error),
    };
  }
}

/**
 * ⚡ Reset Sesi Login Siswa oleh Admin Utama (Membersihkan session device lock agar siswa bisa login di perangkat baru)
 */
export async function adminResetStudentSessionAction(attemptId: string, adminName?: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: { exam: true },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const aName = adminName?.trim() || 'Admin Utama';
    const noteEntry = `[RESET_ADMIN] Sesi login & perangkat di-reset oleh Admin Utama (${aName}) pada ${timeStr}`;

    let updatedNotes = attempt.proctorNotes || '';
    if (!updatedNotes.includes('[RESET_ADMIN]')) {
      updatedNotes = updatedNotes ? `${updatedNotes} | ${noteEntry}` : noteEntry;
    }

    await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        isBlocked: false,
        proctorNotes: updatedNotes,
      },
    });

    if (attempt.studentNis || attempt.studentName) {
      try {
        const studentUser = await prisma.user.findFirst({
          where: {
            role: 'Siswa',
            OR: [
              ...(attempt.studentNis ? [{ username: attempt.studentNis }, { nisn: attempt.studentNis }] : []),
              ...(attempt.studentName ? [{ name: attempt.studentName }] : []),
            ],
          },
          select: { id: true },
        });
        if (studentUser) {
          await clearDeviceSession(studentUser.id);
        }
      } catch { }
    }

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Sesi siswa "${attempt.studentName}" berhasil di-reset! Siswa dapat login kembali di perangkat baru dengan aman.`,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 📥 Paksa Kumpul Ujian (Force Submit) oleh Pengawas Ruangan
 */
export async function proctorForceSubmitAction(attemptId: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        exam: {
          include: {
            questions: true,
          },
        },
      },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan siswa tidak ditemukan.' };
    }

    // Hitung skor dari jawaban yang sudah tersimpan
    let answersObj: Record<string, string> = {};
    try {
      answersObj = JSON.parse(attempt.answers || '{}');
    } catch { }

    let totalScore = 0;
    let correctCount = 0;
    const questions = attempt.exam.questions;
    const totalMaxPoints = questions.reduce((sum, q) => sum + q.points, 0) || 100;

    questions.forEach((q) => {
      if (answersObj[q.id] !== undefined && String(answersObj[q.id]).trim() === String(q.correctAnswer).trim()) {
        totalScore += q.points;
        correctCount++;
      }
    });

    const score = Math.round((totalScore / totalMaxPoints) * 100);

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        status: 'SUBMITTED',
        score,
        totalQuestions: questions.length,
        totalCorrect: correctCount,
        submittedAt: new Date(),
        proctorNotes: `Dikumpulkan paksa oleh Pengawas Ruang pada ${new Date().toLocaleTimeString('id-ID')}`,
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath('/portal/pengawas/cbt');
    revalidatePath(`/portal/pengawas/cbt/${attempt.examId}`);
    revalidatePath(`/portal/siswa/cbt/${attempt.examId}`);

    return {
      success: true,
      message: `Lembar ujian siswa "${attempt.studentName}" berhasil dikumpulkan paksa oleh pengawas! Skor terhitung: ${Math.round(score)}.`,
      attempt: updated,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🪪 CBT STUDENT PARTICIPANT & LOGIN CARD (KHUSUS ADMIN UTAMA)
 */
export interface CbtStudentCardItem {
  id: string;
  name: string;
  username: string;
  password: string;
  nisn: string | null;
  studentClass: string;
  major: string;
  majorName?: string;
  gradeLevel: string;
}

export interface CbtMasterJurusanItem {
  id: string;
  name: string;
  code: string;
}

export interface GetCbtStudentCardsOptions {
  classTarget?: string;
  search?: string;
  examId?: string;
}

export async function getCbtStudentCardsDataAction(options?: GetCbtStudentCardsOptions) {
  try {
    const cookieStore = await cookies();
    const rawRole = (cookieStore.get('auth_token')?.value || '').trim();
    const cleanRole = rawRole.toLowerCase();
    const isSuperAdmin = cleanRole.includes('admin') || cleanRole.includes('super');

    if (!isSuperAdmin) {
      return {
        error: 'Akses Ditolak: Fitur cetak kartu login peserta CBT ini khusus dan hanya dapat diakses oleh Admin Utama.',
      };
    }

    const [rawStudents, studentGrades, examAttempts, kopSuratConfig, dynamicClasses, exams, jurusans] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: { in: ['Siswa', 'siswa', 'SISWA'] },
          NOT: {
            status: { in: ['Nonaktif', 'nonaktif', 'NONAKTIF', 'Banned', 'Keluar'] },
          },
        },
        select: {
          id: true,
          name: true,
          username: true,
          password: true,
          nisn: true,
          studentClass: true,
          createdAt: true,
        },
        orderBy: [{ name: 'asc' }],
      }),
      prisma.studentGrade.findMany({
        select: {
          studentName: true,
          studentNis: true,
          studentClass: true,
        },
      }),
      prisma.examAttempt.findMany({
        where: { studentClass: { not: '' } },
        select: {
          studentName: true,
          studentNis: true,
          studentClass: true,
        },
      }),
      getKopSuratConfig(),
      getDynamicClassTargets(),
      prisma.exam.findMany({
        select: {
          id: true,
          title: true,
          subject: true,
          classTarget: true,
          roomName: true,
          startTime: true,
          endTime: true,
          token: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      ensureDefaultJurusans(),
    ]);

    const studentClassMap: Record<string, string> = {};
    for (const sg of studentGrades) {
      if (sg.studentName && sg.studentClass) {
        studentClassMap[sg.studentName.trim().toLowerCase()] = sg.studentClass.trim();
      }
      if (sg.studentNis && sg.studentClass) {
        studentClassMap[sg.studentNis.trim().toLowerCase()] = sg.studentClass.trim();
      }
    }

    for (const att of examAttempts) {
      if (att.studentName && att.studentClass) {
        const key = att.studentName.trim().toLowerCase();
        if (!studentClassMap[key]) studentClassMap[key] = att.studentClass.trim();
      }
      if (att.studentNis && att.studentClass) {
        const key = att.studentNis.trim().toLowerCase();
        if (!studentClassMap[key]) studentClassMap[key] = att.studentClass.trim();
      }
    }

    let finalStudents = rawStudents;
    if (finalStudents.length === 0) {
      finalStudents = await prisma.user.findMany({
        where: {
          role: { notIn: ['Guru', 'Super Admin', 'Admin Utama', 'guru', 'admin'] },
        },
        select: {
          id: true,
          name: true,
          username: true,
          password: true,
          nisn: true,
          studentClass: true,
          createdAt: true,
        },
        orderBy: [{ name: 'asc' }],
      });
    }

    let students: CbtStudentCardItem[] = finalStudents.map((s) => {
      const assignedClass =
        s.studentClass ||
        (s.nisn ? studentClassMap[s.nisn.trim().toLowerCase()] : null) ||
        studentClassMap[s.name.trim().toLowerCase()] ||
        studentClassMap[s.username.trim().toLowerCase()] ||
        (dynamicClasses.find((c) => c !== 'Semua Kelas' && !c.includes('Semua Jurusan')) || 'XI TJKT 1');

      let gradeLevel = 'XI';
      if (assignedClass.startsWith('XII')) gradeLevel = 'XII';
      else if (assignedClass.startsWith('X') && !assignedClass.startsWith('XI') && !assignedClass.startsWith('XII')) gradeLevel = 'X';
      else if (assignedClass.startsWith('XI')) gradeLevel = 'XI';

      // Pencocokan presisi dengan master database Jurusan yang di-input Admin Utama
      const upperClass = assignedClass.toUpperCase();
      let matchedJurusan = jurusans.find((j) => {
        const code = (j.code || '').trim().toUpperCase();
        if (!code) return false;
        const regex = new RegExp(`(^|[^A-Z0-9])${code}([^A-Z0-9]|$)`, 'i');
        return regex.test(upperClass);
      });

      if (!matchedJurusan) {
        matchedJurusan = jurusans.find((j) => {
          const name = (j.name || '').trim().toLowerCase();
          return name && assignedClass.toLowerCase().includes(name);
        });
      }

      const parts = assignedClass.split(' ');
      const fallbackCode = parts.length >= 2 ? parts[1].toUpperCase() : 'Umum';

      const major = matchedJurusan ? matchedJurusan.code : fallbackCode;
      const majorName = matchedJurusan ? matchedJurusan.name : (major !== 'Umum' ? major : 'Semua Jurusan');

      return {
        id: s.id,
        name: s.name,
        username: s.username,
        password: s.password || 'siswa123',
        nisn: s.nisn,
        studentClass: assignedClass,
        major,
        majorName,
        gradeLevel,
      };
    });

    if (options?.classTarget && options.classTarget !== 'ALL' && options.classTarget !== 'Semua Kelas') {
      students = students.filter(s => s.studentClass.toLowerCase() === options.classTarget!.toLowerCase());
    }

    if (options?.search) {
      const q = options.search.trim().toLowerCase();
      students = students.filter(
        s =>
          s.name.toLowerCase().includes(q) ||
          s.username.toLowerCase().includes(q) ||
          (s.nisn && s.nisn.toLowerCase().includes(q)) ||
          s.studentClass.toLowerCase().includes(q)
      );
    }

    const cbtTimezone = await getCbtTimezone();

    return {
      success: true,
      students,
      kopSuratConfig,
      cbtTimezone,
      availableClasses: dynamicClasses,
      jurusans: jurusans.map((j) => ({
        id: j.id,
        name: j.name,
        code: j.code,
      })),
      exams: exams.map(e => ({
        ...e,
        startTime: e.startTime ? e.startTime.toISOString() : null,
        endTime: e.endTime ? e.endTime.toISOString() : null,
      })),
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * 🖋️ SIMPAN STEMPEL & TANDA TANGAN RESMI SEKOLAH
 */
export async function saveSchoolStampAndSignatureAction(data: {
  stampUrl?: string | null;
  signatureUrl?: string | null;
  headmasterName?: string;
  headmasterNip?: string;
  city?: string;
}) {
  try {
    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    if (!isSuperAdmin) {
      return {
        error: 'Akses Ditolak: Hanya Admin Utama yang berhak menyimpan stempel dan tanda tangan resmi sekolah.',
      };
    }

    // Perlindungan ukuran payload: pastikan string base64 wajar (< 2MB) agar database cepat & aman
    if (data.stampUrl && data.stampUrl.length > 2.5 * 1024 * 1024) {
      return { error: 'Ukuran gambar stempel terlalu besar. Mohon unggah ulang gambar agar sistem mengompresnya secara otomatis.' };
    }
    if (data.signatureUrl && data.signatureUrl.length > 2.5 * 1024 * 1024) {
      return { error: 'Ukuran gambar tanda tangan terlalu besar. Mohon unggah ulang gambar agar sistem mengompresnya secara otomatis.' };
    }

    const currentSettings = (await getWebSettings()) || {};
    const currentKopSurat = currentSettings.kopSurat || {};

    const updatedKopSurat = {
      ...currentKopSurat,
      ...(data.stampUrl !== undefined ? { stampUrl: data.stampUrl } : {}),
      ...(data.signatureUrl !== undefined ? { signatureUrl: data.signatureUrl } : {}),
      ...(data.headmasterName ? { headmasterName: data.headmasterName } : {}),
      ...(data.headmasterNip !== undefined ? { headmasterNip: data.headmasterNip } : {}),
      ...(data.city ? { city: data.city } : {}),
    };

    const merged = { ...currentSettings, kopSurat: updatedKopSurat };
    const value = JSON.stringify(merged);

    await prisma.setting.upsert({
      where: { key: 'webSettings' },
      update: { value },
      create: {
        key: 'webSettings',
        value,
        description: 'Web Settings (Logo, Name, Tagline, Themes, Kop Surat, Payment)',
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath('/admin/settings');
    revalidatePath('/portal/siswa/cbt');

    return {
      success: true,
      message: 'Stempel dan tanda tangan resmi sekolah berhasil disimpan permanen!',
      kopSuratConfig: updatedKopSurat,
    };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

export async function saveCbtTimezone(timezone: CbtTimezone) {
  try {
    const cookieStore = await cookies();
    const userRole = cookieStore.get('auth_token')?.value;
    const isSuperAdmin = userRole === 'Super Admin' || userRole === 'Admin Utama';

    // Guru biasa dapat beralih tampilan zona waktu di perangkatnya, namun tidak mengubah default database sekolah
    if (!isSuperAdmin) {
      return { success: true, timezone, isLocalOnly: true };
    }

    const current = await prisma.setting.findUnique({
      where: { key: 'webSettings' },
    });
    const currentSettings = current?.value ? JSON.parse(current.value) : {};
    const merged = { ...currentSettings, cbtTimezone: timezone };
    const value = JSON.stringify(merged);

    await prisma.setting.upsert({
      where: { key: 'webSettings' },
      update: { value },
      create: {
        key: 'webSettings',
        value,
        description: 'Web Settings (Logo, Name, Tagline, Themes, Kop Surat, Payment, CBT)',
      },
    });

    revalidatePath('/admin/cbt');
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/ujian');

    return { success: true, timezone };
  } catch (error: unknown) {
    return { error: getActionErrorMessage(error) };
  }
}

/**
 * Ekspor butir soal ujian (Bank Soal) untuk diunduh oleh Guru maupun Admin Utama
 */
export async function exportExamQuestionsAction(examId: string) {
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        questions: {
          orderBy: [
            { order: 'asc' },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        },
      },
    });

    if (!exam) {
      return { success: false, error: 'Paket ujian tidak ditemukan.' };
    }

    return {
      success: true,
      exam: {
        id: exam.id,
        title: exam.title,
        subject: exam.subject,
        classTarget: exam.classTarget,
        authorName: exam.authorName,
      },
      questions: exam.questions.map((q) => ({
        id: q.id,
        questionText: q.questionText,
        imageUrl: q.imageUrl,
        options: q.options,
        correctAnswer: q.correctAnswer,
        points: q.points,
        order: q.order,
      })),
    };
  } catch (error: unknown) {
    return { success: false, error: getActionErrorMessage(error, 'Gagal mengambil data bank soal.') };
  }
}

