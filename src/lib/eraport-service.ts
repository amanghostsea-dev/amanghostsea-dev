import prisma from './prisma';
import { getManagedClasses } from './kelas-service';
import { ensureDefaultJurusans, getDynamicClassTargets } from './jurusan-service';
import { getKopSuratConfig } from './settings';
import { computeSmartReportScore, computeGradePredicate } from './subject-seed';
import { isClassTargetMatch } from './cbt-schedule';
import { repairMisplacedCbtGradesInPlace } from './cbt-grade-sync';
import { normalizeReligion } from './cbt-religion';
import {
  parseJabatanList,
  parseWaliKelasTargets,
  hasJabatan,
} from './teacher-positions';
import {
  SubjectCompetencyConfig,
  buildHybridCompetencyDescription,
  parseCompetencyConfig,
  resolveStudentCompetencyOverride,
} from './competency';
import {
  EReportSettingsConfig,
  DEFAULT_ERAPORT_SETTINGS,
  EReportStudentRow,
  EReportSubjectGradeItem,
  EReportSignatoryInfo,
  StudentBiodata,
  inferFaseFromClass,
  getDefaultPromotionStatus,
  parseExtracurriculars,
  parseAchievements,
  parsePklItems,
  parseP5Projects,
  parseStudentBiodata,
  parsePpdbBirthInfo,
  computeBiodataCompletion,
  normalizeStudentGender,
  formatBiodataReligion,
  classifyKurmerSubjectGroup,
  formatEReportSubjectDisplayName,
  detectSubjectReligionTag,
  isSubjectMatchingStudentReligion,
  resolveJurusanNameForClass,
  EReportRankingConfig,
  DEFAULT_ERAPORT_RANKING,
  getRankingSettingKey,
  normalizeRankingConfig,
  EReportPrintConfig,
  DEFAULT_ERAPORT_PRINT_CONFIG,
  getPrintSettingKey,
  normalizePrintConfig,
  assignUniqueClassRanks,
} from './eraport-types';

export async function getClassRankingConfig(className: string): Promise<EReportRankingConfig> {
  try {
    const clean = (className || '').trim();
    if (!clean) return { ...DEFAULT_ERAPORT_RANKING };
    const setting = await prisma.setting.findUnique({ where: { key: getRankingSettingKey(clean) } });
    if (!setting?.value) return { ...DEFAULT_ERAPORT_RANKING };
    return normalizeRankingConfig(JSON.parse(setting.value));
  } catch {
    return { ...DEFAULT_ERAPORT_RANKING };
  }
}

export async function saveClassRankingConfigToDb(
  className: string,
  input: Partial<EReportRankingConfig>
): Promise<EReportRankingConfig> {
  const clean = (className || '').trim();
  const current = await getClassRankingConfig(clean);
  const next = normalizeRankingConfig({
    enabled: input.enabled !== undefined ? input.enabled : current.enabled,
    limit: input.limit !== undefined ? input.limit : current.limit,
  });

  if (clean) {
    await prisma.setting.upsert({
      where: { key: getRankingSettingKey(clean) },
      update: { value: JSON.stringify(next) },
      create: {
        key: getRankingSettingKey(clean),
        value: JSON.stringify(next),
        description: `Pengaturan tampilan & batas ranking E-Raport kelas ${clean}`,
      },
    });
  }

  return next;
}

export async function getClassPrintConfig(className: string): Promise<EReportPrintConfig> {
  try {
    const clean = (className || '').trim();
    if (!clean) return { ...DEFAULT_ERAPORT_PRINT_CONFIG };
    const setting = await prisma.setting.findUnique({ where: { key: getPrintSettingKey(clean) } });
    if (!setting?.value) return { ...DEFAULT_ERAPORT_PRINT_CONFIG };
    return normalizePrintConfig(JSON.parse(setting.value));
  } catch {
    return { ...DEFAULT_ERAPORT_PRINT_CONFIG };
  }
}

export async function saveClassPrintConfigToDb(
  className: string,
  input: Partial<EReportPrintConfig>
): Promise<EReportPrintConfig> {
  const clean = (className || '').trim();
  const current = await getClassPrintConfig(clean);
  const next = normalizePrintConfig({
    paperSize: input.paperSize !== undefined ? input.paperSize : current.paperSize,
    marginPreset: input.marginPreset !== undefined ? input.marginPreset : current.marginPreset,
    density: input.density !== undefined ? input.density : current.density,
    showDigitalStampAndSign:
      input.showDigitalStampAndSign !== undefined
        ? input.showDigitalStampAndSign
        : current.showDigitalStampAndSign,
    showAverage: input.showAverage !== undefined ? input.showAverage : current.showAverage,
  });

  if (clean) {
    await prisma.setting.upsert({
      where: { key: getPrintSettingKey(clean) },
      update: { value: JSON.stringify(next) },
      create: {
        key: getPrintSettingKey(clean),
        value: JSON.stringify(next),
        description: `Pengaturan ukuran kertas (A4/F4) & tata letak cetak E-Raport kelas ${clean}`,
      },
    });
  }

  return next;
}

