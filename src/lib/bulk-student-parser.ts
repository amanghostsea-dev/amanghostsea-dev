import { normalizeReligion } from '@/lib/cbt-religion';

export interface ParserJurusanOption {
  id: string;
  name: string;
  code: string;
}

export interface ParsedBulkStudent {
  name: string;
  nisn: string;
  studentClass?: string;
  isClassRecognized?: boolean;
  religion?: string;
  username: string;
  password?: string;
  isValid: boolean;
  error?: string;
}

export interface BulkParserOptions {
  fallbackClass: string;
  fallbackReligion: string;
  passwordMode: 'default' | 'nisn' | 'random';
  defaultPassword: string;
  randomSeed: number;
  classTargets: string[];
  jurusans: ParserJurusanOption[];
  generateRandomPassword: (key: string, seed?: number) => string;
}

const KNOWN_RELIGION_KEYWORDS = [
  'ISLAM',
  'KRISTEN',
  'KATOLIK',
  'HINDU',
  'BUDDHA',
  'KHONGHUCU',
  'PROTESTAN',
  'KONGHUCU',
];

/**
 * Detects student names that still look like raw CSV rows or glued multi-column strings.
 */
export function isCorruptedStudentName(name: string | null | undefined): boolean {
  const s = (name || '').trim();
  if (!s) return true;
  if (s.includes(';') || s.includes('\t')) return true;
  if (/siswa123/i.test(s)) return true;
  if (s.includes(',')) {
    if (s.split(',').length >= 3) return true;
    if (/\b\d{8,12}\b/.test(s)) return true;
    if (/\b(XII|XI|X)\s+[A-Z]{2,10}\b/i.test(s)) return true;
    if (KNOWN_RELIGION_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(s))) return true;
  }
  return false;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isReligionToken(val: string): boolean {
  const upper = val.trim().toUpperCase();
  if (!upper || upper.length > 25) return false;
  return KNOWN_RELIGION_KEYWORDS.some((kw) => upper === kw || upper.includes(kw));
}

