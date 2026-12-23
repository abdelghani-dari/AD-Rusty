import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Laptop,
  Maximize2,
  Palette,
  RotateCcw,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { APP_THEMES, useAppPreferences } from '../hooks/useAppPreferences';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { RustButton } from '../components/RustButton';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { GlassToolCard, type ToolCardId } from '../components/GlassToolCard';
import { ArcSpinner, RefreshArcIcon } from '../components/CustomIcons';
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

interface DesktopCardSlot {
  id: ToolCardId;
  span: 'normal' | 'tall' | 'wide';
}

const GITHUB_REPO_STORAGE_KEY = 'ad_rusty_github_releases_repo_v1';
const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';
const DESKTOP_HOME_CARDS_KEY = 'ad_rusty_desktop_home_cards_v1';

const DEFAULT_DESKTOP_CARDS: DesktopCardSlot[] = [
  { id: 'drop', span: 'tall' },
  { id: 'mirror', span: 'normal' },
  { id: 'gallery', span: 'tall' },
  { id: 'clipboard', span: 'normal' },
  { id: 'audio', span: 'wide' },
  { id: 'apps', span: 'normal' },
];

function loadDesktopCards(): DesktopCardSlot[] {
  try {
    const raw = localStorage.getItem(DESKTOP_HOME_CARDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DesktopCardSlot[];
      if (Array.isArray(parsed) && parsed.length === DEFAULT_DESKTOP_CARDS.length) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage error
  }
  return DEFAULT_DESKTOP_CARDS;
}

export const ConnectHubView: React.FC<ConnectHubViewProps> = ({
  session,
  pwa,
  onOpenSettings,
  onSelectTab,
}) => {
  const { appTheme, setAppTheme } = useAppPreferences();
  const [copied, setCopied] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [cards, setCards] = useState<DesktopCardSlot[]>(() => loadDesktopCards());
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    cardId: ToolCardId;
  } | null>(null);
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
  const requirePin = session.state?.security?.requirePin ?? true;

  useEffect(() => {
    try {
      localStorage.setItem(DESKTOP_HOME_CARDS_KEY, JSON.stringify(cards));
    } catch {
      // Ignore
    }
  }, [cards]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [ctxMenu]);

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

  const handleCardContextMenu = (cardId: ToolCardId, e: React.MouseEvent) => {
    e.preventDefault();
    const x = Math.min(e.clientX, window.innerWidth - 220);
    const y = Math.min(e.clientY, window.innerHeight - 250);
    setCtxMenu({ x: Math.max(12, x), y: Math.max(12, y), cardId });
  };

  const moveCard = (cardId: ToolCardId, dir: -1 | 1) => {
    setCards((prev) => {
      const idx = prev.findIndex((c) => c.id === cardId);
      const target = idx + dir;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setCtxMenu(null);
  };

  const cycleCardSpan = (cardId: ToolCardId) => {
    const order: DesktopCardSlot['span'][] = ['normal', 'wide', 'tall'];
    setCards((prev) =>
      prev.map((c) => {
        if (c.id !== cardId) return c;
        const nextSpan = order[(order.indexOf(c.span) + 1) % order.length];
        return { ...c, span: nextSpan };
      })
    );
    setCtxMenu(null);
  };

  const cycleTheme = () => {
    const idx = APP_THEMES.findIndex((t) => t.id === appTheme);
    const next = APP_THEMES[(idx + 1) % APP_THEMES.length];
    setAppTheme(next.id);
    setCtxMenu(null);
  };

  return (
    <div className="min-h-full flex items-center justify-center py-2 select-none">
      <div className="w-full max-w-[1140px] grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Crisp Flat Pairing Deck */}
        <div className="lg:col-span-5 rounded-[20px] surface-card p-7 flex flex-col items-center justify-center text-center">
          {pairingUrl && !session.regenerating ? (
            <PremiumQrCode value={pairingUrl} size={232} />
          ) : (
            <div className="w-[232px] h-[232px] rounded-2xl bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-3 px-4">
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
                    <RefreshArcIcon size={14} />
                    Generate Code
                  </RustButton>
                </>
              ) : (
                <>
                  <ArcSpinner size={26} />
                  <p className="text-xs text-[var(--text-muted)]">Generating secure QR</p>
                </>
              )}
            </div>
          )}

          {/* Clean Room Code & Peer Status */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="font-mono font-semibold tracking-wider tabular-nums text-[var(--text-primary)]">
              {session.roomId || '—'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{phonePeer ? `${phonePeer.name} linked` : 'Scan with phone'}</span>
          </div>

          {session.lanOrigin && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
              <Wifi className="w-3 h-3 text-[var(--text-muted)]" />
              <span>{session.lanOrigin.replace(/^https?:\/\//, '')}</span>
            </div>
          )}

          {/* 6-Digit Pairing Password Display */}
          {requirePin && session.localPin && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-3.5 px-4 py-2 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center gap-2.5 text-xs transition-all"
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
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </RustButton>

            <RustButton
              variant="secondary"
              size="md"
              disabled={session.regenerating}
              onClick={() => void session.regenerateRoom()}
            >
              <RefreshArcIcon size={15} spinning={session.regenerating} />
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

        {/* Right: Larger Desktop Quick-Launch Bento (Right-click any card to customize) */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 auto-rows-[154px] gap-3.5">
          {cards.map((slot) => {
            const spanClass =
              slot.span === 'tall'
                ? 'row-span-2'
                : slot.span === 'wide'
                  ? 'col-span-2'
                  : '';
            const variant =
              slot.span === 'tall'
                ? 'tall'
                : slot.span === 'wide'
                  ? 'wide'
                  : 'compact';
            return (
              <GlassToolCard
                key={slot.id}
                toolId={slot.id}
                variant={variant}
                onClick={() => openTool(slot.id)}
                onContextMenu={(e) => handleCardContextMenu(slot.id, e)}
                className={spanClass}
              />
            );
          })}
        </div>
      </div>

      {/* Desktop Right-Click Context Menu for Home Cards */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-[205px] rounded-xl surface-elevated border border-[var(--border-hairline)] p-1.5 shadow-2xl animate-backdrop"
        >
          <button
            type="button"
            onClick={() => {
              const target = ctxMenu.cardId;
              setCtxMenu(null);
              openTool(target);
            }}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Open Tool
          </button>
          <button
            type="button"
            onClick={() => cycleCardSpan(ctxMenu.cardId)}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Resize Card
          </button>
          <button
            type="button"
            onClick={() => moveCard(ctxMenu.cardId, -1)}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Move Earlier
          </button>
          <button
            type="button"
            onClick={() => moveCard(ctxMenu.cardId, 1)}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Move Later
          </button>
          <div className="my-1 h-px bg-[var(--border-hairline)]" />
          <button
            type="button"
            onClick={cycleTheme}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors"
          >
            <Palette className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            Switch Theme
          </button>
          <button
            type="button"
            onClick={() => {
              setCards(DEFAULT_DESKTOP_CARDS);
              setCtxMenu(null);
            }}
            className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Home Layout
          </button>
        </div>
      )}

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

          <SheetOptionRow
            icon={<Laptop className="w-[18px] h-[18px]" />}
            label="Windows Desktop Setup"
            description="Native Rust .exe with built-in audio, touchpad & host"
            href={releaseLinks.windowsExeUrl}
            download="AD-Rusty-Setup.exe"
            showChevron
          />

          <SheetOptionRow
            icon={<Smartphone className="w-[18px] h-[18px]" />}
            label="Android Companion APK"
            description="Direct .apk package"
            href={releaseLinks.androidApkUrl}
            download="AD-Rusty.apk"
            showChevron
          />
        </div>
      </ActionSheet>
    </div>
  );
};
