import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clipboard,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Laptop,
  Maximize2,
  MessageSquare,
  Palette,
  RotateCcw,
  Smartphone,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { APP_THEMES, useAppPreferences } from '../hooks/useAppPreferences';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { RustButton } from '../components/RustButton';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { GlassToolCard, type ToolCardId } from '../components/GlassToolCard';
import { DeviceControlDeck } from '../components/DeviceControlDeck';
import { DisconnectConfirmDialog } from '../components/DisconnectConfirmDialog';
import { ArcSpinner, LoadingButtonLabel } from '../components/CustomIcons';
import { ThemedIcon } from '../components/FluentIllustrations';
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
  onRequestPhoneScreen?: () => void;
}

interface DesktopCardSlot {
  id: ToolCardId;
  span: 'normal' | 'tall' | 'wide';
}

const GITHUB_REPO_STORAGE_KEY = 'ad_rusty_github_releases_repo_v1';
const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';
const DESKTOP_HOME_CARDS_KEY = 'ad_rusty_desktop_home_cards_v2';

const DEFAULT_DESKTOP_CARDS: DesktopCardSlot[] = [
  { id: 'drop', span: 'tall' },
  { id: 'koora', span: 'wide' },
  { id: 'mirror', span: 'normal' },
  { id: 'clipboard', span: 'normal' },
  { id: 'audio', span: 'wide' },
  { id: 'gallery', span: 'normal' },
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
  onRequestPhoneScreen,
}) => {
  const { appTheme, setAppTheme } = useAppPreferences();
  const [copied, setCopied] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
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

  const recentActivities = React.useMemo(() => {
    const items: Array<{
      id: string;
      icon: 'message' | 'clipboard' | 'file';
      label: string;
      sub: string;
      ts: number;
      tab: WorkspaceTabId;
    }> = [];
    const msgs = Array.isArray(session.state?.messages) ? session.state.messages : [];
    for (const m of msgs.slice(-4)) {
      items.push({
        id: `msg-${m.id}`,
        icon: 'message',
        label: m.attachment ? `Sent ${m.attachment.name}` : m.text || 'Message',
        sub: m.senderRole === 'mobile' ? 'From Phone' : 'From PC',
        ts: m.createdAt || 0,
        tab: 'drop',
      });
    }
    const clips = Array.isArray(session.state?.clipboard?.entries)
      ? session.state.clipboard.entries
      : [];
    for (const c of clips.slice(0, 3)) {
      items.push({
        id: `clip-${c.id}`,
        icon: 'clipboard',
        label: c.encrypted ? 'Encrypted clipboard item' : c.text || 'Clipboard item',
        sub: c.sourceRole === 'mobile' ? 'Phone Clipboard' : 'PC Clipboard',
        ts: c.createdAt || 0,
        tab: 'clipboard',
      });
    }
    const handoffs = Array.isArray(session.state?.handoffs) ? session.state.handoffs : [];
    for (const h of handoffs.slice(0, 3)) {
      items.push({
        id: `handoff-${h.id}`,
        icon: 'file',
        label: h.title || h.url || 'Handoff',
        sub: h.sourceRole === 'mobile' ? 'From Phone' : 'From PC',
        ts: h.createdAt || 0,
        tab: 'handoff',
      });
    }
    return items.sort((a, b) => b.ts - a.ts).slice(0, 5);
  }, [session.state?.messages, session.state?.clipboard?.entries, session.state?.handoffs]);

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
    const menuW = 216;
    const menuH = 250;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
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
    <div className="min-h-full flex flex-col items-center justify-center py-2 select-none">
      <div className="w-full max-w-5xl space-y-6">
        {/* Live TwinDesk-Style Connected Phone Status, Quick Actions & Bidirectional Volumes */}
        {phonePeer && (
          <DeviceControlDeck
            mode="desktop"
            session={session}
            peer={phonePeer}
            onOpenMirror={() => (onRequestPhoneScreen ? onRequestPhoneScreen() : openTool('mirror'))}
            onDisconnect={() => setDisconnectConfirmOpen(true)}
          />
        )}

        <DisconnectConfirmDialog
          open={disconnectConfirmOpen}
          onClose={() => setDisconnectConfirmOpen(false)}
          onConfirm={() => session.disconnectSession()}
          peerName={session.peerTelemetry?.deviceName || phonePeer?.name}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Recent Activity (when paired) OR Crisp Flat Pairing Deck */}
          <div className="lg:col-span-5 rounded-[20px] surface-card p-6 flex flex-col justify-between text-center">
            {phonePeer ? (
              <div className="w-full h-full flex flex-col justify-between gap-4 text-left">
                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Recent Activity
                    </p>
                    <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                      Room {session.roomId || '—'}
                    </span>
                  </div>
                  {recentActivities.length > 0 ? (
                    <div className="space-y-1.5">
                      {recentActivities.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openTool(item.tab)}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 flex items-center gap-2.5 text-left transition-all cursor-pointer"
                        >
                          <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-[var(--accent-core)]">
                            {item.icon === 'message' ? (
                              <ThemedIcon kind="chat" size={20} fallback={<MessageSquare className="w-4 h-4" />} />
                            ) : item.icon === 'clipboard' ? (
                              <ThemedIcon kind="clipboard" size={20} fallback={<Clipboard className="w-4 h-4" />} />
                            ) : (
                              <ThemedIcon kind="handoff" size={20} fallback={<FolderOpen className="w-4 h-4" />} />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                              {item.label}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                              {item.sub}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-6 px-4 rounded-2xl bg-[var(--bg-subtle)]/60">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        Ready to sync with {session.peerTelemetry?.deviceName || phonePeer.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        Send messages, mirror screens, or browse phone files from the cards on the right
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2">
                  {requirePin && session.localPin ? (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 flex items-center gap-2 text-xs transition-all cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                      <span className="font-mono font-semibold tracking-[0.2em] tabular-nums text-[var(--text-primary)]">
                        {session.localPin}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <RustButton variant="secondary" size="sm" onClick={() => setDownloadsOpen(true)}>
                    <Download className="w-3.5 h-3.5" />
                    Install Apps
                  </RustButton>
                </div>
              </div>
            ) : (
            <div className="flex flex-col items-center justify-center my-auto">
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
                        <LoadingButtonLabel loading={session.regenerating} spinnerSize={14}>
                          Generate Code
                        </LoadingButtonLabel>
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
                <span>Scan with phone</span>
              </div>

              {/* 6-Digit Pairing Password Display */}
              {requirePin && session.localPin && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="mt-3.5 px-4 py-2 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center gap-2.5 text-xs transition-all"
                >
                  <ThemedIcon kind="key" size={16} sub fallback={<KeyRound className="w-3.5 h-3.5 text-[var(--accent-core)]" />} />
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
                  {copied ? (
                    <ThemedIcon kind="check" size={16} fallback={<Check className="w-4 h-4 text-emerald-500" />} />
                  ) : (
                    <ThemedIcon kind="copy" size={16} sub fallback={<Copy className="w-4 h-4" />} />
                  )}
                  {copied ? 'Copied' : 'Copy Link'}
                </RustButton>

                <RustButton
                  variant="secondary"
                  size="md"
                  disabled={session.regenerating}
                  onClick={() => void session.regenerateRoom()}
                >
                  <LoadingButtonLabel loading={session.regenerating} spinnerSize={15}>
                    New QR
                  </LoadingButtonLabel>
                </RustButton>

                <RustButton
                  variant="primary"
                  size="md"
                  onClick={() => setDownloadsOpen(true)}
                >
                  <ThemedIcon kind="download" size={16} fallback={<Download className="w-4 h-4" />} />
                  Install Apps
                </RustButton>
              </div>
            </div>
          )}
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
              <div key={slot.id} data-tool-tile={`desk-${slot.id}`} className={spanClass}>
                <GlassToolCard
                  toolId={slot.id}
                  variant={variant}
                  onClick={() => openTool(slot.id)}
                  onContextMenu={(e) => handleCardContextMenu(slot.id, e)}
                  className="w-full h-full"
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>

      {/* Desktop Right-Click Context Menu for Home Cards — portaled to body so never clipped */}
      {ctxMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[150] w-[212px] rounded-[15px] desktop-popover p-1.5 shadow-2xl animate-popover"
          >
            <button
              type="button"
              onClick={() => {
                const target = ctxMenu.cardId;
                setCtxMenu(null);
                openTool(target);
              }}
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Open Tool
            </button>
            <button
              type="button"
              onClick={() => cycleCardSpan(ctxMenu.cardId)}
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Resize Card
            </button>
            <button
              type="button"
              onClick={() => moveCard(ctxMenu.cardId, -1)}
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Move Earlier
            </button>
            <button
              type="button"
              onClick={() => moveCard(ctxMenu.cardId, 1)}
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              Move Later
            </button>
            <div className="my-1 h-px bg-[var(--border-hairline)]" />
            <button
              type="button"
              onClick={cycleTheme}
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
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
              className="w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Home Layout
            </button>
          </div>,
          document.body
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
