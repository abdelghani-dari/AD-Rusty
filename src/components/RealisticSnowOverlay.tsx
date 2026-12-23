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
}

interface SurfaceTracker {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  isCircle: boolean;
  bins: Float32Array;
}

const BIN_PX = 3;
const MAX_PILE_PX = 7.5;
const MELT_RATE_PER_SEC = 0.014; // Very slow natural melting (~9 minutes)

// Persist snow piles across tool navigation so entering a card doesn't wipe snow from other cards
const persistedPiles = new Map<string, { width: number; bins: Float32Array }>();

/**
 * Lightweight 60fps physics-based snow canvas:
 * - Multi-depth smaller, softer flakes (far vs. close depth)
 * - Localized snow patches ONLY where flakes actually land (no full-width top bars)
 * - Slips & slides off curved edges and the center circular navbar button
 * - Persists piles across navigation; clears a card's snow only if its layout position moved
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
        const saved = persistedPiles.get(key);

        if (!existing) {
          const bins =
            saved && Math.abs(saved.width - rect.width) <= 4 && saved.bins.length === binCount
              ? saved.bins
              : new Float32Array(binCount);
          persistedPiles.set(key, { width: rect.width, bins });
          surfaceMap.set(key, {
            key,
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            isCircle,
            bins,
          });
        } else if (Math.abs(existing.width - rect.width) > 4 || Math.abs(existing.left - rect.left) > 8) {
          // Card was dragged/moved horizontally or resized: shake off its snow
          const fresh = new Float32Array(binCount);
          persistedPiles.set(key, { width: rect.width, bins: fresh });
          existing.left = rect.left;
          existing.top = rect.top;
          existing.width = rect.width;
          existing.height = rect.height;
          existing.bins = fresh;
        } else {
          existing.left = rect.left;
          existing.top = rect.top;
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

    const flakeCount = Math.min(58, Math.max(30, Math.round(width / 18)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random(); // 0 = far, 1 = close
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 45,
        vx: (Math.random() - 0.5) * 0.2,
        vy: 0.42 + depth * 0.82,
        r: 0.75 + depth * 1.45,
        alpha: 0.16 + depth * 0.48,
        phase: Math.random() * Math.PI * 2,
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

      if (now - lastSurfaceSync > 120) {
        lastSurfaceSync = now;
        syncSurfaces();
      }

      ctx.clearRect(0, 0, width, height);

      const surfaces = Array.from(surfaceMap.values()).sort((a, b) => a.top - b.top);

      // Slowly melt & draw ONLY localized contiguous snow patches (no full-width bar)
      for (const s of surfaces) {
        if (s.isCircle) continue; // Snow slips off circular button instead of piling
        const bins = s.bins;
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0) {
            bins[i] = Math.max(0, bins[i] - MELT_RATE_PER_SEC * dt);
          }
        }

        // Draw each contiguous patch separately where bins[i] >= 0.45
        let i = 0;
        while (i < bins.length) {
          if (bins[i] < 0.45) {
            i++;
            continue;
          }
          const segStart = i;
          while (i < bins.length && bins[i] >= 0.45) {
            i++;
          }
          const segEnd = i - 1;

          const topPts: Array<[number, number]> = [];
          const botPts: Array<[number, number]> = [];
          const leftEdgeX = s.left + segStart * BIN_PX;
          const leftEdgeY = getSurfaceTopAt(s, leftEdgeX);
          if (leftEdgeY !== null) {
            topPts.push([leftEdgeX, leftEdgeY]);
            botPts.push([leftEdgeX, leftEdgeY + 0.5]);
          }
          for (let j = segStart; j <= segEnd; j++) {
            const px = s.left + j * BIN_PX + BIN_PX * 0.5;
            const sy = getSurfaceTopAt(s, px);
            if (sy === null) continue;
            topPts.push([px, sy - bins[j]]);
            botPts.push([px, sy + 0.6]);
          }
          const rightEdgeX = s.left + (segEnd + 1) * BIN_PX;
          const rightEdgeY = getSurfaceTopAt(s, rightEdgeX);
          if (rightEdgeY !== null) {
            topPts.push([rightEdgeX, rightEdgeY]);
            botPts.push([rightEdgeX, rightEdgeY + 0.5]);
          }

          if (topPts.length >= 3) {
            ctx.beginPath();
            ctx.moveTo(botPts[0][0], botPts[0][1]);
            for (const [px, py] of topPts) {
              ctx.lineTo(px, py);
            }
            for (let k = botPts.length - 1; k >= 0; k--) {
              ctx.lineTo(botPts[k][0], botPts[k][1]);
            }
            ctx.closePath();
            ctx.fillStyle = 'rgba(244, 248, 255, 0.78)';
            ctx.fill();
          }
        }
      }

      // Update & draw falling flakes
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += dt * 1.5;
        const wind = Math.sin(f.phase) * 0.28;
        const prevY = f.y;
        f.x += (f.vx + wind) * (dt * 60);
        f.y += f.vy * (dt * 60);

        if (f.x < -10) f.x = width + 8;
        if (f.x > width + 10) f.x = -8;

        let hitHandled = false;
        for (const s of surfaces) {
          const surfY = getSurfaceTopAt(s, f.x);
          if (surfY === null) continue;

          if (s.isCircle) {
            // Circular center button: snow always slips & slides off the curve!
            if (prevY <= surfY + 3 && f.y >= surfY) {
              const dir = f.x < s.left + s.width / 2 ? -1 : 1;
              f.x += dir * 2.8;
              f.y = surfY + 2.0;
              f.vx = dir * 0.85;
            }
            break;
          }

          const binIdx = Math.max(
            0,
            Math.min(s.bins.length - 1, Math.floor((f.x - s.left) / BIN_PX))
          );
          const pileY = surfY - s.bins[binIdx];

          if (prevY <= pileY + 2.5 && f.y >= pileY) {
            const relX = f.x - s.left;
            const onCorner = relX < 14 || relX > s.width - 14;
            if (onCorner || s.bins[binIdx] >= MAX_PILE_PX) {
              const dir = relX < s.width / 2 ? -1 : 1;
              f.x += dir * 2.2;
              f.y = surfY + 1.5;
              f.vx = dir * 0.65;
            } else {
              // Localized micro-mound only at landing spot
              const add = 0.45 + f.r * 0.3;
              s.bins[binIdx] = Math.min(MAX_PILE_PX, s.bins[binIdx] + add);
              if (binIdx > 0) s.bins[binIdx - 1] = Math.min(MAX_PILE_PX, s.bins[binIdx - 1] + add * 0.35);
              if (binIdx < s.bins.length - 1) {
                s.bins[binIdx + 1] = Math.min(MAX_PILE_PX, s.bins[binIdx + 1] + add * 0.35);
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
