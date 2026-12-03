'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { formatTeacherIdentityPrint } from '@/lib/teacher-positions';
import { 
  Printer, 
  X, 
  Search, 
  Filter, 
  QrCode, 
  Eye, 
  EyeOff, 
  Scissors, 
  ShieldCheck, 
  Layers, 
  Settings2, 
  School, 
  User, 
  RefreshCw, 
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Calendar,
  MapPin,
  Clock,
  Sparkles,
  FileText,
  Upload,
  Trash2,
  Save,
  Check,
  Image as ImageIcon,
  Download,
  FileSpreadsheet,
  FileDown,
  ChevronDown
} from 'lucide-react';
import { KopSuratConfig, DEFAULT_KOP_SURAT_CONFIG } from '@/app/admin/settings/types';
import { CbtDigitalStamp, HeadmasterSignatureStroke } from './CbtOfficialPrintComponents';
import { generateQrSvg } from '@/lib/pure-qr';
import { CbtTimezone, DEFAULT_CBT_TIMEZONE, formatScheduleTime } from '@/lib/cbt-schedule';
import { compressImageFile } from '@/lib/client-image-compressor';
import { 
  getCbtStudentCardsDataAction, 
  saveSchoolStampAndSignatureAction,
  CbtStudentCardItem 
} from '@/app/admin/cbt/actions';

interface CbtParticipantCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  kopSuratConfig?: Partial<KopSuratConfig>;
  initialClasses?: string[];
  cbtTimezone?: CbtTimezone;
}

