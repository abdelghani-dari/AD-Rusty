import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ActionSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const ActionSheet: React.FC<ActionSheetProps> = ({ open, onClose, title, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 animate-backdrop p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#131317] shadow-[0_-16px_60px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] animate-sheet-up overflow-hidden"
      >
        {/* Drag affordance on mobile */}
        <div className="sm:hidden pt-3 flex justify-center">
          <span className="w-9 h-1 rounded-full bg-white/15" />
        </div>

        <div className="px-5 pt-4 pb-3 flex items-center justify-between border-b border-white/[0.06]">
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.07] flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[72vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
