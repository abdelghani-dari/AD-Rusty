import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  CheckSquare,
  ChevronRight,
  Clipboard,
  Download,
  Fingerprint,
  FolderOpen,
  Home,
  Info,
  Keyboard,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogOut,
  MonitorSmartphone,
  MoreVertical,
  PictureInPicture2,
  Pointer,
  QrCode,
  Radio,
  RotateCcw,
  Rows3,
  ScanLine,
  Settings,
  SlidersHorizontal,
  Tv,
  Unlink2,
  X,
} from 'lucide-react';
import { useRustySession, type RustySessionApi } from '../hooks/useRustySession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  APP_THEMES,
  BENTO_COLS,
  useAppPreferences,
  type BentoTileConfig,
  type CenterNavAction,
  type HomeViewMode,
} from '../hooks/useAppPreferences';
import {
  exitNativeApp,
  isNativeCapacitorApp,
  useBackHandler,
  useRootBackHandler,
} from '../hooks/useBackStack';
import { RemoteFilesProvider, useRemoteFiles } from '../hooks/useRemoteFiles';
import { MirrorStreamProvider, useMirrorStream } from '../hooks/useMirrorStream';
import { AudioRelayProvider } from '../hooks/useAudioRelay';
import { VideoPipProvider } from '../hooks/useVideoPip';
import type { ChatMessage, ClipboardEntry, RoomPeer, WorkspaceTabId } from '../types/rusty';

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_CLIP_ENTRIES: ClipboardEntry[] = [];
import { BrandLogo } from './BrandLogo';
import { ThemedIcon } from './FluentIllustrations';
import { RealisticSnowOverlay } from './RealisticSnowOverlay';
import { FloatingPipWindow } from './FloatingPipWindow';
import { RustButton } from './RustButton';
import { ActionSheet, SheetOptionRow } from './ActionSheet';
import { MobileQrScanner } from './MobileQrScanner';
import { PinUnlockModal } from './PinUnlockModal';
import { StreamDiagnosticsModal } from './StreamDiagnosticsModal';
import { streamDiagnostics } from '../lib/streamEngine';
import {
  ArcSpinner,
  MessagesChatIcon,
  OrangeCheckCircle,
  RefreshArcIcon,
  TabCountBadge,
  TabDotBadge,
} from './CustomIcons';
import {
  AmbientGlowBackdrop,
  GlassToolCard,
  type ResizeEdge,
  type ToolCardId,
} from './GlassToolCard';
import { FloatingUpdateBadge } from './FloatingUpdateBadge';
import { DeviceControlDeck } from './DeviceControlDeck';
import { useSharedUpdater } from '../lib/appVersion';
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
import { NetworkMonitorView } from '../views/NetworkMonitorView';
import { DeviceBoostView } from '../views/DeviceBoostView';
import { HandoffView } from '../views/HandoffView';
import { OtpMirrorView } from '../views/OtpMirrorView';
import { KeyboardView } from '../views/KeyboardView';
import { patchKooraSession, readKooraSession } from '../lib/kooraSession';
const KooraLiveView = React.lazy(() =>
  import('../views/KooraLiveView').then((m) => ({ default: m.KooraLiveView }))
);

class MobileToolErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="w-full max-w-sm mx-auto my-10 rounded-[20px] surface-card p-5 space-y-3 text-center">
        <p className="font-display text-sm font-semibold text-[var(--text-primary)]">
          This page hit an error
        </p>
        <p className="text-[11.5px] text-[var(--text-muted)] break-words">
          {this.state.error.message || 'An unexpected rendering issue occurred.'}
        </p>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          className="h-9 px-4 rounded-xl btn-primary-rust text-white text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }
}

const ElasticMobileMain: React.FC<{
  className: string;
  enabled?: boolean;
  children: React.ReactNode;
}> = ({ className, enabled = true, children }) => {
  const scrollRef = useRef<HTMLElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const scroller = scrollRef.current;
    const inner = innerRef.current;
    if (!scroller || !inner) return;

    let startX = 0;
    let startY = 0;
    let edge: 'top' | 'bottom' | null = null;
    let engaged = false;
    let tracking = false;

    const EXCLUDED_SELECTOR =
      '[data-no-pull="true"], [data-no-pull], [data-touchpad="true"], [role="slider"], input, textarea, [role="dialog"], .touch-none';

    const applyY = (y: number, animate: boolean) => {
      inner.style.transition = animate ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      inner.style.transform = Math.abs(y) > 0.2 ? `translate3d(0, ${y.toFixed(1)}px, 0)` : '';
    };

    const onTouchStart = (e: TouchEvent) => {
      tracking = false;
      engaged = false;
      edge = null;
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(EXCLUDED_SELECTOR)) return;
      const atTop = scroller.scrollTop <= 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      if (!atTop && !atBottom) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (!engaged && target?.closest(EXCLUDED_SELECTOR)) {
        tracking = false;
        return;
      }
      const t = e.touches[0];
      const dy = t.clientY - startY;
      const dx = Math.abs(t.clientX - startX);
      const atTop = scroller.scrollTop <= 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;

      if (!engaged) {
        if (Math.abs(dy) < 6 || dx > Math.abs(dy)) return;
        if (dy > 0 && atTop) {
          edge = 'top';
          engaged = true;
          startY = t.clientY;
        } else if (dy < 0 && atBottom) {
          edge = 'bottom';
          engaged = true;
          startY = t.clientY;
        } else {
          return;
        }
      }

      if (edge === 'top' && dy > 0 && atTop) {
        if (e.cancelable) e.preventDefault();
        applyY(66 * (1 - Math.exp(-dy / 165)), false);
      } else if (edge === 'bottom' && dy < 0 && atBottom) {
        if (e.cancelable) e.preventDefault();
        applyY(-66 * (1 - Math.exp(-Math.abs(dy) / 165)), false);
      } else {
        engaged = false;
        edge = null;
        applyY(0, false);
      }
    };

    const onTouchEnd = () => {
      if (engaged) applyY(0, true);
      tracking = false;
      engaged = false;
      edge = null;
    };

    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    scroller.addEventListener('touchend', onTouchEnd, { passive: true });
    scroller.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
      scroller.removeEventListener('touchend', onTouchEnd);
      scroller.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [enabled]);

  return (
    <main ref={scrollRef} className={className}>
      <div
        ref={innerRef}
        className={
          enabled
            ? 'w-full min-h-full will-change-transform'
            : 'w-full h-full min-h-0 flex flex-col'
        }
      >
        {children}
      </div>
    </main>
  );
};

interface MobileKooraDetailHeader {
  active: boolean;
  title: string;
  onBack: () => void;
}
import { LiveBridgeToasts } from './LiveBridgeToasts';
import { BiometricLockOverlay } from './BiometricLockOverlay';
import { DisconnectConfirmDialog } from './DisconnectConfirmDialog';
import { useBoostUnreadDot } from '../lib/boostStore';
import {
  checkBiometricAvailable,
  getAndroidNativeBridge,
  getBiometricAppLockEnabled,
  promptNativeBiometric,
} from '../lib/nativePermissions';

export type MobileToolId = Exclude<WorkspaceTabId, 'connect'>;

const MOBILE_TOOL_STORAGE_KEY = 'ad_rusty_mobile_active_tool_v1';
const BENTO_GAP_PX = 8;

interface MobileCompanionShellProps {
  pair: { roomId: string; token: string; serverOrigin?: string; pairNonce?: number } | null;
  initialTool?: MobileToolId | null;
  onPaired: (creds: {
    roomId: string;
    token: string;
    tab?: WorkspaceTabId;
    serverOrigin?: string;
  }) => void;
  onClearPair: () => void;
  onReplayWalkthrough?: () => void;
}

const TOOL_TITLES: Record<MobileToolId, string> = {
  drop: 'Messages',
  clipboard: 'Clipboard',
  handoff: 'Handoff',
  otp: 'OTP & 2FA',
  touchpad: 'Touchpad',
  keyboard: 'Keyboard',
  audio: 'Audio',
  apps: 'Apps',
  processes: 'Processes',
  pip: 'Video PiP',
  mirror: 'Mirror',
  gallery: 'Files & Gallery',
  network: 'Network',
  boost: 'Boost & Clean',
  koora: 'Koora Live',
  lock: 'Lock',
  settings: 'Settings',
};

const DEFAULT_ANDROID_APK_URL =
  'https://github.com/abdelghani-dari/AD-Rusty/releases/latest/download/AD-Rusty.apk';

const CENTER_ACTION_ICON: Record<
  CenterNavAction,
  { Icon: React.FC<{ className?: string; strokeWidth?: number }>; label: string }
> = {
  home: { Icon: Home, label: 'Home' },
  touchpad: { Icon: Pointer, label: 'Touchpad' },
  keyboard: { Icon: Keyboard, label: 'Keyboard' },
  koora: { Icon: Tv, label: 'Koora Live' },
  gallery: { Icon: FolderOpen, label: 'Files' },
  pip: { Icon: PictureInPicture2, label: 'Video PiP' },
  audio: { Icon: SlidersHorizontal, label: 'Audio' },
  apps: { Icon: LayoutGrid, label: 'Apps' },
  processes: { Icon: Activity, label: 'Processes' },
  lock: { Icon: Fingerprint, label: 'Lock' },
};

