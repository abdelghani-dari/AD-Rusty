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
  isTopExposed: boolean;
  bins: Float32Array;
}

const BIN_PX = 4;
const MAX_PILE_PX = 9.0;
const BASE_MELT_PER_SEC = 0.0018; // Very slow natural melting (~10+ minutes)

// Persist snow piles across tool navigation so entering a card doesn't wipe snow from other cards
const persistedPiles = new Map<string, { width: number; bins: Float32Array }>();

/**
 * Lightweight 60fps physics-based snow canvas:
 * - Syncs surface positions every frame so snow stays 100% locked during scrolling
 * - Smooth wide-bell quadratic-bezier snow drifts (no isolated spiky dots)
 * - Higher opacity on top sky-exposed cards; lower cards only catch flakes through real gaps
 * - Ultra-slow natural melting so snow actually stays accumulated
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
      let minTop = Infinity;

      els.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width >= 20 && rect.height >= 16 && rect.bottom >= 0 && rect.top <= height) {
          if (rect.top < minTop) minTop = rect.top;
        }
      });

      els.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 16 || rect.bottom < 0 || rect.top > height) {
          return;
        }
        const key = el.dataset.toolTile || el.dataset.snowSurface || `surf-${idx}`;
        activeKeys.add(key);

        const isCircle = el.dataset.snowSurface === 'circle';
        const isTopExposed = !isCircle && rect.top <= minTop + 36;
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
            isTopExposed,
            bins,
          });
        } else if (Math.abs(existing.width - rect.width) > 4 || Math.abs(existing.left - rect.left) > 10) {
          const fresh = new Float32Array(binCount);
          persistedPiles.set(key, { width: rect.width, bins: fresh });
          existing.left = rect.left;
          existing.top = rect.top;
          existing.width = rect.width;
          existing.height = rect.height;
          existing.isTopExposed = isTopExposed;
          existing.bins = fresh;
        } else {
          existing.left = rect.left;
          existing.top = rect.top;
          existing.height = rect.height;
          existing.isTopExposed = isTopExposed;
        }
      });

      for (const k of Array.from(surfaceMap.keys())) {
        if (!activeKeys.has(k)) {
          surfaceMap.delete(k);
        }
      }
    };

    syncSurfaces();

    const flakeCount = Math.min(64, Math.max(34, Math.round(width / 16)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 45,
        vx: (Math.random() - 0.5) * 0.16,
        vy: 0.4 + depth * 0.78,
        r: 0.7 + depth * 1.25,
        alpha: 0.16 + depth * 0.38,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const flakes: Flake[] = Array.from({ length: flakeCount }, () => makeFlake(true));

    let lastTs = performance.now();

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
      const corner = 15;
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

      syncSurfaces();

      ctx.clearRect(0, 0, width, height);

      const surfaces = Array.from(surfaceMap.values()).sort((a, b) => a.top - b.top);

      for (const s of surfaces) {
        if (s.isCircle) continue;
        const bins = s.bins;
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0) {
            const melt = BASE_MELT_PER_SEC + bins[i] * 0.0015;
            bins[i] = Math.max(0, bins[i] - melt * dt);
          }
        }

        // Draw smooth quadratic-bezier patches where snow >= 0.18
        let i = 0;
        while (i < bins.length) {
          if (bins[i] < 0.18) {
            i++;
            continue;
          }
          const segStart = i;
          while (i < bins.length && bins[i] >= 0.18) {
            i++;
          }
          const segEnd = i - 1;
          if (segEnd - segStart < 2) continue;

          const topPts: Array<[number, number]> = [];
          const botPts: Array<[number, number]> = [];
          const lx = s.left + segStart * BIN_PX;
          const ly = getSurfaceTopAt(s, lx);
          if (ly !== null) {
            topPts.push([lx, ly]);
            botPts.push([lx, ly + 0.5]);
          }
          for (let j = segStart; j <= segEnd; j++) {
            const px = s.left + j * BIN_PX + BIN_PX * 0.5;
            const sy = getSurfaceTopAt(s, px);
            if (sy === null) continue;
            topPts.push([px, sy - bins[j]]);
            botPts.push([px, sy + 0.7]);
          }
          const rx = s.left + (segEnd + 1) * BIN_PX;
          const ry = getSurfaceTopAt(s, rx);
          if (ry !== null) {
            topPts.push([rx, ry]);
            botPts.push([rx, ry + 0.5]);
          }

          if (topPts.length >= 3) {
            ctx.beginPath();
            ctx.moveTo(botPts[0][0], botPts[0][1]);
            ctx.lineTo(topPts[0][0], topPts[0][1]);
            for (let k = 1; k < topPts.length - 1; k++) {
              const mx = (topPts[k][0] + topPts[k + 1][0]) * 0.5;
              const my = (topPts[k][1] + topPts[k + 1][1]) * 0.5;
              ctx.quadraticCurveTo(topPts[k][0], topPts[k][1], mx, my);
            }
            const lastTop = topPts[topPts.length - 1];
            ctx.lineTo(lastTop[0], lastTop[1]);
            for (let k = botPts.length - 1; k >= 0; k--) {
              ctx.lineTo(botPts[k][0], botPts[k][1]);
            }
            ctx.closePath();
            const pileAlpha = s.isTopExposed ? 0.78 : s.key === 'bar' ? 0.65 : 0.44;
            ctx.fillStyle = `rgba(242, 247, 255, ${pileAlpha})`;
            ctx.fill();
          }
        }
      }

      // Update & draw falling flakes
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += dt * 1.4;
        const wind = Math.sin(f.phase) * 0.22;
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
            const onCorner = relX < 15 || relX > s.width - 15;
            if (onCorner || s.bins[binIdx] >= MAX_PILE_PX) {
              const dir = relX < s.width / 2 ? -1 : 1;
              f.x += dir * 2.0;
              f.y = surfY + 1.5;
              f.vx = dir * 0.55;
            } else {
              // Wide, smooth Gaussian-like bell deposit so drifts merge naturally without isolated dots
              const add = 0.48 + f.r * 0.32;
              const weights = [0.14, 0.34, 0.62, 0.86, 1.0, 0.86, 0.62, 0.34, 0.14];
              for (let offset = -4; offset <= 4; offset++) {
                const idx = binIdx + offset;
                if (idx >= 0 && idx < s.bins.length) {
                  s.bins[idx] = Math.min(MAX_PILE_PX, s.bins[idx] + add * weights[offset + 4]);
                }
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
