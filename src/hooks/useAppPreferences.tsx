import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ToolCardId } from '../components/GlassToolCard';

export type AppThemeId = 'obsidian' | 'slate' | 'ember' | 'light';
export type ChatThemeId = 'rust' | 'ocean' | 'graphite' | 'violet' | 'forest';
export type HomeViewMode = 'bento' | 'grid' | 'list';

export interface BentoTileConfig {
  id: ToolCardId;
  colSpan: 1 | 2;
  rowSpan: 1 | 2;
}

export interface AppThemeMeta {
  id: AppThemeId;
  label: string;
  description: string;
  previewBg: string;
  previewCard: string;
  previewAccent: string;
}

export interface ChatThemeMeta {
  id: ChatThemeId;
  label: string;
  swatch: string;
  mineBg: string;
  mineText: string;
  otherBg: string;
  otherText: string;
  replyBorder: string;
  replyName: string;
  canvasTint: string;
}

export const APP_THEMES: AppThemeMeta[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Deep matte carbon dark',
    previewBg: '#08080C',
    previewCard: '#14151D',
    previewAccent: '#EA580C',
  },
  {
    id: 'slate',
    label: 'Midnight Slate',
    description: 'Cool deep indigo-slate',
    previewBg: '#090D16',
    previewCard: '#131B2B',
    previewAccent: '#EA580C',
  },
  {
    id: 'ember',
    label: 'Warm Ember',
    description: 'Smoked espresso bronze',
    previewBg: '#0E0A09',
    previewCard: '#1C1412',
    previewAccent: '#EA580C',
  },
  {
    id: 'light',
    label: 'Clean Light',
    description: 'Crisp studio daylight',
    previewBg: '#F4F4F6',
    previewCard: '#FFFFFF',
    previewAccent: '#EA580C',
  },
];

export const CHAT_THEMES: ChatThemeMeta[] = [
  {
    id: 'rust',
    label: 'Rust Ember',
    swatch: '#C2410C',
    mineBg: 'bg-[#351B11]',
    mineText: 'text-white',
    otherBg: 'bg-[#191A21]',
    otherText: 'text-zinc-100',
    replyBorder: 'border-[#EA580C]',
    replyName: 'text-[#FDBA74]',
    canvasTint: 'rgba(234, 88, 12, 0.03)',
  },
  {
    id: 'ocean',
    label: 'Ocean Glass',
    swatch: '#0369A1',
    mineBg: 'bg-[#0F2A3D]',
    mineText: 'text-white',
    otherBg: 'bg-[#171B24]',
    otherText: 'text-zinc-100',
    replyBorder: 'border-[#38BDF8]',
    replyName: 'text-[#7DD3FC]',
    canvasTint: 'rgba(14, 165, 233, 0.03)',
  },
  {
    id: 'graphite',
    label: 'Graphite Mono',
    swatch: '#3F3F46',
    mineBg: 'bg-[#27272E]',
    mineText: 'text-white',
    otherBg: 'bg-[#17171C]',
    otherText: 'text-zinc-100',
    replyBorder: 'border-zinc-300',
    replyName: 'text-zinc-200',
    canvasTint: 'rgba(255, 255, 255, 0.015)',
  },
  {
    id: 'violet',
    label: 'Violet Dusk',
    swatch: '#6D28D9',
    mineBg: 'bg-[#281A45]',
    mineText: 'text-white',
    otherBg: 'bg-[#181722]',
    otherText: 'text-zinc-100',
    replyBorder: 'border-[#A78BFA]',
    replyName: 'text-[#DDD6FE]',
    canvasTint: 'rgba(139, 92, 246, 0.03)',
  },
  {
    id: 'forest',
    label: 'Forest Ink',
    swatch: '#047857',
    mineBg: 'bg-[#0F2E26]',
    mineText: 'text-white',
    otherBg: 'bg-[#161B1A]',
    otherText: 'text-zinc-100',
    replyBorder: 'border-[#34D399]',
    replyName: 'text-[#A7F3D0]',
    canvasTint: 'rgba(16, 185, 129, 0.03)',
  },
];

export const LIGHT_CHAT_THEMES: Record<ChatThemeId, Pick<ChatThemeMeta, 'mineBg' | 'mineText' | 'otherBg' | 'otherText'>> = {
  rust: {
    mineBg: 'bg-[#EA580C]',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherText: 'text-zinc-900',
  },
  ocean: {
    mineBg: 'bg-[#0284C7]',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherText: 'text-zinc-900',
  },
  graphite: {
    mineBg: 'bg-[#27272A]',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherText: 'text-zinc-900',
  },
  violet: {
    mineBg: 'bg-[#7C3AED]',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherText: 'text-zinc-900',
  },
  forest: {
    mineBg: 'bg-[#059669]',
    mineText: 'text-white',
    otherBg: 'bg-white shadow-sm',
    otherText: 'text-zinc-900',
  },
};