function readSavedMobileTool(): MobileToolId | null {
  try {
    const val = (localStorage.getItem(MOBILE_TOOL_STORAGE_KEY) ||
      sessionStorage.getItem(MOBILE_TOOL_STORAGE_KEY)) as MobileToolId | null;
    if (val && val in TOOL_TITLES) return val;
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Pull-to-refresh is enabled ONLY inside the compiled native Android Capacitor APK,
 * NEVER in mobile web browsers or web-installed PWAs.
 */
function isNativeCapacitorApk(): boolean {
  return isNativeCapacitorApp();
}

const PhoneLockShield: React.FC<{ onUnlock: () => void; pcName?: string }> = ({
  onUnlock,
  pcName,
}) => (
  <div className="fixed inset-0 z-[90] bg-black/92 backdrop-blur-xl flex flex-col items-center justify-center px-6 text-center select-none animate-backdrop">
    <div className="w-16 h-16 rounded-[20px] bg-white/[0.06] border border-white/[0.1] flex items-center justify-center mb-5 text-white">
      <Lock className="w-7 h-7" strokeWidth={1.8} />
    </div>
    <h2 className="font-display text-xl font-semibold text-white tracking-tight">Phone Locked</h2>
    <p className="text-xs text-zinc-400 mt-1.5 max-w-[240px]">
      {pcName ? `Locked remotely by ${pcName}` : 'Locked remotely from your linked PC'}
    </p>
    <div className="mt-7 w-full max-w-[220px]">
      <RustButton variant="primary" size="md" fullWidth onClick={onUnlock}>
        <Fingerprint className="w-4 h-4" />
        Unlock Phone
      </RustButton>
    </div>
  </div>
);

const UnpairedRootBackGuard: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  useRootBackHandler(onBack);
  return null;
};

export const MobileCompanionShell: React.FC<MobileCompanionShellProps> = ({
  pair,
  initialTool = null,
  onPaired,
  onClearPair,
  onReplayWalkthrough,
}) => {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingTool, setPendingTool] = useState<MobileToolId | null>(null);
  const [unpairedSettingsOpen, setUnpairedSettingsOpen] = useState(false);
  const [unpairedKooraOpen, setUnpairedKooraOpen] = useState(() => initialTool === 'koora');
  const [unpairedBoostOpen, setUnpairedBoostOpen] = useState(() => initialTool === 'boost');
  const [unpairedDiagOpen, setUnpairedDiagOpen] = useState(false);
  const unpairedDiagSnap = useSyncExternalStore(
    streamDiagnostics.subscribe,
    streamDiagnostics.getSnapshot,
    streamDiagnostics.getSnapshot
  );
  const [unpairedKooraSubTab, setUnpairedKooraSubTabState] = useState<'channels' | 'matches'>(
    () => readKooraSession().subTab
  );
  const setUnpairedKooraSubTab = useCallback((next: 'channels' | 'matches') => {
    setUnpairedKooraSubTabState(next);
    patchKooraSession({ subTab: next });
  }, []);
  const [unpairedKooraDetail, setUnpairedKooraDetail] = useState<MobileKooraDetailHeader | null>(null);
  const [unpairedExitToast, setUnpairedExitToast] = useState(false);
  const lastUnpairedBackRef = useRef<number>(0);
  const pwa = usePWAInstall();
  const updater = useSharedUpdater('mobile');
  const { snowMode } = useAppPreferences();

  // Hardware Back closes scanner overlay first
  useBackHandler(scannerOpen, () => {
    setPendingTool(null);
    setScannerOpen(false);
  });

  // Hardware Back closes offline Settings, Koora Live, or Boost & Clean screen when unpaired
  useBackHandler(
    !pair && (unpairedSettingsOpen || unpairedKooraOpen || unpairedBoostOpen) && !scannerOpen,
    () => {
      setUnpairedSettingsOpen(false);
      setUnpairedKooraOpen(false);
      setUnpairedBoostOpen(false);
    }
  );

  const handleUnpairedRootBack = useCallback(() => {
    const now = Date.now();
    if (now - lastUnpairedBackRef.current < 2000) {
      exitNativeApp();
      return;
    }
    lastUnpairedBackRef.current = now;
    setUnpairedExitToast(true);
    window.setTimeout(() => setUnpairedExitToast(false), 2000);
    if (!isNativeCapacitorApk()) {
      try {
        window.history.pushState({ adRustyGuard: 'home' }, '');
      } catch {
        // Ignore
      }
    }
  }, []);

  const handlePairedFromScanner = (creds: {
    roomId: string;
    token: string;
    tab?: WorkspaceTabId;
    serverOrigin?: string;
  }) => {
    setScannerOpen(false);
    setUnpairedSettingsOpen(false);
    setUnpairedKooraOpen(false);
    setUnpairedBoostOpen(false);
    const targetTab =
      creds.tab && creds.tab !== 'connect' ? creds.tab : pendingTool || undefined;
    setPendingTool(null);
    onPaired({
      roomId: creds.roomId,
      token: creds.token,
      tab: targetTab,
      serverOrigin: creds.serverOrigin,
    });
  };

  if (pair) {
    return (
      <>
        <BiometricLockOverlay />
        <PairedMobileWorkspace
          pair={pair}
          initialTool={initialTool ?? readSavedMobileTool()}
          onOpenScanner={() => {
            setPendingTool(null);
            setScannerOpen(true);
          }}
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

  if (unpairedSettingsOpen) {
    return (
      <div
        key="tool-settings-unpaired"
        className="h-full w-full app-canvas flex flex-col overflow-hidden section-transition"
      >
        <header className="shrink-0 z-30 mobile-status-safe-top app-header rounded-b-[18px] no-mobile-select">
          <div className="h-[52px] px-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setUnpairedSettingsOpen(false)}
                aria-label="Back to home"
                className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-display text-[15px] font-semibold truncate">Settings</h1>
            </div>
          </div>
        </header>

        <ElasticMobileMain className="flex-1 min-h-0 px-2.5 py-3 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar">
          <SettingsView
            selfRole="mobile"
            pwa={pwa}
            onReplayWalkthrough={onReplayWalkthrough}
            onOpenConnectQr={() => {
              setPendingTool(null);
              setScannerOpen(true);
            }}
          />
        </ElasticMobileMain>

        {scannerOpen && (
          <MobileQrScanner
            onPaired={handlePairedFromScanner}
            onClose={() => {
              setPendingTool(null);
              setScannerOpen(false);
            }}
          />
        )}
        <RealisticSnowOverlay enabled={snowMode} />
        <BiometricLockOverlay />
      </div>
    );
  }

  if (unpairedKooraOpen) {
    return (
      <div
        key="tool-koora-unpaired"
        className="h-dvh w-full app-canvas flex flex-col overflow-hidden section-transition"
      >
        <header className="shrink-0 z-30 mobile-status-safe-top app-header rounded-b-[18px] no-mobile-select">
          <div className="h-[52px] px-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => {
                  if (unpairedKooraDetail?.active) {
                    unpairedKooraDetail.onBack();
                  } else {
                    setUnpairedKooraOpen(false);
                  }
                }}
                aria-label={unpairedKooraDetail?.active ? 'Back to list' : 'Back to home'}
                className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-display text-[15px] font-semibold truncate">
                {unpairedKooraDetail?.active ? unpairedKooraDetail.title : 'Koora Live'}
              </h1>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!unpairedKooraDetail?.active && (
                <div
                  data-snow-frost="tab"
                  className="tab-tray-specular h-9 p-1 rounded-xl inline-flex items-center gap-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setUnpairedKooraSubTab('matches')}
                    className={`h-7 px-2.5 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors ${
                      unpairedKooraSubTab === 'matches'
                        ? 'frost-tab-active'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Matches
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnpairedKooraSubTab('channels')}
                    className={`h-7 px-2.5 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors ${
                      unpairedKooraSubTab === 'channels'
                        ? 'frost-tab-active'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Channels
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setUnpairedDiagOpen(true)}
                aria-label="Stream error & info"
                className="relative w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
              >
                <Info className="w-5 h-5" strokeWidth={2.2} />
                {unpairedDiagSnap.lastError && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[var(--bg-surface)]" />
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 min-h-0 px-2.5 pt-2 pb-0 w-full max-w-full flex flex-col overflow-hidden">
          <React.Suspense
            fallback={
              <div className="flex items-center justify-center py-20">
                <ArcSpinner size={24} className="text-[var(--accent-core)]" />
              </div>
            }
          >
            <KooraLiveView
              selfRole="mobile"
              activeSubTab={unpairedKooraSubTab}
              onChangeSubTab={setUnpairedKooraSubTab}
              onMobileDetailStateChange={setUnpairedKooraDetail}
            />
          </React.Suspense>
        </main>

        {scannerOpen && (
          <MobileQrScanner
            onPaired={handlePairedFromScanner}
            onClose={() => {
              setPendingTool(null);
              setScannerOpen(false);
            }}
          />
        )}
        <StreamDiagnosticsModal
          open={unpairedDiagOpen}
          onClose={() => setUnpairedDiagOpen(false)}
        />
        <RealisticSnowOverlay enabled={snowMode} />
        <BiometricLockOverlay />
      </div>
    );
  }

  if (unpairedBoostOpen) {
    return (
      <div
        key="tool-boost-unpaired"
        className="h-full w-full app-canvas flex flex-col overflow-hidden section-transition"
      >
        <header
          data-snow-frost="header"
          className="shrink-0 z-30 mobile-status-safe-top app-header rounded-b-[18px] no-mobile-select"
        >
          <div className="h-[52px] px-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setUnpairedBoostOpen(false)}
                aria-label="Back to home"
                className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-display text-[15px] font-semibold truncate">
                Boost &amp; Clean
              </h1>
            </div>
          </div>
        </header>

        <ElasticMobileMain className="flex-1 min-h-0 px-2.5 py-3 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar">
          <DeviceBoostView selfRole="mobile" />
        </ElasticMobileMain>

        <RealisticSnowOverlay enabled={snowMode} />
        <BiometricLockOverlay />
      </div>
    );
  }

  const unpairedBadges: MobileBadgeState = {
    messagesCount: 0,
    dots: {
      settings: Boolean(updater.info?.updateAvailable),
    },
  };

  return (
    <>
      <BiometricLockOverlay />
      <UnpairedRootBackGuard onBack={handleUnpairedRootBack} />
      <MobileHomeView
        connected={false}
        pcPeer={undefined}
        roomId={null}
        e2eeActive={false}
        pcLocked={false}
        badges={unpairedBadges}
        onSelectTool={(toolId) => {
          if (toolId === 'settings') {
            setUnpairedSettingsOpen(true);
            return;
          }
          if (toolId === 'koora') {
            setUnpairedKooraOpen(true);
            return;
          }
          if (toolId === 'boost') {
            setUnpairedBoostOpen(true);
            return;
          }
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
      {isNativeCapacitorApk() && !scannerOpen && !unpairedSettingsOpen && !unpairedKooraOpen && !unpairedBoostOpen && (
        <FloatingUpdateBadge
          updater={updater}
          positionClass="fixed bottom-[78px] right-3.5 z-40"
        />
      )}
      {scannerOpen && (
        <MobileQrScanner
          onPaired={handlePairedFromScanner}
          onClose={() => {
            setPendingTool(null);
            setScannerOpen(false);
          }}
          promptHint={pendingTool ? `Scan PC QR to open ${TOOL_TITLES[pendingTool]}` : undefined}
        />
      )}
      {unpairedExitToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium shadow-xl whitespace-nowrap animate-backdrop">
          Press back again to exit
        </div>
      )}
      <RealisticSnowOverlay enabled={snowMode} />
    </>
  );
};

interface PairedMobileWorkspaceProps {
  pair: { roomId: string; token: string; serverOrigin?: string; pairNonce?: number };
  initialTool: MobileToolId | null;
  onOpenScanner: () => void;
  onDisconnect: () => void;
  pwa: ReturnType<typeof usePWAInstall>;
  onReplayWalkthrough?: () => void;
}

const PairedMobileWorkspace: React.FC<PairedMobileWorkspaceProps> = (props) => {
  const session = useRustySession('mobile', props.pair);

  if (session.phase === 'pin_required') {
    return (
      <PinUnlockModal
        roomId={props.pair.roomId}
        onSubmitPin={session.submitPairingPin}
        onCancel={props.onDisconnect}
      />
    );
  }

  return (
    <RemoteFilesProvider session={session} selfRole="mobile">
      <MirrorStreamProvider session={session} selfRole="mobile">
        <AudioRelayProvider session={session} selfRole="mobile">
          <VideoPipProvider session={session} selfRole="mobile">
            <PairedMobileWorkspaceInner {...props} session={session} />
          </VideoPipProvider>
        </AudioRelayProvider>
      </MirrorStreamProvider>
    </RemoteFilesProvider>
  );
};

interface MobileBadgeState {
  messagesCount: number;
  dots: Partial<Record<ToolCardId, boolean>>;
}

const PairedMobileWorkspaceInner: React.FC<
  PairedMobileWorkspaceProps & { session: RustySessionApi }
> = ({
  pair,
  initialTool,
  onOpenScanner,
  onDisconnect,
  pwa,
  onReplayWalkthrough,
  session,
}) => {
  const [activeTool, setActiveToolState] = useState<MobileToolId | null>(initialTool);
  const [menuOpen, setMenuOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [exitToast, setExitToast] = useState(false);
  const [kooraSubTab, setKooraSubTabState] = useState<'channels' | 'matches'>(
    () => readKooraSession().subTab
  );
  const setKooraSubTab = useCallback((next: 'channels' | 'matches') => {
    setKooraSubTabState(next);
    patchKooraSession({ subTab: next });
  }, []);
  const [kooraMobileDetail, setKooraMobileDetail] = useState<MobileKooraDetailHeader | null>(null);
  const [streamDiagOpen, setStreamDiagOpen] = useState(false);
  const streamDiagSnap = useSyncExternalStore(
    streamDiagnostics.subscribe,
    streamDiagnostics.getSnapshot,
    streamDiagnostics.getSnapshot
  );

  const remoteFiles = useRemoteFiles();
  const mirror = useMirrorStream();
  const updater = useSharedUpdater('mobile');
  const { showMessageNotifications, showMessagePreviewInNotification } = useAppPreferences();

  // Track unread incoming PC messages & clipboard updates while outside those tools
  const [lastSeenChatTs, setLastSeenChatTs] = useState<number>(() => Date.now());
  const [lastSeenClipTs, setLastSeenClipTs] = useState<number>(() => Date.now());

  const lastBackHomeTsRef = useRef<number>(0);
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;

  const peers = session.state?.peers ?? [];
  const pcPeer = peers.find((p) => p.role === 'pc');
  const rawConnected =
    (session.phase === 'connected' || session.phase === 'reconnecting') && Boolean(pcPeer);
  const [connected, setConnected] = useState<boolean>(rawConnected);

  // Sticky connection state: never flickers disconnected during brief peer hiccups or transient reconnects
  useEffect(() => {
    if (rawConnected) {
      setConnected(true);
      return;
    }
    if (
      session.phase === 'disconnected' ||
      session.phase === 'error' ||
      session.phase === 'pin_required'
    ) {
      setConnected(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setConnected(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [rawConnected, session.phase]);
  const pcLocked = Boolean(session.state?.proximity.locked);
  const phoneLocked = Boolean(session.state?.proximity.phoneLocked);
  const { snowMode } = useAppPreferences();

  const messages = session.state?.messages ?? EMPTY_MESSAGES;
  const clipEntries = session.state?.clipboard.entries ?? EMPTY_CLIP_ENTRIES;
  const latestMsgTs = useMemo(
    () => messages.reduce((acc, m) => Math.max(acc, m.createdAt), 0),
    [messages]
  );
  const latestClipTs = useMemo(
    () => clipEntries.reduce((acc, c) => Math.max(acc, c.createdAt), 0),
    [clipEntries]
  );

  useEffect(() => {
    if (activeTool === 'drop') {
      setLastSeenChatTs((prev) => {
        const next = Math.max(prev, latestMsgTs, Date.now());
        return next > prev ? next : prev;
      });
    }
  }, [activeTool, latestMsgTs]);

  useEffect(() => {
    if (activeTool === 'clipboard') {
      setLastSeenClipTs((prev) => {
        const next = Math.max(prev, latestClipTs, Date.now());
        return next > prev ? next : prev;
      });
    }
  }, [activeTool, latestClipTs]);

  const boostUnreadDot = useBoostUnreadDot();

  const badges = useMemo<MobileBadgeState>(() => {
    const unreadMsgs =
      activeTool === 'drop'
        ? 0
        : messages.filter((m) => m.senderRole === 'pc' && m.createdAt > lastSeenChatTs).length;
    const hasNewClip =
      activeTool !== 'clipboard' &&
      clipEntries.some((c) => c.sourceRole === 'pc' && c.createdAt > lastSeenClipTs);
    return {
      messagesCount: unreadMsgs,
      dots: {
        clipboard: hasNewClip,
        gallery: activeTool !== 'gallery' && remoteFiles.hasPendingRequest,
        mirror: activeTool !== 'mirror' && mirror.active,
        boost: activeTool !== 'boost' && boostUnreadDot,
        lock:
          activeTool !== 'lock' &&
          (pcLocked || Boolean(session.state?.proximity.unlockRequestPending)),
        settings: activeTool !== 'settings' && Boolean(updater.info?.updateAvailable),
      },
    };
  }, [
    activeTool,
    messages,
    lastSeenChatTs,
    clipEntries,
    lastSeenClipTs,
    remoteFiles.hasPendingRequest,
    mirror.active,
    boostUnreadDot,
    pcLocked,
    session.state?.proximity.unlockRequestPending,
    updater.info?.updateAvailable,
  ]);

  // Sync WhatsApp-style home-screen app icon badge count (strictly unread messages) + subtle dot for pending actions
  const prevNotifiedMsgIdRef = useRef<string | null>(null);
  useEffect(() => {
    const bridge = getAndroidNativeBridge();
    if (!bridge) return;
    const hasPendingAction = Boolean(
      badges.dots.gallery || badges.dots.lock || badges.dots.settings
    );
    try {
      bridge.setAppBadgeCount?.(badges.messagesCount, hasPendingAction);
    } catch {
      // Older APK without launcher badge bridge
    }
  }, [badges.messagesCount, badges.dots.gallery, badges.dots.lock, badges.dots.settings]);

  // Post native Android notification with AD Rusty app icon when a new PC message arrives outside Messages
  useEffect(() => {
    const bridge = getAndroidNativeBridge();
    if (!bridge?.showIncomingMessageNotification || !showMessageNotifications) return;
    const pcMessages = messages.filter(
      (m) => m.senderRole === 'pc' && m.createdAt > lastSeenChatTs
    );
    if (activeTool === 'drop' || pcMessages.length === 0) return;
    const latest = pcMessages[pcMessages.length - 1];
    if (!latest || prevNotifiedMsgIdRef.current === latest.id) return;
    prevNotifiedMsgIdRef.current = latest.id;
    const preview = showMessagePreviewInNotification
      ? latest.text?.trim() ||
        (latest.attachment ? `Sent ${latest.attachment.name}` : 'New message')
      : `${pcMessages.length} new ${pcMessages.length === 1 ? 'message' : 'messages'}`;
    try {
      bridge.showIncomingMessageNotification(
        showMessagePreviewInNotification ? latest.senderName || 'Desktop PC' : 'New message',
        preview.slice(0, 140),
        pcMessages.length
      );
    } catch {
      // Ignore notification error
    }
  }, [
    activeTool,
    lastSeenChatTs,
    messages,
    showMessageNotifications,
    showMessagePreviewInNotification,
  ]);

  // Listen for live OTP / 2FA codes captured by native Android AdRustyNotificationListenerService
  const pushOtpRef = useRef(session.pushOtpNotification);
  pushOtpRef.current = session.pushOtpNotification;
  useEffect(() => {
    const onNativeOtp = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        code?: string;
        sender?: string;
        appName?: string;
        body?: string;
      }>).detail;
      if (!detail || (!detail.code && !detail.body)) return;
      let autoCopy = true;
      try {
        const raw = localStorage.getItem('ad_rusty_otp_autocopy_v1');
        autoCopy = raw === null ? true : raw === '1';
      } catch {
        // Default true
      }
      pushOtpRef.current({
        code: detail.code || undefined,
        sender: detail.sender || 'SMS',
        appName: detail.appName || '2FA',
        body: detail.body || detail.code || '',
        autoCopy,
      });
    };
    window.addEventListener('ad-rusty-native-otp', onNativeOtp);
    return () => window.removeEventListener('ad-rusty-native-otp', onNativeOtp);
  }, []);

  const setActiveTool = useCallback((tool: MobileToolId | null, pushHistory = true) => {
    try {
      (document.activeElement as HTMLElement | null)?.blur?.();
    } catch {
      // Ignore
    }
    setActiveToolState(tool);
    try {
      if (tool) {
        localStorage.setItem(MOBILE_TOOL_STORAGE_KEY, tool);
        sessionStorage.setItem(MOBILE_TOOL_STORAGE_KEY, tool);
      } else {
        localStorage.removeItem(MOBILE_TOOL_STORAGE_KEY);
        sessionStorage.removeItem(MOBILE_TOOL_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
    if (tool && pushHistory && !isNativeCapacitorApk()) {
      window.history.pushState({ adRustyTool: tool }, '');
    }
  }, []);

  // Unified native Android + browser root Back handler (only runs when no overlay/Edit Mode consumed Back)
  useRootBackHandler(() => {
    if (activeToolRef.current !== null) {
      setMenuOpen(false);
      setActiveTool(null, false);
      if (!isNativeCapacitorApk()) {
        try {
          window.history.pushState({ adRustyGuard: 'home' }, '');
        } catch {
          // Ignore
        }
      }
      return;
    }

    const now = Date.now();
    if (now - lastBackHomeTsRef.current < 2000) {
      exitNativeApp();
      return;
    }
    lastBackHomeTsRef.current = now;
    setExitToast(true);
    window.setTimeout(() => setExitToast(false), 2000);
    if (!isNativeCapacitorApk()) {
      try {
        window.history.pushState({ adRustyGuard: 'home' }, '');
      } catch {
        // Ignore
      }
    }
  });

  const usesBuiltInSheet =
    activeTool === 'touchpad' || activeTool === 'apps' || activeTool === 'gallery';

  const handleHomeApproveUnlock = async () => {
    if (getBiometricAppLockEnabled() && checkBiometricAvailable()) {
      const res = await promptNativeBiometric(
        'Unlock Windows PC',
        'Verify your fingerprint to unlock your PC'
      );
      if (!res.ok) return;
    }
    session.approveUnlock('Biometric');
    // Also wake Windows Lock Screen, slide the curtain up, and auto-enter saved password
    try {
      await fetch(`${session.serverOrigin || ''}/api/unlock/trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } catch {
      // Ignore if PC is offline or preview mode
    }
  };

  return (
    <>
      {/* Persistent Home view kept mounted so navigating to tools and pressing Back is instantaneous (0ms) */}
      <div className={activeTool !== null ? 'hidden' : 'contents'}>
        <MobileHomeView
          session={session}
          connected={connected}
          pcPeer={pcPeer}
          roomId={pair.roomId}
          e2eeActive={session.e2eeMode === 'ecdh' || Boolean(session.e2eeFingerprint)}
          pcLocked={pcLocked}
          badges={badges}
          onApproveUnlock={handleHomeApproveUnlock}
          onSelectTool={(toolId) => setActiveTool(toolId, true)}
          onOpenScanner={onOpenScanner}
          onRefreshSession={() => session.refreshSession()}
          onDisconnect={() => setDisconnectConfirmOpen(true)}
          canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
          onInstallPwa={() => void pwa.install()}
          mirrorActive={mirror.active}
        />
      </div>

      {activeTool === 'drop' && (
        <div key="tool-drop" className="fixed inset-0 z-30 app-canvas overflow-hidden">
          <DropChatView
            session={session}
            selfRole="mobile"
            onBack={() => setActiveTool(null, false)}
            onOpenQr={onOpenScanner}
          />
        </div>
      )}

      {activeTool !== null && activeTool !== 'drop' && (
        <div
          key={`tool-${activeTool}`}
          className="h-full w-full app-canvas flex flex-col overflow-hidden section-transition"
        >
          <header className="shrink-0 z-30 mobile-status-safe-top app-header rounded-b-[18px] no-mobile-select">
            <div className="h-[52px] px-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    if (activeTool === 'koora' && kooraMobileDetail?.active) {
                      kooraMobileDetail.onBack();
                      return;
                    }
                    setMenuOpen(false);
                    setActiveTool(null, false);
                  }}
                  aria-label={
                    activeTool === 'koora' && kooraMobileDetail?.active
                      ? 'Back to list'
                      : 'Back to home'
                  }
                  className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h1 className="font-display text-[15px] font-semibold truncate">
                  {activeTool === 'koora' && kooraMobileDetail?.active
                    ? kooraMobileDetail.title
                    : TOOL_TITLES[activeTool]}
                </h1>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeTool === 'koora' && !kooraMobileDetail?.active && (
                  <div
                    data-snow-frost="tab"
                    data-snow-pile="true"
                    className="tab-tray-specular h-9 p-1 rounded-xl inline-flex items-center gap-0.5"
                  >
                    {(isNativeCapacitorApp()
                      ? (['channels', 'matches'] as const)
                      : (['matches', 'channels'] as const)
                    ).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setKooraSubTab(sub)}
                        className={`h-7 px-2.5 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors ${
                          kooraSubTab === sub
                            ? 'frost-tab-active'
                            : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {sub === 'channels' ? 'Channels' : 'Matches'}
                      </button>
                    ))}
                  </div>
                )}

                {!connected && activeTool !== 'koora' && activeTool !== 'boost' && activeTool !== 'settings' && (
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    aria-label="Connect via QR"
                    className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-95"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Connect</span>
                  </button>
                )}

                {activeTool === 'gallery' && remoteFiles.remoteAccessStatus === 'granted' && (
                  <>
                    <button
                      type="button"
                      onClick={() => remoteFiles.setGallerySelectMode((v) => !v)}
                      aria-label={remoteFiles.gallerySelectMode ? 'Cancel selection' : 'Select multiple'}
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                        remoteFiles.gallerySelectMode
                          ? 'bg-[var(--text-primary)]/[0.16] text-[var(--accent-soft)]'
                          : 'hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <CheckSquare className="w-[18px] h-[18px]" strokeWidth={2.1} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        remoteFiles.requestRemoteList(
                          remoteFiles.galleryFilter === 'gallery'
                            ? remoteFiles.remoteDirPath
                              ? `__gallery__:${remoteFiles.remoteDirPath}`
                              : '__gallery__'
                            : remoteFiles.remoteDirPath
                        )
                      }
                      aria-label="Refresh folder"
                      className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
                    >
                      <RefreshArcIcon size={17} spinning={remoteFiles.remoteLoading} />
                    </button>
                  </>
                )}

                {mirror.active && activeTool !== 'mirror' && (
                  <button
                    type="button"
                    onClick={() => setActiveTool('mirror', true)}
                    aria-label="Open live mirror"
                    className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--accent-core)] flex items-center justify-center transition-colors shrink-0"
                  >
                    <MonitorSmartphone className="w-5 h-5" strokeWidth={2.2} />
                  </button>
                )}

                {activeTool === 'koora' && (
                  <button
                    type="button"
                    onClick={() => setStreamDiagOpen(true)}
                    aria-label="Stream error & info"
                    className="relative w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
                  >
                    <Info className="w-5 h-5" strokeWidth={2.2} />
                    {streamDiagSnap.lastError && (
                      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  aria-label="Tool options"
                  className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
                >
                  <MoreVertical className="w-5 h-5" strokeWidth={2.4} />
                </button>
              </div>
            </div>
          </header>

          <ElasticMobileMain
            enabled={activeTool !== 'koora' && activeTool !== 'touchpad'}
            className={`flex-1 min-h-0 w-full max-w-full overflow-x-hidden ${
              activeTool === 'koora'
                ? 'overflow-hidden flex flex-col px-2.5 pt-2 pb-0'
                : activeTool === 'touchpad'
                  ? 'overflow-y-auto no-scrollbar overscroll-none px-2.5 py-3'
                  : 'overflow-y-auto no-scrollbar px-2.5 py-3'
            }`}
          >
            <MobileToolErrorBoundary key={`mob-eb-${activeTool}`}>
              <ActiveToolBody
                tool={activeTool}
                session={session}
                menuOpen={menuOpen}
                onCloseMenu={() => setMenuOpen(false)}
                onOpenMirror={() => setActiveTool('mirror', true)}
                onOpenKeyboard={() => setActiveTool('keyboard', true)}
                onOpenConnectQr={onOpenScanner}
                kooraSubTab={kooraSubTab}
                onChangeKooraSubTab={setKooraSubTab}
                onKooraMobileDetailChange={setKooraMobileDetail}
                pwa={pwa}
                onReplayWalkthrough={onReplayWalkthrough}
              />
            </MobileToolErrorBoundary>
          </ElasticMobileMain>

          {!usesBuiltInSheet && (
            <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Options">
              <div className="space-y-2">
                <SheetOptionRow
                  icon={<ThemedIcon kind="scanQr" size={20} sub fallback={<ScanLine className="w-[18px] h-[18px]" />} />}
                  label={connected ? 'Switch PC via QR' : 'Connect PC via QR'}
                  showChevron
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenScanner();
                  }}
                />
                {connected && (
                  <SheetOptionRow
                    icon={<ThemedIcon kind="disconnect" size={20} sub fallback={<LogOut className="w-[18px] h-[18px]" />} />}
                    label="Disconnect PC"
                    danger
                    onClick={() => {
                      setMenuOpen(false);
                      setDisconnectConfirmOpen(true);
                    }}
                  />
                )}
              </div>
            </ActionSheet>
          )}
        </div>
      )}

      <StreamDiagnosticsModal
        open={streamDiagOpen}
        onClose={() => setStreamDiagOpen(false)}
        onSendToPc={
          connected
            ? (reportText) => {
                void session.sendChatMessage(reportText);
                void session.pushClipboard(reportText);
              }
            : undefined
        }
      />

      {isNativeCapacitorApk() && activeTool !== 'drop' && activeTool !== 'mirror' && activeTool !== 'settings' && (
        <FloatingUpdateBadge
          updater={updater}
          positionClass={
            activeTool === null
              ? mirror.active
                ? 'fixed bottom-[122px] right-3.5 z-40'
                : 'fixed bottom-[78px] right-3.5 z-40'
              : mirror.active
                ? 'fixed bottom-[64px] right-3.5 z-40'
                : 'fixed bottom-5 right-3.5 z-40'
          }
        />
      )}
      {mirror.incomingScreenRequest && activeTool !== 'mirror' && (
        <div className="fixed top-3 inset-x-3 z-50 mobile-status-safe-top">
          <div className="mx-auto max-w-md rounded-2xl surface-elevated px-3.5 py-2.5 shadow-2xl flex items-center gap-3 animate-backdrop">
            <span className="w-9 h-9 rounded-xl bg-[color-mix(in_srgb,var(--accent-core)_16%,transparent)] text-[var(--accent-soft)] flex items-center justify-center shrink-0">
              <MonitorSmartphone className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">PC requested your screen</p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Accept to share your phone live
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTool('mirror', true);
                void mirror.acceptPeerScreenRequest();
              }}
              className="btn-primary-rust h-8 px-3 rounded-lg text-xs font-semibold text-white shrink-0 cursor-pointer"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => mirror.declinePeerScreenRequest()}
              aria-label="Decline screen share"
              className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      {phoneLocked && (
        <PhoneLockShield onUnlock={session.unlockPhone} pcName={pcPeer?.name} />
      )}
      {activeTool === null && exitToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium shadow-xl whitespace-nowrap animate-backdrop">
          Press back again to exit
        </div>
      )}
      <LiveBridgeToasts selfRole="mobile" apiBase={session.serverOrigin} />
      <FloatingPipWindow onExpandToPip={() => setActiveTool('pip', true)} />
      <DisconnectConfirmDialog
        open={disconnectConfirmOpen}
        onClose={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => {
          session.disconnectSession();
          onDisconnect?.();
        }}
        isMobile
        peerName={pcPeer?.name}
      />
      <RealisticSnowOverlay enabled={snowMode} />
    </>
  );
};

const ActiveToolBody: React.FC<{
  tool: Exclude<MobileToolId, 'drop'>;
  session: RustySessionApi;
  menuOpen: boolean;
  onCloseMenu: () => void;
  onOpenMirror: () => void;
  onOpenKeyboard: () => void;
  onOpenConnectQr: () => void;
  kooraSubTab: 'channels' | 'matches';
  onChangeKooraSubTab: (tab: 'channels' | 'matches') => void;
  onKooraMobileDetailChange: (detail: MobileKooraDetailHeader | null) => void;
  pwa: ReturnType<typeof usePWAInstall>;
  onReplayWalkthrough?: () => void;
}> = ({
  tool,
  session,
  menuOpen,
  onCloseMenu,
  onOpenMirror,
  onOpenKeyboard,
  onOpenConnectQr,
  kooraSubTab,
  onChangeKooraSubTab,
  onKooraMobileDetailChange,
  pwa,
  onReplayWalkthrough,
}) => {
  switch (tool) {
    case 'clipboard':
      return <ClipboardView session={session} selfRole="mobile" />;
    case 'handoff':
      return <HandoffView session={session} selfRole="mobile" />;
    case 'otp':
      return <OtpMirrorView session={session} selfRole="mobile" />;
    case 'touchpad':
      return (
        <TouchpadView
          session={session}
          sheetOpen={menuOpen}
          onCloseSheet={onCloseMenu}
          onOpenKeyboard={onOpenKeyboard}
        />
      );
    case 'keyboard':
      return <KeyboardView session={session} selfRole="mobile" />;
    case 'audio':
      return <AudioMixerView session={session} selfRole="mobile" />;
    case 'apps':
      return (
        <AppsLauncherView
          session={session}
          selfRole="mobile"
          sheetOpen={menuOpen}
          onCloseSheet={onCloseMenu}
          onOpenMirror={onOpenMirror}
        />
      );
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
    case 'network':
      return <NetworkMonitorView session={session} />;
    case 'boost':
      return <DeviceBoostView session={session} selfRole="mobile" />;
    case 'koora':
      return (
        <React.Suspense
          fallback={
            <div className="flex items-center justify-center py-20">
              <ArcSpinner size={24} className="text-[var(--accent-core)]" />
            </div>
          }
        >
          <KooraLiveView
            selfRole="mobile"
            apiBase={session.serverOrigin}
            activeSubTab={kooraSubTab}
            onChangeSubTab={onChangeKooraSubTab}
            onMobileDetailStateChange={onKooraMobileDetailChange}
          />
        </React.Suspense>
      );
    case 'lock':
      return <ProximityLockView session={session} selfRole="mobile" />;
    case 'settings':
      return (
        <SettingsView
          session={session}
          selfRole="mobile"
          pwa={pwa}
          onReplayWalkthrough={onReplayWalkthrough}
          onOpenConnectQr={onOpenConnectQr}
        />
      );
  }
};

interface MobileHomeViewProps {
  session?: RustySessionApi;
  connected: boolean;
  pcPeer?: RoomPeer;
  roomId: string | null;
  e2eeActive: boolean;
  pcLocked: boolean;
  badges?: MobileBadgeState;
  onApproveUnlock?: () => void;
  onSelectTool: (tool: MobileToolId) => void;
  onOpenScanner: () => void;
  onRefreshSession?: () => void;
  onDisconnect?: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  mirrorActive?: boolean;
}

const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  session,
  connected,
  pcPeer,
  roomId,
  e2eeActive,
  pcLocked,
  badges,
  onApproveUnlock,
  onSelectTool,
  onOpenScanner,
  onRefreshSession,
  onDisconnect,
  canInstallPwa,
  onInstallPwa,
  mirrorActive,
}) => {
  const {
    appTheme,
    setAppTheme,
    homeViewMode,
    setHomeViewMode,
    bentoLayout,
    reorderBentoCards,
    moveBentoTileTo,
    resizeBentoTile,
    compactBentoLayout,
    resetHomeLayout,
    centerNavAction,
    snowMode,
  } = useAppPreferences();

  const [layoutSheetOpen, setLayoutSheetOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selectedEditId, setSelectedEditId] = useState<ToolCardId | null>(null);
  const [draggingId, setDraggingId] = useState<ToolCardId | null>(null);
  const [liveResize, setLiveResize] = useState<{
    id: ToolCardId;
    edge: ResizeEdge;
    dx: number;
    dy: number;
    origWidth: number;
    origHeight: number;
    targetCol: number;
    targetRow: number;
    targetColSpan: number;
    targetRowSpan: number;
  } | null>(null);
  const [dropTargetId, setDropTargetId] = useState<ToolCardId | null>(null);
  const [androidApkUrl, setAndroidApkUrl] = useState<string>(DEFAULT_ANDROID_APK_URL);

  // Dynamic 12-column square cell measurement (row height === col width)
  const bentoGridRef = useRef<HTMLDivElement | null>(null);
  const [cellSize, setCellSize] = useState<number>(24);

  // FLIP animation refs for butter-smooth iOS-style reflow on resize & drag reorder
  const tileElementsRef = useRef<Map<ToolCardId, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<ToolCardId, DOMRect>>(new Map());

  const captureTileRects = useCallback(() => {
    const map = new Map<ToolCardId, DOMRect>();
    for (const [id, el] of tileElementsRef.current.entries()) {
      if (el) map.set(id, el.getBoundingClientRect());
    }
    prevRectsRef.current = map;
  }, []);

  useEffect(() => {
    const el = bentoGridRef.current;
    if (!el) return;
    const measure = () => {
      const width = el.clientWidth;
      if (width > 0) {
        const size = Math.max(18, (width - BENTO_GAP_PX * 11) / 12);
        setCellSize(size);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [homeViewMode]);

  // Pull-to-refresh ONLY inside compiled native Capacitor APK (disabled on web & web-installed PWA)
  const isNativeApk = useMemo(() => isNativeCapacitorApk(), []);

  useEffect(() => {
    if (isNativeApk) return;
    fetch('/api/releases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.androidApkUrl) setAndroidApkUrl(data.androidApkUrl);
      })
      .catch(() => {});
  }, [isNativeApk]);

  // Hardware Back exits Home Edit Mode first
  useBackHandler(editMode, () => {
    setEditMode(false);
    setSelectedEditId(null);
  });

  const [refreshing, setRefreshing] = useState(false);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const pullContentRef = useRef<HTMLDivElement | null>(null);
  const pullSpinnerWrapRef = useRef<HTMLDivElement | null>(null);
  const pullSpinnerIconRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const pullStartXRef = useRef<number | null>(null);
  const pullEngagedRef = useRef<boolean>(false);
  const pullOffsetRef = useRef<number>(0);
  const pullThresholdHitRef = useRef<boolean>(false);
  const pullRafRef = useRef<number | null>(null);

  // Smooth direct-manipulation drag (finger-centered) & 4-edge anchored 2D widget resize refs
  const longPressRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const bentoLayoutRef = useRef(bentoLayout);
  bentoLayoutRef.current = bentoLayout;
  const cellSizeRef = useRef(cellSize);
  cellSizeRef.current = cellSize;
  const homeViewModeRef = useRef(homeViewMode);
  homeViewModeRef.current = homeViewMode;
  const moveBentoTileToRef = useRef(moveBentoTileTo);
  moveBentoTileToRef.current = moveBentoTileTo;
  const reorderBentoCardsRef = useRef(reorderBentoCards);
  reorderBentoCardsRef.current = reorderBentoCards;
  const compactBentoLayoutRef = useRef(compactBentoLayout);
  compactBentoLayoutRef.current = compactBentoLayout;

  const dragSessionRef = useRef<{
    id: ToolCardId;
    pointerId: number;
    grabOffsetX: number;
    grabOffsetY: number;
    lastPointerX: number;
    lastPointerY: number;
    lastSwapAt: number;
    moved: boolean;
    enteredFromLongPress: boolean;
  } | null>(null);
  const resizeStateRef = useRef<{
    id: ToolCardId;
    edge: ResizeEdge;
    startX: number;
    startY: number;
    origCol: number;
    origRow: number;
    origColSpan: number;
    origRowSpan: number;
    lastCol: number;
    lastRow: number;
    lastColSpan: number;
    lastRowSpan: number;
  } | null>(null);

  const applyDraggedTileTransform = useCallback(
    (drag: NonNullable<typeof dragSessionRef.current>) => {
      const dragEl = tileElementsRef.current.get(drag.id);
      if (!dragEl) return;

      if (homeViewModeRef.current === 'bento' && bentoGridRef.current) {
        const gridRect = bentoGridRef.current.getBoundingClientRect();
        const unitStep = cellSizeRef.current + BENTO_GAP_PX;
        const tile = bentoLayoutRef.current.find((t) => t.id === drag.id);
        if (!tile) return;
        const naturalLeft = tile.col * unitStep;
        const naturalTop = tile.row * unitStep;
        const desiredLeft = drag.lastPointerX - drag.grabOffsetX - gridRect.left;
        const desiredTop = drag.lastPointerY - drag.grabOffsetY - gridRect.top;
        dragEl.style.transition = 'none';
        dragEl.style.transform = `translate3d(${desiredLeft - naturalLeft}px, ${desiredTop - naturalTop}px, 0) scale(1.03)`;
      } else {
        const prevTransform = dragEl.style.transform;
        dragEl.style.transform = 'none';
        const naturalRect = dragEl.getBoundingClientRect();
        dragEl.style.transform = prevTransform;
        const dx = drag.lastPointerX - drag.grabOffsetX - naturalRect.left;
        const dy = drag.lastPointerY - drag.grabOffsetY - naturalRect.top;
        dragEl.style.transition = 'none';
        dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.03)`;
      }
    },
    []
  );

  // FLIP layout animation: smoothly glides every affected tile (including dropped card!) into its exact slot with zero stuck transforms
  useLayoutEffect(() => {
    const prevMap = prevRectsRef.current;
    const drag = dragSessionRef.current;

    if (drag) {
      applyDraggedTileTransform(drag);
    }

    for (const [id, el] of tileElementsRef.current.entries()) {
      if (!el) continue;

      if ((drag && drag.id === id) || liveResize?.id === id) {
        continue;
      }

      // CRITICAL: always clear any imperative drag transform BEFORE measuring the settled slot rect,
      // otherwise dropped cards keep their floating translate3d(...) and stack on top of other cards!
      el.style.transition = 'none';
      el.style.transform = '';
      el.style.transformOrigin = '';

      const prev = prevMap.get(id);
      if (!prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      const sx = next.width > 0 ? prev.width / next.width : 1;
      const sy = next.height > 0 ? prev.height / next.height : 1;

      if (
        Math.abs(dx) < 0.5 &&
        Math.abs(dy) < 0.5 &&
        Math.abs(sx - 1) < 0.01 &&
        Math.abs(sy - 1) < 0.01
      ) {
        continue;
      }

      el.style.transformOrigin = 'top left';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      void el.offsetWidth;
      el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0px, 0px, 0) scale(1, 1)';

      const clearAfter = () => {
        if (dragSessionRef.current?.id === id) return;
        el.style.transition = '';
        el.style.transform = '';
        el.style.transformOrigin = '';
      };
      const onEnd = (ev: TransitionEvent) => {
        if (ev.target !== el || ev.propertyName !== 'transform') return;
        el.removeEventListener('transitionend', onEnd);
        clearAfter();
      };
      el.addEventListener('transitionend', onEnd);
      window.setTimeout(() => {
        el.removeEventListener('transitionend', onEnd);
        clearAfter();
      }, 310);
    }

    prevRectsRef.current = new Map();
  }, [bentoLayout, draggingId, homeViewMode, liveResize?.id, applyDraggedTileTransform]);

  const getTileBadgeProps = (toolId: ToolCardId) => ({
    badgeCount: toolId === 'drop' ? badges?.messagesCount ?? 0 : undefined,
    showBadgeDot: toolId !== 'drop' ? Boolean(badges?.dots[toolId]) : false,
  });

  const clearLongPress = useCallback(() => {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    longPressOriginRef.current = null;
  }, []);

  const finishActiveDrag = useCallback(() => {
    clearLongPress();
    const drag = dragSessionRef.current;
    if (!drag) return;

    const didMove = drag.moved;
    const draggedId = drag.id;
    const fromLongPress = drag.enteredFromLongPress;

    captureTileRects();
    dragSessionRef.current = null;
    setDraggingId(null);
    setDropTargetId(null);

    // Only show resize handles on a separate tap in Edit Mode (never after a hold-to-drag reposition)
    if (!didMove && !fromLongPress) {
      setSelectedEditId(draggedId);
    } else if (didMove) {
      setSelectedEditId(null);
    }

    if (homeViewModeRef.current === 'bento') {
      compactBentoLayoutRef.current();
    }
  }, [captureTileRects, clearLongPress]);

  const handleGlobalDragMove = useCallback(
    (clientX: number, clientY: number, pointerId: number) => {
      if (longPressOriginRef.current && longPressRef.current && longPressOriginRef.current.pointerId === pointerId) {
        const dist = Math.hypot(
          clientX - longPressOriginRef.current.x,
          clientY - longPressOriginRef.current.y
        );
        if (dist > 12) clearLongPress();
      }

      const drag = dragSessionRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      drag.lastPointerX = clientX;
      drag.lastPointerY = clientY;

      // Auto-scroll home container gently near top/bottom viewport edges while dragging
      const scroller = mainScrollRef.current;
      if (scroller) {
        const sRect = scroller.getBoundingClientRect();
        if (clientY < sRect.top + 64) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - 8);
        } else if (clientY > sRect.bottom - 64) {
          scroller.scrollTop += 8;
        }
      }

      if (homeViewModeRef.current === 'bento' && bentoGridRef.current) {
        const gridRect = bentoGridRef.current.getBoundingClientRect();
        const cs = cellSizeRef.current;
        const unitStep = cs + BENTO_GAP_PX;
        const desiredLeft = clientX - drag.grabOffsetX - gridRect.left;
        const desiredTop = clientY - drag.grabOffsetY - gridRect.top;
        const layout = bentoLayoutRef.current;
        const currentTile = layout.find((t) => t.id === drag.id);

        if (currentTile) {
          const naturalLeft = currentTile.col * unitStep;
          const naturalTop = currentTile.row * unitStep;
          if (Math.abs(desiredLeft - naturalLeft) > 5 || Math.abs(desiredTop - naturalTop) > 5) {
            drag.moved = true;
          }

          const dragEl = tileElementsRef.current.get(drag.id);
          if (dragEl) {
            dragEl.style.transition = 'none';
            dragEl.style.transform = `translate3d(${desiredLeft - naturalLeft}px, ${desiredTop - naturalTop}px, 0) scale(1.03)`;
          }

          const now = performance.now();
          if (drag.moved && now - drag.lastSwapAt > 55) {
            const tileWidthPx =
              currentTile.colSpan * cs + (currentTile.colSpan - 1) * BENTO_GAP_PX;
            const tileHeightPx =
              currentTile.rowSpan * cs + (currentTile.rowSpan - 1) * BENTO_GAP_PX;
            const dragCenterX = desiredLeft + tileWidthPx / 2;
            const dragCenterRow = (desiredTop + tileHeightPx / 2) / unitStep;

            let targetColSpan = currentTile.colSpan;
            let targetCol = 0;
            let targetRow = 0;
            let matchedEmptyGap = false;

            // Check if pointer is hovering directly inside a narrower empty horizontal slot beside another card:
            // if so, automatically shrink the card's width to fit cleanly with grid gaps and zero overlap!
            const hoverRow = Math.max(0, Math.round(desiredTop / unitStep));
            const pointerCol = Math.max(
              0,
              Math.min(BENTO_COLS - 1, Math.floor((clientX - gridRect.left) / unitStep))
            );
            if (currentTile.colSpan > 4) {
              const occupied = new Array<boolean>(BENTO_COLS).fill(false);
              for (const other of layout) {
                if (other.id === drag.id) continue;
                const verticallyOverlaps =
                  other.row < hoverRow + currentTile.rowSpan &&
                  other.row + other.rowSpan > hoverRow;
                if (verticallyOverlaps) {
                  for (
                    let c = Math.max(0, other.col);
                    c < Math.min(BENTO_COLS, other.col + other.colSpan);
                    c++
                  ) {
                    occupied[c] = true;
                  }
                }
              }
              if (!occupied[pointerCol]) {
                let gStart = pointerCol;
                while (gStart > 0 && !occupied[gStart - 1]) gStart--;
                let gEnd = pointerCol + 1;
                while (gEnd < BENTO_COLS && !occupied[gEnd]) gEnd++;
                const gapWidth = gEnd - gStart;
                if (gapWidth >= 4 && gapWidth < currentTile.colSpan) {
                  targetCol = gStart;
                  targetColSpan = gapWidth;
                  targetRow = hoverRow;
                  matchedEmptyGap = true;
                }
              }
            }

            if (!matchedEmptyGap) {
              if (currentTile.colSpan >= 9) {
                targetCol = 0;
              } else if (currentTile.colSpan === 6) {
                targetCol = dragCenterX < gridRect.width / 2 ? 0 : 6;
              } else {
                const rawCol = Math.max(
                  0,
                  Math.min(BENTO_COLS - currentTile.colSpan, Math.round(desiredLeft / unitStep))
                );
                if (rawCol > 0 && rawCol < 4) targetCol = 0;
                else if (
                  BENTO_COLS - (rawCol + currentTile.colSpan) > 0 &&
                  BENTO_COLS - (rawCol + currentTile.colSpan) < 4
                ) {
                  targetCol = BENTO_COLS - currentTile.colSpan;
                } else {
                  targetCol = rawCol;
                }
              }

              const columnOthers = layout
                .filter(
                  (other) =>
                    other.id !== drag.id &&
                    other.col < targetCol + targetColSpan &&
                    other.col + other.colSpan > targetCol
                )
                .sort((a, b) => a.row - b.row || a.col - b.col);

              for (const other of columnOthers) {
                const otherMidRow = other.row + other.rowSpan / 2;
                if (dragCenterRow >= otherMidRow) {
                  targetRow = Math.max(targetRow, other.row + other.rowSpan);
                } else {
                  break;
                }
              }
            }

            if (
              targetCol !== currentTile.col ||
              targetRow !== currentTile.row ||
              targetColSpan !== currentTile.colSpan
            ) {
              drag.lastSwapAt = now;
              if (targetColSpan !== currentTile.colSpan) {
                const nextWidthPx = targetColSpan * cs + (targetColSpan - 1) * BENTO_GAP_PX;
                drag.grabOffsetX = Math.max(24, Math.min(nextWidthPx - 24, nextWidthPx / 2));
              }
              captureTileRects();
              moveBentoTileToRef.current(drag.id, targetCol, targetRow, targetColSpan);
            }
          }
        }
      } else {
        const dragEl = tileElementsRef.current.get(drag.id);
        if (!dragEl) return;

        const prevTransform = dragEl.style.transform;
        dragEl.style.transform = 'none';
        const naturalRect = dragEl.getBoundingClientRect();
        dragEl.style.transform = prevTransform;

        const dx = clientX - drag.grabOffsetX - naturalRect.left;
        const dy = clientY - drag.grabOffsetY - naturalRect.top;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true;

        dragEl.style.transition = 'none';
        dragEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.03)`;

        const now = performance.now();
        const prevPe = dragEl.style.pointerEvents;
        dragEl.style.pointerEvents = 'none';
        const underneath = document.elementFromPoint(clientX, clientY);
        dragEl.style.pointerEvents = prevPe;

        const tileEl = underneath?.closest('[data-tool-tile]') as HTMLElement | null;
        const hoveredId = tileEl?.dataset.toolTile as ToolCardId | undefined;
        if (hoveredId && hoveredId !== drag.id && now - drag.lastSwapAt > 125) {
          drag.lastSwapAt = now;
          setDropTargetId(hoveredId);
          captureTileRects();
          reorderBentoCardsRef.current(drag.id, hoveredId);
        } else if (!hoveredId || hoveredId === drag.id) {
          setDropTargetId(null);
        }
      }
    },
    [captureTileRects, clearLongPress]
  );

  // Global window pointer & touch scroll-lock listeners so hold-to-edit-and-drag NEVER drops on Android WebView
  useEffect(() => {
    const onWinPointerMove = (e: PointerEvent) => {
      if (dragSessionRef.current || longPressRef.current) {
        handleGlobalDragMove(e.clientX, e.clientY, e.pointerId);
      }
    };
    const onWinPointerUp = (e: PointerEvent) => {
      if (longPressOriginRef.current?.pointerId === e.pointerId) {
        clearLongPress();
      }
      if (dragSessionRef.current && dragSessionRef.current.pointerId === e.pointerId) {
        finishActiveDrag();
      }
    };
    const onWinTouchMove = (e: TouchEvent) => {
      // Lock page scrolling smoothly ONLY while actively dragging a card
      if (dragSessionRef.current && e.cancelable) {
        e.preventDefault();
        const t = e.touches[0];
        if (t) {
          handleGlobalDragMove(t.clientX, t.clientY, dragSessionRef.current.pointerId);
        }
      }
    };
    const onWinTouchEnd = () => {
      if (dragSessionRef.current) {
        finishActiveDrag();
      } else {
        clearLongPress();
      }
    };

    window.addEventListener('pointermove', onWinPointerMove);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('touchmove', onWinTouchMove, { passive: false });
    window.addEventListener('touchend', onWinTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onWinTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('touchend', onWinTouchEnd);
      window.removeEventListener('touchcancel', onWinTouchEnd);
    };
  }, [handleGlobalDragMove, finishActiveDrag, clearLongPress]);

  const handleCardPointerDown = (
    toolId: ToolCardId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (resizeStateRef.current) return;

    if (editMode) {
      const rect = e.currentTarget.getBoundingClientRect();
      const grabOffsetX = e.clientX - rect.left;
      const grabOffsetY = e.clientY - rect.top;
      dragSessionRef.current = {
        id: toolId,
        pointerId: e.pointerId,
        grabOffsetX,
        grabOffsetY,
        lastPointerX: e.clientX,
        lastPointerY: e.clientY,
        lastSwapAt: 0,
        moved: false,
        enteredFromLongPress: false,
      };
      setDraggingId(toolId);
      setDropTargetId(null);
      applyDraggedTileTransform(dragSessionRef.current);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Window listeners act as primary tracker
      }
      return;
    }

    clearLongPress();
    const cardEl = e.currentTarget;
    const rect = cardEl.getBoundingClientRect();
    const grabOffsetX = e.clientX - rect.left;
    const grabOffsetY = e.clientY - rect.top;
    const pointerId = e.pointerId;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY, pointerId };
    longPressRef.current = window.setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(14);
      const origin = longPressOriginRef.current;
      dragSessionRef.current = {
        id: toolId,
        pointerId,
        grabOffsetX,
        grabOffsetY,
        lastPointerX: origin?.x ?? rect.left + grabOffsetX,
        lastPointerY: origin?.y ?? rect.top + grabOffsetY,
        lastSwapAt: 0,
        moved: false,
        enteredFromLongPress: true,
      };
      setEditMode(true);
      setSelectedEditId(null);
      setDraggingId(toolId);
      setDropTargetId(null);
      applyDraggedTileTransform(dragSessionRef.current);
      longPressRef.current = null;
    }, 310);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragSessionRef.current || longPressRef.current) {
      handleGlobalDragMove(e.clientX, e.clientY, e.pointerId);
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPress();
    if (dragSessionRef.current && dragSessionRef.current.pointerId === e.pointerId) {
      finishActiveDrag();
    }
  };

  // Butter-smooth 1:1 linear 4-edge widget resize — ZERO blinking/reflow while dragging, single FLIP commit on release
  const startResizeDrag = (
    tile: BentoTileConfig,
    edge: ResizeEdge,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    setSelectedEditId(tile.id);
    const unitStep = cellSize + BENTO_GAP_PX;
    const origWidth = tile.colSpan * cellSize + (tile.colSpan - 1) * BENTO_GAP_PX;
    const origHeight = tile.rowSpan * cellSize + (tile.rowSpan - 1) * BENTO_GAP_PX;
    const minWidth = 4 * cellSize + 3 * BENTO_GAP_PX;
    const minHeight = 2 * cellSize + BENTO_GAP_PX;
    const maxHeight = 9 * cellSize + 8 * BENTO_GAP_PX;

    resizeStateRef.current = {
      id: tile.id,
      edge,
      startX: e.clientX,
      startY: e.clientY,
      origCol: tile.col,
      origRow: tile.row,
      origColSpan: tile.colSpan,
      origRowSpan: tile.rowSpan,
      lastCol: tile.col,
      lastRow: tile.row,
      lastColSpan: tile.colSpan,
      lastRowSpan: tile.rowSpan,
    };

    setLiveResize({
      id: tile.id,
      edge,
      dx: 0,
      dy: 0,
      origWidth,
      origHeight,
      targetCol: tile.col,
      targetRow: tile.row,
      targetColSpan: tile.colSpan,
      targetRowSpan: tile.rowSpan,
    });

    const onMove = (ev: PointerEvent) => {
      const st = resizeStateRef.current;
      if (!st) return;
      const rawDx = ev.clientX - st.startX;
      const rawDy = ev.clientY - st.startY;
      const stepX = Math.round(rawDx / unitStep);
      const stepY = Math.round(rawDy / unitStep);

      let nextCol = st.origCol;
      let nextRow = st.origRow;
      let nextColSpan = st.origColSpan;
      let nextRowSpan = st.origRowSpan;
      let clampedDx = 0;
      let clampedDy = 0;

      if (st.edge === 'right') {
        const maxSpan = BENTO_COLS - st.origCol;
        nextColSpan = Math.max(4, Math.min(maxSpan, st.origColSpan + stepX));
        const maxWidth = maxSpan * cellSize + (maxSpan - 1) * BENTO_GAP_PX;
        clampedDx = Math.max(minWidth - origWidth, Math.min(maxWidth - origWidth, rawDx));
      } else if (st.edge === 'left') {
        const origRight = st.origCol + st.origColSpan;
        nextCol = Math.max(0, Math.min(origRight - 4, st.origCol + stepX));
        nextColSpan = origRight - nextCol;
        const maxLeftPull = -(st.origCol * unitStep);
        const maxRightPush = origWidth - minWidth;
        clampedDx = Math.max(maxLeftPull, Math.min(maxRightPush, rawDx));
      } else if (st.edge === 'bottom') {
        nextRowSpan = Math.max(2, Math.min(9, st.origRowSpan + stepY));
        clampedDy = Math.max(minHeight - origHeight, Math.min(maxHeight - origHeight, rawDy));
      } else if (st.edge === 'top') {
        const origBottom = st.origRow + st.origRowSpan;
        nextRow = Math.max(0, Math.min(origBottom - 2, st.origRow + stepY));
        nextRowSpan = Math.min(9, origBottom - nextRow);
        nextRow = origBottom - nextRowSpan;
        const maxUpByGrid = -(st.origRow * unitStep);
        const maxUpBySpan = origHeight - maxHeight;
        const maxUpPull = Math.max(maxUpByGrid, maxUpBySpan);
        const maxDownPush = origHeight - minHeight;
        clampedDy = Math.max(maxUpPull, Math.min(maxDownPush, rawDy));
      }

      st.lastCol = nextCol;
      st.lastRow = nextRow;
      st.lastColSpan = nextColSpan;
      st.lastRowSpan = nextRowSpan;

      setLiveResize({
        id: st.id,
        edge: st.edge,
        dx: clampedDx,
        dy: clampedDy,
        origWidth,
        origHeight,
        targetCol: nextCol,
        targetRow: nextRow,
        targetColSpan: nextColSpan,
        targetRowSpan: nextRowSpan,
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const st = resizeStateRef.current;
      setLiveResize(null);
      if (st) {
        const changed =
          st.lastCol !== st.origCol ||
          st.lastRow !== st.origRow ||
          st.lastColSpan !== st.origColSpan ||
          st.lastRowSpan !== st.origRowSpan;
        if (changed) {
          captureTileRects();
          resizeBentoTile(st.id, st.lastCol, st.lastRow, st.lastColSpan, st.lastRowSpan);
          compactBentoLayout();
        }
      }
      window.setTimeout(() => {
        resizeStateRef.current = null;
      }, 30);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // GPU compositor-only 60/120fps rubber-band pull-to-refresh + bottom overscroll (Native APK ONLY)
  const applyPullTransforms = useCallback((y: number, animate: boolean) => {
    const contentEl = pullContentRef.current;
    const spinnerWrapEl = pullSpinnerWrapRef.current;
    const spinnerIconEl = pullSpinnerIconRef.current;
    const transitionVal = animate ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';

    if (contentEl) {
      contentEl.style.transition = transitionVal;
      contentEl.style.transform =
        Math.abs(y) > 0.5 ? `translate3d(0, ${y.toFixed(1)}px, 0)` : 'translate3d(0, 0, 0)';
    }
    if (spinnerWrapEl) {
      const opacity = y <= 2 ? 0 : Math.min(1, (y - 2) / 36);
      const scale = 0.72 + 0.28 * Math.min(1, y / 52);
      spinnerWrapEl.style.transition = animate
        ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease'
        : 'none';
      spinnerWrapEl.style.opacity = String(opacity);
      // Center slightly higher in the pulled gap between top edge and top of cards
      const centerOffset = Math.max(0, y * 0.42 - 14);
      spinnerWrapEl.style.transform = `translate3d(0, ${centerOffset.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    }
    if (spinnerIconEl && !animate && y > 0) {
      spinnerIconEl.style.transform = `rotate(${Math.round(y * 4.5)}deg)`;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
    };
  }, []);

  const handlePullTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeApk || editMode || refreshing || dragSessionRef.current) return;
    const scroller = mainScrollRef.current;
    if (!scroller) return;

    // Never hijack touches inside interactive sliders, touchpads, drag zones, or nested scrollables
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '[data-no-pull="true"], [role="slider"], input[type="range"], .touch-none, [data-touchpad="true"], [role="dialog"]'
      )
    ) {
      pullStartYRef.current = null;
      pullStartXRef.current = null;
      return;
    }
    let node: HTMLElement | null = target;
    while (node && node !== scroller && node !== document.body) {
      const style = window.getComputedStyle(node);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 2
      ) {
        pullStartYRef.current = null;
        pullStartXRef.current = null;
        return;
      }
      node = node.parentElement;
    }

    const atTop = scroller.scrollTop <= 1;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    if (atTop || atBottom) {
      const t = e.touches[0];
      pullStartYRef.current = t?.clientY ?? null;
      pullStartXRef.current = t?.clientX ?? null;
      pullEngagedRef.current = false;
      pullThresholdHitRef.current = false;
    } else {
      pullStartYRef.current = null;
      pullStartXRef.current = null;
    }
  };

  const handlePullTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isNativeApk || editMode || refreshing || dragSessionRef.current || pullStartYRef.current === null) return;
    const t = e.touches[0];
    const scroller = mainScrollRef.current;
    if (!t || !scroller) return;
    const dy = t.clientY - pullStartYRef.current;
    const dx = pullStartXRef.current !== null ? Math.abs(t.clientX - pullStartXRef.current) : 0;

    const atTop = scroller.scrollTop <= 1;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;

    if (!pullEngagedRef.current) {
      if (Math.abs(dy) <= 4 || dx > Math.abs(dy)) return;
      if ((dy > 0 && !atTop) || (dy < 0 && !atBottom)) {
        pullStartYRef.current = null;
        return;
      }
      pullEngagedRef.current = true;
    }

    if (dy > 0 && atTop) {
      // Smooth top pull-to-refresh rubber-band
      const damped = 84 * (1 - Math.exp(-dy / 165));
      pullOffsetRef.current = damped;
      if (damped >= 52 && !pullThresholdHitRef.current) {
        pullThresholdHitRef.current = true;
        if (navigator.vibrate) navigator.vibrate(8);
      } else if (damped < 48) {
        pullThresholdHitRef.current = false;
      }
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = requestAnimationFrame(() => applyPullTransforms(damped, false));
    } else if (dy < 0 && atBottom) {
      // Smooth bottom overscroll bounce (no spinner)
      const damped = -64 * (1 - Math.exp(-Math.abs(dy) / 165));
      pullOffsetRef.current = damped;
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = requestAnimationFrame(() => applyPullTransforms(damped, false));
    } else {
      pullOffsetRef.current = 0;
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = requestAnimationFrame(() => applyPullTransforms(0, false));
    }
  };

  const handlePullTouchEnd = () => {
    if (!isNativeApk || !pullEngagedRef.current) {
      pullStartYRef.current = null;
      pullStartXRef.current = null;
      return;
    }
    const pulled = pullOffsetRef.current;
    pullEngagedRef.current = false;
    pullStartYRef.current = null;
    pullStartXRef.current = null;
    pullOffsetRef.current = 0;

    if (pullRafRef.current) {
      cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = null;
    }

    if (pulled >= 52 && !refreshing) {
      setRefreshing(true);
      applyPullTransforms(46, true);
      onRefreshSession?.();
      window.setTimeout(() => {
        setRefreshing(false);
        applyPullTransforms(0, true);
      }, 650);
    } else {
      applyPullTransforms(0, true);
    }
  };

  const getBentoVariant = (tile: BentoTileConfig): 'tall' | 'wide' | 'compact' => {
    if (tile.rowSpan >= 5) return 'tall';
    if (tile.colSpan >= 9) return 'wide';
    return 'compact';
  };

  return (
    <div className="relative h-full w-full app-canvas flex flex-col overflow-hidden no-mobile-select section-transition">
      <AmbientGlowBackdrop />

      {/* Solid Top Status-Bar Safe-Area Shield so scrolling cards never bleed behind phone notification/status icons */}
      <div
        aria-hidden="true"
        className="fixed top-0 inset-x-0 z-40 mobile-status-bar-strip pointer-events-none"
      />

      {/* Transparent Floating Top Navbar (cards remain visible scrolling behind it, never behind status bar) */}
      <header className="fixed top-0 inset-x-0 z-30 mobile-status-safe-top bg-transparent pointer-events-none">
        <div className="h-[52px] px-3.5 flex items-center justify-between gap-2 pointer-events-auto">
        {editMode ? (
          <div
            data-snow-frost="card"
            className="relative overflow-hidden flex items-center justify-between w-full gap-2 px-3.5 py-1.5 rounded-[18px] bg-[var(--bg-elevated)]/82 backdrop-blur-xl border border-[var(--border-hairline)] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)]"
          >
            <span className="font-display text-sm font-semibold truncate">Edit Home</span>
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
                onClick={() => {
                  setEditMode(false);
                  setSelectedEditId(null);
                }}
                className="h-8 px-3.5 rounded-full btn-primary-rust text-xs font-semibold text-white flex items-center gap-1.5 active:scale-95 transition-transform"
              >
                <Check className="w-3.5 h-3.5" />
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center pl-0.5">
              <BrandLogo size={28} />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!connected && (
                <button
                  type="button"
                  onClick={onOpenScanner}
                  aria-label="Connect via QR"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-elevated)]/85 backdrop-blur-md border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 transition-colors active:scale-95"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Connect</span>
                </button>
              )}

              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  aria-label="Install app"
                  className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors active:scale-95"
                >
                  <Download className="w-[18px] h-[18px]" strokeWidth={1.9} />
                </button>
              )}

              {mirrorActive && (
                <button
                  type="button"
                  onClick={() => onSelectTool('mirror')}
                  aria-label="Open live mirror"
                  className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--accent-core)] flex items-center justify-center transition-colors active:scale-95"
                >
                  <MonitorSmartphone className="w-[20px] h-[20px]" strokeWidth={2.2} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setLayoutSheetOpen(true)}
                aria-label="Home menu"
                className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors active:scale-95"
              >
                <MoreVertical className="w-[21px] h-[21px]" strokeWidth={2.5} />
              </button>
            </div>
          </>
        )}
        </div>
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

      {/* Main Home Canvas — Explicit 12-Col 2D Widget Bento / Grid / List with 60fps Compositor Pull-to-Refresh */}
      <main
        ref={mainScrollRef}
        onTouchStart={handlePullTouchStart}
        onTouchMove={handlePullTouchMove}
        onTouchEnd={handlePullTouchEnd}
        onTouchCancel={handlePullTouchEnd}
        onClick={() => {
          if (editMode) setSelectedEditId(null);
        }}
        className="relative z-10 flex-1 min-h-0 px-2.5 pt-[calc(3.5rem+var(--ad-status-bar-inset))] pb-4 overflow-y-auto overflow-x-hidden no-scrollbar"
      >
        {/* Native-APK-Only Floating GPU-Composited Pull-to-Refresh Spinner */}
        {isNativeApk && (
          <div
            ref={pullSpinnerWrapRef}
            aria-hidden="true"
            style={{ opacity: 0, transform: 'translate3d(0, 0px, 0) scale(0.72)' }}
            className="pointer-events-none absolute top-[calc(2.5rem+var(--ad-status-bar-inset))] left-0 right-0 z-30 flex items-center justify-center will-change-transform"
          >
            <div ref={pullSpinnerIconRef} className="will-change-transform">
              <ArcSpinner
                size={28}
                className="text-[var(--text-primary)] opacity-75"
                progress={1}
                spinning={refreshing}
              />
            </div>
          </div>
        )}

        <div ref={pullContentRef} className="will-change-transform">
        {session && connected && pcPeer && !editMode && (
          <DeviceControlDeck mode="mobile" session={session} peer={pcPeer} />
        )}
        {homeViewMode === 'bento' && (
          <div
            ref={bentoGridRef}
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${BENTO_COLS}, minmax(0, 1fr))`,
              gridAutoRows: `${cellSize}px`,
              gap: `${BENTO_GAP_PX}px`,
            }}
            className="relative pb-2"
          >
            {/* Live real-time landing bay indicator showing the exact opened slot under the dragged card */}
            {draggingId &&
              (() => {
                const activeTile = bentoLayout.find((t) => t.id === draggingId);
                if (!activeTile) return null;
                return (
                  <div
                    aria-hidden="true"
                    style={{
                      gridColumn: `${activeTile.col + 1} / span ${activeTile.colSpan}`,
                      gridRow: `${activeTile.row + 1} / span ${activeTile.rowSpan}`,
                    }}
                    className="pointer-events-none rounded-[18px] border border-dashed border-[var(--accent-core)]/45 bg-[color-mix(in_srgb,var(--accent-core)_6%,transparent)] z-[5]"
                  />
                );
              })()}

            {/* Quiet snapped footprint guide during smooth linear 1:1 Bento resize */}
            {liveResize && (
              <div
                aria-hidden="true"
                style={{
                  gridColumn: `${liveResize.targetCol + 1} / span ${liveResize.targetColSpan}`,
                  gridRow: `${liveResize.targetRow + 1} / span ${liveResize.targetRowSpan}`,
                }}
                className="pointer-events-none rounded-[18px] border border-dashed border-[var(--accent-core)]/55 bg-[color-mix(in_srgb,var(--accent-core)_6%,transparent)] z-[5]"
              />
            )}

            {/* Live snapped drop-slot outline while dragging a Bento card */}
            {draggingId &&
              (() => {
                const activeTile = bentoLayout.find((t) => t.id === draggingId);
                if (!activeTile) return null;
                return (
                  <div
                    aria-hidden="true"
                    style={{
                      gridColumn: `${activeTile.col + 1} / span ${activeTile.colSpan}`,
                      gridRow: `${activeTile.row + 1} / span ${activeTile.rowSpan}`,
                    }}
                    className="pointer-events-none rounded-[16px] border border-dashed border-white/30 bg-white/[0.03] z-[4] transition-all duration-150"
                  />
                );
              })()}

            {bentoLayout.map((tile) => {
              const isDraggingThis = draggingId === tile.id;
              const isResizingThis = liveResize?.id === tile.id;

              const tileStyle: React.CSSProperties = {
                gridColumn: `${tile.col + 1} / span ${tile.colSpan}`,
                gridRow: `${tile.row + 1} / span ${tile.rowSpan}`,
                zIndex: isDraggingThis
                  ? 50
                  : isResizingThis
                    ? 46
                    : selectedEditId === tile.id
                      ? 25
                      : 1,
                transition: isDraggingThis || isResizingThis ? 'none' : undefined,
              };

              if (isResizingThis && liveResize) {
                if (liveResize.edge === 'right') {
                  tileStyle.width = `${Math.max(40, liveResize.origWidth + liveResize.dx)}px`;
                } else if (liveResize.edge === 'left') {
                  tileStyle.width = `${Math.max(40, liveResize.origWidth - liveResize.dx)}px`;
                  tileStyle.transform = `translate3d(${liveResize.dx}px, 0, 0)`;
                } else if (liveResize.edge === 'bottom') {
                  tileStyle.height = `${Math.max(36, liveResize.origHeight + liveResize.dy)}px`;
                } else if (liveResize.edge === 'top') {
                  tileStyle.height = `${Math.max(36, liveResize.origHeight - liveResize.dy)}px`;
                  tileStyle.transform = `translate3d(0, ${liveResize.dy}px, 0)`;
                }
              }

              return (
                <div
                  key={tile.id}
                  ref={(node) => {
                    if (node) tileElementsRef.current.set(tile.id, node);
                    else tileElementsRef.current.delete(tile.id);
                  }}
                  data-tool-tile={tile.id}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                  onPointerMove={handleCardPointerMove}
                  onPointerUp={handleCardPointerUp}
                  onPointerCancel={(e) => {
                    if (!dragSessionRef.current) handleCardPointerUp(e);
                  }}
                  style={tileStyle}
                  className={editMode || draggingId === tile.id ? 'touch-none' : 'touch-pan-y'}
                >
                  <GlassToolCard
                    toolId={tile.id}
                    variant={getBentoVariant(tile)}
                    onSelectTool={onSelectTool}
                    className="w-full h-full"
                    editMode={editMode}
                    isSelectedInEdit={selectedEditId === tile.id && !draggingId}
                    isDragging={isDraggingThis}
                    isDropTarget={dropTargetId === tile.id}
                    onStartResize={
                      editMode && selectedEditId === tile.id
                        ? (edge, ev) => startResizeDrag(tile, edge, ev)
                        : undefined
                    }
                    {...getTileBadgeProps(tile.id)}
                  />
                </div>
              );
            })}
          </div>
        )}

        {homeViewMode === 'grid' && (
          <div className="grid grid-cols-2 gap-2.5 pb-2">
            {bentoLayout.map((tile) => {
              const isDraggingThis = draggingId === tile.id;
              return (
                <div
                  key={tile.id}
                  ref={(node) => {
                    if (node) tileElementsRef.current.set(tile.id, node);
                    else tileElementsRef.current.delete(tile.id);
                  }}
                  data-tool-tile={tile.id}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                  onPointerMove={handleCardPointerMove}
                  onPointerUp={handleCardPointerUp}
                  onPointerCancel={(e) => {
                    if (!dragSessionRef.current) handleCardPointerUp(e);
                  }}
                  style={{
                    zIndex: isDraggingThis ? 45 : 1,
                    transition: isDraggingThis ? 'none' : undefined,
                  }}
                  className={editMode || draggingId === tile.id ? 'touch-none' : 'touch-pan-y'}
                >
                  <GlassToolCard
                    toolId={tile.id}
                    variant="grid"
                    onSelectTool={onSelectTool}
                    className="w-full"
                    editMode={editMode}
                    isSelectedInEdit={selectedEditId === tile.id && !draggingId}
                    isDragging={isDraggingThis}
                    isDropTarget={dropTargetId === tile.id}
                    {...getTileBadgeProps(tile.id)}
                  />
                </div>
              );
            })}
          </div>
        )}

        {homeViewMode === 'list' && (
          <div className="space-y-2 pb-2">
            {bentoLayout.map((tile) => {
              const isDraggingThis = draggingId === tile.id;
              return (
                <div
                  key={tile.id}
                  ref={(node) => {
                    if (node) tileElementsRef.current.set(tile.id, node);
                    else tileElementsRef.current.delete(tile.id);
                  }}
                  data-tool-tile={tile.id}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => handleCardPointerDown(tile.id, e)}
                  onPointerMove={handleCardPointerMove}
                  onPointerUp={handleCardPointerUp}
                  onPointerCancel={(e) => {
                    if (!dragSessionRef.current) handleCardPointerUp(e);
                  }}
                  style={{
                    zIndex: isDraggingThis ? 45 : 1,
                    transition: isDraggingThis ? 'none' : undefined,
                  }}
                  className={editMode || draggingId === tile.id ? 'touch-none' : 'touch-pan-y'}
                >
                  <GlassToolCard
                    toolId={tile.id}
                    variant="list"
                    onSelectTool={onSelectTool}
                    editMode={editMode}
                    isSelectedInEdit={selectedEditId === tile.id}
                    isDragging={isDraggingThis}
                    isDropTarget={dropTargetId === tile.id}
                    {...getTileBadgeProps(tile.id)}
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Subtle Android APK Download Card on Mobile Web / PWA (hidden inside compiled APK) */}
        {!isNativeApk && !editMode && (
          <a
            href={androidApkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 mb-1 w-full rounded-[15px] glass-bento-card bg-gradient-to-r from-[color-mix(in_srgb,var(--accent-core)_16%,transparent)] via-white/[0.04] to-white/[0.02] px-3.5 py-3 flex items-center justify-between gap-3 active:scale-[0.985] transition-transform"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-[11px] bg-white/[0.09] text-[var(--accent-soft)] flex items-center justify-center shrink-0">
                <Download className="w-[17px] h-[17px]" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug truncate">
                  Download Android App (.apk)
                </p>
                <p className="text-[11px] text-[var(--text-muted)] leading-tight truncate mt-0.5">
                  Native APK · Faster & background ready
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </a>
        )}
        </div>
      </main>

      {/* Solid Pinned 5-Slot Bottom Navigation Bar (center button sits above snow layer) */}
      <nav
        aria-label="Mobile Navigation"
        data-snow-surface="bar"
        className="relative shrink-0 h-[64px] pb-[env(safe-area-inset-bottom)] app-header rounded-t-[18px] grid grid-cols-5 items-center px-1.5"
      >
        <button
          type="button"
          onClick={() => onSelectTool('mirror')}
          className="group h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <span className="relative inline-flex">
            <MonitorSmartphone className="w-5 h-5" strokeWidth={1.85} />
            <TabDotBadge show={Boolean(badges?.dots.mirror)} />
          </span>
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Mirror</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('clipboard')}
          className="group h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <span className="relative inline-flex">
            <Clipboard className="w-5 h-5" strokeWidth={1.85} />
            <TabDotBadge show={Boolean(badges?.dots.clipboard)} />
          </span>
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Clipboard</span>
        </button>

        <div className="flex items-center justify-center">
          {connected ? (
            (() => {
              const centerSpec = CENTER_ACTION_ICON[centerNavAction] || CENTER_ACTION_ICON.home;
              const CenterIcon = centerSpec.Icon;
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (centerNavAction === 'home') {
                      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    } else {
                      onSelectTool(centerNavAction);
                    }
                  }}
                  aria-label={centerSpec.label}
                  data-snow-surface="circle"
                  className={`relative z-[40] -mt-6 w-[52px] h-[52px] rounded-full btn-center-matte ring-4 ring-[var(--bg-canvas)] flex items-center justify-center active:scale-95 transition-transform ${
                    snowMode ? 'shadow-[0_0_0_1px_rgba(210,232,255,0.34),0_0_14px_rgba(180,214,255,0.2)]' : ''
                  }`}
                >
                  <CenterIcon className="w-5 h-5 text-white" strokeWidth={2} />
                </button>
              );
            })()
          ) : (
            <button
              type="button"
              onClick={onOpenScanner}
              aria-label="Scan PC QR Code"
              data-snow-surface="circle"
              className={`relative z-[40] -mt-6 w-[52px] h-[52px] rounded-full btn-center-matte ring-4 ring-[var(--bg-canvas)] flex items-center justify-center active:scale-95 transition-transform ${
                snowMode ? 'shadow-[0_0_0_1px_rgba(210,232,255,0.34),0_0_14px_rgba(180,214,255,0.2)]' : ''
              }`}
            >
              <QrCode className="w-5 h-5 text-white" strokeWidth={2} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectTool('drop')}
          className="group h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <span className="relative inline-flex">
            <MessagesChatIcon
              className="w-5 h-5"
              fill={(badges?.messagesCount ?? 0) > 0 ? 'rgba(255, 255, 255, 0.12)' : 'none'}
              strokeWidth={1.85}
            />
            <TabCountBadge count={badges?.messagesCount ?? 0} />
          </span>
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Messages</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('settings')}
          className="group h-12 flex flex-col items-center justify-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
        >
          <span className="relative inline-flex">
            <Settings className="w-5 h-5" strokeWidth={1.85} />
            <TabDotBadge show={Boolean(badges?.dots.settings)} />
          </span>
          <span className="text-[9.5px] font-medium opacity-55 leading-none">Settings</span>
        </button>
      </nav>

      {/* Unified 3-Dot Menu Bottom Sheet: Layout + Theme + Connection Info */}
      <ActionSheet
        open={layoutSheetOpen}
        onClose={() => setLayoutSheetOpen(false)}
        title="Home & Appearance"
      >
        <div className="space-y-3">
          {/* 3-way View Switcher — clean icon-only orange accent (no outline border or checkmark) */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'bento', label: 'Bento', Icon: LayoutDashboard },
                { id: 'grid', label: 'Grid', Icon: LayoutGrid },
                { id: 'list', label: 'List', Icon: Rows3 },
              ] as Array<{
                id: HomeViewMode;
                label: string;
                Icon: React.FC<{ className?: string }>;
              }>
            ).map(({ id, label, Icon }) => {
              const active = homeViewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-snow-frost="card"
                  onClick={() => setHomeViewMode(id)}
                  className={`relative overflow-hidden h-[62px] rounded-[15px] flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-all active:scale-95 ${
                    active
                      ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className={`w-[20px] h-[20px] transition-colors ${active ? 'text-[var(--accent-core)]' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <SheetOptionRow
            icon={<SlidersHorizontal className="w-[18px] h-[18px]" />}
            label="Customize Cards"
            showChevron
            onClick={() => {
              setLayoutSheetOpen(false);
              setEditMode(true);
            }}
          />

          {/* Illustrated App Theme Cards — clean checkmark circle only (no orange outline) */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            {APP_THEMES.map((t) => {
              const active = appTheme === t.id;
              const isDaylight = t.id === 'light';
              return (
                <button
                  key={t.id}
                  type="button"
                  data-snow-frost="card"
                  onClick={() => setAppTheme(t.id)}
                  className={`group relative h-[76px] rounded-[16px] overflow-hidden text-left transition-all active:scale-[0.98] ${
                    active
                      ? 'brightness-110 shadow-[0_8px_24px_rgba(0,0,0,0.3)]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <img
                    src={t.artwork}
                    alt={t.label}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover scale-105 group-hover:scale-110 transition-transform duration-300"
                  />
                  <div className={`absolute inset-0 bg-gradient-to-br ${t.cardOverlay}`} />

                  <div className="relative z-10 h-full p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-end min-h-[20px]">
                      {active && <OrangeCheckCircle checked size="sm" />}
                    </div>
                    <p
                      className={`font-display text-[13.5px] font-semibold leading-none ${
                        isDaylight ? 'text-slate-900' : 'text-white'
                      }`}
                    >
                      {t.label}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Connection Controls inside 3-Dot Menu */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
            {connected && pcPeer ? (
              <>
                <div
                  data-snow-frost="card"
                  className="relative overflow-hidden rounded-[15px] bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-display text-[13.5px] font-semibold truncate">
                      {pcPeer.name}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {pcPeer.deviceBrand || 'Windows PC'} · {e2eeActive ? 'E2EE' : 'LAN'} · {roomId}
                    </p>
                  </div>
                  <OrangeCheckCircle checked size="sm" />
                </div>

                <SheetOptionRow
                  icon={<ThemedIcon kind="scanQr" size={20} sub fallback={<ScanLine className="w-[18px] h-[18px]" />} />}
                  label="Switch Desktop PC"
                  showChevron
                  onClick={() => {
                    setLayoutSheetOpen(false);
                    onOpenScanner();
                  }}
                />

                {onDisconnect && (
                  <SheetOptionRow
                    icon={<ThemedIcon kind="disconnect" size={20} sub fallback={<LogOut className="w-[18px] h-[18px]" />} />}
                    label="Disconnect Device"
                    danger
                    onClick={() => {
                      setLayoutSheetOpen(false);
                      onDisconnect();
                    }}
                  />
                )}
              </>
            ) : (
              <SheetOptionRow
                icon={<ThemedIcon kind="scanQr" size={20} sub fallback={<QrCode className="w-[18px] h-[18px]" />} />}
                label="Scan PC QR Code"
                showChevron
                onClick={() => {
                  setLayoutSheetOpen(false);
                  onOpenScanner();
                }}
              />
            )}
          </div>
        </div>
      </ActionSheet>
    </div>
  );
};
