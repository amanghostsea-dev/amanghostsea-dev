/**
 * Hybrid Capaian Kompetensi Engine (Kurikulum Merdeka)
 * Mendukung Mode Otomatis Cerdas (berbasis Tujuan Pembelajaran / TP Mapel + Nilai)
 * dan Mode Manual Custom oleh Guru Mapel per siswa.
 */

import { generateCompetencyDescription, formatEReportSubjectDisplayName } from './eraport-types';

export interface StudentCompetencyOverride {
  mode: 'auto' | 'manual';
  manualText: string;
}

export interface SubjectCompetencyConfig {
  tpList: string[];
  overrides: Record<string, StudentCompetencyOverride>;
}

export const EMPTY_COMPETENCY_CONFIG: SubjectCompetencyConfig = {
  tpList: [],
  overrides: {},
};

export function getCompetencySettingKey(subjectId: string): string {
  return `subject_competency_${subjectId}`;
}

export function buildCanonicalStudentKeys(studentId?: string | null, studentName?: string | null): string[] {
  const keys: string[] = [];
  if (studentId && studentId.trim()) keys.push(`id:${studentId.trim()}`);
  if (studentName && studentName.trim()) keys.push(`name:${studentName.trim().toLowerCase()}`);
  return keys;
}

export function getPrimaryStudentCompetencyKey(studentId?: string | null, studentName?: string | null): string {
  if (studentId && studentId.trim()) return `id:${studentId.trim()}`;
  return `name:${(studentName || '').trim().toLowerCase()}`;
}

export function resolveStudentCompetencyOverride(
  config: SubjectCompetencyConfig | null | undefined,
  studentId?: string | null,
  studentName?: string | null
): StudentCompetencyOverride | null {
  if (!config?.overrides) return null;
  const keys = buildCanonicalStudentKeys(studentId, studentName);
  for (const k of keys) {
    if (config.overrides[k]) return config.overrides[k];
  }
  return null;
}

export function parseCompetencyConfig(rawJson?: string | null): SubjectCompetencyConfig {
  if (!rawJson || !rawJson.trim()) {
    return { tpList: [], overrides: {} };
  }
  try {
    const parsed = JSON.parse(rawJson);
    const tpList = Array.isArray(parsed?.tpList)
      ? parsed.tpList.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    const overrides: Record<string, StudentCompetencyOverride> = {};
    if (parsed?.overrides && typeof parsed.overrides === 'object') {
      for (const [k, val] of Object.entries(parsed.overrides)) {
        const v = val as any;
        overrides[k] = {
          mode: v?.mode === 'manual' ? 'manual' : 'auto',
          manualText: String(v?.manualText || '').trim(),
        };
      }
    }
    return { tpList, overrides };
  } catch {
    return { tpList: [], overrides: {} };
  }
}

