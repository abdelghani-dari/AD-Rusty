import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  Fingerprint,
  Gauge,
  Keyboard,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sun,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { MacroItem, PcUnlockStatus, TouchpadEventPayload } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { LoadingButtonLabel } from '../components/CustomIcons';
import {
  checkBiometricAvailable,
  getBiometricAppLockEnabled,
  promptNativeBiometric,
} from '../lib/nativePermissions';

interface TouchpadViewProps {
  session: RustySessionApi;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
  onOpenKeyboard?: () => void;
}

const BUILTIN_MACROS = [
  {
    id: 'builtin-shot',
    label: 'Screenshot',
    shortcut: 'Win + Shift + S',
    Icon: Camera,
  },
  {
    id: 'builtin-desktop',
    label: 'Desktop',
    shortcut: 'Win + D',
    Icon: Monitor,
  },
];

export const TouchpadView: React.FC<TouchpadViewProps> = ({
  session,
  sheetOpen = false,
  onCloseSheet,
  onOpenKeyboard,
}) => {
  const [cursor, setCursor] = useState({ x: 50, y: 50 });
  const [touchActive, setTouchActive] = useState(false);
  const [clickPulse, setClickPulse] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [sensitivity, setSensitivityState] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('ad_rusty_touchpad_speed_v1'));
      if (Number.isFinite(saved) && saved >= 0.6 && saved <= 4.0) return saved;
    } catch {
      // Ignore
    }
    return 2.05;
  });
  const setSensitivity = (val: number) => {
    setSensitivityState(val);
    try {
      localStorage.setItem('ad_rusty_touchpad_speed_v1', String(val));
    } catch {
      // Ignore
    }
  };
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const [sensitivitySheetOpen, setSensitivitySheetOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [shortcut, setShortcut] = useState('');

  // PC Unlock state + manual password sheet fallback
  const [unlockStatus, setUnlockStatus] = useState<PcUnlockStatus>({
    helperInstalled: false,
    passwordConfigured: false,
    supported: false,
  });
  const [unlockSheetOpen, setUnlockSheetOpen] = useState(false);
  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [savePasswordForFuture, setSavePasswordForFuture] = useState(true);
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Settings-sheet PC Unlock credential inputs
  const [settingsPcPass, setSettingsPcPass] = useState('');
  const [showSettingsPcPass, setShowSettingsPcPass] = useState(false);
  const [savingPcPass, setSavingPcPass] = useState(false);
  const [settingUpHelper, setSettingUpHelper] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const startTapRef = useRef<{ x: number; y: number; ts: number; count: number } | null>(null);
  const twoFingerPrevYRef = useRef<number | null>(null);
  const twoFingerMovedRef = useRef(false);
  const lastEmitRef = useRef(0);

  const audio = session.state?.audio;
  const masterVolume = audio?.masterVolume ?? 50;
  const masterMuted = Boolean(audio?.masterMuted);
  const micMuted = Boolean(audio?.micMuted);
  const brightness = audio?.brightness ?? 75;
  const apiBase = session.serverOrigin || '';

  // Exclude built-ins and legacy redundant macros ("Mute Mic" and "Toggle Record")
  const customMacros = (session.state?.macros ?? []).filter((m) => {
    const norm = m.shortcut.replace(/\s+/g, '').toLowerCase();
    const lbl = m.label.trim().toLowerCase();
    return (
      m.id !== 'mac-mute' &&
      m.id !== 'mac-rec' &&
      lbl !== 'mute mic' &&
      lbl !== 'toggle record' &&
      norm !== 'ctrl+shift+m' &&
      norm !== 'ctrl+alt+r' &&
      norm !== 'win+l' &&
      norm !== 'win+shift+s' &&
      norm !== 'win+d'
    );
  });

  const refreshUnlockStatus = useCallback(async () => {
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
      // Offline or browser preview without Windows host
    }
  }, [apiBase]);

  useEffect(() => {
    void refreshUnlockStatus();
  }, [refreshUnlockStatus]);

  useEffect(() => {
    if (sheetOpen || internalAddOpen || unlockSheetOpen) {
      void refreshUnlockStatus();
    }
  }, [sheetOpen, internalAddOpen, unlockSheetOpen, refreshUnlockStatus]);

  useEffect(() => {
    return session.subscribeTouchpad((ev) => {
      if (ev.kind === 'click') {
        setClickPulse(true);
        window.setTimeout(() => setClickPulse(false), 150);
      }
    });
  }, [session]);

  const emit = (payload: Omit<TouchpadEventPayload, 'timestamp'>) => {
    session.sendTouchpadEvent({ ...payload, timestamp: Date.now() });
    if (payload.kind === 'click') {
      setClickPulse(true);
      window.setTimeout(() => setClickPulse(false), 150);
    }
  };

  const executePcUnlock = useCallback(
    async (opts: { method: 'Biometric' | 'Manual'; password?: string; savePassword?: boolean }) => {
      setUnlockBusy(true);
      try {
        if (opts.password && opts.savePassword) {
          await fetch(`${apiBase}/api/unlock/password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: opts.password }),
          }).catch(() => {});
        }
        // Clear paired lock overlay state without double-firing native host trigger (REST endpoint runs it below)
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
          if (data.ok) {
            session.pushToast('PC Unlocked', data.message || 'Windows session unlocked', 'accent');
          } else {
            session.pushToast('Unlock notice', data.message || 'Check PC unlock helper setup', 'warning');
          }
        } else {
          session.pushToast('Unlock sent', 'Unlock signal sent to PC', 'accent');
        }
        setUnlockPasswordInput('');
        setUnlockSheetOpen(false);
        void refreshUnlockStatus();
      } catch {
        session.pushToast('Unlock sent', 'Unlock command dispatched', 'neutral');
      } finally {
        setUnlockBusy(false);
      }
    },
    [apiBase, refreshUnlockStatus, session]
  );

  const handleUnlockShortcutClick = async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    let latestStatus = unlockStatus;
    try {
      const res = await fetch(`${apiBase}/api/unlock/status`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as Partial<PcUnlockStatus>;
        latestStatus = {
          helperInstalled: Boolean(data.helperInstalled),
          passwordConfigured: Boolean(data.passwordConfigured),
          supported: Boolean(data.supported),
          lastMessage: data.lastMessage,
        };
        setUnlockStatus(latestStatus);
      }
    } catch {
      // Continue with last known status
    } finally {
      setUnlockBusy(false);
    }

    const bioEnabled = getBiometricAppLockEnabled();
    const bioAvailable = checkBiometricAvailable();

    // If PC has a saved encrypted password AND phone biometrics/screen lock are available -> verify first!
    if (latestStatus.passwordConfigured && (bioEnabled || bioAvailable)) {
      const bio = await promptNativeBiometric(
        'Unlock Windows PC',
        'Verify with your fingerprint or screen lock to unlock your PC'
      );
      if (bio.ok) {
        await executePcUnlock({ method: 'Biometric' });
        return;
      }
      if (!bio.unavailable) {
        session.pushToast('Verification cancelled', 'Enter PC password to unlock manually', 'neutral');
        setUnlockSheetOpen(true);
        return;
      }
    }

    // If PC password is saved and biometrics aren't present -> unlock directly
    if (latestStatus.passwordConfigured) {
      await executePcUnlock({ method: 'Manual' });
      return;
    }

    // Otherwise open clean bottom sheet to enter & save PC password/PIN directly
    setUnlockSheetOpen(true);
  };

  const handleSaveSettingsPcPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsPcPass.trim() || savingPcPass) return;
    setSavingPcPass(true);
    try {
      const res = await fetch(`${apiBase}/api/unlock/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: settingsPcPass }),
      });
      if (res.ok) {
        setSettingsPcPass('');
        session.pushToast('PC password saved', 'Encrypted securely with Windows DPAPI', 'accent');
        await refreshUnlockStatus();
      } else {
        session.pushToast('Save failed', 'Could not reach PC host', 'warning');
      }
    } catch {
      session.pushToast('Save failed', 'Connect to your PC first', 'warning');
    } finally {
      setSavingPcPass(false);
    }
  };

  const handleClearSettingsPcPassword = async () => {
    try {
      await fetch(`${apiBase}/api/unlock/password`, { method: 'DELETE' });
      session.pushToast('Saved PC password cleared', undefined, 'neutral');
      await refreshUnlockStatus();
    } catch {
      // Ignore
    }
  };

  const handleSetupUnlockHelper = async () => {
    if (settingUpHelper) return;
    setSettingUpHelper(true);
    try {
      const res = await fetch(`${apiBase}/api/unlock/setup-helper`, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; message?: string };
        session.pushToast(
          data.ok ? 'Unlock Helper Ready' : 'Approve Prompt on PC',
          data.message || 'Windows Lock Screen unlock configured',
          data.ok ? 'accent' : 'neutral'
        );
        await refreshUnlockStatus();
      }
    } catch {
      session.pushToast('Setup unavailable', 'Connect to Windows PC app first', 'warning');
    } finally {
      setSettingUpHelper(false);
    }
  };

  const handleAddMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !shortcut.trim()) return;
    session.addMacro(label.trim(), shortcut.trim(), 'System');
    setLabel('');
    setShortcut('');
    setInternalAddOpen(false);
    onCloseSheet?.();
  };

  const triggerMacro = (m: MacroItem) => {
    emit({ kind: 'macro', macroId: m.id, macroLabel: m.label, shortcut: m.shortcut });
    session.pushToast(m.label, undefined, 'neutral');
  };

  const isSheetOpen = sheetOpen || internalAddOpen;
  const closeAllSheets = () => {
    setInternalAddOpen(false);
    onCloseSheet?.();
  };

  const getAveragePointerY = () => {
    let sum = 0;
    let count = 0;
    for (const p of activePointersRef.current.values()) {
      sum += p.y;
      count += 1;
    }
    return count > 0 ? sum / count : 0;
  };

  return (
    <div className="max-w-lg mx-auto flex flex-col gap-3 pb-4 select-none">
      {/* 1. TOP: Shortcuts Grid — Lock, Unlock (replaces Mute Mic), Keyboard, Screenshot, Desktop + Custom */}
      <div className="rounded-[16px] surface-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Shortcuts</span>
          <button
            type="button"
            onClick={() => setInternalAddOpen(true)}
            aria-label="Touchpad & Unlock settings"
            className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {/* Lock PC */}
          <button
            type="button"
            onClick={() => {
              session.lockPc();
              session.pushToast('PC Locked', undefined, 'neutral');
            }}
            className="min-h-[44px] h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]/85 transition-all active:scale-95"
          >
            <Lock className="w-3.5 h-3.5 text-[var(--text-secondary)]/85 shrink-0" />
            <span className="truncate">Lock</span>
          </button>

          {/* Unlock PC (replaces old redundant Mute Mic shortcut) */}
          <button
            type="button"
            disabled={unlockBusy}
            onClick={() => void handleUnlockShortcutClick()}
            className="min-h-[44px] h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]/85 transition-all active:scale-95 disabled:opacity-70"
          >
            <LoadingButtonLabel loading={unlockBusy} spinnerSize={14}>
              {unlockStatus.passwordConfigured && checkBiometricAvailable() ? (
                <Fingerprint className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              ) : (
                <Unlock className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              )}
              <span className="truncate">Unlock</span>
            </LoadingButtonLabel>
          </button>

          {/* Live Keyboard Shortcut */}
          <button
            type="button"
            onClick={() => onOpenKeyboard?.()}
            className="min-h-[44px] h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]/85 transition-all active:scale-95"
          >
            <Keyboard className="w-3.5 h-3.5 text-[var(--text-secondary)]/85 shrink-0" />
            <span className="truncate">Keyboard</span>
          </button>

          {BUILTIN_MACROS.map(({ id, label: lbl, shortcut: sc, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                emit({ kind: 'macro', macroId: id, macroLabel: lbl, shortcut: sc });
                session.pushToast(lbl, undefined, 'neutral');
              }}
              className="min-h-[44px] h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]/85 transition-all active:scale-95"
            >
              <Icon className="w-3.5 h-3.5 text-[var(--text-secondary)]/85 shrink-0" />
              <span className="truncate">{lbl}</span>
            </button>
          ))}

          {customMacros.map((m) => (
            <div key={m.id} className="group relative">
              <button
                type="button"
                onClick={() => triggerMacro(m)}
                className="w-full min-h-[44px] h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[11px] font-medium text-[var(--text-primary)]/85 truncate transition-all active:scale-95"
              >
                <span className="truncate">{m.label}</span>
              </button>
              <button
                type="button"
                onClick={() => session.deleteMacro(m.id)}
                aria-label={`Delete ${m.label}`}
                className="absolute -top-1 -right-1 opacity-0 group-hover:opacity-100 focus:opacity-100 w-5 h-5 rounded-full bg-[#DC2626] text-white flex items-center justify-center transition-opacity"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 2. UPPER-MIDDLE: Media, Mute & Sensitivity Strip */}
      <div className="rounded-[16px] surface-card p-2 grid grid-cols-6 gap-1.5">
        <button
          type="button"
          aria-label="Previous track"
          onClick={() => emit({ kind: 'media', mediaAction: 'prev' })}
          className="min-h-[44px] h-11 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
        >
          <SkipBack className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </button>

        <button
          type="button"
          aria-label="Play or pause"
          onClick={() => {
            setIsPlaying((p) => !p);
            emit({ kind: 'media', mediaAction: 'play_pause' });
          }}
          className="min-h-[44px] h-11 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
        >
          {isPlaying ? (
            <Pause className="w-[18px] h-[18px]" strokeWidth={2} />
          ) : (
            <Play className="w-[18px] h-[18px]" strokeWidth={2} />
          )}
        </button>

        <button
          type="button"
          aria-label="Next track"
          onClick={() => emit({ kind: 'media', mediaAction: 'next' })}
          className="min-h-[44px] h-11 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
        >
          <SkipForward className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </button>

        <button
          type="button"
          aria-label={masterMuted ? 'Unmute PC speaker' : 'Mute PC speaker'}
          onClick={() => {
            session.updateMasterAudio({ muted: !masterMuted });
          }}
          className={`min-h-[44px] h-11 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center active:scale-95 transition-all ${
            masterMuted || masterVolume === 0 ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
          }`}
        >
          {masterMuted || masterVolume === 0 ? (
            <VolumeX className="w-[18px] h-[18px]" strokeWidth={2} />
          ) : (
            <Volume2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
          )}
        </button>

        <button
          type="button"
          aria-label={micMuted ? 'Unmute PC microphone' : 'Mute PC microphone'}
          onClick={() => session.togglePcMicMute(!micMuted)}
          className={`min-h-[44px] h-11 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center active:scale-95 transition-all ${
            micMuted ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
          }`}
        >
          {micMuted ? (
            <MicOff className="w-[18px] h-[18px]" strokeWidth={2} />
          ) : (
            <Mic className="w-[18px] h-[18px]" strokeWidth={1.9} />
          )}
        </button>

        <button
          type="button"
          aria-label="Touchpad sensitivity"
          title={`Pointer sensitivity (${sensitivity.toFixed(1)}×)`}
          onClick={() => setSensitivitySheetOpen(true)}
          className={`min-h-[44px] h-11 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center active:scale-95 transition-all ${
            sensitivitySheetOpen ? 'bg-[var(--bg-subtle)] text-[#EA580C]' : 'text-[var(--text-primary)]'
          }`}
        >
          <Gauge className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </button>
      </div>

      {/* 3. MIDDLE: Crisp Left / Right Mouse Buttons directly above the thumb-zone boxes */}
      <div className="grid grid-cols-2 gap-2.5">
        <RustButton
          variant="secondary"
          size="lg"
          fullWidth
          onClick={() => emit({ kind: 'click', button: 'left' })}
        >
          Left
        </RustButton>
        <RustButton
          variant="secondary"
          size="lg"
          fullWidth
          onClick={() => emit({ kind: 'click', button: 'right' })}
        >
          Right
        </RustButton>
      </div>

      {/* 4. BOTTOM THUMB ZONE: Left = Stacked Brightness (top) + Volume (bottom) | Right = Touchpad Canvas */}
      <div className="flex gap-2.5 items-stretch">
        {/* Left Side OS Control Pills: PC Brightness (top) + PC Volume (bottom) */}
        <div className="flex flex-col gap-2.5 shrink-0">
          <VerticalControlPill
            value={brightness}
            tone={brightness > 0 ? 'accent' : 'neutral'}
            onChange={(val) => session.setPcBrightness(val)}
            icon={<Sun className="w-[18px] h-[18px]" strokeWidth={2} />}
            label="PC Brightness"
            heightClass="flex-1 min-h-[156px]"
          />
          <VerticalControlPill
            value={masterMuted ? 0 : masterVolume}
            muted={masterMuted}
            tone={!masterMuted && masterVolume > 0 ? 'accent' : 'neutral'}
            onChange={(val) => session.updateMasterAudio({ volume: val, muted: val <= 0 })}
            onIconClick={() => session.updateMasterAudio({ muted: !masterMuted })}
            icon={
              masterMuted || masterVolume === 0 ? (
                <VolumeX className="w-[18px] h-[18px]" strokeWidth={2} />
              ) : (
                <Volume2 className="w-[18px] h-[18px]" strokeWidth={2} />
              )
            }
            label="PC Volume"
            heightClass="flex-1 min-h-[156px]"
          />
        </div>

        {/* Right Side Trackpad Canvas (Natural Right-Thumb Zone) */}
        <div
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(
              4,
              Math.min(96, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100)
            );
            const relY = Math.max(
              6,
              Math.min(94, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100)
            );
            setCursor({ x: relX, y: relY });
            setTouchActive(true);

            activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const count = activePointersRef.current.size;

            if (count === 1) {
              originRef.current = { x: e.clientX, y: e.clientY };
              startTapRef.current = { x: e.clientX, y: e.clientY, ts: performance.now(), count: 1 };
              twoFingerPrevYRef.current = null;
              twoFingerMovedRef.current = false;
            } else if (count >= 2) {
              originRef.current = null;
              twoFingerPrevYRef.current = getAveragePointerY();
              twoFingerMovedRef.current = false;
              if (startTapRef.current) startTapRef.current.count = 2;
            }
          }}
          onPointerMove={(e) => {
            if (!activePointersRef.current.has(e.pointerId)) return;
            activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(
              4,
              Math.min(96, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100)
            );
            const relY = Math.max(
              6,
              Math.min(94, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100)
            );
            setCursor({ x: relX, y: relY });

            const now = performance.now();
            if (activePointersRef.current.size >= 2) {
              const avgY = getAveragePointerY();
              if (twoFingerPrevYRef.current !== null) {
                const dy = avgY - twoFingerPrevYRef.current;
                if (Math.abs(dy) >= 4) {
                  twoFingerPrevYRef.current = avgY;
                  twoFingerMovedRef.current = true;
                  emit({ kind: 'scroll', scrollY: Math.round(dy * 2.2) });
                }
              } else {
                twoFingerPrevYRef.current = avgY;
              }
              return;
            }

            if (!originRef.current) return;
            if (now - lastEmitRef.current < 10) return;
            const rawDx = e.clientX - originRef.current.x;
            const rawDy = e.clientY - originRef.current.y;
            originRef.current = { x: e.clientX, y: e.clientY };
            const speed = Math.hypot(rawDx, rawDy);
            if (speed < 0.25) return;

            const curve = speed < 2.5 ? 0.85 : speed < 10 ? 1.25 : 1.55;
            const dx = rawDx * sensitivity * curve;
            const dy = rawDy * sensitivity * curve;
            lastEmitRef.current = now;
            emit({ kind: 'move', dx: Number(dx.toFixed(1)), dy: Number(dy.toFixed(1)) });
          }}
          onPointerUp={(e) => {
            activePointersRef.current.delete(e.pointerId);
            const remaining = activePointersRef.current.size;

            if (remaining === 0 && startTapRef.current) {
              setTouchActive(false);
              const dt = performance.now() - startTapRef.current.ts;
              if (startTapRef.current.count >= 2) {
                if (!twoFingerMovedRef.current && dt < 260) {
                  emit({ kind: 'click', button: 'right' });
                }
              } else {
                const dist = Math.hypot(
                  e.clientX - startTapRef.current.x,
                  e.clientY - startTapRef.current.y
                );
                if (dist < 8 && dt < 220) {
                  emit({ kind: 'click', button: 'left' });
                }
              }
              originRef.current = null;
              startTapRef.current = null;
              twoFingerPrevYRef.current = null;
              twoFingerMovedRef.current = false;
            } else if (remaining === 1) {
              const last = Array.from(activePointersRef.current.values())[0];
              originRef.current = last ? { x: last.x, y: last.y } : null;
              twoFingerPrevYRef.current = null;
            }
          }}
          onPointerCancel={(e) => {
            activePointersRef.current.delete(e.pointerId);
            if (activePointersRef.current.size === 0) {
              setTouchActive(false);
              originRef.current = null;
              startTapRef.current = null;
              twoFingerPrevYRef.current = null;
              twoFingerMovedRef.current = false;
            }
          }}
          onDoubleClick={() => emit({ kind: 'click', button: 'double' })}
          onWheel={(e) => emit({ kind: 'scroll', scrollY: Math.sign(e.deltaY) * 48 })}
          className="relative flex-1 min-h-[330px] rounded-[20px] surface-card overflow-hidden touch-none select-none cursor-crosshair"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 subtle-canvas-texture opacity-70"
          />

          <span className="pointer-events-none absolute bottom-3 left-3.5 text-[10px] font-medium text-[var(--text-muted)] opacity-55">
            2-finger scroll · tap click
          </span>

          <div
            style={{
              left: `${cursor.x}%`,
              top: `${cursor.y}%`,
              transform: `translate(-50%, -50%) scale(${clickPulse ? 1.4 : touchActive ? 1.12 : 0.9})`,
              opacity: touchActive || clickPulse ? 1 : 0.35,
            }}
            className="pointer-events-none absolute w-5 h-5 rounded-full border border-[var(--text-primary)]/75 bg-[var(--text-primary)]/12 flex items-center justify-center transition-[transform,opacity] duration-100"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-primary)]" />
          </div>
        </div>
      </div>

      {/* Touchpad Sensitivity Bottom Sheet — Tall Horizontal Active-Orange Slider (zero sheet-swipe conflict) */}
      <ActionSheet
        open={sensitivitySheetOpen}
        onClose={() => setSensitivitySheetOpen(false)}
        title="Touchpad Sensitivity"
      >
        <div className="flex flex-col items-center gap-5 pt-1 pb-2">
          <div className="text-center space-y-0.5">
            <p className="font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
              {sensitivity.toFixed(1)}×
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Slide to adjust cursor speed on your PC
            </p>
          </div>

          {(() => {
            const pct = Math.max(0, Math.min(100, ((sensitivity - 0.6) / 3.4) * 100));
            return (
              <div className="w-full px-1 py-2">
                <input
                  type="range"
                  min={0.6}
                  max={4.0}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  aria-label="Touchpad Sensitivity"
                  style={{
                    background: `linear-gradient(90deg, #C2410C 0%, #EA580C ${Math.max(12, pct * 0.7)}%, #FB923C ${pct}%, rgba(148,163,184,0.2) ${pct}%)`,
                  }}
                  className="w-full rusty-audio-slider"
                />
                <div className="flex justify-between text-[10.5px] font-mono text-[var(--text-muted)] mt-2 px-0.5">
                  <span>0.6×</span>
                  <span>4.0×</span>
                </div>
              </div>
            );
          })()}

          <div className="w-full grid grid-cols-3 gap-2">
            {[
              { label: 'Slow', val: 1.1 },
              { label: 'Normal', val: 2.05 },
              { label: 'Fast', val: 3.2 },
            ].map((preset) => {
              const active = Math.abs(sensitivity - preset.val) < 0.25;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setSensitivity(preset.val)}
                  className={`h-10 rounded-xl text-xs transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  {preset.label} · {preset.val.toFixed(1)}×
                </button>
              );
            })}
          </div>
        </div>
      </ActionSheet>

      {/* PC Unlock Setup & New Macro Sheet */}
      <ActionSheet open={isSheetOpen} onClose={closeAllSheets}>
        <div className="space-y-5">
          {/* Windows PC Unlock Setup & Encrypted Password Vault */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">Windows PC Unlock</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {unlockStatus.passwordConfigured
                    ? 'Password encrypted on PC'
                    : 'Save PC password/PIN for 1-tap fingerprint unlock'}
                </p>
              </div>
              {unlockStatus.helperInstalled ? (
                <span className="text-[11px] font-medium text-emerald-500 flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Helper Ready
                </span>
              ) : (
                <RustButton
                  variant="secondary"
                  size="sm"
                  disabled={settingUpHelper}
                  onClick={() => void handleSetupUnlockHelper()}
                >
                  {settingUpHelper ? 'Setting up…' : 'Enable Helper'}
                </RustButton>
              )}
            </div>

            <form onSubmit={handleSaveSettingsPcPassword} className="space-y-2">
              <div className="relative flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showSettingsPcPass ? 'text' : 'password'}
                    value={settingsPcPass}
                    onChange={(e) => setSettingsPcPass(e.target.value)}
                    placeholder={
                      unlockStatus.passwordConfigured
                        ? 'Enter new PC password or PIN'
                        : 'Windows login password or PIN'
                    }
                    autoComplete="off"
                    className="w-full h-10 pl-3 pr-9 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSettingsPcPass((v) => !v)}
                    aria-label={showSettingsPcPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {showSettingsPcPass ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <RustButton
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={!settingsPcPass.trim() || savingPcPass}
                >
                  {savingPcPass ? 'Saving' : 'Save'}
                </RustButton>
              </div>
              {unlockStatus.passwordConfigured && (
                <button
                  type="button"
                  onClick={() => void handleClearSettingsPcPassword()}
                  className="text-[11px] text-red-400 hover:text-red-300 transition-colors"
                >
                  Clear saved PC password
                </button>
              )}
            </form>
          </div>

          <form
            onSubmit={handleAddMacro}
            className="pt-4 border-t border-[var(--border-hairline)] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[var(--text-primary)]">Add Shortcut</p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Shortcut name"
                className="h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
              />
              <input
                type="text"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="Win + Shift + S"
                className="h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
              />
            </div>
            <RustButton type="submit" variant="primary" size="md" fullWidth>
              Save Shortcut
            </RustButton>
          </form>
        </div>
      </ActionSheet>

      {/* Minimalist PC Password Unlock Sheet */}
      <ActionSheet open={unlockSheetOpen} onClose={() => setUnlockSheetOpen(false)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!unlockPasswordInput.trim() || unlockBusy) return;
            void executePcUnlock({
              method: 'Manual',
              password: unlockPasswordInput,
              savePassword: savePasswordForFuture,
            });
          }}
          className="space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
              <Unlock className="w-4.5 h-4.5 text-[var(--text-primary)]" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-[var(--text-primary)] tracking-tight">
                Unlock Windows PC
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Types directly into your Windows PIN or password box
              </p>
            </div>
          </div>

          <div className="relative">
            <input
              type={showUnlockPassword ? 'text' : 'password'}
              value={unlockPasswordInput}
              onChange={(e) => setUnlockPasswordInput(e.target.value)}
              placeholder="Windows PIN or password"
              autoFocus
              autoComplete="off"
              className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:bg-[var(--bg-active-row)] focus:border-[var(--text-primary)]/25 transition-colors"
            />
            <button
              type="button"
              onClick={() => setShowUnlockPassword((v) => !v)}
              aria-label={showUnlockPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showUnlockPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSavePasswordForFuture((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-left"
          >
            <span className="text-xs text-[var(--text-secondary)]">
              Remember for fingerprint unlock
            </span>
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                savePasswordForFuture
                  ? 'bg-[var(--text-primary)] text-[var(--bg-primary)]'
                  : 'border border-[var(--border-hairline)]'
              }`}
            >
              {savePasswordForFuture && <Check className="w-3 h-3" strokeWidth={2.6} />}
            </span>
          </button>

          {!unlockStatus.helperInstalled && (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)]">
              <span className="text-[11px] text-[var(--text-muted)]">
                Enable 1-time helper for locked screen typing
              </span>
              <button
                type="button"
                disabled={settingUpHelper}
                onClick={() => void handleSetupUnlockHelper()}
                className="text-[11px] font-medium text-[var(--text-primary)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LoadingButtonLabel loading={settingUpHelper} spinnerSize={12}>
                  Enable
                </LoadingButtonLabel>
              </button>
            </div>
          )}

          <RustButton
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            disabled={!unlockPasswordInput.trim() || unlockBusy}
          >
            <LoadingButtonLabel loading={unlockBusy} spinnerSize={16}>
              <Unlock className="w-4 h-4" />
              <span>Unlock PC</span>
            </LoadingButtonLabel>
          </RustButton>
        </form>
      </ActionSheet>
    </div>
  );
};
