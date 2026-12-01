'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';

export interface CenterNotificationStat {
  label: string;
  tone?: 'blue' | 'amber' | 'emerald' | 'rose' | 'slate';
}

export interface CenterNotificationPayload {
  id: number;
  variant: 'success' | 'error';
  title: string;
  description: string;
  stats?: CenterNotificationStat[];
  hint?: string;
  autoCloseMs?: number;
}

interface CbtCenterNotificationProps {
  notification: CenterNotificationPayload | null;
  onClose: () => void;
}

const STAT_TONE_CLASSES: Record<NonNullable<CenterNotificationStat['tone']>, string> = {
  blue: 'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70',
  amber: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  rose: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
  slate: 'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

function CbtCenterNotificationCard({
  notification,
  onClose,
}: {
  notification: CenterNotificationPayload;
  onClose: () => void;
}) {
  const autoCloseMs =
    notification.autoCloseMs ?? (notification.variant === 'success' ? 4800 : 7500);

  const [isHovered, setIsHovered] = useState(false);
  const [remainingMs, setRemainingMs] = useState(autoCloseMs);

  // Smart auto-dismiss ticker that pauses while hovered
  useEffect(() => {
    if (autoCloseMs <= 0 || isHovered || remainingMs <= 0) return;

    const tickMs = 50;
    const timer = setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - tickMs));
    }, tickMs);

    return () => clearInterval(timer);
  }, [autoCloseMs, isHovered, remainingMs]);

  // Trigger parent close cleanly after countdown finishes
  useEffect(() => {
    if (autoCloseMs > 0 && remainingMs <= 0) {
      onClose();
    }
  }, [autoCloseMs, remainingMs, onClose]);

  // Allow dismissing via Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isSuccess = notification.variant === 'success';
  const progressPct = autoCloseMs > 0 ? Math.max(0, Math.min(100, (remainingMs / autoCloseMs) * 100)) : 0;

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/35 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`relative w-full max-w-sm rounded-3xl overflow-hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl shadow-2xl border animate-in zoom-in-95 duration-200 ${
          isSuccess
            ? 'border-emerald-200/80 dark:border-emerald-800/70 shadow-emerald-950/15'
            : 'border-rose-200/80 dark:border-rose-800/70 shadow-rose-950/20'
        }`}
      >
        {/* Subtle top radial accent glow */}
        <div
          className={`pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-52 h-32 rounded-full blur-2xl opacity-30 ${
            isSuccess ? 'bg-emerald-400' : 'bg-rose-500'
          }`}
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup notifikasi"
          className="absolute top-3.5 right-3.5 p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X size={16} />
        </button>

        <div className="relative px-6 pt-6 pb-5 flex flex-col items-center text-center space-y-3.5">
          {/* Animated Icon Badge */}
          <div className="relative flex items-center justify-center">
            <span
              className={`absolute inset-0 rounded-2xl blur-md opacity-40 ${
                isSuccess ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'
              }`}
            />
            <div
              className={`relative w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg ${
                isSuccess
                  ? 'bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/30'
                  : 'bg-gradient-to-br from-rose-500 to-red-600 shadow-rose-500/30'
              }`}
            >
              {isSuccess ? <CheckCircle2 size={28} /> : <AlertTriangle size={28} />}
            </div>
          </div>

          {/* Title & Description */}
          <div className="space-y-1">
            <h4 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              {notification.title}
            </h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {notification.description}
            </p>
          </div>

          {/* Compact Metric Chips */}
          {notification.stats && notification.stats.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
              {notification.stats.map((stat, idx) => (
                <span
                  key={`${stat.label}-${idx}`}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                    STAT_TONE_CLASSES[stat.tone || 'slate']
                  }`}
                >
                  {stat.label}
                </span>
              ))}
            </div>
          )}

          {/* Optional Actionable Hint */}
          {notification.hint && (
            <div
              className={`w-full px-3 py-2 rounded-xl text-[11px] font-semibold border ${
                isSuccess
                  ? 'bg-emerald-50/70 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50'
                  : 'bg-rose-50/80 text-rose-700 border-rose-200/70 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/50'
              }`}
            >
              {notification.hint}
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className={`w-full py-2.5 rounded-xl text-xs font-extrabold text-white transition-all active:scale-[0.98] cursor-pointer shadow-sm ${
              isSuccess
                ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                : 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/20'
            }`}
          >
            {isSuccess ? 'Oke, Selesai' : 'Mengerti'}
          </button>
        </div>

        {/* Auto-dismiss Countdown Progress Bar */}
        {autoCloseMs > 0 && (
          <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-75 ease-linear ${
                isSuccess
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-500'
                  : 'bg-gradient-to-r from-rose-400 to-red-500'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function CbtCenterNotification({
  notification,
  onClose,
}: CbtCenterNotificationProps) {
  if (!notification) return null;
  return (
    <CbtCenterNotificationCard
      key={notification.id}
      notification={notification}
      onClose={onClose}
    />
  );
}
