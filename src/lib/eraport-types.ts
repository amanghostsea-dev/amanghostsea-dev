/**
 * Shared Types & Helpers for E-Raport SMK Module
 */

export interface ExtracurricularItem {
  name: string;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang' | string;
  notes: string;
}

export interface AchievementItem {
  title: string;
  level: string;
  notes: string;
}

export interface EReportSettingsConfig {
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  reportCity: string;
  reportDate: string;
}

export const DEFAULT_ERAPORT_SETTINGS: EReportSettingsConfig = {
  academicYear: '2026/2027',
  semester: 'Ganjil',
  reportCity: 'Kota Bekasi',
  reportDate: new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }),
};

export interface EReportSubjectGradeItem {
  subjectId: string;
  gradeId?: string;
  code: string;
  name: string;
  category: string;
  teacherName: string;
  kkm: number;
  credits: number;
  assignment: number;
  midExam: number;
  finalExam: number;
  finalScore: number;
  predicate: string;
  isEvaluated: boolean;
  isPassed: boolean;
  description: string;
  notes: string;
}

export interface EReportStudentRow {
  studentKey: string;
  studentId?: string | null;
  studentName: string;
  studentNis: string;
  studentClass: string;
  studentReligion: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  phase: string;
  sickDays: number;
  permitDays: number;
  absentDays: number;
  attitudeSpiritual: string;
  attitudeSocial: string;
  homeroomNotes: string;
  extracurriculars: ExtracurricularItem[];
  achievements: AchievementItem[];
  pklNotes: string;
  promotionStatus: string;
  isPublishedToStudent: boolean;
  publishedAt?: string | null;
  updatedBy?: string | null;
  subjects: EReportSubjectGradeItem[];
  averageScore: number;
  totalEvaluated: number;
  passedCount: number;
  rank: number;
}

export interface EReportSignatoryInfo {
  waliKelasId?: string | null;
  waliKelasName: string;
  waliKelasNip?: string | null;
  headmasterName: string;
  headmasterNip?: string | null;
}

export const PROMOTION_STATUS_OPTIONS = [
  { value: 'NAIK_KELAS', label: 'Naik ke Kelas Berikutnya' },
  { value: 'LANJUT_SEMESTER', label: 'Melanjutkan ke Semester Genap' },
  { value: 'TINGGAL_KELAS', label: 'Mengulang / Tinggal Kelas' },
  { value: 'LULUS', label: 'Lulus Satuan Pendidikan (XII)' },
  { value: 'TIDAK_LULUS', label: 'Belum Lulus' },
] as const;

export const HOMEROOM_NOTE_TEMPLATES = [
  'Pertahankan semangat belajar dan kedisiplinan Anda. Tingkatkan terus prestasi akademik dan keaktifan di kelas.',
  'Menunjukkan perkembangan belajar yang sangat baik semester ini. Terus jaga konsistensi dan sikap saling menghormati.',
  'Tingkatkan fokus belajar dan manajemen waktu terutama pada mata pelajaran kejuruan. Wali kelas yakin Anda bisa lebih baik lagi.',
  'Kehadiran dan keaktifan sudah baik, namun perlu meningkatkan ketuntasan tugas dan persiapan sebelum evaluasi akhir.',
];

export function inferFaseFromClass(className: string): 'E' | 'F' {
  const c = (className || '').trim().toUpperCase();
  if (/^(X|10)\b/.test(c) && !/^(XI|XII|11|12)\b/.test(c)) return 'E';
  return 'F';
}

export function inferLevelFromClass(className: string): 'X' | 'XI' | 'XII' {
  const c = (className || '').trim().toUpperCase();
  if (/^(XII|12)\b/.test(c)) return 'XII';
  if (/^(XI|11)\b/.test(c)) return 'XI';
  return 'X';
}

export function getDefaultPromotionStatus(className: string, semester: string): string {
  if (semester === 'Ganjil') return 'LANJUT_SEMESTER';
  const lvl = inferLevelFromClass(className);
  return lvl === 'XII' ? 'LULUS' : 'NAIK_KELAS';
}

