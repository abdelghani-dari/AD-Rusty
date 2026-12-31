import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Trash2,
  XCircle,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { DesktopAppItem, PeerRole } from '../types/rusty';
import { DesktopAppIcon } from '../components/DesktopAppIcon';
import { RustButton } from '../components/RustButton';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { ViewportModal } from '../components/ViewportModal';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { ArcSpinner, ModernMenuIcon, RefreshArcIcon } from '../components/CustomIcons';
import { ThemedIcon } from '../components/FluentIllustrations';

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
  isUninstalling: boolean;
  reorderMode: boolean;
  isDesktop: boolean;
  onActivate: (app: DesktopAppItem) => void;
  onContextMenu: (app: DesktopAppItem, e: React.MouseEvent<HTMLButtonElement>) => void;
  onLongPressStart: (app: DesktopAppItem, e: React.PointerEvent) => void;
  onLongPressMove: (e: React.PointerEvent) => void;
  onLongPressCancel: () => void;
}

const SortableAppGridCard: React.FC<SortableGridCardProps> = ({
  app,
  isOpening,
  isUninstalling,
  reorderMode,
  isDesktop,
  onActivate,
  onContextMenu,
  onLongPressStart,
  onLongPressMove,
  onLongPressCancel,
}) => {
  void isDesktop;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
    disabled: !reorderMode || isUninstalling,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? 'none' : transition,
    opacity: isDragging ? 0.28 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-no-pull={reorderMode ? 'true' : undefined}
      data-snow-frost="card"
      className={`group relative rounded-[18px] min-w-0 ${reorderMode ? 'touch-none' : ''}`}
      {...(reorderMode && !isUninstalling ? { ...attributes, ...listeners } : {})}
    >
      <button
        type="button"
        disabled={isUninstalling}
        onClick={() => onActivate(app)}
        onContextMenu={(e) => onContextMenu(app, e)}
        onPointerDown={(e) => {
          if (!reorderMode && !isUninstalling) onLongPressStart(app, e);
        }}
        onPointerMove={onLongPressMove}
        onPointerUp={onLongPressCancel}
        onPointerLeave={onLongPressCancel}
        onPointerCancel={onLongPressCancel}
        className={`relative w-full h-[118px] rounded-[18px] p-4 flex flex-col items-start justify-between text-left active:scale-[0.985] overflow-hidden apps-card-dot-sheen transition-colors ${
          isUninstalling
            ? 'bg-red-500/[0.08] ring-1 ring-inset ring-red-500/[0.2] cursor-default'
            : reorderMode
              ? 'touch-none cursor-grab active:cursor-grabbing'
              : 'cursor-pointer'
        }`}
      >
        <div className="relative z-10 w-full flex items-center justify-between h-10">
          {isOpening ? (
            <ArcSpinner size={26} className="text-[var(--text-primary)]" />
          ) : (
            <DesktopAppIcon
              executable={app.executable}
              name={app.name}
              iconDataUrl={app.iconDataUrl}
              size={40}
              isRunning={app.isRunning}
            />
          )}
        </div>
        <div className="relative z-10 w-full min-w-0">
          <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">{app.name}</p>
          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
            {isUninstalling ? 'Uninstalling…' : app.executable}
          </p>
        </div>
      </button>

      {isUninstalling ? (
        <span
          aria-label="Uninstalling"
          className="pointer-events-none absolute top-3 right-3 z-20 flex items-center justify-center"
        >
          <ArcSpinner size={15} className="text-[var(--text-primary)]/45" />
        </span>
      ) : reorderMode ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-lg bg-black/35 flex items-center justify-center text-[var(--text-primary)]"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </span>
      ) : null}
    </div>
  );
};

interface SortableListRowProps {
  app: DesktopAppItem;
  isOpening: boolean;
  isUninstalling: boolean;
  reorderMode: boolean;
  isDesktop: boolean;
  onActivate: (app: DesktopAppItem) => void;
  onContextMenu: (app: DesktopAppItem, e: React.MouseEvent<HTMLElement>) => void;
  onLongPressStart: (app: DesktopAppItem, e: React.PointerEvent) => void;
  onLongPressMove: (e: React.PointerEvent) => void;
  onLongPressCancel: () => void;
}

