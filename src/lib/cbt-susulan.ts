/**
 * Shared pure helpers for Dual-Session CBT (Ujian Terjadwal vs Ujian Susulan),
 * retake eligibility, attempt pairing/delta calculation, and E-Raport grade resolution.
 */

export type ExamSessionType = 'REGULER' | 'SUSULAN';
export type SusulanGradePolicy = 'MAX' | 'LATEST' | 'KKM_CAP';

export const SUSULAN_GRADE_POLICY_OPTIONS: Array<{
  value: SusulanGradePolicy;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: 'MAX',
    label: 'Ambil Nilai Tertinggi (MAX)',
    shortLabel: 'Nilai Tertinggi (MAX)',
    description:
      'Membandingkan nilai Terjadwal & Susulan lalu mengambil skor paling tinggi. Siswa Susulan Murni tetap memakai nilai susulan penuh.',
  },
  {
    value: 'LATEST',
    label: 'Gunakan Nilai Susulan Terbaru',
    shortLabel: 'Nilai Susulan Terbaru',
    description:
      'Jika siswa mengikuti ujian susulan, nilai susulan langsung menggantikan nilai terjadwal sebelumnya.',
  },
  {
    value: 'KKM_CAP',
    label: 'Maksimal KKM untuk Susulan Ulang',
    shortLabel: 'Batas KKM (Perbaikan)',
    description:
      'Susulan Murni (belum pernah ujian) mendapat nilai penuh; Susulan Ulang/Perbaikan dibatasi maksimal sebesar KKM mapel.',
  },
];

export function normalizeSessionType(value?: string | null): ExamSessionType {
  return (value || '').trim().toUpperCase() === 'SUSULAN' ? 'SUSULAN' : 'REGULER';
}

export function normalizeSusulanGradePolicy(value?: string | null): SusulanGradePolicy {
  const upper = (value || '').trim().toUpperCase();
  if (upper === 'LATEST' || upper === 'KKM_CAP') return upper;
  return 'MAX';
}

export function getSusulanGradePolicyLabel(policy?: string | null): string {
  const normalized = normalizeSusulanGradePolicy(policy);
  return (
    SUSULAN_GRADE_POLICY_OPTIONS.find((opt) => opt.value === normalized)?.shortLabel ||
    'Nilai Tertinggi (MAX)'
  );
}

export function resolveEffectiveScoreForGrade(params: {
  regulerScore?: number | null;
  susulanScore?: number | null;
  policy?: string | null;
  kkm?: number;
}): number {
  const hasReguler = typeof params.regulerScore === 'number' && Number.isFinite(params.regulerScore);
  const hasSusulan = typeof params.susulanScore === 'number' && Number.isFinite(params.susulanScore);
  const reguler = hasReguler ? (params.regulerScore as number) : 0;
  const susulan = hasSusulan ? (params.susulanScore as number) : 0;

  if (!hasSusulan) return Math.round(reguler);
  if (!hasReguler) return Math.round(susulan); // Susulan Murni selalu nilai penuh

  const policy = normalizeSusulanGradePolicy(params.policy);
  if (policy === 'LATEST') {
    return Math.round(susulan);
  }
  if (policy === 'KKM_CAP') {
    const kkm = typeof params.kkm === 'number' && params.kkm > 0 ? params.kkm : 75;
    // Perbaikan susulan maksimal KKM, tetapi tidak menurunkan nilai awal jika awalnya sudah >= KKM atau lebih tinggi
    const cappedSusulan = Math.min(susulan, kkm);
    return Math.round(Math.max(reguler, cappedSusulan));
  }
  return Math.round(Math.max(reguler, susulan));
}

export interface MinimalAttemptForSusulan {
  id: string;
  studentName: string;
  studentNis?: string | null;
  status: string;
  score: number;
  sessionType?: string | null;
  attemptRound?: number | null;
  startedAt: Date | string;
}

