/**
 * Shared Types & Helpers for E-Raport SMK Module
 */
import { normalizeReligion } from './cbt-religion';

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

export type PklExecutionStatus = 'SELESAI' | 'BERJALAN';

export interface PklItem {
  partnerName: string;
  location: string;
  division?: string;
  durationMonths: string;
  period?: string;
  supervisorName?: string;
  status?: PklExecutionStatus;
  scoreDiscipline?: number | null;
  scoreTechnical?: number | null;
  scoreReport?: number | null;
  finalScore?: number | null;
  predicate?: string;
  notes: string;
}

export interface StudentBiodata {
  nis: string;
  nisn: string;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  gender: 'Laki-laki' | 'Perempuan' | '';
  religion: string;
  familyStatus: string;
  childOrder: string;
  studentAddress: string;
  studentPhone: string;
  previousSchool: string;
  acceptedInClass: string;
  acceptedDate: string;
  fatherName: string;
  motherName: string;
  parentsAddress: string;
  parentsPhone: string;
  fatherOccupation: string;
  motherOccupation: string;
  guardianName: string;
  guardianAddress: string;
  guardianPhone: string;
  guardianOccupation: string;
  photoUrl: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface StudentBiodataCompletion {
  filled: number;
  total: number;
  percent: number;
  isSaved: boolean;
}

export const STUDENT_BIODATA_FAMILY_STATUS_OPTIONS = [
  'Anak Kandung',
  'Anak Tiri',
  'Anak Angkat',
] as const;

export type KokurikulerLevel = 'BERKEMBANG' | 'CAKAP' | 'MAHIR';
export type P5DimensionLevel = KokurikulerLevel | 'BB' | 'MB' | 'BSH' | 'SB';

export interface KokurikulerItem {
  activityType?: string;
  theme: string;
  title: string;
  dimension: string;
  predicate: P5DimensionLevel | string;
  description: string;
}

export type P5ProjectItem = KokurikulerItem;

export const KOKURIKULER_ACTIVITY_TYPES = [
  'Pembelajaran Kolaboratif Lintas Disiplin Ilmu',
  'Gerakan 7 Kebiasaan Anak Indonesia Hebat (7 KAIH)',
  'Penguatan Budaya Kerja & Kewirausahaan SMK',
  'Pembiasaan Karakter & Lingkungan Sekolah',
] as const;

export const KOKURIKULER_DIMENSION_OPTIONS = [
  'Keimanan dan Ketakwaan terhadap Tuhan YME',
  'Kewargaan',
  'Penalaran Kritis',
  'Kreativitas',
  'Kolaborasi',
  'Kemandirian',
  'Kesehatan',
  'Komunikasi',
] as const;

export const P5_DIMENSION_OPTIONS = KOKURIKULER_DIMENSION_OPTIONS;

export const KOKURIKULER_LEVEL_OPTIONS: Array<{
  value: KokurikulerLevel;
  shortLabel: string;
  label: string;
}> = [
  {
    value: 'BERKEMBANG',
    shortLabel: 'Berkembang',
    label: 'Berkembang (Dalam proses menuju standar kompetensi)',
  },
  {
    value: 'CAKAP',
    shortLabel: 'Cakap',
    label: 'Cakap (Memenuhi standar kompetensi lulusan)',
  },
  {
    value: 'MAHIR',
    shortLabel: 'Mahir',
    label: 'Mahir (Melampaui standar kompetensi lulusan)',
  },
];

export const P5_LEVEL_OPTIONS = KOKURIKULER_LEVEL_OPTIONS;

export const DEFAULT_KOKURIKULER_TEMPLATES: KokurikulerItem[] = [
  {
    activityType: 'Penguatan Budaya Kerja & Kewirausahaan SMK',
    theme: 'Budaya Kerja Industri 5R & Etika Profesi',
    title: 'Simulasi Tim Kerja & Portofolio Kesiapan Karier',
    dimension: 'Kolaborasi, Kemandirian, Komunikasi',
    predicate: 'CAKAP',
    description:
      'Menunjukkan capaian Cakap pada dimensi Kolaborasi, Kemandirian, dan Komunikasi melalui penerapan budaya kerja 5R, kedisiplinan penyelesaian tugas tim, serta penyampaian gagasan secara santun dan efektif.',
  },
  {
    activityType: 'Gerakan 7 Kebiasaan Anak Indonesia Hebat (7 KAIH)',
    theme: 'Generasi Sehat, Disiplin & Peduli Lingkungan',
    title: 'Pembiasaan Pola Hidup Sehat & Aksi Sekolah Hijau',
    dimension: 'Kesehatan, Penalaran Kritis, Kreativitas',
    predicate: 'CAKAP',
    description:
      'Menunjukkan perkembangan yang Cakap dalam membiasakan pola hidup sehat serta bernalar kritis dan kreatif dalam merancang solusi nyata kebersihan dan kepedulian lingkungan sekolah.',
  },
];

export const DEFAULT_P5_TEMPLATES = DEFAULT_KOKURIKULER_TEMPLATES;

export interface EReportSettingsConfig {
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  reportCity: string;
  reportDate: string;
  reportMode?: 'kurmer' | 'hybrid';
}

/**
 * Pengaturan peringkat (ranking) per kelas yang dikendalikan Wali Kelas.
 * limit = 0 berarti tampilkan peringkat untuk semua siswa yang sudah dinilai.
 */
export interface EReportRankingConfig {
  enabled: boolean;
  limit: number;
}

export const DEFAULT_ERAPORT_RANKING: EReportRankingConfig = {
  enabled: false,
  limit: 10,
};

export const RANKING_LIMIT_PRESETS = [3, 5, 10, 0] as const;

export type EReportPaperSize = 'A4' | 'F4';
export type EReportPrintMargin = 'standard' | 'compact' | 'binding';
export type EReportPrintDensity = 'normal' | 'compact' | 'ultra';

export interface EReportPrintConfig {
  paperSize: EReportPaperSize;
  marginPreset: EReportPrintMargin;
  density: EReportPrintDensity;
  showDigitalStampAndSign: boolean;
  showAverage: boolean;
}

export const DEFAULT_ERAPORT_PRINT_CONFIG: EReportPrintConfig = {
  paperSize: 'A4',
  marginPreset: 'standard',
  density: 'normal',
  showDigitalStampAndSign: true,
  showAverage: true,
};

export const EREPORT_PAPER_SPECS: Record<
  EReportPaperSize,
  {
    label: string;
    shortLabel: string;
    widthMm: number;
    heightMm: number;
    cssSize: string;
    dimensionsText: string;
  }
> = {
  A4: {
    label: 'A4 Standar',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    cssSize: '210mm 297mm portrait',
    dimensionsText: '210 × 297 mm',
  },
  F4: {
    label: 'F4 / Folio Indonesia',
    shortLabel: 'F4 / Folio',
    widthMm: 215,
    heightMm: 330,
    cssSize: '215mm 330mm portrait',
    dimensionsText: '215 × 330 mm',
  },
};

export const EREPORT_MARGIN_SPECS: Record<
  EReportPrintMargin,
  { label: string; detail: string; cssMargin: string; screenPadClass: string }
> = {
  standard: {
    label: 'Standar',
    detail: '10 / 12 mm',
    cssMargin: '10mm 12mm 10mm 12mm',
    screenPadClass: 'p-6 sm:p-8',
  },
  compact: {
    label: 'Rapat (Hemat)',
    detail: '7 / 9 mm',
    cssMargin: '7mm 9mm 7mm 9mm',
    screenPadClass: 'p-4 sm:p-6',
  },
  binding: {
    label: 'Jilid Raport',
    detail: '12 / 18 mm',
    cssMargin: '12mm 12mm 12mm 18mm',
    screenPadClass: 'p-6 sm:p-8 sm:pl-11',
  },
};

export const EREPORT_DENSITY_SPECS: Record<
  EReportPrintDensity,
  { label: string; shortLabel: string; percentText: string }
> = {
  normal: { label: 'Normal (100%)', shortLabel: 'Normal', percentText: '100%' },
  compact: { label: 'Padat (92%)', shortLabel: 'Padat', percentText: '92%' },
  ultra: { label: 'Ringkas (85%)', shortLabel: 'Ringkas', percentText: '85%' },
};

export function getPrintSettingKey(className: string): string {
  return `eraport_print::${(className || '').trim().toUpperCase()}`;
}

export function normalizePrintConfig(input: unknown): EReportPrintConfig {
  if (!input || typeof input !== 'object') return { ...DEFAULT_ERAPORT_PRINT_CONFIG };
  const raw = input as Partial<Record<keyof EReportPrintConfig, unknown>>;
  const paperSize: EReportPaperSize = raw.paperSize === 'F4' ? 'F4' : 'A4';
  const marginPreset: EReportPrintMargin =
    raw.marginPreset === 'compact' || raw.marginPreset === 'binding' ? raw.marginPreset : 'standard';
  const density: EReportPrintDensity =
    raw.density === 'compact' || raw.density === 'ultra' ? raw.density : 'normal';
  return {
    paperSize,
    marginPreset,
    density,
    showDigitalStampAndSign: raw.showDigitalStampAndSign !== false,
    showAverage: raw.showAverage !== false,
  };
}

export function buildEReportPageCss(config?: EReportPrintConfig | null): string {
  const cfg = normalizePrintConfig(config);
  const paper = EREPORT_PAPER_SPECS[cfg.paperSize];
  const margin = EREPORT_MARGIN_SPECS[cfg.marginPreset];
  return `@media print { @page { size: ${paper.cssSize}; margin: ${margin.cssMargin}; } }`;
}

export function getRankingSettingKey(className: string): string {
  return `eraport_ranking::${(className || '').trim().toUpperCase()}`;
}

export function normalizeRankingConfig(input: unknown): EReportRankingConfig {
  if (!input || typeof input !== 'object') return { ...DEFAULT_ERAPORT_RANKING };
  const raw = input as Partial<Record<keyof EReportRankingConfig, unknown>>;
  const limitNum = Math.floor(Number(raw.limit));
  return {
    enabled: raw.enabled === true,
    limit: Number.isFinite(limitNum) && limitNum >= 0 ? Math.min(limitNum, 999) : DEFAULT_ERAPORT_RANKING.limit,
  };
}

/** Apakah peringkat siswa ini boleh dicetak berdasarkan pengaturan Wali Kelas. Nilai seri di batas tetap ikut tampil. */
export function isRankVisible(rank: number, config?: EReportRankingConfig | null): boolean {
  if (!config?.enabled) return false;
  if (!rank || rank <= 0) return false;
  if (config.limit <= 0) return true;
  return rank <= config.limit;
}

export function formatRankingLimitLabel(limit: number): string {
  return limit <= 0 ? 'Semua Siswa' : `Top ${limit}`;
}

function computeStudentRankMetrics(row: EReportStudentRow) {
  const evaluated = (row.subjects || []).filter((s) => s.isEvaluated);
  const totalEvaluated = evaluated.length > 0 ? evaluated.length : row.totalEvaluated;
  const totalScore =
    evaluated.length > 0
      ? evaluated.reduce((sum, s) => sum + (Number(s.finalScore) || 0), 0)
      : (row.totalScore ?? row.averageScore * totalEvaluated);
  const exactAverage = totalEvaluated > 0 ? totalScore / totalEvaluated : 0;

  const vocationalEvaluated = evaluated.filter(
    (s) =>
      (s.category || '').startsWith('B.') ||
      classifyKurmerSubjectGroup(s.name, s.category).code === 'B'
  );
  const vocationalAverage =
    vocationalEvaluated.length > 0
      ? vocationalEvaluated.reduce((sum, s) => sum + (Number(s.finalScore) || 0), 0) /
        vocationalEvaluated.length
      : 0;

  const absentDays = Number(row.absentDays) || 0;
  const totalAbsenceDays =
    (Number(row.sickDays) || 0) + (Number(row.permitDays) || 0) + absentDays;

  return {
    hasGrades: totalEvaluated > 0,
    exactAverage,
    totalScore,
    passedCount: row.passedCount || 0,
    vocationalAverage,
    absentDays,
    totalAbsenceDays,
    name: (row.studentName || '').trim().toLowerCase(),
    key: (row.studentKey || '').trim().toLowerCase(),
  };
}

/**
 * Menghitung peringkat kelas secara berurutan (1, 2, 3, ...) tanpa nilai ranking kembar
 * menggunakan tie-breaker bertingkat: rata-rata presisi penuh -> total poin -> jumlah tuntas
 * -> rata-rata kejuruan -> alpha/kehadiran -> urutan abjad nama.
 */
export function assignUniqueClassRanks(studentRows: EReportStudentRow[]): void {
  const metricsByKey = new Map<string, ReturnType<typeof computeStudentRankMetrics>>();
  for (const row of studentRows) {
    metricsByKey.set(row.studentKey, computeStudentRankMetrics(row));
  }

  const evaluatedRows = studentRows.filter((r) => metricsByKey.get(r.studentKey)?.hasGrades);
  const sorted = [...evaluatedRows].sort((a, b) => {
    const ma = metricsByKey.get(a.studentKey)!;
    const mb = metricsByKey.get(b.studentKey)!;

    if (Math.abs(mb.exactAverage - ma.exactAverage) > 1e-6) {
      return mb.exactAverage - ma.exactAverage;
    }
    if (Math.abs(mb.totalScore - ma.totalScore) > 1e-6) {
      return mb.totalScore - ma.totalScore;
    }
    if (mb.passedCount !== ma.passedCount) {
      return mb.passedCount - ma.passedCount;
    }
    if (Math.abs(mb.vocationalAverage - ma.vocationalAverage) > 1e-6) {
      return mb.vocationalAverage - ma.vocationalAverage;
    }
    if (ma.absentDays !== mb.absentDays) {
      return ma.absentDays - mb.absentDays;
    }
    if (ma.totalAbsenceDays !== mb.totalAbsenceDays) {
      return ma.totalAbsenceDays - mb.totalAbsenceDays;
    }
    const nameCmp = ma.name.localeCompare(mb.name, 'id');
    if (nameCmp !== 0) return nameCmp;
    return ma.key.localeCompare(mb.key);
  });

  const rankMap = new Map<string, number>();
  sorted.forEach((row, idx) => {
    rankMap.set(row.studentKey, idx + 1);
  });

  for (const row of studentRows) {
    const m = metricsByKey.get(row.studentKey)!;
    row.totalScore = Math.round(m.totalScore * 10) / 10;
    row.exactAverage = m.exactAverage;
    row.rank = rankMap.get(row.studentKey) || 0;
  }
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
  reportMode: 'kurmer',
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
  studentSchoolNis: string;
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
  pklItems: PklItem[];
  p5Projects: P5ProjectItem[];
  biodata: StudentBiodata;
  ppdbPrefill?: Partial<StudentBiodata> | null;
  biodataCompletion: StudentBiodataCompletion;
  promotionStatus: string;
  isPublishedToStudent: boolean;
  publishedAt?: string | null;
  updatedBy?: string | null;
  subjects: EReportSubjectGradeItem[];
  averageScore: number;
  totalScore?: number;
  exactAverage?: number;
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
    return `Capaian pembelajaran mata pelajaran ${subjectName} sedang dalam proses asesmen semester berjalan.`;
  }

