'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  AchievementItem,
  PklItem,
  KokurikulerItem,
  StudentBiodata,
  KOKURIKULER_ACTIVITY_TYPES,
  KOKURIKULER_DIMENSION_OPTIONS,
  KOKURIKULER_LEVEL_OPTIONS,
  DEFAULT_KOKURIKULER_TEMPLATES,
  EReportSettingsConfig,
  EReportRankingConfig,
  DEFAULT_ERAPORT_RANKING,
  DEFAULT_ERAPORT_PRINT_CONFIG,
  EReportPrintConfig,
  EREPORT_PAPER_SPECS,
  EREPORT_MARGIN_SPECS,
  buildEReportPageCss,
  RANKING_LIMIT_PRESETS,
  formatRankingLimitLabel,
  isRankVisible,
  EReportSignatoryInfo,
  EReportStudentRow,
  ExtracurricularItem,
  HOMEROOM_NOTE_TEMPLATES,
  PROMOTION_STATUS_OPTIONS,
  computeBiodataCompletion,
  computePklFinalScore,
  computeStudentPklSummary,
  formatPromotionStatusLabel,
  generateKokurikulerDescription,
  generatePklDescription,
  normalizeKokurikulerLevel,
  normalizePklItem,
  resolveJurusanNameForClass,
  serializePklItems,
} from '@/lib/eraport-types';
import {
  formatTeacherIdentityBadge,
  formatTeacherIdentityPrint,
} from '@/lib/teacher-positions';
import {
  formatShortSubjectName,
  formatShortTeacherName,
} from '@/lib/subject-code';
import { parseSusulanGradeNote } from '@/lib/cbt-susulan';
import type { TeacherEReportAccess } from '@/lib/eraport-service';
import type { KopSuratConfig } from '@/app/admin/settings/types';
import {
  SaveEReportInput,
  SaveStudentBiodataInput,
  batchSaveClassBiodataAction,
  batchSaveClassEReportsAction,
  batchSaveClassPklAction,
  getClassEReportFast,
  saveClassRankingConfigAction,
  saveClassPrintConfigAction,
  saveEReportSettingsAction,
  saveStudentBiodataAction,
  saveStudentEReportAction,
  syncClassCbtGradesToEReportAction,
  togglePublishClassEReportsAction,
} from './actions';
import ERaportDocumentView from '@/components/eraport/ERaportDocumentView';
import ERaportPrintControlsBar from '@/components/eraport/ERaportPrintControlsBar';
import PklBatchManagerModal from '@/components/eraport/PklBatchManagerModal';
import StudentBiodataPanel from '@/components/eraport/StudentBiodataPanel';
import {
  CbtOfficialKopSurat,
  CbtOfficialSignatures,
  CbtPrintModalWrapper,
} from '@/components/cbt/CbtOfficialPrintComponents';

interface ClassSubjectHeader {
  id: string;
  code: string;
  name: string;
  category: string;
  groupCode?: 'A' | 'B';
  kkm: number;
  credits: number;
  teacherName: string;
}

interface ClassEReportData {
  className: string;
  settings: EReportSettingsConfig;
  rankingConfig?: EReportRankingConfig;
  printConfig?: EReportPrintConfig;
  signatories: EReportSignatoryInfo;
  kopSuratConfig: KopSuratConfig;
  jurusans: { code?: string | null; name: string; fullName?: string | null }[];
  subjects: ClassSubjectHeader[];
  students: EReportStudentRow[];
}

interface ERaportClientProps {
  access: TeacherEReportAccess;
  classData: ClassEReportData | null;
  defaultSettings: EReportSettingsConfig;
  selectedClass: string;
  selectedYear: string;
  selectedSemester: 'Ganjil' | 'Genap';
  initialTab: 'leger' | 'input' | 'biodata' | 'cetak' | 'pengaturan';
}

const ACADEMIC_YEAR_OPTIONS = ['2024/2025', '2025/2026', '2026/2027', '2027/2028'];