export function classifyStudentAttempts<T extends MinimalAttemptForSusulan>(attempts: T[]) {
  const sorted = [...attempts].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );

  const susulanAttempt =
    sorted.find((a) => normalizeSessionType(a.sessionType) === 'SUSULAN') || null;
  const regulerAttempt =
    sorted.find((a) => normalizeSessionType(a.sessionType) === 'REGULER') || null;

  const hasBoth = Boolean(susulanAttempt && regulerAttempt);
  const scoreDelta =
    susulanAttempt && regulerAttempt && regulerAttempt.status === 'SUBMITTED'
      ? Math.round((susulanAttempt.score - regulerAttempt.score) * 100) / 100
      : null;

  return {
    regulerAttempt,
    susulanAttempt,
    latestAttempt: susulanAttempt || regulerAttempt || null,
    hasBoth,
    scoreDelta,
    isRetakeSusulan: Boolean(
      susulanAttempt &&
        ((susulanAttempt.attemptRound ?? 1) >= 2 ||
          (regulerAttempt && regulerAttempt.status === 'SUBMITTED'))
    ),
  };
}

export function evaluateStudentSusulanEligibility<T extends MinimalAttemptForSusulan>(params: {
  attempts: T[];
  isSusulanActive: boolean;
  susulanAllowRetake: boolean;
}) {
  const { regulerAttempt, susulanAttempt } = classifyStudentAttempts(params.attempts);

  if (!params.isSusulanActive) {
    return {
      regulerAttempt,
      susulanAttempt,
      canJoinSusulan: false,
      isRetakeSusulan: false,
      blockedReason: null as string | null,
    };
  }

  // Jika siswa sudah punya attempt susulan, lanjutkan atau tampilkan hasil susulannya
  if (susulanAttempt) {
    return {
      regulerAttempt,
      susulanAttempt,
      canJoinSusulan: susulanAttempt.status !== 'SUBMITTED',
      isRetakeSusulan: Boolean(
        regulerAttempt?.status === 'SUBMITTED' || (susulanAttempt.attemptRound ?? 1) >= 2
      ),
      blockedReason:
        susulanAttempt.status === 'SUBMITTED'
          ? 'Anda sudah menyelesaikan Ujian Susulan pada paket soal ini.'
          : null,
    };
  }

  // Belum punya attempt susulan, cek riwayat terjadwal
  if (regulerAttempt?.status === 'SUBMITTED' && !params.susulanAllowRetake) {
    return {
      regulerAttempt,
      susulanAttempt: null,
      canJoinSusulan: false,
      isRetakeSusulan: false,
      blockedReason:
        'Sesi Susulan ini disetel "Hanya untuk Siswa yang Belum Ujian". Nilai Ujian Terjadwal Anda sudah tercatat.',
    };
  }

  return {
    regulerAttempt,
    susulanAttempt: null,
    canJoinSusulan: true,
    isRetakeSusulan: Boolean(regulerAttempt?.status === 'SUBMITTED'),
    blockedReason: null,
  };
}

export interface AttemptSessionMeta {
  sessionType: ExamSessionType;
  isSusulan: boolean;
  isRetakeSusulan: boolean;
  pairedRegulerScore: number | null;
  scoreDelta: number | null;
}

export function buildAttemptSessionMetaMap<T extends MinimalAttemptForSusulan>(
  attempts: T[]
): Map<string, AttemptSessionMeta> {
  const byStudentKey = new Map<string, T[]>();
  for (const att of attempts) {
    const key = (att.studentNis || att.studentName || att.id).trim().toLowerCase();
    const list = byStudentKey.get(key) || [];
    list.push(att);
    byStudentKey.set(key, list);
  }

  const metaMap = new Map<string, AttemptSessionMeta>();
  for (const list of byStudentKey.values()) {
    const reguler = list.find((a) => normalizeSessionType(a.sessionType) === 'REGULER') || null;
    for (const att of list) {
      const sessionType = normalizeSessionType(att.sessionType);
      const isSusulan = sessionType === 'SUSULAN';
      const isRetakeSusulan = Boolean(
        isSusulan && ((att.attemptRound ?? 1) >= 2 || (reguler && reguler.status === 'SUBMITTED'))
      );
      const pairedRegulerScore =
        isSusulan && reguler && reguler.status === 'SUBMITTED' ? reguler.score : null;
      const scoreDelta =
        pairedRegulerScore !== null
          ? Math.round((att.score - pairedRegulerScore) * 100) / 100
          : null;

      metaMap.set(att.id, {
        sessionType,
        isSusulan,
        isRetakeSusulan,
        pairedRegulerScore,
        scoreDelta,
      });
    }
  }

  return metaMap;
}

