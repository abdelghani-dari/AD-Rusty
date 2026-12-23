import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { MacroItem, TouchpadEventPayload } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';
import { VerticalControlPill } from '../components/VerticalControlPill';

interface TouchpadViewProps {
  session: RustySessionApi;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
}

const BUILTIN_SHORTCUTS = [
  { id: 'builtin-lock', label: 'Lock', shortcut: 'Win + L', Icon: Lock, action: 'lock' as const },
  {
    id: 'builtin-shot',
    label: 'Screenshot',
    shortcut: 'Win + Shift + S',
    Icon: Camera,
    action: 'macro' as const,
  },
  {
    id: 'builtin-desktop',
    label: 'Desktop',
    shortcut: 'Win + D',
    Icon: Monitor,
    action: 'macro' as const,
  },
];

export const TouchpadView: React.FC<TouchpadViewProps> = ({
  session,
  sheetOpen = false,
  onCloseSheet,
}) => {
  const [cursor, setCursor] = useState({ x: 50, y: 50 });
  const [touchActive, setTouchActive] = useState(false);
  const [clickPulse, setClickPulse] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [sensitivity, setSensitivityState] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('ad_rusty_touchpad_speed_v1'));
      if (Number.isFinite(saved) && saved >= 0.5 && saved <= 3.5) return saved;
    } catch {
      // Ignore
    }
    return 1.65;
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
  const [label, setLabel] = useState('');
  const [shortcut, setShortcut] = useState('');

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

  const customMacros = (session.state?.macros ?? []).filter((m) => {
    const norm = m.shortcut.replace(/\s+/g, '').toLowerCase();
    return norm !== 'win+l' && norm !== 'win+shift+s' && norm !== 'win+d';
  });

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
      {/* Trackpad Canvas + Stacked Apple Control Center–style Brightness & Volume Pills */}
      <div className="flex gap-2.5 items-stretch">
        <div
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(4, Math.min(96, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
            const relY = Math.max(6, Math.min(94, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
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

            // Keep touch indicator glued directly under the user's finger
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(4, Math.min(96, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
            const relY = Math.max(6, Math.min(94, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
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

            // Responsive laptop-trackpad precision curve: steady on micro-moves, snappy on glides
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
          {/* Subtle micro-dot surface texture */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 subtle-canvas-texture opacity-70"
          />

          {/* Subtle two-finger scroll hint in bottom-left */}
          <span className="pointer-events-none absolute bottom-3 left-3.5 text-[10px] font-medium text-[var(--text-muted)] opacity-55">
            2-finger scroll · tap click
          </span>

          {/* Finger-following precision touch reticle */}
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

        {/* Right Side OS Control Pills: PC Brightness (top) + PC Volume (bottom) */}
        <div className="flex flex-col gap-2.5 shrink-0">
          <VerticalControlPill
            value={brightness}
            onChange={(val) => session.setPcBrightness(val)}
            icon={<Sun className="w-[18px] h-[18px]" strokeWidth={2} />}
            label="PC Brightness"
            heightClass="flex-1 min-h-[156px]"
          />
          <VerticalControlPill
            value={masterVolume}
            muted={masterMuted}
            onChange={(val) => session.updateMasterAudio({ volume: val, muted: false })}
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
      </div>

      {/* Crisp Left / Right Mouse Buttons */}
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

      {/* Media & Mute Strip — Prev · Play/Pause · Next · Mute Speaker · Mute Mic (ONLY toggled icons turn orange) */}
      <div className="rounded-[16px] surface-card p-2 grid grid-cols-5 gap-1.5">
        <button
          type="button"
          aria-label="Previous track"
          onClick={() => emit({ kind: 'media', mediaAction: 'prev' })}
          className="h-11 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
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
          className="h-11 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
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
          className="h-11 rounded-xl hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
        >
          <SkipForward className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </button>

        <button
          type="button"
          aria-label={masterMuted ? 'Unmute PC speaker' : 'Mute PC speaker'}
          onClick={() => {
            session.updateMasterAudio({ muted: !masterMuted });
            emit({ kind: 'media', mediaAction: 'mute' });
          }}
          className={`h-11 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center active:scale-95 transition-all ${
            masterMuted ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
          }`}
        >
          {masterMuted ? (
            <VolumeX className="w-[18px] h-[18px]" strokeWidth={2} />
          ) : (
            <Volume2 className="w-[18px] h-[18px]" strokeWidth={1.9} />
          )}
        </button>

        <button
          type="button"
          aria-label={micMuted ? 'Unmute PC microphone' : 'Mute PC microphone'}
          onClick={() => session.togglePcMicMute()}
          className={`h-11 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center active:scale-95 transition-all ${
            micMuted ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
          }`}
        >
          {micMuted ? (
            <MicOff className="w-[18px] h-[18px]" strokeWidth={2} />
          ) : (
            <Mic className="w-[18px] h-[18px]" strokeWidth={1.9} />
          )}
        </button>
      </div>

      {/* Shortcuts Grid: Built-in Lock, Screenshot, Desktop + Custom Macros */}
      <div className="rounded-[16px] surface-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Shortcuts</span>
          <button
            type="button"
            onClick={() => setInternalAddOpen(true)}
            aria-label="Add shortcut"
            className="w-8 h-8 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {BUILTIN_SHORTCUTS.map(({ id, label: lbl, shortcut: sc, Icon, action }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (action === 'lock') {
                  session.lockPc();
                } else {
                  emit({ kind: 'macro', macroId: id, macroLabel: lbl, shortcut: sc });
                  session.pushToast(lbl, undefined, 'neutral');
                }
              }}
              className="h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center gap-1.5 text-[10.5px] font-medium text-[var(--text-primary)]/75 transition-all active:scale-95"
            >
              <Icon className="w-3.5 h-3.5 text-[var(--text-secondary)]/80 shrink-0" />
              <span className="truncate">{lbl}</span>
            </button>
          ))}

          {customMacros.map((m) => (
            <div key={m.id} className="group relative">
              <button
                type="button"
                onClick={() => triggerMacro(m)}
                className="w-full h-11 px-2 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[10.5px] font-medium text-[var(--text-primary)]/75 truncate transition-all active:scale-95"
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

      {/* Clean Headerless Touchpad Settings & New Macro Bottom Sheet */}
      <ActionSheet open={isSheetOpen} onClose={closeAllSheets}>
        <div className="space-y-5">
          <div>
            <div className="flex justify-between text-xs text-[var(--text-secondary)] mb-2">
              <span>Pointer Speed</span>
              <span className="tabular-nums font-semibold">{sensitivity.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.5"
              step="0.05"
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="w-full rusty-slider"
            />
          </div>

          <form
            onSubmit={handleAddMacro}
            className="pt-4 border-t border-[var(--border-hairline)] space-y-2.5"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Shortcut name"
                className="h-10 px-3 rounded-xl bg-[var(--bg-input)] text-xs focus:outline-none focus:ring-1 focus:ring-white/20"
              />
              <input
                type="text"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="Win + Shift + S"
                className="h-10 px-3 rounded-xl bg-[var(--bg-input)] text-xs font-mono focus:outline-none focus:ring-1 focus:ring-white/20"
              />
            </div>
            <RustButton type="submit" variant="primary" size="md" fullWidth>
              Save Shortcut
            </RustButton>
          </form>
        </div>
      </ActionSheet>
    </div>
  );
};
