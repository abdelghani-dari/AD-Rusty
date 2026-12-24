import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  ClipboardPaste,
  Copy,
  Info,
  KeyRound,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { OtpMirrorItem, PeerRole } from '../types/rusty';
import { extractOtpCode } from '../lib/smartDetectors';
import { getAndroidNativeBridge } from '../lib/nativePermissions';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';
import { ViewportModal } from '../components/ViewportModal';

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
  const [senderDraft, setSenderDraft] = useState('');
  const [messageDraft, setMessageDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [hasNotifAccess, setHasNotifAccess] = useState<boolean>(() =>
    Boolean(getAndroidNativeBridge()?.hasNotificationAccess?.())
  );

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
      sender: senderDraft.trim() || (isMobile ? 'SMS' : 'OTP'),
      appName: code ? '2FA' : 'Messages',
      body: cleanBody,
      autoCopy,
    });
    setMessageDraft('');
    setSenderDraft('');
  };

  const handleScanClipboard = async () => {
    try {
      const nativeClip = getAndroidNativeBridge()?.readClipboardText?.() || '';
      const text = nativeClip.trim()
        ? nativeClip
        : (await navigator.clipboard?.readText?.()) || '';
      const clean = text.trim();
      if (!clean) return;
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
      // Clipboard blocked
    }
  };

  const infoContent = (
    <div className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-1.5">
        <p className="font-semibold text-[var(--text-primary)]">Smart Auto-Paste</p>
        <p>
          Detects 4–8 digit SMS, banking, and login codes locally on your phone and copies them straight to your PC clipboard over local Wi-Fi.
        </p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-1.5">
        <p className="font-semibold text-[var(--text-primary)]">Private &amp; Local</p>
        <p>
          Codes are parsed directly on your device and never sent to any external server.
        </p>
      </div>
      {isNativeAndroid && (
        <button
          type="button"
          onClick={() => {
            setInfoOpen(false);
            getAndroidNativeBridge()?.openNotificationAccessSettings?.();
          }}
          className="w-full h-10 rounded-xl bg-[#EA580C]/15 text-[#FF9442] font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          {hasNotifAccess ? 'Notification Listener Active' : 'Enable Notification Access'}
        </button>
      )}
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-6">
      {/* Latest Active OTP Quick-Copy Hero Card */}
      {latestActiveOtp && latestActiveOtp.code && (
        <section className="surface-card rounded-[22px] p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <KeyRound className="w-3.5 h-3.5 text-[#FF9442]" />
              <span className="font-semibold text-[var(--text-primary)] truncate">
                {latestActiveOtp.sender}
              </span>
            </div>
            <p className="font-mono text-3xl font-bold tracking-[0.14em] text-[var(--text-primary)] tabular-nums">
              {formatCodeSpaced(latestActiveOtp.code)}
            </p>
          </div>
          <RustButton
            variant="primary"
            size="md"
            onClick={() => void copyCodeNow(latestActiveOtp)}
          >
            {copiedId === latestActiveOtp.id ? (
              <Check className="w-4 h-4" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            {copiedId === latestActiveOtp.id ? 'Copied' : 'Copy'}
          </RustButton>
        </section>
      )}

      {/* Minimalist OTP & Auto-Paste Card */}
      <section className="surface-card rounded-[22px] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2.5">
          <h2 className="font-display text-[15px] font-semibold tracking-tight">
            OTP &amp; 2FA
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleScanClipboard()}
              data-snow-frost="btn"
              className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 shrink-0 transition-all cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[#FF9442]" />
              Clipboard
            </button>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              aria-label="OTP info"
              data-snow-frost="btn"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-all cursor-pointer"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={autoCopy}
            onClick={toggleAutoCopy}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <span
              className={`relative inline-flex h-[22px] w-10 shrink-0 rounded-full transition-colors ${
                autoCopy ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
              }`}
            >
              <span
                className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                  autoCopy ? 'translate-x-[20px]' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span className="text-xs font-medium text-[var(--text-primary)]">
              Auto-Paste to PC
            </span>
          </button>

          {isNativeAndroid && (
            <button
              type="button"
              onClick={() => getAndroidNativeBridge()?.openNotificationAccessSettings?.()}
              className="text-xs font-semibold flex items-center gap-1.5 text-[#FF9442] hover:underline cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {hasNotifAccess ? 'Listener On' : 'Enable Listener'}
            </button>
          )}
        </div>

        {/* Compact Manual / Paste Input */}
        <form onSubmit={handleSendDetected} className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={senderDraft}
              onChange={(e) => setSenderDraft(e.target.value)}
              placeholder="Sender"
              className="sm:col-span-4 h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[#EA580C]/60 transition-colors"
            />
            <div className="sm:col-span-8 flex items-center gap-2">
              <input
                type="text"
                value={messageDraft}
                onChange={(e) => setMessageDraft(e.target.value)}
                placeholder="Paste code or SMS..."
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[#EA580C]/60 transition-colors"
              />
              <RustButton type="submit" variant="primary" size="sm" disabled={!messageDraft.trim()}>
                <Send className="w-3.5 h-3.5" />
                {detectedDraftCode || 'Send'}
              </RustButton>
            </div>
          </div>
        </form>
      </section>

      {/* Mirrored OTP & Notification Feed */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-input)]">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`h-7 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              All ({feed.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('otp')}
              className={`h-7 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === 'otp'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)]'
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
          <div className="surface-card rounded-2xl py-8 px-4 text-center space-y-1.5">
            <Bell className="w-5 h-5 mx-auto text-[var(--text-muted)]" />
            <p className="text-xs font-medium text-[var(--text-muted)]">No codes yet</p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleFeed.map((item) => (
              <div
                key={item.id}
                className="surface-card rounded-[16px] px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      item.code
                        ? 'bg-[#EA580C]/14 text-[#FF9442]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.code ? (
                      <KeyRound className="w-4 h-4" />
                    ) : (
                      <Bell className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[13.5px] font-semibold truncate">{item.sender}</p>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        {formatAgo(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2 break-words">
                      {item.body}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.code && (
                    <button
                      type="button"
                      onClick={() => void copyCodeNow(item)}
                      className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 font-mono text-xs font-semibold text-[#FF9442] flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {item.code}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => session.deleteOtpItem(item.id)}
                    aria-label="Delete item"
                    className="w-8 h-8 rounded-lg hover:bg-red-500/12 text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {isMobile ? (
        <ActionSheet open={infoOpen} onClose={() => setInfoOpen(false)} title="OTP & 2FA">
          {infoContent}
        </ActionSheet>
      ) : (
        <ViewportModal
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          title="OTP & 2FA"
          maxWidthClass="max-w-sm"
        >
          {infoContent}
        </ViewportModal>
      )}
    </div>
  );
};
