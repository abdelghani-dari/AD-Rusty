import React, { useRef, useState } from 'react';
import { Expand, Maximize2, Volume2, VolumeX, X } from 'lucide-react';
import { useVideoPip } from '../hooks/useVideoPip';

interface FloatingPipWindowProps {
  onExpandToPip?: () => void;
}

/**
 * YouTube-Premium style floating draggable & corner-resizable custom PiP player.
 * Persists smoothly across every tab inside the mobile & desktop workspace.
 */
export const FloatingPipWindow: React.FC<FloatingPipWindowProps> = ({ onExpandToPip }) => {
  const {
    hasVideo,
    floatingOpen,
    muted,
    cropFill,
    streaming,
    setMuted,
    setCropFill,
    setFloatingOpen,
    attachVideo,
  } = useVideoPip();

  const [pos, setPos] = useState({ x: 16, y: 84 });
  const [width, setWidth] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 220 : 310
  );
  const [showHud, setShowHud] = useState(true);

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const resizeRef = useRef<{
    startX: number;
    origW: number;
  } | null>(null);

  if (!floatingOpen || !hasVideo) return null;

  const height = Math.round((width * 9) / 16);

  const handleDragDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, [data-pip-resize="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 4) d.moved = true;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 16);
    setPos({
      x: Math.max(8, Math.min(maxX, d.origX + dx)),
      y: Math.max(8, Math.min(maxY, d.origY + dy)),
    });
  };

  const handleDragEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved) {
      setShowHud((v) => !v);
    }
  };

  const handleResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startX: e.clientX, origW: width };
  };

  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    const maxW = Math.min(440, window.innerWidth - 20);
    const nextW = Math.max(168, Math.min(maxW, r.origW + (e.clientX - r.startX)));
    setWidth(nextW);
  };

  const handleResizeEnd = () => {
    resizeRef.current = null;
  };

  return (
    <div
      style={{ left: pos.x, top: pos.y, width, height }}
      onPointerDown={handleDragDown}
      onPointerMove={handleDragMove}
      onPointerUp={handleDragEnd}
      className="fixed z-[90] rounded-[16px] overflow-hidden bg-black border border-white/20 shadow-[0_18px_54px_rgba(0,0,0,0.75)] select-none touch-none cursor-grab active:cursor-grabbing"
    >
      <video
        ref={attachVideo}
        autoPlay
        playsInline
        muted={muted || streaming}
        className={`w-full h-full bg-black ${cropFill ? 'object-cover' : 'object-contain'}`}
      />

      {showHud && (
        <>
          <div className="absolute top-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1 pointer-events-auto">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMuted((m) => !m);
                }}
                aria-label={muted ? 'Unmute floating video' : 'Mute floating video'}
                className="w-7 h-7 rounded-lg bg-black/65 hover:bg-black/85 text-white flex items-center justify-center backdrop-blur-sm"
              >
                {muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#FF9442]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCropFill((c) => !c);
                }}
                aria-label="Toggle fill crop"
                className={`w-7 h-7 rounded-lg bg-black/65 hover:bg-black/85 flex items-center justify-center backdrop-blur-sm ${
                  cropFill ? 'text-[#FF9442]' : 'text-white'
                }`}
              >
                <Expand className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              {onExpandToPip && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFloatingOpen(false);
                    onExpandToPip();
                  }}
                  aria-label="Return to full player"
                  className="w-7 h-7 rounded-lg bg-black/65 hover:bg-black/85 text-white flex items-center justify-center backdrop-blur-sm"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFloatingOpen(false);
                }}
                aria-label="Close floating window"
                className="w-7 h-7 rounded-lg bg-black/65 hover:bg-red-500/80 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Bottom-right corner resize grip */}
          <div
            data-pip-resize="true"
            onPointerDown={handleResizeDown}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            title="Drag to resize"
            className="absolute bottom-1 right-1 w-5 h-5 rounded-md bg-black/55 hover:bg-white/20 flex items-center justify-center cursor-nwse-resize"
          >
            <svg viewBox="0 0 12 12" className="w-3 h-3 text-white/75" fill="none">
              <path
                d="M11 5L5 11M11 8.5L8.5 11"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