export function cleanTeacherIdentityName(name?: string | null): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/(,\s*(s\.pd|s\.kom|s\.sos|s\.ap|s\.th|s\.pd\.i|s\.sos\.i|s\.ag|m\.pd|m\.kom|m\.m|m\.si)\.?[a-z]*)/gi, '')
    .replace(/^(drs\.|dra\.|dr\.|h\.|hj\.)\s*/gi, '')
    .trim();
}

export function isSameTeacherIdentity(
  user: { id?: string | null; name?: string | null; username?: string | null },
  candidateName?: string | null,
  candidateId?: string | null
): boolean {
  if (candidateId && user.id && candidateId === user.id) return true;

  const cleanUser = (user.name || '').toLowerCase().trim();
  const baseUser = cleanTeacherIdentityName(user.name);
  const cleanCandidate = (candidateName || '').toLowerCase().trim();
  const baseCandidate = cleanTeacherIdentityName(candidateName);

  if (
    cleanUser &&
    cleanCandidate &&
    cleanUser !== 'guru pengawas' &&
    cleanUser !== 'guru mapel' &&
    (cleanCandidate === cleanUser ||
      cleanCandidate.includes(cleanUser) ||
      cleanUser.includes(cleanCandidate))
  ) {
    return true;
  }

  if (
    baseUser &&
    baseCandidate &&
    baseUser.length >= 3 &&
    baseCandidate.length >= 3 &&
    (baseCandidate === baseUser ||
      baseCandidate.includes(baseUser) ||
      baseUser.includes(baseCandidate))
  ) {
    return true;
  }

  const cleanUsername = (user.username || '').toLowerCase().trim();
  if (
    cleanUsername &&
    cleanUsername !== 'pengawas' &&
    cleanCandidate &&
    cleanCandidate.includes(cleanUsername)
  ) {
    return true;
  }

  return false;
}

export type ProctorRoomAccessRole = 'ADMIN' | 'ASSIGNED_PROCTOR' | 'SUSULAN_SUBJECT_TEACHER' | 'NONE';

export function evaluateProctorRoomAccess(params: {
  isSuperAdmin: boolean;
  isAssignedProctor: boolean;
  isSubjectTeacherOrAuthor: boolean;
  isSusulanSessionActive: boolean;
}): {
  allowed: boolean;
  role: ProctorRoomAccessRole;
  reason?: 'REGULAR_SCHEDULE_LOCKED' | 'UNAUTHORIZED';
} {
  if (params.isSuperAdmin) {
    return { allowed: true, role: 'ADMIN' };
  }
  if (params.isAssignedProctor) {
    return { allowed: true, role: 'ASSIGNED_PROCTOR' };
  }
  if (params.isSubjectTeacherOrAuthor) {
    if (params.isSusulanSessionActive) {
      return { allowed: true, role: 'SUSULAN_SUBJECT_TEACHER' };
    }
    return {
      allowed: false,
      role: 'NONE',
      reason: 'REGULAR_SCHEDULE_LOCKED',
    };
  }
  return {
    allowed: false,
    role: 'NONE',
    reason: 'UNAUTHORIZED',
  };
}