export async function getEReportSettings(): Promise<EReportSettingsConfig> {
  try {
    const [setting, kop] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'eraport_settings' } }),
      getKopSuratConfig(),
    ]);

    if (setting?.value) {
      const parsed = JSON.parse(setting.value);
      return {
        academicYear: parsed.academicYear || DEFAULT_ERAPORT_SETTINGS.academicYear,
        semester: parsed.semester === 'Genap' ? 'Genap' : 'Ganjil',
        reportCity: parsed.reportCity || kop.city || DEFAULT_ERAPORT_SETTINGS.reportCity,
        reportDate: parsed.reportDate || DEFAULT_ERAPORT_SETTINGS.reportDate,
        reportMode: parsed.reportMode === 'hybrid' ? 'hybrid' : 'kurmer',
      };
    }

    return {
      ...DEFAULT_ERAPORT_SETTINGS,
      reportCity: kop.city || DEFAULT_ERAPORT_SETTINGS.reportCity,
      reportMode: 'kurmer',
    };
  } catch (err) {
    console.error('Error reading eraport_settings:', err);
    return DEFAULT_ERAPORT_SETTINGS;
  }
}

export async function saveEReportSettingsToDb(input: Partial<EReportSettingsConfig>) {
  const current = await getEReportSettings();
  const next: EReportSettingsConfig = {
    academicYear: (input.academicYear || current.academicYear).trim(),
    semester: input.semester === 'Genap' ? 'Genap' : 'Ganjil',
    reportCity: (input.reportCity || current.reportCity).trim(),
    reportDate: (input.reportDate || current.reportDate).trim(),
    reportMode: input.reportMode === 'hybrid' ? 'hybrid' : 'kurmer',
  };

  await prisma.setting.upsert({
    where: { key: 'eraport_settings' },
    update: { value: JSON.stringify(next) },
    create: {
      key: 'eraport_settings',
      value: JSON.stringify(next),
      description: 'Konfigurasi Semester, Tahun Ajaran, Kota & Tanggal Pembagian E-Raport',
    },
  });

  return next;
}

export async function resolveSchoolHeadmaster() {
  const kop = await getKopSuratConfig();
  try {
    const candidates = await prisma.user.findMany({
      where: {
        role: { in: ['Guru', 'Super Admin'] },
        status: 'Aktif',
        jabatan: { not: null },
      },
      select: { id: true, name: true, nip: true, jabatan: true },
    });

    const kepsek = candidates.find((u) => hasJabatan(u.jabatan, 'Kepala Sekolah'));
    if (kepsek) {
      return {
        name: kepsek.name,
        nip: kepsek.nip || kop.headmasterNip || '',
      };
    }
  } catch (err) {
    console.error('Error resolving headmaster from User:', err);
  }

  return {
    name: kop.headmasterName,
    nip: kop.headmasterNip,
  };
}

export async function resolveClassWaliKelas(className: string): Promise<{
  waliKelasId: string | null;
  waliKelasName: string;
  waliKelasNip: string | null;
}> {
  const targetUpper = (className || '').trim().toUpperCase();
  try {
    const gurus = await prisma.user.findMany({
      where: {
        role: { in: ['Guru', 'Super Admin', 'Admin Utama', 'ADMIN', 'Admin'] },
        status: 'Aktif',
      },
      select: {
        id: true,
        name: true,
        nip: true,
        jabatan: true,
        waliKelasTarget: true,
      },
    });

    // 1. Prioritaskan kecocokan langsung di User.waliKelasTarget
    const matchedByTarget = gurus.find((g) =>
      parseWaliKelasTargets(g.waliKelasTarget).some((c) => c.toUpperCase() === targetUpper)
    );
    if (matchedByTarget) {
      return {
        waliKelasId: matchedByTarget.id,
        waliKelasName: matchedByTarget.name,
        waliKelasNip: matchedByTarget.nip || null,
      };
    }

    // 2. Fallback dari Manajemen Kelas & Rombel (academic_classes)
    const managedClasses = await getManagedClasses();
    const cls = managedClasses.find((c) => c.name.trim().toUpperCase() === targetUpper);
    if (cls && (cls.waliKelasId || (cls.waliKelas && cls.waliKelas !== 'Belum Ditentukan'))) {
      const matchedGuru = gurus.find(
        (g) =>
          (cls.waliKelasId && g.id === cls.waliKelasId) ||
          (cls.waliKelas && g.name.trim().toLowerCase() === cls.waliKelas.trim().toLowerCase())
      );
      if (matchedGuru) {
        return {
          waliKelasId: matchedGuru.id,
          waliKelasName: matchedGuru.name,
          waliKelasNip: matchedGuru.nip || null,
        };
      }
      return {
        waliKelasId: cls.waliKelasId || null,
        waliKelasName: cls.waliKelas || 'Belum Ditentukan',
        waliKelasNip: null,
      };
    }
  } catch (err) {
    console.error('Error resolving class wali kelas:', err);
  }

  return {
    waliKelasId: null,
    waliKelasName: 'Belum Ditentukan',
    waliKelasNip: null,
  };
}

