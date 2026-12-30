import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  FolderOpen,
  Github,
  KeyRound,
  Linkedin,
  Mail,
  Mic,
  Palette,
  Power,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PcUnlockStatus, PeerRole } from '../types/rusty';
import {
  APP_THEMES,
  BUBBLE_SHAPES,
  CENTER_NAV_OPTIONS,
  CHAT_THEMES,
  useAppPreferences,
} from '../hooks/useAppPreferences';
import {
  checkBiometricAvailable,
  getAppLockTriggerMode,
  getBiometricAppLockEnabled,
  getBiometricCapability,
  needsNativeApkUpgrade,
  openAndroidAppInfoSettings,
  promptNativeBiometric,
  setAppLockTriggerMode,
  setBiometricAppLockEnabled,
  useAppPermissions,
  type AppLockTriggerMode,
  type PermissionKey,
} from '../lib/nativePermissions';
import { useSharedUpdater } from '../lib/appVersion';
import { BrandLogo } from '../components/BrandLogo';
import { RustButton } from '../components/RustButton';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { LoadingButtonLabel, OrangeCheckCircle, RefreshArcIcon } from '../components/CustomIcons';
import { isNativeCapacitorApp, useBackHandler } from '../hooks/useBackStack';
import { ActionSheet } from '../components/ActionSheet';
import { ViewportModal } from '../components/ViewportModal';
import { DisconnectConfirmDialog } from '../components/DisconnectConfirmDialog';
import { MinimalPageGlyph } from '../components/FluentIllustrations';

interface SettingsViewProps {
  /** Optional so Settings works fully offline / before scanning a QR code */
  session?: RustySessionApi;
  selfRole: PeerRole;
  isNativeApp?: boolean;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
  onReplayWalkthrough?: () => void;
  onOpenConnectQr?: () => void;
}

