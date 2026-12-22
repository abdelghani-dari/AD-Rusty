import React, { useEffect, useMemo, useState } from 'react';
import { MoreVertical, QrCode, WifiOff } from 'lucide-react';
import { useRustySession } from './hooks/useRustySession';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { AppPreferencesProvider } from './hooks/useAppPreferences';
import { RemoteFilesProvider } from './hooks/useRemoteFiles';
import type { WorkspaceTabId } from './types/rusty';
import { ALL_TAB_LABELS, HoverSidebar } from './components/HoverSidebar';
import { TabQrPopover } from './components/TabQrPopover';
import { PcLockOverlay } from './components/PcLockOverlay';
import { MobileCompanionShell, type MobileToolId } from './components/MobileCompanionShell';
import { LaunchOnboarding } from './components/LaunchOnboarding';
import { AmbientGlowBackdrop } from './components/GlassToolCard';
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

const MOBILE_PAIR_STORAGE_KEY = 'ad_rusty_mobile_pair_v1';
const DESKTOP_TAB_STORAGE_KEY = 'ad_rusty_desktop_active_tab_v1';

const VALID_TABS: WorkspaceTabId[] = [
  'connect',
  'drop',
  'clipboard',
  'touchpad',
  'audio',
  'apps',
  'processes',
  'pip',
  'mirror',
  'gallery',
  'lock',
  'settings',
];

const DESKTOP_VALID_TABS: WorkspaceTabId[] = VALID_TABS.filter(
  (t) => t !== 'touchpad' && t !== 'processes'
);

function parseLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const explicitMobile = params.get('mode') === 'mobile';
  const roomId = (params.get('room') || '').toUpperCase();
  const token = params.get('token') || '';
  const rawTab = params.get('tab') as WorkspaceTabId | null;
  const tab: WorkspaceTabId | null = rawTab && VALID_TABS.includes(rawTab) ? rawTab : null;
  return { explicitMobile, roomId, token, tab };
}

