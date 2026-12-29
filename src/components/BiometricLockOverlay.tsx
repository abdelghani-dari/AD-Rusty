import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Fingerprint, ShieldCheck } from 'lucide-react';
import {
  checkBiometricAvailable,
  getAppLockTriggerMode,
  getBiometricAppLockEnabled,
  promptNativeBiometric,
} from '../lib/nativePermissions';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';
import { acquireModalScrollLock } from './ViewportModal';

/**
 * Full-viewport biometric lock overlay for the mobile app.
 * Automatically activates on cold start and whenever the app resumes from
 * background if Fingerprint App Lock is enabled in Settings.
 */
export const BiometricLockOverlay: React.FC = () => {
  const [locked, setLocked] = useState<boolean>(() => getBiometricAppLockEnabled());
  const [prompting, setPrompting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const promptInFlightRef = useRef(false);
  const lastUnlockedAtRef = useRef<number>(0);
  const hiddenAtRef = useRef<number | null>(null);

  const runBiometricUnlock = useCallback(async () => {
    if (promptInFlightRef.current) return;
    if (!getBiometricAppLockEnabled()) {
      setLocked(false);
      return;
    }

    if (!checkBiometricAvailable()) {
      // Never trap browser previews or devices without enrolled biometrics
      setLocked(false);
      return;
    }

    promptInFlightRef.current = true;
    setPrompting(true);
    setErrorMsg(null);
    try {
      const res = await promptNativeBiometric(
        'Unlock AD Rusty',
        'Verify with your fingerprint or screen lock'
      );
      if (res.ok) {
        lastUnlockedAtRef.current = Date.now();
        setLocked(false);
        setErrorMsg(null);
      } else {
        setErrorMsg(res.error || 'Verification cancelled. Tap below to try again.');
      }
    } finally {
      promptInFlightRef.current = false;
      setPrompting(false);
    }
  }, []);

  // Auto-trigger prompt on initial cold-launch lock
  useEffect(() => {
    if (!locked) return;
    const timer = window.setTimeout(() => {
      void runBiometricUnlock();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [locked, runBiometricUnlock]);

  // Lock on native Android resume event + web visibilitychange fallback
  useEffect(() => {
    const engageLock = () => {
      if (!getBiometricAppLockEnabled()) return;
      // Ignore resume events immediately caused by the system BiometricPrompt sheet closing
      if (promptInFlightRef.current) return;
      if (Date.now() - lastUnlockedAtRef.current < 2200) return;
      if (!checkBiometricAvailable()) return;
      setErrorMsg(null);
      setLocked(true);
    };

    const onNativeResumeLock = () => {
      // Never lock on minimize/resume when user chose App Closed (cold start only)
      if (getAppLockTriggerMode() === 'cold_only') return;
      engageLock();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        const hiddenAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (!hiddenAt) return;
        const mode = getAppLockTriggerMode();
        // 'cold_only' locks strictly on cold launch; 'screen_lock' locks strictly via native ACTION_SCREEN_OFF.
        // Only 'always' re-locks on web visibility resume.
        if (mode !== 'always') return;
        const elapsed = Date.now() - hiddenAt;
        if (elapsed >= 1500) {
          engageLock();
        }
      }
    };

    window.addEventListener('ad-rusty-app-lock-needed', onNativeResumeLock);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('ad-rusty-app-lock-needed', onNativeResumeLock);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Lock background scroll while locked
  useEffect(() => {
    if (!locked) return;
    return acquireModalScrollLock();
  }, [locked]);

  if (!locked || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AD Rusty Biometric Lock"
      className="fixed inset-0 z-[110] bg-[var(--bg-canvas)]/95 backdrop-blur-2xl flex flex-col items-center justify-center px-6 text-center select-none animate-backdrop"
    >
      <div className="w-full max-w-[320px] rounded-[26px] surface-elevated p-6 flex flex-col items-center gap-5 shadow-2xl border border-[var(--border-hairline)]">
        <div className="relative flex items-center justify-center">
          <BrandLogo size={54} />
          <span className="absolute -bottom-1.5 -right-2 w-7 h-7 rounded-full bg-[var(--accent-strong)] text-white flex items-center justify-center shadow-lg">
            <ShieldCheck className="w-4 h-4" strokeWidth={2.2} />
          </span>
        </div>

        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)] tracking-tight">
            AD Rusty Locked
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Verify with your fingerprint to continue
          </p>
        </div>

        {errorMsg && (
          <p className="text-[11.5px] text-amber-400 leading-snug px-2">{errorMsg}</p>
        )}

        <RustButton
          variant="primary"
          size="lg"
          fullWidth
          disabled={prompting}
          onClick={() => void runBiometricUnlock()}
        >
          <Fingerprint className="w-4 h-4" />
          {prompting ? 'Waiting for fingerprint…' : 'Unlock with Fingerprint'}
        </RustButton>
      </div>
    </div>,
    document.body
  );
};
