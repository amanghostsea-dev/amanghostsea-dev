/**
 * Utilities for exporting Upload-Ready Score CSV Templates and parsing
 * uploaded/pasted CSV/Excel exam score sheets matching CBT Rekap_Nilai format.
 */

import { escapeCsvCell, splitCsvLine, splitCsvRows, unescapeCsvCell } from './cbt-bank-soal';
import { extractJurusanCode } from './cbt-schedule';

export interface RosterStudentItem {
  id: string;
  name: string;
  username: string;
  nisn: string | null;
  studentClass: string | null;
}

export interface ExistingAttemptLookupItem {
  id: string;
  studentName: string;
  studentNis: string | null;
  score: number;
}

export interface ParsedScoreImportRow {
  rowNumber: number;
  studentName: string;
  studentNis: string;
  studentClass: string;
  score: number;
  totalCorrect?: number;
  totalQuestions?: number;
  matchedStudentId?: string;
  existingAttemptId?: string;
  existingScore?: number;
  status: 'ready_create' | 'ready_update' | 'invalid';
  reason?: string;
}

function detectScoreDelimiter(headerLine: string): string {
  const candidates = ['\t', ';', ','];
  let best = ';';
  let maxCount = 0;
  for (const delim of candidates) {
    const count = splitCsvLine(headerLine, delim).length;
    if (count > maxCount) {
      maxCount = count;
      best = delim;
    }
  }
  return best;
}

