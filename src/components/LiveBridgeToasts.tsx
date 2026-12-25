import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, X, Zap } from 'lucide-react';
import type { HandoffItem, OtpMirrorItem, PeerRole } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';

interface LiveBridgeToastsProps {
  selfRole: PeerRole;
  apiBase?: string;
}

/**
 * Subtle 1-click floating arrival toast for:
 * - Phone-to-PC OTP / 2FA auto-copied codes ("Code 482910 copied")
 * - Instant Handoff links arriving from the paired device
 */
export const LiveBridgeToasts: React.FC<LiveBridgeToastsProps> = ({ selfRole, apiBase = '' }) => {
  const [otpToast, setOtpToast] = useState<OtpMirrorItem | null>(null);
  const [handoffToast, setHandoffToast] = useState<HandoffItem | null>(null);
  const [reCopied, setReCopied] = useState(false);

  useEffect(() => {
    let otpTimer: number | null = null;
    let handoffTimer: number | null = null;

    const onOtp = (ev: Event) => {
      const item = (ev as CustomEvent<OtpMirrorItem>).detail;
      if (!item || !item.code) return;
      setOtpToast(item);
      setReCopied(false);
      if (otpTimer) window.clearTimeout(otpTimer);
      otpTimer = window.setTimeout(() => setOtpToast(null), 9000);
    };

    const onHandoff = (ev: Event) => {
      const item = (ev as CustomEvent<HandoffItem>).detail;
      if (!item || !item.url) return;
      if (selfRole === 'mobile') {
        const opened = getAndroidNativeBridge()?.openExternalUrl?.(item.url);
        if (opened) return;
      } else {
        void fetch(`${apiBase}/api/handoff/open`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: item.url }),
        }).catch(() => {});
      }
      const a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    };

    window.addEventListener('ad-rusty-otp-arrived', onOtp);
    window.addEventListener('ad-rusty-handoff-arrived', onHandoff);
    return () => {
      window.removeEventListener('ad-rusty-otp-arrived', onOtp);
      window.removeEventListener('ad-rusty-handoff-arrived', onHandoff);
      if (otpTimer) window.clearTimeout(otpTimer);
      if (handoffTimer) window.clearTimeout(handoffTimer);
    };
  }, []);

  if (!otpToast && !handoffToast) return null;

  const handleCopyOtp = async () => {
    if (!otpToast?.code) return;
    if (selfRole === 'pc') {
      void fetch(`${apiBase}/api/clipboard/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: otpToast.code }),
      }).catch(() => {});
    } else {
      getAndroidNativeBridge()?.writeClipboardText?.(otpToast.code);
    }
    try {
      await navigator.clipboard?.writeText(otpToast.code);
    } catch {
      // Ignore
    }
    setReCopied(true);
    window.setTimeout(() => setReCopied(false), 1600);
  };

  const handleOpenHandoff = () => {
    if (!handoffToast?.url) return;
    if (selfRole === 'mobile') {
      const opened = getAndroidNativeBridge()?.openExternalUrl?.(handoffToast.url);
      if (opened) {
        setHandoffToast(null);
        return;
      }
    } else {
      void fetch(`${apiBase}/api/handoff/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: handoffToast.url }),
      }).catch(() => {});
    }
    const a = document.createElement('a');
    a.href = handoffToast.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
    setHandoffToast(null);
  };

  return (
    <div className="fixed bottom-4 right-4 z-[85] flex flex-col gap-2 max-w-[330px] w-[calc(100vw-2rem)] pointer-events-none">
      {otpToast && otpToast.code && (
        <div className="pointer-events-auto rounded-2xl surface-elevated border border-white/[0.1] shadow-2xl px-3.5 py-3 flex items-center justify-between gap-2.5 animate-slide-up">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#EA580C]/16 text-[#FF9442] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                Code <span className="font-mono text-[#FF9442]">{otpToast.code}</span> copied
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {otpToast.sender} · {otpToast.appName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyOtp()}
              className="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              {reCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {reCopied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => setOtpToast(null)}
              aria-label="Dismiss"
              className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {handoffToast && (
        <div className="pointer-events-auto rounded-2xl surface-elevated border border-white/[0.1] shadow-2xl px-3.5 py-3 flex items-center justify-between gap-2.5 animate-slide-up">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#EA580C]/16 text-[#FF9442] flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">{handoffToast.title}</p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Continue from {handoffToast.deviceName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleOpenHandoff}
              className="h-7 px-2.5 rounded-lg bg-[#EA580C] hover:bg-[#FF7A33] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              Open
            </button>
            <button
              type="button"
              onClick={() => setHandoffToast(null)}
              aria-label="Dismiss"
              className="w-7 h-7 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
