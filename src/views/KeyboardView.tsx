import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Delete,
  Eraser,
  Laptop,
  Settings2,
  Smartphone,
  Undo2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { KeyboardEventPayload, PeerRole } from '../types/rusty';
import {
  getAndroidRemoteKeyboardStatus,
  openAndroidKeyboardSettings,
  showAndroidKeyboardPicker,
} from '../lib/nativePermissions';

interface KeyboardViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const MAX_BUFFER_LEN = 400;

export const KeyboardView: React.FC<KeyboardViewProps> = ({ session, selfRole }) => {
  const isMobile = selfRole === 'mobile';
  // Fixed single direction per device: Phone ONLY types on PC; PC ONLY types on Phone
  const direction: 'to-pc' | 'to-phone' = isMobile ? 'to-pc' : 'to-phone';
  const targetLabel = isMobile ? 'PC' : 'Phone';

  const [focused, setFocused] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [mods, setMods] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [imeStatus, setImeStatus] = useState(() => getAndroidRemoteKeyboardStatus());

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevValueRef = useRef<string>('');
  const isComposingRef = useRef(false);

  const peers = session.state?.peers ?? [];
  const remoteConnected = peers.some((p) =>
    isMobile ? p.role === 'pc' || p.role === 'bridge' : p.role === 'mobile'
  );

  // Refresh Android InputMethodService status subtly when returning from settings
  useEffect(() => {
    if (!isMobile) return;
    const refreshIme = () => setImeStatus(getAndroidRemoteKeyboardStatus());
    refreshIme();
    window.addEventListener('focus', refreshIme);
    document.addEventListener('visibilitychange', refreshIme);
    return () => {
      window.removeEventListener('focus', refreshIme);
      document.removeEventListener('visibilitychange', refreshIme);
    };
  }, [isMobile]);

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

  // Auto-focus on open so typing works immediately by default on both Mobile and Desktop
  useEffect(() => {
    const t = window.setTimeout(() => focusInput(), 60);
    return () => window.clearTimeout(t);
  }, [focusInput]);

  // Desktop: if user starts pressing keys while Keyboard tab is open, capture immediately
  useEffect(() => {
    if (isMobile) return;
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
  }, [isMobile, focusInput]);

  // Live keypress & IME diff sync — streams every character, word, emoji, or backspace in real time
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

  const handleBeforeInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent as InputEvent | undefined;
    if (!native || isComposingRef.current) return;
    if (native.inputType === 'deleteContentBackward' && prevValueRef.current.length === 0) {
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
        if (low === 'v') {
          void navigator.clipboard
            ?.readText()
            .then((text) => {
              if (!text) {
                emitKey({ action: 'combo', key: 'paste' });
                return;
              }
              emitKey({ action: 'text', text });
              const next = (prevValueRef.current + text).slice(-MAX_BUFFER_LEN);
              prevValueRef.current = next;
              setDraftText(next);
            })
            .catch(() => emitKey({ action: 'combo', key: 'paste' }));
          return;
        }
        const map: Record<string, string> = {
          a: 'select_all',
          c: 'copy',
          x: 'cut',
          z: 'undo',
        };
        emitKey({ action: 'combo', key: map[low] });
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

  const handleClear = () => {
    prevValueRef.current = '';
    setDraftText('');
    focusInput();
  };

  const toggleMod = (key: 'ctrl' | 'alt' | 'shift' | 'meta') => {
    if (key === 'meta' && mods.meta) {
      setMods((prev) => ({ ...prev, meta: false }));
      emitKey({ action: 'key', key: 'Meta', modifiers: { ctrl: false, alt: false, shift: false, meta: true } });
      focusInput();
      return;
    }
    setMods((prev) => ({ ...prev, [key]: !prev[key] }));
    focusInput();
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-3 pb-6 overflow-x-hidden">
      {/* Minimalist Single-Direction Live Typing Box */}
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
              {isMobile ? (
                <Laptop className="w-4 h-4" />
              ) : (
                <Smartphone className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                Type on {targetLabel}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {remoteConnected
                  ? `Live · syncs every keypress to ${targetLabel}`
                  : `Pair ${targetLabel} to stream live`}
              </p>
            </div>
          </div>

          {draftText && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear typing box"
              className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Direct visible typing input — marked remote-keyboard-pad so incoming events NEVER loop back */}
        <textarea
          ref={inputRef}
          data-remote-keyboard-pad="true"
          value={draftText}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            syncLiveDiff(e.currentTarget.value);
          }}
          onChange={(e) => {
            const val = e.target.value;
            if (isComposingRef.current) {
              setDraftText(val);
              return;
            }
            syncLiveDiff(val);
          }}
          onBeforeInput={handleBeforeInput}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          rows={4}
          aria-label={`Type on ${targetLabel}`}
          placeholder={
            isMobile
              ? 'Tap here and type on your PC...'
              : 'Type here — every keystroke appears live on your Phone...'
          }
          className="w-full min-h-[112px] max-h-[200px] rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] focus:border-[#EA580C]/65 px-3.5 py-3 text-[15px] sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none leading-relaxed select-text"
        />
      </div>

      {/* Compact Essential Keys Bar */}
      <div className="rounded-[16px] surface-card p-3 space-y-2.5 overflow-hidden select-none">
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

          {isMobile &&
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
            onClick={() => emitKey({ action: 'combo', key: 'undo' })}
            aria-label="Undo"
            className="min-h-[38px] px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap active:scale-95 transition-transform"
          >
            <Undo2 className="w-3.5 h-3.5 shrink-0" />
            <span>Undo</span>
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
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
        </div>
      </div>

      {/* Subtle 1-line Android IME trigger ONLY on native Android when not yet active, so PC typing works across other phone apps */}
      {isMobile && imeStatus.available && !imeStatus.selected && (
        <div className="rounded-[14px] surface-card px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Settings2 className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
            <span className="text-[11.5px] text-[var(--text-muted)] truncate">
              {imeStatus.enabled
                ? 'Switch to AD Rusty Keyboard for PC → Phone typing in any app'
                : 'Enable AD Rusty Keyboard to receive PC typing in any phone app'}
            </span>
          </div>
          <button
            type="button"
            onClick={imeStatus.enabled ? showAndroidKeyboardPicker : openAndroidKeyboardSettings}
            className="shrink-0 text-[11.5px] font-semibold text-[#EA580C] hover:text-[#FF7A33] transition-colors"
          >
            {imeStatus.enabled ? 'Switch' : 'Enable'}
          </button>
        </div>
      )}

      {!isMobile && (
        <p className="text-[11px] text-[var(--text-muted)] text-center px-2">
          To type into WhatsApp, Chrome &amp; other phone apps, select <span className="text-[var(--text-secondary)] font-medium">AD Rusty Keyboard</span> on your phone.
        </p>
      )}
    </div>
  );
};
