import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { rotateExamToken } from '@/app/admin/cbt/actions';
import { isExamTokenActive } from '@/lib/cbt-schedule';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawExamId = searchParams.get('examId');

    if (!rawExamId) {
      return NextResponse.json({ error: 'Missing examId' }, { status: 400 });
    }

    const examIds = rawExamId.split(',').map((s) => s.trim()).filter(Boolean);
    const primaryExamId = examIds[0] || rawExamId;

    // 1. Ambil data paket ujian terkini untuk sinkronisasi token Guru & Pengawas
    let exam = await prisma.exam.findUnique({
      where: { id: primaryExamId },
      select: {
        id: true,
        status: true,
        token: true,
        updatedAt: true,
        startTime: true,
        endTime: true,
        duration: true,
        susulanActive: true,
        susulanAllowRetake: true,
        susulanGradePolicy: true,
        susulanOpenedAt: true,
        manualClosed: true,
      },
    });

    if (!exam) {
      return NextResponse.json({ error: 'Exam not found' }, { status: 404 });
    }

    const now = new Date();
    const nowMs = now.getTime();
    const startMs = exam.startTime ? new Date(exam.startTime).getTime() : null;
    const endMs = exam.endTime ? new Date(exam.endTime).getTime() : null;
    const updatedMs = exam.updatedAt ? new Date(exam.updatedAt).getTime() : null;
    const susulanOpenedMs = exam.susulanOpenedAt ? new Date(exam.susulanOpenedAt).getTime() : updatedMs;

    // 🔄 A. Otomatis Aktifkan Sesi jika sudah masuk jadwal (start <= now <= end), status masih PUBLISHED, dan tidak ditutup manual
    if (exam.status === 'PUBLISHED' && !exam.manualClosed && startMs && nowMs >= startMs && (!endMs || nowMs <= endMs)) {
      await prisma.exam.update({
        where: { id: exam.id },
        data: { status: 'ACTIVE', susulanActive: false, updatedAt: now },
      });
      exam.status = 'ACTIVE';
      exam.susulanActive = false;
      exam.updatedAt = now;
    }

    // 🔄 B. Otomatis Tutup Sesi jika sudah melewati jam selesai (now > end) dan status masih ACTIVE
    // Kecuali jika ada sesi susulan aktif (eksplisit atau reaktivasi pengawas dalam durasi + 15 menit)
    if (exam.status === 'ACTIVE' && endMs && nowMs > endMs) {
      const susulanWindowMs = ((exam.duration || 60) + 15) * 60 * 1000;
      const isSusulanWindow =
        (exam.susulanActive && susulanOpenedMs && nowMs <= susulanOpenedMs + susulanWindowMs) ||
        (updatedMs && updatedMs >= endMs && nowMs <= updatedMs + susulanWindowMs);
      if (!isSusulanWindow) {
        await prisma.exam.update({
          where: { id: exam.id },
          data: { status: 'PUBLISHED', susulanActive: false, updatedAt: now },
        });
        exam.status = 'PUBLISHED';
        exam.susulanActive = false;
        exam.updatedAt = now;
      }
    }

    // 2. 🔄 Dynamic 10-Minute Rolling Token Auto-Reset (600 detik)
    // Jika sesi AKTIF dan sudah >= 10 menit (600 detik) sejak rotasi terakhir:
    let elapsedSeconds = Math.floor((Date.now() - new Date(exam.updatedAt).getTime()) / 1000);
    if (exam.status === 'ACTIVE' && elapsedSeconds >= 600) {
      const rotateRes = await rotateExamToken(exam.id);
      if (rotateRes.success && rotateRes.displayToken) {
        exam.token = rotateRes.token || rotateRes.displayToken;
        exam.updatedAt = new Date();
        elapsedSeconds = 0;
      }
    }

    const remainingSeconds = Math.max(0, 600 - (elapsedSeconds % 600));
    const tokenStatus = isExamTokenActive(exam, now);

    // 3. Ambil data attempts siswa di ruangan (mendukung multi-exam untuk sesi paralel agama)
    const attempts = await prisma.examAttempt.findMany({
      where: examIds.length > 1 ? { examId: { in: examIds } } : { examId: primaryExamId },
      select: {
        id: true,
        examId: true,
        studentName: true,
        studentNis: true,
        studentClass: true,
        answers: true,
        score: true,
        totalQuestions: true,
        totalCorrect: true,
        status: true,
        tabSwitchCount: true,
        extraTimeMinutes: true,
        isBlocked: true,
        proctorNotes: true,
        sessionType: true,
        attemptRound: true,
        startedAt: true,
        submittedAt: true,
      },
      orderBy: { startedAt: 'desc' },
    });

    return NextResponse.json({
      attempts,
      exam: {
        id: exam.id,
        status: exam.status,
        token: exam.token,
        displayToken: tokenStatus.isActive
          ? (exam.token ? exam.token.split('|')[0].trim() : '')
          : tokenStatus.displayToken,
        isActive: tokenStatus.isActive,
        isExpired: tokenStatus.isExpired,
        isSusulan: tokenStatus.isSusulan,
        susulanActive: exam.susulanActive,
        susulanAllowRetake: exam.susulanAllowRetake,
        susulanGradePolicy: exam.susulanGradePolicy,
        susulanOpenedAt: exam.susulanOpenedAt,
        manualClosed: exam.manualClosed,
        updatedAt: exam.updatedAt,
        remainingSeconds,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

