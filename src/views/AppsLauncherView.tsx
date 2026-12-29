import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AppWindow,
  ArrowUpDown,
  ExternalLink,
  GripVertical,
  LayoutGrid,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Rows3,
  Search,
  XCircle,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { DesktopAppItem, PeerRole } from '../types/rusty';
import { DesktopAppIcon } from '../components/DesktopAppIcon';
import { RustButton } from '../components/RustButton';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { ArcSpinner, ModernMenuIcon, RefreshArcIcon } from '../components/CustomIcons';

interface AppsLauncherViewProps {
  session: RustySessionApi;
  selfRole?: PeerRole;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
  onOpenMirror?: () => void;
}

type AppsLayoutMode = 'grid' | 'list';

const APPS_LAYOUT_KEY = 'ad_rusty_apps_layout_v1';
const APPS_ORDER_KEY = 'ad_rusty_apps_order_v1';

/** Single unified low-opacity geometric dot pattern & cohesive subtle surface tint for every app card */
const UNIFIED_CARD_PATTERN_STYLE: React.CSSProperties = {
  backgroundImage:
    'radial-gradient(circle at 12% 14%, rgba(255, 255, 255, 0.035), transparent 58%), radial-gradient(rgba(255, 255, 255, 0.048) 1px, transparent 1px)',
  backgroundSize: '100% 100%, 16px 16px',
};

