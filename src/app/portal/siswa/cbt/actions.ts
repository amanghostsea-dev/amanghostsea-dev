'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { formatScheduleDate, formatScheduleTime, getExamScheduleState, isExamTokenActive, isClassTargetMatch, formatClassTargetDisplay } from '@/lib/cbt-schedule';
import { findBestSubjectMatch, isUasExamTitle, isUtsExamTitle } from '@/lib/subject-code';
import { computeSmartReportScore, computeGradePredicate } from '@/lib/subject-seed';
import { getCbtTimezone } from '@/lib/settings';
import {
  classifyStudentAttempts,
  evaluateStudentSusulanEligibility,
  resolveEffectiveScoreForGrade,
} from '@/lib/cbt-susulan';

export async function getExamSessionStatus(examId: string) {
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        status: true,
        title: true,
        token: true,
        startTime: true,
        endTime: true,
        duration: true,
        updatedAt: true,
        susulanActive: true,
        susulanAllowRetake: true,
        susulanGradePolicy: true,
        susulanOpenedAt: true,
        manualClosed: true,
      },
    });

    if (!exam) {
      return { status: 'NOT_FOUND', isSessionOpen: false, hasToken: false, scheduleState: null, isTokenActive: false };
    }

    const tokenStatus = isExamTokenActive(exam);
    const schedule = getExamScheduleState(
      exam.startTime,
      exam.endTime,
      exam.status,
      new Date(),
      exam.updatedAt,
      exam.duration,
      exam.susulanActive,
      exam.manualClosed
    );

    return {
      status: exam.status || 'UNKNOWN',
      isSessionOpen: tokenStatus.isActive,
      hasToken: Boolean(exam.token && exam.token.trim()),
      scheduleState: schedule,
      isTokenActive: tokenStatus.isActive,
      tokenStatus,
      susulanAllowRetake: exam.susulanAllowRetake,
      susulanGradePolicy: exam.susulanGradePolicy,
      serverTime: new Date().toISOString(),
    };
  } catch {
    return { status: 'ERROR', isSessionOpen: false, hasToken: false, scheduleState: null, isTokenActive: false };
  }
}