export default function ERaportClient({
  access,
  classData: initialClassData,
  defaultSettings,
  selectedClass: initialClass,
  selectedYear: initialYear,
  selectedSemester: initialSemester,
  initialTab,
}: ERaportClientProps) {
  const [isPending, startTransition] = useTransition();

  const [classData, setClassData] = useState<ClassEReportData | null>(initialClassData);
  const [selectedClass, setSelectedClass] = useState(initialClass);
  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [selectedSemester, setSelectedSemester] = useState<'Ganjil' | 'Genap'>(initialSemester);
  const [isLoadingClass, setIsLoadingClass] = useState(false);
  const [isRefreshingCached, setIsRefreshingCached] = useState(false);

  const [activeTab, setActiveTab] = useState<'leger' | 'input' | 'biodata' | 'cetak' | 'pengaturan'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [legerGroupFilter, setLegerGroupFilter] = useState<'ALL' | 'A' | 'B'>('ALL');
  const [showComponentBreakdown, setShowComponentBreakdown] = useState(true);
  const [isRefreshingLeger, setIsRefreshingLeger] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showSyncCbtConfirm, setShowSyncCbtConfirm] = useState(false);

  const classCacheRef = useRef<Record<string, ClassEReportData>>({});
  const latestNavReqRef = useRef<number>(0);

  // State editable draft untuk setiap siswa
  const [studentEdits, setStudentEdits] = useState<Record<string, EReportStudentRow>>(() => {
    const map: Record<string, EReportStudentRow> = {};
    (initialClassData?.students || []).forEach((st) => {
      map[st.studentKey] = st;
    });
    return map;
  });

  const [selectedStudentKey, setSelectedStudentKey] = useState<string>(
    initialClassData?.students[0]?.studentKey || ''
  );

  // Pengaturan Semester Form State
  const [settingsForm, setSettingsForm] = useState<EReportSettingsConfig>({
    academicYear: defaultSettings.academicYear,
    semester: defaultSettings.semester,
    reportCity: defaultSettings.reportCity,
    reportDate: defaultSettings.reportDate,
    reportMode: defaultSettings.reportMode === 'hybrid' ? 'hybrid' : 'kurmer',
  });

  // Pengaturan Peringkat Kelas (persisted per kelas)
  const [rankingConfig, setRankingConfig] = useState<EReportRankingConfig>(
    initialClassData?.rankingConfig || DEFAULT_ERAPORT_RANKING
  );
  const [isSavingRanking, setIsSavingRanking] = useState(false);
  const [customRankInput, setCustomRankInput] = useState<string>(
    String((initialClassData?.rankingConfig?.limit ?? DEFAULT_ERAPORT_RANKING.limit) || '')
  );
  const [printConfig, setPrintConfig] = useState<EReportPrintConfig>(
    initialClassData?.printConfig || DEFAULT_ERAPORT_PRINT_CONFIG
  );
  const [isSavingPrintConfig, setIsSavingPrintConfig] = useState(false);

  // Sinkronkan draft map & pengaturan saat props SSR dari server berubah
  const [syncedInitialClassData, setSyncedInitialClassData] = useState(initialClassData);
  if (initialClassData !== syncedInitialClassData) {
    setSyncedInitialClassData(initialClassData);
    setClassData(initialClassData);
    setSelectedClass(initialClass);
    setSelectedYear(initialYear);
    setSelectedSemester(initialSemester);
    setIsLoadingClass(false);
    setIsRefreshingCached(false);
    const nextRank = initialClassData?.rankingConfig || DEFAULT_ERAPORT_RANKING;
    setRankingConfig(nextRank);
    setCustomRankInput(nextRank.limit > 0 ? String(nextRank.limit) : '');
    const fresh: Record<string, EReportStudentRow> = {};
    (initialClassData?.students || []).forEach((st) => {
      fresh[st.studentKey] = st;
    });
    setStudentEdits(fresh);
    setSelectedStudentKey((prev) => {
      if (prev && fresh[prev]) return prev;
      return initialClassData?.students[0]?.studentKey || '';
    });
  }

  // Simpan kelas aktif ke cache memori sesi & preload 1-2 kelas lain di background agar pindah kelas instan 0ms
  const buildCacheKey = (cls: string, yr: string, sem: 'Ganjil' | 'Genap') =>
    `${cls.trim().toUpperCase()}::${yr.trim()}::${sem}`;

  useEffect(() => {
    if (classData && selectedClass) {
      classCacheRef.current[buildCacheKey(selectedClass, selectedYear, selectedSemester)] = classData;
    }
  }, [classData, selectedClass, selectedYear, selectedSemester]);

  const classOptions = useMemo(() => {
    return access.isFullSchoolAccess ? access.allClasses : access.allowedClasses;
  }, [access]);

  useEffect(() => {
    if (!selectedClass || classOptions.length <= 1) return;
    const idx = classOptions.findIndex(
      (c) => c.trim().toUpperCase() === selectedClass.trim().toUpperCase()
    );
    const orderedCandidates =
      idx >= 0
        ? [classOptions[idx + 1], classOptions[idx + 2], classOptions[idx - 1]]
        : classOptions.slice(0, 2);
    const nextCandidates = Array.from(new Set(orderedCandidates.filter(Boolean))).slice(0, 2);

    const timer = setTimeout(() => {
      nextCandidates.forEach(async (cand) => {
        const key = buildCacheKey(cand, selectedYear, selectedSemester);
        if (classCacheRef.current[key]) return;
        const res = await getClassEReportFast({
          className: cand,
          academicYear: selectedYear,
          semester: selectedSemester,
        });
        if (res?.success && res.classData && !classCacheRef.current[key]) {
          classCacheRef.current[key] = res.classData as ClassEReportData;
        }
      });
    }, 350);

    return () => clearTimeout(timer);
  }, [selectedClass, selectedYear, selectedSemester, classOptions]);

  const [syncedDefaultSettings, setSyncedDefaultSettings] = useState(defaultSettings);
  if (defaultSettings !== syncedDefaultSettings) {
    setSyncedDefaultSettings(defaultSettings);
    setSettingsForm({
      academicYear: defaultSettings.academicYear,
      semester: defaultSettings.semester,
      reportCity: defaultSettings.reportCity,
      reportDate: defaultSettings.reportDate,
      reportMode: defaultSettings.reportMode === 'hybrid' ? 'hybrid' : 'kurmer',
    });
  }

  // Pastikan selectedStudentKey valid ketika berpindah kelas
  const mergedStudents = useMemo(() => {
    return (classData?.students || []).map((st) => studentEdits[st.studentKey] || st);
  }, [classData?.students, studentEdits]);

  const activeStudent = useMemo(() => {
    if (mergedStudents.length === 0) return null;
    return (
      mergedStudents.find((s) => s.studentKey === selectedStudentKey) || mergedStudents[0]
    );
  }, [mergedStudents, selectedStudentKey]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mergedStudents;
    return mergedStudents.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        (s.studentNis || '').toLowerCase().includes(q)
    );
  }, [mergedStudents, searchQuery]);

  const legerSubjects = useMemo(() => {
    const all = (classData?.subjects || []).map((s) => ({
      ...s,
      resolvedGroup: s.groupCode || (s.category.startsWith('A.') ? 'A' : 'B'),
      shortName: formatShortSubjectName(s.name),
      shortTeacher: formatShortTeacherName(s.teacherName),
    }));
    if (legerGroupFilter === 'ALL') return all;
    return all.filter((s) => s.resolvedGroup === legerGroupFilter);
  }, [classData?.subjects, legerGroupFilter]);

  const legerGroupCounts = useMemo(() => {
    const all = classData?.subjects || [];
    const groupA = all.filter((s) => (s.groupCode || (s.category.startsWith('A.') ? 'A' : 'B')) === 'A').length;
    const groupB = all.length - groupA;
    return { total: all.length, groupA, groupB };
  }, [classData?.subjects]);

  const legerSubjectStats = useMemo(() => {
    const statsMap: Record<string, { average: number; evaluated: number; passed: number; applicable: number }> = {};
    for (const subj of legerSubjects) {
      let sum = 0;
      let evaluated = 0;
      let passed = 0;
      let applicable = 0;
      for (const st of filteredStudents) {
        const item = st.subjects.find((s) => s.subjectId === subj.id);
        if (!item) continue;
        applicable++;
        if (item.isEvaluated) {
          evaluated++;
          sum += item.finalScore;
          if (item.isPassed) passed++;
        }
      }
      statsMap[subj.id] = {
        average: evaluated > 0 ? Math.round((sum / evaluated) * 10) / 10 : 0,
        evaluated,
        passed,
        applicable,
      };
    }
    return statsMap;
  }, [legerSubjects, filteredStudents]);

  const classKpi = useMemo(() => {
    const evaluatedStudents = mergedStudents.filter((s) => s.totalEvaluated > 0);
    const avgClass =
      evaluatedStudents.length > 0
        ? Math.round(
            (evaluatedStudents.reduce((acc, s) => acc + s.averageScore, 0) / evaluatedStudents.length) * 10
          ) / 10
        : 0;
    const publishedCount = mergedStudents.filter((s) => s.isPublishedToStudent).length;
    const allPassedCount = mergedStudents.filter(
      (s) => s.subjects.length > 0 && s.totalEvaluated > 0 && s.passedCount === s.totalEvaluated
    ).length;
    return {
      totalStudents: mergedStudents.length,
      avgClass,
      publishedCount,
      allPassedCount,
    };
  }, [mergedStudents]);

  // Modal Print State
  const [showLegerPrintModal, setShowLegerPrintModal] = useState(false);
  const [showRaportPrintModal, setShowRaportPrintModal] = useState(false);
  const [showPklBatchModal, setShowPklBatchModal] = useState(false);
  const [printMode, setPrintMode] = useState<'single' | 'batch'>('single');
  const [includeBiodataOnPrint, setIncludeBiodataOnPrint] = useState(true);

  // Hak edit Biodata & NIS: Admin Utama dan Wali Kelas resmi kelas terpilih
  const canEditThisClassBiodata = useMemo(() => {
    if (access.isSuperAdmin) return true;
    const targetUpper = (selectedClass || '').trim().toUpperCase();
    if (!targetUpper) return false;
    if (access.waliKelasTargets.some((c) => c.trim().toUpperCase() === targetUpper)) {
      return true;
    }
    if (classData?.signatories?.waliKelasId && access.userId) {
      if (classData.signatories.waliKelasId === access.userId) return true;
    }
    if (
      classData?.signatories?.waliKelasName &&
      classData.signatories.waliKelasName !== 'Belum Ditentukan' &&
      access.userName &&
      classData.signatories.waliKelasName.trim().toLowerCase() ===
        access.userName.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  }, [selectedClass, access, classData]);

  const jurusanName = useMemo(() => {
    if (!classData) return 'Program Keahlian Terpadu';
    return resolveJurusanNameForClass(classData.className, classData.jurusans);
  }, [classData]);

  const dirtyDraftKeysRef = useRef<Set<string>>(new Set());

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const applyClassSnapshot = (data: ClassEReportData) => {
    setClassData(data);
    const nextRank = data.rankingConfig || DEFAULT_ERAPORT_RANKING;
    setRankingConfig(nextRank);
    setCustomRankInput(nextRank.limit > 0 ? String(nextRank.limit) : '');
    setPrintConfig(data.printConfig || DEFAULT_ERAPORT_PRINT_CONFIG);
    const fresh: Record<string, EReportStudentRow> = {};
    (data.students || []).forEach((st) => {
      fresh[st.studentKey] = st;
    });
    setStudentEdits(fresh);
    setSelectedStudentKey((prev) => {
      if (prev && fresh[prev]) return prev;
      return data.students[0]?.studentKey || '';
    });
  };

  const applyFreshClassDataPreservingDrafts = (data: ClassEReportData, hasLocalDraft: boolean) => {
    if (!hasLocalDraft) {
      applyClassSnapshot(data);
      return;
    }
    setClassData(data);
    const nextRank = data.rankingConfig || DEFAULT_ERAPORT_RANKING;
    setRankingConfig(nextRank);
    setCustomRankInput(nextRank.limit > 0 ? String(nextRank.limit) : '');
    setPrintConfig(data.printConfig || DEFAULT_ERAPORT_PRINT_CONFIG);
    setStudentEdits((prev) => {
      const next: Record<string, EReportStudentRow> = {};
      (data.students || []).forEach((freshSt) => {
        const draft = prev[freshSt.studentKey];
        if (!draft) {
          next[freshSt.studentKey] = freshSt;
          return;
        }
        // Selalu perbarui nilai mapel & ranking dari DB sementara draft input Wali Kelas tetap utuh
        next[freshSt.studentKey] = {
          ...draft,
          subjects: freshSt.subjects,
          averageScore: freshSt.averageScore,
          exactAverage: freshSt.exactAverage,
          totalScore: freshSt.totalScore,
          totalEvaluated: freshSt.totalEvaluated,
          passedCount: freshSt.passedCount,
          rank: freshSt.rank,
          isPublishedToStudent: freshSt.isPublishedToStudent,
        };
      });
      return next;
    });
  };

  const lastAutoSyncAtRef = useRef<number>(0);

  const reloadActiveClassData = async (
    targetCls = selectedClass,
    targetYr = selectedYear,
    targetSem = selectedSemester,
    preserveLocalDraft = false
  ) => {
    if (!targetCls) return;
    const key = buildCacheKey(targetCls, targetYr, targetSem);
    const res = await getClassEReportFast({
      className: targetCls,
      academicYear: targetYr,
      semester: targetSem,
    });
    if (res?.success && res.classData) {
      const freshData = res.classData as ClassEReportData;
      classCacheRef.current[key] = freshData;
      if (!preserveLocalDraft) {
        dirtyDraftKeysRef.current.delete(key);
      }
      if (
        buildCacheKey(selectedClass, selectedYear, selectedSemester) === key
      ) {
        applyFreshClassDataPreservingDrafts(
          freshData,
          preserveLocalDraft && dirtyDraftKeysRef.current.has(key)
        );
      }
    }
  };

  // Segarkan otomatis nilai mapel dari DB saat tab E-Raport kembali aktif agar selalu sinkron sebelum & sesudah relog
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!selectedClass || isPending || isLoadingClass) return;
      const now = Date.now();
      if (now - lastAutoSyncAtRef.current < 5000) return;
      lastAutoSyncAtRef.current = now;
      void reloadActiveClassData(selectedClass, selectedYear, selectedSemester, true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [selectedClass, selectedYear, selectedSemester, isPending, isLoadingClass]);

  const navigateWithParams = async (
    nextClass: string,
    nextYear: string,
    nextSem: 'Ganjil' | 'Genap',
    nextTab?: string
  ) => {
    const cleanClass = nextClass.trim();
    if (nextTab) {
      setActiveTab(nextTab as typeof activeTab);
    }

    if (
      cleanClass === selectedClass &&
      nextYear === selectedYear &&
      nextSem === selectedSemester
    ) {
      return;
    }

    // Simpan draft yang belum tersimpan untuk kelas sebelumnya di cache memori sesi
    if (classData && selectedClass) {
      const prevKey = buildCacheKey(selectedClass, selectedYear, selectedSemester);
      classCacheRef.current[prevKey] = {
        ...classData,
        students: (classData.students || []).map((st) => studentEdits[st.studentKey] || st),
      };
    }

    const reqId = ++latestNavReqRef.current;
    setSelectedClass(cleanClass);
    setSelectedYear(nextYear);
    setSelectedSemester(nextSem);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams();
      if (cleanClass) params.set('kelas', cleanClass);
      if (nextYear) params.set('tahun', nextYear);
      if (nextSem) params.set('semester', nextSem);
      if (nextTab || activeTab) params.set('tab', nextTab || activeTab);
      window.history.replaceState(null, '', `/portal/guru/eraport?${params.toString()}`);
    }

    if (!cleanClass) return;

    const targetKey = buildCacheKey(cleanClass, nextYear, nextSem);
    const cached = classCacheRef.current[targetKey];
    if (cached) {
      applyClassSnapshot(cached);
      setIsLoadingClass(false);
      setIsRefreshingCached(true);
    } else {
      setClassData(null);
      setStudentEdits({});
      setSelectedStudentKey('');
      setIsLoadingClass(true);
      setIsRefreshingCached(false);
    }

    try {
      const res = await getClassEReportFast({
        className: cleanClass,
        academicYear: nextYear,
        semester: nextSem,
      });
      if (latestNavReqRef.current !== reqId) return;

      if (res?.error) {
        showFeedback('error', res.error);
      } else if (res?.classData) {
        const freshData = res.classData as ClassEReportData;
        classCacheRef.current[targetKey] = freshData;
        applyFreshClassDataPreservingDrafts(
          freshData,
          Boolean(cached && dirtyDraftKeysRef.current.has(targetKey))
        );
      }
    } catch {
      if (latestNavReqRef.current === reqId) {
        showFeedback('error', `Gagal memuat data E-Raport kelas ${cleanClass}.`);
      }
    } finally {
      if (latestNavReqRef.current === reqId) {
        setIsLoadingClass(false);
        setIsRefreshingCached(false);
      }
    }
  };

  const updateStudentField = <K extends keyof EReportStudentRow>(
    studentKey: string,
    field: K,
    value: EReportStudentRow[K]
  ) => {
    if (selectedClass) {
      dirtyDraftKeysRef.current.add(buildCacheKey(selectedClass, selectedYear, selectedSemester));
    }
    setStudentEdits((prev) => {
      const existing = prev[studentKey] || mergedStudents.find((s) => s.studentKey === studentKey);
      if (!existing) return prev;
      return {
        ...prev,
        [studentKey]: {
          ...existing,
          [field]: value,
        },
      };
    });
  };

  const handleUpdateBiodata = (studentKey: string, nextBiodata: StudentBiodata) => {
    if (selectedClass) {
      dirtyDraftKeysRef.current.add(buildCacheKey(selectedClass, selectedYear, selectedSemester));
    }
    setStudentEdits((prev) => {
      const existing = prev[studentKey] || mergedStudents.find((s) => s.studentKey === studentKey);
      if (!existing) return prev;
      return {
        ...prev,
        [studentKey]: {
          ...existing,
          studentSchoolNis: nextBiodata.nis || '',
          biodata: nextBiodata,
          biodataCompletion: computeBiodataCompletion(
            nextBiodata,
            existing.biodataCompletion?.isSaved || false
          ),
        },
      };
    });
  };

  const handleUpdateAllStudentsBiodata = (
    updater: (list: EReportStudentRow[]) => EReportStudentRow[]
  ) => {
    const updatedList = updater(mergedStudents);
    setStudentEdits((prev) => {
      const next = { ...prev };
      updatedList.forEach((st) => {
        next[st.studentKey] = st;
      });
      return next;
    });
  };

  const toSaveBiodataInput = (st: EReportStudentRow): SaveStudentBiodataInput => ({
    studentId: st.studentId,
    studentName: st.studentName,
    studentNis: st.biodata?.nisn || st.studentNis,
    studentClass: st.studentClass,
    biodata: st.biodata,
  });

  const handleSaveSingleBiodata = (st: EReportStudentRow) => {
    startTransition(async () => {
      const res = await saveStudentBiodataAction(toSaveBiodataInput(st));
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        if (res.biodata) {
          setStudentEdits((prev) => ({
            ...prev,
            [st.studentKey]: {
              ...st,
              studentSchoolNis: res.biodata!.nis || '',
              biodata: res.biodata!,
              biodataCompletion: computeBiodataCompletion(res.biodata!, true),
            },
          }));
        }
        showFeedback('success', res.message || `Biodata ${st.studentName} berhasil disimpan.`);
        void reloadActiveClassData();
      }
    });
  };

  const handleSaveAllBiodata = () => {
    if (!selectedClass || mergedStudents.length === 0) return;
    startTransition(async () => {
      const res = await batchSaveClassBiodataAction({
        className: selectedClass,
        rows: mergedStudents.map(toSaveBiodataInput),
      });
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        setStudentEdits((prev) => {
          const next = { ...prev };
          mergedStudents.forEach((st) => {
            next[st.studentKey] = {
              ...st,
              biodataCompletion: computeBiodataCompletion(st.biodata, true),
            };
          });
          return next;
        });
        showFeedback('success', res.message || `Biodata seluruh siswa kelas ${selectedClass} berhasil disimpan.`);
        void reloadActiveClassData();
      }
    });
  };

  const toSaveInput = (st: EReportStudentRow): SaveEReportInput => ({
    studentId: st.studentId,
    studentName: st.studentName,
    studentNis: st.studentNis,
    studentClass: st.studentClass,
    academicYear: selectedYear,
    semester: selectedSemester,
    phase: st.phase,
    sickDays: Number(st.sickDays) || 0,
    permitDays: Number(st.permitDays) || 0,
    absentDays: Number(st.absentDays) || 0,
    attitudeSpiritual: st.attitudeSpiritual || 'Baik',
    attitudeSocial: st.attitudeSocial || 'Baik',
    homeroomNotes: st.homeroomNotes || '',
    extracurriculars: st.extracurriculars || [],
    achievements: st.achievements || [],
    pklNotes: st.pklItems && st.pklItems.length > 0 ? serializePklItems(st.pklItems) : st.pklNotes || '',
    pklItems: st.pklItems || [],
    p5Projects: st.p5Projects || [],
    promotionStatus: st.promotionStatus,
    isPublishedToStudent: Boolean(st.isPublishedToStudent),
  });

  const handleApplyKokurikulerTemplateToClass = () => {
    if (!mergedStudents.length) return;
    if (selectedClass) {
      dirtyDraftKeysRef.current.add(buildCacheKey(selectedClass, selectedYear, selectedSemester));
    }
    setStudentEdits((prev) => {
      const next = { ...prev };
      mergedStudents.forEach((st) => {
        const existing = next[st.studentKey] || st;
        next[st.studentKey] = {
          ...existing,
          p5Projects:
            existing.p5Projects && existing.p5Projects.length > 0
              ? existing.p5Projects
              : DEFAULT_KOKURIKULER_TEMPLATES.map((t) => ({ ...t })),
        };
      });
      return next;
    });
    showFeedback(
      'success',
      `Template Kokurikuler diterapkan ke siswa kelas ${selectedClass}. Jangan lupa klik "Simpan Semua Perubahan Kelas".`
    );
  };

  const handleSaveSingleStudent = (st: EReportStudentRow) => {
    startTransition(async () => {
      const res = await saveStudentEReportAction(toSaveInput(st));
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        const serializedPkl =
          st.pklItems && st.pklItems.length > 0 ? serializePklItems(st.pklItems) : st.pklNotes || '';
        const savedRow: EReportStudentRow = { ...st, pklNotes: serializedPkl };
        setStudentEdits((prev) => ({ ...prev, [st.studentKey]: savedRow }));
        setClassData((prev) => {
          if (!prev) return prev;
          const updated = {
            ...prev,
            students: prev.students.map((s) => (s.studentKey === st.studentKey ? savedRow : s)),
          };
          const key = buildCacheKey(selectedClass, selectedYear, selectedSemester);
          classCacheRef.current[key] = updated;
          return updated;
        });
        showFeedback('success', `Data E-Raport ${st.studentName} berhasil disimpan.`);
      }
    });
  };

  const handleBatchSaveClass = () => {
    if (!selectedClass || mergedStudents.length === 0) return;
    startTransition(async () => {
      const res = await batchSaveClassEReportsAction(
        selectedClass,
        selectedYear,
        selectedSemester,
        mergedStudents.map(toSaveInput)
      );
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        showFeedback('success', res.message || 'Semua data E-Raport kelas berhasil disimpan.');
        void reloadActiveClassData();
      }
    });
  };

  const handleTogglePublishClass = (publishState: boolean) => {
    if (!selectedClass || mergedStudents.length === 0) return;
    startTransition(async () => {
      const res = await togglePublishClassEReportsAction({
        className: selectedClass,
        academicYear: selectedYear,
        semester: selectedSemester,
        isPublished: publishState,
        rows: mergedStudents.map(toSaveInput),
      });
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        setStudentEdits((prev) => {
          const next = { ...prev };
          Object.keys(next).forEach((k) => {
            next[k] = { ...next[k], isPublishedToStudent: publishState };
          });
          return next;
        });
        showFeedback('success', res.message || 'Status publikasi diperbarui.');
        void reloadActiveClassData();
      }
    });
  };

  const handleSyncCbtGrades = () => {
    if (!selectedClass) return;
    setShowSyncCbtConfirm(true);
  };

  const executeSyncCbtGrades = () => {
    if (!selectedClass) return;
    setShowSyncCbtConfirm(false);
    startTransition(async () => {
      const res = await syncClassCbtGradesToEReportAction(selectedClass);
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        showFeedback('success', res.message || 'Sinkronisasi nilai CBT selesai.');
        void reloadActiveClassData();
      }
    });
  };

  const handleManualRefreshLeger = async () => {
    if (!selectedClass || isRefreshingLeger) return;
    setIsRefreshingLeger(true);
    lastAutoSyncAtRef.current = Date.now();
    try {
      await reloadActiveClassData(selectedClass, selectedYear, selectedSemester, true);
      showFeedback('success', `Leger & nilai mapel kelas ${selectedClass} disegarkan dari database terbaru.`);
    } catch {
      showFeedback('error', 'Gagal menyegarkan nilai mapel dari database.');
    } finally {
      setIsRefreshingLeger(false);
    }
  };

  const handleTabSwitch = (nextTab: typeof activeTab) => {
    setActiveTab(nextTab);
    if ((nextTab === 'leger' || nextTab === 'cetak') && selectedClass && !isPending && !isLoadingClass) {
      const now = Date.now();
      if (now - lastAutoSyncAtRef.current >= 3000) {
        lastAutoSyncAtRef.current = now;
        void reloadActiveClassData(selectedClass, selectedYear, selectedSemester, true);
      }
    }
  };

  const visibleRankedCount = useMemo(
    () => mergedStudents.filter((st) => isRankVisible(st.rank, rankingConfig)).length,
    [mergedStudents, rankingConfig]
  );

  const handleUpdateRankingConfig = async (nextConfig: EReportRankingConfig) => {
    if (!selectedClass) return;
    const prevConfig = rankingConfig;
    const sanitized: EReportRankingConfig = {
      enabled: Boolean(nextConfig.enabled),
      limit: Math.max(0, Math.min(999, Math.floor(Number(nextConfig.limit) || 0))),
    };

    setRankingConfig(sanitized);
    setCustomRankInput(sanitized.limit > 0 ? String(sanitized.limit) : '');
    setClassData((prev) => (prev ? { ...prev, rankingConfig: sanitized } : prev));
    const cacheKey = buildCacheKey(selectedClass, selectedYear, selectedSemester);
    if (classCacheRef.current[cacheKey]) {
      classCacheRef.current[cacheKey] = {
        ...classCacheRef.current[cacheKey],
        rankingConfig: sanitized,
      };
    }

    setIsSavingRanking(true);
    try {
      const res = await saveClassRankingConfigAction({
        className: selectedClass,
        enabled: sanitized.enabled,
        limit: sanitized.limit,
      });
      if (res.error) {
        setRankingConfig(prevConfig);
        setClassData((prev) => (prev ? { ...prev, rankingConfig: prevConfig } : prev));
        showFeedback('error', res.error);
      } else if (res.data) {
        setRankingConfig(res.data);
        setCustomRankInput(res.data.limit > 0 ? String(res.data.limit) : '');
        showFeedback(
          'success',
          res.data.enabled
            ? `Peringkat kelas ${selectedClass} AKTIF (${formatRankingLimitLabel(res.data.limit)}).`
            : `Peringkat kelas ${selectedClass} disembunyikan dari rapor.`
        );
      }
    } finally {
      setIsSavingRanking(false);
    }
  };

  const handleUpdatePrintConfig = async (nextConfig: EReportPrintConfig) => {
    if (!selectedClass) return;
    const prevConfig = printConfig;
    setPrintConfig(nextConfig);
    setClassData((prev) => (prev ? { ...prev, printConfig: nextConfig } : prev));
    const cacheKey = buildCacheKey(selectedClass, selectedYear, selectedSemester);
    if (classCacheRef.current[cacheKey]) {
      classCacheRef.current[cacheKey] = {
        ...classCacheRef.current[cacheKey],
        printConfig: nextConfig,
      };
    }

    setIsSavingPrintConfig(true);
    try {
      const res = await saveClassPrintConfigAction({
        className: selectedClass,
        config: nextConfig,
      });
      if (res.error) {
        setPrintConfig(prevConfig);
        setClassData((prev) => (prev ? { ...prev, printConfig: prevConfig } : prev));
        showFeedback('error', res.error);
      } else if (res.data) {
        setPrintConfig(res.data);
        const paperLabel = EREPORT_PAPER_SPECS[res.data.paperSize].shortLabel;
        const marginLabel = EREPORT_MARGIN_SPECS[res.data.marginPreset].label;
        showFeedback(
          'success',
          `Format cetak kelas ${selectedClass} disimpan: ${paperLabel} • Margin ${marginLabel}.`
        );
      }
    } catch {
      setPrintConfig(prevConfig);
      showFeedback('error', 'Gagal menyimpan pengaturan cetak raport.');
    } finally {
      setIsSavingPrintConfig(false);
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveEReportSettingsAction(settingsForm);
      if (res.error) {
        showFeedback('error', res.error);
      } else {
        showFeedback('success', 'Pengaturan semester & penanggalan E-Raport berhasil diperbarui.');
        if (
          settingsForm.academicYear === selectedYear &&
          settingsForm.semester === selectedSemester
        ) {
          void reloadActiveClassData(selectedClass, selectedYear, selectedSemester);
        } else {
          void navigateWithParams(
            selectedClass,
            settingsForm.academicYear,
            settingsForm.semester,
            'pengaturan'
          );
        }
      }
    });
  };

  const handleSaveBatchPkl = async (updatedByStudentKey: Record<string, PklItem[]>) => {
    if (!classData) return { error: 'Data kelas belum dimuat.' };

    const normalizedByKey = new Map<string, { items: PklItem[]; serialized: string }>();
    const changedRows: Array<{
      studentId?: string | null;
      studentName: string;
      studentNis?: string | null;
      pklItems: PklItem[];
    }> = [];

    for (const st of mergedStudents) {
      const nextItems = (updatedByStudentKey[st.studentKey] ?? st.pklItems ?? [])
        .map((p) => normalizePklItem(p))
        .filter((p) => p.partnerName.length > 0);
      const prevItems = (st.pklItems || [])
        .map((p) => normalizePklItem(p))
        .filter((p) => p.partnerName.length > 0);
      const nextSerialized = serializePklItems(nextItems);
      const prevSerialized = serializePklItems(prevItems);

      normalizedByKey.set(st.studentKey, { items: nextItems, serialized: nextSerialized });
      if (nextSerialized !== prevSerialized) {
        changedRows.push({
          studentId: st.studentId,
          studentName: st.studentName,
          studentNis: st.studentNis,
          pklItems: nextItems,
        });
      }
    }

    if (changedRows.length === 0) {
      showFeedback('success', 'Tidak ada perubahan data Prakerin / DU/DI.');
      return { success: true };
    }

    const res = await batchSaveClassPklAction({
      className: classData.className,
      academicYear: selectedYear,
      semester: selectedSemester,
      rows: changedRows,
    });

    if (res.error) {
      showFeedback('error', res.error);
      return { error: res.error };
    }

    setStudentEdits((prev) => {
      const next = { ...prev };
      for (const st of mergedStudents) {
        const entry = normalizedByKey.get(st.studentKey);
        if (!entry) continue;
        const cur = prev[st.studentKey] || st;
        next[st.studentKey] = {
          ...cur,
          pklItems: entry.items,
          pklNotes: entry.serialized,
        };
      }
      return next;
    });

    setClassData((prev) => {
      if (!prev) return prev;
      const updated: ClassEReportData = {
        ...prev,
        students: prev.students.map((st) => {
          const entry = normalizedByKey.get(st.studentKey);
          return entry ? { ...st, pklItems: entry.items, pklNotes: entry.serialized } : st;
        }),
      };
      const key = buildCacheKey(selectedClass, selectedYear, selectedSemester);
      classCacheRef.current[key] = updated;
      return updated;
    });

    showFeedback('success', res.message || `Data Prakerin untuk ${changedRows.length} siswa berhasil disimpan.`);
    return { success: true };
  };

  const handleExportLegerCsv = () => {
    if (!classData || mergedStudents.length === 0) return;
    const headers = [
      'No',
      'Nama Siswa',
      'NISN/NIS',
      'Agama',
      ...classData.subjects.map((s) => `${s.name} [${s.code}] (KKM ${s.kkm})`),
      'Rata-Rata',
      'Nilai Prakerin',
      'Predikat Prakerin',
      'Mapel Dinilai',
      'Mapel Tuntas',
      'Peringkat',
      'Sakit',
      'Izin',
      'Alpha',
      'Keputusan',
      'Status Rapor',
    ];

    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const rows = mergedStudents.map((st, idx) => {
      const subjectCells = classData.subjects.map((subj) => {
        const found = st.subjects.find((item) => item.subjectId === subj.id);
        if (!found) return '-';
        return found.isEvaluated ? found.finalScore : 'Belum';
      });
      const pklSummary = computeStudentPklSummary(st.pklItems, st.pklNotes);

      return [
        idx + 1,
        st.studentName,
        st.studentNis || '-',
        st.studentReligion || 'ISLAM',
        ...subjectCells,
        st.totalEvaluated > 0 ? st.averageScore : '-',
        pklSummary.printableCount > 0 ? (pklSummary.averageScore ?? 'Sudah PKL') : '-',
        pklSummary.printableCount > 0 ? (pklSummary.predicate || '-') : '-',
        st.totalEvaluated,
        st.passedCount,
        st.rank > 0 ? st.rank : '-',
        st.sickDays,
        st.permitDays,
        st.absentDays,
        formatPromotionStatusLabel(st.promotionStatus, st.studentClass),
        st.isPublishedToStudent ? 'Terbit' : 'Draft',
      ]
        .map(escapeCsv)
        .join(',');
    });

    const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Leger_ERaport_${selectedClass.replace(/\s+/g, '_')}_${selectedSemester}_${selectedYear.replace('/', '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Ringkasan Statistik Kelas
  const stats = useMemo(() => {
    const total = mergedStudents.length;
    const withGrades = mergedStudents.filter((s) => s.totalEvaluated > 0);
    const classAvg =
      withGrades.length > 0
        ? Math.round(
            (withGrades.reduce((sum, s) => sum + s.averageScore, 0) / withGrades.length) * 10
          ) / 10
        : 0;
    const publishedCount = mergedStudents.filter((s) => s.isPublishedToStudent).length;
    return {
      total,
      evaluatedStudents: withGrades.length,
      classAvg,
      publishedCount,
    };
  }, [mergedStudents]);

  // Empty / Restricted Access Guard (Khusus Admin Utama & Wali Kelas)
  if ((!access.isSuperAdmin && !access.isWaliKelas) || classOptions.length === 0) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-8 shadow-sm text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Lock size={30} />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Modul E-Raport Khusus Admin Utama &amp; Wali Kelas
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
            Saat ini akun Anda (<span className="font-semibold">{access.userName}</span>
            {formatTeacherIdentityBadge(access.nip) ? ` • ${formatTeacherIdentityBadge(access.nip)}` : ''}) terdaftar sebagai Guru Mata Pelajaran dan belum memiliki penugasan <span className="font-semibold">Wali Kelas</span> aktif. Untuk pengisian nilai mata pelajaran, gunakan menu <strong>Penilaian Siswa</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/portal/guru"
              className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-sm font-semibold hover:opacity-90 transition"
            >
              Kembali ke Dashboard Guru
            </Link>
            <Link
              href="/portal/guru/nilai"
              className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition"
            >
              Input Nilai Mata Pelajaran
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-6">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold transition-all ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={18} /> : <ShieldAlert size={18} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 sm:p-6 shadow-xl border border-indigo-900/50">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold">
                <GraduationCap size={14} /> Kurikulum Merdeka SMK
              </span>
              {access.jabatans.map((jab) => (
                <span
                  key={jab}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs font-semibold"
                >
                  <ShieldCheck size={12} /> {jab}
                </span>
              ))}
              {access.isSuperAdmin && access.jabatans.length === 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-xs font-semibold">
                  <ShieldCheck size={12} /> Akses Admin Utama
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Modul E-Raport &amp; Leger Nilai Siswa
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              Terintegrasi otomatis dengan Data Jabatan Wali Kelas, NIP/NUPTK Guru, Buku Nilai Mapel, dan Hasil CBT Online.
              {formatTeacherIdentityBadge(access.nip)
                ? ` • Penanggungjawab: ${access.userName} (${formatTeacherIdentityBadge(access.nip)})`
                : ` • Akun: ${access.userName}`}
            </p>
          </div>

          {/* Filter Kelas, Tahun Pelajaran & Semester */}
          <div className="flex flex-wrap items-end gap-2.5 bg-white/10 backdrop-blur-sm p-3 rounded-xl border border-white/15">
            <div>
              <label className="block text-[10px] uppercase tracking-wider font-bold text-indigo-200 mb-1">
                Kelas / Rombel
              </label>
              <select
                value={selectedClass}
                onChange={(e) => navigateWithParams(e.target.value, selectedYear, selectedSemester)}
                className="bg-slate-900/90 text-white border border-white/20 rounded-lg px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-400"
              >
                {(() => {
                  const ownedSet = new Set(access.waliKelasTargets.map((w) => w.toUpperCase()));
                  const ownedClasses = classOptions.filter((cls) => ownedSet.has(cls.toUpperCase()));
                  const otherClasses = classOptions.filter((cls) => !ownedSet.has(cls.toUpperCase()));

                  if (ownedClasses.length > 0 && otherClasses.length > 0) {
                    return (
                      <>
                        <optgroup label="Kelas Binaan Wali Kelas Anda">
                          {ownedClasses.map((cls) => (
                            <option key={cls} value={cls}>
                              ★ {cls} (Kelas Binaan)
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Daftar Kelas Lainnya (Akses Admin Utama)">
                          {otherClasses.map((cls) => (
                            <option key={cls} value={cls}>
                              {cls}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    );
                  }

                  return classOptions.map((cls) => {
                    const isOwned = ownedSet.has(cls.toUpperCase());
                    return (
                      <option key={cls} value={cls}>
                        {isOwned ? `★ ${cls} (Kelas Binaan)` : cls}
                      </option>
                    );
                  });
                })()}
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider font-bold text-indigo-200 mb-1">
                Tahun Pelajaran
              </label>
              <select
                value={selectedYear}
                onChange={(e) => navigateWithParams(selectedClass, e.target.value, selectedSemester)}
                className="bg-slate-900/90 text-white border border-white/20 rounded-lg px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-400"
              >
                {Array.from(new Set([selectedYear, ...ACADEMIC_YEAR_OPTIONS])).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider font-bold text-indigo-200 mb-1">
                Semester
              </label>
              <div className="flex rounded-lg overflow-hidden border border-white/20">
                {(['Ganjil', 'Genap'] as const).map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => navigateWithParams(selectedClass, selectedYear, sem)}
                    className={`px-3 py-2 text-xs font-bold transition ${
                      selectedSemester === sem
                        ? 'bg-indigo-500 text-white'
                        : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {sem}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Loading / Background Refresh Status Bar & Skeleton */}
      {isRefreshingCached && !isLoadingClass && (
        <div className="flex items-center justify-end -mt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/50">
            <RefreshCw size={11} className="animate-spin" />
            Menyegarkan data terbaru kelas {selectedClass}...
          </span>
        </div>
      )}

      {isLoadingClass && (
        <div className="space-y-4">
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/80 dark:bg-indigo-950/30 px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-indigo-800 dark:text-indigo-200">
            <Loader2 size={15} className="animate-spin shrink-0" />
            <span>
              Sedang memuat data E-Raport &amp; Leger kelas {selectedClass} ({selectedSemester} • {selectedYear})...
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={`kpi-skel-${i}`}
                className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
              >
                <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-6 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-2.5 w-36 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      {classData && !isLoadingClass && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Peserta Didik Kelas {classData.className}
              </span>
              <Users size={18} className="text-indigo-500" />
            </div>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {stats.total} Siswa
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
              Wali: <span className="font-semibold text-slate-700 dark:text-slate-200">{classData.signatories.waliKelasName}</span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Rata-Rata Leger Kelas
              </span>
              <Trophy size={18} className="text-amber-500" />
            </div>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {stats.classAvg > 0 ? stats.classAvg.toFixed(1) : '-'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {stats.evaluatedStudents} dari {stats.total} siswa sudah memiliki nilai mapel
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Status Publikasi Portal Siswa
              </span>
              <Send size={18} className="text-emerald-500" />
            </div>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {stats.publishedCount} / {stats.total} Terbit
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {stats.publishedCount === stats.total && stats.total > 0
                ? 'Seluruh rapor sudah dapat dilihat siswa'
                : 'Siswa belum dapat mengunduh sebelum status Terbit'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Legalitas Penandatangan
              </span>
              <UserCheck size={18} className="text-sky-500" />
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white mt-1.5 truncate">
              Kepsek: {classData.signatories.headmasterName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Identitas Wali: <span className="font-mono">{formatTeacherIdentityPrint(classData.signatories.waliKelasNip, 'Belum diisi')}</span>
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs (Segmented Workflow Dock 5 Kolom Simetris) */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-100/85 dark:bg-slate-900/90 p-1.5 shadow-inner">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-1.5">
          {[
            {
              id: 'leger',
              step: '01',
              label: 'Leger Nilai',
              sublabel: classData
                ? `${mergedStudents.length} Siswa • ${classData.subjects.length} Mapel`
                : 'Rekap Nilai Kelas',
              icon: FileSpreadsheet,
              locked: false,
            },
            {
              id: 'input',
              step: '02',
              label: 'Input Wali & Kokurikuler',
              sublabel: 'Absensi • Ekskul • PKL • DPL',
              icon: Layers,
              locked: false,
            },
            {
              id: 'biodata',
              step: '03',
              label: 'Biodata & NIS',
              sublabel: !classData
                ? 'Identitas Resmi Siswa'
                : canEditThisClassBiodata
                ? `${
                    mergedStudents.filter((s) => s.biodataCompletion?.isSaved).length
                  }/${mergedStudents.length} Tersimpan`
                : 'Baca Saja (Khusus Wali / Admin)',
              icon: UserCheck,
              locked: Boolean(classData) && !canEditThisClassBiodata,
            },
            {
              id: 'cetak',
              step: '04',
              label: 'Pratinjau & Cetak',
              sublabel: classData
                ? `${stats.publishedCount}/${stats.total} Rapor Terbit`
                : 'PDF Rapor Resmi',
              icon: Printer,
              locked: false,
            },
            {
              id: 'pengaturan',
              step: '05',
              label: 'Pengaturan Rapor',
              sublabel: `${selectedSemester} • ${
                (classData?.settings?.reportMode || defaultSettings.reportMode) === 'hybrid'
                  ? 'Mode Hybrid'
                  : 'Kurmer Resmi'
              }`,
              icon: Settings,
              locked: false,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSwitch(tab.id as typeof activeTab)}
                className={`group relative flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all duration-200 cursor-pointer ${
                  active
                    ? 'bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'bg-white/95 dark:bg-slate-950/70 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-white dark:hover:bg-slate-800/80 hover:shadow-xs'
                }`}
              >
                <div
                  className={`relative flex items-center justify-center w-8 h-8 rounded-lg shrink-0 transition-colors ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-50 dark:group-hover:bg-indigo-950/50'
                  }`}
                >
                  <Icon size={15} />
                  <span
                    className={`absolute -top-1 -right-1 px-1 rounded text-[8.5px] font-black leading-tight ${
                      active
                        ? 'bg-white text-indigo-700'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.step}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span
                      className={`text-xs font-extrabold truncate ${
                        active ? 'text-white' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {tab.label}
                    </span>
                    {tab.locked && (
                      <Lock
                        size={11}
                        className={`shrink-0 ${
                          active ? 'text-amber-200' : 'text-rose-500'
                        }`}
                      />
                    )}
                  </div>
                  <p
                    className={`text-[10px] font-medium truncate mt-0.5 ${
                      active
                        ? 'text-indigo-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tab.sublabel}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: LEGER NILAI KELAS */}
      {activeTab === 'leger' && classData && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="relative flex-1 max-w-sm">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau NISN siswa..."
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isPending || isRefreshingLeger}
                onClick={() => void handleManualRefreshLeger()}
                title="Tarik nilai mapel terbaru yang baru diinput guru dari database"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <RefreshCw size={14} className={isRefreshingLeger ? 'animate-spin' : ''} />
                <span>{isRefreshingLeger ? 'Menyegarkan...' : 'Segarkan Nilai DB'}</span>
              </button>

              <button
                type="button"
                disabled={isPending}
                onClick={handleSyncCbtGrades}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition"
              >
                <RefreshCw size={14} className={isPending ? 'animate-spin' : ''} />
                <span>Sinkronkan Nilai CBT → Rapor</span>
              </button>

              <button
                type="button"
                onClick={handleExportLegerCsv}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition"
              >
                <Download size={14} />
                <span>Export CSV Leger</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLegerPrintModal(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
              >
                <Printer size={14} />
                <span>Cetak Leger Resmi</span>
              </button>
            </div>
          </div>

          {/* Ringkasan KPI & Filter Kelompok Mapel */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Siswa Aktif</div>
                <div className="text-xl font-black text-slate-900 dark:text-white">{classKpi.totalStudents} Siswa</div>
              </div>
              <span className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                <Users size={18} />
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Mapel Rombel</div>
                <div className="text-xl font-black text-slate-900 dark:text-white">{legerGroupCounts.total} Mapel</div>
                <div className="text-[10px] text-slate-500">
                  {legerGroupCounts.groupA} Umum • {legerGroupCounts.groupB} Kejuruan
                </div>
              </div>
              <span className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
                <BookOpen size={18} />
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Rata-Rata Kelas</div>
                <div className="text-xl font-black text-indigo-600 dark:text-indigo-400">
                  {classKpi.avgClass > 0 ? classKpi.avgClass.toFixed(1) : '-'}
                </div>
              </div>
              <span className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                <Sparkles size={18} />
              </span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Rapor Terbit</div>
                <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                  {classKpi.publishedCount} / {classKpi.totalStudents}
                </div>
                <div className="text-[10px] text-slate-500">
                  {classKpi.allPassedCount} siswa tuntas 100%
                </div>
              </div>
              <span className="p-2 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400">
                <CheckCircle2 size={18} />
              </span>
            </div>
          </div>

          {/* Info Keterangan & Filter Kelompok Mapel */}
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/50 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200 mr-1">Kelompok Mapel:</span>
              {(
                [
                  { id: 'ALL', label: `Semua (${legerGroupCounts.total})` },
                  { id: 'A', label: `A. Umum (${legerGroupCounts.groupA})` },
                  { id: 'B', label: `B. Kejuruan (${legerGroupCounts.groupB})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLegerGroupFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    legerGroupFilter === tab.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-white/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-white border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowComponentBreakdown((v) => !v)}
                title="Tampilkan atau sembunyikan rincian Tugas / UTS / UAS di bawah nilai akhir"
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                  showComponentBreakdown
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white'
                }`}
              >
                {showComponentBreakdown ? 'Rincian T/U/A: ON' : 'Rincian T/U/A: OFF'}
              </button>
              <span className="hidden xl:inline text-[11px] text-slate-500 dark:text-slate-400 ml-1">
                • Arahkan kursor ke angka nilai untuk melihat rincian Tugas / UTS / UAS
              </span>
            </div>
            <Link href="/portal/guru/nilai" className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline">
              Buka Buku Nilai Mapel →
            </Link>
          </div>

          {/* Leger Matrix Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                  {/* Baris 1: Pengelompokan Kurikulum Merdeka */}
                  {(() => {
                    const groupACount = legerSubjects.filter((s) => s.resolvedGroup === 'A').length;
                    const groupBCount = legerSubjects.filter((s) => s.resolvedGroup === 'B').length;
                    return (
                      <tr className="border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wider">
                        <th
                          rowSpan={2}
                          className="py-3 px-2.5 font-bold sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 w-10 text-center"
                        >
                          No
                        </th>
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold sticky left-10 z-20 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 min-w-[205px]"
                        >
                          Nama Peserta Didik / NISN
                        </th>
                        {groupACount > 0 && (
                          <th
                            colSpan={groupACount}
                            className="py-1.5 px-3 text-center font-extrabold bg-indigo-100/80 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 border-r border-slate-200 dark:border-slate-700"
                          >
                            A. Kelompok Mata Pelajaran Umum ({groupACount})
                          </th>
                        )}
                        {groupBCount > 0 && (
                          <th
                            colSpan={groupBCount}
                            className="py-1.5 px-3 text-center font-extrabold bg-amber-100/80 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-r border-slate-200 dark:border-slate-700"
                          >
                            B. Kelompok Mata Pelajaran Kejuruan ({groupBCount})
                          </th>
                        )}
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold text-center border-r border-slate-200 dark:border-slate-700 bg-indigo-50/70 dark:bg-indigo-950/30"
                        >
                          Rata-Rata
                        </th>
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold text-center border-r border-slate-200 dark:border-slate-700 bg-emerald-50/60 dark:bg-emerald-950/20"
                          title="Nilai Praktek Kerja Industri / PKL (jika siswa sudah melaksanakan)"
                        >
                          Prakerin
                        </th>
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold text-center border-r border-slate-200 dark:border-slate-700"
                        >
                          Tuntas
                        </th>
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold text-center border-r border-slate-200 dark:border-slate-700"
                        >
                          Rank
                        </th>
                        <th
                          rowSpan={2}
                          className="py-3 px-3 font-bold text-center border-r border-slate-200 dark:border-slate-700"
                        >
                          S/I/A
                        </th>
                        <th rowSpan={2} className="py-3 px-3 font-bold text-center">
                          Aksi
                        </th>
                      </tr>
                    );
                  })()}
                  {/* Baris 2: Nama Mapel Terbaca + Kode + Guru + KKM */}
                  <tr>
                    {legerSubjects.map((subj) => (
                      <th
                        key={subj.id}
                        title={`${subj.name}\nKode: ${subj.code}\nGuru: ${subj.teacherName}\nKKM: ${subj.kkm}`}
                        className={`py-2 px-2.5 text-center border-r border-slate-200/80 dark:border-slate-700/80 min-w-[112px] max-w-[140px] align-top ${
                          subj.resolvedGroup === 'A'
                            ? 'bg-slate-50/90 dark:bg-slate-800/80'
                            : 'bg-amber-50/30 dark:bg-amber-950/10'
                        }`}
                      >
                        <div className="font-extrabold text-[11px] leading-tight text-slate-900 dark:text-white line-clamp-2 min-h-[28px] flex items-center justify-center">
                          {subj.shortName}
                        </div>
                        <div className="mt-1 flex items-center justify-center gap-1 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[9px] font-bold text-indigo-700 dark:text-indigo-300">
                            {subj.code}
                          </span>
                          <span className="text-[9px] font-semibold text-slate-500 dark:text-slate-400">
                            KKM {subj.kkm}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[9px] font-medium text-slate-500 dark:text-slate-400 truncate">
                          {subj.shortTeacher}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={legerSubjects.length + 8} className="py-10 text-center text-slate-500">
                        Belum ada siswa aktif terdaftar di kelas {classData.className}.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((st, idx) => (
                      <tr
                        key={st.studentKey}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-2.5 text-center font-semibold text-slate-500 sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 sticky left-10 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span className="truncate max-w-[165px]">{st.studentName}</span>
                            {st.isPublishedToStudent && (
                              <span
                                title="Sudah Terbit ke Portal Siswa"
                                className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                              />
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {st.studentNis || '-'} • {st.studentReligion}
                          </div>
                        </td>
                        {legerSubjects.map((subj) => {
                          const item = st.subjects.find((s) => s.subjectId === subj.id);
                          if (!item) {
                            return (
                              <td
                                key={subj.id}
                                className="py-2.5 px-2 text-center text-slate-300 dark:text-slate-600 bg-slate-50/40 dark:bg-slate-950/30 border-r border-slate-100 dark:border-slate-800/60"
                                title="Bukan mapel agama siswa"
                              >
                                —
                              </td>
                            );
                          }
                          if (!item.isEvaluated) {
                            return (
                              <td
                                key={subj.id}
                                title={`${subj.name}: Belum dinilai oleh ${subj.teacherName}`}
                                className="py-2.5 px-2 text-center border-r border-slate-100 dark:border-slate-800/60"
                              >
                                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                                  Belum
                                </span>
                              </td>
                            );
                          }
                          const susulanInfo = parseSusulanGradeNote(item.notes);
                          const componentSummary = `Tugas: ${item.assignment} (30%) • UTS: ${item.midExam} (30%) • UAS: ${item.finalExam} (40%) → Akhir: ${item.finalScore}`;
                          return (
                            <td
                              key={subj.id}
                              title={`${subj.shortName}: ${item.finalScore} (${
                                item.isPassed ? 'Tuntas' : 'Di bawah KKM ' + subj.kkm
                              })\n${componentSummary}${susulanInfo ? `\n${susulanInfo.teacherNotice}` : ''}`}
                              className={`py-2 px-2 text-center font-bold border-r border-slate-100 dark:border-slate-800/60 ${
                                !item.isPassed
                                  ? 'text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30'
                                  : item.finalScore >= 88
                                  ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/15'
                                  : 'text-slate-800 dark:text-slate-100'
                              }`}
                            >
                              <div>{item.finalScore}</div>
                              {showComponentBreakdown && (
                                <div className="text-[9px] font-mono font-semibold text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap mt-0.5">
                                  {item.assignment}/{item.midExam}/{item.finalExam}
                                </div>
                              )}
                              {susulanInfo && (
                                <div
                                  className={`mt-0.5 inline-block px-1 py-0.5 rounded text-[8.5px] font-extrabold leading-none ${
                                    susulanInfo.isImprovedBySusulan
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                      : susulanInfo.isPureSusulan
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                                      : 'bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200'
                                  }`}
                                >
                                  {susulanInfo.badgeText}
                                </div>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 text-center font-extrabold text-indigo-700 dark:text-indigo-300 bg-indigo-50/50 dark:bg-indigo-950/20 border-r border-slate-200 dark:border-slate-800">
                          {st.totalEvaluated > 0 ? st.averageScore.toFixed(1) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center bg-emerald-50/30 dark:bg-emerald-950/10 border-r border-slate-200 dark:border-slate-800">
                          {(() => {
                            const pklSum = computeStudentPklSummary(st.pklItems, st.pklNotes);
                            if (pklSum.printableCount === 0) {
                              return <span className="text-slate-300 dark:text-slate-600">-</span>;
                            }
                            if (pklSum.averageScore !== null) {
                              return (
                                <div className="inline-flex flex-col items-center">
                                  <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                                    {pklSum.averageScore}
                                  </span>
                                  <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400">
                                    {pklSum.predicate}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                PKL
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-200 dark:border-slate-800">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {st.passedCount}/{st.subjects.length}
                          </span>
                        </td>
                        <td
                          title={
                            st.rank > 0
                              ? `Peringkat #${st.rank} • Total Nilai: ${st.totalScore ?? '-'} • Rata-rata presisi: ${
                                  st.exactAverage ? st.exactAverage.toFixed(2) : st.averageScore.toFixed(1)
                                } • Tuntas: ${st.passedCount}/${st.totalEvaluated} • S/I/A: ${st.sickDays}/${st.permitDays}/${st.absentDays}`
                              : 'Belum memiliki nilai mapel'
                          }
                          className="py-2.5 px-3 text-center font-bold border-r border-slate-200 dark:border-slate-800 cursor-help"
                        >
                          {st.rank > 0 ? `#${st.rank}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-[11px] border-r border-slate-200 dark:border-slate-800">
                          {st.sickDays}/{st.permitDays}/{st.absentDays}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentKey(st.studentKey);
                                setActiveTab('input');
                              }}
                              title="Edit Catatan & Absensi Siswa"
                              className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                            >
                              <Layers size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentKey(st.studentKey);
                                setActiveTab('cetak');
                              }}
                              title="Pratinjau & Cetak E-Raport"
                              className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                            >
                              <Eye size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {filteredStudents.length > 0 && legerSubjects.length > 0 && (
                  <tfoot className="bg-slate-100/90 dark:bg-slate-800/80 border-t-2 border-slate-200 dark:border-slate-700 text-[11px]">
                    <tr>
                      <td
                        colSpan={2}
                        className="py-2.5 px-3 font-extrabold text-slate-700 dark:text-slate-200 sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700"
                      >
                        Rata-Rata &amp; Ketuntasan Kelas
                      </td>
                      {legerSubjects.map((subj) => {
                        const stat = legerSubjectStats[subj.id];
                        return (
                          <td
                            key={subj.id}
                            className="py-2 px-2 text-center border-r border-slate-200/70 dark:border-slate-700/70"
                          >
                            <div className="font-extrabold text-slate-900 dark:text-white">
                              {stat && stat.evaluated > 0 ? stat.average.toFixed(1) : '-'}
                            </div>
                            <div className="text-[9px] text-slate-500 dark:text-slate-400">
                              {stat ? `${stat.passed}/${stat.applicable} tuntas` : '-'}
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-2 px-3 text-center font-black text-indigo-700 dark:text-indigo-300 border-r border-slate-200 dark:border-slate-700">
                        {classKpi.avgClass > 0 ? classKpi.avgClass.toFixed(1) : '-'}
                      </td>
                      <td colSpan={5} className="py-2 px-3 text-center text-[10px] font-semibold text-slate-500">
                        {classKpi.allPassedCount}/{classKpi.totalStudents} siswa tuntas semua mapel
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INPUT WALI KELAS / BK / EKSKUL */}
      {activeTab === 'input' && classData && (
        <div className="space-y-4">
          {/* Action Bar Massal Kelas */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Hak Edit Aktif:{' '}
              {access.canEditWaliFields && (
                <span className="inline-block px-2 py-0.5 mr-1 rounded bg-emerald-100 text-emerald-800 font-bold">
                  Wali Kelas Penuh
                </span>
              )}
              {access.canEditBKFields && (
                <span className="inline-block px-2 py-0.5 mr-1 rounded bg-sky-100 text-sky-800 font-bold">
                  Absensi &amp; Konseling BK
                </span>
              )}
              {access.canEditEkskulFields && (
                <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                  Ekstrakurikuler &amp; Prestasi
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {access.canEditWaliFields && (
                <button
                  type="button"
                  disabled={isPending || mergedStudents.length === 0}
                  onClick={() => setShowPklBatchModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                >
                  <Briefcase size={14} />
                  <span>Kelola Prakerin Se-Kelas</span>
                </button>
              )}

              <button
                type="button"
                disabled={isPending || mergedStudents.length === 0}
                onClick={handleBatchSaveClass}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition"
              >
                <Save size={14} />
                <span>Simpan Semua Perubahan Kelas ({mergedStudents.length})</span>
              </button>

              {access.canEditWaliFields && (
                <>
                  <button
                    type="button"
                    disabled={isPending || mergedStudents.length === 0}
                    onClick={() => handleTogglePublishClass(true)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition"
                  >
                    <Send size={14} />
                    <span>Terbitkan ke Portal Siswa</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending || mergedStudents.length === 0}
                    onClick={() => handleTogglePublishClass(false)}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition"
                  >
                    <span>Tarik ke Draft</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sidebar Daftar Siswa */}
            <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3 h-fit max-h-[780px] flex flex-col">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter siswa..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="overflow-y-auto space-y-1.5 pr-1 max-h-[660px]">
                {filteredStudents.map((st, idx) => {
                  const isSelected = activeStudent?.studentKey === st.studentKey;
                  return (
                    <button
                      key={st.studentKey}
                      type="button"
                      onClick={() => setSelectedStudentKey(st.studentKey)}
                      className={`w-full text-left p-2.5 rounded-xl border transition ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 shadow-sm'
                          : 'border-slate-200/70 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {idx + 1}. {st.studentName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            st.isPublishedToStudent
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {st.isPublishedToStudent ? 'Terbit' : 'Draft'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                        <span>Avg: {st.totalEvaluated > 0 ? st.averageScore.toFixed(1) : '-'}</span>
                        <span>
                          S:{st.sickDays} I:{st.permitDays} A:{st.absentDays}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Form Editor Detail Siswa Terpilih */}
            <div className="lg:col-span-8">
              {activeStudent ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-6 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {activeStudent.studentName}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        NISN: {activeStudent.studentNis || '-'} • Kelas {activeStudent.studentClass} •{' '}
                        {activeStudent.phase} • Rata-Rata: <strong>{activeStudent.averageScore.toFixed(1)}</strong> (Rank #{activeStudent.rank || '-'})
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('cetak')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Eye size={14} /> Pratinjau PDF
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSaveSingleStudent(activeStudent)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
                      >
                        <Save size={14} /> Simpan Siswa Ini
                      </button>
                    </div>
                  </div>

                  {/* A. Kehadiran & Sikap */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Rekap Ketidakhadiran (Hari)
                      </h3>
                      <div className="grid grid-cols-3 gap-3">
                        {[
                          { label: 'Sakit (S)', field: 'sickDays' as const },
                          { label: 'Izin (I)', field: 'permitDays' as const },
                          { label: 'Alpha (A)', field: 'absentDays' as const },
                        ].map((item) => (
                          <div key={item.field}>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              {item.label}
                            </label>
                            <input
                              type="number"
                              min={0}
                              disabled={!access.canEditBKFields}
                              value={activeStudent[item.field]}
                              onChange={(e) =>
                                updateStudentField(
                                  activeStudent.studentKey,
                                  item.field,
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-full px-3 py-2 text-sm font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {classData.settings.reportMode === 'hybrid' ? (
                      <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                          Penilaian Sikap &amp; Karakter (Mode Hybrid)
                        </h3>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              Dimensi Spiritual / Iman
                            </label>
                            <select
                              disabled={!access.canEditBKFields}
                              value={activeStudent.attitudeSpiritual}
                              onChange={(e) =>
                                updateStudentField(
                                  activeStudent.studentKey,
                                  'attitudeSpiritual',
                                  e.target.value
                                )
                              }
                              className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            >
                              {['Sangat Baik', 'Baik', 'Cukup', 'Perlu Bimbingan'].map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              Dimensi Sosial / Gotong Royong
                            </label>
                            <select
                              disabled={!access.canEditBKFields}
                              value={activeStudent.attitudeSocial}
                              onChange={(e) =>
                                updateStudentField(
                                  activeStudent.studentKey,
                                  'attitudeSocial',
                                  e.target.value
                                )
                              }
                              className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            >
                              {['Sangat Baik', 'Baik', 'Cukup', 'Perlu Bimbingan'].map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                            Mode Rapor: Kurikulum Merdeka Resmi
                          </h3>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                            Kemendikbudristek
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
                          Penguatan karakter &amp; kompetensi lulusan dilaporkan melalui bagian <strong>Kokurikuler (8 Dimensi Profil Lulusan)</strong> yang terintegrasi di Rapor Utama dan <strong>Catatan Wali Kelas</strong> (tanpa kolom KKM, Predikat huruf, atau Peringkat pada lembar cetak siswa).
                        </p>
                      </div>
                    )}
                  </div>

                  {/* B. Catatan Wali Kelas / BK */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Catatan Wali Kelas / Pembinaan Karakter
                      </label>
                      {access.canEditBKFields && (
                        <div className="flex flex-wrap gap-1.5">
                          {HOMEROOM_NOTE_TEMPLATES.map((tpl, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() =>
                                updateStudentField(activeStudent.studentKey, 'homeroomNotes', tpl)
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold transition"
                            >
                              <Sparkles size={10} /> Template #{i + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      disabled={!access.canEditBKFields}
                      value={activeStudent.homeroomNotes}
                      onChange={(e) =>
                        updateStudentField(activeStudent.studentKey, 'homeroomNotes', e.target.value)
                      }
                      placeholder="Tuliskan apresiasi perkembangan akademik, kehadiran, dan saran pembinaan..."
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {/* C. Ekstrakurikuler */}
                  <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Kegiatan Ekstrakurikuler ({activeStudent.extracurriculars.length})
                      </h3>
                      {access.canEditEkskulFields && (
                        <button
                          type="button"
                          onClick={() => {
                            const next: ExtracurricularItem[] = [
                              ...activeStudent.extracurriculars,
                              { name: 'Pramuka', predicate: 'Baik', notes: 'Aktif mengikuti kegiatan latihan rutin.' },
                            ];
                            updateStudentField(activeStudent.studentKey, 'extracurriculars', next);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                        >
                          <Plus size={13} /> Tambah Ekskul
                        </button>
                      )}
                    </div>

                    {activeStudent.extracurriculars.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">
                        Belum ada data ekstrakurikuler tercatat.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activeStudent.extracurriculars.map((ek, i) => (
                          <div key={i} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              disabled={!access.canEditEkskulFields}
                              value={ek.name}
                              onChange={(e) => {
                                const next = [...activeStudent.extracurriculars];
                                next[i] = { ...next[i], name: e.target.value };
                                updateStudentField(activeStudent.studentKey, 'extracurriculars', next);
                              }}
                              placeholder="Nama Ekskul (misal: Pramuka, Futsal, PMR)"
                              className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            <select
                              disabled={!access.canEditEkskulFields}
                              value={ek.predicate}
                              onChange={(e) => {
                                const next = [...activeStudent.extracurriculars];
                                next[i] = { ...next[i], predicate: e.target.value };
                                updateStudentField(activeStudent.studentKey, 'extracurriculars', next);
                              }}
                              className="sm:col-span-3 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              {['Sangat Baik', 'Baik', 'Cukup'].map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={!access.canEditEkskulFields}
                              value={ek.notes}
                              onChange={(e) => {
                                const next = [...activeStudent.extracurriculars];
                                next[i] = { ...next[i], notes: e.target.value };
                                updateStudentField(activeStudent.studentKey, 'extracurriculars', next);
                              }}
                              placeholder="Keterangan capaian..."
                              className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            />
                            {access.canEditEkskulFields && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = activeStudent.extracurriculars.filter((_, idx) => idx !== i);
                                  updateStudentField(activeStudent.studentKey, 'extracurriculars', next);
                                }}
                                className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* D. Prestasi & PKL */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                          Prestasi Siswa
                        </h3>
                        {access.canEditEkskulFields && (
                          <button
                            type="button"
                            onClick={() => {
                              const next: AchievementItem[] = [
                                ...activeStudent.achievements,
                                { title: '', level: 'Sekolah', notes: '' },
                              ];
                              updateStudentField(activeStudent.studentKey, 'achievements', next);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-600 text-white text-[11px] font-bold"
                          >
                            <Plus size={12} /> Tambah
                          </button>
                        )}
                      </div>
                      {activeStudent.achievements.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">Tidak ada prestasi dicatat.</p>
                      ) : (
                        <div className="space-y-2">
                          {activeStudent.achievements.map((ach, i) => (
                            <div key={i} className="space-y-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  disabled={!access.canEditEkskulFields}
                                  value={ach.title}
                                  onChange={(e) => {
                                    const next = [...activeStudent.achievements];
                                    next[i] = { ...next[i], title: e.target.value };
                                    updateStudentField(activeStudent.studentKey, 'achievements', next);
                                  }}
                                  placeholder="Juara / Penghargaan..."
                                  className="flex-1 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                                {access.canEditEkskulFields && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = activeStudent.achievements.filter((_, idx) => idx !== i);
                                      updateStudentField(activeStudent.studentKey, 'achievements', next);
                                    }}
                                    className="p-1 text-rose-500"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  disabled={!access.canEditEkskulFields}
                                  value={ach.level}
                                  onChange={(e) => {
                                    const next = [...activeStudent.achievements];
                                    next[i] = { ...next[i], level: e.target.value };
                                    updateStudentField(activeStudent.studentKey, 'achievements', next);
                                  }}
                                  placeholder="Tingkat (Kota/Provinsi)"
                                  className="w-1/2 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  disabled={!access.canEditEkskulFields}
                                  value={ach.notes}
                                  onChange={(e) => {
                                    const next = [...activeStudent.achievements];
                                    next[i] = { ...next[i], notes: e.target.value };
                                    updateStudentField(activeStudent.studentKey, 'achievements', next);
                                  }}
                                  placeholder="Keterangan"
                                  className="w-1/2 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                          <Briefcase size={14} className="text-indigo-600" />
                          <span>Praktik Kerja Industri (Prakerin / PKL) &amp; Keputusan</span>
                        </h3>
                        {access.canEditWaliFields && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setShowPklBatchModal(true)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200 text-[11px] font-bold cursor-pointer"
                            >
                              <Briefcase size={12} /> Kelola Se-Kelas / Excel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next: PklItem[] = [
                                  ...(activeStudent.pklItems || []),
                                  normalizePklItem({
                                    partnerName: '',
                                    location: '',
                                    durationMonths: '4 Bulan',
                                    status: 'SELESAI',
                                    notes: '',
                                  }),
                                ];
                                updateStudentField(activeStudent.studentKey, 'pklItems', next);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <Plus size={12} /> Tambah DU/DI
                            </button>
                          </div>
                        )}
                      </div>

                      {(activeStudent.pklItems || []).length === 0 ? (
                        <p className="text-[11px] text-slate-400 italic">
                          Berlaku lintas jenjang (Kelas X, XI, atau XII). Tabel &amp; nilai Prakerin hanya tercetak di rapor jika siswa sudah memiliki data DU/DI berstatus Selesai. Klik &quot;+ Tambah DU/DI&quot; atau &quot;Kelola Se-Kelas / Excel&quot;.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {(activeStudent.pklItems || []).map((pkl, i) => {
                            const { finalScore, predicate } = computePklFinalScore(pkl);
                            const hasAspects =
                              (pkl.scoreDiscipline !== null && pkl.scoreDiscipline !== undefined) ||
                              (pkl.scoreTechnical !== null && pkl.scoreTechnical !== undefined) ||
                              (pkl.scoreReport !== null && pkl.scoreReport !== undefined);

                            const patchPkl = (patch: Partial<PklItem>) => {
                              const next = [...(activeStudent.pklItems || [])];
                              next[i] = normalizePklItem({ ...next[i], ...patch });
                              updateStudentField(activeStudent.studentKey, 'pklItems', next);
                            };

                            return (
                              <div key={i} className="space-y-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
                                <div className="flex flex-wrap gap-1.5 items-center">
                                  <input
                                    type="text"
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.partnerName}
                                    onChange={(e) => patchPkl({ partnerName: e.target.value })}
                                    placeholder="Nama Mitra DU/DI (misal: PT Telkom Akses)"
                                    className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                  <select
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.status || 'SELESAI'}
                                    onChange={(e) =>
                                      patchPkl({
                                        status: e.target.value === 'BERJALAN' ? 'BERJALAN' : 'SELESAI',
                                      })
                                    }
                                    className="px-2 py-1.5 text-[11px] font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  >
                                    <option value="SELESAI">Selesai (Tampil di Rapor)</option>
                                    <option value="BERJALAN">Sedang Berjalan (Draft)</option>
                                  </select>
                                  {access.canEditWaliFields && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = (activeStudent.pklItems || []).filter((_, idx) => idx !== i);
                                        updateStudentField(activeStudent.studentKey, 'pklItems', next);
                                      }}
                                      className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                                  <input
                                    type="text"
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.division || ''}
                                    onChange={(e) => patchPkl({ division: e.target.value })}
                                    placeholder="Bidang / Divisi"
                                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                  <input
                                    type="text"
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.location}
                                    onChange={(e) => patchPkl({ location: e.target.value })}
                                    placeholder="Kota / Lokasi"
                                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                  <input
                                    type="text"
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.durationMonths}
                                    onChange={(e) => patchPkl({ durationMonths: e.target.value })}
                                    placeholder="4 Bulan"
                                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                  <input
                                    type="text"
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.supervisorName || ''}
                                    onChange={(e) => patchPkl({ supervisorName: e.target.value })}
                                    placeholder="Pembimbing DU/DI"
                                    className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                </div>

                                {/* Penilaian Prakerin: 3 Aspek Opsional atau Nilai Akhir Langsung */}
                                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500">
                                      Sikap/Disiplin
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      disabled={!access.canEditWaliFields}
                                      value={pkl.scoreDiscipline ?? ''}
                                      onChange={(e) =>
                                        patchPkl({
                                          scoreDiscipline: e.target.value === '' ? null : Number(e.target.value),
                                        })
                                      }
                                      placeholder="-"
                                      className="w-full px-2 py-1 text-xs font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500">
                                      Teknis Kejuruan
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      disabled={!access.canEditWaliFields}
                                      value={pkl.scoreTechnical ?? ''}
                                      onChange={(e) =>
                                        patchPkl({
                                          scoreTechnical: e.target.value === '' ? null : Number(e.target.value),
                                        })
                                      }
                                      placeholder="-"
                                      className="w-full px-2 py-1 text-xs font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-500">
                                      Laporan PKL
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      disabled={!access.canEditWaliFields}
                                      value={pkl.scoreReport ?? ''}
                                      onChange={(e) =>
                                        patchPkl({
                                          scoreReport: e.target.value === '' ? null : Number(e.target.value),
                                        })
                                      }
                                      placeholder="-"
                                      className="w-full px-2 py-1 text-xs font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                      Nilai Akhir
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      disabled={!access.canEditWaliFields || Boolean(hasAspects)}
                                      value={finalScore ?? ''}
                                      title={
                                        hasAspects
                                          ? 'Dihitung otomatis dari rata-rata aspek di kiri'
                                          : 'Isi nilai akhir langsung (0-100)'
                                      }
                                      onChange={(e) =>
                                        patchPkl({
                                          finalScore: e.target.value === '' ? null : Number(e.target.value),
                                        })
                                      }
                                      placeholder="0-100"
                                      className="w-full px-2 py-1 text-xs font-mono font-extrabold rounded border border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/30 disabled:opacity-80"
                                    />
                                  </div>
                                  <div className="col-span-2 sm:col-span-1 flex items-center justify-center sm:justify-end">
                                    <span className="px-2 py-1 rounded-md text-[10.5px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800">
                                      {predicate || 'Belum Dinilai'}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex gap-1.5 items-start">
                                  <textarea
                                    rows={2}
                                    disabled={!access.canEditWaliFields}
                                    value={pkl.notes}
                                    onChange={(e) => patchPkl({ notes: e.target.value })}
                                    placeholder="Keterangan / deskripsi capaian kompetensi Prakerin..."
                                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                  />
                                  {access.canEditWaliFields && pkl.partnerName && (
                                    <button
                                      type="button"
                                      title="Buat keterangan rapor Prakerin secara otomatis"
                                      onClick={() => patchPkl({ notes: generatePklDescription(pkl) })}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 dark:bg-violet-950/50 dark:border-violet-800 dark:text-violet-200 text-[10.5px] font-bold shrink-0 cursor-pointer"
                                    >
                                      <Sparkles size={12} />
                                      <span>Auto</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Keputusan Kenaikan / Kelulusan
                        </label>
                        <select
                          disabled={!access.canEditWaliFields}
                          value={activeStudent.promotionStatus}
                          onChange={(e) =>
                            updateStudentField(
                              activeStudent.studentKey,
                              'promotionStatus',
                              e.target.value
                            )
                          }
                          className="w-full px-3 py-2 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {PROMOTION_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!access.canEditWaliFields}
                          checked={activeStudent.isPublishedToStudent}
                          onChange={(e) =>
                            updateStudentField(
                              activeStudent.studentKey,
                              'isPublishedToStudent',
                              e.target.checked
                            )
                          }
                          className="w-4 h-4 rounded accent-emerald-600"
                        />
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          Terbitkan E-Raport ini ke Portal Siswa
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* E. Kokurikuler (Kurikulum 2025/2026 - 8 Dimensi Profil Lulusan) */}
                  <div className="space-y-3 p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/15">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                          Kokurikuler (8 Dimensi Profil Lulusan)
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Mengacu Kurikulum 2025/2026. Jika diisi, bagian Kokurikuler otomatis tampil terintegrasi pada Rapor Utama PDF siswa.
                        </p>
                      </div>
                      {access.canEditWaliFields && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={handleApplyKokurikulerTemplateToClass}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold"
                          >
                            <Sparkles size={12} /> Template Kokurikuler Satu Kelas
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next: KokurikulerItem[] = [
                                ...(activeStudent.p5Projects || []),
                                { ...DEFAULT_KOKURIKULER_TEMPLATES[0] },
                              ];
                              updateStudentField(activeStudent.studentKey, 'p5Projects', next);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                          >
                            <Plus size={12} /> Tambah Kegiatan
                          </button>
                        </div>
                      )}
                    </div>

                    {(activeStudent.p5Projects || []).length === 0 ? (
                      <p className="text-xs text-slate-500 italic">
                        Belum ada kegiatan kokurikuler diisi untuk siswa ini. Klik &quot;+ Tambah Kegiatan&quot; atau &quot;Template Kokurikuler Satu Kelas&quot;.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {(activeStudent.p5Projects || []).map((proj, i) => {
                          const selectedDimensions = (proj.dimension || '')
                            .split(/[,&]/)
                            .map((d) => d.trim())
                            .filter(Boolean);
                          const normalizedPred = normalizeKokurikulerLevel(proj.predicate);

                          const toggleDimension = (dim: string) => {
                            const exists = selectedDimensions.some(
                              (d) => d.toLowerCase() === dim.toLowerCase()
                            );
                            const updatedDims = exists
                              ? selectedDimensions.filter(
                                  (d) => d.toLowerCase() !== dim.toLowerCase()
                                )
                              : [...selectedDimensions, dim];
                            const next = [...(activeStudent.p5Projects || [])];
                            next[i] = {
                              ...next[i],
                              dimension:
                                updatedDims.length > 0 ? updatedDims.join(', ') : dim,
                            };
                            updateStudentField(activeStudent.studentKey, 'p5Projects', next);
                          };

                          return (
                            <div
                              key={i}
                              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-emerald-800/50 space-y-2.5"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                <select
                                  disabled={!access.canEditWaliFields}
                                  value={
                                    proj.activityType || KOKURIKULER_ACTIVITY_TYPES[0]
                                  }
                                  onChange={(e) => {
                                    const next = [...(activeStudent.p5Projects || [])];
                                    next[i] = { ...next[i], activityType: e.target.value };
                                    updateStudentField(
                                      activeStudent.studentKey,
                                      'p5Projects',
                                      next
                                    );
                                  }}
                                  className="sm:col-span-4 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                                >
                                  {KOKURIKULER_ACTIVITY_TYPES.map((actType) => (
                                    <option key={actType} value={actType}>
                                      {actType}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  disabled={!access.canEditWaliFields}
                                  value={proj.theme}
                                  onChange={(e) => {
                                    const next = [...(activeStudent.p5Projects || [])];
                                    next[i] = { ...next[i], theme: e.target.value };
                                    updateStudentField(
                                      activeStudent.studentKey,
                                      'p5Projects',
                                      next
                                    );
                                  }}
                                  placeholder="Tema (misal: Budaya Kerja 5R)"
                                  className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold"
                                />
                                <input
                                  type="text"
                                  disabled={!access.canEditWaliFields}
                                  value={proj.title}
                                  onChange={(e) => {
                                    const next = [...(activeStudent.p5Projects || [])];
                                    next[i] = { ...next[i], title: e.target.value };
                                    updateStudentField(
                                      activeStudent.studentKey,
                                      'p5Projects',
                                      next
                                    );
                                  }}
                                  placeholder="Judul / Nama Kegiatan Kokurikuler"
                                  className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                                />
                                <div className="sm:col-span-2 flex items-center gap-1">
                                  <select
                                    disabled={!access.canEditWaliFields}
                                    value={normalizedPred}
                                    onChange={(e) => {
                                      const next = [...(activeStudent.p5Projects || [])];
                                      next[i] = { ...next[i], predicate: e.target.value };
                                      updateStudentField(
                                        activeStudent.studentKey,
                                        'p5Projects',
                                        next
                                      );
                                    }}
                                    className="w-full px-2 py-1.5 text-xs font-extrabold rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                                  >
                                    {KOKURIKULER_LEVEL_OPTIONS.map((lvl) => (
                                      <option key={lvl.value} value={lvl.value}>
                                        {lvl.shortLabel}
                                      </option>
                                    ))}
                                  </select>
                                  {access.canEditWaliFields && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = (activeStudent.p5Projects || []).filter(
                                          (_, idx) => idx !== i
                                        );
                                        updateStudentField(
                                          activeStudent.studentKey,
                                          'p5Projects',
                                          next
                                        );
                                      }}
                                      className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                    Dimensi Profil Lulusan yang Dikembangkan:
                                  </span>
                                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    Terpilih: {proj.dimension || '-'}
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {KOKURIKULER_DIMENSION_OPTIONS.map((dim) => {
                                    const active = selectedDimensions.some(
                                      (d) => d.toLowerCase() === dim.toLowerCase()
                                    );
                                    return (
                                      <button
                                        key={dim}
                                        type="button"
                                        disabled={!access.canEditWaliFields}
                                        onClick={() => toggleDimension(dim)}
                                        className={`px-2 py-1 rounded-full text-[10.5px] font-bold border transition ${
                                          active
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                                        }`}
                                      >
                                        {active ? '✓ ' : '+ '}
                                        {dim}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    Deskripsi Capaian Kokurikuler
                                  </span>
                                  {access.canEditWaliFields && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const generated = generateKokurikulerDescription(
                                          { ...proj, predicate: normalizedPred },
                                          activeStudent.studentName
                                        );
                                        const next = [...(activeStudent.p5Projects || [])];
                                        next[i] = { ...next[i], description: generated };
                                        updateStudentField(
                                          activeStudent.studentKey,
                                          'p5Projects',
                                          next
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold"
                                    >
                                      <Sparkles size={10} /> Auto-Susun Deskripsi
                                    </button>
                                  )}
                                </div>
                                <textarea
                                  rows={2}
                                  disabled={!access.canEditWaliFields}
                                  value={proj.description}
                                  onChange={(e) => {
                                    const next = [...(activeStudent.p5Projects || [])];
                                    next[i] = { ...next[i], description: e.target.value };
                                    updateStudentField(
                                      activeStudent.studentKey,
                                      'p5Projects',
                                      next
                                    );
                                  }}
                                  placeholder="Narasi capaian perkembangan karakter & kompetensi kokurikuler siswa..."
                                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                  Pilih salah satu siswa dari daftar sebelah kiri.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BIODATA LENGKAP & NIS SISWA (KHUSUS WALI KELAS) */}
      {activeTab === 'biodata' && classData && (
        <StudentBiodataPanel
          selectedClass={selectedClass}
          waliKelasName={classData.signatories.waliKelasName}
          canEditBiodata={canEditThisClassBiodata}
          students={mergedStudents}
          activeStudent={activeStudent}
          onSelectStudent={setSelectedStudentKey}
          onUpdateBiodata={handleUpdateBiodata}
          onUpdateAllStudentsBiodata={handleUpdateAllStudentsBiodata}
          onSaveSingleBiodata={handleSaveSingleBiodata}
          onSaveAllBiodata={handleSaveAllBiodata}
          onShowFeedback={showFeedback}
          isPending={isPending}
        />
      )}

      {/* TAB 4: PRATINJAU & CETAK E-RAPORT RESMI */}
      {activeTab === 'cetak' && classData && (
        <div className="space-y-4">
          {/* Control Bar Pratinjau & Cetak E-Raport Canggih */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-gradient-to-br from-white via-slate-50/60 to-indigo-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/20 p-3 sm:p-3.5 shadow-sm">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
              {/* Kiri & Tengah: Navigator Siswa + Opsi Dokumen */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Navigator Siswa Terpadu */}
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 gap-1 max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      const idx = mergedStudents.findIndex(
                        (s) => s.studentKey === activeStudent?.studentKey
                      );
                      if (idx > 0) setSelectedStudentKey(mergedStudents[idx - 1].studentKey);
                    }}
                    disabled={!activeStudent || mergedStudents[0]?.studentKey === activeStudent.studentKey}
                    title="Siswa sebelumnya"
                    className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft size={15} />
                  </button>

                  <select
                    value={activeStudent?.studentKey || ''}
                    onChange={(e) => setSelectedStudentKey(e.target.value)}
                    aria-label="Pilih siswa untuk pratinjau rapor"
                    className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[230px] sm:max-w-[260px] truncate"
                  >
                    {mergedStudents.map((st, idx) => (
                      <option key={st.studentKey} value={st.studentKey}>
                        {idx + 1}. {st.studentName} ({st.isPublishedToStudent ? 'Terbit' : 'Draft'})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      const idx = mergedStudents.findIndex(
                        (s) => s.studentKey === activeStudent?.studentKey
                      );
                      if (idx >= 0 && idx < mergedStudents.length - 1) {
                        setSelectedStudentKey(mergedStudents[idx + 1].studentKey);
                      }
                    }}
                    disabled={
                      !activeStudent ||
                      mergedStudents[mergedStudents.length - 1]?.studentKey === activeStudent.studentKey
                    }
                    title="Siswa berikutnya"
                    className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronRight size={15} />
                  </button>

                  {activeStudent && mergedStudents.length > 0 && (
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700/70 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300">
                      {mergedStudents.findIndex((s) => s.studentKey === activeStudent.studentKey) + 1}/
                      {mergedStudents.length}
                    </span>
                  )}
                </div>

                {/* Opsi & Standar Format */}
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                    <button
                      type="button"
                      disabled={isSavingRanking}
                      onClick={() =>
                        void handleUpdateRankingConfig({
                          enabled: !rankingConfig.enabled,
                          limit: rankingConfig.limit,
                        })
                      }
                      title="Tampilkan atau sembunyikan peringkat kelas pada rapor cetak dan Portal Siswa"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer active:scale-[0.98] disabled:opacity-60 ${
                        rankingConfig.enabled
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Trophy size={12} className="shrink-0" />
                      <span>
                        Peringkat: {rankingConfig.enabled ? 'ON' : 'OFF'}
                        {rankingConfig.enabled
                          ? ` • ${formatRankingLimitLabel(rankingConfig.limit)} (${visibleRankedCount}/${mergedStudents.length})`
                          : ''}
                      </span>
                    </button>

                    {rankingConfig.enabled && (
                      <div className="inline-flex items-center gap-1 pl-1 border-l border-slate-200 dark:border-slate-700">
                        {RANKING_LIMIT_PRESETS.map((preset) => {
                          const isActive = rankingConfig.limit === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isSavingRanking}
                              onClick={() =>
                                void handleUpdateRankingConfig({
                                  enabled: true,
                                  limit: preset,
                                })
                              }
                              className={`px-2 py-1 rounded-md text-[10px] font-bold transition cursor-pointer ${
                                isActive
                                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {preset === 0 ? 'Semua' : `Top ${preset}`}
                            </button>
                          );
                        })}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = Math.max(1, Math.min(999, Math.floor(Number(customRankInput) || 0)));
                            if (n > 0) {
                              void handleUpdateRankingConfig({ enabled: true, limit: n });
                            }
                          }}
                          className="inline-flex items-center gap-1 ml-0.5"
                        >
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={customRankInput}
                            onChange={(e) => setCustomRankInput(e.target.value)}
                            placeholder="Top..."
                            title="Atur sendiri batas ranking maksimal (misal 15)"
                            className="w-12 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[10px] font-bold text-center text-slate-800 dark:text-slate-100 outline-none focus:ring-1 focus:ring-amber-500"
                          />
                          <button
                            type="submit"
                            disabled={isSavingRanking || !customRankInput}
                            className="px-1.5 py-0.5 rounded-md bg-slate-800 dark:bg-slate-700 text-white text-[10px] font-bold hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                          >
                            Set
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  {/* Switch Toggle Canggih: Lembar Biodata Pembuka */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeBiodataOnPrint}
                    onClick={() => setIncludeBiodataOnPrint((v) => !v)}
                    title="Sertakan Lembar Biodata & Identitas Siswa sebagai Halaman Pembuka saat pratinjau/cetak"
                    className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer active:scale-[0.98] whitespace-nowrap ${
                      includeBiodataOnPrint
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                        includeBiodataOnPrint ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                          includeBiodataOnPrint ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span>Hal. Biodata &amp; Identitas</span>
                  </button>
                </div>
              </div>

              {/* Kanan: Dock Aksi Cetak / Ekspor PDF */}
              <div className="flex items-center justify-end gap-2 pt-2 xl:pt-0 border-t xl:border-t-0 border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={!activeStudent}
                  onClick={() => {
                    setPrintMode('single');
                    setShowRaportPrintModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white text-xs font-extrabold shadow-md shadow-indigo-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Printer size={14} className="shrink-0" />
                  <span>Cetak / PDF (Siswa Ini)</span>
                </button>

                <button
                  type="button"
                  disabled={mergedStudents.length === 0}
                  onClick={() => {
                    setPrintMode('batch');
                    setShowRaportPrintModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98] text-white text-xs font-extrabold shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <FileText size={14} className="shrink-0" />
                  <span>Cetak Semua ({mergedStudents.length} Siswa)</span>
                </button>
              </div>
            </div>

            {/* Pengaturan Ukuran Kertas Canggih (A4 / F4, Margin, Kepadatan, TTD) */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <ERaportPrintControlsBar
                config={printConfig}
                onChange={(next) => void handleUpdatePrintConfig(next)}
                isSaving={isSavingPrintConfig}
                subjectCount={activeStudent?.subjects?.length || 0}
                hasPkl={Boolean(activeStudent && (activeStudent.pklItems?.length || 0) > 0)}
              />
            </div>
          </div>

          {activeStudent ? (
            <ERaportDocumentView
              student={activeStudent}
              signatories={classData.signatories}
              settings={classData.settings}
              kopSuratConfig={classData.kopSuratConfig}
              jurusanName={jurusanName}
              rankingConfig={rankingConfig}
              printConfig={printConfig}
              totalClassStudents={mergedStudents.length}
              includeBiodata={includeBiodataOnPrint}
            />
          ) : (
            <div className="p-8 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              Belum ada siswa untuk ditampilkan pada pratinjau E-Raport.
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PENGATURAN SEMESTER & PENANDATANGAN */}
      {activeTab === 'pengaturan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm"
          >
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Konfigurasi Periode &amp; Penanggalan E-Raport
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pengaturan ini menjadi default untuk cetak E-Raport Wali Kelas dan tampilan Portal Siswa.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Tahun Pelajaran Aktif
                </label>
                <input
                  type="text"
                  value={settingsForm.academicYear}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, academicYear: e.target.value }))
                  }
                  placeholder="2025/2026"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Semester Aktif
                </label>
                <select
                  value={settingsForm.semester}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      semester: e.target.value === 'Genap' ? 'Genap' : 'Ganjil',
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Kota Penetapan Rapor
                </label>
                <input
                  type="text"
                  value={settingsForm.reportCity}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, reportCity: e.target.value }))
                  }
                  placeholder="Kota Bekasi"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Tanggal Pembagian Rapor
                </label>
                <input
                  type="text"
                  value={settingsForm.reportDate}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, reportDate: e.target.value }))
                  }
                  placeholder="19 Desember 2026"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Format Lembar Cetak E-Raport Siswa
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSettingsForm((prev) => ({ ...prev, reportMode: 'kurmer' }))}
                  className={`p-3 rounded-xl border text-left transition ${
                    settingsForm.reportMode !== 'hybrid'
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Kurikulum Merdeka Resmi (Disarankan)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Tabel 4 kolom (tanpa KKM, predikat huruf, &amp; ranking), Mapel Umum vs Kejuruan, Kokurikuler, PKL &amp; Prestasi terintegrasi.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsForm((prev) => ({ ...prev, reportMode: 'hybrid' }))}
                  className={`p-3 rounded-xl border text-left transition ${
                    settingsForm.reportMode === 'hybrid'
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 ring-1 ring-indigo-500'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Mode Hybrid (Dengan KKM &amp; Peringkat)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Menambahkan kolom KKM, Predikat huruf (A/B/C), rata-rata nilai, dan peringkat di lembar rapor.
                  </div>
                </button>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isPending || (!access.canEditSettings && !access.isWaliKelas)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm"
              >
                <Save size={14} /> Simpan Pengaturan E-Raport
              </button>
            </div>

            {/* Pengaturan Peringkat Kelas Per Kelas */}
            {selectedClass && (
              <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Trophy size={14} className="text-amber-500" />
                      <span>Tampilan Ranking Rapor — Kelas {selectedClass}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Berlaku untuk lembar cetak wali kelas &amp; tampilan rapor di Portal Siswa. Siswa di luar batas tidak menampilkan baris ranking.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSavingRanking}
                    onClick={() =>
                      void handleUpdateRankingConfig({
                        enabled: !rankingConfig.enabled,
                        limit: rankingConfig.limit,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer shrink-0 ${
                      rankingConfig.enabled
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {rankingConfig.enabled ? 'Aktif (ON)' : 'Nonaktif (OFF)'}
                  </button>
                </div>

                {rankingConfig.enabled && (
                  <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {RANKING_LIMIT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isSavingRanking}
                          onClick={() =>
                            void handleUpdateRankingConfig({
                              enabled: true,
                              limit: preset,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                            rankingConfig.limit === preset
                              ? 'bg-amber-500 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {preset === 0 ? 'Semua Siswa' : `Sampai Rank ${preset}`}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          Batas custom:
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={customRankInput}
                          onChange={(e) => setCustomRankInput(e.target.value)}
                          className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-center"
                        />
                        <button
                          type="button"
                          disabled={isSavingRanking || !customRankInput}
                          onClick={() => {
                            const n = Math.max(1, Math.min(999, Math.floor(Number(customRankInput) || 0)));
                            if (n > 0) void handleUpdateRankingConfig({ enabled: true, limit: n });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                        >
                          Simpan Batas
                        </button>
                      </div>
                      <span className="font-bold text-amber-800 dark:text-amber-200">
                        Menampilkan ranking {visibleRankedCount} dari {mergedStudents.length} siswa
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Verifikasi Penandatangan */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Verifikasi Penandatangan Resmi &amp; Kop Sekolah
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nama dan NIP diambil otomatis dari jabatan akun guru dan pengaturan Kop Surat sekolah.
              </p>
            </div>

            {classData && (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-slate-500 font-semibold">Kepala Sekolah</div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {classData.signatories.headmasterName}
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-300">
                      {formatTeacherIdentityPrint(classData.signatories.headmasterNip, 'NIP. Belum diisi')}
                    </div>
                  </div>
                  <Award size={22} className="text-amber-500 shrink-0" />
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-slate-500 font-semibold">
                      Wali Kelas {classData.className}
                    </div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {classData.signatories.waliKelasName}
                    </div>
                    <div className="font-mono text-slate-600 dark:text-slate-300">
                      {formatTeacherIdentityPrint(
                        classData.signatories.waliKelasNip,
                        'NIP/NUPTK/NIY. Belum diisi pada Data Akun Guru'
                      )}
                    </div>
                  </div>
                  <BookOpen size={22} className="text-indigo-500 shrink-0" />
                </div>

                <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50 space-y-2">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">
                    Kop Surat &amp; Stempel: {classData.kopSuratConfig.schoolName}
                  </div>
                  <p className="text-indigo-800/80 dark:text-indigo-300/80">
                    Jika NIP guru/kepsek, logo sekolah, atau stempel digital belum lengkap, Admin Utama dapat memperbaruinya pada menu Data Akun Guru atau Pengaturan Kop Surat.
                  </p>
                  {access.isSuperAdmin && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        href="/admin/users"
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-bold text-indigo-700 dark:text-indigo-300"
                      >
                        Edit Jabatan &amp; NIP Guru →
                      </Link>
                      <Link
                        href="/admin/settings"
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-bold text-indigo-700 dark:text-indigo-300"
                      >
                        Edit Kop Surat &amp; Stempel →
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL CETAK LEGER RESMI (#cbt-print-portal) */}
      {classData && (
        <CbtPrintModalWrapper
          isOpen={showLegerPrintModal}
          onClose={() => setShowLegerPrintModal(false)}
          title={`Leger Nilai Resmi Kelas ${classData.className}`}
          subtitle={`${selectedYear} • Semester ${selectedSemester}`}
          printButtonText="Cetak / Simpan PDF Leger"
          maxWidth="max-w-6xl"
        >
          <div className="bg-white text-black font-serif p-6 rounded-xl border border-slate-300 print:border-0 print:p-0 space-y-4">
            <CbtOfficialKopSurat
              config={classData.kopSuratConfig}
              documentTitle={`LEGER NILAI HASIL BELAJAR KELAS ${classData.className.toUpperCase()}`}
              documentNumber={`Tahun Pelajaran ${selectedYear} • Semester ${selectedSemester}`}
            />

            <table className="w-full border-collapse border border-slate-800 text-[10px]">
              <thead>
                <tr className="bg-slate-100">
                  <th rowSpan={2} className="border border-slate-800 p-1 text-center w-7">No</th>
                  <th rowSpan={2} className="border border-slate-800 p-1.5 text-left min-w-[140px]">Nama Siswa</th>
                  {(() => {
                    const countA = classData.subjects.filter((s) => (s.groupCode || (s.category.startsWith('A.') ? 'A' : 'B')) === 'A').length;
                    const countB = classData.subjects.length - countA;
                    return (
                      <>
                        {countA > 0 && (
                          <th colSpan={countA} className="border border-slate-800 p-1 text-center font-bold bg-slate-200/70">
                            A. Kelompok Mata Pelajaran Umum
                          </th>
                        )}
                        {countB > 0 && (
                          <th colSpan={countB} className="border border-slate-800 p-1 text-center font-bold bg-slate-200/70">
                            B. Kelompok Mata Pelajaran Kejuruan
                          </th>
                        )}
                      </>
                    );
                  })()}
                  <th rowSpan={2} className="border border-slate-800 p-1 text-center">Rata2</th>
                  <th rowSpan={2} className="border border-slate-800 p-1 text-center">Rank</th>
                  <th rowSpan={2} className="border border-slate-800 p-1 text-center">S/I/A</th>
                </tr>
                <tr className="bg-slate-50">
                  {classData.subjects.map((subj) => (
                    <th key={subj.id} className="border border-slate-800 p-1 text-center align-bottom">
                      <div className="font-bold leading-tight">{formatShortSubjectName(subj.name)}</div>
                      <div className="text-[8px] font-mono text-slate-600">{subj.code}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mergedStudents.map((st, idx) => (
                  <tr key={st.studentKey}>
                    <td className="border border-slate-800 p-1 text-center">{idx + 1}</td>
                    <td className="border border-slate-800 p-1.5 font-semibold">{st.studentName}</td>
                    {classData.subjects.map((subj) => {
                      const item = st.subjects.find((s) => s.subjectId === subj.id);
                      return (
                        <td key={subj.id} className="border border-slate-800 p-1 text-center">
                          {item ? (item.isEvaluated ? item.finalScore : '-') : '—'}
                        </td>
                      );
                    })}
                    <td className="border border-slate-800 p-1 text-center font-bold">
                      {st.totalEvaluated > 0 ? st.averageScore.toFixed(1) : '-'}
                    </td>
                    <td className="border border-slate-800 p-1 text-center font-bold">
                      {st.rank > 0 ? st.rank : '-'}
                    </td>
                    <td className="border border-slate-800 p-1 text-center">
                      {st.sickDays}/{st.permitDays}/{st.absentDays}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Legenda Kode, Nama Lengkap & Guru Pengampu pada Dokumen Cetak */}
            <div className="text-[9px] text-slate-700 border border-slate-400 rounded p-2.5">
              <div className="font-bold uppercase mb-1.5">Keterangan Mata Pelajaran &amp; Guru Pengampu:</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
                {classData.subjects.map((subj, i) => (
                  <div key={subj.id}>
                    <span className="font-bold">{i + 1}. {formatShortSubjectName(subj.name)}</span>{' '}
                    <span className="font-mono">[{subj.code}]</span>: {subj.name} — {subj.teacherName} (KKM {subj.kkm})
                  </div>
                ))}
              </div>
            </div>

            <CbtOfficialSignatures
              mode="two-column"
              config={classData.kopSuratConfig}
              headmasterName={classData.signatories.headmasterName}
              headmasterNip={
                classData.signatories.headmasterNip ||
                classData.kopSuratConfig.headmasterNip ||
                ''
              }
              roleTitle={`Wali Kelas ${classData.className}`}
              teacherName={classData.signatories.waliKelasName}
              teacherNip={classData.signatories.waliKelasNip || undefined}
              subTitle={formatTeacherIdentityPrint(
                classData.signatories.waliKelasNip,
                'NIP/NUPTK. -'
              )}
              city={classData.settings.reportCity || classData.kopSuratConfig.city}
              dateString={classData.settings.reportDate}
            />
          </div>
        </CbtPrintModalWrapper>
      )}

      {/* MODAL CETAK E-RAPORT RESMI (#cbt-print-portal) */}
      {classData && (
        <CbtPrintModalWrapper
          isOpen={showRaportPrintModal}
          onClose={() => setShowRaportPrintModal(false)}
          title={
            printMode === 'batch'
              ? `Cetak Massal E-Raport Kelas ${classData.className} (${mergedStudents.length} Siswa)`
              : `Cetak E-Raport Resmi — ${activeStudent?.studentName || ''}`
          }
          subtitle={`Ukuran ${EREPORT_PAPER_SPECS[printConfig.paperSize].label} (${EREPORT_PAPER_SPECS[printConfig.paperSize].dimensionsText}) • Margin ${EREPORT_MARGIN_SPECS[printConfig.marginPreset].label} • ${selectedYear} Semester ${selectedSemester}`}
          printButtonText={`Cetak / Simpan PDF (${EREPORT_PAPER_SPECS[printConfig.paperSize].shortLabel})`}
          maxWidth="max-w-5xl"
          printPageStyle={buildEReportPageCss(printConfig)}
          headerExtra={
            <ERaportPrintControlsBar
              config={printConfig}
              onChange={(next) => void handleUpdatePrintConfig(next)}
              isSaving={isSavingPrintConfig}
              compact
              subjectCount={activeStudent?.subjects?.length || 0}
              hasPkl={Boolean(activeStudent && (activeStudent.pklItems?.length || 0) > 0)}
            />
          }
        >
          <div className="space-y-8 print:space-y-0">
            {printMode === 'batch' ? (
              mergedStudents.map((st, idx) => (
                <ERaportDocumentView
                  key={st.studentKey}
                  student={st}
                  signatories={classData.signatories}
                  settings={classData.settings}
                  kopSuratConfig={classData.kopSuratConfig}
                  jurusanName={jurusanName}
                  rankingConfig={rankingConfig}
                  printConfig={printConfig}
                  totalClassStudents={mergedStudents.length}
                  includeBiodata={includeBiodataOnPrint}
                  pageBreakAfter={idx < mergedStudents.length - 1}
                />
              ))
            ) : activeStudent ? (
              <ERaportDocumentView
                student={activeStudent}
                signatories={classData.signatories}
                settings={classData.settings}
                kopSuratConfig={classData.kopSuratConfig}
                jurusanName={jurusanName}
                rankingConfig={rankingConfig}
                printConfig={printConfig}
                totalClassStudents={mergedStudents.length}
                includeBiodata={includeBiodataOnPrint}
              />
            ) : null}
          </div>
        </CbtPrintModalWrapper>
      )}

      {/* MODAL KELOLA NILAI PRAKERIN / PKL SE-KELAS */}
      {classData && (
        <PklBatchManagerModal
          isOpen={showPklBatchModal}
          className={classData.className}
          students={mergedStudents}
          canEdit={Boolean(access.canEditWaliFields)}
          onClose={() => setShowPklBatchModal(false)}
          onSaveBatch={handleSaveBatchPkl}
        />
      )}

      {/* MODAL KONFIRMASI SINKRON CBT KE E-RAPORT */}
      {showSyncCbtConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 print:hidden">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <RefreshCw size={18} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Sinkronkan Nilai CBT Kelas {selectedClass}?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Proses ini hanya mengisi kolom <strong>UAS</strong> yang masih kosong atau berasal dari CBT murni.
                  Nilai UAS yang sudah disesuaikan secara manual oleh guru mapel/admin tetap <strong>terlindungi</strong> dan setiap perubahan otomatis dicatat dalam riwayat nilai.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSyncCbtConfirm(false)}
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeSyncCbtGrades}
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition inline-flex items-center gap-1.5"
              >
                <RefreshCw size={13} className={isPending ? 'animate-spin' : ''} />
                <span>Ya, Sinkronkan Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
