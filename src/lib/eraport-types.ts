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

export interface PklItem {
  partnerName: string;
  location: string;
  durationMonths: string;
  notes: string;
}

export type P5DimensionLevel = 'BB' | 'MB' | 'BSH' | 'SB';

export interface P5ProjectItem {
  theme: string;
  title: string;
  dimension: string;
  predicate: P5DimensionLevel | string;
  description: string;
}

export const P5_DIMENSION_OPTIONS = [
  'Beriman, Bertakwa Kepada Tuhan YME, dan Berakhlak Mulia',
  'Berkebinekaan Global',
  'Bergotong Royong',
  'Mandiri',
  'Bernalar Kritis',
  'Kreatif',
] as const;

export const P5_LEVEL_OPTIONS: Array<{
  value: P5DimensionLevel;
  shortLabel: string;
  label: string;
}> = [
  { value: 'BB', shortLabel: 'BB', label: 'Belum Berkembang (BB)' },
  { value: 'MB', shortLabel: 'MB', label: 'Mulai Berkembang (MB)' },
  { value: 'BSH', shortLabel: 'BSH', label: 'Berkembang Sesuai Harapan (BSH)' },
  { value: 'SB', shortLabel: 'SB', label: 'Sangat Berkembang (SB)' },
];

export const DEFAULT_P5_TEMPLATES: P5ProjectItem[] = [
  {
    theme: 'Kebekerjaan',
    title: 'Membangun Budaya Kerja & Etika Profesional Industri',
    dimension: 'Mandiri & Bergotong Royong',
    predicate: 'BSH',
    description:
      'Peserta didik mampu merancang portofolio kesiapan kerja, menerapkan budaya kerja 5R, serta berkolaborasi efektif dalam simulasi tim industri.',
  },
  {
    theme: 'Gaya Hidup Berkelanjutan',
    title: 'Inovasi Produk & Lingkungan Sekolah Hijau',
    dimension: 'Kreatif & Bernalar Kritis',
    predicate: 'BSH',
    description:
      'Peserta didik menunjukkan inisiatif dalam mengidentifikasi persoalan lingkungan sekitar dan menghasilkan gagasan solusi berkelanjutan.',
  },
];

export interface EReportSettingsConfig {
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  reportCity: string;
  reportDate: string;
  reportMode?: 'kurmer' | 'hybrid';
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

export function parsePklItems(raw?: string | null): PklItem[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => ({
            partnerName: String(item?.partnerName || '').trim(),
            location: String(item?.location || '-').trim(),
            durationMonths: String(item?.durationMonths || '-').trim(),
            notes: String(item?.notes || '').trim(),
          }))
          .filter((i) => i.partnerName.length > 0);
      }
    } catch {}
  }
  return [
    {
      partnerName: trimmed,
      location: '-',
      durationMonths: '-',
      notes: 'Telah mengikuti kegiatan PKL sesuai catatan pembimbing.',
    },
  ];
}

export function serializePklItems(items?: PklItem[] | null): string {
  const clean = (items || []).filter((i) => i.partnerName && i.partnerName.trim() !== '');
  return clean.length > 0 ? JSON.stringify(clean) : '';
}

export function parseP5Projects(raw?: string | null): P5ProjectItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => ({
          theme: String(item?.theme || '').trim(),
          title: String(item?.title || '').trim(),
          dimension: String(item?.dimension || 'Mandiri').trim(),
          predicate: String(item?.predicate || 'BSH').trim(),
          description: String(item?.description || '').trim(),
        }))
        .filter((i) => i.title.length > 0 || i.theme.length > 0);
    }
  } catch {}
  return [];
}

export function formatP5LevelLabel(level?: string | null): string {
  const up = (level || '').trim().toUpperCase();
  if (up === 'BB') return 'Belum Berkembang (BB)';
  if (up === 'MB') return 'Mulai Berkembang (MB)';
  if (up === 'SB') return 'Sangat Berkembang (SB)';
  return 'Berkembang Sesuai Harapan (BSH)';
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
