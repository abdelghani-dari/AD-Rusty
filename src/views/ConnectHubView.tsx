import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Laptop,
  RefreshCw,
  Smartphone,
  Terminal,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { WorkspaceTabId } from '../types/rusty';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { WORKSPACE_TABS } from '../components/HoverSidebar';

interface ConnectHubViewProps {
  session: RustySessionApi;
  onOpenMobilePreview: (tab: WorkspaceTabId) => void;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
}

export const ConnectHubView: React.FC<ConnectHubViewProps> = ({
  session,
  onOpenMobilePreview,
  pwa,
}) => {
  const [qrScope, setQrScope] = useState<WorkspaceTabId | 'all'>('all');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  const pairingUrl = session.buildPairingUrl(qrScope);
  const peers = session.state?.peers ?? [];
  const phonePeers = peers.filter((p) => p.role === 'mobile');
  const bridgePeers = peers.filter((p) => p.role === 'bridge');

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText('node ad-rusty-bridge.mjs');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore
    }
  };

  const activeScopeLabel =
    qrScope === 'all'
      ? 'All-in-One Master QR'
      : WORKSPACE_TABS.find((t) => t.id === qrScope)?.label || 'Feature QR';

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
      {/* Primary Focal Anchor: Premium Dark-Orange Master QR */}
      <section className="lg:col-span-6 rounded-2xl bg-[#121215] border border-white/[0.07] p-7 flex flex-col items-center justify-between">
        <div className="w-full flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">{activeScopeLabel}</h2>
            <p className="text-xs text-zinc-400 mt-0.5 font-mono tabular-nums">
              Session {session.roomId || 'Connecting...'} · Zero cloud
            </p>
          </div>
          <button
            type="button"
            onClick={() => void session.regenerateRoom()}
            title="Generate new encrypted session QR"
            className="h-9 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-medium text-zinc-300 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Rotate
          </button>
        </div>

        {/* QR Code */}
        <div className="my-7 flex flex-col items-center">
          <PremiumQrCode
            value={pairingUrl}
            size={248}
            subtitle={
              qrScope === 'all'
                ? 'One scan unlocks every tool on your Android phone'
                : `Jumps phone straight into ${activeScopeLabel}`
            }
          />
        </div>

        {/* Scope Quick Selector (All-in-One or Per-Feature QR) */}
        <div className="w-full space-y-4">
          <div className="flex flex-wrap justify-center gap-1.5">
            <button
              type="button"
              onClick={() => setQrScope('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                qrScope === 'all'
                  ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                  : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-100'
              }`}
            >
              All-in-One
            </button>
            {WORKSPACE_TABS.filter((t) => t.id !== 'connect').map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setQrScope(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  qrScope === t.id
                    ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={handleCopyLink}
              className="h-10 px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-4 h-4 text-[#FF7A33]" /> : <Copy className="w-4 h-4" />}
              {copiedLink ? 'Copied' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={() => onOpenMobilePreview(qrScope === 'all' ? 'drop' : qrScope)}
              className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-all whitespace-nowrap"
            >
              <Smartphone className="w-4 h-4" />
              Open Phone Companion
            </button>
          </div>
        </div>
      </section>

      {/* Right Column: Live Paired Devices + Native Downloads (Clean Hairline Separation) */}
      <section className="lg:col-span-6 rounded-2xl bg-[#121215] border border-white/[0.07] p-7 flex flex-col justify-between divide-y divide-white/[0.07]">
        {/* Block 1: Live Linked Devices */}
        <div className="pb-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Linked Devices</h3>
            <span className="text-xs text-zinc-400 font-mono tabular-nums">
              {peers.length} active
            </span>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between py-2">
              <div className="flex items-center gap-3 min-w-0">
                <Laptop className="w-4 h-4 text-[#FF7A33] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100 truncate">Windows Host</p>
                  <p className="text-xs text-zinc-500">This workstation · Direct WebSocket</p>
                </div>
              </div>
              <span className="text-xs font-medium text-[#FF8A3D] whitespace-nowrap">
                {session.phase === 'connected' ? 'Online' : 'Linking...'}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-t border-white/[0.05]">
              <div className="flex items-center gap-3 min-w-0">
                <Smartphone
                  className={`w-4 h-4 shrink-0 ${
                    phonePeers.length > 0 ? 'text-[#FF7A33]' : 'text-zinc-500'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100 truncate">
                    {phonePeers.length > 0 ? phonePeers[0].name : 'Android Companion'}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {phonePeers.length > 0
                      ? 'Paired via QR · Real-time sync active'
                      : 'Scan the orange QR to pair instantly'}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  phonePeers.length > 0 ? 'text-[#FF8A3D]' : 'text-zinc-500'
                }`}
              >
                {phonePeers.length > 0 ? 'Connected' : 'Waiting'}
              </span>
            </div>

            <div className="flex items-center justify-between py-2 border-t border-white/[0.05]">
              <div className="flex items-center gap-3 min-w-0">
                <Terminal
                  className={`w-4 h-4 shrink-0 ${
                    bridgePeers.length > 0 ? 'text-[#FF7A33]' : 'text-zinc-500'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100 truncate">
                    Windows Local Bridge
                  </p>
                  <p className="text-xs text-zinc-500">
                    {bridgePeers.length > 0
                      ? 'Native OS control & Downloads\\AD-Rusty active'
                      : 'Optional native helper for OS tasks & scrcpy'}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  bridgePeers.length > 0 ? 'text-[#FF8A3D]' : 'text-zinc-500'
                }`}
              >
                {bridgePeers.length > 0 ? 'Active' : 'Standby'}
              </span>
            </div>
          </div>
        </div>

        {/* Block 2: Download Windows Bridge Agent */}
        <div className="py-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Windows Bridge Agent</h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Unlocks native Windows taskkill, app launching, workstation lock, wireless scrcpy, and direct Downloads folder saving.
              </p>
            </div>
            <a
              href={session.bridgeDownloadUrl}
              download="ad-rusty-bridge.mjs"
              className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.09] text-xs font-medium text-white flex items-center gap-2 shrink-0 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#FF7A33]" />
              Download .mjs
            </a>
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-white/[0.06]">
            <code className="text-xs font-mono text-zinc-300 truncate">
              node ad-rusty-bridge.mjs
            </code>
            <button
              type="button"
              onClick={handleCopyCmd}
              className="text-xs font-medium text-zinc-400 hover:text-white flex items-center gap-1 shrink-0 transition-colors"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-[#FF7A33]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {/* Block 3: Install Mobile / Desktop App (PWA) */}
        <div className="pt-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Standalone App Install</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Install AD Rusty directly to your Android home screen or Windows taskbar.
              </p>
            </div>
            {pwa.isInstalled ? (
              <span className="text-xs font-medium text-[#FF8A3D] whitespace-nowrap">
                Installed
              </span>
            ) : pwa.isInstallable ? (
              <button
                type="button"
                onClick={() => void pwa.install()}
                className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center gap-2 shrink-0 transition-all whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            ) : pwa.isIOS ? (
              <button
                type="button"
                onClick={() => setShowIosGuide((v) => !v)}
                className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap"
              >
                iOS Install Guide
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenMobilePreview('connect')}
                className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap"
              >
                Mobile App Mode
              </button>
            )}
          </div>

          {showIosGuide && (
            <p className="mt-3 text-xs text-zinc-400 bg-[#09090B] border border-white/[0.06] rounded-xl p-3">
              Tap Share in Safari, then choose Add to Home Screen to launch AD Rusty full-screen.
            </p>
          )}
        </div>
      </section>
    </div>
  );
};