export const DEFAULT_BENTO_LAYOUT: BentoTileConfig[] = [
  { id: 'drop', colSpan: 1, rowSpan: 2 },
  { id: 'mirror', colSpan: 1, rowSpan: 1 },
  { id: 'clipboard', colSpan: 1, rowSpan: 1 },
  { id: 'touchpad', colSpan: 2, rowSpan: 1 },
  { id: 'audio', colSpan: 1, rowSpan: 1 },
  { id: 'gallery', colSpan: 1, rowSpan: 2 },
  { id: 'apps', colSpan: 1, rowSpan: 1 },
  { id: 'processes', colSpan: 1, rowSpan: 1 },
  { id: 'pip', colSpan: 1, rowSpan: 1 },
  { id: 'lock', colSpan: 1, rowSpan: 1 },
  { id: 'settings', colSpan: 1, rowSpan: 1 },
];

const PREFS_STORAGE_KEY = 'ad_rusty_app_prefs_v2';

interface StoredPrefs {
  appTheme: AppThemeId;
  chatTheme: ChatThemeId;
  animateCards: boolean;
  animateTransitions: boolean;
  homeViewMode: HomeViewMode;
  bentoLayout: BentoTileConfig[];
}

const VALID_APP_THEMES: AppThemeId[] = ['obsidian', 'slate', 'ember', 'light'];
const VALID_CHAT_THEMES: ChatThemeId[] = ['rust', 'ocean', 'graphite', 'violet', 'forest'];
const VALID_TOOL_IDS = new Set<ToolCardId>(DEFAULT_BENTO_LAYOUT.map((t) => t.id));

function readStoredPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      const appTheme = VALID_APP_THEMES.includes(parsed.appTheme as AppThemeId)
        ? (parsed.appTheme as AppThemeId)
        : 'obsidian';
      const chatTheme = VALID_CHAT_THEMES.includes(parsed.chatTheme as ChatThemeId)
        ? (parsed.chatTheme as ChatThemeId)
        : 'rust';
      const homeViewMode: HomeViewMode =
        parsed.homeViewMode === 'grid' || parsed.homeViewMode === 'list' ? parsed.homeViewMode : 'bento';

      let bentoLayout = DEFAULT_BENTO_LAYOUT;
      if (Array.isArray(parsed.bentoLayout)) {
        const seen = new Set<ToolCardId>();
        const cleaned: BentoTileConfig[] = [];
        for (const item of parsed.bentoLayout) {
          if (item && VALID_TOOL_IDS.has(item.id) && !seen.has(item.id)) {
            seen.add(item.id);
            cleaned.push({
              id: item.id,
              colSpan: item.colSpan === 2 ? 2 : 1,
              rowSpan: item.rowSpan === 2 ? 2 : 1,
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
        animateCards: typeof parsed.animateCards === 'boolean' ? parsed.animateCards : true,
        animateTransitions:
          typeof parsed.animateTransitions === 'boolean' ? parsed.animateTransitions : true,
        homeViewMode,
        bentoLayout,
      };
    }
  } catch {
    // Ignore storage parse error
  }
  return {
    appTheme: 'obsidian',
    chatTheme: 'rust',
    animateCards: true,
    animateTransitions: true,
    homeViewMode: 'bento',
    bentoLayout: DEFAULT_BENTO_LAYOUT,
  };
}

interface AppPreferencesContextValue extends StoredPrefs {
  isLightTheme: boolean;
  activeChatTheme: ChatThemeMeta;
  setAppTheme: (theme: AppThemeId) => void;
  setChatTheme: (theme: ChatThemeId) => void;
  setAnimateCards: (enabled: boolean) => void;
  setAnimateTransitions: (enabled: boolean) => void;
  setHomeViewMode: (mode: HomeViewMode) => void;
  reorderBentoCards: (fromId: ToolCardId, toId: ToolCardId) => void;
  resizeBentoCard: (id: ToolCardId, colSpan: 1 | 2, rowSpan: 1 | 2) => void;
  resetHomeLayout: () => void;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

export const AppPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<StoredPrefs>(() => readStoredPrefs());

  // Persist to localStorage & sync DOM data attributes for CSS tokens & animations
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

  const setAnimateCards = useCallback((animateCards: boolean) => {
    setPrefs((prev) => ({ ...prev, animateCards }));
  }, []);

  const setAnimateTransitions = useCallback((animateTransitions: boolean) => {
    setPrefs((prev) => ({ ...prev, animateTransitions }));
  }, []);

  const setHomeViewMode = useCallback((homeViewMode: HomeViewMode) => {
    setPrefs((prev) => ({ ...prev, homeViewMode }));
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

  const resizeBentoCard = useCallback((id: ToolCardId, colSpan: 1 | 2, rowSpan: 1 | 2) => {
    setPrefs((prev) => ({
      ...prev,
      bentoLayout: prev.bentoLayout.map((item) =>
        item.id === id ? { ...item, colSpan, rowSpan } : item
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

  const value = useMemo<AppPreferencesContextValue>(
    () => ({
      ...prefs,
      isLightTheme,
      activeChatTheme,
      setAppTheme,
      setChatTheme,
      setAnimateCards,
      setAnimateTransitions,
      setHomeViewMode,
      reorderBentoCards,
      resizeBentoCard,
      resetHomeLayout,
    }),
    [
      prefs,
      isLightTheme,
      activeChatTheme,
      setAppTheme,
      setChatTheme,
      setAnimateCards,
      setAnimateTransitions,
      setHomeViewMode,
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
