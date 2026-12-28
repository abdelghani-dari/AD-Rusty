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
  isSnowPileOptIn: boolean;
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

interface FrostSpriteSet {
  tl: string;
  tr: string;
  br: string;
  bl: string;
  circle: string;
}

const cornerFrostCache = new Map<'dark' | 'light', FrostSpriteSet>();

function buildCornerFrostSprite(
  cornerIdx: 0 | 1 | 2 | 3,
  isLight: boolean
): string {
  const sz = 128;
  const off = document.createElement('canvas');
  off.width = sz;
  off.height = sz;
  const octx = off.getContext('2d');
  if (!octx) return '';

  const iceRgb = isLight ? '52, 104, 174' : '225, 240, 255';
  const glintRgb = isLight ? '196, 226, 255' : '255, 255, 255';
  const rand = seededRand(4129 + cornerIdx * 977 + (isLight ? 31 : 0));

  const cx = cornerIdx === 0 || cornerIdx === 3 ? 0 : sz;
  const cy = cornerIdx === 0 || cornerIdx === 1 ? 0 : sz;
  const dirX = cx === 0 ? 1 : -1;
  const dirY = cy === 0 ? 1 : -1;

  const spread = sz * (0.9 + rand() * 0.08);
  const grad = octx.createRadialGradient(cx, cy, 2, cx, cy, spread);
  grad.addColorStop(0, `rgba(${iceRgb}, ${isLight ? 0.72 : 0.56})`);
  grad.addColorStop(0.32, `rgba(${iceRgb}, ${isLight ? 0.34 : 0.24})`);
  grad.addColorStop(0.68, `rgba(${iceRgb}, ${isLight ? 0.11 : 0.075})`);
  grad.addColorStop(1, `rgba(${iceRgb}, 0)`);
  octx.fillStyle = grad;
  octx.fillRect(0, 0, sz, sz);

  // Subtle crystalline frost granules spread naturally across the corner
  const dotCount = 42;
  for (let i = 0; i < dotCount; i++) {
    const dist = Math.pow(rand(), 1.55) * spread * 0.92;
    const ang = rand() * (Math.PI * 0.5);
    const px = cx + dirX * Math.cos(ang) * dist;
    const py = cy + dirY * Math.sin(ang) * dist;
    const dotSize = (isLight ? 1.1 : 0.85) + rand() * 1.45;
    const dotAlpha = Math.min(
      0.86,
      (isLight ? 0.48 + rand() * 0.38 : 0.32 + rand() * 0.48) * (1 - dist / spread)
    );
    octx.fillStyle = `rgba(${i % 4 === 0 ? glintRgb : iceRgb}, ${dotAlpha.toFixed(3)})`;
    octx.fillRect(px, py, dotSize, dotSize);
  }

  // Delicate frost hairline needles radiating inward from the corner
  octx.strokeStyle = `rgba(${iceRgb}, ${isLight ? 0.52 : 0.36})`;
  octx.lineWidth = isLight ? 1.0 : 0.65;
  octx.beginPath();
  const hairCount = 6;
  for (let hIdx = 0; hIdx < hairCount; hIdx++) {
    const ang = 0.12 + (hIdx / hairCount) * 1.2 + rand() * 0.12;
    const len = 18 + rand() * 44;
    const sx = cx + dirX * rand() * 8;
    const sy = cy + dirY * rand() * 8;
    octx.moveTo(sx, sy);
    octx.lineTo(sx + dirX * Math.cos(ang) * len, sy + dirY * Math.sin(ang) * len);
  }
  octx.stroke();

  return off.toDataURL('image/png');
}

