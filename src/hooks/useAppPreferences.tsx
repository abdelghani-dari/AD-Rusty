import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ToolCardId } from '../components/GlassToolCard';

export type AppThemeId = 'obsidian' | 'slate' | 'ember' | 'light';
export type AccentColorId = 'blue' | 'orange';
export type IllustrationScope = 'sidebar' | 'all';
export type ChatThemeId = 'rust' | 'ocean' | 'graphite' | 'violet' | 'forest';
export type ChatBubbleShapeId = 'tail' | 'pill' | 'soft' | 'sharp';
export type HomeViewMode = 'bento' | 'grid' | 'list';
export type CenterNavAction =
  | 'home'
  | 'touchpad'
  | 'keyboard'
  | 'koora'
  | 'gallery'
  | 'pip'
  | 'audio'
  | 'apps'
  | 'processes'
  | 'lock';

export const CENTER_NAV_OPTIONS: { id: CenterNavAction; label: string }[] = [
  { id: 'home', label: 'Home Hub' },
  { id: 'touchpad', label: 'Touchpad' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'koora', label: 'Koora Live' },
  { id: 'gallery', label: 'Files & Gallery' },
  { id: 'pip', label: 'Video PiP' },
  { id: 'audio', label: 'Audio' },
  { id: 'apps', label: 'Apps' },
  { id: 'processes', label: 'Processes' },
  { id: 'lock', label: 'Lock' },
];

export const BENTO_COLS = 12;

/**
 * Explicit 12-column 2D square-cell Bento tile coordinates:
 * col: 0..11, row: 0..N, colSpan: 4..12, rowSpan: 2..9.
 */
export interface BentoTileConfig {
  id: ToolCardId;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
}

export interface AppThemeMeta {
  id: AppThemeId;
  label: string;
  previewBg: string;
  previewCard: string;
  previewAccent: string;
  artwork: string;
  cardOverlay: string;
}

export interface ChatThemeMeta {
  id: ChatThemeId;
  label: string;
  swatch: string;
  artwork: string;
  mineBg: string;
  mineTailHex: string;
  mineText: string;
  otherBg: string;
  otherTailHex: string;
  otherText: string;
  replyBorder: string;
  replyName: string;
  canvasTint: string;
  composerClass: string;
}

export interface BubbleShapeMeta {
  id: ChatBubbleShapeId;
  label: string;
  mineRadius: string;
  otherRadius: string;
  mediaRadius: string;
  showTail: boolean;
}

export const APP_THEMES: AppThemeMeta[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    previewBg: '#08080C',
    previewCard: '#14151D',
    previewAccent: '#EA580C',
    artwork: '/src/assets/images/art_settings_dials_1797975147031.jpg',
    cardOverlay: 'from-[#09090D]/88 via-[#12131B]/58 to-[#09090D]/75',
  },
  {
    id: 'slate',
    label: 'Twin Slate',
    previewBg: '#0B1018',
    previewCard: '#121A26',
    previewAccent: '#60A5FA',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    cardOverlay: 'from-[#0B1018]/88 via-[#121A26]/62 to-[#0B1018]/80',
  },
  {
    id: 'ember',
    label: 'Ember',
    previewBg: '#0D0908',
    previewCard: '#1C1412',
    previewAccent: '#EA580C',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    cardOverlay: 'from-[#1F0F09]/85 via-[#2C150C]/55 to-[#0F0A08]/75',
  },
  {
    id: 'light',
    label: 'Daylight',
    previewBg: '#F3F4F6',
    previewCard: '#FFFFFF',
    previewAccent: '#EA580C',
    artwork: '/src/assets/images/art_gallery_frames_1797972794625.jpg',
    cardOverlay: 'from-[#F8FAFC]/88 via-[#E2E8F0]/62 to-[#F1F5F9]/82',
  },
];

