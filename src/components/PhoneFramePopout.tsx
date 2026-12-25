import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Circle,
  Maximize2,
  Minimize2,
  Minus,
  Pin,
  PinOff,
  RotateCw,
  Square,
  X,
} from 'lucide-react';
import type { MirrorControlPayload } from '../types/rusty';

type PhoneBrandStyle = 'honor' | 'samsung' | 'apple' | 'pixel' | 'xiaomi' | 'oneplus' | 'generic';

function detectBrandStyle(brand: string, name: string): { style: PhoneBrandStyle; label: string } {
  const raw = `${brand} ${name}`.toLowerCase();
  if (raw.includes('honor')) return { style: 'honor', label: brand || 'Honor' };
  if (raw.includes('samsung') || raw.includes('galaxy')) {
    return { style: 'samsung', label: brand || 'Samsung' };
  }
  if (raw.includes('apple') || raw.includes('iphone')) {
    return { style: 'apple', label: 'iPhone' };
  }
  if (raw.includes('pixel') || raw.includes('google')) {
    return { style: 'pixel', label: 'Google Pixel' };
  }
  if (raw.includes('xiaomi') || raw.includes('redmi') || raw.includes('poco')) {
    return { style: 'xiaomi', label: brand || 'Xiaomi' };
  }
  if (raw.includes('oneplus')) return { style: 'oneplus', label: 'OnePlus' };
  return { style: 'generic', label: brand || name || 'Android' };
}

function getRenderedContentRect(
  container: HTMLElement,
  mediaEl: HTMLImageElement | null
): { left: number; top: number; width: number; height: number } {
  const rect = container.getBoundingClientRect();
  if (!mediaEl || !mediaEl.naturalWidth || !mediaEl.naturalHeight) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }
  const mediaRatio = mediaEl.naturalWidth / mediaEl.naturalHeight;
  const boxRatio = rect.width / Math.max(1, rect.height);
  if (mediaRatio > boxRatio) {
    const renderedH = rect.width / mediaRatio;
    return {
      left: rect.left,
      top: rect.top + (rect.height - renderedH) / 2,
      width: rect.width,
      height: renderedH,
    };
  }
  const renderedW = rect.height * mediaRatio;
  return {
    left: rect.left + (rect.width - renderedW) / 2,
    top: rect.top,
    width: renderedW,
    height: rect.height,
  };
}

/**
 * Standalone floating Phone-in-Frame window opened outside the main AD Rusty desktop app.
 * Streams live 35fps binary MJPEG directly from the paired phone and forwards exact
 * clicks, drag-swipes, scroll, Android nav keys, and live PC keyboard typing.
 */