  let strengthPart = '';
  let improvementPart = '';
  if (finalScore >= 90) {
    strengthPart = `Menunjukkan penguasaan sangat baik dalam memahami konsep esensial, menganalisis, dan mempraktikkan materi ${subjectName}.`;
    improvementPart = `Perlu pengayaan tantangan lanjutan agar kreativitas dan kemandirian terus berkembang.`;
  } else if (finalScore >= 80) {
    strengthPart = `Menunjukkan penguasaan baik dalam memahami konsep dan menyelesaikan proyek serta evaluasi pembelajaran ${subjectName}.`;
    improvementPart = `Perlu peningkatan ketelitian pada pendalaman aplikasi materi kompleks.`;
  } else if (finalScore >= kkm) {
    strengthPart = `Menunjukkan penguasaan cukup baik dalam memahami kompetensi dasar pada mata pelajaran ${subjectName}.`;
    improvementPart = `Perlu bimbingan konsisten dalam latihan terapan untuk menguatkan pemahaman materi.`;
  } else {
    strengthPart = `Menunjukkan penguasaan awal pada sebagian materi dasar ${subjectName}.`;
    improvementPart = `Perlu bimbingan dan pendampingan intensif untuk menguatkan capaian kompetensi esensial.`;
  }

  const baseDesc = `${strengthPart} ${improvementPart}`;
  if (cleanNote && !isSystemSyncNote && cleanNote.length > 4) {
    return `${baseDesc} (${cleanNote})`;
  }
  return baseDesc;
}

