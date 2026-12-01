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
  formatPromotionStatusLabel,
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
  pageBreakAfter?: boolean;
}

export default function ERaportDocumentView({
  student,
  signatories,
  settings,
  kopSuratConfig,
  jurusanName = 'Program Keahlian Terpadu',
  showRanking = true,
  pageBreakAfter = false,
}: ERaportDocumentViewProps) {
  const cfg: KopSuratConfig = {
    ...DEFAULT_KOP_SURAT_CONFIG,
    ...kopSuratConfig,
  };

  const level = inferLevelFromClass(student.studentClass);
  const city = settings.reportCity || cfg.city || 'Kota Bekasi';
  const dateText =
    settings.reportDate ||
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  // Kelompokkan mata pelajaran per kategori
  const groupedSubjects = React.useMemo(() => {
    const groups = new Map<string, typeof student.subjects>();
    student.subjects.forEach((s) => {
      const cat = s.category || 'Mata Pelajaran Umum & Kejuruan';
      const arr = groups.get(cat) || [];
      arr.push(s);
      groups.set(cat, arr);
    });
    return Array.from(groups.entries());
  }, [student.subjects]);

  let runningRowNo = 0;

  return (
    <div
      className={`bg-white text-black font-serif p-6 sm:p-8 rounded-xl border border-slate-300 print:border-0 print:p-0 print:rounded-none shadow-sm print:shadow-none max-w-[920px] mx-auto space-y-5 ${
        pageBreakAfter ? 'print:break-after-page print-page-break' : ''
      }`}
    >
      {/* 1. KOP SURAT RESMI SEKOLAH */}
      <CbtOfficialKopSurat
        config={cfg}
        documentTitle="LAPORAN HASIL BELAJAR PESERTA DIDIK (E-RAPORT)"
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
            <span className="w-36 font-semibold text-slate-700 shrink-0">NISN / No. Induk</span>
            <span className="mr-2">:</span>
            <span className="font-mono font-bold text-black">{student.studentNis || '-'}</span>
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

      {/* 3. A. CAPAIAN HASIL BELAJAR AKADEMIK */}
      <div className="space-y-2">
        <h3 className="text-xs sm:text-sm font-black uppercase tracking-wide text-black">
          A. Nilai &amp; Capaian Kompetensi Akademik
        </h3>
        <table className="w-full border-collapse border border-black text-[11px]">
          <thead>
            <tr className="bg-slate-100 print:bg-slate-100 text-black font-bold text-center">
              <th className="border border-black py-2 px-2 w-9">No</th>
              <th className="border border-black py-2 px-2.5 text-left w-[24%]">Mata Pelajaran</th>
              <th className="border border-black py-2 px-1.5 w-12">KKM</th>
              <th className="border border-black py-2 px-1.5 w-16">Nilai Akhir</th>
              <th className="border border-black py-2 px-1.5 w-14">Predikat</th>
              <th className="border border-black py-2 px-2.5 text-left">Capaian Kompetensi</th>
            </tr>
          </thead>
          <tbody>
            {student.subjects.length === 0 ? (
              <tr>
                <td colSpan={6} className="border border-black py-4 text-center italic text-slate-600">
                  Belum ada mata pelajaran terdaftar untuk kelas {student.studentClass}.
                </td>
              </tr>
            ) : (
              groupedSubjects.map(([category, items]) => (
                <React.Fragment key={category}>
                  <tr className="bg-slate-50 font-bold text-black">
                    <td colSpan={6} className="border border-black py-1.5 px-2.5 text-[11px] uppercase tracking-wide">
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
                        <td className="border border-black py-1.5 px-1.5 text-center font-mono">
                          {subj.kkm}
                        </td>
                        <td className="border border-black py-1.5 px-1.5 text-center font-bold font-mono text-xs">
                          {subj.isEvaluated ? subj.finalScore : '-'}
                        </td>
                        <td className="border border-black py-1.5 px-1.5 text-center font-bold">
                          {subj.isEvaluated ? subj.predicate : '-'}
                        </td>
                        <td className="border border-black py-1.5 px-2.5 text-[10.5px] leading-snug text-slate-800">
                          {subj.description}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))
            )}
            {/* Ringkasan Rata-Rata & Peringkat */}
            <tr className="bg-slate-100 font-bold text-black">
              <td colSpan={3} className="border border-black py-2 px-3 text-right">
                Nilai Rata-Rata Keseluruhan
              </td>
              <td className="border border-black py-2 px-1.5 text-center font-mono text-xs">
                {student.totalEvaluated > 0 ? student.averageScore : '-'}
              </td>
              <td colSpan={2} className="border border-black py-2 px-2.5 text-[11px]">
                {showRanking && student.rank > 0 ? (
                  <span>
                    Peringkat Kelas: <strong className="underline">Ke-{student.rank}</strong> •{' '}
                  </span>
                ) : null}
                Ketuntasan: {student.passedCount} / {student.totalEvaluated} Mapel Dinilai
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 4. B. EKSTRAKURIKULER & C. KETIDAKHADIRAN (2 KOLOM SEJAJAR) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 print:grid-cols-12">
        {/* B. Ekstrakurikuler */}
        <div className="md:col-span-7 print:col-span-7 space-y-1.5">
          <h3 className="text-xs font-black uppercase tracking-wide text-black">
            B. Kegiatan Ekstrakurikuler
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

        {/* C. Ketidakhadiran */}
        <div className="md:col-span-5 print:col-span-5 space-y-1.5">
          <h3 className="text-xs font-black uppercase tracking-wide text-black">
            C. Ketidakhadiran
          </h3>
          <table className="w-full border-collapse border border-black text-[11px]">
            <tbody>
              <tr>
                <td className="border border-black py-1.5 px-2.5 font-semibold w-2/3">Sakit (S)</td>
                <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                  {student.sickDays} hari
                </td>
              </tr>
              <tr>
                <td className="border border-black py-1.5 px-2.5 font-semibold">Izin (I)</td>
                <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                  {student.permitDays} hari
                </td>
              </tr>
              <tr>
                <td className="border border-black py-1.5 px-2.5 font-semibold">
                  Tanpa Keterangan (Alpha)
                </td>
                <td className="border border-black py-1.5 px-2.5 text-center font-mono font-bold">
                  {student.absentDays} hari
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. D. SIKAP, CATATAN WALI KELAS & KEPUTUSAN */}
      <div className="space-y-3 print:break-inside-avoid">
        <div className="space-y-1.5">
          <h3 className="text-xs font-black uppercase tracking-wide text-black">
            D. Perkembangan Sikap &amp; Catatan Wali Kelas
          </h3>
          <div className="border border-black p-3 text-[11px] space-y-2">
            <div className="flex flex-wrap gap-6 pb-1.5 border-b border-slate-300">
              <span>
                Sikap Spiritual: <strong>{student.attitudeSpiritual || 'Baik'}</strong>
              </span>
              <span>
                Sikap Sosial &amp; Kedisiplinan: <strong>{student.attitudeSocial || 'Baik'}</strong>
              </span>
            </div>
            <p className="italic leading-relaxed text-slate-900">
              {student.homeroomNotes && student.homeroomNotes.trim() !== ''
                ? `"${student.homeroomNotes}"`
                : `"Terus tingkatkan prestasi akademik, kedisiplinan, dan akhlak mulia dalam kegiatan pembelajaran."`}
            </p>
            {student.pklNotes && student.pklNotes.trim() !== '' && (
              <div className="pt-1.5 border-t border-slate-300 text-[10.5px]">
                <strong>Catatan PKL / Dunia Kerja:</strong> {student.pklNotes}
              </div>
            )}
          </div>
        </div>

        <div className="border-[1.5px] border-black p-2.5 bg-slate-50 print:bg-white text-[11px] flex items-center justify-between gap-4">
          <span className="font-bold uppercase">Keputusan Akhir Semester:</span>
          <span className="font-black text-xs underline">
            {formatPromotionStatusLabel(student.promotionStatus, student.studentClass)}
          </span>
        </div>
      </div>

      {/* 6. TANDA TANGAN RESMI 3 PIHAK (ORANG TUA, WALI KELAS, KEPALA SEKOLAH) */}
      <div className="pt-4 print:break-inside-avoid text-[11px] text-black font-serif">
        <div className="grid grid-cols-2 gap-8 text-center">
          {/* Kolom Kiri: Orang Tua / Wali */}
          <div className="flex flex-col items-center justify-between min-h-[120px]">
            <div>
              <div>Mengetahui,</div>
              <div className="font-bold">Orang Tua / Wali Peserta Didik</div>
            </div>
            <div className="pt-14 w-48 border-b border-dotted border-black text-center font-bold">
              &nbsp;
            </div>
          </div>

          {/* Kolom Kanan: Wali Kelas */}
          <div className="flex flex-col items-center justify-between min-h-[120px]">
            <div>
              <div>
                {city}, {dateText}
              </div>
              <div className="font-bold">Wali Kelas {student.studentClass}</div>
            </div>
            <div className="pt-12">
              <div className="font-bold underline text-xs">{signatories.waliKelasName}</div>
              <div className="text-[10px] text-slate-700">
                {formatTeacherIdentityPrint(signatories.waliKelasNip, 'NIP/NUPTK. -')}
              </div>
            </div>
          </div>
        </div>

        {/* Tengah Bawah: Kepala Sekolah */}
        <div className="mt-4 flex flex-col items-center text-center">
          <div>Mengetahui,</div>
          <div className="font-bold">Kepala {cfg.schoolName}</div>
          <div className="relative h-20 w-56 flex items-center justify-center my-0.5">
            {cfg.stampUrl && cfg.stampUrl.trim() !== '' && (
              <div className="absolute left-0 top-0 pointer-events-none z-10">
                <CbtDigitalStamp
                  schoolName={cfg.schoolName}
                  yayasanName={cfg.yayasanName}
                  stampUrl={cfg.stampUrl}
                  size={74}
                />
              </div>
            )}
            <div className="z-20 w-full h-full flex items-center justify-center">
              <HeadmasterSignatureStroke
                signatureUrl={cfg.signatureUrl}
                maxWidth={200}
                maxHeight={76}
              />
            </div>
          </div>
          <div className="font-bold underline text-xs">{signatories.headmasterName}</div>
          <div className="text-[10px] text-slate-700">
            {formatTeacherIdentityPrint(signatories.headmasterNip, 'NIP. -')}
          </div>
        </div>
      </div>
    </div>
  );
}