export interface TeacherEReportAccess {
  userId: string;
  userName: string;
  userRole: string;
  nip: string | null;
  jabatans: string[];
  isSuperAdmin: boolean;
  isKepsek: boolean;
  isWakasek: boolean;
  isKaprog: boolean;
  kaprogTarget: string | null;
  isWaliKelas: boolean;
  waliKelasTargets: string[];
  isGuruBK: boolean;
  isPembinaEkskul: boolean;
  isFullSchoolAccess: boolean;
  canEditWaliFields: boolean;
  canEditBKFields: boolean;
  canEditEkskulFields: boolean;
  canEditSettings: boolean;
  editableBiodataClasses: string[];
  allowedClasses: string[];
  allClasses: string[];
}

export function canAccessBiodataEditForClass(
  access: Pick<TeacherEReportAccess, 'userId' | 'userName' | 'waliKelasTargets'> & {
    isSuperAdmin?: boolean;
  },
  className: string,
  resolvedWali?: { waliKelasId?: string | null; waliKelasName?: string | null } | null
): boolean {
  if (access.isSuperAdmin) return true;
  const targetUpper = (className || '').trim().toUpperCase();
  if (!targetUpper) return false;
  if (access.waliKelasTargets.some((c) => c.trim().toUpperCase() === targetUpper)) {
    return true;
  }
  if (resolvedWali?.waliKelasId && access.userId && resolvedWali.waliKelasId === access.userId) {
    return true;
  }
  if (
    resolvedWali?.waliKelasName &&
    resolvedWali.waliKelasName !== 'Belum Ditentukan' &&
    access.userName &&
    resolvedWali.waliKelasName.trim().toLowerCase() === access.userName.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export async function getTeacherEReportAccess(params: {
  authUser?: string;
  authName?: string;
  authRole?: string;
}): Promise<TeacherEReportAccess> {
  const { authUser = '', authName = '', authRole = 'Guru' } = params;
  const adminRoles = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'];
  let userRole = authRole;
  let userName = authName || 'Guru';
  let userId = '';
  let nip: string | null = null;
  let jabatans: string[] = [];
  let waliKelasTargets: string[] = [];
  let kaprogTarget: string | null = null;

  if (authUser || authName) {
    const dbUser = await prisma.user.findFirst({
      where: {
        OR: [
          ...(authUser ? [{ username: { equals: authUser, mode: 'insensitive' as const } }] : []),
          ...(authName ? [{ name: { equals: authName, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: {
        id: true,
        name: true,
        role: true,
        nip: true,
        jabatan: true,
        waliKelasTarget: true,
        kaprogTarget: true,
      },
    });
    if (dbUser) {
      userId = dbUser.id;
      userName = dbUser.name;
      userRole = dbUser.role;
      nip = dbUser.nip || null;
      jabatans = parseJabatanList(dbUser.jabatan);
      waliKelasTargets = parseWaliKelasTargets(dbUser.waliKelasTarget);
      kaprogTarget = dbUser.kaprogTarget || null;
    }
  }

  const [managedClasses, dynamicTargets] = await Promise.all([
    getManagedClasses(),
    getDynamicClassTargets(),
  ]);

  // Sinkronkan fallback dari academic_classes jika User.waliKelasTarget belum berisi kelas tsb
  const managedOwned = managedClasses
    .filter(
      (c) =>
        (userId && c.waliKelasId === userId) ||
        (userName && c.waliKelas && c.waliKelas.trim().toLowerCase() === userName.trim().toLowerCase())
    )
    .map((c) => c.name);
  waliKelasTargets = Array.from(new Set([...waliKelasTargets, ...managedOwned]));

  const allSpecificClasses = Array.from(
    new Set([
      ...managedClasses.map((c) => c.name),
      ...dynamicTargets.filter((c) => c && !c.toLowerCase().startsWith('semua')),
    ])
  ).sort((a, b) => {
    const order = (name: string) => {
      if (/^(X|10)\b/i.test(name)) return 1;
      if (/^(XI|11)\b/i.test(name)) return 2;
      if (/^(XII|12)\b/i.test(name)) return 3;
      return 4;
    };
    const diff = order(a) - order(b);
    if (diff !== 0) return diff;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });

  const isSuperAdmin = adminRoles.includes(userRole);
  const isKepsek = jabatans.some((j) => j.toLowerCase() === 'kepala sekolah');
  const isWakasek = jabatans.some(
    (j) => j.toLowerCase() === 'wakil kurikulum' || j.toLowerCase() === 'wakil kesiswaan'
  );
  const isKaprog = jabatans.some((j) => j.toLowerCase() === 'kepala program keahlian');
  const isWaliKelas =
    jabatans.some((j) => j.toLowerCase() === 'wali kelas') || waliKelasTargets.length > 0;
  const isGuruBK = jabatans.some((j) => j.toLowerCase() === 'guru bk');
  const isPembinaEkskul = jabatans.some((j) => j.toLowerCase() === 'pembina ekstrakurikuler');

  // Modul E-Raport & Leger hanya aktif dan dapat diakses oleh Admin Utama dan Wali Kelas
  const isFullSchoolAccess = isSuperAdmin;

  let allowedClasses: string[] = [];
  if (isSuperAdmin) {
    allowedClasses = allSpecificClasses;
  } else if (isWaliKelas && waliKelasTargets.length > 0) {
    const allowedSet = new Set<string>(waliKelasTargets.map((wt) => wt.trim().toUpperCase()));
    allowedClasses = allSpecificClasses.filter((c) => allowedSet.has(c.trim().toUpperCase()));
    // Tambahkan kelas wali target jika belum masuk allSpecificClasses
    waliKelasTargets.forEach((wt) => {
      if (!allowedClasses.some((c) => c.trim().toUpperCase() === wt.trim().toUpperCase())) {
        allowedClasses.push(wt);
      }
    });
  }

  const hasEReportRole = isSuperAdmin || isWaliKelas;

  return {
    userId,
    userName,
    userRole,
    nip,
    jabatans,
    isSuperAdmin,
    isKepsek,
    isWakasek,
    isKaprog,
    kaprogTarget,
    isWaliKelas,
    waliKelasTargets,
    isGuruBK,
    isPembinaEkskul,
    isFullSchoolAccess,
    canEditWaliFields: hasEReportRole,
    canEditBKFields: hasEReportRole,
    canEditEkskulFields: hasEReportRole,
    canEditSettings: isSuperAdmin,
    editableBiodataClasses: isSuperAdmin ? allSpecificClasses : waliKelasTargets,
    allowedClasses,
    allClasses: allSpecificClasses,
  };
}

function isClassSubjectMatchingStudent(
  subject: { name: string; code: string },
  studentReligion: string
): boolean {
  return isSubjectMatchingStudentReligion(subject, studentReligion);
}

export async function buildClassEReportData(params: {
  className: string;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
  preloadedSettings?: EReportSettingsConfig;
  onlyBiodataFor?: {
    studentId?: string;
    studentName?: string;
    studentNis?: string;
  };
}) {
  const targetClass = (params.className || '').trim();
  const targetUpper = targetClass.toUpperCase();

  // Batch 1: metadata kelas, siswa kelas ini, mapel aktif, kop, jurusan & penandatangan
  const [
    settings,
    rankingConfig,
    printConfig,
    candidateStudents,
    allActiveSubjects,
    managedClasses,
    staffUsers,
    kopSuratConfig,
    jurusans,
  ] = await Promise.all([
    params.preloadedSettings ? Promise.resolve(params.preloadedSettings) : getEReportSettings(),
    getClassRankingConfig(targetClass),
    getClassPrintConfig(targetClass),
    prisma.user.findMany({
      where: {
        role: 'Siswa',
        status: 'Aktif',
        OR: [
          { studentClass: { equals: targetClass, mode: 'insensitive' } },
          { studentClass: null },
          { studentClass: '' },
        ],
      },
      select: {
        id: true,
        name: true,
        username: true,
        nisn: true,
        studentClass: true,
        religion: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.subject.findMany({
      where: { status: 'ACTIVE' },
      orderBy: [{ code: 'asc' }, { name: 'asc' }],
    }),
    getManagedClasses(),
    prisma.user.findMany({
      where: {
        role: { in: ['Guru', 'Super Admin', 'Admin Utama', 'ADMIN', 'Admin'] },
        status: 'Aktif',
      },
      select: {
        id: true,
        name: true,
        nip: true,
        jabatan: true,
        waliKelasTarget: true,
      },
    }),
    getKopSuratConfig(),
    ensureDefaultJurusans(),
  ]);

  const academicYear = params.academicYear || settings.academicYear;
  const semester = params.semester || settings.semester;

  // Resolusi Kepsek & Wali Kelas dari 1 query staffUsers + managedClasses tanpa query ulang
  const kepsekUser = staffUsers.find((u) => hasJabatan(u.jabatan, 'Kepala Sekolah'));
  const headmaster = kepsekUser
    ? { name: kepsekUser.name, nip: kepsekUser.nip || kopSuratConfig.headmasterNip || '' }
    : { name: kopSuratConfig.headmasterName, nip: kopSuratConfig.headmasterNip };

  let wali: { waliKelasId: string | null; waliKelasName: string; waliKelasNip: string | null } = {
    waliKelasId: null,
    waliKelasName: 'Belum Ditentukan',
    waliKelasNip: null,
  };
  const explicitWali = staffUsers.find(
    (g) =>
      parseWaliKelasTargets(g.waliKelasTarget).some((t) => t.toUpperCase() === targetUpper) &&
      (hasJabatan(g.jabatan, 'Wali Kelas') || parseWaliKelasTargets(g.waliKelasTarget).length > 0)
  );
  if (explicitWali) {
    wali = {
      waliKelasId: explicitWali.id,
      waliKelasName: explicitWali.name,
      waliKelasNip: explicitWali.nip || null,
    };
  } else {
    const cls = managedClasses.find((c) => c.name.trim().toUpperCase() === targetUpper);
    if (cls && (cls.waliKelasId || (cls.waliKelas && cls.waliKelas !== 'Belum Ditentukan'))) {
      const matchedGuru = staffUsers.find(
        (g) =>
          (cls.waliKelasId && g.id === cls.waliKelasId) ||
          (cls.waliKelas && g.name.trim().toLowerCase() === cls.waliKelas.trim().toLowerCase())
      );
      wali = matchedGuru
        ? {
            waliKelasId: matchedGuru.id,
            waliKelasName: matchedGuru.name,
            waliKelasNip: matchedGuru.nip || null,
          }
        : {
            waliKelasId: cls.waliKelasId || null,
            waliKelasName: cls.waliKelas || 'Belum Ditentukan',
            waliKelasNip: null,
          };
    }
  }

  // Fallback kelas HANYA jika ada siswa yang User.studentClass-nya kosong (umumnya 0 siswa)
  const unclassifiedStudents = candidateStudents.filter((st) => !(st.studentClass || '').trim());
  const fallbackClassMap: Record<string, string> = {};
  if (unclassifiedStudents.length > 0) {
    const unclassifiedNames = unclassifiedStudents.map((s) => s.name);
    const [attemptFallback, gradeFallback] = await Promise.all([
      prisma.examAttempt.findMany({
        where: { studentClass: { not: null }, studentName: { in: unclassifiedNames } },
        select: { studentName: true, studentNis: true, studentClass: true },
        orderBy: { startedAt: 'desc' },
      }),
      prisma.studentGrade.findMany({
        where: { studentName: { in: unclassifiedNames } },
        select: { studentName: true, studentNis: true, studentClass: true },
      }),
    ]);
    for (const ea of attemptFallback) {
      if (ea.studentClass) {
        if (ea.studentName && !fallbackClassMap[ea.studentName]) fallbackClassMap[ea.studentName] = ea.studentClass;
        if (ea.studentNis && !fallbackClassMap[ea.studentNis]) fallbackClassMap[ea.studentNis] = ea.studentClass;
      }
    }
    for (const sg of gradeFallback) {
      if (sg.studentClass) {
        if (sg.studentName && !fallbackClassMap[sg.studentName]) fallbackClassMap[sg.studentName] = sg.studentClass;
        if (sg.studentNis && !fallbackClassMap[sg.studentNis]) fallbackClassMap[sg.studentNis] = sg.studentClass;
      }
    }
  }

  const classStudents = candidateStudents.filter((st) => {
    const resolvedClass =
      st.studentClass ||
      fallbackClassMap[st.name] ||
      (st.nisn ? fallbackClassMap[st.nisn] : '') ||
      fallbackClassMap[st.username] ||
      '';
    return resolvedClass.trim().toUpperCase() === targetUpper;
  });

  // Saring mata pelajaran yang relevan untuk kelas ini & urutkan sesuai struktur Kurikulum Merdeka SMK
  const classSubjects = allActiveSubjects
    .filter((s) => isClassTargetMatch(s.classTarget, targetClass))
    .sort((a, b) => {
      const grpA = classifyKurmerSubjectGroup(a.name, a.category);
      const grpB = classifyKurmerSubjectGroup(b.name, b.category);
      if (grpA.sortOrder !== grpB.sortOrder) return grpA.sortOrder - grpB.sortOrder;
      return (a.name || a.code).localeCompare(b.name || b.code);
    });

  // Optimasi Hemat Kuota DB: tarik biodata & PPDB HANYA untuk siswa kelas ini (atau 1 siswa di Portal Siswa)
  const biodataScopeStudents = params.onlyBiodataFor
    ? classStudents.filter((st) => {
        const fId = (params.onlyBiodataFor?.studentId || '').trim();
        const fNis = (params.onlyBiodataFor?.studentNis || '').trim().toLowerCase();
        const fName = (params.onlyBiodataFor?.studentName || '').trim().toLowerCase();
        return (
          (fId && st.id === fId) ||
          (fNis && ((st.nisn || '').trim().toLowerCase() === fNis || st.username.trim().toLowerCase() === fNis)) ||
          (fName && st.name.trim().toLowerCase() === fName)
        );
      })
    : classStudents;

  const candidateBiodataKeys = Array.from(
    new Set(
      biodataScopeStudents.flatMap((st) => {
        const keys = [
          `student_biodata_uid_${st.id}`,
          `student_biodata_name_${st.name.trim().toLowerCase().replace(/\s+/g, '_')}`,
        ];
        if (st.nisn && st.nisn.trim()) {
          keys.push(`student_biodata_nisn_${st.nisn.trim().toLowerCase()}`);
        }
        return keys;
      })
    )
  );

  const candidatePpdbNisns = Array.from(
    new Set(
      biodataScopeStudents
        .map((st) => (st.nisn || '').trim())
        .filter(Boolean)
    )
  );
  const candidatePpdbNames = Array.from(
    new Set(
      biodataScopeStudents
        .map((st) => st.name.trim())
        .filter(Boolean)
    )
  );

  const classSubjectIds = classSubjects.map((s) => s.id);
  const classStudentIds = classStudents.map((s) => s.id);
  const classStudentNames = classStudents.map((s) => s.name);
  const classStudentNisList = Array.from(
    new Set(
      classStudents
        .flatMap((s) => [s.nisn, s.username])
        .filter((v): v is string => Boolean(v && v.trim()))
    )
  );
  const competencySettingKeys = classSubjectIds.map((id) => `subject_competency_${id}`);

  // Batch 2: tarik nilai, rapor, TP/capaian kompetensi, biodata & PPDB HANYA untuk siswa & mapel kelas ini
  const [
    rawAllGrades,
    savedReports,
    competencySettings,
    biodataSettings,
    ppdbApplicants,
  ] = await Promise.all([
    classSubjectIds.length > 0 && classStudents.length > 0
      ? prisma.studentGrade.findMany({
          where: {
            subjectId: { in: classSubjectIds },
            OR: [
              { studentClass: { equals: targetClass, mode: 'insensitive' } },
              ...(classStudentIds.length > 0 ? [{ studentId: { in: classStudentIds } }] : []),
              ...(classStudentNames.length > 0 ? [{ studentName: { in: classStudentNames } }] : []),
              ...(classStudentNisList.length > 0 ? [{ studentNis: { in: classStudentNisList } }] : []),
            ],
          },
        })
      : Promise.resolve([]),
    classStudents.length > 0
      ? prisma.studentEReport.findMany({
          where: {
            academicYear,
            semester,
            OR: [
              { studentClass: { equals: targetClass, mode: 'insensitive' } },
              ...(classStudentIds.length > 0 ? [{ studentId: { in: classStudentIds } }] : []),
              ...(classStudentNames.length > 0 ? [{ studentName: { in: classStudentNames } }] : []),
            ],
          },
        })
      : Promise.resolve([]),
    competencySettingKeys.length > 0
      ? prisma.setting.findMany({
          where: { key: { in: competencySettingKeys } },
          select: { key: true, value: true },
        })
      : Promise.resolve([]),
    candidateBiodataKeys.length > 0
      ? prisma.setting.findMany({
          where: { key: { in: candidateBiodataKeys } },
          select: { key: true, value: true },
        })
      : Promise.resolve([]),
    candidatePpdbNisns.length > 0 || candidatePpdbNames.length > 0
      ? prisma.ppdbApplicant.findMany({
          where: {
            OR: [
              ...(candidatePpdbNisns.length > 0 ? [{ nisn: { in: candidatePpdbNisns } }] : []),
              ...candidatePpdbNames.map((n) => ({
                fullName: { equals: n, mode: 'insensitive' as const },
              })),
            ],
          },
          select: {
            nisn: true,
            fullName: true,
            birthInfo: true,
            gender: true,
            address: true,
            phone: true,
            previousSchool: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const { rows: allGrades } = await repairMisplacedCbtGradesInPlace(
    rawAllGrades,
    'Auto-Repair CBT → UAS'
  );

  const competencyBySubjectId = new Map<string, SubjectCompetencyConfig>();
  for (const row of competencySettings) {
    const subjId = row.key.replace(/^subject_competency_/, '');
    if (subjId) {
      competencyBySubjectId.set(subjId, parseCompetencyConfig(row.value));
    }
  }

  const biodataRawByKey = new Map<string, string>();
  for (const row of biodataSettings) {
    biodataRawByKey.set(row.key, row.value);
  }

  const ppdbByNisn = new Map<string, (typeof ppdbApplicants)[number]>();
  const ppdbByName = new Map<string, (typeof ppdbApplicants)[number]>();
  for (const p of ppdbApplicants) {
    if (p.nisn) ppdbByNisn.set(p.nisn.trim().toLowerCase(), p);
    if (p.fullName) ppdbByName.set(p.fullName.trim().toLowerCase(), p);
  }

  // Peta StudentGrade: subjectId -> list of grades
  const gradesBySubject = new Map<string, typeof allGrades>();
  for (const g of allGrades) {
    const list = gradesBySubject.get(g.subjectId) || [];
    list.push(g);
    gradesBySubject.set(g.subjectId, list);
  }

  // Peta StudentEReport tersimpan berdasarkan studentId / studentNis / studentName
  const reportByKey = new Map<string, (typeof savedReports)[number]>();
  for (const rep of savedReports) {
    if (rep.studentId) reportByKey.set(`id:${rep.studentId}`, rep);
    if (rep.studentNis) reportByKey.set(`nis:${rep.studentNis.toLowerCase()}`, rep);
    reportByKey.set(`name:${rep.studentName.trim().toLowerCase()}`, rep);
  }

  const defaultPhase = inferFaseFromClass(targetClass);
  const defaultPromo = getDefaultPromotionStatus(targetClass, semester);

  const studentRows: EReportStudentRow[] = classStudents.map((st) => {
    const studentNis = st.nisn || st.username;
    const studentReligion = st.religion || '-';
    const stNameLower = st.name.trim().toLowerCase();
    const stNisLower = studentNis.trim().toLowerCase();

    const relevantSubjects = classSubjects.filter((subj) =>
      isClassSubjectMatchingStudent(subj, st.religion || '')
    );

    const subjectItems: EReportSubjectGradeItem[] = relevantSubjects.map((subj) => {
      const subjGrades = gradesBySubject.get(subj.id) || [];
      const matchedGrade = subjGrades.find(
        (g) =>
          (g.studentId && g.studentId === st.id) ||
          (g.studentNis && g.studentNis.trim().toLowerCase() === stNisLower) ||
          g.studentName.trim().toLowerCase() === stNameLower
      );

      const assignment = Number(matchedGrade?.assignment) || 0;
      const midExam = Number(matchedGrade?.midExam) || 0;
      const finalExam = Number(matchedGrade?.finalExam) || 0;
      const isEvaluated = Boolean(matchedGrade && (assignment > 0 || midExam > 0 || finalExam > 0));
      const finalScore = isEvaluated ? computeSmartReportScore(assignment, midExam, finalExam) : 0;
      const kkm = subj.kkm || 75;
      const isPassed = isEvaluated ? finalScore >= kkm : false;
      const predicate = isEvaluated ? computeGradePredicate(finalScore) : '-';
      const cleanSubjectName = formatEReportSubjectDisplayName(subj.name);
      const compConfig = competencyBySubjectId.get(subj.id);
      const compOverride = resolveStudentCompetencyOverride(compConfig, st.id, st.name);
      const { text: description } = buildHybridCompetencyDescription({
        subjectName: cleanSubjectName,
        finalScore,
        kkm,
        isEvaluated,
        tpList: compConfig?.tpList,
        override: compOverride,
        customNotes: matchedGrade?.notes,
      });

      return {
        subjectId: subj.id,
        gradeId: matchedGrade?.id,
        code: subj.code,
        name: cleanSubjectName,
        category: classifyKurmerSubjectGroup(subj.name, subj.category).label,
        teacherName: subj.teacherName || 'Guru Pengampu',
        kkm,
        credits: subj.credits || 4,
        assignment,
        midExam,
        finalExam,
        finalScore,
        predicate,
        isEvaluated,
        isPassed,
        description,
        notes: matchedGrade?.notes || '',
      };
    });

    const evaluatedSubjects = subjectItems.filter((s) => s.isEvaluated);
    const totalScore = evaluatedSubjects.reduce((sum, s) => sum + s.finalScore, 0);
    const exactAverage = evaluatedSubjects.length > 0 ? totalScore / evaluatedSubjects.length : 0;
    const averageScore =
      evaluatedSubjects.length > 0 ? Math.round(exactAverage * 10) / 10 : 0;
    const passedCount = evaluatedSubjects.filter((s) => s.isPassed).length;

    const savedRep =
      reportByKey.get(`id:${st.id}`) ||
      reportByKey.get(`nis:${stNisLower}`) ||
      reportByKey.get(`name:${stNameLower}`);

    const matchedPpdb =
      (st.nisn ? ppdbByNisn.get(st.nisn.trim().toLowerCase()) : undefined) ||
      ppdbByName.get(stNameLower);
    const parsedBirth = matchedPpdb ? parsePpdbBirthInfo(matchedPpdb.birthInfo) : null;

    const ppdbPrefill: Partial<StudentBiodata> = {
      fullName: st.name,
      nisn: st.nisn || (matchedPpdb?.nisn || ''),
      religion: formatBiodataReligion(studentReligion),
      ...(matchedPpdb
        ? {
            birthPlace: parsedBirth?.birthPlace || '',
            birthDate: parsedBirth?.birthDate || '',
            gender: normalizeStudentGender(matchedPpdb.gender),
            studentAddress: matchedPpdb.address || '',
            studentPhone: matchedPpdb.phone || '',
            previousSchool: matchedPpdb.previousSchool || '',
            parentsAddress: matchedPpdb.address || '',
          }
        : {}),
    };

    const rawBiodata =
      biodataRawByKey.get(`student_biodata_uid_${st.id}`) ||
      (st.nisn ? biodataRawByKey.get(`student_biodata_nisn_${st.nisn.trim().toLowerCase()}`) : undefined) ||
      biodataRawByKey.get(`student_biodata_name_${stNameLower.replace(/\s+/g, '_')}`);

    const biodata = parseStudentBiodata(rawBiodata, ppdbPrefill);
    const biodataCompletion = computeBiodataCompletion(biodata, Boolean(rawBiodata));

    return {
      studentKey: st.id,
      studentId: st.id,
      studentName: st.name,
      studentSchoolNis: biodata.nis || '',
      studentNis,
      studentClass: targetClass,
      studentReligion,
      academicYear,
      semester,
      phase: savedRep?.phase || defaultPhase,
      sickDays: savedRep?.sickDays ?? 0,
      permitDays: savedRep?.permitDays ?? 0,
      absentDays: savedRep?.absentDays ?? 0,
      attitudeSpiritual: savedRep?.attitudeSpiritual || 'Baik',
      attitudeSocial: savedRep?.attitudeSocial || 'Baik',
      homeroomNotes: savedRep?.homeroomNotes || '',
      extracurriculars: parseExtracurriculars(savedRep?.extracurriculars),
      achievements: parseAchievements(savedRep?.achievements),
      pklNotes: savedRep?.pklNotes || '',
      pklItems: parsePklItems(savedRep?.pklNotes),
      p5Projects: parseP5Projects(savedRep?.p5Projects),
      biodata,
      ppdbPrefill,
      biodataCompletion,
      promotionStatus: savedRep?.promotionStatus || defaultPromo,
      isPublishedToStudent: Boolean(savedRep?.isPublishedToStudent),
      publishedAt: savedRep?.publishedAt ? savedRep.publishedAt.toISOString() : null,
      updatedBy: savedRep?.updatedBy || null,
      subjects: subjectItems,
      averageScore,
      totalScore,
      exactAverage,
      totalEvaluated: evaluatedSubjects.length,
      passedCount,
      rank: 0,
    };
  });

  // Hitung peringkat (ranking) kelas unik (1, 2, 3, ...) tanpa angka kembar
  assignUniqueClassRanks(studentRows);

  const signatories: EReportSignatoryInfo = {
    waliKelasId: wali.waliKelasId,
    waliKelasName: wali.waliKelasName,
    waliKelasNip: wali.waliKelasNip,
    headmasterName: headmaster.name,
    headmasterNip: headmaster.nip,
  };

  return {
    className: targetClass,
    settings: { ...settings, academicYear, semester },
    rankingConfig,
    printConfig,
    signatories,
    kopSuratConfig,
    jurusans,
    subjects: classSubjects.map((s) => {
      const grp = classifyKurmerSubjectGroup(s.name, s.category);
      return {
        id: s.id,
        code: s.code,
        name: formatEReportSubjectDisplayName(s.name),
        category: grp.label,
        groupCode: grp.code,
        kkm: s.kkm,
        credits: s.credits,
        teacherName: s.teacherName || 'Guru Pengampu',
      };
    }),
    students: studentRows,
  };
}

export async function buildSingleStudentEReport(params: {
  studentId?: string;
  studentName: string;
  studentNis?: string;
  studentClass: string;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
}) {
  const classData = await buildClassEReportData({
    className: params.studentClass,
    academicYear: params.academicYear,
    semester: params.semester,
    onlyBiodataFor: {
      studentId: params.studentId,
      studentName: params.studentName,
      studentNis: params.studentNis,
    },
  });

  const targetId = (params.studentId || '').trim();
  const targetNis = (params.studentNis || '').trim().toLowerCase();
  const targetName = (params.studentName || '').trim().toLowerCase();

  const student =
    classData.students.find(
      (st) =>
        (targetId && st.studentId === targetId) ||
        (targetNis && st.studentNis.trim().toLowerCase() === targetNis) ||
        (targetName && st.studentName.trim().toLowerCase() === targetName)
    ) || null;

  return {
    student,
    signatories: classData.signatories,
    settings: classData.settings,
    rankingConfig: classData.rankingConfig,
    printConfig: classData.printConfig,
    kopSuratConfig: classData.kopSuratConfig,
    jurusanName: resolveJurusanNameForClass(classData.className, classData.jurusans),
    totalClassStudents: classData.students.length,
  };
}
