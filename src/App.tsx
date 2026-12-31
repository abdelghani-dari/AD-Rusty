import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppWindow, CheckSquare, Command, Info, Minus, MonitorSmartphone, MoreVertical, Play, QrCode, Radio, Square, Tv, WifiOff, X } from 'lucide-react';
import { ArcSpinner, RefreshArcIcon } from './components/CustomIcons';
import { patchKooraSession, readKooraSession } from './lib/kooraSession';
import { streamDiagnostics } from './lib/streamEngine';
import { StreamDiagnosticsModal } from './components/StreamDiagnosticsModal';
import { useRustySession, type RustySessionApi } from './hooks/useRustySession';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { AppPreferencesProvider, useAppPreferences } from './hooks/useAppPreferences';
import { RemoteFilesProvider, useRemoteFiles } from './hooks/useRemoteFiles';
import { MirrorStreamProvider, useMirrorStream } from './hooks/useMirrorStream';
import { AudioRelayProvider } from './hooks/useAudioRelay';
import { VideoPipProvider } from './hooks/useVideoPip';
import { useBackHandler, isNativeCapacitorApp } from './hooks/useBackStack';
import { primeStartupPermissions, sanitizeServerOrigin } from './lib/nativePermissions';
import { AppUpdaterProvider, useSharedUpdater } from './lib/appVersion';
import type { ChatMessage, ClipboardEntry, WorkspaceTabId } from './types/rusty';

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_CLIP_ENTRIES: ClipboardEntry[] = [];
import { ALL_TAB_LABELS, HoverSidebar, type TabBadgeMap } from './components/HoverSidebar';
import { TabQrPopover } from './components/TabQrPopover';
import { PcLockOverlay } from './components/PcLockOverlay';
import { MobileCompanionShell, type MobileToolId } from './components/MobileCompanionShell';
import { MobileQrScanner } from './components/MobileQrScanner';
import { LandingPage } from './components/LandingPage';
import { LaunchOnboarding } from './components/LaunchOnboarding';
import { FloatingUpdateBadge } from './components/FloatingUpdateBadge';
import { AmbientGlowBackdrop } from './components/GlassToolCard';
import { RealisticSnowOverlay } from './components/RealisticSnowOverlay';
import { DesktopRemoteCursor } from './components/DesktopRemoteCursor';
import { ConnectHubView } from './views/ConnectHubView';
import { DropChatView } from './views/DropChatView';
import { ClipboardView } from './views/ClipboardView';
import { AudioMixerView } from './views/AudioMixerView';
import { AppsLauncherView } from './views/AppsLauncherView';
import { VideoPipView } from './views/VideoPipView';
import { PhoneMirrorView } from './views/PhoneMirrorView';
import { GalleryView } from './views/GalleryView';
import { ProximityLockView } from './views/ProximityLockView';
import { SettingsView } from './views/SettingsView';
import { NetworkMonitorView } from './views/NetworkMonitorView';
import { DeviceBoostView } from './views/DeviceBoostView';
import { HandoffView } from './views/HandoffView';
import { OtpMirrorView } from './views/OtpMirrorView';
import { KeyboardView } from './views/KeyboardView';
const KooraLiveView = React.lazy(() =>
  import('./views/KooraLiveView').then((m) => ({ default: m.KooraLiveView }))
);
import { LiveBridgeToasts } from './components/LiveBridgeToasts';
import { PhoneFramePopout } from './components/PhoneFramePopout';
import { DesktopPermissionToastWindow } from './components/DesktopPermissionToastWindow';
import { DesktopDynamicIslandWindow } from './components/DesktopDynamicIslandWindow';
import { DisconnectConfirmDialog } from './components/DisconnectConfirmDialog';
import { FloatingPipWindow } from './components/FloatingPipWindow';
import { OverlayScrollArea } from './components/OverlayScrollArea';
import { CommandPalette } from './components/CommandPalette';
import { useBoostUnreadDot } from './lib/boostStore';

const MOBILE_PAIR_STORAGE_KEY = 'ad_rusty_mobile_pair_v1';
const DESKTOP_TAB_STORAGE_KEY = 'ad_rusty_desktop_active_tab_v1';

const VALID_TABS: WorkspaceTabId[] = [
  'connect',
  'drop',
  'clipboard',
  'handoff',
  'otp',
  'touchpad',
  'keyboard',
  'audio',
  'apps',
  'processes',
  'pip',
  'mirror',
  'gallery',
  'network',
  'boost',
  'koora',
  'lock',
  'settings',
];

const DESKTOP_VALID_TABS: WorkspaceTabId[] = VALID_TABS.filter(
  (t) => t !== 'touchpad' && t !== 'processes'
);
const WEB_HIDDEN_SIDEBAR_TABS: WorkspaceTabId[] = ['otp', 'lock'];

const NATIVE_DESKTOP_SESSION_KEY = 'ad_rusty_native_desktop_v1';

function detectNativeDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hasTauri =
    params.get('native_app') === 'desktop' ||
    '__TAURI_INTERNALS__' in window ||
    '__TAURI__' in window;
  if (hasTauri) {
    try {
      sessionStorage.setItem(NATIVE_DESKTOP_SESSION_KEY, '1');
    } catch {
      // Ignore
    }
    return true;
  }
  try {
    return sessionStorage.getItem(NATIVE_DESKTOP_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function isDirectDashboardPath(): boolean {
  if (typeof window === 'undefined') return false;
  const clean = window.location.pathname.replace(/\/+$/, '');
  return clean === '/d' || clean.endsWith('/d');
}

function parseLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const roomId = (params.get('room') || '').toUpperCase();
  const token = params.get('token') || '';
  const explicitMobile = params.get('mode') === 'mobile' || Boolean(roomId && token);
  const rawTab = params.get('tab') as WorkspaceTabId | null;
  const tab: WorkspaceTabId | null = rawTab && VALID_TABS.includes(rawTab) ? rawTab : null;
  const directDashboard = isDirectDashboardPath();
  return { explicitMobile, roomId, token, tab, directDashboard };
}

function readSavedDesktopTab(): WorkspaceTabId {
  try {
    const saved = (localStorage.getItem(DESKTOP_TAB_STORAGE_KEY) ||
      sessionStorage.getItem(DESKTOP_TAB_STORAGE_KEY)) as WorkspaceTabId | null;
    if (saved && DESKTOP_VALID_TABS.includes(saved)) return saved;
  } catch {
    // Ignore
  }
  return 'connect';
}

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

class TabErrorBoundary extends React.Component<
  { children: React.ReactNode; tabLabel?: string },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode; tabLabel?: string }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="w-full max-w-md mx-auto my-12 rounded-[20px] surface-card p-5 space-y-3 text-center">
        <p className="font-display text-sm font-semibold text-[var(--text-primary)]">
          {this.props.tabLabel ? `${this.props.tabLabel} encountered an error` : 'Page error'}
        </p>
        <p className="text-[11.5px] text-[var(--text-muted)] break-words">
          {this.state.error.message || 'An unexpected rendering issue occurred.'}
        </p>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          className="h-9 px-4 rounded-xl btn-primary-rust text-white text-xs font-semibold cursor-pointer"
        >
          Retry Page
        </button>
      </div>
    );
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; updating: boolean; statusText: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null, updating: false, statusText: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-dvh w-full bg-[#08080C] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-[22px] bg-[#12131A] border border-white/[0.08] p-6 space-y-4 shadow-2xl">
          <div className="space-y-1">
            <h1 className="font-display text-base font-semibold text-white">
              Something went wrong
            </h1>
            <p className="text-xs text-zinc-400">
              AD Rusty hit a rendering error instead of loading cleanly.
            </p>
          </div>
          <pre className="p-3 rounded-xl bg-black/45 text-[11px] font-mono text-red-300 whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
            {this.state.error.message || String(this.state.error)}
          </pre>
          {this.state.statusText && (
            <p className="text-xs text-[var(--accent-core)]">{this.state.statusText}</p>
          )}
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-9 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
            >
              Reload
            </button>
            <button
              type="button"
              disabled={this.state.updating}
              onClick={async () => {
                this.setState({ updating: true, statusText: 'Checking for latest release...' });
                try {
                  const res = await fetch('/api/updates/check');
                  if (res.ok) {
                    const info = (await res.json()) as { windowsExeUrl?: string; latestVersion?: string };
                    if (info.windowsExeUrl) {
                      this.setState({ statusText: `Installing v${info.latestVersion || 'latest'}...` });
                      await fetch('/api/updates/install', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url: info.windowsExeUrl }),
                      });
                      return;
                    }
                  }
                  window.open('https://github.com/abdelghani-dari/AD-Rusty/releases/latest', '_blank');
                } catch {
                  window.open('https://github.com/abdelghani-dari/AD-Rusty/releases/latest', '_blank');
                } finally {
                  this.setState({ updating: false });
                }
              }}
              className="btn-primary-rust h-9 px-4 rounded-xl text-xs font-semibold text-white transition-colors disabled:opacity-60"
            >
              {this.state.updating ? 'Updating...' : 'Update to Latest'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default function App() {
  const popout =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('popout')
      : null;

  if (popout === 'mirror') {
    return (
      <AppErrorBoundary>
        <PhoneFramePopout />
      </AppErrorBoundary>
    );
  }

  if (popout === 'prompt') {
    return (
      <AppErrorBoundary>
        <DesktopPermissionToastWindow />
      </AppErrorBoundary>
    );
  }

  if (popout === 'island') {
    return (
      <AppErrorBoundary>
        <DesktopDynamicIslandWindow />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <AppPreferencesProvider>
        <AppRoot />
      </AppPreferencesProvider>
    </AppErrorBoundary>
  );
}

function AppRoot() {
  const launch = useMemo(() => parseLaunchParams(), []);
  const isNativeDesktop = useMemo(() => detectNativeDesktopApp(), []);
  const isNativeMobile = useMemo(() => isNativeCapacitorApp(), []);
  const isNativeApp = isNativeDesktop || isNativeMobile;
  const isMobileViewport = useIsMobileViewport();
  const isOnline = useOnlineStatus();
  const [replayTutorial, setReplayTutorial] = useState(false);
  const [landingScannerOpen, setLandingScannerOpen] = useState(false);
  const [webDashboardUnlocked, setWebDashboardUnlocked] = useState<boolean>(() => {
    if (launch.directDashboard) return true;
    try {
      return sessionStorage.getItem('ad_rusty_web_dashboard_unlocked_v1') === '1';
    } catch {
      return false;
    }
  });

  // Keep /d and / navigation synchronized with browser Back/Forward
  useEffect(() => {
    const onPopState = () => {
      if (isDirectDashboardPath()) {
        setWebDashboardUnlocked(true);
      } else {
        setWebDashboardUnlocked(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [mobilePair, setMobilePair] = useState<{
    roomId: string;
    token: string;
    serverOrigin?: string;
    initialTool: MobileToolId | null;
    pairNonce?: number;
  } | null>(() => {
    if (launch.roomId && launch.token) {
      const initialTool: MobileToolId | null =
        launch.tab && launch.tab !== 'connect' ? launch.tab : null;
      try {
        localStorage.setItem(
          MOBILE_PAIR_STORAGE_KEY,
          JSON.stringify({ roomId: launch.roomId, token: launch.token })
        );
      } catch {
        // Ignore
      }
      return { roomId: launch.roomId, token: launch.token, initialTool };
    }
    try {
      const saved =
        localStorage.getItem(MOBILE_PAIR_STORAGE_KEY) ||
        sessionStorage.getItem(MOBILE_PAIR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          roomId: string;
          token: string;
          serverOrigin?: string;
        };
        if (parsed.roomId && parsed.token) {
          return {
            roomId: parsed.roomId,
            token: parsed.token,
            serverOrigin: sanitizeServerOrigin(parsed.serverOrigin) || undefined,
            initialTool: null,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  // Enforce global zoom lock on iOS/mobile Safari while allowing dedicated fullscreen preview stages
  useEffect(() => {
    const blockGesture = (e: Event) => {
      e.preventDefault();
    };
    document.addEventListener('gesturestart', blockGesture, { passive: false });
    document.addEventListener('gesturechange', blockGesture, { passive: false });
    return () => {
      document.removeEventListener('gesturestart', blockGesture);
      document.removeEventListener('gesturechange', blockGesture);
    };
  }, []);

  const handleMobilePaired = (creds: {
    roomId: string;
    token: string;
    tab?: WorkspaceTabId;
    serverOrigin?: string;
  }) => {
    const initialTool: MobileToolId | null =
      creds.tab && creds.tab !== 'connect' ? creds.tab : null;
    const cleanOrigin = sanitizeServerOrigin(creds.serverOrigin) || undefined;
    // If switching to a different PC/device, immediately notify the old device so it disconnects cleanly
    if (
      mobilePair &&
      (mobilePair.roomId.toUpperCase() !== creds.roomId.toUpperCase() ||
        (mobilePair.serverOrigin || '') !== (cleanOrigin || ''))
    ) {
      const oldBase = mobilePair.serverOrigin || '';
      const oldEndpoint = `${oldBase}/api/rooms/${encodeURIComponent(mobilePair.roomId)}/peer-offline`;
      const payload = JSON.stringify({ token: mobilePair.token, role: 'mobile', unlink: true });
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          navigator.sendBeacon(oldEndpoint, new Blob([payload], { type: 'text/plain;charset=UTF-8' }));
        } else {
          void fetch(oldEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: payload,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {
        // Ignore old-device unlink network error (old device may already be offline)
      }
    }
    const record = cleanOrigin
      ? { roomId: creds.roomId, token: creds.token, serverOrigin: cleanOrigin }
      : { roomId: creds.roomId, token: creds.token };
    try {
      localStorage.setItem(MOBILE_PAIR_STORAGE_KEY, JSON.stringify(record));
      sessionStorage.setItem(MOBILE_PAIR_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore
    }
    setMobilePair({
      roomId: creds.roomId,
      token: creds.token,
      serverOrigin: cleanOrigin,
      initialTool,
      pairNonce: Date.now(),
    });
  };

  const handleClearPair = () => {
    try {
      localStorage.removeItem(MOBILE_PAIR_STORAGE_KEY);
      sessionStorage.removeItem(MOBILE_PAIR_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setMobilePair(null);
  };

  const shouldUseMobileFlow = isNativeMobile || launch.explicitMobile || (!isNativeDesktop && isMobileViewport);

  // Public website shows Landing Page directing visitors to install the Windows (.exe) or Android (.apk) native app.
  // Desktop dashboard is strictly exclusive to the native Desktop app; mobile web only enters if explicitly paired via QR.
  const hasExplicitMobilePair = Boolean(isMobileViewport && (mobilePair || (launch.roomId && launch.token)));
  const showPublicLanding = !isNativeApp && !hasExplicitMobilePair && !webDashboardUnlocked;

  useEffect(() => {
    if (showPublicLanding) return;
    void primeStartupPermissions(shouldUseMobileFlow ? 'mobile' : 'pc');
  }, [shouldUseMobileFlow, showPublicLanding]);

  const allowedDesktopTabs = isNativeDesktop
    ? DESKTOP_VALID_TABS
    : DESKTOP_VALID_TABS.filter((t) => !WEB_HIDDEN_SIDEBAR_TABS.includes(t));

  const savedDesktopTab = readSavedDesktopTab();
  const initialDesktopTab: WorkspaceTabId =
    launch.tab && allowedDesktopTabs.includes(launch.tab)
      ? launch.tab
      : launch.directDashboard || webDashboardUnlocked
        ? 'koora'
        : allowedDesktopTabs.includes(savedDesktopTab)
          ? savedDesktopTab
          : 'connect';

  const memoMobilePair = useMemo(
    () =>
      mobilePair
        ? {
            roomId: mobilePair.roomId,
            token: mobilePair.token,
            serverOrigin: mobilePair.serverOrigin,
            pairNonce: mobilePair.pairNonce,
          }
        : null,
    [mobilePair]
  );

  const handleOpenWebDashboard = () => {
    try {
      sessionStorage.setItem('ad_rusty_web_dashboard_unlocked_v1', '1');
      if (window.location.pathname === '/' || window.location.pathname === '') {
        window.history.pushState(null, '', '/d');
      }
    } catch {
      // Ignore storage or history errors
    }
    setWebDashboardUnlocked(true);
  };

  if (showPublicLanding) {
    return (
      <>
        <LandingPage
          isMobileViewport={isMobileViewport}
          onScanQr={() => setLandingScannerOpen(true)}
          onOpenDashboard={handleOpenWebDashboard}
        />
        {landingScannerOpen && (
          <MobileQrScanner
            onPaired={(creds) => {
              setLandingScannerOpen(false);
              handleMobilePaired(creds);
            }}
            onClose={() => setLandingScannerOpen(false)}
            promptHint="Scan your PC's AD Rusty QR code to pair"
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* Shared active icon gradient definition for sidebar & mobile bottom menu */}
      <svg width="0" height="0" aria-hidden="true" className="fixed pointer-events-none">
        <defs>
          <linearGradient id="ad-active-icon-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style={{ stopColor: 'var(--accent-grad-from)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--accent-grad-to)' }} />
          </linearGradient>
        </defs>
      </svg>
      {(isNativeApp || replayTutorial) && (
        <LaunchOnboarding
          forceWalkthrough={replayTutorial}
          onWalkthroughFinished={() => setReplayTutorial(false)}
        />
      )}

      {shouldUseMobileFlow ? (
        <AppUpdaterProvider selfRole="mobile" disabled={!isNativeMobile}>
          <MobileCompanionShell
            pair={memoMobilePair}
            initialTool={
              mobilePair?.initialTool ?? (launch.directDashboard || webDashboardUnlocked ? 'koora' : null)
            }
            onPaired={handleMobilePaired}
            onClearPair={handleClearPair}
            onReplayWalkthrough={() => setReplayTutorial(true)}
          />
          {!isOnline && (
            <div className="btn-primary-rust fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium text-white shadow-lg">
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </div>
          )}
        </AppUpdaterProvider>
      ) : (
        <AppUpdaterProvider selfRole="pc" disabled={!isNativeDesktop}>
          <DesktopWorkspace
            initialTab={initialDesktopTab}
            isOnline={isOnline}
            isNativeDesktop={isNativeDesktop}
            onReplayWalkthrough={() => setReplayTutorial(true)}
          />
        </AppUpdaterProvider>
      )}
    </>
  );
}

const DesktopWorkspace: React.FC<{
  initialTab: WorkspaceTabId;
  isOnline: boolean;
  isNativeDesktop?: boolean;
  onReplayWalkthrough: () => void;
}> = ({ initialTab, isOnline, isNativeDesktop = false, onReplayWalkthrough }) => {
  const session = useRustySession('pc');
  const pwa = usePWAInstall();

  return (
    <RemoteFilesProvider session={session} selfRole="pc">
      <MirrorStreamProvider session={session} selfRole="pc">
        <AudioRelayProvider session={session} selfRole="pc">
          <VideoPipProvider session={session} selfRole="pc">
            <DesktopWorkspaceInner
              initialTab={initialTab}
              isOnline={isOnline}
              isNativeDesktop={isNativeDesktop}
              onReplayWalkthrough={onReplayWalkthrough}
              session={session}
              pwa={pwa}
            />
          </VideoPipProvider>
        </AudioRelayProvider>
      </MirrorStreamProvider>
    </RemoteFilesProvider>
  );
};

const DesktopWorkspaceInner: React.FC<{
  initialTab: WorkspaceTabId;
  isOnline: boolean;
  isNativeDesktop?: boolean;
  onReplayWalkthrough: () => void;
  session: RustySessionApi;
  pwa: ReturnType<typeof usePWAInstall>;
}> = ({ initialTab, isOnline, isNativeDesktop = false, onReplayWalkthrough, session, pwa }) => {
  const [activeTab, setActiveTabState] = useState<WorkspaceTabId>(initialTab);
  const [qrOpen, setQrOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [streamDiagOpen, setStreamDiagOpen] = useState(false);
  const streamDiagSnap = useSyncExternalStore(
    streamDiagnostics.subscribe,
    streamDiagnostics.getSnapshot,
    streamDiagnostics.getSnapshot
  );
  const [toolSheetOpen, setToolSheetOpen] = useState(false);
  const [pipRequestBanner, setPipRequestBanner] = useState(false);
  const [windowStreamReq, setWindowStreamReq] = useState<string | null>(null);
  const [autoStartPip, setAutoStartPip] = useState(false);
  const [lastSeenChatTs, setLastSeenChatTs] = useState<number>(() => Date.now());
  const [lastSeenClipTs, setLastSeenClipTs] = useState<number>(() => Date.now());
  const [kooraSubTab, setKooraSubTabState] = useState<'channels' | 'matches'>(
    () => readKooraSession().subTab
  );
  const setKooraSubTab = React.useCallback((next: 'channels' | 'matches') => {
    setKooraSubTabState(next);
    patchKooraSession({ subTab: next });
  }, []);

  const remoteFiles = useRemoteFiles();
  const mirror = useMirrorStream();
  const updater = useSharedUpdater('pc');
  const {
    appTheme,
    accentColor,
    snowMode,
    dynamicIslandEnabled,
    showMessageNotifications,
    showMessagePreviewInNotification,
    showAccessNotifications,
  } = useAppPreferences();

  // Desktop Escape key cleanly dismisses active popovers/sheets/banners in LIFO order
  useBackHandler(Boolean(windowStreamReq), () => setWindowStreamReq(null));
  useBackHandler(pipRequestBanner && activeTab !== 'pip', () => setPipRequestBanner(false));
  useBackHandler(toolSheetOpen, () => setToolSheetOpen(false));
  useBackHandler(qrOpen, () => setQrOpen(false));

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
    if (activeTab === 'drop') {
      setLastSeenChatTs((prev) => {
        const next = Math.max(prev, latestMsgTs, Date.now());
        return next > prev ? next : prev;
      });
    }
  }, [activeTab, latestMsgTs]);

  useEffect(() => {
    if (activeTab === 'clipboard') {
      setLastSeenClipTs((prev) => {
        const next = Math.max(prev, latestClipTs, Date.now());
        return next > prev ? next : prev;
      });
    }
  }, [activeTab, latestClipTs]);

  const boostUnreadDot = useBoostUnreadDot();

  const badges = useMemo<TabBadgeMap>(() => {
    const unreadMsgs =
      activeTab === 'drop'
        ? 0
        : messages.filter((m) => m.senderRole === 'mobile' && m.createdAt > lastSeenChatTs).length;
    const hasNewClip =
      activeTab !== 'clipboard' &&
      clipEntries.some((c) => c.sourceRole === 'mobile' && c.createdAt > lastSeenClipTs);
    return {
      drop: unreadMsgs > 0 ? unreadMsgs : undefined,
      clipboard: hasNewClip ? true : undefined,
      gallery: activeTab !== 'gallery' && remoteFiles.hasPendingRequest ? true : undefined,
      pip: activeTab !== 'pip' && pipRequestBanner ? true : undefined,
      mirror: activeTab !== 'mirror' && mirror.active ? true : undefined,
      boost: activeTab !== 'boost' && boostUnreadDot ? true : undefined,
      lock:
        activeTab !== 'lock' && Boolean(session.state?.proximity.unlockRequestPending)
          ? true
          : undefined,
      settings: activeTab !== 'settings' && updater.info?.updateAvailable ? true : undefined,
    };
  }, [
    activeTab,
    messages,
    lastSeenChatTs,
    clipEntries,
    lastSeenClipTs,
    remoteFiles.hasPendingRequest,
    pipRequestBanner,
    mirror.active,
    boostUnreadDot,
    session.state?.proximity.unlockRequestPending,
    updater.info?.updateAvailable,
  ]);

  const setActiveTab = (tab: WorkspaceTabId) => {
    const safeTab = tab === 'touchpad' || tab === 'processes' ? 'connect' : tab;
    setActiveTabState(safeTab);
    setQrOpen(false);
    setToolSheetOpen(false);
    try {
      localStorage.setItem(DESKTOP_TAB_STORAGE_KEY, safeTab);
      sessionStorage.setItem(DESKTOP_TAB_STORAGE_KEY, safeTab);
    } catch {
      // Ignore
    }
  };

  const subscribeWebRtc = session.subscribeWebRtc;
  const triggerNativeScrcpy = session.triggerNativeScrcpy;

  // Global listener so phone can summon PC Video PiP or live App Window Stream from ANY desktop tab
  useEffect(() => {
    return subscribeWebRtc((signal) => {
      if (signal.channel === 'pip' && signal.signalType === 'request') {
        if (activeTab !== 'pip') {
          setPipRequestBanner(true);
        }
        if (
          isNativeDesktop &&
          showAccessNotifications &&
          (document.hidden || !document.hasFocus())
        ) {
          void fetch('/api/window/prompt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'open',
              kind: 'pip',
              style: dynamicIslandEnabled ? 'island' : 'toast',
              title: 'Phone requested Video PiP',
              subtitle: 'Accept to pick a playing browser tab or video',
              theme: appTheme,
              accent: accentColor,
            }),
          }).catch(() => {});
        }
      } else if (signal.channel === 'pip' && signal.signalType === 'stop') {
        setPipRequestBanner(false);
      } else if (signal.channel === 'mirror' && signal.signalType === 'request-screen' && signal.senderRole === 'mobile') {
        if (
          isNativeDesktop &&
          showAccessNotifications &&
          (document.hidden || !document.hasFocus())
        ) {
          void fetch('/api/window/prompt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'open',
              kind: 'mirror-request',
              style: dynamicIslandEnabled ? 'island' : 'toast',
              title: 'Phone requested PC Screen',
              subtitle: 'Accept to share your PC screen live',
              theme: appTheme,
              accent: accentColor,
            }),
          }).catch(() => {});
        }
      } else if (signal.channel === 'mirror' && signal.signalType === 'request-phone-mirror' && signal.senderRole === 'mobile') {
        setActiveTab('mirror');
        triggerNativeScrcpy();
      } else if (signal.channel === 'mirror' && signal.signalType === 'request' && signal.senderRole === 'mobile') {
        setWindowStreamReq(signal.appName || signal.windowTitle || 'Desktop Window');
      }
    });
  }, [accentColor, activeTab, appTheme, dynamicIslandEnabled, isNativeDesktop, showAccessNotifications, subscribeWebRtc, triggerNativeScrcpy]);

  // Background desktop message notification in bottom-right corner when unfocused
  const lastDesktopNotifiedMsgIdRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!isNativeDesktop || !showMessageNotifications) return;
    const mobileMessages = messages.filter(
      (m) => m.senderRole === 'mobile' && m.createdAt > lastSeenChatTs
    );
    if (mobileMessages.length === 0) return;
    const isUnfocused = document.hidden || !document.hasFocus();
    if (!isUnfocused) return;
    const latest = mobileMessages[mobileMessages.length - 1];
    if (!latest || lastDesktopNotifiedMsgIdRef.current === latest.id) return;
    lastDesktopNotifiedMsgIdRef.current = latest.id;

    const count = mobileMessages.length;
    const countText = `${count} new ${count === 1 ? 'message' : 'messages'}`;
    const senderTitle = latest.senderName || 'Phone';

    const sendPopup = (thumbDataUrl = '') => {
      const previewText = showMessagePreviewInNotification
        ? latest.text?.trim() ||
          (latest.attachment ? `Sent ${latest.attachment.name}` : 'New message')
        : 'You have a new message';
      void fetch('/api/window/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'open',
          kind: 'message',
          style: dynamicIslandEnabled ? 'island' : 'toast',
          title: showMessagePreviewInNotification ? senderTitle : 'New message',
          countText,
          subtitle: previewText.slice(0, 120),
          thumbDataUrl: showMessagePreviewInNotification ? thumbDataUrl : '',
          theme: appTheme,
          accent: accentColor,
        }),
      }).catch(() => {});
    };

    const notifImgSrc = latest.attachment?.url || latest.attachment?.dataUrl || '';
    if (
      showMessagePreviewInNotification &&
      latest.attachment?.isImage &&
      notifImgSrc
    ) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const ratio = Math.min(1, 96 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
          canvas.width = Math.max(1, Math.round((img.naturalWidth || 96) * ratio));
          canvas.height = Math.max(1, Math.round((img.naturalHeight || 96) * ratio));
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
          sendPopup(canvas.toDataURL('image/jpeg', 0.65));
        } catch {
          sendPopup('');
        }
      };
      img.onerror = () => sendPopup('');
      img.src = notifImgSrc;
    } else {
      sendPopup('');
    }
  }, [
    accentColor,
    activeTab,
    appTheme,
    isNativeDesktop,
    lastSeenChatTs,
    messages,
    dynamicIslandEnabled,
    showMessageNotifications,
    showMessagePreviewInNotification,
  ]);

  useEffect(() => {
    if (!isNativeDesktop) return;
    const onPromptDecision = (ev: Event) => {
      try {
        const raw = (ev as CustomEvent<string>).detail;
        if (!raw) return;
        const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const parsed = JSON.parse(atob(b64 + pad)) as {
          kind?: string;
          accepted?: boolean | null;
        };
        if (parsed.kind === 'mirror') {
          if (parsed.accepted === true) {
            mirror.acceptIncomingShare();
            setActiveTab('mirror');
          } else if (parsed.accepted === false) {
            mirror.declineIncomingShare();
          }
        } else if (parsed.kind === 'mirror-request') {
          if (parsed.accepted === true) {
            void fetch('/api/window/show', { method: 'POST' }).catch(() => {});
            setActiveTab('mirror');
            window.setTimeout(() => {
              void mirror.acceptPeerScreenRequest();
            }, 150);
          } else if (parsed.accepted === false) {
            mirror.declinePeerScreenRequest();
          }
        } else if (parsed.kind === 'pip') {
          setPipRequestBanner(false);
          if (parsed.accepted === true) {
            setActiveTab('pip');
            setAutoStartPip(true);
          }
        } else if (parsed.kind === 'message') {
          if (parsed.accepted === true) {
            setActiveTab('drop');
          }
        } else if (parsed.kind === 'boost') {
          if (parsed.accepted === true) {
            setActiveTab('boost');
          }
        }
      } catch {
        // Ignore malformed prompt payload
      }
    };
    window.addEventListener('ad-rusty-prompt-decision', onPromptDecision);
    return () => window.removeEventListener('ad-rusty-prompt-decision', onPromptDecision);
  }, [isNativeDesktop, mirror]);

  useEffect(() => {
    if (!isNativeDesktop && WEB_HIDDEN_SIDEBAR_TABS.includes(activeTab)) {
      setActiveTabState('koora');
    }
  }, [isNativeDesktop, activeTab]);

  useEffect(() => {
    const onTrayNav = (ev: Event) => {
      const tab = (ev as CustomEvent<string>).detail as WorkspaceTabId | undefined;
      if (tab && DESKTOP_VALID_TABS.includes(tab) && (isNativeDesktop || !WEB_HIDDEN_SIDEBAR_TABS.includes(tab))) {
        setActiveTab(tab);
      }
    };
    window.addEventListener('ad-rusty-tray-nav', onTrayNav);
    return () => window.removeEventListener('ad-rusty-tray-nav', onTrayNav);
  }, [isNativeDesktop]);

  const peers = session.state?.peers ?? [];
  const remotePeer =
    session.phase === 'disconnected' ? undefined : peers.find((p) => p.role === 'mobile');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const isFullBleedMessages = activeTab === 'drop';
  const hasToolSheet = activeTab === 'gallery';

  const openConnectQr = () => {
    if (session.phase === 'disconnected' || session.phase === 'error') {
      session.reconnectSession();
    }
    setQrOpen(true);
  };

  return (
    <div className="relative h-screen overflow-hidden app-canvas flex select-none">
      <AmbientGlowBackdrop />
      <RealisticSnowOverlay enabled={snowMode} />
      <DesktopRemoteCursor session={session} />

      {isNativeDesktop && (
        <div
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            if ((e.target as HTMLElement).closest('button')) return;
            void fetch('/api/window/drag', { method: 'POST' }).catch(() => {});
          }}
          className="fixed top-1 right-2.5 z-50 h-[26px] flex items-center gap-0.5 pl-1 opacity-40 hover:opacity-100 transition-opacity duration-150"
        >
          <button
            type="button"
            aria-label="Minimize"
            onClick={() => void fetch('/api/window/minimize', { method: 'POST' }).catch(() => {})}
            className="w-6 h-6 rounded-md hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Minus className="w-2.5 h-2.5" strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label="Maximize"
            onClick={() => void fetch('/api/window/maximize', { method: 'POST' }).catch(() => {})}
            className="w-6 h-6 rounded-md hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Square className="w-2 h-2" strokeWidth={2.1} />
          </button>
          <button
            type="button"
            aria-label="Close to tray"
            onClick={() => void fetch('/api/window/close', { method: 'POST' }).catch(() => {})}
            className="w-6 h-6 rounded-md hover:bg-[#DC2626] text-[var(--text-secondary)] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-2.5 h-2.5" strokeWidth={2.2} />
          </button>
        </div>
      )}

      {/* Relative Dark Sidebar — smoothly expands & shrinks adjacent workspace box */}
      {/* Fixed Sidebar Spacer Container */}
      <div className="hidden md:flex shrink-0 h-full p-3.5 pr-0">
        <HoverSidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          remotePeer={remotePeer}
          peerTelemetry={session.peerTelemetry}
          pingMs={session.pingMs}
          badges={badges}
          hiddenTabs={isNativeDesktop ? undefined : WEB_HIDDEN_SIDEBAR_TABS}
          canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
          onInstallPwa={() => void pwa.install()}
        />
      </div>

      {/* Boxed Rounded Desktop Workspace Container (matches sidebar margins & rounded corners) */}
      <div
        className={`relative z-10 flex-1 min-w-0 h-[calc(100%-1.75rem)] my-3.5 mx-3.5 rounded-[24px] overflow-hidden flex flex-col ${
          activeTab === 'apps' ? 'bg-transparent' : 'desktop-workspace-box'
        }`}
      >
        {isFullBleedMessages ? (
          <div key="desk-drop" className="relative flex-1 min-h-0 min-w-0 flex flex-col section-transition">
            <DropChatView
              session={session}
              selfRole="pc"
              onOpenQr={() => setQrOpen((v) => !v)}
            />
          </div>
        ) : (
          <>
            {/* Locked Non-Scrolling Header Inside Framed Box (Header-Only Frost except desktop Apps) */}
            <header
              data-snow-frost={activeTab === 'apps' ? undefined : 'header'}
              onMouseDown={(e) => {
                if (!isNativeDesktop || e.button !== 0) return;
                if ((e.target as HTMLElement).closest('button, a, input')) return;
                void fetch('/api/window/drag', { method: 'POST' }).catch(() => {});
              }}
              onDoubleClick={(e) => {
                if (!isNativeDesktop) return;
                if ((e.target as HTMLElement).closest('button, a, input')) return;
                void fetch('/api/window/maximize', { method: 'POST' }).catch(() => {});
              }}
              className={`shrink-0 z-30 h-[54px] pl-6 ${
                isNativeDesktop ? 'pr-[78px]' : 'pr-6'
              } ${
                activeTab === 'apps'
                  ? 'bg-transparent'
                  : 'app-header rounded-[18px]'
              } flex items-center justify-between gap-4`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-display text-[15px] font-semibold tracking-tight truncate">
                  {ALL_TAB_LABELS[activeTab]}
                </h1>
                {activeTab === 'koora' && (
                  <button
                    type="button"
                    onClick={() => setStreamDiagOpen(true)}
                    aria-label="Stream error & info"
                    title="Stream Error & Info"
                    className="relative w-7 h-7 rounded-lg hover:bg-white/[0.06] text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-70 hover:opacity-100 flex items-center justify-center transition-all cursor-pointer shrink-0"
                  >
                    <Info className="w-[15px] h-[15px]" />
                    {streamDiagSnap.lastError && (
                      <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </button>
                )}
              </div>

            <div className="flex items-center gap-2">
              {mirror.active && activeTab !== 'mirror' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('mirror')}
                  title="Open live mirror"
                  aria-label="Open live mirror"
                  className="w-9 h-9 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--accent-core)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <MonitorSmartphone className="w-[18px] h-[18px]" strokeWidth={2.2} />
                </button>
              )}

              {pipRequestBanner && activeTab !== 'pip' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pip')}
                  title="Open Video PiP"
                  aria-label="Open Video PiP"
                  className="w-9 h-9 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--accent-core)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Tv className="w-[18px] h-[18px]" strokeWidth={2.2} />
                </button>
              )}

              {activeTab === 'gallery' && remoteFiles.remoteAccessStatus === 'granted' && (
                <>
                  <button
                    type="button"
                    onClick={() => remoteFiles.setGallerySelectMode((v) => !v)}
                    aria-label={remoteFiles.gallerySelectMode ? 'Cancel selection' : 'Select multiple'}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      remoteFiles.gallerySelectMode
                        ? 'bg-[var(--text-primary)]/[0.16] text-[var(--accent-core)]'
                        : 'btn-specular'
                    }`}
                  >
                    <CheckSquare className="w-[17px] h-[17px]" />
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
                    className="btn-specular w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer"
                  >
                    <RefreshArcIcon size={16} spinning={remoteFiles.remoteLoading} />
                  </button>
                </>
              )}

              {hasToolSheet && (
                <button
                  type="button"
                  onClick={() => setToolSheetOpen(true)}
                  aria-label="Menu"
                  className="btn-specular w-9 h-9 rounded-xl flex items-center justify-center"
                >
                  <MoreVertical className="w-[18px] h-[18px]" />
                </button>
              )}

              <button
                type="button"
                data-snow-frost="tab"
                onClick={() => setCommandPaletteOpen(true)}
                title="Search pages & commands (⌘K / Ctrl+K)"
                aria-label="Search commands"
                className="hidden sm:inline-flex items-center gap-1 h-9 px-2.5 rounded-xl bg-white/[0.045] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
              >
                <Command className="w-3.5 h-3.5" />
                <span className="text-[11px] font-medium tracking-tight">K</span>
              </button>

              {activeTab === 'koora' && (
                <div
                  data-snow-frost="tab"
                  data-snow-pile="true"
                  className="tab-tray-specular h-9 p-1 rounded-xl inline-flex items-center gap-0.5 shrink-0"
                >
                  {(isNativeDesktop
                    ? (['channels', 'matches'] as const)
                    : (['matches', 'channels'] as const)
                  ).map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setKooraSubTab(sub)}
                      className={`h-7 px-3 rounded-[8px] text-xs whitespace-nowrap transition-colors duration-150 cursor-pointer ${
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

              {!remotePeer &&
                activeTab !== 'connect' &&
                activeTab !== 'koora' &&
                activeTab !== 'settings' && (
                  <button
                    type="button"
                    onClick={openConnectQr}
                    aria-label="Connect via QR code"
                    className="btn-specular h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Connect</span>
                  </button>
                )}
            </div>
          </header>

          {/* Stable Internal Scroll Area (zero-width overlay scrollbars; independent dual-pane frame for Koora Live) */}
          {activeTab === 'mirror' || activeTab === 'pip' || activeTab === 'koora' ? (
            <main
              key={`desk-${activeTab}`}
              className={`flex-1 min-h-0 desktop-scroll-pane section-transition ${
                activeTab === 'koora'
                  ? 'overflow-y-auto lg:overflow-hidden px-5 pt-4 pb-0 lg:px-7 lg:pt-4 lg:pb-0 flex flex-col'
                  : 'overflow-hidden px-5 py-4 flex flex-col'
              }`}
            >
              <TabErrorBoundary key={`tb-${activeTab}`} tabLabel={ALL_TAB_LABELS[activeTab]}>
              {activeTab === 'pip' && (
                <VideoPipView
                  session={session}
                  selfRole="pc"
                  autoStartCapture={autoStartPip}
                  onAutoStartHandled={() => setAutoStartPip(false)}
                />
              )}
              {activeTab === 'mirror' && <PhoneMirrorView session={session} selfRole="pc" />}
              {activeTab === 'koora' && (
                <React.Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center py-20">
                      <ArcSpinner size={24} className="text-[var(--accent-core)]" />
                    </div>
                  }
                >
                  <KooraLiveView
                    selfRole="pc"
                    apiBase={session.serverOrigin}
                    activeSubTab={kooraSubTab}
                    onChangeSubTab={setKooraSubTab}
                  />
                </React.Suspense>
              )}
              </TabErrorBoundary>
            </main>
          ) : (
            <OverlayScrollArea
              key={`desk-${activeTab}`}
              className="flex-1 min-h-0 section-transition"
              viewportClassName={
                activeTab === 'apps'
                  ? 'px-7 pt-0 pb-6'
                  : 'px-7 py-6'
              }
              containOverscroll={false}
            >
              <TabErrorBoundary key={`tb-${activeTab}`} tabLabel={ALL_TAB_LABELS[activeTab]}>
              {activeTab === 'connect' && (
                <ConnectHubView
                  session={session}
                  pwa={pwa}
                  onOpenSettings={() => setActiveTab('settings')}
                  onSelectTab={setActiveTab}
                />
              )}
              {activeTab === 'clipboard' && <ClipboardView session={session} selfRole="pc" />}
              {activeTab === 'handoff' && <HandoffView session={session} selfRole="pc" />}
              {activeTab === 'otp' && isNativeDesktop && <OtpMirrorView session={session} selfRole="pc" />}
              {activeTab === 'keyboard' && <KeyboardView session={session} selfRole="pc" />}
              {activeTab === 'audio' && <AudioMixerView session={session} selfRole="pc" />}
              {activeTab === 'apps' && (
                <AppsLauncherView
                  session={session}
                  selfRole="pc"
                  sheetOpen={toolSheetOpen}
                  onCloseSheet={() => setToolSheetOpen(false)}
                  onOpenMirror={() => setActiveTab('mirror')}
                />
              )}
              {activeTab === 'gallery' && (
                <GalleryView
                  session={session}
                  selfRole="pc"
                  menuOpen={toolSheetOpen}
                  onCloseMenu={() => setToolSheetOpen(false)}
                />
              )}
              {activeTab === 'network' && <NetworkMonitorView session={session} />}
              {activeTab === 'boost' && (
                <DeviceBoostView
                  session={session}
                  selfRole="pc"
                  isNativeDesktop={isNativeDesktop}
                />
              )}
              {activeTab === 'lock' && isNativeDesktop && <ProximityLockView session={session} selfRole="pc" />}
              {activeTab === 'settings' && (
                <SettingsView
                  session={session}
                  selfRole="pc"
                  isNativeApp={isNativeDesktop}
                  pwa={pwa}
                  onReplayWalkthrough={onReplayWalkthrough}
                  onOpenConnectQr={openConnectQr}
                />
              )}
              </TabErrorBoundary>
            </OverlayScrollArea>
          )}
          </>
        )}
      </div>

      {/* Quiet Floating In-App Update Button strictly inside Native Desktop app (hidden in plain web browser & Settings) */}
      {isNativeDesktop && activeTab !== 'settings' && (
        <FloatingUpdateBadge updater={updater} positionClass="fixed bottom-6 right-6 z-40" />
      )}

      {/* Floating Desktop Prompt when Phone requests PC Screen Share (Accept / Decline from ANY tab) */}
      {mirror.incomingScreenRequest && (
        <div className="fixed top-4 right-5 z-50 rounded-2xl surface-elevated border border-[var(--border-hairline)] px-4 py-3 shadow-2xl flex items-center gap-3 max-w-sm animate-backdrop">
          <span className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
            <MonitorSmartphone className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate">Phone requested PC Screen</p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              Accept to share your PC screen live
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('mirror');
              void mirror.acceptPeerScreenRequest();
            }}
            className="btn-primary-rust h-8 px-3 rounded-lg text-xs font-semibold text-white flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Play className="w-3 h-3" />
            Accept
          </button>
          <button
            type="button"
            onClick={() => mirror.declinePeerScreenRequest()}
            aria-label="Decline screen share"
            className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Desktop Prompt when Phone requests Live App Window Control */}
      {windowStreamReq && !mirror.incomingShareRequest && (
        <div className="fixed top-4 right-5 z-50 rounded-2xl surface-elevated border border-[var(--border-hairline)] px-4 py-3 shadow-2xl flex items-center gap-3 max-w-sm animate-backdrop">
          <span className="w-9 h-9 rounded-xl bg-emerald-500/14 text-emerald-500 flex items-center justify-center shrink-0">
            <AppWindow className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate">Stream {windowStreamReq}</p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              Phone wants to view &amp; control this window
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setWindowStreamReq(null);
              setActiveTab('mirror');
              void mirror.startScreenShare();
            }}
            className="btn-primary-rust h-8 px-3 rounded-lg text-xs font-semibold text-white flex items-center gap-1 shrink-0"
          >
            <Play className="w-3 h-3" />
            Share
          </button>
          <button
            type="button"
            onClick={() => setWindowStreamReq(null)}
            aria-label="Dismiss"
            className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating Desktop Prompt when Phone requests Video PiP from another tab */}
      {pipRequestBanner && activeTab !== 'pip' && !windowStreamReq && (
        <div className="fixed top-4 right-5 z-50 rounded-2xl surface-elevated border border-[var(--border-hairline)] px-4 py-3 shadow-2xl flex items-center gap-3 max-w-sm animate-backdrop">
          <span className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
            <Tv className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate">Phone requested Video PiP</p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              Pick a playing video tab to cast
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPipRequestBanner(false);
              setAutoStartPip(true);
              setActiveTab('pip');
            }}
            className="btn-primary-rust h-8 px-3 rounded-lg text-xs font-semibold text-white flex items-center gap-1 shrink-0"
          >
            <Play className="w-3 h-3" />
            Pick Tab
          </button>
          <button
            type="button"
            onClick={() => setPipRequestBanner(false)}
            aria-label="Dismiss"
            className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Per-Tool QR Popover */}
      <TabQrPopover
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        activeTab={activeTab}
        buildPairingUrl={session.buildPairingUrl}
        roomId={session.roomId}
      />

      {/* Clean Disconnect Confirmation Modal (no PIN / fingerprint) */}
      <DisconnectConfirmDialog
        open={disconnectConfirmOpen}
        onClose={() => setDisconnectConfirmOpen(false)}
        onConfirm={() => session.disconnectSession()}
        peerName={remotePeer?.name}
      />

      <StreamDiagnosticsModal
        open={streamDiagOpen}
        onClose={() => setStreamDiagOpen(false)}
      />

      {/* Global Ctrl+K Command Palette */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        session={session}
        onSelectTab={setActiveTab}
        onOpenQr={openConnectQr}
        hiddenTabs={isNativeDesktop ? undefined : WEB_HIDDEN_SIDEBAR_TABS}
      />

      {/* Proximity Lock Overlay */}
      <PcLockOverlay session={session} />

      {/* Subtle 1-Click OTP Auto-Paste & Instant Handoff Toasts */}
      <LiveBridgeToasts selfRole="pc" apiBase={session.serverOrigin} />

      {/* Persistent Draggable & Resizable Custom Floating PiP Window */}
      <FloatingPipWindow onExpandToPip={() => setActiveTab('pip')} />

      {/* Quiet Toast Stack (hidden on desktop when Dynamic Island is active) */}
      {!dynamicIslandEnabled && session.toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none"
        >
          {session.toasts.map((t) => (
            <div
              key={t.id}
              className="rounded-xl surface-elevated px-3.5 py-2.5 min-w-[190px] max-w-xs"
            >
              <p
                className={`text-xs font-semibold ${
                  t.tone === 'warning'
                    ? 'text-red-400'
                    : t.tone === 'accent'
                      ? 'text-[var(--accent-core)]'
                      : ''
                }`}
              >
                {t.title}
              </p>
              {t.detail && (
                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{t.detail}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {!isOnline && (
        <div className="btn-primary-rust fixed bottom-5 left-24 z-50 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          Offline
        </div>
      )}
    </div>
  );
};