function buildCircleFrostSprite(isLight: boolean): string {
  const sz = 64;
  const off = document.createElement('canvas');
  off.width = sz;
  off.height = sz;
  const octx = off.getContext('2d');
  if (!octx) return '';

  const iceRgb = isLight ? '52, 104, 174' : '225, 240, 255';
  const rand = seededRand(8821 + (isLight ? 17 : 0));
  const cx = sz / 2;
  const cy = sz / 2;
  const rad = sz / 2;

  octx.beginPath();
  octx.arc(cx, cy, rad, 0, Math.PI * 2);
  octx.clip();

  const rimGrad = octx.createRadialGradient(cx, cy, rad * 0.48, cx, cy, rad);
  rimGrad.addColorStop(0, `rgba(${iceRgb}, 0)`);
  rimGrad.addColorStop(0.62, `rgba(${iceRgb}, ${isLight ? 0.28 : 0.18})`);
  rimGrad.addColorStop(1, `rgba(${iceRgb}, ${isLight ? 0.78 : 0.58})`);
  octx.fillStyle = rimGrad;
  octx.fillRect(0, 0, sz, sz);

  for (let i = 0; i < 24; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = rad * (0.64 + rand() * 0.34);
    const px = cx + Math.cos(ang) * dist;
    const py = cy + Math.sin(ang) * dist;
    const dotSize = 0.65 + rand() * 0.9;
    octx.fillStyle = `rgba(${iceRgb}, ${(isLight ? 0.5 + rand() * 0.42 : 0.35 + rand() * 0.5).toFixed(3)})`;
    octx.fillRect(px, py, dotSize, dotSize);
  }
  return off.toDataURL('image/png');
}

function getOrCreateCornerFrostSprites(isLight: boolean): FrostSpriteSet {
  const key = isLight ? 'light' : 'dark';
  const cached = cornerFrostCache.get(key);
  if (cached) return cached;
  const set: FrostSpriteSet = {
    tl: buildCornerFrostSprite(0, isLight),
    tr: buildCornerFrostSprite(1, isLight),
    br: buildCornerFrostSprite(2, isLight),
    bl: buildCornerFrostSprite(3, isLight),
    circle: buildCircleFrostSprite(isLight),
  };
  cornerFrostCache.set(key, set);
  return set;
}

