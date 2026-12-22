import React, { useEffect, useMemo, useState } from 'react';
import { MoreHorizontal, QrCode, WifiOff } from 'lucide-react';
import { useRustySession } from './hooks/useRustySession';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type { WorkspaceTabId } from './types/rusty';
import { HoverSidebar, WORKSPACE_TABS } from './components/HoverSidebar';
import { TabQrPopover } from './components/TabQrPopover';
import { PcLockOverlay } from './components/PcLockOverlay';
import { MobileCompanionShell, type MobileToolId } from './components/MobileCompanionShell';
import { ConnectHubView } from './views/ConnectHubView';
import { DropChatView } from './views/DropChatView';
import { TouchpadView } from './views/TouchpadView';
import { AudioMixerView } from './views/AudioMixerView';
import { AppsLauncherView } from './views/AppsLauncherView';
import { ProcessesView } from './views/ProcessesView';
import { VideoPipView } from './views/VideoPipView';
import { PhoneMirrorView } from './views/PhoneMirrorView';
import { GalleryView } from './views/GalleryView';
import { ProximityLockView } from './views/ProximityLockView';

const MOBILE_PAIR_STORAGE_KEY = 'ad_rusty_mobile_pair_v1';

const VALID_TABS: WorkspaceTabId[] = [
  'connect',
  'drop',
  'touchpad',
  'audio',
  'apps',
  'processes',
  'pip',
  'mirror',
  'gallery',
  'lock',
];

function parseLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const explicitMobile = params.get('mode') === 'mobile';
  const roomId = (params.get('room') || '').toUpperCase();
  const token = params.get('token') || '';
  const rawTab = params.get('tab') as WorkspaceTabId | null;
  const tab: WorkspaceTabId | null = rawTab && VALID_TABS.includes(rawTab) ? rawTab : null;
  return { explicitMobile, roomId, token, tab };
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
  const launch = useMemo(() => parseLaunchParams(), []);
  const isMobileViewport = useIsMobileViewport();
  const isOnline = useOnlineStatus();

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

  if (shouldUseMobileFlow) {
    return (
      <>
        <MobileCompanionShell
          pair={mobilePair ? { roomId: mobilePair.roomId, token: mobilePair.token } : null}
          initialTool={mobilePair?.initialTool ?? null}
          onPaired={handleMobilePaired}
          onClearPair={handleClearPair}
        />
        {!isOnline && (
          <div className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3 py-1.5 text-xs font-medium text-white shadow-lg">
            <WifiOff className="w-3.5 h-3.5" />
            Offline
          </div>
        )}
      </>
    );
  }

  return <DesktopWorkspace initialTab={launch.tab || 'connect'} isOnline={isOnline} />;
}

const DesktopWorkspace: React.FC<{ initialTab: WorkspaceTabId; isOnline: boolean }> = ({
  initialTab,
  isOnline,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>(initialTab);
  const [qrOpen, setQrOpen] = useState(false);
  const [toolSheetOpen, setToolSheetOpen] = useState(false);

  const session = useRustySession('pc');
  const pwa = usePWAInstall();

  const peers = session.state?.peers ?? [];
  const remotePeer = peers.find((p) => p.role === 'mobile');
  const currentTabMeta = WORKSPACE_TABS.find((t) => t.id === activeTab) || WORKSPACE_TABS[0];
  const isFullBleedMessages = activeTab === 'drop';
  const hasToolSheet = activeTab === 'touchpad' || activeTab === 'apps';

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex overflow-x-hidden">
      {/* Hover-Expand Matte Sidebar */}
      <HoverSidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setQrOpen(false);
          setToolSheetOpen(false);
        }}
        remotePeer={remotePeer}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />

      {/* Main Canvas */}
      {isFullBleedMessages ? (
        <div className="flex-1 pl-[68px] h-screen min-w-0 flex flex-col">
          <DropChatView
            session={session}
            selfRole="pc"
            onOpenQr={() => setQrOpen((v) => !v)}
          />
        </div>
      ) : (
        <div className="flex-1 pl-[68px] flex flex-col min-w-0">
          {/* Ultra-Minimal Desktop Header */}
          <header className="sticky top-0 z-30 h-[58px] px-7 bg-[#09090B]/95 border-b border-white/[0.05] flex items-center justify-between gap-4">
            <h1 className="text-[15px] font-semibold text-white tracking-tight truncate">
              {currentTabMeta.label}
            </h1>

            <div className="flex items-center gap-2">
              {hasToolSheet && (
                <button
                  type="button"
                  onClick={() => setToolSheetOpen(true)}
                  aria-label="Options"
                  className="btn-specular w-9 h-9 rounded-xl flex items-center justify-center text-zinc-300"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              )}
              {activeTab !== 'connect' && (
                <button
                  type="button"
                  onClick={() => setQrOpen((v) => !v)}
                  aria-label="Show tool QR code"
                  className="btn-specular w-9 h-9 rounded-xl flex items-center justify-center text-zinc-200"
                >
                  <QrCode className="w-4 h-4" />
                </button>
              )}
            </div>
          </header>

          {/* Single-Purpose Minimalist Workspace */}
          <main className="flex-1 px-7 py-6">
            {activeTab === 'connect' && <ConnectHubView session={session} pwa={pwa} />}
            {activeTab === 'touchpad' && (
              <TouchpadView
                session={session}
                sheetOpen={toolSheetOpen}
                onCloseSheet={() => setToolSheetOpen(false)}
              />
            )}
            {activeTab === 'audio' && <AudioMixerView session={session} />}
            {activeTab === 'apps' && (
              <AppsLauncherView
                session={session}
                sheetOpen={toolSheetOpen}
                onCloseSheet={() => setToolSheetOpen(false)}
              />
            )}
            {activeTab === 'processes' && <ProcessesView session={session} />}
            {activeTab === 'pip' && <VideoPipView session={session} selfRole="pc" />}
            {activeTab === 'mirror' && <PhoneMirrorView session={session} selfRole="pc" />}
            {activeTab === 'gallery' && <GalleryView session={session} selfRole="pc" />}
            {activeTab === 'lock' && <ProximityLockView session={session} />}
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
                      : 'text-white'
                }`}
              >
                {t.title}
              </p>
              {t.detail && <p className="text-[11px] text-zinc-400 truncate mt-0.5">{t.detail}</p>}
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
  );
};
