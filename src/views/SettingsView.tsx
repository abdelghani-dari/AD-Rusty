import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Laptop,
  Mic,
  Palette,
  Power,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import {
  APP_THEMES,
  BUBBLE_SHAPES,
  CENTER_NAV_OPTIONS,
  CHAT_THEMES,
  useAppPreferences,
} from '../hooks/useAppPreferences';
import { useAppPermissions, type PermissionKey } from '../lib/nativePermissions';
import { useAppUpdater } from '../lib/appVersion';
import { RustButton } from '../components/RustButton';
import { RefreshArcIcon } from '../components/CustomIcons';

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

type SettingsCategoryId = 'appearance' | 'animations' | 'security' | 'device';

const GITHUB_REPO_STORAGE_KEY = 'ad_rusty_github_releases_repo_v1';
const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';

function isNativeCapacitorApk(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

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
      checked ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
        checked ? 'translate-x-5.5' : 'translate-x-0.5'
      }`}
    />
  </button>
);

interface AccordionSectionProps {
  id: SettingsCategoryId;
  open: boolean;
  onToggle: (id: SettingsCategoryId) => void;
  icon: React.ReactNode;
  title: string;
  summary: string;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  id,
  open,
  onToggle,
  icon,
  title,
  summary,
  children,
}) => (
  <section className="surface-card rounded-[20px] overflow-hidden transition-colors">
    <button
      type="button"
      onClick={() => onToggle(id)}
      aria-expanded={open}
      className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div
          className={`w-10 h-10 rounded-[13px] flex items-center justify-center shrink-0 transition-colors ${
            open
              ? 'bg-[var(--bg-subtle)] text-[#EA580C]'
              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-[var(--text-primary)] leading-tight truncate">
            {title}
          </h2>
          <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">{summary}</p>
        </div>
      </div>

      <ChevronDown
        className={`w-4.5 h-4.5 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
          open ? 'rotate-180 text-[var(--text-primary)]' : ''
        }`}
      />
    </button>

    {open && (
      <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[var(--border-hairline)] space-y-4">
        {children}
      </div>
    )}
  </section>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  session,
  selfRole,
  pwa,
  onReplayWalkthrough,
}) => {
  const {
    appTheme,
    setAppTheme,
    chatTheme,
    setChatTheme,
    bubbleShape,
    setBubbleShape,
    animateCards,
    setAnimateCards,
    animateTransitions,
    setAnimateTransitions,
    centerNavAction,
    setCenterNavAction,
    statusBarSpace,
    setStatusBarSpace,
    resetHomeLayout,
  } = useAppPreferences();
  const permissions = useAppPermissions();
  const updater = useAppUpdater(selfRole);
  const [isNativeRustHost, setIsNativeRustHost] = useState(false);

  const security = session.state?.security ?? {
    requirePin: true,
    disconnectOnExit: false,
    mutualDisconnect: false,
    pinConfigured: true,
  };

  const [openCategory, setOpenCategory] = useState<SettingsCategoryId | null>('appearance');
  const [showPin, setShowPin] = useState(true);
  const [pinDraft, setPinDraft] = useState('');
  const [copiedPin, setCopiedPin] = useState(false);
  const [pinSpinning, setPinSpinning] = useState(false);
  const [appsSpinning, setAppsSpinning] = useState(false);
  const [nameDraft, setNameDraft] = useState(session.deviceName);
  const [githubRepo, setGithubRepo] = useState<string>(() => {
    try {
      return localStorage.getItem(GITHUB_REPO_STORAGE_KEY) || DEFAULT_GITHUB_REPO;
    } catch {
      return DEFAULT_GITHUB_REPO;
    }
  });
  const [releaseLinks, setReleaseLinks] = useState<{
    windowsExeUrl: string | null;
    androidApkUrl: string | null;
  }>({
    windowsExeUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty-Setup.exe`,
    androidApkUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty.apk`,
  });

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

    fetch('/api/host/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.isNativeHost || data?.builtinBridge) {
          setIsNativeRustHost(true);
        }
      })
      .catch(() => {});
  }, [githubRepo]);

  // Quietly check for updates when opening Device & Installs if Auto-Check is on
  useEffect(() => {
    if (openCategory === 'device' && updater.autoCheck && !updater.lastCheckedAt) {
      void updater.checkForUpdates(githubRepo);
    }
  }, [openCategory, updater.autoCheck, updater.lastCheckedAt, updater.checkForUpdates, githubRepo]);

  const handleToggleCategory = (id: SettingsCategoryId) => {
    setOpenCategory((prev) => (prev === id ? null : id));
  };

  const effectiveRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(githubRepo.trim())
    ? githubRepo.trim()
    : DEFAULT_GITHUB_REPO;
  const exeUrl =
    effectiveRepo === DEFAULT_GITHUB_REPO && releaseLinks.windowsExeUrl
      ? releaseLinks.windowsExeUrl
      : `https://github.com/${effectiveRepo}/releases/latest/download/AD-Rusty-Setup.exe`;
  const apkUrl =
    effectiveRepo === DEFAULT_GITHUB_REPO && releaseLinks.androidApkUrl
      ? releaseLinks.androidApkUrl
      : `https://github.com/${effectiveRepo}/releases/latest/download/AD-Rusty.apk`;

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinDraft.replace(/\D/g, '');
    if (cleaned.length !== 6) return;
    session.updateSecuritySettings({ newPin: cleaned, requirePin: true });
    setPinDraft('');
    session.pushToast('Pairing PIN updated', undefined, 'accent');
  };

  const handleRandomizePin = () => {
    setPinSpinning(true);
    window.setTimeout(() => setPinSpinning(false), 600);
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const nextPin = String(100000 + (arr[0] % 900000));
    session.updateSecuritySettings({ newPin: nextPin, requirePin: true });
    session.pushToast('New 6-digit PIN generated', nextPin, 'accent');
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

  const currentThemeMeta = APP_THEMES.find((t) => t.id === appTheme) || APP_THEMES[0];
  const currentChatMeta = CHAT_THEMES.find((t) => t.id === chatTheme) || CHAT_THEMES[0];
  const animationSummary =
    animateCards && animateTransitions
      ? 'All motion active'
      : !animateCards && !animateTransitions
        ? 'Reduced motion'
        : animateCards
          ? 'Cards active · Transitions off'
          : 'Transitions active · Cards off';

  const isMobile = selfRole === 'mobile';
  const isNativeApk = isNativeCapacitorApk();

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-4">
      {/* 1. Appearance & Themes */}
      <AccordionSection
        id="appearance"
        open={openCategory === 'appearance'}
        onToggle={handleToggleCategory}
        icon={<Palette className="w-4.5 h-4.5" />}
        title="Appearance & Themes"
        summary={`${currentThemeMeta.label} · ${currentChatMeta.label} chat`}
      >
        {/* Illustrated App Theme Cards (zero solid-orange full fills or harsh borders) */}
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {APP_THEMES.map((theme) => {
              const selected = appTheme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setAppTheme(theme.id)}
                  className={`relative h-[86px] rounded-[16px] overflow-hidden text-left transition-all active:scale-[0.98] ${
                    selected ? 'brightness-110 shadow-[0_10px_28px_rgba(0,0,0,0.35)]' : 'opacity-85 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: theme.previewBg }}
                >
                  <img
                    src={theme.artwork}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${theme.cardOverlay}`}
                  />
                  <div className="relative z-10 h-full p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span
                        className="w-2.5 h-2.5 rounded-full shadow-sm"
                        style={{ backgroundColor: theme.previewAccent }}
                      />
                      {selected && (
                        <span className="w-5 h-5 rounded-full bg-[#EA580C] text-white flex items-center justify-center shadow-md">
                          <Check className="w-3 h-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-[12.5px] font-semibold leading-tight truncate ${
                        theme.id === 'light' ? 'text-zinc-900' : 'text-white'
                      }`}
                    >
                      {theme.label}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Illustrated Chat Theme Cards */}
        <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {CHAT_THEMES.map((ct) => {
              const selected = chatTheme === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => setChatTheme(ct.id)}
                  className={`relative h-[68px] rounded-[14px] overflow-hidden text-left transition-all active:scale-[0.98] ${
                    selected ? 'brightness-110 shadow-[0_8px_22px_rgba(0,0,0,0.3)]' : 'opacity-85 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: ct.otherTailHex }}
                >
                  <img
                    src={ct.artwork}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `linear-gradient(135deg, ${ct.mineTailHex}D9 0%, ${ct.otherTailHex}A6 100%)`,
                    }}
                  />
                  <div className="relative z-10 h-full p-2.5 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span
                        className="w-3 h-3 rounded-full ring-1 ring-white/30"
                        style={{ backgroundColor: ct.swatch }}
                      />
                      {selected && (
                        <span className="w-4.5 h-4.5 rounded-full bg-[#EA580C] text-white flex items-center justify-center shadow-sm">
                          <Check className="w-2.5 h-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <span className="text-[11.5px] font-semibold text-white truncate">
                      {ct.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Message Bubble Shape Picker */}
        <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {BUBBLE_SHAPES.map((shape) => {
              const selected = bubbleShape === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  onClick={() => setBubbleShape(shape.id)}
                  className={`h-11 px-3 rounded-[13px] flex items-center justify-between gap-2 transition-all ${
                    selected
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] brightness-110'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                  }`}
                >
                  <span className="text-[12px] font-medium truncate">{shape.label}</span>
                  {selected ? (
                    <span className="w-4.5 h-4.5 rounded-full bg-[#EA580C] text-white flex items-center justify-center shrink-0">
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    </span>
                  ) : (
                    <span className={`w-4 h-2.5 bg-current opacity-35 shrink-0 ${shape.mineRadius}`} />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {isMobile && (
          <>
            {/* Top Status Bar Safe-Area Space (default ON; turn off for full screen) */}
            <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)]">
                  Top Status Bar Space
                </p>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  Reserve theme-colored space at top for notifications &amp; battery (off for full screen)
                </p>
              </div>
              <ToggleSwitch
                checked={statusBarSpace}
                onChange={setStatusBarSpace}
                label="Toggle top status bar space"
              />
            </div>

            {/* Customizable Center Bottom-Bar Shortcut when paired */}
            <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)]">
                  Center Bar Shortcut
                </p>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Choose what the center button opens once your phone is linked
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CENTER_NAV_OPTIONS.map((opt) => {
                  const selected = centerNavAction === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCenterNavAction(opt.id)}
                      className={`h-11 px-3 rounded-[13px] flex items-center justify-between gap-2 transition-all active:scale-[0.98] ${
                        selected
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] brightness-110'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                      }`}
                    >
                      <span className="text-[12px] font-medium truncate">{opt.label}</span>
                      {selected && (
                        <span className="w-4.5 h-4.5 rounded-full bg-[#EA580C] text-white flex items-center justify-center shrink-0">
                          <Check className="w-2.5 h-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)]">Home Bento Layout</p>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Restore default tile positions and sizes
                </p>
              </div>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  resetHomeLayout();
                  session.pushToast('Home layout reset', undefined, 'neutral');
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </RustButton>
            </div>
          </>
        )}
      </AccordionSection>

      {/* 2. Animations */}
      <AccordionSection
        id="animations"
        open={openCategory === 'animations'}
        onToggle={handleToggleCategory}
        icon={<Sparkles className="w-4.5 h-4.5" />}
        title="Animations"
        summary={animationSummary}
      >
        <div className="space-y-4 pt-1">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Card &amp; Artwork Motion
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                Subtle floating artwork drift and tactile tap response on Home cards
              </p>
            </div>
            <ToggleSwitch
              checked={animateCards}
              onChange={setAnimateCards}
              label="Toggle card artwork animations"
            />
          </div>

          <div className="border-t border-[var(--border-hairline)] pt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Section Transitions
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                Smooth entrance and back transitions when switching views
              </p>
            </div>
            <ToggleSwitch
              checked={animateTransitions}
              onChange={setAnimateTransitions}
              label="Toggle section transition animations"
            />
          </div>
        </div>
      </AccordionSection>

      {/* 3. Security & Link */}
      <AccordionSection
        id="security"
        open={openCategory === 'security'}
        onToggle={handleToggleCategory}
        icon={<KeyRound className="w-4.5 h-4.5" />}
        title="Security & Link"
        summary={
          security.requirePin
            ? '6-digit PIN required · E2EE active'
            : 'Open QR link · E2EE active'
        }
      >
        <div className="space-y-4 pt-1">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Pairing PIN
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                Require 6-digit code once per linked session
              </p>
            </div>
            <ToggleSwitch
              checked={security.requirePin}
              onChange={(next) => session.updateSecuritySettings({ requirePin: next })}
              label="Require pairing PIN"
            />
          </div>

          {selfRole === 'pc' && (
            <div className="space-y-3 pt-1">
              <div className="px-4 py-3 rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10.5px] text-[var(--text-muted)]">Current 6-Digit PIN</p>
                  <p className="text-lg font-mono font-semibold tracking-[0.24em] tabular-nums text-[var(--text-primary)] mt-0.5">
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
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)]"
                  >
                    {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyPin()}
                    aria-label="Copy PIN"
                    className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)]"
                  >
                    {copiedPin ? (
                      <Check className="w-3.5 h-3.5 text-[#EA580C]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleRandomizePin}
                    aria-label="Generate random 6-digit PIN"
                    className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)]"
                  >
                    <RefreshArcIcon size={14} spinning={pinSpinning} />
                  </button>
                </div>
              </div>

              <form onSubmit={handleSavePin} className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Set custom 6-digit PIN"
                  className="flex-1 min-w-0 h-10 px-3.5 rounded-[12px] bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#EA580C]"
                />
                <RustButton
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={pinDraft.length !== 6}
                >
                  Update
                </RustButton>
              </form>
            </div>
          )}

          <div className="border-t border-[var(--border-hairline)] pt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Disconnect on Exit
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                End session when closing app or browser tab
              </p>
            </div>
            <ToggleSwitch
              checked={security.disconnectOnExit}
              onChange={(next) => session.updateSecuritySettings({ disconnectOnExit: next })}
              label="Disconnect on exit"
            />
          </div>

          <div className="border-t border-[var(--border-hairline)] pt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Mutual Disconnect
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                End both sides when one device disconnects
              </p>
            </div>
            <ToggleSwitch
              checked={security.mutualDisconnect}
              onChange={(next) => session.updateSecuritySettings({ mutualDisconnect: next })}
              label="Mutual disconnect"
            />
          </div>

          {session.e2eeFingerprint && (
            <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--bg-input)] border border-[var(--border-hairline)] flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {session.e2eeMode === 'ecdh' ? 'ECDH P-256 · AES-256-GCM' : 'AES-256-GCM Key'}
              </span>
              <span className="text-[11.5px] font-mono tabular-nums text-[var(--text-primary)]">
                {session.e2eeFingerprint}
              </span>
            </div>
          )}

          <div className="pt-1">
            {session.phase === 'disconnected' ? (
              <RustButton variant="primary" size="md" fullWidth onClick={session.reconnectSession}>
                <Power className="w-4 h-4" />
                Reconnect Session
              </RustButton>
            ) : (
              <RustButton variant="danger" size="md" fullWidth onClick={session.disconnectSession}>
                <Power className="w-4 h-4" />
                Disconnect Session
              </RustButton>
            )}
          </div>
        </div>
      </AccordionSection>

      {/* 4. Device & Installs */}
      <AccordionSection
        id="device"
        open={openCategory === 'device'}
        onToggle={handleToggleCategory}
        icon={isMobile ? <Smartphone className="w-4.5 h-4.5" /> : <Laptop className="w-4.5 h-4.5" />}
        title="Device & Installs"
        summary={`${session.deviceName} · ${isMobile ? 'Android APK & PWA' : 'Windows EXE & PWA'}`}
      >
        <div className="space-y-4 pt-1">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              session.renameDevice(nameDraft);
            }}
            className="space-y-2"
          >
            <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
              <span>Device Display Name</span>
              <span className="truncate max-w-[180px]">{session.deviceBrand}</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={36}
                className="flex-1 min-w-0 h-10 px-3.5 rounded-[12px] bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[#EA580C]"
              />
              <RustButton type="submit" variant="secondary" size="sm">
                Save
              </RustButton>
            </div>
          </form>

          {/* Device Permissions & Access (Upfront + Re-request on Mobile & PC) */}
          <div className="p-3.5 rounded-[14px] bg-[var(--bg-subtle)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-[#EA580C] shrink-0" />
                <p className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                  Device Access &amp; Permissions
                </p>
              </div>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => void permissions.requestAll()}
              >
                Allow All
              </RustButton>
            </div>
            <div className="space-y-1.5">
              {(
                [
                  { key: 'camera', label: 'Camera', detail: 'QR code scanner & video', Icon: Camera },
                  { key: 'microphone', label: 'Microphone', detail: 'Audio devices & voice', Icon: Mic },
                  ...(isMobile
                    ? [
                        {
                          key: 'media' as PermissionKey,
                          label: 'Photos & Media',
                          detail: 'Gallery & file sharing',
                          Icon: FolderOpen,
                        },
                      ]
                    : []),
                  { key: 'notifications', label: 'Notifications', detail: 'Connection & alerts', Icon: Bell },
                ] as Array<{
                  key: PermissionKey;
                  label: string;
                  detail: string;
                  Icon: React.FC<{ className?: string }>;
                }>
              ).map(({ key, label, detail, Icon }) => {
                const st = permissions.statuses[key];
                const granted = st === 'granted';
                const blocked = st === 'permanently_denied';
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-[11px] bg-[var(--bg-input)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {label}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-muted)] truncate">{detail}</p>
                      </div>
                    </div>
                    {granted ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        Allowed
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (blocked && permissions.isNativeAndroid) {
                            permissions.openSettings();
                          } else {
                            void permissions.request(key);
                          }
                        }}
                        className="h-7 px-2.5 rounded-lg bg-[#EA580C] hover:brightness-110 text-[11px] font-semibold text-white shrink-0 transition-all"
                      >
                        {blocked && permissions.isNativeAndroid ? 'Settings' : 'Allow'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Direct In-Place App Updates (Windows .exe & Android .apk) */}
          <div className="p-3.5 rounded-[14px] bg-[var(--bg-subtle)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                    App Updates
                  </p>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-input)] font-mono text-[10.5px] text-[var(--text-secondary)]">
                    v{updater.currentVersion}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {updater.info?.updateAvailable
                    ? `Version v${updater.info.latestVersion} is ready — updates in place without losing data`
                    : updater.lastCheckedAt
                      ? `Up to date · Latest release v${updater.info?.latestVersion || updater.currentVersion}`
                      : 'Check for new releases and install updates directly in-app'}
                </p>
              </div>
              <RustButton
                variant="secondary"
                size="sm"
                disabled={
                  updater.phase === 'checking' ||
                  updater.phase === 'downloading' ||
                  updater.phase === 'installing'
                }
                onClick={() => void updater.checkForUpdates(effectiveRepo)}
              >
                <RefreshArcIcon size={14} spinning={updater.phase === 'checking'} />
                <span>Check</span>
              </RustButton>
            </div>

            {(updater.phase === 'downloading' || updater.phase === 'installing') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)] truncate">
                    {updater.statusMessage || 'Downloading update...'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#EA580C]">
                    {updater.percent}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-input)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#EA580C] transition-all duration-200"
                    style={{ width: `${Math.max(4, updater.percent)}%` }}
                  />
                </div>
              </div>
            )}

            {updater.phase === 'permission_required' && (
              <p className="text-[11px] text-amber-400">
                Enable “Allow from this source” in Android settings, then tap Update Now again.
              </p>
            )}

            {updater.errorMessage && (
              <p className="text-[11px] text-red-400">{updater.errorMessage}</p>
            )}

            {updater.info?.updateAvailable &&
              updater.phase !== 'downloading' &&
              updater.phase !== 'installing' && (
                <div className="space-y-2.5 pt-1">
                  {updater.info.releaseNotes && (
                    <div className="max-h-24 overflow-y-auto rounded-[11px] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap">
                      {updater.info.releaseNotes}
                    </div>
                  )}
                  <RustButton
                    variant="primary"
                    size="sm"
                    fullWidth
                    onClick={() => void updater.installUpdateNow()}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Update to v{updater.info.latestVersion} Now
                  </RustButton>
                </div>
              )}

            <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--border-hairline)]">
              <span className="text-[11.5px] text-[var(--text-muted)]">
                Auto-check for updates on open
              </span>
              <ToggleSwitch
                checked={updater.autoCheck}
                onChange={updater.setAutoCheck}
                label="Auto check for app updates"
              />
            </div>
          </div>

          {!isMobile && (
            <div className="p-3.5 rounded-[14px] bg-[var(--bg-subtle)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {isNativeRustHost ? 'Built-In Native Windows Host' : 'PC Native Host Bridge'}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 text-[10.5px] font-medium ${
                        session.bridgeConnected || isNativeRustHost
                          ? 'text-emerald-400'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          session.bridgeConnected || isNativeRustHost
                            ? 'bg-emerald-400'
                            : 'bg-zinc-500'
                        }`}
                      />
                      {session.bridgeConnected || isNativeRustHost ? 'Active' : 'Offline'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {isNativeRustHost
                      ? 'Mouse control, live Windows clipboard, Start Menu apps & processes run natively inside AD Rusty — no extra scripts needed.'
                      : 'Install AD-Rusty-Setup.exe for built-in Windows control, or use the optional .cmd host in browser mode.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isNativeRustHost ? (
                  <RustButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setAppsSpinning(true);
                      window.setTimeout(() => setAppsSpinning(false), 850);
                      session.refreshNativeApps();
                      session.pushToast('Rescanning Windows installed apps', undefined, 'neutral');
                    }}
                  >
                    <RefreshArcIcon size={14} spinning={appsSpinning} />
                    Rescan Installed Apps
                  </RustButton>
                ) : (
                  <a
                    href={session.bridgeDownloadUrl}
                    download="AD-Rusty-Host.cmd"
                    className="h-9 px-3.5 rounded-xl bg-[var(--bg-elevated)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 transition-all"
                  >
                    <Download className="w-3.5 h-3.5 text-[#EA580C]" />
                    Download PC Host (.cmd)
                  </a>
                )}
              </div>
            </div>
          )}

          {isMobile && !isNativeApk && (
            <div className="p-3.5 rounded-[14px] bg-[var(--bg-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Android Native App (.apk)
                </p>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Install native APK for full background reliability &amp; pull-to-refresh
                </p>
              </div>
              <a
                href={apkUrl}
                target="_blank"
                rel="noopener noreferrer"
                download="AD-Rusty.apk"
                className="h-9 px-3.5 rounded-xl bg-[var(--bg-elevated)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 shrink-0 transition-all"
              >
                <Download className="w-3.5 h-3.5 text-[#EA580C]" />
                Get APK
              </a>
            </div>
          )}

          {pwa.isInstallable && !pwa.isInstalled && (
            <RustButton
              variant="primary"
              size="md"
              fullWidth
              onClick={() => void pwa.install()}
            >
              <Download className="w-4 h-4" />
              Install Standalone App
            </RustButton>
          )}

          {/* Device-focused native installer first */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {isMobile ? (
              <>
                <a
                  href={apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="AD-Rusty.apk"
                  className="h-12 px-4 rounded-[13px] bg-[var(--bg-elevated)] hover:brightness-110 flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] transition-all"
                >
                  <span className="flex items-center gap-2.5">
                    <Smartphone className="w-4 h-4 text-[#EA580C]" />
                    Download Android App
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">.apk</span>
                </a>

                <a
                  href={exeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="AD-Rusty-Setup.exe"
                  className="h-12 px-4 rounded-[13px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-between text-xs font-medium text-[var(--text-primary)] transition-all"
                >
                  <span className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-[#EA580C]" />
                    Windows Installer
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">.exe</span>
                </a>
              </>
            ) : (
              <>
                <a
                  href={exeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="AD-Rusty-Setup.exe"
                  className="h-12 px-4 rounded-[13px] bg-[var(--bg-elevated)] hover:brightness-110 flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] transition-all"
                >
                  <span className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-[#EA580C]" />
                    Download Windows Setup
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">.exe</span>
                </a>

                <a
                  href={apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="AD-Rusty.apk"
                  className="h-12 px-4 rounded-[13px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-between text-xs font-medium text-[var(--text-primary)] transition-all"
                >
                  <span className="flex items-center gap-2.5">
                    <Smartphone className="w-4 h-4 text-[#EA580C]" />
                    Android Companion
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">.apk</span>
                </a>
              </>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <label className="block text-[11.5px] text-[var(--text-muted)]">
              GitHub Releases Repo (auto-builds .exe &amp; .apk)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={githubRepo}
                onChange={(e) => handleSaveRepo(e.target.value)}
                placeholder="abdelghani-dari/AD-Rusty"
                className="flex-1 min-w-0 h-10 px-3.5 rounded-[12px] bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#EA580C]"
              />
              {onReplayWalkthrough && (
                <RustButton variant="secondary" size="sm" onClick={onReplayWalkthrough}>
                  Tutorial
                </RustButton>
              )}
            </div>
          </div>
        </div>
      </AccordionSection>
    </div>
  );
};
