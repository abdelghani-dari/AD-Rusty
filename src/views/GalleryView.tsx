import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  File as FileIcon,
  FileAudio,
  FileCode2,
  FileText,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Images,
  Laptop,
  Play,
  Rows3,
  Smartphone,
  Unlink2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole, RemoteFileEntry } from '../types/rusty';
import { GALLERY_FILTER_SENTINEL, useRemoteFiles } from '../hooks/useRemoteFiles';
import { useBackHandler } from '../hooks/useBackStack';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { ViewportModal } from '../components/ViewportModal';
import { RustButton } from '../components/RustButton';
import { ArcSpinner, OrangeCheckCircle } from '../components/CustomIcons';
import { ZoomableMediaStage } from '../components/ZoomableMediaStage';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { FluentIcon } from '../components/FluentIllustrations';

interface GalleryViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  menuOpen?: boolean;
  onCloseMenu?: () => void;
}

type FilesLayoutMode = 'list' | 'smallGrid' | 'bigGrid';

const TEXT_CODE_EXT_RE =
  /\.(txt|json|md|log|ts|tsx|js|jsx|mjs|cjs|css|scss|html|htm|xml|svg|yml|yaml|csv|rs|java|kt|py|c|cpp|h|hpp|sh|bat|ps1|ini|conf|cfg|env|sql|toml)$/i;

function isTextOrCodeEntry(entry: RemoteFileEntry): boolean {
  if (entry.kind !== 'file') return false;
  if (entry.mediaKind === 'image' || entry.mediaKind === 'video' || entry.mediaKind === 'audio') {
    return false;
  }
  const mime = (entry.mimeType || '').toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript') ||
    mime.includes('typescript')
  ) {
    return true;
  }
  return TEXT_CODE_EXT_RE.test(entry.name);
}

function decodeDataUrlUtf8(dataUrl: string): string {
  try {
    const commaIdx = dataUrl.indexOf(',');
    const b64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return 'Unable to decode text content.';
  }
}

function formatPreviewContent(
  name: string,
  rawText: string
): { formatted: string; isJson: boolean } {
  const isJson =
    name.toLowerCase().endsWith('.json') ||
    rawText.trimStart().startsWith('{') ||
    rawText.trimStart().startsWith('[');
  if (isJson) {
    try {
      const parsed = JSON.parse(rawText);
      return { formatted: JSON.stringify(parsed, null, 2), isJson: true };
    } catch {
      // Keep original text if invalid JSON
    }
  }
  return { formatted: rawText, isJson: false };
}