function normalizeHeader(col: string): string {
  return unescapeCsvCell(col)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseNumericCell(raw?: string): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = unescapeCsvCell(String(raw)).trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function generateScoreUploadTemplateCsv(params: {
  examTitle: string;
  examSubject: string;
  classTarget: string;
  totalQuestions: number;
  rosterStudents: RosterStudentItem[];
}): string {
  const headers = [
    'No',
    'Nama Siswa',
    'NIS / NISN',
    'Kelas / Rombel',
    'Jurusan',
    'Mata Pelajaran',
    'Paket Ujian',
    'Nilai Akhir',
    'Status Ketuntasan',
    'Jawaban Benar',
    'Total Soal',
    'Pelanggaran Tab Switch',
    'Status Pengerjaan',
    'Tanggal Selesai',
  ];

  const rows =
    params.rosterStudents.length > 0
      ? params.rosterStudents.map((st, idx) => {
          const nis = st.nisn || st.username || '';
          const cls = st.studentClass || params.classTarget || '';
          const jur = extractJurusanCode(cls) || '-';
          return [
            idx + 1,
            escapeCsvCell(st.name),
            escapeCsvCell(nis),
            escapeCsvCell(cls),
            escapeCsvCell(jur),
            escapeCsvCell(params.examSubject),
            escapeCsvCell(params.examTitle),
            '', // Nilai Akhir diisi guru/admin (0-100)
            '',
            '',
            params.totalQuestions || 0,
            0,
            'Selesai',
            '',
          ].join(',');
        })
      : [
          [
            1,
            escapeCsvCell('Contoh Nama Siswa'),
            escapeCsvCell('12345678'),
            escapeCsvCell(params.classTarget || 'X TJKT 1'),
            escapeCsvCell(extractJurusanCode(params.classTarget) || '-'),
            escapeCsvCell(params.examSubject),
            escapeCsvCell(params.examTitle),
            85,
            'TUNTAS',
            params.totalQuestions || 20,
            params.totalQuestions || 20,
            0,
            'Selesai',
            '',
          ].join(','),
        ];

  return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
}

export function parseExamScoreImportText(
  rawText: string,
  rosterStudents: RosterStudentItem[],
  existingAttempts: ExistingAttemptLookupItem[],
  defaultTotalQuestions: number
): ParsedScoreImportRow[] {
  const cleanText = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleanText) return [];

  let lines = splitCsvRows(cleanText);
  if (lines.length === 0) return [];

  // Lewati baris sep=; / sep=, khas Excel bila ada
  if (/^sep=.;?$/i.test(lines[0].replace(/\s+/g, ''))) {
    lines = lines.slice(1);
  }
  if (lines.length === 0) return [];

  const delimiter = detectScoreDelimiter(lines[0]);
  const firstCols = splitCsvLine(lines[0], delimiter);
  const normFirst = firstCols.map(normalizeHeader);

  const hasHeader = normFirst.some(
    (h) =>
      h.includes('namasiswa') ||
      h === 'nama' ||
      h.includes('nilaiakhir') ||
      h.includes('skorakhir') ||
      h === 'nilai' ||
      h === 'skor' ||
      h.includes('nis')
  );

  let idxName = -1;
  let idxNis = -1;
  let idxClass = -1;
  let idxScore = -1;
  let idxCorrect = -1;
  let idxTotalQ = -1;
  let dataStartIndex = 0;

  if (hasHeader) {
    dataStartIndex = 1;
    idxName = normFirst.findIndex((h) => h === 'namasiswa' || h === 'nama' || h.includes('pesertadidik'));
    idxNis = normFirst.findIndex((h) => h.includes('nis') || h === 'username');
    idxClass = normFirst.findIndex((h) => h.includes('kelas') || h.includes('rombel'));
    idxScore = normFirst.findIndex(
      (h) => h === 'nilaiakhir' || h === 'skorakhir' || h === 'nilai' || h === 'skor' || h === 'score'
    );
    idxCorrect = normFirst.findIndex((h) => h.includes('jawabanbenar') || h === 'benar');
    idxTotalQ = normFirst.findIndex((h) => h.includes('totalsoal') || h.includes('jumlahsoal'));
  }

  // Indeks siswa aktif & attempt yang sudah ada
  const studentByNis = new Map<string, RosterStudentItem>();
  const studentByName = new Map<string, RosterStudentItem>();
  for (const st of rosterStudents) {
    if (st.nisn) studentByNis.set(st.nisn.trim().toLowerCase(), st);
    if (st.username) studentByNis.set(st.username.trim().toLowerCase(), st);
    studentByName.set(st.name.trim().toLowerCase(), st);
  }

  const attemptByNis = new Map<string, ExistingAttemptLookupItem>();
  const attemptByName = new Map<string, ExistingAttemptLookupItem>();
  for (const att of existingAttempts) {
    if (att.studentNis) attemptByNis.set(att.studentNis.trim().toLowerCase(), att);
    attemptByName.set(att.studentName.trim().toLowerCase(), att);
  }

  const results: ParsedScoreImportRow[] = [];

  for (let i = dataStartIndex; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine.trim()) continue;
    const cols = splitCsvLine(rawLine, delimiter).map(unescapeCsvCell);

    let rawName = '';
    let rawNis = '';
    let rawClass = '';
    let rawScoreStr = '';
    let rawCorrectStr = '';
    let rawTotalQStr = '';

    if (hasHeader) {
      rawName = idxName >= 0 ? cols[idxName] || '' : '';
      rawNis = idxNis >= 0 ? cols[idxNis] || '' : '';
      rawClass = idxClass >= 0 ? cols[idxClass] || '' : '';
      rawScoreStr = idxScore >= 0 ? cols[idxScore] || '' : '';
      rawCorrectStr = idxCorrect >= 0 ? cols[idxCorrect] || '' : '';
      rawTotalQStr = idxTotalQ >= 0 ? cols[idxTotalQ] || '' : '';
    } else if (cols.length >= 4) {
      // Fallback tanpa header: No | Nama | NIS | Kelas | Nilai  OR  Nama | NIS | Kelas | Nilai
      const firstNum = parseNumericCell(cols[0]);
      if (firstNum !== null && cols.length >= 5) {
        rawName = cols[1] || '';
        rawNis = cols[2] || '';
        rawClass = cols[3] || '';
        rawScoreStr = cols[4] || '';
      } else {
        rawName = cols[0] || '';
        rawNis = cols[1] || '';
        rawClass = cols[2] || '';
        rawScoreStr = cols[3] || '';
      }
    } else if (cols.length === 3) {
      rawName = cols[0] || '';
      rawNis = cols[1] || '';
      rawScoreStr = cols[2] || '';
    } else if (cols.length === 2) {
      rawName = cols[0] || '';
      rawScoreStr = cols[1] || '';
    }

    const cleanName = rawName.trim();
    const cleanNis = rawNis.trim();
    if (!cleanName && !cleanNis) continue;

    // Cocokkan siswa ke master roster (NIS terlebih dahulu, lalu Nama)
    const matchedStudent =
      (cleanNis ? studentByNis.get(cleanNis.toLowerCase()) : undefined) ||
      (cleanName ? studentByName.get(cleanName.toLowerCase()) : undefined);

    const resolvedName = matchedStudent?.name || cleanName;
    const resolvedNis = matchedStudent?.nisn || matchedStudent?.username || cleanNis;
    const resolvedClass = rawClass.trim() || matchedStudent?.studentClass || '';

    const parsedScore = parseNumericCell(rawScoreStr);
    const rowNumber = i + 1;

    if (parsedScore === null) {
      results.push({
        rowNumber,
        studentName: resolvedName || '(Tanpa Nama)',
        studentNis: resolvedNis,
        studentClass: resolvedClass,
        score: 0,
        matchedStudentId: matchedStudent?.id,
        status: 'invalid',
        reason: 'Kolom Nilai Akhir kosong atau bukan angka.',
      });
      continue;
    }

    if (parsedScore < 0 || parsedScore > 100) {
      results.push({
        rowNumber,
        studentName: resolvedName || '(Tanpa Nama)',
        studentNis: resolvedNis,
        studentClass: resolvedClass,
        score: parsedScore,
        matchedStudentId: matchedStudent?.id,
        status: 'invalid',
        reason: `Nilai (${parsedScore}) harus berada di rentang 0 – 100.`,
      });
      continue;
    }

    const totalQuestions =
      Math.max(0, Math.round(parseNumericCell(rawTotalQStr) ?? defaultTotalQuestions ?? 0));
    const parsedCorrect = parseNumericCell(rawCorrectStr);
    const totalCorrect =
      parsedCorrect !== null
        ? Math.max(0, Math.round(parsedCorrect))
        : totalQuestions > 0
        ? Math.round((parsedScore / 100) * totalQuestions)
        : 0;

    const existingAttempt =
      (resolvedNis ? attemptByNis.get(resolvedNis.toLowerCase()) : undefined) ||
      attemptByName.get(resolvedName.toLowerCase());

    results.push({
      rowNumber,
      studentName: resolvedName,
      studentNis: resolvedNis,
      studentClass: resolvedClass,
      score: Math.round(parsedScore * 10) / 10,
      totalCorrect,
      totalQuestions,
      matchedStudentId: matchedStudent?.id,
      existingAttemptId: existingAttempt?.id,
      existingScore: existingAttempt?.score,
      status: existingAttempt ? 'ready_update' : 'ready_create',
      reason: matchedStudent ? undefined : 'Siswa tidak terdaftar di master rombel (akan tetap diimpor sesuai nama)',
    });
  }

  return results;
}
