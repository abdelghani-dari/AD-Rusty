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

const MAX_BUFFER_LEN = 300;

export const KeyboardView: React.FC<KeyboardViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  const [direction, setDirection] = useState<'to-pc' | 'to-phone'>(
    isMobile ? 'to-pc' : 'to-phone'
  );
  const [focused, setFocused] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [incomingPad, setIncomingPad] = useState('');
  const [copiedPad, setCopiedPad] = useState(false);
  const [mods, setMods] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [imeStatus, setImeStatus] = useState(() => getAndroidRemoteKeyboardStatus());

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevValueRef = useRef<string>('');
  const suppressNextInputRef = useRef<boolean>(false);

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

  // Listen for incoming keyboard events to mirror live text in the receiver pad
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

  const focusInput = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    try {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    } catch {
      // Ignore
    }
  }, []);

  // Auto-focus on desktop when entering sender mode so typing works immediately without extra clicks
  useEffect(() => {
    if (!isSender) return;
    prevValueRef.current = '';
    setDraftText('');
    if (!isMobile) {
      const t = window.setTimeout(() => focusInput(), 40);
      return () => window.clearTimeout(t);
    }
  }, [direction, isSender, isMobile, focusInput]);

  // Desktop convenience: if user starts typing while on Keyboard tab without focusing another input, focus automatically
  useEffect(() => {
    if (isMobile || !isSender) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active === inputRef.current ||
          active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        return;
      }
      focusInput();
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [isMobile, isSender, focusInput]);

  // Live diff sync — works seamlessly with both Desktop typing AND Android/iOS IME composition (Gboard, Honor, SwiftKey)
  const syncLiveDiff = useCallback(
    (nextVal: string) => {
      const prevVal = prevValueRef.current;
      if (nextVal === prevVal) return;

      let prefix = 0;
      const maxLen = Math.min(prevVal.length, nextVal.length);
      while (prefix < maxLen && prevVal[prefix] === nextVal[prefix]) {
        prefix += 1;
      }

      const deleteCount = prevVal.length - prefix;
      const added = nextVal.slice(prefix);

      if (deleteCount > 0 && added.length === 0) {
        emitKey({ action: 'backspace', deleteCount });
      } else if (added.length > 0) {
        if (added === '\n' && deleteCount === 0) {
          emitKey({ action: 'key', key: 'Enter' });
        } else {
          emitKey({
            action: 'text',
            text: added,
            ...(deleteCount > 0 ? { deleteCount } : {}),
          });
        }
      }

      const trimmed = nextVal.length > MAX_BUFFER_LEN ? nextVal.slice(-MAX_BUFFER_LEN) : nextVal;
      prevValueRef.current = trimmed;
      setDraftText(trimmed);
    },
    [emitKey]
  );

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (suppressNextInputRef.current) {
      suppressNextInputRef.current = false;
      return;
    }
    syncLiveDiff(e.target.value);
  };

  const handleBeforeInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent as InputEvent | undefined;
    if (!native) return;
    // Android soft keyboards often fire beforeinput deleteContentBackward even on an empty textarea
    if (
      native.inputType === 'deleteContentBackward' &&
      prevValueRef.current.length === 0
    ) {
      e.preventDefault();
      emitKey({ action: 'backspace', deleteCount: 1 });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
        if (low === 'v') {
          void handlePasteFromClipboard();
        } else {
          emitKey({ action: 'combo', key: map[low] });
        }
        return;
      }
    }

    if (e.key === 'Backspace' && prevValueRef.current.length === 0) {
      e.preventDefault();
      emitKey({ action: 'backspace', deleteCount: 1 });
      return;
    }

    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      emitKey({ action: 'key', key: 'Enter' });
      const next = (prevValueRef.current + '\n').slice(-MAX_BUFFER_LEN);
      prevValueRef.current = next;
      setDraftText(next);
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
      if (!text) {
        emitKey({ action: 'combo', key: 'paste' });
        return;
      }
      emitKey({ action: 'text', text });
      const next = (prevValueRef.current + text).slice(-MAX_BUFFER_LEN);
      prevValueRef.current = next;
      setDraftText(next);
      session.pushToast('Pasted live', `${text.length} chars sent`, 'accent');
    } catch {
      emitKey({ action: 'combo', key: 'paste' });
    }
  };

  const handleClearBuffer = () => {
    prevValueRef.current = '';
    setDraftText('');
    focusInput();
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

  const toggleMod = (key: 'ctrl' | 'alt' | 'shift' | 'meta') => {
    setMods((prev) => ({ ...prev, [key]: !prev[key] }));
    focusInput();
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-3.5 pb-6 select-none overflow-x-hidden">
      {/* Direction Segmented Switch: Type on PC | Type on Phone */}
      <div className="rounded-[16px] surface-card p-1.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setDirection('to-pc')}
          className={`min-h-[44px] h-11 px-3 rounded-[12px] flex items-center justify-center gap-2 text-xs font-semibold transition-all whitespace-nowrap min-w-0 ${
            direction === 'to-pc'
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Laptop className="w-4 h-4 shrink-0" />
          <span className="truncate">Type on PC</span>
        </button>

        <button
          type="button"
          onClick={() => setDirection('to-phone')}
          className={`min-h-[44px] h-11 px-3 rounded-[12px] flex items-center justify-center gap-2 text-xs font-semibold transition-all whitespace-nowrap min-w-0 ${
            direction === 'to-phone'
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span className="truncate">Type on Phone</span>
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
                  ? 'Active — PC typing enters any focused field across Android.'
                  : imeStatus.enabled
                    ? 'Switch to AD Rusty Keyboard to type into WhatsApp, Chrome, or any app.'
                    : 'Enable once in Keyboard Settings to type from PC into other phone apps.'}
              </p>
            </div>
            <Settings2 className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <RustButton
              variant={imeStatus.enabled ? 'secondary' : 'primary'}
              size="md"
              className="w-full min-w-0"
              onClick={openAndroidKeyboardSettings}
            >
              {imeStatus.enabled ? 'Settings' : 'Enable Keyboard'}
            </RustButton>
            <RustButton
              variant={imeStatus.enabled && !imeStatus.selected ? 'primary' : 'secondary'}
              size="md"
              className="w-full min-w-0"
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
          {/* Direct Live Typing Card — visible, immediately typeable textarea */}
          <div
            className={`relative rounded-[20px] surface-card p-4 sm:p-5 transition-all ${
              focused ? 'ring-1 ring-[#EA580C]/65' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2.5 mb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    focused
                      ? 'bg-[#EA580C] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Keyboard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                    {focused ? `Typing live to ${targetLabel}` : `Type directly to ${targetLabel}`}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {remoteConnected
                      ? `Streams straight into any focused input on ${targetLabel}`
                      : 'Pair your device first to stream keystrokes live'}
                  </p>
                </div>
              </div>

              {draftText && (
                <button
                  type="button"
                  onClick={handleClearBuffer}
                  aria-label="Clear typing box"
                  className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0"
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Real Visible Textarea — opens mobile IME reliably & works immediately on desktop */}
            <textarea
              ref={inputRef}
              value={draftText}
              onChange={handleTextareaChange}
              onBeforeInput={handleBeforeInput}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck={false}
              enterKeyHint="send"
              rows={3}
              aria-label={`Live remote keyboard input for ${targetLabel}`}
              placeholder={
                isMobile
                  ? 'Tap here and type — every letter, word, emoji, or voice text types straight into your PC...'
                  : 'Start typing here — every keystroke streams live into any focused input on your Phone...'
              }
              className="w-full min-h-[92px] max-h-[160px] rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] focus:border-[#EA580C]/65 px-3.5 py-3 text-[15px] sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none leading-relaxed select-text"
            />

            {/* Clean non-overflowing action row */}
            <div className="mt-3 flex items-center gap-2 min-w-0">
              <RustButton
                variant={focused ? 'secondary' : 'primary'}
                size="md"
                className="flex-1 min-w-0 !shrink"
                onClick={focusInput}
              >
                <Keyboard className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {focused ? 'Keyboard Active' : isMobile ? 'Open Keyboard' : 'Start Typing'}
                </span>
              </RustButton>

              <RustButton
                variant="secondary"
                size="md"
                className="shrink-0"
                onClick={() => void handlePasteFromClipboard()}
              >
                <ClipboardPaste className="w-4 h-4 shrink-0" />
                <span>Paste</span>
              </RustButton>
            </div>
          </div>

          {/* Modifiers & Navigation Keys Bar */}
          <div className="rounded-[16px] surface-card p-3 space-y-2.5 overflow-hidden">
            {/* Modifiers + System Control Keys (wraps cleanly without overflowing card) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => emitKey({ action: 'key', key: 'Escape' })}
                className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap active:scale-95 transition-transform"
              >
                Esc
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'key', key: 'Tab' })}
                className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap active:scale-95 transition-transform"
              >
                Tab
              </button>

              {direction === 'to-pc' &&
                (['ctrl', 'alt', 'shift', 'meta'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMod(m)}
                    className={`min-h-[38px] px-2.5 rounded-[10px] text-[11.5px] font-semibold whitespace-nowrap active:scale-95 transition-all ${
                      mods[m]
                        ? 'bg-[#EA580C] text-white'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    {m === 'meta' ? 'Win' : m[0].toUpperCase() + m.slice(1)}
                  </button>
                ))}

              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'select_all' })}
                className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap active:scale-95 transition-transform"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'copy' })}
                className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap active:scale-95 transition-transform"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={() => emitKey({ action: 'combo', key: 'undo' })}
                aria-label="Undo"
                className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform"
              >
                <Undo2 className="w-3.5 h-3.5 shrink-0" />
                <span>Undo</span>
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
                  const next = prevValueRef.current.slice(0, -1);
                  prevValueRef.current = next;
                  setDraftText(next);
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
                  const next = (prevValueRef.current + '\n').slice(-MAX_BUFFER_LEN);
                  prevValueRef.current = next;
                  setDraftText(next);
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
        <div className="rounded-[20px] surface-card p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {isMobile ? 'Receiving Live Typing from PC' : 'Receiving Live Typing from Phone'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {isMobile
                  ? 'PC typing enters any focused input automatically and mirrors below.'
                  : 'Phone typing enters any focused Windows input automatically and mirrors below.'}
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
            data-remote-keyboard-pad="true"
            value={incomingPad}
            onChange={(e) => setIncomingPad(e.target.value)}
            placeholder={
              isMobile
                ? 'Start typing on your PC Keyboard tab — text appears here live...'
                : 'Start typing on your Phone Keyboard card — text types straight into Windows...'
            }
            rows={5}
            className="w-full rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] px-3.5 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#EA580C]/55 resize-none select-text"
          />
        </div>
      )}
    </div>
  );
};
