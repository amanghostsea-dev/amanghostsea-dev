'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Award,
  GraduationCap,
  Users,
  Save,
  CheckCircle2,
  AlertCircle,
  X,
  Printer,
  TrendingUp,
  Sparkles,
  Search,
  Loader2,
  RefreshCw,
  Wand2,
  SlidersHorizontal,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  History,
} from 'lucide-react';
import {
  updateSingleGrade,
  batchSaveGrades,
  getSubjectGradesFast,
  saveSubjectCompetencyConfigAction,
  resetDummyGradesAction,
  resetTaskAndMidGradesAction,
  syncSubjectCbtToUasAction,
  getSubjectGradeHistoryAction,
  restoreGradeFromHistoryAction,
} from './actions';
import { computeSmartReportScore, computeGradePredicate } from '@/lib/subject-seed';
import { parseSusulanGradeNote } from '@/lib/cbt-susulan';
import {
  EMPTY_COMPETENCY_CONFIG,
  SubjectCompetencyConfig,
  buildHybridCompetencyDescription,
  getPrimaryStudentCompetencyKey,
  resolveStudentCompetencyOverride,
  suggestDefaultTpsForSubject,
} from '@/lib/competency';

interface SubjectItem {
  id: string;
  code: string;
  name: string;
  category: string;
  classTarget: string;
  teacherName: string | null;
  day: string | null;
  time: string | null;
  room: string | null;
  kkm: number;
  credits: number;
}

interface GradeRecord {
  id: string;
  subjectId: string;
  studentId?: string | null;
  studentName: string;
  studentNis: string | null;
  studentClass: string;
  assignment: number;
  midExam: number;
  finalExam: number;
  finalGrade: string;
  notes: string | null;
  updatedBy: string | null;
  updatedAt: Date | string;
}

interface GradeHistoryItem {
  id: string;
  gradeId: string;
  studentName: string;
  studentClass: string;
  oldAssignment: number;
  oldMidExam: number;
  oldFinalExam: number;
  oldFinalGrade: string;
  oldUpdatedBy: string | null;
  newAssignment: number;
  newMidExam: number;
  newFinalExam: number;
  newFinalGrade: string;
  newUpdatedBy: string | null;
  changeType: string;
  changedAt: string | Date;
}

interface GuruNilaiClientProps {
  subjects: SubjectItem[];
  activeSubject: SubjectItem | null;
  initialGrades: GradeRecord[];
  initialCompetencyConfig?: SubjectCompetencyConfig;
  teacherName: string;
}

const LEGACY_DUMMY_NOTE_SET = new Set([
  '',
  'kemajuan belajar sangat baik, aktif dalam praktikum dan diskusi kelas.',
  'kemajuan belajar sangat baik.',
  'menunggu penilaian guru pengampu.',
  'mata pelajaran baru ditambahkan.',
  'mata pelajaran ditambahkan secara kolektif oleh super admin.',
]);

function isLegacyDummyRow(g: GradeRecord): boolean {
  if (g.assignment !== 85 || g.midExam !== 80 || g.finalExam !== 85 || g.finalGrade !== 'A') {
    return false;
  }
  const normalizedNote = (g.notes || '').trim().toLowerCase();
  if (
    normalizedNote.includes('cbt') ||
    normalizedNote.includes('susulan') ||
    normalizedNote.includes('terjadwal:')
  ) {
    return false;
  }
  return LEGACY_DUMMY_NOTE_SET.has(normalizedNote);
}

function isMisplacedCbtRow(g: GradeRecord): boolean {
  const raw = (g.notes || '').trim();
  if (!raw.startsWith('Sinkronisasi Otomatis CBT:')) return false;
  if (Math.round(g.finalExam) > 0) return false;
  const m =
    raw.match(/Final\s*\([A-Z_]+\):\s*(\d+)/i) ||
    raw.match(/Susulan Murni:\s*(\d+)/i) ||
    raw.match(/Skor:\s*(\d+)/i);
  if (!m) return false;
  const synced = Number(m[1]);
  if (synced <= 0) return false;
  return Math.round(g.assignment) === synced || Math.round(g.midExam) === synced;
}

