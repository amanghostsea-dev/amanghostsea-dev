'use client';

import React from 'react';
import {
  CbtOfficialKopSurat,
  CbtDigitalStamp,
  HeadmasterSignatureStroke,
} from '@/components/cbt/CbtOfficialPrintComponents';
import { KopSuratConfig, DEFAULT_KOP_SURAT_CONFIG } from '@/app/admin/settings/types';
import {
  EReportStudentRow,
  EReportSignatoryInfo,
  EReportSettingsConfig,
  EReportRankingConfig,
  EReportPrintConfig,
  EREPORT_PAPER_SPECS,
  EREPORT_MARGIN_SPECS,
  EREPORT_DENSITY_SPECS,
  normalizePrintConfig,
  isRankVisible,
  computePklFinalScore,
  getPrintablePklItems,
  formatPromotionStatusLabel,
  formatKokurikulerLevelLabel,
  formatStudentNisNisnLine,
  formatWaliKelasSignatureLabel,
  inferLevelFromClass,
} from '@/lib/eraport-types';
import { formatTeacherIdentityPrint } from '@/lib/teacher-positions';

export interface ERaportDocumentViewProps {
  student: EReportStudentRow;
  signatories: EReportSignatoryInfo;
  settings: EReportSettingsConfig;
  kopSuratConfig?: Partial<KopSuratConfig>;
  jurusanName?: string;
  showRanking?: boolean;
  rankingConfig?: EReportRankingConfig | null;
  printConfig?: EReportPrintConfig | null;
  totalClassStudents?: number;
  includeBiodata?: boolean;
  pageBreakAfter?: boolean;
}

