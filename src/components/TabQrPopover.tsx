import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { PremiumQrCode } from './PremiumQrCode';
import { WORKSPACE_TABS } from './HoverSidebar';
import { RustButton } from './RustButton';

interface TabQrPopoverProps {
  open: boolean;
  onClose: () => void;
  activeTab: WorkspaceTabId;
  buildPairingUrl: (tab?: WorkspaceTabId | 'all') => string;
  roomId: string;
}

export const TabQrPopover: React.FC<TabQrPopoverProps> = ({
  open,
  onClose,
  activeTab,
  buildPairingUrl,
  roomId,
}) => {
  const [allInOne, setAllInOne] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const tabMeta = WORKSPACE_TABS.find((t) => t.id === activeTab);
  const targetUrl = allInOne ? buildPairingUrl('all') : buildPairingUrl(activeTab);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end pt-[72px] pr-5 pl-5 bg-black/45 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[300px] rounded-3xl glass-panel p-5 flex flex-col items-center gap-4"
      >
        <div className="w-full flex items-center justify-between">
          <span className="text-xs font-semibold text-white">
            {allInOne ? 'All-in-One' : tabMeta?.label || 'Tool QR'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAllInOne((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-[11px] font-medium text-[#FF8A3D] transition-colors"
            >
              {allInOne ? 'This Tool' : 'All-in-One'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR"
              className="w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <PremiumQrCode value={targetUrl} size={208} />

        <div className="w-full flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] font-mono tabular-nums text-zinc-400 truncate">
            {roomId || '—'}
          </span>
          <RustButton variant="glass" size="sm" onClick={handleCopy}>
            {copied ? <Check className="w-3.5 h-3.5 text-[#FF8A3D]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </RustButton>
        </div>
      </div>
    </div>
  );
};