export async function startOrResumeAttempt(data: {
  examId: string;
  studentName: string;
  studentNis?: string;
  studentClass?: string;
  token?: string;
}) {
  try {
    const exam = await prisma.exam.findUnique({
      where: { id: data.examId },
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
      return { error: 'Ujian tidak ditemukan.' };
    }

    if (exam.status === 'DRAFT') {
      return { error: 'Paket ujian masih dalam tahap penyusunan oleh guru.' };
    }

    if (exam.status === 'CLOSED' || exam.status === 'ARCHIVED') {
      return { error: 'Sesi ujian telah resmi ditutup oleh guru pengawas.' };
    }

    const cleanName = data.studentName.trim();
    const cleanNis = data.studentNis?.trim();
    const now = new Date();
    const tokenStatus = isExamTokenActive(exam, now);

    // 🔍 Ambil seluruh riwayat attempt siswa untuk paket ujian ini (Reguler & Susulan)
    const studentAttempts = await prisma.examAttempt.findMany({
      where: {
        examId: data.examId,
        OR: [
          { studentName: { equals: cleanName, mode: 'insensitive' } },
          ...(cleanNis ? [{ studentNis: cleanNis }] : []),
        ],
      },
      orderBy: { startedAt: 'desc' },
    });

    const { regulerAttempt, susulanAttempt, canJoinSusulan, blockedReason } =
      evaluateStudentSusulanEligibility({
        attempts: studentAttempts,
        isSusulanActive: tokenStatus.isSusulan,
        susulanAllowRetake: exam.susulanAllowRetake,
      });

    const hasSubmittedTokenInput = Boolean(data.token && data.token.trim() !== '');
    const examRequiresToken = Boolean(exam.token && exam.token.trim() !== '');

    // Tentukan attempt aktif yang bisa di-auto-resume
    // Catatan: jika reguler sudah SUBMITTED dan siswa berhak Susulan, jangan auto-buat SUSULAN sebelum memasukkan token susulan!
    const resumeTarget = susulanAttempt
      ? susulanAttempt
      : regulerAttempt && !(tokenStatus.isSusulan && canJoinSusulan && hasSubmittedTokenInput)
      ? regulerAttempt
      : null;

    if (resumeTarget) {
      // Jika user sengaja mengirim token susulan padahal reguler sudah SUBMITTED tetapi policy tidak mengizinkan retake
      if (
        resumeTarget.status === 'SUBMITTED' &&
        tokenStatus.isSusulan &&
        hasSubmittedTokenInput &&
        blockedReason &&
        !susulanAttempt
      ) {
        return { error: blockedReason };
      }

      let activeAttempt = resumeTarget;
      const examDurationMs = (exam.duration + (resumeTarget.extraTimeMinutes || 0)) * 60 * 1000;
      const elapsedMs = Date.now() - new Date(resumeTarget.startedAt).getTime();
      const hasEmptyAnswers = !resumeTarget.answers || resumeTarget.answers === '{}' || resumeTarget.answers.trim() === '';
      const isSessionActive = tokenStatus.isActive;

      // 🛡️ ANTI-PREMATURE AUTO-SUBMIT:
      if (resumeTarget.status === 'IN_PROGRESS' && elapsedMs >= examDurationMs && hasEmptyAnswers && isSessionActive) {
        activeAttempt = await prisma.examAttempt.update({
          where: { id: resumeTarget.id },
          data: {
            startedAt: new Date(),
          },
        });
      }

      // Jika reguler sudah SUBMITTED namun sesi Susulan terbuka & siswa boleh susulan, kembalikan info susulanEligible
      const isWaitingForSusulanToken = Boolean(
        !susulanAttempt &&
          resumeTarget.status === 'SUBMITTED' &&
          tokenStatus.isSusulan &&
          canJoinSusulan &&
          examRequiresToken &&
          !hasSubmittedTokenInput
      );

      return {
        success: true,
        attempt: activeAttempt,
        questions: exam.questions,
        isResumed: true,
        susulanEligible: isWaitingForSusulanToken,
        serverTime: new Date().toISOString(),
      };
    }

    // 📅 2. JIKA ATTEMPT BARU (Reguler baru ATAU Susulan baru pasca-SUBMITTED Reguler): Verify Schedule & Token
    if (tokenStatus.isSusulan && blockedReason) {
      return { error: blockedReason };
    }
    const cbtTimezone = await getCbtTimezone();

    if (tokenStatus.isExpired && !tokenStatus.isActive) {
      const endTimeText = exam.endTime ? `${formatScheduleDate(exam.endTime, cbtTimezone)} pukul ${formatScheduleTime(exam.endTime, cbtTimezone)}` : 'jadwal yang ditentukan';
      return { 
        error: `Waktu pengerjaan ujian ini telah berakhir pada ${endTimeText}. Token ujian telah otomatis dinonaktifkan. Silakan hubungi pengawas jika Anda dijadwalkan mengikuti sesi susulan.` 
      };
    }

    if (exam.startTime && now < exam.startTime && !tokenStatus.isActive) {
      return { 
        error: `Ujian ini belum dimulai. Sesuai jadwal, ujian baru dapat diakses pada ${formatScheduleDate(exam.startTime, cbtTimezone)} pukul ${formatScheduleTime(exam.startTime, cbtTimezone)}.` 
      };
    }

    if (!tokenStatus.isActive) {
      return { 
        error: 'Sesi ujian kelas ini belum dibuka oleh pengawas di kelas. Harap tunggu di Ruang Tunggu atau mintakan token aktif ke pengawas.' 
      };
    }

    // Verify token if required (supports dynamic rolling token with grace period)
    if (exam.token && exam.token.trim() !== '') {
      const allowedTokens = exam.token
        .split('|')
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);

      const studentInput = (data.token || '').trim().toUpperCase();
      if (!allowedTokens.includes(studentInput)) {
        return { error: 'Token ujian yang Anda masukkan salah atau sudah kadaluwarsa!' };
      }
    }

    // 🔒 STRICT CLASS TARGET VERIFICATION (ANTI SALAH KAMAR & BOCOR SOAL)
    let verifiedClass = data.studentClass;
    if (data.studentNis || data.studentName) {
      const userRec = await prisma.user.findFirst({
        where: {
          OR: [
            ...(data.studentNis ? [{ username: data.studentNis }, { nisn: data.studentNis }] : []),
            { name: { equals: data.studentName, mode: 'insensitive' as const } },
          ],
        },
        select: { studentClass: true },
      });
      if (userRec?.studentClass) {
        verifiedClass = userRec.studentClass;
      } else {
        const gradeRec = await prisma.studentGrade.findFirst({
          where: {
            OR: [
              ...(data.studentNis ? [{ studentNis: data.studentNis }] : []),
              { studentName: { equals: data.studentName, mode: 'insensitive' as const } },
            ],
          },
          select: { studentClass: true },
        });
        if (gradeRec?.studentClass) {
          verifiedClass = gradeRec.studentClass;
        }
      }
    }

    if (verifiedClass) {
      const isClassAllowed = isClassTargetMatch(exam.classTarget, verifiedClass);
      if (!isClassAllowed) {
        return {
          error: `Salah Kamar Ujian: Paket ujian ini khusus untuk ${formatClassTargetDisplay(exam.classTarget, true)}, sedangkan Anda terdaftar di kelas "${verifiedClass}". Silakan minta token kelas Anda ke pengawas.`
        };
      }
    }

    const sessionType = tokenStatus.isSusulan ? 'SUSULAN' : 'REGULER';
    const isRetake = Boolean(tokenStatus.isSusulan && regulerAttempt?.status === 'SUBMITTED');

    // Create new attempt with verified student info & explicit session tagging
    const newAttempt = await prisma.examAttempt.create({
      data: {
        examId: data.examId,
        studentName: cleanName,
        studentNis: cleanNis || null,
        studentClass: verifiedClass || data.studentClass || null,
        totalQuestions: exam.questions.length,
        answers: '{}',
        status: 'IN_PROGRESS',
        tabSwitchCount: 0,
        sessionType,
        attemptRound: isRetake ? 2 : 1,
        ...(tokenStatus.isSusulan
          ? { proctorNotes: isRetake ? '[SESI_SUSULAN_ULANG]' : '[SESI_SUSULAN_MURNI]' }
          : {}),
      },
    });

    return { success: true, attempt: newAttempt, questions: exam.questions, serverTime: new Date().toISOString() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Terjadi kesalahan sistem.' };
  }
}

export async function saveProgress(
  attemptId: string,
  answers: Record<string, string>,
  tabSwitchCount: number
) {
  try {
    const current = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        status: true,
        answers: true,
        proctorNotes: true,
        isBlocked: true,
        tabSwitchCount: true,
        extraTimeMinutes: true,
        score: true,
        totalCorrect: true,
        totalQuestions: true,
        studentName: true,
        studentNis: true,
      },
    });

    if (!current) {
      return { error: 'Data pengerjaan tidak ditemukan.' };
    }

    // 🛡️ ANTI-DATA-LOSS HYBRID MERGE:
    // Pastikan jawaban yang sudah tersimpan di database tidak pernah terhapus atau tertimpa kosong.
    // Jawaban incoming digabungkan dengan jawaban yang sudah ada di database.
    let mergedAnswers: Record<string, string> = {};
    if (current.answers) {
      try {
        const parsedCurrent = JSON.parse(current.answers);
        if (parsedCurrent && typeof parsedCurrent === 'object') {
          mergedAnswers = parsedCurrent;
        }
      } catch {}
    }
    if (answers && typeof answers === 'object') {
      mergedAnswers = { ...mergedAnswers, ...answers };
    }
    const safeAnswersJson = JSON.stringify(mergedAnswers);

    const hasAdminOverride = 
      current.proctorNotes?.includes('[ADMIN_UNBLOCK_ACTIVE]') || 
      current.proctorNotes?.includes('[ADMIN_UNBLOCK]');

    const hasProctorPermission = 
      hasAdminOverride ||
      current.proctorNotes?.includes('[IZIN_LANJUT_P2]') || 
      current.proctorNotes?.includes('[RESET_PENGAWAS]');

    const hasProctorFatalPermission =
      current.proctorNotes?.includes('[FATAL_PROCTOR_UNBLOCKED]');

    // 🛡️ Jika Admin Utama telah membuka suspend: Siswa memiliki tag [ADMIN_UNBLOCK_ACTIVE] dan isBlocked === false
    const isUnblockedByAdmin = 
      !current.isBlocked &&
      Boolean(current.proctorNotes?.includes('[ADMIN_UNBLOCK_ACTIVE]'));

    const effectiveTabCount = Math.max(current.tabSwitchCount || 0, tabSwitchCount);
    let shouldBlock = current.isBlocked;
    let newNotes = current.proctorNotes || '';
    let isDisqualified = false;

    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    // 🛡️ PROGRESSIVE 5-TIER CBT ENFORCEMENT
    if (effectiveTabCount >= 5) {
      // 🛑 PELANGGARAN KE-5: Diskualifikasi Otomatis (Auto-Submit Permanen)
      isDisqualified = true;
      shouldBlock = true;
      // Cabut dispensasi lama Strike 3 karena siswa sudah melanggar hingga batas final ke-5
      newNotes = newNotes.replace(/\[ADMIN_UNBLOCK_ACTIVE\]/g, '').trim();
      if (!newNotes.includes('[DISKUALIFIKASI_FINAL]')) {
        const dsqMsg = `[DISKUALIFIKASI_FINAL] DISKUALIFIKASI TOTAL: Siswa melakukan pelanggaran ke-5 pada ${timeStr} setelah 2x dispensasi (Admin Utama & Pengawas). Ujian diakhiri otomatis.`;
        newNotes = newNotes ? `${newNotes} | ${dsqMsg}` : dsqMsg;
      }
    } else if (effectiveTabCount === 4) {
      // 🚨 PELANGGARAN KE-4: Fatal Strike Pasca-Dispensasi Admin Utama
      // Hanya terkunci jika pengawas belum memberikan izin darurat [FATAL_PROCTOR_UNBLOCKED]
      if (!hasProctorFatalPermission) {
        shouldBlock = true;
        // Cabut dispensasi lama Strike 3 karena siswa telah melakukan pelanggaran fatal ke-4
        newNotes = newNotes.replace(/\[ADMIN_UNBLOCK_ACTIVE\]/g, '').trim();
        if (!newNotes.includes('[STRIKE_4_FATAL]')) {
          const s4Msg = `[STRIKE_4_FATAL] PELANGGARAN FATAL KE-4 pada ${timeStr} (Pasca Dispensasi Admin CBT). Pengerjaan Terkunci Kritis - Wajib Izin Darurat Pengawas Ruang!`;
          newNotes = newNotes ? `${newNotes} | ${s4Msg}` : s4Msg;
        }
      } else {
        shouldBlock = false;
      }
    } else if (effectiveTabCount === 3) {
      // ⛔ PELANGGARAN KE-3: Suspend Total Sistem (Wajib Admin Utama)
      if (!isUnblockedByAdmin) {
        shouldBlock = true;
        if (!newNotes.includes('[STRIKE_3_BLOKIR]')) {
          const strike3Msg = `[STRIKE_3_BLOKIR] DIBLOKIR OTOMATIS SISTEM: 3x Pelanggaran Tata Tertib (Pindah Tab/Layar) pada ${timeStr}. Pengerjaan dihentikan permanen. Wajib Lapor ke Admin Utama!`;
          newNotes = newNotes ? `${newNotes} | ${strike3Msg}` : strike3Msg;
        }
      } else {
        shouldBlock = false;
      }
    } else if (effectiveTabCount === 2) {
      // 🚫 PELANGGARAN KE-2: Terkunci Sementara (Wajib Pengawas)
      if (!hasProctorPermission && !newNotes.includes('[STRIKE_2_TERKUNCI]')) {
        const strike2Msg = `[STRIKE_2_TERKUNCI] Pelanggaran ke-2 pada ${timeStr} (Pengerjaan Soal Terkunci Sementara Menunggu Pengawas)`;
        newNotes = newNotes ? `${newNotes} | ${strike2Msg}` : strike2Msg;
      }
    }

    // 🚀 NO-OP OPTIMIZATION: Jika jawaban & status pelanggaran tidak ada perubahan,
    // langsung kembalikan data saat ini tanpa memicu query UPDATE ke database!
    const isAnswersSame = current.answers === safeAnswersJson;
    const isTabSame = (current.tabSwitchCount || 0) === effectiveTabCount;
    const isBlockSame = current.isBlocked === shouldBlock;
    const isNotesSame = (current.proctorNotes || '') === newNotes;

    let updated;
    if (isAnswersSame && isTabSame && isBlockSame && isNotesSame && !isDisqualified) {
      updated = current;
    } else {
      updated = await prisma.examAttempt.update({
        where: { id: attemptId },
        data: {
          answers: safeAnswersJson,
          tabSwitchCount: effectiveTabCount,
          isBlocked: shouldBlock,
          proctorNotes: newNotes,
          ...(isDisqualified ? { status: 'SUBMITTED', submittedAt: new Date() } : {}),
        },
        select: {
          id: true,
          status: true,
          isBlocked: true,
          tabSwitchCount: true,
          proctorNotes: true,
          extraTimeMinutes: true,
          score: true,
          totalCorrect: true,
          totalQuestions: true,
          answers: true,
        },
      });
    }

    const isStrike2Locked = updated.tabSwitchCount === 2 && !hasProctorPermission && !updated.isBlocked;
    const isStrike4FatalLocked = updated.tabSwitchCount === 4 && !hasProctorFatalPermission && updated.isBlocked;

    return {
      success: true,
      status: updated.status,
      isBlocked: updated.isBlocked,
      isStrike2Locked,
      isStrike4FatalLocked,
      hasProctorPermission,
      hasProctorFatalPermission,
      tabSwitchCount: updated.tabSwitchCount,
      proctorNotes: updated.proctorNotes,
      extraTimeMinutes: updated.extraTimeMinutes,
      score: updated.score,
      totalCorrect: updated.totalCorrect,
      totalQuestions: updated.totalQuestions,
      answers: updated.answers,
      serverTime: new Date().toISOString(),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Terjadi kesalahan sistem.' };
  }
}

