import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardPaste,
  Copy,
  CornerDownLeft,
  Delete,
  Eraser,
  Keyboard,
  Laptop,
  Settings2,
  Smartphone,
  Undo2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { KeyboardEventPayload, PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import {
  getAndroidRemoteKeyboardStatus,
  openAndroidKeyboardSettings,
  showAndroidKeyboardPicker,
} from '../lib/nativePermissions';

interface KeyboardViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const SENTINEL = '\u200B';

export const KeyboardView: React.FC<KeyboardViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  const [direction, setDirection] = useState<'to-pc' | 'to-phone'>(
    isMobile ? 'to-pc' : 'to-phone'
  );
  const [focused, setFocused] = useState(false);
  const [recentEcho, setRecentEcho] = useState('');
  const [incomingPad, setIncomingPad] = useState('');
  const [copiedPad, setCopiedPad] = useState(false);
  const [mods, setMods] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [imeStatus, setImeStatus] = useState(() => getAndroidRemoteKeyboardStatus());

  const captureRef = useRef<HTMLTextAreaElement | null>(null);
  const prevBufRef = useRef<string>(SENTINEL);
  const composingRef = useRef<boolean>(false);

  const isSender =
    (isMobile && direction === 'to-pc') || (!isMobile && direction === 'to-phone');
  const targetLabel = direction === 'to-pc' ? 'Windows PC' : 'Phone';
  const peers = session.state?.peers ?? [];
  const remoteConnected = peers.some((p) =>
    isMobile ? p.role === 'pc' || p.role === 'bridge' : p.role === 'mobile'
  );

  // Refresh Android InputMethodService status when returning from system settings
  useEffect(() => {
    if (!isMobile) return;
    const refreshIme = () => setImeStatus(getAndroidRemoteKeyboardStatus());
    refreshIme();
    window.addEventListener('focus', refreshIme);
    document.addEventListener('visibilitychange', refreshIme);
    const interval = window.setInterval(refreshIme, 2500);
    return () => {
      window.removeEventListener('focus', refreshIme);
      document.removeEventListener('visibilitychange', refreshIme);
      window.clearInterval(interval);
    };
  }, [isMobile]);

  // Listen for incoming keyboard events to update live echo / fallback incoming pad
  useEffect(() => {
    return session.subscribeKeyboard((ev) => {
      const incomingForMe =
        (isMobile && ev.direction === 'to-phone') || (!isMobile && ev.direction === 'to-pc');
      if (!incomingForMe) return;

      setIncomingPad((prev) => {
        if (ev.action === 'backspace') {
          const n = Math.max(1, ev.deleteCount ?? 1);
          return prev.slice(0, Math.max(0, prev.length - n));
        }
        if (ev.action === 'text') {
          const del = ev.deleteCount ?? 0;
          const base = del > 0 ? prev.slice(0, Math.max(0, prev.length - del)) : prev;
          return (base + (ev.text || '')).slice(-2000);
        }
        if (ev.action === 'key') {
          if (ev.key === 'Enter') return (prev + '\n').slice(-2000);
          if (ev.key === 'Tab') return (prev + '\t').slice(-2000);
          if (ev.key === 'Backspace') return prev.slice(0, Math.max(0, prev.length - 1));
        }
        return prev;
      });
    });
  }, [isMobile, session]);

  const emitKey = useCallback(
    (payload: Omit<KeyboardEventPayload, 'direction' | 'timestamp'>) => {
      const hasSticky = mods.ctrl || mods.alt || mods.shift || mods.meta;
      const mergedMods = payload.modifiers || (hasSticky ? { ...mods } : undefined);
      session.sendKeyboardEvent({
        direction,
        ...payload,
        modifiers: mergedMods,
        timestamp: Date.now(),
      });
      if (hasSticky && !payload.modifiers) {
        setMods({ ctrl: false, alt: false, shift: false, meta: false });
      }
    },
    [direction, mods, session]
  );

  const resetCaptureBuffer = useCallback(() => {
    prevBufRef.current = SENTINEL;
    if (captureRef.current) {
      captureRef.current.value = SENTINEL;
      try {
        captureRef.current.setSelectionRange(SENTINEL.length, SENTINEL.length);
      } catch {
        // Ignore
      }
    }
  }, []);

  useEffect(() => {
    resetCaptureBuffer();
  }, [direction, resetCaptureBuffer]);

  const appendEcho = useCallback((chunk: string, deleteCount = 0) => {
    setRecentEcho((prev) => {
      const trimmed = deleteCount > 0 ? prev.slice(0, Math.max(0, prev.length - deleteCount)) : prev;
      return (trimmed + chunk).slice(-140);
    });
  }, []);

  const syncBufferDiff = useCallback(
    (rawNext: string) => {
      const prevRaw = prevBufRef.current;
      const prevClean = prevRaw.startsWith(SENTINEL) ? prevRaw.slice(1) : prevRaw;
      const nextHadSentinel = rawNext.startsWith(SENTINEL);
      const nextClean = nextHadSentinel ? rawNext.slice(1) : rawNext;

      // User pressed Backspace when buffer only had sentinel
      if (!nextHadSentinel && nextClean === '' && prevClean === '') {
        emitKey({ action: 'backspace', deleteCount: 1 });
        appendEcho('', 1);
        resetCaptureBuffer();
        return;
      }

      // Compute common prefix between prevClean and nextClean for instant mobile IME word-diffing
      let prefix = 0;
      const maxLen = Math.min(prevClean.length, nextClean.length);
      while (prefix < maxLen && prevClean[prefix] === nextClean[prefix]) {
        prefix += 1;
      }

      const deleteCount = prevClean.length - prefix;
      const added = nextClean.slice(prefix);

      if (deleteCount > 0 && added.length === 0) {
        emitKey({ action: 'backspace', deleteCount });
        appendEcho('', deleteCount);
      } else if (added.length > 0) {
        emitKey({
          action: 'text',
          text: added,
          ...(deleteCount > 0 ? { deleteCount } : {}),
        });
        appendEcho(added, deleteCount);
      }

      // Keep buffer compact after whitespace/newline while letting mobile IME keep current word for swipe/autocorrect
      if (nextClean.length > 24 || /[\s\n]$/.test(nextClean)) {
        resetCaptureBuffer();
      } else {
        const nextWithSentinel = SENTINEL + nextClean;
        prevBufRef.current = nextWithSentinel;
        if (captureRef.current && captureRef.current.value !== nextWithSentinel) {
          captureRef.current.value = nextWithSentinel;
        }
      }
    },
    [appendEcho, emitKey, resetCaptureBuffer]
  );

  const handleCaptureKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || composingRef.current) return;

    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    if (ctrlOrMeta && !e.altKey) {
      const low = e.key.toLowerCase();
      if (low === 'a' || low === 'c' || low === 'v' || low === 'x' || low === 'z') {
        e.preventDefault();
        const map: Record<string, string> = {
          a: 'select_all',
          c: 'copy',
          v: 'paste',
          x: 'cut',
          z: 'undo',
        };
        emitKey({ action: 'combo', key: map[low] });
        return;
      }
    }

    if (e.key === 'Backspace') {
      const val = e.currentTarget.value;
      if (val.length <= 1) {
        e.preventDefault();
        emitKey({ action: 'backspace', deleteCount: 1 });
        appendEcho('', 1);
        resetCaptureBuffer();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      emitKey({ action: 'key', key: 'Enter' });
      appendEcho('\n');
      resetCaptureBuffer();
      return;
    }

    const specialKeys = new Set([
      'Tab',
      'Escape',
      'Delete',
      'Home',
      'End',
      'PageUp',
      'PageDown',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]);
    if (specialKeys.has(e.key)) {
      e.preventDefault();
      emitKey({
        action: 'key',
        key: e.key,
        modifiers:
          e.ctrlKey || e.altKey || e.shiftKey || e.metaKey
            ? { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey }
            : undefined,
      });
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      emitKey({ action: 'text', text });
      appendEcho(text);
      session.pushToast('Pasted live', `${text.length} chars sent`, 'accent');
    } catch {
      emitKey({ action: 'combo', key: 'paste' });
    }
  };

  const handleCopyIncomingPad = async () => {
    if (!incomingPad) return;
    try {
      await navigator.clipboard.writeText(incomingPad);
      setCopiedPad(true);
      window.setTimeout(() => setCopiedPad(false), 1400);
    } catch {
      // Ignore
    }
  };

  const focusTypingCanvas = () => {
    const el = captureRef.current;
    if (!el) return;
    el.focus();
    try {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    } catch {
      // Ignore
    }
  };

  const toggleMod = (key: 'ctrl' | 'alt' | 'shift' | 'meta') => {
    setMods((prev) => ({ ...prev, [key]: !prev[key] }));
    focusTypingCanvas();
  };

  return (
    <div className="max-w-xl mx-auto flex flex-col gap-3.5 pb-6 select-none">
      {/* Direction Segmented Switch: Type on PC | Type on Phone */}
      <div className="rounded-[16px] surface-card p-1.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setDirection('to-pc')}
          className={`min-h-[44px] h-11 px-3 rounded-[12px] flex items-center justify-center gap-2 text-xs font-semibold transition-all whitespace-nowrap ${
            direction === 'to-pc'
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Laptop className="w-4 h-4 shrink-0" />
          <span>Type on PC</span>
        </button>

        <button
          type="button"
          onClick={() => setDirection('to-phone')}
          className={`min-h-[44px] h-11 px-3 rounded-[12px] flex items-center justify-center gap-2 text-xs font-semibold transition-all whitespace-nowrap ${
            direction === 'to-phone'
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Type on Phone</span>
        </button>
      </div>

      {/* Android System IME Setup Banner (visible on Mobile when receiving PC -> Phone typing) */}
      {isMobile && direction === 'to-phone' && imeStatus.available && (
        <div className="rounded-[16px] surface-card p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                System Android Remote Keyboard
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                {imeStatus.selected
                  ? 'Active — typing on your PC goes straight into any phone app.'
                  : imeStatus.enabled
                    ? 'Enabled — switch to AD Rusty Remote Keyboard to type into any app.'
                    : 'Enable once in Android Keyboard settings to type from PC into any phone app.'}
              </p>
            </div>
            <Settings2 className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <RustButton
              variant={imeStatus.enabled ? 'secondary' : 'primary'}
              size="md"
              fullWidth
              onClick={openAndroidKeyboardSettings}
            >
              {imeStatus.enabled ? 'Keyboard Settings' : 'Enable Keyboard'}
            </RustButton>
            <RustButton
              variant={imeStatus.enabled && !imeStatus.selected ? 'primary' : 'secondary'}
              size="md"
              fullWidth
              onClick={showAndroidKeyboardPicker}
            >
              Switch Keyboard
            </RustButton>
          </div>
        </div>
      )}

      {/* ACTIVE SENDER MODE (Phone -> PC OR PC -> Phone) */}
      {isSender ? (
        <>
          {/* Live Tap-to-Type Capture Card */}
          <div
            onClick={focusTypingCanvas}
            className={`relative rounded-[20px] surface-card p-5 transition-all cursor-text ${
              focused ? 'ring-1 ring-[#EA580C]/65' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    focused
                      ? 'bg-[#EA580C] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Keyboard className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                    {focused ? `Live typing to ${targetLabel}` : `Tap to type on ${targetLabel}`}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {remoteConnected
                      ? 'Any language · real-time Unicode stream'
                      : 'Waiting for paired device connection'}
                  </p>
                </div>
              </div>

              {recentEcho && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecentEcho('');
                  }}
                  aria-label="Clear preview"
                  className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Live Stream Echo Preview */}
            <div className="min-h-[84px] max-h-[140px] overflow-y-auto rounded-[14px] bg-[var(--bg-input)] px-3.5 py-3 text-sm text-[var(--text-primary)] font-sans whitespace-pre-wrap break-words leading-relaxed">
              {recentEcho ? (
                <>
                  <span>{recentEcho}</span>
                  {focused && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-0.5 h-4 ml-0.5 align-middle bg-[#EA580C] animate-pulse"
                    />
                  )}
                </>
              ) : (
                <span className="text-[var(--text-muted)] text-xs">
                  {isMobile
                    ? 'Tap here to open your phone keyboard — every letter, word, emoji, or voice phrase types instantly on your PC.'
                    : 'Click here and type on your PC keyboard — every keystroke streams live to your Phone.'}
                </span>
              )}
            </div>

            {/* Native Keyboard Capture Input (opens system IME on mobile, full Unicode/Arabic/French/Emoji) */}
            <textarea
              ref={captureRef}
              defaultValue={SENTINEL}
              aria-label={`Live remote keyboard input for ${targetLabel}`}
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck={false}
              enterKeyHint="send"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                composingRef.current = false;
                syncBufferDiff(e.currentTarget.value);
              }}
              onChange={(e) => {
                if (composingRef.current) return;
                syncBufferDiff(e.currentTarget.value);
              }}
              onKeyDown={handleCaptureKeyDown}
              className="sr-only"
            />

            <div className="mt-3 flex items-center gap-2">
              <RustButton
                variant={focused ? 'secondary' : 'primary'}
                size="md"
                fullWidth
                onClick={(e) => {
                  e.stopPropagation();
                  focusTypingCanvas();
                }}
              >
                <Keyboard className="w-4 h-4" />
                {focused ? 'Keyboard Active' : isMobile ? 'Open Keyboard' : 'Focus Keyboard'}
              </RustButton>

              <RustButton
                variant="secondary"
                size="md"
                onClick={(e) => {
                  e.stopPropagation();
                  void handlePasteFromClipboard();
                }}
              >
                <ClipboardPaste className="w-4 h-4" />
                Paste
              </RustButton>
            </div>
          </div>

          {/* Sticky Modifiers & Function Keys Bar */}
          <div className="rounded-[16px] surface-card p-3 space-y-2.5">
            {/* Modifiers + System Control Keys */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => emitKey({ action: 'key', key: 'Escape' })}
                className="min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                Esc
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'key', key: 'Tab' })}
                className="min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                Tab
              </button>

              {direction === 'to-pc' && (
                <>
                  {(['ctrl', 'alt', 'shift', 'meta'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleMod(m)}
                      className={`min-h-[40px] px-3 rounded-[10px] text-[11.5px] font-semibold whitespace-nowrap shrink-0 active:scale-95 transition-all ${
                        mods[m]
                          ? 'bg-[#EA580C] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      }`}
                    >
                      {m === 'meta' ? 'Win' : m[0].toUpperCase() + m.slice(1)}
                    </button>
                  ))}
                </>
              )}

              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'select_all' })}
                className="min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'copy' })}
                className="min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'undo' })}
                aria-label="Undo"
                className="min-h-[40px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-95 transition-transform"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
            </div>

            {/* Arrow Navigation + Backspace + Enter */}
            <div className="grid grid-cols-6 gap-1.5">
              <button
                type="button"
                aria-label="Arrow Left"
                onClick={() => emitKey({ action: 'key', key: 'ArrowLeft' })}
                className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Arrow Up"
                onClick={() => emitKey({ action: 'key', key: 'ArrowUp' })}
                className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Arrow Down"
                onClick={() => emitKey({ action: 'key', key: 'ArrowDown' })}
                className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Arrow Right"
                onClick={() => emitKey({ action: 'key', key: 'ArrowRight' })}
                className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Backspace"
                onClick={() => {
                  emitKey({ action: 'backspace', deleteCount: 1 });
                  appendEcho('', 1);
                }}
                className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <Delete className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Enter"
                onClick={() => {
                  emitKey({ action: 'key', key: 'Enter' });
                  appendEcho('\n');
                }}
                className="min-h-[44px] h-11 rounded-[11px] bg-[#EA580C] text-white flex items-center justify-center active:scale-95 transition-transform"
              >
                <CornerDownLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      ) : (
        /* RECEIVER MODE: Live Synced Pad (shows real-time incoming keystrokes + 1-tap Copy) */
        <div className="rounded-[20px] surface-card p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {isMobile ? 'Receiving Live Typing from PC' : 'Receiving Live Typing from Phone'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {isMobile
                  ? 'Text streams into the active app via AD Rusty Keyboard and mirrors below.'
                  : 'Phone keystrokes type directly into any focused Windows app and mirror below.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyIncomingPad()}
                disabled={!incomingPad}
                aria-label="Copy received text"
                className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-40"
              >
                {copiedPad ? (
                  <Check className="w-4 h-4 text-emerald-500" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIncomingPad('')}
                disabled={!incomingPad}
                aria-label="Clear received text"
                className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)] disabled:opacity-40"
              >
                <Eraser className="w-4 h-4" />
              </button>
            </div>
          </div>

          <textarea
            value={incomingPad}
            onChange={(e) => setIncomingPad(e.target.value)}
            placeholder={
              isMobile
                ? 'Start typing on your PC Keyboard tab — text appears here live...'
                : 'Start typing on your Phone Keyboard card — text types straight into Windows...'
            }
            rows={6}
            className="w-full rounded-[14px] bg-[var(--bg-input)] px-3.5 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[#EA580C]/50 resize-none select-text"
          />
        </div>
      )}
    </div>
  );
};
