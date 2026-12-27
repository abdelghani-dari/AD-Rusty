import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';

let activeModalLocks = 0;

export function acquireModalScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};
  activeModalLocks += 1;
  if (activeModalLocks === 1) {
    document.body.dataset.modalOpen = 'true';
    document.documentElement.dataset.modalOpen = 'true';
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeModalLocks = Math.max(0, activeModalLocks - 1);
    if (activeModalLocks === 0) {
      delete document.body.dataset.modalOpen;
      delete document.documentElement.dataset.modalOpen;
    }
  };
}

interface ViewportModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  maxWidthClass?: string;
  snowModalId?: string;
  desktopOnly?: boolean;
  children: React.ReactNode;
}

/**
 * Viewport-centered modal rendered into document.body via React Portal:
 * - Never clipped or offset by ancestor CSS transforms / scrolling containers
 * - Locks all background page & main container scrolling cleanly while open
 * - Registers on global Back stack & closes cleanly on Escape or backdrop tap
 */
export const ViewportModal: React.FC<ViewportModalProps> = ({
  open,
  onClose,
  title,
  maxWidthClass = 'max-w-md',
  snowModalId = 'dialog',
  desktopOnly = false,
  children,
}) => {
  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) return;
    const release = acquireModalScrollLock();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      release();
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className={`${
        desktopOnly ? 'hidden md:flex' : 'flex'
      } fixed inset-0 z-[95] bg-black/62 backdrop-blur-sm items-center justify-center p-4 overflow-hidden animate-backdrop`}
    >
      <div
        data-snow-modal={snowModalId}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full ${maxWidthClass} max-h-[88dvh] flex flex-col rounded-[22px] surface-elevated shadow-2xl overflow-hidden animate-popover-pop`}
      >
        {title !== undefined && (
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 shrink-0 border-b border-[var(--border-hairline)]">
            <div className="font-display text-[15px] font-semibold min-w-0 truncate flex items-center gap-2">
              {title}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        )}
        <div className="p-5 overflow-y-auto overflow-x-hidden no-scrollbar">{children}</div>
      </div>
    </div>,
    document.body
  );
};
