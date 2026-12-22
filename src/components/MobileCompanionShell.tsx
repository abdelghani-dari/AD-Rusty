import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clipboard,
  Download,
  Fingerprint,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  QrCode,
  Rows3,
  ScanLine,
  Settings,
  ShieldCheck,
  Smartphone,
  Unlink2,
} from 'lucide-react';
import { useRustySession, type RustySessionApi } from '../hooks/useRustySession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { RoomPeer, WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';
import { ActionSheet } from './ActionSheet';
import { MobileQrScanner } from './MobileQrScanner';
import { PinUnlockModal } from './PinUnlockModal';
import { MessagesChatIcon, ModernMenuIcon } from './CustomIcons';
import {
  AmbientGlowBackdrop,
  GlassToolCard,
  ORDERED_TOOL_IDS,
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
type HomeViewMode = 'bento' | 'grid' | 'list';

const MOBILE_TOOL_STORAGE_KEY = 'ad_rusty_mobile_active_tool_v1';
const HOME_VIEW_MODE_STORAGE_KEY = 'ad_rusty_mobile_home_view_v1';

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
  gallery: 'Gallery',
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

function readSavedHomeViewMode(): HomeViewMode {
  try {
    const val = localStorage.getItem(HOME_VIEW_MODE_STORAGE_KEY);
    if (val === 'bento' || val === 'grid' || val === 'list') return val;
  } catch {
    // Ignore
  }
  return 'bento';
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
      <div className="h-dvh w-full bg-[#09090B]">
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
    const usesBuiltInSheet = activeTool === 'touchpad' || activeTool === 'apps';

    return (
      <div className="min-h-dvh w-full bg-[#09090B] text-zinc-100 flex flex-col overflow-x-hidden">
        <header className="sticky top-0 z-30 h-[52px] px-3 bg-[#0C0C0F] border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0 no-mobile-select">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setActiveTool(null, false);
              }}
              aria-label="Back to home"
              className="w-10 h-10 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] font-semibold text-white truncate">
              {TOOL_TITLES[activeTool]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Tool menu"
            className="w-10 h-10 rounded-full hover:bg-white/[0.06] text-zinc-300 flex items-center justify-center transition-colors shrink-0"
          >
            <ModernMenuIcon className="w-5 h-5" />
          </button>
        </header>

        <main className="flex-1 px-4 py-4 w-full max-w-full overflow-x-hidden">
          {session.phase === 'error' || session.phase === 'disconnected' ? (
            <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 px-4">
              <p className="text-sm font-semibold text-white">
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
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#18181D] text-xs">
                <span className="text-zinc-400">PC Link</span>
                <span className="text-zinc-200 font-medium truncate max-w-[180px]">
                  {pcPeer ? pcPeer.name : 'Connecting...'}
                </span>
              </div>
              <RustButton
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => {
                  setMenuOpen(false);
                  onOpenScanner();
                }}
              >
                <ScanLine className="w-4 h-4 text-zinc-300" />
                Scan New PC QR
              </RustButton>
              <RustButton
                variant="danger"
                size="md"
                fullWidth
                onClick={() => {
                  setMenuOpen(false);
                  session.disconnectSession();
                  onDisconnect();
                }}
              >
                <Unlink2 className="w-4 h-4" />
                Disconnect PC
              </RustButton>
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
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#18181F] border border-white/[0.1] text-xs font-medium text-white shadow-xl whitespace-nowrap animate-backdrop">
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
      return <GalleryView session={session} selfRole="mobile" />;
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
  onDisconnect?: () => void;
  externalLinkSheetOpen?: boolean;
  onExternalLinkSheetChange?: (open: boolean) => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

const VIEW_MODE_CYCLE: HomeViewMode[] = ['bento', 'grid', 'list'];

const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  connected,
  pcPeer,
  roomId,
  e2eeActive,
  pcLocked,
  onApproveUnlock,
  onSelectTool,
  onOpenScanner,
  onDisconnect,
  externalLinkSheetOpen,
  onExternalLinkSheetChange,
  canInstallPwa,
  onInstallPwa,
}) => {
  const [viewMode, setViewMode] = useState<HomeViewMode>(() => readSavedHomeViewMode());
  const [internalLinkOpen, setInternalLinkOpen] = useState(false);

  const linkSheetOpen = externalLinkSheetOpen ?? internalLinkOpen;
  const setLinkSheetOpen = onExternalLinkSheetChange ?? setInternalLinkOpen;

  const cycleViewMode = () => {
    const idx = VIEW_MODE_CYCLE.indexOf(viewMode);
    const next = VIEW_MODE_CYCLE[(idx + 1) % VIEW_MODE_CYCLE.length];
    setViewMode(next);
    try {
      localStorage.setItem(HOME_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  };

  const viewModeLabel =
    viewMode === 'bento' ? 'Bento view' : viewMode === 'grid' ? 'Grid view' : 'List view';

  const ViewModeIcon =
    viewMode === 'bento' ? LayoutDashboard : viewMode === 'grid' ? LayoutGrid : Rows3;

  return (
    <div className="relative h-dvh w-full bg-[#08080C] text-zinc-100 flex flex-col overflow-hidden no-mobile-select">
      {/* Subtle brilliant ambient radial background glows */}
      <AmbientGlowBackdrop />

      {/* Slim Minimal Top Navbar — Logo mark only on left, View Switcher + Link icon on right */}
      <header className="relative z-20 h-[50px] px-4 flex items-center justify-between gap-2 shrink-0">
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
              className="w-10 h-10 rounded-full hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors active:scale-95"
            >
              <Download className="w-[18px] h-[18px]" strokeWidth={1.9} />
            </button>
          )}

          {/* Layout Mode Switcher (Bento -> Grid -> List) */}
          <button
            type="button"
            onClick={cycleViewMode}
            aria-label={`Switch layout (${viewModeLabel})`}
            title={viewModeLabel}
            className="w-10 h-10 rounded-full hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors active:scale-95"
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
                ? 'bg-[#EA580C]/18 text-[#EA580C] hover:bg-[#EA580C]/26'
                : 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200'
            }`}
          >
            {connected ? (
              <Link2 className="w-[20px] h-[20px]" strokeWidth={2.2} />
            ) : (
              <Unlink2 className="w-[19px] h-[19px]" strokeWidth={1.9} />
            )}
          </button>
        </div>
      </header>

      {/* One-Tap Unlock Strip when PC is Locked */}
      {pcLocked && onApproveUnlock && (
        <div className="relative z-20 mx-3.5 mb-2 px-3.5 py-2 rounded-[12px] surface-card flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium text-white truncate">PC Locked</span>
          <RustButton variant="primary" size="sm" onClick={onApproveUnlock}>
            <Fingerprint className="w-3.5 h-3.5" />
            Unlock
          </RustButton>
        </div>
      )}

      {/* Main Home Canvas — True multi-row Bento fits cleanly above the pinned bottom dock */}
      <main className="relative z-10 flex-1 min-h-0 px-3.5 pt-1 pb-3.5 overflow-y-auto">
        {viewMode === 'bento' && (
          <div className="h-full min-h-[505px] w-full flex flex-col gap-2.5">
            {/* Block 1: Asymmetric 2-Row Bento (Messages spans 2 full rows left; Mirror + Clipboard stacked right) */}
            <div className="grid grid-cols-2 grid-rows-2 gap-2.5 flex-[1.65] min-h-[144px]">
              <GlassToolCard
                toolId="drop"
                variant="tall"
                onClick={() => onSelectTool('drop')}
                className="row-span-2"
              />
              <GlassToolCard
                toolId="mirror"
                variant="compact"
                onClick={() => onSelectTool('mirror')}
              />
              <GlassToolCard
                toolId="clipboard"
                variant="compact"
                onClick={() => onSelectTool('clipboard')}
              />
            </div>

            {/* Block 2: Full-Width Wide Glass Feature Banner (Touchpad) */}
            <GlassToolCard
              toolId="touchpad"
              variant="wide"
              onClick={() => onSelectTool('touchpad')}
              className="flex-[0.82] min-h-[68px] w-full"
            />

            {/* Block 3: Mirrored Asymmetric 2-Row Bento (Audio + Apps stacked left; Gallery spans 2 full rows right) */}
            <div className="grid grid-cols-2 grid-rows-2 gap-2.5 flex-[1.65] min-h-[144px]">
              <GlassToolCard
                toolId="audio"
                variant="compact"
                onClick={() => onSelectTool('audio')}
              />
              <GlassToolCard
                toolId="gallery"
                variant="tall"
                onClick={() => onSelectTool('gallery')}
                className="row-span-2"
              />
              <GlassToolCard
                toolId="apps"
                variant="compact"
                onClick={() => onSelectTool('apps')}
              />
            </div>

            {/* Block 4: Compact Borderless Glass Pair (Processes + Video PiP) */}
            <div className="grid grid-cols-2 gap-2.5 flex-[0.72] min-h-[60px]">
              <GlassToolCard
                toolId="processes"
                variant="compact"
                onClick={() => onSelectTool('processes')}
              />
              <GlassToolCard
                toolId="pip"
                variant="compact"
                onClick={() => onSelectTool('pip')}
              />
            </div>

            {/* Block 5: Compact Security & Preferences Split (Lock + Settings) */}
            <div className="grid grid-cols-2 gap-2.5 flex-[0.68] min-h-[56px]">
              <GlassToolCard
                toolId="lock"
                variant="compact"
                onClick={() => onSelectTool('lock')}
              />
              <GlassToolCard
                toolId="settings"
                variant="compact"
                onClick={() => onSelectTool('settings')}
              />
            </div>
          </div>
        )}

        {viewMode === 'grid' && (
          <div className="grid grid-cols-2 gap-2.5 pb-2">
            {ORDERED_TOOL_IDS.map((toolId) => (
              <GlassToolCard
                key={toolId}
                toolId={toolId}
                variant="grid"
                onClick={() => onSelectTool(toolId)}
              />
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="space-y-2 pb-2">
            {ORDERED_TOOL_IDS.map((toolId) => (
              <GlassToolCard
                key={toolId}
                toolId={toolId}
                variant="list"
                onClick={() => onSelectTool(toolId)}
              />
            ))}
          </div>
        )}
      </main>

      {/* Flex-Pinned Unclipped 5-Slot Bottom Bar: Mirror · Clipboard · [Orange QR] · Messages · Settings */}
      <nav
        aria-label="Mobile Navigation"
        className="relative z-30 shrink-0 h-[64px] pb-[env(safe-area-inset-bottom)] bg-[#0B0C11]/92 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] grid grid-cols-5 items-center px-1.5"
      >
        <button
          type="button"
          onClick={() => onSelectTool('mirror')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors active:scale-95"
        >
          <Smartphone className="w-[19px] h-[19px]" strokeWidth={1.75} />
          <span className="text-[9.5px] font-medium text-zinc-400/45 leading-none">Mirror</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('clipboard')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors active:scale-95"
        >
          <Clipboard className="w-[19px] h-[19px]" strokeWidth={1.75} />
          <span className="text-[9.5px] font-medium text-zinc-400/45 leading-none">Clipboard</span>
        </button>

        {/* Elevated Center Dark-Orange Circular QR Scanner Button */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label="Scan PC QR Code"
            className="-mt-6 w-[52px] h-[52px] rounded-full btn-primary-rust ring-4 ring-[#08080C] flex items-center justify-center active:scale-95 transition-transform"
          >
            <QrCode className="w-[22px] h-[22px] text-white" strokeWidth={2} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTool('drop')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors active:scale-95"
        >
          <MessagesChatIcon className="w-[19px] h-[19px]" strokeWidth={1.75} />
          <span className="text-[9.5px] font-medium text-zinc-400/45 leading-none">Messages</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('settings')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors active:scale-95"
        >
          <Settings className="w-[19px] h-[19px]" strokeWidth={1.75} />
          <span className="text-[9.5px] font-medium text-zinc-400/45 leading-none">Settings</span>
        </button>
      </nav>

      {/* Connected Device Info & Disconnect Bottom Sheet */}
      <ActionSheet
        open={linkSheetOpen}
        onClose={() => setLinkSheetOpen(false)}
        title={connected ? 'Connected Device' : 'Not Linked'}
      >
        <div className="space-y-3">
          {connected && pcPeer ? (
            <>
              <div className="rounded-[13px] bg-[#16171F]/85 backdrop-blur-md p-3.5 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-[10px] bg-[#EA580C]/18 text-[#EA580C] flex items-center justify-center shrink-0">
                      <Link2 className="w-[18px] h-[18px]" strokeWidth={2.2} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{pcPeer.name}</p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {pcPeer.deviceBrand || 'Windows PC'}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-[#EA580C] shrink-0">Linked</span>
                </div>

                <div className="pt-2 border-t border-white/[0.05] grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-zinc-500 block">Session Code</span>
                    <span className="font-mono text-zinc-200 tabular-nums">
                      {roomId || 'Active'}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Encryption</span>
                    <span className="inline-flex items-center gap-1 text-zinc-200">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#EA580C]" />
                      {e2eeActive ? 'E2EE Active' : 'Local LAN'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <RustButton
                  variant="secondary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setLinkSheetOpen(false);
                    onOpenScanner();
                  }}
                >
                  <ScanLine className="w-4 h-4" />
                  Switch PC
                </RustButton>

                {onDisconnect && (
                  <RustButton
                    variant="danger"
                    size="md"
                    fullWidth
                    onClick={() => {
                      setLinkSheetOpen(false);
                      onDisconnect();
                    }}
                  >
                    <Unlink2 className="w-4 h-4" />
                    Disconnect
                  </RustButton>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="rounded-[13px] bg-[#16171F]/85 backdrop-blur-md p-3.5 flex items-center gap-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
                <div className="w-9 h-9 rounded-[10px] bg-white/[0.06] text-zinc-400 flex items-center justify-center shrink-0">
                  <Unlink2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">No PC Connected</p>
                  <p className="text-[11px] text-zinc-500">
                    Scan the QR code on your desktop to link over LAN
                  </p>
                </div>
              </div>

              <RustButton
                variant="primary"
                size="md"
                fullWidth
                onClick={() => {
                  setLinkSheetOpen(false);
                  onOpenScanner();
                }}
              >
                <QrCode className="w-4 h-4" />
                Scan PC QR Code
              </RustButton>
            </>
          )}
        </div>
      </ActionSheet>
    </div>
  );
};