function readSavedDesktopTab(): WorkspaceTabId {
  try {
    const saved = sessionStorage.getItem(DESKTOP_TAB_STORAGE_KEY) as WorkspaceTabId | null;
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

export default function App() {
  return (
    <AppPreferencesProvider>
      <AppRoot />
    </AppPreferencesProvider>
  );
}

function AppRoot() {
  const launch = useMemo(() => parseLaunchParams(), []);
  const isMobileViewport = useIsMobileViewport();
  const isOnline = useOnlineStatus();
  const [replayTutorial, setReplayTutorial] = useState(false);

  const [mobilePair, setMobilePair] = useState<{
    roomId: string;
    token: string;
    initialTool: MobileToolId | null;
  } | null>(() => {
    if (launch.roomId && launch.token) {
      const initialTool: MobileToolId | null =
        launch.tab && launch.tab !== 'connect' ? launch.tab : null;
      return { roomId: launch.roomId, token: launch.token, initialTool };
    }
    try {
      const saved = sessionStorage.getItem(MOBILE_PAIR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { roomId: string; token: string };
        if (parsed.roomId && parsed.token) {
          return { roomId: parsed.roomId, token: parsed.token, initialTool: null };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  const handleMobilePaired = (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => {
    const initialTool: MobileToolId | null =
      creds.tab && creds.tab !== 'connect' ? creds.tab : null;
    sessionStorage.setItem(
      MOBILE_PAIR_STORAGE_KEY,
      JSON.stringify({ roomId: creds.roomId, token: creds.token })
    );
    setMobilePair({ roomId: creds.roomId, token: creds.token, initialTool });
  };

  const handleClearPair = () => {
    sessionStorage.removeItem(MOBILE_PAIR_STORAGE_KEY);
    setMobilePair(null);
  };

  const shouldUseMobileFlow = launch.explicitMobile || isMobileViewport;

  const initialDesktopTab: WorkspaceTabId =
    launch.tab && DESKTOP_VALID_TABS.includes(launch.tab) ? launch.tab : readSavedDesktopTab();

  return (
    <>
      <LaunchOnboarding
        forceWalkthrough={replayTutorial}
        onWalkthroughFinished={() => setReplayTutorial(false)}
      />

      {shouldUseMobileFlow ? (
        <>
          <MobileCompanionShell
            pair={mobilePair ? { roomId: mobilePair.roomId, token: mobilePair.token } : null}
            initialTool={mobilePair?.initialTool ?? null}
            onPaired={handleMobilePaired}
            onClearPair={handleClearPair}
            onReplayWalkthrough={() => setReplayTutorial(true)}
          />
          {!isOnline && (
            <div className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3 py-1.5 text-xs font-medium text-white shadow-lg">
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </div>
          )}
        </>
      ) : (
        <DesktopWorkspace
          initialTab={initialDesktopTab}
          isOnline={isOnline}
          onReplayWalkthrough={() => setReplayTutorial(true)}
        />
      )}
    </>
  );
}

const DesktopWorkspace: React.FC<{
  initialTab: WorkspaceTabId;
  isOnline: boolean;
  onReplayWalkthrough: () => void;
}> = ({ initialTab, isOnline, onReplayWalkthrough }) => {
  const [activeTab, setActiveTabState] = useState<WorkspaceTabId>(initialTab);
  const [qrOpen, setQrOpen] = useState(false);
  const [toolSheetOpen, setToolSheetOpen] = useState(false);

  const session = useRustySession('pc');
  const pwa = usePWAInstall();

  const setActiveTab = (tab: WorkspaceTabId) => {
    const safeTab = tab === 'touchpad' || tab === 'processes' ? 'connect' : tab;
    setActiveTabState(safeTab);
    setQrOpen(false);
    setToolSheetOpen(false);
    try {
      sessionStorage.setItem(DESKTOP_TAB_STORAGE_KEY, safeTab);
    } catch {
      // Ignore
    }
  };

  const peers = session.state?.peers ?? [];
  const remotePeer = peers.find((p) => p.role === 'mobile');
  const isFullBleedMessages = activeTab === 'drop';
  const hasToolSheet = activeTab === 'apps' || activeTab === 'gallery';

  return (
    <RemoteFilesProvider session={session} selfRole="pc">
    <div className="relative min-h-screen app-canvas flex overflow-x-hidden">
      <AmbientGlowBackdrop />
      <DesktopRemoteCursor session={session} />

      {/* Hover-Expand Matte Sidebar */}
      <HoverSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        remotePeer={remotePeer}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />

      {/* Main Canvas */}
      {isFullBleedMessages ? (
        <div
          key="desk-drop"
          className="relative z-10 flex-1 pl-[60px] h-screen min-w-0 flex flex-col section-transition"
        >
          <DropChatView
            session={session}
            selfRole="pc"
            onOpenQr={() => setQrOpen((v) => !v)}
          />
        </div>
      ) : (
        <div className="relative z-10 flex-1 pl-[60px] flex flex-col min-w-0">
          {/* Ultra-Minimal Desktop Header */}
          <header className="sticky top-0 z-30 h-[56px] px-7 app-header border-b flex items-center justify-between gap-4">
            <h1 className="font-display text-[15px] font-semibold tracking-tight truncate">
              {ALL_TAB_LABELS[activeTab]}
            </h1>

            <div className="flex items-center gap-2">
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
              {activeTab !== 'connect' && activeTab !== 'settings' && (
                <button
                  type="button"
                  onClick={() => setQrOpen((v) => !v)}
                  aria-label="Show tool QR code"
                  className="btn-specular w-9 h-9 rounded-xl flex items-center justify-center"
                >
                  <QrCode className="w-4 h-4" />
                </button>
              )}
            </div>
          </header>

          {/* Single-Purpose Minimalist Workspace */}
          <main key={`desk-${activeTab}`} className="flex-1 px-7 py-6 section-transition">
            {activeTab === 'connect' && (
              <ConnectHubView
                session={session}
                pwa={pwa}
                onOpenSettings={() => setActiveTab('settings')}
                onSelectTab={setActiveTab}
              />
            )}
            {activeTab === 'clipboard' && <ClipboardView session={session} selfRole="pc" />}
            {activeTab === 'audio' && <AudioMixerView session={session} />}
            {activeTab === 'apps' && (
              <AppsLauncherView
                session={session}
                sheetOpen={toolSheetOpen}
                onCloseSheet={() => setToolSheetOpen(false)}
              />
            )}
            {activeTab === 'pip' && <VideoPipView session={session} selfRole="pc" />}
            {activeTab === 'mirror' && <PhoneMirrorView session={session} selfRole="pc" />}
            {activeTab === 'gallery' && (
              <GalleryView
                session={session}
                selfRole="pc"
                menuOpen={toolSheetOpen}
                onCloseMenu={() => setToolSheetOpen(false)}
              />
            )}
            {activeTab === 'lock' && <ProximityLockView session={session} />}
            {activeTab === 'settings' && (
              <SettingsView
                session={session}
                selfRole="pc"
                pwa={pwa}
                onReplayWalkthrough={onReplayWalkthrough}
              />
            )}
          </main>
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

      {/* Proximity Lock Overlay */}
      <PcLockOverlay session={session} />

      {/* Quiet Toast Stack */}
      {session.toasts.length > 0 && (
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
                      ? 'text-[#EA580C]'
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
        <div className="fixed bottom-5 left-24 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          Offline
        </div>
      )}
    </div>
    </RemoteFilesProvider>
  );
};