export function classifyKurmerSubjectGroup(
  subjectName: string,
  rawCategory?: string | null
): {
  code: 'A' | 'B';
  label: string;
  sortOrder: number;
} {
  const upperName = (subjectName || '').toUpperCase().trim();
  const upperCat = (rawCategory || '').toUpperCase().trim();

  // A. Kelompok Mata Pelajaran Umum (urutan baku Kemendikbudristek 10..80)
  if (/AGAMA|\bPABP\b|\bPAI\b|KRISTEN|KATOLIK|HINDU|BUDDHA|KHONGHUCU/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 10 };
  }
  if (/PANCASILA|PPKN/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 20 };
  }
  if (/BAHASA INDONESIA|B\.\s*INDO/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 30 };
  }
  if (/PJOK|PENJAS/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 40 };
  }
  if (/SEJARAH/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 50 };
  }
  if (/SENI/.test(upperName)) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 60 };
  }
  if (/MULOK|MULOJ|\bBTA\b/.test(upperName) || upperCat.includes('LOKAL') || upperCat.includes('MULOK')) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 70 };
  }
  if (upperCat.includes('UMUM') || upperCat.includes('NASIONAL')) {
    return { code: 'A', label: 'A. Kelompok Mata Pelajaran Umum', sortOrder: 80 };
  }

  // B. Kelompok Mata Pelajaran Kejuruan (urutan baku SMK Kurmer 110..190)
  if (/MATPIL|PILIHAN/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 180 };
  }
  if (/MATEMATIKA|\bMTK\b/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 110 };
  }
  if (/BAHASA INGGRIS|B\.\s*ING/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 120 };
  }
  if (/INFORMATIKA/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 130 };
  }
  if (/\bIPAS\b/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 140 };
  }
  if (/DASAR PROGRAM|\bDPK\b/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 150 };
  }
  if (/KOMPETENSI KEAHLIAN|KONSENTRASI|\bKK\b/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 160 };
  }
  if (/\bKIK\b|\bPKK\b|KEWIRAUSAHAAN/.test(upperName)) {
    return { code: 'B', label: 'B. Kelompok Mata Pelajaran Kejuruan', sortOrder: 170 };
  }

  return {
    code: 'B',
    label: 'B. Kelompok Mata Pelajaran Kejuruan',
    sortOrder: 190,
  };
}

