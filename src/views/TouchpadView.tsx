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

interface TouchpadViewProps {
  session: RustySessionApi;
  isMobile?: boolean;
}

export const TouchpadView: React.FC<TouchpadViewProps> = ({ session, isMobile = false }) => {
  const [cursor, setCursor] = useState({ x: 50, y: 50 });
  const [sensitivity, setSensitivity] = useState(1.4);
  const [lastAction, setLastAction] = useState('Trackpad ready');
  const [clickPulse, setClickPulse] = useState(false);

  // Macro creation form
  const [showAddMacro, setShowAddMacro] = useState(false);
  const [macroLabel, setMacroLabel] = useState('');
  const [macroShortcut, setMacroShortcut] = useState('');

  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const lastEmitRef = useRef(0);
  const macros = session.state?.macros ?? [];

  // Subscribe to live incoming touchpad events from paired device
  useEffect(() => {
    return session.subscribeTouchpad((ev) => {
      if (ev.kind === 'move') {
        setCursor((prev) => ({
          x: Math.max(4, Math.min(96, prev.x + (ev.dx || 0) * 0.35)),
          y: Math.max(6, Math.min(94, prev.y + (ev.dy || 0) * 0.45)),
        }));
      } else if (ev.kind === 'click') {
        setClickPulse(true);
        setLastAction(`${ev.button === 'right' ? 'Right' : ev.button === 'double' ? 'Double' : 'Left'} click`);
        window.setTimeout(() => setClickPulse(false), 180);
      } else if (ev.kind === 'scroll') {
        setLastAction(`Scroll ${(ev.scrollY || 0) > 0 ? 'down' : 'up'}`);
      } else if (ev.kind === 'media') {
        setLastAction(`Media · ${ev.mediaAction?.replace('_', ' ')}`);
      } else if (ev.kind === 'macro') {
        setLastAction(`Macro · ${ev.macroLabel || ev.shortcut}`);
      }
    });
  }, [session]);

  const emitTouch = (payload: Omit<TouchpadEventPayload, 'timestamp'>) => {
    const full: TouchpadEventPayload = { ...payload, timestamp: Date.now() };
    session.sendTouchpadEvent(full);
    if (payload.kind === 'move') {
      setCursor((prev) => ({
        x: Math.max(4, Math.min(96, prev.x + (payload.dx || 0) * 0.35)),
        y: Math.max(6, Math.min(94, prev.y + (payload.dy || 0) * 0.45)),
      }));
    } else if (payload.kind === 'click') {
      setClickPulse(true);
      setLastAction(`${payload.button === 'right' ? 'Right' : 'Left'} click`);
      window.setTimeout(() => setClickPulse(false), 180);
    } else if (payload.kind === 'media') {
      setLastAction(`Media · ${payload.mediaAction?.replace('_', ' ')}`);
    } else if (payload.kind === 'macro') {
      setLastAction(`Macro · ${payload.macroLabel}`);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerOriginRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerOriginRef.current) return;
    const now = performance.now();
    if (now - lastEmitRef.current < 8) return; // ~120 Hz cap
    const dx = (e.clientX - pointerOriginRef.current.x) * sensitivity;
    const dy = (e.clientY - pointerOriginRef.current.y) * sensitivity;
    pointerOriginRef.current = { x: e.clientX, y: e.clientY };
    if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
    lastEmitRef.current = now;
    emitTouch({ kind: 'move', dx: Number(dx.toFixed(1)), dy: Number(dy.toFixed(1)) });
  };

  const handlePointerUp = () => {
    pointerOriginRef.current = null;
  };

  const handleAddMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!macroLabel.trim() || !macroShortcut.trim()) return;
    session.addMacro(macroLabel.trim(), macroShortcut.trim(), 'System');
    setMacroLabel('');
    setMacroShortcut('');
    setShowAddMacro(false);
  };

  const handleTriggerMacro = (m: MacroItem) => {
    emitTouch({
      kind: 'macro',
      macroId: m.id,
      macroLabel: m.label,
      shortcut: m.shortcut,
    });
    session.pushToast(`Triggered ${m.label}`, m.shortcut, 'accent');
  };

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Wireless 120Hz Trackpad Surface */}
      <section className="lg:col-span-7 rounded-2xl bg-[#121215] border border-white/[0.07] p-5 flex flex-col justify-between gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              {isMobile ? 'Wireless Trackpad' : 'Live 120 Hz Trackpad Surface'}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 font-mono tabular-nums">
              {lastAction} · X {Math.round(cursor.x)}% · Y {Math.round(cursor.y)}%
            </p>
          </div>
          <label className="flex items-center gap-2.5 text-xs text-zinc-400">
            <span className="hidden sm:inline">Speed</span>
            <input
              type="range"
              min="0.6"
              max="2.8"
              step="0.1"
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              className="w-24 rusty-slider"
              aria-label="Trackpad sensitivity"
            />
          </label>
        </div>

        {/* Touch Canvas */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={(e) => {
            emitTouch({ kind: 'scroll', scrollY: Math.sign(e.deltaY) * 40 });
          }}
          onDoubleClick={() => emitTouch({ kind: 'click', button: 'double' })}
          className="relative flex-1 min-h-[280px] sm:min-h-[340px] rounded-xl bg-[#09090B] border border-white/[0.06] overflow-hidden touch-none select-none cursor-crosshair"
        >
          {/* Subtle technical grid */}
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
              backgroundSize: '36px 36px',
            }}
          />

          {/* Live Cursor Indicator */}
          <div
            style={{
              left: `${cursor.x}%`,
              top: `${cursor.y}%`,
              transform: `translate(-50%, -50%) scale(${clickPulse ? 1.55 : 1})`,
            }}
            className="pointer-events-none absolute w-5 h-5 rounded-full bg-gradient-to-br from-[#FF853D] to-[#EA580C] shadow-[0_0_24px_rgba(234,88,12,0.7)] transition-transform duration-100"
          />

          <div className="pointer-events-none absolute bottom-3 inset-x-0 text-center text-[11px] text-zinc-600">
            Drag to steer cursor · Double-tap to click · Scroll wheel supported
          </div>
        </div>

        {/* Tactile Mouse Buttons */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => emitTouch({ kind: 'click', button: 'left' })}
            className="h-12 rounded-xl bg-[#18181D] hover:bg-white/[0.08] active:scale-[0.98] border border-white/[0.08] text-xs font-semibold text-zinc-100 transition-all"
          >
            Left Click
          </button>
          <button
            type="button"
            onClick={() => emitTouch({ kind: 'click', button: 'right' })}
            className="h-12 rounded-xl bg-[#18181D] hover:bg-white/[0.08] active:scale-[0.98] border border-white/[0.08] text-xs font-semibold text-zinc-100 transition-all"
          >
            Right Click
          </button>
        </div>
      </section>

      {/* Media Controller & Custom Macro Deck */}
      <section className="lg:col-span-5 rounded-2xl bg-[#121215] border border-white/[0.07] p-5 flex flex-col justify-between gap-6">
        {/* Media Controls */}
        <div>
          <h3 className="text-sm font-semibold text-white mb-3">Media Controls</h3>
          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => emitTouch({ kind: 'media', mediaAction: 'prev' })}
              aria-label="Previous track"
              className="h-11 rounded-xl bg-[#18181D] hover:bg-white/[0.09] border border-white/[0.07] flex items-center justify-center text-zinc-200 transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => emitTouch({ kind: 'media', mediaAction: 'play_pause' })}
              aria-label="Play or pause"
              className="h-11 rounded-xl bg-gradient-to-r from-[#FF6B2B] to-[#EA580C] hover:brightness-110 flex items-center justify-center text-white transition-all"
            >
              <Play className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => emitTouch({ kind: 'media', mediaAction: 'next' })}
              aria-label="Next track"
              className="h-11 rounded-xl bg-[#18181D] hover:bg-white/[0.09] border border-white/[0.07] flex items-center justify-center text-zinc-200 transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => emitTouch({ kind: 'media', mediaAction: 'mute' })}
              aria-label="Mute system audio"
              className="h-11 rounded-xl bg-[#18181D] hover:bg-white/[0.09] border border-white/[0.07] flex items-center justify-center text-zinc-200 transition-colors"
            >
              <VolumeX className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => emitTouch({ kind: 'media', mediaAction: 'vol_up' })}
              aria-label="Increase volume"
              className="h-11 rounded-xl bg-[#18181D] hover:bg-white/[0.09] border border-white/[0.07] flex items-center justify-center text-zinc-200 transition-colors"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Macro Deck */}
        <div className="flex-1 flex flex-col pt-5 border-t border-white/[0.07]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white">Macro Deck</h3>
            <button
              type="button"
              onClick={() => setShowAddMacro((v) => !v)}
              className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-xs font-medium text-zinc-200 flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#FF7A33]" />
              Add
            </button>
          </div>

          {showAddMacro && (
            <form
              onSubmit={handleAddMacro}
              className="mb-3 p-3 rounded-xl bg-[#09090B] border border-white/[0.07] space-y-2.5"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={macroLabel}
                  onChange={(e) => setMacroLabel(e.target.value)}
                  placeholder="Label (e.g. Clip)"
                  className="h-9 px-3 rounded-lg bg-[#141418] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]"
                />
                <input
                  type="text"
                  value={macroShortcut}
                  onChange={(e) => setMacroShortcut(e.target.value)}
                  placeholder="Alt + F10"
                  className="h-9 px-3 rounded-lg bg-[#141418] border border-white/[0.08] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <button
                type="submit"
                className="w-full h-8 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors"
              >
                Save Macro
              </button>
            </form>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {macros.map((m) => (
              <div
                key={m.id}
                className="group relative rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleTriggerMacro(m)}
                  className="w-full p-3.5 text-left active:scale-[0.98] transition-transform"
                >
                  <p className="text-xs font-semibold text-zinc-100 truncate pr-5">{m.label}</p>
                  <p className="text-[11px] font-mono text-zinc-500 mt-1 truncate">{m.shortcut}</p>
                </button>
                <button
                  type="button"
                  onClick={() => session.deleteMacro(m.id)}
                  aria-label={`Remove ${m.label}`}
                  className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-200 transition-opacity"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