export default function ERaportDocumentView({
  student,
  signatories,
  settings,
  kopSuratConfig,
  jurusanName = 'Program Keahlian Terpadu',
  showRanking = false,
  rankingConfig,
  printConfig,
  totalClassStudents,
  includeBiodata = true,
  pageBreakAfter = false,
}: ERaportDocumentViewProps) {
  const cfg: KopSuratConfig = {
    ...DEFAULT_KOP_SURAT_CONFIG,
    ...kopSuratConfig,
  };
  const resolvedPrint = normalizePrintConfig(printConfig);
  const paperSpec = EREPORT_PAPER_SPECS[resolvedPrint.paperSize];
  const marginSpec = EREPORT_MARGIN_SPECS[resolvedPrint.marginPreset];
  const densitySpec = EREPORT_DENSITY_SPECS[resolvedPrint.density];
  const showDigitalStampAndSign = resolvedPrint.showDigitalStampAndSign;
  const sheetWidthClass = resolvedPrint.paperSize === 'F4' ? 'max-w-[945px]' : 'max-w-[910px]';

  const isHybridMode = settings.reportMode === 'hybrid';
  const canShowRank = rankingConfig
    ? isRankVisible(student.rank, rankingConfig)
    : Boolean(showRanking && student.rank > 0);
  const rankDisplayText =
    totalClassStudents && totalClassStudents > 0
      ? `Ke-${student.rank} dari ${totalClassStudents} siswa`
      : `Ke-${student.rank}`;
  const level = inferLevelFromClass(student.studentClass);
  const city = settings.reportCity || cfg.city || 'Kota Bekasi';
  const dateText =
    settings.reportDate ||
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  // Kelompokkan mata pelajaran per kelompok Kurikulum Merdeka SMK
  const subjectList = student.subjects;
  const groupedSubjects = React.useMemo(() => {
    const groups = new Map<string, typeof subjectList>();
    subjectList.forEach((s) => {
      const cat = s.category || 'B. Kelompok Mata Pelajaran Kejuruan';
      const arr = groups.get(cat) || [];
      arr.push(s);
      groups.set(cat, arr);
    });
    return Array.from(groups.entries());
  }, [subjectList]);

  const pklRows = React.useMemo(
    () => getPrintablePklItems(student.pklItems, student.pklNotes),
    [student.pklItems, student.pklNotes]
  );

  // Tampil di kelas manapun (X, XI, XII) khusus jika siswa sudah melaksanakan Prakerin
  const showPklSection = pklRows.length > 0;
  const kokurikulerRows = student.p5Projects || [];
  const b = student.biodata;
  const schoolNis = (b?.nis || student.studentSchoolNis || '').trim();
  const nisnVal = (b?.nisn || student.studentNis || '').trim();
  const nisNisnDisplay = formatStudentNisNisnLine(schoolNis, nisnVal);
  const ttlDisplay = b?.birthPlace && b?.birthDate
    ? `${b.birthPlace}, ${b.birthDate}`
    : b?.birthPlace || b?.birthDate || '-';

  let runningRowNo = 0;

  return (
    <div className={pageBreakAfter ? 'print:break-after-page print-page-break' : ''}>
      {/* ================================================================== */}
      {/* HALAMAN PEMBUKA: IDENTITAS SEKOLAH & BIODATA PESERTA DIDIK */}
      {/* ================================================================== */}
      {includeBiodata && (
        <div
          data-paper={resolvedPrint.paperSize}
          data-density={resolvedPrint.density}
          className={`eraport-sheet mb-6 print:mb-0 bg-white text-black font-serif ${marginSpec.screenPadClass} rounded-xl border border-slate-300 print:border-0 print:p-0 print:rounded-none shadow-sm print:shadow-none ${sheetWidthClass} mx-auto space-y-4`}
        >
          <CbtOfficialKopSurat
            config={cfg}
            documentTitle="IDENTITAS SATUAN PENDIDIKAN & KETERANGAN TENTANG DIRI PESERTA DIDIK"
            documentNumber={`NPSN: ${cfg.npsn || '-'}`}
          />

          {/* Bagian 1: Identitas Sekolah */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              A. Identitas Satuan Pendidikan
            </h3>
            <table className="w-full border-collapse border border-black text-[10.5px]">
              <tbody>
                <tr>
                  <td className="border border-black py-1 px-2.5 font-semibold w-44 bg-slate-50/70 print:bg-white">
                    Nama Sekolah
                  </td>
                  <td className="border border-black py-1 px-2.5 font-bold uppercase">
                    {cfg.schoolName}
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold w-28 bg-slate-50/70 print:bg-white">
                    NPSN
                  </td>
                  <td className="border border-black py-1 px-2.5 font-mono font-bold">
                    {cfg.npsn || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2.5 font-semibold bg-slate-50/70 print:bg-white">
                    Alamat Sekolah
                  </td>
                  <td colSpan={3} className="border border-black py-1 px-2.5">
                    {cfg.address} {cfg.phone ? `• Telp. ${cfg.phone}` : ''}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2.5 font-semibold bg-slate-50/70 print:bg-white">
                    Program / Konsentrasi Keahlian
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    {jurusanName}
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold bg-slate-50/70 print:bg-white">
                    Akreditasi
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    {cfg.akreditasi || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2.5 font-semibold bg-slate-50/70 print:bg-white">
                    Website / Email Resmi
                  </td>
                  <td colSpan={3} className="border border-black py-1 px-2.5">
                    {cfg.website || '-'} • {cfg.email || '-'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Bagian 2: Keterangan Tentang Diri Peserta Didik */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              B. Keterangan Tentang Diri Peserta Didik
            </h3>
            <table className="w-full border-collapse border border-black text-[10.5px]">
              <tbody>
                <tr>
                  <td className="border border-black py-1 px-2 text-center w-8 font-mono">1.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold w-[38%]">
                    Nama Peserta Didik (Lengkap)
                  </td>
                  <td className="border border-black py-1 px-2.5 font-bold uppercase">
                    {b?.fullName || student.studentName}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">2.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Nomor Induk / NISN
                  </td>
                  <td className="border border-black py-1 px-2.5 font-mono font-bold">
                    {nisNisnDisplay}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">3.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Tempat, Tanggal Lahir
                  </td>
                  <td className="border border-black py-1 px-2.5">{ttlDisplay}</td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">4.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">Jenis Kelamin</td>
                  <td className="border border-black py-1 px-2.5">{b?.gender || '-'}</td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">5.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">Agama</td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.religion || student.studentReligion || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">6.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Status dalam Keluarga
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.familyStatus || 'Anak Kandung'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">7.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">Anak ke-</td>
                  <td className="border border-black py-1 px-2.5">{b?.childOrder || '-'}</td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">8.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Alamat Peserta Didik
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.studentAddress || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">9.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Nomor Telepon Rumah / HP
                  </td>
                  <td className="border border-black py-1 px-2.5 font-mono">
                    {b?.studentPhone || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">10.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Sekolah Asal (SMP / MTs)
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.previousSchool || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono align-top">
                    11.
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold align-top">
                    Diterima di Sekolah Ini
                  </td>
                  <td className="border border-black py-1 px-2.5 space-y-0.5">
                    <div>
                      a. Di Kelas :{' '}
                      <span className="font-bold">
                        {b?.acceptedInClass || student.studentClass}
                      </span>
                    </div>
                    <div>
                      b. Pada Tanggal :{' '}
                      <span className="font-semibold">{b?.acceptedDate || '-'}</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono align-top">
                    12.
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold align-top">
                    Nama Orang Tua
                  </td>
                  <td className="border border-black py-1 px-2.5 space-y-0.5">
                    <div>
                      a. Ayah : <span className="font-semibold">{b?.fatherName || '-'}</span>
                    </div>
                    <div>
                      b. Ibu : <span className="font-semibold">{b?.motherName || '-'}</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">13.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Alamat Orang Tua &amp; Nomor Telepon
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.parentsAddress || '-'}{' '}
                    {b?.parentsPhone ? `• Telp/HP: ${b.parentsPhone}` : ''}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono align-top">
                    14.
                  </td>
                  <td className="border border-black py-1 px-2.5 font-semibold align-top">
                    Pekerjaan Orang Tua
                  </td>
                  <td className="border border-black py-1 px-2.5 space-y-0.5">
                    <div>a. Ayah : {b?.fatherOccupation || '-'}</div>
                    <div>b. Ibu : {b?.motherOccupation || '-'}</div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">15.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Nama Wali Peserta Didik
                  </td>
                  <td className="border border-black py-1 px-2.5">{b?.guardianName || '-'}</td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">16.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Alamat Wali Peserta Didik &amp; Telepon
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.guardianAddress
                      ? `${b.guardianAddress}${b.guardianPhone ? ` • Telp/HP: ${b.guardianPhone}` : ''}`
                      : b?.guardianPhone || '-'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1 px-2 text-center font-mono">17.</td>
                  <td className="border border-black py-1 px-2.5 font-semibold">
                    Pekerjaan Wali Peserta Didik
                  </td>
                  <td className="border border-black py-1 px-2.5">
                    {b?.guardianOccupation || '-'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Pas Foto 3x4 & Pengesahan Kepala Sekolah */}
          <div className="pt-2 print:break-inside-avoid flex items-end justify-between gap-8 text-[11px]">
            <div className="pl-6">
              <div className="w-[90px] h-[120px] border border-black flex items-center justify-center overflow-hidden bg-slate-50 print:bg-white">
                {b?.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={b.photoUrl}
                    alt={`Pas Foto ${b.fullName || student.studentName}`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center text-[10px] text-slate-500 leading-tight px-2">
                    Pas Foto
                    <br />
                    <strong>3 x 4</strong>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col items-center text-center pr-4">
              <div className="inline-flex flex-col items-center text-center min-w-[220px]">
                <div>
                  {city}, {b?.acceptedDate || dateText}
                </div>
                <div className="font-bold whitespace-nowrap">Kepala {cfg.schoolName}</div>
                <div className="relative h-[108px] w-full flex items-center justify-center my-1">
                  {showDigitalStampAndSign && cfg.stampUrl && cfg.stampUrl.trim() !== '' && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none z-10">
                      <CbtDigitalStamp
                        schoolName={cfg.schoolName}
                        yayasanName={cfg.yayasanName}
                        stampUrl={cfg.stampUrl}
                        size={86}
                      />
                    </div>
                  )}
                  {showDigitalStampAndSign && (
                    <div className="z-20 w-full h-full flex items-center justify-center">
                      <HeadmasterSignatureStroke
                        signatureUrl={cfg.signatureUrl}
                        maxWidth="100%"
                        maxHeight={106}
                        fillWidth
                      />
                    </div>
                  )}
                </div>
                <div className="font-bold underline text-xs whitespace-nowrap">{signatories.headmasterName}</div>
                <div className="text-[10px] text-slate-700">
                  {formatTeacherIdentityPrint(signatories.headmasterNip, 'NIP. -')}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* HALAMAN UTAMA: RAPOR INTRAKURIKULER & KOKURIKULER SMK */}
      {/* ================================================================== */}
      <div
        data-paper={resolvedPrint.paperSize}
        data-density={resolvedPrint.density}
        className={`eraport-sheet bg-white text-black font-serif ${marginSpec.screenPadClass} rounded-xl border border-slate-300 print:border-0 print:p-0 print:rounded-none shadow-sm print:shadow-none ${sheetWidthClass} mx-auto space-y-5 ${
          includeBiodata ? 'print:break-before-page print-page-break' : ''
        }`}
      >
        <div className="hidden sm:flex items-center justify-between text-[10px] font-sans text-slate-500 border-b border-dashed border-slate-200 pb-1.5 print:hidden">
          <span className="font-semibold text-slate-700">
            Pratinjau Kertas: <strong>{paperSpec.label}</strong> ({paperSpec.dimensionsText})
          </span>
          <span>
            Margin: <strong>{marginSpec.label}</strong> ({marginSpec.detail}) • Kepadatan: <strong>{densitySpec.shortLabel} ({densitySpec.percentText})</strong>
          </span>
        </div>
        {/* 1. KOP SURAT RESMI SEKOLAH */}
        <CbtOfficialKopSurat
          config={cfg}
          documentTitle="LAPORAN HASIL BELAJAR PESERTA DIDIK (KURIKULUM MERDEKA)"
          documentNumber={`Tahun Pelajaran ${student.academicYear} • Semester ${student.semester}`}
        />

        {/* 2. IDENTITAS PESERTA DIDIK */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-[11px] sm:text-xs border border-slate-800 p-3.5 rounded bg-slate-50/50 print:bg-white">
          <div className="space-y-1">
            <div className="flex">
              <span className="w-36 font-semibold text-slate-700 shrink-0">Nama Peserta Didik</span>
              <span className="mr-2">:</span>
              <span className="font-bold uppercase text-black">{student.studentName}</span>
            </div>
            <div className="flex">
              <span className="w-36 font-semibold text-slate-700 shrink-0">NIS / NISN</span>
              <span className="mr-2">:</span>
              <span className="font-mono font-bold text-black">{nisNisnDisplay}</span>
            </div>
            <div className="flex">
              <span className="w-36 font-semibold text-slate-700 shrink-0">Nama Sekolah</span>
              <span className="mr-2">:</span>
              <span className="font-semibold text-black">{cfg.schoolName}</span>
            </div>
            <div className="flex">
              <span className="w-36 font-semibold text-slate-700 shrink-0">Program Keahlian</span>
              <span className="mr-2">:</span>
              <span className="text-black">{jurusanName}</span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex">
              <span className="w-32 font-semibold text-slate-700 shrink-0">Kelas / Rombel</span>
              <span className="mr-2">:</span>
              <span className="font-bold text-black">{student.studentClass}</span>
            </div>
            <div className="flex">
              <span className="w-32 font-semibold text-slate-700 shrink-0">Fase / Tingkat</span>
              <span className="mr-2">:</span>
              <span className="font-bold text-black">
                Fase {student.phase} (Kelas {level})
              </span>
            </div>
            <div className="flex">
              <span className="w-32 font-semibold text-slate-700 shrink-0">Semester</span>
              <span className="mr-2">:</span>
              <span className="font-bold text-black">{student.semester}</span>
            </div>
            <div className="flex">
              <span className="w-32 font-semibold text-slate-700 shrink-0">Tahun Pelajaran</span>
              <span className="mr-2">:</span>
              <span className="font-bold text-black">{student.academicYear}</span>
            </div>
          </div>
        </div>

        {/* 3. TABEL NILAI & CAPAIAN KOMPETENSI AKADEMIK */}
        <div className="space-y-2">
          <h3 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
            Nilai &amp; Capaian Kompetensi
          </h3>
          <table className="w-full border-collapse border border-black text-[11px]">
            <thead>
              <tr className="bg-slate-100 print:bg-slate-100 text-black font-bold text-center">
                <th className="border border-black py-2 px-2 w-9">No</th>
                <th className="border border-black py-2 px-2.5 text-left w-[27%]">Mata Pelajaran</th>
                {isHybridMode && (
                  <th className="border border-black py-2 px-1.5 w-12">KKM</th>
                )}
                <th className="border border-black py-2 px-1.5 w-16">Nilai Akhir</th>
                {isHybridMode && (
                  <th className="border border-black py-2 px-1.5 w-14">Predikat</th>
                )}
                <th className="border border-black py-2 px-2.5 text-left">Capaian Kompetensi</th>
              </tr>
            </thead>
            <tbody>
              {student.subjects.length === 0 ? (
                <tr>
                  <td
                    colSpan={isHybridMode ? 6 : 4}
                    className="border border-black py-4 text-center italic text-slate-600"
                  >
                    Belum ada mata pelajaran terdaftar untuk kelas {student.studentClass}.
                  </td>
                </tr>
              ) : (
                groupedSubjects.map(([category, items]) => (
                  <React.Fragment key={category}>
                    <tr className="bg-slate-50 font-bold text-black">
                      <td
                        colSpan={isHybridMode ? 6 : 4}
                        className="border border-black py-1.5 px-2.5 text-[11px] uppercase tracking-wide"
                      >
                        {category}
                      </td>
                    </tr>
                    {items.map((subj) => {
                      runningRowNo += 1;
                      return (
                        <tr key={subj.subjectId} className="align-top">
                          <td className="border border-black py-1.5 px-2 text-center font-mono">
                            {runningRowNo}
                          </td>
                          <td className="border border-black py-1.5 px-2.5">
                            <div className="font-bold text-black">{subj.name}</div>
                            <div className="text-[9.5px] text-slate-600">{subj.teacherName}</div>
                          </td>
                          {isHybridMode && (
                            <td className="border border-black py-1.5 px-1.5 text-center font-mono">
                              {subj.kkm}
                            </td>
                          )}
                          <td className="border border-black py-1.5 px-1.5 text-center font-bold font-mono text-xs">
                            {subj.isEvaluated ? subj.finalScore : '-'}
                          </td>
                          {isHybridMode && (
                            <td className="border border-black py-1.5 px-1.5 text-center font-bold">
                              {subj.isEvaluated ? subj.predicate : '-'}
                            </td>
                          )}
                          <td className="border border-black py-1.5 px-2.5 text-[10.5px] leading-snug text-slate-800">
                            {subj.description}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))
              )}

              {/* Baris Nilai Rata-Rata Keseluruhan & Jumlah Nilai */}
              {resolvedPrint.showAverage && (
                <tr className="bg-slate-100 font-bold text-black">
                  <td
                    colSpan={isHybridMode ? 3 : 2}
                    className="border border-black py-2 px-3 text-right"
                  >
                    Nilai Rata-Rata Keseluruhan
                  </td>
                  <td className="border border-black py-2 px-1.5 text-center font-mono text-xs">
                    {student.totalEvaluated > 0 ? student.averageScore.toFixed(1) : '-'}
                  </td>
                  <td
                    colSpan={isHybridMode ? 2 : 1}
                    className="border border-black py-2 px-2.5 text-[11px]"
                  >
                    {isHybridMode && canShowRank ? (
                      <span>
                        Peringkat Kelas: <strong className="underline">{rankDisplayText}</strong> •{' '}
                      </span>
                    ) : null}
                    {student.totalEvaluated > 0 ? (
                      <span>
                        Jumlah Nilai: <strong className="font-mono">{student.totalScore}</strong> •{' '}
                      </span>
                    ) : null}
                    Ketuntasan: {student.passedCount} / {student.totalEvaluated} Mapel Dinilai
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {!isHybridMode && canShowRank && (
            <div className="border border-black bg-slate-50 px-3 py-1.5 flex items-center justify-between text-[11px] font-bold text-black">
              <span>Peringkat Kelas</span>
              <span className="underline">{rankDisplayText}</span>
            </div>
          )}
        </div>

        {/* 3B. KOKURIKULER TERINTEGRASI (KURIKULUM 2025/2026 - 8 DIMENSI PROFIL LULUSAN) */}
        {kokurikulerRows.length > 0 && (
          <div className="space-y-1.5 print:break-inside-avoid">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Kokurikuler (Penguatan 8 Dimensi Profil Lulusan)
            </h3>
            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-center">
                  <th className="border border-black py-1.5 px-2 w-8">No</th>
                  <th className="border border-black py-1.5 px-2.5 text-left w-[27%]">
                    Kegiatan &amp; Tema Kokurikuler
                  </th>
                  <th className="border border-black py-1.5 px-2 text-left w-[22%]">
                    Dimensi Profil Lulusan
                  </th>
                  <th className="border border-black py-1.5 px-2 w-24">Capaian</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">
                    Deskripsi Capaian Kokurikuler
                  </th>
                </tr>
              </thead>
              <tbody>
                {kokurikulerRows.map((item, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="border border-black py-1.5 px-2 text-center font-mono">
                      {idx + 1}
                    </td>
                    <td className="border border-black py-1.5 px-2.5">
                      {item.activityType && (
                        <div className="text-[9.5px] font-semibold uppercase text-slate-600">
                          {item.activityType}
                        </div>
                      )}
                      {item.theme && (
                        <div className="text-[10px] font-bold text-slate-700 mt-0.5">
                          Tema: {item.theme}
                        </div>
                      )}
                      <div className="font-bold text-black mt-0.5">{item.title || '-'}</div>
                    </td>
                    <td className="border border-black py-1.5 px-2 font-semibold text-[10.5px]">
                      {item.dimension || '-'}
                    </td>
                    <td className="border border-black py-1.5 px-2 text-center font-bold">
                      {formatKokurikulerLevelLabel(item.predicate)}
                    </td>
                    <td className="border border-black py-1.5 px-2.5 text-[10.5px] leading-snug text-slate-800">
                      {item.description || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-2.5 py-1.5 border border-slate-400 text-[9.5px] text-slate-700 bg-slate-50/70 print:bg-white">
              <strong>Keterangan Capaian Kokurikuler:</strong>{' '}
              <strong>Berkembang</strong> = Dalam proses menuju standar kompetensi •{' '}
              <strong>Cakap</strong> = Memenuhi standar kompetensi lulusan •{' '}
              <strong>Mahir</strong> = Melampaui standar kompetensi lulusan
            </div>
          </div>
        )}

        {/* 4. PRAKTIK KERJA INDUSTRI / LAPANGAN (MUNCUL OTOMATIS JIKA SISWA SUDAH MELAKSANAKAN) */}
        {showPklSection && (
          <div className="space-y-1.5 print:break-inside-avoid">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Praktik Kerja Lapangan / Industri (Prakerin)
            </h3>
            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-center">
                  <th className="border border-black py-1.5 px-2 w-8">No</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Mitra DU/DI / Instansi</th>
                  <th className="border border-black py-1.5 px-2 text-left w-[15%]">Lokasi</th>
                  <th className="border border-black py-1.5 px-2 w-20">Lamanya</th>
                  <th className="border border-black py-1.5 px-1.5 w-14">Nilai</th>
                  <th className="border border-black py-1.5 px-2 w-24">Predikat</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {pklRows.map((pkl, i) => {
                  const { finalScore, predicate } = computePklFinalScore(pkl);
                  return (
                    <tr key={i} className="align-top">
                      <td className="border border-black py-1.5 px-2 text-center font-mono">{i + 1}</td>
                      <td className="border border-black py-1.5 px-2.5">
                        <div className="font-bold text-black">{pkl.partnerName}</div>
                        {(pkl.division || pkl.supervisorName) && (
                          <div className="text-[9.5px] text-slate-700 mt-0.5">
                            {pkl.division ? `Bidang: ${pkl.division}` : ''}
                            {pkl.division && pkl.supervisorName ? ' • ' : ''}
                            {pkl.supervisorName ? `Pembimbing: ${pkl.supervisorName}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="border border-black py-1.5 px-2">{pkl.location || '-'}</td>
                      <td className="border border-black py-1.5 px-2 text-center font-semibold">
                        {pkl.durationMonths || '-'}
                      </td>
                      <td className="border border-black py-1.5 px-1.5 text-center font-bold font-mono">
                        {finalScore !== null ? finalScore : '-'}
                      </td>
                      <td className="border border-black py-1.5 px-2 text-center font-bold">
                        {predicate || '-'}
                      </td>
                      <td className="border border-black py-1.5 px-2.5 text-[10.5px]">
                        {pkl.notes || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 5. EKSTRAKURIKULER & KETIDAKHADIRAN (2 KOLOM SEJAJAR) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 print:grid-cols-12 print:break-inside-avoid">
          {/* Kegiatan Ekstrakurikuler */}
          <div className="md:col-span-7 print:col-span-7 space-y-1.5">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Kegiatan Ekstrakurikuler
            </h3>
            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-center">
                  <th className="border border-black py-1.5 px-2 w-8">No</th>
                  <th className="border border-black py-1.5 px-2 text-left">Kegiatan</th>
                  <th className="border border-black py-1.5 px-2 w-24">Predikat</th>
                  <th className="border border-black py-1.5 px-2 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {student.extracurriculars.length === 0 ? (
                  <tr>
                    <td className="border border-black py-2 px-2 text-center">1</td>
                    <td className="border border-black py-2 px-2 text-slate-500 italic">-</td>
                    <td className="border border-black py-2 px-2 text-center">-</td>
                    <td className="border border-black py-2 px-2 text-slate-500 italic">-</td>
                  </tr>
                ) : (
                  student.extracurriculars.map((eks, i) => (
                    <tr key={i}>
                      <td className="border border-black py-1.5 px-2 text-center">{i + 1}</td>
                      <td className="border border-black py-1.5 px-2 font-bold">{eks.name}</td>
                      <td className="border border-black py-1.5 px-2 text-center font-semibold">
                        {eks.predicate}
                      </td>
                      <td className="border border-black py-1.5 px-2 text-[10.5px]">
                        {eks.notes || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Ketidakhadiran */}
          <div className="md:col-span-5 print:col-span-5 space-y-1.5">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Ketidakhadiran
            </h3>
            <table className="w-full border-collapse border border-black text-[11px]">
              <tbody>
                <tr>
                  <td className="border border-black py-1.5 px-2.5 font-semibold w-2/3">Sakit</td>
                  <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                    {student.sickDays} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1.5 px-2.5 font-semibold">Izin</td>
                  <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                    {student.permitDays} hari
                  </td>
                </tr>
                <tr>
                  <td className="border border-black py-1.5 px-2.5 font-semibold">
                    Tanpa Keterangan
                  </td>
                  <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                    {student.absentDays} hari
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* 6. PRESTASI PESERTA DIDIK (JIKA ADA) */}
        {student.achievements && student.achievements.length > 0 && (
          <div className="space-y-1.5 print:break-inside-avoid">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Prestasi Peserta Didik
            </h3>
            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-center">
                  <th className="border border-black py-1.5 px-2 w-8">No</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Jenis / Nama Prestasi</th>
                  <th className="border border-black py-1.5 px-2 w-28">Tingkat</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {student.achievements.map((ach, i) => (
                  <tr key={i}>
                    <td className="border border-black py-1.5 px-2 text-center">{i + 1}</td>
                    <td className="border border-black py-1.5 px-2.5 font-bold">{ach.title}</td>
                    <td className="border border-black py-1.5 px-2 text-center font-semibold">
                      {ach.level || 'Sekolah'}
                    </td>
                    <td className="border border-black py-1.5 px-2.5 text-[10.5px]">
                      {ach.notes || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 7. CATATAN WALI KELAS & KEPUTUSAN AKHIR */}
        <div className="space-y-3 print:break-inside-avoid">
          <div className="space-y-1.5">
            <h3 className="text-xs font-black uppercase tracking-wide text-black">
              Catatan Wali Kelas
            </h3>
            <div className="border border-black p-3 text-[11px] space-y-2">
              {isHybridMode && (
                <div className="flex flex-wrap gap-6 pb-1.5 border-b border-slate-300">
                  <span>
                    Sikap Spiritual: <strong>{student.attitudeSpiritual || 'Baik'}</strong>
                  </span>
                  <span>
                    Sikap Sosial &amp; Kedisiplinan: <strong>{student.attitudeSocial || 'Baik'}</strong>
                  </span>
                </div>
              )}
              <p className="italic leading-relaxed text-slate-900">
                {student.homeroomNotes && student.homeroomNotes.trim() !== ''
                  ? `"${student.homeroomNotes}"`
                  : `"Menunjukkan perkembangan pembelajaran yang baik. Terus tingkatkan kemandirian, kedisiplinan, dan penguatan kompetensi kejuruan pada semester berikutnya."`}
              </p>
            </div>
          </div>

          <div className="border-[1.5px] border-black p-2.5 bg-slate-50 print:bg-white text-[11px] flex items-center justify-between gap-4">
            <span className="font-bold uppercase">Keputusan Akhir Semester:</span>
            <span className="font-black text-xs underline">
              {formatPromotionStatusLabel(student.promotionStatus, student.studentClass)}
            </span>
          </div>
        </div>

        {/* 8. TANDA TANGAN RESMI 3 PIHAK */}
        <div className="pt-4 print:break-inside-avoid text-[11px] text-black font-serif">
          <div className="grid grid-cols-2 gap-8 text-center">
            <div className="flex flex-col items-center justify-between min-h-[120px]">
              <div>
                <div>Mengetahui,</div>
                <div className="font-bold">Orang Tua / Wali Peserta Didik</div>
              </div>
              <div className="pt-14 w-48 border-b border-dotted border-black text-center font-bold">
                &nbsp;
              </div>
            </div>

            <div className="flex flex-col items-center justify-between min-h-[120px]">
              <div>
                <div>
                  {city}, {dateText}
                </div>
                <div className="font-bold">{formatWaliKelasSignatureLabel(student.studentClass)}</div>
              </div>
              <div className="pt-12">
                <div className="font-bold underline text-xs">{signatories.waliKelasName}</div>
                <div className="text-[10px] text-slate-700">
                  {formatTeacherIdentityPrint(signatories.waliKelasNip, 'NIP/NUPTK. -')}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col items-center text-center">
            <div className="inline-flex flex-col items-center text-center min-w-[220px]">
              <div>Mengetahui,</div>
              <div className="font-bold whitespace-nowrap">Kepala {cfg.schoolName}</div>
              <div className={`relative ${resolvedPrint.density === 'ultra' ? 'h-[82px]' : resolvedPrint.density === 'compact' ? 'h-[96px]' : 'h-[112px]'} w-full flex items-center justify-center my-1`}>
                {showDigitalStampAndSign && cfg.stampUrl && cfg.stampUrl.trim() !== '' && (
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none z-10">
                    <CbtDigitalStamp
                      schoolName={cfg.schoolName}
                      yayasanName={cfg.yayasanName}
                      stampUrl={cfg.stampUrl}
                      size={88}
                    />
                  </div>
                )}
                {showDigitalStampAndSign && (
                  <div className="z-20 w-full h-full flex items-center justify-center">
                    <HeadmasterSignatureStroke
                      signatureUrl={cfg.signatureUrl}
                      maxWidth="100%"
                      maxHeight={resolvedPrint.density === 'ultra' ? 80 : resolvedPrint.density === 'compact' ? 94 : 110}
                      fillWidth
                    />
                  </div>
                )}
              </div>
              <div className="font-bold underline text-xs whitespace-nowrap">{signatories.headmasterName}</div>
              <div className="text-[10px] text-slate-700">
                {formatTeacherIdentityPrint(signatories.headmasterNip, 'NIP. -')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