/**
 * Merapikan nama mata pelajaran internal admin (yang sering memuat embel kelas seperti "KELAS X TJKT")
 * agar tampil resmi & standar Kurikulum Merdeka di dokumen E-Raport.
 */
export function formatEReportSubjectDisplayName(rawName: string): string {
  const raw = (rawName || '').trim();
  if (!raw) return '-';
  const upper = raw.toUpperCase();

  // Normalisasi spesifik mapel umum & kejuruan SMK agar bersih di lembar rapor
  if (/KRISTEN/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return 'Pendidikan Agama Kristen dan Budi Pekerti';
  }
  if (/KATOLIK/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return 'Pendidikan Agama Katolik dan Budi Pekerti';
  }
  if (/HINDU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return 'Pendidikan Agama Hindu dan Budi Pekerti';
  }
  if (/BUDDHA|BUDHA/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return 'Pendidikan Agama Buddha dan Budi Pekerti';
  }
  if (/KHONGHUCU|KONGHUCU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return 'Pendidikan Agama Khonghucu dan Budi Pekerti';
  }
  if (/\bPABP\b|AGAMA ISLAM/.test(upper)) {
    return 'Pendidikan Agama Islam dan Budi Pekerti';
  }
  if (/MULOK|MULOJ|\bBTA\b/.test(upper)) {
    if (/KRISTEN/.test(upper)) return 'Muatan Lokal (BTA / Keagamaan Kristen)';
    return 'Muatan Lokal (BTA)';
  }
  if (/PANCASILA|PPKN/.test(upper)) return 'Pendidikan Pancasila';
  if (/BAHASA INDONESIA/.test(upper)) return 'Bahasa Indonesia';
  if (/\bPJOK\b/.test(upper)) return 'Pendidikan Jasmani, Olahraga, dan Kesehatan';
  if (/SEJARAH/.test(upper)) return 'Sejarah';
  if (/SENI BUDAYA/.test(upper)) return 'Seni Budaya';
  if (/MATPIL/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `Mata Pelajaran Pilihan (${jur})` : 'Mata Pelajaran Pilihan';
  }
  if (/MATEMATIKA/.test(upper)) return 'Matematika';
  if (/BAHASA INGGRIS/.test(upper)) return 'Bahasa Inggris';
  if (/INFORMATIKA/.test(upper)) return 'Informatika';
  if (/^\s*IPAS\s*$/.test(upper)) return 'Projek IPAS';
  if (/DASAR PROGRAM|\bDPK\b/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `Dasar-Dasar Program Keahlian (${jur})` : 'Dasar-Dasar Program Keahlian';
  }
  if (/KOMPETENSI KEAHLIAN|\bKK\b/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `Konsentrasi Keahlian (${jur})` : 'Konsentrasi Keahlian';
  }
  if (/^\s*KIK\s*$/.test(upper)) return 'Projek Kreatif dan Kewirausahaan (KIK)';

  // Fallback: hapus embel "KELAS X/XI/XII [JURUSAN]" di akhir
  return raw
    .replace(/\s+(KELAS\s+)?(X|XI|XII)(\s+(TJKT|DKV|MPLB|\d+))*\s*$/i, '')
    .trim();
}

function parseOptionalPklScore(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num * 10) / 10));
}

export function computePklPredicate(score?: number | null): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '';
  if (score >= 90) return 'Sangat Baik';
  if (score >= 80) return 'Baik';
  if (score >= 70) return 'Cukup';
  return 'Kurang';
}

export function computePklFinalScore(item: Partial<PklItem>): {
  finalScore: number | null;
  predicate: string;
} {
  const aspects = [
    parseOptionalPklScore(item.scoreDiscipline),
    parseOptionalPklScore(item.scoreTechnical),
    parseOptionalPklScore(item.scoreReport),
  ].filter((v): v is number => v !== null);

  const finalScore =
    aspects.length > 0
      ? Math.round(aspects.reduce((sum, n) => sum + n, 0) / aspects.length)
      : parseOptionalPklScore(item.finalScore);

  const predicate =
    finalScore !== null ? computePklPredicate(finalScore) : String(item.predicate || '').trim();

  return { finalScore, predicate };
}

export function normalizePklItem(raw: Partial<PklItem>): PklItem {
  const scoreDiscipline = parseOptionalPklScore(raw.scoreDiscipline);
  const scoreTechnical = parseOptionalPklScore(raw.scoreTechnical);
  const scoreReport = parseOptionalPklScore(raw.scoreReport);
  const { finalScore, predicate } = computePklFinalScore({
    scoreDiscipline,
    scoreTechnical,
    scoreReport,
    finalScore: raw.finalScore,
    predicate: raw.predicate,
  });

  return {
    partnerName: String(raw.partnerName || '').trim(),
    location: String(raw.location || '').trim(),
    division: String(raw.division || '').trim() || undefined,
    durationMonths: String(raw.durationMonths || '').trim(),
    period: String(raw.period || '').trim() || undefined,
    supervisorName: String(raw.supervisorName || '').trim() || undefined,
    status: raw.status === 'BERJALAN' ? 'BERJALAN' : 'SELESAI',
    scoreDiscipline,
    scoreTechnical,
    scoreReport,
    finalScore,
    predicate,
    notes: String(raw.notes || '').trim(),
  };
}

