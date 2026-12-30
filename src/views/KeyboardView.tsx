import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  CornerDownLeft,
  Delete,
  Keyboard as KeyboardIcon,
  Languages,
  Laptop,
  Lock,
  Settings2,
  ShieldCheck,
  Smartphone,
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
import { LiquidSwitch } from '../components/LiquidSwitch';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { MinimalPageGlyph } from '../components/FluentIllustrations';

interface KeyboardViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const MAX_BUFFER_LEN = 320;
const DIRECT_UNICODE_KEY = 'ad_rusty_kb_direct_unicode_v1';

export const KeyboardView: React.FC<KeyboardViewProps> = ({ session, selfRole }) => {
  const { illustrationMode, illustrationScope } = useAppPreferences();
  const usePageGlyphs = illustrationMode && illustrationScope === 'all';
  const isMobile = selfRole === 'mobile';
  const direction: 'to-pc' | 'to-phone' = isMobile ? 'to-pc' : 'to-phone';
  const peers = session.state?.peers ?? [];
  const remotePeer = peers.find((p) =>
    isMobile ? p.role === 'pc' || p.role === 'bridge' : p.role === 'mobile'
  );
  const targetName =
    session.peerTelemetry?.deviceName || remotePeer?.name || (isMobile ? 'PC' : 'Phone');
  const remoteConnected = Boolean(remotePeer);
  const remoteActorLabel =
    session.remoteKeyboardActor === 'mobile'
      ? session.peerTelemetry?.deviceName || 'Phone'
      : session.remoteKeyboardActor === 'pc'
        ? session.peerTelemetry?.deviceName || 'PC'
        : targetName;

  const peerLocked = Boolean(session.remoteKeyboardActive);

  const [keyboardActive, setKeyboardActive] = useState(false);
  const [directUnicode, setDirectUnicode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DIRECT_UNICODE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [keystrokePulse, setKeystrokePulse] = useState(false);
  const [imeStatus, setImeStatus] = useState(() => getAndroidRemoteKeyboardStatus());
  const [a11yAvailable, setA11yAvailable] = useState(() => hasAndroidAccessibilityBridge());
  const [a11yEnabled, setA11yEnabled] = useState(() => isAndroidAccessibilityEnabled());
  const [a11yGuideOpen, setA11yGuideOpen] = useState(false);

  const hiddenInputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevValueRef = useRef<string>('');
  const isComposingRef = useRef<boolean>(false);
  const lastEmptyBackspaceTsRef = useRef<number>(0);
  const suppressBlurUntilRef = useRef<number>(0);
  const kbActiveRef = useRef<boolean>(false);
  kbActiveRef.current = keyboardActive;
  const maxViewportHRef = useRef<number>(
    typeof window !== 'undefined' ? window.visualViewport?.height || window.innerHeight : 0
  );
  const pulseTimerRef = useRef<number | null>(null);
  const sendKeyboardFocusRef = useRef(session.sendKeyboardFocus);
  sendKeyboardFocusRef.current = session.sendKeyboardFocus;

  useEffect(() => {
    try {
      localStorage.setItem(DIRECT_UNICODE_KEY, directUnicode ? '1' : '0');
    } catch {
      // Ignore storage error
    }
  }, [directUnicode]);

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

  // Sync toggle OFF in real time if mobile user dismisses keyboard via phone back/hide arrow
  useEffect(() => {
    if (!isMobile || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    let keyboardWasOpen = false;
    const onResize = () => {
      const h = vv.height;
      if (h > maxViewportHRef.current) {
        maxViewportHRef.current = h;
      }
      const kbHeight = maxViewportHRef.current - h;
      if (kbHeight > 120) {
        keyboardWasOpen = true;
      } else if (keyboardWasOpen && kbHeight < 60) {
        keyboardWasOpen = false;
        if (kbActiveRef.current && performance.now() > suppressBlurUntilRef.current) {
          setKeyboardActive(false);
          isComposingRef.current = false;
          prevValueRef.current = '';
          if (hiddenInputRef.current) {
            hiddenInputRef.current.value = '';
            hiddenInputRef.current.blur();
          }
          sendKeyboardFocusRef.current(false);
        }
      }
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [isMobile]);

  // Peer Focus-Lock: immediately turn off local capture whenever remote device starts typing
  useEffect(() => {
    if (peerLocked && keyboardActive) {
      setKeyboardActive(false);
      hiddenInputRef.current?.blur();
    }
  }, [peerLocked, keyboardActive]);

  // Release focus lock cleanly when leaving Keyboard view
  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      sendKeyboardFocusRef.current(false);
    };
  }, []);

  const flashPulse = useCallback(() => {
    setKeystrokePulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setKeystrokePulse(false), 260);
  }, []);

  const emitKey = useCallback(
    (payload: Omit<KeyboardEventPayload, 'direction' | 'timestamp'>) => {
      flashPulse();
      session.sendKeyboardEvent({
        direction,
        directUnicode,
        ...payload,
        timestamp: Date.now(),
      });
    },
    [direction, directUnicode, flashPulse, session]
  );

  const toggleKeyboard = useCallback(
    (nextState?: boolean) => {
      if (peerLocked) return;
      suppressBlurUntilRef.current = performance.now() + 360;
      const target = typeof nextState === 'boolean' ? nextState : !kbActiveRef.current;
      const el = hiddenInputRef.current;

      if (target) {
        prevValueRef.current = '';
        setKeyboardActive(true);
        session.sendKeyboardFocus(true);
        if (el) {
          el.value = '';
          el.focus({ preventScroll: true });
          try {
            el.setSelectionRange(0, 0);
          } catch {
            // Ignore
          }
        }
      } else {
        setKeyboardActive(false);
        isComposingRef.current = false;
        prevValueRef.current = '';
        if (el) {
          el.value = '';
          el.blur();
        }
        (document.activeElement as HTMLElement | null)?.blur?.();
        session.sendKeyboardFocus(false);
      }
    },
    [peerLocked, session]
  );

  // Desktop: if keyboard toggle is active and focus drifted away to body, keep routing keystrokes seamlessly
  useEffect(() => {
    if (isMobile || !keyboardActive || peerLocked) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') return;
      const active = document.activeElement as HTMLElement | null;
      if (active === hiddenInputRef.current) return;
      if (
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      hiddenInputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [isMobile, keyboardActive, peerLocked]);

  // Codepoint-safe UTF-16 diff stream — preserves Arabic joined glyphs, accents, symbols & emojis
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

      // Trim invisible buffer safely on desktop word boundaries (never mid-composition on mobile Arabic IME)
      if (
        !isMobile &&
        !isComposingRef.current &&
        nextVal.length > MAX_BUFFER_LEN &&
        (nextVal.endsWith(' ') || nextVal.endsWith('\n'))
      ) {
        const trimmed = nextVal.slice(-Math.floor(MAX_BUFFER_LEN * 0.5));
        prevValueRef.current = trimmed;
        const targetEl = el ?? hiddenInputRef.current;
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
      }
    },
    [emitKey, isMobile]
  );

  const syncLiveDiffRef = useRef<(nextVal: string, el?: HTMLTextAreaElement | null) => void>(() => {});
  syncLiveDiffRef.current = syncLiveDiff;

  // Native DOM `input` + `compositionupdate` listeners bypass React's synthetic IME buffering on Android
  // so Arabic letters stream letter-by-letter in real time without waiting for Space or a Latin character!
  useEffect(() => {
    const el = hiddenInputRef.current;
    if (!el) return;
    const onNativeLiveInput = () => {
      syncLiveDiffRef.current(el.value, el);
    };
    el.addEventListener('compositionupdate', onNativeLiveInput);
    el.addEventListener('input', onNativeLiveInput);
    return () => {
      el.removeEventListener('compositionupdate', onNativeLiveInput);
      el.removeEventListener('input', onNativeLiveInput);
    };
  }, []);

  const handleBeforeInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const native = e.nativeEvent as InputEvent | undefined;
    if (!native) return;
    if (native.inputType === 'deleteContentBackward' && prevValueRef.current.length === 0) {
      e.preventDefault();
      const now = Date.now();
      if (now - lastEmptyBackspaceTsRef.current > 45) {
        lastEmptyBackspaceTsRef.current = now;
        emitKey({ action: 'backspace', deleteCount: 1 });
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const el = e.currentTarget;

    if (ctrlOrMeta && !e.altKey) {
      const low = e.key.toLowerCase();
      if (low === 'k') return; // Allow global Ctrl+K command palette
      if (low === 'a') {
        e.preventDefault();
        emitKey({ action: 'combo', key: 'select_all' });
        return;
      }
      if (low === 'c') {
        e.preventDefault();
        emitKey({ action: 'combo', key: 'copy' });
        return;
      }
      if (low === 'x') {
        e.preventDefault();
        emitKey({ action: 'combo', key: 'cut' });
        return;
      }
      if (low === 'v') {
        e.preventDefault();
        void navigator.clipboard
          ?.readText()
          .then((text) => {
            if (!text) {
              emitKey({ action: 'combo', key: 'paste' });
              return;
            }
            emitKey({ action: 'text', text });
          })
          .catch(() => emitKey({ action: 'combo', key: 'paste' }));
        return;
      }
      if (low === 'z') {
        e.preventDefault();
        emitKey({ action: 'combo', key: 'undo' });
        return;
      }
    }

    if (e.key === 'Backspace' && prevValueRef.current.length === 0) {
      e.preventDefault();
      const now = Date.now();
      if (now - lastEmptyBackspaceTsRef.current > 45) {
        lastEmptyBackspaceTsRef.current = now;
        emitKey({ action: 'backspace', deleteCount: 1 });
      }
      return;
    }

    if (!isMobile && e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      emitKey({ action: 'key', key: 'Enter' });
      prevValueRef.current = '';
      el.value = '';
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

  const handleTakeControl = () => {
    session.sendKeyboardFocus(true);
    window.setTimeout(() => toggleKeyboard(true), 25);
  };

  const sendSpecialKey = (
    payload: Omit<KeyboardEventPayload, 'direction' | 'timestamp'>
  ) => {
    emitKey(payload);
    if (keyboardActive && hiddenInputRef.current) {
      hiddenInputRef.current.focus({ preventScroll: true });
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-4 pb-8 overflow-x-hidden">
      {/* Hidden invisible off-screen input — captures live phone/PC keystrokes & Arabic IME directly without showing any typing box */}
      <textarea
        ref={hiddenInputRef}
        data-remote-keyboard-pad="true"
        data-gramm="false"
        dir="auto"
        defaultValue=""
        disabled={peerLocked}
        tabIndex={-1}
        aria-hidden="true"
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionUpdate={(e) => {
          syncLiveDiff(e.currentTarget.value, e.currentTarget);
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
        onBlur={() => {
          if (isMobile) {
            if (performance.now() < suppressBlurUntilRef.current) return;
            setKeyboardActive(false);
            isComposingRef.current = false;
            prevValueRef.current = '';
            if (hiddenInputRef.current) hiddenInputRef.current.value = '';
            session.sendKeyboardFocus(false);
          }
        }}
        className="fixed left-0 top-0 w-px h-px opacity-0 pointer-events-none"
      />

      {/* Section: Keyboard Switching (TwinDesk-style flat matte list) */}
      <div className="space-y-2">
        <p className="text-[12px] font-medium text-[var(--text-secondary)] px-1">
          Keyboard switching
        </p>

        <div className="rounded-[16px] bg-white/[0.03] overflow-hidden divide-y divide-white/[0.045]">
          {/* Primary Toggle-Only Live Keyboard Row */}
          <div
            onPointerDown={() => {
              suppressBlurUntilRef.current = performance.now() + 400;
            }}
            onClick={() => toggleKeyboard()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleKeyboard();
              }
            }}
            className="w-full px-4 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer select-none"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  usePageGlyphs
                    ? 'bg-transparent'
                    : keyboardActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                      : 'bg-white/[0.05] text-[var(--text-secondary)]'
                }`}
              >
                {usePageGlyphs ? (
                  <MinimalPageGlyph kind="typing" size={30} />
                ) : (
                  <KeyboardIcon className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                  Type on {targetName}
                </p>
                {keyboardActive ? (
                  <p className="text-[12px] font-medium text-[var(--accent-btn-bottom)] opacity-85 mt-0.5 inline-flex items-center gap-1.5">
                    <span>Typing to {targetName}</span>
                    <span className="inline-flex items-center gap-[3px]" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:0ms]" />
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:150ms]" />
                      <span className="w-1 h-1 rounded-full bg-current animate-bounce [animation-delay:300ms]" />
                    </span>
                  </p>
                ) : (
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5 truncate">
                    Live remote typing
                  </p>
                )}
              </div>
            </div>

            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                suppressBlurUntilRef.current = performance.now() + 400;
              }}
              onClick={(e) => e.stopPropagation()}
              className="shrink-0"
            >
              <LiquidSwitch
                checked={keyboardActive}
                disabled={peerLocked}
                label={`Toggle keyboard to type on ${targetName}`}
                onChange={(next) => toggleKeyboard(next)}
              />
            </div>
          </div>

          {/* Direct Unicode / Arabic Letter Mode Toggle */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  usePageGlyphs ? 'bg-transparent' : 'bg-white/[0.05] text-[var(--text-secondary)]'
                }`}
              >
                {usePageGlyphs ? (
                  <MinimalPageGlyph kind="unicode" size={26} sub />
                ) : (
                  <Languages className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                  Direct Unicode letters
                </p>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                  Arabic, accents &amp; emojis directly
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <LiquidSwitch
                checked={directUnicode}
                label="Always type this keyboard letters"
                onChange={(next) => setDirectUnicode(next)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section: Right Now Status Card */}
      <div className="space-y-2">
        <p className="text-[12px] font-medium text-[var(--text-secondary)] px-1">Right now</p>

        <div className="rounded-[16px] bg-white/[0.03] px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                usePageGlyphs && !peerLocked
                  ? 'bg-transparent'
                  : peerLocked
                    ? 'bg-amber-500/15 text-amber-400'
                    : keyboardActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                      : 'bg-white/[0.05] text-[var(--text-secondary)]'
              }`}
            >
              {peerLocked ? (
                <Lock className="w-4 h-4" />
              ) : usePageGlyphs ? (
                <MinimalPageGlyph kind="standby" size={26} sub />
              ) : isMobile ? (
                <Laptop className="w-4 h-4" />
              ) : (
                <Smartphone className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                {peerLocked
                  ? `${remoteActorLabel} is typing`
                  : keyboardActive
                    ? `Typing directly on ${targetName}`
                    : 'Keyboard standby'}
              </p>
              <p
                className={`text-[11.5px] truncate ${
                  keystrokePulse ? 'text-[var(--accent-core)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {!remoteConnected
                  ? `Waiting for ${targetName}`
                  : session.pingMs != null
                    ? `Connected · ${session.pingMs} ms`
                    : `Connected to ${targetName}`}
              </p>
            </div>
          </div>

          {peerLocked ? (
            <button
              type="button"
              onClick={handleTakeControl}
              className="btn-primary-rust px-3 py-1.5 rounded-lg text-white text-[12px] font-medium shrink-0 cursor-pointer transition-all"
            >
              Take Control
            </button>
          ) : (
            <span
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium shrink-0 ${
                keyboardActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                  : 'bg-white/[0.05] text-[var(--text-secondary)]'
              }`}
            >
              {keyboardActive ? `On ${targetName}` : isMobile ? 'On Phone' : 'On PC'}
            </span>
          )}
        </div>
      </div>

      {/* Compact Special Keys & Navigation Bar (onPointerDown preventDefault keeps mobile keyboard open!) */}
      <div className="rounded-[16px] bg-white/[0.03] p-3 space-y-2 select-none">
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'Escape' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[12px] font-medium text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            Esc
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'Tab' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[12px] font-medium text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            Tab
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'Enter' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[12px] font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
            <span>Enter</span>
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'backspace', deleteCount: 1 })}
            aria-label="Backspace"
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
          <button
            type="button"
            aria-label="Arrow Left"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'ArrowLeft' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Arrow Up"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'ArrowUp' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Arrow Down"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'ArrowDown' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Arrow Right"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'key', key: 'ArrowRight' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'combo', key: 'select_all' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            All
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'combo', key: 'copy' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            Copy
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'combo', key: 'paste' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            Paste
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => sendSpecialKey({ action: 'combo', key: 'undo' })}
            className="h-10 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            Undo
          </button>
        </div>
      </div>

      {/* Seamless 1-time Accessibility trigger on Android + Collapsible Restricted Settings guide */}
      {isMobile && a11yAvailable && !a11yEnabled && (
        <div className="rounded-[16px] bg-white/[0.03] px-3.5 py-3 space-y-2.5">
          <button
            type="button"
            onClick={() => setA11yGuideOpen((v) => !v)}
            aria-expanded={a11yGuideOpen}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="shield" size={22} sub className="shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              )}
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

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={openAndroidAccessibilitySettings}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-active-row)] hover:brightness-110 text-[11px] font-medium text-[var(--text-primary)] transition-all cursor-pointer"
            >
              1. Accessibility
            </button>
            <button
              type="button"
              onClick={openAndroidAppInfoSettings}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-[11px] font-medium text-[var(--text-primary)] transition-all cursor-pointer"
            >
              2. App Info (⋮)
            </button>
          </div>
        </div>
      )}

      {isMobile && !a11yEnabled && imeStatus.available && !imeStatus.selected && (
        <div className="rounded-[14px] surface-card px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Settings2 className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            <span className="text-[11.5px] text-[var(--text-muted)] truncate">
              {imeStatus.enabled
                ? 'Quick alternative: switch to AD Rusty Keyboard'
                : 'Quick alternative: enable AD Rusty Keyboard'}
            </span>
          </div>
          <button
            type="button"
            onClick={imeStatus.enabled ? showAndroidKeyboardPicker : openAndroidKeyboardSettings}
            className="shrink-0 text-[11.5px] font-semibold text-[var(--accent-core)] hover:underline cursor-pointer"
          >
            {imeStatus.enabled ? 'Switch' : 'Enable'}
          </button>
        </div>
      )}
    </div>
  );
};
