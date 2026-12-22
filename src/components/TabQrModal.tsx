import React, { useState } from 'react';
import { Check, Copy, Smartphone, X } from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { PremiumQrCode } from './PremiumQrCode';
import { WORKSPACE_TABS } from './HoverSidebar';

interface TabQrModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: WorkspaceTabId;
  buildPairingUrl: (tab?: WorkspaceTabId | 'all') => string;
  roomId: string;
  onOpenMobilePreview: (tab: WorkspaceTabId) => void;
}

export const TabQrModal: React.FC<TabQrModalProps> = ({
  open,
  onClose,
  activeTab,
  buildPairingUrl,
  roomId,
  onOpenMobilePreview,
}) => {
  const [scope, setScope] = useState<'tab' | 'all'>('tab');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const tabMeta = WORKSPACE_TABS.find((t) => t.id === activeTab);
  const targetUrl = scope === 'all' ? buildPairingUrl('all') : buildPairingUrl(activeTab);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-secure context
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Pair Phone QR Code"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#121215] border border-white/[0.08] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-white">
              {scope === 'all' ? 'All-in-One Pairing QR' : `${tabMeta?.label || 'Tool'} QR`}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 font-mono tabular-nums">
              Room {roomId || '—'} · Direct local relay
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#09090B] border border-white/[0.06] mb-6">
          <button
            type="button"
            onClick={() => setScope('tab')}
            className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'tab'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {tabMeta?.label || 'Current Tab'}
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            All-in-One Hub
          </button>
        </div>

        <div className="flex justify-center">
          <PremiumQrCode
            value={targetUrl}
            size={232}
            subtitle="Scan with your phone camera to open directly"
          />
        </div>

        <div className="mt-6 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 h-10 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 text-[#FF7A33]" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Link Copied' : 'Copy Pair Link'}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenMobilePreview(activeTab);
            }}
            className="flex-1 h-10 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-all whitespace-nowrap"
          >
            <Smartphone className="w-4 h-4" />
            Test Phone View
          </button>
        </div>
      </div>
    </div>
  );
};
