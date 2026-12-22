import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clipboard,
  Download,
  Fingerprint,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  Palette,
  QrCode,
  RefreshCw,
  RotateCcw,
  Rows3,
  ScanLine,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Unlink2,
} from 'lucide-react';
import { useRustySession, type RustySessionApi } from '../hooks/useRustySession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  APP_THEMES,
  useAppPreferences,
  type BentoTileConfig,
  type HomeViewMode,
} from '../hooks/useAppPreferences';
import type { RoomPeer, WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';
import { ActionSheet, SheetOptionRow } from './ActionSheet';
import { MobileQrScanner } from './MobileQrScanner';
import { PinUnlockModal } from './PinUnlockModal';
import { MessagesChatIcon, ModernMenuIcon } from './CustomIcons';
import {
  AmbientGlowBackdrop,
  GlassToolCard,
  type ToolCardId,
} from './GlassToolCard';
import { DropChatView } from '../views/DropChatView';
import { ClipboardView } from '../views/ClipboardView';
import { TouchpadView } from '../views/TouchpadView';
import { AudioMixerView } from '../views/AudioMixerView';
import { AppsLauncherView } from '../views/AppsLauncherView';
import { ProcessesView } from '../views/ProcessesView';
import { VideoPipView } from '../views/VideoPipView';
import { PhoneMirrorView } from '../views/PhoneMirrorView';
import { GalleryView } from '../views/GalleryView';
import { ProximityLockView } from '../views/ProximityLockView';
import { SettingsView } from '../views/SettingsView';

export type MobileToolId = Exclude<WorkspaceTabId, 'connect'>;

const MOBILE_TOOL_STORAGE_KEY = 'ad_rusty_mobile_active_tool_v1';

interface MobileCompanionShellProps {
  pair: { roomId: string; token: string } | null;
  initialTool?: MobileToolId | null;
  onPaired: (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => void;
  onClearPair: () => void;
  onReplayWalkthrough?: () => void;
}

const TOOL_TITLES: Record<MobileToolId, string> = {
  drop: 'Messages',
  clipboard: 'Clipboard',
  touchpad: 'Touchpad',
  audio: 'Audio',
  apps: 'Apps',
  processes: 'Processes',
  pip: 'Video PiP',
  mirror: 'Mirror',
  gallery: 'Files & Gallery',
  lock: 'Lock',
  settings: 'Settings',
};

function readSavedMobileTool(): MobileToolId | null {
  try {
    const val = sessionStorage.getItem(MOBILE_TOOL_STORAGE_KEY) as MobileToolId | null;
    if (val && val in TOOL_TITLES) return val;
  } catch {
    // Ignore
  }
  return null;
}

function isStandaloneNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMq = window.matchMedia?.('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((navigator as { standalone?: boolean }).standalone);
  const capacitor = Boolean((window as { Capacitor?: unknown }).Capacitor);
  return Boolean(standaloneMq || iosStandalone || capacitor);
}

export const MobileCompanionShell: React.FC<MobileCompanionShellProps> = ({
  pair,
  initialTool = null,
  onPaired,
  onClearPair,
  onReplayWalkthrough,
}) => {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingTool, setPendingTool] = useState<MobileToolId | null>(null);
  const pwa = usePWAInstall();

  const handlePairedFromScanner = (creds: {
    roomId: string;
    token: string;
    tab?: WorkspaceTabId;
  }) => {
    setScannerOpen(false);
    const targetTab =
      creds.tab && creds.tab !== 'connect'
        ? creds.tab
        : pendingTool || undefined;
    setPendingTool(null);
    onPaired({ roomId: creds.roomId, token: creds.token, tab: targetTab });
  };

  if (pair) {
    return (
      <>
        <PairedMobileWorkspace
          pair={pair}
          initialTool={initialTool ?? readSavedMobileTool()}
          scannerOpen={scannerOpen}
          onOpenScanner={() => {
            setPendingTool(null);
            setScannerOpen(true);
          }}
          onCloseScanner={() => setScannerOpen(false)}
          onDisconnect={onClearPair}
          pwa={pwa}
          onReplayWalkthrough={onReplayWalkthrough}
        />
        {scannerOpen && (
          <MobileQrScanner
            onPaired={handlePairedFromScanner}
            onClose={() => setScannerOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <MobileHomeView
        connected={false}
        pcPeer={undefined}
        roomId={null}
        e2eeActive={false}
        pcLocked={false}
        onSelectTool={(toolId) => {
          setPendingTool(toolId);
          setScannerOpen(true);
        }}
        onOpenScanner={() => {
          setPendingTool(null);
          setScannerOpen(true);
        }}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />
      {scannerOpen && (
        <MobileQrScanner
          onPaired={handlePairedFromScanner}
          onClose={() => {
            setPendingTool(null);
            setScannerOpen(false);
          }}
          promptHint={
            pendingTool ? `Scan PC QR to open ${TOOL_TITLES[pendingTool]}` : undefined
          }
        />
      )}
    </>
  );
};

interface PairedMobileWorkspaceProps {
  pair: { roomId: string; token: string };
  initialTool: MobileToolId | null;
  scannerOpen: boolean;
  onOpenScanner: () => void;
  onCloseScanner: () => void;
  onDisconnect: () => void;
  pwa: ReturnType<typeof usePWAInstall>;
  onReplayWalkthrough?: () => void;
}

const PairedMobileWorkspace: React.FC<PairedMobileWorkspaceProps> = ({
  pair,
  initialTool,
  scannerOpen,
  onOpenScanner,
  onCloseScanner,
  onDisconnect,
  pwa,
  onReplayWalkthrough,
}) => {
  const [activeTool, setActiveToolState] = useState<MobileToolId | null>(initialTool);
  const [menuOpen, setMenuOpen] = useState(false);
  const [linkSheetOpen, setLinkSheetOpen] = useState(false);
  const [exitToast, setExitToast] = useState(false);

  const lastBackHomeTsRef = useRef<number>(0);
  const stateRef = useRef({ activeTool, scannerOpen, menuOpen, linkSheetOpen });
  stateRef.current = { activeTool, scannerOpen, menuOpen, linkSheetOpen };

  const session = useRustySession('mobile', pair);
  const peers = session.state?.peers ?? [];
  const pcPeer = peers.find((p) => p.role === 'pc');
  const connected = session.phase === 'connected' && Boolean(pcPeer);
  const pcLocked = Boolean(session.state?.proximity.locked);

  // Persist active mobile tool across page reloads
  const setActiveTool = useCallback((tool: MobileToolId | null, pushHistory = true) => {
    setActiveToolState(tool);
    try {
      if (tool) sessionStorage.setItem(MOBILE_TOOL_STORAGE_KEY, tool);
      else sessionStorage.removeItem(MOBILE_TOOL_STORAGE_KEY);
    } catch {
      // Ignore
    }
    if (tool && pushHistory) {
      window.history.pushState({ adRustyTool: tool }, '');
    }
  }, []);

  // Native hardware/gesture Back button handling + Double-Back to Exit on Home
  useEffect(() => {
    window.history.replaceState({ adRustyGuard: 'root' }, '');
    window.history.pushState({ adRustyGuard: 'home' }, '');

    const onPopState = () => {
      const cur = stateRef.current;
      if (cur.scannerOpen) {
        onCloseScanner();
        window.history.pushState({ adRustyGuard: 'home' }, '');
        return;
      }
      if (cur.linkSheetOpen) {
        setLinkSheetOpen(false);
        window.history.pushState({ adRustyGuard: 'home' }, '');
        return;
      }
      if (cur.menuOpen) {
        setMenuOpen(false);
        window.history.pushState({ adRustyGuard: 'home' }, '');
        return;
      }
      if (cur.activeTool !== null) {
        setActiveTool(null, false);
        window.history.pushState({ adRustyGuard: 'home' }, '');
        return;
      }

      const now = Date.now();
      if (now - lastBackHomeTsRef.current < 2000) {
        return;
      }
      lastBackHomeTsRef.current = now;
      setExitToast(true);
      window.setTimeout(() => setExitToast(false), 2000);
      window.history.pushState({ adRustyGuard: 'home' }, '');
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [onCloseScanner, setActiveTool]);

  if (session.phase === 'pin_required') {
    return (
      <PinUnlockModal
        roomId={pair.roomId}
        onSubmitPin={session.submitPairingPin}
        onCancel={onDisconnect}
      />
    );
  }

  // Full-Screen Messages (WhatsApp-style: zero bottom bar, full width & full height)
  if (activeTool === 'drop') {
    return (
      <div key="tool-drop" className="h-dvh w-full app-canvas section-transition">
        <DropChatView
          session={session}
          selfRole="mobile"
          onBack={() => setActiveTool(null, false)}
          onOpenQr={onOpenScanner}
        />
      </div>
    );
  }

  // Full-Screen Tool View (bottom bar completely hidden, slim top navbar with Back arrow + modern menu)
  if (activeTool !== null) {
    const usesBuiltInSheet =
      activeTool === 'touchpad' || activeTool === 'apps' || activeTool === 'gallery';

    return (
      <div
        key={`tool-${activeTool}`}
        className="min-h-dvh w-full app-canvas flex flex-col overflow-x-hidden section-transition"
      >
        <header className="sticky top-0 z-30 h-[52px] px-3 app-header border-b flex items-center justify-between gap-3 shrink-0 no-mobile-select">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setActiveTool(null, false);
              }}
              aria-label="Back to home"
              className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-[15px] font-semibold truncate">
              {TOOL_TITLES[activeTool]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Tool menu"
            className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
          >
            <ModernMenuIcon className="w-5 h-5" />
          </button>
        </header>

        <main className="flex-1 px-4 py-4 w-full max-w-full overflow-x-hidden">
          {session.phase === 'error' || session.phase === 'disconnected' ? (
            <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 px-4">
              <p className="text-sm font-semibold">
                {session.phase === 'disconnected' ? 'Disconnected' : 'Session Expired'}
              </p>
              <RustButton variant="primary" size="md" onClick={onOpenScanner}>
                <ScanLine className="w-4 h-4" />
                Scan PC QR
              </RustButton>
            </div>
          ) : (
            <ActiveToolBody
              tool={activeTool}
              session={session}
              menuOpen={menuOpen}
              onCloseMenu={() => setMenuOpen(false)}
              pwa={pwa}
              onReplayWalkthrough={onReplayWalkthrough}
            />
          )}
        </main>

        {!usesBuiltInSheet && (
          <ActionSheet
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            title={TOOL_TITLES[activeTool]}
            subtitle={pcPeer ? `Linked to ${pcPeer.name}` : 'Waiting for PC link'}
          >
            <div className="space-y-2.5">
              <SheetOptionRow
                icon={<ScanLine className="w-[18px] h-[18px]" />}
                label="Scan New PC QR"
                description="Switch to another desktop session"
                showChevron
                onClick={() => {
                  setMenuOpen(false);
                  onOpenScanner();
                }}
              />
              <SheetOptionRow
                icon={<Unlink2 className="w-[18px] h-[18px]" />}
                label="Disconnect PC"
                description="End the current encrypted LAN link"
                danger
                onClick={() => {
                  setMenuOpen(false);
                  session.disconnectSession();
                  onDisconnect();
                }}
              />
            </div>
          </ActionSheet>
        )}
      </div>
    );
  }

  return (
    <>
      <MobileHomeView
        connected={connected}
        pcPeer={pcPeer}
        roomId={pair.roomId}
        e2eeActive={session.e2eeMode === 'ecdh' || Boolean(session.e2eeFingerprint)}
        pcLocked={pcLocked}
        onApproveUnlock={() => session.approveUnlock('Biometric')}
        onSelectTool={(toolId) => setActiveTool(toolId, true)}
        onOpenScanner={onOpenScanner}
        onRefreshSession={() => session.reconnectSession()}
        onDisconnect={() => {
          session.disconnectSession();
          onDisconnect();
        }}
        externalLinkSheetOpen={linkSheetOpen}
        onExternalLinkSheetChange={setLinkSheetOpen}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />
      {exitToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium shadow-xl whitespace-nowrap animate-backdrop">
          Press back again to exit
        </div>
      )}
    </>
  );
};

const ActiveToolBody: React.FC<{
  tool: Exclude<MobileToolId, 'drop'>;
  session: RustySessionApi;
  menuOpen: boolean;
  onCloseMenu: () => void;
  pwa: ReturnType<typeof usePWAInstall>;
  onReplayWalkthrough?: () => void;
}> = ({ tool, session, menuOpen, onCloseMenu, pwa, onReplayWalkthrough }) => {
  switch (tool) {
    case 'clipboard':
      return <ClipboardView session={session} selfRole="mobile" />;
    case 'touchpad':
      return <TouchpadView session={session} sheetOpen={menuOpen} onCloseSheet={onCloseMenu} />;
    case 'audio':
      return <AudioMixerView session={session} />;
    case 'apps':
      return <AppsLauncherView session={session} sheetOpen={menuOpen} onCloseSheet={onCloseMenu} />;
    case 'processes':
      return <ProcessesView session={session} />;
    case 'pip':
      return <VideoPipView session={session} selfRole="mobile" />;
    case 'mirror':
      return <PhoneMirrorView session={session} selfRole="mobile" />;
    case 'gallery':
      return (
        <GalleryView
          session={session}
          selfRole="mobile"
          menuOpen={menuOpen}
          onCloseMenu={onCloseMenu}
        />
      );
    case 'lock':
      return <ProximityLockView session={session} />;
    case 'settings':
      return (
        <SettingsView
          session={session}
          selfRole="mobile"
          pwa={pwa}
          onReplayWalkthrough={onReplayWalkthrough}
        />
      );
  }
};

interface MobileHomeViewProps {
  connected: boolean;
  pcPeer?: RoomPeer;
  roomId: string | null;
  e2eeActive: boolean;
  pcLocked: boolean;
  onApproveUnlock?: () => void;
  onSelectTool: (tool: MobileToolId) => void;
  onOpenScanner: () => void;
  onRefreshSession?: () => void;
  onDisconnect?: () => void;
  externalLinkSheetOpen?: boolean;
  onExternalLinkSheetChange?: (open: boolean) => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

const SIZE_CYCLE: Array<[1 | 2, 1 | 2]> = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
];

const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  connected,
  pcPeer,
  roomId,
  e2eeActive,
  pcLocked,
  onApproveUnlock,
  onSelectTool,
  onOpenScanner,
  onRefreshSession,
  onDisconnect,
  externalLinkSheetOpen,
  onExternalLinkSheetChange,
  canInstallPwa,
  onInstallPwa,
}) => {
  const {
    appTheme,
    setAppTheme,
    homeViewMode,
    setHomeViewMode,
    bentoLayout,
    reorderBentoCards,
    resizeBentoCard,
    resetHomeLayout,
  } = useAppPreferences();

  const [internalLinkOpen, setInternalLinkOpen] = useState(false);
  const [layoutSheetOpen, setLayoutSheetOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [draggingId, setDraggingId] = useState<ToolCardId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<ToolCardId | null>(null);

  // Standalone PWA / APK pull-to-refresh state
  const isNativeStandalone = useMemo(() => isStandaloneNativeApp(), []);
  const [pullY, setPullY] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);

  // Long-press & pointer-drag/resize refs
  const longPressRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const dragPointerIdRef = useRef<number | null>(null);
  const resizeStateRef = useRef<{
    id: ToolCardId;
    startX: number;
    startY: number;
    origCol: 1 | 2;
    origRow: 1 | 2;
    moved: boolean;
  } | null>(null);

  const linkSheetOpen = externalLinkSheetOpen ?? internalLinkOpen;
  const setLinkSheetOpen = onExternalLinkSheetChange ?? setInternalLinkOpen;

  const ViewModeIcon =
    homeViewMode === 'bento' ? LayoutDashboard : homeViewMode === 'grid' ? LayoutGrid : Rows3;

  const clearLongPress = () => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  // Card pointer handlers supporting BOTH long-press to enter Edit Mode & smooth touch/mouse drag reorder
  const handleCardPointerDown = (
    toolId: ToolCardId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (resizeStateRef.current) return;

    if (editMode) {
      dragPointerIdRef.current = e.pointerId;
      setDraggingId(toolId);
      setDropTargetId(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Start long-press timer to enter OS Edit Mode
    clearLongPress();
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    longPressRef.current = window.setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(16);
      setEditMode(true);
      longPressRef.current = null;
    }, 450);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPressOriginRef.current && longPressRef.current) {
      const dist = Math.hypot(
        e.clientX - longPressOriginRef.current.x,
        e.clientY - longPressOriginRef.current.y
      );
      if (dist > 10) clearLongPress();
    }

    if (editMode && draggingId && dragPointerIdRef.current === e.pointerId) {
      // Find which tile is underneath the finger/cursor
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const tileEl = el?.closest('[data-tool-tile]') as HTMLElement | null;
      const hoveredId = tileEl?.dataset.toolTile as ToolCardId | undefined;
      if (hoveredId && hoveredId !== draggingId) {
        setDropTargetId(hoveredId);
      } else {
        setDropTargetId(null);
      }
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPress();
    if (editMode && draggingId && dragPointerIdRef.current === e.pointerId) {
      if (dropTargetId && dropTargetId !== draggingId) {
        reorderBentoCards(draggingId, dropTargetId);
      }
      setDraggingId(null);
      setDropTargetId(null);
      dragPointerIdRef.current = null;
    }
  };

  // Interactive edge/corner drag resize for Bento cards
  const startResizeDrag = (tile: BentoTileConfig, e: React.PointerEvent<HTMLDivElement>) => {
    resizeStateRef.current = {
      id: tile.id,
      startX: e.clientX,
      startY: e.clientY,
      origCol: tile.colSpan,
      origRow: tile.rowSpan,
      moved: false,
    };
    const onMove = (ev: PointerEvent) => {
      const st = resizeStateRef.current;
      if (!st) return;
      const dx = ev.clientX - st.startX;
      const dy = ev.clientY - st.startY;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) st.moved = true;

      let nextCol: 1 | 2 = st.origCol;
      let nextRow: 1 | 2 = st.origRow;
      if (dx > 42) nextCol = 2;
      else if (dx < -42) nextCol = 1;
      if (dy > 42) nextRow = 2;
      else if (dy < -42) nextRow = 1;

      resizeBentoCard(st.id, nextCol, nextRow);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.setTimeout(() => {
        resizeStateRef.current = null;
      }, 40);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const cycleTileSize = (tile: BentoTileConfig) => {
    if (resizeStateRef.current?.moved) return;
    const idx = SIZE_CYCLE.findIndex(
      ([c, r]) => c === tile.colSpan && r === tile.rowSpan
    );
    const [nextCol, nextRow] = SIZE_CYCLE[(idx + 1) % SIZE_CYCLE.length];
    resizeBentoCard(tile.id, nextCol, nextRow);
  };

  // Native-App-Only Pull-to-Refresh gesture handlers
  const handlePullTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeStandalone || editMode) return;
    if ((mainScrollRef.current?.scrollTop ?? 0) <= 0) {
      pullStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handlePullTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeStandalone || editMode || pullStartYRef.current === null) return;
    const delta = (e.touches[0]?.clientY ?? 0) - pullStartYRef.current;
    if (delta > 0 && (mainScrollRef.current?.scrollTop ?? 0) <= 0) {
      setPullY(Math.min(72, delta * 0.48));
    } else {
      setPullY(0);
    }
  };

  const handlePullTouchEnd = () => {
    if (!isNativeStandalone) return;
    if (pullY >= 52 && !refreshing) {
      setRefreshing(true);
      onRefreshSession?.();
      window.setTimeout(() => {
        setRefreshing(false);
        setPullY(0);
      }, 750);
    } else {
      setPullY(0);
    }
    pullStartYRef.current = null;
  };

  const getBentoVariant = (tile: BentoTileConfig): 'tall' | 'wide' | 'compact' => {
    if (tile.rowSpan === 2) return 'tall';
    if (tile.colSpan === 2) return 'wide';
    return 'compact';
  };

  return (
    <div className="relative h-dvh w-full app-canvas flex flex-col overflow-hidden no-mobile-select section-transition">
      <AmbientGlowBackdrop />

      {/* Slim Minimal Top Navbar */}
      <header className="relative z-20 h-[52px] px-4 flex items-center justify-between gap-2 shrink-0">
        {editMode ? (
          <div className="flex items-center justify-between w-full gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-sm font-semibold truncate">Edit Layout</span>
              <span className="text-[11px] text-[var(--text-muted)] truncate hidden xs:inline">
                Drag to reorder or resize
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={resetHomeLayout}
                aria-label="Reset layout"
                className="h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="h-8 px-3.5 rounded-full bg-[#EA580C] text-xs font-semibold text-white flex items-center gap-1.5 shadow-md active:scale-95 transition-transform"
              >
                <Check className="w-3.5 h-3.5" />
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center">
              <BrandLogo size={28} />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  aria-label="Install app"
                  title="Install app"
                  className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors active:scale-95"
                >
                  <Download className="w-[18px] h-[18px]" strokeWidth={1.9} />
                </button>
              )}

              {/* Layout & Theme Options Sheet Trigger */}
              <button
                type="button"
                onClick={() => setLayoutSheetOpen(true)}
                aria-label="Appearance and layout options"
                title="Layout & Theme"
                className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors active:scale-95"
              >
                <ViewModeIcon className="w-[18px] h-[18px]" strokeWidth={1.85} />
              </button>

              {/* Icon-Only Link Status — Orange when linked, opens Connected Device Bottom Sheet */}
              <button
                type="button"
                onClick={() => setLinkSheetOpen(true)}
                aria-label={connected ? 'Connected device info' : 'Not linked — open connection info'}
                title={connected ? 'Connected device info' : 'Connection status'}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors active:scale-95 ${
                  connected
                    ? 'bg-[#EA580C] text-white shadow-[0_4px_14px_-4px_rgba(234,88,12,0.65)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {connected ? (
                  <Link2 className="w-[19px] h-[19px]" strokeWidth={2.2} />
                ) : (
                  <Unlink2 className="w-[19px] h-[19px]" strokeWidth={1.9} />
                )}
              </button>
            </div>
          </>
        )}
      </header>

      {/* One-Tap Unlock Strip when PC is Locked */}
      {pcLocked && onApproveUnlock && (
        <div className="relative z-20 mx-3.5 mb-2 px-3.5 py-2 rounded-[13px] surface-card flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium truncate">PC Locked</span>
          <RustButton variant="primary" size="sm" onClick={onApproveUnlock}>
            <Fingerprint className="w-3.5 h-3.5" />
            Unlock
          </RustButton>
        </div>
      )}

      {/* Standalone PWA / APK Pull-to-Refresh Indicator */}
      {isNativeStandalone && (pullY > 6 || refreshing) && (
        <div
          style={{ height: refreshing ? 40 : pullY }}
          className="relative z-20 flex items-center justify-center overflow-hidden transition-[height] duration-150 shrink-0"
        >
          <RefreshCw
            className={`w-4 h-4 text-[#EA580C] ${refreshing ? 'animate-spin' : ''}`}
            style={{
              transform: refreshing ? undefined : `rotate(${Math.round(pullY * 4)}deg)`,
            }}
          />
        </div>
      )}

      {/* Main Home Canvas — Hidden Scrollbar, OS-Grade Draggable & Resizable Bento / Grid / List */}
      <main
        ref={mainScrollRef}
        onTouchStart={handlePullTouchStart}
        onTouchMove={handlePullTouchMove}
        onTouchEnd={handlePullTouchEnd}
        className="relative z-10 flex-1 min-h-0 px-3.5 pt-1 pb-4 overflow-y-auto no-scrollbar"
      >
        {homeViewMode === 'bento' && (
          <div className="grid grid-cols-2 auto-rows-[76px] grid-flow-dense gap-2.5 pb-1">
            {bentoLayout.map((tile) => (
              <div
                key={tile.id}
                data-tool-tile={tile.id}
                onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                onPointerMove={handleCardPointerMove}
                onPointerUp={handleCardPointerUp}
                onPointerCancel={handleCardPointerUp}
                className={`${tile.colSpan === 2 ? 'col-span-2' : 'col-span-1'} ${
                  tile.rowSpan === 2 ? 'row-span-2' : 'row-span-1'
                } ${editMode ? 'touch-none' : ''}`}
              >
                <GlassToolCard
                  toolId={tile.id}
                  variant={getBentoVariant(tile)}
                  onClick={() => onSelectTool(tile.id)}
                  className="w-full h-full"
                  editMode={editMode}
                  isDragging={draggingId === tile.id}
                  isDropTarget={dropTargetId === tile.id}
                  colSpan={tile.colSpan}
                  rowSpan={tile.rowSpan}
                  onStartResize={(e) => startResizeDrag(tile, e)}
                  onCycleSize={() => cycleTileSize(tile)}
                />
              </div>
            ))}
          </div>
        )}

        {homeViewMode === 'grid' && (
          <div className="grid grid-cols-2 gap-2.5 pb-2">
            {bentoLayout.map((tile) => (
              <div
                key={tile.id}
                data-tool-tile={tile.id}
                onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                onPointerMove={handleCardPointerMove}
                onPointerUp={handleCardPointerUp}
                onPointerCancel={handleCardPointerUp}
                className={editMode ? 'touch-none' : ''}
              >
                <GlassToolCard
                  toolId={tile.id}
                  variant="grid"
                  onClick={() => onSelectTool(tile.id)}
                  className="w-full"
                  editMode={editMode}
                  isDragging={draggingId === tile.id}
                  isDropTarget={dropTargetId === tile.id}
                />
              </div>
            ))}
          </div>
        )}

        {homeViewMode === 'list' && (
          <div className="space-y-2 pb-2">
            {bentoLayout.map((tile) => (
              <div
                key={tile.id}
                data-tool-tile={tile.id}
                onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                onPointerMove={handleCardPointerMove}
                onPointerUp={handleCardPointerUp}
                onPointerCancel={handleCardPointerUp}
                className={editMode ? 'touch-none' : ''}
              >
                <GlassToolCard
                  toolId={tile.id}
                  variant="list"
                  onClick={() => onSelectTool(tile.id)}
                  editMode={editMode}
                  isDragging={draggingId === tile.id}
                  isDropTarget={dropTargetId === tile.id}
                />
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Permanently Sticky Pinned 5-Slot Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="relative z-30 shrink-0 h-[64px] pb-[env(safe-area-inset-bottom)] app-header border-t grid grid-cols-5 items-center px-1.5"
      >
        <button
          type="button"
          onClick={() => onSelectTool('mirror')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <Smartphone className="w-[19px] h-[19px]" strokeWidth={1.8} />
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Mirror</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('clipboard')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <Clipboard className="w-[19px] h-[19px]" strokeWidth={1.8} />
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Clipboard</span>
        </button>

        {/* Elevated Center Dark-Orange Circular QR Scanner Button */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label="Scan PC QR Code"
            className="-mt-6 w-[52px] h-[52px] rounded-full btn-primary-rust ring-4 ring-[var(--bg-canvas)] flex items-center justify-center active:scale-95 transition-transform"
          >
            <QrCode className="w-[22px] h-[22px] text-white" strokeWidth={2} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTool('drop')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <MessagesChatIcon className="w-[19px] h-[19px]" strokeWidth={1.85} />
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Messages</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('settings')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <Settings className="w-[19px] h-[19px]" strokeWidth={1.8} />
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Settings</span>
        </button>
      </nav>

      {/* Flagship Layout, Edit Mode & Theme Options Bottom Sheet */}
      <ActionSheet
        open={layoutSheetOpen}
        onClose={() => setLayoutSheetOpen(false)}
        title="Home & Appearance"
        subtitle="Switch layout, reorder cards, or change theme"
      >
        <div className="space-y-4">
          {/* Layout Style Picker */}
          <div className="space-y-2">
            <p className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider px-1">
              Home Layout
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'bento', label: 'Bento', Icon: LayoutDashboard },
                  { id: 'grid', label: 'Grid', Icon: LayoutGrid },
                  { id: 'list', label: 'List', Icon: Rows3 },
                ] as Array<{ id: HomeViewMode; label: string; Icon: React.FC<{ className?: string }> }>
              ).map(({ id, label, Icon }) => {
                const active = homeViewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setHomeViewMode(id)}
                    className={`h-14 rounded-[14px] flex flex-col items-center justify-center gap-1 text-xs font-semibold transition-all active:scale-95 ${
                      active
                        ? 'bg-[#EA580C] text-white shadow-md'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Customize Cards Trigger */}
          <SheetOptionRow
            icon={<SlidersHorizontal className="w-[18px] h-[18px]" />}
            label="Customize Cards"
            description="Drag to reorder or resize Bento tiles (or long-press any card)"
            showChevron
            onClick={() => {
              setLayoutSheetOpen(false);
              setEditMode(true);
            }}
          />

          {/* App Theme Swatches */}
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider px-1 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" />
              App Theme
            </p>
            <div className="grid grid-cols-2 gap-2">
              {APP_THEMES.map((t) => {
                const active = appTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAppTheme(t.id)}
                    className={`p-3 rounded-[14px] flex items-center gap-3 text-left transition-all active:scale-[0.98] ${
                      active
                        ? 'bg-[#EA580C] text-white'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className="w-8 h-8 rounded-[10px] shrink-0 flex items-center justify-center ring-1 ring-white/20"
                      style={{ backgroundColor: t.previewBg }}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full"
                        style={{ backgroundColor: t.previewAccent }}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate">{t.label}</p>
                      <p
                        className={`text-[10px] truncate ${
                          active ? 'text-white/80' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {t.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ActionSheet>

      {/* Connected Device Info & Disconnect Bottom Sheet (clean, zero green badge clutter) */}
      <ActionSheet
        open={linkSheetOpen}
        onClose={() => setLinkSheetOpen(false)}
        title={connected ? pcPeer?.name || 'Connected PC' : 'Not Linked'}
        subtitle={
          connected
            ? `${pcPeer?.deviceBrand || 'Windows PC'} · Session ${roomId || 'Active'}`
            : 'Scan your desktop QR code to connect over local Wi-Fi'
        }
      >
        <div className="space-y-2.5">
          {connected && pcPeer ? (
            <>
              <div className="rounded-[14px] bg-[var(--bg-subtle)] px-4 py-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[var(--text-muted)] block text-[11px]">Room Code</span>
                  <span className="font-mono font-semibold tabular-nums">{roomId || 'Active'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[11px]">Security</span>
                  <span className="font-medium">
                    {e2eeActive ? 'End-to-End Encrypted' : 'Local LAN'}
                  </span>
                </div>
              </div>

              <SheetOptionRow
                icon={<ScanLine className="w-[18px] h-[18px]" />}
                label="Switch Desktop PC"
                description="Scan a different PC QR code"
                showChevron
                onClick={() => {
                  setLinkSheetOpen(false);
                  onOpenScanner();
                }}
              />

              {onDisconnect && (
                <SheetOptionRow
                  icon={<Unlink2 className="w-[18px] h-[18px]" />}
                  label="Disconnect Device"
                  description="Close this local pairing session"
                  danger
                  onClick={() => {
                    setLinkSheetOpen(false);
                    onDisconnect();
                  }}
                />
              )}
            </>
          ) : (
            <SheetOptionRow
              icon={<QrCode className="w-[18px] h-[18px]" />}
              label="Scan PC QR Code"
              description="Pair instantly over your local network"
              active
              showChevron
              onClick={() => {
                setLinkSheetOpen(false);
                onOpenScanner();
              }}
            />
          )}
        </div>
      </ActionSheet>
    </div>
  );
};
