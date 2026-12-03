'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Lock,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  EReportStudentRow,
  STUDENT_BIODATA_FAMILY_STATUS_OPTIONS,
  StudentBiodata,
  buildBiodataCsvTemplate,
  computeBiodataCompletion,
  normalizeExternalPhotoUrl,
  parseBiodataCsvContent,
} from '@/lib/eraport-types';

interface StudentBiodataPanelProps {
  selectedClass: string;
  waliKelasName: string;
  canEditBiodata: boolean;
  students: EReportStudentRow[];
  activeStudent: EReportStudentRow | null;
  onSelectStudent: (studentKey: string) => void;
  onUpdateBiodata: (studentKey: string, nextBiodata: StudentBiodata) => void;
  onUpdateAllStudentsBiodata: (
    updater: (list: EReportStudentRow[]) => EReportStudentRow[]
  ) => void;
  onSaveSingleBiodata: (student: EReportStudentRow) => void;
  onSaveAllBiodata: () => void;
  onShowFeedback: (type: 'success' | 'error', text: string) => void;
  isPending: boolean;
}

export default function StudentBiodataPanel({
  selectedClass,
  waliKelasName,
  canEditBiodata,
  students,
  activeStudent,
  onSelectStudent,
  onUpdateBiodata,
  onUpdateAllStudentsBiodata,
  onSaveSingleBiodata,
  onSaveAllBiodata,
  onShowFeedback,
  isPending,
}: StudentBiodataPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showBatchAcceptedBar, setShowBatchAcceptedBar] = useState(false);
  const [batchAcceptedClass, setBatchAcceptedClass] = useState(() =>
    selectedClass.replace(/^(XII|XI)\b/i, 'X')
  );
  const [batchAcceptedDate, setBatchAcceptedDate] = useState('');
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        (s.biodata?.nis || '').toLowerCase().includes(q) ||
        (s.biodata?.nisn || s.studentNis || '').toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const classProgress = useMemo(() => {
    if (students.length === 0) return { savedCount: 0, avgPercent: 0, missingNisCount: 0 };
    const savedCount = students.filter((s) => s.biodataCompletion?.isSaved).length;
    const avgPercent = Math.round(
      students.reduce((sum, s) => sum + (s.biodataCompletion?.percent || 0), 0) /
        students.length
    );
    const missingNisCount = students.filter((s) => !(s.biodata?.nis || '').trim()).length;
    return { savedCount, avgPercent, missingNisCount };
  }, [students]);

  const patchBiodataField = <K extends keyof StudentBiodata>(
    key: K,
    value: StudentBiodata[K]
  ) => {
    if (!activeStudent || !canEditBiodata) return;
    onUpdateBiodata(activeStudent.studentKey, {
      ...activeStudent.biodata,
      [key]: value,
    });
  };

  const handleApplyPpdbPrefillSingle = () => {
    if (!activeStudent || !canEditBiodata) return;
    const prefill = activeStudent.ppdbPrefill;
    if (!prefill) {
      onShowFeedback(
        'error',
        `Tidak ditemukan data PPDB yang cocok untuk ${activeStudent.studentName}.`
      );
      return;
    }
    const cur = activeStudent.biodata;
    const next: StudentBiodata = {
      ...cur,
      fullName: cur.fullName || prefill.fullName || activeStudent.studentName,
      nisn: cur.nisn || prefill.nisn || activeStudent.studentNis,
      birthPlace: cur.birthPlace || prefill.birthPlace || '',
      birthDate: cur.birthDate || prefill.birthDate || '',
      gender: cur.gender || prefill.gender || '',
      religion: cur.religion || prefill.religion || 'Islam',
      studentAddress: cur.studentAddress || prefill.studentAddress || '',
      studentPhone: cur.studentPhone || prefill.studentPhone || '',
      previousSchool: cur.previousSchool || prefill.previousSchool || '',
      parentsAddress:
        cur.parentsAddress || prefill.parentsAddress || prefill.studentAddress || '',
    };
    onUpdateBiodata(activeStudent.studentKey, next);
    onShowFeedback(
      'success',
      `Data PPDB & akun untuk ${activeStudent.studentName} ditarik ke formulir. Klik "Simpan Biodata Siswa Ini" untuk menyimpan permanen.`
    );
  };

  const handleApplyPpdbPrefillClass = () => {
    if (!canEditBiodata || students.length === 0) return;
    let updatedCount = 0;
    onUpdateAllStudentsBiodata((list) =>
      list.map((st) => {
        const prefill = st.ppdbPrefill;
        if (!prefill) return st;
        const cur = st.biodata;
        const next: StudentBiodata = {
          ...cur,
          fullName: cur.fullName || prefill.fullName || st.studentName,
          nisn: cur.nisn || prefill.nisn || st.studentNis,
          birthPlace: cur.birthPlace || prefill.birthPlace || '',
          birthDate: cur.birthDate || prefill.birthDate || '',
          gender: cur.gender || prefill.gender || '',
          religion: cur.religion || prefill.religion || 'Islam',
          studentAddress: cur.studentAddress || prefill.studentAddress || '',
          studentPhone: cur.studentPhone || prefill.studentPhone || '',
          previousSchool: cur.previousSchool || prefill.previousSchool || '',
          parentsAddress:
            cur.parentsAddress || prefill.parentsAddress || prefill.studentAddress || '',
        };
        updatedCount++;
        return {
          ...st,
          studentSchoolNis: next.nis || '',
          biodata: next,
          biodataCompletion: computeBiodataCompletion(
            next,
            st.biodataCompletion?.isSaved || false
          ),
        };
      })
    );
    onShowFeedback(
      'success',
      `Data PPDB & akun otomatis diterapkan ke ${updatedCount} siswa kelas ${selectedClass}. Klik "Simpan Semua" untuk menyimpan permanen.`
    );
  };

  const handleApplyBatchAccepted = () => {
    if (!canEditBiodata) return;
    const cleanClass = batchAcceptedClass.trim();
    const cleanDate = batchAcceptedDate.trim();
    if (!cleanClass && !cleanDate) {
      onShowFeedback('error', 'Isi minimal Kelas Diterima atau Tanggal Diterima.');
      return;
    }
    onUpdateAllStudentsBiodata((list) =>
      list.map((st) => {
        const next: StudentBiodata = {
          ...st.biodata,
          ...(cleanClass ? { acceptedInClass: cleanClass } : {}),
          ...(cleanDate ? { acceptedDate: cleanDate } : {}),
        };
        return {
          ...st,
          biodata: next,
          biodataCompletion: computeBiodataCompletion(
            next,
            st.biodataCompletion?.isSaved || false
          ),
        };
      })
    );
    setShowBatchAcceptedBar(false);
    onShowFeedback(
      'success',
      `Data penerimaan diterapkan ke seluruh siswa kelas ${selectedClass}. Jangan lupa klik "Simpan Semua".`
    );
  };

  const handleDownloadCsvTemplate = () => {
    const csv = buildBiodataCsvTemplate(students);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Template_Biodata_NIS_${selectedClass.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditBiodata) return;

    try {
      const text = await file.text();
      const parsedRows = parseBiodataCsvContent(text);
      if (parsedRows.length === 0) {
        onShowFeedback(
          'error',
          'File CSV/TSV kosong atau format header tidak dikenali. Gunakan "Unduh Template CSV" sebagai acuan.'
        );
        return;
      }

      let matchedCount = 0;
      onUpdateAllStudentsBiodata((list) =>
        list.map((st) => {
          const stNisn = (st.biodata?.nisn || st.studentNis || '').trim().toLowerCase();
          const stName = st.studentName.trim().toLowerCase();
          const match = parsedRows.find(
            (r) =>
              (r.nisn && stNisn && r.nisn.trim().toLowerCase() === stNisn) ||
              (r.studentName && r.studentName.trim().toLowerCase() === stName)
          );
          if (!match) return st;
          matchedCount++;
          const next: StudentBiodata = {
            ...st.biodata,
            ...match.biodata,
          };
          return {
            ...st,
            studentSchoolNis: next.nis || '',
            biodata: next,
            biodataCompletion: computeBiodataCompletion(
              next,
              st.biodataCompletion?.isSaved || false
            ),
          };
        })
      );

      onShowFeedback(
        matchedCount > 0 ? 'success' : 'error',
        matchedCount > 0
          ? `Berhasil mengimpor biodata & NIS untuk ${matchedCount} dari ${parsedRows.length} baris! Klik "Simpan Semua" untuk menyimpan permanen.`
          : 'Tidak ada baris CSV yang cocok dengan NISN atau Nama Lengkap siswa di kelas ini.'
      );
    } catch {
      onShowFeedback('error', 'Gagal membaca file CSV biodata.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Command Deck: Otoritas Wali Kelas + Telemetry Progres + 5 Aksi Simetris */}
      {canEditBiodata ? (
        <div className="rounded-2xl border border-emerald-200/90 dark:border-emerald-800/60 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          {/* Header & Telemetry Bar */}
          <div className="bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-indigo-50/60 dark:from-emerald-950/35 dark:via-slate-900 dark:to-indigo-950/25 p-4 border-b border-emerald-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-600/20">
                <UserCheck size={19} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-extrabold text-emerald-950 dark:text-emerald-200">
                    Akses Wali Kelas Resmi Terverifikasi — Kelas {selectedClass}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-extrabold uppercase tracking-wider">
                    Aktif
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Kelola, sinkronkan PPDB, impor CSV/Excel, dan simpan permanen <strong>Biodata Lengkap &amp; NIS</strong> siswa lintas semester.
                </p>
              </div>
            </div>

            {/* Live Progress Telemetry */}
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700 shadow-2xs">
                <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, classProgress.avgPercent))}%` }}
                  />
                </div>
                <span className="text-indigo-700 dark:text-indigo-300 font-extrabold">
                  {classProgress.avgPercent}% Lengkap
                </span>
              </div>

              <span className="px-2.5 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 shadow-2xs">
                Tersimpan: {classProgress.savedCount}/{students.length}
              </span>

              {classProgress.missingNisCount > 0 && (
                <span className="px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  {classProgress.missingNisCount} Belum NIS
                </span>
              )}
            </div>
          </div>

          {/* Grid 5 Aksi Simetris Rata Penuh Kiri-Kanan */}
          <div className="p-3 sm:p-3.5 bg-slate-50/50 dark:bg-slate-900/60 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {/* 1. Tarik Data PPDB */}
              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={handleApplyPpdbPrefillClass}
                title={`Tarik data otomatis dari PPDB & akun untuk semua siswa kelas ${selectedClass}`}
                className="group flex items-center gap-2 p-2 xl:p-2.5 rounded-xl bg-gradient-to-br from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 active:scale-[0.98] text-white shadow-sm shadow-sky-600/15 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left h-full"
              >
                <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Sparkles size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11.5px] xl:text-xs font-extrabold leading-tight truncate">Tarik Data PPDB</div>
                  <div className="text-[10px] text-sky-100/90 truncate mt-0.5">Otomatis 1 Kelas</div>
                </div>
              </button>

              {/* 2. Set Kolektif Diterima */}
              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={() => setShowBatchAcceptedBar((v) => !v)}
                title={`Atur kelas dan tanggal diterima secara kolektif untuk kelas ${selectedClass}`}
                className={`group flex items-center justify-between gap-1.5 p-2 xl:p-2.5 rounded-xl border transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-left h-full ${
                  showBatchAcceptedBar
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 text-white shadow-xs'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-white/12 flex items-center justify-center shrink-0">
                    <Users size={14} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11.5px] xl:text-xs font-extrabold leading-tight truncate">Set Diterima</div>
                    <div className="text-[10px] text-slate-300 truncate mt-0.5">Kolektif 1 Kelas</div>
                  </div>
                </div>
                <ChevronDown
                  size={13}
                  className={`shrink-0 transition-transform duration-200 ${showBatchAcceptedBar ? 'rotate-180' : ''}`}
                />
              </button>

              {/* 3. Unduh Template CSV */}
              <button
                type="button"
                disabled={students.length === 0}
                onClick={handleDownloadCsvTemplate}
                title="Unduh template CSV resmi biodata & NIS siswa"
                className="group flex items-center gap-2 p-2 xl:p-2.5 rounded-xl bg-white dark:bg-slate-800/90 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-2xs transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-left h-full"
              >
                <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 group-hover:bg-slate-200/70 transition-colors">
                  <Download size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11.5px] xl:text-xs font-extrabold leading-tight truncate">Template CSV</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">Format Baku</div>
                </div>
              </button>

              {/* 4. Impor CSV / Excel */}
              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={() => csvInputRef.current?.click()}
                title="Impor file CSV atau Excel (.csv, .tsv, .txt) berisi biodata & NIS siswa"
                className="group flex items-center gap-2 p-2 xl:p-2.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/50 hover:bg-indigo-100/90 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 shadow-2xs transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-left h-full"
              >
                <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Upload size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11.5px] xl:text-xs font-extrabold leading-tight truncate">Impor Excel/CSV</div>
                  <div className="text-[10px] text-indigo-600/80 dark:text-indigo-300/80 truncate mt-0.5">Biodata &amp; NIS</div>
                </div>
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,.txt,.tsv"
                onChange={handleImportCsvFile}
                className="hidden"
              />

              {/* 5. Simpan Semua Biodata Kelas */}
              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={onSaveAllBiodata}
                className="group sm:col-span-2 lg:col-span-1 flex items-center gap-2 p-2 xl:p-2.5 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98] text-white shadow-md shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left h-full"
              >
                <div className="w-7 h-7 xl:w-8 xl:h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  {isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Save size={14} />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11.5px] xl:text-xs font-extrabold leading-tight truncate">
                    Simpan Semua ({students.length})
                  </div>
                  <div className="text-[10px] text-emerald-100/90 truncate mt-0.5">
                    {isPending ? 'Menyimpan...' : 'Simpan Permanen'}
                  </div>
                </div>
              </button>
            </div>

            {showBatchAcceptedBar && (
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200/80 dark:border-indigo-800/60 flex flex-wrap items-end justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                <div className="flex flex-wrap items-end gap-3 flex-1">
                  <div className="min-w-[180px] flex-1 sm:flex-initial">
                    <label className="block text-[11px] font-bold text-indigo-950 dark:text-indigo-200 mb-1">
                      Diterima di Kelas (Kolektif)
                    </label>
                    <input
                      type="text"
                      value={batchAcceptedClass}
                      onChange={(e) => setBatchAcceptedClass(e.target.value)}
                      placeholder="Contoh: X TJKT 1"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div className="min-w-[180px] flex-1 sm:flex-initial">
                    <label className="block text-[11px] font-bold text-indigo-950 dark:text-indigo-200 mb-1">
                      Pada Tanggal Diterima (Kolektif)
                    </label>
                    <input
                      type="text"
                      value={batchAcceptedDate}
                      onChange={(e) => setBatchAcceptedDate(e.target.value)}
                      placeholder="Contoh: 14 Juli 2025"
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyBatchAccepted}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                  >
                    <UserCheck size={13} />
                    <span>Terapkan ke {students.length} Siswa</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBatchAcceptedBar(false)}
                  title="Tutup panel set kolektif"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/30 p-4 flex items-start gap-3">
          <div className="p-2 rounded-xl bg-rose-600 text-white shrink-0">
            <Lock size={18} />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold text-rose-900 dark:text-rose-200">
              Akses Edit Terkunci (Mode Baca Saja)
            </h3>
            <p className="text-[11px] text-rose-800/90 dark:text-rose-300/90 mt-0.5">
              Pengisian dan perubahan <strong>Biodata Lengkap &amp; NIS Siswa</strong> mutlak hanya diizinkan untuk{' '}
              <strong>Wali Kelas resmi kelas {selectedClass}</strong>
              {waliKelasName && waliKelasName !== 'Belum Ditentukan' ? (
                <>
                  {' '}
                  (<strong>{waliKelasName}</strong>)
                </>
              ) : null}
              . Anda tetap dapat melihat kelengkapan data siswa untuk keperluan koordinasi.
            </p>
          </div>
        </div>
      )}

      {/* Grid Master-Detail: Daftar Siswa Kiri + Form Biodata Lengkap Kanan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Sidebar Daftar Siswa */}
        <div className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-sm flex flex-col max-h-[820px]">
          <div className="relative mb-2.5">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIS, atau NISN..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1.5 overflow-y-auto pr-1 flex-1">
            {filteredStudents.map((st, idx) => {
              const isSelected = activeStudent?.studentKey === st.studentKey;
              const comp = st.biodataCompletion || {
                filled: 0,
                total: 20,
                percent: 0,
                isSaved: false,
              };
              const nisText = (st.biodata?.nis || '').trim() || 'NIS -';
              const nisnText = (st.biodata?.nisn || st.studentNis || '').trim() || '-';

              return (
                <button
                  key={st.studentKey}
                  type="button"
                  onClick={() => onSelectStudent(st.studentKey)}
                  className={`w-full text-left p-2.5 rounded-lg border transition space-y-1.5 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 ring-1 ring-indigo-500'
                      : 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {idx + 1}. {st.studentName}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        NIS: {nisText} • NISN: {nisnText}
                      </p>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold shrink-0 ${
                        comp.percent >= 90
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : comp.percent >= 50
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {comp.percent}%
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          comp.percent >= 90
                            ? 'bg-emerald-500'
                            : comp.percent >= 50
                            ? 'bg-amber-500'
                            : 'bg-indigo-500'
                        }`}
                        style={{ width: `${Math.max(4, comp.percent)}%` }}
                      />
                    </div>
                    <span className="text-[9.5px] font-semibold text-slate-500 shrink-0">
                      {comp.isSaved ? 'Tersimpan' : 'Belum Simpan'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Detail Biodata Siswa Terpilih */}
        <div className="lg:col-span-8 xl:col-span-9">
          {!activeStudent ? (
            <div className="p-8 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              Pilih salah satu siswa dari daftar sebelah kiri untuk mengisi Biodata &amp; NIS.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-5">
              {/* Header Siswa Aktif Modern + Kontrol Adaptif */}
              {(() => {
                const displayName = activeStudent.biodata.fullName || activeStudent.studentName;
                const nameParts = displayName.trim().split(/\s+/).filter(Boolean);
                const initials =
                  nameParts.length >= 2
                    ? `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase()
                    : displayName.slice(0, 2).toUpperCase();
                const currentIdx = students.findIndex(
                  (s) => s.studentKey === activeStudent.studentKey
                );
                const comp = activeStudent.biodataCompletion || {
                  filled: 0,
                  total: 20,
                  percent: 0,
                  isSaved: false,
                };

                return (
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                    {/* Kiri: Avatar Inisial + Nama + Telemetry Siswa */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-600 text-white font-black text-sm flex items-center justify-center shrink-0 shadow-md shadow-indigo-600/20 ring-2 ring-indigo-100 dark:ring-indigo-900/40">
                        {initials}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                            {displayName}
                          </h2>
                          {comp.isSaved ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold shrink-0">
                              <CheckCircle2 size={11} /> Tersimpan
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold shrink-0">
                              <AlertCircle size={11} /> Belum Disimpan
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px]">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-mono">
                            <span className="font-sans text-slate-400">NIS:</span>
                            <strong className="text-slate-800 dark:text-white">
                              {activeStudent.biodata.nis || '-'}
                            </strong>
                          </span>

                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-mono">
                            <span className="font-sans text-slate-400">NISN:</span>
                            <strong className="text-slate-800 dark:text-white">
                              {activeStudent.biodata.nisn || activeStudent.studentNis || '-'}
                            </strong>
                          </span>

                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-indigo-50/90 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold">
                            <span className="w-10 h-1.5 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
                              <span
                                className="block h-full rounded-full bg-indigo-600 dark:bg-indigo-400 transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, comp.percent))}%` }}
                              />
                            </span>
                            <span>
                              {comp.filled}/{comp.total} ({comp.percent}%)
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Kanan: Navigasi Cepat + 2 Tombol Aksi Adaptif */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full xl:w-auto shrink-0">
                      {/* Navigasi Cepat Sebelum / Sesudah */}
                      {students.length > 1 && (
                        <div className="inline-flex items-center justify-between sm:justify-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={currentIdx <= 0}
                            onClick={() => {
                              if (currentIdx > 0) {
                                onSelectStudent(students[currentIdx - 1].studentKey);
                              }
                            }}
                            title="Siswa sebelumnya"
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <span className="px-2 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {currentIdx >= 0 ? `${currentIdx + 1}/${students.length}` : `-/${students.length}`}
                          </span>
                          <button
                            type="button"
                            disabled={currentIdx < 0 || currentIdx >= students.length - 1}
                            onClick={() => {
                              if (currentIdx >= 0 && currentIdx < students.length - 1) {
                                onSelectStudent(students[currentIdx + 1].studentKey);
                              }
                            }}
                            title="Siswa berikutnya"
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      )}

                      {/* Kapsul Tombol Aksi Adaptif: 2 kolom sama lebar di layar kecil, pas kompak di kanan desktop */}
                      {canEditBiodata && (
                        <div className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 gap-1.5 flex-1 sm:flex-initial">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={handleApplyPpdbPrefillSingle}
                            title={`Tarik data otomatis PPDB & akun untuk ${displayName}`}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-sky-50 dark:hover:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-bold shadow-2xs transition-all cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            <Sparkles size={13} className="shrink-0 text-sky-600 dark:text-sky-400" />
                            <span>Tarik PPDB</span>
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => onSaveSingleBiodata(activeStudent)}
                            title={`Simpan permanen biodata & NIS ${displayName}`}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white text-xs font-extrabold shadow-sm shadow-indigo-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            {isPending ? (
                              <Loader2 size={14} className="animate-spin shrink-0" />
                            ) : (
                              <Save size={14} className="shrink-0" />
                            )}
                            <span>{isPending ? 'Menyimpan...' : 'Simpan Siswa'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* A. IDENTITAS PRIBADI SISWA + PAS FOTO 3x4 */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-9 space-y-3">
                  <h3 className="text-xs font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    A. Keterangan Tentang Diri Peserta Didik
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        1. Nama Lengkap Peserta Didik (Sesuai Ijazah/Akta)
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.fullName}
                        onChange={(e) => patchBiodataField('fullName', e.target.value)}
                        placeholder={activeStudent.studentName}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        2a. NIS (Nomor Induk Sekolah)
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.nis}
                        onChange={(e) => patchBiodataField('nis', e.target.value)}
                        placeholder="Contoh: 2425.10.001"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 font-mono font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        2b. NISN (Nasional 10 Digit)
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.nisn}
                        onChange={(e) => patchBiodataField('nisn', e.target.value)}
                        placeholder={activeStudent.studentNis || 'Contoh: 0091234567'}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        3a. Tempat Lahir
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.birthPlace}
                        onChange={(e) => patchBiodataField('birthPlace', e.target.value)}
                        placeholder="Contoh: Kota Bekasi"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        3b. Tanggal Lahir
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.birthDate}
                        onChange={(e) => patchBiodataField('birthDate', e.target.value)}
                        placeholder="Contoh: 14 Mei 2009"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        4. Jenis Kelamin
                      </label>
                      <select
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.gender}
                        onChange={(e) =>
                          patchBiodataField(
                            'gender',
                            e.target.value as StudentBiodata['gender']
                          )
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        <option value="">-- Pilih Jenis Kelamin --</option>
                        <option value="Laki-laki">Laki-laki</option>
                        <option value="Perempuan">Perempuan</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        5. Agama
                      </label>
                      <select
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.religion}
                        onChange={(e) => patchBiodataField('religion', e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        <option value="Islam">Islam</option>
                        <option value="Kristen">Kristen</option>
                        <option value="Katolik">Katolik</option>
                        <option value="Hindu">Hindu</option>
                        <option value="Buddha">Buddha</option>
                        <option value="Khonghucu">Khonghucu</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        6. Status dalam Keluarga
                      </label>
                      <select
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.familyStatus}
                        onChange={(e) => patchBiodataField('familyStatus', e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      >
                        {STUDENT_BIODATA_FAMILY_STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        7. Anak ke-
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.childOrder}
                        onChange={(e) => patchBiodataField('childOrder', e.target.value)}
                        placeholder="Contoh: 1 (Kesatu)"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        8. Alamat Peserta Didik
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.studentAddress}
                        onChange={(e) => patchBiodataField('studentAddress', e.target.value)}
                        placeholder="Jl. ..., RT/RW ..., Kel. ..., Kec. ..., Kota/Kab ..."
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        9. Nomor Telepon Rumah / HP Siswa
                      </label>
                      <input
                        type="text"
                        disabled={!canEditBiodata}
                        value={activeStudent.biodata.studentPhone}
                        onChange={(e) => patchBiodataField('studentPhone', e.target.value)}
                        placeholder="Contoh: 0812xxxxxxxx"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Pas Foto 3x4 (Mode Hemat 0 Byte DB) */}
                <div className="md:col-span-3 flex flex-col items-center justify-start p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 text-center">
                    Pas Foto Resmi (3 x 4)
                  </span>
                  <div className="w-[105px] h-[140px] border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                    {activeStudent.biodata.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeStudent.biodata.photoUrl}
                        alt={`Pas foto ${activeStudent.studentName}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center px-2 text-[10px] text-slate-400">
                        <Camera size={22} className="mx-auto mb-1 opacity-70" />
                        Kotak Tempel 3x4 (Otomatis di PDF)
                      </div>
                    )}
                  </div>
                  <div className="w-full space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      Link URL Foto Eksternal (Opsional)
                    </label>
                    <input
                      type="url"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.photoUrl}
                      onChange={(e) => patchBiodataField('photoUrl', e.target.value)}
                      onBlur={(e) => {
                        const normalized = normalizeExternalPhotoUrl(e.target.value);
                        if (normalized !== e.target.value.trim()) {
                          patchBiodataField('photoUrl', normalized);
                        }
                      }}
                      placeholder="https://drive.google.com/..."
                      className="w-full px-2.5 py-1.5 text-[10.5px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                    {canEditBiodata && activeStudent.biodata.photoUrl && (
                      <button
                        type="button"
                        onClick={() => patchBiodataField('photoUrl', '')}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[10.5px] font-bold"
                      >
                        <Trash2 size={11} /> Kosongkan Link Foto
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 text-center leading-tight">
                    Mode Hemat 0 Byte: Kosongkan agar tercetak kotak tempel fisik 3x4, atau tempel URL foto / link share GDrive publik.
                  </p>
                </div>
              </div>

              {/* B. RIWAYAT SEKOLAH ASAL & PENERIMAAN */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  B. Sekolah Asal &amp; Diterima di Sekolah Ini
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      10. Sekolah Asal (SMP / MTs)
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.previousSchool}
                      onChange={(e) => patchBiodataField('previousSchool', e.target.value)}
                      placeholder="Contoh: SMPN 1 Kota Bekasi"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      11a. Diterima Di Kelas
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.acceptedInClass}
                      onChange={(e) => patchBiodataField('acceptedInClass', e.target.value)}
                      placeholder={`Contoh: ${selectedClass.replace(/^(XII|XI)\b/i, 'X')}`}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      11b. Diterima Pada Tanggal
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.acceptedDate}
                      onChange={(e) => patchBiodataField('acceptedDate', e.target.value)}
                      placeholder="Contoh: 14 Juli 2025"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* C. DATA ORANG TUA */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    C. Keterangan Orang Tua Peserta Didik
                  </h3>
                  {canEditBiodata && (
                    <button
                      type="button"
                      onClick={() =>
                        patchBiodataField(
                          'parentsAddress',
                          activeStudent.biodata.studentAddress
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                    >
                      <Copy size={11} /> Samakan Alamat Siswa
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      12a. Nama Ayah
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.fatherName}
                      onChange={(e) => patchBiodataField('fatherName', e.target.value)}
                      placeholder="Nama lengkap ayah kandung"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      14a. Pekerjaan Ayah
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.fatherOccupation}
                      onChange={(e) => patchBiodataField('fatherOccupation', e.target.value)}
                      placeholder="Contoh: Karyawan Swasta / Wiraswasta"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      12b. Nama Ibu
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.motherName}
                      onChange={(e) => patchBiodataField('motherName', e.target.value)}
                      placeholder="Nama lengkap ibu kandung"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      14b. Pekerjaan Ibu
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.motherOccupation}
                      onChange={(e) => patchBiodataField('motherOccupation', e.target.value)}
                      placeholder="Contoh: Mengurus Rumah Tangga / Guru"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      13a. Alamat Orang Tua
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.parentsAddress}
                      onChange={(e) => patchBiodataField('parentsAddress', e.target.value)}
                      placeholder="Alamat tempat tinggal orang tua"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      13b. Nomor Telepon / HP Orang Tua
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.parentsPhone}
                      onChange={(e) => patchBiodataField('parentsPhone', e.target.value)}
                      placeholder="Contoh: 0813xxxxxxxx"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* D. DATA WALI (OPSIONAL) */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-800/20 space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  D. Keterangan Wali Peserta Didik (Opsional — Diisi Jika Tidak Tinggal Bersama Orang Tua)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      15. Nama Wali Peserta Didik
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.guardianName}
                      onChange={(e) => patchBiodataField('guardianName', e.target.value)}
                      placeholder="Kosongkan jika tinggal bersama orang tua"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      17. Pekerjaan Wali
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.guardianOccupation}
                      onChange={(e) => patchBiodataField('guardianOccupation', e.target.value)}
                      placeholder="Pekerjaan wali"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      16a. Alamat Wali Peserta Didik
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.guardianAddress}
                      onChange={(e) => patchBiodataField('guardianAddress', e.target.value)}
                      placeholder="Alamat tempat tinggal wali"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      16b. Nomor Telepon / HP Wali
                    </label>
                    <input
                      type="text"
                      disabled={!canEditBiodata}
                      value={activeStudent.biodata.guardianPhone}
                      onChange={(e) => patchBiodataField('guardianPhone', e.target.value)}
                      placeholder="Nomor HP wali"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
