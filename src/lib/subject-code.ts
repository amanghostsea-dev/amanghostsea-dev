/**
 * Subject code generation & short display label helpers.
 * Keeps Subject codes human-readable and aligned with subject name + classTarget.
 */

import { isClassTargetMatch } from './cbt-schedule';

function resolveSubjectPrefix(rawName: string): string {
  const upper = (rawName || '').toUpperCase().trim();
  if (!upper) return 'MPL';

  if (/KRISTEN/.test(upper) && /MULOK|MULOJ|\bBTA\b/.test(upper)) return 'BTAK';
  if (/MULOK|MULOJ|\bBTA\b/.test(upper)) return 'BTA';

  if (/KRISTEN/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'PAK';
  if (/KATOLIK/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'PAKAT';
  if (/HINDU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'PAH';
  if (/BUDDHA|BUDHA/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'PAB';
  if (/KHONGHUCU|KONGHUCU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'PAKH';
  if (/\bPABP\b|\bPAI\b|AGAMA ISLAM/.test(upper)) return 'PAI';

  if (/PANCASILA|PPKN/.test(upper)) return 'PPKN';
  if (/BAHASA INDONESIA|B\.\s*INDO/.test(upper)) return 'BIND';
  if (/BAHASA INGGRIS|B\.\s*ING/.test(upper)) return 'BING';
  if (/\bPJOK\b|PENJAS/.test(upper)) return 'PJOK';
  if (/SEJARAH/.test(upper)) return 'SEJ';
  if (/SENI/.test(upper)) return 'SBD';
  if (/MATPIL|PILIHAN/.test(upper)) return 'MATPIL';
  if (/MATEMATIKA|\bMTK\b/.test(upper)) return 'MTK';
  if (/INFORMATIKA/.test(upper)) return 'INF';
  if (/\bIPAS\b/.test(upper)) return 'IPAS';
  if (/DASAR PROGRAM|\bDPK\b/.test(upper)) return 'DPK';
  if (/KOMPETENSI KEAHLIAN|KONSENTRASI|\bKK\b/.test(upper)) return 'KK';
  if (/\bKIK\b|\bPKK\b|KEWIRAUSAHAAN/.test(upper)) return 'KIK';

  const stopWords = new Set(['DAN', 'DI', 'KE', 'DARI', 'UNTUK', 'KELAS', 'SMK', 'X', 'XI', 'XII']);
  const tokens = upper
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !stopWords.has(w));

  if (tokens.length === 0) return 'MPL';
  if (tokens.length === 1) return tokens[0].slice(0, 5);
  return tokens
    .slice(0, 4)
    .map((t) => t[0])
    .join('');
}

export function formatClassCodeSuffix(classTarget?: string | null): string {
  const raw = (classTarget || '').trim();
  if (!raw) return 'ALL';

  const lower = raw.toLowerCase();
  if (
    lower === 'semua kelas' ||
    lower === 'semua siswa' ||
    lower === 'all' ||
    lower === 'seluruh kelas'
  ) {
    return 'ALL';
  }
  if (/^semua kelas\s+(x|xi|xii)$/i.test(lower)) {
    return lower.replace(/^semua kelas\s+/i, '').toUpperCase();
  }

  const parts = raw
    .split(/[,;|]+/)
    .map((p) => p.trim().toUpperCase().replace(/\s+/g, ' '))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  if (parts.length === 0) return 'ALL';

  const parsed = parts.map((p) => {
    const m = p.match(/^(XII|XI|X)\s+([A-Z0-9]+)(?:\s+(\d+))?$/);
    if (!m) return { level: '', code: p.replace(/[^A-Z0-9]/g, '') };
    return { level: m[1], code: `${m[2]}${m[3] || ''}` };
  });

  const allSameLevel =
    parsed[0].level !== '' && parsed.every((item) => item.level === parsed[0].level);

  if (allSameLevel) {
    return `${parsed[0].level}-${parsed.map((item) => item.code).join('-')}`;
  }

  return parsed.map((item) => (item.level ? `${item.level}-${item.code}` : item.code)).join('-');
}

export function generateSmartSubjectCode(
  subjectName: string,
  classTarget?: string | null,
  existingCodes?: Iterable<string>
): string {
  const prefix = resolveSubjectPrefix(subjectName);
  const suffix = formatClassCodeSuffix(classTarget);
  const baseCode = `${prefix}-${suffix}`.replace(/-+/g, '-').slice(0, 28);

  if (!existingCodes) return baseCode;

  const used = new Set(Array.from(existingCodes, (c) => (c || '').trim().toUpperCase()));
  if (!used.has(baseCode)) return baseCode;

  let counter = 2;
  while (used.has(`${baseCode}-${counter}`)) {
    counter += 1;
  }
  return `${baseCode}-${counter}`;
}

export function formatShortSubjectName(rawName: string): string {
  const raw = (rawName || '').trim();
  if (!raw) return '-';
  const upper = raw.toUpperCase();

  if (/KRISTEN/.test(upper) && /MULOK|MULOJ|\bBTA\b/.test(upper)) return 'Mulok Kristen';
  if (/MULOK|MULOJ|\bBTA\b/.test(upper)) return 'Mulok (BTA)';
  if (/KRISTEN/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'Agama Kristen';
  if (/KATOLIK/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'Agama Katolik';
  if (/HINDU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'Agama Hindu';
  if (/BUDDHA|BUDHA/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'Agama Buddha';
  if (/KHONGHUCU|KONGHUCU/.test(upper) && /AGAMA|PENDIDIKAN/.test(upper)) return 'Agama Khonghucu';
  if (/\bPABP\b|\bPAI\b|AGAMA ISLAM/.test(upper)) return 'PAI & BP';
  if (/PANCASILA|PPKN/.test(upper)) return 'Pend. Pancasila';
  if (/BAHASA INDONESIA|B\.\s*INDO/.test(upper)) return 'B. Indonesia';
  if (/BAHASA INGGRIS|B\.\s*ING/.test(upper)) return 'B. Inggris';
  if (/\bPJOK\b|PENJAS/.test(upper)) return 'PJOK';
  if (/SEJARAH/.test(upper)) return 'Sejarah';
  if (/SENI/.test(upper)) return 'Seni Budaya';
  if (/MATEMATIKA|\bMTK\b/.test(upper)) return 'Matematika';
  if (/INFORMATIKA/.test(upper)) return 'Informatika';
  if (/\bIPAS\b/.test(upper)) return 'Projek IPAS';
  if (/DASAR PROGRAM|\bDPK\b/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `DPK (${jur})` : 'Dasar Program (DPK)';
  }
  if (/KOMPETENSI KEAHLIAN|KONSENTRASI|\bKK\b/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `Konsentrasi ${jur}` : 'Konsentrasi Keahlian';
  }
  if (/\bKIK\b|\bPKK\b|KEWIRAUSAHAAN/.test(upper)) return 'PKK / KIK';
  if (/MATPIL|PILIHAN/.test(upper)) {
    const jur = upper.match(/\b(TJKT|DKV|MPLB)\b/)?.[1];
    return jur ? `Pilihan (${jur})` : 'Mapel Pilihan';
  }

  return raw
    .replace(/\s+(KELAS\s+)?(X|XI|XII)(\s+(TJKT|DKV|MPLB|\d+))*\s*$/i, '')
    .trim();
}

export function formatShortTeacherName(teacherName?: string | null): string {
  const raw = (teacherName || '').trim();
  if (!raw) return 'Belum diplot';
  const withoutTitle = raw.split(',')[0].trim();
  const parts = withoutTitle.split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return withoutTitle;
  // Skip common initials like "M." when picking concise display name
  if (parts[0].length <= 2) return `${parts[0]} ${parts[1]}`;
  return `${parts[0]} ${parts[1]}`;
}

export interface SubjectMatchCandidate {
  id: string;
  code: string;
  name: string;
  classTarget: string;
  status?: string;
}

function normalizeSubjectLabel(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .replace(/&/g, ' DAN ')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isUtsExamTitle(title?: string | null): boolean {
  return /\b(uts|pts)\b|tengah\s+semester/i.test(title || '');
}

export function isUasExamTitle(title?: string | null): boolean {
  return /\b(uas|pas|sas|psas)\b|akhir\s+semester|sumatif\s+akhir|penilian\s+akhir|penilaian\s+akhir/i.test(
    title || ''
  );
}

/**
 * Class-aware Subject matcher: prevents grades from landing in another class's subject
 * even when subjects share names (e.g. Informatika, Sejarah, DPK, Bahasa Inggris).
 */
export function findBestSubjectMatch<T extends SubjectMatchCandidate>(
  subjects: T[],
  rawSubjectName?: string | null,
  studentOrExamClass?: string | null
): T | null {
  const cleanQuery = (rawSubjectName || '').trim();
  if (!cleanQuery || subjects.length === 0) return null;

  const activeSubjects = subjects.filter((s) => !s.status || s.status === 'ACTIVE');
  const targetClassClean = (studentOrExamClass || '').trim();
  const isConcreteClass =
    Boolean(targetClassClean) &&
    !/^(semua kelas|semua siswa|all|seluruh kelas)$/i.test(targetClassClean);

  const scoped = isConcreteClass
    ? activeSubjects.filter((s) => isClassTargetMatch(s.classTarget, targetClassClean))
    : activeSubjects;

  if (scoped.length === 0) return null;

  const normQuery = normalizeSubjectLabel(cleanQuery);
  const queryUpper = cleanQuery.toUpperCase();
  const queryPrefix = resolveSubjectPrefix(cleanQuery);

  const exact = scoped.find(
    (s) =>
      s.code.trim().toUpperCase() === queryUpper ||
      normalizeSubjectLabel(s.name) === normQuery
  );
  if (exact) return exact;

  const byPrefix = scoped.find((s) => resolveSubjectPrefix(s.name) === queryPrefix);
  if (byPrefix) return byPrefix;

  const bySubstring = scoped.find((s) => {
    const normSubj = normalizeSubjectLabel(s.name);
    return normSubj.includes(normQuery) || normQuery.includes(normSubj);
  });
  return bySubstring || null;
}