export function generatePklDescription(item: Partial<PklItem>): string {
  const partner = (item.partnerName || '').trim() || 'Mitra Industri';
  const division = (item.division || '').trim();
  const dur = (item.durationMonths || '').trim();
  const { finalScore, predicate } = computePklFinalScore(item);
  const pred = (predicate || 'Baik').toLowerCase();

  const unitPhrase = division ? ` pada bidang ${division}` : '';
  const durPhrase = dur ? ` selama ${dur}` : '';

  if (finalScore !== null && finalScore >= 90) {
    return `Menunjukkan etos kerja, disiplin, dan penguasaan kompetensi${unitPhrase} yang sangat baik saat melaksanakan Prakerin di ${partner}${durPhrase} (Nilai ${finalScore} / Sangat Baik).`;
  }
  if (finalScore !== null && finalScore >= 80) {
    return `Mampu beradaptasi dan menerapkan kompetensi kejuruan${unitPhrase} dengan baik selama melaksanakan Prakerin di ${partner}${durPhrase} (Nilai ${finalScore} / Baik).`;
  }
  if (finalScore !== null && finalScore >= 70) {
    return `Telah menyelesaikan program Prakerin di ${partner}${unitPhrase}${durPhrase} dengan capaian cukup, serta perlu meningkatkan inisiatif dan ketelitian kerja (Nilai ${finalScore} / Cukup).`;
  }
  if (finalScore !== null) {
    return `Telah mengikuti kegiatan Prakerin di ${partner}${unitPhrase}${durPhrase} dengan predikat ${pred} dan memerlukan pendampingan lanjutan pada kedisiplinan serta keterampilan teknis.`;
  }
  return `Telah melaksanakan Praktik Kerja Industri di ${partner}${unitPhrase}${durPhrase} sesuai ketentuan pembimbing industri dan sekolah.`;
}

export function getPrintablePklItems(
  items?: PklItem[] | null,
  legacyNotes?: string | null
): PklItem[] {
  const base =
    items && items.length > 0
      ? items
      : legacyNotes && legacyNotes.trim() !== ''
      ? parsePklItems(legacyNotes)
      : [];
  return base
    .map((item) => normalizePklItem(item))
    .filter((item) => item.partnerName.length > 0 && item.status !== 'BERJALAN');
}

export function computeStudentPklSummary(items?: PklItem[] | null, legacyNotes?: string | null): {
  totalEntries: number;
  printableCount: number;
  averageScore: number | null;
  predicate: string;
} {
  const printable = getPrintablePklItems(items, legacyNotes);
  const scored = printable
    .map((i) => computePklFinalScore(i).finalScore)
    .filter((v): v is number => v !== null);
  const averageScore =
    scored.length > 0
      ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10
      : null;
  return {
    totalEntries: items?.length || printable.length,
    printableCount: printable.length,
    averageScore,
    predicate: computePklPredicate(averageScore),
  };
}

export function parsePklItems(raw?: string | null): PklItem[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => normalizePklItem((item || {}) as Partial<PklItem>))
          .filter((i) => i.partnerName.length > 0);
      }
    } catch {}
  }
  return [
    normalizePklItem({
      partnerName: trimmed,
      location: '-',
      durationMonths: '-',
      status: 'SELESAI',
      notes: 'Telah mengikuti kegiatan PKL sesuai catatan pembimbing.',
    }),
  ];
}

export function serializePklItems(items?: PklItem[] | null): string {
  const clean = (items || [])
    .map((i) => normalizePklItem(i))
    .filter((i) => i.partnerName.length > 0);
  return clean.length > 0 ? JSON.stringify(clean) : '';
}

export function normalizeKokurikulerLevel(level?: string | null): KokurikulerLevel {
  const up = (level || '').trim().toUpperCase();
  if (up === 'MAHIR' || up === 'SB') return 'MAHIR';
  if (up === 'BERKEMBANG' || up === 'BB' || up === 'MB') return 'BERKEMBANG';
  return 'CAKAP';
}

function mapLegacyP5Dimension(rawDim?: string | null): string {
  const raw = (rawDim || '').trim();
  if (!raw) return 'Kolaborasi, Kemandirian';
  const legacyReplacements: Array<[RegExp, string]> = [
    [/Beriman,?\s*Bertakwa Kepada Tuhan YME,?\s*dan Berakhlak Mulia/gi, 'Keimanan dan Ketakwaan terhadap Tuhan YME'],
    [/Berkebinekaan Global/gi, 'Kewargaan'],
    [/Bergotong Royong/gi, 'Kolaborasi'],
    [/Bernalar Kritis/gi, 'Penalaran Kritis'],
    [/\bMandiri\b/gi, 'Kemandirian'],
    [/\bKreatif\b/gi, 'Kreativitas'],
  ];
  let mapped = raw;
  for (const [pattern, replacement] of legacyReplacements) {
    mapped = mapped.replace(pattern, replacement);
  }
  return mapped.replace(/\s*&\s*/g, ', ');
}

export function parseKokurikulerItems(raw?: string | null): KokurikulerItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => ({
          activityType: String(
            item?.activityType || 'Pembelajaran Kolaboratif Lintas Disiplin Ilmu'
          ).trim(),
          theme: String(item?.theme || '').trim(),
          title: String(item?.title || '').trim(),
          dimension: mapLegacyP5Dimension(String(item?.dimension || '')),
          predicate: normalizeKokurikulerLevel(String(item?.predicate || 'CAKAP')),
          description: String(item?.description || '').trim(),
        }))
        .filter((i) => i.title.length > 0 || i.theme.length > 0);
    }
  } catch {}
  return [];
}

export const parseP5Projects = parseKokurikulerItems;

export function formatKokurikulerLevelLabel(level?: string | null): string {
  const norm = normalizeKokurikulerLevel(level);
  if (norm === 'MAHIR') return 'Mahir';
  if (norm === 'BERKEMBANG') return 'Berkembang';
  return 'Cakap';
}