export async function checkStudentExamLockStatus(attemptId: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        status: true,
        isBlocked: true,
        tabSwitchCount: true,
        proctorNotes: true,
        extraTimeMinutes: true,
        answers: true,
      },
    });

    if (!attempt) return { error: 'Attempt tidak ditemukan' };

    const hasAdminOverride = 
      attempt.proctorNotes?.includes('[ADMIN_UNBLOCK_ACTIVE]') || 
      attempt.proctorNotes?.includes('[ADMIN_UNBLOCK]');

    const hasProctorPermission = 
      hasAdminOverride ||
      attempt.proctorNotes?.includes('[IZIN_LANJUT_P2]') || 
      attempt.proctorNotes?.includes('[RESET_PENGAWAS]');

    const isStrike2Locked = attempt.tabSwitchCount === 2 && !hasProctorPermission && !attempt.isBlocked;

    return {
      success: true,
      isBlocked: attempt.isBlocked,
      isStrike2Locked,
      hasProctorPermission,
      tabSwitchCount: attempt.tabSwitchCount,
      proctorNotes: attempt.proctorNotes,
      extraTimeMinutes: attempt.extraTimeMinutes,
      status: attempt.status,
      answers: attempt.answers,
      serverTime: new Date().toISOString(),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Terjadi kesalahan sistem.' };
  }
}

