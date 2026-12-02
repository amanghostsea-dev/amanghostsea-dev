'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  EReportStudentRow,
  STUDENT_BIODATA_FAMILY_STATUS_OPTIONS,
  StudentBiodata,
  buildBiodataCsvTemplate,
  computeBiodataCompletion,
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

/**
 * Resize and compress a portrait file into a crisp 3x4 JPEG Data URL (~270x360)
 * so it embeds reliably in database settings and A4 PDF printing.
 */
async function compressPortraitToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
      el.src = objectUrl;
    });

    const targetW = 270;
    const targetH = 360;
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak didukung browser.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    // Center-crop cover ke rasio 3:4
    const srcRatio = img.width / img.height;
    const dstRatio = targetW / targetH;
    let sx = 0;
    let sy = 0;
    let sw = img.width;
    let sh = img.height;
    if (srcRatio > dstRatio) {
      sw = img.height * dstRatio;
      sx = (img.width - sw) / 2;
    } else if (srcRatio < dstRatio) {
      sh = img.width / dstRatio;
      sy = (img.height - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
  const photoInputRef = useRef<HTMLInputElement | null>(null);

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
      `Data PPDB & akun otomatis diterapkan ke ${updatedCount} siswa kelas ${selectedClass}. Klik "Simpan Semua Biodata Kelas" untuk menyimpan permanen.`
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
      `Data penerimaan diterapkan ke seluruh siswa kelas ${selectedClass}. Jangan lupa klik "Simpan Semua Biodata Kelas".`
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
          ? `Berhasil mengimpor biodata & NIS untuk ${matchedCount} dari ${parsedRows.length} baris! Klik "Simpan Semua Biodata Kelas" untuk menyimpan permanen.`
          : 'Tidak ada baris CSV yang cocok dengan NISN atau Nama Lengkap siswa di kelas ini.'
      );
    } catch {
      onShowFeedback('error', 'Gagal membaca file CSV biodata.');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeStudent || !canEditBiodata) return;
    if (!file.type.startsWith('image/')) {
      onShowFeedback('error', 'Harap pilih file gambar JPG/PNG/WebP untuk Pas Foto 3x4.');
      return;
    }
    try {
      const dataUrl = await compressPortraitToDataUrl(file);
      patchBiodataField('photoUrl', dataUrl);
      onShowFeedback(
        'success',
        `Pas Foto 3x4 untuk ${activeStudent.studentName} berhasil dipasang. Klik "Simpan Biodata Siswa Ini" untuk menyimpan.`
      );
    } catch {
      onShowFeedback('error', 'Gagal memproses pas foto siswa.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Banner Status Otoritas Mutlak Wali Kelas */}
      {canEditBiodata ? (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-emerald-600 text-white shrink-0">
              <UserCheck size={18} />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                Akses Wali Kelas Resmi Terverifikasi — Kelas {selectedClass}
              </h3>
              <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 mt-0.5">
                Anda berwenang penuh mengisi, mengimpor, dan memperbarui <strong>Biodata Lengkap &amp; NIS</strong> siswa kelas{' '}
                <strong>{selectedClass}</strong> secara permanen lintas semester.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200">
              Tersimpan: {classProgress.savedCount}/{students.length}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-indigo-700 dark:text-indigo-300">
              Kelengkapan Rata-rata: {classProgress.avgPercent}%
            </span>
            {classProgress.missingNisCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                {classProgress.missingNisCount} siswa belum isi NIS
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/30 p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-rose-600 text-white shrink-0">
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

      {/* Toolbar Aksi Massal Canggih (Khusus Wali Kelas) */}
      {canEditBiodata && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={handleApplyPpdbPrefillClass}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
              >
                <Sparkles size={13} /> Tarik Data PPDB (1 Kelas)
              </button>

              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={() => setShowBatchAcceptedBar((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
              >
                <Users size={13} /> Set Kolektif Diterima (1 Kelas)
              </button>

              <button
                type="button"
                disabled={students.length === 0}
                onClick={handleDownloadCsvTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-bold transition"
              >
                <Download size={13} /> Unduh Template CSV
              </button>

              <button
                type="button"
                disabled={isPending || students.length === 0}
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-200 text-xs font-bold transition"
              >
                <Upload size={13} /> Impor CSV/Excel Biodata &amp; NIS
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,.txt,.tsv"
                onChange={handleImportCsvFile}
                className="hidden"
              />
            </div>

            <button
              type="button"
              disabled={isPending || students.length === 0}
              onClick={onSaveAllBiodata}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition disabled:opacity-50"
            >
              <Save size={14} /> Simpan Semua Biodata Kelas ({students.length})
            </button>
          </div>

          {showBatchAcceptedBar && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Diterima di Kelas (Kolektif)
                </label>
                <input
                  type="text"
                  value={batchAcceptedClass}
                  onChange={(e) => setBatchAcceptedClass(e.target.value)}
                  placeholder="Contoh: X TJKT 1"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Pada Tanggal Diterima (Kolektif)
                </label>
                <input
                  type="text"
                  value={batchAcceptedDate}
                  onChange={(e) => setBatchAcceptedDate(e.target.value)}
                  placeholder="Contoh: 14 Juli 2025"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyBatchAccepted}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
              >
                Terapkan ke {students.length} Siswa
              </button>
            </div>
          )}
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
              {/* Header Siswa Aktif + Tombol Simpan */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {activeStudent.biodata.fullName || activeStudent.studentName}
                    </h2>
                    {activeStudent.biodataCompletion?.isSaved ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        <CheckCircle2 size={11} /> Tersimpan Permanen
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                        <AlertCircle size={11} /> Belum Disimpan Wali Kelas
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    NIS Sekolah:{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {activeStudent.biodata.nis || '-'}
                    </strong>{' '}
                    • NISN:{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {activeStudent.biodata.nisn || activeStudent.studentNis || '-'}
                    </strong>{' '}
                    • Kelengkapan:{' '}
                    <strong>
                      {activeStudent.biodataCompletion?.filled || 0}/
                      {activeStudent.biodataCompletion?.total || 20} butir (
                      {activeStudent.biodataCompletion?.percent || 0}%)
                    </strong>
                  </p>
                </div>

                {canEditBiodata && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={handleApplyPpdbPrefillSingle}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 text-sky-700 dark:text-sky-200 text-xs font-bold transition"
                    >
                      <Sparkles size={13} /> Tarik Data PPDB Siswa
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => onSaveSingleBiodata(activeStudent)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition disabled:opacity-50"
                    >
                      <Save size={14} /> Simpan Biodata Siswa Ini
                    </button>
                  </div>
                )}
              </div>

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

                {/* Pas Foto 3x4 */}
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
                        Kotak Foto 3x4 (Opsional)
                      </div>
                    )}
                  </div>
                  {canEditBiodata && (
                    <div className="flex flex-col gap-1.5 w-full">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold"
                      >
                        <Camera size={12} />{' '}
                        {activeStudent.biodata.photoUrl ? 'Ganti Foto' : 'Upload Foto 3x4'}
                      </button>
                      {activeStudent.biodata.photoUrl && (
                        <button
                          type="button"
                          onClick={() => patchBiodataField('photoUrl', '')}
                          className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[10.5px] font-bold"
                        >
                          <Trash2 size={11} /> Hapus Foto
                        </button>
                      )}
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                    </div>
                  )}
                  <p className="text-[10px] text-slate-400 text-center leading-tight">
                    Jika kosong, PDF tetap menyediakan kotak tempel Pas Foto 3x4 resmi.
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
