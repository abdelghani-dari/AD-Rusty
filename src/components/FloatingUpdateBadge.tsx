import React from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import type { AppUpdaterApi } from '../lib/appVersion';

interface FloatingUpdateBadgeProps {
  updater: AppUpdaterApi;
  /** Offset cleanly above mobile bottom bar or desktop corner */
  positionClass?: string;
}

/**
 * Quiet floating in-app update button shown when a newer GitHub release is available.
 * Supports one-tap direct in-place APK/EXE installation with circular live progress ring.
 */
export const FloatingUpdateBadge: React.FC<FloatingUpdateBadgeProps> = ({
  updater,
  positionClass = 'fixed bottom-5 right-5 z-40',
}) => {
  const isBusy =
    updater.phase === 'downloading' ||
    updater.phase === 'installing' ||
    updater.phase === 'applied';
  if (!updater.info?.updateAvailable && !isBusy) return null;
  if (updater.bannerDismissed && !isBusy) return null;

  const isIndeterminate =
    updater.phase === 'installing' ||
    updater.phase === 'applied' ||
    (updater.phase === 'downloading' && updater.percent <= 2);

  return (
    <div
      data-snow-frost="btn"
      className={`${positionClass} flex items-center gap-1 rounded-full surface-elevated p-1 shadow-xl animate-backdrop select-none overflow-hidden`}
    >
      <button
        type="button"
        disabled={isBusy}
        onClick={() => void updater.installUpdateNow()}
        aria-label={isBusy ? `Updating ${updater.percent}%` : `Update to v${updater.info?.latestVersion ?? ''}`}
        className={`btn-primary-rust h-8 rounded-full text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all disabled:opacity-95 whitespace-nowrap active:scale-[0.97] ${
          isBusy ? (updater.percent > 0 && !isIndeterminate ? 'px-2.5' : 'w-8 px-0') : 'px-3'
        }`}
      >
        {isBusy ? (
          <>
            <svg
              viewBox="0 0 24 24"
              className={`w-4 h-4 shrink-0 ${isIndeterminate ? 'animate-spin' : '-rotate-90'}`}
            >
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="rgba(255,255,255,0.26)"
                strokeWidth="2.8"
              />
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeDasharray={56.55}
                strokeDashoffset={
                  isIndeterminate
                    ? 38
                    : 56.55 * (1 - Math.max(6, Math.min(100, updater.percent)) / 100)
                }
                style={{ transition: 'stroke-dashoffset 160ms ease-out' }}
              />
            </svg>
            {updater.percent > 0 && !isIndeterminate && (
              <span className="font-mono text-[11px] tabular-nums">{updater.percent}%</span>
            )}
          </>
        ) : (
          <>
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Update</span>
          </>
        )}
      </button>

      {!isBusy && (
        <button
          type="button"
          onClick={updater.dismissBanner}
          aria-label="Dismiss update notice"
          className="w-7 h-7 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