function cleanTpPhrase(tp: string): string {
  const trimmed = tp.trim().replace(/[.!?]+$/g, '').trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function buildHybridCompetencyDescription(params: {
  subjectName: string;
  finalScore: number;
  kkm: number;
  isEvaluated: boolean;
  tpList?: string[] | null;
  override?: StudentCompetencyOverride | null;
  customNotes?: string | null;
}): {
  text: string;
  source: 'manual' | 'tp-auto' | 'default-auto';
} {
  const displayName = formatEReportSubjectDisplayName(params.subjectName);

  // 1. Jika guru memilih Mode Manual dan teks terisi -> gunakan 100% teks guru
  if (params.override?.mode === 'manual' && params.override.manualText.trim().length > 0) {
    return {
      text: params.override.manualText.trim(),
      source: 'manual',
    };
  }

  // 2. Belum ada nilai sama sekali
  if (!params.isEvaluated) {
    return {
      text: `Capaian pembelajaran mata pelajaran ${displayName} sedang dalam proses asesmen semester berjalan.`,
      source: 'default-auto',
    };
  }

  // 3. Mode Otomatis Berbasis Bank TP Mapel jika TP sudah diisi guru
  const cleanTps = (params.tpList || []).map(cleanTpPhrase).filter(Boolean);
  if (cleanTps.length > 0) {
    const tp1 = cleanTps[0];
    const tp2 = cleanTps[1] || cleanTps[0];
    const tpPair = cleanTps.length >= 2 ? `${tp1} serta ${tp2}` : tp1;

    let text = '';
    if (params.finalScore >= 90) {
      text = `Menunjukkan penguasaan sangat baik dalam ${tpPair}. Pertahankan konsistensi dan lanjutkan pendalaman materi pengayaan ${displayName}.`;
    } else if (params.finalScore >= 80) {
      text =
        cleanTps.length >= 2
          ? `Menunjukkan penguasaan baik dalam ${tp1}. Perlu peningkatan ketelitian dan latihan terapan dalam ${tp2}.`
          : `Menunjukkan penguasaan baik dalam ${tp1}. Perlu peningkatan ketelitian pada pendalaman aplikasi materi kompleks.`;
    } else if (params.finalScore >= params.kkm) {
      text = `Menunjukkan penguasaan cukup baik dalam ${tp1}. Perlu bimbingan konsisten dan latihan praktik dalam ${tp2}.`;
    } else {
      text = `Menunjukkan penguasaan awal dalam ${tp1}. Perlu bimbingan dan pendampingan intensif untuk menguatkan kompetensi ${tp2}.`;
    }

    const cleanNote = (params.customNotes || '').trim();
    const isSystemSyncNote =
      cleanNote.startsWith('Sinkronisasi Otomatis CBT:') ||
      cleanNote.startsWith('Penyesuaian Manual Guru') ||
      cleanNote.startsWith('Menunggu penilaian guru pengampu');
    if (cleanNote && !isSystemSyncNote && cleanNote.length > 4) {
      text = `${text} (${cleanNote})`;
    }

    return {
      text,
      source: 'tp-auto',
    };
  }

  // 4. Fallback ke generator otomatis standar
  return {
    text: generateCompetencyDescription(
      displayName,
      params.finalScore,
      params.kkm,
      params.isEvaluated,
      params.customNotes
    ),
    source: 'default-auto',
  };
}

export function suggestDefaultTpsForSubject(subjectName: string): string[] {
  const upper = (subjectName || '').toUpperCase();

  if (/MULOK|MULOJ|\bBTA\b/.test(upper)) {
    if (/KRISTEN/.test(upper)) {
      return [
        'Membaca, memahami, dan merefleksikan nilai-nilai kitab suci dalam kehidupan sehari-hari',
        'Mempraktikkan sikap kasih, disiplin, dan pelayanan di lingkungan sekolah',
      ];
    }
    return [
      'Membaca Al-Qur’an dengan kaidah tajwid dan makharijul huruf yang benar',
      'Menulis serta menghafal ayat dan bacaan harian dengan fasih',
    ];
  }
  if (/KRISTEN/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) {
    return [
      'Memahami nilai-nilai iman Kristen serta menerapkannya dalam relasi sosial di sekolah',
      'Menunjukkan karakter teladan, tanggung jawab, dan kepedulian terhadap sesama',
    ];
  }
  if (/\bPABP\b|\bPAI\b|AGAMA ISLAM/.test(upper)) {
    return [
      'Memahami nilai-nilai keimanan, akhlak mulia, serta kandungan ayat Al-Qur’an dan Hadis',
      'Menerapkan tata cara ibadah dan etika pergaulan Islami secara konsisten dalam kehidupan sehari-hari',
    ];
  }
  if (/PANCASILA|PPKN/.test(upper)) {
    return [
      'Menganalisis nilai-nilai Pancasila, UUD 1945, dan prinsip Bhinneka Tunggal Ika dalam kehidupan berbangsa',
      'Mempraktikkan sikap toleransi, kesadaran hukum, dan partisipasi aktif sebagai warga negara yang bertanggung jawab',
    ];
  }
  if (/BAHASA INDONESIA/.test(upper)) {
    return [
      'Menganalisis informasi, struktur, dan kaidah kebahasaan dalam teks eksposisi, laporan, maupun karya tulis',
      'Menyajikan gagasan secara lisan dan tertulis secara runtut, efektif, dan komunikatif',
    ];
  }
  if (/BAHASA INGGRIS/.test(upper)) {
    return [
      'Memahami makna teks transaksional, fungsional, dan naratif berbahasa Inggris sesuai konteks kejuruan',
      'Berkomunikasi secara lisan dan tertulis menggunakan kosakata serta struktur kalimat bahasa Inggris yang tepat',
    ];
  }
  if (/\bPJOK\b/.test(upper)) {
    return [
      'Mempraktikkan teknik dasar keterampilan gerak, permainan beregu, dan aktivitas kebugaran jasmani',
      'Menerapkan pola hidup sehat, sportivitas, dan keselamatan diri dalam berolahraga',
    ];
  }
  if (/SEJARAH/.test(upper)) {
    return [
      'Menganalisis peristiwa sejarah perjuangan bangsa dan dinamika sosial-politik Indonesia secara kronologis',
      'Merefleksikan nilai keteladanan tokoh sejarah untuk penguatan identitas dan wawasan kebangsaan',
    ];
  }
  if (/SENI/.test(upper)) {
    return [
      'Mengapresiasi ragam karya seni budaya Nusantara berdasarkan unsur, teknik, dan nilai estetikanya',
      'Berkarya secara kreatif melalui eksplorasi media, teknik, dan ekspresi seni pertunjukan/rupa',
    ];
  }
  if (/MATEMATIKA|\bMTK\b/.test(upper)) {
    return [
      'Memahami konsep aljabar, fungsi, statistika, dan geometri serta menyusun model matematikanya',
      'Menyelesaikan permasalahan kontekstual bidang keahlian melalui penalaran logis dan perhitungan yang tepat',
    ];
  }
  if (/INFORMATIKA/.test(upper)) {
    return [
      'Menerapkan berpikir komputasional, pengolahan data, serta pemanfaatan teknologi informasi secara efektif',
      'Mempraktikkan keamanan digital, etika bermedia, dan pemecahan masalah berbasis perangkat lunak',
    ];
  }
  if (/\bIPAS\b/.test(upper)) {
    return [
      'Menjelaskan fenomena alam dan interaksi sosial secara ilmiah berdasarkan konsep Projek IPAS',
      'Merancang, melaksanakan, dan melaporkan hasil penyelidikan projek sederhana secara sistematis',
    ];
  }
  if (/DASAR PROGRAM|\bDPK\b/.test(upper)) {
    return [
      'Memahami proses bisnis, K3LH, dan kompetensi inti pada program keahlian kejuruan',
      'Mengoperasikan peralatan kerja serta menerapkan prosedur standar praktik dasar kejuruan dengan teliti',
    ];
  }
  if (/KOMPETENSI KEAHLIAN|KONSENTRASI|\bKK\b/.test(upper)) {
    return [
      'Menganalisis standar kerja industri dan merancang solusi teknis pada konsentrasi keahlian',
      'Melaksanakan pekerjaan praktik kejuruan sesuai SOP dengan ketelitian dan standar mutu industri',
    ];
  }
  if (/\bKIK\b|\bPKK\b|KEWIRAUSAHAAN/.test(upper)) {
    return [
      'Merancang ide produk kreatif, analisis peluang usaha, dan strategi pemasaran bidang keahlian',
      'Menyusun prototipe produk/jasa serta laporan rencana bisnis kewirausahaan secara mandiri',
    ];
  }

  return [
    `Memahami konsep esensial dan materi inti pada mata pelajaran ${subjectName}`,
    `Menerapkan keterampilan praktik serta evaluasi pembelajaran ${subjectName} secara mandiri dan teliti`,
  ];
}
