'use client';

import React from 'react';
import { Calculator, FileText, Maximize2, ShieldCheck, Sparkles } from 'lucide-react';
import {
  EReportPaperSize,
  EReportPrintConfig,
  EReportPrintDensity,
  EReportPrintMargin,
  EREPORT_DENSITY_SPECS,
  EREPORT_MARGIN_SPECS,
  EREPORT_PAPER_SPECS,
} from '@/lib/eraport-types';

interface ERaportPrintControlsBarProps {
  config: EReportPrintConfig;
  onChange: (next: EReportPrintConfig) => void;
  isSaving?: boolean;
  compact?: boolean;
  subjectCount?: number;
  hasPkl?: boolean;
  readOnlyHint?: string;
}

const PAPER_OPTIONS: EReportPaperSize[] = ['A4', 'F4'];
const MARGIN_OPTIONS: EReportPrintMargin[] = ['standard', 'compact', 'binding'];
const DENSITY_OPTIONS: EReportPrintDensity[] = ['normal', 'compact', 'ultra'];

export default function ERaportPrintControlsBar({
  config,
  onChange,
  isSaving = false,
  compact = false,
  subjectCount = 0,
  hasPkl = false,
  readOnlyHint,
}: ERaportPrintControlsBarProps) {
  const patch = (partial: Partial<EReportPrintConfig>) => {
    onChange({ ...config, ...partial });
  };

  const showF4Tip =
    config.paperSize === 'A4' &&
    config.density === 'normal' &&
    (subjectCount >= 11 || (subjectCount >= 9 && hasPkl));

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* 1. Ukuran Kertas: A4 vs F4 */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs">
          <span className="inline-flex items-center gap-1 px-1.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <FileText size={11} />
            Kertas
          </span>
          {PAPER_OPTIONS.map((paper) => {
            const spec = EREPORT_PAPER_SPECS[paper];
            const active = config.paperSize === paper;
            return (
              <button
                key={paper}
                type="button"
                disabled={isSaving}
                onClick={() => patch({ paperSize: paper })}
                title={`${spec.label} (${spec.dimensionsText})`}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-60 ${
                  active
                    ? paper === 'F4'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {spec.shortLabel}
                {!compact && (
                  <span className="ml-1 font-normal opacity-80 hidden sm:inline">
                    ({paper === 'F4' ? '215×330' : '210×297'})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 2. Margin Preset */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs">
          <span className="px-1.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Margin
          </span>
          {MARGIN_OPTIONS.map((m) => {
            const spec = EREPORT_MARGIN_SPECS[m];
            const active = config.marginPreset === m;
            return (
              <button
                key={m}
                type="button"
                disabled={isSaving}
                onClick={() => patch({ marginPreset: m })}
                title={`Margin ${spec.label}: ${spec.detail}`}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {spec.label.split(' ')[0]}
              </button>
            );
          })}
        </div>

        {/* 3. Kepadatan Tata Letak */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs">
          <span className="inline-flex items-center gap-1 px-1.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Maximize2 size={10} />
            Skala
          </span>
          {DENSITY_OPTIONS.map((d) => {
            const spec = EREPORT_DENSITY_SPECS[d];
            const active = config.density === d;
            return (
              <button
                key={d}
                type="button"
                disabled={isSaving}
                onClick={() => patch({ density: d })}
                title={spec.label}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {spec.shortLabel}
              </button>
            );
          })}
        </div>

        {/* 4. Stempel & TTD Digital vs Basah */}
        <button
          type="button"
          disabled={isSaving}
          onClick={() => patch({ showDigitalStampAndSign: !config.showDigitalStampAndSign })}
          title="Pilih apakah TTD Kepala Sekolah & Stempel Digital ditampilkan di cetakan atau dibiarkan polos untuk TTD basah"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
            config.showDigitalStampAndSign
              ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
          }`}
        >
          <ShieldCheck size={12} />
          <span>{config.showDigitalStampAndSign ? 'TTD Digital: ON' : 'TTD Basah (Polos)'}</span>
        </button>

        {/* 5. Tampilkan Nilai Rata-Rata di Rapor */}
        <button
          type="button"
          disabled={isSaving}
          onClick={() => patch({ showAverage: !config.showAverage })}
          title="Tampilkan atau sembunyikan baris Nilai Rata-Rata Keseluruhan dan Jumlah Nilai pada cetakan rapor"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer disabled:opacity-60 ${
            config.showAverage
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Calculator size={12} />
          <span>{config.showAverage ? 'Rata-Rata: ON' : 'Rata-Rata: OFF'}</span>
        </button>
      </div>

      {/* Status & Saran Cerdas */}
      <div className="flex items-center gap-2 ml-auto">
        {isSaving && (
          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 animate-pulse">
            Menyimpan format cetak...
          </span>
        )}
        {showF4Tip && !isSaving && (
          <button
            type="button"
            onClick={() => patch({ paperSize: 'F4', density: 'compact' })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[10px] font-bold transition cursor-pointer"
            title="Rapor memiliki banyak mapel/Prakerin. Klik untuk langsung beralih ke kertas F4 + skala Padat."
          >
            <Sparkles size={11} />
            <span>Saran: Pakai F4 Padat</span>
          </button>
        )}
        {readOnlyHint && (
          <span className="text-[10px] text-slate-500">{readOnlyHint}</span>
        )}
      </div>
    </div>
  );
}
