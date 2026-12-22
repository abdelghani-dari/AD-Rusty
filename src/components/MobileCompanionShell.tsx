import React, { useState } from 'react';
import {
  Activity,
  Download,
  Fingerprint,
  Grid2x2,
  Images,
  LayoutGrid,
  PictureInPicture2,
  Pointer,
  ScanLine,
  Send,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import { useRustySession } from '../hooks/useRustySession';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';
import { DropChatView } from '../views/DropChatView';
import { TouchpadView } from '../views/TouchpadView';
import { AudioMixerView } from '../views/AudioMixerView';
import { AppsLauncherView } from '../views/AppsLauncherView';
import { ProcessesView } from '../views/ProcessesView';
import { VideoPipView } from '../views/VideoPipView';
import { PhoneMirrorView } from '../views/PhoneMirrorView';
import { GalleryView } from '../views/GalleryView';
import { ProximityLockView } from '../views/ProximityLockView';

interface MobileCompanionShellProps {
  roomId: string;
  token: string;
  initialTab?: WorkspaceTabId;
  onRescan: () => void;
}

type MobileToolId = Exclude<WorkspaceTabId, 'connect'>;

const DOCK_TABS: Array<{ id: MobileToolId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'drop', label: 'Drop', icon: Send },
  { id: 'touchpad', label: 'Pad', icon: Pointer },
  { id: 'audio', label: 'Audio', icon: SlidersHorizontal },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
];

const SHEET_TOOLS: Array<{ id: MobileToolId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'processes', label: 'Processes', icon: Activity },
  { id: 'pip', label: 'Video PiP', icon: PictureInPicture2 },
  { id: 'mirror', label: 'Mirror', icon: Smartphone },
  { id: 'gallery', label: 'Gallery', icon: Images },
  { id: 'lock', label: 'Lock', icon: Fingerprint },
];

const TOOL_TITLES: Record<MobileToolId, string> = {
  drop: 'Drop',
  touchpad: 'Touchpad',
  audio: 'Audio',
  apps: 'Apps',
  processes: 'Processes',
  pip: 'Video PiP',
  mirror: 'Mirror',
  gallery: 'Gallery',
  lock: 'Lock',
};

export const MobileCompanionShell: React.FC<MobileCompanionShellProps> = ({
  roomId,
  token,
  initialTab = 'drop',
  onRescan,
}) => {
  const safeInitial: MobileToolId = initialTab === 'connect' ? 'drop' : initialTab;
  const [activeTab, setActiveTab] = useState<MobileToolId>(safeInitial);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const session = useRustySession('mobile', { roomId, token });
  const pwa = usePWAInstall();
  const pcLocked = Boolean(session.state?.proximity.locked);
  const isSheetToolActive = SHEET_TOOLS.some((t) => t.id === activeTab);

  return (
    <div className="min-h-dvh flex flex-col bg-[#08080A] rust-ambient-bg text-zinc-100 overflow-x-hidden">
      {/* Compact 52px Glass Top Bar */}
      <header className="sticky top-0 z-30 h-[52px] px-4 bg-[#0B0B0E]/85 backdrop-blur-2xl shadow-[0_1px_0_rgba(255,255,255,0.045)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={28} />
          <div className="min-w-0 flex items-baseline gap-2">
            <h1 className="text-sm font-semibold text-white truncate">{TOOL_TITLES[activeTab]}</h1>
            <span className="text-[10px] font-mono text-zinc-500 truncate">
              {session.phase === 'connected' ? roomId : 'Linking'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pwa.isInstallable && !pwa.isInstalled && (
            <RustButton variant="primary" size="sm" onClick={() => void pwa.install()} className="h-8 px-2.5">
              <Download className="w-3.5 h-3.5" />
              Install
            </RustButton>
          )}
          <button
            type="button"
            onClick={onRescan}
            aria-label="Scan new PC QR code"
            className="w-9 h-9 rounded-xl bg-white/[0.045] hover:bg-white/[0.09] flex items-center justify-center text-[#FF8A3D] transition-colors"
          >
            <ScanLine className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Instant One-Tap Unlock Strip when PC is locked */}
      {pcLocked && (
        <div className="px-4 py-2 bg-[#EA580C]/16 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium text-white truncate">PC Locked</span>
          <RustButton
            variant="primary"
            size="sm"
            onClick={() => session.approveUnlock('Biometric')}
            className="h-8 px-3"
          >
            <Fingerprint className="w-3.5 h-3.5" />
            Unlock
          </RustButton>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 px-3.5 py-4 pb-20 w-full max-w-full overflow-x-hidden">
        {session.phase === 'error' ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center text-center gap-4 px-4">
            <p className="text-sm font-semibold text-white">Session Expired</p>
            <RustButton variant="primary" size="md" onClick={onRescan}>
              <ScanLine className="w-4 h-4" />
              Scan PC QR
            </RustButton>
          </div>
        ) : (
          <>
            {activeTab === 'drop' && <DropChatView session={session} selfRole="mobile" />}
            {activeTab === 'touchpad' && <TouchpadView session={session} />}
            {activeTab === 'audio' && <AudioMixerView session={session} />}
            {activeTab === 'apps' && <AppsLauncherView session={session} />}
            {activeTab === 'processes' && <ProcessesView session={session} />}
            {activeTab === 'pip' && <VideoPipView session={session} selfRole="mobile" />}
            {activeTab === 'mirror' && <PhoneMirrorView session={session} selfRole="mobile" />}
            {activeTab === 'gallery' && <GalleryView session={session} selfRole="mobile" />}
            {activeTab === 'lock' && <ProximityLockView session={session} />}
          </>
        )}
      </main>

      {/* Uncrowded 5-Slot Thumb-Zone Bottom Dock (60px, >=48px targets) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 h-[60px] bg-[#0B0B0E]/90 backdrop-blur-2xl shadow-[0_-1px_0_rgba(255,255,255,0.05)] grid grid-cols-5 items-center px-1.5"
      >
        {DOCK_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setDrawerOpen(false);
              }}
              className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                active ? 'text-[#FF8A3D]' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-[19px] h-[19px]" />
              <span className="text-[10px] font-medium leading-none">{tab.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
            drawerOpen || isSheetToolActive ? 'text-[#FF8A3D]' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          <Grid2x2 className="w-[19px] h-[19px]" />
          <span className="text-[10px] font-medium leading-none">Tools</span>
        </button>
      </nav>

      {/* Silky Glass Bottom Sheet for Additional Tools */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-[#111115]/95 backdrop-blur-2xl p-5 pb-8 shadow-[0_-20px_60px_rgba(0,0,0,0.8)]"
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-semibold text-zinc-300">More Tools</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close tools"
                className="w-8 h-8 rounded-xl bg-white/[0.06] flex items-center justify-center text-zinc-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {SHEET_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = activeTab === tool.id;
                return (
                  <RustButton
                    key={tool.id}
                    variant={active ? 'primary' : 'glass'}
                    size="lg"
                    fullWidth
                    onClick={() => {
                      setActiveTab(tool.id);
                      setDrawerOpen(false);
                    }}
                    className="justify-start px-4"
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#FF8A3D]'}`} />
                    {tool.label}
                  </RustButton>
                );
              })}

              <RustButton
                variant="glass"
                size="lg"
                fullWidth
                onClick={() => {
                  setDrawerOpen(false);
                  onRescan();
                }}
                className="justify-start px-4"
              >
                <ScanLine className="w-4 h-4 shrink-0 text-[#FF8A3D]" />
                Scan PC QR
              </RustButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