export async function submitExam(
  attemptId: string,
  answers: Record<string, string>,
  tabSwitchCount: number
) {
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
      return { error: 'Data pengerjaan tidak ditemukan.' };
    }

    // 🛡️ ANTI-DATA-LOSS HYBRID MERGE:
    // Pastikan seluruh jawaban yang sudah tersimpan di database digabungkan dengan jawaban submit
    let mergedAnswers: Record<string, string> = {};
    if (attempt.answers) {
      try {
        const parsedCurrent = JSON.parse(attempt.answers);
        if (parsedCurrent && typeof parsedCurrent === 'object') {
          mergedAnswers = parsedCurrent;
        }
      } catch {}
    }
    if (answers && typeof answers === 'object') {
      mergedAnswers = { ...mergedAnswers, ...answers };
    }
    const finalAnswersJson = JSON.stringify(mergedAnswers);

    // Calculate score
    const questions = attempt.exam.questions;
    let totalScore = 0;
    let totalCorrect = 0;
    const totalMaxPoints = questions.reduce((sum, q) => sum + q.points, 0) || 100;

    questions.forEach((q) => {
      const studentAns = mergedAnswers[q.id];
      if (studentAns !== undefined && studentAns === q.correctAnswer) {
        totalScore += q.points;
        totalCorrect += 1;
      }
    });

    // Scale to 100 if points are variable
    const finalScaledScore = Math.round((totalScore / totalMaxPoints) * 100);

    await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        answers: finalAnswersJson,
        score: finalScaledScore,
        totalQuestions: questions.length,
        totalCorrect,
        status: 'SUBMITTED',
        tabSwitchCount,
        submittedAt: new Date(),
      },
    });

    // 🎓 Auto-Sync Nilai Ujian ke Transkrip Nilai Siswa (StudentGrade) secara class-aware
    try {
      const studentName = attempt.studentName;
      const matchedUser = studentName
        ? await prisma.user.findFirst({
            where: {
              role: 'Siswa',
              OR: [
                { name: studentName },
                ...(attempt.studentNis
                  ? [{ nisn: attempt.studentNis }, { username: attempt.studentNis }]
                  : []),
              ],
            },
            select: { id: true, studentClass: true, nisn: true, username: true },
          })
        : null;

      const resolvedStudentClass =
        matchedUser?.studentClass || attempt.studentClass || attempt.exam.classTarget || '';

      const allSubjects = await prisma.subject.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, code: true, name: true, classTarget: true, status: true, kkm: true },
      });
      const matchedSubject = findBestSubjectMatch(
        allSubjects,
        attempt.exam.subject,
        resolvedStudentClass
      );

      if (matchedSubject && studentName) {
        // Evaluasi kebijakan nilai dual-session (Reguler vs Susulan)
        const siblingAttempts = await prisma.examAttempt.findMany({
          where: {
            examId: attempt.examId,
            status: 'SUBMITTED',
            OR: [
              { studentName: { equals: studentName, mode: 'insensitive' } },
              ...(attempt.studentNis ? [{ studentNis: attempt.studentNis }] : []),
            ],
          },
          select: {
            id: true,
            studentName: true,
            studentNis: true,
            status: true,
            score: true,
            sessionType: true,
            attemptRound: true,
            startedAt: true,
          },
          orderBy: { startedAt: 'desc' },
        });

        const { regulerAttempt, susulanAttempt } = classifyStudentAttempts(siblingAttempts);
        const resolvedGradeScore = resolveEffectiveScoreForGrade({
          regulerScore: regulerAttempt?.score ?? null,
          susulanScore: susulanAttempt?.score ?? null,
          policy: attempt.exam.susulanGradePolicy,
          kkm: matchedSubject.kkm || 75,
        });

        const existingGrade = await prisma.studentGrade.findFirst({
          where: {
            subjectId: matchedSubject.id,
            studentName: studentName,
          },
        });

        const isMidExam = isUtsExamTitle(attempt.exam.title);
        const isFinalExam = isUasExamTitle(attempt.exam.title);

        let assignment = existingGrade && existingGrade.assignment > 0 ? existingGrade.assignment : 0;
        let midExam = existingGrade && existingGrade.midExam > 0 ? existingGrade.midExam : 0;
        let finalExam = existingGrade && existingGrade.finalExam > 0 ? existingGrade.finalExam : 0;

        if (isMidExam) {
          midExam = resolvedGradeScore;
        } else if (isFinalExam) {
          finalExam = resolvedGradeScore;
        } else {
          // Kuis atau Penilaian Harian
          assignment = resolvedGradeScore;
        }

        const weightedScore = computeSmartReportScore(assignment, midExam, finalExam);
        const finalGradeLetter = computeGradePredicate(weightedScore);

        if (existingGrade) {
          await prisma.studentGrade.update({
            where: { id: existingGrade.id },
            data: {
              studentId: existingGrade.studentId || matchedUser?.id || null,
              studentClass: resolvedStudentClass || existingGrade.studentClass,
              assignment,
              midExam,
              finalExam,
              finalGrade: finalGradeLetter,
              updatedBy: 'Sistem CBT Otomatis',
              updatedAt: new Date(),
            },
          });
        } else {
          await prisma.studentGrade.create({
            data: {
              subjectId: matchedSubject.id,
              studentId: matchedUser?.id || null,
              studentName: studentName,
              studentNis: attempt.studentNis || matchedUser?.nisn || matchedUser?.username || undefined,
              studentClass: resolvedStudentClass || 'XI TJKT 1',
              assignment,
              midExam,
              finalExam,
              finalGrade: finalGradeLetter,
              updatedBy: 'Sistem CBT Otomatis',
            },
          });
        }
      }
    } catch (gradeSyncErr) {
      console.error('Auto-sync grade from CBT error:', gradeSyncErr);
    }

    revalidatePath(`/admin/cbt/${attempt.examId}`);
    revalidatePath('/portal/siswa/cbt');
    revalidatePath('/portal/siswa');
    revalidatePath('/portal/guru/nilai');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/admin/mapel');

    return {
      success: true,
      result: {
        score: finalScaledScore,
        totalCorrect,
        totalQuestions: questions.length,
        tabSwitchCount,
      },
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Terjadi kesalahan saat mengirim jawaban.' };
  }
}

