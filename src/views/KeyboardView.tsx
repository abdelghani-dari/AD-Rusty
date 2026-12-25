import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Delete,
  Eraser,
  Laptop,
  Lock,
  Settings2,
  ShieldCheck,
  Smartphone,
  Undo2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { KeyboardEventPayload, PeerRole } from '../types/rusty';
import {
  getAndroidRemoteKeyboardStatus,
  hasAndroidAccessibilityBridge,
  isAndroidAccessibilityEnabled,
  openAndroidAccessibilitySettings,
  openAndroidAppInfoSettings,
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
  const remoteActorLabel =
    session.remoteKeyboardActor === 'mobile'
      ? 'Phone'
      : session.remoteKeyboardActor === 'pc'
        ? 'PC'
        : targetLabel;

  const peerLocked = Boolean(session.remoteKeyboardActive);

  const [focused, setFocused] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [mods, setMods] = useState({ ctrl: false, alt: false, shift: false, meta: false });
  const [imeStatus, setImeStatus] = useState(() => getAndroidRemoteKeyboardStatus());
  const [a11yAvailable, setA11yAvailable] = useState(() => hasAndroidAccessibilityBridge());
  const [a11yEnabled, setA11yEnabled] = useState(() => isAndroidAccessibilityEnabled());
  const [a11yGuideOpen, setA11yGuideOpen] = useState(false);
  // Mobile silent caret auto-focus: keep inputMode="none" on mount so caret appears WITHOUT popping soft keyboard until user taps
  const [mobileKbUnlocked, setMobileKbUnlocked] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevValueRef = useRef<string>('');
  const isComposingRef = useRef<boolean>(false);
  const lastBeforeInputRef = useRef<{ inputType: string; selectionLen: number; ts: number }>({
    inputType: '',
    selectionLen: 0,
    ts: 0,
  });
  const sendKeyboardFocusRef = useRef(session.sendKeyboardFocus);
  sendKeyboardFocusRef.current = session.sendKeyboardFocus;

  const peers = session.state?.peers ?? [];
  const remoteConnected = peers.some((p) =>
    isMobile ? p.role === 'pc' || p.role === 'bridge' : p.role === 'mobile'
  );

  // Refresh Android Accessibility & IME status when returning from system settings
  useEffect(() => {
    if (!isMobile) return;
    const refreshNative = () => {
      setImeStatus(getAndroidRemoteKeyboardStatus());
      setA11yAvailable(hasAndroidAccessibilityBridge());
      setA11yEnabled(isAndroidAccessibilityEnabled());
    };
    refreshNative();
    window.addEventListener('focus', refreshNative);
    document.addEventListener('visibilitychange', refreshNative);
    return () => {
      window.removeEventListener('focus', refreshNative);
      document.removeEventListener('visibilitychange', refreshNative);
    };
  }, [isMobile]);

  // Peer Focus-Lock: immediately blur local typing box whenever remote device starts typing
  useEffect(() => {
    if (peerLocked && inputRef.current && document.activeElement === inputRef.current) {
      inputRef.current.blur();
      setFocused(false);
    }
  }, [peerLocked]);

  // Release focus lock cleanly when leaving the Keyboard view
  useEffect(() => {
    return () => {
      sendKeyboardFocusRef.current(false);
    };
  }, []);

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

  const focusInput = useCallback((unlockMobileSoftKeyboard = false) => {
    const el = inputRef.current;
    if (!el) return;
    if (isMobile && unlockMobileSoftKeyboard) {
      el.inputMode = 'text';
      setMobileKbUnlocked(true);
    }
    el.focus({ preventScroll: true });
    try {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    } catch {
      // Ignore
    }
  }, [isMobile]);

  // Auto-focus on open: Desktop gets live focus immediately; Mobile gets silent caret focus (inputMode="none") without popping soft keyboard
  useEffect(() => {
    if (peerLocked) return;
    const t = window.setTimeout(() => focusInput(false), 60);
    return () => window.clearTimeout(t);
  }, [focusInput, peerLocked]);

  // Desktop: if user starts pressing keys while Keyboard tab is open (and Phone isn't typing), capture immediately
  useEffect(() => {
    if (isMobile || peerLocked) return;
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
      focusInput(false);
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [isMobile, peerLocked, focusInput]);

  // Live keypress & IME diff sync — streams English, Arabic, French, accents, symbols & emojis in real time
  // Uses uncontrolled DOM textarea + codepoint-safe diff so Android IME never corrupts Arabic composing spans on Backspace
  const syncLiveDiff = useCallback(
    (nextVal: string, el?: HTMLTextAreaElement | null) => {
      const prevVal = prevValueRef.current;
      if (nextVal === prevVal) return;

      const prevChars = Array.from(prevVal);
      const nextChars = Array.from(nextVal);

      let prefix = 0;
      const maxPrefix = Math.min(prevChars.length, nextChars.length);
      while (prefix < maxPrefix && prevChars[prefix] === nextChars[prefix]) {
        prefix += 1;
      }

      // Compute suffix match too so edits/ligature updates don't over-delete
      let suffix = 0;
      while (
        suffix < prevChars.length - prefix &&
        suffix < nextChars.length - prefix &&
        prevChars[prevChars.length - 1 - suffix] === nextChars[nextChars.length - 1 - suffix]
      ) {
        suffix += 1;
      }

      const deleteCount = prevChars.length - prefix - suffix;
      const addedChars = nextChars.slice(prefix, nextChars.length - suffix);
      const added = addedChars.join('');

      // Guard against Android Gboard/Honor/Samsung IME wiping an entire Arabic composing sentence on a single Backspace tap
      const recentBefore = lastBeforeInputRef.current;
      const isSingleBackspaceTap =
        recentBefore.inputType === 'deleteContentBackward' &&
        recentBefore.selectionLen === 0 &&
        Date.now() - recentBefore.ts < 180;

      if (isSingleBackspaceTap && added.length === 0 && deleteCount > 1 && suffix === 0) {
        const safeNextChars = prevChars.slice(0, Math.max(0, prevChars.length - 1));
        const safeNext = safeNextChars.join('');
        emitKey({ action: 'backspace', deleteCount: 1 });
        prevValueRef.current = safeNext;
        setHasDraft(safeNext.length > 0);
        const targetEl = el ?? inputRef.current;
        if (targetEl && targetEl.value !== safeNext) {
          targetEl.value = safeNext;
          try {
            targetEl.setSelectionRange(safeNext.length, safeNext.length);
          } catch {
            // Ignore
          }
        }
        return;
      }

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

      // Only trim oversized local buffer cleanly on whitespace when not composing (never mid-Arabic-word!)
      if (!isComposingRef.current && nextVal.length > MAX_BUFFER_LEN && (nextVal.endsWith(' ') || nextVal.endsWith('\n'))) {
        const trimmed = nextVal.slice(-Math.floor(MAX_BUFFER_LEN * 0.6));
        prevValueRef.current = trimmed;
        setHasDraft(trimmed.length > 0);
        const targetEl = el ?? inputRef.current;
        if (targetEl) {
          targetEl.value = trimmed;
          try {
            targetEl.setSelectionRange(trimmed.length, trimmed.length);
          } catch {
            // Ignore
          }
        }
      } else {
        prevValueRef.current = nextVal;
        setHasDraft(nextVal.length > 0);
      }
    },
    [emitKey]
  );

  const handleBeforeInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent as InputEvent | undefined;
    const el = e.currentTarget;
    if (!native) return;
    const selectionLen = Math.abs((el.selectionEnd ?? 0) - (el.selectionStart ?? 0));
    lastBeforeInputRef.current = {
      inputType: native.inputType || '',
      selectionLen,
      ts: Date.now(),
    };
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
              setHasDraft(next.length > 0);
              if (inputRef.current) {
                inputRef.current.value = next;
              }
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

    if (e.key === 'Backspace') {
      const el = e.currentTarget;
      lastBeforeInputRef.current = {
        inputType: 'deleteContentBackward',
        selectionLen: Math.abs((el.selectionEnd ?? 0) - (el.selectionStart ?? 0)),
        ts: Date.now(),
      };
      if (prevValueRef.current.length === 0) {
        e.preventDefault();
        emitKey({ action: 'backspace', deleteCount: 1 });
        return;
      }
    }

    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      emitKey({ action: 'key', key: 'Enter' });
      const next = prevValueRef.current + '\n';
      prevValueRef.current = next;
      setHasDraft(next.length > 0);
      if (inputRef.current) {
        inputRef.current.value = next;
        try {
          inputRef.current.setSelectionRange(next.length, next.length);
        } catch {
          // Ignore
        }
      }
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
    setHasDraft(false);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    focusInput(isMobile);
  };

  const handleTakeControl = () => {
    session.sendKeyboardFocus(true);
    window.setTimeout(() => focusInput(isMobile), 20);
  };

  const toggleMod = (key: 'ctrl' | 'alt' | 'shift' | 'meta') => {
    if (key === 'meta' && mods.meta) {
      setMods((prev) => ({ ...prev, meta: false }));
      emitKey({ action: 'key', key: 'Meta', modifiers: { ctrl: false, alt: false, shift: false, meta: true } });
      focusInput(false);
      return;
    }
    setMods((prev) => ({ ...prev, [key]: !prev[key] }));
    focusInput(false);
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-3 pb-6 overflow-x-hidden">
      {/* Minimalist Single-Direction Live Typing Box */}
      <div className="relative rounded-[20px] surface-card p-4 sm:p-5 transition-all">
        <div className="flex items-center justify-between gap-2.5 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                focused && !peerLocked
                  ? 'bg-[var(--text-primary)]/[0.12] text-[var(--text-primary)]'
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
                {peerLocked
                  ? `${remoteActorLabel} is typing right now`
                  : remoteConnected
                    ? `Live · syncs every keypress to ${targetLabel}`
                    : `Pair ${targetLabel} to stream live`}
              </p>
            </div>
          </div>

          {hasDraft && !peerLocked && (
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

        {/* Uncontrolled visible typing input — never fights Android Arabic/French IME composition spans */}
        <div className="relative">
          <textarea
            ref={inputRef}
            data-remote-keyboard-pad="true"
            data-gramm="false"
            dir="auto"
            defaultValue=""
            inputMode={isMobile && !mobileKbUnlocked ? 'none' : 'text'}
            disabled={peerLocked}
            onPointerDown={() => {
              if (isMobile && !mobileKbUnlocked && inputRef.current) {
                inputRef.current.inputMode = 'text';
                setMobileKbUnlocked(true);
              }
            }}
            onTouchStart={() => {
              if (isMobile && !mobileKbUnlocked && inputRef.current) {
                inputRef.current.inputMode = 'text';
                setMobileKbUnlocked(true);
              }
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              syncLiveDiff(e.currentTarget.value, e.currentTarget);
            }}
            onChange={(e) => {
              syncLiveDiff(e.currentTarget.value, e.currentTarget);
            }}
            onBeforeInput={handleBeforeInput}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setFocused(true);
              // Only broadcast active typing lock once desktop focuses or user actually tapped mobile box
              if (!isMobile || mobileKbUnlocked) {
                session.sendKeyboardFocus(true);
              }
            }}
            onBlur={() => {
              setFocused(false);
              isComposingRef.current = false;
              if (isMobile) setMobileKbUnlocked(false);
              session.sendKeyboardFocus(false);
            }}
            autoCapitalize="off"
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
            className={`w-full min-h-[112px] max-h-[200px] rounded-[14px] bg-[var(--bg-input)] border border-[var(--border-hairline)] focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 px-3.5 py-3 text-[15px] sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none leading-relaxed select-text transition-colors ${
              peerLocked ? 'opacity-40 pointer-events-none' : ''
            }`}
          />

          {peerLocked && (
            <div className="absolute inset-0 rounded-[14px] bg-black/35 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 px-4 text-center">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Lock className="w-3.5 h-3.5 text-[#FF9442]" />
                <span>{remoteActorLabel} is typing...</span>
              </div>
              <button
                type="button"
                onClick={handleTakeControl}
                className="h-8 px-3.5 rounded-xl bg-[#EA580C] hover:bg-[#F97316] text-white text-[11.5px] font-semibold active:scale-95 transition-all cursor-pointer"
              >
                Take Control
              </button>
            </div>
          )}
        </div>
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
              const chars = Array.from(prevValueRef.current);
              chars.pop();
              const next = chars.join('');
              prevValueRef.current = next;
              setHasDraft(next.length > 0);
              if (inputRef.current) {
                inputRef.current.value = next;
              }
            }}
            className="min-h-[44px] h-11 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Seamless 1-time Accessibility trigger on Android + Collapsible Android 13-15 Restricted Settings guide */}
      {isMobile && a11yAvailable && !a11yEnabled && (
        <div className="rounded-[16px] surface-card px-3.5 py-3 space-y-2.5 border border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setA11yGuideOpen((v) => !v)}
            aria-expanded={a11yGuideOpen}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
                  Type from PC into any phone app
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Android 13+ restricted setting steps
                </p>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
                a11yGuideOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {a11yGuideOpen && (
            <ol className="text-[11px] text-[var(--text-muted)] space-y-1.5 pl-4 list-decimal leading-relaxed pt-1 border-t border-[var(--border-hairline)]">
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">1. Accessibility</span> below and tap <span className="text-[var(--text-primary)] font-medium">AD Rusty Remote Control</span> once (if blocked, tap OK).
              </li>
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">2. App Info (⋮)</span> below.
              </li>
              <li>
                Tap <span className="text-[var(--text-primary)] font-medium">⋮ (top-right)</span> → <span className="text-[var(--text-primary)] font-medium">Allow restricted settings</span> and confirm with your lock screen.
              </li>
              <li>
                Return to <span className="text-[var(--text-primary)] font-medium">1. Accessibility</span> and turn on <span className="text-[var(--text-primary)] font-medium">AD Rusty Remote Control</span>.
              </li>
            </ol>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={openAndroidAccessibilitySettings}
              className="px-3 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-[11.5px] font-semibold text-white transition-colors cursor-pointer"
            >
              1. Accessibility
            </button>
            <button
              type="button"
              onClick={openAndroidAppInfoSettings}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-[11.5px] font-medium text-[var(--text-primary)] transition-all cursor-pointer"
            >
              2. App Info (⋮)
            </button>
          </div>
        </div>
      )}

      {/* Always-available non-restricted IME option whenever Accessibility isn't enabled yet */}
      {isMobile && !a11yEnabled && imeStatus.available && !imeStatus.selected && (
        <div className="rounded-[14px] surface-card px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Settings2 className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            <span className="text-[11.5px] text-[var(--text-muted)] truncate">
              {imeStatus.enabled
                ? 'Quick alternative: switch to AD Rusty Keyboard (no restricted setting)'
                : 'Quick alternative: enable AD Rusty Keyboard (no restricted setting)'}
            </span>
          </div>
          <button
            type="button"
            onClick={imeStatus.enabled ? showAndroidKeyboardPicker : openAndroidKeyboardSettings}
            className="shrink-0 text-[11.5px] font-semibold text-[var(--text-primary)] hover:text-[#EA580C] transition-colors"
          >
            {imeStatus.enabled ? 'Switch' : 'Enable'}
          </button>
        </div>
      )}

      {!isMobile && (
        <p className="text-[11px] text-[var(--text-muted)] text-center px-2">
          Enable <span className="text-[var(--text-secondary)] font-medium">AD Rusty Remote Control</span> once in Android Accessibility to type into WhatsApp, Chrome &amp; all phone apps automatically.
        </p>
      )}
    </div>
  );
};