export interface ParsedSusulanGradeNote {
  isSusulan: boolean;
  isPureSusulan: boolean;
  regulerScore: number | null;
  susulanScore: number | null;
  finalScore: number | null;
  policy: SusulanGradePolicy;
  isImprovedBySusulan: boolean;
  badgeText: string;
  teacherNotice: string;
  studentNotice: string;
}

/**
 * Parse structured CBT dual-session audit text from `StudentGrade.notes`
 * to surface clear susulan & highest-score notifications for teachers, Leger, and students/parents.
 */
export function parseSusulanGradeNote(notes?: string | null): ParsedSusulanGradeNote | null {
  const raw = (notes || '').trim();
  if (!raw) return null;

  const dualMatch = raw.match(
    /Terjadwal:\s*(\d+)\s*\|\s*Susulan:\s*(\d+)\s*(?:→|->)\s*Final\s*\(([A-Z_]+)\):\s*(\d+)/i
  );
  if (dualMatch) {
    const regulerScore = Number(dualMatch[1]);
    const susulanScore = Number(dualMatch[2]);
    const policy = normalizeSusulanGradePolicy(dualMatch[3]);
    const finalScore = Number(dualMatch[4]);
    const isImprovedBySusulan = susulanScore > regulerScore;

    if (isImprovedBySusulan) {
      return {
        isSusulan: true,
        isPureSusulan: false,
        regulerScore,
        susulanScore,
        finalScore,
        policy,
        isImprovedBySusulan: true,
        badgeText: `Susulan ${regulerScore}→${susulanScore}`,
        teacherNotice: `Ujian Susulan • Nilai Tertinggi Baru (${regulerScore} → ${susulanScore}, Final ${policy}: ${finalScore})`,
        studentNotice: `Meraih Nilai Tertinggi Setelah Ujian Susulan: ${finalScore} (Awal: ${regulerScore} → Susulan: ${susulanScore})`,
      };
    }

    if (susulanScore === regulerScore) {
      return {
        isSusulan: true,
        isPureSusulan: false,
        regulerScore,
        susulanScore,
        finalScore,
        policy,
        isImprovedBySusulan: false,
        badgeText: `Susulan = ${finalScore}`,
        teacherNotice: `Ujian Susulan • Skor Sama (${regulerScore} → ${susulanScore}, Final: ${finalScore})`,
        studentNotice: `Mengikuti Ujian Susulan • Nilai Final (${policy}): ${finalScore}`,
      };
    }

    return {
      isSusulan: true,
      isPureSusulan: false,
      regulerScore,
      susulanScore,
      finalScore,
      policy,
      isImprovedBySusulan: false,
      badgeText: `Susulan ${susulanScore}/${regulerScore}`,
      teacherNotice:
        policy === 'MAX'
          ? `Ujian Susulan • Diambil Nilai Awal Tertinggi (${regulerScore} vs Susulan ${susulanScore})`
          : `Ujian Susulan • Awal ${regulerScore}, Susulan ${susulanScore} → Final (${policy}): ${finalScore}`,
      studentNotice:
        policy === 'MAX'
          ? `Mengikuti Ujian Susulan • Diambil Nilai Tertinggi: ${finalScore} (Awal: ${regulerScore}, Susulan: ${susulanScore})`
          : `Mengikuti Ujian Susulan • Nilai Final (${policy}): ${finalScore} (Awal: ${regulerScore}, Susulan: ${susulanScore})`,
    };
  }

  const pureMatch = raw.match(/Susulan Murni:\s*(\d+)/i);
  if (pureMatch) {
    const susulanScore = Number(pureMatch[1]);
    return {
      isSusulan: true,
      isPureSusulan: true,
      regulerScore: null,
      susulanScore,
      finalScore: susulanScore,
      policy: 'MAX',
      isImprovedBySusulan: false,
      badgeText: `Susulan Murni (${susulanScore})`,
      teacherNotice: `Ujian Susulan Murni • Skor Diperoleh: ${susulanScore}`,
      studentNotice: `Mengikuti Ujian Susulan Murni • Nilai Diperoleh: ${susulanScore}`,
    };
  }

  return null;
}
