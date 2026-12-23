import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ToolCardId } from '../components/GlassToolCard';

export type AppThemeId = 'obsidian' | 'slate' | 'ember' | 'light';
export type ChatThemeId = 'rust' | 'ocean' | 'graphite' | 'violet' | 'forest';
export type ChatBubbleShapeId = 'tail' | 'pill' | 'soft' | 'sharp';
export type HomeViewMode = 'bento' | 'grid' | 'list';
export type CenterNavAction =
  | 'home'
  | 'touchpad'
  | 'gallery'
  | 'pip'
  | 'audio'
  | 'apps'
  | 'processes'
  | 'lock';

export const CENTER_NAV_OPTIONS: { id: CenterNavAction; label: string }[] = [
  { id: 'home', label: 'Home Hub' },
  { id: 'touchpad', label: 'Touchpad' },
  { id: 'gallery', label: 'Files & Gallery' },
  { id: 'pip', label: 'Video PiP' },
  { id: 'audio', label: 'Audio' },
  { id: 'apps', label: 'Apps' },
  { id: 'processes', label: 'Processes' },
  { id: 'lock', label: 'Lock' },
];

/**
 * 12-column square-cell Bento tile dimensions (colSpan: 4..12, rowSpan: 3..9).
 */
export interface BentoTileConfig {
  id: ToolCardId;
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
    label: 'Midnight',
    previewBg: '#080C15',
    previewCard: '#131B2B',
    previewAccent: '#38BDF8',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    cardOverlay: 'from-[#091224]/85 via-[#13203A]/55 to-[#090D16]/75',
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
  },
];

export const LIGHT_CHAT_THEMES: Record<
  ChatThemeId,
  Pick<ChatThemeMeta, 'mineBg' | 'mineTailHex' | 'mineText' | 'otherBg' | 'otherTailHex' | 'otherText'>