export const formatP5LevelLabel = formatKokurikulerLevelLabel;

export function generateKokurikulerDescription(
  item: Partial<KokurikulerItem>,
  studentName?: string
): string {
  const subjectCall = studentName && studentName.trim() ? `Ananda ${studentName.trim()}` : 'Peserta didik';
  const levelText = formatKokurikulerLevelLabel(item.predicate);
  const dimText = (item.dimension || '').trim() || 'Kolaborasi dan Kemandirian';
  const activityName = (item.title || item.theme || 'kegiatan kokurikuler').trim();

  if (levelText === 'Mahir') {
    return `${subjectCall} menunjukkan capaian Mahir (melampaui standar) pada dimensi ${dimText} melalui kegiatan "${activityName}". Aktif berinisiatif, konsisten memberi teladan positif, serta mampu memecahkan masalah dan bekerja sama dengan sangat baik.`;
  }
  if (levelText === 'Berkembang') {
    return `${subjectCall} berada pada tahap Berkembang dalam menguatkan dimensi ${dimText} pada kegiatan "${activityName}". Telah berpartisipasi aktif dan ke depan perlu terus didampingi agar semakin konsisten dan mandiri dalam pelaksanaan kegiatan.`;
  }
  return `${subjectCall} menunjukkan capaian Cakap pada dimensi ${dimText} melalui kegiatan "${activityName}". Mampu mengikuti seluruh rangkaian kegiatan dengan tanggung jawab, bekerja sama secara efektif, dan mencapai standar kompetensi lulusan dengan baik.`;
}

export function detectSubjectReligionTag(subjectName: string, subjectCode?: string): string {
  const text = `${subjectName || ''} ${subjectCode || ''}`.toUpperCase();
  if (/\b(KRISTEN|PROTESTAN|PAK|BTAK)\b/.test(text)) return 'KRISTEN';
  if (/\b(KATOLIK|KATHOLIK)\b/.test(text)) return 'KATOLIK';
  if (/\b(HINDU|PAH)\b/.test(text)) return 'HINDU';
  if (/\b(BUDDHA|BUDHA|PAB)\b/.test(text)) return 'BUDDHA';
  if (/\b(KHONGHUCU|KONGHUCU)\b/.test(text)) return 'KHONGHUCU';
  if (/\b(ISLAM|PAI|PABP|BTA|BTAQ)\b/.test(text) || /AL-?QUR/.test(text)) return 'ISLAM';
  return 'ALL';
}

/**
 * Memastikan mapel agama/mulok keagamaan (PAI, PABP, BTA, PAK, BTAK, dll.)
 * hanya tampil & dihitung jika agama siswa cocok dengan agama mapelnya.
 * Jika agama siswa kosong atau tidak ada mapel agamanya, mapel agama lain TIDAK dimunculkan/diisi otomatis.
 */
export function isSubjectMatchingStudentReligion(
  subject: { name: string; code?: string | null },
  studentReligion?: string | null
): boolean {
  const subjectTag = detectSubjectReligionTag(subject.name, subject.code || undefined);
  if (subjectTag === 'ALL') return true;

  const rel = normalizeReligion(studentReligion);
  if (rel === 'ALL') return false;

  return subjectTag === rel;
}

export function resolveJurusanNameForClass(
  className: string,
  jurusans: { code?: string | null; name: string; fullName?: string | null }[]
): string {
  const upperClass = (className || '').toUpperCase();
  const matched = jurusans.find((j) => {
    const codeUpper = (j.code || '').trim().toUpperCase();
    const nameUpper = (j.name || '').trim().toUpperCase();
    return (
      (codeUpper && upperClass.includes(codeUpper)) ||
      (nameUpper && upperClass.includes(nameUpper))
    );
  });
  if (matched) {
    if (matched.fullName) {
      return `${matched.fullName} (${matched.code || matched.name})`;
    }
    if (matched.code && matched.name.toUpperCase() !== matched.code.toUpperCase()) {
      return `${matched.name} (${matched.code})`;
    }
    return matched.name;
  }
  if (upperClass.includes('TJKT')) return 'Teknik Jaringan Komputer & Telekomunikasi (TJKT)';
  if (upperClass.includes('DKV')) return 'Desain Komunikasi Visual (DKV)';
  if (upperClass.includes('MPLB')) return 'Manajemen Perkantoran & Layanan Bisnis (MPLB)';
  return 'Program Keahlian Terpadu';
}

export function normalizeStudentGender(raw?: string | null): 'Laki-laki' | 'Perempuan' | '' {
  const val = (raw || '').trim().toUpperCase();
  if (!val) return '';
  if (val === 'L' || val.includes('LAKI') || val === 'PRIA' || val === 'MALE') return 'Laki-laki';
  if (val === 'P' || val.includes('PEREMPUAN') || val === 'WANITA' || val === 'FEMALE') return 'Perempuan';
  return '';
}

export function parsePpdbBirthInfo(birthInfo?: string | null): {
  birthPlace: string;
  birthDate: string;
} {
  const raw = (birthInfo || '').trim();
  if (!raw) return { birthPlace: '', birthDate: '' };
  const commaIdx = raw.indexOf(',');
  if (commaIdx > 0) {
    return {
      birthPlace: raw.slice(0, commaIdx).trim(),
      birthDate: raw.slice(commaIdx + 1).trim(),
    };
  }
  return { birthPlace: '', birthDate: raw };
}

export function formatBiodataReligion(raw?: string | null): string {
  const up = (raw || '').trim().toUpperCase();
  if (!up) return 'Islam';
  if (up === 'ISLAM') return 'Islam';
  if (up === 'KRISTEN' || up === 'PROTESTAN') return 'Kristen';
  if (up === 'KATOLIK') return 'Katolik';
  if (up === 'HINDU') return 'Hindu';
  if (up === 'BUDDHA' || up === 'BUDHA') return 'Buddha';
  if (up === 'KHONGHUCU' || up === 'KONGHUCU') return 'Khonghucu';
  return (raw || '').trim();
}

