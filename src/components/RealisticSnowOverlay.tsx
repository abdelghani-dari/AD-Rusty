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
  isInput: boolean;
  rowRank: number;
  locked: boolean;
  opacity: number;
  frostLevel: number;
  lastCapSig: number;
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
    // Cap canvas DPR to 1 for ultra-lite mobile/desktop GPU fill rate (zero lag)
    const dpr = 1;
    const TARGET_FRAME_MS = 33; // ~30fps smooth lightweight drift

    let lastSyncAt = 0;
    let lastFrostApplyAt = 0;
    let lastSnowCapApplyAt = 0;
    let lastDrawAt = 0;
    let rectsDirty = true;
    let cachedIsLight = document.documentElement.dataset.theme === 'light';
    let contentTop = 0;
    let contentBottom = height;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastSyncAt = 0;
      rectsDirty = true;
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let scrollRafPending = false;
    const onAnyScroll = () => {
      rectsDirty = true;
      if (!scrollRafPending) {
        scrollRafPending = true;
        window.requestAnimationFrame(() => {
          scrollRafPending = false;
          updateSurfacePositionsOnly();
        });
      }
    };
    window.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });

    const surfaceMap = new Map<string, SurfaceTracker>();
    const radiiCache = new WeakMap<HTMLElement, CornerRadii>();
    let sortedSurfaces: SurfaceTracker[] = [];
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
      (el.dataset.snowFrost === 'input' ? 'chat-composer-input' : '') ||
      `${isHeader ? 'hdr' : isSwitch ? 'sw' : isButton ? 'btn' : 'card'}-${idx}-${Math.round(rect.left)}-${Math.round(rect.width)}`;

    const updateSurfacePositionsOnly = () => {
      if (!rectsDirty) return;
      rectsDirty = false;
      for (const s of sortedSurfaces) {
        if (s.visualEl.isConnected) {
          const r = s.visualEl.getBoundingClientRect();
          s.left = r.left;
          s.top = r.top;
          if (s.isHeader && r.bottom > contentTop && r.top < height * 0.3) {
            contentTop = r.bottom;
          }
          if (s.isBar && r.top < contentBottom && r.top > height * 0.5) {
            contentBottom = r.top;
          }
        }
      }
    };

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
        isInput: boolean;
      }> = [];

      circleExcludeSpan = null;
      contentTop = 0;
      contentBottom = height;

      const seenVisualEls = new WeakSet<HTMLElement>();
      els.forEach((el, idx) => {
        const visualEl =
          el.dataset.toolTile && el.firstElementChild instanceof HTMLElement
            ? el.firstElementChild
            : el;
        // Prevent duplicate snow/frost layers on nested elements
        if (seenVisualEls.has(visualEl)) return;
        seenVisualEls.add(visualEl);
        const rect = visualEl.getBoundingClientRect();
        if (rect.width < 28 || rect.height < 18 || rect.bottom < 0 || rect.top > height) {
          return;
        }
        const isCircle = el.dataset.snowSurface === 'circle';
        const isBar = el.dataset.snowSurface === 'bar';
        const isInput = el.dataset.snowFrost === 'input';
        const isModal = Boolean(el.dataset.snowModal) || Boolean(el.closest('[data-snow-modal], [role="dialog"]'));
        const isHomeTile = Boolean(el.dataset.toolTile);
        const isHeader =
          (el.classList.contains('app-header') || Boolean(el.closest('header, nav, .app-header'))) && !isBar;
        const isSwitch = el.getAttribute('role') === 'switch';
        const isOrangeBtn = el.classList.contains('btn-primary-rust');
        const isButton =
          isOrangeBtn ||
          el.classList.contains('btn-specular') ||
          el.dataset.snowFrost === 'btn' ||
          el.dataset.snowFrost === 'tab';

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
          isInput,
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
          isInput,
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
            ? 0.88
            : isHeader || isModal
              ? 0.84
              : isButton
                ? 0.84
                : isSwitch
                  ? 0.8
                  : 0.92;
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
            isInput,
            rowRank,
            locked,
            opacity,
            frostLevel,
            lastCapSig: -1,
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
          existing.isInput = isInput;
          existing.rowRank = rowRank;
          existing.locked = false;
          existing.opacity = 1;
          existing.lastCapSig = -1;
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
          existing.isInput = isInput;
          existing.rowRank = rowRank;
        }
      }

      for (const k of Array.from(surfaceMap.keys())) {
        if (!activeKeys.has(k)) {
          surfaceMap.delete(k);
        }
      }
      sortedSurfaces = Array.from(surfaceMap.values()).sort((a, b) => a.top - b.top);
      rectsDirty = false;
    };

    syncSurfaces();

    // Ultra-lightweight flake count with a slightly livelier gentle fall
    const flakeCount = Math.min(22, Math.max(12, Math.round(width / 56)));
    const makeFlake = (randomY: boolean): Flake => {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -8 - Math.random() * 45,
        vx: (Math.random() - 0.5) * 0.11,
        vy: 0.25 + depth * 0.42, // Gently livelier calm drift
        r: 0.75 + depth * 1.15,
        alpha: 0.24 + depth * 0.38,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const flakes: Flake[] = Array.from({ length: flakeCount }, () => makeFlake(true));
    const scatterFlakes: Flake[] = [];

    let lastShakeAt = 0;
    const triggerShakeScatter = (boost = 1) => {
      if (!allowShake) return;
      const now = performance.now();
      if (now - lastShakeAt < 220) return;
      lastShakeAt = now;
      updateSurfacePositionsOnly();
      for (const s of surfaceMap.values()) {
        if (s.isCircle || s.isButton || s.isHeader || s.isSwitch || s.isModal) continue;
        s.locked = false;
        let hadSnow = false;
        for (let i = 0; i < s.bins.length; i++) {
          const amt = Math.max(s.bins[i], s.displayBins[i]);
          if (amt > 0.14) {
            hadSnow = true;
            const shed = amt * (0.68 * boost);
            s.bins[i] = Math.max(0, s.bins[i] - shed);
            s.displayBins[i] = Math.max(0, s.displayBins[i] - shed * 0.72);
            if (Math.random() < 0.45 && scatterFlakes.length < 64) {
              scatterFlakes.push({
                x: s.left + i * BIN_PX + BIN_PX * 0.5,
                y: s.top + Math.min(4, amt * 0.5),
                vx: (Math.random() - 0.5) * 3.1 * boost,
                vy: (-0.85 - Math.random() * 1.1) * boost,
                r: 1.0 + Math.random() * 1.6,
                alpha: 0.62 + Math.random() * 0.34,
                phase: Math.random() * Math.PI * 2,
                fromShake: true,
              });
            }
          }
        }
        if (hadSnow) {
          s.lastCapSig = -1;
          applySnowCapToElement(s, cachedIsLight);
          const saved = persistedPiles.get(s.key);
          if (saved) saved.locked = false;
        }
      }
    };

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      if (!allowShake) return;
      const acc = e.acceleration || e.accelerationIncludingGravity;
      if (!acc) return;
      const mag = Math.abs(acc.x || 0) + Math.abs(acc.y || 0) + Math.abs(acc.z || 0);
      const threshold = e.acceleration ? 13.5 : 23.5;
      if (mag > threshold) {
        triggerShakeScatter(1.08);
      }
    };
    window.addEventListener('devicemotion', onDeviceMotion);

    let lastMoveCheck = 0;
    let lastMouseX = 0;
    let lastMouseDir = 0;
    let shakeReversals = 0;
    let shakeWindowStart = 0;
    const markSurfaceTouched = (clientX: number, clientY: number) => {
      const now = performance.now();
      for (const s of sortedSurfaces) {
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
      if (allowShake && e.pointerType === 'mouse') {
        const dx = e.clientX - lastMouseX;
        if (Math.abs(dx) > 28) {
          const dir = dx > 0 ? 1 : -1;
          if (lastMouseDir !== 0 && dir !== lastMouseDir) {
            if (now - shakeWindowStart > 440) {
              shakeWindowStart = now;
              shakeReversals = 1;
            } else {
              shakeReversals += 1;
              if (shakeReversals >= 3) {
                shakeReversals = 0;
                triggerShakeScatter(1.0);
              }
            }
          }
          lastMouseDir = dir;
          lastMouseX = e.clientX;
        }
      }
      if (now - lastMoveCheck < 260) return;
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
      if (s.isBar) return 0.82 * s.opacity;
      if (s.isInput) return 0.86 * s.opacity;
      if (s.isButton || s.isHeader || s.isSwitch || s.isModal) return 0;
      const factor = maxRowRank > 0 ? Math.max(0.28, 1 - (s.rowRank / maxRowRank) * 0.72) : 1;
      const base = s.isHomeTile ? 0.92 : 0.72;
      return base * factor * s.opacity;
    };

    const getFrostTargetLevel = (s: SurfaceTracker, totalSnow: number, nowMs: number): number => {
      const touchedAt = lastTouchedMap.get(s.key);
      let touchFactor = 1.0;
      if (touchedAt !== undefined) {
        const ageSec = Math.max(0, (nowMs - touchedAt) / 1000);
        if (ageSec < 16) {
          touchFactor = 0.65 + 0.35 * (ageSec / 16);
        } else {
          touchFactor = Math.min(1.16, 1.0 + (ageSec - 16) * 0.005);
        }
      }
      if (s.isHomeTile) {
        const snowBoost = Math.min(0.28, totalSnow / 65);
        return Math.min(1.2, (0.86 + snowBoost) * touchFactor);
      }
      if (s.isHeader) {
        return 0.82 * touchFactor;
      }
      if (s.isOrangeBtn) {
        return 0.92 * touchFactor;
      }
      if (s.isButton || s.isSwitch) {
        return 0.82 * touchFactor;
      }
      return 0.94 * touchFactor;
    };

    // Cached PNG data-URLs for native CSS ::before frost & ::after 3D snow caps (0ms scroll lag, native z-index!)
    const frostUrlCache = new Map<string, string>();
    const frostedEls = new Set<HTMLElement>();
    const snowCappedEls = new Set<HTMLElement>();

    const clearAllElementFrost = () => {
      for (const el of frostedEls) {
        if (el.isConnected) {
          delete el.dataset.adFrost;
          el.style.removeProperty('--ad-frost-img');
          el.style.removeProperty('--ad-frost-opacity');
        }
      }
      frostedEls.clear();
      for (const el of snowCappedEls) {
        if (el.isConnected) {
          delete el.dataset.adSnowCap;
          el.style.removeProperty('--ad-snow-cap-img');
          el.style.removeProperty('--ad-snow-cap-h');
          el.style.removeProperty('--ad-snow-cap-opacity');
          el.style.removeProperty('--ad-snow-cap-scale');
        }
      }
      snowCappedEls.clear();
    };

    const applySnowCapToElement = (s: SurfaceTracker, isLight: boolean) => {
      const el = s.visualEl;
      if (!el.isConnected) return;
      const eligible =
        allowStacking &&
        !s.isCircle &&
        !s.isBar &&
        !s.isButton &&
        !s.isHeader &&
        !s.isSwitch &&
        !s.isModal;

      const snowAlpha = eligible ? getSnowOpacity(s) : 0;
      const displayBins = s.displayBins;
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < displayBins.length; i++) {
        const v = displayBins[i];
        if (v > peak) peak = v;
        sum += v;
      }

      if (!eligible || snowAlpha <= 0.015 || peak < 0.07) {
        if (el.dataset.adSnowCap) {
          el.style.setProperty('--ad-snow-cap-opacity', '0');
          el.style.setProperty('--ad-snow-cap-scale', '0.25');
        }
        s.lastCapSig = 0;
        return;
      }

      // Quantized signature avoids redrawing unchanged snow caps (keeps CPU/RAM near zero!)
      const sig =
        Math.round(sum * 14) +
        Math.round(snowAlpha * 32) * 100000 +
        (isLight ? 1 : 0) * 10000000;
      if (sig === s.lastCapSig) return;
      s.lastCapSig = sig;

      const w = Math.max(24, Math.round(s.width));
      const capH = 18;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = capH;
      const octx = off.getContext('2d');
      if (!octx) return;

      // 3-pass Gaussian smoothing over displayBins for soft, organic snow pillows (never stepped or flat)
      const n = displayBins.length;
      let smooth = new Float32Array(displayBins);
      const scratch = new Float32Array(n);
      for (let pass = 0; pass < 3; pass++) {
        for (let j = 0; j < n; j++) {
          const prev = smooth[j > 0 ? j - 1 : j];
          const cur = smooth[j];
          const next = smooth[j < n - 1 ? j + 1 : j];
          scratch[j] = prev * 0.25 + cur * 0.5 + next * 0.25;
        }
        smooth.set(scratch);
      }

      const depthRatio = Math.min(1, peak / MAX_PILE_PX);
      const topRLeft = Math.min(s.radii[0], w * 0.28, 28);
      const topRRight = Math.min(s.radii[1], w * 0.28, 28);
      const margin = Math.max(18, Math.max(topRLeft, topRRight) * 1.35);

      const pts: Array<[number, number]> = [];
      for (let j = 0; j < n; j++) {
        const px = Math.min(w - 1, Math.max(1, j * BIN_PX + BIN_PX * 0.5));
        const edgeDist = Math.min(px, w - px);
        const rawT = Math.min(1, edgeDist / margin);
        // Smooth cosine-squared edge taper so snow ends always feather organically into the card
        const taper = rawT >= 1 ? 1 : Math.pow(Math.sin(rawT * Math.PI * 0.5), 1.65);
        // Gentle organic pillow modulation so low snow still reads as natural puffs rather than a straight bar
        const ripple = 0.88 + 0.12 * Math.sin(j * 0.65 + (s.seed % 17));
        const thickness = Math.min(capH - 5.5, smooth[j] * 1.05 * taper * ripple);
        pts.push([px, thickness]);
      }
      if (pts.length < 3) return;

      const traceDriftPath = (yOffset: number, scaleH: number) => {
        octx.beginPath();
        octx.moveTo(pts[0][0], 0);
        octx.lineTo(pts[0][0], Math.max(0, pts[0][1] * scaleH + yOffset));
        for (let k = 1; k < pts.length - 1; k++) {
          const x1 = pts[k][0];
          const y1 = Math.max(0, pts[k][1] * scaleH + yOffset);
          const x2 = pts[k + 1][0];
          const y2 = Math.max(0, pts[k + 1][1] * scaleH + yOffset);
          octx.quadraticCurveTo(x1, y1, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
        }
        const last = pts[pts.length - 1];
        octx.lineTo(last[0], Math.max(0, last[1] * scaleH + yOffset));
        octx.lineTo(last[0], 0);
        octx.closePath();
      };

      // 1. Multi-layer soft 3D contact shadow cast gently beneath the snow cushion
      const shadowSteps: Array<[number, number]> = [
        [3.8 + depthRatio * 1.6, isLight ? 0.1 : 0.18],
        [2.1 + depthRatio * 0.9, isLight ? 0.16 : 0.28],
      ];
      for (const [offY, alpha] of shadowSteps) {
        traceDriftPath(offY, 1.02);
        octx.fillStyle = isLight
          ? `rgba(38, 78, 136, ${alpha.toFixed(2)})`
          : `rgba(4, 10, 22, ${alpha.toFixed(2)})`;
        octx.fill();
      }

      // 2. Soft outer frosty halo around snow mound so edges feel velvety, never razor sharp
      traceDriftPath(0.85, 1.04);
      octx.fillStyle = isLight ? 'rgba(186, 214, 246, 0.42)' : 'rgba(216, 234, 255, 0.24)';
      octx.fill();

      // 3. Sculpted 3D organic snow pillow body
      traceDriftPath(0, 1.0);
      const bodyGrad = octx.createLinearGradient(0, 0, 0, Math.max(5.5, peak + 2.5));
      if (isLight) {
        bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        bodyGrad.addColorStop(0.42, 'rgba(232, 243, 255, 0.95)');
        bodyGrad.addColorStop(0.78, 'rgba(154, 190, 232, 0.88)');
        bodyGrad.addColorStop(1, 'rgba(96, 140, 194, 0.72)');
      } else {
        bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
        bodyGrad.addColorStop(0.42, 'rgba(234, 244, 255, 0.9)');
        bodyGrad.addColorStop(0.78, 'rgba(164, 196, 230, 0.78)');
        bodyGrad.addColorStop(1, 'rgba(104, 140, 184, 0.56)');
      }
      octx.fillStyle = bodyGrad;
      octx.fill();

      // 4. Soft sunlit inner snow ridge following the organic mound contour (no flat straight line!)
      traceDriftPath(0, 0.52);
      const sheenGrad = octx.createLinearGradient(0, 0, 0, Math.max(3, peak * 0.55));
      sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
      sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      octx.fillStyle = sheenGrad;
      octx.fill();

      // 5. Horizontal feathered alpha mask so left & right ends dissolve softly into card corners
      octx.globalCompositeOperation = 'destination-in';
      const edgeMask = octx.createLinearGradient(0, 0, w, 0);
      const edgeStop = Math.min(0.18, Math.max(0.05, margin / w));
      edgeMask.addColorStop(0, 'rgba(255,255,255,0)');
      edgeMask.addColorStop(edgeStop * 0.55, 'rgba(255,255,255,0.55)');
      edgeMask.addColorStop(edgeStop, 'rgba(255,255,255,1)');
      edgeMask.addColorStop(1 - edgeStop, 'rgba(255,255,255,1)');
      edgeMask.addColorStop(1 - edgeStop * 0.55, 'rgba(255,255,255,0.55)');
      edgeMask.addColorStop(1, 'rgba(255,255,255,0)');
      octx.fillStyle = edgeMask;
      octx.fillRect(0, 0, w, capH);
      octx.globalCompositeOperation = 'source-over';

      const dataUrl = off.toDataURL('image/png');
      if (el.dataset.adSnowCap !== '1') {
        if (window.getComputedStyle(el).position === 'static') {
          el.style.position = 'relative';
        }
        el.dataset.adSnowCap = '1';
        snowCappedEls.add(el);
      }
      const scaleVal = Math.min(1, 0.58 + (peak / 2.2) * 0.42);
      el.style.setProperty('--ad-snow-cap-img', `url("${dataUrl}")`);
      el.style.setProperty('--ad-snow-cap-h', `${capH}px`);
      el.style.setProperty('--ad-snow-cap-scale', scaleVal.toFixed(2));
      el.style.setProperty('--ad-snow-cap-opacity', Math.min(0.95, snowAlpha).toFixed(2));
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
      const isInput = s.el.dataset.snowFrost === 'input';
      const spriteKey = `${s.seed}|${w}|${h}|${rArr.join(',')}|${isLight ? 1 : 0}|${s.isHomeTile ? 1 : 0}|${s.isButton ? 1 : 0}|${s.isCircle ? 1 : 0}|${isInput ? 1 : 0}`;
      const existing = frostUrlCache.get(spriteKey);
      if (existing) return existing;

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      if (!octx) return null;

      // Stronger glacial steel-blue frost pigment in Light mode so ice clearly reads on bright surfaces
      const iceRgb = isLight ? '52, 104, 174' : '225, 240, 255';
      const glintRgb = isLight ? '196, 226, 255' : '255, 255, 255';
      const rand = seededRand(s.seed);

      if (s.isCircle) {
        const cx = w / 2;
        const cy = h / 2;
        const rad = Math.min(cx, cy);
        octx.beginPath();
        octx.arc(cx, cy, rad, 0, Math.PI * 2);
        octx.clip();

        const rimGrad = octx.createRadialGradient(cx, cy, rad * 0.48, cx, cy, rad);
        rimGrad.addColorStop(0, `rgba(${iceRgb}, 0)`);
        rimGrad.addColorStop(0.62, `rgba(${iceRgb}, ${isLight ? 0.28 : 0.18})`);
        rimGrad.addColorStop(1, `rgba(${iceRgb}, ${isLight ? 0.78 : 0.58})`);
        octx.fillStyle = rimGrad;
        octx.fillRect(0, 0, w, h);

        for (let i = 0; i < 22; i++) {
          const ang = rand() * Math.PI * 2;
          const dist = rad * (0.64 + rand() * 0.34);
          const px = cx + Math.cos(ang) * dist;
          const py = cy + Math.sin(ang) * dist;
          const dotSize = 0.6 + rand() * 0.9;
          octx.fillStyle = `rgba(${iceRgb}, ${(isLight ? 0.48 + rand() * 0.48 : 0.35 + rand() * 0.55).toFixed(3)})`;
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

        // Crisp glacial frosted inner rim in Light mode (gives unmistakable ice edge on bright surfaces)
        if (isLight) {
          octx.strokeStyle = `rgba(${iceRgb}, ${isInput ? 0.42 : 0.46})`;
          octx.lineWidth = 1.6;
          octx.stroke();
        }

        const corners: Array<[number, number, number, number]> = [
          [0, 0, 1, 1],
          [w, 0, -1, 1],
          [w, h, -1, -1],
          [0, h, 1, -1],
        ];

        for (let c = 0; c < corners.length; c++) {
          const [cx, cy, dirX, dirY] = corners[c];
          const cornerWeight = (isLight ? 0.42 : 0.28) + rand() * (isLight ? 0.85 : 0.92);
          const spreadBase = isInput
            ? 18 + rand() * 16
            : s.isHomeTile
              ? 30 + rand() * 40
              : 22 + rand() * 30;
          const maxSpread = Math.min(w * 0.48, h * 0.82, spreadBase);

          const grad = octx.createRadialGradient(cx, cy, 1, cx, cy, maxSpread);
          grad.addColorStop(0, `rgba(${iceRgb}, ${Math.min(0.92, (isLight ? 0.82 : 0.66) * cornerWeight).toFixed(3)})`);
          grad.addColorStop(0.48, `rgba(${iceRgb}, ${Math.min(0.45, (isLight ? 0.34 : 0.22) * cornerWeight).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${iceRgb}, 0)`);
          octx.fillStyle = grad;
          octx.fillRect(
            dirX > 0 ? cx : cx - maxSpread,
            dirY > 0 ? cy : cy - maxSpread,
            maxSpread,
            maxSpread
          );

          const dotCount = Math.round((s.isButton || isInput ? 12 : s.isHomeTile ? 28 : 18) * cornerWeight);
          for (let i = 0; i < dotCount; i++) {
            const dist = Math.pow(rand(), 1.6) * maxSpread;
            const ang = rand() * (Math.PI * 0.5);
            const px = cx + dirX * Math.cos(ang) * dist;
            const py = cy + dirY * Math.sin(ang) * dist;
            const dotSize = (isLight ? 0.65 : 0.45) + rand() * 0.85;
            const dotAlpha = Math.min(0.95, cornerWeight * (isLight ? 0.56 + rand() * 0.55 : 0.4 + rand() * 0.75) * (1 - dist / maxSpread));
            octx.fillStyle = `rgba(${i % 4 === 0 ? glintRgb : iceRgb}, ${dotAlpha.toFixed(3)})`;
            octx.fillRect(px, py, dotSize, dotSize);
          }

          if (!s.isButton && cornerWeight > 0.48) {
            octx.strokeStyle = `rgba(${iceRgb}, ${Math.min(0.84, (isLight ? 0.68 : 0.48) * cornerWeight).toFixed(3)})`;
            octx.lineWidth = isLight ? 0.62 : 0.38;
            octx.beginPath();
            const hairCount = (s.isHomeTile ? 3 : 2) + Math.floor(rand() * 3);
            for (let hIdx = 0; hIdx < hairCount; hIdx++) {
              const ang = 0.12 + rand() * 1.25;
              const len = 6 + rand() * (maxSpread * 0.48);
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
      if (frostUrlCache.size >= 64) {
        const oldestKey = frostUrlCache.keys().next().value;
        if (oldestKey) frostUrlCache.delete(oldestKey);
      }
      frostUrlCache.set(spriteKey, dataUrl);
      return dataUrl;
    };

    const applyFrostToElement = (s: SurfaceTracker, isLight: boolean) => {
      if (!snowFrostEnabled || !s.visualEl.isConnected) return;

      const isInput = s.isInput;
      const isFrostCard = s.el.dataset.snowFrost === 'card';
      const isFrostRow = s.el.dataset.snowFrost === 'row';
      const lightBoost = isLight ? 2.05 : 1.0;
      let masterAlpha: number;
      if (s.isHomeTile) {
        const rowFactor = maxRowRank > 0 ? Math.max(0.56, 1 - (s.rowRank / maxRowRank) * 0.44) : 1;
        masterAlpha = Math.min(isLight ? 0.96 : 0.78, 0.6 * rowFactor * s.frostLevel * lightBoost);
      } else if (isFrostCard) {
        masterAlpha = Math.min(isLight ? 0.92 : 0.66, 0.52 * s.frostLevel * lightBoost);
      } else if (isFrostRow) {
        masterAlpha = Math.min(isLight ? 0.76 : 0.46, 0.34 * s.frostLevel * lightBoost);
      } else if (isInput) {
        masterAlpha = Math.min(isLight ? 0.84 : 0.64, 0.46 * s.frostLevel * lightBoost);
      } else if (s.isCircle) {
        masterAlpha = Math.min(isLight ? 0.78 : 0.54, 0.42 * s.frostLevel * lightBoost);
      } else if (s.isModal) {
        masterAlpha = Math.min(isLight ? 0.78 : 0.52, 0.42 * s.frostLevel * lightBoost);
      } else if (s.isBar) {
        masterAlpha = Math.min(isLight ? 0.76 : 0.48, 0.36 * s.frostLevel * lightBoost);
      } else if (s.isHeader) {
        masterAlpha = Math.min(isLight ? 0.66 : 0.38, 0.28 * s.frostLevel * lightBoost);
      } else if (s.isOrangeBtn) {
        masterAlpha = Math.min(isLight ? 0.84 : 0.66, 0.52 * s.frostLevel * lightBoost);
      } else if (s.isSwitch) {
        masterAlpha = Math.min(isLight ? 0.56 : 0.32, 0.24 * s.frostLevel * lightBoost);
      } else if (s.isButton) {
        masterAlpha = Math.min(isLight ? 0.68 : 0.44, 0.34 * s.frostLevel * lightBoost);
      } else {
        masterAlpha = Math.min(isLight ? 0.88 : 0.58, 0.44 * s.frostLevel * lightBoost);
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
      cachedIsLight = document.documentElement.dataset.theme === 'light';
      lastFrostApplyAt = performance.now();
      for (const s of sortedSurfaces) {
        applyFrostToElement(s, cachedIsLight);
      }
    };
    refreshStaticFrost();

    let mutTimer: number | null = null;
    const observer = new MutationObserver(() => {
      if (mutTimer !== null) return;
      mutTimer = window.setTimeout(() => {
        mutTimer = null;
        refreshStaticFrost();
      }, 180);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const themeObserver = new MutationObserver(() => {
      const nextLight = document.documentElement.dataset.theme === 'light';
      if (nextLight !== cachedIsLight) {
        cachedIsLight = nextLight;
        refreshStaticFrost();
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(tick);

      // Calm ~24fps frame pacing (keeps mobile & desktop ultra-lite and lag-free)
      if (now - lastDrawAt < TARGET_FRAME_MS) return;
      lastDrawAt = now;

      const dt = Math.min(0.08, Math.max(0.016, (now - lastTs) / 1000));
      lastTs = now;

      // Sync surfaces only when needed (every 1.4s when idle, never per-frame!)
      if (now - lastSyncAt >= 1400) {
        lastSyncAt = now;
        syncSurfaces();
      } else if (rectsDirty) {
        updateSurfacePositionsOnly();
      }

      const shouldRefreshFrostDom = now - lastFrostApplyAt >= 1200;
      if (shouldRefreshFrostDom) {
        lastFrostApplyAt = now;
        cachedIsLight = document.documentElement.dataset.theme === 'light';
      }
      const shouldRefreshSnowCapDom = now - lastSnowCapApplyAt >= 180;
      if (shouldRefreshSnowCapDom) {
        lastSnowCapApplyAt = now;
      }

      ctx.clearRect(0, 0, width, height);

      const isLight = cachedIsLight;
      const flakeRgb = isLight ? '78, 126, 186' : '255, 255, 255';
      const binSmoothRate = 1 - Math.exp(-2.8 * dt);
      const frostSmoothRate = 1 - Math.exp(-1.8 * dt);
      const stepScale = dt * 60;

      const updateSurface = (s: SurfaceTracker) => {
        if (s.isCircle) {
          if (shouldRefreshFrostDom) applyFrostToElement(s, isLight);
          return;
        }
        const bins = s.bins;
        const displayBins = s.displayBins;
        let totalSnow = 0;

        if (!s.locked && bins.length > 2) {
          const spread = 0.2 * dt;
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
          displayBins[i] += (bins[i] - displayBins[i]) * binSmoothRate;
          if (displayBins[i] < 0.004 && bins[i] === 0) displayBins[i] = 0;
          totalSnow += displayBins[i];
        }

        if (s.locked) {
          s.opacity = Math.max(0, s.opacity - 0.003 * dt);
          if (s.opacity <= 0.04) {
            bins.fill(0);
            displayBins.fill(0);
            s.locked = false;
            s.opacity = 1;
          }
        } else {
          s.opacity = Math.min(1, s.opacity + 0.12 * dt);
        }

        if (shouldRefreshFrostDom) {
          const frostTarget = getFrostTargetLevel(s, totalSnow, now);
          s.frostLevel += (frostTarget - s.frostLevel) * Math.min(1, frostSmoothRate * 4);
          const saved = persistedPiles.get(s.key);
          if (saved) {
            saved.locked = s.locked;
            saved.opacity = s.opacity;
            saved.frostLevel = s.frostLevel;
          }
          applyFrostToElement(s, isLight);
        }

        // Render card 3D snow cap natively into the card's own DOM stacking context (0ms scroll lag, never above headers or modals!)
        if (shouldRefreshSnowCapDom) {
          applySnowCapToElement(s, isLight);
        }
      };

      for (const s of sortedSurfaces) {
        updateSurface(s);
      }

      // Shake-scattered particles
      for (let i = scatterFlakes.length - 1; i >= 0; i--) {
        const f = scatterFlakes[i];
        f.vy += 0.045 * stepScale;
        f.vx *= 0.98;
        f.x += f.vx * stepScale;
        f.y += f.vy * stepScale;
        f.alpha -= 0.009 * stepScale;
        if (f.y > height + 10 || f.alpha <= 0.02) {
          scatterFlakes.splice(i, 1);
          continue;
        }
        const drawAlpha = isLight ? Math.min(0.92, f.alpha * 1.55) : f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${flakeRgb}, ${drawAlpha.toFixed(2)})`;
        ctx.fill();
      }

      // Ultra-calm slow falling flakes
      if (snowFallingEnabled) {
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.phase += dt * 0.72;
          const wind = Math.sin(f.phase) * 0.11;
          const prevY = f.y;
          f.x += (f.vx + wind) * stepScale;
          f.y += f.vy * stepScale;

          if (f.x < -10) f.x = width + 8;
          if (f.x > width + 10) f.x = -8;

          let hitHandled = false;
          if (allowStacking) {
            for (const s of sortedSurfaces) {
              if (s.isButton || s.isHeader || s.isSwitch || s.isModal) continue;
              if (f.x < s.left || f.x > s.left + s.width) continue;
              const surfY = getSurfaceTopAt(s, f.x);
              if (surfY === null) continue;

              if (s.isCircle) {
                if (prevY <= surfY + 3 && f.y >= surfY) {
                  const dir = f.x < s.left + s.width / 2 ? -1 : 1;
                  f.x += dir * 2.4;
                  f.y = surfY + 2.0;
                  f.vx = dir * 0.55;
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
                  f.x += dir * 2.0;
                  f.y = surfY + 1.5;
                  f.vx = dir * 0.45;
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
          }

          if (hitHandled) continue;

          if (f.y > height + 10) {
            flakes[i] = makeFlake(false);
            continue;
          }

          const drawAlpha = isLight ? Math.min(0.92, f.alpha * 1.58) : f.alpha;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${flakeRgb}, ${drawAlpha.toFixed(2)})`;
          ctx.fill();
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId && snowFallingEnabled) {
        lastTs = performance.now();
        lastDrawAt = 0;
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
      themeObserver.disconnect();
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
      className="pointer-events-none fixed inset-0 z-[25]"
    />
  );
};