function syncDocumentFrostVars(active: boolean, isLight: boolean) {
  const root = document.documentElement;
  if (!active) {
    delete root.dataset.snowFrostMode;
    return;
  }
  const sprites = getOrCreateCornerFrostSprites(isLight);
  root.style.setProperty('--ad-frost-tl', `url("${sprites.tl}")`);
  root.style.setProperty('--ad-frost-tr', `url("${sprites.tr}")`);
  root.style.setProperty('--ad-frost-br', `url("${sprites.br}")`);
  root.style.setProperty('--ad-frost-bl', `url("${sprites.bl}")`);
  root.style.setProperty('--ad-frost-circle', `url("${sprites.circle}")`);
  root.dataset.snowFrostMode = 'on';
}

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
    let lastSnowCapApplyAt = 0;
    let lastDrawAt = 0;
    let rectsDirty = true;
    let cachedIsLight = document.documentElement.dataset.theme === 'light';
    let contentTop = 0;
    let contentBottom = height;

    // Apply instant frame-0 CSS corner frost synchronously before any paint
    syncDocumentFrostVars(snowFrostEnabled, cachedIsLight);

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
      (el.dataset.snowPile === 'true' ? 'koora-mode-tabs' : '') ||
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
        '[data-tool-tile], [data-snow-surface], [data-snow-pile="true"], [data-snow-modal], .floating-sidebar, .surface-card, .app-header, .btn-primary-rust, .btn-specular, [data-snow-frost], [role="switch"]'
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
        isSnowPileOptIn: boolean;
      }> = [];

      circleExcludeSpan = null;
      contentTop = 0;
      contentBottom = height;

      const seenVisualEls = new WeakSet<HTMLElement>();
      els.forEach((el, idx) => {
        if (el.dataset.noSnow === 'true' || el.closest('[data-no-snow="true"]')) return;
        if (el.dataset.snowFrost === 'workspace') return;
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
        const isSidebar = el.dataset.snowFrost === 'sidebar' || el.classList.contains('floating-sidebar');
        const isInput = el.dataset.snowFrost === 'input';
        const isSnowPileOptIn = el.dataset.snowPile === 'true';
        const isModal = Boolean(el.dataset.snowModal) || Boolean(el.closest('[data-snow-modal], [role="dialog"]'));
        const isHomeTile = Boolean(el.dataset.toolTile);
        const isHeader =
          (el.classList.contains('app-header') || Boolean(el.closest('header, nav, .app-header'))) &&
          !isBar &&
          !isSidebar &&
          !isSnowPileOptIn;
        const isSwitch = el.getAttribute('role') === 'switch';
        const isOrangeBtn = el.classList.contains('btn-primary-rust');
        const isButton =
          !isSnowPileOptIn &&
          (isOrangeBtn ||
            el.classList.contains('btn-specular') ||
            el.dataset.snowFrost === 'btn' ||
            el.dataset.snowFrost === 'tab');

        // Tag large content containers so CSS renders wider, lower-opacity glacial frost instead of small intense corners
        if (!isButton && !isHeader && !isCircle && !isBar && !isSidebar && !isSwitch && !isHomeTile && !isInput && !isSnowPileOptIn) {
          const isLargeBox =
            (rect.width >= 300 && rect.height >= 165) || rect.width * rect.height >= 54000;
          if (isLargeBox) {
            if (visualEl.dataset.snowSize !== 'lg') visualEl.dataset.snowSize = 'lg';
          } else if (visualEl.dataset.snowSize) {
            delete visualEl.dataset.snowSize;
          }
        }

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
          isSnowPileOptIn,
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
          isSnowPileOptIn,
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
            isSnowPileOptIn,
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
          // Resample/spread stacked snow proportionally across the new width instead of wiping it
          const fresh = new Float32Array(binCount);
          const freshDisplay = new Float32Array(binCount);
          const oldLen = existing.bins.length;
          if (oldLen > 0) {
            for (let i = 0; i < binCount; i++) {
              const srcIdx = Math.min(oldLen - 1, Math.floor((i / binCount) * oldLen));
              fresh[i] = existing.bins[srcIdx];
              freshDisplay[i] = existing.displayBins[srcIdx];
            }
          }
          persistedPiles.set(key, {
            width: rect.width,
            locked: existing.locked,
            opacity: existing.opacity,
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
          existing.isSnowPileOptIn = isSnowPileOptIn;
          existing.rowRank = rowRank;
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
          existing.isSnowPileOptIn = isSnowPileOptIn;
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
    let lastMouseY = 0;
    let lastMouseTs = 0;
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
        const dtMs = Math.max(8, now - lastMouseTs);
        const vx = (e.clientX - lastMouseX) / dtMs;
        const vy = (e.clientY - lastMouseY) / dtMs;
        const speed = Math.hypot(vx, vy);
        if (speed > 0.75) {
          for (const s of sortedSurfaces) {
            if (
              !s.isCircle &&
              e.clientX >= s.left &&
              e.clientX <= s.left + s.width &&
              e.clientY >= s.top - 12 &&
              e.clientY <= s.top + s.height
            ) {
              const centerBin = Math.floor((e.clientX - s.left) / BIN_PX);
              for (let off = -6; off <= 6; off++) {
                const bi = centerBin + off;
                if (bi >= 0 && bi < s.bins.length && s.bins[bi] > 0.12) {
                  const shed = s.bins[bi] * 0.45;
                  s.bins[bi] = Math.max(0, s.bins[bi] - shed);
                  if (scatterFlakes.length < 70 && Math.random() < 0.4) {
                    scatterFlakes.push({
                      x: s.left + bi * BIN_PX,
                      y: s.top - s.bins[bi],
                      vx: vx * 2.1 + (Math.random() - 0.5) * 1.4,
                      vy: -0.5 + Math.random() * 1.6,
                      r: 0.8 + Math.random() * 1.1,
                      alpha: 0.5 + Math.random() * 0.35,
                      phase: Math.random() * Math.PI * 2,
                      fromShake: true,
                    });
                  }
                }
              }
              break;
            }
          }
        }
        lastMouseTs = now;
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
          lastMouseY = e.clientY;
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

    const getSnowOpacity = (s: SurfaceTracker): number => {
      if (s.isSnowPileOptIn) return 0.88 * s.opacity;
      if (s.isBar) return 0.82 * s.opacity;
      if (s.isInput || s.isButton || s.isHeader || s.isSwitch || s.isModal) return 0;
      const factor = maxRowRank > 0 ? Math.max(0.28, 1 - (s.rowRank / maxRowRank) * 0.72) : 1;
      const base = s.isHomeTile ? 0.92 : 0.72;
      return base * factor * s.opacity;
    };

    // Cached PNG snow caps stuck to each card's own stacking context (never above headers or modals!)
    const snowCappedEls = new Set<HTMLElement>();

    const clearAllElementFrost = () => {
      syncDocumentFrostVars(false, false);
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

    let sharedCapCanvas: HTMLCanvasElement | null = null;

    const applySnowCapToElement = (s: SurfaceTracker, isLight: boolean) => {
      const el = s.visualEl;
      if (!el.isConnected) return;
      const eligible =
        allowStacking &&
        (s.isSnowPileOptIn ||
          (!s.isCircle &&
            !s.isBar &&
            !s.isButton &&
            !s.isHeader &&
            !s.isSwitch &&
            !s.isModal &&
            !s.isInput));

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

      const w = Math.max(24, Math.round(s.width));
      const topRLeft = Math.min(s.radii[0], w * 0.34, 32);
      const topRRight = Math.min(s.radii[1], w * 0.34, 32);
      const maxTopR = Math.max(topRLeft, topRRight);

      // Coarser quantized signature avoids needless redraws and stops Home cards from blinking
      const sig =
        Math.round(sum * 3) +
        Math.round(snowAlpha * 16) * 100000 +
        Math.round(maxTopR) * 1000000 +
        (isLight ? 1 : 0) * 10000000;
      if (sig === s.lastCapSig) return;
      s.lastCapSig = sig;

      // Taller cap height so snow smoothly wraps ~28% down the rounded card corners
      const cornerDropMax = Math.ceil(maxTopR * 0.34);
      const capH = Math.max(20, cornerDropMax + 16);
      if (!sharedCapCanvas) {
        sharedCapCanvas = document.createElement('canvas');
      }
      if (sharedCapCanvas.width !== w || sharedCapCanvas.height !== capH) {
        sharedCapCanvas.width = w;
        sharedCapCanvas.height = capH;
      }
      const off = sharedCapCanvas;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.clearRect(0, 0, w, capH);

      // Clip cleanly to the exact rounded top corners of the card so snow hugs the arc
      octx.save();
      octx.beginPath();
      if (typeof octx.roundRect === 'function') {
        octx.roundRect(0, 0, w, Math.max(capH + 40, 80), [topRLeft, topRRight, 0, 0]);
      } else {
        octx.rect(0, 0, w, capH);
      }
      octx.clip();

      // 3-pass Gaussian smoothing over displayBins for soft, organic snow pillows
      const n = displayBins.length;
      const smooth = new Float32Array(displayBins);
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

      // Snow extends ~28% around the rounded corner curve (xStart ~ 26% of radius from outer edge)
      const leftStart = topRLeft > 2 ? topRLeft * 0.24 : 3;
      const rightEnd = w - (topRRight > 2 ? topRRight * 0.24 : 3);
      const leftFeather = Math.max(10, topRLeft * 0.72);
      const rightFeather = Math.max(10, topRRight * 0.72);

      // Exact top edge Y following the circular rounded corner arc on left and right shoulders
      const topArcY = (px: number): number => {
        if (topRLeft > 1 && px < topRLeft) {
          const dx = topRLeft - px;
          return topRLeft - Math.sqrt(Math.max(0, topRLeft * topRLeft - dx * dx));
        }
        if (topRRight > 1 && px > w - topRRight) {
          const dx = px - (w - topRRight);
          return topRRight - Math.sqrt(Math.max(0, topRRight * topRRight - dx * dx));
        }
        return 0;
      };

      const pts: Array<[number, number, number]> = []; // [px, topY, thickness]
      for (let j = 0; j < n; j++) {
        const px = Math.min(w - 1, Math.max(1, j * BIN_PX + BIN_PX * 0.5));
        if (px < leftStart || px > rightEnd) continue;

        const distL = px - leftStart;
        const distR = rightEnd - px;
        const tL = Math.min(1, distL / leftFeather);
        const tR = Math.min(1, distR / rightFeather);
        const rawT = Math.min(tL, tR);
        // Smooth organic taper along the curved corner shoulders
        const taper = rawT >= 1 ? 1 : Math.pow(Math.sin(rawT * Math.PI * 0.5), 1.45);
        const ripple = 0.88 + 0.12 * Math.sin(j * 0.65 + (s.seed % 17));
        const ty = topArcY(px);
        // Borrow gentle shoulder depth from nearby interior bins so snow naturally hugs the corner curve
        const interiorIdx =
          px < topRLeft
            ? Math.min(n - 1, Math.ceil((topRLeft + 4) / BIN_PX))
            : px > w - topRRight
              ? Math.max(0, Math.floor((w - topRRight - 4) / BIN_PX))
              : j;
        const baseVal = Math.max(smooth[j], smooth[interiorIdx] * 0.78);
        const thickness = Math.min(capH - ty - 4, baseVal * 1.04 * taper * ripple);
        pts.push([px, ty, thickness]);
      }
      if (pts.length < 3) {
        octx.restore();
        return;
      }

      const traceCurvedDriftPath = (yOffset: number, scaleH: number) => {
        octx.beginPath();
        // Top contour hugging the rounded card edge & upper corner arcs
        octx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) {
          octx.lineTo(pts[k][0], pts[k][1]);
        }
        // Bottom sculpted pillow contour flowing back from right shoulder to left shoulder
        const last = pts[pts.length - 1];
        octx.lineTo(last[0], Math.max(last[1], last[1] + last[2] * scaleH + yOffset));
        for (let k = pts.length - 1; k > 1; k--) {
          const x1 = pts[k][0];
          const y1 = Math.max(pts[k][1], pts[k][1] + pts[k][2] * scaleH + yOffset);
          const x2 = pts[k - 1][0];
          const y2 = Math.max(pts[k - 1][1], pts[k - 1][1] + pts[k - 1][2] * scaleH + yOffset);
          octx.quadraticCurveTo(x1, y1, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
        }
        const first = pts[0];
        octx.lineTo(first[0], Math.max(first[1], first[1] + first[2] * scaleH + yOffset));
        octx.closePath();
      };

      // 1. Multi-layer soft 3D contact shadow cast gently beneath the snow cushion
      const shadowSteps: Array<[number, number]> = [
        [3.6 + depthRatio * 1.5, isLight ? 0.1 : 0.18],
        [2.0 + depthRatio * 0.85, isLight ? 0.16 : 0.28],
      ];
      for (const [offY, alpha] of shadowSteps) {
        traceCurvedDriftPath(offY, 1.02);
        octx.fillStyle = isLight
          ? `rgba(38, 78, 136, ${alpha.toFixed(2)})`
          : `rgba(4, 10, 22, ${alpha.toFixed(2)})`;
        octx.fill();
      }

      // 2. Soft outer frosty halo around snow mound so edges feel velvety
      traceCurvedDriftPath(0.85, 1.04);
      octx.fillStyle = isLight ? 'rgba(186, 214, 246, 0.42)' : 'rgba(216, 234, 255, 0.24)';
      octx.fill();

      // 3. Sculpted 3D organic snow pillow body following the curved top corners
      traceCurvedDriftPath(0, 1.0);
      const bodyGrad = octx.createLinearGradient(0, 0, 0, Math.max(7, peak + cornerDropMax * 0.75 + 2.5));
      if (isLight) {
        bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        bodyGrad.addColorStop(0.45, 'rgba(232, 243, 255, 0.95)');
        bodyGrad.addColorStop(0.8, 'rgba(154, 190, 232, 0.88)');
        bodyGrad.addColorStop(1, 'rgba(96, 140, 194, 0.72)');
      } else {
        bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
        bodyGrad.addColorStop(0.45, 'rgba(234, 244, 255, 0.9)');
        bodyGrad.addColorStop(0.8, 'rgba(164, 196, 230, 0.78)');
        bodyGrad.addColorStop(1, 'rgba(104, 140, 184, 0.56)');
      }
      octx.fillStyle = bodyGrad;
      octx.fill();

      // 4. Soft sunlit inner snow ridge following the organic curved contour
      traceCurvedDriftPath(0, 0.52);
      const sheenGrad = octx.createLinearGradient(0, 0, 0, Math.max(4, peak * 0.6 + cornerDropMax * 0.45));
      sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
      sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      octx.fillStyle = sheenGrad;
      octx.fill();

      // 5. Horizontal feathered alpha mask so left & right curved tips dissolve gently along the corners
      octx.globalCompositeOperation = 'destination-in';
      const edgeMask = octx.createLinearGradient(0, 0, w, 0);
      const sL0 = Math.max(0, Math.min(0.15, leftStart / w));
      const sL1 = Math.max(sL0 + 0.01, Math.min(0.22, (leftStart + leftFeather) / w));
      const sR0 = Math.max(0.85, Math.min(1, rightEnd / w));
      const sR1 = Math.min(sR0 - 0.01, Math.max(0.78, (rightEnd - rightFeather) / w));
      edgeMask.addColorStop(0, 'rgba(255,255,255,0)');
      edgeMask.addColorStop(sL0, 'rgba(255,255,255,0.08)');
      edgeMask.addColorStop((sL0 + sL1) * 0.5, 'rgba(255,255,255,0.68)');
      edgeMask.addColorStop(sL1, 'rgba(255,255,255,1)');
      edgeMask.addColorStop(sR1, 'rgba(255,255,255,1)');
      edgeMask.addColorStop((sR1 + sR0) * 0.5, 'rgba(255,255,255,0.68)');
      edgeMask.addColorStop(sR0, 'rgba(255,255,255,0.08)');
      edgeMask.addColorStop(1, 'rgba(255,255,255,0)');
      octx.fillStyle = edgeMask;
      octx.fillRect(0, 0, w, capH);
      octx.globalCompositeOperation = 'source-over';
      octx.restore();

      const dataUrl = off.toDataURL('image/png');
      const scaleVal = Math.min(1, 0.58 + (peak / 2.2) * 0.42);
      const opacityVal = Math.min(0.95, snowAlpha).toFixed(2);
      const applyVars = () => {
        if (!el.isConnected || s.lastCapSig !== sig) return;
        if (el.dataset.adSnowCap !== '1') {
          if (window.getComputedStyle(el).position === 'static') {
            el.style.position = 'relative';
          }
          el.dataset.adSnowCap = '1';
          snowCappedEls.add(el);
        }
        el.style.setProperty('--ad-snow-cap-img', `url("${dataUrl}")`);
        el.style.setProperty('--ad-snow-cap-h', `${capH}px`);
        el.style.setProperty('--ad-snow-cap-scale', scaleVal.toFixed(2));
        el.style.setProperty('--ad-snow-cap-opacity', opacityVal);
      };

      // Pre-decode PNG off-thread before swapping CSS url() so cards NEVER flash/blink!
      const preImg = new Image();
      preImg.src = dataUrl;
      if (typeof preImg.decode === 'function') {
        preImg.decode().then(applyVars).catch(applyVars);
      } else {
        applyVars();
      }
    };

    const refreshSurfacesQuick = () => {
      syncSurfaces();
    };
    refreshSurfacesQuick();

    let mutTimer: number | null = null;
    const observer = new MutationObserver(() => {
      if (mutTimer !== null) return;
      mutTimer = window.setTimeout(() => {
        mutTimer = null;
        if (allowStacking) syncSurfaces();
      }, 120);
    });
    if (allowStacking) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const themeObserver = new MutationObserver(() => {
      const nextLight = document.documentElement.dataset.theme === 'light';
      if (nextLight !== cachedIsLight) {
        cachedIsLight = nextLight;
        syncDocumentFrostVars(snowFrostEnabled, cachedIsLight);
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

      // Dynamic frame pacing: silky 60fps during active hover/shake snow spread, ultra-lite calm pace when idle
      const activeSpread = scatterFlakes.length > 0;
      const frameBudget = activeSpread ? 15 : TARGET_FRAME_MS;
      if (now - lastDrawAt < frameBudget) return;
      lastDrawAt = now;

      const dt = Math.min(0.06, Math.max(0.012, (now - lastTs) / 1000));
      lastTs = now;

      // Sync surfaces only when needed (every 1.6s when idle, paused during active scatter burst)
      if (!activeSpread && now - lastSyncAt >= 1600) {
        lastSyncAt = now;
        syncSurfaces();
      } else if (rectsDirty) {
        updateSurfacePositionsOnly();
      }

      const shouldRefreshSnowCapDom = now - lastSnowCapApplyAt >= 650;
      if (shouldRefreshSnowCapDom) {
        lastSnowCapApplyAt = now;
      }

      ctx.clearRect(0, 0, width, height);

      const isLight = cachedIsLight;
      const flakeFill = isLight ? 'rgb(78, 126, 186)' : 'rgb(255, 255, 255)';
      ctx.fillStyle = flakeFill;
      const binSmoothRate = 1 - Math.exp(-2.8 * dt);
      const stepScale = dt * 60;

      const updateSurface = (s: SurfaceTracker) => {
        if (s.isCircle) return;
        const bins = s.bins;
        const displayBins = s.displayBins;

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

        if (shouldRefreshSnowCapDom) {
          const saved = persistedPiles.get(s.key);
          if (saved) {
            saved.locked = s.locked;
            saved.opacity = s.opacity;
          }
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
        ctx.globalAlpha = drawAlpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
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
              if (
                !s.isSnowPileOptIn &&
                (s.isButton || s.isHeader || s.isSwitch || s.isModal || s.isInput)
              ) {
                continue;
              }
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
                const cornerMargin = Math.max(6, s.radius * 0.34);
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
          ctx.globalAlpha = drawAlpha;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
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
      data-snow-overlay="true"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[25]"
    />
  );
};