function isNisnToken(val: string): boolean {
  const cleaned = val.trim().replace(/^['"`]/, '');
  return /^\d{8,12}$/.test(cleaned);
}

function normalizeLevelToken(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper === '10' || upper === 'X') return 'X';
  if (upper === '11' || upper === 'XI') return 'XI';
  if (upper === '12' || upper === 'XII') return 'XII';
  return '';
}

function collectKnownJurusanCodes(
  validClasses: string[],
  jurusans: ParserJurusanOption[]
): string[] {
  const codes = new Set<string>();
  for (const j of jurusans) {
    const code = (j.code || '').trim().toUpperCase();
    if (code) codes.add(code);
  }
  for (const cls of validClasses) {
    const match = cls.trim().toUpperCase().match(/^(?:XII|XI|X|12|11|10)\s+([A-Z]{2,10})\b/);
    if (match?.[1]) codes.add(match[1]);
  }
  return Array.from(codes).sort((a, b) => b.length - a.length);
}

function resolveJurusanCodeFromText(
  text: string,
  jurusans: ParserJurusanOption[],
  knownCodes: string[]
): string {
  const upper = text.trim().toUpperCase();
  if (!upper) return '';

  for (const code of knownCodes) {
    if (new RegExp(`(^|[^A-Z0-9])${escapeRegex(code)}([^A-Z0-9]|$)`, 'i').test(upper)) {
      return code;
    }
  }
  for (const j of jurusans) {
    const name = (j.name || '').trim().toUpperCase();
    const code = (j.code || '').trim().toUpperCase();
    if (name && code && (upper.includes(name) || name.includes(upper))) {
      return code;
    }
  }
  return '';
}

/**
 * Normalizes class & department spelling (e.g., "10 rpl 1" -> "X RPL 1", "x-tjkt-1" -> "X TJKT 1").
 */
export function normalizeStudentClass(
  rawClass: string,
  validClasses: string[],
  jurusans: ParserJurusanOption[]
): { normalized: string; isRecognized: boolean } {
  if (!rawClass || !rawClass.trim()) {
    return { normalized: '', isRecognized: false };
  }

  const cleaned = rawClass.trim();
  const exactMatch = validClasses.find((c) => c.toLowerCase() === cleaned.toLowerCase());
  if (exactMatch) {
    return { normalized: exactMatch, isRecognized: true };
  }

  let formatted = cleaned.toUpperCase().replace(/[-_.|/]+/g, ' ');
  formatted = formatted.replace(/^10\b/i, 'X');
  formatted = formatted.replace(/^11\b/i, 'XI');
  formatted = formatted.replace(/^12\b/i, 'XII');
  formatted = formatted.replace(/\b(XII|XI|X)([A-Z]{2,})\b/i, '$1 $2');
  formatted = formatted.replace(/\b([A-Z]{2,})(\d+)\b/i, '$1 $2');
  formatted = formatted.replace(/\s+/g, ' ').trim();

  const reformattedMatch = validClasses.find((c) => c.toUpperCase() === formatted);
  if (reformattedMatch) {
    return { normalized: reformattedMatch, isRecognized: true };
  }

  const parts = formatted.split(' ');
  if (parts.length === 2 && /^\d+$/.test(parts[1])) {
    const code = parts[0];
    const rombel = parts[1];
    const foundWithLevel = validClasses.find((c) => c.toUpperCase().includes(`${code} ${rombel}`));
    if (foundWithLevel) {
      return { normalized: foundWithLevel, isRecognized: true };
    }
  }

  const matchedJurusan = jurusans.find((j) => {
    const code = (j.code || '').trim().toUpperCase();
    return code && new RegExp(`(^|[^A-Z0-9])${escapeRegex(code)}([^A-Z0-9]|$)`, 'i').test(formatted);
  });

  if (matchedJurusan) {
    return { normalized: formatted, isRecognized: true };
  }

  // Fallback check if formatted matches a full Jurusan name
  const knownCodes = collectKnownJurusanCodes(validClasses, jurusans);
  const resolvedCode = resolveJurusanCodeFromText(cleaned, jurusans, knownCodes);
  if (resolvedCode) {
    const levelMatch = formatted.match(/^(XII|XI|X)\b/);
    const rombelMatch = formatted.match(/\b(\d+)$/);
    const assembled = [levelMatch?.[1], resolvedCode, rombelMatch?.[1]].filter(Boolean).join(' ');
    const matchedOfficial = validClasses.find((c) => c.toUpperCase() === assembled);
    return {
      normalized: matchedOfficial || assembled,
      isRecognized: true,
    };
  }

  return {
    normalized: formatted,
    isRecognized: false,
  };
}

/**
 * Combines separate Excel/CSV class, level, and jurusan columns without duplicating tokens.
 */
function combineClassAndJurusanColumns(
  classVal: string,
  levelVal: string,
  jurusanVal: string,
  validClasses: string[],
  jurusans: ParserJurusanOption[],
  knownCodes: string[]
): string {
  const cTrim = classVal.trim();
  const lTrim = normalizeLevelToken(levelVal);
  const jCode = resolveJurusanCodeFromText(jurusanVal, jurusans, knownCodes) || jurusanVal.trim().toUpperCase();

  if (!cTrim && !lTrim && !jCode) return '';

  const cUpper = cTrim.toUpperCase();
  const parts: string[] = [];

  if (lTrim && !new RegExp(`^(?:${lTrim}|10|11|12|X|XI|XII)\\b`, 'i').test(cUpper)) {
    parts.push(lTrim);
  }

  if (cTrim) {
    // If kelas is just level (e.g. "X" or "10") + rombel separated or just number ("1"), insert jurusan
    const levelOnly = normalizeLevelToken(cUpper);
    if (levelOnly && jCode) {
      parts.push(levelOnly, jCode);
    } else if (/^\d{1,2}$/.test(cTrim) && jCode) {
      if (!lTrim) {
        const guess = validClasses.find((vc) => vc.toUpperCase().includes(`${jCode} ${cTrim}`));
        if (guess) return guess;
      }
      parts.push(jCode, cTrim);
    } else {
      const hasJurusanInClass =
        jCode && new RegExp(`(^|[^A-Z0-9])${escapeRegex(jCode)}([^A-Z0-9]|$)`, 'i').test(cUpper);
      if (jCode && !hasJurusanInClass) {
        // Insert jurusan between level and rombel if class is like "X 1" -> "X TJKT 1"
        const lvlRombel = cUpper.match(/^(XII|XI|X|12|11|10)\s+(\d+)$/);
        if (lvlRombel) {
          parts.push(normalizeLevelToken(lvlRombel[1]), jCode, lvlRombel[2]);
        } else {
          parts.push(cTrim, jCode);
        }
      } else {
        parts.push(cTrim);
      }
    }
  } else if (jCode) {
    parts.push(jCode);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

type DetectedDelimiter = '\t' | ';' | ',' | '|' | 'multi-space';

/**
 * Picks one consistent delimiter for the whole dataset so stray punctuation in a single row never splits rows differently.
 */
function detectDatasetDelimiter(lines: string[], explicitSep?: string | null): DetectedDelimiter {
  if (explicitSep === '\t' || explicitSep === ';' || explicitSep === ',' || explicitSep === '|') {
    return explicitSep;
  }

  const sample = lines
    .filter((l) => !l.startsWith('#') && !l.startsWith('//') && !l.startsWith('===') && !l.startsWith('---'))
    .slice(0, 12);

  if (sample.length === 0) return ',';

  const countMatches = (regex: RegExp) =>
    sample.reduce((acc, l) => acc + (regex.test(l) ? 1 : 0), 0);

  const tabRows = countMatches(/\t/);
  if (tabRows >= Math.ceil(sample.length / 2)) return '\t';

  const semiRows = countMatches(/;/);
  const commaRows = countMatches(/,/);
  const pipeRows = countMatches(/\|/);

  if (pipeRows >= Math.ceil(sample.length / 2) && pipeRows >= semiRows && pipeRows >= commaRows) {
    return '|';
  }
  if (semiRows > commaRows && semiRows > 0) return ';';
  if (commaRows > 0) return ',';

  const multiSpaceRows = countMatches(/\S\s{2,}\S/);
  if (multiSpaceRows >= Math.ceil(sample.length / 2)) return 'multi-space';

  return ';';
}

/**
 * Splits one CSV/TSV/table line cleanly.
 * Only double quotes `"` are treated as CSV quotes so names with apostrophes (e.g. Mu'min) never swallow subsequent columns.
 */
export function parseDelimitedLine(line: string, delimiter: DetectedDelimiter): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  if (delimiter === '\t') {
    return trimmed.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
  }
  if (delimiter === '|') {
    return trimmed
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  }
  if (delimiter === 'multi-space') {
    return trimmed.split(/\s{2,}/).map((c) => c.trim());
  }

  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i];
    if (char === '"') {
      if (inQuotes && trimmed[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      tokens.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  tokens.push(current.trim());
  return tokens;
}

/**
 * Extracts merged NISN, class/jurusan, and religion tokens when a row was pasted without delimiters
 * or when source data jammed class/jurusan/NISN into the student's Name field.
 */
function extractMergedFields(
  rawText: string,
  validClasses: string[],
  jurusans: ParserJurusanOption[],
  knownCodes: string[]
): {
  cleanedName: string;
  extractedNisn: string;
  extractedClass: string;
  extractedReligion: string;
} {
  let working = rawText
    .trim()
    .replace(/^[-•*\d]+[.)]\s+(?=\d{8,12}\b|[A-Za-z])/, '')
    .replace(/^\d{1,4}\s+(?=\d{8,12}\b)/, '')
    .trim();
  let extractedNisn = '';
  let extractedClass = '';
  let extractedReligion = '';

  // 1. Extract 8-12 digit NISN (prefer standalone digits)
  const nisnMatch = working.match(/(?:^|\s|[-|(/])(\d{8,12})\)?(?=$|\s|[-|)/,])/);
  if (nisnMatch?.[1]) {
    extractedNisn = nisnMatch[1];
    working = working.replace(nisnMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  // 2. Extract trailing or bracketed religion keyword
  for (const rel of KNOWN_RELIGION_KEYWORDS) {
    const relRegex = new RegExp(`(?:^|\\s|\\()(${rel})\\)?(?=\\s|\\)|$)`, 'i');
    const relMatch = working.match(relRegex);
    if (relMatch) {
      extractedReligion = rel;
      working = working.replace(relRegex, ' ').replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // 3. Extract known official class exact matches first (longest first)
  const sortedClasses = [...validClasses]
    .filter((c) => c && !c.toLowerCase().startsWith('semua'))
    .sort((a, b) => b.length - a.length);

  for (const cls of sortedClasses) {
    const clsPattern = new RegExp(
      `(?:^|\\s|\\(|-|–)(${escapeRegex(cls)})\\)?(?=$|\\s|\\)|-|,)`,
      'i'
    );
    const match = working.match(clsPattern);
    if (match?.[1]) {
      extractedClass = cls;
      working = working.replace(clsPattern, ' ').replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // 4. If not matched via validClasses, extract pattern [Level] [Jurusan] [Rombel?] (e.g. "X TJKT 1", "11-DKV-2", "XIIRPL1")
  if (!extractedClass) {
    const codeUnion = knownCodes.length > 0 ? knownCodes.map(escapeRegex).join('|') : '[A-Z]{2,8}';
    const classRegex = new RegExp(
      `(?:^|\\s|\\(|-|–)((?:XII|XI|X|12|11|10)[-_.\\s]*(?:${codeUnion})(?:[-_.\\s]*\\d{1,2})?)\\)?(?=$|\\s|\\)|-|,)`,
      knownCodes.length > 0 ? 'i' : ''
    );
    const clsMatch = working.match(classRegex);
    if (clsMatch?.[1]) {
      extractedClass = clsMatch[1].trim();
      working = working.replace(classRegex, ' ').replace(/\s+/g, ' ').trim();
    } else if (knownCodes.length > 0) {
      // Check standalone trailing jurusan + rombel like "TJKT 1" or "DKV" at end of string
      const tailJurusanRegex = new RegExp(
        `(?:\\s|\\(|-|–)((?:${codeUnion})(?:[-_.\\s]+\\d{1,2})?)\\)?$`,
        'i'
      );
      const tailMatch = working.match(tailJurusanRegex);
      if (tailMatch?.[1]) {
        extractedClass = tailMatch[1].trim();
        working = working.replace(tailJurusanRegex, ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Also strip full Jurusan name if still attached at end (e.g. "Teknik Jaringan Komputer")
  if (!extractedClass) {
    for (const j of jurusans) {
      const jName = (j.name || '').trim();
      const jCode = (j.code || '').trim();
      if (jName.length >= 6 && working.toUpperCase().includes(jName.toUpperCase())) {
        const jNameRegex = new RegExp(`(?:\\s|\\(|-|–)*${escapeRegex(jName)}\\)*`, 'i');
        working = working.replace(jNameRegex, ' ').replace(/\s+/g, ' ').trim();
        if (jCode) extractedClass = jCode;
        break;
      }
    }
  }

  // Clean stray separators and unmatched parentheses left over after extraction
  working = working
    .replace(/\(\s*\)/g, '')
    .replace(/^[-–—|/(),\s]+|[-–—|/(),\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    cleanedName: working,
    extractedNisn,
    extractedClass,
    extractedReligion,
  };
}

function isLikelyClassOrJurusanToken(
  token: string,
  validClasses: string[],
  jurusans: ParserJurusanOption[],
  knownCodes: string[]
): boolean {
  const t = token.trim();
  if (!t) return false;
  if (validClasses.some((c) => c.toLowerCase() === t.toLowerCase())) return true;
  if (/^(?:XII|XI|X|12|11|10)[-_\s]+[A-Z]{2,10}(?:[-_\s]+\d{1,2})?$/i.test(t)) return true;
  const upper = t.toUpperCase();
  if (knownCodes.some((code) => new RegExp(`^(?:XII|XI|X|12|11|10)?[-_\\s]*${escapeRegex(code)}(?:[-_\\s]*\\d{1,2})?$`, 'i').test(upper))) {
    return true;
  }
  if (jurusans.some((j) => j.name && upper === j.name.trim().toUpperCase())) return true;
  return false;
}

/**
 * Parses bulk student CSV / TSV / Excel-paste / plain-text lines into structured student rows.
 */
export function parseBulkStudentsInput(
  rawText: string,
  options: BulkParserOptions
): ParsedBulkStudent[] {
  if (!rawText.trim()) return [];

  let explicitSep: string | null = null;
  const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lines = rawLines.filter((l) => {
    const lower = l.toLowerCase();
    if (lower.startsWith('sep=')) {
      const sepChar = l.slice(4).trim();
      if (sepChar === '\\t') explicitSep = '\t';
      else if (sepChar) explicitSep = sepChar[0];
      return false;
    }
    return true;
  });

  if (lines.length === 0) return [];

  const delimiter = detectDatasetDelimiter(lines, explicitSep);
  const knownCodes = collectKnownJurusanCodes(options.classTargets, options.jurusans);

  let noCol = -1;
  let nisnCol = -1;
  let nameCol = -1;
  let levelCol = -1;
  let jurusanCol = -1;
  let classCol = -1;
  let religionCol = -1;
  let userCol = -1;
  let passCol = -1;
  let startIndex = 0;

  // Scan top 5 non-comment lines to locate header row (handles Excel title rows above header)
  const headerSearchLimit = Math.min(lines.length, 5);
  for (let r = 0; r < headerSearchLimit; r++) {
    const line = lines[r];
    if (line.startsWith('#') || line.startsWith('//') || line.startsWith('===') || line.startsWith('---')) {
      continue;
    }
    const tokens = parseDelimitedLine(line, delimiter);
    const lowerTokens = tokens.map((t) => t.toLowerCase().trim());

    const foundNisn = lowerTokens.findIndex((t) => t === 'nisn' || t.includes('nisn') || t === 'nis');
    const foundName = lowerTokens.findIndex((t) => t.includes('nama') || t.includes('name'));
    const foundClass = lowerTokens.findIndex((t) => t.includes('kelas') || t.includes('class') || t.includes('rombel'));
    const foundJurusan = lowerTokens.findIndex((t) => t.includes('jurusan') || t.includes('kompetensi') || t.includes('prodi') || t.includes('keahlian'));

    if ((foundNisn !== -1 && (foundName !== -1 || foundClass !== -1)) || (foundName !== -1 && (foundClass !== -1 || foundJurusan !== -1))) {
      startIndex = r + 1;
      noCol = lowerTokens.findIndex((t) => t === 'no' || t === 'no.' || t === 'nomor' || t === '#');
      nisnCol = foundNisn;
      nameCol = foundName;
      levelCol = lowerTokens.findIndex((t) => t === 'tingkat' || t === 'jenjang' || t === 'grade' || t === 'level');
      jurusanCol = foundJurusan;
      classCol = foundClass;
      religionCol = lowerTokens.findIndex((t) => t.includes('agama') || t.includes('relig'));
      userCol = lowerTokens.findIndex((t) => t.includes('user'));
      passCol = lowerTokens.findIndex((t) => t.includes('pass') || t.includes('sandi'));
      break;
    }
  }

  const results: ParsedBulkStudent[] = [];
  const seenNisns = new Set<string>();
  const seenUsernames = new Set<string>();

  for (let index = startIndex; index < lines.length; index++) {
    const line = lines[index];
    if (line.startsWith('#') || line.startsWith('//') || line.startsWith('===') || line.startsWith('---')) {
      continue;
    }

    const parts = parseDelimitedLine(line, delimiter);
    if (parts.length === 0 || (parts.length === 1 && !parts[0])) continue;

    let nisn = '';
    let name = '';
    let studentClass = '';
    let religion = '';
    let username = '';
    let password = '';

    if (startIndex > 0) {
      if (nisnCol !== -1 && parts[nisnCol]) nisn = parts[nisnCol];
      if (nameCol !== -1 && parts[nameCol]) name = parts[nameCol];
      const rawClassCell = classCol !== -1 && parts[classCol] ? parts[classCol] : '';
      const rawLevelCell = levelCol !== -1 && parts[levelCol] ? parts[levelCol] : '';
      const rawJurusanCell = jurusanCol !== -1 && parts[jurusanCol] ? parts[jurusanCol] : '';
      studentClass = combineClassAndJurusanColumns(
        rawClassCell,
        rawLevelCell,
        rawJurusanCell,
        options.classTargets,
        options.jurusans,
        knownCodes
      );
      if (religionCol !== -1 && parts[religionCol]) religion = parts[religionCol];
      if (userCol !== -1 && parts[userCol] && userCol !== noCol) username = parts[userCol];
      if (passCol !== -1 && parts[passCol]) password = parts[passCol];
    } else if (parts.length === 1) {
      const extracted = extractMergedFields(
        parts[0],
        options.classTargets,
        options.jurusans,
        knownCodes
      );
      name = extracted.cleanedName;
      nisn = extracted.extractedNisn;
      studentClass = extracted.extractedClass;
      religion = extracted.extractedReligion;
    } else {
      // Headerless multi-column row: smart classify tokens so No / Jurusan / Kelas / NISN / Nama never mix
      const workingParts = [...parts];
      if (
        workingParts.length >= 3 &&
        /^\d{1,4}\.?$/.test(workingParts[0]) &&
        workingParts.slice(1).some((p) => isNisnToken(p))
      ) {
        workingParts.shift();
      }

      const assignedIdx = new Set<number>();

      // Identify NISN column first
      const nisnIdx = workingParts.findIndex((p) => isNisnToken(p));
      if (nisnIdx !== -1) {
        nisn = workingParts[nisnIdx];
        assignedIdx.add(nisnIdx);
      }

      // Identify Religion column
      const relIdx = workingParts.findIndex((p, idx) => !assignedIdx.has(idx) && isReligionToken(p));
      if (relIdx !== -1) {
        religion = workingParts[relIdx];
        assignedIdx.add(relIdx);
      }

      // Identify Class / Level / Jurusan columns (supports separated Jurusan + Kelas!)
      const classTokens: string[] = [];
      let rawLevelToken = '';
      let rawJurusanToken = '';

      workingParts.forEach((p, idx) => {
        if (assignedIdx.has(idx)) return;
        const lvl = normalizeLevelToken(p);
        if (lvl && workingParts.some((other, oIdx) => oIdx !== idx && !assignedIdx.has(oIdx) && isLikelyClassOrJurusanToken(other, options.classTargets, options.jurusans, knownCodes))) {
          rawLevelToken = lvl;
          assignedIdx.add(idx);
          return;
        }
        if (isLikelyClassOrJurusanToken(p, options.classTargets, options.jurusans, knownCodes)) {
          const resolvedJ = resolveJurusanCodeFromText(p, options.jurusans, knownCodes);
          if (resolvedJ && (p.trim().toUpperCase() === resolvedJ || options.jurusans.some((j) => j.name.trim().toUpperCase() === p.trim().toUpperCase()))) {
            rawJurusanToken = resolvedJ;
          } else {
            classTokens.push(p.trim());
          }
          assignedIdx.add(idx);
          return;
        }
        if (/^\d{1,2}$/.test(p.trim()) && (rawLevelToken || rawJurusanToken || classTokens.length > 0)) {
          classTokens.push(p.trim());
          assignedIdx.add(idx);
        }
      });

      if (classTokens.length > 0 || rawLevelToken || rawJurusanToken) {
        studentClass = combineClassAndJurusanColumns(
          classTokens.join(' '),
          rawLevelToken,
          rawJurusanToken,
          options.classTargets,
          options.jurusans,
          knownCodes
        );
      }

      // Remaining unassigned tokens: [Name, (optional Username), (optional Password)]
      const remaining = workingParts.filter((_, idx) => !assignedIdx.has(idx));
      if (remaining.length >= 1) name = remaining[0];
      if (remaining.length === 2) {
        // If 2nd unassigned repeats NISN or looks like password
        if (remaining[1] === nisn || remaining[1] === 'siswa123') {
          if (workingParts.length >= 5) password = remaining[1];
          else username = remaining[1];
        } else if (workingParts.length >= 5) {
          password = remaining[1];
        } else {
          username = remaining[1];
        }
      } else if (remaining.length >= 3) {
        username = remaining[1];
        password = remaining[2];
      }

      // Fallback positional assignment if no NISN was detected via regex
      if (!nisn && workingParts.length >= 2 && !name) {
        nisn = workingParts[0];
        name = workingParts[1];
      }
    }

    // Defensive final sweep: if name still contains glued NISN / Class / Jurusan, split them cleanly!
    if (name) {
      const sweep = extractMergedFields(name, options.classTargets, options.jurusans, knownCodes);
      if (sweep.cleanedName && (sweep.extractedNisn || sweep.extractedClass || sweep.extractedReligion)) {
        name = sweep.cleanedName;
        if (!nisn && sweep.extractedNisn) nisn = sweep.extractedNisn;
        if (!studentClass && sweep.extractedClass) studentClass = sweep.extractedClass;
        if (!religion && sweep.extractedReligion) religion = sweep.extractedReligion;
      }
    }

    nisn = nisn.replace(/[^\d]/g, '');
    let isClassRecognized = true;
    if (studentClass && studentClass.trim()) {
      const norm = normalizeStudentClass(studentClass, options.classTargets, options.jurusans);
      studentClass = norm.normalized || studentClass.trim();
      isClassRecognized = norm.isRecognized;
    } else {
      studentClass = options.fallbackClass;
    }

    const rawRel = religion?.trim() || options.fallbackReligion || 'ISLAM';
    const normRel = normalizeReligion(rawRel);
    const assignedReligion = normRel !== 'ALL' ? normRel : (options.fallbackReligion || 'ISLAM');

    if (!username) username = nisn || name.toLowerCase().replace(/\s+/g, '');
    if (!password) {
      if (options.passwordMode === 'random') {
        password = options.generateRandomPassword(nisn || name || `row_${index}`, options.randomSeed);
      } else if (options.passwordMode === 'nisn') {
        password = nisn || 'siswa123';
      } else {
        password = options.defaultPassword;
      }
    }

    let isValid = true;
    let error = '';

    if (!name) {
      isValid = false;
      error = 'Nama tidak boleh kosong';
    } else if (isCorruptedStudentName(name)) {
      isValid = false;
      error = 'Format nama terdeteksi tercampur data CSV (kelas/NISN/agama/password)';
    } else if (!nisn) {
      isValid = false;
      error = 'NISN tidak boleh kosong';
    } else if (!/^\d{8,12}$/.test(nisn)) {
      isValid = false;
      error = 'NISN harus 8-12 angka';
    } else if (seenNisns.has(nisn)) {
      isValid = false;
      error = 'Duplikat NISN dalam daftar impor';
    } else if (seenUsernames.has(username.toLowerCase())) {
      isValid = false;
      error = `Username "${username}" duplikat dalam daftar`;
    }

    if (nisn) seenNisns.add(nisn);
    if (username) seenUsernames.add(username.toLowerCase());

    results.push({
      name,
      nisn,
      studentClass,
      isClassRecognized,
      religion: assignedReligion,
      username,
      password,
      isValid,
      error,
    });
  }

  return results;
}
