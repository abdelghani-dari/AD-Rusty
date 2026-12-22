import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Download,
  Fingerprint,
  Images,
  LayoutGrid,
  Link2,
  MessageCircle,
  MoreHorizontal,
  PictureInPicture2,
  Pointer,
  QrCode,
  ScanLine,
  SlidersHorizontal,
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
import { DropChatView } from '../views/DropChatView';
import { TouchpadView } from '../views/TouchpadView';
import { AudioMixerView } from '../views/AudioMixerView';
import { AppsLauncherView } from '../views/AppsLauncherView';
import { ProcessesView } from '../views/ProcessesView';
import { VideoPipView } from '../views/VideoPipView';
import { PhoneMirrorView } from '../views/PhoneMirrorView';
import { GalleryView } from '../views/GalleryView';
import { ProximityLockView } from '../views/ProximityLockView';

export type MobileToolId = Exclude<WorkspaceTabId, 'connect'>;

interface MobileCompanionShellProps {
  pair: { roomId: string; token: string } | null;
  initialTool?: MobileToolId | null;
  onPaired: (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => void;
  onClearPair: () => void;
}

const ALL_TOOLS: Array<{
  id: MobileToolId;
  label: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'drop', label: 'Messages', icon: MessageCircle },
  { id: 'touchpad', label: 'Touchpad', icon: Pointer },
  { id: 'audio', label: 'Audio', icon: SlidersHorizontal },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
  { id: 'processes', label: 'Processes', icon: Activity },
  { id: 'pip', label: 'Video PiP', icon: PictureInPicture2 },
  { id: 'mirror', label: 'Mirror', icon: Smartphone },
  { id: 'gallery', label: 'Gallery', icon: Images },
  { id: 'lock', label: 'Lock', icon: Fingerprint },
];

const TOOL_TITLES: Record<MobileToolId, string> = {
  drop: 'Messages',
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
  pair,
  initialTool = null,
  onPaired,
  onClearPair,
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
          initialTool={initialTool}
          onOpenScanner={() => {
            setPendingTool(null);
            setScannerOpen(true);
          }}
          onDisconnect={onClearPair}
          pwa={pwa}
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
  onOpenScanner: () => void;
  onDisconnect: () => void;
  pwa: ReturnType<typeof usePWAInstall>;
}