/**
 * 🔄 Cek Status Realtime Attempt Siswa (Cek Buka Suspend / Status Terkini)
 */
export async function checkAttemptStatusAction(attemptId: string) {
  try {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        status: true,
        isBlocked: true,
        tabSwitchCount: true,
        proctorNotes: true,
        extraTimeMinutes: true,
        answers: true,
      },
    });

    if (!attempt) {
      return { error: 'Data pengerjaan tidak ditemukan.' };
    }

    const hasAdminOverride = 
      attempt.proctorNotes?.includes('[ADMIN_UNBLOCK_ACTIVE]') || 
      attempt.proctorNotes?.includes('[ADMIN_UNBLOCK]');

    const hasProctorFatalPermission = 
      attempt.proctorNotes?.includes('[FATAL_PROCTOR_UNBLOCKED]');

    const isUnblocked = !attempt.isBlocked && (
      (attempt.tabSwitchCount === 4 && hasProctorFatalPermission) ||
      (attempt.tabSwitchCount === 3 && hasAdminOverride) ||
      attempt.tabSwitchCount < 3
    );

    return {
      success: true,
      attempt,
      isUnblocked,
      tabSwitchCount: attempt.tabSwitchCount,
      isBlocked: attempt.isBlocked,
      proctorNotes: attempt.proctorNotes,
      hasAdminOverride,
      hasProctorFatalPermission,
      answers: attempt.answers,
      serverTime: new Date().toISOString(),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Terjadi kesalahan sistem.' };
  }
}
