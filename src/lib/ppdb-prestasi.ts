export interface PrestasiEntry {
  category: string;
  level: string;
  title: string;
}

export const PPDB_PRESTASI_CATEGORIES = [
  { value: 'Akademik', label: 'Akademik (Ranking Raport / OSN)' },
  { value: 'Non-Akademik', label: 'Non-Akademik (Olahraga / Seni / Lomba)' },
  { value: 'Tahfidz', label: 'Tahfidz Quran / Keagamaan' },
] as const;

export const PPDB_PRESTASI_LEVELS = [
  'Sekolah',
  'Kecamatan',
  'Kabupaten/Kota',
  'Provinsi',
  'Nasional',
  'Internasional',
] as const;

export const MAX_PPDB_PRESTASI_ENTRIES = 5;
export const MAX_PPDB_PRESTASI_FILES = 8;

function cleanToken(text: string): string {
  return text.replace(/[|\[\]•\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Serializes structured achievement entries into a compact, readable string
 * compatible with `sanitizeString` and existing `prestasiType` column storage.
 */
export function serializePrestasiEntries(entries: PrestasiEntry[]): string {
  return entries
    .map((entry) => {
      const category = cleanToken(entry.category);
      const level = cleanToken(entry.level);
      const title = cleanToken(entry.title);
      if (!category || !title) return '';
      const header = level ? `${category} • ${level}` : category;
      return `[${header}] ${title}`;
    })
    .filter(Boolean)
    .join(' | ');
}

/**
 * Parses serialized `prestasiType` strings (or legacy single-category values)
 * into structured `PrestasiEntry` items for display.
 */
export function parsePrestasiEntries(raw: string | null | undefined): PrestasiEntry[] {
  if (!raw || !raw.trim()) return [];

  return raw
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^\[([^•\]]+)(?:•([^\]]+))?\]\s*(.*)$/);
      if (match) {
        return {
          category: match[1].trim(),
          level: (match[2] || '').trim(),
          title: (match[3] || '').trim(),
        };
      }
      return {
        category: part,
        level: '',
        title: '',
      };
    });
}