const PairedMobileWorkspace: React.FC<PairedMobileWorkspaceProps> = ({
  pair,
  initialTool,
  onOpenScanner,
  onDisconnect,
  pwa,
}) => {
  const [activeTool, setActiveTool] = useState<MobileToolId | null>(initialTool);
  const [menuOpen, setMenuOpen] = useState(false);

  const session = useRustySession('mobile', pair);
  const peers = session.state?.peers ?? [];
  const pcPeer = peers.find((p) => p.role === 'pc');
  const connected = session.phase === 'connected' && Boolean(pcPeer);
  const pcLocked = Boolean(session.state?.proximity.locked);

  // Full-Screen Messages (WhatsApp-style: zero bottom bar, full width & full height)
  if (activeTool === 'drop') {
    return (
      <div className="h-dvh w-full bg-[#09090B]">
        <DropChatView
          session={session}
          selfRole="mobile"
          onBack={() => setActiveTool(null)}
          onOpenQr={onOpenScanner}
        />
      </div>
    );
  }

  // Full-Screen Tool View (bottom bar completely hidden, slim top navbar with Back arrow + ... sheet)
  if (activeTool !== null) {
    const usesBuiltInSheet = activeTool === 'touchpad' || activeTool === 'apps';

    return (
      <div className="min-h-dvh w-full bg-[#09090B] text-zinc-100 flex flex-col overflow-x-hidden">
        <header className="sticky top-0 z-30 h-[54px] px-3 bg-[#0C0C0F] border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setActiveTool(null);
              }}
              aria-label="Back to home"
              className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors shrink-0"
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
            aria-label="Tool options"
            className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-300 flex items-center justify-center transition-colors shrink-0"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </header>

        <main className="flex-1 px-4 py-4 w-full max-w-full overflow-x-hidden">
          {session.phase === 'error' ? (
            <div className="min-h-[65vh] flex flex-col items-center justify-center text-center gap-4 px-4">
              <p className="text-sm font-semibold text-white">Session Expired</p>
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

  // Mobile Home Screen with Clean Tool Launcher Grid + TikTok-Style Bottom Bar
  return (
    <MobileHomeView
      connected={connected}
      pcPeer={pcPeer}
      pcLocked={pcLocked}
      onApproveUnlock={() => session.approveUnlock('Biometric')}
      onSelectTool={(toolId) => setActiveTool(toolId)}
      onOpenScanner={onOpenScanner}
      canInstallPwa={pwa.isInstallable && !pwa.isInstalled}
      onInstallPwa={() => void pwa.install()}
    />
  );
};

const ActiveToolBody: React.FC<{
  tool: Exclude<MobileToolId, 'drop'>;
  session: RustySessionApi;
  menuOpen: boolean;
  onCloseMenu: () => void;
}> = ({ tool, session, menuOpen, onCloseMenu }) => {
  switch (tool) {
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
  }
};

interface MobileHomeViewProps {
  connected: boolean;
  pcPeer?: RoomPeer;
  pcLocked: boolean;
  onApproveUnlock?: () => void;
  onSelectTool: (tool: MobileToolId) => void;
  onOpenScanner: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

const MobileHomeView: React.FC<MobileHomeViewProps> = ({
  connected,
  pcPeer,
  pcLocked,
  onApproveUnlock,
  onSelectTool,
  onOpenScanner,
  canInstallPwa,
  onInstallPwa,
}) => {
  return (
    <div className="min-h-dvh w-full bg-[#09090B] text-zinc-100 flex flex-col overflow-x-hidden">
      {/* Minimal Top Header */}
      <header className="h-[58px] px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={30} />
          <span className="font-display font-bold text-[15px] tracking-tight text-white">
            AD Rusty
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-zinc-400">
            {connected ? (
              <Link2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Unlink2 className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
            )}
            <span className="text-[11px] text-zinc-500 max-w-[120px] truncate">
              {connected && pcPeer ? pcPeer.name : 'Not linked'}
            </span>
          </div>

          {canInstallPwa && (
            <button
              type="button"
              onClick={onInstallPwa}
              aria-label="Install app"
              className="w-8 h-8 rounded-lg btn-specular text-zinc-200 flex items-center justify-center"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* One-Tap Unlock Strip when PC is Locked */}
      {pcLocked && onApproveUnlock && (
        <div className="mx-4 mb-2 px-3.5 py-2.5 rounded-xl bg-[#151519] border border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-medium text-white truncate">PC Locked</span>
          <RustButton variant="primary" size="sm" onClick={onApproveUnlock}>
            <Fingerprint className="w-3.5 h-3.5" />
            Unlock
          </RustButton>
        </div>
      )}

      {/* Clean Minimalist 3-Column Tool Launcher Grid */}
      <main className="flex-1 px-4 pt-3 pb-24 flex flex-col justify-center">
        <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto w-full">
          {ALL_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                className="aspect-square rounded-2xl surface-card hover:bg-[#17171C] active:scale-[0.97] flex flex-col items-center justify-center gap-2.5 px-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              >
                <Icon className="w-6 h-6 text-zinc-200" strokeWidth={1.7} />
                <span className="text-xs font-medium text-zinc-300 truncate max-w-full">
                  {tool.label}
                </span>
              </button>
            );
          })}
        </div>
      </main>

      {/* TikTok-Style Bottom Navigation Bar with Elevated Center Orange QR Circle */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 h-[64px] bg-[#0C0C0F] border-t border-white/[0.06] grid grid-cols-5 items-center px-2"
      >
        <button
          type="button"
          onClick={() => onSelectTool('drop')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-white transition-colors"
        >
          <MessageCircle className="w-5 h-5" strokeWidth={1.8} />
          <span className="text-[10px] font-medium leading-none">Messages</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('touchpad')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-white transition-colors"
        >
          <Pointer className="w-5 h-5" strokeWidth={1.8} />
          <span className="text-[10px] font-medium leading-none">Touchpad</span>
        </button>

        {/* Elevated Center Dark-Orange Circular QR Scanner Button */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label="Scan PC QR Code"
            className="-mt-6 w-14 h-14 rounded-full btn-primary-rust ring-4 ring-[#09090B] flex items-center justify-center active:scale-95 transition-transform"
          >
            <QrCode className="w-6 h-6 text-white" strokeWidth={2} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTool('apps')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-white transition-colors"
        >
          <LayoutGrid className="w-5 h-5" strokeWidth={1.8} />
          <span className="text-[10px] font-medium leading-none">Apps</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('audio')}
          className="h-12 flex flex-col items-center justify-center gap-1 text-zinc-400 hover:text-white transition-colors"
        >
          <SlidersHorizontal className="w-5 h-5" strokeWidth={1.8} />
          <span className="text-[10px] font-medium leading-none">Audio</span>
        </button>
      </nav>
    </div>
  );
};
