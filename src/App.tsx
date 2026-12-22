import React, { useMemo, useState } from 'react';
import { Download, QrCode, Smartphone, WifiOff } from 'lucide-react';
import { useRustySession } from './hooks/useRustySession';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import type { WorkspaceTabId } from './types/rusty';
import { BrandLogo } from './components/BrandLogo';
import { HoverSidebar, WORKSPACE_TABS } from './components/HoverSidebar';
import { TabQrModal } from './components/TabQrModal';
import { PcLockOverlay } from './components/PcLockOverlay';
import { MobileCompanionShell } from './components/MobileCompanionShell';
import { ConnectHubView } from './views/ConnectHubView';
import { DropChatView } from './views/DropChatView';
import { TouchpadView } from './views/TouchpadView';
import { AudioMixerView } from './views/AudioMixerView';
import { AppsProcessView } from './views/AppsProcessView';
import { MirrorPipView } from './views/MirrorPipView';
import { GalleryLockView } from './views/GalleryLockView';

function parseUrlLaunchParams(): {
  mode: 'pc' | 'mobile';
  roomId: string;
  token: string;
  tab: WorkspaceTabId;
} {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') === 'mobile' ? 'mobile' : 'pc';
  const roomId = (params.get('room') || '').toUpperCase();
  const token = params.get('token') || '';
  const rawTab = params.get('tab') as WorkspaceTabId | null;
  const validTabs: WorkspaceTabId[] = [
    'connect',
    'drop',
    'touchpad',
    'audio',
    'apps',
    'mirror',
    'gallery',
  ];
  const tab = rawTab && validTabs.includes(rawTab) ? rawTab : mode === 'mobile' ? 'drop' : 'connect';
  return { mode, roomId, token, tab };
}

export default function App() {
  const launch = useMemo(() => parseUrlLaunchParams(), []);
  const isOnline = useOnlineStatus();

  // If opened by scanning a QR code on a phone, mount the dedicated Mobile Companion PWA directly
  if (launch.mode === 'mobile' && launch.roomId && launch.token) {
    return (
      <>
        <MobileCompanionShell
          roomId={launch.roomId}
          token={launch.token}
          initialTab={launch.tab}
        />
        {!isOnline && (
          <div className="fixed bottom-16 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3 py-1.5 text-xs font-medium text-white shadow-lg">
            <WifiOff className="w-3.5 h-3.5" />
            Offline Mode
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
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [mobilePreviewTab, setMobilePreviewTab] = useState<WorkspaceTabId | null>(null);

  const session = useRustySession('pc');
  const pwa = usePWAInstall();

  const peers = session.state?.peers ?? [];
  const phoneConnected = peers.some((p) => p.role === 'mobile');
  const bridgeConnected = peers.some((p) => p.role === 'bridge');
  const currentTabMeta = WORKSPACE_TABS.find((t) => t.id === activeTab) || WORKSPACE_TABS[0];

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex">
      {/* Hover-Expand Desktop Sidebar */}
      <HoverSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        phoneConnected={phoneConnected}
        bridgeConnected={bridgeConnected}
        canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
        onInstallPwa={() => void pwa.install()}
      />

      {/* Main Content Area offset cleanly for the 72px collapsed sidebar rail */}
      <div className="flex-1 md:pl-[72px] flex flex-col min-w-0">
        {/* Minimalist Single-Row Top Header */}
        <header className="sticky top-0 z-30 h-[68px] px-5 sm:px-8 bg-[#09090B]/90 backdrop-blur-md border-b border-white/[0.06] flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="md:hidden">
              <BrandLogo size={32} />
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-white tracking-tight truncate">
              {currentTabMeta.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {pwa.isInstallable && !pwa.isInstalled && (
              <button
                type="button"
                onClick={() => void pwa.install()}
                className="hidden sm:inline-flex h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#FF7A33]" />
                Install App
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setMobilePreviewTab((prev) => (prev ? null : activeTab === 'connect' ? 'drop' : activeTab))
              }
              className={`h-9 px-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                mobilePreviewTab
                  ? 'bg-[#EA580C]/15 border-[#EA580C]/45 text-[#FF8A3D]'
                  : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-zinc-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {mobilePreviewTab ? 'Hide Phone' : 'Phone View'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center gap-2 transition-all whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5" />
              Tab QR
            </button>
          </div>
        </header>

        {/* Active Minimalist Workspace Viewport */}
        <main className="flex-1 px-5 sm:px-8 py-7 pb-24 md:pb-8">
          {activeTab === 'connect' && (
            <ConnectHubView
              session={session}
              onOpenMobilePreview={(tab) => setMobilePreviewTab(tab)}
              pwa={pwa}
            />
          )}
          {activeTab === 'drop' && <DropChatView session={session} selfRole="pc" />}
          {activeTab === 'touchpad' && <TouchpadView session={session} />}
          {activeTab === 'audio' && <AudioMixerView session={session} />}
          {activeTab === 'apps' && <AppsProcessView session={session} />}
          {activeTab === 'mirror' && <MirrorPipView session={session} selfRole="pc" />}
          {activeTab === 'gallery' && <GalleryLockView session={session} selfRole="pc" />}
        </main>
      </div>

      {/* Mobile Bottom Navigation when Desktop view is opened on narrow screen */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[60px] bg-[#0C0C0F]/95 backdrop-blur-md border-t border-white/[0.07] grid grid-cols-7 items-center px-1"
      >
        {WORKSPACE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-label={tab.label}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                active ? 'text-[#FF7A33]' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span className="text-[9px] font-medium truncate max-w-[46px]">
                {tab.label.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Live Paired Side Phone Companion Drawer (real second WebSocket client!) */}
      {mobilePreviewTab && session.roomId && session.token && (
        <aside
          aria-label="Live Paired Phone Companion"
          className="fixed inset-y-0 right-0 z-40 w-full sm:w-[400px] border-l border-white/[0.09] bg-[#09090B] shadow-[-20px_0_60px_rgba(0,0,0,0.75)] flex flex-col"
        >
          <MobileCompanionShell
            roomId={session.roomId}
            token={session.token}
            initialTab={mobilePreviewTab}
            embedded
            onCloseEmbedded={() => setMobilePreviewTab(null)}
          />
        </aside>
      )}

      {/* Feature-Scoped & All-in-One QR Modal */}
      <TabQrModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        activeTab={activeTab}
        buildPairingUrl={session.buildPairingUrl}
        roomId={session.roomId}
        onOpenMobilePreview={(tab) => setMobilePreviewTab(tab)}
      />

      {/* Fullscreen Proximity Lock Overlay */}
      <PcLockOverlay session={session} />

      {/* Quiet Toast Feedback Stack */}
      {session.toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 pointer-events-none"
        >
          {session.toasts.map((t) => (
            <div
              key={t.id}
              className="rounded-xl bg-[#16161B]/95 backdrop-blur-md border border-white/[0.09] px-4 py-2.5 shadow-xl min-w-[220px] max-w-xs"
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

      {/* Offline Connectivity Indicator */}
      {!isOnline && (
        <div className="fixed bottom-5 left-24 z-50 flex items-center gap-2 rounded-xl bg-[#EA580C] px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-3.5 h-3.5" />
          Offline Mode — Local vault active
        </div>
      )}
    </div>
  );
};
