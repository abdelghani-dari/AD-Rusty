import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowUpDown,
  Check,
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
import { ArcSpinner, RefreshArcIcon } from '../components/CustomIcons';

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

const APP_CARD_TINTS = [
  'rgba(234, 88, 12, 0.14)',
  'rgba(59, 130, 246, 0.14)',
  'rgba(16, 185, 129, 0.13)',
  'rgba(139, 92, 246, 0.14)',
  'rgba(245, 158, 11, 0.13)',
  'rgba(6, 182, 212, 0.14)',
  'rgba(244, 63, 94, 0.13)',
];

function getAppCardPatternStyle(seedKey: string): React.CSSProperties {
  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
  }
  const tint = APP_CARD_TINTS[hash % APP_CARD_TINTS.length];
  const patternKind = hash % 3;
  const patternLayer =
    patternKind === 0
      ? 'radial-gradient(rgba(255,255,255,0.065) 1px, transparent 1px)'
      : patternKind === 1
        ? 'linear-gradient(135deg, rgba(255,255,255,0.04) 25%, transparent 25%, transparent 50%, rgba(255,255,255,0.04) 50%, rgba(255,255,255,0.04) 75%, transparent 75%, transparent)'
        : 'radial-gradient(circle at 86% 22%, rgba(255,255,255,0.06) 0%, transparent 46%), radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)';
  return {
    backgroundImage: `radial-gradient(circle at 14% 16%, ${tint}, transparent 66%), ${patternLayer}`,
    backgroundSize: patternKind === 1 ? '100% 100%, 16px 16px' : '100% 100%, 14px 14px',
  };
}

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
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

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
  const longPressFiredRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const pointerDragRef = useRef<{
    sourceId: string;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);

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
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Cross-reference running status cleanly on client as well for instant UI feedback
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

  const pinned = useMemo(() => {
    const base = enrichedApps.filter((a) => a.pinned);
    const list = base.length > 0 ? base : enrichedApps.slice(0, 12);
    if (customOrder.length === 0) return list;
    const rank = new Map<string, number>();
    customOrder.forEach((id, idx) => rank.set(id, idx));
    return [...list].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 9999;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 9999;
      return ra - rb;
    });
  }, [enrichedApps, customOrder]);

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

  const moveAppInOrder = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const ids = pinned.map((a) => a.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, sourceId);
    persistOrder(ids);
  };

  // Universal touch + mouse pointer drag reordering (works natively on Android & Desktop!)
  useEffect(() => {
    if (!draggingId) return;
    const onMove = (e: PointerEvent) => {
      const drag = pointerDragRef.current;
      if (!drag) return;
      if (!drag.active && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= 6) {
        drag.active = true;
      }
      if (!drag.active) return;
      const hit = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => el instanceof HTMLElement && el.dataset.appCardId) as HTMLElement | undefined;
      const overId = hit?.dataset.appCardId || null;
      if (overId && overId !== drag.sourceId) {
        setDragOverId(overId);
        moveAppInOrder(drag.sourceId, overId);
      }
    };
    const onUp = () => {
      pointerDragRef.current = null;
      setDraggingId(null);
      setDragOverId(null);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  });

  const startPointerReorder = (appId: string, e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (navigator.vibrate) navigator.vibrate(10);
    pointerDragRef.current = {
      sourceId: appId,
      startX: e.clientX,
      startY: e.clientY,
      active: true,
    };
    setDraggingId(appId);
  };

  const findRunningProcessForApp = (app: DesktopAppItem) => {
    const base = app.executable.toLowerCase().replace(/\.exe$/i, '');
    return processes.find((p) => p.name.toLowerCase().replace(/\.exe$/i, '') === base);
  };

  const handleActivateApp = (app: DesktopAppItem) => {
    if (reorderMode || draggingId) return;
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

  const handlePointerDownApp = (app: DesktopAppItem, e: React.PointerEvent) => {
    if (reorderMode) {
      startPointerReorder(app.id, e);
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressFiredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      if (navigator.vibrate) navigator.vibrate(14);
      setContextApp(app);
    }, 420);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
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
    window.setTimeout(() => setRefreshing(false), 900);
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

  return (
    <div className="max-w-5xl mx-auto space-y-4 select-none">
      {/* Search + Layout Toggle + Reorder + Refresh + Add */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search installed PC apps..."
            className="w-full h-11 pl-10 pr-4 rounded-xl surface-card text-sm placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-white/20"
          />
        </div>
        <RustButton
          variant="secondary"
          size="md"
          onClick={() => updateLayoutMode(layoutMode === 'grid' ? 'list' : 'grid')}
          aria-label={layoutMode === 'grid' ? 'Switch to list layout' : 'Switch to grid layout'}
          title={layoutMode === 'grid' ? 'List view' : 'Grid view'}
          className="h-11"
        >
          {layoutMode === 'grid' ? (
            <Rows3 className="w-4 h-4" />
          ) : (
            <LayoutGrid className="w-4 h-4" />
          )}
        </RustButton>
        <RustButton
          variant={reorderMode ? 'primary' : 'secondary'}
          size="md"
          onClick={() => setReorderMode((v) => !v)}
          aria-label={reorderMode ? 'Finish reordering' : 'Reorder apps'}
          title={reorderMode ? 'Done reordering' : 'Drag to reorder'}
          className="h-11"
        >
          {reorderMode ? <Check className="w-4 h-4" /> : <ArrowUpDown className="w-4 h-4" />}
        </RustButton>
        <RustButton
          variant="secondary"
          size="md"
          onClick={handleRefreshApps}
          aria-label="Refresh installed apps"
          className="h-11"
        >
          <RefreshArcIcon size={16} spinning={refreshing} />
        </RustButton>
        <RustButton variant="secondary" size="md" onClick={() => setAddOpen(true)} className="h-11">
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Add</span>
        </RustButton>
      </div>

      {reorderMode && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
          <p className="text-xs text-[var(--text-secondary)]">
            Drag any app card to arrange your order
          </p>
          <button
            type="button"
            onClick={() => setReorderMode(false)}
            className="text-xs font-semibold text-[#EA580C] shrink-0"
          >
            Done
          </button>
        </div>
      )}

      {/* Transient Compact Notice When Clicking an Already-Open App */}
      {alreadyOpenNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full surface-elevated border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] shadow-2xl whitespace-nowrap animate-backdrop">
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
                onPointerDown={(e) => handlePointerDownApp(app, e)}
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
                  <div className="w-8 h-8 flex items-center justify-center shrink-0">
                    {isOpening ? (
                      <ArcSpinner size={22} className="text-[var(--text-primary)]" />
                    ) : (
                      <DesktopAppIcon
                        executable={app.executable}
                        name={app.name}
                        size={26}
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
      ) : layoutMode === 'list' ? (
        <div className="rounded-[18px] surface-card divide-y divide-[var(--border-hairline)] overflow-hidden">
          {pinned.map((app) => {
            const isOpening = openingId === app.id;
            const isDragging = draggingId === app.id;
            const isDragOver = dragOverId === app.id && draggingId !== app.id;
            return (
              <div
                key={app.id}
                data-app-card-id={app.id}
                draggable={selfRole === 'pc'}
                onDragStart={() => setDraggingId(app.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (draggingId && draggingId !== app.id) {
                    setDragOverId(app.id);
                    moveAppInOrder(draggingId, app.id);
                  }
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                onContextMenu={(e) => handleContextMenuApp(app, e)}
                onPointerDown={(e) => handlePointerDownApp(app, e)}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
                className={`px-3.5 py-3 flex items-center justify-between gap-3 transition-all ${
                  reorderMode ? 'touch-none cursor-grab active:cursor-grabbing' : 'hover:bg-[var(--bg-subtle)]/50'
                } ${isDragging ? 'opacity-55 scale-[0.99] bg-[var(--bg-subtle)]' : ''} ${
                  isDragOver ? 'ring-1 ring-[#EA580C]/60' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleActivateApp(app)}
                  className="flex-1 min-w-0 text-left flex items-center gap-3.5"
                >
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
                    {isOpening ? (
                      <ArcSpinner size={20} className="text-[var(--text-primary)]" />
                    ) : (
                      <DesktopAppIcon
                        executable={app.executable}
                        name={app.name}
                        size={24}
                        isRunning={app.isRunning}
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate text-[var(--text-primary)]">
                      {app.name}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">{app.executable}</p>
                  </div>
                </button>

                <button
                  type="button"
                  onPointerDown={(e) => startPointerReorder(app.id, e)}
                  aria-label={`Drag to reorder ${app.name}`}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] touch-none cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVertical className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {pinned.map((app) => {
            const isOpening = openingId === app.id;
            const isDragging = draggingId === app.id;
            const isDragOver = dragOverId === app.id && draggingId !== app.id;
            return (
              <div
                key={app.id}
                data-app-card-id={app.id}
                draggable={selfRole === 'pc'}
                onDragStart={() => setDraggingId(app.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (draggingId && draggingId !== app.id) {
                    setDragOverId(app.id);
                    moveAppInOrder(draggingId, app.id);
                  }
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={`group relative rounded-[18px] transition-all ${
                  isDragging ? 'opacity-55 scale-[0.97]' : ''
                } ${isDragOver ? 'ring-2 ring-[#EA580C]/70' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => handleActivateApp(app)}
                  onContextMenu={(e) => handleContextMenuApp(app, e)}
                  onPointerDown={(e) => handlePointerDownApp(app, e)}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  className={`btn-specular relative w-full h-28 rounded-[18px] p-4 flex flex-col items-start justify-between text-left active:scale-[0.98] transition-all overflow-hidden ${
                    reorderMode ? 'touch-none cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <span
                    aria-hidden="true"
                    style={getAppCardPatternStyle(`${app.id}:${app.executable}`)}
                    className="pointer-events-none absolute inset-0 rounded-[18px] opacity-85 group-hover:opacity-100 transition-opacity duration-200"
                  />
                  <div className="relative z-10 w-full flex items-center justify-between h-8">
                    {isOpening ? (
                      <ArcSpinner size={24} className="text-[var(--text-primary)]" />
                    ) : (
                      <DesktopAppIcon
                        executable={app.executable}
                        name={app.name}
                        size={28}
                        isRunning={app.isRunning}
                      />
                    )}
                  </div>
                  <div className="relative z-10 w-full min-w-0">
                    <p className="text-sm font-medium truncate">{app.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {app.executable}
                    </p>
                  </div>
                </button>

                {/* Subtle drag handle visible in reorder mode or hover */}
                <button
                  type="button"
                  onPointerDown={(e) => startPointerReorder(app.id, e)}
                  aria-label={`Drag to reorder ${app.name}`}
                  className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] touch-none cursor-grab active:cursor-grabbing transition-opacity ${
                    reorderMode ? 'opacity-100 bg-black/35' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                  }`}
                >
                  <GripVertical className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Desktop Right-Click Popover Menu */}
      {desktopMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: desktopMenu.x, top: desktopMenu.y }}
          className="fixed z-50 w-56 rounded-[15px] surface-elevated border border-[var(--border-subtle)] p-1.5 shadow-2xl animate-backdrop"
        >
          {desktopMenu.app.isRunning && (
            <button
              type="button"
              onClick={() => handleStreamWindow(desktopMenu.app)}
              className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors"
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
            className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors"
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
            className="w-full h-9 px-3 rounded-[10px] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors"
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
              className="w-full h-9 px-3 rounded-[10px] hover:bg-red-500/12 text-xs font-medium text-red-400 flex items-center gap-2.5 transition-colors"
            >
              <XCircle className="w-4 h-4" />
              <span>Close App</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile Top-Right Options Sheet (Layout Switch + Reorder + Add App, matching Home!) */}
      <ActionSheet open={sheetOpen} onClose={() => onCloseSheet?.()} title="Apps Options">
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
              onCloseSheet?.();
            }}
          />
          <SheetOptionRow
            icon={<ArrowUpDown className="w-[18px] h-[18px]" />}
            label={reorderMode ? 'Finish Reordering' : 'Reorder Apps'}
            onClick={() => {
              setReorderMode((v) => !v);
              onCloseSheet?.();
            }}
          />
          <SheetOptionRow
            icon={<Plus className="w-[18px] h-[18px]" />}
            label="Add Custom App"
            onClick={() => {
              onCloseSheet?.();
              setAddOpen(true);
            }}
          />
          {customOrder.length > 0 && (
            <SheetOptionRow
              icon={<RotateCcw className="w-[18px] h-[18px]" />}
              label="Reset App Order"
              onClick={() => {
                persistOrder([]);
                onCloseSheet?.();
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
