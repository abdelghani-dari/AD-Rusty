import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Laptop,
  Loader2,
  RefreshCw,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { RustButton } from '../components/RustButton';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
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
const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';

export const ConnectHubView: React.FC<ConnectHubViewProps> = ({
  session,
  pwa,
  onOpenSettings,
  onSelectTab,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [releaseLinks, setReleaseLinks] = useState<{
    windowsExeUrl: string;
    androidApkUrl: string;
  }>({
    windowsExeUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty-Setup.exe`,
    androidApkUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty.apk`,
  });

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
        const repo = savedRepo || data?.githubRepo || DEFAULT_GITHUB_REPO;
        const valid = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(String(repo || '').trim())
          ? String(repo).trim()
          : DEFAULT_GITHUB_REPO;
        setReleaseLinks({
          windowsExeUrl:
            valid === data?.githubRepo && data?.windowsExeUrl
              ? data.windowsExeUrl
              : `https://github.com/${valid}/releases/latest/download/AD-Rusty-Setup.exe`,
          androidApkUrl:
            valid === data?.githubRepo && data?.androidApkUrl
              ? data.androidApkUrl
              : `https://github.com/${valid}/releases/latest/download/AD-Rusty.apk`,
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
        <div className="lg:col-span-5 rounded-[16px] surface-card p-6 flex flex-col items-center justify-center text-center">
          {pairingUrl && !session.regenerating ? (
            <PremiumQrCode value={pairingUrl} size={226} />
          ) : (
            <div className="w-[226px] h-[226px] rounded-[20px] bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-3 px-4">
              {session.phase === 'error' ? (
                <>
                  <p className="text-xs font-medium text-red-400">
                    {session.errorMsg || 'Relay not ready'}
                  </p>
                  <RustButton
                    variant="primary"
                    size="sm"
                    onClick={() => void session.regenerateRoom()}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Generate Code
                  </RustButton>
                </>
              ) : (
                <>
                  <Loader2 className="w-6 h-6 text-[#EA580C] animate-spin" />
                  <p className="text-xs text-[var(--text-muted)]">Generating secure QR...</p>
                </>
              )}
            </div>
          )}

          {/* Clean Room Code & Peer Status (zero green badge clutter) */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="font-mono font-semibold tracking-wider tabular-nums text-[var(--text-primary)]">
              {session.roomId || '—'}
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

          {session.lanOrigin && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
              <Wifi className="w-3 h-3 text-[#EA580C]" />
              <span>{session.lanOrigin.replace(/^https?:\/\//, '')}</span>
            </div>
          )}

          {/* 6-Digit Pairing Password Display when PIN is Active */}
          {requirePin && session.localPin && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-3 px-4 py-2 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center gap-2.5 text-xs transition-all"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#EA580C]" />
              <span className="text-[var(--text-muted)]">Code</span>
              <span className="font-mono font-semibold tracking-[0.22em] tabular-nums text-[var(--text-primary)]">
                {session.localPin}
              </span>
            </button>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <RustButton
              variant="secondary"
              size="md"
              disabled={!pairingUrl}
              onClick={handleCopy}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </RustButton>

            <RustButton
              variant="secondary"
              size="md"
              disabled={session.regenerating}
              onClick={() => void session.regenerateRoom()}
            >
              <RefreshCw className={`w-4 h-4 ${session.regenerating ? 'animate-spin' : ''}`} />
              {session.regenerating ? 'Rotating...' : 'New QR'}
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

        {/* Right: Desktop-Specific Glassmorphism Quick-Launch Bento (Touchpad omitted on Desktop) */}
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
            toolId="audio"
            variant="wide"
            onClick={() => openTool('audio')}
            className="col-span-2"
          />
          <GlassToolCard
            toolId="apps"
            variant="compact"
            onClick={() => openTool('apps')}
            className="hidden sm:flex"
          />
        </div>
      </div>

      <ActionSheet open={downloadsOpen} onClose={() => setDownloadsOpen(false)}>
        <div className="space-y-2.5">
          {pwa.isInstallable && !pwa.isInstalled && (
            <SheetOptionRow
              icon={<Download className="w-[18px] h-[18px]" />}
              label="Install Standalone App"
              description="One-click install directly from browser"
              active
              showChevron
              onClick={() => void pwa.install()}
            />
          )}

          {releaseLinks.windowsExeUrl ? (
            <SheetOptionRow
              icon={<Laptop className="w-[18px] h-[18px]" />}
              label="Windows Desktop Setup"
              description="Direct .exe installer"
              href={releaseLinks.windowsExeUrl}
              download="AD-Rusty-Setup.exe"
              showChevron
            />
          ) : (
            <SheetOptionRow
              icon={<Laptop className="w-[18px] h-[18px]" />}
              label="Configure Windows .exe Release"
              description="Link your GitHub Releases repo in Settings"
              showChevron
              onClick={() => {
                setDownloadsOpen(false);
                onOpenSettings?.();
              }}
            />
          )}

          {releaseLinks.androidApkUrl ? (
            <SheetOptionRow
              icon={<Smartphone className="w-[18px] h-[18px]" />}
              label="Android Companion APK"
              description="Direct .apk package"
              href={releaseLinks.androidApkUrl}
              download="AD-Rusty.apk"
              showChevron
            />
          ) : (
            <SheetOptionRow
              icon={<Smartphone className="w-[18px] h-[18px]" />}
              label="Configure Android .apk Release"
              description="Link your GitHub Releases repo in Settings"
              showChevron
              onClick={() => {
                setDownloadsOpen(false);
                onOpenSettings?.();
              }}
            />
          )}

          <SheetOptionRow
            icon={<Download className="w-[18px] h-[18px]" />}
            label="Windows PC Host (.cmd)"
            description="1-click double-clickable host for cursor, audio & apps"
            href={session.bridgeDownloadUrl}
            download="AD-Rusty-Host.cmd"
            showChevron
          />
        </div>
      </ActionSheet>
    </div>
  );
};
