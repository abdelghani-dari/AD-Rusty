import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Laptop,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { PremiumQrCode } from '../components/PremiumQrCode';
import { RustButton } from '../components/RustButton';

interface ConnectHubViewProps {
  session: RustySessionApi;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
}

export const ConnectHubView: React.FC<ConnectHubViewProps> = ({ session, pwa }) => {
  const [copied, setCopied] = useState(false);
  const [showDownloads, setShowDownloads] = useState(false);

  const pairingUrl = session.buildPairingUrl('all');
  const peers = session.state?.peers ?? [];
  const phonePeer = peers.find((p) => p.role === 'mobile');
  const bridgePeer = peers.find((p) => p.role === 'bridge');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pairingUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="min-h-[calc(100vh-120px)] flex flex-col items-center justify-center px-2 py-4">
      <div className="w-full max-w-md flex flex-col items-center text-center">
        {/* Soft Ambient Glow Behind Master QR */}
        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-10 rounded-full bg-[#EA580C]/[0.14] blur-3xl"
          />
          <div className="relative">
            <PremiumQrCode value={pairingUrl} size={252} />
          </div>
        </div>

        {/* Minimal Room Code & Live Link State */}
        <div className="mt-7 flex items-center gap-3 text-xs text-zinc-400">
          <span className="font-mono font-semibold tracking-wider tabular-nums text-zinc-200">
            {session.roomId || '—'}
          </span>
          <span aria-hidden="true">·</span>
          <span className={phonePeer ? 'text-[#FF8A3D] font-medium' : 'text-zinc-400'}>
            {phonePeer ? `${phonePeer.name} connected` : 'Scan with phone'}
          </span>
          {bridgePeer && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#FF8A3D] font-medium">Bridge live</span>
            </>
          )}
        </div>

        {/* Minimal Action Row (Only Essential Controls) */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 w-full">
          <RustButton variant="glass" size="md" onClick={handleCopy}>
            {copied ? <Check className="w-4 h-4 text-[#FF8A3D]" /> : <Copy className="w-4 h-4 text-[#FF8A3D]" />}
            {copied ? 'Copied' : 'Copy Link'}
          </RustButton>

          <RustButton
            variant="glass"
            size="md"
            onClick={() => void session.regenerateRoom()}
          >
            <RefreshCw className="w-4 h-4 text-zinc-300" />
            New QR
          </RustButton>

          {pwa.isInstallable && !pwa.isInstalled ? (
            <RustButton variant="primary" size="md" onClick={() => void pwa.install()}>
              <Download className="w-4 h-4" />
              Install App
            </RustButton>
          ) : (
            <RustButton
              variant="primary"
              size="md"
              onClick={() => setShowDownloads((v) => !v)}
            >
              <Download className="w-4 h-4" />
              Apps &amp; Bridge
            </RustButton>
          )}
        </div>

        {/* Clean Expandable Native Downloads Tray */}
        {(showDownloads || (pwa.isInstallable && !pwa.isInstalled)) && (
          <div className="mt-6 w-full rounded-2xl glass-panel p-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <a
                href={session.bridgeDownloadUrl}
                download="ad-rusty-bridge.mjs"
                className="rust-corner-btn h-11 px-3 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-zinc-100 whitespace-nowrap overflow-hidden transition-all"
              >
                <Laptop className="w-3.5 h-3.5 text-[#FF8A3D] shrink-0" />
                <span className="truncate">Win Bridge</span>
              </a>

              <a
                href={session.desktopLauncherUrl}
                download="AD-Rusty-Desktop.bat"
                className="rust-corner-btn h-11 px-3 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-zinc-100 whitespace-nowrap overflow-hidden transition-all"
              >
                <Download className="w-3.5 h-3.5 text-[#FF8A3D] shrink-0" />
                <span className="truncate">Desktop .bat</span>
              </a>

              <a
                href={session.androidPackUrl}
                download="ad-rusty-android-apk-config.json"
                className="rust-corner-btn h-11 px-3 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-zinc-100 whitespace-nowrap overflow-hidden transition-all"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#FF8A3D] shrink-0" />
                <span className="truncate">Android Pack</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