export function formatPromotionStatusLabel(status: string, className?: string): string {
  const lvl = inferLevelFromClass(className || '');
  switch (status) {
    case 'NAIK_KELAS':
      return lvl === 'X'
        ? 'Naik ke Tingkat XI (Sebelas)'
        : lvl === 'XI'
        ? 'Naik ke Tingkat XII (Dua Belas)'
        : 'Naik ke Kelas Berikutnya';
    case 'LANJUT_SEMESTER':
      return 'Melanjutkan ke Semester Genap';
    case 'TINGGAL_KELAS':
      return 'Belum Memenuhi Syarat Kenaikan Kelas';
    case 'LULUS':
      return 'LULUS dari Satuan Pendidikan SMK';
    case 'TIDAK_LULUS':
      return 'Belum Lulus Satuan Pendidikan';
    default:
      return status || 'Melanjutkan Pembelajaran';
  }
}

export function parseExtracurriculars(raw?: string | null): ExtracurricularItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => ({
          name: String(item?.name || '').trim(),
          predicate: String(item?.predicate || 'Baik').trim(),
          notes: String(item?.notes || '').trim(),
        }))
        .filter((i) => i.name.length > 0);
    }
  } catch {}
  return [];
}

export function parseAchievements(raw?: string | null): AchievementItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => ({
          title: String(item?.title || '').trim(),
          level: String(item?.level || 'Sekolah').trim(),
          notes: String(item?.notes || '').trim(),
        }))
        .filter((i) => i.title.length > 0);
    }
  } catch {}
  return [];
}

export function generateCompetencyDescription(
  subjectName: string,
  finalScore: number,
  kkm: number,
  isEvaluated: boolean,
  customNotes?: string | null
): string {
  const cleanNote = (customNotes || '').trim();
  const isSystemSyncNote = cleanNote.startsWith('Sinkronisasi Otomatis CBT:');

  if (!isEvaluated) {
    return `Proses penilaian untuk mata pelajaran ${subjectName} sedang berlangsung.`;
  }

  let baseDesc = '';
  if (finalScore >= 90) {
    baseDesc = `Menunjukkan penguasaan kompetensi yang sangat baik dan konsisten dalam memahami konsep serta mempraktikkan materi ${subjectName}.`;
  } else if (finalScore >= 80) {
    baseDesc = `Menunjukkan penguasaan yang baik dalam memahami materi esensial dan menyelesaikan proyek/evaluasi pada mata pelajaran ${subjectName}.`;
  } else if (finalScore >= kkm) {
    baseDesc = `Mampu mencapai ketuntasan belajar minimum (KKM ${kkm}) pada mata pelajaran ${subjectName}, pertahankan ketekunan dalam latihan terapan.`;
  } else {
    baseDesc = `Perlu bimbingan dan pendampingan lebih lanjut untuk mencapai ketuntasan minimum (KKM ${kkm}) pada kompetensi dasar ${subjectName}.`;
  }

  if (cleanNote && !isSystemSyncNote && cleanNote.length > 4) {
    return `${baseDesc} (${cleanNote})`;
  }
  return baseDesc;
}

export function detectSubjectReligionTag(subjectName: string, subjectCode?: string): string {
  const text = `${subjectName || ''} ${subjectCode || ''}`.toUpperCase();
  if (/\b(KRISTEN|PROTESTAN|PAK)\b/.test(text)) return 'KRISTEN';
  if (/\bKATOLIK\b/.test(text)) return 'KATOLIK';
  if (/\bHINDU\b/.test(text)) return 'HINDU';
  if (/\b(BUDDHA|BUDHA)\b/.test(text)) return 'BUDDHA';
  if (/\b(KHONGHUCU|KONGHUCU)\b/.test(text)) return 'KHONGHUCU';
  if (/\b(ISLAM|PAI)\b/.test(text)) return 'ISLAM';
  return 'ALL';
}

export function resolveJurusanNameForClass(
  className: string,
  jurusans: { name: string; fullName?: string | null }[]
): string {
  const upperClass = (className || '').toUpperCase();
  const matched = jurusans.find((j) => {
    const jUpper = (j.name || '').trim().toUpperCase();
    return jUpper && upperClass.includes(jUpper);
  });
  if (matched) {
    return matched.fullName ? `${matched.fullName} (${matched.name})` : matched.name;
  }
  return 'Semua Program Keahlian';
}