function readSavedLayout(): AppsLayoutMode {
  try {
    return localStorage.getItem(APPS_LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function readSavedOrder(): string[] {
  try {
    const raw = localStorage.getItem(APPS_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface SortableGridCardProps {
  app: DesktopAppItem;
  isOpening: boolean;
  reorderMode: boolean;
  onActivate: (app: DesktopAppItem) => void;
  onContextMenu: (app: DesktopAppItem, e: React.MouseEvent) => void;
  onLongPressStart: (app: DesktopAppItem, e: React.PointerEvent) => void;
  onLongPressMove: (e: React.PointerEvent) => void;
  onLongPressCancel: () => void;
}

const SortableAppGridCard: React.FC<SortableGridCardProps> = ({
  app,
  isOpening,
  reorderMode,
  onActivate,
  onContextMenu,
  onLongPressStart,
  onLongPressMove,
  onLongPressCancel,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="group relative rounded-[18px]"
      {...(reorderMode ? { ...attributes, ...listeners } : {})}
    >
      <button
        type="button"
        onClick={() => onActivate(app)}
        onContextMenu={(e) => onContextMenu(app, e)}
        onPointerDown={(e) => {
          if (!reorderMode) onLongPressStart(app, e);
        }}
        onPointerMove={onLongPressMove}
        onPointerUp={onLongPressCancel}
        onPointerLeave={onLongPressCancel}
        onPointerCancel={onLongPressCancel}
        className={`surface-card relative w-full h-[122px] rounded-[18px] p-4 flex flex-col items-start justify-between text-left hover:bg-[var(--bg-subtle)]/75 active:scale-[0.985] transition-all overflow-hidden ${
          reorderMode ? 'touch-none cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
      >
        <span
          aria-hidden="true"
          style={UNIFIED_CARD_PATTERN_STYLE}
          className="pointer-events-none absolute inset-0 rounded-[18px] opacity-80 group-hover:opacity-100 transition-opacity duration-200"
        />
        <div className="relative z-10 w-full flex items-center justify-between h-10">
          {isOpening ? (
            <ArcSpinner size={26} className="text-[var(--text-primary)]" />
          ) : (
            <DesktopAppIcon
              executable={app.executable}
              name={app.name}
              iconDataUrl={app.iconDataUrl}
              size={38}
              isRunning={app.isRunning}
            />
          )}
        </div>
        <div className="relative z-10 w-full min-w-0">
          <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">{app.name}</p>
          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{app.executable}</p>
        </div>
      </button>

      {/* Drag handle — always visible in reorder mode, subtle hover on desktop */}
      <button
        type="button"
        data-drag-handle="true"
        {...(!reorderMode ? { ...attributes, ...listeners } : {})}
        onPointerDownCapture={(e) => {
          e.stopPropagation();
          onLongPressCancel();
        }}
        onClick={(e) => e.stopPropagation()}
        aria-label={`Drag to reorder ${app.name}`}
        className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] touch-none cursor-grab active:cursor-grabbing transition-opacity ${
          reorderMode
            ? 'opacity-100 bg-black/30 pointer-events-none'
            : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
        }`}
      >
        <GripVertical className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

interface SortableListRowProps {
  app: DesktopAppItem;
  isOpening: boolean;
  reorderMode: boolean;
  onActivate: (app: DesktopAppItem) => void;
  onContextMenu: (app: DesktopAppItem, e: React.MouseEvent) => void;
  onLongPressStart: (app: DesktopAppItem, e: React.PointerEvent) => void;
  onLongPressMove: (e: React.PointerEvent) => void;
  onLongPressCancel: () => void;
}

const SortableAppListRow: React.FC<SortableListRowProps> = ({
  app,
  isOpening,
  reorderMode,
  onActivate,
  onContextMenu,
  onLongPressStart,
  onLongPressMove,
  onLongPressCancel,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onContextMenu={(e) => onContextMenu(app, e)}
      onPointerDown={(e) => {
        if (!reorderMode) onLongPressStart(app, e);
      }}
      onPointerMove={onLongPressMove}
      onPointerUp={onLongPressCancel}
      onPointerLeave={onLongPressCancel}
      onPointerCancel={onLongPressCancel}
      {...(reorderMode ? { ...attributes, ...listeners } : {})}
      className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
        reorderMode
          ? 'touch-none cursor-grab active:cursor-grabbing'
          : 'hover:bg-[var(--bg-subtle)]/50'
      }`}
    >
      <button
        type="button"
        onClick={() => onActivate(app)}
        className="flex-1 min-w-0 text-left flex items-center gap-3.5 cursor-pointer"
      >
        <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)]/65 flex items-center justify-center shrink-0">
          {isOpening ? (
            <ArcSpinner size={20} className="text-[var(--text-primary)]" />
          ) : (
            <DesktopAppIcon
              executable={app.executable}
              name={app.name}
              iconDataUrl={app.iconDataUrl}
              size={28}
              isRunning={app.isRunning}
            />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium truncate text-[var(--text-primary)]">{app.name}</p>
          <p className="text-[11px] text-[var(--text-muted)] truncate">{app.executable}</p>
        </div>
      </button>

      <button
        type="button"
        data-drag-handle="true"
        {...(!reorderMode ? { ...attributes, ...listeners } : {})}
        onPointerDownCapture={(e) => {
          e.stopPropagation();
          onLongPressCancel();
        }}
        onClick={(e) => e.stopPropagation()}
        aria-label={`Drag to reorder ${app.name}`}
        className={`w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] touch-none cursor-grab active:cursor-grabbing shrink-0 ${
          reorderMode ? 'pointer-events-none text-[var(--text-primary)]' : ''
        }`}
      >
        <GripVertical className="w-4 h-4" />
      </button>
    </div>
  );
};

export const AppsLauncherView: React.FC<AppsLauncherViewProps> = ({
  session,
  selfRole = 'pc',
  sheetOpen = false,
  onCloseSheet,
  onOpenMirror,
}) => {
  const [query, setQuery] = useState('');
  const [layoutMode, setLayoutMode] = useState<AppsLayoutMode>(() => readSavedLayout());
  const [customOrder, setCustomOrder] = useState<string[]>(() => readSavedOrder());
  const [reorderMode, setReorderMode] = useState(false);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newExe, setNewExe] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [alreadyOpenNotice, setAlreadyOpenNotice] = useState<{ id: string; name: string } | null>(
    null
  );
  const [contextApp, setContextApp] = useState<DesktopAppItem | null>(null);
  const [desktopMenu, setDesktopMenu] = useState<{
    app: DesktopAppItem;
    x: number;
    y: number;
  } | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const isDraggingRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 160, tolerance: 6 },
    })
  );

  const apps = session.state?.apps ?? [];
  const processes = session.state?.processes ?? [];

  const updateLayoutMode = (next: AppsLayoutMode) => {
    setLayoutMode(next);
    try {
      localStorage.setItem(APPS_LAYOUT_KEY, next);
    } catch {
      // Ignore
    }
  };

  const persistOrder = (nextOrder: string[]) => {
    setCustomOrder(nextOrder);
    try {
      localStorage.setItem(APPS_ORDER_KEY, JSON.stringify(nextOrder));
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (!desktopMenu) return;
    const close = () => setDesktopMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [desktopMenu]);

  useEffect(() => {
    if (!optionsMenuOpen || selfRole !== 'pc') return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOptionsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [optionsMenuOpen, selfRole]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Cross-reference running status cleanly on client for instant UI feedback
  const enrichedApps = useMemo(() => {
    const runningSet = new Set(
      processes.map((p) => p.name.toLowerCase().replace(/\.exe$/i, ''))
    );
    return apps.map((app) => {
      const exeBase = app.executable.toLowerCase().replace(/\.exe$/i, '');
      const running = Boolean(app.isRunning) || (exeBase.length > 0 && runningSet.has(exeBase));
      return { ...app, isRunning: running };
    });
  }, [apps, processes]);

  // Show ALL apps by default (pinned first, then custom saved order, then alphabetical)
  const pinned = useMemo(() => {
    const rank = new Map<string, number>();
    customOrder.forEach((id, idx) => rank.set(id, idx));
    return [...enrichedApps].sort((a, b) => {
      if (customOrder.length > 0) {
        const ra = rank.has(a.id) ? rank.get(a.id)! : 99999;
        const rb = rank.has(b.id) ? rank.get(b.id)! : 99999;
        if (ra !== rb) return ra - rb;
      }
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }, [enrichedApps, customOrder]);

  const pinnedIds = useMemo(() => pinned.map((a) => a.id), [pinned]);

  const activeDragApp = useMemo(
    () => (activeDragId ? pinned.find((a) => a.id === activeDragId) ?? null : null),
    [activeDragId, pinned]
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return enrichedApps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.executable.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [enrichedApps, query]);

  const cancelLongPress = () => {
    longPressOriginRef.current = null;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    isDraggingRef.current = true;
    cancelLongPress();
    setContextApp(null);
    setDesktopMenu(null);
    setActiveDragId(String(event.active.id));
    if (navigator.vibrate) navigator.vibrate(10);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    isDraggingRef.current = false;
    setActiveDragId(null);
    if (!over || active.id === over.id) return;
    const oldIndex = pinnedIds.indexOf(String(active.id));
    const newIndex = pinnedIds.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    const nextOrder = arrayMove(pinnedIds, oldIndex, newIndex);
    persistOrder(nextOrder);
  };

  const findRunningProcessForApp = (app: DesktopAppItem) => {
    const base = app.executable.toLowerCase().replace(/\.exe$/i, '');
    return processes.find((p) => p.name.toLowerCase().replace(/\.exe$/i, '') === base);
  };

  const handleActivateApp = (app: DesktopAppItem) => {
    if (reorderMode || activeDragId || isDraggingRef.current) return;
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }

    if (app.isRunning) {
      session.focusDesktopApp(app);
      setAlreadyOpenNotice({ id: app.id, name: app.name });
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => {
        setAlreadyOpenNotice((cur) => (cur?.id === app.id ? null : cur));
      }, 2400);
      return;
    }

    setOpeningId(app.id);
    session.launchApp(app.id);
    window.setTimeout(() => {
      setOpeningId((cur) => (cur === app.id ? null : cur));
    }, 1150);
  };

  const handleLongPressStart = (app: DesktopAppItem, e: React.PointerEvent) => {
    if (reorderMode || isDraggingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest?.('[data-drag-handle="true"]')) return;
    longPressFiredRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      if (isDraggingRef.current || reorderMode || !longPressOriginRef.current) return;
      longPressFiredRef.current = true;
      longPressOriginRef.current = null;
      if (navigator.vibrate) navigator.vibrate(14);
      setContextApp(app);
    }, 480);
  };

  const handleLongPressMove = (e: React.PointerEvent) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 7) {
      cancelLongPress();
    }
  };

  const handleContextMenuApp = (app: DesktopAppItem, e: React.MouseEvent) => {
    e.preventDefault();
    cancelLongPress();
    if (selfRole === 'pc') {
      const menuW = 224;
      const menuH = app.isRunning ? 200 : 120;
      const x = Math.max(12, Math.min(window.innerWidth - menuW - 12, e.clientX));
      const y = Math.max(12, Math.min(window.innerHeight - menuH - 12, e.clientY));
      setDesktopMenu({ app, x, y });
    } else {
      setContextApp(app);
    }
  };

  const handleStreamWindow = (app: DesktopAppItem) => {
    session.requestAppWindowStream(app);
    setContextApp(null);
    setDesktopMenu(null);
    onOpenMirror?.();
  };

  const handleRefreshApps = () => {
    setRefreshing(true);
    session.refreshNativeApps();
    window.setTimeout(() => setRefreshing(false), 750);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newExe.trim()) return;
    session.addCustomApp(newName.trim(), newExe.trim(), 'System' as DesktopAppItem['category']);
    setNewName('');
    setNewExe('');
    setAddOpen(false);
  };

  const activeMenuProc = contextApp ? findRunningProcessForApp(contextApp) : undefined;
  const desktopMenuProc = desktopMenu ? findRunningProcessForApp(desktopMenu.app) : undefined;
  const mobileOptionsOpen = sheetOpen || (selfRole !== 'pc' && optionsMenuOpen);

  const closeMobileOptions = () => {
    setOptionsMenuOpen(false);
    onCloseSheet?.();
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 select-none">
      {/* Minimal Search Bar + Clean Menu Trigger (Layout & Reorder live inside Menu) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search installed PC apps..."
            className="w-full h-11 pl-10 pr-4 rounded-xl surface-card text-sm placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        <div ref={menuContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setOptionsMenuOpen((v) => !v)}
            aria-label="Apps menu"
            aria-expanded={optionsMenuOpen}
            className="h-11 w-11 rounded-xl surface-card hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
          >
            <ModernMenuIcon className="w-[18px] h-[18px]" />
          </button>

          {selfRole === 'pc' && optionsMenuOpen && (
            <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-56 rounded-[15px] desktop-popover p-1.5 animate-popover">
              <button
                type="button"
                onClick={() => {
                  updateLayoutMode(layoutMode === 'grid' ? 'list' : 'grid');
                  setOptionsMenuOpen(false);
                }}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                {layoutMode === 'grid' ? (
                  <Rows3 className="w-4 h-4 text-[var(--text-secondary)]" />
                ) : (
                  <LayoutGrid className="w-4 h-4 text-[var(--text-secondary)]" />
                )}
                <span>{layoutMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setReorderMode((v) => !v);
                  setOptionsMenuOpen(false);
                }}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <ArrowUpDown className="w-4 h-4 text-[var(--text-secondary)]" />
                <span>{reorderMode ? 'Finish Reordering' : 'Reorder Apps'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  handleRefreshApps();
                  setOptionsMenuOpen(false);
                }}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <RefreshArcIcon size={15} spinning={refreshing} className="text-[var(--text-secondary)]" />
                <span>Refresh Apps</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOptionsMenuOpen(false);
                  setAddOpen(true);
                }}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[var(--text-secondary)]" />
                <span>Add Custom App</span>
              </button>

              {customOrder.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    persistOrder([]);
                    setOptionsMenuOpen(false);
                  }}
                  className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Reset Order</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {reorderMode && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)]">
          <p className="text-xs text-[var(--text-secondary)]">
            Drag any app to rearrange your order
          </p>
          <button
            type="button"
            onClick={() => setReorderMode(false)}
            className="text-xs font-semibold text-[var(--accent-core)] shrink-0 cursor-pointer"
          >
            Done
          </button>
        </div>
      )}

      {/* Transient Compact Notice When Clicking an Already-Open App */}
      {alreadyOpenNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium text-[var(--text-primary)] shadow-2xl whitespace-nowrap animate-backdrop">
          {alreadyOpenNotice.name} is already open
        </div>
      )}

      {query.trim().length > 0 ? (
        <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
          {searchResults.map((app) => {
            const isOpening = openingId === app.id;
            return (
              <div
                key={app.id}
                onContextMenu={(e) => handleContextMenuApp(app, e)}
                onPointerDown={(e) => handleLongPressStart(app, e)}
                onPointerMove={handleLongPressMove}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleActivateApp(app)}
                  className="flex-1 min-w-0 text-left flex items-center gap-3.5"
                >
                  <div className="w-9 h-9 flex items-center justify-center shrink-0">
                    {isOpening ? (
                      <ArcSpinner size={22} className="text-[var(--text-primary)]" />
                    ) : (
                      <DesktopAppIcon
                        executable={app.executable}
                        name={app.name}
                        iconDataUrl={app.iconDataUrl}
                        size={30}
                        isRunning={app.isRunning}
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{app.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">{app.executable}</p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => session.togglePinApp(app.id)}
                    aria-label={app.pinned ? `Unpin ${app.name}` : `Pin ${app.name}`}
                    className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                      app.pinned
                        ? 'text-[#EA580C]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {app.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            );
          })}
          {searchResults.length === 0 && (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No matching PC apps
            </div>
          )}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            isDraggingRef.current = false;
            setActiveDragId(null);
          }}
        >
          <SortableContext
            items={pinnedIds}
            strategy={layoutMode === 'list' ? verticalListSortingStrategy : rectSortingStrategy}
          >
            {layoutMode === 'list' ? (
              <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
                {pinned.map((app) => (
                  <SortableAppListRow
                    key={app.id}
                    app={app}
                    isOpening={openingId === app.id}
                    reorderMode={reorderMode}
                    onActivate={handleActivateApp}
                    onContextMenu={handleContextMenuApp}
                    onLongPressStart={handleLongPressStart}
                    onLongPressMove={handleLongPressMove}
                    onLongPressCancel={cancelLongPress}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {pinned.map((app) => (
                  <SortableAppGridCard
                    key={app.id}
                    app={app}
                    isOpening={openingId === app.id}
                    reorderMode={reorderMode}
                    onActivate={handleActivateApp}
                    onContextMenu={handleContextMenuApp}
                    onLongPressStart={handleLongPressStart}
                    onLongPressMove={handleLongPressMove}
                    onLongPressCancel={cancelLongPress}
                  />
                ))}
              </div>
            )}
          </SortableContext>

          <DragOverlay adjustScale={false} dropAnimation={{ duration: 180, easing: 'ease-out' }}>
            {activeDragApp ? (
              layoutMode === 'list' ? (
                <div className="px-3.5 py-3 rounded-2xl surface-elevated shadow-2xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)]/65 flex items-center justify-center shrink-0">
                      <DesktopAppIcon
                        executable={activeDragApp.executable}
                        name={activeDragApp.name}
                        iconDataUrl={activeDragApp.iconDataUrl}
                        size={28}
                        isRunning={activeDragApp.isRunning}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate text-[var(--text-primary)]">
                        {activeDragApp.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {activeDragApp.executable}
                      </p>
                    </div>
                  </div>
                  <GripVertical className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
                </div>
              ) : (
                <div className="relative h-[122px] rounded-[18px] surface-elevated p-4 flex flex-col items-start justify-between shadow-2xl scale-[1.03] overflow-hidden">
                  <span
                    aria-hidden="true"
                    style={UNIFIED_CARD_PATTERN_STYLE}
                    className="pointer-events-none absolute inset-0 rounded-[18px]"
                  />
                  <div className="relative z-10 h-10 flex items-center">
                    <DesktopAppIcon
                      executable={activeDragApp.executable}
                      name={activeDragApp.name}
                      iconDataUrl={activeDragApp.iconDataUrl}
                      size={38}
                      isRunning={activeDragApp.isRunning}
                    />
                  </div>
                  <div className="relative z-10 w-full min-w-0">
                    <p className="text-sm font-medium truncate text-[var(--text-primary)]">
                      {activeDragApp.name}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {activeDragApp.executable}
                    </p>
                  </div>
                </div>
              )
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* Desktop Right-Click Popover Menu */}
      {desktopMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: desktopMenu.x, top: desktopMenu.y }}
          className="fixed z-50 w-56 rounded-[15px] desktop-popover p-1.5 animate-popover"
        >
          {desktopMenu.app.isRunning && (
            <button
              type="button"
              onClick={() => handleStreamWindow(desktopMenu.app)}
              className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <AppWindow className="w-4 h-4 text-[#EA580C]" />
              <span>View &amp; Control Window</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const target = desktopMenu.app;
              setDesktopMenu(null);
              handleActivateApp(target);
            }}
            className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4 text-[var(--text-secondary)]" />
            <span>{desktopMenu.app.isRunning ? 'Focus Window' : 'Open App'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              session.togglePinApp(desktopMenu.app.id);
              setDesktopMenu(null);
            }}
            className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            {desktopMenu.app.pinned ? (
              <PinOff className="w-4 h-4 text-[var(--text-secondary)]" />
            ) : (
              <Pin className="w-4 h-4 text-[var(--text-secondary)]" />
            )}
            <span>{desktopMenu.app.pinned ? 'Unpin App' : 'Pin App'}</span>
          </button>
          {desktopMenuProc && (
            <button
              type="button"
              onClick={() => {
                session.killProcess(desktopMenuProc.pid);
                setDesktopMenu(null);
              }}
              className="w-full h-9 px-3 rounded-[10px] hover:bg-red-500/12 text-xs font-medium text-red-400 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              <span>Close App</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile Options Sheet (Layout Switch + Reorder + Refresh + Add App) */}
      <ActionSheet open={mobileOptionsOpen} onClose={closeMobileOptions} title="Apps Options">
        <div className="space-y-2">
          <SheetOptionRow
            icon={
              layoutMode === 'grid' ? (
                <Rows3 className="w-[18px] h-[18px]" />
              ) : (
                <LayoutGrid className="w-[18px] h-[18px]" />
              )
            }
            label={layoutMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}
            onClick={() => {
              updateLayoutMode(layoutMode === 'grid' ? 'list' : 'grid');
              closeMobileOptions();
            }}
          />
          <SheetOptionRow
            icon={<ArrowUpDown className="w-[18px] h-[18px]" />}
            label={reorderMode ? 'Finish Reordering' : 'Reorder Apps'}
            onClick={() => {
              setReorderMode((v) => !v);
              closeMobileOptions();
            }}
          />
          <SheetOptionRow
            icon={<RefreshArcIcon size={17} spinning={refreshing} />}
            label="Refresh Apps"
            onClick={() => {
              handleRefreshApps();
              closeMobileOptions();
            }}
          />
          <SheetOptionRow
            icon={<Plus className="w-[18px] h-[18px]" />}
            label="Add Custom App"
            onClick={() => {
              closeMobileOptions();
              setAddOpen(true);
            }}
          />
          {customOrder.length > 0 && (
            <SheetOptionRow
              icon={<RotateCcw className="w-[18px] h-[18px]" />}
              label="Reset App Order"
              onClick={() => {
                persistOrder([]);
                closeMobileOptions();
              }}
            />
          )}
        </div>
      </ActionSheet>

      {/* Mobile Long-Press App Options Bottom Sheet */}
      <ActionSheet
        open={Boolean(contextApp)}
        onClose={() => setContextApp(null)}
        title={contextApp?.name || 'App'}
      >
        {contextApp && (
          <div className="space-y-2">
            {contextApp.isRunning && (
              <SheetOptionRow
                icon={<AppWindow className="w-[18px] h-[18px] text-[#EA580C]" />}
                label="View & Control Window"
                showChevron
                onClick={() => handleStreamWindow(contextApp)}
              />
            )}
            <SheetOptionRow
              icon={<ExternalLink className="w-[18px] h-[18px]" />}
              label={contextApp.isRunning ? 'Bring Window to Front' : 'Open App'}
              onClick={() => {
                const target = contextApp;
                setContextApp(null);
                handleActivateApp(target);
              }}
            />
            <SheetOptionRow
              icon={
                contextApp.pinned ? (
                  <PinOff className="w-[18px] h-[18px]" />
                ) : (
                  <Pin className="w-[18px] h-[18px]" />
                )
              }
              label={contextApp.pinned ? 'Unpin from Top' : 'Pin to Top'}
              onClick={() => {
                session.togglePinApp(contextApp.id);
                setContextApp(null);
              }}
            />
            {activeMenuProc && (
              <SheetOptionRow
                icon={<XCircle className="w-[18px] h-[18px]" />}
                label="Close App"
                danger
                onClick={() => {
                  session.killProcess(activeMenuProc.pid);
                  setContextApp(null);
                }}
              />
            )}
          </div>
        )}
      </ActionSheet>

      {/* Add Custom App Sheet */}
      <ActionSheet open={addOpen} onClose={() => setAddOpen(false)} title="Add Custom App">
        <form onSubmit={handleAdd} className="space-y-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Application name (e.g. Ableton Live)"
            className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-input)] text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Executable (e.g. Live.exe)"
            className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-input)] text-sm font-mono placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <RustButton type="submit" variant="primary" size="lg" fullWidth>
            Add App
          </RustButton>
        </form>
      </ActionSheet>
    </div>
  );
};