export function normalizeExternalPhotoUrl(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean || clean.toLowerCase().startsWith('data:')) {
    return '';
  }

  // Konversi link share Google Drive agar lebih kompatibel untuk preview & cetak
  const gdriveFileMatch = clean.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (gdriveFileMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${gdriveFileMatch[1]}&sz=w400`;
  }
  const gdriveIdMatch = clean.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (gdriveIdMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${gdriveIdMatch[1]}&sz=w400`;
  }

  if (/^https?:\/\//i.test(clean)) {
    return clean.slice(0, 500);
  }
  return '';
}

export function createEmptyStudentBiodata(defaults?: Partial<StudentBiodata>): StudentBiodata {
  return {
    nis: (defaults?.nis || '').trim(),
    nisn: (defaults?.nisn || '').trim(),
    fullName: (defaults?.fullName || '').trim(),
    birthPlace: (defaults?.birthPlace || '').trim(),
    birthDate: (defaults?.birthDate || '').trim(),
    gender: normalizeStudentGender(defaults?.gender),
    religion: formatBiodataReligion(defaults?.religion),
    familyStatus: (defaults?.familyStatus || 'Anak Kandung').trim(),
    childOrder: (defaults?.childOrder || '').trim(),
    studentAddress: (defaults?.studentAddress || '').trim(),
    studentPhone: (defaults?.studentPhone || '').trim(),
    previousSchool: (defaults?.previousSchool || '').trim(),
    acceptedInClass: (defaults?.acceptedInClass || '').trim(),
    acceptedDate: (defaults?.acceptedDate || '').trim(),
    fatherName: (defaults?.fatherName || '').trim(),
    motherName: (defaults?.motherName || '').trim(),
    parentsAddress: (defaults?.parentsAddress || '').trim(),
    parentsPhone: (defaults?.parentsPhone || '').trim(),
    fatherOccupation: (defaults?.fatherOccupation || '').trim(),
    motherOccupation: (defaults?.motherOccupation || '').trim(),
    guardianName: (defaults?.guardianName || '').trim(),
    guardianAddress: (defaults?.guardianAddress || '').trim(),
    guardianPhone: (defaults?.guardianPhone || '').trim(),
    guardianOccupation: (defaults?.guardianOccupation || '').trim(),
    photoUrl: normalizeExternalPhotoUrl(defaults?.photoUrl),
    updatedBy: defaults?.updatedBy ?? null,
    updatedAt: defaults?.updatedAt ?? null,
  };
}

export function parseStudentBiodata(
  raw?: string | null,
  defaults?: Partial<StudentBiodata>
): StudentBiodata {
  if (!raw || !raw.trim()) {
    return createEmptyStudentBiodata(defaults);
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StudentBiodata>;
    return createEmptyStudentBiodata({
      ...defaults,
      ...parsed,
      nis: parsed.nis ?? defaults?.nis ?? '',
      nisn: parsed.nisn || defaults?.nisn || '',
      fullName: parsed.fullName || defaults?.fullName || '',
      religion: parsed.religion || defaults?.religion || 'Islam',
      familyStatus: parsed.familyStatus || defaults?.familyStatus || 'Anak Kandung',
    });
  } catch {
    return createEmptyStudentBiodata(defaults);
  }
}

export function computeBiodataCompletion(
  b: StudentBiodata,
  isSaved: boolean
): StudentBiodataCompletion {
  const requiredFields: string[] = [
    b.fullName,
    b.nis,
    b.nisn,
    b.birthPlace,
    b.birthDate,
    b.gender,
    b.religion,
    b.familyStatus,
    b.childOrder,
    b.studentAddress,
    b.studentPhone,
    b.previousSchool,
    b.acceptedInClass,
    b.acceptedDate,
    b.fatherName,
    b.motherName,
    b.parentsAddress,
    b.parentsPhone,
    b.fatherOccupation,
    b.motherOccupation,
  ];
  const filled = requiredFields.filter((v) => String(v || '').trim() !== '').length;
  const total = requiredFields.length;
  const percent = Math.round((filled / total) * 100);
  return { filled, total, percent, isSaved };
}

export function formatStudentNisNisnLine(nis?: string | null, nisn?: string | null): string {
  const cleanNis = (nis || '').trim();
  const cleanNisn = (nisn || '').trim();
  if (!cleanNis && !cleanNisn) return '-';
  return `${cleanNis || '-'} / ${cleanNisn || '-'}`;
}

/**
 * Memformat label jabatan Wali Kelas pada tanda tangan E-Raport
 * dengan menghilangkan akhiran angka " 1" tanpa mengubah data kelas di database.
 * Contoh: "X MPLB 1" -> "Wali Kelas X MPLB".
 */
export function formatWaliKelasSignatureLabel(className?: string | null): string {
  const normalized = String(className || '')
    .trim()
    .replace(/\s+1$/, '')
    .trim();
  return normalized ? `Wali Kelas ${normalized}` : 'Wali Kelas';
}

export interface BiodataCsvRowParsed {
  rowNumber: number;
  studentName: string;
  nisn: string;
  biodata: Partial<StudentBiodata>;
}

