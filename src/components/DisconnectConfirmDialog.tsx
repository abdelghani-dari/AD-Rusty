import React from 'react';
import { Unlink2 } from 'lucide-react';
import { ActionSheet } from './ActionSheet';
import { ViewportModal } from './ViewportModal';

interface DisconnectConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isMobile?: boolean;
  peerName?: string;
}

/**
 * Clean confirmation dialog/sheet for disconnecting without any PIN or fingerprint friction.
 * Uses a subtle low-shine red tint for the Disconnect button rather than harsh solid red.
 */
export const DisconnectConfirmDialog: React.FC<DisconnectConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  isMobile = false,
  peerName,
}) => {
  const body = (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-red-500/10 text-red-400 flex items-center justify-center shrink-0">
          <Unlink2 className="w-[18px] h-[18px]" />
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold text-[var(--text-primary)] leading-snug">
            {peerName ? `Disconnect ${peerName}?` : 'Disconnect device?'}
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
            You&apos;ll stay on this page and can reconnect anytime via QR code.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="h-11 rounded-[13px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[13.5px] font-medium text-[var(--text-primary)] transition-colors active:scale-[0.985] cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onConfirm();
          }}
          className="h-11 rounded-[13px] bg-red-500/12 hover:bg-red-500/20 border border-red-500/18 text-[13.5px] font-semibold text-red-400 transition-colors active:scale-[0.985] cursor-pointer"
        >
          Disconnect
        </button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <ActionSheet open={open} onClose={onClose} title="Disconnect">
        {body}
      </ActionSheet>
    );
  }

  return (
    <ViewportModal open={open} onClose={onClose} maxWidthClass="max-w-sm">
      <div className="p-5">{body}</div>
    </ViewportModal>
  );
};