export default function GuruNilaiClient({
  subjects,
  activeSubject,
  initialGrades,
  initialCompetencyConfig = EMPTY_COMPETENCY_CONFIG,
  teacherName,
}: GuruNilaiClientProps) {
  const [grades, setGrades] = useState<GradeRecord[]>(initialGrades);
  const [baselineGrades, setBaselineGrades] = useState<GradeRecord[]>(initialGrades);
  const [compConfig, setCompConfig] = useState<SubjectCompetencyConfig>(initialCompetencyConfig);
  const [baselineCompConfig, setBaselineCompConfig] =
    useState<SubjectCompetencyConfig>(initialCompetencyConfig);
  const [showTpPanel, setShowTpPanel] = useState(false);
  const [isSavingTp, setIsSavingTp] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(activeSubject?.id || '');
  const [loadedSubjectId, setLoadedSubjectId] = useState<string>(activeSubject?.id || '');
  const [isLoadingSubject, setIsLoadingSubject] = useState(false);
  const [isRefreshingCached, setIsRefreshingCached] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [repairOnSync, setRepairOnSync] = useState(true);
  const [rowSavingId, setRowSavingId] = useState<string | null>(null);
  const [confirmResetModal, setConfirmResetModal] = useState<
    | null
    | { kind: 'dummy' }
    | { kind: 'reset-all-task-mid' }
    | { kind: 'reset-row-task-mid'; row: GradeRecord }
    | { kind: 'sync-cbt-uas' }
  >(null);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [restoringHistoryId, setRestoringHistoryId] = useState<string | null>(null);
  const [gradeHistory, setGradeHistory] = useState<GradeHistoryItem[]>([]);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);

  const gradesCacheRef = useRef<Record<string, GradeRecord[]>>(
    activeSubject?.id ? { [activeSubject.id]: initialGrades } : {}
  );
  const baselineGradesCacheRef = useRef<Record<string, GradeRecord[]>>(
    activeSubject?.id ? { [activeSubject.id]: initialGrades } : {}
  );
  const compCacheRef = useRef<Record<string, SubjectCompetencyConfig>>(
    activeSubject?.id ? { [activeSubject.id]: initialCompetencyConfig } : {}
  );
  const baselineCompCacheRef = useRef<Record<string, SubjectCompetencyConfig>>(
    activeSubject?.id ? { [activeSubject.id]: initialCompetencyConfig } : {}
  );
  const dirtySubjectIdsRef = useRef<Set<string>>(new Set());
  const latestRequestRef = useRef<number>(0);

  // Sinkronkan state saat props server berubah (sesuai aturan React 19 tanpa cascading effect)
  const [syncedServerKey, setSyncedServerKey] = useState(
    () => `${activeSubject?.id || ''}::${initialGrades.length}`
  );
  const [syncedInitialGrades, setSyncedInitialGrades] = useState(initialGrades);
  const [syncedInitialComp, setSyncedInitialComp] = useState(initialCompetencyConfig);

  if (
    initialGrades !== syncedInitialGrades ||
    initialCompetencyConfig !== syncedInitialComp ||
    syncedServerKey !== `${activeSubject?.id || ''}::${initialGrades.length}`
  ) {
    const subId = activeSubject?.id || '';
    setSyncedInitialGrades(initialGrades);
    setSyncedInitialComp(initialCompetencyConfig);
    setSyncedServerKey(`${subId}::${initialGrades.length}`);
    setGrades(initialGrades);
    setBaselineGrades(initialGrades);
    setCompConfig(initialCompetencyConfig);
    setBaselineCompConfig(initialCompetencyConfig);
    setSelectedSubjectId(subId);
    setLoadedSubjectId(subId);
    setIsLoadingSubject(false);
    setIsRefreshingCached(false);
  }

  useEffect(() => {
    const subId = activeSubject?.id || '';
    if (subId) {
      gradesCacheRef.current[subId] = initialGrades;
      baselineGradesCacheRef.current[subId] = initialGrades;
      compCacheRef.current[subId] = initialCompetencyConfig;
      baselineCompCacheRef.current[subId] = initialCompetencyConfig;
    }
  }, [initialGrades, initialCompetencyConfig, activeSubject?.id]);

  // Preload 1-2 mapel berikutnya di background agar pindah mapel terasa instan
  useEffect(() => {
    if (!activeSubject?.id || subjects.length <= 1) return;
    const idx = subjects.findIndex((s) => s.id === activeSubject.id);
    const nextCandidates = [subjects[idx + 1], subjects[idx + 2]].filter(Boolean);
    const timer = setTimeout(() => {
      nextCandidates.forEach(async (cand) => {
        if (!cand || gradesCacheRef.current[cand.id]) return;
        const res = await getSubjectGradesFast(cand.id);
        if (res?.success && res.grades && !gradesCacheRef.current[cand.id]) {
          const loaded = res.grades as GradeRecord[];
          gradesCacheRef.current[cand.id] = loaded;
          baselineGradesCacheRef.current[cand.id] = loaded;
          if (res.competencyConfig) {
            compCacheRef.current[cand.id] = res.competencyConfig;
            baselineCompCacheRef.current[cand.id] = res.competencyConfig;
          }
        }
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [activeSubject?.id, subjects]);

  const showNotify = (type: 'success' | 'error', message: string) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 4000);
  };

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || activeSubject;
  const kkm = currentSubject?.kkm || 75;
  const isSubjectTransitioning = isLoadingSubject || (Boolean(selectedSubjectId) && selectedSubjectId !== loadedSubjectId);

  const handleSubjectChange = async (newSubjectId: string) => {
    if (!newSubjectId || newSubjectId === selectedSubjectId) return;

    // Jika masih ada perubahan yang belum tersimpan di mapel sebelumnya, langsung simpan ke DB sebelum pindah
    if (loadedSubjectId && (dirtyRows.length > 0 || isTpListDirty) && !isSaving) {
      await persistBatchChanges({
        subjectId: loadedSubjectId,
        rowsToSave: dirtyRows,
        snapshotGrades: grades,
        snapshotComp: compConfig,
        snapshotBaseComp: baselineCompConfig,
        silent: true,
      });
    } else if (loadedSubjectId) {
      gradesCacheRef.current[loadedSubjectId] = grades;
      baselineGradesCacheRef.current[loadedSubjectId] = baselineGrades;
      compCacheRef.current[loadedSubjectId] = compConfig;
      baselineCompCacheRef.current[loadedSubjectId] = baselineCompConfig;
    }

    const reqId = ++latestRequestRef.current;
    setSelectedSubjectId(newSubjectId);
    setSelectedClassFilter('ALL');

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/portal/guru/nilai?subjectId=${encodeURIComponent(newSubjectId)}`);
    }

    const cached = gradesCacheRef.current[newSubjectId];
    const cachedBase = baselineGradesCacheRef.current[newSubjectId] || cached;
    const cachedComp = compCacheRef.current[newSubjectId];
    const cachedBaseComp = baselineCompCacheRef.current[newSubjectId] || cachedComp;
    if (cached) {
      // Instan 0ms dari cache sesi + segarkan di background tanpa delay
      setGrades(cached);
      setBaselineGrades(cachedBase || cached);
      if (cachedComp) setCompConfig(cachedComp);
      if (cachedBaseComp) setBaselineCompConfig(cachedBaseComp);
      setLoadedSubjectId(newSubjectId);
      setIsLoadingSubject(false);
      setIsRefreshingCached(true);
    } else {
      // Kosongkan segera agar angka mapel lama MUSTAHIL tampil di bawah judul mapel baru
      setGrades([]);
      setBaselineGrades([]);
      setCompConfig(EMPTY_COMPETENCY_CONFIG);
      setBaselineCompConfig(EMPTY_COMPETENCY_CONFIG);
      setIsLoadingSubject(true);
      setIsRefreshingCached(false);
    }

    try {
      const res = await getSubjectGradesFast(newSubjectId);
      if (latestRequestRef.current !== reqId) return;

      if (res.error) {
        showNotify('error', res.error);
        setIsLoadingSubject(false);
        setIsRefreshingCached(false);
        return;
      }

      if (res.grades) {
        const freshGrades = res.grades as GradeRecord[];
        const freshComp = res.competencyConfig || EMPTY_COMPETENCY_CONFIG;
        baselineGradesCacheRef.current[newSubjectId] = freshGrades;
        baselineCompCacheRef.current[newSubjectId] = freshComp;
        if (!cached || !dirtySubjectIdsRef.current.has(newSubjectId)) {
          gradesCacheRef.current[newSubjectId] = freshGrades;
          compCacheRef.current[newSubjectId] = freshComp;
          setGrades(freshGrades);
          setBaselineGrades(freshGrades);
          setCompConfig(freshComp);
          setBaselineCompConfig(freshComp);
          setLoadedSubjectId(newSubjectId);
        }
      }
    } catch {
      if (latestRequestRef.current === reqId) {
        showNotify('error', 'Gagal memuat data mata pelajaran.');
      }
    } finally {
      if (latestRequestRef.current === reqId) {
        setIsLoadingSubject(false);
        setIsRefreshingCached(false);
      }
    }
  };

  const setStudentCompetencyOverride = (
    g: GradeRecord,
    mode: 'auto' | 'manual',
    manualText: string
  ) => {
    const primaryKey = getPrimaryStudentCompetencyKey(g.studentId, g.studentName);
    const nameKey = `name:${g.studentName.trim().toLowerCase()}`;
    if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);

    setCompConfig((prev) => {
      const nextOverrides = { ...prev.overrides };
      if (primaryKey !== nameKey) delete nextOverrides[nameKey];
      if (mode === 'auto' && !manualText.trim()) {
        delete nextOverrides[primaryKey];
      } else {
        nextOverrides[primaryKey] = { mode, manualText };
      }
      return { ...prev, overrides: nextOverrides };
    });
  };

  const handleGenerateSuggestedTps = () => {
    if (!currentSubject) return;
    const suggested = suggestDefaultTpsForSubject(currentSubject.name);
    if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);
    setCompConfig((prev) => ({ ...prev, tpList: suggested }));
    showNotify('success', `Draf ${suggested.length} Tujuan Pembelajaran (TP) otomatis diisi! Klik "Simpan Pengaturan TP" untuk menerapkan ke E-Raport.`);
  };

  const handleSaveCompetencyPanel = async () => {
    if (!currentSubject || isSubjectTransitioning) return;
    setIsSavingTp(true);
    try {
      const res = await saveSubjectCompetencyConfigAction(currentSubject.id, compConfig);
      if (res.error) {
        showNotify('error', res.error);
      } else if (res.competencyConfig) {
        setCompConfig(res.competencyConfig);
        setBaselineCompConfig(res.competencyConfig);
        compCacheRef.current[currentSubject.id] = res.competencyConfig;
        baselineCompCacheRef.current[currentSubject.id] = res.competencyConfig;
        if (dirtyRows.length === 0) {
          dirtySubjectIdsRef.current.delete(currentSubject.id);
        }
        showNotify('success', 'Bank TP & pengaturan Capaian Kompetensi tersimpan dan tersinkron ke E-Raport!');
      }
    } catch {
      showNotify('error', 'Gagal menyimpan pengaturan Capaian Kompetensi.');
    } finally {
      setIsSavingTp(false);
    }
  };

  const handleResetAllCompetencyToAuto = async () => {
    if (!currentSubject || isSubjectTransitioning) return;
    const nextConfig: SubjectCompetencyConfig = { ...compConfig, overrides: {} };
    setCompConfig(nextConfig);
    setIsSavingTp(true);
    try {
      const res = await saveSubjectCompetencyConfigAction(currentSubject.id, nextConfig);
      if (res.competencyConfig) {
        setCompConfig(res.competencyConfig);
        setBaselineCompConfig(res.competencyConfig);
        compCacheRef.current[currentSubject.id] = res.competencyConfig;
        baselineCompCacheRef.current[currentSubject.id] = res.competencyConfig;
        if (dirtyRows.length === 0) {
          dirtySubjectIdsRef.current.delete(currentSubject.id);
        }
        showNotify('success', 'Semua siswa dikembalikan ke mode Capaian Kompetensi Otomatis.');
      }
    } finally {
      setIsSavingTp(false);
    }
  };

  const handleCopyAllAutoToManual = () => {
    if (!currentSubject || isSubjectTransitioning) return;
    if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);
    const nextOverrides: SubjectCompetencyConfig['overrides'] = {};
    for (const g of grades) {
      const isEval = g.assignment > 0 || g.midExam > 0 || g.finalExam > 0;
      const score = isEval ? computeSmartReportScore(g.assignment, g.midExam, g.finalExam) : 0;
      const autoText = buildHybridCompetencyDescription({
        subjectName: currentSubject.name,
        finalScore: score,
        kkm,
        isEvaluated: isEval,
        tpList: compConfig.tpList,
        override: null,
        customNotes: g.notes,
      }).text;
      const primaryKey = getPrimaryStudentCompetencyKey(g.studentId, g.studentName);
      nextOverrides[primaryKey] = { mode: 'manual', manualText: autoText };
    }
    setCompConfig((prev) => ({ ...prev, overrides: nextOverrides }));
    showNotify('success', 'Draft deskripsi otomatis disalin ke mode Manual untuk semua siswa. Silakan ubah sesuai kebutuhan lalu klik Simpan Semua Nilai.');
  };

  const handleInputChange = (
    gradeId: string,
    field: 'assignment' | 'midExam' | 'finalExam' | 'notes',
    value: string | number
  ) => {
    if (selectedSubjectId) {
      dirtySubjectIdsRef.current.add(selectedSubjectId);
    }
    setGrades((prev) =>
      prev.map((g) => {
        if (g.id !== gradeId) return g;

        const updated = { ...g, [field]: value };
        if (field !== 'notes') {
          const numValue = Math.min(100, Math.max(0, Number(value) || 0));
          updated[field] = numValue;

          const fScore = computeSmartReportScore(
            field === 'assignment' ? numValue : g.assignment,
            field === 'midExam' ? numValue : g.midExam,
            field === 'finalExam' ? numValue : g.finalExam
          );
          updated.finalGrade = computeGradePredicate(fScore);
        }
        return updated;
      })
    );
  };

  const baselineById = new Map(baselineGrades.map((b) => [b.id, b]));

  const isGradeRowDirty = (g: GradeRecord): boolean => {
    const base = baselineById.get(g.id);
    if (!base) return true;
    if (
      g.assignment !== base.assignment ||
      g.midExam !== base.midExam ||
      g.finalExam !== base.finalExam ||
      (g.notes || '') !== (base.notes || '')
    ) {
      return true;
    }
    const currOv = resolveStudentCompetencyOverride(compConfig, g.studentId, g.studentName);
    const baseOv = resolveStudentCompetencyOverride(baselineCompConfig, g.studentId, g.studentName);
    const currMode = currOv?.mode || 'auto';
    const baseMode = baseOv?.mode || 'auto';
    const currText = (currOv?.manualText || '').trim();
    const baseText = (baseOv?.manualText || '').trim();
    return currMode !== baseMode || currText !== baseText;
  };

  const dirtyRows = grades.filter((g) => isGradeRowDirty(g));
  const isTpListDirty =
    JSON.stringify(compConfig.tpList) !== JSON.stringify(baselineCompConfig.tpList);
  const hasUnsavedChanges = dirtyRows.length > 0 || isTpListDirty;
  const legacyDummyCount = grades.filter((g) => isLegacyDummyRow(g)).length;
  const taskMidFilledCount = grades.filter((g) => g.assignment > 0 || g.midExam > 0).length;
  const misplacedCbtCount = grades.filter((g) => isMisplacedCbtRow(g)).length;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleSaveRow = async (g: GradeRecord) => {
    setRowSavingId(g.id);
    try {
      const primaryKey = getPrimaryStudentCompetencyKey(g.studentId, g.studentName);
      const nameKey = `name:${g.studentName.trim().toLowerCase()}`;
      const existingOv = resolveStudentCompetencyOverride(compConfig, g.studentId, g.studentName);

      const res = await updateSingleGrade(g.id, {
        assignment: g.assignment,
        midExam: g.midExam,
        finalExam: g.finalExam,
        notes: g.notes || '',
        ...(currentSubject
          ? {
              competencyOverride: {
                subjectId: currentSubject.id,
                studentKey: primaryKey,
                altStudentKey: primaryKey !== nameKey ? nameKey : undefined,
                mode: existingOv?.mode || 'auto',
                manualText: existingOv?.manualText || '',
              },
            }
          : {}),
      });

      if (res.error) {
        showNotify('error', res.error);
      } else {
        const nextBaselineGrades = baselineGrades.some((b) => b.id === g.id)
          ? baselineGrades.map((b) => (b.id === g.id ? { ...g } : b))
          : [...baselineGrades, { ...g }];
        const nextBaseOverrides = { ...baselineCompConfig.overrides };
        if (primaryKey !== nameKey) delete nextBaseOverrides[nameKey];
        if ((existingOv?.mode || 'auto') === 'manual' || existingOv?.manualText?.trim()) {
          nextBaseOverrides[primaryKey] = {
            mode: existingOv?.mode || 'auto',
            manualText: existingOv?.manualText?.trim() || '',
          };
        } else {
          delete nextBaseOverrides[primaryKey];
        }
        const nextBaseComp: SubjectCompetencyConfig = {
          ...baselineCompConfig,
          overrides: nextBaseOverrides,
        };

        setBaselineGrades(nextBaselineGrades);
        setBaselineCompConfig(nextBaseComp);

        if (selectedSubjectId) {
          gradesCacheRef.current[selectedSubjectId] = grades;
          baselineGradesCacheRef.current[selectedSubjectId] = nextBaselineGrades;
          compCacheRef.current[selectedSubjectId] = compConfig;
          baselineCompCacheRef.current[selectedSubjectId] = nextBaseComp;
          const remainingDirty = grades.some((row) => row.id !== g.id && isGradeRowDirty(row));
          if (!remainingDirty && !isTpListDirty) {
            dirtySubjectIdsRef.current.delete(selectedSubjectId);
          }
        }
        showNotify('success', `Nilai & capaian ${g.studentName} berhasil disimpan!`);
      }
    } catch {
      showNotify('error', 'Gagal menyimpan nilai');
    } finally {
      setRowSavingId(null);
    }
  };

  const persistBatchChanges = async (params: {
    subjectId: string;
    rowsToSave: GradeRecord[];
    snapshotGrades: GradeRecord[];
    snapshotComp: SubjectCompetencyConfig;
    snapshotBaseComp: SubjectCompetencyConfig;
    silent?: boolean;
  }): Promise<boolean> => {
    const { subjectId, rowsToSave, snapshotGrades, snapshotComp, snapshotBaseComp, silent } = params;
    const targetRows = rowsToSave.map((g) => ({
      id: g.id,
      assignment: g.assignment,
      midExam: g.midExam,
      finalExam: g.finalExam,
      notes: g.notes || '',
    }));
    const compChanged = JSON.stringify(snapshotComp) !== JSON.stringify(snapshotBaseComp);
    if (targetRows.length === 0 && !compChanged) return true;

    if (silent) setIsAutoSaving(true);
    else setIsSaving(true);

    try {
      const res = await batchSaveGrades(
        subjectId,
        targetRows,
        compChanged ? snapshotComp : undefined
      );
      if (res.error) {
        if (!silent) showNotify('error', res.error);
        else showNotify('error', `Gagal auto-save: ${res.error}`);
        return false;
      }

      const savedMap = new Map(rowsToSave.map((r) => [r.id, { ...r }]));
      const syncedComp = res.competencyConfig || snapshotComp;

      setBaselineGrades((prev) => {
        const next = prev.map((b) => savedMap.get(b.id) || b);
        for (const r of rowsToSave) {
          if (!next.some((b) => b.id === r.id)) next.push({ ...r });
        }
        baselineGradesCacheRef.current[subjectId] = next;
        return next;
      });
      setBaselineCompConfig(syncedComp);
      compCacheRef.current[subjectId] = syncedComp;
      baselineCompCacheRef.current[subjectId] = syncedComp;
      if (compChanged) {
        setCompConfig(syncedComp);
      }
      setLastSavedLabel(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );

      if (!silent) {
        showNotify(
          'success',
          targetRows.length > 0
            ? `${targetRows.length} perubahan siswa & capaian kompetensi berhasil disimpan ke database!`
            : 'Pengaturan TP & Capaian Kompetensi berhasil disimpan!'
        );
      }
      return true;
    } catch {
      showNotify('error', 'Gagal menyimpan perubahan nilai ke database');
      return false;
    } finally {
      if (silent) setIsAutoSaving(false);
      else setIsSaving(false);
    }
  };

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveRunnerRef = useRef<() => void>(() => {});
  autoSaveRunnerRef.current = () => {
    if (
      !currentSubject ||
      isSubjectTransitioning ||
      isSaving ||
      isAutoSaving ||
      isResetting ||
      Boolean(rowSavingId) ||
      !hasUnsavedChanges
    ) {
      return;
    }
    void persistBatchChanges({
      subjectId: currentSubject.id,
      rowsToSave: dirtyRows,
      snapshotGrades: grades,
      snapshotComp: compConfig,
      snapshotBaseComp: baselineCompConfig,
      silent: true,
    });
  };

  // Sinkronkan status dirty mapel secara deterministik agar tidak pernah tertinggal saat save bersamaan
  useEffect(() => {
    if (!loadedSubjectId) return;
    if (hasUnsavedChanges) {
      dirtySubjectIdsRef.current.add(loadedSubjectId);
    } else {
      dirtySubjectIdsRef.current.delete(loadedSubjectId);
    }
  }, [loadedSubjectId, hasUnsavedChanges]);

  // Auto-save otomatis ke database 1.5 detik setelah guru selesai mengetik agar nilai tidak pernah hilang saat relog
  useEffect(() => {
    if (
      !hasUnsavedChanges ||
      isSubjectTransitioning ||
      isSaving ||
      isAutoSaving ||
      isResetting ||
      rowSavingId
    ) {
      return;
    }
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveRunnerRef.current();
    }, 1500);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    grades,
    compConfig,
    hasUnsavedChanges,
    isSubjectTransitioning,
    isSaving,
    isAutoSaving,
    isResetting,
    rowSavingId,
  ]);

  // Segarkan otomatis dari DB saat tab dibuka kembali jika tidak ada draft aktif
  useEffect(() => {
    const handleVisibility = async () => {
      if (document.visibilityState !== 'visible') return;
      if (!currentSubject || hasUnsavedChanges || isSaving || isAutoSaving || isSubjectTransitioning) return;
      try {
        const res = await getSubjectGradesFast(currentSubject.id);
        if (res?.success && res.grades) {
          const fresh = res.grades as GradeRecord[];
          setGrades(fresh);
          setBaselineGrades(fresh);
          gradesCacheRef.current[currentSubject.id] = fresh;
          baselineGradesCacheRef.current[currentSubject.id] = fresh;
        }
      } catch {}
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [currentSubject?.id, hasUnsavedChanges, isSaving, isAutoSaving, isSubjectTransitioning]);

  const handleSaveAll = async () => {
    if (!currentSubject || isSubjectTransitioning) return;
    if (!hasUnsavedChanges) {
      showNotify('success', 'Semua nilai & capaian kompetensi sudah tersimpan.');
      return;
    }
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    await persistBatchChanges({
      subjectId: currentSubject.id,
      rowsToSave: dirtyRows,
      snapshotGrades: grades,
      snapshotComp: compConfig,
      snapshotBaseComp: baselineCompConfig,
      silent: false,
    });
  };

  const handleDiscardChanges = () => {
    if (!currentSubject) return;
    setGrades(baselineGrades);
    setCompConfig(baselineCompConfig);
    gradesCacheRef.current[currentSubject.id] = baselineGrades;
    compCacheRef.current[currentSubject.id] = baselineCompConfig;
    dirtySubjectIdsRef.current.delete(currentSubject.id);
    showNotify('success', 'Perubahan yang belum disimpan dikembalikan ke data tersimpan.');
  };

  const handleConfirmReset = async () => {
    if (!currentSubject || !confirmResetModal) return;
    setIsResetting(true);
    try {
      if (confirmResetModal.kind === 'dummy') {
        const res = await resetDummyGradesAction(currentSubject.id);
        if (res.error) {
          showNotify('error', res.error);
        } else if (res.grades) {
          const fresh = res.grades as GradeRecord[];
          setGrades(fresh);
          setBaselineGrades(fresh);
          gradesCacheRef.current[currentSubject.id] = fresh;
          baselineGradesCacheRef.current[currentSubject.id] = fresh;
          dirtySubjectIdsRef.current.delete(currentSubject.id);
          showNotify(
            'success',
            res.resetCount && res.resetCount > 0
              ? `${res.resetCount} baris nilai dummy bawaan (85/80/85) berhasil direset menjadi 0!`
              : 'Tidak ditemukan nilai dummy bawaan yang perlu dibersihkan.'
          );
        }
      } else if (confirmResetModal.kind === 'reset-all-task-mid') {
        const res = await resetTaskAndMidGradesAction(currentSubject.id);
        if (res.error) {
          showNotify('error', res.error);
        } else if (res.grades) {
          const fresh = res.grades as GradeRecord[];
          setGrades(fresh);
          setBaselineGrades(fresh);
          gradesCacheRef.current[currentSubject.id] = fresh;
          baselineGradesCacheRef.current[currentSubject.id] = fresh;
          dirtySubjectIdsRef.current.delete(currentSubject.id);
          showNotify(
            'success',
            res.resetCount && res.resetCount > 0
              ? `Nilai Tugas & UTS untuk ${res.resetCount} siswa direset ke 0 (Nilai UAS & susulan tetap aman).`
              : 'Semua nilai Tugas & UTS pada mapel ini sudah bernilai 0.'
          );
        }
      } else if (confirmResetModal.kind === 'reset-row-task-mid') {
        const targetRow = confirmResetModal.row;
        const res = await resetTaskAndMidGradesAction(currentSubject.id, [targetRow.id]);
        if (res.error) {
          showNotify('error', res.error);
        } else if (res.grades) {
          const fresh = res.grades as GradeRecord[];
          const updatedRow = fresh.find((f) => f.id === targetRow.id);
          if (updatedRow) {
            setGrades((prev) => prev.map((r) => (r.id === targetRow.id ? updatedRow : r)));
            setBaselineGrades((prev) =>
              prev.map((r) => (r.id === targetRow.id ? updatedRow : r))
            );
          }
          showNotify(
            'success',
            `Tugas & UTS ${targetRow.studentName} berhasil direset ke 0 (UAS tetap utuh).`
          );
        }
      } else if (confirmResetModal.kind === 'sync-cbt-uas') {
        const res = await syncSubjectCbtToUasAction(currentSubject.id, {
          repairMisplacedAndDummy: repairOnSync,
        });
        if (res.error) {
          showNotify('error', res.error);
        } else if (res.grades) {
          const fresh = res.grades as GradeRecord[];
          setGrades(fresh);
          setBaselineGrades(fresh);
          gradesCacheRef.current[currentSubject.id] = fresh;
          baselineGradesCacheRef.current[currentSubject.id] = fresh;
          dirtySubjectIdsRef.current.delete(currentSubject.id);
          if ((res.matchedExamCount || 0) === 0 && (res.repairedCount || 0) === 0) {
            showNotify(
              'error',
              'Belum ada ujian CBT berstatus PUBLISHED/ACTIVE/CLOSED dengan hasil siswa untuk mapel & kelas ini.'
            );
          } else {
            const parts: string[] = [];
            if ((res.syncedCount || 0) > 0) {
              parts.push(`${res.syncedCount} nilai ujian CBT tersinkron ke kolom UAS (40%)`);
            }
            if ((res.repairedCount || 0) > 0) {
              parts.push(`${res.repairedCount} baris dummy/CBT nyasar dirapikan`);
            }
            showNotify(
              'success',
              parts.length > 0
                ? `${parts.join(' • ')}. Nilai tertinggi Reguler/Susulan kini masuk kolom UAS!`
                : 'Semua nilai CBT sudah sinkron dengan kolom UAS.'
            );
          }
        }
      }
    } catch {
      showNotify('error', 'Terjadi kesalahan saat memproses nilai.');
    } finally {
      setIsResetting(false);
      setConfirmResetModal(null);
    }
  };

  const handleOpenHistory = async () => {
    if (!currentSubject) return;
    setShowHistoryModal(true);
    setIsLoadingHistory(true);
    try {
      const res = await getSubjectGradeHistoryAction(currentSubject.id);
      if (res.error) {
        showNotify('error', res.error);
      } else {
        setGradeHistory((res.history || []) as GradeHistoryItem[]);
      }
    } catch {
      showNotify('error', 'Gagal memuat riwayat perubahan nilai.');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleRestoreFromHistory = async (item: GradeHistoryItem) => {
    if (!currentSubject) return;
    setRestoringHistoryId(item.id);
    try {
      const res = await restoreGradeFromHistoryAction(item.id);
      if (res.error) {
        showNotify('error', res.error);
      } else {
        if (res.grades) {
          const fresh = res.grades as GradeRecord[];
          setGrades(fresh);
          setBaselineGrades(fresh);
          gradesCacheRef.current[currentSubject.id] = fresh;
          baselineGradesCacheRef.current[currentSubject.id] = fresh;
          dirtySubjectIdsRef.current.delete(currentSubject.id);
        }
        showNotify('success', res.message || `Nilai ${item.studentName} berhasil dipulihkan.`);
        const histRes = await getSubjectGradeHistoryAction(currentSubject.id);
        if (histRes.success && histRes.history) {
          setGradeHistory(histRes.history as GradeHistoryItem[]);
        }
      }
    } catch {
      showNotify('error', 'Gagal memulihkan nilai siswa.');
    } finally {
      setRestoringHistoryId(null);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Class breakdown for multi-class subjects
  const classCountMap = new Map<string, number>();
  for (const g of grades) {
    const cls = (g.studentClass || '').trim();
    if (cls) classCountMap.set(cls, (classCountMap.get(cls) || 0) + 1);
  }
  const classFilterOptions = Array.from(classCountMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  // Filtered grades by class & search
  const filteredGrades = grades.filter((g) => {
    const matchesClass =
      selectedClassFilter === 'ALL' || (g.studentClass || '').trim() === selectedClassFilter;
    if (!matchesClass) return false;
    return (
      g.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (g.studentNis && g.studentNis.includes(searchTerm)) ||
      (g.studentClass && g.studentClass.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  });

  // Statistics (disinkronkan dengan formula proporsional Kurikulum Merdeka E-Raport)
  const totalStudents = grades.length;
  const evaluatedGrades = grades.filter((g) => g.assignment > 0 || g.midExam > 0 || g.finalExam > 0);
  const avgFinalScore =
    evaluatedGrades.length > 0
      ? Math.round(
          evaluatedGrades.reduce(
            (acc, g) => acc + computeSmartReportScore(g.assignment, g.midExam, g.finalExam),
            0
          ) / evaluatedGrades.length
        )
      : 0;

  const passedCount = evaluatedGrades.filter(
    (g) => computeSmartReportScore(g.assignment, g.midExam, g.finalExam) >= kkm
  ).length;

  const passRate = evaluatedGrades.length > 0 ? Math.round((passedCount / evaluatedGrades.length) * 100) : 100;

  const susulanGradesSummary = grades.reduce(
    (acc, g) => {
      const info = parseSusulanGradeNote(g.notes);
      if (info) {
        acc.total += 1;
        if (info.isImprovedBySusulan) acc.improved += 1;
        if (info.isPureSusulan) acc.pure += 1;
      }
      return acc;
    },
    { total: 0, improved: 0, pure: 0 }
  );

  if (subjects.length === 0 || !currentSubject) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto py-10 font-sans">
        <div className="p-10 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto shadow-inner">
            <Award size={32} />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            Belum Ada Mata Pelajaran yang Di-Plotting
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Akun Guru <strong className="text-slate-900 dark:text-white">{teacherName}</strong> belum ditetapkan ke mata pelajaran atau kelas mengajar apapun oleh Super Admin.
          </p>
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 max-w-lg mx-auto text-xs text-slate-600 dark:text-slate-300 text-left space-y-2.5">
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles size={15} className="text-amber-500" />
              Langkah Untuk Mengaktifkan:
            </div>
            <ul className="list-disc pl-4 space-y-1.5 text-slate-600 dark:text-slate-300">
              <li>Hubungi Super Admin / Bagian Kurikulum sekolah.</li>
              <li>Minta Super Admin membuka menu <strong>Plotting & Mapel</strong> di dashboard admin.</li>
              <li>Pilih mata pelajaran & target kelas, lalu plot nama Anda sebagai Guru Pengampu.</li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-24 font-sans">
      {/* Top Banner Alert / Notification */}
      {notification && (
        <div
          className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-semibold shadow-lg transition-all animate-in fade-in slide-in-from-top-4 ${
            notification.type === 'success'
              ? 'bg-emerald-500 text-white shadow-emerald-500/20'
              : 'bg-rose-500 text-white shadow-rose-500/20'
          }`}
        >
          {notification.type === 'success' ? <CheckCircle2 size={20} /> : <AlertCircle size={20} />}
          <span>{notification.message}</span>
          <button
            onClick={() => setNotification(null)}
            className="ml-auto p-1 rounded-lg hover:bg-white/20 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold mb-2">
            <Award size={14} /> Buku Nilai Siswa (Leger Nilai Akademik)
          </div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight">
            Penanganan & Input Nilai Siswa
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
            Guru Pengampu: <strong className="text-gray-900 dark:text-white">{currentSubject?.teacherName || teacherName}</strong> • Nilai tersinkronisasi otomatis ke transkrip siswa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={handleDiscardChanges}
              disabled={isSaving || isResetting}
              className="px-3.5 py-2.5 bg-white dark:bg-gray-800 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-50 text-rose-700 dark:text-rose-300 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <X size={15} /> Batalkan ({dirtyRows.length})
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="px-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 text-gray-700 dark:text-gray-300 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center gap-2 cursor-pointer"
          >
            <Printer size={16} /> Cetak Leger Nilai
          </button>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={isSaving || isSubjectTransitioning || isResetting}
            className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-lg transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer ${
              hasUnsavedChanges
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30 ring-2 ring-emerald-400/50'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
            }`}
          >
            <Save size={16} />
            {isSaving
              ? 'Menyimpan...'
              : dirtyRows.length > 0
              ? `Simpan Perubahan (${dirtyRows.length})`
              : 'Simpan Semua Nilai'}
          </button>
        </div>
      </div>

      {/* Subject Selector & Quick Filter */}
      <div className="bg-white dark:bg-gray-900 p-5 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
          <div className="flex-1">
            <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5 uppercase tracking-wider">
              Pilih Mata Pelajaran Yang Diampu
            </label>
            <div className="relative">
              <select
                value={selectedSubjectId}
                onChange={(e) => handleSubjectChange(e.target.value)}
                className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-sm font-bold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.code}] {s.name} — Kelas {s.classTarget} (Guru: {s.teacherName || 'Belum diplot'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="w-full md:w-72">
            <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5 uppercase tracking-wider">
              Cari Nama / NISN / Kelas
            </label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
              <input
                type="text"
                placeholder="Ketik nama atau kelas..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-xs sm:text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        {classFilterOptions.length > 1 && (
          <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mr-1">
              Filter Kelas Mapel Gabungan:
            </span>
            <button
              type="button"
              onClick={() => setSelectedClassFilter('ALL')}
              className={`px-3 py-1 rounded-xl text-xs font-bold border transition cursor-pointer ${
                selectedClassFilter === 'ALL'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100'
              }`}
            >
              Semua Kelas ({grades.length})
            </button>
            {classFilterOptions.map(([clsName, count]) => (
              <button
                key={clsName}
                type="button"
                onClick={() => setSelectedClassFilter(clsName)}
                className={`px-3 py-1 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  selectedClassFilter === clsName
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                }`}
              >
                {clsName} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Stats Summary */}
      {currentSubject && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Users size={24} />
            </div>
            <div>
              <div className="text-2xl font-black text-gray-900 dark:text-white">{totalStudents} Siswa</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">Kelas {currentSubject.classTarget}</div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <TrendingUp size={24} />
            </div>
            <div>
              <div className="text-2xl font-black text-gray-900 dark:text-white">{avgFinalScore} / 100</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">Rata-rata Kelas</div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
              <Award size={24} />
            </div>
            <div>
              <div className="text-2xl font-black text-gray-900 dark:text-white">{kkm} Poin</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">Standar KKM Mapel</div>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
              <Sparkles size={24} />
            </div>
            <div>
              <div className="text-2xl font-black text-gray-900 dark:text-white">{passRate}%</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">Ketuntasan ({passedCount}/{totalStudents})</div>
            </div>
          </div>
        </div>
      )}

      {/* Panel Bank Tujuan Pembelajaran (TP) & Capaian Kompetensi Hybrid */}
      {currentSubject && (
        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-indigo-100 dark:border-indigo-900/40 shadow-sm overflow-hidden print:hidden">
          <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-indigo-50/80 via-white to-emerald-50/60 dark:from-indigo-950/30 dark:via-gray-900 dark:to-emerald-950/20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <SlidersHorizontal size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-gray-900 dark:text-white text-sm sm:text-base">
                    Pengaturan Capaian Kompetensi (E-Raport Kurmer)
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                    {compConfig.tpList.length > 0
                      ? `${compConfig.tpList.length} TP Aktif`
                      : 'Template Otomatis Standar'}
                  </span>
                  {Object.values(compConfig.overrides).filter((o) => o.mode === 'manual').length > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      {Object.values(compConfig.overrides).filter((o) => o.mode === 'manual').length} Manual Guru
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Isi Tujuan Pembelajaran (TP) agar deskripsi otomatis memakai materi mapel ini, atau ubah per siswa ke mode <strong>Manual</strong> langsung di tabel.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowTpPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-gray-800 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-50 transition cursor-pointer"
            >
              <span>{showTpPanel ? 'Tutup Pengaturan TP' : 'Atur Bank TP & Batch'}</span>
              {showTpPanel ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>

          {showTpPanel && (
            <div className="p-6 border-t border-indigo-100/80 dark:border-gray-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-gray-700 dark:text-gray-200">
                  Daftar Tujuan Pembelajaran (TP) — [{currentSubject.code}] {currentSubject.name}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateSuggestedTps}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 text-xs font-bold transition cursor-pointer"
                  >
                    <Wand2 size={13} />
                    <span>Generate Contoh TP Mapel</span>
                  </button>
                  {compConfig.tpList.length < 6 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);
                        setCompConfig((prev) => ({ ...prev, tpList: [...prev.tpList, ''] }));
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-xs font-bold transition cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Tambah TP</span>
                    </button>
                  )}
                </div>
              </div>

              {compConfig.tpList.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-gray-800/60 border border-dashed border-slate-200 dark:border-gray-700 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada TP khusus untuk mapel ini. Saat ini mode <strong>Otomatis</strong> menggunakan kalimat standar Kurikulum Merdeka. Klik <strong>Generate Contoh TP Mapel</strong> atau <strong>Tambah TP</strong> untuk membuat deskripsi otomatis berbasis materi asli!
                </div>
              ) : (
                <div className="space-y-2.5">
                  {compConfig.tpList.map((tp, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="px-2.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold text-xs shrink-0">
                        TP {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={tp}
                        placeholder="Contoh: Memahami nilai-nilai keimanan dan menerapkannya dalam perilaku sehari-hari"
                        onChange={(e) => {
                          const val = e.target.value;
                          if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);
                          setCompConfig((prev) => {
                            const nextList = [...prev.tpList];
                            nextList[idx] = val;
                            return { ...prev, tpList: nextList };
                          });
                        }}
                        className="flex-1 px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedSubjectId) dirtySubjectIdsRef.current.add(selectedSubjectId);
                          setCompConfig((prev) => ({
                            ...prev,
                            tpList: prev.tpList.filter((_, i) => i !== idx),
                          }));
                        }}
                        title="Hapus TP ini"
                        className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyAllAutoToManual}
                    disabled={isSubjectTransitioning}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-gray-800 text-slate-700 dark:text-gray-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles size={13} />
                    <span>Salin Draf Otomatis ke Manual (Semua Siswa)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAllCompetencyToAuto}
                    disabled={isSavingTp || isSubjectTransitioning}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-gray-800 text-slate-700 dark:text-gray-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw size={13} />
                    <span>Reset Semua ke Otomatis</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSaveCompetencyPanel}
                  disabled={isSavingTp || isSubjectTransitioning}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <Save size={14} />
                  <span>{isSavingTp ? 'Menyimpan...' : 'Simpan Pengaturan TP'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Banner Notifikasi Siswa Ujian Susulan */}
      {susulanGradesSummary.total > 0 && (
        <div className="rounded-2xl border border-violet-200 dark:border-violet-800/60 bg-violet-50/90 dark:bg-violet-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-violet-900 dark:text-violet-200 font-semibold">
            <Sparkles size={16} className="text-violet-600 dark:text-violet-400 shrink-0" />
            <span>
              Tercatat <strong>{susulanGradesSummary.total} siswa</strong> mengikuti <strong>Ujian Susulan</strong> pada mata pelajaran ini
              {susulanGradesSummary.improved > 0 && (
                <> • <strong className="text-emerald-700 dark:text-emerald-300">{susulanGradesSummary.improved} siswa</strong> meraih nilai tertinggi baru setelah susulan</>
              )}
              {susulanGradesSummary.pure > 0 && (
                <> • <strong>{susulanGradesSummary.pure} siswa</strong> susulan murni</>
              )}. Nilai otomatis tersinkron ke Leger E-Raport.
            </span>
          </div>
        </div>
      )}

      {/* Spreadsheet Matrix Table */}
      <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-gray-900 dark:text-white text-lg flex items-center gap-2">
              <GraduationCap className="text-emerald-600" size={22} />
              Daftar Nilai Siswa — {currentSubject?.name}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Bobot otomatis: <strong>30% Tugas &amp; Kuis</strong> + <strong>30% UTS</strong> + <strong>40% UAS</strong> (proporsional untuk komponen &gt; 0, tersinkron 100% dengan E-Raport)
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap print:hidden">
            <button
              type="button"
              onClick={() => {
                setRepairOnSync(true);
                setConfirmResetModal({ kind: 'sync-cbt-uas' });
              }}
              disabled={isResetting || isSaving || isSubjectTransitioning}
              title="Tarik nilai CBT Reguler & Susulan tertinggi langsung ke kolom UAS (40%)"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 border ${
                misplacedCbtCount > 0
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500 shadow-sm shadow-indigo-500/25'
                  : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60'
              }`}
            >
              <RefreshCw size={13} className={isResetting ? 'animate-spin' : ''} />
              <span>
                {misplacedCbtCount > 0
                  ? `Pindahkan CBT ke UAS (${misplacedCbtCount})`
                  : 'Sinkronkan CBT → UAS'}
              </span>
            </button>

            {legacyDummyCount > 0 && (
              <button
                type="button"
                onClick={() => setConfirmResetModal({ kind: 'dummy' })}
                disabled={isResetting || isSaving || isSubjectTransitioning}
                title="Bersihkan hanya nilai dummy bawaan sistem (85 / 80 / 85) menjadi 0 tanpa mengganggu nilai inputan guru atau sinkron CBT"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <Sparkles size={13} />
                <span>Bersihkan Nilai Dummy ({legacyDummyCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setConfirmResetModal({ kind: 'reset-all-task-mid' })}
              disabled={isResetting || isSaving || isSubjectTransitioning || taskMidFilledCount === 0}
              title="Reset semua kolom Tugas & UTS menjadi 0 (Nilai UAS CBT / Susulan tetap dipertahankan)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-xs font-bold transition cursor-pointer disabled:opacity-40"
            >
              <RotateCcw size={13} />
              <span>Reset Tugas &amp; UTS → 0</span>
            </button>

            <button
              type="button"
              onClick={handleOpenHistory}
              disabled={isSubjectTransitioning}
              title="Lihat histori perubahan nilai otomatis & pulihkan nilai sebelumnya dengan 1 klik"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-gray-700 text-xs font-bold transition cursor-pointer disabled:opacity-40"
            >
              <History size={13} />
              <span>Riwayat &amp; Pulihkan</span>
            </button>

            {isSubjectTransitioning ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                <Loader2 size={13} className="animate-spin" />
                Memuat {currentSubject?.code || 'mapel'}...
              </span>
            ) : isRefreshingCached ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300">
                <RefreshCw size={12} className="animate-spin" />
                Menyegarkan data...
              </span>
            ) : (
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                [{currentSubject?.code}] • {filteredGrades.length} Siswa Terdaftar
              </span>
            )}
            {isAutoSaving ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                <Loader2 size={11} className="animate-spin" />
                Auto-save ke DB...
              </span>
            ) : lastSavedLabel && !hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50">
                <CheckCircle2 size={11} />
                Tersimpan {lastSavedLabel}
              </span>
            ) : null}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50/80 dark:bg-gray-800/50 text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800">
              <tr>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-12">No</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider min-w-[200px]">Nama Siswa & NISN</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-28">Tugas (30%)</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-28">UTS (30%)</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-28">UAS (40%)</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-28">Nilai Akhir</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-24">Mutu</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-center w-28">Status</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider min-w-[300px]">Capaian Kompetensi (Otomatis / Manual) &amp; Catatan</th>
                <th className="py-3.5 px-4 font-bold text-xs uppercase tracking-wider text-right w-24 print:hidden">Simpan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {isSubjectTransitioning ? (
                <>
                  <tr>
                    <td colSpan={10} className="py-4 px-6 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/40">
                      <div className="flex items-center justify-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                        <Loader2 size={15} className="animate-spin" />
                        <span>
                          Sedang memuat daftar nilai [{currentSubject?.code}] {currentSubject?.name} ({currentSubject?.classTarget})...
                        </span>
                      </div>
                    </td>
                  </tr>
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={`skel-${idx}`} className="animate-pulse">
                      <td className="py-3.5 px-4 text-center">
                        <div className="h-4 w-5 bg-gray-200 dark:bg-gray-800 rounded mx-auto" />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="h-4 w-36 bg-gray-200 dark:bg-gray-800 rounded mb-1.5" />
                        <div className="h-3 w-20 bg-gray-100 dark:bg-gray-800/70 rounded" />
                      </td>
                      <td className="py-3.5 px-4"><div className="h-8 w-20 bg-gray-200 dark:bg-gray-800 rounded-xl mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-8 w-20 bg-gray-200 dark:bg-gray-800 rounded-xl mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-8 w-20 bg-gray-200 dark:bg-gray-800 rounded-xl mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-5 w-10 bg-gray-200 dark:bg-gray-800 rounded mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-8 w-8 bg-gray-200 dark:bg-gray-800 rounded-xl mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-6 w-20 bg-gray-200 dark:bg-gray-800 rounded-full mx-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-8 w-full bg-gray-100 dark:bg-gray-800/70 rounded-xl" /></td>
                      <td className="py-3.5 px-4"><div className="h-8 w-16 bg-gray-200 dark:bg-gray-800 rounded-xl ml-auto" /></td>
                    </tr>
                  ))}
                </>
              ) : filteredGrades.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                    Tidak ada siswa yang sesuai untuk mata pelajaran ini.
                  </td>
                </tr>
              ) : (
                filteredGrades.map((g, index) => {
                const isEvaluated = g.assignment > 0 || g.midExam > 0 || g.finalExam > 0;
                const finalScore = isEvaluated ? computeSmartReportScore(g.assignment, g.midExam, g.finalExam) : 0;
                const isPartial = isEvaluated && (g.assignment <= 0 || g.midExam <= 0 || g.finalExam <= 0);
                const displayPredicate = isEvaluated ? computeGradePredicate(finalScore) : '-';
                const isPassed = isEvaluated && finalScore >= kkm;
                const isRowSaving = rowSavingId === g.id;
                const isDirty = isGradeRowDirty(g);
                const isDummy = isLegacyDummyRow(g);
                const isMisplacedCbt = isMisplacedCbtRow(g);
                const susulanInfo = parseSusulanGradeNote(g.notes);
                const compOverride = resolveStudentCompetencyOverride(compConfig, g.studentId, g.studentName);
                const isManualMode = compOverride?.mode === 'manual';
                const compPreview = buildHybridCompetencyDescription({
                  subjectName: currentSubject?.name || '',
                  finalScore,
                  kkm,
                  isEvaluated,
                  tpList: compConfig.tpList,
                  override: compOverride,
                  customNotes: g.notes,
                });

                return (
                  <tr
                    key={g.id}
                    className={`transition-colors ${
                      isDirty
                        ? 'bg-amber-50/45 dark:bg-amber-950/20 hover:bg-amber-50/70'
                        : 'hover:bg-gray-50/70 dark:hover:bg-gray-800/40'
                    }`}
                  >
                    <td className="py-3 px-4 text-center font-bold text-xs text-gray-400">
                      {index + 1}
                    </td>

                    {/* Student Info */}
                    <td className="py-3 px-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-gray-900 dark:text-white text-sm">
                            {g.studentName}
                          </span>
                          {isDirty && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-[9.5px] font-extrabold">
                              Belum Disimpan
                            </span>
                          )}
                          {!isDirty && isDummy && (
                            <span
                              title="Terdeteksi nilai dummy bawaan sistem (85/80/85)"
                              className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[9.5px] font-bold"
                            >
                              Dummy Bawaan
                            </span>
                          )}
                          {!isDirty && isMisplacedCbt && (
                            <span
                              title="Nilai CBT lama masih berada di kolom Tugas/UTS. Klik Pindahkan CBT ke UAS untuk merapikan."
                              className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[9.5px] font-bold"
                            >
                              CBT Nyasar di Tugas/UTS
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-gray-400 font-mono">
                            NIS: {g.studentNis || '10293847'}
                          </span>
                          {g.studentClass && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800 text-[10px] font-bold">
                              {g.studentClass}
                            </span>
                          )}
                        </div>
                        {susulanInfo && (
                          <div
                            title={susulanInfo.teacherNotice}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold border leading-tight ${
                              susulanInfo.isImprovedBySusulan
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                : susulanInfo.isPureSusulan
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                                : 'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800'
                            }`}
                          >
                            <Sparkles size={10} className="shrink-0" />
                            <span>{susulanInfo.teacherNotice}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Input: Assignment */}
                    <td className="py-3 px-4 text-center">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={g.assignment}
                        onChange={(e) => handleInputChange(g.id, 'assignment', e.target.value)}
                        className="w-20 px-2.5 py-1.5 text-center font-bold text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                      />
                    </td>

                    {/* Input: Mid Exam */}
                    <td className="py-3 px-4 text-center">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={g.midExam}
                        onChange={(e) => handleInputChange(g.id, 'midExam', e.target.value)}
                        className="w-20 px-2.5 py-1.5 text-center font-bold text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                      />
                    </td>

                    {/* Input: Final Exam */}
                    <td className="py-3 px-4 text-center">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={g.finalExam}
                        onChange={(e) => handleInputChange(g.id, 'finalExam', e.target.value)}
                        className="w-20 px-2.5 py-1.5 text-center font-bold text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                      />
                    </td>

                    {/* Final Score (Auto-computed, 100% match with E-Raport) */}
                    <td className="py-3 px-4 text-center">
                      <span className="font-black text-sm text-gray-900 dark:text-white block">
                        {isEvaluated ? finalScore : '-'}
                      </span>
                      {susulanInfo?.isImprovedBySusulan && (
                        <span
                          title={susulanInfo.teacherNotice}
                          className="block text-[9.5px] font-extrabold text-violet-600 dark:text-violet-300 mt-0.5"
                        >
                          Nilai Tertinggi Susulan
                        </span>
                      )}
                      {isPartial && (
                        <span
                          title="Dihitung proporsional dari komponen nilai yang sudah terisi (> 0)"
                          className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400"
                        >
                          Proporsional
                        </span>
                      )}
                    </td>

                    {/* Predikat */}
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`inline-flex w-8 h-8 items-center justify-center rounded-xl font-black text-xs ${
                          !isEvaluated
                            ? 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500'
                            : displayPredicate.includes('A')
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : displayPredicate.includes('B')
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                        }`}
                      >
                        {displayPredicate}
                      </span>
                    </td>

                    {/* Status KKM */}
                    <td className="py-3 px-4 text-center">
                      {!isEvaluated ? (
                        <span className="inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400 border border-gray-200 dark:border-gray-700">
                          BELUM DINILAI
                        </span>
                      ) : (
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            isPassed
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200'
                          }`}
                        >
                          {isPassed ? 'TUNTAS' : 'REMEDIAL'}
                        </span>
                      )}
                    </td>

                    {/* Input: Capaian Kompetensi Hybrid (Otomatis / Manual) & Catatan */}
                    <td className="py-3 px-4 space-y-2 align-top">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="inline-flex rounded-lg p-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
                          <button
                            type="button"
                            onClick={() => setStudentCompetencyOverride(g, 'auto', compOverride?.manualText || '')}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                              !isManualMode
                                ? 'bg-indigo-600 text-white shadow-xs'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800'
                            }`}
                          >
                            Otomatis
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const initialManual =
                                compOverride?.manualText?.trim() ||
                                buildHybridCompetencyDescription({
                                  subjectName: currentSubject?.name || '',
                                  finalScore,
                                  kkm,
                                  isEvaluated,
                                  tpList: compConfig.tpList,
                                  override: null,
                                  customNotes: g.notes,
                                }).text;
                              setStudentCompetencyOverride(g, 'manual', initialManual);
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                              isManualMode
                                ? 'bg-amber-600 text-white shadow-xs'
                                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800'
                            }`}
                          >
                            Manual Guru
                          </button>
                        </div>

                        <span className="text-[10px] font-semibold text-gray-400">
                          {compPreview.source === 'manual'
                            ? 'Teks Custom Guru'
                            : compPreview.source === 'tp-auto'
                            ? 'Otomatis (TP Mapel)'
                            : 'Otomatis Standar'}
                        </span>
                      </div>

                      {isManualMode ? (
                        <textarea
                          rows={2}
                          value={compOverride?.manualText || ''}
                          onChange={(e) => setStudentCompetencyOverride(g, 'manual', e.target.value)}
                          placeholder="Tulis deskripsi capaian kompetensi E-Raport untuk siswa ini..."
                          className="w-full px-2.5 py-1.5 text-[11px] leading-snug bg-amber-50/50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/60 rounded-xl text-gray-800 dark:text-gray-100 focus:ring-2 focus:ring-amber-500"
                        />
                      ) : (
                        <div className="p-2 rounded-xl bg-slate-50 dark:bg-gray-800/60 border border-slate-200/80 dark:border-gray-700/60 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                          {compPreview.text}
                        </div>
                      )}

                      <input
                        type="text"
                        value={g.notes || ''}
                        placeholder="Catatan internal guru (opsional)..."
                        onChange={(e) => handleInputChange(g.id, 'notes', e.target.value)}
                        className="w-full px-2.5 py-1 text-[11px] bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-600 dark:text-gray-300 focus:ring-1 focus:ring-emerald-500"
                      />
                    </td>

                    {/* Action: Save Row & Reset Tugas/UTS */}
                    <td className="py-3 px-4 text-right print:hidden">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(g.assignment > 0 || g.midExam > 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmResetModal({ kind: 'reset-row-task-mid', row: g })
                            }
                            disabled={isRowSaving || isResetting || isSaving}
                            title="Reset Tugas & UTS siswa ini menjadi 0 (UAS CBT/Susulan tetap aman)"
                            className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-600 border border-rose-200 dark:border-rose-800/60 transition-all disabled:opacity-40 cursor-pointer"
                          >
                            <RotateCcw size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSaveRow(g)}
                          disabled={isRowSaving || isSaving || isResetting}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer ${
                            isDirty
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-500/25'
                              : 'bg-gray-100 hover:bg-emerald-600 hover:text-white dark:bg-gray-800 dark:hover:bg-emerald-600 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {isRowSaving ? 'Menyimpan...' : isDirty ? 'Simpan*' : 'Simpan'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Konfirmasi Reset / Sinkron CBT → UAS */}
      {confirmResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 print:hidden">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  confirmResetModal.kind === 'dummy'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    : confirmResetModal.kind === 'sync-cbt-uas'
                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {confirmResetModal.kind === 'dummy' ? (
                  <Sparkles size={20} />
                ) : confirmResetModal.kind === 'sync-cbt-uas' ? (
                  <RefreshCw size={20} />
                ) : (
                  <RotateCcw size={20} />
                )}
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white">
                  {confirmResetModal.kind === 'dummy'
                    ? `Bersihkan ${legacyDummyCount} Nilai Dummy Bawaan → 0?`
                    : confirmResetModal.kind === 'reset-all-task-mid'
                    ? 'Reset Semua Tugas & UTS Menjadi 0?'
                    : confirmResetModal.kind === 'sync-cbt-uas'
                    ? 'Sinkronkan Nilai Ujian CBT ke Kolom UAS (40%)?'
                    : `Reset Tugas & UTS ${confirmResetModal.row.studentName}?`}
                </h3>
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                  {confirmResetModal.kind === 'dummy'
                    ? 'Hanya baris dengan nilai bawaan sistem (Tugas 85 / UTS 80 / UAS 85, bukan hasil input guru atau CBT) yang akan direset ke 0.'
                    : confirmResetModal.kind === 'reset-all-task-mid'
                    ? 'Semua kolom Tugas (30%) dan UTS (30%) pada mata pelajaran ini akan direset ke 0. Nilai UAS (40%) hasil sinkron CBT maupun info susulan TIDAK akan diubah.'
                    : confirmResetModal.kind === 'sync-cbt-uas'
                    ? 'Nilai Ujian CBT (mengambil nilai tertinggi antara Reguler & Susulan) untuk mata pelajaran ini akan dimasukkan langsung ke kolom UAS (40%).'
                    : `Kolom Tugas (30%) dan UTS (30%) milik ${confirmResetModal.row.studentName} akan direset ke 0, sedangkan nilai UAS (${confirmResetModal.row.finalExam}) tetap aman.`}
                </p>
              </div>
            </div>

            {confirmResetModal.kind === 'sync-cbt-uas' && (
              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/50 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={repairOnSync}
                  onChange={(e) => setRepairOnSync(e.target.checked)}
                  className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-gray-700 dark:text-gray-200 leading-relaxed">
                  <strong>Sekaligus bersihkan dummy (85/80/85) &amp; nilai CBT lama yang nyasar ke Tugas/UTS</strong>
                  {misplacedCbtCount > 0 || legacyDummyCount > 0 ? (
                    <>
                      {' '}
                      ({misplacedCbtCount} CBT nyasar • {legacyDummyCount} dummy terdeteksi)
                    </>
                  ) : null}
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetModal(null)}
                disabled={isResetting}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                disabled={isResetting}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 ${
                  confirmResetModal.kind === 'dummy'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : confirmResetModal.kind === 'sync-cbt-uas'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isResetting && <Loader2 size={14} className="animate-spin" />}
                <span>
                  {isResetting
                    ? confirmResetModal.kind === 'sync-cbt-uas'
                      ? 'Menyinkronkan...'
                      : 'Mereset...'
                    : confirmResetModal.kind === 'sync-cbt-uas'
                    ? 'Sinkronkan ke UAS'
                    : 'Ya, Reset Sekarang'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Riwayat & Pulihkan Nilai Siswa */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 print:hidden">
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
                  <History size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">
                    Riwayat Perubahan Nilai — {currentSubject?.name}
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Database otomatis merekam setiap perubahan nilai. Klik Pulihkan untuk mengembalikan versi sebelumnya.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {isLoadingHistory ? (
                <div className="py-12 flex flex-col items-center gap-2 text-xs text-gray-500">
                  <Loader2 size={20} className="animate-spin text-indigo-600" />
                  <span>Memuat riwayat perubahan nilai...</span>
                </div>
              ) : gradeHistory.length === 0 ? (
                <div className="py-12 text-center text-xs text-gray-500">
                  Belum ada rekaman perubahan nilai untuk mata pelajaran ini sejak proteksi riwayat diaktifkan.
                </div>
              ) : (
                gradeHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs text-gray-900 dark:text-white">
                          {item.studentName}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-gray-700 text-slate-700 dark:text-slate-200">
                          {item.studentClass}
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {new Date(item.changedAt).toLocaleString('id-ID')}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-600 dark:text-gray-300 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Sebelum: T {item.oldAssignment} / UTS {item.oldMidExam} / UAS {item.oldFinalExam} ({item.oldFinalGrade})
                        </span>
                        <span className="text-gray-400">→</span>
                        <span className="font-semibold text-amber-700 dark:text-amber-300">
                          Sesudah: T {item.newAssignment} / UTS {item.newMidExam} / UAS {item.newFinalExam} ({item.newFinalGrade})
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500">
                        Oleh: <strong>{item.newUpdatedBy || '-'}</strong> (sebelumnya: {item.oldUpdatedBy || '-'})
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRestoreFromHistory(item)}
                      disabled={restoringHistoryId === item.id}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {restoringHistoryId === item.id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <RotateCcw size={13} />
                      )}
                      <span>Pulihkan ke Sebelum</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Sticky Save Bar saat ada perubahan belum tersimpan */}
      {hasUnsavedChanges && !isSubjectTransitioning && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl print:hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="rounded-2xl bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-md text-white px-4 py-3 shadow-2xl border border-emerald-500/40 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs font-semibold">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
              <span>
                {dirtyRows.length > 0 ? (
                  <>
                    <strong className="text-amber-300">{dirtyRows.length} siswa</strong> belum disimpan
                    {isTpListDirty ? ' • Daftar TP diubah' : ''}
                  </>
                ) : (
                  <>Pengaturan Tujuan Pembelajaran (TP) diubah &amp; belum disimpan</>
                )}
              </span>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={handleDiscardChanges}
                disabled={isSaving || isResetting}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Batalkan
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={isSaving || isResetting}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-md shadow-emerald-500/25 transition cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>
                  {isSaving
                    ? 'Menyimpan...'
                    : dirtyRows.length > 0
                    ? `Simpan Semua (${dirtyRows.length})`
                    : 'Simpan TP'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

