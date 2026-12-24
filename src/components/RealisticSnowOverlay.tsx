import React, { useEffect, useRef } from 'react';
import { useAppPreferences } from '../hooks/useAppPreferences';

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

type CornerRadii = [number, number, number, number]; // TL, TR, BR, BL

interface SurfaceTracker {
  key: string;
  el: HTMLElement;
  visualEl: HTMLElement;
  seed: number;
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  radii: CornerRadii;
  isCircle: boolean;
  isBar: boolean;
  isHomeTile: boolean;
  isButton: boolean;
  isOrangeBtn: boolean;
  isHeader: boolean;
  isSwitch: boolean;
  isModal: boolean;
  rowRank: number;
  locked: boolean;
  opacity: number;
  frostLevel: number;
  bins: Float32Array;
  displayBins: Float32Array;
}

const BIN_PX = 4;
const MAX_PILE_PX = 8.5;
const BASE_MELT_PER_SEC = 0.0014;

const persistedPiles = new Map<
  string,
  {
    width: number;
    locked: boolean;
    opacity: number;
    frostLevel: number;
    bins: Float32Array;
    displayBins: Float32Array;
  }
>();

const lastTouchedMap = new Map<string, number>();

function hashKey(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Lightweight 60fps physics-based snow & realistic micro-speckle frost canvas:
 * - Organic per-card, per-corner seeded frost (tiny micro-speckles + ultra-fine hairline rim threads, never identical or thick)
 * - Matches each card/box/button's exact borderRadius via getComputedStyle
 * - Lower frost intensity on Settings/secondary pages & buttons vs Home Bento grid
 * - 3D-shaded snow drifts, center circle button excluded, phone shake scatter
 */
export const RealisticSnowOverlay: React.FC<RealisticSnowOverlayProps> = ({ enabled }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const {
    snowFrostEnabled,
    snowFallingEnabled,
    snow3dDepthEnabled,
    snowShakeEnabled,
  } = useAppPreferences();

  useEffect(() => {
    if (!enabled) return;
    if (!snowFrostEnabled && !snowFallingEnabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const allowStacking = snowFallingEnabled && snow3dDepthEnabled;
    const allowShake = allowStacking && snowShakeEnabled;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastSyncAt = 0;
    };
    let lastSyncAt = 0;
    let lastScrollAt = 0;
    let contentTop = 0;
    let contentBottom = height;
    resize();
    window.addEventListener('resize', resize);

    const onAnyScroll = () => {
      lastScrollAt = performance.now();
    };
    window.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });

    const surfaceMap = new Map<string, SurfaceTracker>();
    const radiiCache = new WeakMap<HTMLElement, CornerRadii>();
    let circleExcludeSpan: { left: number; right: number } | null = null;
    let maxRowRank = 0;

    const parseCorner = (val: string): number => {
      const n = parseFloat(val || '0');
      return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const getRadii = (el: HTMLElement): CornerRadii => {
      const cached = radiiCache.get(el);
      if (cached) return cached;
      let target = el;
      let cs = window.getComputedStyle(target);
      let tl = parseCorner(cs.borderTopLeftRadius);
      let tr = parseCorner(cs.borderTopRightRadius);
      let br = parseCorner(cs.borderBottomRightRadius);
      let bl = parseCorner(cs.borderBottomLeftRadius);
      if (tl + tr + br + bl < 1 && el.firstElementChild instanceof HTMLElement) {
        target = el.firstElementChild;
        cs = window.getComputedStyle(target);
        tl = parseCorner(cs.borderTopLeftRadius);
        tr = parseCorner(cs.borderTopRightRadius);
        br = parseCorner(cs.borderBottomRightRadius);
        bl = parseCorner(cs.borderBottomLeftRadius);
      }
      const radii: CornerRadii = [tl, tr, br, bl];
      radiiCache.set(el, radii);
      return radii;
    };

    const getSurfaceKey = (
      el: HTMLElement,
      idx: number,
      rect: DOMRect,
      isButton: boolean,
      isHeader: boolean,
      isSwitch: boolean
    ): string =>
      el.dataset.toolTile ||
      el.dataset.snowSurface ||
      `${isHeader ? 'hdr' : isSwitch ? 'sw' : isButton ? 'btn' : 'card'}-${idx}-${Math.round(rect.left)}-${Math.round(rect.width)}`;

    const syncSurfaces = () => {
      const els = document.querySelectorAll<HTMLElement>(
        '[data-tool-tile], [data-snow-surface], [data-snow-modal], .surface-card, .app-header, .btn-primary-rust, .btn-specular, [data-snow-frost], [role="switch"]'
      );
      const activeKeys = new Set<string>();
      const collected: Array<{
        el: HTMLElement;
        visualEl: HTMLElement;
        rect: DOMRect;
        key: string;
        radii: CornerRadii;
        isCircle: boolean;
        isBar: boolean;
        isHomeTile: boolean;
        isButton: boolean;
        isOrangeBtn: boolean;
        isHeader: boolean;
        isSwitch: boolean;
        isModal: boolean;
      }> = [];

      circleExcludeSpan = null;
      contentTop = 0;
      contentBottom = height;
      let anyModalOpen = false;

      els.forEach((el, idx) => {
        // For [data-tool-tile] wrappers, measure the inner GlassToolCard if present so rounded corners & bounds match 1:1
        const visualEl =
          el.dataset.toolTile && el.firstElementChild instanceof HTMLElement
            ? el.firstElementChild
            : el;
        const rect = visualEl.getBoundingClientRect();
        if (rect.width < 28 || rect.height < 18 || rect.bottom < 0 || rect.top > height) {
          return;
        }
        const isCircle = el.dataset.snowSurface === 'circle';
        const isBar = el.dataset.snowSurface === 'bar';
        const isModal = Boolean(el.dataset.snowModal);
        const isHomeTile = Boolean(el.dataset.toolTile);
        const isHeader = el.classList.contains('app-header') && !isBar;
        const isSwitch = el.getAttribute('role') === 'switch';
        const isOrangeBtn = el.classList.contains('btn-primary-rust');
        const isButton =
          isOrangeBtn ||
          el.classList.contains('btn-specular') ||
          el.dataset.snowFrost === 'btn' ||
          el.dataset.snowFrost === 'tab';

        if (isModal) anyModalOpen = true;
        if (isHeader && rect.bottom > contentTop && rect.top < height * 0.3) {
          contentTop = rect.bottom;
        }
        if (isBar && rect.top < contentBottom && rect.top > height * 0.5) {
          contentBottom = rect.top;
        }

        if (isCircle) {
          circleExcludeSpan = { left: rect.left - 6, right: rect.right + 6 };
        }
        const key = getSurfaceKey(el, idx, rect, isButton, isHeader, isSwitch);
        collected.push({
          el,
          visualEl,
          rect,
          key,
          radii: getRadii(visualEl),
          isCircle,
          isBar,
          isHomeTile,
          isButton,
          isOrangeBtn,
          isHeader,
          isSwitch,
          isModal,
        });
      });

      const cardTops = collected
        .filter((c) => !c.isCircle && !c.isBar && !c.isButton && !c.isHeader && !c.isSwitch)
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
        const {
          el,
          visualEl,
          rect,
          key,
          radii,
          isCircle,
          isBar,
          isHomeTile,
          isButton,
          isOrangeBtn,
          isHeader,
          isSwitch,
          isModal,
        } = item;
        const radius = Math.max(radii[0], radii[1], radii[2], radii[3]);
        activeKeys.add(key);

        let rowRank = 0;
        if (!isCircle && !isBar && !isButton && !isHeader && !isSwitch && !isModal) {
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
          const displayBins = validSaved ? saved.displayBins : new Float32Array(binCount);
          const locked = validSaved ? saved.locked : false;
          const opacity = validSaved ? saved.opacity : 1;
          const initialFrost = isHomeTile
            ? 0.82
            : isHeader || isModal
              ? 0.78
              : isButton
                ? 0.82
                : isSwitch
                  ? 0.78
                  : 0.9;
          const frostLevel = validSaved ? saved.frostLevel : initialFrost;
          persistedPiles.set(key, {
            width: rect.width,
            locked,
            opacity,
            frostLevel,
            bins,
            displayBins,
          });
          surfaceMap.set(key, {
            key,
            el,
            visualEl,
            seed: hashKey(key),
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            radius,
            radii,
            isCircle,
            isBar,
            isHomeTile,
            isButton,
            isOrangeBtn,
            isHeader,
            isSwitch,
            isModal,
            rowRank,
            locked,
            opacity,
            frostLevel,
            bins,
            displayBins,
          });
        } else if (
          Math.abs(existing.width - rect.width) > 4 ||
          Math.abs(existing.left - rect.left) > 10
        ) {
          const fresh = new Float32Array(binCount);
          const freshDisplay = new Float32Array(binCount);
          persistedPiles.set(key, {
            width: rect.width,
            locked: false,
            opacity: 1,
            frostLevel: existing.frostLevel,
            bins: fresh,
            displayBins: freshDisplay,
          });
          existing.el = el;
          existing.visualEl = visualEl;
          existing.left = rect.left;
          existing.top = rect.top;
          existing.width = rect.width;
          existing.height = rect.height;
          existing.radius = radius;
          existing.radii = radii;
          existing.isHeader = isHeader;
          existing.isOrangeBtn = isOrangeBtn;
          existing.isSwitch = isSwitch;
          existing.isModal = isModal;
          existing.rowRank = rowRank;
          existing.locked = false;
          existing.opacity = 1;
          existing.bins = fresh;
          existing.displayBins = freshDisplay;
        } else {
          existing.el = el;
          existing.visualEl = visualEl;
          existing.left = rect.left;
          existing.top = rect.top;
          existing.height = rect.height;
          existing.radius = radius;
          existing.radii = radii;
          existing.isHeader = isHeader;
          existing.isOrangeBtn = isOrangeBtn;
          existing.isSwitch = isSwitch;
          existing.isModal = isModal;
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

    const flakeCount = Math.min(36, Math.max(18, Math.round(width / 28)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 45,
        vx: (Math.random() - 0.5) * 0.16,
        vy: 0.4 + depth * 0.78,
        r: 0.7 + depth * 1.2,
        alpha: 0.18 + depth * 0.36,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const flakes: Flake[] = Array.from({ length: flakeCount }, () => makeFlake(true));
    const scatterFlakes: Flake[] = [];

    let lastShakeAt = 0;
    const onDeviceMotion = (e: DeviceMotionEvent) => {
      if (!allowShake) return;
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

    let lastMoveCheck = 0;
    const markSurfaceTouched = (clientX: number, clientY: number) => {
      const now = performance.now();
      for (const s of surfaceMap.values()) {
        if (s.isCircle || s.isBar) continue;
        if (
          clientX >= s.left &&
          clientX <= s.left + s.width &&
          clientY >= s.top &&
          clientY <= s.top + s.height
        ) {
          lastTouchedMap.set(s.key, now);
        }
      }
    };
    const onPointerDown = (e: PointerEvent) => markSurfaceTouched(e.clientX, e.clientY);
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 140) return;
      lastMoveCheck = now;
      markSurfaceTouched(e.clientX, e.clientY);
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });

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
      const cLeft = Math.min(s.radii[0], s.width * 0.35, s.height * 0.45);
      const cRight = Math.min(s.radii[1], s.width * 0.35, s.height * 0.45);
      if (cLeft > 1 && relX < cLeft) {
        const dx = cLeft - relX;
        return s.top + (cLeft - Math.sqrt(Math.max(0, cLeft * cLeft - dx * dx)));
      }
      if (cRight > 1 && relX > s.width - cRight) {
        const dx = relX - (s.width - cRight);
        return s.top + (cRight - Math.sqrt(Math.max(0, cRight * cRight - dx * dx)));
      }
      return s.top;
    };

    const getCornerTaper = (s: SurfaceTracker, x: number): number => {
      const topR = Math.max(s.radii[0], s.radii[1]);
      const margin = Math.max(18, topR * 1.45);
      const d = Math.min(x - s.left, s.left + s.width - x);
      if (d <= 0) return 0;
      if (d >= margin) return 1;
      const t = d / margin;
      return t * t * (3 - 2 * t);
    };

    const getSnowOpacity = (s: SurfaceTracker): number => {
      if (s.isBar) return 0.8 * s.opacity;
      if (s.isButton || s.isHeader || s.isSwitch) return 0;
      const factor = maxRowRank > 0 ? Math.max(0, 1 - s.rowRank / maxRowRank) : 1;
      const base = s.isHomeTile ? 0.88 : 0.48;
      return base * factor * s.opacity;
    };

    const getFrostTargetLevel = (s: SurfaceTracker, totalSnow: number, nowMs: number): number => {
      const touchedAt = lastTouchedMap.get(s.key);
      // Recently touched/entered cards dip slightly in frost, then smoothly frost back up while untouched
      let touchFactor = 1.0;
      if (touchedAt !== undefined) {
        const ageSec = Math.max(0, (nowMs - touchedAt) / 1000);
        if (ageSec < 16) {
          touchFactor = 0.6 + 0.4 * (ageSec / 16);
        } else {
          touchFactor = Math.min(1.14, 1.0 + (ageSec - 16) * 0.005);
        }
      }
      if (s.isHomeTile) {
        const snowBoost = Math.min(0.28, totalSnow / 65);
        return Math.min(1.18, (0.82 + snowBoost) * touchFactor);
      }
      if (s.isHeader) {
        return 0.78 * touchFactor;
      }
      if (s.isOrangeBtn) {
        return 0.9 * touchFactor;
      }
      if (s.isButton || s.isSwitch) {
        return 0.8 * touchFactor;
      }
      // Secondary pages (Settings, Network, mobile & desktop): same frozen look, slightly lower opacity than Home
      return 0.9 * touchFactor;
    };

    // Cached PNG data-URLs for native CSS ::before frost (0ms scroll decalage, exact z-index layering)
    const frostUrlCache = new Map<string, string>();
    const frostedEls = new Set<HTMLElement>();

    const clearAllElementFrost = () => {
      for (const el of frostedEls) {
        if (el.isConnected) {
          delete el.dataset.adFrost;
          el.style.removeProperty('--ad-frost-img');
          el.style.removeProperty('--ad-frost-opacity');
        }
      }
      frostedEls.clear();
    };

    const getFrostDataUrl = (s: SurfaceTracker, isLight: boolean): string | null => {
      const w = Math.max(1, Math.round(s.width));
      const h = Math.max(1, Math.round(s.height));
      const maxR = Math.min(w * 0.48, h * 0.48);
      const rArr: [number, number, number, number] = [
        Math.round(Math.min(s.radii[0], maxR)),
        Math.round(Math.min(s.radii[1], maxR)),
        Math.round(Math.min(s.radii[2], maxR)),
        Math.round(Math.min(s.radii[3], maxR)),
      ];
      const spriteKey = `${s.seed}|${w}|${h}|${rArr.join(',')}|${isLight ? 1 : 0}|${s.isHomeTile ? 1 : 0}|${s.isButton ? 1 : 0}|${s.isCircle ? 1 : 0}`;
      const existing = frostUrlCache.get(spriteKey);
      if (existing) return existing;

      const spriteDpr = 1;
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(w * spriteDpr));
      off.height = Math.max(1, Math.round(h * spriteDpr));
      const octx = off.getContext('2d');
      if (!octx) return null;

      const iceRgb = isLight ? '86, 130, 188' : '225, 240, 255';
      const rand = seededRand(s.seed);

      if (s.isCircle) {
        const cx = w / 2;
        const cy = h / 2;
        const rad = Math.min(cx, cy);
        octx.beginPath();
        octx.arc(cx, cy, rad, 0, Math.PI * 2);
        octx.clip();

        // Crisp circular rim frost halo + micro-speckles around edge
        const rimGrad = octx.createRadialGradient(cx, cy, rad * 0.52, cx, cy, rad);
        rimGrad.addColorStop(0, `rgba(${iceRgb}, 0)`);
        rimGrad.addColorStop(0.65, `rgba(${iceRgb}, 0.18)`);
        rimGrad.addColorStop(1, `rgba(${iceRgb}, 0.58)`);
        octx.fillStyle = rimGrad;
        octx.fillRect(0, 0, w, h);

        for (let i = 0; i < 28; i++) {
          const ang = rand() * Math.PI * 2;
          const dist = rad * (0.66 + rand() * 0.32);
          const px = cx + Math.cos(ang) * dist;
          const py = cy + Math.sin(ang) * dist;
          const dotSize = 0.5 + rand() * 0.85;
          octx.fillStyle = `rgba(${iceRgb}, ${(0.35 + rand() * 0.55).toFixed(3)})`;
          octx.fillRect(px, py, dotSize, dotSize);
        }
      } else {
        octx.beginPath();
        if (typeof octx.roundRect === 'function') {
          octx.roundRect(0, 0, w, h, rArr);
        } else {
          octx.rect(0, 0, w, h);
        }
        octx.clip();

        const corners: Array<[number, number, number, number]> = [
          [0, 0, 1, 1],
          [w, 0, -1, 1],
          [w, h, -1, -1],
          [0, h, 1, -1],
        ];

        for (let c = 0; c < corners.length; c++) {
          const [cx, cy, dirX, dirY] = corners[c];
          const cornerWeight = 0.28 + rand() * 0.92;
          const spreadBase = s.isHomeTile ? 28 + rand() * 38 : 20 + rand() * 28;
          const maxSpread = Math.min(w * 0.48, h * 0.78, spreadBase);

          const grad = octx.createRadialGradient(cx, cy, 1, cx, cy, maxSpread);
          grad.addColorStop(0, `rgba(${iceRgb}, ${(0.66 * cornerWeight).toFixed(3)})`);
          grad.addColorStop(0.48, `rgba(${iceRgb}, ${(0.22 * cornerWeight).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${iceRgb}, 0)`);
          octx.fillStyle = grad;
          octx.fillRect(
            dirX > 0 ? cx : cx - maxSpread,
            dirY > 0 ? cy : cy - maxSpread,
            maxSpread,
            maxSpread
          );

          const dotCount = Math.round((s.isButton ? 10 : s.isHomeTile ? 32 : 20) * cornerWeight);
          for (let i = 0; i < dotCount; i++) {
            const dist = Math.pow(rand(), 1.65) * maxSpread;
            const ang = rand() * (Math.PI * 0.5);
            const px = cx + dirX * Math.cos(ang) * dist;
            const py = cy + dirY * Math.sin(ang) * dist;
            const dotSize = 0.45 + rand() * 0.8;
            const dotAlpha = cornerWeight * (0.4 + rand() * 0.75) * (1 - dist / maxSpread);
            octx.fillStyle = `rgba(${iceRgb}, ${dotAlpha.toFixed(3)})`;
            octx.fillRect(px, py, dotSize, dotSize);
          }

          if (!s.isButton && cornerWeight > 0.5) {
            octx.strokeStyle = `rgba(${iceRgb}, ${(0.48 * cornerWeight).toFixed(3)})`;
            octx.lineWidth = 0.38;
            octx.beginPath();
            const hairCount = (s.isHomeTile ? 3 : 2) + Math.floor(rand() * 3);
            for (let hIdx = 0; hIdx < hairCount; hIdx++) {
              const ang = 0.12 + rand() * 1.25;
              const len = 6 + rand() * (maxSpread * 0.45);
              const sx = cx + dirX * rand() * 6;
              const sy = cy + dirY * rand() * 6;
              octx.moveTo(sx, sy);
              octx.lineTo(sx + dirX * Math.cos(ang) * len, sy + dirY * Math.sin(ang) * len);
            }
            octx.stroke();
          }
        }
      }

      const dataUrl = off.toDataURL('image/png');
      if (frostUrlCache.size >= 60) {
        const oldestKey = frostUrlCache.keys().next().value;
        if (oldestKey) frostUrlCache.delete(oldestKey);
      }
      frostUrlCache.set(spriteKey, dataUrl);
      return dataUrl;
    };

    const applyFrostToElement = (s: SurfaceTracker, isLight: boolean) => {
      if (!snowFrostEnabled || !s.visualEl.isConnected) return;

      const lightBoost = isLight ? 1.62 : 1.0;
      let masterAlpha: number;
      if (s.isHomeTile) {
        const rowFactor = maxRowRank > 0 ? Math.max(0.52, 1 - (s.rowRank / maxRowRank) * 0.48) : 1;
        masterAlpha = Math.min(isLight ? 0.88 : 0.76, 0.58 * rowFactor * s.frostLevel * lightBoost);
      } else if (s.isCircle) {
        masterAlpha = Math.min(isLight ? 0.65 : 0.52, 0.4 * s.frostLevel * lightBoost);
      } else if (s.isModal) {
        masterAlpha = Math.min(isLight ? 0.58 : 0.44, 0.34 * s.frostLevel * lightBoost);
      } else if (s.isBar) {
        masterAlpha = Math.min(isLight ? 0.58 : 0.46, 0.34 * s.frostLevel * lightBoost);
      } else if (s.isHeader) {
        masterAlpha = Math.min(isLight ? 0.48 : 0.36, 0.26 * s.frostLevel * lightBoost);
      } else if (s.isOrangeBtn) {
        masterAlpha = Math.min(isLight ? 0.72 : 0.64, 0.5 * s.frostLevel * lightBoost);
      } else if (s.isSwitch) {
        masterAlpha = Math.min(isLight ? 0.4 : 0.3, 0.22 * s.frostLevel * lightBoost);
      } else if (s.isButton) {
        masterAlpha = Math.min(isLight ? 0.52 : 0.42, 0.32 * s.frostLevel * lightBoost);
      } else {
        masterAlpha = Math.min(isLight ? 0.72 : 0.56, 0.42 * s.frostLevel * lightBoost);
      }

      const el = s.visualEl;
      if (masterAlpha <= 0.015) {
        if (el.dataset.adFrost) {
          el.style.setProperty('--ad-frost-opacity', '0');
        }
        return;
      }

      const url = getFrostDataUrl(s, isLight);
      if (!url) return;

      if (el.dataset.adFrost !== '1') {
        if (window.getComputedStyle(el).position === 'static') {
          el.style.position = 'relative';
        }
        el.dataset.adFrost = '1';
        frostedEls.add(el);
      }
      const cssImg = `url("${url}")`;
      if (el.style.getPropertyValue('--ad-frost-img') !== cssImg) {
        el.style.setProperty('--ad-frost-img', cssImg);
      }
      const opStr = masterAlpha.toFixed(2);
      if (el.style.getPropertyValue('--ad-frost-opacity') !== opStr) {
        el.style.setProperty('--ad-frost-opacity', opStr);
      }
    };

    const refreshStaticFrost = () => {
      syncSurfaces();
      const isLight = document.documentElement.dataset.theme === 'light';
      for (const s of surfaceMap.values()) {
        applyFrostToElement(s, isLight);
      }
    };
    refreshStaticFrost();

    let mutTimer: number | null = null;
    const observer = new MutationObserver(() => {
      if (mutTimer !== null) return;
      mutTimer = window.setTimeout(() => {
        mutTimer = null;
        refreshStaticFrost();
      }, 60);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      // Throttle DOM geometry sync: 36ms during active scroll, 240ms when idle (huge CPU savings)
      const syncInterval = now - lastScrollAt < 250 ? 36 : 240;
      if (now - lastSyncAt >= syncInterval) {
        lastSyncAt = now;
        syncSurfaces();
      }

      ctx.clearRect(0, 0, width, height);

      const isLight = document.documentElement.dataset.theme === 'light';
      const flakeRgb = isLight ? '116, 152, 198' : '255, 255, 255';

      const surfaces = Array.from(surfaceMap.values()).sort((a, b) => a.top - b.top);
      for (const s of surfaces) {
        if (s.visualEl.isConnected) {
          const r = s.visualEl.getBoundingClientRect();
          s.left = r.left;
          s.top = r.top;
        }
      }
      const binSmoothRate = 1 - Math.exp(-3.4 * dt);
      const frostSmoothRate = 1 - Math.exp(-2.2 * dt);

      const drawSurface = (s: SurfaceTracker) => {
        if (s.isCircle) {
          applyFrostToElement(s, isLight);
          return;
        }
        const bins = s.bins;
        const displayBins = s.displayBins;
        let firstNonZero = -1;
        let lastNonZero = -1;
        let totalSnow = 0;

        // Gentle lateral spreading so snow stretches smoothly from the sides
        if (!s.locked && bins.length > 2) {
          const spread = 0.24 * dt;
          for (let i = 1; i < bins.length - 1; i++) {
            if (bins[i] > 0.08) {
              const share = bins[i] * spread;
              bins[i - 1] = Math.min(MAX_PILE_PX, bins[i - 1] + share * 0.45);
              bins[i + 1] = Math.min(MAX_PILE_PX, bins[i + 1] + share * 0.45);
              bins[i] = Math.max(0, bins[i] - share * 0.9);
            }
          }
        }

        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 0) {
            bins[i] = Math.max(0, bins[i] - BASE_MELT_PER_SEC * dt);
          }
          // Smooth continuous interpolation so snow never jumps or shrinks in steps
          displayBins[i] += (bins[i] - displayBins[i]) * binSmoothRate;
          if (displayBins[i] < 0.004 && bins[i] === 0) displayBins[i] = 0;
          totalSnow += displayBins[i];
          if (displayBins[i] >= 0.025) {
            if (firstNonZero === -1) firstNonZero = i;
            lastNonZero = i;
          }
        }

        if (s.locked) {
          s.opacity = Math.max(0, s.opacity - 0.004 * dt);
          if (s.opacity <= 0.04) {
            bins.fill(0);
            displayBins.fill(0);
            s.locked = false;
            s.opacity = 1;
          }
        } else {
          s.opacity = Math.min(1, s.opacity + 0.15 * dt);
        }

        const frostTarget = getFrostTargetLevel(s, totalSnow, now);
        s.frostLevel += (frostTarget - s.frostLevel) * frostSmoothRate;

        const saved = persistedPiles.get(s.key);
        if (saved) {
          saved.locked = s.locked;
          saved.opacity = s.opacity;
          saved.frostLevel = s.frostLevel;
        }

        applyFrostToElement(s, isLight);

        const isScrollContent = !s.isHeader && !s.isBar && !s.isCircle && !s.isModal;
        if (isScrollContent && contentBottom > contentTop) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, contentTop, width, contentBottom - contentTop);
          ctx.clip();
        }

        const snowAlpha = getSnowOpacity(s);
        if (allowStacking && snowAlpha > 0.01 && firstNonZero !== -1 && !s.isButton && !s.isHeader && !s.isSwitch && !s.isModal) {
          // Smooth 3D snow drifts along top edge with slippery corner taper
          let i = firstNonZero;
          while (i <= lastNonZero) {
            if (displayBins[i] < 0.025) {
              i++;
              continue;
            }
            const segStart = i;
            let peakInSeg = 0;
            while (i <= lastNonZero && displayBins[i] >= 0.025) {
              if (displayBins[i] > peakInSeg) peakInSeg = displayBins[i];
              i++;
            }
            const segEnd = i - 1;

            const topPts: Array<[number, number]> = [];
            const botPts: Array<[number, number]> = [];
            const lx = Math.max(s.left + 2, s.left + segStart * BIN_PX);
            const ly = getSurfaceTopAt(s, lx);
            if (ly !== null) {
              topPts.push([lx, ly]);
              botPts.push([lx, ly + 0.35]);
            }
            for (let j = segStart; j <= segEnd; j++) {
              const px = Math.min(
                s.left + s.width - 2,
                Math.max(s.left + 2, s.left + j * BIN_PX + BIN_PX * 0.5)
              );
              const sy = getSurfaceTopAt(s, px);
              if (sy === null) continue;
              const h = displayBins[j] * getCornerTaper(s, px);
              topPts.push([px, sy - h]);
              botPts.push([px, sy + 0.65]);
            }
            const rx = Math.min(s.left + s.width - 2, s.left + (segEnd + 1) * BIN_PX);
            const ry = getSurfaceTopAt(s, rx);
            if (ry !== null) {
              topPts.push([rx, ry]);
              botPts.push([rx, ry + 0.35]);
            }

            if (topPts.length >= 3) {
              const growthFactor = Math.min(1, peakInSeg / 1.6);
              const depthRatio = Math.min(1, peakInSeg / MAX_PILE_PX);
              const patchAlpha = snowAlpha * (0.08 + 0.92 * growthFactor);
              const segTop = s.top - Math.max(1.8, peakInSeg);

              // 1. Soft contact drop-shadow cast onto the card edge beneath the snow lip
              const shadowDepth = 1.6 + depthRatio * 2.6;
              ctx.beginPath();
              ctx.moveTo(botPts[0][0], botPts[0][1] - 0.15);
              for (let k = 1; k < botPts.length; k++) {
                ctx.lineTo(botPts[k][0], botPts[k][1] - 0.15);
              }
              for (let k = botPts.length - 1; k >= 0; k--) {
                const edgeFade = k === 0 || k === botPts.length - 1 ? 0.25 : 1;
                ctx.lineTo(botPts[k][0], botPts[k][1] + shadowDepth * edgeFade);
              }
              ctx.closePath();
              const castGrad = ctx.createLinearGradient(0, s.top, 0, s.top + shadowDepth + 0.8);
              const castAlpha = patchAlpha * (0.18 + depthRatio * 0.26);
              if (isLight) {
                castGrad.addColorStop(0, `rgba(28, 56, 98, ${Math.min(0.42, castAlpha * 1.15).toFixed(2)})`);
                castGrad.addColorStop(0.55, `rgba(42, 74, 120, ${Math.min(0.18, castAlpha * 0.45).toFixed(2)})`);
                castGrad.addColorStop(1, 'rgba(42, 74, 120, 0)');
              } else {
                castGrad.addColorStop(0, `rgba(4, 10, 22, ${Math.min(0.56, castAlpha * 1.35).toFixed(2)})`);
                castGrad.addColorStop(0.55, `rgba(10, 20, 40, ${Math.min(0.24, castAlpha * 0.5).toFixed(2)})`);
                castGrad.addColorStop(1, 'rgba(10, 20, 40, 0)');
              }
              ctx.fillStyle = castGrad;
              ctx.fill();

              // 2. Main 3D volumetric snow drift body
              const traceDriftTop = () => {
                ctx.moveTo(topPts[0][0], topPts[0][1]);
                for (let k = 1; k < topPts.length - 1; k++) {
                  const mx = (topPts[k][0] + topPts[k + 1][0]) * 0.5;
                  const my = (topPts[k][1] + topPts[k + 1][1]) * 0.5;
                  ctx.quadraticCurveTo(topPts[k][0], topPts[k][1], mx, my);
                }
                const lastTop = topPts[topPts.length - 1];
                ctx.lineTo(lastTop[0], lastTop[1]);
              };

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

              const snowGrad = ctx.createLinearGradient(0, segTop, 0, s.top + 1.1);
              if (isLight) {
                snowGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.98, patchAlpha * 1.08).toFixed(2)})`);
                snowGrad.addColorStop(0.42, `rgba(232, 243, 255, ${Math.min(0.96, patchAlpha * 1.02).toFixed(2)})`);
                snowGrad.addColorStop(0.78, `rgba(154, 188, 226, ${Math.min(0.94, patchAlpha * 0.96).toFixed(2)})`);
                snowGrad.addColorStop(1, `rgba(94, 134, 184, ${Math.min(0.92, patchAlpha * 0.94).toFixed(2)})`);
              } else {
                snowGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.98, patchAlpha * 1.04).toFixed(2)})`);
                snowGrad.addColorStop(0.4, `rgba(234, 244, 255, ${(patchAlpha * 0.96).toFixed(2)})`);
                snowGrad.addColorStop(0.76, `rgba(164, 194, 228, ${(patchAlpha * 0.9).toFixed(2)})`);
                snowGrad.addColorStop(1, `rgba(104, 138, 182, ${(patchAlpha * 0.88).toFixed(2)})`);
              }
              ctx.fillStyle = snowGrad;
              ctx.fill();

              // 3. Subtle underside occlusion rim + crisp sunlit 3D crest highlight
              if (peakInSeg >= 0.75) {
                ctx.beginPath();
                ctx.moveTo(botPts[0][0], botPts[0][1] - 0.1);
                for (let k = 1; k < botPts.length; k++) {
                  ctx.lineTo(botPts[k][0], botPts[k][1] - 0.1);
                }
                ctx.lineWidth = 0.85 + depthRatio * 0.45;
                ctx.lineCap = 'round';
                ctx.strokeStyle = isLight
                  ? `rgba(74, 114, 166, ${(patchAlpha * (0.28 + depthRatio * 0.24)).toFixed(2)})`
                  : `rgba(76, 110, 156, ${(patchAlpha * (0.34 + depthRatio * 0.26)).toFixed(2)})`;
                ctx.stroke();

                ctx.beginPath();
                traceDriftTop();
                ctx.lineWidth = 0.85;
                ctx.lineCap = 'round';
                ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.92, patchAlpha * (0.52 + depthRatio * 0.36)).toFixed(2)})`;
                ctx.stroke();
              }
            }
          }
        }

        if (isScrollContent && contentBottom > contentTop) {
          ctx.restore();
        }
      };

      // Draw snow drifts for all visible surfaces (frost lives inside each element's own GPU layer!)
      for (const s of surfaces) {
        drawSurface(s);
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
        const drawAlpha = isLight ? Math.min(0.86, f.alpha * 1.38) : f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${flakeRgb}, ${drawAlpha.toFixed(2)})`;
        ctx.fill();
      }

      // Falling flakes
      if (snowFallingEnabled) for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.phase += dt * 1.4;
        const wind = Math.sin(f.phase) * 0.22;
        const prevY = f.y;
        f.x += (f.vx + wind) * (dt * 60);
        f.y += f.vy * (dt * 60);

        if (f.x < -10) f.x = width + 8;
        if (f.x > width + 10) f.x = -8;

        let hitHandled = false;
        if (allowStacking) for (const s of surfaces) {
          if (s.isButton || s.isHeader || s.isSwitch) continue;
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
            const cornerMargin = Math.max(16, s.radius * 1.15);
            const onCorner = relX < cornerMargin || relX > s.width - cornerMargin;
            if (onCorner || s.locked || s.bins[binIdx] >= MAX_PILE_PX) {
              const dir = relX < s.width / 2 ? -1 : 1;
              f.x += dir * 2.2;
              f.y = surfY + 1.5;
              f.vx = dir * 0.6;
            } else {
              const add = 0.18 + f.r * 0.12;
              const weights = [0.06, 0.14, 0.28, 0.48, 0.72, 0.92, 1.0, 0.92, 0.72, 0.48, 0.28, 0.14, 0.06];
              for (let offset = -6; offset <= 6; offset++) {
                const idx = binIdx + offset;
                if (idx >= 0 && idx < s.bins.length) {
                  s.bins[idx] = Math.min(MAX_PILE_PX, s.bins[idx] + add * weights[offset + 6]);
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

        const drawAlpha = isLight ? Math.min(0.84, f.alpha * 1.38) : f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${flakeRgb}, ${drawAlpha.toFixed(2)})`;
        ctx.fill();
      }

      if (!document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (!document.hidden && snowFallingEnabled) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (mutTimer !== null) window.clearTimeout(mutTimer);
      observer.disconnect();
      clearAllElementFrost();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', onAnyScroll, true);
      window.removeEventListener('devicemotion', onDeviceMotion);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [enabled, snowFrostEnabled, snowFallingEnabled, snow3dDepthEnabled, snowShakeEnabled]);

  if (!enabled || (!snowFrostEnabled && !snowFallingEnabled)) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 ${snow3dDepthEnabled ? 'z-[35]' : 'z-[5]'}`}
    />
  );
};
