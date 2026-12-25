import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PcUnlockStatus, PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { LoadingButtonLabel } from '../components/CustomIcons';
import {
  checkBiometricAvailable,
  getBiometricAppLockEnabled,
  promptNativeBiometric,
} from '../lib/nativePermissions';

interface ProximityLockViewProps {
  session: RustySessionApi;
  selfRole?: PeerRole;
}

export const ProximityLockView: React.FC<ProximityLockViewProps> = ({ session, selfRole }) => {
  const prox = session.state?.proximity;
  const resolvedRole: PeerRole =
    selfRole ||
    (session.state?.peers.find((p) => p.id === session.clientId)?.role === 'mobile'
      ? 'mobile'
      : 'pc');

  // Role-aware target device: PC controls Phone lock; Phone controls PC lock
  const isControllingPhone = resolvedRole === 'pc';
  const targetLocked = isControllingPhone ? Boolean(prox?.phoneLocked) : Boolean(prox?.locked);
  const targetLabel = isControllingPhone ? 'Phone' : 'PC';
  const apiBase = session.serverOrigin || '';

  const [unlockStatus, setUnlockStatus] = useState<PcUnlockStatus>({
    helperInstalled: false,
    passwordConfigured: false,
    supported: false,
  });
  const [busy, setBusy] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [settingUpHelper, setSettingUpHelper] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberPassword, setRememberPassword] = useState(true);
  const [needInlinePassword, setNeedInlinePassword] = useState(false);

  const refreshUnlockStatus = useCallback(async () => {
    if (isControllingPhone) return;
    try {
      const res = await fetch(`${apiBase}/api/unlock/status`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<PcUnlockStatus>;
      setUnlockStatus({
        helperInstalled: Boolean(data.helperInstalled),
        passwordConfigured: Boolean(data.passwordConfigured),
        supported: Boolean(data.supported),
        lastMessage: data.lastMessage,
      });
    } catch {
      // Offline or browser preview
    }
  }, [apiBase, isControllingPhone]);

  useEffect(() => {
    void refreshUnlockStatus();
  }, [refreshUnlockStatus]);

  if (!prox) return null;

  const triggerWindowsUnlock = async (opts: {
    method: 'Biometric' | 'Manual';
    password?: string;
    save?: boolean;
  }) => {
    setBusy(true);
    try {
      if (opts.password && opts.save) {
        await fetch(`${apiBase}/api/unlock/password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: opts.password }),
        }).catch(() => {});
      }
      session.approveUnlock(opts.method, undefined, true);
      const res = await fetch(`${apiBase}/api/unlock/trigger`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: opts.method,
          ...(opts.password ? { password: opts.password } : {}),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; message?: string };
        session.pushToast(
          data.ok ? 'Unlock Sent' : 'Helper Required',
          data.message || (data.ok ? 'Unlocking Windows PC' : 'Enable Lock-Screen Helper first'),
          data.ok ? 'accent' : 'warning'
        );
      } else {
        session.pushToast('Unlock Sent', undefined, 'accent');
      }
      setPasswordDraft('');
      setNeedInlinePassword(false);
      await refreshUnlockStatus();
    } catch {
      session.pushToast('PC Unavailable', 'Connect to your PC first', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    if (isControllingPhone) {
      session.lockPhone();
      session.pushToast('Phone Locked', undefined, 'neutral');
    } else {
      session.lockPc();
      session.pushToast('PC Locked', undefined, 'neutral');
    }
  };

  const handleUnlock = async () => {
    if (busy) return;
    if (isControllingPhone) {
      session.unlockPhone();
      session.pushToast('Phone Unlocked', undefined, 'accent');
      return;
    }

    let latest = unlockStatus;
    try {
      const res = await fetch(`${apiBase}/api/unlock/status`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as Partial<PcUnlockStatus>;
        latest = {
          helperInstalled: Boolean(data.helperInstalled),
          passwordConfigured: Boolean(data.passwordConfigured),
          supported: Boolean(data.supported),
          lastMessage: data.lastMessage,
        };
        setUnlockStatus(latest);
      }
    } catch {
      // Continue with last known status
    }

    if (latest.passwordConfigured) {
      const bioEnabled = getBiometricAppLockEnabled();
      const bioAvailable = checkBiometricAvailable();
      if (bioEnabled || bioAvailable) {
        const bio = await promptNativeBiometric(
          'Unlock Windows PC',
          'Verify your fingerprint or screen lock'
        );
        if (bio.ok) {
          await triggerWindowsUnlock({ method: 'Biometric' });
          return;
        }
        if (!bio.unavailable) {
          setNeedInlinePassword(true);
          return;
        }
      }
      await triggerWindowsUnlock({ method: 'Manual' });
      return;
    }

    setNeedInlinePassword(true);
  };

  const handleSavePasswordOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordDraft.trim() || savingPassword) return;
    setSavingPassword(true);
    try {
      const res = await fetch(`${apiBase}/api/unlock/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordDraft }),
      });
      if (res.ok) {
        setPasswordDraft('');
        session.pushToast('Password Saved', 'Encrypted locally on PC', 'accent');
        await refreshUnlockStatus();
      } else {
        session.pushToast('Save Failed', 'Connect to your PC first', 'warning');
      }
    } catch {
      session.pushToast('Save Failed', 'Connect to your PC first', 'warning');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleClearPassword = async () => {
    try {
      await fetch(`${apiBase}/api/unlock/password`, { method: 'DELETE' });
      session.pushToast('Saved password cleared', undefined, 'neutral');
      await refreshUnlockStatus();
    } catch {
      // Ignore
    }
  };

  const handleSetupHelper = async () => {
    if (settingUpHelper) return;
    setSettingUpHelper(true);
    try {
      const res = await fetch(`${apiBase}/api/unlock/setup-helper`, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; message?: string };
        session.pushToast(
          data.ok ? 'Helper Active' : 'Approve on PC',
          data.message || 'Accept the Windows admin prompt to finish',
          data.ok ? 'accent' : 'neutral'
        );
        await refreshUnlockStatus();
      }
    } catch {
      session.pushToast('Setup Unavailable', 'Connect to your PC first', 'warning');
    } finally {
      setSettingUpHelper(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-3.5 py-2 pb-6 select-none">
      {/* Ultra-Minimal Lock / Unlock Card */}
      <section className="rounded-[20px] surface-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[16px] font-semibold text-[var(--text-primary)]">
              {targetLabel} Lock
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {targetLocked ? `${targetLabel} is locked` : `${targetLabel} is unlocked`}
            </p>
          </div>
          <span
            className={`text-[11px] font-semibold ${
              targetLocked ? 'text-[#EA580C]' : 'text-emerald-400'
            }`}
          >
            {targetLocked ? 'Locked' : 'Ready'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <RustButton variant="secondary" size="lg" fullWidth onClick={handleLock}>
            Lock {targetLabel}
          </RustButton>

          <RustButton
            variant="primary"
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void handleUnlock()}
          >
            <LoadingButtonLabel loading={busy} spinnerSize={16}>
              Unlock {targetLabel}
            </LoadingButtonLabel>
          </RustButton>
        </div>

        {/* Inline Password Entry when unlocking without a saved password */}
        {!isControllingPhone && needInlinePassword && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!passwordDraft.trim() || busy) return;
              void triggerWindowsUnlock({
                method: 'Manual',
                password: passwordDraft,
                save: rememberPassword,
              });
            }}
            className="pt-3.5 border-t border-[var(--border-hairline)] space-y-3"
          >
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={passwordDraft}
                onChange={(e) => setPasswordDraft(e.target.value)}
                placeholder="Windows PIN or password"
                autoFocus
                autoComplete="off"
                className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRememberPassword((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-subtle)] text-left cursor-pointer"
            >
              <span className="text-xs text-[var(--text-secondary)]">
                Save on PC for 1-tap unlock
              </span>
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                  rememberPassword
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                    : 'border border-[var(--border-hairline)]'
                }`}
              >
                {rememberPassword && <Check className="w-3 h-3" strokeWidth={2.6} />}
              </span>
            </button>

            <RustButton
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              disabled={!passwordDraft.trim() || busy}
            >
              <LoadingButtonLabel loading={busy} spinnerSize={15}>
                Unlock Now
              </LoadingButtonLabel>
            </RustButton>
          </form>
        )}
      </section>

      {/* Collapsible Setup Accordion (Phone controlling PC only) */}
      {!isControllingPhone && (
        <section className="rounded-[18px] surface-card overflow-hidden">
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="text-xs font-semibold truncate">Windows Lock-Screen Setup</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-200 ${
                settingsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {settingsOpen && (
            <div className="px-5 pb-4 pt-3 border-t border-[var(--border-hairline)] space-y-3.5">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Lock-Screen Helper
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {unlockStatus.helperInstalled
                      ? 'Active for Win+L lock screen'
                      : 'Enable once to unlock from Win+L'}
                  </p>
                </div>
                {unlockStatus.helperInstalled ? (
                  <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                    Active
                  </span>
                ) : (
                  <RustButton
                    variant="secondary"
                    size="sm"
                    disabled={settingUpHelper}
                    onClick={() => void handleSetupHelper()}
                  >
                    <LoadingButtonLabel loading={settingUpHelper} spinnerSize={13}>
                      Enable
                    </LoadingButtonLabel>
                  </RustButton>
                )}
              </div>

              <form onSubmit={(e) => void handleSavePasswordOnly(e)} className="space-y-2">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  Windows PIN or Password
                </p>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={passwordDraft}
                      onChange={(e) => setPasswordDraft(e.target.value)}
                      placeholder={
                        unlockStatus.passwordConfigured
                          ? 'Update saved PIN / password'
                          : 'Enter Windows PIN or password'
                      }
                      autoComplete="off"
                      className="w-full h-10 pl-3 pr-9 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <RustButton
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={!passwordDraft.trim() || savingPassword}
                  >
                    <LoadingButtonLabel loading={savingPassword} spinnerSize={13}>
                      Save
                    </LoadingButtonLabel>
                  </RustButton>
                  {unlockStatus.passwordConfigured && (
                    <button
                      type="button"
                      onClick={() => void handleClearPassword()}
                      aria-label="Clear saved password"
                      className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