const SortableAppListRow: React.FC<SortableListRowProps> = ({
  app,
  isOpening,
  isUninstalling,
  reorderMode,
  isDesktop,
  onActivate,
  onContextMenu,
  onLongPressStart,
  onLongPressMove,
  onLongPressCancel,
}) => {
  void isDesktop;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
    disabled: !reorderMode || isUninstalling,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? 'none' : transition,
    opacity: isDragging ? 0.28 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-no-pull={reorderMode ? 'true' : undefined}
      data-snow-frost="row"
      onContextMenu={(e) => onContextMenu(app, e)}
      onPointerDown={(e) => {
        if (!reorderMode && !isUninstalling) onLongPressStart(app, e);
      }}
      onPointerMove={onLongPressMove}
      onPointerUp={onLongPressCancel}
      onPointerLeave={onLongPressCancel}
      onPointerCancel={onLongPressCancel}
      {...(reorderMode && !isUninstalling ? { ...attributes, ...listeners } : {})}
      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 rounded-[14px] apps-card-dot-sheen min-w-0 transition-colors ${
        isUninstalling
          ? 'bg-red-500/[0.08] ring-1 ring-inset ring-red-500/[0.2]'
          : reorderMode
            ? 'touch-none cursor-grab active:cursor-grabbing'
            : ''
      }`}
    >
      <button
        type="button"
        disabled={isUninstalling}
        onClick={() => onActivate(app)}
        className="flex-1 min-w-0 text-left flex items-center gap-3.5 cursor-pointer disabled:cursor-default"
      >
        <div className="w-10 h-10 flex items-center justify-center shrink-0">
          {isOpening ? (
            <ArcSpinner size={20} className="text-[var(--text-primary)]" />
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
          <p className="text-sm font-medium truncate text-[var(--text-primary)]">{app.name}</p>
          <p className="text-[11px] text-[var(--text-muted)] truncate">
            {isUninstalling ? 'Uninstalling…' : app.executable}
          </p>
        </div>
      </button>

      {isUninstalling ? (
        <span aria-label="Uninstalling" className="w-8 h-8 flex items-center justify-center shrink-0">
          <ArcSpinner size={15} className="text-[var(--text-primary)]/45" />
        </span>
      ) : reorderMode ? (
        <span
          aria-hidden="true"
          className="pointer-events-none w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] shrink-0"
        >
          <GripVertical className="w-4 h-4" />
        </span>
      ) : null}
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
  const [uninstallTarget, setUninstallTarget] = useState<DesktopAppItem | null>(null);
  const [removeLeftovers, setRemoveLeftovers] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [uninstallingAppIds, setUninstallingAppIds] = useState<Record<string, true>>({});
  const [listWidth, setListWidth] = useState<number>(0);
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
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const isDesktop = selfRole === 'pc';
  const canRemoteUninstall = isDesktop || Boolean(session.state?.allowRemoteUninstall);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 2 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { distance: 2 },
    })
  );

  // Lock page scrolling on mobile & desktop while actively dragging an app card/row
  useEffect(() => {
    if (!activeDragId) return;
    const preventScroll = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    const scrollParents: Array<{ el: HTMLElement; prevOverflowY: string; prevTouchAction: string }> = [];
    let node: HTMLElement | null = listContainerRef.current?.parentElement ?? null;
    while (node && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        scrollParents.push({
          el: node,
          prevOverflowY: node.style.overflowY,
          prevTouchAction: node.style.touchAction,
        });
        node.style.overflowY = 'hidden';
        node.style.touchAction = 'none';
      }
      node = node.parentElement;
    }
    window.addEventListener('touchmove', preventScroll, { passive: false });
    return () => {
      window.removeEventListener('touchmove', preventScroll);
      scrollParents.forEach(({ el, prevOverflowY, prevTouchAction }) => {
        el.style.overflowY = prevOverflowY;
        el.style.touchAction = prevTouchAction;
      });
    };
  }, [activeDragId]);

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
    if (listContainerRef.current) {
      setListWidth(listContainerRef.current.getBoundingClientRect().width);
    }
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

  const handleContextMenuApp = (app: DesktopAppItem, e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    cancelLongPress();
    if (isDesktop) {
      const menuW = 224;
      const menuH = app.isRunning ? 240 : 172;
      const x = Math.max(8, Math.min(window.innerWidth - menuW - 8, e.clientX));
      const y = Math.max(8, Math.min(window.innerHeight - menuH - 8, e.clientY));
      setDesktopMenu({ app, x, y });
    } else {
      setContextApp(app);
    }
  };

  const openUninstallConfirm = (app: DesktopAppItem) => {
    setDesktopMenu(null);
    setContextApp(null);
    setRemoveLeftovers(false);
    setUninstallTarget(app);
  };

  const confirmUninstall = () => {
    if (!uninstallTarget) return;
    const targetId = uninstallTarget.id;
    setUninstalling(true);
    setUninstallingAppIds((prev) => ({ ...prev, [targetId]: true }));
    session.uninstallApp(
      uninstallTarget.id,
      uninstallTarget.name,
      uninstallTarget.executable,
      removeLeftovers
    );
    window.setTimeout(() => {
      setUninstalling(false);
      setUninstallTarget(null);
    }, 320);
    window.setTimeout(() => {
      setUninstallingAppIds((prev) => {
        if (!prev[targetId]) return prev;
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
    }, 45_000);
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
      {/* Sticky Search Bar + Contextual Done (only while reordering) + Desktop-Only Menu Trigger */}
      <div
        className={`sticky top-0 z-30 -mx-2 px-2 ${
          isDesktop ? 'pt-3 pb-3' : 'py-1.5'
        } bg-[var(--bg-canvas)]/94 backdrop-blur-md rounded-b-2xl flex items-center gap-2`}
      >
        <div className="relative flex-1 min-w-0">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center">
            <ThemedIcon kind="search" size={20} sub fallback={<Search className="w-4 h-4 text-[var(--text-muted)]" />} />
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search installed PC apps..."
            className="w-full h-11 pl-11 pr-4 rounded-xl bg-white/[0.04] focus:bg-white/[0.065] text-sm placeholder:text-[var(--text-muted)] outline-none border-0 shadow-none transition-colors"
          />
        </div>

        {reorderMode && (
          <button
            type="button"
            onClick={() => setReorderMode(false)}
            className="h-11 px-3.5 rounded-xl btn-primary-rust text-white text-xs font-semibold shrink-0 active:scale-95 transition-all cursor-pointer"
          >
            Done
          </button>
        )}

        {isDesktop && (
          <div ref={menuContainerRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOptionsMenuOpen((v) => !v)}
              aria-label="Apps menu"
              aria-expanded={optionsMenuOpen}
              className="h-11 w-11 rounded-xl bg-white/[0.04] hover:bg-white/[0.075] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer"
            >
              <ModernMenuIcon className="w-[18px] h-[18px]" />
            </button>

            {optionsMenuOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 rounded-[15px] desktop-popover p-2 animate-popover space-y-1.5">
                {/* Two Visual Layout Cards (Grid / List — no border outline, stays open while toggling) */}
                <div className="grid grid-cols-2 gap-1.5 pb-1">
                  <button
                    type="button"
                    onClick={() => updateLayoutMode('grid')}
                    className={`rounded-[11px] px-2.5 py-2.5 flex flex-col items-center gap-1.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      layoutMode === 'grid'
                        ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                        : 'bg-white/[0.03] hover:bg-white/[0.06] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <ThemedIcon kind="gridLayout" size={20} tone={layoutMode === 'grid' ? 'theme' : 'muted'} fallback={<LayoutGrid className="w-4 h-4" />} />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayoutMode('list')}
                    className={`rounded-[11px] px-2.5 py-2.5 flex flex-col items-center gap-1.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      layoutMode === 'list'
                        ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                        : 'bg-white/[0.03] hover:bg-white/[0.06] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <ThemedIcon kind="listLayout" size={20} tone={layoutMode === 'list' ? 'theme' : 'muted'} fallback={<Rows3 className="w-4 h-4" />} />
                    <span>List</span>
                  </button>
                </div>

                <div className="border-t border-white/[0.06] pt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setReorderMode((v) => !v);
                      setOptionsMenuOpen(false);
                    }}
                    className="w-full h-9 px-2.5 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ThemedIcon kind="reorder" size={18} sub fallback={<GripVertical className="w-4 h-4 text-[var(--text-secondary)]" />} />
                    <span>{reorderMode ? 'Finish Reordering' : 'Reorder Apps'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleRefreshApps();
                      setOptionsMenuOpen(false);
                    }}
                    className="w-full h-9 px-2.5 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    {refreshing ? (
                      <RefreshArcIcon size={16} spinning className="text-[var(--text-secondary)]" />
                    ) : (
                      <ThemedIcon kind="refresh" size={18} sub fallback={<RefreshArcIcon size={15} className="text-[var(--text-secondary)]" />} />
                    )}
                    <span>Refresh Apps</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOptionsMenuOpen(false);
                      setAddOpen(true);
                    }}
                    className="w-full h-9 px-2.5 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ThemedIcon kind="plus" size={18} sub fallback={<Plus className="w-4 h-4 text-[var(--text-secondary)]" />} />
                    <span>Add Custom App</span>
                  </button>
                </div>

                <div className="my-1 border-t border-white/[0.06]" />

                <div className="w-full px-2.5 py-1.5 rounded-[10px] flex items-center justify-between gap-2.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)] leading-snug">
                    Allow phone to uninstall PC apps
                  </span>
                  <LiquidSwitch
                    checked={Boolean(session.state?.allowRemoteUninstall)}
                    onChange={(next) => session.setAllowRemoteUninstall(next)}
                    label="Allow phone to uninstall PC apps"
                  />
                </div>

                {customOrder.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      persistOrder([]);
                      setOptionsMenuOpen(false);
                    }}
                    className="w-full h-9 px-2.5 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ThemedIcon kind="reset" size={18} sub fallback={<RotateCcw className="w-4 h-4" />} />
                    <span>Reset Order</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transient Compact Notice When Clicking an Already-Open App */}
      {alreadyOpenNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated text-xs font-medium text-[var(--text-primary)] shadow-2xl whitespace-nowrap animate-backdrop">
          {alreadyOpenNotice.name} is already open
        </div>
      )}

      {query.trim().length > 0 ? (
        <div className="rounded-[18px] space-y-0.5 overflow-hidden">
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
                        ? 'text-[var(--accent-core)]'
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
      ) : !reorderMode ? (
        <div ref={listContainerRef} className="px-[1px] py-[1px]">
          {layoutMode === 'list' ? (
            <div className="space-y-1.5">
              {pinned.map((app) => {
                const isOpening = openingId === app.id;
                const isUninstalling = Boolean(uninstallingAppIds[app.id]);
                return (
                  <div
                    key={app.id}
                    data-snow-frost="row"
                    onContextMenu={(e) => handleContextMenuApp(app, e)}
                    onPointerDown={(e) => {
                      if (!isUninstalling) handleLongPressStart(app, e);
                    }}
                    onPointerMove={handleLongPressMove}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-3 rounded-[14px] apps-card-dot-sheen min-w-0 transition-colors ${
                      isUninstalling
                        ? 'bg-red-500/[0.08] ring-1 ring-inset ring-red-500/[0.2]'
                        : 'hover:brightness-110'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isUninstalling}
                      onClick={() => handleActivateApp(app)}
                      className="flex-1 min-w-0 text-left flex items-center gap-3.5 cursor-pointer disabled:cursor-default"
                    >
                      <div className="w-10 h-10 flex items-center justify-center shrink-0">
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
                        <p className="text-sm font-medium truncate text-[var(--text-primary)]">{app.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {isUninstalling ? 'Uninstalling…' : app.executable}
                        </p>
                      </div>
                    </button>
                    {isUninstalling && (
                      <ArcSpinner size={15} className="text-[var(--text-primary)]/45 shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {pinned.map((app) => {
                const isOpening = openingId === app.id;
                const isUninstalling = Boolean(uninstallingAppIds[app.id]);
                return (
                  <div
                    key={app.id}
                    data-snow-frost="card"
                    className="group relative rounded-[18px] min-w-0 apps-card-perf"
                  >
                    <button
                      type="button"
                      disabled={isUninstalling}
                      onClick={() => handleActivateApp(app)}
                      onContextMenu={(e) => handleContextMenuApp(app, e)}
                      onPointerDown={(e) => {
                        if (!isUninstalling) handleLongPressStart(app, e);
                      }}
                      onPointerMove={handleLongPressMove}
                      onPointerUp={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      className={`relative w-full h-[118px] rounded-[18px] p-4 flex flex-col items-start justify-between text-left active:scale-[0.985] overflow-hidden apps-card-dot-sheen transition-colors ${
                        isUninstalling
                          ? 'bg-red-500/[0.08] ring-1 ring-inset ring-red-500/[0.2] cursor-default'
                          : 'cursor-pointer'
                      }`}
                    >
                      <div className="relative z-10 w-full flex items-center justify-between h-10">
                        {isOpening ? (
                          <ArcSpinner size={26} className="text-[var(--text-primary)]" />
                        ) : (
                          <DesktopAppIcon
                            executable={app.executable}
                            name={app.name}
                            iconDataUrl={app.iconDataUrl}
                            size={40}
                            isRunning={app.isRunning}
                          />
                        )}
                      </div>
                      <div className="relative z-10 w-full min-w-0">
                        <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">{app.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          {isUninstalling ? 'Uninstalling…' : app.executable}
                        </p>
                      </div>
                    </button>
                    {isUninstalling && (
                      <span
                        aria-label="Uninstalling"
                        className="pointer-events-none absolute top-3 right-3 z-20 flex items-center justify-center"
                      >
                        <ArcSpinner size={15} className="text-[var(--text-primary)]/45" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div
          ref={listContainerRef}
          data-no-pull="true"
          className="px-[1px] py-[1px] touch-none"
        >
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
                <div className="space-y-1.5">
                  {pinned.map((app) => (
                    <SortableAppListRow
                      key={app.id}
                      app={app}
                      isOpening={openingId === app.id}
                      isUninstalling={Boolean(uninstallingAppIds[app.id])}
                      reorderMode={reorderMode}
                      isDesktop={isDesktop}
                      onActivate={handleActivateApp}
                      onContextMenu={handleContextMenuApp}
                      onLongPressStart={handleLongPressStart}
                      onLongPressMove={handleLongPressMove}
                      onLongPressCancel={cancelLongPress}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {pinned.map((app) => (
                    <SortableAppGridCard
                      key={app.id}
                      app={app}
                      isOpening={openingId === app.id}
                      isUninstalling={Boolean(uninstallingAppIds[app.id])}
                      reorderMode={reorderMode}
                      isDesktop={isDesktop}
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

            <DragOverlay adjustScale={false} dropAnimation={null}>
              {activeDragApp ? (
                layoutMode === 'list' ? (
                  <div
                    style={listWidth ? { width: listWidth, maxWidth: '100%' } : undefined}
                    className="px-3.5 py-2.5 rounded-[14px] surface-elevated shadow-2xl flex items-center justify-between gap-3 box-border"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 flex items-center justify-center shrink-0">
                        <DesktopAppIcon
                          executable={activeDragApp.executable}
                          name={activeDragApp.name}
                          iconDataUrl={activeDragApp.iconDataUrl}
                          size={30}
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
                  <div className="relative h-[118px] rounded-[18px] surface-elevated p-4 flex flex-col items-start justify-between shadow-2xl scale-[1.03] overflow-hidden">
                    <div className="relative z-10 h-10 flex items-center">
                      <DesktopAppIcon
                        executable={activeDragApp.executable}
                        name={activeDragApp.name}
                        iconDataUrl={activeDragApp.iconDataUrl}
                        size={40}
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
        </div>
      )}

      {/* Desktop Right-Click Popover Menu — portaled to body for cursor-exact positioning */}
      {desktopMenu &&
        createPortal(
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: desktopMenu.x, top: desktopMenu.y }}
            className="fixed z-[150] w-56 rounded-[15px] desktop-popover p-1.5 animate-popover"
          >
            {desktopMenu.app.isRunning && (
              <button
                type="button"
                onClick={() => handleStreamWindow(desktopMenu.app)}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <ThemedIcon kind="mirror" size={18} fallback={<AppWindow className="w-4 h-4 text-[var(--accent-core)]" />} />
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
              <ThemedIcon kind="external" size={18} sub fallback={<ExternalLink className="w-4 h-4 text-[var(--text-secondary)]" />} />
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
              <ThemedIcon
                kind="pin"
                size={18}
                sub
                fallback={
                  desktopMenu.app.pinned ? (
                    <PinOff className="w-4 h-4 text-[var(--text-secondary)]" />
                  ) : (
                    <Pin className="w-4 h-4 text-[var(--text-secondary)]" />
                  )
                }
              />
              <span>{desktopMenu.app.pinned ? 'Unpin App' : 'Pin App'}</span>
            </button>
            {desktopMenuProc && (
              <button
                type="button"
                onClick={() => {
                  session.killProcess(desktopMenuProc.pid);
                  setDesktopMenu(null);
                }}
                className="w-full h-9 px-3 rounded-[10px] hover:bg-[#8A3442]/24 text-xs font-medium text-[#E8A5AE] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>Close App</span>
              </button>
            )}
            <div className="my-1 border-t border-white/[0.06]" />
            <button
              type="button"
              onClick={() => openUninstallConfirm(desktopMenu.app)}
              className="w-full h-9 px-3 rounded-[10px] hover:bg-[#8A3442]/24 text-xs font-medium text-[#E8A5AE] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Uninstall App</span>
            </button>
          </div>,
          document.body
        )}

      {/* Mobile Options Sheet (2 Visual Layout Cards + Reorder + Refresh + Add App) */}
      <ActionSheet open={mobileOptionsOpen} onClose={closeMobileOptions} title="Apps Options">
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => updateLayoutMode('grid')}
              className={`rounded-[14px] px-3 py-3.5 flex flex-col items-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                layoutMode === 'grid'
                  ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <ThemedIcon kind="gridLayout" size={24} tone={layoutMode === 'grid' ? 'theme' : 'muted'} fallback={<LayoutGrid className="w-5 h-5" />} />
              <span>Grid View</span>
            </button>
            <button
              type="button"
              onClick={() => updateLayoutMode('list')}
              className={`rounded-[14px] px-3 py-3.5 flex flex-col items-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                layoutMode === 'list'
                  ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <ThemedIcon kind="listLayout" size={24} tone={layoutMode === 'list' ? 'theme' : 'muted'} fallback={<Rows3 className="w-5 h-5" />} />
              <span>List View</span>
            </button>
          </div>

          <SheetOptionRow
            icon={<ThemedIcon kind="reorder" size={20} sub fallback={<GripVertical className="w-[18px] h-[18px]" />} />}
            label={reorderMode ? 'Finish Reordering' : 'Reorder Apps'}
            onClick={() => {
              setReorderMode((v) => !v);
              closeMobileOptions();
            }}
          />
          <SheetOptionRow
            icon={
              refreshing ? (
                <RefreshArcIcon size={17} spinning />
              ) : (
                <ThemedIcon kind="refresh" size={20} sub fallback={<RefreshArcIcon size={17} />} />
              )
            }
            label="Refresh Apps"
            onClick={() => {
              handleRefreshApps();
              closeMobileOptions();
            }}
          />
          <SheetOptionRow
            icon={<ThemedIcon kind="plus" size={20} sub fallback={<Plus className="w-[18px] h-[18px]" />} />}
            label="Add Custom App"
            onClick={() => {
              closeMobileOptions();
              setAddOpen(true);
            }}
          />
          {customOrder.length > 0 && (
            <SheetOptionRow
              icon={<ThemedIcon kind="reset" size={20} sub fallback={<RotateCcw className="w-[18px] h-[18px]" />} />}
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
                icon={<ThemedIcon kind="mirror" size={20} fallback={<AppWindow className="w-[18px] h-[18px] text-[var(--accent-core)]" />} />}
                label="View & Control Window"
                showChevron
                onClick={() => handleStreamWindow(contextApp)}
              />
            )}
            <SheetOptionRow
              icon={<ThemedIcon kind="external" size={20} sub fallback={<ExternalLink className="w-[18px] h-[18px]" />} />}
              label={contextApp.isRunning ? 'Bring Window to Front' : 'Open App'}
              onClick={() => {
                const target = contextApp;
                setContextApp(null);
                handleActivateApp(target);
              }}
            />
            <SheetOptionRow
              icon={
                <ThemedIcon
                  kind="pin"
                  size={20}
                  sub
                  fallback={
                    contextApp.pinned ? (
                      <PinOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Pin className="w-[18px] h-[18px]" />
                    )
                  }
                />
              }
              label={contextApp.pinned ? 'Unpin from Top' : 'Pin to Top'}
              onClick={() => {
                session.togglePinApp(contextApp.id);
                setContextApp(null);
              }}
            />
            <SheetOptionRow
              icon={<ThemedIcon kind="reorder" size={20} sub fallback={<GripVertical className="w-[18px] h-[18px]" />} />}
              label={reorderMode ? 'Finish Reordering' : 'Reorder Apps'}
              onClick={() => {
                setReorderMode((v) => !v);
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
            <SheetOptionRow
              icon={<Trash2 className="w-[18px] h-[18px]" />}
              label="Uninstall App"
              description={canRemoteUninstall ? undefined : 'Enable in PC Apps menu'}
              danger={canRemoteUninstall}
              disabled={!canRemoteUninstall}
              onClick={() => {
                if (!canRemoteUninstall) return;
                openUninstallConfirm(contextApp);
              }}
            />
          </div>
        )}
      </ActionSheet>

      {/* Uninstall Confirmation (Modal on Desktop, Bottom Sheet on Mobile) */}
      {isDesktop ? (
        <ViewportModal
          open={Boolean(uninstallTarget)}
          onClose={() => !uninstalling && setUninstallTarget(null)}
          title={uninstallTarget ? `Uninstall ${uninstallTarget.name}?` : 'Uninstall App'}
          maxWidthClass="max-w-sm"
        >
          {uninstallTarget && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                This runs the app&apos;s uninstaller directly on your PC.
              </p>
              <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/[0.04] cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeLeftovers}
                  onChange={(e) => setRemoveLeftovers(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent-core)] rounded cursor-pointer"
                />
                <span className="text-xs text-[var(--text-primary)]">
                  Also remove leftover app files
                </span>
              </label>
              <div className="flex items-center justify-end gap-2">
                <RustButton
                  variant="ghost"
                  size="sm"
                  disabled={uninstalling}
                  onClick={() => setUninstallTarget(null)}
                >
                  Cancel
                </RustButton>
                <RustButton
                  variant="danger"
                  size="sm"
                  disabled={uninstalling}
                  onClick={confirmUninstall}
                >
                  {uninstalling && <ArcSpinner size={13} className="mr-1.5" />}
                  Uninstall
                </RustButton>
              </div>
            </div>
          )}
        </ViewportModal>
      ) : (
        <ActionSheet
          open={Boolean(uninstallTarget)}
          onClose={() => !uninstalling && setUninstallTarget(null)}
          title={uninstallTarget ? `Uninstall ${uninstallTarget.name}?` : 'Uninstall App'}
        >
          {uninstallTarget && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                This runs the app&apos;s uninstaller directly on your PC.
              </p>
              <label className="flex items-center gap-2.5 px-3 py-3 rounded-xl bg-white/[0.04] cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeLeftovers}
                  onChange={(e) => setRemoveLeftovers(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent-core)] rounded"
                />
                <span className="text-xs text-[var(--text-primary)]">
                  Also remove leftover app files
                </span>
              </label>
              <div className="flex items-center justify-end gap-2">
                <RustButton
                  variant="ghost"
                  size="md"
                  disabled={uninstalling}
                  onClick={() => setUninstallTarget(null)}
                >
                  Cancel
                </RustButton>
                <RustButton
                  variant="danger"
                  size="md"
                  disabled={uninstalling}
                  onClick={confirmUninstall}
                >
                  {uninstalling && <ArcSpinner size={14} className="mr-1.5" />}
                  Uninstall
                </RustButton>
              </div>
            </div>
          )}
        </ActionSheet>
      )}

      {/* Add Custom App Sheet */}
      <ActionSheet open={addOpen} onClose={() => setAddOpen(false)} title="Add Custom App">
        <form onSubmit={handleAdd} className="space-y-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Application name (e.g. Ableton Live)"
            className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-input)] text-sm placeholder:text-[var(--text-muted)] outline-none border-0 shadow-none"
          />
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Executable (e.g. Live.exe)"
            className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-input)] text-sm font-mono placeholder:text-[var(--text-muted)] outline-none border-0 shadow-none"
          />
          <RustButton type="submit" variant="primary" size="lg" fullWidth>
            Add App
          </RustButton>
        </form>
      </ActionSheet>
    </div>
  );
};
