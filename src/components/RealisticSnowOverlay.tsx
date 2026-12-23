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
  fromShake?: boolean;
}

interface SurfaceTracker {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  isCircle: boolean;
  isBar: boolean;
  /** 0 = topmost row, 1 = second row, 2 = third row, etc. */
  rowRank: number;
  locked: boolean;
  opacity: number;
  bins: Float32Array;
}

const BIN_PX = 4;
const MAX_PILE_PX = 8.5;
const BASE_MELT_PER_SEC = 0.0014;

const persistedPiles = new Map<
  string,
  { width: number; locked: boolean; opacity: number; bins: Float32Array }
>();

/**
 * Lightweight 60fps physics-based snow canvas:
 * - Works on cards across ALL tabs (.surface-card, [data-tool-tile], [data-snow-surface])
 * - Excludes the center circular navbar button's x-span from the navbar snow so no line ever crosses it
 * - Soft, gradual, non-sharp mounds that only merge across small gaps (<= 16px)
 * - Progressive opacity by vertical row (top cards & bottom navbar brightest, lower rows softer)
 * - Peak shape lock, smooth opacity-fade melt, and phone shake scatter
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
    let circleExcludeSpan: { left: number; right: number } | null = null;

    let maxRowRank = 0;

    const syncSurfaces = () => {
      const els = document.querySelectorAll<HTMLElement>(
        '[data-tool-tile], [data-snow-surface], .surface-card'
      );
      const activeKeys = new Set<string>();
      const collected: Array<{
        el: HTMLElement;
        rect: DOMRect;
        key: string;
        isCircle: boolean;
        isBar: boolean;
      }> = [];

      circleExcludeSpan = null;

      els.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        if (rect.width < 36 || rect.height < 20 || rect.bottom < 0 || rect.top > height) {
          return;
        }
        const isCircle = el.dataset.snowSurface === 'circle';
        const isBar = el.dataset.snowSurface === 'bar';
        if (isCircle) {
          circleExcludeSpan = { left: rect.left - 4, right: rect.right + 4 };
        }
        const key =
          el.dataset.toolTile ||
          el.dataset.snowSurface ||
          `card-${idx}-${Math.round(rect.left)}`;
        collected.push({ el, rect, key, isCircle, isBar });
      });

      // Group non-bar/non-circle cards into vertical row ranks (0, 1, 2, ...)
      const cardTops = collected
        .filter((c) => !c.isCircle && !c.isBar)
        .map((c) => c.rect.top)
        .sort((a, b) => a - b);

      const rowAnchors: number[] = [];
      for (const t of cardTops) {
        if (rowAnchors.length === 0 || t - rowAnchors[rowAnchors.length - 1] > 38) {
          rowAnchors.push(t);
        }
      }
      maxRowRank = Math.max(0, rowAnchors.length - 1);

      for (const item of collected) {
        const { rect, key, isCircle, isBar } = item;
        activeKeys.add(key);

        let rowRank = 0;
        if (!isCircle && !isBar) {
          rowRank = rowAnchors.findIndex((anchor) => Math.abs(rect.top - anchor) <= 38);
          if (rowRank < 0) rowRank = 0;
        }

        const binCount = Math.max(4, Math.ceil(rect.width / BIN_PX));
        const existing = surfaceMap.get(key);
        const saved = persistedPiles.get(key);

        if (!existing) {
          const validSaved =
            saved && Math.abs(saved.width - rect.width) <= 4 && saved.bins.length === binCount;
          const bins = validSaved ? saved.bins : new Float32Array(binCount);
          const locked = validSaved ? saved.locked : false;
          const opacity = validSaved ? saved.opacity : 1;
          persistedPiles.set(key, { width: rect.width, locked, opacity, bins });
          surfaceMap.set(key, {
            key,
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            isCircle,
            isBar,
            rowRank,
            locked,
            opacity,
            bins,
          });
        } else if (
          Math.abs(existing.width - rect.width) > 4 ||
          Math.abs(existing.left - rect.left) > 10
        ) {
          const fresh = new Float32Array(binCount);
          persistedPiles.set(key, { width: rect.width, locked: false, opacity: 1, bins: fresh });
          existing.left = rect.left;
          existing.top = rect.top;
          existing.width = rect.width;
          existing.height = rect.height;
          existing.rowRank = rowRank;
          existing.locked = false;
          existing.opacity = 1;
          existing.bins = fresh;
        } else {
          existing.left = rect.left;
          existing.top = rect.top;
          existing.height = rect.height;
          existing.rowRank = rowRank;
        }
      }

      for (const k of Array.from(surfaceMap.keys())) {
        if (!activeKeys.has(k)) {
          surfaceMap.delete(k);
        }
      }
    };

    syncSurfaces();

    const flakeCount = Math.min(60, Math.max(32, Math.round(width / 18)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 45,
        vx: (Math.random() - 0.5) * 0.16,
        vy: 0.4 + depth * 0.78,
        r: 0.7 + depth * 1.25,
        alpha: 0.16 + depth * 0.36,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const flakes: Flake[] = Array.from({ length: flakeCount }, () => makeFlake(true));
    const scatterFlakes: Flake[] = [];

    let lastShakeAt = 0;
    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration || e.accelerationIncludingGravity;
      if (!acc) return;
      const mag = Math.abs(acc.x || 0) + Math.abs(acc.y || 0) + Math.abs(acc.z || 0);
      const threshold = e.acceleration ? 16 : 26;
      const now = performance.now();
      if (mag > threshold && now - lastShakeAt > 180) {
        lastShakeAt = now;
        for (const s of surfaceMap.values()) {
          if (s.isCircle) continue;
          s.locked = false;
          for (let i = 0; i < s.bins.length; i++) {
            if (s.bins[i] > 0.3 && Math.random() < 0.38) {
              const shed = s.bins[i] * 0.55;
              s.bins[i] = Math.max(0, s.bins[i] - shed);
              if (scatterFlakes.length < 90) {
                scatterFlakes.push({
                  x: s.left + i * BIN_PX + BIN_PX * 0.5,
                  y: s.top - s.bins[i],
                  vx: (Math.random() - 0.5) * 3.2,
                  vy: -0.6 + Math.random() * 2.4,
                  r: 0.9 + Math.random() * 1.3,
                  alpha: 0.5 + Math.random() * 0.35,
                  phase: Math.random() * Math.PI * 2,
                  fromShake: true,
                });
              }
            }
          }
          const saved = persistedPiles.get(s.key);
          if (saved) saved.locked = false;
        }
      }
    };
    window.addEventListener('devicemotion', onDeviceMotion);

    let lastTs = performance.now();

    const getSurfaceTopAt = (s: SurfaceTracker, x: number): number | null => {
      const relX = x - s.left;
      if (relX < 0 || relX > s.width) return null;
      if (s.isBar && circleExcludeSpan && x >= circleExcludeSpan.left && x <= circleExcludeSpan.right) {
        return null;
      }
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

    const getSurfaceOpacity = (s: SurfaceTracker): number => {
      if (s.isBar) return 0.78 * s.opacity;
      // Smooth degradation from 80% on top row down to 0% on the last row
      const factor = maxRowRank > 0 ? Math.max(0, 1 - s.rowRank / maxRowRank) : 1;
      return 0.8 * factor * s.opacity;
    };

    const drawCornerFrost = (s: SurfaceTracker, baseAlpha: number, totalSnow: number) => {
      if (s.isBar || s.isCircle || baseAlpha <= 0.04 || totalSnow < 1.2) return;
      const frostAlpha = Math.min(0.32, (totalSnow / 24) * baseAlpha);
      if (frostAlpha <= 0.02) return;

      const r = 28;
      // Left-top corner crystalline frost glow + micro ice lines
      const gL = ctx.createRadialGradient(s.left + 4, s.top + 4, 1, s.left + 4, s.top + 4, r);
      gL.addColorStop(0, `rgba(226, 240, 255, ${frostAlpha.toFixed(2)})`);
      gL.addColorStop(1, 'rgba(226, 240, 255, 0)');
      ctx.fillStyle = gL;
      ctx.fillRect(s.left, s.top, r, r);

      // Right-top corner crystalline frost glow + micro ice lines
      const rx = s.left + s.width;
      const gR = ctx.createRadialGradient(rx - 4, s.top + 4, 1, rx - 4, s.top + 4, r);
      gR.addColorStop(0, `rgba(226, 240, 255, ${frostAlpha.toFixed(2)})`);
      gR.addColorStop(1, 'rgba(226, 240, 255, 0)');
      ctx.fillStyle = gR;
      ctx.fillRect(rx - r, s.top, r, r);

      ctx.strokeStyle = `rgba(235, 245, 255, ${(frostAlpha * 0.75).toFixed(2)})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(s.left + 4, s.top + 2);
      ctx.lineTo(s.left + 13, s.top + 10);
      ctx.moveTo(s.left + 10, s.top + 2);
      ctx.lineTo(s.left + 4, s.top + 12);
      ctx.moveTo(rx - 4, s.top + 2);
      ctx.lineTo(rx - 13, s.top + 10);
      ctx.moveTo(rx - 10, s.top + 2);
      ctx.lineTo(rx - 4, s.top + 12);
      ctx.stroke();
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
        let hasAny = false;

        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0) {
            bins[i] = Math.max(0, bins[i] - BASE_MELT_PER_SEC * dt);
            if (bins[i] >= 0.14) hasAny = true;
          }
        }

        if (s.locked) {
          s.opacity = Math.max(0, s.opacity - 0.004 * dt);
          if (s.opacity <= 0.04) {
            bins.fill(0);
            s.locked = false;
            s.opacity = 1;
          }
        } else {
          s.opacity = Math.min(1, s.opacity + 0.15 * dt);
        }
        const saved = persistedPiles.get(s.key);
        if (saved) {
          saved.locked = s.locked;
          saved.opacity = s.opacity;
        }

        if (!hasAny) continue;

        const baseAlpha = getSurfaceOpacity(s);
        if (baseAlpha <= 0.01) continue;

        let totalSnow = 0;
        for (let k = 0; k < bins.length; k++) totalSnow += bins[k];
        drawCornerFrost(s, baseAlpha, totalSnow);

        // Draw each soft drift patch; bridge tiny gaps (<= 3 bins) smoothly, never long lines
        let i = 0;
        while (i < bins.length) {
          if (bins[i] < 0.14) {
            i++;
            continue;
          }
          const segStart = i;
          let peakInSeg = 0;
          while (i < bins.length) {
            if (bins[i] >= 0.14) {
              if (bins[i] > peakInSeg) peakInSeg = bins[i];
              i++;
            } else {
              // Check if gap is tiny (<= 3 bins) and another patch follows
              let gap = 0;
              while (i + gap < bins.length && bins[i + gap] < 0.14 && gap <= 3) {
                gap++;
              }
              if (gap <= 3 && i + gap < bins.length && bins[i + gap] >= 0.14) {
                i += gap;
              } else {
                break;
              }
            }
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
            botPts.push([px, sy + 0.6]);
          }
          const rx = s.left + (segEnd + 1) * BIN_PX;
          const ry = getSurfaceTopAt(s, rx);
          if (ry !== null) {
            topPts.push([rx, ry]);
            botPts.push([rx, ry + 0.5]);
          }

          if (topPts.length >= 3) {
            // Smooth gradual fade-in as snow builds up (never snaps into a hard line on first flake)
            const growthFactor = Math.min(1, peakInSeg / 2.2);
            const patchAlpha = baseAlpha * (0.18 + 0.82 * growthFactor);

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
            ctx.fillStyle = `rgba(242, 247, 255, ${patchAlpha.toFixed(2)})`;
            ctx.fill();
          }
        }
      }

      // Shake-scattered particles
      for (let i = scatterFlakes.length - 1; i >= 0; i--) {
        const f = scatterFlakes[i];
        f.vy += 0.06 * (dt * 60);
        f.vx *= 0.98;
        f.x += f.vx * (dt * 60);
        f.y += f.vy * (dt * 60);
        f.alpha -= 0.008 * (dt * 60);
        if (f.y > height + 10 || f.alpha <= 0.02) {
          scatterFlakes.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
        ctx.fill();
      }

      // Falling flakes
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
            if (onCorner || s.locked || s.bins[binIdx] >= MAX_PILE_PX) {
              const dir = relX < s.width / 2 ? -1 : 1;
              f.x += dir * 2.2;
              f.y = surfY + 1.5;
              f.vx = dir * 0.6;
            } else {
              const add = 0.22 + f.r * 0.16;
              const weights = [0.12, 0.28, 0.52, 0.8, 1.0, 0.8, 0.52, 0.28, 0.12];
              for (let offset = -4; offset <= 4; offset++) {
                const idx = binIdx + offset;
                if (idx >= 0 && idx < s.bins.length) {
                  s.bins[idx] = Math.min(MAX_PILE_PX, s.bins[idx] + add * weights[offset + 4]);
                  if (s.bins[idx] >= MAX_PILE_PX - 0.15) {
                    s.locked = true;
                  }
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
      window.removeEventListener('devicemotion', onDeviceMotion);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[35]"
    />
  );
};
