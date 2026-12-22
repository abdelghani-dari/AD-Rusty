import React, { useEffect, useRef, useState } from 'react';
import {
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
  const [sensitivity, setSensitivity] = useState(1.45);
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [shortcut, setShortcut] = useState('');

  const originRef = useRef<{ x: number; y: number } | null>(null);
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
    session.pushToast(m.label, m.shortcut, 'neutral');
  };

  const isSheetOpen = sheetOpen || internalAddOpen;
  const closeAllSheets = () => {
    setInternalAddOpen(false);
    onCloseSheet?.();
  };

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Main 120Hz Matte Trackpad */}
      <div className="lg:col-span-7 flex flex-col gap-3">
        <div
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            originRef.current = { x: e.clientX, y: e.clientY };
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
          onPointerUp={() => {
            originRef.current = null;
          }}
          onPointerCancel={() => {
            originRef.current = null;
          }}
          onDoubleClick={() => emit({ kind: 'click', button: 'double' })}
          onWheel={(e) => emit({ kind: 'scroll', scrollY: Math.sign(e.deltaY) * 40 })}
          className="relative flex-1 min-h-[280px] sm:min-h-[380px] rounded-2xl surface-card border border-white/[0.06] overflow-hidden touch-none select-none cursor-crosshair"
        >
          <div
            style={{
              left: `${cursor.x}%`,
              top: `${cursor.y}%`,
              transform: `translate(-50%, -50%) scale(${clickPulse ? 1.55 : 1})`,
            }}
            className="pointer-events-none absolute w-3.5 h-3.5 rounded-full bg-[#EA580C] shadow-[0_0_18px_rgba(234,88,12,0.8)] transition-transform duration-100"
          />

          <span className="pointer-events-none absolute bottom-3.5 right-4 text-[11px] font-mono tabular-nums text-zinc-600">
            {Math.round(cursor.x)} · {Math.round(cursor.y)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <RustButton
            variant="secondary"
            size="lg"
            fullWidth
            onClick={() => emit({ kind: 'click', button: 'left' })}
          >
            Left Click
          </RustButton>
          <RustButton
            variant="secondary"
            size="lg"
            fullWidth
            onClick={() => emit({ kind: 'click', button: 'right' })}
          >
            Right Click
          </RustButton>
        </div>
      </div>

      {/* Media & Macros */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="rounded-2xl surface-card p-3 grid grid-cols-5 gap-2">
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

        <div className="flex-1 rounded-2xl surface-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Macros</span>
            <button
              type="button"
              onClick={() => setInternalAddOpen(true)}
              aria-label="Add macro"
              className="w-8 h-8 rounded-lg hover:bg-white/[0.06] flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {macros.map((m) => (
              <div key={m.id} className="group relative">
                <RustButton
                  variant="secondary"
                  size="lg"
                  fullWidth
                  onClick={() => triggerMacro(m)}
                  className="h-14 flex-col gap-0.5 px-3"
                >
                  <span className="text-xs font-semibold text-zinc-100 truncate max-w-full">
                    {m.label}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500 truncate max-w-full">
                    {m.shortcut}
                  </span>
                </RustButton>
                <button
                  type="button"
                  onClick={() => session.deleteMacro(m.id)}
                  aria-label={`Delete ${m.label}`}
                  className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-md bg-black/60 flex items-center justify-center text-zinc-400 hover:text-red-400 transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Smooth Bottom Sheet for Sensitivity & New Macro */}
      <ActionSheet open={isSheetOpen} onClose={closeAllSheets} title="Touchpad Settings">
        <div className="space-y-5">
          <div>
            <div className="flex justify-between text-xs text-zinc-400 mb-2">
              <span>Cursor Speed</span>
              <span className="font-mono tabular-nums text-zinc-200">{sensitivity.toFixed(1)}×</span>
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

          <form onSubmit={handleAddMacro} className="pt-4 border-t border-white/[0.06] space-y-2.5">
            <p className="text-xs font-medium text-zinc-300">Add Macro Shortcut</p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Label"
                className="h-10 px-3 rounded-xl bg-[#0B0B0E] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
              />
              <input
                type="text"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="Win + Shift + S"
                className="h-10 px-3 rounded-xl bg-[#0B0B0E] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
              />
            </div>
            <RustButton type="submit" variant="primary" size="md" fullWidth>
              Add Macro
            </RustButton>
          </form>
        </div>
      </ActionSheet>
    </div>
  );
};
