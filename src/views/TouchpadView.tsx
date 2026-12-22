import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { MacroItem, TouchpadEventPayload } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { ActionSheet } from '../components/ActionSheet';

interface TouchpadViewProps {
  session: RustySessionApi;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
}

export const TouchpadView: React.FC<TouchpadViewProps> = ({
  session,
  sheetOpen = false,
  onCloseSheet,
}) => {
  const [cursor, setCursor] = useState({ x: 50, y: 50 });
  const [clickPulse, setClickPulse] = useState(false);
  const [sensitivity, setSensitivity] = useState(1.65);
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [shortcut, setShortcut] = useState('');

  const originRef = useRef<{ x: number; y: number } | null>(null);
  const startTapRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const scrollDragYRef = useRef<number | null>(null);
  const lastEmitRef = useRef(0);
  const macros = session.state?.macros ?? [];

  useEffect(() => {
    return session.subscribeTouchpad((ev) => {
      if (ev.kind === 'move') {
        setCursor((prev) => ({
          x: Math.max(4, Math.min(96, prev.x + (ev.dx || 0) * 0.35)),
          y: Math.max(6, Math.min(94, prev.y + (ev.dy || 0) * 0.45)),
        }));
      } else if (ev.kind === 'click') {
        setClickPulse(true);
        window.setTimeout(() => setClickPulse(false), 160);
      }
    });
  }, [session]);

  const emit = (payload: Omit<TouchpadEventPayload, 'timestamp'>) => {
    session.sendTouchpadEvent({ ...payload, timestamp: Date.now() });
    if (payload.kind === 'move') {
      setCursor((prev) => ({
        x: Math.max(4, Math.min(96, prev.x + (payload.dx || 0) * 0.35)),
        y: Math.max(6, Math.min(94, prev.y + (payload.dy || 0) * 0.45)),
      }));
    } else if (payload.kind === 'click') {
      setClickPulse(true);
      window.setTimeout(() => setClickPulse(false), 160);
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

  return (
    <div className="max-w-lg mx-auto flex flex-col gap-3 pb-4">
      {/* Large Tactile Trackpad + Drag-to-Scroll Side Strip */}
      <div className="flex gap-2.5 items-stretch">
        <div
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            originRef.current = { x: e.clientX, y: e.clientY };
            startTapRef.current = { x: e.clientX, y: e.clientY, ts: performance.now() };
          }}
          onPointerMove={(e) => {
            if (!originRef.current) return;
            const now = performance.now();
            if (now - lastEmitRef.current < 8) return;
            const dx = (e.clientX - originRef.current.x) * sensitivity;
            const dy = (e.clientY - originRef.current.y) * sensitivity;
            originRef.current = { x: e.clientX, y: e.clientY };
            if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
            lastEmitRef.current = now;
            emit({ kind: 'move', dx: Number(dx.toFixed(1)), dy: Number(dy.toFixed(1)) });
          }}
          onPointerUp={(e) => {
            if (startTapRef.current) {
              const dist = Math.hypot(
                e.clientX - startTapRef.current.x,
                e.clientY - startTapRef.current.y
              );
              const dt = performance.now() - startTapRef.current.ts;
              if (dist < 8 && dt < 220) {
                emit({ kind: 'click', button: 'left' });
              }
            }
            originRef.current = null;
            startTapRef.current = null;
          }}
          onPointerCancel={() => {
            originRef.current = null;
            startTapRef.current = null;
          }}
          onDoubleClick={() => emit({ kind: 'click', button: 'double' })}
          onWheel={(e) => emit({ kind: 'scroll', scrollY: Math.sign(e.deltaY) * 40 })}
          className="relative flex-1 min-h-[340px] rounded-[20px] surface-card overflow-hidden touch-none select-none cursor-crosshair"
        >
          {/* Subtle dot grid texture */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)',
              backgroundSize: '22px 22px',
            }}
          />

          {/* Subtle mode indicator in top-right */}
          <div className="pointer-events-none absolute top-3 right-3.5 flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                session.bridgeConnected ? 'bg-emerald-400' : 'bg-[#EA580C]'
              }`}
            />
            {session.bridgeConnected ? 'Windows OS' : 'PC Pointer'}
          </div>

          <div
            style={{
              left: `${cursor.x}%`,
              top: `${cursor.y}%`,
              transform: `translate(-50%, -50%) scale(${clickPulse ? 1.65 : 1})`,
            }}
            className="pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-[#EA580C] shadow-[0_0_20px_rgba(234,88,12,0.85)] transition-transform duration-100"
          />
        </div>

        {/* Dedicated Continuous Drag-to-Scroll Strip */}
        <div
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            scrollDragYRef.current = e.clientY;
          }}
          onPointerMove={(e) => {
            if (scrollDragYRef.current === null) return;
            const dy = e.clientY - scrollDragYRef.current;
            if (Math.abs(dy) >= 6) {
              scrollDragYRef.current = e.clientY;
              emit({ kind: 'scroll', scrollY: Math.round(dy * 2.2) });
            }
          }}
          onPointerUp={() => {
            scrollDragYRef.current = null;
          }}
          onPointerCancel={() => {
            scrollDragYRef.current = null;
          }}
          className="w-11 rounded-[16px] surface-card flex flex-col items-center justify-between py-2 shrink-0 touch-none select-none"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              emit({ kind: 'scroll', scrollY: -60 });
            }}
            aria-label="Scroll up"
            className="w-9 h-12 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)] active:scale-95"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <span className="w-1 h-16 rounded-full bg-[var(--bg-subtle)]" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              emit({ kind: 'scroll', scrollY: 60 });
            }}
            aria-label="Scroll down"
            className="w-9 h-12 rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)] active:scale-95"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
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

      {/* Compact Media Control Strip */}
      <div className="rounded-[16px] surface-card p-2 grid grid-cols-5 gap-1.5">
        <RustButton
          variant="ghost"
          size="md"
          aria-label="Previous"
          onClick={() => emit({ kind: 'media', mediaAction: 'prev' })}
          className="px-0"
        >
          <SkipBack className="w-4 h-4" />
        </RustButton>
        <RustButton
          variant="primary"
          size="md"
          aria-label="Play or pause"
          onClick={() => emit({ kind: 'media', mediaAction: 'play_pause' })}
          className="px-0"
        >
          <Play className="w-4 h-4" />
        </RustButton>
        <RustButton
          variant="ghost"
          size="md"
          aria-label="Next"
          onClick={() => emit({ kind: 'media', mediaAction: 'next' })}
          className="px-0"
        >
          <SkipForward className="w-4 h-4" />
        </RustButton>
        <RustButton
          variant="ghost"
          size="md"
          aria-label="Mute"
          onClick={() => emit({ kind: 'media', mediaAction: 'mute' })}
          className="px-0"
        >
          <VolumeX className="w-4 h-4" />
        </RustButton>
        <RustButton
          variant="ghost"
          size="md"
          aria-label="Volume up"
          onClick={() => emit({ kind: 'media', mediaAction: 'vol_up' })}
          className="px-0"
        >
          <Volume2 className="w-4 h-4" />
        </RustButton>
      </div>

      {/* Minimal Macro Shortcuts Grid */}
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
          {macros.map((m) => (
            <div key={m.id} className="group relative">
              <button
                type="button"
                onClick={() => triggerMacro(m)}
                className="w-full h-12 px-2.5 rounded-[12px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-xs font-medium truncate transition-all active:scale-95"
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
              min="0.6"
              max="2.8"
              step="0.1"
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="w-full rusty-slider"
            />
          </div>

          <form onSubmit={handleAddMacro} className="pt-4 border-t border-[var(--border-hairline)] space-y-2.5">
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
