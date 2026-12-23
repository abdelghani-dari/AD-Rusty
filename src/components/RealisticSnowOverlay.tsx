import React, { useEffect, useRef } from 'react';

interface RealisticSnowOverlayProps {
  enabled: boolean;
}

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  sliding: boolean;
}

interface SurfaceTracker {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  isCircle: boolean;
  /** Snow height (px) per 3px horizontal bin along the top edge */
  bins: Float32Array;
}

const BIN_PX = 3;
const MAX_PILE_PX = 10;
const MELT_RATE_PER_SEC = 0.085; // ~2 minutes for a full 10px drift to melt naturally

/**
 * Lightweight 60fps physics-based snow canvas:
 * - Multi-depth falling flakes (varying size & opacity for near/far parallax)
 * - Collides ONLY with exposed top edges of [data-tool-tile] & [data-snow-surface]
 * - Slides off rounded corners and circular buttons (e.g. center nav circle)
 * - Clears snow immediately when a card moves/resizes, and melts naturally over ~2 minutes
 */
export const RealisticSnowOverlay: React.FC<RealisticSnowOverlayProps> = ({ enabled }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const surfaceMap = new Map<string, SurfaceTracker>();

    const syncSurfaces = () => {
      const els = document.querySelectorAll<HTMLElement>(
        '[data-tool-tile], [data-snow-surface]'
      );
      const activeKeys = new Set<string>();

      els.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 16 || rect.bottom < 0 || rect.top > height) {
          return;
        }
        const key =
          el.dataset.toolTile ||
          el.dataset.snowSurface ||
          `surf-${idx}`;
        activeKeys.add(key);

        const isCircle = el.dataset.snowSurface === 'circle';
        const binCount = Math.max(4, Math.ceil(rect.width / BIN_PX));
        const existing = surfaceMap.get(key);

        // If card moved/resized significantly, clear its old snow pile!
        if (
          !existing ||
          Math.abs(existing.left - rect.left) > 3 ||
          Math.abs(existing.top - rect.top) > 3 ||
          Math.abs(existing.width - rect.width) > 4
        ) {
          surfaceMap.set(key, {
            key,
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            isCircle,
            bins: new Float32Array(binCount),
          });
        } else {
          existing.height = rect.height;
        }
      });

      for (const k of Array.from(surfaceMap.keys())) {
        if (!activeKeys.has(k)) {
          surfaceMap.delete(k);
        }
      }
    };

    syncSurfaces();

    const flakeCount = Math.min(72, Math.max(36, Math.round(width / 16)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random(); // 0 = far, 1 = close
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 40,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.55 + depth * 1.15,
        r: 1.0 + depth * 2.2,
        alpha: 0.22 + depth * 0.65,
        phase: Math.random() * Math.PI * 2,
        sliding: false,
      };
    };

    const flakes: Flake[] = Array.from({ length: flakeCount }, () => makeFlake(true));

    let lastTs = performance.now();
    let lastSurfaceSync = 0;

    const getSurfaceTopAt = (s: SurfaceTracker, x: number): number | null => {
      const relX = x - s.left;
      if (relX < 0 || relX > s.width) return null;
      if (s.isCircle) {
        const cx = s.width / 2;
        const r = s.width / 2;
        const dx = relX - cx;
        if (Math.abs(dx) >= r - 2) return null;
        return s.top + (r - Math.sqrt(r * r - dx * dx));
      }
      // Rounded corner slope (14px radius)
      const corner = 14;
      if (relX < corner) {
        const dx = corner - relX;
        return s.top + (corner - Math.sqrt(Math.max(0, corner * corner - dx * dx)));
      }
      if (relX > s.width - corner) {
        const dx = relX - (s.width - corner);
        return s.top + (corner - Math.sqrt(Math.max(0, corner * corner - dx * dx)));
      }
      return s.top;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      if (now - lastSurfaceSync > 140) {
        lastSurfaceSync = now;
        syncSurfaces();
      }

      ctx.clearRect(0, 0, width, height);

      const surfaces = Array.from(surfaceMap.values()).sort((a, b) => a.top - b.top);

      // Slowly melt & smooth existing snow piles
      for (const s of surfaces) {
        const bins = s.bins;
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0) {
            bins[i] = Math.max(0, bins[i] - MELT_RATE_PER_SEC * dt);
          }
        }
        // Subtle lateral settling so snow forms realistic soft drifts
        for (let i = 1; i < bins.length - 1; i++) {
          const avg = (bins[i - 1] + bins[i] * 4 + bins[i + 1]) / 6;
          bins[i] = avg;
        }

        // Draw accumulated snow along exposed top edge
        let hasSnow = false;
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0.25) {
            hasSnow = true;
            break;
          }
        }
        if (!hasSnow) continue;

        ctx.beginPath();
        const startX = s.left;
        const basePoints: Array<[number, number]> = [];
        const topPoints: Array<[number, number]> = [];

        for (let i = 0; i < bins.length; i++) {
          const px = startX + i * BIN_PX + BIN_PX * 0.5;
          const surfY = getSurfaceTopAt(s, px);
          if (surfY === null) continue;
          const h = bins[i];
          basePoints.push([px, surfY + 1]);
          topPoints.push([px, surfY - h]);
        }

        if (topPoints.length >= 2) {
          ctx.moveTo(basePoints[0][0], basePoints[0][1]);
          for (const [px, py] of topPoints) {
            ctx.lineTo(px, py);
          }
          for (let i = basePoints.length - 1; i >= 0; i--) {
            ctx.lineTo(basePoints[i][0], basePoints[i][1]);
          }
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, s.top - MAX_PILE_PX, 0, s.top + 2);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
          grad.addColorStop(1, 'rgba(220, 232, 248, 0.68)');
          ctx.fillStyle = grad;
          ctx.fill();
        }
      }

      // Update & draw falling flakes
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += dt * 1.8;
        const wind = Math.sin(f.phase) * 0.35;
        const prevY = f.y;
        f.x += (f.vx + wind) * (dt * 60);
        f.y += f.vy * (dt * 60);

        if (f.x < -10) f.x = width + 8;
        if (f.x > width + 10) f.x = -8;

        // Check collision with the topmost exposed surface at f.x
        let hitHandled = false;
        for (const s of surfaces) {
          const surfY = getSurfaceTopAt(s, f.x);
          if (surfY === null) continue;
          const binIdx = Math.max(
            0,
            Math.min(s.bins.length - 1, Math.floor((f.x - s.left) / BIN_PX))
          );
          const pileY = surfY - s.bins[binIdx];

          if (prevY <= pileY + 3 && f.y >= pileY) {
            // Check slope: on circles or corners, snow slides off!
            const relX = f.x - s.left;
            const onEdge =
              s.isCircle
                ? Math.abs(relX - s.width / 2) > s.width * 0.28
                : relX < 14 || relX > s.width - 14;

            if (onEdge || s.bins[binIdx] >= MAX_PILE_PX) {
              // Slide along edge and keep falling
              const dir = relX < s.width / 2 ? -1 : 1;
              f.x += dir * 2.2;
              f.y = surfY + 1.5;
              f.vx = dir * 0.7;
            } else {
              // Accumulate on this exposed bin & neighbors
              const add = 0.55 + f.r * 0.35;
              s.bins[binIdx] = Math.min(MAX_PILE_PX, s.bins[binIdx] + add);
              if (binIdx > 0) s.bins[binIdx - 1] = Math.min(MAX_PILE_PX, s.bins[binIdx - 1] + add * 0.45);
              if (binIdx < s.bins.length - 1) {
                s.bins[binIdx + 1] = Math.min(MAX_PILE_PX, s.bins[binIdx + 1] + add * 0.45);
              }
              flakes[i] = makeFlake(false);
              hitHandled = true;
            }
            break;
          }
        }

        if (hitHandled) continue;

        if (f.y > height + 10) {
          flakes[i] = makeFlake(false);
          continue;
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[48]"
    />
  );
};
