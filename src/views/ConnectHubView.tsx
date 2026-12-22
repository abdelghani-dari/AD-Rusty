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
import { ActionSheet } from '../components/ActionSheet';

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
  const [downloadsOpen, setDownloadsOpen] = useState(false);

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
    <div className="min-h-[calc(100vh-110px)] flex flex-col items-center justify-center px-4 py-6">
      <div className="w-full max-w-sm flex flex-col items-center text-center">
        <PremiumQrCode value={pairingUrl} size={244} />

        <div className="mt-6 flex items-center gap-2.5 text-xs text-zinc-400">
          <span className="font-mono font-semibold tracking-wider tabular-nums text-zinc-200">
            {session.roomId || '—'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {phonePeer ? `${phonePeer.name} connected` : 'Scan with phone'}
          </span>
          {bridgePeer && (
            <>
              <span aria-hidden="true">·</span>
              <span>Bridge active</span>
            </>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <RustButton variant="secondary" size="md" onClick={handleCopy}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy Link'}
          </RustButton>

          <RustButton
            variant="secondary"
            size="md"
            onClick={() => void session.regenerateRoom()}
          >
            <RefreshCw className="w-4 h-4" />
            New QR
          </RustButton>

          <RustButton
            variant="primary"
            size="md"
            onClick={() => setDownloadsOpen(true)}
          >
            <Download className="w-4 h-4" />
            Install &amp; Apps
          </RustButton>
        </div>
      </div>

      <ActionSheet
        open={downloadsOpen}
        onClose={() => setDownloadsOpen(false)}
        title="Install & Companion Downloads"
      >
        <div className="space-y-2.5">
          {pwa.isInstallable && !pwa.isInstalled && (
            <RustButton
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => void pwa.install()}
            >
              <Download className="w-4 h-4" />
              Install Browser App
            </RustButton>
          )}

          <a
            href={session.bridgeDownloadUrl}
            download="ad-rusty-bridge.mjs"
            className="btn-specular h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-100 transition-all"
          >
            <span className="flex items-center gap-2.5">
              <Laptop className="w-4 h-4 text-zinc-400" />
              Windows Local Bridge
            </span>
            <span className="font-mono text-[11px] text-zinc-500">.mjs</span>
          </a>

          <a
            href={session.desktopLauncherUrl}
            download="AD-Rusty-Desktop.bat"
            className="btn-specular h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-100 transition-all"
          >
            <span className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-zinc-400" />
              Windows Desktop Launcher
            </span>
            <span className="font-mono text-[11px] text-zinc-500">.bat</span>
          </a>

          <a
            href={session.androidPackUrl}
            download="ad-rusty-android-apk-config.json"
            className="btn-specular h-12 px-4 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-100 transition-all"
          >
            <span className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-zinc-400" />
              Android APK / TWA Pack
            </span>
            <span className="font-mono text-[11px] text-zinc-500">.json</span>
          </a>
        </div>
      </ActionSheet>
    </div>
  );
};