function splitDelimitedRow(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseBiodataCsvContent(content: string): BiodataCsvRowParsed[] {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
    ? '\t'
    : semiCount >= commaCount && semiCount > 0
    ? ';'
    : ',';

  const headers = splitDelimitedRow(headerLine, delimiter).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, '')
  );

  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.findIndex((h) => h === alias || h.includes(alias));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colIdx = {
    fullName: findCol(['namalengkap', 'namasiswa', 'nama']),
    nis: findCol(['nis', 'nomorinduk']),
    nisn: findCol(['nisn']),
    birthPlace: findCol(['tempatlahir']),
    birthDate: findCol(['tanggallahir', 'tgllahir']),
    gender: findCol(['jeniskelamin', 'jk', 'kelamin']),
    religion: findCol(['agama']),
    familyStatus: findCol(['statusdalamkeluarga', 'statuskeluarga']),
    childOrder: findCol(['anakke']),
    studentAddress: findCol(['alamatsiswa', 'alamatpesertadidik']),
    studentPhone: findCol(['teleponsiswa', 'hpsiswa', 'notelpsiswa']),
    previousSchool: findCol(['sekolahasal', 'asalsekolah', 'smp']),
    acceptedInClass: findCol(['diterimadikelas', 'kelasditerima']),
    acceptedDate: findCol(['tanggalditerima', 'tglditerima']),
    fatherName: findCol(['namaayah', 'ayah']),
    motherName: findCol(['namaibu', 'ibu']),
    parentsAddress: findCol(['alamatorangtua', 'alamatortu']),
    parentsPhone: findCol(['teleponorangtua', 'hporangtua', 'hportu']),
    fatherOccupation: findCol(['pekerjaanayah']),
    motherOccupation: findCol(['pekerjaanibu']),
    guardianName: findCol(['namawali', 'wali']),
    guardianAddress: findCol(['alamatwali']),
    guardianPhone: findCol(['teleponwali', 'hpwali']),
    guardianOccupation: findCol(['pekerjaanwali']),
  };

  // Pastikan "nis" tidak salah mencocokkan "nisn"
  const exactNisIdx = headers.findIndex((h) => h === 'nis' || h === 'nomorinduk' || h === 'noinduk');
  if (exactNisIdx !== -1) {
    colIdx.nis = exactNisIdx;
  } else if (colIdx.nis === colIdx.nisn) {
    colIdx.nis = -1;
  }

  const rows: BiodataCsvRowParsed[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitDelimitedRow(lines[i], delimiter);
    const get = (idx: number) => (idx >= 0 && idx < cells.length ? cells[idx].trim() : '');
    const studentName = get(colIdx.fullName);
    const nisn = get(colIdx.nisn);
    if (!studentName && !nisn) continue;

    rows.push({
      rowNumber: i + 1,
      studentName,
      nisn,
      biodata: {
        ...(studentName ? { fullName: studentName } : {}),
        ...(get(colIdx.nis) ? { nis: get(colIdx.nis) } : {}),
        ...(nisn ? { nisn } : {}),
        ...(get(colIdx.birthPlace) ? { birthPlace: get(colIdx.birthPlace) } : {}),
        ...(get(colIdx.birthDate) ? { birthDate: get(colIdx.birthDate) } : {}),
        ...(get(colIdx.gender) ? { gender: normalizeStudentGender(get(colIdx.gender)) } : {}),
        ...(get(colIdx.religion) ? { religion: formatBiodataReligion(get(colIdx.religion)) } : {}),
        ...(get(colIdx.familyStatus) ? { familyStatus: get(colIdx.familyStatus) } : {}),
        ...(get(colIdx.childOrder) ? { childOrder: get(colIdx.childOrder) } : {}),
        ...(get(colIdx.studentAddress) ? { studentAddress: get(colIdx.studentAddress) } : {}),
        ...(get(colIdx.studentPhone) ? { studentPhone: get(colIdx.studentPhone) } : {}),
        ...(get(colIdx.previousSchool) ? { previousSchool: get(colIdx.previousSchool) } : {}),
        ...(get(colIdx.acceptedInClass) ? { acceptedInClass: get(colIdx.acceptedInClass) } : {}),
        ...(get(colIdx.acceptedDate) ? { acceptedDate: get(colIdx.acceptedDate) } : {}),
        ...(get(colIdx.fatherName) ? { fatherName: get(colIdx.fatherName) } : {}),
        ...(get(colIdx.motherName) ? { motherName: get(colIdx.motherName) } : {}),
        ...(get(colIdx.parentsAddress) ? { parentsAddress: get(colIdx.parentsAddress) } : {}),
        ...(get(colIdx.parentsPhone) ? { parentsPhone: get(colIdx.parentsPhone) } : {}),
        ...(get(colIdx.fatherOccupation) ? { fatherOccupation: get(colIdx.fatherOccupation) } : {}),
        ...(get(colIdx.motherOccupation) ? { motherOccupation: get(colIdx.motherOccupation) } : {}),
        ...(get(colIdx.guardianName) ? { guardianName: get(colIdx.guardianName) } : {}),
        ...(get(colIdx.guardianAddress) ? { guardianAddress: get(colIdx.guardianAddress) } : {}),
        ...(get(colIdx.guardianPhone) ? { guardianPhone: get(colIdx.guardianPhone) } : {}),
        ...(get(colIdx.guardianOccupation) ? { guardianOccupation: get(colIdx.guardianOccupation) } : {}),
      },
    });
  }
  return rows;
}

export function buildBiodataCsvTemplate(students: EReportStudentRow[]): string {
  const headers = [
    'Nama Lengkap',
    'NIS',
    'NISN',
    'Tempat Lahir',
    'Tanggal Lahir',
    'Jenis Kelamin',
    'Agama',
    'Status Dalam Keluarga',
    'Anak Ke',
    'Alamat Siswa',
    'Telepon Siswa',
    'Sekolah Asal',
    'Diterima Di Kelas',
    'Tanggal Diterima',
    'Nama Ayah',
    'Pekerjaan Ayah',
    'Nama Ibu',
    'Pekerjaan Ibu',
    'Alamat Orang Tua',
    'HP Orang Tua',
    'Nama Wali',
    'Pekerjaan Wali',
    'Alamat Wali',
    'HP Wali',
  ];
  const esc = (v?: string | null) => {
    const s = String(v ?? '').replace(/\r?\n/g, ' ');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [headers.join(';')];
  for (const st of students) {
    const b = st.biodata;
    lines.push(
      [
        b.fullName || st.studentName,
        b.nis || st.studentSchoolNis,
        b.nisn || st.studentNis,
        b.birthPlace,
        b.birthDate,
        b.gender,
        b.religion,
        b.familyStatus,
        b.childOrder,
        b.studentAddress,
        b.studentPhone,
        b.previousSchool,
        b.acceptedInClass,
        b.acceptedDate,
        b.fatherName,
        b.fatherOccupation,
        b.motherName,
        b.motherOccupation,
        b.parentsAddress,
        b.parentsPhone,
        b.guardianName,
        b.guardianOccupation,
        b.guardianAddress,
        b.guardianPhone,
      ]
        .map(esc)
        .join(';')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
