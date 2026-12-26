import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { OtpMirrorItem, PeerRole } from '../types/rusty';
import { extractOtpCode } from '../lib/smartDetectors';
import {
  getAndroidNativeBridge,
  openAndroidAppInfoSettings,
} from '../lib/nativePermissions';
import { RustButton } from '../components/RustButton';
import { LiquidSwitch } from '../components/LiquidSwitch';

interface OtpMirrorViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const AUTO_COPY_KEY = 'ad_rusty_otp_autocopy_v1';

function readAutoCopyPref(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_COPY_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

function formatCodeSpaced(code: string): string {
  const digitsOnly = code.replace(/[^0-9]/g, '');
  if (digitsOnly.length === 6 && code === digitsOnly) {
    return `${digitsOnly.slice(0, 3)} ${digitsOnly.slice(3)}`;
  }
  return code;
}

function formatAgo(ts: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'Now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  return `${Math.floor(diff / 3600)}h`;
}

export const OtpMirrorView: React.FC<OtpMirrorViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  const [autoCopy, setAutoCopy] = useState<boolean>(() => readAutoCopyPref());
  const [filter, setFilter] = useState<'all' | 'otp'>('all');
  const [messageDraft, setMessageDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notifGuideOpen, setNotifGuideOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [hasNotifAccess, setHasNotifAccess] = useState<boolean>(() =>
    Boolean(getAndroidNativeBridge()?.hasNotificationAccess?.())
  );
  const [listenerTooltipOpen, setListenerTooltipOpen] = useState(false);

  const isNativeAndroid = Boolean(getAndroidNativeBridge());
  const feed = session.state?.otpFeed || [];

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!isNativeAndroid) return;
    const onFocus = () => {
      setHasNotifAccess(Boolean(getAndroidNativeBridge()?.hasNotificationAccess?.()));
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [isNativeAndroid]);

  const detectedDraftCode = useMemo(() => extractOtpCode(messageDraft), [messageDraft]);

  const latestActiveOtp = useMemo(
    () => feed.find((item) => item.code && (!item.expiresAt || item.expiresAt > nowTick)) || null,
    [feed, nowTick]
  );

  const visibleFeed = useMemo(
    () => (filter === 'otp' ? feed.filter((item) => Boolean(item.code)) : feed),
    [feed, filter]
  );

  const toggleAutoCopy = () => {
    const next = !autoCopy;
    setAutoCopy(next);
    try {
      localStorage.setItem(AUTO_COPY_KEY, next ? '1' : '0');
    } catch {
      // Ignore
    }
  };

  const copyCodeNow = async (item: OtpMirrorItem) => {
    const value = item.code || item.body;
    if (!value) return;
    if (!isMobile) {
      void fetch(`${session.serverOrigin || ''}/api/clipboard/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: value }),
      }).catch(() => {});
    } else {
      getAndroidNativeBridge()?.writeClipboardText?.(value);
    }
    try {
      await navigator.clipboard?.writeText(value);
    } catch {
      // Native write already triggered
    }
    setCopiedId(item.id);
    session.pushToast(item.code ? `Code ${item.code} copied` : 'Copied', item.sender, 'accent');
    window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
  };

  const handleSendDetected = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBody = messageDraft.trim();
    if (!cleanBody) return;
    const code = extractOtpCode(cleanBody) || undefined;
    session.pushOtpNotification({
      code,
      sender: isMobile ? 'SMS' : 'OTP',
      appName: code ? '2FA' : 'Messages',
      body: cleanBody,
      autoCopy,
    });
    setMessageDraft('');
  };

  const handleScanClipboard = async () => {
    try {
      const nativeClip = getAndroidNativeBridge()?.readClipboardText?.() || '';
      const text = nativeClip.trim()
        ? nativeClip
        : (await navigator.clipboard?.readText?.()) || '';
      const clean = text.trim();
      if (!clean) {
        session.pushToast('Clipboard empty', undefined, 'neutral');
        return;
      }
      const code = extractOtpCode(clean);
      if (code) {
        session.pushOtpNotification({
          code,
          sender: 'Clipboard',
          appName: '2FA',
          body: clean,
          autoCopy,
        });
      } else {
        setMessageDraft(clean);
      }
    } catch {
      session.pushToast('Paste code below', undefined, 'neutral');
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-6">
      {/* Latest Active Code Quick-Copy */}
      {latestActiveOtp && latestActiveOtp.code && (
        <section className="surface-card rounded-[20px] p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs text-[var(--text-muted)] truncate">
              <span className="font-medium text-[var(--text-secondary)]">{latestActiveOtp.sender}</span>
              {' · '}
              {formatAgo(latestActiveOtp.createdAt)}
            </p>
            <p className="font-mono text-3xl font-bold tracking-[0.14em] text-[var(--text-primary)] tabular-nums">
              {formatCodeSpaced(latestActiveOtp.code)}
            </p>
          </div>
          <RustButton
            variant="primary"
            size="md"
            onClick={() => void copyCodeNow(latestActiveOtp)}
          >
            {copiedId === latestActiveOtp.id ? 'Copied' : 'Copy'}
          </RustButton>
        </section>
      )}

      {/* Minimal OTP Control & Quick Paste */}
      <section className="surface-card rounded-[20px] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              OTP &amp; 2FA
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Copy verification codes between phone and PC
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleScanClipboard()}
            className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-all cursor-pointer"
          >
            From Clipboard
          </button>
        </div>

        <form onSubmit={handleSendDetected} className="flex items-center gap-2">
          <input
            type="text"
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            placeholder="Paste SMS or code..."
            className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
          />
          <RustButton type="submit" variant="primary" size="md" disabled={!messageDraft.trim()}>
            <span className="font-mono">{detectedDraftCode || 'Send'}</span>
          </RustButton>
        </form>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            role="switch"
            aria-checked={autoCopy}
            onClick={toggleAutoCopy}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <LiquidSwitch checked={autoCopy} size="sm" asSpan />
            <span className="text-xs text-[var(--text-secondary)]">Auto-copy to PC</span>
          </button>

          {isNativeAndroid && hasNotifAccess && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setListenerTooltipOpen((v) => !v)}
                aria-label="Listener Active"
                title="Listener Active"
                className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] text-emerald-400 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
              {listenerTooltipOpen && (
                <div className="absolute right-0 bottom-10 z-30 px-2.5 py-1 rounded-lg surface-elevated border border-[var(--border-subtle)] shadow-xl text-[11px] font-medium text-emerald-400 whitespace-nowrap">
                  Listener Active
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Android Notification Access Compact Setup (only when needed) */}
      {isNativeAndroid && !hasNotifAccess && (
        <div className="surface-card rounded-[16px] p-3.5 border border-[var(--border-hairline)] space-y-2.5">
          <button
            type="button"
            onClick={() => setNotifGuideOpen((v) => !v)}
            aria-expanded={notifGuideOpen}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                Enable Automatic OTP Listener
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Allow notification access in Android settings
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
                notifGuideOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {notifGuideOpen && (
            <ol className="text-[11px] text-[var(--text-muted)] space-y-1.5 pl-4 list-decimal leading-relaxed pt-1 border-t border-[var(--border-hairline)]">
              <li>
                Open <span className="text-[var(--text-primary)] font-medium">Notification Access</span> and tap <span className="text-[var(--text-primary)] font-medium">AD Rusty</span>.
              </li>
              <li>
                If blocked by Android 13+, open <span className="text-[var(--text-primary)] font-medium">App Info</span> → tap <span className="text-[var(--text-primary)] font-medium">⋮</span> → <span className="text-[var(--text-primary)] font-medium">Allow restricted settings</span>.
              </li>
              <li>
                Return to <span className="text-[var(--text-primary)] font-medium">Notification Access</span> and enable <span className="text-[var(--text-primary)] font-medium">AD Rusty</span>.
              </li>
            </ol>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <RustButton
              variant="secondary"
              size="sm"
              onClick={() => getAndroidNativeBridge()?.openNotificationAccessSettings?.()}
            >
              Notification Access
            </RustButton>
            <RustButton variant="secondary" size="sm" onClick={openAndroidAppInfoSettings}>
              App Info
            </RustButton>
          </div>
        </div>
      )}

      {/* Minimal Captured Feed */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`h-7 px-3 rounded-[9px] text-xs transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
              }`}
            >
              All ({feed.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('otp')}
              className={`h-7 px-3 rounded-[9px] text-xs transition-colors cursor-pointer ${
                filter === 'otp'
                  ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
              }`}
            >
              Codes
            </button>
          </div>

          {feed.length > 0 && (
            <button
              type="button"
              onClick={() => session.clearOtpFeed()}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {visibleFeed.length === 0 ? (
          <div className="surface-card rounded-[18px] py-7 px-5 text-center">
            <p className="text-xs text-[var(--text-muted)]">No codes captured yet</p>
          </div>
        ) : (
          <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
            {visibleFeed.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/35 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                      {item.sender}
                    </p>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {formatAgo(item.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 line-clamp-2 break-words">
                    {item.body}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.code && (
                    <button
                      type="button"
                      onClick={() => void copyCodeNow(item)}
                      className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 font-mono text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      )}
                      {item.code}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => session.deleteOtpItem(item.id)}
                    aria-label="Delete item"
                    className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