> = {
  rust: {
    mineBg: 'bg-[#EA580C]',
    mineTailHex: '#EA580C',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
  },
  forest: {
    mineBg: 'bg-[#D9FDD3]',
    mineTailHex: '#D9FDD3',
    mineText: 'text-[#111B21]',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-[#111B21]',
  },
  ocean: {
    mineBg: 'bg-[#0284C7]',
    mineTailHex: '#0284C7',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
  },
  violet: {
    mineBg: 'bg-[#7C3AED]',
    mineTailHex: '#7C3AED',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
  },
  graphite: {
    mineBg: 'bg-[#27272A]',
    mineTailHex: '#27272A',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherTailHex: '#FFFFFF',
    otherText: 'text-zinc-900',
  },
};

export const BUBBLE_SHAPES: BubbleShapeMeta[] = [
  {
    id: 'tail',
    label: 'Classic',
    mineRadius: 'rounded-[10px] rounded-tr-[2px]',
    otherRadius: 'rounded-[10px] rounded-tl-[2px]',
    mediaRadius: 'rounded-[10px]',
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
 * 12-column square-cell default layout:
 * Every row height == 1 column width (perfect invisible square grid!).
 * 6 cols = half width, 12 cols = full width, 3 rows = compact card, 6 rows = tall card.
 */
export const DEFAULT_BENTO_LAYOUT: BentoTileConfig[] = [
  { id: 'drop', colSpan: 6, rowSpan: 6 },
  { id: 'mirror', colSpan: 6, rowSpan: 3 },
  { id: 'clipboard', colSpan: 6, rowSpan: 3 },
  { id: 'touchpad', colSpan: 12, rowSpan: 3 },
  { id: 'audio', colSpan: 6, rowSpan: 3 },
  { id: 'gallery', colSpan: 6, rowSpan: 6 },
  { id: 'apps', colSpan: 6, rowSpan: 3 },
  { id: 'processes', colSpan: 6, rowSpan: 3 },
  { id: 'pip', colSpan: 6, rowSpan: 3 },
  { id: 'lock', colSpan: 6, rowSpan: 3 },
  { id: 'settings', colSpan: 6, rowSpan: 3 },
];

const PREFS_STORAGE_KEY = 'ad_rusty_app_prefs_v3';
const LEGACY_PREFS_KEYS = ['ad_rusty_app_prefs_v2', 'ad_rusty_app_prefs_v1'];

interface StoredPrefs {
  appTheme: AppThemeId;
  chatTheme: ChatThemeId;
  bubbleShape: ChatBubbleShapeId;
  animateCards: boolean;
  animateTransitions: boolean;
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
      if (Array.isArray(parsed.bentoLayout)) {
        const seen = new Set<ToolCardId>();
        const cleaned: BentoTileConfig[] = [];
        for (const item of parsed.bentoLayout) {
          if (item && VALID_TOOL_IDS.has(item.id) && !seen.has(item.id)) {
            seen.add(item.id);
            cleaned.push({
              id: item.id,
              colSpan: clampSpan(Number(item.colSpan) || 6, 4, 12),
              rowSpan: clampSpan(Number(item.rowSpan) || 3, 2, 9),
            });
          }
        }
        for (const def of DEFAULT_BENTO_LAYOUT) {
          if (!seen.has(def.id)) cleaned.push(def);
        }
        bentoLayout = cleaned;
      }

      return {
        appTheme,
        chatTheme,
        bubbleShape,
        animateCards: typeof parsed.animateCards === 'boolean' ? parsed.animateCards : true,
        animateTransitions:
          typeof parsed.animateTransitions === 'boolean' ? parsed.animateTransitions : true,
        homeViewMode,
        centerNavAction,
        bentoLayout,
      };
    }
  } catch {
    // Ignore storage parse error
  }
  return {
    appTheme: 'obsidian',
    chatTheme: 'rust',
    bubbleShape: 'tail',
    animateCards: true,
    animateTransitions: true,
    homeViewMode: 'bento',
    centerNavAction: 'home',
    bentoLayout: DEFAULT_BENTO_LAYOUT,
  };
}

interface AppPreferencesContextValue extends StoredPrefs {
  isLightTheme: boolean;
  activeChatTheme: ChatThemeMeta;
  activeBubbleShape: BubbleShapeMeta;
  setAppTheme: (theme: AppThemeId) => void;
  setChatTheme: (theme: ChatThemeId) => void;
  setBubbleShape: (shape: ChatBubbleShapeId) => void;
  setAnimateCards: (enabled: boolean) => void;
  setAnimateTransitions: (enabled: boolean) => void;
  setHomeViewMode: (mode: HomeViewMode) => void;
  setCenterNavAction: (action: CenterNavAction) => void;
  reorderBentoCards: (fromId: ToolCardId, toId: ToolCardId) => void;
  resizeBentoCard: (id: ToolCardId, colSpan: number, rowSpan: number) => void;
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
    root.dataset.animateCards = prefs.animateCards ? 'on' : 'off';
    root.dataset.animateTransitions = prefs.animateTransitions ? 'on' : 'off';
    if (prefs.appTheme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
  }, [prefs]);

  const setAppTheme = useCallback((appTheme: AppThemeId) => {
    setPrefs((prev) => ({ ...prev, appTheme }));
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

  const setHomeViewMode = useCallback((homeViewMode: HomeViewMode) => {
    setPrefs((prev) => ({ ...prev, homeViewMode }));
  }, []);

  const setCenterNavAction = useCallback((centerNavAction: CenterNavAction) => {
    setPrefs((prev) => ({ ...prev, centerNavAction }));
  }, []);

  const reorderBentoCards = useCallback((fromId: ToolCardId, toId: ToolCardId) => {
    if (fromId === toId) return;
    setPrefs((prev) => {
      const next = [...prev.bentoLayout];
      const fromIdx = next.findIndex((item) => item.id === fromId);
      const toIdx = next.findIndex((item) => item.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, bentoLayout: next };
    });
  }, []);

  const resizeBentoCard = useCallback((id: ToolCardId, colSpan: number, rowSpan: number) => {
    const safeCol = clampSpan(colSpan, 4, 12);
    const safeRow = clampSpan(rowSpan, 2, 9);
    setPrefs((prev) => ({
      ...prev,
      bentoLayout: prev.bentoLayout.map((item) =>
        item.id === id ? { ...item, colSpan: safeCol, rowSpan: safeRow } : item
      ),
    }));
  }, []);

  const resetHomeLayout = useCallback(() => {
    setPrefs((prev) => ({ ...prev, bentoLayout: DEFAULT_BENTO_LAYOUT }));
  }, []);

  const isLightTheme = prefs.appTheme === 'light';

  const activeChatTheme = useMemo(() => {
    const base = CHAT_THEMES.find((t) => t.id === prefs.chatTheme) || CHAT_THEMES[0];
    if (!isLightTheme) return base;
    return {
      ...base,
      ...LIGHT_CHAT_THEMES[base.id],
    };
  }, [prefs.chatTheme, isLightTheme]);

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
      setChatTheme,
      setBubbleShape,
      setAnimateCards,
      setAnimateTransitions,
      setHomeViewMode,
      setCenterNavAction,
      reorderBentoCards,
      resizeBentoCard,
      resetHomeLayout,
    }),
    [
      prefs,
      isLightTheme,
      activeChatTheme,
      activeBubbleShape,
      setAppTheme,
      setChatTheme,
      setBubbleShape,
      setAnimateCards,
      setAnimateTransitions,
      setHomeViewMode,
      setCenterNavAction,
      reorderBentoCards,
      resizeBentoCard,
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