export const CHAT_THEMES: ChatThemeMeta[] = [
  {
    id: 'rust',
    label: 'Rust',
    swatch: '#9A3412',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    mineBg: 'bg-[#3C1C10]',
    mineTailHex: '#3C1C10',
    mineText: 'text-[#FAF7F5]',
    otherBg: 'bg-[#1D1E24]',
    otherTailHex: '#1D1E24',
    otherText: 'text-[#F4F4F5]',
    replyBorder: 'border-[#EA580C]',
    replyName: 'text-[#FDBA74]',
    canvasTint: 'rgba(234, 88, 12, 0.025)',
    composerClass:
      'border-0 bg-[#29221F] focus-within:bg-[#312824] ring-1 ring-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
  },
  {
    id: 'forest',
    label: 'Forest',
    swatch: '#005C4B',
    artwork: '/src/assets/images/art_audio_waves_1797972793110.jpg',
    mineBg: 'bg-[#005C4B]',
    mineTailHex: '#005C4B',
    mineText: 'text-[#E9EDEF]',
    otherBg: 'bg-[#1F2C33]',
    otherTailHex: '#1F2C33',
    otherText: 'text-[#E9EDEF]',
    replyBorder: 'border-[#25D366]',
    replyName: 'text-[#86EFAC]',
    canvasTint: 'rgba(16, 185, 129, 0.02)',
    composerClass:
      'border-0 bg-[#23323A] focus-within:bg-[#293B44] ring-1 ring-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    swatch: '#0E4C75',
    artwork: '/src/assets/images/art_gallery_frames_1797972794625.jpg',
    mineBg: 'bg-[#103954]',
    mineTailHex: '#103954',
    mineText: 'text-[#F0F9FF]',
    otherBg: 'bg-[#19202B]',
    otherTailHex: '#19202B',
    otherText: 'text-[#F1F5F9]',
    replyBorder: 'border-[#38BDF8]',
    replyName: 'text-[#7DD3FC]',
    canvasTint: 'rgba(14, 165, 233, 0.025)',
    composerClass:
      'border-0 bg-[#1F2C3A] focus-within:bg-[#253546] ring-1 ring-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#4C1D95',
    artwork: '/src/assets/images/art_video_pip_1797975146479.jpg',
    mineBg: 'bg-[#2E1E52]',
    mineTailHex: '#2E1E52',
    mineText: 'text-[#F5F3FF]',
    otherBg: 'bg-[#1A1926]',
    otherTailHex: '#1A1926',
    otherText: 'text-[#F4F4F5]',
    replyBorder: 'border-[#A78BFA]',
    replyName: 'text-[#DDD6FE]',
    canvasTint: 'rgba(139, 92, 246, 0.025)',
    composerClass:
      'border-0 bg-[#272338] focus-within:bg-[#2F2A44] ring-1 ring-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
  },
  {
    id: 'graphite',
    label: 'Mono',
    swatch: '#3F3F46',
    artwork: '/src/assets/images/art_settings_dials_1797975147031.jpg',
    mineBg: 'bg-[#2B2B33]',
    mineTailHex: '#2B2B33',
    mineText: 'text-[#FAFAFA]',
    otherBg: 'bg-[#1A1A20]',
    otherTailHex: '#1A1A20',
    otherText: 'text-[#F4F4F5]',
    replyBorder: 'border-zinc-300',
    replyName: 'text-zinc-200',
    canvasTint: 'rgba(255, 255, 255, 0.01)',
    composerClass:
      'border-0 bg-[#262630] focus-within:bg-[#2E2E3A] ring-1 ring-white/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
  },
];

export const LIGHT_CHAT_THEMES: Record<
  ChatThemeId,
  Pick<
    ChatThemeMeta,
    'mineBg' | 'mineTailHex' | 'mineText' | 'otherBg' | 'otherTailHex' | 'otherText' | 'composerClass'
  >