export default function CbtParticipantCardModal({
  isOpen,
  onClose,
  kopSuratConfig: initialKopConfig,
  initialClasses = [],
  cbtTimezone = DEFAULT_CBT_TIMEZONE,
}: CbtParticipantCardModalProps) {
  // Client mount state for React Portal
  const [mounted, setMounted] = useState<boolean>(false);

  // Data States
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [students, setStudents] = useState<CbtStudentCardItem[]>([]);
  const [availableClasses, setAvailableClasses] = useState<string[]>(initialClasses);
  const [availableExams, setAvailableExams] = useState<any[]>([]);
  const [kopConfig, setKopConfig] = useState<KopSuratConfig>({
    ...DEFAULT_KOP_SURAT_CONFIG,
    ...initialKopConfig,
  });

  // Stempel & TTD Upload States
  const [stampPreview, setStampPreview] = useState<string | null>(initialKopConfig?.stampUrl || null);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(initialKopConfig?.signatureUrl || null);
  const [isSavingStamp, setIsSavingStamp] = useState<boolean>(false);
  const [isCompressingStamp, setIsCompressingStamp] = useState<boolean>(false);
  const [isCompressingSig, setIsCompressingSig] = useState<boolean>(false);
  const [stampCompressionBadge, setStampCompressionBadge] = useState<string | null>(null);
  const [signatureCompressionBadge, setSignatureCompressionBadge] = useState<string | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Filter States
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [selectedMajor, setSelectedMajor] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [masterJurusans, setMasterJurusans] = useState<Array<{ id: string; name: string; code: string }>>([]);

  const [activeTz, setActiveTz] = useState<CbtTimezone>(cbtTimezone || DEFAULT_CBT_TIMEZONE);

  // Customization States
  const [examTitle, setExamTitle] = useState<string>('ASESMEN SUMATIF AKHIR SEMESTER (ASAS) GANJIL');
  const [academicYear, setAcademicYear] = useState<string>('TAHUN AJARAN 2026/2027 • SEMESTER GANJIL');
  const [examRoom, setExamRoom] = useState<string>('Lab Komputer 1 / Ruang CBT');
  const [examSession, setExamSession] = useState<string>(`Sesi 1 (07:30 - 09:30 ${cbtTimezone || DEFAULT_CBT_TIMEZONE})`);
  const [portalUrl, setPortalUrl] = useState<string>('https://smk-web.vercel.app/ujian');
  const [selectedExamId, setSelectedExamId] = useState<string>('custom');

  // Display Options - DEFAULT: 6 Kartu / Halaman A4 Presisi
  const [layoutMode, setLayoutMode] = useState<'6-per-page' | '4-per-page'>('6-per-page');
  const [showPassword, setShowPassword] = useState<boolean>(true);
  const [showQr, setShowQr] = useState<boolean>(true);
  const [showStamp, setShowStamp] = useState<boolean>(true);
  const [showCuttingGuide, setShowCuttingGuide] = useState<boolean>(true);
  const [isOptionsOpen, setIsOptionsOpen] = useState<boolean>(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      setPortalUrl(`${window.location.origin}/ujian`);
    }
  }, []);

  // Fetch student data on open
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    async function loadData() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await getCbtStudentCardsDataAction();
        if (!isMounted) return;

        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setStudents(res.students || []);
          if (res.availableClasses && res.availableClasses.length > 0) {
            setAvailableClasses(res.availableClasses);
          }
          if (res.kopSuratConfig) {
            const cfg = {
              ...DEFAULT_KOP_SURAT_CONFIG,
              ...res.kopSuratConfig,
            };
            setKopConfig(cfg);
            setStampPreview(cfg.stampUrl || null);
            setSignaturePreview(cfg.signatureUrl || null);
          }
          if (res.cbtTimezone) {
            setActiveTz(res.cbtTimezone);
          }
          if (res.exams) {
            setAvailableExams(res.exams);
          }
          if (res.jurusans && res.jurusans.length > 0) {
            setMasterJurusans(res.jurusans);
          }
        }
      } catch (err: any) {
        if (isMounted) setErrorMsg(err.message || 'Gagal memuat data kartu siswa.');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Handle preset exam selection
  const handleExamChange = (examId: string) => {
    setSelectedExamId(examId);
    if (examId === 'custom') return;
    const found = availableExams.find((e) => e.id === examId);
    if (found) {
      setExamTitle(found.title.toUpperCase());
      if (found.roomName) setExamRoom(found.roomName);
      if (found.startTime) {
        const timeStr = formatScheduleTime(found.startTime, activeTz);
        setExamSession(`Sesi Ujian (${timeStr})`);
      }
      if (found.classTarget && found.classTarget !== 'Semua Kelas') {
        setSelectedClass(found.classTarget);
      }
    }
  };

  // Upload Handlers dengan Kompresi Otomatis (Mencegah Error 413 / Server Response Error)
  const handleStampUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      alert('Ukuran file terlalu besar (maksimal 20MB). Silakan gunakan gambar dengan ukuran lebih kecil.');
      return;
    }

    setIsCompressingStamp(true);
    try {
      const res = await compressImageFile(file, {
        maxWidth: 800,
        maxHeight: 800,
        autoTrimAndCleanBackground: true,
      });
      setStampPreview(res.dataUrl);
      setKopConfig(prev => ({ ...prev, stampUrl: res.dataUrl }));
      setStampCompressionBadge(`✓ Dioptimalkan: ${res.formattedCompressedSize} (asli: ${res.formattedOriginalSize})`);
    } catch (err: any) {
      alert(err.message || 'Gagal memproses file stempel.');
    } finally {
      setIsCompressingStamp(false);
      e.target.value = '';
    }
  };

  const handleSignatureUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      alert('Ukuran file terlalu besar (maksimal 20MB). Silakan gunakan gambar dengan ukuran lebih kecil.');
      return;
    }

    setIsCompressingSig(true);
    try {
      const res = await compressImageFile(file, {
        maxWidth: 800,
        maxHeight: 800,
        autoTrimAndCleanBackground: true,
      });
      setSignaturePreview(res.dataUrl);
      setKopConfig(prev => ({ ...prev, signatureUrl: res.dataUrl }));
      setSignatureCompressionBadge(`✓ Dioptimalkan: ${res.formattedCompressedSize} (asli: ${res.formattedOriginalSize})`);
    } catch (err: any) {
      alert(err.message || 'Gagal memproses file tanda tangan.');
    } finally {
      setIsCompressingSig(false);
      e.target.value = '';
    }
  };

  const handleRemoveStamp = () => {
    setStampPreview(null);
    setStampCompressionBadge(null);
    setKopConfig(prev => ({ ...prev, stampUrl: null }));
  };

  const handleRemoveSignature = () => {
    setSignaturePreview(null);
    setSignatureCompressionBadge(null);
    setKopConfig(prev => ({ ...prev, signatureUrl: null }));
  };

  // Simpan Stempel & TTD Permanen ke Database Profil Sekolah
  const handleSaveStampPermanent = async () => {
    setIsSavingStamp(true);
    setSaveSuccessMsg(null);
    try {
      const res = await saveSchoolStampAndSignatureAction({
        stampUrl: stampPreview,
        signatureUrl: signaturePreview,
        headmasterName: kopConfig.headmasterName,
        headmasterNip: kopConfig.headmasterNip,
        city: kopConfig.city,
      });
      if (res.error) {
        alert(res.error);
      } else {
        setSaveSuccessMsg('Stempel & Tanda Tangan resmi sekolah berhasil disimpan permanen ke database!');
        setTimeout(() => setSaveSuccessMsg(null), 4000);
      }
    } catch (err: any) {
      console.error('Error saving stamp & signature:', err);
      const msg = err.message || '';
      if (msg.includes('unexpected response') || msg.includes('413') || msg.includes('Payload')) {
        alert('Gagal menyimpan: File gambar stempel atau tanda tangan sebelumnya berukuran terlalu besar bagi server. Silakan klik tombol "Unggah Stempel" atau "Unggah TTD" kembali agar sistem mengompres gambarnya secara otomatis.');
      } else {
        alert(msg || 'Gagal menyimpan stempel ke database.');
      }
    } finally {
      setIsSavingStamp(false);
    }
  };

  // 🎓 Sinkronisasi opsi Filter Jurusan langsung dari master database Jurusan yang di-input Admin Utama
  const jurusanFilterOptions = useMemo(() => {
    const list: Array<{ code: string; name: string; count: number }> = [];
    const addedCodes = new Set<string>();

    // 1. Prioritas dari master Jurusan resmi Admin Utama
    masterJurusans.forEach((j) => {
      const code = (j.code || '').trim().toUpperCase();
      if (code && !addedCodes.has(code)) {
        addedCodes.add(code);
        const count = students.filter((s) => {
          const sMajor = (s.major || '').trim().toUpperCase();
          const sClass = (s.studentClass || '').trim().toUpperCase();
          return sMajor === code || new RegExp(`(^|[^A-Z0-9])${code}([^A-Z0-9]|$)`, 'i').test(sClass);
        }).length;
        list.push({
          code,
          name: j.name,
          count,
        });
      }
    });

    // 2. Tambahkan jika ada data jurusan dari siswa yang belum terdaftar di master (kecuali jurusan usang)
    students.forEach((s) => {
      const code = (s.major || '').trim().toUpperCase();
      if (code && code !== 'UMUM' && code !== 'RPL' && !addedCodes.has(code)) {
        addedCodes.add(code);
        const count = students.filter((st) => {
          const stMajor = (st.major || '').trim().toUpperCase();
          const stClass = (st.studentClass || '').trim().toUpperCase();
          return stMajor === code || new RegExp(`(^|[^A-Z0-9])${code}([^A-Z0-9]|$)`, 'i').test(stClass);
        }).length;
        list.push({
          code,
          name: s.majorName || code,
          count,
        });
      }
    });

    return list;
  }, [masterJurusans, students]);

  // Filtered Students List with ID deduplication safeguard
  const filteredStudents = useMemo(() => {
    const seen = new Set<string>();
    return students.filter((s) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);

      // Filter Kelas
      if (selectedClass !== 'ALL' && s.studentClass !== selectedClass) return false;
      // Filter Tingkat (X, XI, XII)
      if (selectedGrade !== 'ALL' && s.gradeLevel !== selectedGrade) return false;
      // Filter Jurusan (Tersinkronisasi dengan Master Jurusan Admin Utama)
      if (selectedMajor !== 'ALL') {
        const sel = selectedMajor.toUpperCase();
        const studentMajor = (s.major || '').toUpperCase();
        const studentClass = (s.studentClass || '').toUpperCase();
        const matchesMajor = studentMajor === sel;
        const matchesClass = new RegExp(`(^|[^A-Z0-9])${sel}([^A-Z0-9]|$)`, 'i').test(studentClass);
        if (!matchesMajor && !matchesClass) return false;
      }
      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesName = s.name.toLowerCase().includes(q);
        const matchesUsername = s.username.toLowerCase().includes(q);
        const matchesNisn = s.nisn ? s.nisn.toLowerCase().includes(q) : false;
        const matchesClass = s.studentClass.toLowerCase().includes(q);
        if (!matchesName && !matchesUsername && !matchesNisn && !matchesClass) return false;
      }
      return true;
    });
  }, [students, selectedClass, selectedGrade, selectedMajor, searchQuery]);

  // Group cards into A4 sheets of 6 (or 4) cards per sheet for exact page-break precision
  const cardsPerPage = layoutMode === '6-per-page' ? 6 : 4;
  const a4Pages = useMemo(() => {
    const pages: CbtStudentCardItem[][] = [];
    for (let i = 0; i < filteredStudents.length; i += cardsPerPage) {
      pages.push(filteredStudents.slice(i, i + cardsPerPage));
    }
    return pages;
  }, [filteredStudents, cardsPerPage]);

  // Generate vector QR SVG string once for the portal URL
  const qrSvg = useMemo(() => {
    try {
      return generateQrSvg(portalUrl || 'https://smkgama.sch.id/ujian', {
        size: layoutMode === '6-per-page' ? 84 : 108,
        padding: 2,
        darkColor: '#000000',
        lightColor: '#ffffff',
      });
    } catch (e) {
      return '';
    }
  }, [portalUrl, layoutMode]);

  // State Dropdown Unduh
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState<boolean>(false);

  // Close download menu on click outside
  useEffect(() => {
    if (!isDownloadMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#cbt-download-dropdown-wrapper')) {
        setIsDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDownloadMenuOpen]);

  // 1. 📊 Unduh Data Akun Login Siswa ke Excel (CSV)
  const handleDownloadExcel = () => {
    if (filteredStudents.length === 0) {
      alert('Tidak ada data siswa yang terpilih untuk diunduh.');
      return;
    }

    const headers = [
      'No',
      'Nama Lengkap Siswa',
      'NISN / Username CBT',
      'Kata Sandi / Password',
      'Kelas / Rombel',
      'Jurusan',
      'Tingkat',
      'Ruang Ujian',
      'Sesi Ujian',
      'Judul Ujian',
      'Tahun Ajaran / Semester',
      'URL Portal Login CBT'
    ];

    const rows = filteredStudents.map((s, idx) => {
      return [
        idx + 1,
        `"${s.name.replace(/"/g, '""')}"`,
        `"${s.username || s.nisn || '-'}"`,
        `"${s.password || 'siswa123'}"`,
        `"${s.studentClass || '-'}"`,
        `"${s.majorName || s.major || '-'}"`,
        `"${s.gradeLevel || '-'}"`,
        `"${examRoom.replace(/"/g, '""')}"`,
        `"${examSession.replace(/"/g, '""')}"`,
        `"${examTitle.replace(/"/g, '""')}"`,
        `"${academicYear.replace(/"/g, '""')}"`,
        `"${portalUrl}"`
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanClass = selectedClass !== 'ALL' ? selectedClass.replace(/\s+/g, '_') : 'Semua_Kelas';
    link.setAttribute('download', `Data_Kartu_Login_CBT_${cleanClass}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 2. 📄 Download Dokumen Kartu (Save as PDF)
  const handleDownloadPdf = () => {
    const originalTitle = document.title;
    const cleanClass = selectedClass !== 'ALL' ? selectedClass.replace(/\s+/g, '_') : 'Semua_Siswa';
    document.title = `Kartu_Peserta_CBT_${cleanClass}_A4`;
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 1000);
  };

  // 3. 🌐 Unduh Berkas Kartu Mandiri (HTML Siap Cetak Kapan Saja)
  const handleDownloadHtml = () => {
    const printElement = document.getElementById('cbt-cards-printable-wrapper');
    if (!printElement) {
      alert('Konten kartu belum siap.');
      return;
    }

    const cleanClass = selectedClass !== 'ALL' ? selectedClass.replace(/\s+/g, '_') : 'Semua_Siswa';
    const htmlContent = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Kartu Peserta CBT - ${cleanClass}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 6mm;
    }
    body {
      font-family: Arial, sans-serif;
      margin: 0;
      padding: 10px;
      background: #f8fafc;
      color: #000;
    }
    .print-button-bar {
      text-align: center;
      margin-bottom: 20px;
      padding: 15px;
      background: #1e293b;
      color: #fff;
      border-radius: 12px;
    }
    .print-button-bar button {
      background: #f59e0b;
      color: #000;
      font-weight: bold;
      border: none;
      padding: 10px 24px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 14px;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .print-button-bar { display: none !important; }
      .a4-sheet-container { page-break-after: always; box-shadow: none !important; border: none !important; margin: 0 !important; padding: 0 !important; }
      .print-last-sheet { page-break-after: avoid !important; }
    }
  </style>
</head>
<body>
  <div class="print-button-bar">
    <button onclick="window.print()">🖨️ Cetak Kartu Sekarang (A4)</button>
    <div style="font-size: 11px; margin-top: 6px; color: #cbd5e1;">Dokumen resmi Kartu Ujian CBT SMK - Siap dicetak langsung atau disimpan ke PDF.</div>
  </div>
  ${printElement.innerHTML}
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Cetak_Kartu_CBT_${cleanClass}.html`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Print Handler
  const handlePrint = () => {
    window.print();
  };

  if (!isOpen || !mounted) return null;

  const modalContent = (
    <div 
      id="cbt-modal-portal"
      className="fixed inset-0 z-[9999] overflow-y-auto bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-start p-0 sm:p-4 print:static print:inset-auto print:p-0 print:m-0 print:w-full print:h-auto print:overflow-visible print:bg-white"
    >
      {/* 🛠️ TOP CONTROL BAR (HIDDEN IN PRINT) */}
      <div className="w-full max-w-7xl bg-white dark:bg-slate-900 rounded-b-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 mb-4 sticky top-0 z-50 print:hidden transition-all">
        {/* Title & Close */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 text-xs font-bold mb-1.5 shadow-sm">
              <ShieldCheck size={14} className="text-amber-600" /> 👑 Fitur Resmi Admin Utama: Cetak Kartu Peserta Ujian CBT (A4 Presisi 6 Kartu)
            </div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center flex-wrap gap-2.5">
              <span>Studio Kartu Login Peserta Ujian</span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                {filteredStudents.length} Siswa Terpilih
              </span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                <FileText size={12} /> {a4Pages.length} Lembar Kertas A4 (Tepat {layoutMode === '6-per-page' ? '6 Kartu/Lembar' : '4 Kartu/Lembar'} • Tanpa Duplikat)
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tiap lembar A4 terisi tepat 6 kartu (2 kolom × 3 baris) secara presisi dengan stempel & tanda tangan rapi tanpa ada duplikasi halaman.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-end md:self-auto flex-wrap sm:flex-nowrap">
            <button
              onClick={() => setIsOptionsOpen(!isOptionsOpen)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                isOptionsOpen
                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-purple-600 dark:text-purple-400'
                  : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
              }`}
            >
              <Settings2 size={16} /> Kustomisasi Teks, Stempel & TTD
            </button>

            {/* 📊 Tombol Unduh Data Excel / CSV */}
            <button
              type="button"
              onClick={handleDownloadExcel}
              disabled={loading || filteredStudents.length === 0}
              className="flex items-center gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-bold text-xs sm:text-sm shadow-md shadow-emerald-600/20 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
              title="Unduh seluruh akun peserta (Nama, NISN, Password, Kelas, Ruang) dalam format Excel / CSV"
            >
              <FileSpreadsheet size={17} />
              <span>Unduh Excel</span>
            </button>

            {/* 📥 Dropdown Opsi Unduh Tambahan */}
            <div id="cbt-download-dropdown-wrapper" className="relative">
              <button
                type="button"
                onClick={() => setIsDownloadMenuOpen(!isDownloadMenuOpen)}
                disabled={loading || filteredStudents.length === 0}
                className="flex items-center gap-1.5 px-3 py-2 sm:py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs sm:text-sm border border-white/10 transition cursor-pointer disabled:opacity-50"
                title="Pilihan Format Unduhan Lainnya"
              >
                <Download size={15} className="text-teal-400" />
                <span className="hidden lg:inline">Opsi Unduh</span>
                <ChevronDown size={14} className={isDownloadMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
              </button>

              {isDownloadMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-2 z-50 text-xs space-y-1 animate-in fade-in zoom-in-95 duration-150">
                  <button
                    type="button"
                    onClick={() => {
                      setIsDownloadMenuOpen(false);
                      handleDownloadExcel();
                    }}
                    className="w-full text-left p-2.5 rounded-xl hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-800 dark:text-slate-200 flex items-center gap-2.5 font-bold cursor-pointer transition"
                  >
                    <FileSpreadsheet size={18} className="text-emerald-600 shrink-0" />
                    <div>
                      <div>Unduh Data Akun (Excel / CSV)</div>
                      <div className="text-[10px] text-slate-400 font-normal">Rekap Nama, NISN, Password, Kelas, Ruang &amp; Sesi</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsDownloadMenuOpen(false);
                      handleDownloadPdf();
                    }}
                    className="w-full text-left p-2.5 rounded-xl hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-800 dark:text-slate-200 flex items-center gap-2.5 font-bold cursor-pointer transition"
                  >
                    <Printer size={18} className="text-amber-600 shrink-0" />
                    <div>
                      <div>Simpan Lembar Kartu (PDF A4)</div>
                      <div className="text-[10px] text-slate-400 font-normal">Format cetak/simpan PDF A4 presisi 6 kartu/lembar</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsDownloadMenuOpen(false);
                      handleDownloadHtml();
                    }}
                    className="w-full text-left p-2.5 rounded-xl hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-800 dark:text-slate-200 flex items-center gap-2.5 font-bold cursor-pointer transition"
                  >
                    <FileDown size={18} className="text-purple-600 shrink-0" />
                    <div>
                      <div>Unduh Berkas Mandiri (HTML Siap Cetak)</div>
                      <div className="text-[10px] text-slate-400 font-normal">Bisa dibuka offline di komputer/HP mana saja</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={handlePrint}
              disabled={loading || filteredStudents.length === 0}
              className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl font-black text-xs sm:text-sm shadow-lg shadow-orange-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
            >
              <Printer size={18} /> Cetak Sekarang (A4 - {a4Pages.length} Lembar)
            </button>

            <button
              onClick={onClose}
              className="p-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
              title="Tutup Studio"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* 🎛️ ACCORDION KUSTOMISASI DETAIL UJIAN, STEMPEL, TTD & LAYOUT */}
        {isOptionsOpen && (
          <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-5 animate-in fade-in slide-in-from-top-2 duration-200">
            {/* Bagian 1: Detail Teks Ujian */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Ambil Dari Paket Ujian (Opsional):
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => handleExamChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                >
                  <option value="custom">-- Kustom Manual --</option>
                  {availableExams.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title} ({e.subject} • {e.classTarget})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Judul Ujian Pada Kartu:
                </label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Misal: ASAS GANJIL 2026/2027"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Tahun Ajaran / Keterangan Header:
                </label>
                <input
                  type="text"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="Misal: TAHUN AJARAN 2026/2027 • SEMESTER GANJIL"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Ruang Ujian Default:
                </label>
                <input
                  type="text"
                  value={examRoom}
                  onChange={(e) => setExamRoom(e.target.value)}
                  placeholder="Misal: Lab Komputer 1 / Ruang CBT"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Sesi Ujian Default:
                </label>
                <input
                  type="text"
                  value={examSession}
                  onChange={(e) => setExamSession(e.target.value)}
                  placeholder={`Misal: Sesi 1 (07:30 - 09:30 ${activeTz})`}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  URL Portal CBT Siswa (QR Target):
                </label>
                <input
                  type="text"
                  value={portalUrl}
                  onChange={(e) => setPortalUrl(e.target.value)}
                  placeholder="https://smk-web.vercel.app/ujian"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium font-mono text-[11px]"
                />
              </div>
            </div>

            {/* Bagian 2: FITUR UPLOAD STEMPEL RESMI & TANDA TANGAN KEPALA SEKOLAH */}
            <div className="p-3.5 bg-purple-50/70 dark:bg-purple-950/30 rounded-xl border border-purple-200 dark:border-purple-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black text-purple-900 dark:text-purple-300 flex items-center gap-1.5 uppercase tracking-wide">
                    <ShieldCheck size={16} className="text-purple-600" /> Stempel Basah Resmi & Tanda Tangan Kepala Sekolah
                  </h4>
                  <p className="text-[11px] text-purple-700/80 dark:text-purple-400">
                    Unggah stempel sekolah (PNG transparan) & tanda tangan kepala sekolah untuk dicetak pada kartu ujian dan keperluan dokumen resmi lainnya.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSaveStampPermanent}
                  disabled={isSavingStamp}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50 self-start sm:self-auto"
                  title="Simpan permanen ke database profil sekolah agar otomatis dipakai seterusnya"
                >
                  {isSavingStamp ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
                  <span>{isSavingStamp ? 'Menyimpan...' : 'Simpan Permanen ke Profil'}</span>
                </button>
              </div>

              {saveSuccessMsg && (
                <div className="p-2 bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-lg text-xs font-bold flex items-center gap-2 animate-in fade-in">
                  <CheckCircle2 size={15} className="text-emerald-600" />
                  <span>{saveSuccessMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* Uploader Stempel Sekolah */}
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-purple-200/70 dark:border-purple-800/70 flex items-center gap-3">
                  <div className="w-16 h-16 rounded-full border-2 border-dashed border-indigo-400 flex items-center justify-center p-1 bg-slate-50 dark:bg-slate-800 flex-shrink-0 overflow-hidden relative">
                    {stampPreview ? (
                      <img src={stampPreview} alt="Stempel Sekolah" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400 text-center">Tanpa Stempel</span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      Stempel Sekolah: {stampPreview ? <strong className="text-emerald-600">(Gambar Upload)</strong> : <span className="text-slate-400">(Dikosongkan / Belum Diunggah)</span>}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 rounded-md text-[11px] font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer transition-all disabled:opacity-50">
                        {isCompressingStamp ? <RefreshCw size={12} className="animate-spin text-indigo-600" /> : <Upload size={12} />}
                        <span>{isCompressingStamp ? 'Mengompres...' : 'Unggah Stempel (PNG)'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleStampUpload}
                          disabled={isCompressingStamp}
                          className="hidden"
                        />
                      </label>
                      {stampPreview && (
                        <button
                          type="button"
                          onClick={handleRemoveStamp}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded text-[11px] font-bold flex items-center gap-0.5 cursor-pointer"
                          title="Hapus gambar stempel upload (kosongkan stempel)"
                        >
                          <Trash2 size={12} /> Hapus
                        </button>
                      )}
                    </div>
                    {stampCompressionBadge && (
                      <span className="inline-block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                        {stampCompressionBadge}
                      </span>
                    )}
                    <p className="text-[10px] text-slate-500">Disarankan format PNG transparan agar menempel alami.</p>
                  </div>
                </div>

                {/* Uploader Tanda Tangan Kepala Sekolah */}
                <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-purple-200/70 dark:border-purple-800/70 flex items-center gap-3">
                  <div className="w-20 h-16 rounded-lg border-2 border-dashed border-indigo-400 flex items-center justify-center p-1 bg-slate-50 dark:bg-slate-800 flex-shrink-0 overflow-hidden relative">
                    {signaturePreview ? (
                      <img src={signaturePreview} alt="TTD Kepala Sekolah" className="w-full h-full object-contain filter contrast-125" />
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400 text-center">Tanpa TTD</span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      Tanda Tangan Kepsek: {signaturePreview ? <strong className="text-emerald-600">(Gambar Upload)</strong> : <span className="text-slate-400">(Dikosongkan / Belum Diunggah)</span>}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 rounded-md text-[11px] font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer transition-all disabled:opacity-50">
                        {isCompressingSig ? <RefreshCw size={12} className="animate-spin text-indigo-600" /> : <Upload size={12} />}
                        <span>{isCompressingSig ? 'Mengompres...' : 'Unggah TTD (PNG)'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleSignatureUpload}
                          disabled={isCompressingSig}
                          className="hidden"
                        />
                      </label>
                      {signaturePreview && (
                        <button
                          type="button"
                          onClick={handleRemoveSignature}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded text-[11px] font-bold flex items-center gap-0.5 cursor-pointer"
                          title="Hapus tanda tangan upload (kosongkan tanda tangan)"
                        >
                          <Trash2 size={12} /> Hapus
                        </button>
                      )}
                    </div>
                    {signatureCompressionBadge && (
                      <span className="inline-block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                        {signatureCompressionBadge}
                      </span>
                    )}
                    <p className="text-[10px] text-slate-500">Gunakan coretan tanda tangan asli berlatar belakang transparan.</p>
                  </div>
                </div>
              </div>

              {/* Data Identitas Kepala Sekolah */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Kepala Sekolah:
                  </label>
                  <input
                    type="text"
                    value={kopConfig.headmasterName}
                    onChange={(e) => setKopConfig({ ...kopConfig, headmasterName: e.target.value })}
                    placeholder="Muhammad Irham Habibie, S.Pd"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    NIP Kepala Sekolah:
                  </label>
                  <input
                    type="text"
                    value={kopConfig.headmasterNip}
                    onChange={(e) => setKopConfig({ ...kopConfig, headmasterNip: e.target.value })}
                    placeholder="19780512 200312 1 004 atau -"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Kota Penerbitan Kartu:
                  </label>
                  <input
                    type="text"
                    value={kopConfig.city}
                    onChange={(e) => setKopConfig({ ...kopConfig, city: e.target.value })}
                    placeholder="Banjarbaru atau Kota Bekasi"
                    className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-medium"
                  />
                </div>
              </div>
            </div>

            {/* Bagian 3: Toggle Switches Layout & Kertas */}
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-slate-700/60 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Layers size={14} className="text-purple-600" /> Mode Kertas:
              </span>
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setLayoutMode('6-per-page')}
                  className={`px-3 py-1 rounded-md font-bold transition-all ${
                    layoutMode === '6-per-page'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  6 Kartu / Hal A4 (Presisi & Hemat Kertas) ✨
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('4-per-page')}
                  className={`px-3 py-1 rounded-md font-bold transition-all ${
                    layoutMode === '4-per-page'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  4 Kartu / Hal A4 (Ukuran Besar)
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                />
                <span className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1">
                  <KeyRound size={13} className="text-amber-500" /> Tampilkan Password
                </span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showQr}
                  onChange={(e) => setShowQr(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                />
                <span className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1">
                  <QrCode size={13} className="text-indigo-500" /> QR Scan Cepat
                </span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showStamp}
                  onChange={(e) => setShowStamp(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                />
                <span className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1">
                  <ShieldCheck size={13} className="text-emerald-500" /> Cap Stempel Basah
                </span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCuttingGuide}
                  onChange={(e) => setShowCuttingGuide(e.target.checked)}
                  className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                />
                <span className="text-slate-700 dark:text-slate-300 font-semibold flex items-center gap-1">
                  <Scissors size={13} className="text-rose-500" /> Garis Potong Gunting
                </span>
              </label>
            </div>
          </div>
        )}

        {/* 🔍 FILTER BAR */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mt-4 text-xs">
          {/* Filter Kelas */}
          <div>
            <label className="block text-slate-500 dark:text-slate-400 font-semibold mb-1">
              Filter Kelas / Rombel:
            </label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer focus:ring-2 focus:ring-purple-500"
            >
              <option value="ALL">Semua Kelas ({students.length} Siswa)</option>
              {availableClasses.map((cls) => {
                const count = students.filter((s) => s.studentClass === cls).length;
                return (
                  <option key={cls} value={cls}>
                    {cls} ({count} Siswa)
                  </option>
                );
              })}
            </select>
          </div>

          {/* Filter Tingkat */}
          <div>
            <label className="block text-slate-500 dark:text-slate-400 font-semibold mb-1">
              Filter Tingkat:
            </label>
            <select
              value={selectedGrade}
              onChange={(e) => setSelectedGrade(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer focus:ring-2 focus:ring-purple-500"
            >
              <option value="ALL">Semua Tingkat (X, XI, XII)</option>
              <option value="X">Kelas X</option>
              <option value="XI">Kelas XI</option>
              <option value="XII">Kelas XII</option>
            </select>
          </div>

          {/* Filter Jurusan (Sinkron dengan Database Master Jurusan Admin Utama) */}
          <div>
            <label className="block text-slate-500 dark:text-slate-400 font-semibold mb-1 flex items-center justify-between">
              <span>Filter Jurusan:</span>
              <span className="text-[10px] text-purple-600 dark:text-purple-400 font-bold">
                ✓ Sinkron Admin
              </span>
            </label>
            <select
              value={selectedMajor}
              onChange={(e) => setSelectedMajor(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer focus:ring-2 focus:ring-purple-500"
            >
              <option value="ALL">
                Semua Jurusan {masterJurusans.length > 0 ? `(${masterJurusans.length} Terdaftar)` : ''}
              </option>
              {jurusanFilterOptions.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  Jurusan {opt.code} - {opt.name} ({opt.count} Siswa)
                </option>
              ))}
            </select>
          </div>

          {/* Pencarian Nama / NISN */}
          <div>
            <label className="block text-slate-500 dark:text-slate-400 font-semibold mb-1">
              Cari Nama / NISN / User:
            </label>
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama atau NISN..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-purple-500"
              />
              <Search size={14} className="absolute left-2.5 top-3 text-slate-400" />
            </div>
          </div>
        </div>
      </div>

      {/* ⚠️ ERROR OR LOADING STATE */}
      {loading && (
        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 p-12 rounded-2xl shadow-xl text-center space-y-4 my-10 print:hidden">
          <RefreshCw size={36} className="animate-spin text-purple-600 mx-auto" />
          <h3 className="text-lg font-bold text-slate-800 dark:text-white">Memuat Data Siswa & Kredensial CBT...</h3>
          <p className="text-xs text-slate-500">Menyinkronkan data NISN, kelas, dan akun login seluruh siswa.</p>
        </div>
      )}

      {errorMsg && !loading && (
        <div className="w-full max-w-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 p-6 rounded-2xl shadow-xl text-center space-y-3 my-10 print:hidden">
          <AlertCircle size={36} className="text-rose-600 mx-auto" />
          <h3 className="text-lg font-bold text-rose-800 dark:text-rose-200">Gagal Membuka Kartu Peserta</h3>
          <p className="text-xs text-rose-700 dark:text-rose-300">{errorMsg}</p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all"
          >
            Tutup
          </button>
        </div>
      )}

      {!loading && !errorMsg && filteredStudents.length === 0 && (
        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 p-12 rounded-2xl shadow-xl text-center space-y-3 my-10 print:hidden">
          <User size={36} className="text-slate-400 mx-auto" />
          <h3 className="text-lg font-bold text-slate-800 dark:text-white">Tidak Ada Siswa Ditemukan</h3>
          <p className="text-xs text-slate-500">
            Tidak ada siswa aktif yang cocok dengan filter kelas atau kata kunci pencarian Anda.
          </p>
        </div>
      )}

      {/* 📄 PRINTABLE A4 SHEETS CONTAINER */}
      {!loading && !errorMsg && filteredStudents.length > 0 && (
        <div 
          id="cbt-cards-printable-wrapper"
          className="w-full max-w-6xl pb-20 print:pb-0 print:w-full print:max-w-none space-y-8 print:space-y-0"
        >
          {a4Pages.map((pageCards, pageIdx) => {
            const isLastPage = pageIdx === a4Pages.length - 1;
            const startIdx = pageIdx * cardsPerPage + 1;
            const endIdx = startIdx + pageCards.length - 1;

            return (
              <div
                key={pageIdx}
                className={`a4-sheet-container bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl print:shadow-none print:border-none print:p-0 print:m-0 print:bg-white ${
                  isLastPage ? 'print-last-sheet' : 'print-page-break'
                }`}
              >
                {/* Screen Sheet Header Indicator (Hidden on Print) */}
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500 dark:text-slate-400 print:hidden">
                  <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
                    <FileText size={15} className="text-purple-600" />
                    <span>Lembar Kertas A4 Ke-{pageIdx + 1} dari {a4Pages.length}</span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      (Kartu Siswa #{startIdx} s/d #{endIdx} • Terisi {pageCards.length} Kartu)
                    </span>
                  </div>
                  <span className="text-[11px] text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50 px-2 py-0.5 rounded-md border border-purple-200 dark:border-purple-800">
                    Format Presisi: {layoutMode === '6-per-page' ? '2 Kolom × 3 Baris (6 Kartu)' : '2 Kolom × 2 Baris (4 Kartu)'}
                  </span>
                </div>

                {/* Exact A4 Grid (2 Columns x 3 Rows for 6 cards/page) */}
                <div
                  className={`print-page-sheet grid grid-cols-1 md:grid-cols-2 gap-3 print:gap-[3mm] ${
                    layoutMode === '6-per-page' ? 'print:grid-rows-3' : 'print:grid-rows-2'
                  }`}
                >
                  {pageCards.map((student, idx) => (
                    <div key={student.id} className="print-card-item">
                      <SingleParticipantCard
                        student={student}
                        kopConfig={kopConfig}
                        examTitle={examTitle}
                        academicYear={academicYear}
                        examRoom={examRoom}
                        examSession={examSession}
                        portalUrl={portalUrl}
                        qrSvg={qrSvg}
                        showPassword={showPassword}
                        showQr={showQr}
                        showStamp={showStamp}
                        showCuttingGuide={showCuttingGuide}
                        layoutMode={layoutMode}
                        cardIndex={startIdx + idx - 1}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 🖨️ NATIVE PRINT MEDIA STYLES (CALCULATED MATHEMATICALLY FOR A4 210mm x 297mm) */}
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm 6mm 6mm 6mm;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          /* 1. Sembunyikan SEMUA elemen website lain di belakang modal saat cetak */
          body > *:not(#cbt-modal-portal) {
            display: none !important;
          }
          /* 2. Jadikan modal container sebagai static root murni (bukan fixed) */
          #cbt-modal-portal {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
            z-index: auto !important;
          }
          /* 3. Hanya lembar sebelum lembar terakhir yang berpindah halaman */
          .print-page-break {
            page-break-after: always !important;
            break-after: page !important;
          }
          /* 4. Lembar terakhir DILARANG membuat halaman baru agar tidak terjadi duplikat/halaman kosong */
          .print-last-sheet {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
          .a4-sheet-container {
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            background: transparent !important;
            width: 100% !important;
            box-shadow: none !important;
          }
          .print-page-sheet {
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            grid-template-rows: ${layoutMode === '6-per-page' ? 'repeat(3, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'} !important;
            gap: 3mm !important;
            width: 198mm !important;
            box-sizing: border-box !important;
            margin: 0 auto !important;
            padding: 0 !important;
          }
          .print-card-item {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            box-sizing: border-box !important;
            height: 100% !important;
            max-height: ${layoutMode === '6-per-page' ? '88mm' : '136mm'} !important;
            overflow: hidden !important;
          }
        }
      `}</style>
    </div>
  );

  return createPortal(modalContent, document.body);
}

/**
 * 🪪 SINGLE PARTICIPANT CARD COMPONENT (Ultra-Clean, Authentic Official Signature & Wet Stamp Ready)
 */
function SingleParticipantCard({
  student,
  kopConfig,
  examTitle,
  academicYear,
  examRoom,
  examSession,
  portalUrl,
  qrSvg,
  showPassword,
  showQr,
  showStamp,
  showCuttingGuide,
  layoutMode,
  cardIndex,
}: {
  student: CbtStudentCardItem;
  kopConfig: KopSuratConfig;
  examTitle: string;
  academicYear: string;
  examRoom: string;
  examSession: string;
  portalUrl: string;
  qrSvg: string;
  showPassword: boolean;
  showQr: boolean;
  showStamp: boolean;
  showCuttingGuide: boolean;
  layoutMode: '6-per-page' | '4-per-page';
  cardIndex: number;
}) {
  const isCompact = layoutMode === '6-per-page';

  // Generate personalized QR Code for this student with auto-fill query
  const studentQrSvg = useMemo(() => {
    try {
      const base = portalUrl || 'https://smkgama.sch.id/ujian';
      const separator = base.includes('?') ? '&' : '?';
      const studentUrl = `${base}${separator}u=${encodeURIComponent(student.username || student.nisn || '')}`;
      return generateQrSvg(studentUrl, {
        size: layoutMode === '6-per-page' ? 68 : 96,
        padding: 2,
        darkColor: '#000000',
        lightColor: '#ffffff',
      });
    } catch {
      return qrSvg;
    }
  }, [portalUrl, student.username, student.nisn, layoutMode, qrSvg]);

  const currentDateFormatted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div
      className={`relative bg-white text-slate-900 border border-slate-800 rounded-xl shadow-xs overflow-hidden print-avoid-break print:shadow-none font-sans flex flex-col justify-between h-full ${
        isCompact ? 'p-2 sm:p-2.5 pb-3 sm:pb-3.5 print:pb-3.5' : 'p-3 pb-4 print:pb-4'
      }`}
      style={{
        boxSizing: 'border-box',
      }}
    >
      {/* ✂️ CUTTING GUIDE INDICATOR */}
      {showCuttingGuide && (
        <div className="absolute top-1 right-1.5 text-[8px] text-slate-400 flex items-center gap-0.5 font-mono select-none print:text-slate-500">
          <Scissors size={9} /> <span className="tracking-tighter">✂ Potong</span>
        </div>
      )}

      {/* 🏛️ CARD HEADER */}
      <div className="flex items-center gap-2 pb-1 border-b border-slate-900">
        {/* School Logo */}
        <div className="w-8 h-8 flex-shrink-0 flex items-center justify-center">
          {kopConfig.logoLeftUrl ? (
            <img
              src={kopConfig.logoLeftUrl}
              alt={kopConfig.schoolName}
              className="max-w-[30px] max-h-[30px] object-contain"
            />
          ) : (
            <div className="w-7 h-7 rounded-md bg-gradient-to-br from-blue-900 to-indigo-900 text-white flex items-center justify-center font-black text-xs shadow-xs border border-amber-400">
              SMK
            </div>
          )}
        </div>

        {/* School Name & Title */}
        <div className="flex-1 min-w-0 pr-1">
          <div className="text-[7px] font-bold text-slate-500 uppercase tracking-wider truncate leading-tight">
            {kopConfig.yayasanName || 'YAYASAN GARUDA MAHADHIKA'}
          </div>
          <div className="text-[10.5px] font-black text-slate-950 uppercase tracking-tight truncate leading-tight">
            {kopConfig.schoolName}
          </div>
          <div className="text-[8.5px] font-black text-blue-900 uppercase tracking-wide leading-tight mt-0.5">
            KARTU LOGIN & PESERTA UJIAN CBT
          </div>
          <div className="text-[7px] text-slate-600 font-semibold truncate leading-tight">
            {examTitle} • {academicYear}
          </div>
        </div>

        {/* Accreditation / Badge */}
        <div className="hidden sm:flex flex-col items-center justify-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-center flex-shrink-0">
          <span className="text-[6px] font-bold text-slate-500 uppercase leading-none">AKREDITASI</span>
          <span className="text-[9.5px] font-black text-blue-900 leading-tight">
            {kopConfig.akreditasi ? kopConfig.akreditasi.charAt(0) : 'A'}
          </span>
        </div>
      </div>

      {/* 👤 CARD BODY: STUDENT IDENTITY & LOGIN BOX */}
      <div className="my-1 grid grid-cols-12 gap-1.5 items-stretch flex-1">
        {/* Left Column: Student Details */}
        <div className="col-span-7 flex flex-col justify-between space-y-1">
          {/* Top Info */}
          <div className="space-y-0.5">
            {/* Student Name */}
            <div>
              <span className="text-[6.5px] font-bold text-slate-400 uppercase tracking-wider leading-none block">
                Nama Peserta Ujian:
              </span>
              <div className="text-[10.5px] font-black text-slate-900 tracking-tight leading-tight line-clamp-1">
                {student.name}
              </div>
            </div>

            {/* Table of Info */}
            <div className="text-[7.5px] space-y-0.5 font-medium text-slate-700">
              <div className="flex items-center gap-1">
                <span className="w-14 font-semibold text-slate-500">NISN / NIS:</span>
                <span className="font-mono font-bold text-slate-900">
                  {student.nisn || student.username}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-14 font-semibold text-slate-500">Kelas:</span>
                <span className="inline-flex items-center px-1 py-0.2 rounded font-bold bg-purple-50 text-purple-900 border border-purple-200 text-[7.5px]">
                  {student.studentClass}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-14 font-semibold text-slate-500">Jurusan:</span>
                <span
                  className="font-bold text-slate-800 truncate"
                  title={student.majorName ? `${student.major} - ${student.majorName}` : student.major}
                >
                  {student.majorName && student.majorName !== student.major && student.major !== 'Umum'
                    ? `${student.major} (${student.majorName})`
                    : student.major}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="w-14 font-semibold text-slate-500">Ruang/Sesi:</span>
                <span className="font-semibold text-slate-800 truncate">
                  {examRoom.split('/')[0].trim()} • {examSession.split('(')[0].trim()}
                </span>
              </div>
            </div>
          </div>

          {/* Mini Rules */}
          <div className="p-0.5 px-1 rounded bg-slate-50 border border-slate-200 text-[6px] text-slate-600 leading-tight">
            <strong>Perhatian:</strong> Kartu ditaruh di meja. Jaga kerahasiaan password!
          </div>
        </div>

        {/* Right Column: Credentials Box & QR */}
        <div className="col-span-5 flex flex-col justify-between items-center text-center space-y-1">
          {/* Highlighted Login Credential Box */}
          <div className="w-full bg-white text-slate-900 rounded-md p-1 shadow-xs border-2 border-slate-900 flex flex-col justify-center">
            <div className="text-[6px] font-black text-slate-900 uppercase tracking-wider mb-0.5 flex items-center justify-center gap-0.5 border-b border-slate-200 pb-0.5">
              <KeyRound size={7} className="text-slate-900 shrink-0" />
              <span>Kredensial Login CBT</span>
            </div>

            {/* Username */}
            <div className="text-left bg-white px-1 py-0.5 rounded border-2 border-slate-900 mb-0.5">
              <div className="text-[5.5px] text-slate-700 uppercase font-black leading-none">Username:</div>
              <div className="font-mono font-black text-[9.5px] text-black tracking-wide truncate leading-tight">
                {student.username}
              </div>
            </div>

            {/* Password */}
            <div className="text-left bg-white px-1 py-0.5 rounded border-2 border-slate-900">
              <div className="text-[5.5px] text-slate-700 uppercase font-black leading-none">Password:</div>
              <div className="font-mono font-black text-[9.5px] text-black tracking-wide leading-tight">
                {showPassword ? student.password : '••••••••'}
              </div>
            </div>
          </div>

          {/* Quick QR Code (Personalized Deep-Link to /ujian?u=...) */}
          {showQr && studentQrSvg && (
            <div className="flex flex-col items-center mt-0.5">
              <div
                className="w-[66px] h-[66px] sm:w-[72px] sm:h-[72px] bg-white p-0.5 border-2 border-slate-900 rounded-lg shadow-2xs flex items-center justify-center overflow-hidden"
                dangerouslySetInnerHTML={{ __html: studentQrSvg }}
              />
              <span className="text-[6px] font-black text-slate-900 uppercase tracking-wider leading-none mt-0.5">
                Scan Masuk Ujian
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 🖋️ CARD FOOTER: SIGNATURE & OFFICIAL DIGITAL STAMP (Dinaikkan agar aman saat digunting/dipotong) */}
      <div className="pt-1 border-t border-slate-300 flex items-end justify-between text-[7px] text-slate-600 mb-1">
        <div className="text-left leading-tight pb-0.5 flex flex-col justify-end">
          <div className="font-bold text-slate-500 text-[6.5px] uppercase tracking-wider">
            Portal CBT Siswa:
          </div>
          <div className="font-mono font-black text-blue-900 text-[8px] truncate max-w-[140px] mt-0.5">
            {portalUrl.replace(/^https?:\/\//, '')}
          </div>

          {/* 🏷️ Teks Created by Abdul Rahman di bawah Link Vercel/Portal dengan Jarak Rapi */}
          <div className="mt-1.5 pt-0.5">
            <span className="text-[6.5px] font-semibold text-slate-600 font-mono block leading-none">
              Created By Abdul Rahman
            </span>
            <span className="text-[5.5px] text-slate-400 font-mono block mt-0.5 leading-none">
              #{cardIndex + 1} • {student.studentClass}
            </span>
          </div>
        </div>

        {/* Headmaster Signature & Stamp (Authentic Placement & Wet Stamp Overlap) */}
        <div className="relative text-right flex flex-col items-end min-w-[125px] pb-0.5">
          <div className="text-[6px] text-slate-600 font-medium leading-tight">
            {kopConfig.city || 'Kota Bekasi'}, {currentDateFormatted}
          </div>
          <div className="text-[6.5px] font-bold text-slate-800 leading-tight mt-0.5">
            Kepala Sekolah,
          </div>

          {/* Signature & Stamp Overlapping Area */}
          <div className="relative h-8 w-full flex items-center justify-center my-0.5">
            {/* Stempel Basah Resmi Sekolah: HANYA MUNCUL JIKA ADA GAMBAR YANG DIUNGGAH ADMIN */}
            {showStamp && kopConfig.stampUrl && kopConfig.stampUrl.trim() !== '' && (
              <div className="absolute -left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10">
                <CbtDigitalStamp
                  schoolName={kopConfig.schoolName}
                  yayasanName={kopConfig.yayasanName}
                  stampUrl={kopConfig.stampUrl}
                  size={40}
                />
              </div>
            )}

            {/* Coretan Tanda Tangan Kepala Sekolah (Hanya jika diunggah admin) */}
            <div className="z-20 w-full h-full flex items-center justify-center">
              <HeadmasterSignatureStroke
                signatureUrl={kopConfig.signatureUrl}
                size={{ width: '100%', height: 32 }}
                fillWidth
              />
            </div>
          </div>

          <div className="font-black underline text-slate-900 text-[8px] leading-tight max-w-[140px] truncate">
            {kopConfig.headmasterName || 'Muhammad Irham Habibie, S.Pd'}
          </div>
          <div className="text-[6px] text-slate-500 font-mono leading-tight mt-0.5">
            {formatTeacherIdentityPrint(kopConfig.headmasterNip, 'NIP. -')}
          </div>
        </div>
      </div>
    </div>
  );
}
