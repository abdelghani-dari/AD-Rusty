import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';
import { GlassToolCard } from '../components/GlassToolCard';
import type { WorkspaceTabId } from '../types/rusty';

interface ConnectHubViewProps {
  session: RustySessionApi;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
  onOpenSettings?: () => void;
  onSelectTab?: (tab: WorkspaceTabId) => void;
}

const GITHUB_REPO_STORAGE_KEY = 'ad_rusty_github_releases_repo_v1';

export const ConnectHubView: React.FC<ConnectHubViewProps> = ({
  session,
  pwa,
  onOpenSettings,
  onSelectTab,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [releaseLinks, setReleaseLinks] = useState<{
    windowsExeUrl: string | null;
    androidApkUrl: string | null;
  }>({ windowsExeUrl: null, androidApkUrl: null });

  const pairingUrl = session.buildPairingUrl('all');
  const peers = session.state?.peers ?? [];
  const phonePeer = peers.find((p) => p.role === 'mobile');
  const bridgePeer = peers.find((p) => p.role === 'bridge');
  const requirePin = session.state?.security?.requirePin ?? true;

  useEffect(() => {
    const savedRepo = (() => {
      try {
        return localStorage.getItem(GITHUB_REPO_STORAGE_KEY) || '';
      } catch {
        return '';
      }
    })();

    fetch('/api/releases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const repo = data?.githubRepo || savedRepo;
        const valid = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(String(repo || '').trim())
          ? String(repo).trim()
          : '';
        setReleaseLinks({
          windowsExeUrl:
            data?.windowsExeUrl ||
            (valid ? `https://github.com/${valid}/releases/latest/download/AD-Rusty-Setup.exe` : null),
          androidApkUrl:
            data?.androidApkUrl ||
            (valid ? `https://github.com/${valid}/releases/latest/download/AD-Rusty.apk` : null),
        });
      })
      .catch(() => {});
  }, [downloadsOpen]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  const openTool = (tab: WorkspaceTabId) => {
    onSelectTab?.(tab);
  };

  return (
    <div className="min-h-[calc(100vh-110px)] flex items-center justify-center py-4">
      <div className="w-full max-w-[1040px] grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Borderless Frosted-Glass QR Pairing Deck */}
        <div className="lg:col-span-5 rounded-[14px] glass-bento-card bg-[#11121A]/75 p-6 flex flex-col items-center justify-center text-center">
          <PremiumQrCode value={pairingUrl} size={228} />

          {/* Quiet Room Code + Pairing Status */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-400">
            <span className="font-mono font-semibold tracking-wider tabular-nums text-zinc-200">
              {session.roomId || '—'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-400/90">
              <ShieldCheck className="w-3.5 h-3.5" />
              E2EE
            </span>
            <span aria-hidden="true">·</span>
            <span>{phonePeer ? `${phonePeer.name} linked` : 'Scan with phone'}</span>
            {bridgePeer && (
              <>
                <span aria-hidden="true">·</span>
                <span>Bridge active</span>
              </>
            )}
          </div>

          {/* 6-Digit Pairing Password Display when PIN is Active */}
          {requirePin && session.localPin && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-3 px-3.5 py-1.5 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.08] flex items-center gap-2 text-xs transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#EA580C]" />
              <span className="text-zinc-400">PIN</span>
              <span className="font-mono font-semibold tracking-[0.2em] tabular-nums text-white">
                {session.localPin}
              </span>
            </button>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <RustButton variant="secondary" size="md" onClick={handleCopy}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </RustButton>

            <RustButton
              variant="secondary"
              size="md"
              onClick={() => void session.regenerateRoom()}
            >
              <RefreshCw className="w-4 h-4" />
              New QR
            </RustButton>

            <RustButton
              variant="primary"
              size="md"
              onClick={() => setDownloadsOpen(true)}
            >
              <Download className="w-4 h-4" />
              Install Apps
            </RustButton>
          </div>
        </div>

        {/* Right: Multi-Row Borderless Glassmorphism Quick-Launch Bento */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 grid-rows-3 gap-3 min-h-[420px]">
          <GlassToolCard
            toolId="drop"
            variant="tall"
            onClick={() => openTool('drop')}
            className="row-span-2"
          />
          <GlassToolCard
            toolId="mirror"
            variant="compact"
            onClick={() => openTool('mirror')}
          />
          <GlassToolCard
            toolId="gallery"
            variant="tall"
            onClick={() => openTool('gallery')}
            className="row-span-2 hidden sm:flex"
          />
          <GlassToolCard
            toolId="clipboard"
            variant="compact"
            onClick={() => openTool('clipboard')}
          />
          <GlassToolCard
            toolId="touchpad"
            variant="wide"
            onClick={() => openTool('touchpad')}
            className="col-span-2"
          />
          <GlassToolCard
            toolId="audio"
            variant="compact"
            onClick={() => openTool('audio')}
            className="hidden sm:flex"
          />
        </div>
      </div>

      <ActionSheet
        open={downloadsOpen}
        onClose={() => setDownloadsOpen(false)}
        title="Download & Install AD Rusty"
      >
        <div className="space-y-2.5">
          {pwa.isInstallable && !pwa.isInstalled && (
            <RustButton
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => void pwa.install()}
            >
              <Download className="w-4 h-4" />
              Install Standalone App Now
            </RustButton>
          )}

          {releaseLinks.windowsExeUrl ? (
            <a
              href={releaseLinks.windowsExeUrl}
              download="AD-Rusty-Setup.exe"
              className="btn-specular h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-white"
            >
              <span className="flex items-center gap-2.5">
                <Laptop className="w-4 h-4 text-[#EA580C]" />
                Windows Desktop Installer
              </span>
              <span className="font-mono text-[11px] text-zinc-400">.exe</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDownloadsOpen(false);
                onOpenSettings?.();
              }}
              className="btn-specular w-full h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-200"
            >
              <span className="flex items-center gap-2.5">
                <Laptop className="w-4 h-4 text-zinc-400" />
                Configure Windows .exe Release
              </span>
              <span className="font-mono text-[11px] text-zinc-500">Settings</span>
            </button>
          )}

          {releaseLinks.androidApkUrl ? (
            <a
              href={releaseLinks.androidApkUrl}
              download="AD-Rusty.apk"
              className="btn-specular h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-white"
            >
              <span className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-[#EA580C]" />
                Android Companion App
              </span>
              <span className="font-mono text-[11px] text-zinc-400">.apk</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDownloadsOpen(false);
                onOpenSettings?.();
              }}
              className="btn-specular w-full h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-200"
            >
              <span className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-zinc-400" />
                Configure Android .apk Release
              </span>
              <span className="font-mono text-[11px] text-zinc-500">Settings</span>
            </button>
          )}

          <a
            href={session.bridgeDownloadUrl}
            download="ad-rusty-bridge.mjs"
            className="btn-specular h-11 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-300"
          >
            <span className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-zinc-400" />
              Windows Native OS Bridge
            </span>
            <span className="font-mono text-[11px] text-zinc-500">Optional</span>
          </a>
        </div>
      </ActionSheet>
    </div>
  );
};