> = {
  rust: {
    mineBg: 'bg-[#EA580C]',
    mineTailHex: '#EA580C',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
    composerClass:
      'border-0 bg-[#FFFFFF] focus-within:bg-[#FFFFFF] ring-1 ring-orange-950/[0.08] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
  },
  forest: {
    mineBg: 'bg-[#D9FDD3]',
    mineTailHex: '#D9FDD3',
    mineText: 'text-[#111B21]',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-[#111B21]',
    composerClass:
      'border-0 bg-[#FFFFFF] focus-within:bg-[#FFFFFF] ring-1 ring-emerald-950/[0.08] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
  },
  ocean: {
    mineBg: 'bg-[#0284C7]',
    mineTailHex: '#0284C7',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
    composerClass:
      'border-0 bg-[#FFFFFF] focus-within:bg-[#FFFFFF] ring-1 ring-sky-950/[0.08] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
  },
  violet: {
    mineBg: 'bg-[#7C3AED]',
    mineTailHex: '#7C3AED',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
    composerClass:
      'border-0 bg-[#FFFFFF] focus-within:bg-[#FFFFFF] ring-1 ring-violet-950/[0.08] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
  },
  graphite: {
    mineBg: 'bg-[#27272A]',
    mineTailHex: '#27272A',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
    composerClass:
      'border-0 bg-[#FFFFFF] focus-within:bg-[#FFFFFF] ring-1 ring-slate-900/[0.08] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
  },
};

export const BUBBLE_SHAPES: BubbleShapeMeta[] = [
  {
    id: 'tail',
    label: 'Classic',
    mineRadius: 'rounded-[12px]',
    otherRadius: 'rounded-[12px]',
    mediaRadius: 'rounded-[9px]',
    showTail: true,
  },
  {
    id: 'soft',
    label: 'Soft',
    mineRadius: 'rounded-[16px] rounded-br-[5px]',
    otherRadius: 'rounded-[16px] rounded-bl-[5px]',
    mediaRadius: 'rounded-[14px]',
    showTail: false,
  },
  {
    id: 'pill',
    label: 'Rounded',
    mineRadius: 'rounded-[20px]',
    otherRadius: 'rounded-[20px]',
    mediaRadius: 'rounded-[18px]',
    showTail: false,
  },
  {
    id: 'sharp',
    label: 'Compact',
    mineRadius: 'rounded-[7px]',
    otherRadius: 'rounded-[7px]',
    mediaRadius: 'rounded-[7px]',
    showTail: false,
  },
];

/**
 * Default 12-column explicit 2D coordinate Bento layout.
 * Every row height == 1 column width (invisible square grid!).
 */
export const DEFAULT_BENTO_LAYOUT: BentoTileConfig[] = [
  { id: 'koora', col: 0, row: 0, colSpan: 6, rowSpan: 6 },
  { id: 'drop', col: 6, row: 0, colSpan: 6, rowSpan: 3 },
  { id: 'mirror', col: 6, row: 3, colSpan: 6, rowSpan: 3 },
  { id: 'clipboard', col: 0, row: 6, colSpan: 6, rowSpan: 3 },
  { id: 'handoff', col: 6, row: 6, colSpan: 6, rowSpan: 3 },
  { id: 'otp', col: 0, row: 9, colSpan: 6, rowSpan: 3 },
  { id: 'touchpad', col: 6, row: 9, colSpan: 6, rowSpan: 3 },
  { id: 'keyboard', col: 0, row: 12, colSpan: 6, rowSpan: 3 },
  { id: 'audio', col: 6, row: 12, colSpan: 6, rowSpan: 3 },
  { id: 'gallery', col: 6, row: 15, colSpan: 6, rowSpan: 6 },
  { id: 'apps', col: 0, row: 15, colSpan: 6, rowSpan: 3 },
  { id: 'processes', col: 0, row: 18, colSpan: 6, rowSpan: 3 },
  { id: 'pip', col: 0, row: 21, colSpan: 6, rowSpan: 3 },
  { id: 'network', col: 6, row: 21, colSpan: 6, rowSpan: 3 },
  { id: 'lock', col: 0, row: 24, colSpan: 6, rowSpan: 3 },
  { id: 'settings', col: 6, row: 24, colSpan: 6, rowSpan: 3 },
  { id: 'boost', col: 0, row: 27, colSpan: 12, rowSpan: 3 },
];

const PREFS_STORAGE_KEY = 'ad_rusty_app_prefs_v3';
const LEGACY_PREFS_KEYS = ['ad_rusty_app_prefs_v2', 'ad_rusty_app_prefs_v1'];

interface StoredPrefs {
  appTheme: AppThemeId;
  accentColor: AccentColorId;
  chatTheme: ChatThemeId;
  bubbleShape: ChatBubbleShapeId;
  animateCards: boolean;
  animateTransitions: boolean;
  snowMode: boolean;
  snowFrostEnabled: boolean;
  snowFallingEnabled: boolean;
  snow3dDepthEnabled: boolean;
  snowShakeEnabled: boolean;
  hideCardDescriptions: boolean;
  dynamicIslandEnabled: boolean;
  illustrationMode: boolean;
  illustrationScope: IllustrationScope;
  statusBarSpace: boolean;
  showMessageNotifications: boolean;
  showMessagePreviewInNotification: boolean;
  showAccessNotifications: boolean;
  homeViewMode: HomeViewMode;
  centerNavAction: CenterNavAction;
  bentoLayout: BentoTileConfig[];
}

const VALID_APP_THEMES: AppThemeId[] = ['obsidian', 'slate', 'ember', 'light'];
const VALID_CHAT_THEMES: ChatThemeId[] = ['rust', 'forest', 'ocean', 'violet', 'graphite'];
const VALID_BUBBLE_SHAPES: ChatBubbleShapeId[] = ['tail', 'soft', 'pill', 'sharp'];
const VALID_CENTER_NAV = new Set<CenterNavAction>(CENTER_NAV_OPTIONS.map((o) => o.id));
const VALID_TOOL_IDS = new Set<ToolCardId>(DEFAULT_BENTO_LAYOUT.map((t) => t.id));

function clampSpan(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function rectsOverlap(a: BentoTileConfig, b: BentoTileConfig): boolean {
  return (
    a.col < b.col + b.colSpan &&
    a.col + a.colSpan > b.col &&
    a.row < b.row + b.rowSpan &&
    a.row + a.rowSpan > b.row
  );
}

/**
 * Packs a sequence of tiles without coordinates into clean non-overlapping 12-col 2D slots
 * (used when migrating older saved layouts).
 */
function packSequentialTiles(
  items: { id: ToolCardId; colSpan: number; rowSpan: number }[]
): BentoTileConfig[] {
  const placed: BentoTileConfig[] = [];
  for (const item of items) {
    const colSpan = clampSpan(item.colSpan, 4, BENTO_COLS);
    const rowSpan = clampSpan(item.rowSpan, 2, 9);
    let found: BentoTileConfig | null = null;
    for (let row = 0; row < 200 && !found; row++) {
      for (let col = 0; col <= BENTO_COLS - colSpan; col++) {
        const candidate: BentoTileConfig = { id: item.id, col, row, colSpan, rowSpan };
        if (!placed.some((p) => rectsOverlap(candidate, p))) {
          found = candidate;
          break;
        }
      }
    }
    placed.push(found || { id: item.id, col: 0, row: placed.length * 3, colSpan, rowSpan });
  }
  return placed;
}

/**
 * True Apple iOS / Android OneUI 2D Widget Collision & Dense Left-Then-Right Gravity Solver:
 * - The `pinnedId` tile stays LOCKED at its requested (col, row) while dragging/resizing
 *   (and only pulls flush upward if empty unobstructed rows open above it).
 * - Non-pinned tiles pack tightly row-by-row, LEFT FIRST THEN RIGHT, so the right column
 *   is NEVER left empty while cards stack in a single left column!
 */
export function resolveWidgetLayout(
  inputTiles: BentoTileConfig[],
  pinnedId?: ToolCardId
): BentoTileConfig[] {
  const tiles = inputTiles.map((t) => {
    const colSpan = clampSpan(t.colSpan, 4, BENTO_COLS);
    const rowSpan = clampSpan(t.rowSpan, 2, 9);
    let col = clampSpan(t.col, 0, BENTO_COLS - colSpan);
    // Prevent stranding unusable <4-col slivers on left/right edges
    if (colSpan === 6) {
      col = col < 3 ? 0 : 6;
    } else if (colSpan >= 9) {
      col = 0;
    } else if (col > 0 && col < 4) {
      col = 0;
    } else if (BENTO_COLS - (col + colSpan) > 0 && BENTO_COLS - (col + colSpan) < 4) {
      col = BENTO_COLS - colSpan;
    }
    const row = Math.max(0, Math.round(t.row));
    return { ...t, col, row, colSpan, rowSpan };
  });

  // Sort processing order: pinned tile first, then top-to-bottom, left-to-right
  const pinned = pinnedId ? tiles.find((t) => t.id === pinnedId) : undefined;
  const others = tiles
    .filter((t) => t.id !== pinnedId)
    .sort((a, b) => a.row - b.row || a.col - b.col);

  const resolved: BentoTileConfig[] = [];
  if (pinned) {
    resolved.push({ ...pinned });
  }

  for (const raw of others) {
    const cur = { ...raw };
    // Push down until it no longer collides with any already-resolved tile (including pinned)
    let guard = 0;
    while (guard++ < 200) {
      const blocker = resolved.find((r) => rectsOverlap(cur, r));
      if (!blocker) break;
      cur.row = blocker.row + blocker.rowSpan;
    }
    resolved.push(cur);
  }

  // Dense Left-First-Then-Right 2D Gravity Compaction:
  // Pulls tiles into the earliest available (row, col) scanning top-to-bottom, left-to-right,
  // so rows always fill left then right with zero stranded empty right-column gaps.
  const runDensePack = (skipId?: ToolCardId) => {
    for (let pass = 0; pass < 6; pass++) {
      let movedAny = false;
      const order = resolved
        .filter((t) => t.id !== skipId)
        .sort((a, b) => a.row - b.row || a.col - b.col);

      for (const tile of order) {
        let placedEarlier = false;
        const maxCol = BENTO_COLS - tile.colSpan;

        for (let r = 0; r <= tile.row && !placedEarlier; r++) {
          const colLimit = r === tile.row ? tile.col - 1 : maxCol;
          for (let c = 0; c <= colLimit; c++) {
            // Keep 6-col tiles cleanly aligned to left (0) or right (6) column
            if (tile.colSpan === 6 && c !== 0 && c !== 6) continue;
            const candidate: BentoTileConfig = { ...tile, col: c, row: r };
            const collides = resolved.some(
              (other) => other.id !== tile.id && rectsOverlap(candidate, other)
            );
            if (!collides) {
              tile.col = c;
              tile.row = r;
              movedAny = true;
              placedEarlier = true;
              break;
            }
          }
        }
      }

      if (!movedAny) break;
    }
  };

  runDensePack(pinnedId);

  // If the pinned tile itself has open unobstructed rows directly above it (e.g. after swapping below a card),
  // pull it flush upward so it never floats with an empty gap above it, then re-pack neighbors around it.
  if (pinnedId) {
    const pinnedTile = resolved.find((t) => t.id === pinnedId);
    if (pinnedTile) {
      let pulled = false;
      while (pinnedTile.row > 0) {
        const testUp: BentoTileConfig = { ...pinnedTile, row: pinnedTile.row - 1 };
        const collidesUp = resolved.some(
          (other) => other.id !== pinnedTile.id && rectsOverlap(testUp, other)
        );
        if (collidesUp) break;
        pinnedTile.row -= 1;
        pulled = true;
      }
      if (pulled) {
        runDensePack(pinnedId);
      }
    }
  }

  // Final strict non-overlap guarantee across all tiles (prevents any residual stacking)
  const ordered = resolved.sort((a, b) => a.row - b.row || a.col - b.col);
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
    let guard = 0;
    while (guard++ < 200) {
      const blocker = ordered.find((other, j) => j < i && rectsOverlap(cur, other));
      if (!blocker) break;
      cur.row = blocker.row + blocker.rowSpan;
    }
  }

  // Return sorted visually (top-to-bottom, left-to-right) so Grid & List views mirror Bento order
  return ordered.sort((a, b) => a.row - b.row || a.col - b.col);
}

function readStoredPrefs(): StoredPrefs {
  try {
    let raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      for (const legacyKey of LEGACY_PREFS_KEYS) {
        const candidate = localStorage.getItem(legacyKey);
        if (candidate) {
          raw = candidate;
          break;
        }
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      const appTheme = VALID_APP_THEMES.includes(parsed.appTheme as AppThemeId)
        ? (parsed.appTheme as AppThemeId)
        : 'obsidian';
      const chatTheme = VALID_CHAT_THEMES.includes(parsed.chatTheme as ChatThemeId)
        ? (parsed.chatTheme as ChatThemeId)
        : 'rust';
      const bubbleShape = VALID_BUBBLE_SHAPES.includes(parsed.bubbleShape as ChatBubbleShapeId)
        ? (parsed.bubbleShape as ChatBubbleShapeId)
        : 'tail';
      const homeViewMode: HomeViewMode =
        parsed.homeViewMode === 'grid' || parsed.homeViewMode === 'list' ? parsed.homeViewMode : 'bento';
      const centerNavAction: CenterNavAction = VALID_CENTER_NAV.has(
        parsed.centerNavAction as CenterNavAction
      )
        ? (parsed.centerNavAction as CenterNavAction)
        : 'home';

      let bentoLayout = DEFAULT_BENTO_LAYOUT;
      if (Array.isArray(parsed.bentoLayout) && parsed.bentoLayout.length > 0) {
        const hasExplicitCoords = parsed.bentoLayout.every(
          (item) => item && typeof item.col === 'number' && typeof item.row === 'number'
        );
        const seen = new Set<ToolCardId>();
        if (hasExplicitCoords) {
          const cleaned: BentoTileConfig[] = [];
          for (const item of parsed.bentoLayout) {
            if (item && VALID_TOOL_IDS.has(item.id) && !seen.has(item.id)) {
              seen.add(item.id);
              const colSpan = clampSpan(Number(item.colSpan) || 6, 4, BENTO_COLS);
              cleaned.push({
                id: item.id,
                col: clampSpan(Number(item.col) || 0, 0, BENTO_COLS - colSpan),
                row: Math.max(0, Math.round(Number(item.row) || 0)),
                colSpan,
                rowSpan: clampSpan(Number(item.rowSpan) || 3, 2, 9),
              });
            }
          }
          for (const def of DEFAULT_BENTO_LAYOUT) {
            if (!seen.has(def.id)) cleaned.push(def);
          }
          const isOldUntouchedDefault =
            cleaned[0]?.id === 'drop' &&
            cleaned[0]?.col === 0 &&
            cleaned[0]?.row === 0 &&
            cleaned[0]?.rowSpan === 6 &&
            cleaned[1]?.id === 'mirror' &&
            cleaned[1]?.col === 6 &&
            cleaned[1]?.row === 0 &&
            cleaned[2]?.id === 'koora' &&
            cleaned[2]?.col === 6 &&
            cleaned[2]?.row === 3;
          bentoLayout = isOldUntouchedDefault ? DEFAULT_BENTO_LAYOUT : resolveWidgetLayout(cleaned);
        } else {
          // Seamless migration from older span-only layout
          const seq: { id: ToolCardId; colSpan: number; rowSpan: number }[] = [];
          for (const item of parsed.bentoLayout) {
            if (item && VALID_TOOL_IDS.has(item.id) && !seen.has(item.id)) {
              seen.add(item.id);
              seq.push({
                id: item.id,
                colSpan: clampSpan(Number(item.colSpan) || 6, 4, BENTO_COLS),
                rowSpan: clampSpan(Number(item.rowSpan) || 3, 2, 9),
              });
            }
          }
          for (const def of DEFAULT_BENTO_LAYOUT) {
            if (!seen.has(def.id)) seq.push({ id: def.id, colSpan: def.colSpan, rowSpan: def.rowSpan });
          }
          bentoLayout = packSequentialTiles(seq);
        }
      }

      const accentColor: AccentColorId = parsed.accentColor === 'orange' ? 'orange' : 'blue';
      const illustrationScope: IllustrationScope =
        parsed.illustrationScope === 'all' ? 'all' : 'sidebar';

      return {
        appTheme,
        accentColor,
        chatTheme,
        bubbleShape,
        animateCards: typeof parsed.animateCards === 'boolean' ? parsed.animateCards : true,
        animateTransitions:
          typeof parsed.animateTransitions === 'boolean' ? parsed.animateTransitions : true,
        snowMode: typeof parsed.snowMode === 'boolean' ? parsed.snowMode : false,
        snowFrostEnabled:
          typeof parsed.snowFrostEnabled === 'boolean' ? parsed.snowFrostEnabled : true,
        snowFallingEnabled:
          typeof parsed.snowFallingEnabled === 'boolean' ? parsed.snowFallingEnabled : true,
        snow3dDepthEnabled:
          typeof parsed.snow3dDepthEnabled === 'boolean' ? parsed.snow3dDepthEnabled : true,
        snowShakeEnabled:
          typeof parsed.snowShakeEnabled === 'boolean' ? parsed.snowShakeEnabled : true,
        hideCardDescriptions:
          typeof parsed.hideCardDescriptions === 'boolean' ? parsed.hideCardDescriptions : false,
        dynamicIslandEnabled:
          typeof parsed.dynamicIslandEnabled === 'boolean' ? parsed.dynamicIslandEnabled : true,
        illustrationMode:
          typeof parsed.illustrationMode === 'boolean' ? parsed.illustrationMode : false,
        illustrationScope,
        statusBarSpace:
          typeof parsed.statusBarSpace === 'boolean' ? parsed.statusBarSpace : true,
        showMessageNotifications:
          typeof parsed.showMessageNotifications === 'boolean'
            ? parsed.showMessageNotifications
            : true,
        showMessagePreviewInNotification:
          typeof parsed.showMessagePreviewInNotification === 'boolean'
            ? parsed.showMessagePreviewInNotification
            : true,
        showAccessNotifications:
          typeof parsed.showAccessNotifications === 'boolean'
            ? parsed.showAccessNotifications
            : true,
        homeViewMode,
        centerNavAction,
        bentoLayout,
      };
    }
  } catch {
    // Ignore storage parse error
  }
  return {
    appTheme: 'slate',
    accentColor: 'blue',
    chatTheme: 'ocean',
    bubbleShape: 'tail',
    animateCards: true,
    animateTransitions: true,
    snowMode: false,
    snowFrostEnabled: true,
    snowFallingEnabled: true,
    snow3dDepthEnabled: true,
    snowShakeEnabled: true,
    hideCardDescriptions: false,
    dynamicIslandEnabled: true,
    illustrationMode: false,
    illustrationScope: 'sidebar',
    statusBarSpace: true,
    showMessageNotifications: true,
    showMessagePreviewInNotification: true,
    showAccessNotifications: true,
    homeViewMode: 'bento',
    centerNavAction: 'home',
    bentoLayout: DEFAULT_BENTO_LAYOUT,
  };
}

interface CapacitorStatusBarPlugin {
  setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
  setBackgroundColor?: (opts: { color: string }) => Promise<void>;
  setStyle?: (opts: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }) => Promise<void>;
  show?: () => Promise<void>;
  hide?: () => Promise<void>;
}