function highlightCodeLine(line: string, isJson: boolean): React.ReactNode {
  if (!line) return ' ';
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*')) {
    return <span className="text-zinc-500 italic">{line}</span>;
  }
  if (isJson) {
    const kvMatch = line.match(/^(\s*)("([^"]|\\.)*")(\s*:\s*)(.*)$/);
    if (kvMatch) {
      const [, indent, keyToken, , colon, rest] = kvMatch;
      let valNode: React.ReactNode = <span className="text-[var(--text-primary)]">{rest}</span>;
      if (/^"/.test(rest)) {
        valNode = <span className="text-amber-300">{rest}</span>;
      } else if (/^(true|false|null)/.test(rest)) {
        valNode = <span className="text-[var(--accent-core)] font-semibold">{rest}</span>;
      } else if (/^-?\d/.test(rest)) {
        valNode = <span className="text-sky-400">{rest}</span>;
      }
      return (
        <>
          {indent}
          <span className="text-[var(--accent-core)] opacity-90">{keyToken}</span>
          <span className="text-zinc-500">{colon}</span>
          {valNode}
        </>
      );
    }
  }
  return line;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime24(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

const SquareDownloadButton: React.FC<{
  progress?: number;
  saved?: boolean;
  busy?: boolean;
  size?: 'sm' | 'md';
  variant?: 'default' | 'grid';
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  label: string;
}> = ({ progress, saved, busy, size = 'md', variant = 'default', onClick, label }) => {
  const isDownloading = progress !== undefined || busy;
  const pct = progress !== undefined ? Math.min(99, Math.max(4, Math.round(progress))) : 28;
  const isGrid = variant === 'grid';
  const dim = isGrid ? 'w-7 h-7' : size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  const radius = isGrid ? 'rounded-full' : 'rounded-[10px]';
  const bgClass = isGrid
    ? 'bg-black/48 backdrop-blur-sm text-white hover:bg-black/68'
    : 'bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDownloading}
      aria-label={label}
      className={`relative ${dim} ${radius} ${bgClass} flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-95 cursor-pointer`}
    >
      {isDownloading && (
        <svg
          viewBox="0 0 36 36"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {isGrid ? (
            <>
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="2.4" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="var(--accent-core)"
                strokeWidth="2.5"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={100 - pct}
                transform="rotate(-90 18 18)"
                className="transition-[stroke-dashoffset] duration-150 ease-out"
              />
            </>
          ) : (
            <>
              <rect
                x="1.5"
                y="1.5"
                width="33"
                height="33"
                rx="9"
                ry="9"
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="2.2"
              />
              <rect
                x="1.5"
                y="1.5"
                width="33"
                height="33"
                rx="9"
                ry="9"
                fill="none"
                stroke="var(--accent-core)"
                strokeWidth="2.3"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={100 - pct}
                className="transition-[stroke-dashoffset] duration-150 ease-out"
              />
            </>
          )}
        </svg>
      )}
      {isDownloading ? (
        <span
          className={`text-[8.5px] font-bold tabular-nums leading-none ${
            isGrid ? 'text-white' : 'text-[var(--accent-core)]'
          }`}
        >
          {pct}%
        </span>
      ) : saved ? (
        <Check className={`${isGrid ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-[var(--accent-core)]`} strokeWidth={2.7} />
      ) : (
        <Download className={isGrid ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      )}
    </button>
  );
};

export const GalleryView: React.FC<GalleryViewProps> = ({
  selfRole,
  menuOpen = false,
  onCloseMenu,
}) => {
  const {
    peerRole,
    peerLabel,
    selfLabel,
    remoteAccessStatus,
    remoteRootName,
    remoteDirPath,
    remoteEntries,
    remoteLoading,
    sharedRootName,
    sharedItemCount,
    thumbCache,
    previewCache,
    fullCache,
    loadingFilePath,
    downloadProgress,
    hdProgress,
    savedPaths,
    gallerySelectMode: selectMode,
    setGallerySelectMode: setSelectMode,
    galleryFilter: viewFilter,
    setGalleryFilter: setViewFilter,
    pickLocalFolder,
    revokeLocalShare,
    requestRemoteAccess,
    requestRemoteList,
    requestRemoteFile,
  } = useRemoteFiles();

  const { illustrationMode } = useAppPreferences();
  const isMobile = selfRole === 'mobile';

  const [scopeTab, setScopeTab] = useState<'remote' | 'shared'>('remote');
  const [layoutMode, setLayoutMode] = useState<FilesLayoutMode>('list');
  const [lightboxEntry, setLightboxEntry] = useState<RemoteFileEntry | null>(null);
  const [hdMode, setHdMode] = useState(false);

  // Text / JSON / Code viewer state
  const [textPreviewEntry, setTextPreviewEntry] = useState<RemoteFileEntry | null>(null);
  const [textCopied, setTextCopied] = useState(false);

  // Multi-select bulk download state
  const [selectedPaths, setSelectedPaths] = useState<Record<string, boolean>>({});
  const [bulkQueue, setBulkQueue] = useState<string[]>([]);
  const [videoBlobUrls, setVideoBlobUrls] = useState<Record<string, string>>({});
  const videoBlobUrlsRef = useRef<Record<string, string>>({});
  videoBlobUrlsRef.current = videoBlobUrls;
  const longPressTimerRef = useRef<number | null>(null);
  const longPressMovedRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    return () => {
      Object.values(videoBlobUrlsRef.current).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      });
    };
  }, []);

  // Convert full video dataUrls to Blob ObjectURLs so Android WebView <video> plays them reliably
  useEffect(() => {
    if (!lightboxEntry || lightboxEntry.mediaKind !== 'video') return;
    const cached = fullCache[lightboxEntry.path];
    if (!cached?.dataUrl || videoBlobUrls[lightboxEntry.path]) return;
    try {
      const comma = cached.dataUrl.indexOf(',');
      const b64 = comma !== -1 ? cached.dataUrl.slice(comma + 1) : cached.dataUrl;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: cached.mimeType || 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      setVideoBlobUrls((prev) => ({ ...prev, [lightboxEntry.path]: blobUrl }));
    } catch {
      // Fallback to dataUrl
    }
  }, [fullCache, lightboxEntry, videoBlobUrls]);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const handleFilePointerDown = (entry: RemoteFileEntry, e: React.PointerEvent) => {
    if (entry.kind !== 'file' || selectMode) return;
    longPressMovedRef.current = false;
    longPressTriggeredRef.current = false;
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      if (longPressMovedRef.current) return;
      longPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore
      }
      setSelectMode(true);
      setSelectedPaths({ [entry.path]: true });
    }, 450);
  };

  const handleFilePointerMove = (e: React.PointerEvent) => {
    const start = longPressStartRef.current;
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
      longPressMovedRef.current = true;
      cancelLongPress();
    }
  };

  useEffect(() => {
    if (!selectMode) setSelectedPaths({});
  }, [selectMode]);

  // Hardware Back priority: Subfolder -> Gallery filter -> Multi-Select -> Text Viewer -> Lightbox
  useBackHandler(
    scopeTab === 'remote' &&
      remoteAccessStatus === 'granted' &&
      Boolean(remoteDirPath) &&
      viewFilter === 'all' &&
      !lightboxEntry &&
      !textPreviewEntry &&
      !selectMode,
    () => {
      const parent = remoteDirPath.includes('/')
        ? remoteDirPath.slice(0, remoteDirPath.lastIndexOf('/'))
        : '';
      requestRemoteList(parent);
    }
  );
  useBackHandler(
    scopeTab === 'remote' &&
      remoteAccessStatus === 'granted' &&
      viewFilter === 'gallery' &&
      !lightboxEntry &&
      !textPreviewEntry &&
      !selectMode,
    () => {
      setViewFilter('all');
      requestRemoteList(remoteDirPath);
    }
  );
  useBackHandler(selectMode && !lightboxEntry && !textPreviewEntry, () => {
    setSelectMode(false);
    setSelectedPaths({});
  });
  useBackHandler(Boolean(textPreviewEntry), () => setTextPreviewEntry(null));
  useBackHandler(Boolean(lightboxEntry), () => setLightboxEntry(null));

  const triggerDownload = (entry: RemoteFileEntry) => {
    requestRemoteFile(entry, false, true, true);
  };

  const visibleRemoteEntries = useMemo(() => {
    return remoteEntries.filter((entry) => {
      if (viewFilter === 'gallery' && entry.mediaKind !== 'image' && entry.mediaKind !== 'video') {
        return false;
      }
      return true;
    });
  }, [remoteEntries, viewFilter]);

  useEffect(() => {
    if (remoteAccessStatus !== 'granted' || scopeTab !== 'remote') return;
    const mediaCandidates = visibleRemoteEntries
      .filter((e) => e.kind === 'file' && (e.mediaKind === 'image' || e.mediaKind === 'video'))
      .slice(0, 72);
    mediaCandidates.forEach((entry, idx) => {
      if (thumbCache[entry.path]) return;
      window.setTimeout(() => {
        requestRemoteFile(entry, true, false, false);
      }, idx * 22);
    });
  }, [remoteAccessStatus, requestRemoteFile, scopeTab, thumbCache, visibleRemoteEntries]);

  const mediaEntries = useMemo(
    () =>
      visibleRemoteEntries.filter(
        (e) => e.kind === 'file' && (e.mediaKind === 'image' || e.mediaKind === 'video')
      ),
    [visibleRemoteEntries]
  );

  const downloadableEntries = useMemo(
    () => visibleRemoteEntries.filter((e) => e.kind === 'file'),
    [visibleRemoteEntries]
  );

  const buildGallerySentinelPath = (dir: string) =>
    dir ? `${GALLERY_FILTER_SENTINEL}:${dir}` : GALLERY_FILTER_SENTINEL;

  const handleToggleViewFilter = (next: 'all' | 'gallery') => {
    setViewFilter(next);
    if (next === 'gallery' && layoutMode === 'list') {
      setLayoutMode('smallGrid');
    }
    if (remoteAccessStatus === 'granted') {
      requestRemoteList(
        next === 'gallery' ? buildGallerySentinelPath(remoteDirPath) : remoteDirPath
      );
    }
  };

  const toggleSelectEntry = (entry: RemoteFileEntry) => {
    if (entry.kind !== 'file') return;
    setSelectedPaths((prev) => {
      const next = { ...prev };
      if (next[entry.path]) delete next[entry.path];
      else next[entry.path] = true;
      return next;
    });
  };

  const startBulkDownload = () => {
    const targets = downloadableEntries.filter((e) => selectedPaths[e.path]);
    if (targets.length === 0) return;
    setBulkQueue(targets.map((t) => t.path));
    targets.forEach((entry, idx) => {
      window.setTimeout(() => {
        requestRemoteFile(entry, false, true, true);
      }, idx * 140);
    });
  };

  const bulkTotal = bulkQueue.length;
  const bulkCompleted = useMemo(
    () =>
      bulkQueue.filter((p) => savedPaths[p] || (fullCache[p] && downloadProgress[p] === undefined))
        .length,
    [bulkQueue, downloadProgress, fullCache, savedPaths]
  );

  useEffect(() => {
    if (bulkTotal > 0 && bulkCompleted >= bulkTotal) {
      const t = window.setTimeout(() => {
        setBulkQueue([]);
        setSelectMode(false);
        setSelectedPaths({});
      }, 2000);
      return () => window.clearTimeout(t);
    }
  }, [bulkCompleted, bulkTotal, setSelectMode]);

  const lightboxIndex = lightboxEntry
    ? mediaEntries.findIndex((m) => m.path === lightboxEntry.path)
    : -1;

  // Prioritized preloading when HD mode is ON:
  // Priority 0: current -> Priority 1: next(+1) & prev(-1) -> Priority 2: +2 & -2
  useEffect(() => {
    if (!lightboxEntry || lightboxIndex === -1 || mediaEntries.length === 0) return;
    if (!hdMode) {
      if (lightboxEntry.mediaKind === 'video' && !fullCache[lightboxEntry.path]) {
        requestRemoteFile(lightboxEntry, false, false, true);
      }
      return;
    }

    const ensureEntryHd = (entry: RemoteFileEntry | undefined) => {
      if (!entry) return;
      if (entry.mediaKind === 'image' && !previewCache[entry.path] && !fullCache[entry.path]) {
        requestRemoteFile(entry, false, false, false);
      }
      if (!fullCache[entry.path]) {
        requestRemoteFile(entry, false, false, true);
      }
    };

    ensureEntryHd(lightboxEntry);

    const n = mediaEntries.length;
    const timers: number[] = [];
    if (n > 1) {
      const next1 = mediaEntries[(lightboxIndex + 1) % n];
      const prev1 = mediaEntries[(lightboxIndex - 1 + n) % n];
      timers.push(
        window.setTimeout(() => {
          ensureEntryHd(next1);
          ensureEntryHd(prev1);
        }, 90)
      );
    }
    if (n > 3) {
      const next2 = mediaEntries[(lightboxIndex + 2) % n];
      const prev2 = mediaEntries[(lightboxIndex - 2 + n) % n];
      timers.push(
        window.setTimeout(() => {
          ensureEntryHd(next2);
          ensureEntryHd(prev2);
        }, 260)
      );
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [fullCache, hdMode, lightboxEntry, lightboxIndex, mediaEntries, previewCache, requestRemoteFile]);

  const openEntry = (entry: RemoteFileEntry) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (selectMode && entry.kind === 'file') {
      toggleSelectEntry(entry);
      return;
    }
    if (entry.kind === 'directory') {
      setViewFilter('all');
      requestRemoteList(entry.path);
      return;
    }
    if (entry.mediaKind === 'image' || entry.mediaKind === 'video') {
      setLightboxEntry(entry);
      return;
    }
    if (isTextOrCodeEntry(entry)) {
      setTextPreviewEntry(entry);
      if (!fullCache[entry.path]) {
        requestRemoteFile(entry, false, false, true);
      }
      return;
    }
    triggerDownload(entry);
  };

  const stepLightbox = (delta: number) => {
    if (mediaEntries.length === 0 || lightboxIndex === -1) return;
    const nextIdx = (lightboxIndex + delta + mediaEntries.length) % mediaEntries.length;
    const next = mediaEntries[nextIdx];
    if (!next) return;
    setLightboxEntry(next);
  };

  const handleToggleHd = () => {
    setHdMode((v) => !v);
  };

  useEffect(() => {
    if (!lightboxEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxEntry(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const breadcrumbs = useMemo(() => {
    if (!remoteDirPath) return [];
    const parts = remoteDirPath.split('/').filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [remoteDirPath]);

  const resolveSlideSrc = (entry: RemoteFileEntry | undefined): string | null => {
    if (!entry) return null;
    if (entry.mediaKind === 'video') {
      return (
        videoBlobUrls[entry.path] ||
        fullCache[entry.path]?.dataUrl ||
        thumbCache[entry.path] ||
        null
      );
    }
    if (hdMode) {
      return (
        fullCache[entry.path]?.dataUrl ||
        previewCache[entry.path]?.dataUrl ||
        thumbCache[entry.path] ||
        null
      );
    }
    return thumbCache[entry.path] || previewCache[entry.path]?.dataUrl || null;
  };

  const activeSlideSrc = lightboxEntry ? resolveSlideSrc(lightboxEntry) : null;
  const prevSlideEntry =
    lightboxIndex !== -1 && mediaEntries.length > 1
      ? mediaEntries[(lightboxIndex - 1 + mediaEntries.length) % mediaEntries.length]
      : undefined;
  const nextSlideEntry =
    lightboxIndex !== -1 && mediaEntries.length > 1
      ? mediaEntries[(lightboxIndex + 1) % mediaEntries.length]
      : undefined;

  const lightboxDownloadPct = lightboxEntry ? downloadProgress[lightboxEntry.path] : undefined;
  const lightboxIsSaving =
    lightboxDownloadPct !== undefined ||
    Boolean(lightboxEntry && loadingFilePath === lightboxEntry.path && lightboxDownloadPct !== undefined);
  const lightboxIsSaved = Boolean(lightboxEntry && savedPaths[lightboxEntry.path]);

  const selectedCount = useMemo(
    () => Object.values(selectedPaths).filter(Boolean).length,
    [selectedPaths]
  );

  const parsedTextPreview = useMemo(() => {
    if (!textPreviewEntry) return null;
    const cached = fullCache[textPreviewEntry.path];
    if (!cached) return null;
    const raw = decodeDataUrlUtf8(cached.dataUrl);
    const { formatted, isJson } = formatPreviewContent(textPreviewEntry.name, raw);
    const lines = formatted.split('\n').slice(0, 600);
    return { formatted, lines, isJson, truncated: formatted.split('\n').length > 600 };
  }, [fullCache, textPreviewEntry]);

  const effectiveGridLayout: FilesLayoutMode =
    viewFilter === 'gallery' && layoutMode === 'list' ? 'smallGrid' : layoutMode;

  const renderSkeletons = () => {
    const items = Array.from({ length: effectiveGridLayout === 'list' ? 8 : 9 });
    if (effectiveGridLayout === 'list') {
      return (
        <div className="surface-card rounded-[18px] divide-y divide-[var(--border-hairline)] overflow-hidden">
          {items.map((_, idx) => (
            <div
              key={idx}
              style={{ animationDelay: `${idx * 85}ms` }}
              className="px-3.5 py-2.5 flex items-center gap-3 animate-pulse opacity-55"
            >
              <div className="w-10 h-10 rounded-[11px] bg-[var(--bg-subtle)] shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-2/5 rounded bg-[var(--bg-subtle)]" />
                <div className="h-2.5 w-1/4 rounded bg-[var(--bg-subtle)]" />
              </div>
              <div className="w-9 h-9 rounded-[10px] bg-[var(--bg-subtle)] shrink-0" />
            </div>
          ))}
        </div>
      );
    }

    const cols =
      effectiveGridLayout === 'bigGrid'
        ? 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-3'
        : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2';

    return (
      <div className={`grid ${cols}`}>
        {items.map((_, idx) => (
          <div
            key={idx}
            style={{ animationDelay: `${idx * 85}ms` }}
            className="aspect-square rounded-[16px] bg-[var(--bg-subtle)] animate-pulse opacity-55"
          />
        ))}
      </div>
    );
  };

  const renderTextViewerBody = () => {
    if (!textPreviewEntry) return null;
    if (!parsedTextPreview) {
      return (
        <div className="py-12 flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
          <ArcSpinner size={24} className="opacity-65" />
          <p className="text-xs">Loading {textPreviewEntry.name}...</p>
        </div>
      );
    }
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
            {formatBytes(textPreviewEntry.sizeBytes)}
            {parsedTextPreview.isJson ? ' · JSON formatted' : ''}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(parsedTextPreview.formatted);
                setTextCopied(true);
                window.setTimeout(() => setTextCopied(false), 1600);
              }}
              className="h-8 px-3 rounded-[10px] bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5"
            >
              {textCopied ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-core)]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{textCopied ? 'Copied' : 'Copy'}</span>
            </button>
            <SquareDownloadButton
              size="sm"
              progress={downloadProgress[textPreviewEntry.path]}
              saved={savedPaths[textPreviewEntry.path]}
              onClick={() => triggerDownload(textPreviewEntry)}
              label={`Download ${textPreviewEntry.name}`}
            />
          </div>
        </div>

        <pre className="w-full max-h-[56vh] overflow-auto rounded-[14px] bg-black/40 border border-[var(--border-hairline)] p-3.5 text-[12px] font-mono leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words select-text">
          {parsedTextPreview.lines.map((line, idx) => (
            <div key={idx} className="min-h-[1.25em]">
              {highlightCodeLine(line, parsedTextPreview.isJson)}
            </div>
          ))}
          {parsedTextPreview.truncated && (
            <div className="pt-2 text-[11px] text-[var(--text-muted)] italic">
              Preview capped at 600 lines — download to view full file.
            </div>
          )}
        </pre>
      </div>
    );
  };

  return (
    <div className={`max-w-5xl mx-auto space-y-3.5 ${selectMode || bulkTotal > 0 ? 'pb-20' : 'pb-4'}`}>
      {/* Top Scope Switcher + All Files / Gallery Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-1 rounded-[14px] bg-[var(--bg-input)]">
          <button
            type="button"
            onClick={() => setScopeTab('remote')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'remote'
                ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {peerRole === 'pc' ? (
              <Laptop className={`w-3.5 h-3.5 ${scopeTab === 'remote' ? 'text-[var(--accent-core)]' : ''}`} />
            ) : (
              <Smartphone className={`w-3.5 h-3.5 ${scopeTab === 'remote' ? 'text-[var(--accent-core)]' : ''}`} />
            )}
            {peerLabel} Files
          </button>
          <button
            type="button"
            onClick={() => setScopeTab('shared')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'shared'
                ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FolderOpen className={`w-3.5 h-3.5 ${scopeTab === 'shared' ? 'text-[var(--accent-core)]' : ''}`} />
            Shared by Me
          </button>
        </div>

        {scopeTab === 'remote' && remoteAccessStatus === 'granted' && (
          <div className="inline-flex p-1 rounded-[12px] bg-[var(--bg-input)]">
            <button
              type="button"
              onClick={() => handleToggleViewFilter('all')}
              className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors ${
                viewFilter === 'all'
                  ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Folder className={`w-3.5 h-3.5 ${viewFilter === 'all' ? 'text-[var(--accent-core)]' : ''}`} />
              All Files
            </button>
            <button
              type="button"
              onClick={() => handleToggleViewFilter('gallery')}
              className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors ${
                viewFilter === 'gallery'
                  ? 'bg-[var(--text-primary)]/[0.14] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Images
                className={`w-3.5 h-3.5 ${viewFilter === 'gallery' ? 'text-[var(--accent-core)]' : ''}`}
              />
              Gallery
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Remote Peer Explorer */}
      {scopeTab === 'remote' ? (
        remoteAccessStatus !== 'granted' ? (
          <div className="min-h-[52vh] px-6 py-12 flex flex-col items-center justify-center text-center gap-4">
            <div className="w-14 h-14 rounded-[18px] bg-white/[0.04] flex items-center justify-center text-[var(--text-primary)]">
              {remoteAccessStatus === 'requesting' ? (
                <ArcSpinner size={24} className="opacity-65" />
              ) : illustrationMode ? (
                <FluentIcon id="gallery" size={32} />
              ) : (
                <FolderOpen className="w-6 h-6" />
              )}
            </div>

            <div className="max-w-sm space-y-1.5">
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {remoteAccessStatus === 'requesting'
                  ? `Waiting for ${peerLabel} Approval`
                  : remoteAccessStatus === 'denied'
                    ? `${peerLabel} Declined Access`
                    : remoteAccessStatus === 'revoked'
                      ? `${peerLabel} Unlinked Folder`
                      : `Browse ${peerLabel} Files Live`}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {remoteAccessStatus === 'requesting'
                  ? `A popup appeared on your ${peerLabel}—accept and pick any folder to stay linked until revoked.`
                  : `Send a live access request to your ${peerLabel}. Files stream on demand with zero cloud upload.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <RustButton
                variant="secondary"
                size="md"
                onClick={() => void pickLocalFolder()}
              >
                <FolderPlus className="w-4 h-4" />
                Share My {selfLabel} Folder
              </RustButton>

              <RustButton
                variant="primary"
                size="md"
                onClick={requestRemoteAccess}
                disabled={remoteAccessStatus === 'requesting'}
              >
                {remoteAccessStatus === 'requesting' ? (
                  <ArcSpinner size={15} />
                ) : (
                  <FolderOpen className="w-4 h-4" />
                )}
                {remoteAccessStatus === 'requesting'
                  ? 'Waiting'
                  : `Request ${peerLabel} Access`}
              </RustButton>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Compact Breadcrumb Bar */}
            <div className="surface-card rounded-[14px] px-2.5 py-1.5 flex items-center gap-0.5 overflow-x-auto no-scrollbar">
              {remoteDirPath && viewFilter === 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    const parent = remoteDirPath.includes('/')
                      ? remoteDirPath.slice(0, remoteDirPath.lastIndexOf('/'))
                      : '';
                    requestRemoteList(parent);
                  }}
                  aria-label="Go up one folder"
                  className="w-6 h-6 rounded-[7px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] shrink-0 mr-1"
                >
                  <ArrowLeft className="w-3 h-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setViewFilter('all');
                  requestRemoteList('');
                }}
                className="h-6 px-1.5 rounded-[6px] text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
              >
                {remoteRootName}
              </button>

              {breadcrumbs.map((crumb) => (
                <React.Fragment key={crumb.path}>
                  <span className="text-[var(--text-muted)] text-[10px] leading-none">/</span>
                  <button
                    type="button"
                    onClick={() => {
                      setViewFilter('all');
                      requestRemoteList(crumb.path);
                    }}
                    className="h-6 px-1 rounded-[6px] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            {remoteLoading ? (
              renderSkeletons()
            ) : visibleRemoteEntries.length === 0 ? (
              <div className="min-h-[34vh] flex flex-col items-center justify-center gap-2 select-none">
                <Images className="w-10 h-10 text-zinc-600/40" strokeWidth={1.3} />
                <p className="text-xs text-[var(--text-muted)]">
                  {viewFilter === 'gallery' ? 'No photos or videos found' : 'Folder is empty'}
                </p>
              </div>
            ) : effectiveGridLayout !== 'list' ? (
              <div
                className={`grid ${
                  effectiveGridLayout === 'bigGrid'
                    ? 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-3'
                    : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2'
                }`}
              >
                {visibleRemoteEntries.map((entry) => {
                  const thumb = thumbCache[entry.path] || previewCache[entry.path]?.dataUrl || fullCache[entry.path]?.dataUrl;
                  const pct = downloadProgress[entry.path];
                  const isBusy = loadingFilePath === entry.path;
                  const isSelected = Boolean(selectedPaths[entry.path]);
                  const isCode = isTextOrCodeEntry(entry);

                  if (entry.kind === 'directory') {
                    return (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => openEntry(entry)}
                        className="group relative aspect-square rounded-[16px] overflow-hidden bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 flex flex-col items-center justify-center gap-2 text-center hover:bg-[var(--bg-subtle)]"
                      >
                        <span className="w-11 h-11 rounded-[13px] bg-[color-mix(in_srgb,var(--accent-core)_15%,transparent)] text-[var(--accent-core)] flex items-center justify-center">
                          <Folder className="w-5 h-5" />
                        </span>
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate max-w-full">
                          {entry.name}
                        </p>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={entry.path}
                      onPointerDown={(e) => handleFilePointerDown(entry, e)}
                      onPointerMove={handleFilePointerMove}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      className={`group relative aspect-square rounded-[16px] overflow-hidden bg-[var(--bg-surface)] ${
                        isSelected ? 'ring-2 ring-[var(--accent-core)]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openEntry(entry)}
                        className="w-full h-full text-left focus-visible:outline-none"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={entry.name}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)] bg-white/[0.03] px-2">
                            {entry.mediaKind === 'video' ? (
                              <Film className="w-6 h-6 opacity-60" />
                            ) : entry.mediaKind === 'image' ? (
                              <ImageIcon className="w-6 h-6 opacity-60 animate-pulse" />
                            ) : isCode ? (
                              <FileCode2 className="w-6 h-6 text-[var(--accent-soft)]/80" />
                            ) : entry.mediaKind === 'audio' ? (
                              <FileAudio className="w-6 h-6 opacity-70" />
                            ) : (
                              <FileIcon className="w-6 h-6 opacity-65" />
                            )}
                            <span className="text-[10px] truncate max-w-full opacity-75">
                              {entry.name}
                            </span>
                          </div>
                        )}
                      </button>

                      {/* Clean centered video play badge (no text label) */}
                      {entry.mediaKind === 'video' && (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <span className="w-9 h-9 rounded-full bg-black/48 backdrop-blur-[2px] flex items-center justify-center">
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          </span>
                        </span>
                      )}

                      {selectMode ? (
                        <div className="pointer-events-none absolute top-2 left-2">
                          {isSelected ? (
                            <OrangeCheckCircle checked size="sm" />
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-black/35 border border-white/55 block" />
                          )}
                        </div>
                      ) : (
                        <div
                          className="absolute top-1.5 right-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <SquareDownloadButton
                            variant="grid"
                            progress={pct}
                            saved={savedPaths[entry.path]}
                            busy={isBusy && pct === undefined && lightboxEntry?.path !== entry.path}
                            onClick={() => triggerDownload(entry)}
                            label={`Download ${entry.name}`}
                          />
                        </div>
                      )}

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/75 via-black/25 to-transparent">
                        <p className="text-[10.5px] font-medium text-white truncate">{entry.name}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="surface-card rounded-[18px] divide-y divide-[var(--border-hairline)] overflow-hidden">
                {visibleRemoteEntries.map((entry) => {
                  const thumb = thumbCache[entry.path];
                  const pct = downloadProgress[entry.path];
                  const isBusy = loadingFilePath === entry.path;
                  const isSelected = Boolean(selectedPaths[entry.path]);
                  const isCode = isTextOrCodeEntry(entry);

                  return (
                    <div
                      key={entry.path}
                      onPointerDown={(e) => handleFilePointerDown(entry, e)}
                      onPointerMove={handleFilePointerMove}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openEntry(entry)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        {selectMode && entry.kind === 'file' && (
                          <span className="shrink-0">
                            {isSelected ? (
                              <OrangeCheckCircle checked size="sm" />
                            ) : (
                              <span className="w-[18px] h-[18px] rounded-full border border-[var(--text-muted)]/55 block" />
                            )}
                          </span>
                        )}

                        {entry.kind === 'directory' ? (
                          <span className="w-10 h-10 rounded-[11px] bg-[color-mix(in_srgb,var(--accent-core)_15%,transparent)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
                            <Folder className="w-4.5 h-4.5" />
                          </span>
                        ) : thumb ? (
                          <div className="relative w-10 h-10 rounded-[11px] overflow-hidden shrink-0 bg-black/30">
                            <img
                              src={thumb}
                              alt={entry.name}
                              className="w-full h-full object-cover"
                            />
                            {entry.mediaKind === 'video' && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                                <Play className="w-3.5 h-3.5 text-white fill-white" />
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="w-10 h-10 rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center shrink-0">
                            {entry.mediaKind === 'image' ? (
                              <ImageIcon className="w-4.5 h-4.5" />
                            ) : entry.mediaKind === 'video' ? (
                              <Film className="w-4.5 h-4.5" />
                            ) : entry.mediaKind === 'audio' ? (
                              <FileAudio className="w-4.5 h-4.5" />
                            ) : isCode ? (
                              <FileText className="w-4.5 h-4.5 text-[var(--accent-soft)]" />
                            ) : (
                              <FileIcon className="w-4.5 h-4.5" />
                            )}
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {entry.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                            {entry.kind === 'directory'
                              ? 'Folder'
                              : `${formatBytes(entry.sizeBytes)}${
                                  entry.lastModified ? ` · ${formatTime24(entry.lastModified)}` : ''
                                }`}
                          </p>
                        </div>
                      </button>

                      {entry.kind === 'file' && !selectMode && (
                        <SquareDownloadButton
                          size="md"
                          progress={pct}
                          saved={savedPaths[entry.path]}
                          busy={isBusy && pct === undefined && textPreviewEntry?.path !== entry.path && lightboxEntry?.path !== entry.path}
                          onClick={() => triggerDownload(entry)}
                          label={`Download ${entry.name}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
        <div className="surface-card rounded-[22px] p-6 sm:p-8 flex flex-col items-center text-center gap-4">
          <div
            className={`w-14 h-14 rounded-[18px] flex items-center justify-center ${
              sharedRootName
                ? 'bg-[color-mix(in_srgb,var(--accent-core)_16%,transparent)] text-[var(--accent-core)]'
                : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
            }`}
          >
            <FolderOpen className="w-6 h-6" />
          </div>

          <div className="max-w-sm space-y-1.5">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {sharedRootName ? `Sharing "${sharedRootName}"` : `Share a ${selfLabel} Folder`}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {sharedRootName
                ? `${sharedItemCount} items linked live with your ${peerLabel}. Stays open across tabs until unlinked.`
                : `Pick any local folder so your ${peerLabel} can browse it live with zero cloud uploads.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <RustButton
              variant="primary"
              size="md"
              onClick={() => void pickLocalFolder()}
            >
              <FolderPlus className="w-4 h-4" />
              {sharedRootName ? 'Change Shared Folder' : 'Pick Folder to Share'}
            </RustButton>

            {sharedRootName && (
              <RustButton variant="danger" size="md" onClick={revokeLocalShare}>
                <Unlink2 className="w-4 h-4" />
                Unlink &amp; Revoke
              </RustButton>
            )}
          </div>
        </div>
      )}

      {/* Bulk Multi-Select Floating Bar pinned directly at bottom of screen */}
      {(selectMode || bulkTotal > 0) && scopeTab === 'remote' && remoteAccessStatus === 'granted' && (
        <div className="fixed bottom-[max(0.5rem,calc(env(safe-area-inset-bottom)-0.35rem))] left-1/2 -translate-x-1/2 z-40 w-[min(92vw,440px)] rounded-[18px] bg-[var(--bg-elevated)]/94 backdrop-blur-xl border border-[var(--border-hairline)] shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
          {bulkTotal > 0 ? (
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Downloading to AD-Rusty</span>
                <span className="text-[var(--accent-soft)] tabular-nums">
                  {bulkCompleted} / {bulkTotal}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[var(--accent-btn-bottom)] to-[var(--accent-grad-from)] transition-[width] duration-200"
                  style={{ width: `${Math.max(8, Math.round((bulkCompleted / bulkTotal) * 100))}%` }}
                />
              </div>
            </div>
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {selectedCount} {selectedCount === 1 ? 'file' : 'files'} selected
                </p>
                <p className="text-[10.5px] text-[var(--text-muted)]">
                  Saves to Downloads/AD-Rusty
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const allMap: Record<string, boolean> = {};
                    downloadableEntries.forEach((e) => {
                      allMap[e.path] = true;
                    });
                    setSelectedPaths(allMap);
                  }}
                  className="h-8 px-2.5 rounded-[10px] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-primary)]"
                >
                  All
                </button>
                <RustButton
                  variant="primary"
                  size="sm"
                  disabled={selectedCount === 0}
                  onClick={startBulkDownload}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download ({selectedCount})
                </RustButton>
              </div>
            </>
          )}
        </div>
      )}

      {/* Fullscreen Media Lightbox — Tape-sliding carousel + Preloading + HD icon toggle */}
      {lightboxEntry && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col justify-between animate-backdrop"
          onClick={() => setLightboxEntry(null)}
        >
          <div
            className="flex items-center justify-end gap-2 px-4 sm:px-6 pb-3 pt-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent mobile-status-safe-top"
            onClick={(e) => e.stopPropagation()}
          >
            {lightboxEntry.mediaKind === 'image' && (() => {
              const isHdReady = hdMode && Boolean(fullCache[lightboxEntry.path]);
              const activeHdPct = hdProgress[lightboxEntry.path];
              const waterPct = !hdMode
                ? 0
                : isHdReady
                  ? 100
                  : activeHdPct ?? 20;
              return (
                <button
                  type="button"
                  onClick={handleToggleHd}
                  aria-label={hdMode ? 'HD original quality active' : 'Switch to full HD quality'}
                  className={`relative h-9 w-9 rounded-[10px] overflow-hidden flex items-center justify-center transition-colors cursor-pointer ${
                    isHdReady
                      ? 'bg-white text-black shadow-sm'
                      : 'bg-white/12 text-white/85 hover:bg-white/18 hover:text-white'
                  }`}
                >
                  {!isHdReady && (
                    <span
                      aria-hidden="true"
                      style={{ height: `${waterPct}%` }}
                      className="pointer-events-none absolute inset-x-0 bottom-0 bg-white/32 transition-[height] duration-200 ease-out"
                    />
                  )}
                  <span className="relative z-10 text-[10.5px] font-extrabold tracking-tight leading-none">
                    HD
                  </span>
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => triggerDownload(lightboxEntry)}
              disabled={lightboxIsSaving}
              className="relative h-9 px-3.5 rounded-[10px] bg-white/12 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 overflow-hidden transition-colors cursor-pointer"
            >
              {lightboxIsSaving ? (
                <span className="text-[11px] font-bold tabular-nums text-white">
                  {Math.min(99, Math.max(8, Math.round(lightboxDownloadPct ?? 24)))}%
                </span>
              ) : lightboxIsSaved ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-soft)]" strokeWidth={2.7} />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{lightboxIsSaved ? 'Saved' : 'Download'}</span>
            </button>

            <button
              type="button"
              onClick={() => setLightboxEntry(null)}
              aria-label="Close"
              className="w-9 h-9 rounded-[10px] bg-transparent hover:bg-white/10 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>

          <div className="relative flex-1 flex items-center justify-center px-2 pb-4 min-h-0">
            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(-1);
                }}
                aria-label="Previous"
                className="hidden md:flex absolute left-4 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {activeSlideSrc ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full h-full flex items-center justify-center"
              >
                <ZoomableMediaStage
                  src={activeSlideSrc}
                  alt={lightboxEntry.name}
                  isVideo={lightboxEntry.mediaKind === 'video' && Boolean(fullCache[lightboxEntry.path])}
                  prevSrc={resolveSlideSrc(prevSlideEntry)}
                  prevIsVideo={Boolean(
                    prevSlideEntry?.mediaKind === 'video' && fullCache[prevSlideEntry.path]
                  )}
                  nextSrc={resolveSlideSrc(nextSlideEntry)}
                  nextIsVideo={Boolean(
                    nextSlideEntry?.mediaKind === 'video' && fullCache[nextSlideEntry.path]
                  )}
                  onSwipePrev={() => stepLightbox(-1)}
                  onSwipeNext={() => stepLightbox(1)}
                  canSwipePrev={mediaEntries.length > 1}
                  canSwipeNext={mediaEntries.length > 1}
                  className="max-h-[78vh] max-w-[94vw] rounded-xl object-contain"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-zinc-300 pointer-events-none">
                <ArcSpinner size={28} className="opacity-65" />
                <p className="text-xs">
                  {hdMode ? `Loading HD from ${peerLabel}` : `Loading from ${peerLabel}`}
                </p>
              </div>
            )}

            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(1);
                }}
                aria-label="Next"
                className="hidden md:flex absolute right-4 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Low-opacity bottom-left file info */}
          <div className="pointer-events-none fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 right-4 z-20 flex items-center justify-between gap-3">
            <div className="min-w-0 max-w-[78%] px-2.5 py-1 rounded-lg bg-black/30 backdrop-blur-sm">
              <p className="text-[11px] font-medium text-white/55 truncate">
                {lightboxEntry.name}
              </p>
              <p className="text-[10px] text-white/40 tabular-nums">
                {formatBytes(lightboxEntry.sizeBytes)}
                {mediaEntries.length > 1 && lightboxIndex !== -1
                  ? ` · ${lightboxIndex + 1}/${mediaEntries.length}`
                  : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Text / JSON / Code Previewer (Bottom Sheet on Mobile, Modal on Desktop) */}
      {isMobile ? (
        <ActionSheet
          open={Boolean(textPreviewEntry)}
          onClose={() => setTextPreviewEntry(null)}
          title={textPreviewEntry?.name || 'File Preview'}
        >
          {renderTextViewerBody()}
        </ActionSheet>
      ) : (
        <ViewportModal
          open={Boolean(textPreviewEntry)}
          onClose={() => setTextPreviewEntry(null)}
          title={textPreviewEntry?.name || 'File Preview'}
          maxWidthClass="max-w-2xl"
        >
          {renderTextViewerBody()}
        </ViewportModal>
      )}

      {/* Clean Menu Bottom Sheet (Layout Switcher Only + Revoke if sharing — zero border animations) */}
      <ActionSheet open={menuOpen} onClose={() => onCloseMenu?.()} title="Files Options">
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'list', label: 'List', Icon: Rows3 },
                { id: 'smallGrid', label: 'Small Grid', Icon: Grid3x3 },
                { id: 'bigGrid', label: 'Big Grid', Icon: Grid2x2 },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = effectiveGridLayout === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-snow-frost="card"
                  onClick={() => {
                    setLayoutMode(id);
                    onCloseMenu?.();
                  }}
                  className={`relative overflow-hidden h-[58px] rounded-[14px] flex flex-col items-center justify-center gap-1.5 text-[11.5px] font-semibold active:scale-95 ${
                    active
                      ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] ${active ? 'text-[var(--accent-core)]' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {sharedRootName && (
            <SheetOptionRow
              icon={<Unlink2 className="w-4.5 h-4.5" />}
              label="Unlink & Revoke Access"
              danger
              onClick={() => {
                revokeLocalShare();
                onCloseMenu?.();
              }}
            />
          )}
        </div>
      </ActionSheet>
    </div>
  );
};
