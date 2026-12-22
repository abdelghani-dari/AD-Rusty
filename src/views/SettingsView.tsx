import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Power,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface SettingsViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
  onReplayWalkthrough?: () => void;
}

const GITHUB_REPO_STORAGE_KEY = 'ad_rusty_github_releases_repo_v1';

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
      checked ? 'bg-[#EA580C]' : 'bg-white/[0.12]'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
        checked ? 'translate-x-5.5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  session,
  selfRole,
  pwa,
  onReplayWalkthrough,
}) => {
  const security = session.state?.security ?? {
    requirePin: true,
    disconnectOnExit: true,
    mutualDisconnect: true,
    pinConfigured: true,
  };

  const [showPin, setShowPin] = useState(true);
  const [pinDraft, setPinDraft] = useState('');
  const [copiedPin, setCopiedPin] = useState(false);
  const [nameDraft, setNameDraft] = useState(session.deviceName);
  const [githubRepo, setGithubRepo] = useState<string>(() => {
    try {
      return localStorage.getItem(GITHUB_REPO_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [releaseLinks, setReleaseLinks] = useState<{
    windowsExeUrl: string | null;
    androidApkUrl: string | null;
  }>({ windowsExeUrl: null, androidApkUrl: null });

  useEffect(() => {
    setNameDraft(session.deviceName);
  }, [session.deviceName]);

  useEffect(() => {
    fetch('/api/releases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.githubRepo && !githubRepo) setGithubRepo(data.githubRepo);
        setReleaseLinks({
          windowsExeUrl: data.windowsExeUrl || null,
          androidApkUrl: data.androidApkUrl || null,
        });
      })
      .catch(() => {});
  }, [githubRepo]);

  const effectiveRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(githubRepo.trim())
    ? githubRepo.trim()
    : '';
  const exeUrl =
    releaseLinks.windowsExeUrl ||
    (effectiveRepo ? `https://github.com/${effectiveRepo}/releases/latest/download/AD-Rusty-Setup.exe` : null);
  const apkUrl =
    releaseLinks.androidApkUrl ||
    (effectiveRepo ? `https://github.com/${effectiveRepo}/releases/latest/download/AD-Rusty.apk` : null);

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinDraft.replace(/\D/g, '');
    if (cleaned.length < 4 || cleaned.length > 12) return;
    session.updateSecuritySettings({ newPin: cleaned, requirePin: true });
    setPinDraft('');
    session.pushToast('Pairing password updated', undefined, 'accent');
  };

  const handleRandomizePin = () => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const nextPin = String(100000 + (arr[0] % 900000));
    session.updateSecuritySettings({ newPin: nextPin, requirePin: true });
    session.pushToast('New 6-digit password generated', nextPin, 'accent');
  };

  const handleCopyPin = async () => {
    if (!session.localPin) return;
    try {
      await navigator.clipboard.writeText(session.localPin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 1500);
    } catch {
      // Ignore
    }
  };

  const handleSaveRepo = (value: string) => {
    setGithubRepo(value);
    try {
      if (value.trim()) localStorage.setItem(GITHUB_REPO_STORAGE_KEY, value.trim());
      else localStorage.removeItem(GITHUB_REPO_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Bento Card 1: 6-Digit Pairing Password */}
      <section className="lg:col-span-6 surface-card rounded-2xl p-5 flex flex-col justify-between gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#18181E] flex items-center justify-center text-zinc-200 shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Pairing Password</h2>
              <p className="text-xs text-zinc-500">Require PIN after scanning QR</p>
            </div>
          </div>
          <ToggleSwitch
            checked={security.requirePin}
            onChange={(next) => session.updateSecuritySettings({ requirePin: next })}
            label="Require pairing password"
          />
        </div>

        {selfRole === 'pc' && (
          <div className="space-y-3">
            <div className="px-4 py-3 rounded-xl bg-[#09090B] border border-white/[0.06] flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] text-zinc-500">Current 6-Digit Code</p>
                <p className="text-lg font-mono font-semibold tracking-[0.22em] tabular-nums text-white mt-0.5">
                  {session.localPin
                    ? showPin
                      ? session.localPin
                      : '••••••'
                    : '—'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Hide password' : 'Show password'}
                  className="w-8 h-8 rounded-lg btn-specular flex items-center justify-center text-zinc-300"
                >
                  {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyPin()}
                  aria-label="Copy password"
                  className="w-8 h-8 rounded-lg btn-specular flex items-center justify-center text-zinc-300"
                >
                  {copiedPin ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleRandomizePin}
                  aria-label="Generate random 6-digit password"
                  className="w-8 h-8 rounded-lg btn-specular flex items-center justify-center text-zinc-300"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSavePin} className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
                placeholder="Set custom PIN (4–12 digits)"
                className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#09090B] border border-white/[0.08] text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
              <RustButton
                type="submit"
                variant="secondary"
                size="sm"
                disabled={pinDraft.length < 4}
              >
                Update
              </RustButton>
            </form>
          </div>
        )}
      </section>

      {/* Bento Card 2: Connection Lifecycle Rules */}
      <section className="lg:col-span-6 surface-card rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Disconnect on App Exit</h2>
              <p className="text-xs text-zinc-500">End link when closing app or browser tab</p>
            </div>
            <ToggleSwitch
              checked={security.disconnectOnExit}
              onChange={(next) => session.updateSecuritySettings({ disconnectOnExit: next })}
              label="Disconnect on app exit"
            />
          </div>

          <div className="border-t border-white/[0.06] pt-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Mutual Disconnect</h2>
              <p className="text-xs text-zinc-500">Disconnect both devices when one disconnects</p>
            </div>
            <ToggleSwitch
              checked={security.mutualDisconnect}
              onChange={(next) => session.updateSecuritySettings({ mutualDisconnect: next })}
              label="Mutual disconnect"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center gap-2.5">
          {session.phase === 'disconnected' ? (
            <RustButton variant="primary" size="md" fullWidth onClick={session.reconnectSession}>
              <Power className="w-4 h-4" />
              Reconnect Session
            </RustButton>
          ) : (
            <RustButton variant="danger" size="md" fullWidth onClick={session.disconnectSession}>
              <Power className="w-4 h-4" />
              Disconnect
            </RustButton>
          )}
        </div>
      </section>

      {/* Bento Card 3: End-to-End Encryption & Device Brand */}
      <section className="lg:col-span-6 surface-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#18181E] flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white">End-to-End Encryption</h2>
            <p className="text-xs text-zinc-500 truncate">
              {session.e2eeMode === 'ecdh'
                ? 'ECDH P-256 + AES-256-GCM active'
                : 'AES-256-GCM active · Waiting for peer key'}
            </p>
          </div>
        </div>

        {session.e2eeFingerprint && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-white/[0.06] flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">Safety Key</span>
            <span className="text-xs font-mono tabular-nums text-emerald-400">
              {session.e2eeFingerprint}
            </span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            session.renameDevice(nameDraft);
          }}
          className="space-y-2 pt-1"
        >
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span>Device Display Name</span>
            <span className="truncate max-w-[180px]">{session.deviceBrand}</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              maxLength={36}
              className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#09090B] border border-white/[0.08] text-xs text-white focus:outline-none focus:border-white/25"
            />
            <RustButton type="submit" variant="secondary" size="sm">
              Save
            </RustButton>
          </div>
        </form>
      </section>

      {/* Bento Card 4: Direct Native Apps (.exe & .apk) & PWA Install */}
      <section className="lg:col-span-6 surface-card rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Desktop &amp; Android Apps</h2>
              <p className="text-xs text-zinc-500">Direct installers via GitHub Releases &amp; PWA</p>
            </div>
            {onReplayWalkthrough && (
              <RustButton variant="ghost" size="sm" onClick={onReplayWalkthrough}>
                Tutorial
              </RustButton>
            )}
          </div>

          {pwa.isInstallable && !pwa.isInstalled && (
            <RustButton
              variant="primary"
              size="md"
              fullWidth
              onClick={() => void pwa.install()}
            >
              <Download className="w-4 h-4" />
              Install Standalone App Now
            </RustButton>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {exeUrl ? (
              <a
                href={exeUrl}
                download="AD-Rusty-Setup.exe"
                className="btn-specular h-11 px-3.5 rounded-xl flex items-center justify-between text-xs font-medium text-white"
              >
                <span className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#EA580C]" />
                  Windows Setup
                </span>
                <span className="font-mono text-[10px] text-zinc-400">.exe</span>
              </a>
            ) : (
              <div className="h-11 px-3.5 rounded-xl bg-[#09090B] border border-white/[0.06] flex items-center justify-between text-xs text-zinc-500">
                <span className="flex items-center gap-2">
                  <Laptop className="w-4 h-4" />
                  Windows Setup
                </span>
                <span className="font-mono text-[10px]">.exe</span>
              </div>
            )}

            {apkUrl ? (
              <a
                href={apkUrl}
                download="AD-Rusty.apk"
                className="btn-specular h-11 px-3.5 rounded-xl flex items-center justify-between text-xs font-medium text-white"
              >
                <span className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#EA580C]" />
                  Android App
                </span>
                <span className="font-mono text-[10px] text-zinc-400">.apk</span>
              </a>
            ) : (
              <div className="h-11 px-3.5 rounded-xl bg-[#09090B] border border-white/[0.06] flex items-center justify-between text-xs text-zinc-500">
                <span className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4" />
                  Android App
                </span>
                <span className="font-mono text-[10px]">.apk</span>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 pt-1 border-t border-white/[0.05]">
          <label className="block text-[11px] text-zinc-500">
            GitHub Releases Repo (auto-builds signed .exe &amp; .apk on push)
          </label>
          <input
            type="text"
            value={githubRepo}
            onChange={(e) => handleSaveRepo(e.target.value)}
            placeholder="username/ad-rusty"
            className="w-full h-9 px-3 rounded-xl bg-[#09090B] border border-white/[0.08] text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
          />
        </div>
      </section>
    </div>
  );
};