export const PhoneFramePopout: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const roomId = (params.get('room') || '').toUpperCase();
  const token = params.get('token') || '';
  const brandParam = params.get('brand') || '';
  const nameParam = params.get('name') || '';

  const brandMeta = useMemo(() => detectBrandStyle(brandParam, nameParam), [brandParam, nameParam]);
  const [pinned, setPinned] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [streamKey, setStreamKey] = useState(() => Date.now());
  const [tapRipple, setTapRipple] = useState<{ x: number; y: number } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    xRatio: number;
    yRatio: number;
    time: number;
  } | null>(null);

  const streamUrl = useMemo(() => {
    if (!roomId) return '';
    return `/api/mirror/stream?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(
      token
    )}&t=${streamKey}`;
  }, [roomId, token, streamKey]);

  const sendWindowCmd = useCallback((body: Record<string, unknown>) => {
    void fetch('/api/window/mirror-frame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {});
  }, []);

  // Lightweight control WebSocket directly to the local Rust LAN server
  useEffect(() => {
    if (!roomId) return;
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'join',
            roomId,
            token,
            role: 'pc',
            name: 'Phone Frame',
            deviceBrand: 'Desktop Popout',
          })
        );
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };
    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    };
  }, [roomId, token]);

  const sendControl = useCallback((payload: MirrorControlPayload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'mirror:control', payload }));
    }
  }, []);

  // Forward physical PC keyboard presses straight to phone while this window is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.altKey) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (e.ctrlKey) {
        const low = e.key.toLowerCase();
        const comboMap: Record<string, string> = {
          a: 'select_all',
          c: 'copy',
          v: 'paste',
          x: 'cut',
        };
        if (comboMap[low]) {
          e.preventDefault();
          ws.send(
            JSON.stringify({
              type: 'keyboard:event',
              payload: {
                direction: 'to-phone',
                action: 'combo',
                key: comboMap[low],
                timestamp: Date.now(),
              },
            })
          );
        }
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        ws.send(
          JSON.stringify({
            type: 'keyboard:event',
            payload: {
              direction: 'to-phone',
              action: 'backspace',
              deleteCount: 1,
              timestamp: Date.now(),
            },
          })
        );
      } else if (e.key === 'Enter' || e.key === 'Escape' || e.key.startsWith('Arrow')) {
        e.preventDefault();
        ws.send(
          JSON.stringify({
            type: 'keyboard:event',
            payload: {
              direction: 'to-phone',
              action: 'key',
              key: e.key,
              timestamp: Date.now(),
            },
          })
        );
      } else if (e.key.length === 1) {
        e.preventDefault();
        ws.send(
          JSON.stringify({
            type: 'keyboard:event',
            payload: {
              direction: 'to-phone',
              action: 'text',
              text: e.key,
              timestamp: Date.now(),
            },
          })
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const mapPointerToRatio = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const stage = stageRef.current;
      if (!stage) return null;
      const box = getRenderedContentRect(stage, imgRef.current);
      const rawX = (clientX - box.left) / Math.max(1, box.width);
      const rawY = (clientY - box.top) / Math.max(1, box.height);
      if (rawX < -0.02 || rawX > 1.02 || rawY < -0.02 || rawY > 1.02) return null;
      return {
        x: Math.max(0, Math.min(1, rawX)),
        y: Math.max(0, Math.min(1, rawY)),
      };
    },
    []
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const pt = mapPointerToRatio(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      xRatio: pt.x,
      yRatio: pt.y,
      time: Date.now(),
    };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start) return;
    const pt = mapPointerToRatio(e.clientX, e.clientY) ?? { x: start.xRatio, y: start.yRatio };
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    const elapsed = Math.max(50, Math.min(700, Date.now() - start.time));

    if (dist >= 12) {
      sendControl({
        kind: 'swipe',
        xRatio: Number(start.xRatio.toFixed(4)),
        yRatio: Number(start.yRatio.toFixed(4)),
        endXRatio: Number(pt.x.toFixed(4)),
        endYRatio: Number(pt.y.toFixed(4)),
        durationMs: elapsed,
        timestamp: Date.now(),
      });
    } else {
      setTapRipple({ x: pt.x * 100, y: pt.y * 100 });
      window.setTimeout(() => setTapRipple(null), 220);
      sendControl({
        kind: 'click',
        xRatio: Number(pt.x.toFixed(4)),
        yRatio: Number(pt.y.toFixed(4)),
        button: 'left',
        timestamp: Date.now(),
      });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const pt = mapPointerToRatio(e.clientX, e.clientY);
    sendControl({
      kind: 'scroll',
      xRatio: pt ? Number(pt.x.toFixed(4)) : 0.5,
      yRatio: pt ? Number(pt.y.toFixed(4)) : 0.5,
      scrollY: Math.round(e.deltaY),
      timestamp: Date.now(),
    });
  };

  // Authentic brand bezel geometry
  const bezelOuterRadius =
    brandMeta.style === 'samsung'
      ? 'rounded-[26px]'
      : brandMeta.style === 'apple'
        ? 'rounded-[42px]'
        : 'rounded-[36px]';

  const bezelInnerRadius =
    brandMeta.style === 'samsung'
      ? 'rounded-[18px]'
      : brandMeta.style === 'apple'
        ? 'rounded-[34px]'
        : 'rounded-[28px]';

  const bezelFinish =
    brandMeta.style === 'honor'
      ? 'bg-gradient-to-b from-[#23252c] via-[#15171c] to-[#1d2027] ring-1 ring-white/15'
      : brandMeta.style === 'apple'
        ? 'bg-gradient-to-b from-[#2a2927] via-[#171717] to-[#242321] ring-1 ring-[#d4c8b8]/25'
        : brandMeta.style === 'samsung'
          ? 'bg-gradient-to-b from-[#1f2126] via-[#121316] to-[#1a1c21] ring-1 ring-white/15'
          : 'bg-gradient-to-b from-[#222429] via-[#14161a] to-[#1d1f24] ring-1 ring-white/15';

  return (
    <div className="h-screen w-screen bg-[#0a0a0e] text-zinc-100 flex flex-col select-none overflow-hidden p-2">
      {/* Subtle Frameless Top Window Control Bar (Drag anywhere) */}
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          sendWindowCmd({ action: 'drag' });
        }}
        className="h-8 px-2 flex items-center justify-between gap-2 shrink-0 cursor-move"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold tracking-tight text-zinc-200 truncate">
            {nameParam || brandMeta.label}
          </span>
          <span className="text-[10px] text-zinc-500 uppercase tracking-wider shrink-0">
            {brandMeta.label}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Compact size"
            onClick={() => sendWindowCmd({ action: 'size', width: 320, height: 676 })}
            className="h-6 px-1.5 rounded-md text-[10px] font-medium text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            S
          </button>
          <button
            type="button"
            title="Standard size"
            onClick={() => sendWindowCmd({ action: 'size', width: 384, height: 796 })}
            className="h-6 px-1.5 rounded-md text-[10px] font-medium text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            M
          </button>
          <button
            type="button"
            title="Large size"
            onClick={() => sendWindowCmd({ action: 'size', width: 456, height: 930 })}
            className="h-6 px-1.5 rounded-md text-[10px] font-medium text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            L
          </button>
          <button
            type="button"
            title="Rotate"
            onClick={() => {
              const next = !rotated;
              setRotated(next);
              sendWindowCmd({
                action: 'size',
                width: next ? 790 : 384,
                height: next ? 420 : 796,
              });
            }}
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={pinned ? 'Unpin window' : 'Pin always on top'}
            onClick={() => {
              const next = !pinned;
              setPinned(next);
              sendWindowCmd({ action: 'pin', pinned: next });
            }}
            className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
              pinned ? 'text-[#EA580C] bg-[#EA580C]/15' : 'text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            title="Minimize"
            onClick={() => sendWindowCmd({ action: 'minimize' })}
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={maximized ? 'Restore' : 'Maximize'}
            onClick={() => {
              setMaximized((v) => !v);
              sendWindowCmd({ action: 'maximize' });
            }}
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            title="Close Phone Frame"
            onClick={() => sendWindowCmd({ action: 'close' })}
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-red-500/80 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Realistic Brand-Matched Hardware Phone Chassis */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-1">
        <div
          className={`relative w-full h-full p-[9px] shadow-[0_24px_70px_rgba(0,0,0,0.75)] flex flex-col ${bezelOuterRadius} ${bezelFinish}`}
        >
          {/* Side Hardware Buttons Accent */}
          <span className="pointer-events-none absolute -right-[2.5px] top-[20%] w-[3px] h-14 rounded-r-full bg-white/18" />
          <span className="pointer-events-none absolute -right-[2.5px] top-[36%] w-[3px] h-8 rounded-r-full bg-white/18" />

          {/* Inner OLED Glass Display */}
          <div
            ref={stageRef}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onWheel={handleWheel}
            className={`relative flex-1 min-h-0 bg-black overflow-hidden cursor-pointer touch-none flex items-center justify-center ${bezelInnerRadius}`}
          >
            {/* Authentic Camera Cutout matching phone brand */}
            {brandMeta.style === 'apple' || brandMeta.style === 'honor' ? (
              <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20 h-[15px] w-[58px] rounded-full bg-black/95 ring-1 ring-white/10 flex items-center justify-end pr-2">
                <span className="w-2 h-2 rounded-full bg-[#131826] ring-1 ring-white/10" />
              </div>
            ) : (
              <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20 w-[11px] h-[11px] rounded-full bg-black/95 ring-1 ring-white/15 flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-[#162033]" />
              </div>
            )}

            {streamUrl ? (
              <img
                ref={imgRef}
                src={streamUrl}
                alt="Live Phone Screen"
                draggable={false}
                onLoad={() => setStreamReady(true)}
                onError={() => {
                  setStreamReady(false);
                  window.setTimeout(() => setStreamKey(Date.now()), 1200);
                }}
                className="w-full h-full object-contain select-none"
              />
            ) : null}

            {!streamReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-6 bg-black/90">
                <p className="text-xs font-medium text-zinc-200">Waiting for Phone Screen</p>
                <p className="text-[11px] text-zinc-500">
                  Tap Share Screen on your phone to stream live here
                </p>
              </div>
            )}

            {/* Minimal neutral tap feedback (no loud orange circle) */}
            {tapRipple && (
              <span
                style={{ left: `${tapRipple.x}%`, top: `${tapRipple.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border border-white/45 bg-white/10 transition-opacity duration-150"
              />
            )}
          </div>

          {/* Slim Android Navigation Bar built into bottom chin */}
          <div className="h-8 pt-1 flex items-center justify-center gap-8 shrink-0">
            <button
              type="button"
              aria-label="Android Back"
              onClick={() => sendControl({ kind: 'nav', navAction: 'back', timestamp: Date.now() })}
              className="w-9 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Android Home"
              onClick={() => sendControl({ kind: 'nav', navAction: 'home', timestamp: Date.now() })}
              className="w-9 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
            >
              <Circle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Android Recents"
              onClick={() =>
                sendControl({ kind: 'nav', navAction: 'recents', timestamp: Date.now() })
              }
              className="w-9 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
