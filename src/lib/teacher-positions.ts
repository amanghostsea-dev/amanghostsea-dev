/**
 * Teacher Positions (Jabatan & Tugas Tambahan Guru) Helpers
 * Persiapan Integrasi E-Raport & Tata Kelola Akademik SMK
 */

export interface TeacherPositionOption {
  value: string;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  needsClassTarget?: boolean;
  needsJurusanTarget?: boolean;
}

export const TEACHER_POSITION_OPTIONS: TeacherPositionOption[] = [
  {
    value: 'Wali Kelas',
    label: 'Wali Kelas',
    shortLabel: 'Wali Kelas',
    description: 'Membina kelas binaan, kelola presensi, catatan perkembangan & E-Raport kelas',
    badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    needsClassTarget: true,
  },
  {
    value: 'Kepala Sekolah',
    label: 'Kepala Sekolah',
    shortLabel: 'Kepsek',
    description: 'Pimpinan sekolah & penandatangan resmi dokumen E-Raport / SK',
    badgeClass: 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
  {
    value: 'Wakil Kurikulum',
    label: 'Wakasek Kurikulum',
    shortLabel: 'Waka Kurikulum',
    description: 'Koordinator kurikulum, jadwal pelajaran, KKM, & verifikasi E-Raport',
    badgeClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
  },
  {
    value: 'Wakil Kesiswaan',
    label: 'Wakasek Kesiswaan',
    shortLabel: 'Waka Kesiswaan',
    description: 'Koordinator pembinaan siswa, tata tertib, kehadiran & ekstrakurikuler',
    badgeClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  {
    value: 'Wakil Sarpras',
    label: 'Wakasek Sarana & Prasarana',
    shortLabel: 'Waka Sarpras',
    description: 'Pengelola ruangan kelas, laboratorium, dan fasilitas ujian/pembelajaran',
    badgeClass: 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800',
  },
  {
    value: 'Wakil Humas',
    label: 'Wakasek Humas & DUDI',
    shortLabel: 'Waka Humas',
    description: 'Koordinator mitra industri, Praktik Kerja Lapangan (PKL) & BKK',
    badgeClass: 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800',
  },
  {
    value: 'Kepala Program Keahlian',
    label: 'Kepala Program Keahlian (Kaprog)',
    shortLabel: 'Kaprog',
    description: 'Koordinator jurusan & mata pelajaran kompetensi keahlian kejuruan',
    badgeClass: 'bg-purple-50 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800',
    needsJurusanTarget: true,
  },
  {
    value: 'Guru BK',
    label: 'Guru BK / Konseling',
    shortLabel: 'Guru BK',
    description: 'Layanan bimbingan konseling, catatan sikap, & pembinaan karakter siswa',
    badgeClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  {
    value: 'Pembina Ekstrakurikuler',
    label: 'Pembina Ekstrakurikuler',
    shortLabel: 'Pembina Ekskul',
    description: 'Pembina kegiatan pengembangan diri & penilaian ekskul di E-Raport',
    badgeClass: 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
];

const KNOWN_POSITION_VALUES = new Set(TEACHER_POSITION_OPTIONS.map((o) => o.value));

/**
 * Parse field `jabatan` dari database (bisa JSON array string atau teks dipisah koma)
 */
export function parseJabatanList(raw?: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();

  let items: string[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        items = parsed.map((x) => String(x || '').trim()).filter(Boolean);
      }
    } catch {
      items = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
  } else {
    items = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }

  // Deduplicate case-insensitively sambil merapikan kapitalisasi jika cocok katalog
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const lower = item.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    const matchedOption = TEACHER_POSITION_OPTIONS.find(
      (opt) => opt.value.toLowerCase() === lower || opt.shortLabel.toLowerCase() === lower
    );
    result.push(matchedOption ? matchedOption.value : item);
  }
  return result;
}

/**
 * Serialisasi daftar jabatan menjadi JSON string untuk disimpan di DB
 */
export function serializeJabatanList(list?: string[] | null): string | null {
  if (!list || list.length === 0) return null;
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const val = (raw || '').trim();
    if (!val) continue;
    const lower = val.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const matched = TEACHER_POSITION_OPTIONS.find((opt) => opt.value.toLowerCase() === lower);
    cleaned.push(matched ? matched.value : val);
  }
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

export function hasJabatan(rawJabatan: string | null | undefined, targetPosition: string): boolean {
  const list = parseJabatanList(rawJabatan);
  const targetLower = targetPosition.toLowerCase().trim();
  return list.some((j) => j.toLowerCase().trim() === targetLower);
}

/**
 * Parse field `waliKelasTarget` (bisa 1 kelas "XI TJKT 1" atau multi dipisah koma "X TJKT 1, XI TJKT 1")
 */
export function parseWaliKelasTargets(raw?: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && !s.toLowerCase().startsWith('semua') && s !== 'Belum Ditentukan');

  const result: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const key = p.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(p);
    }
  }
  return result;
}

export function serializeWaliKelasTargets(list?: string[] | null): string | null {
  if (!list || list.length === 0) return null;
  const cleaned = parseWaliKelasTargets(list.join(', '));
  return cleaned.length > 0 ? cleaned.join(', ') : null;
}

export function getJabatanOptionMeta(jabatanName: string): TeacherPositionOption {
  const lower = (jabatanName || '').toLowerCase().trim();
  const found = TEACHER_POSITION_OPTIONS.find((opt) => opt.value.toLowerCase() === lower);
  if (found) return found;
  return {
    value: jabatanName,
    label: jabatanName,
    shortLabel: jabatanName,
    description: 'Jabatan / Tugas Tambahan Sekolah',
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  };
}

export function isKnownPosition(jabatanName: string): boolean {
  return KNOWN_POSITION_VALUES.has(jabatanName);
}