type SettingsCategoryId = 'appearance' | 'motion' | 'permissions' | 'security';

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <LiquidSwitch checked={checked} onChange={onChange} label={label} />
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
  <section className="surface-card rounded-[18px] overflow-hidden transition-colors">
    <button
      type="button"
      onClick={() => onToggle(id)}
      aria-expanded={open}
      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <span
          className={`flex items-center justify-center shrink-0 transition-colors ${
            open ? 'text-[var(--accent-core)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight truncate">
            {title}
          </h2>
          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{summary}</p>
        </div>
      </div>

      <ChevronDown
        className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
          open ? 'rotate-180 text-[var(--text-primary)]' : ''
        }`}
      />
    </button>

    {open && (
      <div className="px-4 pb-4 pt-2.5 border-t border-[var(--border-hairline)] space-y-3.5">
        {children}
      </div>
    )}
  </section>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  session,
  selfRole,
  isNativeApp,
  pwa,
  onReplayWalkthrough,
  onOpenConnectQr,
}) => {
  const detectedNativeDesktop =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window ||
      '__TAURI__' in window ||
      (() => {
        try {
          return sessionStorage.getItem('ad_rusty_native_desktop_v1') === '1';
        } catch {
          return false;
        }
      })());
  const isNativeDesktopApp = selfRole === 'pc' && (isNativeApp ?? detectedNativeDesktop);
  const isNativeMobileApp = selfRole === 'mobile' && (isNativeApp ?? isNativeCapacitorApp());
  const showNativeUpdates = isNativeDesktopApp || isNativeMobileApp;
  const {
    appTheme,
    setAppTheme,
    accentColor,
    setAccentColor,
    chatTheme,
    setChatTheme,
    bubbleShape,
    setBubbleShape,
    animateCards,
    setAnimateCards,
    animateTransitions,
    setAnimateTransitions,
    snowMode,
    setSnowMode,
    snowFrostEnabled,
    setSnowFrostEnabled,
    snowFallingEnabled,
    setSnowFallingEnabled,
    snow3dDepthEnabled,
    setSnow3dDepthEnabled,
    snowShakeEnabled,
    setSnowShakeEnabled,
    hideCardDescriptions,
    setHideCardDescriptions,
    dynamicIslandEnabled,
    setDynamicIslandEnabled,
    illustrationMode,
    setIllustrationMode,
    illustrationScope,
    setIllustrationScope,
    centerNavAction,
    setCenterNavAction,
    statusBarSpace,
    setStatusBarSpace,
    showMessageNotifications,
    setShowMessageNotifications,
    showMessagePreviewInNotification,
    setShowMessagePreviewInNotification,
    showAccessNotifications,
    setShowAccessNotifications,
    resetHomeLayout,
  } = useAppPreferences();

  const useAllIllustrations = illustrationMode && illustrationScope === 'all';

  const permissions = useAppPermissions();
  const updater = useSharedUpdater(selfRole === 'mobile' ? 'mobile' : 'pc');

  const security = session?.state?.security ?? {
    requirePin: true,
    disconnectOnExit: false,
    mutualDisconnect: false,
    pinConfigured: true,
  };

  const [openCategory, setOpenCategory] = useState<SettingsCategoryId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [uninstallOpen, setUninstallOpen] = useState(false);
  const [uninstallRemoveData, setUninstallRemoveData] = useState(false);
  const [uninstallBusy, setUninstallBusy] = useState(false);
  const [uninstallFeedback, setUninstallFeedback] = useState<string | null>(null);

  useBackHandler(aboutOpen, () => setAboutOpen(false));
  useBackHandler(uninstallOpen, () => {
    if (!uninstallBusy) setUninstallOpen(false);
  });
  const [showPin, setShowPin] = useState(true);
  const [pinDraft, setPinDraft] = useState('');
  const [copiedPin, setCopiedPin] = useState(false);
  const [pinSpinning, setPinSpinning] = useState(false);
  const [nameDraft, setNameDraft] = useState(session?.deviceName || '');
  const [layoutResetDone, setLayoutResetDone] = useState(false);

  // Mobile Fingerprint App Lock
  const [bioLockEnabled, setBioLockEnabled] = useState<boolean>(() => getBiometricAppLockEnabled());
  const [appLockMode, setAppLockMode] = useState<AppLockTriggerMode>(() => getAppLockTriggerMode());
  const [bioStatusMsg, setBioStatusMsg] = useState<string | null>(null);
  const bioAvail = checkBiometricAvailable();

  // Windows Full Lock-Screen Unlock (DPAPI Vault + SYSTEM Helper)
  const [unlockStatus, setUnlockStatus] = useState<PcUnlockStatus | null>(null);
  const [pcPasswordDraft, setPcPasswordDraft] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockFeedback, setUnlockFeedback] = useState<string | null>(null);

  // Windows Launch in System Tray on Boot (controllable from both Desktop & paired Mobile)
  const [startInTray, setStartInTray] = useState(false);
  const [startupBusy, setStartupBusy] = useState(false);

  const apiOrigin = session?.serverOrigin || '';

  useEffect(() => {
    if (session?.deviceName) setNameDraft(session.deviceName);
  }, [session?.deviceName]);

  const refreshUnlockStatus = async () => {
    if (!session) return;
    try {
      const res = await fetch(`${apiOrigin}/api/unlock/status`);
      if (res.ok) {
        const data = (await res.json()) as PcUnlockStatus;
        setUnlockStatus(data);
      }
    } catch {
      // Ignore offline/preview
    }
  };

  const refreshStartupStatus = async () => {
    if (!session) return;
    try {
      const res = await fetch(`${apiOrigin}/api/system/startup`);
      if (res.ok) {
        const data = (await res.json()) as { startInTray?: boolean };
        if (typeof data.startInTray === 'boolean') {
          setStartInTray(data.startInTray);
        }
      }
    } catch {
      // Ignore offline/preview
    }
  };

  const handleToggleStartInTray = async (next: boolean) => {
    if (!session || startupBusy) return;
    setStartupBusy(true);
    setStartInTray(next);
    try {
      const res = await fetch(`${apiOrigin}/api/system/startup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startInTray: next }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; startInTray?: boolean };
        if (typeof data.startInTray === 'boolean') {
          setStartInTray(data.startInTray);
        }
      }
    } catch {
      // Revert if PC unreachable
      setStartInTray(!next);
    } finally {
      setStartupBusy(false);
    }
  };

  useEffect(() => {
    if (openCategory === 'security' && session) {
      void refreshUnlockStatus();
      void refreshStartupStatus();
    }
  }, [openCategory, session, apiOrigin]);

  const handleToggleBioLock = async (next: boolean) => {
    setBioStatusMsg(null);
    const liveBioAvail = checkBiometricAvailable();
    if (next) {
      if (!liveBioAvail) {
        const cap = getBiometricCapability();
        setBioStatusMsg(
          cap === 'needs_apk_update'
            ? 'Install the latest AD Rusty Android APK update to enable native Fingerprint Lock.'
            : 'Fingerprint or screen lock is unavailable in this browser. Use the AD Rusty Android app.'
        );
        return;
      }
      const res = await promptNativeBiometric(
        'Enable Fingerprint Lock',
        'Verify your fingerprint or screen lock to protect AD Rusty'
      );
      if (!res.ok) {
        setBioStatusMsg(res.error || 'Verification cancelled.');
        return;
      }
      setBiometricAppLockEnabled(true);
      setBioLockEnabled(true);
      session?.pushToast('Fingerprint Lock enabled', 'App & PC unlock protected', 'accent');
    } else {
      if (liveBioAvail) {
        const res = await promptNativeBiometric(
          'Disable Fingerprint Lock',
          'Verify your fingerprint or screen lock to turn off app lock'
        );
        if (!res.ok) {
          setBioStatusMsg(res.error || 'Verification cancelled.');
          return;
        }
      }
      setBiometricAppLockEnabled(false);
      setBioLockEnabled(false);
      session?.pushToast('Fingerprint Lock disabled', undefined, 'neutral');
    }
  };

  const handleSetupUnlockHelper = async () => {
    if (!session || unlockBusy) return;
    setUnlockBusy(true);
    setUnlockFeedback(null);
    try {
      const res = await fetch(`${apiOrigin}/api/unlock/setup-helper`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        detail?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        setUnlockFeedback(data.message || 'Windows Unlock Helper is installed and ready.');
        session.pushToast('PC Unlock Helper ready', undefined, 'accent');
        await refreshUnlockStatus();
      } else {
        setUnlockFeedback(
          data.message || data.detail || data.error || 'Approve the Windows UAC prompt to enable full unlock.'
        );
      }
    } catch {
      setUnlockFeedback('Could not reach Windows PC host.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleSavePcPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || unlockBusy || !pcPasswordDraft.trim()) return;
    setUnlockBusy(true);
    setUnlockFeedback(null);
    try {
      const res = await fetch(`${apiOrigin}/api/unlock/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pcPasswordDraft }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        detail?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        setPcPasswordDraft('');
        setUnlockFeedback('Password encrypted & saved locally on PC.');
        session.pushToast('Windows unlock password saved', undefined, 'accent');
        await refreshUnlockStatus();
      } else {
        setUnlockFeedback(data.message || data.detail || data.error || 'Could not save password.');
      }
    } catch {
      setUnlockFeedback('Could not reach Windows PC host.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleClearPcPassword = async () => {
    if (!session || unlockBusy) return;
    setUnlockBusy(true);
    setUnlockFeedback(null);
    try {
      await fetch(`${apiOrigin}/api/unlock/password`, { method: 'DELETE' });
      setUnlockFeedback('Saved password cleared.');
      await refreshUnlockStatus();
    } catch {
      setUnlockFeedback('Could not reach Windows PC host.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleToggleCategory = (id: SettingsCategoryId) => {
    setOpenCategory((prev) => (prev === id ? null : id));
  };

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    const cleaned = pinDraft.replace(/\D/g, '');
    if (cleaned.length !== 6) return;
    session.updateSecuritySettings({ newPin: cleaned, requirePin: true });
    setPinDraft('');
    session.pushToast('Pairing PIN updated', undefined, 'accent');
  };

  const handleRandomizePin = () => {
    if (!session) return;
    setPinSpinning(true);
    window.setTimeout(() => setPinSpinning(false), 550);
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const nextPin = String(100000 + (arr[0] % 900000));
    session.updateSecuritySettings({ newPin: nextPin, requirePin: true });
    session.pushToast('New 6-digit PIN generated', nextPin, 'accent');
  };

  const handleCopyPin = async () => {
    if (!session?.localPin) return;
    try {
      await navigator.clipboard.writeText(session.localPin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 1500);
    } catch {
      // Ignore
    }
  };

  const isMobile = selfRole === 'mobile';
  const currentThemeMeta = APP_THEMES.find((t) => t.id === appTheme) || APP_THEMES[0];
  const currentChatMeta = CHAT_THEMES.find((t) => t.id === chatTheme) || CHAT_THEMES[0];
  const grantedPermCount = (['camera', 'microphone', ...(isMobile ? ['media'] : []), 'notifications'] as PermissionKey[])
    .filter((k) => permissions.statuses[k] === 'granted').length;
  const totalPermCount = isMobile ? 4 : 3;

  const isUpdating =
    updater.phase === 'downloading' ||
    updater.phase === 'installing' ||
    updater.phase === 'applied';

  return (
    <div className="max-w-5xl mx-auto space-y-3 pb-6 select-none">
      {/* 1. Appearance */}
      <AccordionSection
        id="appearance"
        open={openCategory === 'appearance'}
        onToggle={handleToggleCategory}
        icon={useAllIllustrations ? <MinimalPageGlyph kind="palette" size={22} /> : <Palette className="w-[22px] h-[22px]" strokeWidth={1.7} />}
        title="Appearance"
        summary={`${currentThemeMeta.label} · ${accentColor === 'blue' ? 'Blue' : 'Orange'} · ${currentChatMeta.label}`}
      >
        {/* Accent Color Switcher — Blue (default calm TwinDesk) or Orange */}
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[var(--border-hairline)]">
          <div>
            <p className="text-[12.5px] font-medium text-[var(--text-primary)] leading-tight">Accent Color</p>
            <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">Buttons, toggles & active icons</p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {([
              { id: 'blue' as const, label: 'Blue', dot: 'bg-[#3B82F6]' },
              { id: 'orange' as const, label: 'Orange', dot: 'bg-[#C25E28]' },
            ]).map((opt) => {
              const active = accentColor === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAccentColor(opt.id)}
                  className={`h-7 px-3 rounded-lg text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${opt.dot}`} />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* App Theme Cards — clean artwork, NO top-left dot, glow-free animated checkmark */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {APP_THEMES.map((theme) => {
            const selected = appTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                data-snow-frost="card"
                onClick={() => setAppTheme(theme.id)}
                className={`relative h-[78px] rounded-[14px] overflow-hidden text-left transition-all active:scale-[0.98] ${
                  selected ? 'brightness-105' : 'opacity-85 hover:opacity-100'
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
                <div className="relative z-10 h-full p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-end min-h-[20px]">
                    {selected && <OrangeCheckCircle checked size="sm" />}
                  </div>
                  <p
                    className={`text-[12px] font-semibold leading-tight truncate ${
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

        {/* Chat Theme Cards — NO top-left dot, glow-free animated checkmark */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)]">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {CHAT_THEMES.map((ct) => {
              const selected = chatTheme === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  data-snow-frost="card"
                  onClick={() => setChatTheme(ct.id)}
                  className={`relative h-[62px] rounded-[13px] overflow-hidden text-left transition-all active:scale-[0.98] ${
                    selected ? 'brightness-105' : 'opacity-85 hover:opacity-100'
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
                  <div className="relative z-10 h-full p-2 flex flex-col justify-between">
                    <div className="flex items-center justify-end min-h-[18px]">
                      {selected && <OrangeCheckCircle checked size="sm" />}
                    </div>
                    <span className="text-[11px] font-semibold text-white truncate">
                      {ct.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Message Bubble Shape */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)] grid grid-cols-2 sm:grid-cols-4 gap-2">
          {BUBBLE_SHAPES.map((shape) => {
            const selected = bubbleShape === shape.id;
            return (
              <button
                key={shape.id}
                type="button"
                onClick={() => setBubbleShape(shape.id)}
                className={`h-10 px-3 rounded-[12px] flex items-center justify-between gap-2 transition-colors ${
                  selected
                    ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="text-[12px] font-medium truncate">{shape.label}</span>
                {selected ? (
                  <OrangeCheckCircle checked size="sm" />
                ) : (
                  <span className={`w-4 h-2.5 bg-current opacity-30 shrink-0 ${shape.mineRadius}`} />
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-[var(--text-primary)]">Hide Card Descriptions</span>
          <ToggleSwitch
            checked={hideCardDescriptions}
            onChange={setHideCardDescriptions}
            label="Hide descriptions under home card titles"
          />
        </div>

        {/* Dynamic Island Desktop Notifications */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div>
            <p className="text-[12.5px] text-[var(--text-primary)]">Dynamic Island</p>
            <p className="text-[10.5px] text-[var(--text-muted)]">Top-center glass notifications on desktop</p>
          </div>
          <ToggleSwitch
            checked={dynamicIslandEnabled}
            onChange={setDynamicIslandEnabled}
            label="Toggle Dynamic Island desktop notifications"
          />
        </div>

        {/* 2.5D Illustration Icons Mode (OFF by default) */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[12.5px] text-[var(--text-primary)]">Illustration Icons</p>
              <p className="text-[10.5px] text-[var(--text-muted)]">Layered 2.5D Fluent icon style</p>
            </div>
            <ToggleSwitch
              checked={illustrationMode}
              onChange={setIllustrationMode}
              label="Toggle layered illustration icon mode"
            />
          </div>

          {illustrationMode && (
            <div className="flex items-center justify-between gap-2 pl-3">
              <span className="text-[11.5px] text-[var(--text-secondary)]">Apply to</span>
              <div className="inline-flex p-1 rounded-[12px] bg-[var(--bg-input)]">
                {([
                  { id: 'sidebar' as const, label: 'Sidebar only' },
                  { id: 'all' as const, label: 'Full website' },
                ]).map((opt) => {
                  const active = illustrationScope === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIllustrationScope(opt.id)}
                      className={`h-8 px-3 rounded-[9px] text-[11.5px] flex items-center transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)] font-semibold shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-primary)]">Realistic Snow Mode</span>
            <ToggleSwitch
              checked={snowMode}
              onChange={setSnowMode}
              label="Toggle realistic falling and accumulating snow"
            />
          </div>

          {snowMode && (
            <div className="pl-3 ml-1 border-l border-[var(--border-hairline)] space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] text-[var(--text-primary)]">Freezing Ice</p>
                  <p className="text-[10.5px] text-[var(--text-muted)]">Frost on cards, headers & buttons</p>
                </div>
                <ToggleSwitch
                  checked={snowFrostEnabled}
                  onChange={setSnowFrostEnabled}
                  label="Toggle freezing ice on cards and buttons"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[12px] text-[var(--text-primary)]">Snow Falling</p>
                  <p className="text-[10.5px] text-[var(--text-muted)]">Animated snowflakes</p>
                </div>
                <ToggleSwitch
                  checked={snowFallingEnabled}
                  onChange={setSnowFallingEnabled}
                  label="Toggle falling snow"
                />
              </div>

              {snowFallingEnabled && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[12px] text-[var(--text-primary)]">3D Snow & Stacking</p>
                      <p className="text-[10.5px] text-[var(--text-muted)]">
                        {snow3dDepthEnabled
                          ? 'In-front flakes & snow piles on cards'
                          : 'Background-only snow (no stacking)'}
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={snow3dDepthEnabled}
                      onChange={setSnow3dDepthEnabled}
                      label="Toggle 3D snow and card stacking"
                    />
                  </div>

                  {snow3dDepthEnabled && (
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[12px] text-[var(--text-primary)]">Shake to Scatter</p>
                        <p className="text-[10.5px] text-[var(--text-muted)]">Shake phone to clear piled snow</p>
                      </div>
                      <ToggleSwitch
                        checked={snowShakeEnabled}
                        onChange={setSnowShakeEnabled}
                        label="Toggle shake phone to scatter snow"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {isMobile && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Top Status Bar Space
              </span>
              <ToggleSwitch
                checked={statusBarSpace}
                onChange={setStatusBarSpace}
                label="Toggle top status bar space"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
              <p className="text-[12px] font-medium text-[var(--text-muted)]">Center Shortcut</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CENTER_NAV_OPTIONS.map((opt) => {
                  const selected = centerNavAction === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCenterNavAction(opt.id)}
                      className={`h-10 px-3 rounded-[12px] flex items-center justify-between gap-2 transition-colors active:scale-[0.98] ${
                        selected
                          ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="text-[12px] font-medium truncate">{opt.label}</span>
                      {selected && <OrangeCheckCircle checked size="sm" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Home Layout
              </span>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  resetHomeLayout();
                  setLayoutResetDone(true);
                  session?.pushToast('Home layout reset', undefined, 'neutral');
                  window.setTimeout(() => setLayoutResetDone(false), 1600);
                }}
              >
                {layoutResetDone ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {layoutResetDone ? 'Reset' : 'Restore'}
              </RustButton>
            </div>
          </div>
        )}
      </AccordionSection>

      {/* 2. Motion */}
      <AccordionSection
        id="motion"
        open={openCategory === 'motion'}
        onToggle={handleToggleCategory}
        icon={useAllIllustrations ? <MinimalPageGlyph kind="motion" size={22} /> : <Sparkles className="w-[22px] h-[22px]" strokeWidth={1.7} />}
        title="Motion"
        summary={animateCards || animateTransitions ? 'Smooth' : 'Reduced'}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              Card Motion
            </span>
            <ToggleSwitch
              checked={animateCards}
              onChange={setAnimateCards}
              label="Toggle card motion"
            />
          </div>
          <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-4">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              View Transitions
            </span>
            <ToggleSwitch
              checked={animateTransitions}
              onChange={setAnimateTransitions}
              label="Toggle view transitions"
            />
          </div>
        </div>
      </AccordionSection>

      {/* 3. Permissions (always available even before QR pairing) */}
      <AccordionSection
        id="permissions"
        open={openCategory === 'permissions'}
        onToggle={handleToggleCategory}
        icon={useAllIllustrations ? <MinimalPageGlyph kind="permissions" size={22} /> : <ShieldCheck className="w-[22px] h-[22px]" strokeWidth={1.7} />}
        title="Permissions"
        summary={`${grantedPermCount}/${totalPermCount} allowed`}
      >
        <div className="space-y-2">
          {(
            [
              { key: 'camera', label: 'Camera', Icon: Camera },
              { key: 'microphone', label: 'Microphone', Icon: Mic },
              ...(isMobile ? [{ key: 'media' as PermissionKey, label: 'Photos & Media', Icon: FolderOpen }] : []),
              { key: 'notifications', label: 'Notifications', Icon: Bell },
            ] as Array<{ key: PermissionKey; label: string; Icon: React.FC<{ className?: string }> }>
          ).map(({ key, label, Icon }) => {
            const st = permissions.statuses[key];
            const granted = st === 'granted';
            const blocked = st === 'permanently_denied';
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[12px] bg-[var(--bg-subtle)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                  <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                    {label}
                  </span>
                </div>
                {granted ? (
                  <span
                    aria-label="Allowed"
                    className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={blocked && permissions.isNativeAndroid ? 'Open settings' : 'Request permission'}
                    onClick={() => {
                      if (blocked && permissions.isNativeAndroid) {
                        permissions.openSettings();
                      } else {
                        void permissions.request(key);
                      }
                    }}
                    className="w-7 h-7 rounded-full hover:bg-white/[0.08] text-zinc-500 hover:text-zinc-300 flex items-center justify-center shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" strokeWidth={2.2} />
                  </button>
                )}
              </div>
            );
          })}
          {permissions.isNativeAndroid && grantedPermCount < totalPermCount && (
            <div className="pt-2.5 mt-1 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[var(--text-primary)] leading-tight">
                  Restricted Setting Denied?
                </p>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                  Open App Info → ⋮ → Allow restricted settings
                </p>
              </div>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => openAndroidAppInfoSettings()}
              >
                App Info
              </RustButton>
            </div>
          )}
        </div>
      </AccordionSection>

      {/* 4. Security & Device (always shown on mobile for Fingerprint Lock, and on PC/paired phone) */}
      {(session || isMobile) && (
        <AccordionSection
          id="security"
          open={openCategory === 'security'}
          onToggle={handleToggleCategory}
          icon={useAllIllustrations ? <MinimalPageGlyph kind="security" size={22} /> : <KeyRound className="w-[22px] h-[22px]" strokeWidth={1.7} />}
          title="Security & Device"
          summary={
            session
              ? `${session.deviceName} · ${
                  isMobile && bioLockEnabled
                    ? 'Fingerprint on'
                    : security.requirePin
                      ? 'PIN on'
                      : 'Open QR'
                }`
              : bioLockEnabled
                ? 'Fingerprint lock on'
                : 'Fingerprint & Lock'
          }
        >
          <div className="space-y-3.5">
            {isMobile && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Fingerprint className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                        Fingerprint App Lock
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                        {appLockMode === 'cold_only'
                          ? 'Ask only when reopened after closing app'
                          : appLockMode === 'screen_lock'
                            ? 'Ask after phone screen locks & reopens'
                            : 'Ask every time you return to app'}
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={bioLockEnabled}
                    onChange={(next) => void handleToggleBioLock(next)}
                    label="Toggle fingerprint app lock"
                  />
                </div>

                {bioLockEnabled && (
                  <div className="pl-6.5 space-y-1.5">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      Ask for fingerprint
                    </p>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
                      {(
                        [
                          { id: 'cold_only', label: 'App Closed' },
                          { id: 'screen_lock', label: 'Phone Locked' },
                          { id: 'always', label: 'Always' },
                        ] as const
                      ).map((opt) => {
                        const active = appLockMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setAppLockMode(opt.id);
                              setAppLockTriggerMode(opt.id);
                            }}
                            className={`h-8 px-2 rounded-lg text-[11px] font-semibold transition-all truncate ${
                              active
                                ? 'bg-[var(--accent-core)] text-white shadow-xs'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {bioStatusMsg && (
                  <div className="pl-6.5 space-y-2">
                    <p className="text-[11px] text-amber-400">{bioStatusMsg}</p>
                    {(getBiometricCapability() === 'needs_apk_update' || needsNativeApkUpgrade()) && (
                      <RustButton
                        variant="primary"
                        size="sm"
                        onClick={() => void updater.installUpdateNow()}
                      >
                        <Download className="w-3.5 h-3.5" />
                        {updater.phase === 'downloading'
                          ? `Downloading APK ${updater.percent}%`
                          : 'Update Android APK Now'}
                      </RustButton>
                    )}
                  </div>
                )}
              </div>
            )}

            {session && (
              <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                session.renameDevice(nameDraft);
              }}
              className={`flex items-center gap-2 ${isMobile ? 'border-t border-[var(--border-hairline)] pt-3' : ''}`}
            >
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={36}
                placeholder="Device name"
                className="flex-1 min-w-0 h-10 px-3 rounded-[11px] bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none"
              />
              <RustButton type="submit" variant="secondary" size="sm">
                Save
              </RustButton>
            </form>

            <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-4">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Require 6-Digit PIN
              </span>
              <ToggleSwitch
                checked={security.requirePin}
                onChange={(next) => session.updateSecuritySettings({ requirePin: next })}
                label="Require pairing PIN"
              />
            </div>

            {selfRole === 'pc' && (
              <div className="space-y-2.5">
                <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--bg-input)] flex items-center justify-between gap-3">
                  <span className="text-base font-mono font-semibold tracking-[0.22em] tabular-nums text-[var(--text-primary)]">
                    {session.localPin ? (showPin ? session.localPin : '••••••') : '—'}
                  </span>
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
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleRandomizePin}
                      aria-label="New PIN"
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
                    placeholder="Custom 6-digit PIN"
                    className="flex-1 min-w-0 h-9 px-3 rounded-[11px] bg-[var(--bg-input)] border-0 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none"
                  />
                  <RustButton
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={pinDraft.length !== 6}
                  >
                    Set
                  </RustButton>
                </form>
              </div>
            )}

            <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                  Launch in Tray on Startup
                </p>
                <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                  Auto-start Windows PC hidden in system tray
                </p>
              </div>
              <ToggleSwitch
                checked={startInTray}
                onChange={(next) => void handleToggleStartInTray(next)}
                label="Launch Windows app in system tray on startup"
              />
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-4">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Disconnect on Exit
              </span>
              <ToggleSwitch
                checked={security.disconnectOnExit}
                onChange={(next) => session.updateSecuritySettings({ disconnectOnExit: next })}
                label="Disconnect on exit"
              />
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-4">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Mutual Disconnect
              </span>
              <ToggleSwitch
                checked={security.mutualDisconnect}
                onChange={(next) => session.updateSecuritySettings({ mutualDisconnect: next })}
                label="Mutual disconnect"
              />
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-3 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                    Message Notifications
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                    Show alert when a message arrives while unfocused
                  </p>
                </div>
                <ToggleSwitch
                  checked={showMessageNotifications}
                  onChange={setShowMessageNotifications}
                  label="Toggle message notifications"
                />
              </div>

              {showMessageNotifications && (
                <div className="flex items-center justify-between gap-4 pl-3 border-l border-[var(--border-hairline)]">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-[var(--text-primary)] leading-tight">
                      Show Message Content
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                      Include text or image preview in notifications
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={showMessagePreviewInNotification}
                    onChange={setShowMessagePreviewInNotification}
                    label="Show message content in notification"
                  />
                </div>
              )}

              {selfRole === 'pc' && (
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                      Access Request Popups
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                      Floating Windows popup for phone access requests
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={showAccessNotifications}
                    onChange={setShowAccessNotifications}
                    label="Toggle desktop access request notifications"
                  />
                </div>
              )}
            </div>

            {/* Windows Full Lock-Screen Unlock Vault */}
            <div className="border-t border-[var(--border-hairline)] pt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Unlock className="w-4 h-4 text-[var(--accent-core)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                      Windows PC Unlock
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {unlockStatus?.helperInstalled && unlockStatus?.passwordConfigured
                        ? 'Lock-screen unlock ready'
                        : unlockStatus?.helperInstalled
                          ? 'Helper ready'
                          : 'One-time setup required'}
                    </p>
                  </div>
                </div>

                {!unlockStatus?.helperInstalled && (
                  <RustButton
                    variant="secondary"
                    size="sm"
                    disabled={unlockBusy}
                    onClick={() => void handleSetupUnlockHelper()}
                  >
                    <LoadingButtonLabel loading={unlockBusy} spinnerSize={14}>
                      Enable Helper
                    </LoadingButtonLabel>
                  </RustButton>
                )}
              </div>

              <form onSubmit={(e) => void handleSavePcPassword(e)} className="flex items-center gap-2">
                <input
                  type="password"
                  autoComplete="current-password"
                  value={pcPasswordDraft}
                  onChange={(e) => setPcPasswordDraft(e.target.value)}
                  placeholder={
                    unlockStatus?.passwordConfigured
                      ? 'Update saved Windows password / PIN'
                      : 'Windows password or PIN (encrypted on PC)'
                  }
                  className="flex-1 min-w-0 h-9 px-3 rounded-[11px] bg-[var(--bg-input)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none border-0 shadow-none"
                />
                <RustButton
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={unlockBusy || !pcPasswordDraft.trim()}
                >
                  Save
                </RustButton>
                {unlockStatus?.passwordConfigured && (
                  <button
                    type="button"
                    aria-label="Clear saved password"
                    disabled={unlockBusy}
                    onClick={() => void handleClearPcPassword()}
                    className="w-9 h-9 rounded-[11px] bg-[var(--bg-subtle)] hover:text-red-400 text-[var(--text-muted)] flex items-center justify-center shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>

              {unlockFeedback && (
                <p className="text-[11px] text-[var(--text-muted)]">{unlockFeedback}</p>
              )}
            </div>

            <div className="pt-1">
              {session.phase === 'disconnected' ||
              !session.state?.peers.some((p) => p.role !== selfRole && p.role !== 'bridge') ? (
                <RustButton
                  variant="secondary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    if (onOpenConnectQr) {
                      onOpenConnectQr();
                    } else {
                      session.reconnectSession();
                    }
                  }}
                >
                  <QrCode className="w-4 h-4" />
                  Connect
                </RustButton>
              ) : (
                <button
                  type="button"
                  onClick={() => setDisconnectConfirmOpen(true)}
                  className="w-full h-11 px-4 rounded-[13px] bg-red-500/18 hover:bg-red-500/26 text-[13.5px] font-semibold text-zinc-100 flex items-center justify-center gap-2 transition-colors active:scale-[0.985] cursor-pointer"
                >
                  <Power className="w-4 h-4 text-red-300" />
                  Disconnect
                </button>
              )}
            </div>
              </>
            )}
          </div>
        </AccordionSection>
      )}

      {/* Standalone Info & Updates Box — Separate from Settings Accordion */}
      <section className="surface-card rounded-[18px] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-display text-[14px] font-semibold text-[var(--text-primary)] leading-tight">
                AD Rusty
              </p>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                v{updater.currentVersion}
              </span>
            </div>
            <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
              {!showNativeUpdates
                ? 'Web companion'
                : isUpdating
                  ? updater.statusMessage || `Installing v${updater.info?.latestVersion || 'latest'}...`
                  : updater.needsNativeApk
                    ? 'Full Android package update required'
                    : updater.info?.updateAvailable
                      ? updater.requiresFullInstall
                        ? `Full update v${updater.info.latestVersion} ready`
                        : `Update v${updater.info.latestVersion} available`
                      : updater.lastCheckedAt
                        ? 'Up to date'
                        : 'Direct LAN companion'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onReplayWalkthrough && !isUpdating && (
              <button
                type="button"
                onClick={onReplayWalkthrough}
                aria-label="App Tour"
                title="App Tour"
                className="w-9 h-9 rounded-xl btn-specular flex items-center justify-center"
              >
                <Compass className="w-4 h-4" />
              </button>
            )}
            {showNativeUpdates && (
              isUpdating ? (
                <div className="flex items-center gap-2.5 pl-2">
                  <div className="text-right min-w-0">
                    <p className="text-[11px] font-semibold text-[var(--text-primary)] leading-tight">
                      {updater.phase === 'installing'
                        ? 'Installing...'
                        : updater.phase === 'applied'
                          ? 'Restarting...'
                          : 'Updating...'}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] tabular-nums leading-tight">
                      v{updater.info?.latestVersion || 'latest'}
                    </p>
                  </div>
                  <div className="relative w-10 h-10 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 40 40" className="w-10 h-10 -rotate-90">
                      <circle
                        cx="20"
                        cy="20"
                        r="16"
                        fill="none"
                        stroke="currentColor"
                        strokeOpacity="0.12"
                        strokeWidth="3.8"
                      />
                      <circle
                        cx="20"
                        cy="20"
                        r="16"
                        fill="none"
                        stroke="var(--accent-core)"
                        strokeWidth="3.8"
                        strokeLinecap="round"
                        strokeDasharray={100.53}
                        strokeDashoffset={100.53 * (1 - Math.max(4, updater.percent) / 100)}
                        style={{ transition: 'stroke-dashoffset 180ms ease-out' }}
                      />
                    </svg>
                    <span className="absolute font-mono text-[9.5px] font-bold tabular-nums text-[var(--accent-grad-from)]">
                      {updater.percent}%
                    </span>
                  </div>
                </div>
              ) : updater.info?.updateAvailable ? (
                <RustButton
                  variant="primary"
                  size="sm"
                  onClick={() => void updater.installUpdateNow()}
                >
                  <Download className="w-3.5 h-3.5" />
                  Update v{updater.info.latestVersion}
                </RustButton>
              ) : (
                <RustButton
                  variant="secondary"
                  size="sm"
                  disabled={updater.phase === 'checking'}
                  onClick={() => void updater.checkForUpdates()}
                >
                  <LoadingButtonLabel loading={updater.phase === 'checking'} spinnerSize={14}>
                    Check
                  </LoadingButtonLabel>
                </RustButton>
              )
            )}
          </div>
        </div>

        {showNativeUpdates && updater.phase === 'permission_required' && (
          <p className="text-[11px] text-amber-400">
            Allow installing updates in Android settings, then tap Update again.
          </p>
        )}

        {showNativeUpdates && updater.errorMessage && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-red-400">{updater.errorMessage}</p>
            {updater.info?.updateAvailable && (
              <button
                type="button"
                onClick={updater.downloadFullInstaller}
                className="text-[11px] font-semibold text-[var(--accent-grad-from)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Download installer
              </button>
            )}
          </div>
        )}

        {showNativeUpdates && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <span className="text-[12.5px] text-[var(--text-secondary)]">Auto-check updates</span>
            <ToggleSwitch
              checked={updater.autoCheck}
              onChange={updater.setAutoCheck}
              label="Auto check for app updates"
            />
          </div>
        )}

        {isNativeDesktopApp && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[12.5px] text-[var(--text-secondary)] block">Uninstall AD Rusty</span>
              <span className="text-[11px] text-[var(--text-muted)] block">
                Remove app, tray autostart, and helper
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setUninstallFeedback(null);
                setUninstallRemoveData(false);
                setUninstallOpen(true);
              }}
              className="h-8 px-3 rounded-lg bg-red-500/10 hover:bg-red-500/18 border border-red-500/20 text-[12px] font-semibold text-red-400 transition-colors shrink-0 cursor-pointer"
            >
              Uninstall
            </button>
          </div>
        )}

        {pwa.isInstallable && !pwa.isInstalled && (
          <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center gap-2">
            <RustButton
              variant="secondary"
              size="sm"
              onClick={() => void pwa.install()}
              className="flex-1"
            >
              <Download className="w-3.5 h-3.5" />
              Install App
            </RustButton>
          </div>
        )}
      </section>

      {/* About Me Card — background-free BrandLogo */}
      <button
        type="button"
        onClick={() => setAboutOpen(true)}
        className="w-full surface-card rounded-[18px] p-4 flex items-center justify-between gap-3 text-left hover:brightness-105 active:scale-[0.995] transition-all"
      >
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo size={26} />
          <div className="min-w-0">
            <p className="font-display text-[14px] font-semibold text-[var(--text-primary)] leading-tight">
              About Me
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
              Developer · Credits & Links
            </p>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
      </button>

      {aboutOpen && (() => {
        const aboutBody = (
          <div className="space-y-5 text-center">
            <div className="mx-auto flex items-center justify-center py-1">
              <BrandLogo size={116} animated />
            </div>

            <div className="space-y-1.5 px-2">
              <h3 className="font-display text-lg font-bold tracking-tight">AbdelGhani Dari</h3>
              <p className="text-xs font-semibold text-[var(--accent-grad-from)]">Full-Stack Web Developer</p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-sm mx-auto pt-1">
                Passionate about coding, modern technologies, and building clean, practical software solutions that make everyday life easier.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 text-left">
              <a
                href="https://github.com/abdelghani-dari"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Github className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">GitHub</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">github.com/abdelghani-dari</p>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </a>

              <a
                href="https://www.linkedin.com/in/abdelghani-dari"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Linkedin className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">LinkedIn</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">in/abdelghani-dari</p>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </a>

              <a
                href="mailto:abdelghanidari.main@gmail.com"
                className="rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 px-3.5 py-2.5 flex items-center justify-between gap-3 transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Mail className="w-4 h-4 text-[var(--accent-grad-from)] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Email</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">abdelghanidari.main@gmail.com</p>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </a>
            </div>
          </div>
        );

        return (
          <>
            <div className="md:hidden">
              <ActionSheet open={aboutOpen} onClose={() => setAboutOpen(false)} title="About">
                {aboutBody}
              </ActionSheet>
            </div>
            <ViewportModal
              open={aboutOpen}
              onClose={() => setAboutOpen(false)}
              desktopOnly
              snowModalId="about"
              title={
                <span className="text-sm font-semibold text-[var(--text-muted)]">
                  Produced by AbdelGhani Dari
                </span>
              }
            >
              {aboutBody}
            </ViewportModal>
          </>
        );
      })()}
      {selfRole === 'pc' && (
        <ViewportModal
          open={uninstallOpen}
          onClose={() => {
            if (!uninstallBusy) setUninstallOpen(false);
          }}
          snowModalId="uninstall"
          title="Uninstall AD Rusty"
        >
          <div className="space-y-4">
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              This removes AD Rusty from Windows, restores any active network rules, and cleans up startup entries and the unlock helper.
            </p>

            <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Delete saved settings &amp; app data
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Remove local pairing rooms, saved credentials, and preferences
                </p>
              </div>
              <ToggleSwitch
                checked={uninstallRemoveData}
                onChange={setUninstallRemoveData}
                label="Delete saved settings and app data"
              />
            </div>

            {uninstallFeedback && (
              <p className="text-[12px] text-amber-400">{uninstallFeedback}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <RustButton
                variant="secondary"
                size="sm"
                disabled={uninstallBusy}
                onClick={() => setUninstallOpen(false)}
              >
                Cancel
              </RustButton>
              <button
                type="button"
                disabled={uninstallBusy}
                onClick={async () => {
                  setUninstallBusy(true);
                  setUninstallFeedback(null);
                  try {
                    const res = await fetch(`${apiOrigin}/api/app/uninstall`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ removeData: uninstallRemoveData }),
                    });
                    const data = (await res.json().catch(() => ({}))) as {
                      ok?: boolean;
                      error?: string;
                      message?: string;
                    };
                    if (!res.ok || data.ok === false) {
                      setUninstallFeedback(
                        data.error || 'Could not launch uninstaller. Try uninstalling from Windows Apps.'
                      );
                      setUninstallBusy(false);
                    } else {
                      setUninstallFeedback(data.message || 'Uninstalling AD Rusty...');
                    }
                  } catch {
                    setUninstallFeedback('Could not reach desktop service to uninstall.');
                    setUninstallBusy(false);
                  }
                }}
                className="h-9 px-4 rounded-[11px] bg-red-500/18 hover:bg-red-500/26 border border-red-500/28 text-[12.5px] font-semibold text-red-300 flex items-center justify-center min-w-[116px] transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LoadingButtonLabel loading={uninstallBusy} spinnerSize={14}>
                  Uninstall
                </LoadingButtonLabel>
              </button>
            </div>
          </div>
        </ViewportModal>
      )}
      {session && (
        <DisconnectConfirmDialog
          open={disconnectConfirmOpen}
          onClose={() => setDisconnectConfirmOpen(false)}
          onConfirm={() => session.disconnectSession()}
          isMobile={selfRole === 'mobile'}
          peerName={
            session.state?.peers.find((p) => p.role !== selfRole && p.role !== 'bridge')?.name
          }
        />
      )}
    </div>
  );
};
