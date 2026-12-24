import React from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import type { AppUpdaterApi } from '../lib/appVersion';

interface FloatingUpdateBadgeProps {
  updater: AppUpdaterApi;
  /** Offset cleanly above mobile bottom bar or desktop corner */
  positionClass?: string;
}

/**
 * Quiet floating in-app update button shown only when a newer GitHub release is available.
 * Supports one-tap direct in-place APK/EXE installation with live download percentage.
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

  return (
    <div
      className={`${positionClass} flex items-center gap-1 rounded-full surface-elevated border border-[var(--border-hairline)] p-1 pl-1.5 shadow-xl animate-backdrop select-none`}
    >
      <button
        type="button"
        disabled={isBusy}
        onClick={() => void updater.installUpdateNow()}
        className="h-8 px-3 rounded-full bg-[#EA580C] hover:bg-[#FF7A33] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-90 whitespace-nowrap"
      >
        {isBusy ? (
          <>
            <svg viewBox="0 0 24 24" className="w-4 h-4 -rotate-90 shrink-0">
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="3"
              />
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={56.55}
                strokeDashoffset={56.55 * (1 - Math.max(6, updater.percent) / 100)}
              />
            </svg>
            <span className="font-mono tabular-nums">
              {updater.phase === 'applied'
                ? 'Applying...'
                : updater.phase === 'installing'
                ? 'Installing...'
                : `${updater.percent}%`}
            </span>
          </>
        ) : (
          <>
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Update v{updater.info?.latestVersion}</span>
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
