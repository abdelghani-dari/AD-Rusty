import React, { useEffect, useMemo, useState } from 'react';
import { QrCode, WifiOff } from 'lucide-react';
import { useRustySession } from './hooks/useRustySession';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type { WorkspaceTabId } from './types/rusty';
import { HoverSidebar, WORKSPACE_TABS } from './components/HoverSidebar';
import { TabQrPopover } from './components/TabQrPopover';
import { PcLockOverlay } from './components/PcLockOverlay';
import { MobileCompanionShell } from './components/MobileCompanionShell';
import { MobileQrScanner } from './components/MobileQrScanner';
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
  const tab: WorkspaceTabId = rawTab && VALID_TABS.includes(rawTab) ? rawTab : explicitMobile ? 'drop' : 'connect';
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
  const pwa = usePWAInstall();

  const [mobilePair, setMobilePair] = useState<{
    roomId: string;
    token: string;
    tab: WorkspaceTabId;
  } | null>(() => {
    if (launch.roomId && launch.token) {
      return { roomId: launch.roomId, token: launch.token, tab: launch.tab };
    }
    try {
      const saved = sessionStorage.getItem(MOBILE_PAIR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { roomId: string; token: string };
        if (parsed.roomId && parsed.token) {
          return { roomId: parsed.roomId, token: parsed.token, tab: 'drop' };
        }
      }
    } catch {
      // Ignore
    }
    return null;
  });

  const handleMobilePaired = (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => {
    const next = {
      roomId: creds.roomId,
      token: creds.token,
      tab: creds.tab || 'drop',
    };
    sessionStorage.setItem(
      MOBILE_PAIR_STORAGE_KEY,
      JSON.stringify({ roomId: next.roomId, token: next.token })
    );
    setMobilePair(next);
  };

  const handleMobileRescan = () => {
    sessionStorage.removeItem(MOBILE_PAIR_STORAGE_KEY);
    setMobilePair(null);
  };

  // Mobile phone or explicit QR scan link: NEVER show a PC QR code — open Live Camera QR Scanner or Paired Companion directly!
  const shouldUseMobileFlow = launch.explicitMobile || isMobileViewport;

  if (shouldUseMobileFlow) {
    return (
      <>
        {mobilePair ? (
          <MobileCompanionShell
            roomId={mobilePair.roomId}
            token={mobilePair.token}
            initialTab={mobilePair.tab}
            onRescan={handleMobileRescan}
          />
        ) : (
          <MobileQrScanner
            onPaired={handleMobilePaired}
            canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
            onInstallPwa={() => void pwa.install()}
          />
        )}
        {!isOnline && (
          <div className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3 py-1.5 text-xs font-medium text-white shadow-lg">
            <WifiOff className="w-3.5 h-3.5" />
            Offline
          </div>
        )}
      </>
    );
  }

  return <DesktopWorkspace initialTab={launch.tab} isOnline={isOnline} />;
}

const DesktopWorkspace: React.FC<{ initialTab: WorkspaceTabId; isOnline: boolean }> = ({
  initialTab,
  isOnline,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>(initialTab);
  const [qrOpen, setQrOpen] = useState(false);

  const session = useRustySession('pc');
  const pwa = usePWAInstall();

  const peers = session.state?.peers ?? [];
  const phoneConnected = peers.some((p) => p.role === 'mobile');
  const currentTabMeta = WORKSPACE_TABS.find((t) => t.id === activeTab) || WORKSPACE_TABS[0];

  return (
    <div className="min-h-screen bg-[#08080A] rust-ambient-bg text-zinc-100 flex">
      {/* Hover-Expand Glass Sidebar (10 Clean Icons) */}
      <HoverSidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setQrOpen(false);
        }}
        phoneConnected={phoneConnected}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />

      {/* Main Canvas */}
      <div className="flex-1 pl-[68px] flex flex-col min-w-0">
        {/* Whisper-Minimal Header */}
        <header className="sticky top-0 z-30 h-[64px] px-8 flex items-center justify-between gap-4">
          <h1 className="text-base font-semibold text-white tracking-tight truncate">
            {currentTabMeta.label}
          </h1>

          {activeTab !== 'connect' && (
            <button
              type="button"
              onClick={() => setQrOpen((v) => !v)}
              aria-label="Show tool QR code"
              className="rust-corner-btn w-10 h-10 rounded-xl flex items-center justify-center text-[#FF8A3D] transition-all"
            >
              <QrCode className="w-4 h-4" />
            </button>
          )}
        </header>

        {/* Active Single-Purpose Minimalist Workspace */}
        <main className="flex-1 px-8 pb-8 pt-2">
          {activeTab === 'connect' && <ConnectHubView session={session} pwa={pwa} />}
          {activeTab === 'drop' && <DropChatView session={session} selfRole="pc" />}
          {activeTab === 'touchpad' && <TouchpadView session={session} />}
          {activeTab === 'audio' && <AudioMixerView session={session} />}
          {activeTab === 'apps' && <AppsLauncherView session={session} />}
          {activeTab === 'processes' && <ProcessesView session={session} />}
          {activeTab === 'pip' && <VideoPipView session={session} selfRole="pc" />}
          {activeTab === 'mirror' && <PhoneMirrorView session={session} selfRole="pc" />}
          {activeTab === 'gallery' && <GalleryView session={session} selfRole="pc" />}
          {activeTab === 'lock' && <ProximityLockView session={session} />}
        </main>
      </div>

      {/* Floating Glass Per-Tool QR Popover */}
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
              className="rounded-2xl glass-panel px-4 py-2.5 min-w-[200px] max-w-xs"
            >
              <p
                className={`text-xs font-semibold ${
                  t.tone === 'warning'
                    ? 'text-red-400'
                    : t.tone === 'accent'
                      ? 'text-[#FF8A3D]'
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
