'use client';

import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EReportStudentRow,
  PklItem,
  computePklFinalScore,
  generatePklDescription,
  normalizePklItem,
} from '@/lib/eraport-types';

interface PklBatchManagerModalProps {
  isOpen: boolean;
  className: string;
  students: EReportStudentRow[];
  canEdit: boolean;
  onClose: () => void;
  onSaveBatch: (
    updatedByStudentKey: Record<string, PklItem[]>
  ) => Promise<{ success?: boolean; error?: string }>;
}

function getPredicateBadgeClass(predicate?: string) {
  switch (predicate) {
    case 'Sangat Baik':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800';
    case 'Baik':
      return 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800';
    case 'Cukup':
      return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800';
    case 'Kurang':
      return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export default function PklBatchManagerModal({
  isOpen,
  className,
  students,
  canEdit,
  onClose,
  onSaveBatch,
}: PklBatchManagerModalProps) {
  const [draftMap, setDraftMap] = useState<Record<string, PklItem[]>>(() => {
    const map: Record<string, PklItem[]> = {};
    for (const st of students) {
      map[st.studentKey] = (st.pklItems || []).map((p) => normalizePklItem(p));
    }
    return map;
  });

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'WITH_PKL' | 'WITHOUT_PKL'>('ALL');
  const [showAspectColumns, setShowAspectColumns] = useState(false);
  const [showCsvPaste, setShowCsvPaste] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [localMsg, setLocalMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Template massal DU/DI untuk siswa terpilih
  const [bulkPartner, setBulkPartner] = useState('');
  const [bulkDivision, setBulkDivision] = useState('');
  const [bulkLocation, setBulkLocation] = useState('');
  const [bulkDuration, setBulkDuration] = useState('4 Bulan');
  const [bulkSupervisor, setBulkSupervisor] = useState('');

  // Reset drafts setiap kali daftar students berubah saat modal dibuka ulang
  const [lastStudentRef, setLastStudentRef] = useState(students);
  if (students !== lastStudentRef) {
    setLastStudentRef(students);
    const map: Record<string, PklItem[]> = {};
    for (const st of students) {
      map[st.studentKey] = (st.pklItems || []).map((p) => normalizePklItem(p));
    }
    setDraftMap(map);
    setSelectedKeys(new Set());
    setLocalMsg(null);
  }

  const stats = useMemo(() => {
    let withPkl = 0;
    let finishedWithScore = 0;
    for (const st of students) {
      const items = (draftMap[st.studentKey] || []).filter((i) => i.partnerName.trim() !== '');
      if (items.length > 0) withPkl++;
      if (items.some((i) => i.status !== 'BERJALAN' && computePklFinalScore(i).finalScore !== null)) {
        finishedWithScore++;
      }
    }
    return { total: students.length, withPkl, finishedWithScore };
  }, [students, draftMap]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      const items = (draftMap[st.studentKey] || []).filter((i) => i.partnerName.trim() !== '');
      if (filterMode === 'WITH_PKL' && items.length === 0) return false;
      if (filterMode === 'WITHOUT_PKL' && items.length > 0) return false;
      if (!q) return true;
      return (
        st.studentName.toLowerCase().includes(q) ||
        (st.studentNis || '').toLowerCase().includes(q) ||
        items.some((i) => i.partnerName.toLowerCase().includes(q))
      );
    });
  }, [students, draftMap, filterMode, search]);

  if (!isOpen) return null;

  const updatePrimaryItem = (studentKey: string, patch: Partial<PklItem>) => {
    setDraftMap((prev) => {
      const current = prev[studentKey] || [];
      const first: PklItem =
        current[0] ||
        normalizePklItem({
          partnerName: '',
          location: '',
          durationMonths: '4 Bulan',
          status: 'SELESAI',
          notes: '',
        });
      const updated = normalizePklItem({ ...first, ...patch });
      return {
        ...prev,
        [studentKey]: [updated, ...current.slice(1)],
      };
    });
  };

  const removeStudentPkl = (studentKey: string) => {
    setDraftMap((prev) => ({ ...prev, [studentKey]: [] }));
  };

  const toggleSelectAllFiltered = () => {
    const filteredKeys = filteredStudents.map((s) => s.studentKey);
    const allSelected =
      filteredKeys.length > 0 && filteredKeys.every((k) => selectedKeys.has(k));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredKeys.forEach((k) => next.delete(k));
      } else {
        filteredKeys.forEach((k) => next.add(k));
      }
      return next;
    });
  };

  const handleApplyBulkPartner = () => {
    if (selectedKeys.size === 0) {
      setLocalMsg({ type: 'error', text: 'Centang minimal 1 siswa terlebih dahulu.' });
      return;
    }
    if (!bulkPartner.trim()) {
      setLocalMsg({ type: 'error', text: 'Isi Nama Mitra DU/DI / Perusahaan yang ingin diterapkan.' });
      return;
    }
    setDraftMap((prev) => {
      const next = { ...prev };
      selectedKeys.forEach((key) => {
        const cur = next[key]?.[0];
        const merged = normalizePklItem({
          ...(cur || {
            partnerName: '',
            location: '',
            durationMonths: '4 Bulan',
            status: 'SELESAI',
            notes: '',
          }),
          partnerName: bulkPartner.trim(),
          division: bulkDivision.trim() || cur?.division,
          location: bulkLocation.trim() || cur?.location || '',
          durationMonths: bulkDuration.trim() || cur?.durationMonths || '4 Bulan',
          supervisorName: bulkSupervisor.trim() || cur?.supervisorName,
          status: cur?.status || 'SELESAI',
        });
        if (!merged.notes) {
          merged.notes = generatePklDescription(merged);
        }
        next[key] = [merged, ...(next[key]?.slice(1) || [])];
      });
      return next;
    });
    setLocalMsg({
      type: 'success',
      text: `Data DU/DI "${bulkPartner.trim()}" diterapkan ke ${selectedKeys.size} siswa.`,
    });
  };

  const handleAutoGenerateAllNotes = () => {
    let count = 0;
    setDraftMap((prev) => {
      const next = { ...prev };
      for (const st of students) {
        const item = next[st.studentKey]?.[0];
        if (item && item.partnerName.trim()) {
          next[st.studentKey] = [
            { ...item, notes: generatePklDescription(item) },
            ...(next[st.studentKey]?.slice(1) || []),
          ];
          count++;
        }
      }
      return next;
    });
    setLocalMsg({
      type: 'success',
      text: `Deskripsi otomatis berhasil dibuat untuk ${count} siswa peserta Prakerin.`,
    });
  };

  const handleImportCsvPaste = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setLocalMsg({ type: 'error', text: 'Tempel minimal 1 baris data dari Excel / CSV.' });
      return;
    }

    let matched = 0;
    const nextDraft = { ...draftMap };

    for (const line of lines) {
      const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
      const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) continue;
      // Lewati baris header jika ter-paste
      if (/^(nama|nisn|no)\b/i.test(cols[0]) && /du\/?di|perusahaan|mitra|nilai/i.test(line)) {
        continue;
      }

      const keyOrName = cols[0].toLowerCase();
      const student = students.find(
        (s) =>
          s.studentName.trim().toLowerCase() === keyOrName ||
          (s.studentNis || '').trim().toLowerCase() === keyOrName
      );
      if (!student) continue;

      const partnerName = cols[1] || '';
      if (!partnerName) continue;
      const location = cols[2] || '';
      const durationMonths = cols[3] || '4 Bulan';
      const scoreRaw = cols[4] ? Number(cols[4].replace(',', '.')) : null;
      const division = cols[5] || '';
      const rawNotes = cols[6] || '';

      const built = normalizePklItem({
        partnerName,
        location,
        durationMonths,
        division: division || undefined,
        finalScore: scoreRaw !== null && Number.isFinite(scoreRaw) ? scoreRaw : null,
        status: 'SELESAI',
        notes: rawNotes,
      });
      if (!built.notes) {
        built.notes = generatePklDescription(built);
      }
      nextDraft[student.studentKey] = [built];
      matched++;
    }

    if (matched === 0) {
      setLocalMsg({
        type: 'error',
        text: 'Tidak ada baris yang cocok dengan Nama atau NISN siswa di kelas ini.',
      });
      return;
    }

    setDraftMap(nextDraft);
    setShowCsvPaste(false);
    setCsvText('');
    setLocalMsg({
      type: 'success',
      text: `Berhasil memetakan data Prakerin untuk ${matched} siswa dari teks Excel/CSV. Klik "Simpan Semua" untuk menyimpan permanen.`,
    });
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    setLocalMsg(null);
    try {
      const res = await onSaveBatch(draftMap);
      if (res.error) {
        setLocalMsg({ type: 'error', text: res.error });
      } else {
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-6xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-indigo-50/70 via-white to-emerald-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Briefcase size={20} />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Kelola Nilai Praktek Industri (Prakerin / PKL) — {className}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lintas jenjang (X, XI, XII) • {stats.withPkl} dari {stats.total} siswa terdaftar PKL • {stats.finishedWithScore} sudah bernilai
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Controls & Bulk Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, NISN, DU/DI..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: 'ALL', label: `Semua (${students.length})` },
                    { id: 'WITH_PKL', label: `Peserta PKL (${stats.withPkl})` },
                    { id: 'WITHOUT_PKL', label: `Belum (${students.length - stats.withPkl})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterMode(f.id)}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      filterMode === f.id
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAspectColumns((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                  showAspectColumns
                    ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileSpreadsheet size={13} />
                <span>{showAspectColumns ? 'Sembunyikan 3 Aspek' : 'Input 3 Aspek (Sikap/Teknis/Laporan)'}</span>
              </button>

              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={handleAutoGenerateAllNotes}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 dark:bg-violet-950/40 dark:border-violet-800 dark:text-violet-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <Sparkles size={13} />
                    <span>Auto Deskripsi Semua</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCsvPaste((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200 text-[11px] font-bold transition cursor-pointer"
                  >
                    <Upload size={13} />
                    <span>Tempel Excel / CSV</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {canEdit && (
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
              <div className="md:col-span-3">
                <input
                  type="text"
                  value={bulkPartner}
                  onChange={(e) => setBulkPartner(e.target.value)}
                  placeholder="Terapkan Mitra DU/DI ke yg dicentang..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="text"
                  value={bulkDivision}
                  onChange={(e) => setBulkDivision(e.target.value)}
                  placeholder="Bidang / Divisi"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="text"
                  value={bulkLocation}
                  onChange={(e) => setBulkLocation(e.target.value)}
                  placeholder="Lokasi / Kota"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="text"
                  value={bulkDuration}
                  onChange={(e) => setBulkDuration(e.target.value)}
                  placeholder="Durasi (mis. 4 Bulan)"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="md:col-span-3 flex gap-1.5">
                <input
                  type="text"
                  value={bulkSupervisor}
                  onChange={(e) => setBulkSupervisor(e.target.value)}
                  placeholder="Pembimbing"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={handleApplyBulkPartner}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Terapkan ({selectedKeys.size})
                </button>
              </div>
            </div>
          )}

          {showCsvPaste && canEdit && (
            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
                Tempel baris dari Excel / CSV dengan urutan kolom:
                <span className="font-mono ml-1">Nama atau NISN | Mitra DU/DI | Lokasi | Lamanya | Nilai (0-100) | Bidang | Keterangan</span>
              </div>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={'Contoh:\n0081595934\tPT Telkom Akses\tBanjarbaru\t4 Bulan\t92\tTeknisi Jaringan\tSangat disiplin dan aktif'}
                className="w-full p-2 text-xs font-mono rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvPaste(false)}
                  className="px-3 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleImportCsvPaste}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Proses &amp; Petakan Data
                </button>
              </div>
            </div>
          )}

          {localMsg && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 ${
                localMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <CheckCircle2 size={14} className="shrink-0" />
              <span>{localMsg.text}</span>
            </div>
          )}
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto p-4">
          <table className="w-full text-xs border-collapse border border-slate-200 dark:border-slate-800">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 sticky top-0 z-10">
              <tr>
                <th className="border border-slate-200 dark:border-slate-700 p-2 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={
                      filteredStudents.length > 0 &&
                      filteredStudents.every((s) => selectedKeys.has(s.studentKey))
                    }
                    onChange={toggleSelectAllFiltered}
                    aria-label="Pilih semua siswa"
                  />
                </th>
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-left min-w-[165px]">
                  Siswa
                </th>
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-left min-w-[180px]">
                  Mitra DU/DI &amp; Bidang
                </th>
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-left min-w-[130px]">
                  Lokasi &amp; Lamanya
                </th>
                {showAspectColumns && (
                  <>
                    <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-16">Sikap</th>
                    <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-16">Teknis</th>
                    <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-16">Laporan</th>
                  </>
                )}
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-24">
                  Nilai Akhir
                </th>
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-28">
                  Predikat &amp; Status
                </th>
                <th className="border border-slate-200 dark:border-slate-700 p-2 text-left min-w-[200px]">
                  Keterangan Rapor
                </th>
                {canEdit && (
                  <th className="border border-slate-200 dark:border-slate-700 p-2 text-center w-12">
                    Aksi
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((st, idx) => {
                const items = draftMap[st.studentKey] || [];
                const item = items[0];
                const { finalScore, predicate } = item
                  ? computePklFinalScore(item)
                  : { finalScore: null, predicate: '' };
                const hasAspects =
                  item &&
                  (item.scoreDiscipline !== null && item.scoreDiscipline !== undefined ||
                    item.scoreTechnical !== null && item.scoreTechnical !== undefined ||
                    item.scoreReport !== null && item.scoreReport !== undefined);

                return (
                  <tr key={st.studentKey} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="border border-slate-200 dark:border-slate-800 p-2 text-center">
                      <input
                        type="checkbox"
                        checked={selectedKeys.has(st.studentKey)}
                        onChange={(e) => {
                          setSelectedKeys((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(st.studentKey);
                            else next.delete(st.studentKey);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="border border-slate-200 dark:border-slate-800 p-2">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {idx + 1}. {st.studentName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        NISN: {st.studentNis || '-'}
                      </div>
                      {items.length > 1 && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9.5px] font-bold">
                          +{items.length - 1} DU/DI lain (edit di tab 02)
                        </span>
                      )}
                    </td>

                    <td className="border border-slate-200 dark:border-slate-800 p-1.5 space-y-1">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item?.partnerName || ''}
                        onChange={(e) => updatePrimaryItem(st.studentKey, { partnerName: e.target.value })}
                        placeholder="Nama DU/DI (kosong = belum PKL)"
                        className="w-full px-2 py-1 text-xs font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item?.division || ''}
                        onChange={(e) => updatePrimaryItem(st.studentKey, { division: e.target.value })}
                        placeholder="Bidang / Unit Kerja"
                        className="w-full px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </td>

                    <td className="border border-slate-200 dark:border-slate-800 p-1.5 space-y-1">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item?.location || ''}
                        onChange={(e) => updatePrimaryItem(st.studentKey, { location: e.target.value })}
                        placeholder="Kota / Lokasi"
                        className="w-full px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item?.durationMonths || ''}
                        onChange={(e) => updatePrimaryItem(st.studentKey, { durationMonths: e.target.value })}
                        placeholder="4 Bulan"
                        className="w-full px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </td>

                    {showAspectColumns && (
                      <>
                        {(['scoreDiscipline', 'scoreTechnical', 'scoreReport'] as const).map((field) => (
                          <td key={field} className="border border-slate-200 dark:border-slate-800 p-1.5 text-center">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              disabled={!canEdit}
                              value={item?.[field] ?? ''}
                              onChange={(e) =>
                                updatePrimaryItem(st.studentKey, {
                                  [field]: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                              placeholder="-"
                              className="w-14 px-1.5 py-1 text-center font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                        ))}
                      </>
                    )}

                    <td className="border border-slate-200 dark:border-slate-800 p-1.5 text-center">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!canEdit || Boolean(hasAspects)}
                        value={finalScore ?? ''}
                        title={
                          hasAspects
                            ? 'Otomatis dihitung dari rata-rata 3 aspek'
                            : 'Isi nilai akhir Prakerin (0-100)'
                        }
                        onChange={(e) =>
                          updatePrimaryItem(st.studentKey, {
                            finalScore: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder="0-100"
                        className="w-16 px-1.5 py-1 text-center font-mono font-extrabold text-sm rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                      />
                    </td>

                    <td className="border border-slate-200 dark:border-slate-800 p-1.5 text-center space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${getPredicateBadgeClass(
                          predicate
                        )}`}
                      >
                        {predicate || 'Belum Dinilai'}
                      </span>
                      <select
                        disabled={!canEdit}
                        value={item?.status || 'SELESAI'}
                        onChange={(e) =>
                          updatePrimaryItem(st.studentKey, {
                            status: e.target.value === 'BERJALAN' ? 'BERJALAN' : 'SELESAI',
                          })
                        }
                        className="w-full px-1.5 py-0.5 text-[10px] font-bold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="SELESAI">Tampil di Rapor</option>
                        <option value="BERJALAN">Berjalan (Draft)</option>
                      </select>
                    </td>

                    <td className="border border-slate-200 dark:border-slate-800 p-1.5">
                      <div className="flex gap-1 items-start">
                        <textarea
                          rows={2}
                          disabled={!canEdit}
                          value={item?.notes || ''}
                          onChange={(e) => updatePrimaryItem(st.studentKey, { notes: e.target.value })}
                          placeholder="Deskripsi capaian Prakerin..."
                          className="w-full px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        {canEdit && item?.partnerName && (
                          <button
                            type="button"
                            title="Buat deskripsi otomatis dari DU/DI & nilai"
                            onClick={() =>
                              updatePrimaryItem(st.studentKey, {
                                notes: generatePklDescription(item),
                              })
                            }
                            className="p-1.5 rounded bg-violet-50 hover:bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 shrink-0 cursor-pointer"
                          >
                            <Sparkles size={12} />
                          </button>
                        )}
                      </div>
                    </td>

                    {canEdit && (
                      <td className="border border-slate-200 dark:border-slate-800 p-1.5 text-center">
                        {item?.partnerName ? (
                          <button
                            type="button"
                            title="Hapus data PKL siswa ini"
                            onClick={() => removeStudentPkl(st.studentKey)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            title="Tambahkan data PKL siswa ini"
                            onClick={() =>
                              updatePrimaryItem(st.studentKey, {
                                partnerName: 'Mitra DU/DI',
                                durationMonths: '4 Bulan',
                                status: 'SELESAI',
                              })
                            }
                            className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                          >
                            <Plus size={14} />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Hanya siswa dengan <strong>Mitra DU/DI terisi</strong> dan status <strong>Tampil di Rapor</strong> yang akan memunculkan tabel &amp; nilai Prakerin di cetak rapor serta Portal Siswa.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Tutup
            </button>
            {canEdit && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm cursor-pointer"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>Simpan Semua PKL Kelas</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