interface AppPreferencesContextValue extends StoredPrefs {
  isLightTheme: boolean;
  activeChatTheme: ChatThemeMeta;
  activeBubbleShape: BubbleShapeMeta;
  setAppTheme: (theme: AppThemeId) => void;
  setAccentColor: (accent: AccentColorId) => void;
  setChatTheme: (theme: ChatThemeId) => void;
  setBubbleShape: (shape: ChatBubbleShapeId) => void;
  setAnimateCards: (enabled: boolean) => void;
  setAnimateTransitions: (enabled: boolean) => void;
  setSnowMode: (enabled: boolean) => void;
  setSnowFrostEnabled: (enabled: boolean) => void;
  setSnowFallingEnabled: (enabled: boolean) => void;
  setSnow3dDepthEnabled: (enabled: boolean) => void;
  setSnowShakeEnabled: (enabled: boolean) => void;
  setHideCardDescriptions: (enabled: boolean) => void;
  setDynamicIslandEnabled: (enabled: boolean) => void;
  setIllustrationMode: (enabled: boolean) => void;
  setIllustrationScope: (scope: IllustrationScope) => void;
  setStatusBarSpace: (enabled: boolean) => void;
  setShowMessageNotifications: (enabled: boolean) => void;
  setShowMessagePreviewInNotification: (enabled: boolean) => void;
  setShowAccessNotifications: (enabled: boolean) => void;
  setHomeViewMode: (mode: HomeViewMode) => void;
  setCenterNavAction: (action: CenterNavAction) => void;
  reorderBentoCards: (fromId: ToolCardId, toId: ToolCardId) => void;
  moveBentoTileTo: (
    id: ToolCardId,
    targetCol: number,
    targetRow: number,
    targetColSpan?: number
  ) => void;
  resizeBentoCard: (id: ToolCardId, colSpan: number, rowSpan: number) => void;
  resizeBentoTile: (
    id: ToolCardId,
    col: number,
    row: number,
    colSpan: number,
    rowSpan: number
  ) => void;
  compactBentoLayout: () => void;
  resetHomeLayout: () => void;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

export const AppPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<StoredPrefs>(() => readStoredPrefs());

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore quota errors
    }
    const root = document.documentElement;
    root.dataset.theme = prefs.appTheme;
    root.dataset.accent = prefs.accentColor;
    root.dataset.illustrations = prefs.illustrationMode ? 'on' : 'off';
    root.dataset.illustrationScope = prefs.illustrationScope;
    root.dataset.animateCards = prefs.animateCards ? 'on' : 'off';
    root.dataset.snowMode = prefs.snowMode ? 'on' : 'off';
    root.dataset.animateTransitions = prefs.animateTransitions ? 'on' : 'off';
    root.dataset.statusBarSpace = prefs.statusBarSpace ? 'on' : 'off';

    const themeMeta = APP_THEMES.find((t) => t.id === prefs.appTheme) || APP_THEMES[0];
    const isLight = prefs.appTheme === 'light';

    if (isLight) {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }

    // Keep browser & Android system theme-color bar synced with active AD Rusty theme
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMeta.previewBg);
    }

    // Mark native Capacitor APK on root element for uniform Android 10-16 status-bar spacer sizing
    const cap = (
      window as Window & {
        Capacitor?: {
          isNativePlatform?: () => boolean;
          Plugins?: { StatusBar?: CapacitorStatusBarPlugin };
        };
      }
    ).Capacitor;
    const isNative = Boolean(
      cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : true)
    );
    root.dataset.nativeApk = isNative ? 'true' : 'false';

    // Sync native Android Capacitor StatusBar plugin when running inside APK
    const statusBar = cap?.Plugins?.StatusBar;
    if (statusBar) {
      try {
        void statusBar.setOverlaysWebView?.({ overlay: true });
        void statusBar.setBackgroundColor?.({ color: '#00000000' });
        void statusBar.setStyle?.({ style: isLight ? 'LIGHT' : 'DARK' });
        if (prefs.statusBarSpace) {
          void statusBar.show?.();
        } else {
          void statusBar.hide?.();
        }
      } catch {
        // Ignore if native StatusBar unavailable
      }
    }
  }, [prefs]);

  const setAppTheme = useCallback((appTheme: AppThemeId) => {
    setPrefs((prev) => ({ ...prev, appTheme }));
  }, []);

  const setAccentColor = useCallback((accentColor: AccentColorId) => {
    setPrefs((prev) => ({ ...prev, accentColor }));
  }, []);

  const setChatTheme = useCallback((chatTheme: ChatThemeId) => {
    setPrefs((prev) => ({ ...prev, chatTheme }));
  }, []);

  const setBubbleShape = useCallback((bubbleShape: ChatBubbleShapeId) => {
    setPrefs((prev) => ({ ...prev, bubbleShape }));
  }, []);

  const setAnimateCards = useCallback((animateCards: boolean) => {
    setPrefs((prev) => ({ ...prev, animateCards }));
  }, []);

  const setAnimateTransitions = useCallback((animateTransitions: boolean) => {
    setPrefs((prev) => ({ ...prev, animateTransitions }));
  }, []);

  const setSnowMode = useCallback((snowMode: boolean) => {
    setPrefs((prev) => ({
      ...prev,
      snowMode,
      ...(snowMode && !prev.snowMode
        ? {
            snowFrostEnabled: true,
            snowFallingEnabled: true,
            snow3dDepthEnabled: true,
            snowShakeEnabled: true,
          }
        : {}),
    }));
  }, []);

  const setSnowFrostEnabled = useCallback((snowFrostEnabled: boolean) => {
    setPrefs((prev) => ({ ...prev, snowFrostEnabled }));
  }, []);

  const setSnowFallingEnabled = useCallback((snowFallingEnabled: boolean) => {
    setPrefs((prev) => ({ ...prev, snowFallingEnabled }));
  }, []);

  const setSnow3dDepthEnabled = useCallback((snow3dDepthEnabled: boolean) => {
    setPrefs((prev) => ({
      ...prev,
      snow3dDepthEnabled,
      ...(snow3dDepthEnabled ? {} : { snowShakeEnabled: false }),
    }));
  }, []);

  const setSnowShakeEnabled = useCallback((snowShakeEnabled: boolean) => {
    setPrefs((prev) => ({ ...prev, snowShakeEnabled }));
  }, []);

  const setHideCardDescriptions = useCallback((hideCardDescriptions: boolean) => {
    setPrefs((prev) => ({ ...prev, hideCardDescriptions }));
  }, []);

  const setDynamicIslandEnabled = useCallback((dynamicIslandEnabled: boolean) => {
    setPrefs((prev) => ({ ...prev, dynamicIslandEnabled }));
  }, []);

  const setIllustrationMode = useCallback((illustrationMode: boolean) => {
    setPrefs((prev) => ({ ...prev, illustrationMode }));
  }, []);

  const setIllustrationScope = useCallback((illustrationScope: IllustrationScope) => {
    setPrefs((prev) => ({ ...prev, illustrationScope }));
  }, []);

  const setStatusBarSpace = useCallback((statusBarSpace: boolean) => {
    setPrefs((prev) => ({ ...prev, statusBarSpace }));
  }, []);

  const setShowMessageNotifications = useCallback((showMessageNotifications: boolean) => {
    setPrefs((prev) => ({ ...prev, showMessageNotifications }));
  }, []);

  const setShowMessagePreviewInNotification = useCallback(
    (showMessagePreviewInNotification: boolean) => {
      setPrefs((prev) => ({ ...prev, showMessagePreviewInNotification }));
    },
    []
  );

  const setShowAccessNotifications = useCallback((showAccessNotifications: boolean) => {
    setPrefs((prev) => ({ ...prev, showAccessNotifications }));
  }, []);

  const setHomeViewMode = useCallback((homeViewMode: HomeViewMode) => {
    setPrefs((prev) => ({ ...prev, homeViewMode }));
  }, []);

  const setCenterNavAction = useCallback((centerNavAction: CenterNavAction) => {
    setPrefs((prev) => ({ ...prev, centerNavAction }));
  }, []);

  const reorderBentoCards = useCallback((fromId: ToolCardId, toId: ToolCardId) => {
    if (fromId === toId) return;
    setPrefs((prev) => {
      const fromTile = prev.bentoLayout.find((t) => t.id === fromId);
      const toTile = prev.bentoLayout.find((t) => t.id === toId);
      if (!fromTile || !toTile) return prev;
      const targetCol = clampSpan(toTile.col, 0, BENTO_COLS - fromTile.colSpan);
      const targetRow = toTile.row;
      const updated = prev.bentoLayout.map((item) =>
        item.id === fromId ? { ...item, col: targetCol, row: targetRow } : item
      );
      return { ...prev, bentoLayout: resolveWidgetLayout(updated, fromId) };
    });
  }, []);

  const moveBentoTileTo = useCallback(
    (id: ToolCardId, targetCol: number, targetRow: number, targetColSpan?: number) => {
      setPrefs((prev) => {
        const tile = prev.bentoLayout.find((t) => t.id === id);
        if (!tile) return prev;
        const nextColSpan =
          typeof targetColSpan === 'number'
            ? clampSpan(targetColSpan, 4, BENTO_COLS)
            : tile.colSpan;
        const safeCol = clampSpan(targetCol, 0, BENTO_COLS - nextColSpan);
        const safeRow = Math.max(0, Math.round(targetRow));
        if (tile.col === safeCol && tile.row === safeRow && tile.colSpan === nextColSpan) {
          return prev;
        }

        const updated = prev.bentoLayout.map((item) =>
          item.id === id
            ? { ...item, col: safeCol, row: safeRow, colSpan: nextColSpan }
            : item
        );
        return { ...prev, bentoLayout: resolveWidgetLayout(updated, id) };
      });
    },
    []
  );

  const resizeBentoTile = useCallback(
    (id: ToolCardId, col: number, row: number, colSpan: number, rowSpan: number) => {
      const safeColSpan = clampSpan(colSpan, 4, BENTO_COLS);
      const safeRowSpan = clampSpan(rowSpan, 2, 9);
      const safeCol = clampSpan(col, 0, BENTO_COLS - safeColSpan);
      const safeRow = Math.max(0, Math.round(row));
      setPrefs((prev) => {
        const current = prev.bentoLayout.find((t) => t.id === id);
        if (
          current &&
          current.col === safeCol &&
          current.row === safeRow &&
          current.colSpan === safeColSpan &&
          current.rowSpan === safeRowSpan
        ) {
          return prev;
        }
        const updated = prev.bentoLayout.map((item) =>
          item.id === id
            ? { ...item, col: safeCol, row: safeRow, colSpan: safeColSpan, rowSpan: safeRowSpan }
            : item
        );
        return { ...prev, bentoLayout: resolveWidgetLayout(updated, id) };
      });
    },
    []
  );

  const resizeBentoCard = useCallback((id: ToolCardId, colSpan: number, rowSpan: number) => {
    setPrefs((prev) => {
      const current = prev.bentoLayout.find((t) => t.id === id);
      if (!current) return prev;
      const safeColSpan = clampSpan(colSpan, 4, BENTO_COLS);
      const safeRowSpan = clampSpan(rowSpan, 2, 9);
      const safeCol = clampSpan(current.col, 0, BENTO_COLS - safeColSpan);
      const updated = prev.bentoLayout.map((item) =>
        item.id === id
          ? { ...item, col: safeCol, colSpan: safeColSpan, rowSpan: safeRowSpan }
          : item
      );
      return { ...prev, bentoLayout: resolveWidgetLayout(updated, id) };
    });
  }, []);

  const compactBentoLayout = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      bentoLayout: resolveWidgetLayout(prev.bentoLayout),
    }));
  }, []);

  const resetHomeLayout = useCallback(() => {
    setPrefs((prev) => ({ ...prev, bentoLayout: DEFAULT_BENTO_LAYOUT }));
  }, []);

  const isLightTheme = prefs.appTheme === 'light';

  const activeChatTheme = useMemo(() => {
    const base = CHAT_THEMES.find((t) => t.id === prefs.chatTheme) || CHAT_THEMES[0];
    const isBlueAccent = prefs.accentColor === 'blue';
    if (!isLightTheme) {
      if (base.id === 'rust' && isBlueAccent) {
        return {
          ...base,
          mineBg: 'bg-[#1D2B4A]',
          mineTailHex: '#1D2B4A',
          mineText: 'text-[#F1F5F9]',
          otherBg: 'bg-[#151A26]',
          otherTailHex: '#151A26',
          otherText: 'text-[#F1F5F9]',
          replyBorder: 'border-[var(--accent-core)]',
          replyName: 'text-[var(--accent-grad-from)]',
          canvasTint: 'rgba(100, 124, 196, 0.02)',
          composerClass:
            'border-0 bg-[var(--bg-input)] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
        };
      }
      return {
        ...base,
        composerClass:
          'border-0 bg-[var(--bg-input)] shadow-[0_2px_10px_rgba(0,0,0,0.22)]',
      };
    }
    if (base.id === 'rust' && isBlueAccent) {
      return {
        ...base,
        ...LIGHT_CHAT_THEMES[base.id],
        mineBg: 'bg-[#3c4e86]',
        mineTailHex: '#3c4e86',
        mineText: 'text-white',
        replyBorder: 'border-[#3c4e86]',
        replyName: 'text-[#3c4e86]',
        canvasTint: 'rgba(66, 86, 148, 0.02)',
        composerClass:
          'border-0 bg-[var(--bg-input)] shadow-[0_2px_8px_rgba(15,23,42,0.06)]',
      };
    }
    return {
      ...base,
      ...LIGHT_CHAT_THEMES[base.id],
    };
  }, [prefs.chatTheme, prefs.accentColor, isLightTheme]);

  const activeBubbleShape = useMemo(
    () => BUBBLE_SHAPES.find((s) => s.id === prefs.bubbleShape) || BUBBLE_SHAPES[0],
    [prefs.bubbleShape]
  );

  const value = useMemo<AppPreferencesContextValue>(
    () => ({
      ...prefs,
      isLightTheme,
      activeChatTheme,
      activeBubbleShape,
      setAppTheme,
      setAccentColor,
      setChatTheme,
      setBubbleShape,
      setAnimateCards,
      setAnimateTransitions,
      setSnowMode,
      setSnowFrostEnabled,
      setSnowFallingEnabled,
      setSnow3dDepthEnabled,
      setSnowShakeEnabled,
      setHideCardDescriptions,
      setDynamicIslandEnabled,
      setIllustrationMode,
      setIllustrationScope,
      setStatusBarSpace,
      setShowMessageNotifications,
      setShowMessagePreviewInNotification,
      setShowAccessNotifications,
      setHomeViewMode,
      setCenterNavAction,
      reorderBentoCards,
      moveBentoTileTo,
      resizeBentoCard,
      resizeBentoTile,
      compactBentoLayout,
      resetHomeLayout,
    }),
    [
      prefs,
      isLightTheme,
      activeChatTheme,
      activeBubbleShape,
      setAppTheme,
      setAccentColor,
      setChatTheme,
      setBubbleShape,
      setAnimateCards,
      setAnimateTransitions,
      setSnowMode,
      setSnowFrostEnabled,
      setSnowFallingEnabled,
      setSnow3dDepthEnabled,
      setSnowShakeEnabled,
      setHideCardDescriptions,
      setDynamicIslandEnabled,
      setIllustrationMode,
      setIllustrationScope,
      setStatusBarSpace,
      setShowMessageNotifications,
      setShowMessagePreviewInNotification,
      setShowAccessNotifications,
      setHomeViewMode,
      setCenterNavAction,
      reorderBentoCards,
      moveBentoTileTo,
      resizeBentoCard,
      resizeBentoTile,
      compactBentoLayout,
      resetHomeLayout,
    ]
  );

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
};

export function useAppPreferences(): AppPreferencesContextValue {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error('useAppPreferences must be used within AppPreferencesProvider');
  }
  return ctx;
}
