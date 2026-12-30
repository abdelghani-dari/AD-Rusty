import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  ImageOff,
  Laptop,
  MoreVertical,
  Music,
  Paperclip,
  Play,
  QrCode,
  Reply,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  VideoOff,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import {
  BUBBLE_SHAPES,
  CHAT_THEMES,
  useAppPreferences,
} from '../hooks/useAppPreferences';
import { useBackHandler } from '../hooks/useBackStack';
import type {
  ChatMessage,
  ChatReplyPreview,
  MediaTransferProgress,
  PeerRole,
  RoomPeer,
} from '../types/rusty';

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_PEERS: RoomPeer[] = [];
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { acquireModalScrollLock } from '../components/ViewportModal';
import { WhatsAppCameraModal } from '../components/WhatsAppCameraModal';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { saveDownloadedDataUrl } from '../hooks/useRemoteFiles';
import {
  ArcSpinner,
  DoubleCheckIcon,
  OrangeCheckCircle,
  SharpSendIcon,
} from '../components/CustomIcons';
import { ZoomableMediaStage } from '../components/ZoomableMediaStage';
import { PcIllustration, PhoneIllustration, ThemedIcon } from '../components/FluentIllustrations';
import { getAttachmentSource, toPlayableMediaUrl } from '../lib/mediaUrl';
import { getAndroidNativeBridge } from '../lib/nativePermissions';

interface DropChatViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  onBack?: () => void;
  onOpenQr?: () => void;
}

const INITIAL_VISIBLE_COUNT = 35;
const LOAD_MORE_STEP = 50;
const SWIPE_DEADZONE_PX = 14;
const SWIPE_TRIGGER_PX = 54;
const SWIPE_MAX_PX = 72;

const SwipeableStarredRow: React.FC<{
  message: ChatMessage;
  timeLabel: string;
  onJump: () => void;
  onRemove: () => void;
}> = ({ message, timeLabel, onJump, onRemove }) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const lockedAxisRef = useRef<'x' | 'y' | null>(null);
  const movedRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    lockedAxisRef.current = null;
    movedRef.current = false;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;
    if (!lockedAxisRef.current) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      lockedAxisRef.current = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (lockedAxisRef.current !== 'x') return;
    movedRef.current = true;
    const clamped = Math.max(-116, Math.min(116, dx));
    setOffsetX(clamped);
  };

  const handlePointerEnd = () => {
    if (startXRef.current === null) return;
    const finalX = offsetX;
    startXRef.current = null;
    startYRef.current = null;
    lockedAxisRef.current = null;
    setDragging(false);

    if (Math.abs(finalX) >= 72) {
      if (navigator.vibrate) navigator.vibrate(10);
      setOffsetX(finalX > 0 ? 320 : -320);
      window.setTimeout(onRemove, 150);
    } else {
      setOffsetX(0);
    }
  };

  const revealSide = offsetX < -8 ? 'right' : offsetX > 8 ? 'left' : null;
  const readyToDelete = Math.abs(offsetX) >= 72;

  return (
    <div
      data-no-sheet-drag="true"
      className="relative rounded-[14px] overflow-hidden select-none touch-pan-y"
    >
      {/* Revealed opposite-side red delete track */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 flex items-center px-4 transition-colors ${
          readyToDelete ? 'bg-[#DC2626]' : 'bg-[#DC2626]/80'
        } ${revealSide === 'left' ? 'justify-start' : 'justify-end'}`}
      >
        <Trash2
          className={`w-4 h-4 text-white transition-transform ${
            readyToDelete ? 'scale-115' : 'scale-95 opacity-85'
          }`}
        />
      </div>

      {/* Foreground draggable starred row */}
      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onClick={() => {
          if (movedRef.current) {
            movedRef.current = false;
            return;
          }
          onJump();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onJump();
        }}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative z-10 w-full p-3 rounded-[14px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-secondary)] truncate">
            {message.senderName}
          </span>
          <span className="tabular-nums shrink-0">{timeLabel}</span>
        </div>
        <p className="text-[13.5px] text-[var(--text-primary)] mt-1 line-clamp-2 break-words">
          {message.text || message.attachment?.name || 'Media attachment'}
        </p>
      </div>
    </div>
  );
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime24(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getDayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayBadge(ts: number): string {
  const now = new Date();
  const target = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return target.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: target.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function getFileExtensionBadge(name: string): { ext: string; color: string } {
  const ext = (name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
  if (ext === 'PDF') return { ext, color: '#DC2626' };
  if (ext === 'ZIP' || ext === 'RAR' || ext === '7Z') return { ext, color: '#D97706' };
  if (ext === 'APK') return { ext, color: '#059669' };
  if (ext === 'DOC' || ext === 'DOCX') return { ext, color: '#2563EB' };
  if (ext === 'XLS' || ext === 'XLSX' || ext === 'CSV') return { ext, color: '#16A34A' };
  return { ext, color: '#52525B' };
}

const NeutralTopSpinner: React.FC = () => (
  <ArcSpinner size={20} className="text-[var(--text-primary)] opacity-55" />
);

const CircularProgressRing: React.FC<{ percent: number; size?: number }> = ({
  percent,
  size = 46,
}) => {
  const stroke = 3;
  const radius = (size - stroke * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(2, Math.min(100, percent)) / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="rgba(9,9,11,0.72)"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--accent-core)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 140ms ease-out' }}
        />
      </svg>
      <span className="absolute text-[10px] font-sans font-semibold tabular-nums text-white">
        {percent}%
      </span>
    </div>
  );
};

const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function computeMediaPreviewBox(
  width?: number,
  height?: number,
  mediaKind?: 'image' | 'video' | 'audio' | 'file'
): { width: number; height: number } {
  const maxW = 266;
  const maxH = mediaKind === 'video' ? 340 : 380;
  const minW = 148;
  const minH = 108;
  if (width && height && width > 0 && height > 0) {
    const ratio = width / height;
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }
    if (w < minW) {
      w = minW;
      h = Math.min(maxH, w / ratio);
    }
    if (h < minH) {
      h = minH;
    }
    return { width: Math.round(Math.min(maxW, w)), height: Math.round(Math.min(maxH, h)) };
  }
  return mediaKind === 'video' ? { width: maxW, height: 152 } : { width: maxW, height: 220 };
}

const TransferSkeletonCard: React.FC<{
  transfer: MediaTransferProgress;
  isMine: boolean;
  bubbleBg: string;
}> = ({ transfer, isMine, bubbleBg }) => {
  const label = transfer.direction === 'sending' ? 'Sending' : 'Receiving';
  const kindIcon =
    transfer.mediaKind === 'image' ? (
      <ImageIcon className="w-4 h-4 text-zinc-400" />
    ) : transfer.mediaKind === 'video' ? (
      <Film className="w-4 h-4 text-zinc-400" />
    ) : transfer.mediaKind === 'audio' ? (
      <Music className="w-4 h-4 text-zinc-400" />
    ) : (
      <FileText className="w-4 h-4 text-zinc-400" />
    );

  const isVisualMedia = transfer.mediaKind === 'image' || transfer.mediaKind === 'video';
  const box = computeMediaPreviewBox(transfer.width, transfer.height, transfer.mediaKind);

  return (
    <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        style={isVisualMedia ? { width: `${box.width + 6}px` } : undefined}
        className={`rounded-[12px] overflow-hidden max-w-[272px] w-full p-[3px] ${bubbleBg}`}
      >
        {isVisualMedia ? (
          <div
            style={{ height: `${box.height}px` }}
            className="relative w-full rounded-[9px] bg-slate-900/80 media-skeleton-shimmer overflow-hidden flex flex-col items-center justify-center gap-2"
          >
            <CircularProgressRing percent={transfer.percent} size={50} />
            <div className="flex items-center gap-1.5 text-[11px] text-white font-medium">
              {kindIcon}
              <span>{label}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-[9px] bg-slate-900/80 media-skeleton-shimmer">
            <CircularProgressRing percent={transfer.percent} size={40} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-white truncate">{transfer.name}</p>
              <p className="text-[11px] text-zinc-300/75 mt-0.5 tabular-nums">
                {label} · {formatBytes(transfer.sizeBytes)}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, i) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark key={i} className="bg-[color-mix(in_srgb,var(--accent-core)_55%,transparent)] text-white rounded px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

/**
 * Flush WhatsApp-accurate top-outer corner tail SVG:
 * - Outgoing (isMine): vertical stem flush against bubble's right edge, beak curving top-right (`-scale-x-100`).
 * - Incoming (!isMine): vertical stem flush against bubble's left edge, beak curving top-left.
 */
const BubbleTailSvg: React.FC<{ isMine: boolean; fill: string }> = ({ isMine, fill }) => (
  <svg
    viewBox="0 0 8 13"
    width="8"
    height="13"
    aria-hidden="true"
    className={`pointer-events-none absolute top-0 ${
      isMine ? '-right-[7px] -scale-x-100' : '-left-[7px]'
    }`}
  >
    <path
      d="M1.533 2.568L8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"
      fill={fill}
    />
  </svg>
);

interface VideoBubbleThumbProps {
  src: string;
  className?: string;
  style?: React.CSSProperties;
  onLoadedMetadata?: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  onDimensions?: (width: number, height: number) => void;
}

const VideoBubbleThumb: React.FC<VideoBubbleThumbProps> = ({
  src,
  className,
  style,
  onLoadedMetadata,
  onDimensions,
}) => {
  const [posterUrl, setPosterUrl] = useState<string>('');
  const [failed, setFailed] = useState<boolean>(false);
  const playableSrc = useMemo(() => toPlayableMediaUrl(src), [src]);
  const onDimensionsRef = useRef(onDimensions);
  onDimensionsRef.current = onDimensions;

  useEffect(() => {
    let cancelled = false;
    setPosterUrl('');
    setFailed(false);
    if (!playableSrc) {
      setFailed(true);
      return;
    }
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = playableSrc;

    const captureFrame = () => {
      try {
        if (!v.videoWidth || !v.videoHeight) return;
        onDimensionsRef.current?.(v.videoWidth, v.videoHeight);
        const c = document.createElement('canvas');
        const maxW = 480;
        const scale = Math.min(1, maxW / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.78);
        if (!cancelled && url && url.length > 64) {
          setPosterUrl(url);
        }
      } catch {
        // Ignore capture failure
      }
    };

    v.onloadedmetadata = () => {
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        onDimensionsRef.current?.(v.videoWidth, v.videoHeight);
      }
    };
    v.onloadeddata = () => {
      if (v.videoWidth > 0 && v.videoHeight > 0) {
        onDimensionsRef.current?.(v.videoWidth, v.videoHeight);
      }
      const targetTime =
        Number.isFinite(v.duration) && v.duration > 0.6
          ? Math.min(0.6, v.duration * 0.15)
          : 0.05;
      try {
        v.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };
    v.onseeked = captureFrame;
    v.onerror = () => {
      if (!cancelled) setFailed(true);
    };

    return () => {
      cancelled = true;
      v.src = '';
    };
  }, [playableSrc]);

  if (failed) {
    return (
      <div
        style={style}
        className={`${className || ''} relative bg-black/25 flex items-center justify-center overflow-hidden`}
      >
        <VideoOff className="w-8 h-8 text-[var(--text-primary)]/20" strokeWidth={1.5} />
      </div>
    );
  }

  if (posterUrl) {
    return <img src={posterUrl} alt="" style={style} className={className} />;
  }

  return (
    <div style={style} className={`${className || ''} relative bg-[#0B0C10] overflow-hidden`}>
      <video
        src={playableSrc}
        poster={TRANSPARENT_VIDEO_POSTER}
        playsInline
        muted
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (el.videoWidth > 0 && el.videoHeight > 0) {
            onDimensionsRef.current?.(el.videoWidth, el.videoHeight);
          }
          onLoadedMetadata?.(e);
        }}
        className="w-full h-full object-cover opacity-0"
      />
    </div>
  );
};

export const DropChatView: React.FC<DropChatViewProps> = ({
  session,
  selfRole,
  onBack,
  onOpenQr,
}) => {
  const {
    appTheme,
    chatTheme,
    setChatTheme,
    activeChatTheme,
    bubbleShape,
    setBubbleShape,
    activeBubbleShape,
    showMessageNotifications,
    setShowMessageNotifications,
    showMessagePreviewInNotification,
    setShowMessagePreviewInNotification,
    illustrationMode,
  } = useAppPreferences();

  const [draft, setDraft] = useState('');
  const [brokenMediaIds, setBrokenMediaIds] = useState<Record<string, true>>({});
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [hdQuality, setHdQuality] = useState(true);
  const [recentMediaOpen, setRecentMediaOpen] = useState(false);
  const [loadingRecentMedia, setLoadingRecentMedia] = useState(false);
  const [sendingRecentId, setSendingRecentId] = useState<string | null>(null);
  const [nativeRecentPhotos, setNativeRecentPhotos] = useState<
    Array<{ id: number; name: string; thumbDataUrl: string }>
  >([]);

  // In-chat WhatsApp search bar
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [jumpHighlightId, setJumpHighlightId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Progressive pagination: start with last 35 messages, prepend +50 on scroll-to-top
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Reply, multi-select, mobile ActionSheet context menu, PC floating popover, delete & clear confirm sheets, lightbox
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [contextMsg, setContextMsg] = useState<ChatMessage | null>(null);
  const [desktopPopover, setDesktopPopover] = useState<{
    msg: ChatMessage;
    x: number;
    y: number;
  } | null>(null);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<{
    id?: string;
    url: string;
    name: string;
    isVideo: boolean;
  } | null>(null);
  const [resolvedMediaDims, setResolvedMediaDims] = useState<
    Record<string, { width: number; height: number }>
  >({});

  const recordMediaDimensions = useCallback((msgId: string, w: number, h: number) => {
    if (!w || !h || w <= 0 || h <= 0) return;
    setResolvedMediaDims((prev) => {
      const cur = prev[msgId];
      if (cur && cur.width === w && cur.height === h) return prev;
      return { ...prev, [msgId]: { width: w, height: h } };
    });
  }, []);

  // WhatsApp-style left-to-right swipe-to-reply gesture state
  const [swipeActiveId, setSwipeActiveId] = useState<string | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const swipeTrackRef = useRef<{
    msg: ChatMessage;
    startX: number;
    startY: number;
    engaged: boolean;
    cancelled: boolean;
    buzzed: boolean;
    offset: number;
  } | null>(null);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isMobileRole = selfRole === 'mobile';
  const [composerScrolling, setComposerScrolling] = useState(false);
  const composerScrollTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const hasAnchoredInitialRef = useRef(false);
  const mountedAtRef = useRef<number>(Date.now());
  const isNearBottomRef = useRef(true);
  const prevTotalCountRef = useRef(0);
  const restoringScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const messageNodeMapRef = useRef<Map<string, HTMLDivElement>>(new Map());

  // Auto-focus Message input on enter ONLY on Desktop (never silent-focus on Mobile)
  useEffect(() => {
    if (isMobileRole) return;
    const t = window.setTimeout(() => {
      const el = composerInputRef.current;
      if (!el) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body && active !== document.documentElement) return;
      el.focus({ preventScroll: true });
    }, 90);
    return () => window.clearTimeout(t);
  }, [isMobileRole]);

  const messages = session.state?.messages ?? EMPTY_MESSAGES;
  const transfers = session.activeTransfers;
  const peers = session.state?.peers ?? EMPTY_PEERS;
  const remotePeer = peers.find((p) => p.role !== selfRole && p.role !== 'bridge');
  const selectMode = selectedMsgIds.length > 0;
  const starredMessages = useMemo(
    () => messages.filter((m) => Boolean(m.starred)).slice().reverse(),
    [messages]
  );

  // All visual media items in this chat for smooth prev/next sliding in the fullscreen lightbox
  const chatMediaItems = useMemo(
    () =>
      messages
        .filter((m) => Boolean(m.attachment && (m.attachment.isImage || m.attachment.isVideo) && getAttachmentSource(m.attachment)))
        .map((m) => ({
          id: m.id,
          url: getAttachmentSource(m.attachment!),
          name: m.attachment!.name,
          isVideo: Boolean(m.attachment!.isVideo),
        })),
    [messages]
  );

  const lightboxIndex = useMemo(() => {
    if (!lightboxMedia) return -1;
    if (lightboxMedia.id) {
      const byId = chatMediaItems.findIndex((item) => item.id === lightboxMedia.id);
      if (byId >= 0) return byId;
    }
    return chatMediaItems.findIndex((item) => item.url === lightboxMedia.url);
  }, [lightboxMedia, chatMediaItems]);

  const navigateLightbox = useCallback(
    (delta: number) => {
      if (lightboxIndex < 0 || chatMediaItems.length <= 1) return;
      const nextIdx = lightboxIndex + delta;
      if (nextIdx < 0 || nextIdx >= chatMediaItems.length) return;
      const next = chatMediaItems[nextIdx];
      setLightboxMedia(next);
    },
    [lightboxIndex, chatMediaItems]
  );

  // Hardware Back dismisses overlays inside Messages in LIFO order before leaving Messages
  useBackHandler(Boolean(desktopPopover), () => setDesktopPopover(null));
  useBackHandler(Boolean(lightboxMedia), () => setLightboxMedia(null));
  useEffect(() => {
    if (!lightboxMedia) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateLightbox(1);
      } else if (e.key === 'Escape') {
        setLightboxMedia(null);
      }
    };
    window.addEventListener('keydown', onKey);
    const unlock = acquireModalScrollLock();
    return () => {
      window.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [lightboxMedia, navigateLightbox]);
  useBackHandler(searchOpen, () => {
    setSearchOpen(false);
    setSearchQuery('');
  });
  useBackHandler(selectMode, () => setSelectedMsgIds([]));

  // Dismiss PC right-click popover on Escape or outside scroll/click
  useEffect(() => {
    if (!desktopPopover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDesktopPopover(null);
    };
    const onClose = () => setDesktopPopover(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [desktopPopover]);

  // Search matches across full conversation
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matchedIds: string[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (
        m.text?.toLowerCase().includes(q) ||
        m.attachment?.name?.toLowerCase().includes(q)
      ) {
        matchedIds.push(m.id);
      }
    }
    return matchedIds;
  }, [messages, searchQuery]);

  const effectiveVisibleCount = searchQuery.trim() || jumpHighlightId ? messages.length : visibleCount;
  const hasOlderMessages = !searchQuery.trim() && messages.length > effectiveVisibleCount;

  const visibleMessages = useMemo(() => {
    if (messages.length <= effectiveVisibleCount) return messages;
    return messages.slice(messages.length - effectiveVisibleCount);
  }, [messages, effectiveVisibleCount]);

  const pinToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  /**
   * Scroll strictly inside scrollRef (NEVER window.scrollIntoView!) so searching or
   * jumping to a starred message never shifts the outer viewport or phone status bar.
   */
  const scrollToMessageSafe = useCallback((id: string) => {
    const container = scrollRef.current;
    const node = messageNodeMapRef.current.get(id);
    if (!container || !node) return;
    const containerRect = container.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    const targetTop =
      container.scrollTop +
      (nodeRect.top - containerRect.top) -
      container.clientHeight / 2 +
      nodeRect.height / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, []);

  const handleInlineMediaLoaded = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const withinInitialWindow = Date.now() - mountedAtRef.current < 1500;
    if (withinInitialWindow || isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  // Anchor directly at the bottom on initial enter BEFORE first paint (zero top-to-bottom jump!)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    // Preserve exact scroll offset after prepending +50 older messages
    if (restoringScrollRef.current) {
      const { prevHeight, prevTop } = restoringScrollRef.current;
      el.scrollTop = el.scrollHeight - prevHeight + prevTop;
      restoringScrollRef.current = null;
      return;
    }

    if (!hasAnchoredInitialRef.current) {
      el.scrollTop = el.scrollHeight;
      if (visibleMessages.length > 0 || transfers.length > 0) {
        hasAnchoredInitialRef.current = true;
        window.requestAnimationFrame(() => {
          pinToBottom();
        });
      }
      prevTotalCountRef.current = messages.length;
      return;
    }

    // Auto-stick to bottom when a new message or transfer arrives
    if (messages.length > prevTotalCountRef.current || transfers.length > 0) {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 220;
      const lastMsg = messages[messages.length - 1];
      if (nearBottom || lastMsg?.senderRole === selfRole) {
        el.scrollTop = el.scrollHeight;
      }
    }
    prevTotalCountRef.current = messages.length;
  }, [messages, visibleMessages.length, transfers.length, selfRole, pinToBottom]);

  // Jump to active search match safely inside scrollRef only
  useEffect(() => {
    if (!searchOpen || searchMatches.length === 0) return;
    const safeIdx = Math.min(activeMatchIdx, searchMatches.length - 1);
    const id = searchMatches[safeIdx];
    const raf = window.requestAnimationFrame(() => {
      scrollToMessageSafe(id);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeMatchIdx, searchMatches, searchOpen, scrollToMessageSafe]);

  const handleFeedScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (desktopPopover) setDesktopPopover(null);
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    if (loadingOlder || !hasOlderMessages) return;
    if (el.scrollTop <= 28) {
      setLoadingOlder(true);
      const snapshotHeight = el.scrollHeight;
      const snapshotTop = el.scrollTop;
      window.setTimeout(() => {
        restoringScrollRef.current = { prevHeight: snapshotHeight, prevTop: snapshotTop };
        setVisibleCount((prev) => prev + LOAD_MORE_STEP);
        setLoadingOlder(false);
      }, 220);
    }
  }, [desktopPopover, hasOlderMessages, loadingOlder]);

  const groupedTimeline = useMemo(() => {
    const items: Array<
      | { type: 'day'; key: string; label: string }
      | { type: 'msg'; key: string; msg: ChatMessage; isFirstInGroup: boolean }
    > = [];
    let lastDay = '';
    let lastSender: PeerRole | null = null;
    for (const m of visibleMessages) {
      const dayKey = getDayKey(m.createdAt);
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        lastSender = null;
        items.push({ type: 'day', key: `day-${dayKey}`, label: formatDayBadge(m.createdAt) });
      }
      const isFirstInGroup = lastSender !== m.senderRole;
      lastSender = m.senderRole;
      items.push({ type: 'msg', key: m.id, msg: m, isFirstInGroup });
    }
    return items;
  }, [visibleMessages]);

  const scrollChatToBottom = useCallback(() => {
    isNearBottomRef.current = true;
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    const hadFocus = document.activeElement === composerInputRef.current;
    setDraft('');
    if (composerInputRef.current) {
      composerInputRef.current.style.height = 'auto';
      if (hadFocus || isMobileRole) {
        composerInputRef.current.focus({ preventScroll: true });
      }
    }
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    scrollChatToBottom();
    await session.sendChatMessage(cleaned, { replyTo: activeReply });
    scrollChatToBottom();
  };

  const loadRecentMediaStrip = useCallback(() => {
    const bridge = getAndroidNativeBridge();
    if (!bridge || typeof bridge.getRecentMediaThumbnails !== 'function') return;
    setLoadingRecentMedia(true);
    window.setTimeout(() => {
      try {
        const raw = bridge.getRecentMediaThumbnails?.(14);
        if (raw) {
          const parsed = JSON.parse(raw) as Array<{
            id?: number;
            name?: string;
            thumbDataUrl?: string;
          }>;
          if (Array.isArray(parsed)) {
            setNativeRecentPhotos(
              parsed.filter(
                (p): p is { id: number; name: string; thumbDataUrl: string } =>
                  typeof p?.id === 'number' && typeof p?.thumbDataUrl === 'string' && p.thumbDataUrl.startsWith('data:image/')
              )
            );
          }
        }
      } catch {
        // Ignore bridge read errors
      } finally {
        setLoadingRecentMedia(false);
      }
    }, 10);
  }, []);

  useEffect(() => {
    if (recentMediaOpen) {
      loadRecentMediaStrip();
    }
  }, [recentMediaOpen, loadRecentMediaStrip]);

  const fallbackRecentPhotos = useMemo(() => {
    const gallery = Array.isArray(session.state?.gallery) ? session.state.gallery : [];
    return gallery.slice(0, 12).map((p) => ({
      id: p.id,
      name: p.name || 'photo.jpg',
      url: toPlayableMediaUrl(p.url, session.serverOrigin),
      photoObj: p,
    }));
  }, [session.state?.gallery, session.serverOrigin]);

  const handleSendNativeRecentPhoto = async (item: {
    id: number;
    name: string;
    thumbDataUrl: string;
  }) => {
    const bridge = getAndroidNativeBridge();
    const key = `native-${item.id}`;
    setSendingRecentId(key);
    try {
      const dataUrl =
        bridge && typeof bridge.readMediaStoreImageBase64 === 'function'
          ? bridge.readMediaStoreImageBase64(item.id) || item.thumbDataUrl
          : item.thumbDataUrl;
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      const file = new File([blob], item.name || `photo-${item.id}.jpg`, {
        type: blob.type || 'image/jpeg',
      });
      setRecentMediaOpen(false);
      await handleFilesSelected([file], hdQuality);
    } catch {
      session.pushToast('Could not read photo', item.name, 'warning');
    } finally {
      setSendingRecentId(null);
    }
  };

  const handleFilesSelected = async (files: FileList | File[] | null, forceHd?: boolean) => {
    if (!files) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    setAttachSheetOpen(false);
    setRecentMediaOpen(false);
    scrollChatToBottom();
    for (const file of list) {
      await session.sendMediaFile(file, {
        hdQuality: forceHd ?? hdQuality,
        replyTo: activeReply,
      });
      scrollChatToBottom();
    }
  };

  const handleOpenAllFilesDirect = async () => {
    setAttachSheetOpen(false);
    const win = window as Window & {
      showOpenFilePicker?: (opts?: { multiple?: boolean }) => Promise<Array<{ getFile: () => Promise<File> }>>;
    };
    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const handles = await win.showOpenFilePicker({ multiple: true });
        const files = await Promise.all(handles.map((h) => h.getFile()));
        await handleFilesSelected(files, true);
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    docInputRef.current?.click();
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedMsgIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const startReplyTo = (m: ChatMessage) => {
    setReplyTo({
      messageId: m.id,
      senderRole: m.senderRole,
      senderName: m.senderName,
      text: m.text || m.attachment?.name || 'Media',
      mediaKind: m.attachment?.mediaKind,
    });
    setContextMsg(null);
    setDesktopPopover(null);
    setSelectedMsgIds([]);
    window.setTimeout(() => composerInputRef.current?.focus(), 40);
  };

  const handleToggleStar = (m: ChatMessage) => {
    session.toggleStarMessage(m.id);
    if (navigator.vibrate) navigator.vibrate(10);
  };

  const handleCopyText = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      session.pushToast('Copied', undefined, 'neutral');
    } catch {
      // Ignore clipboard deny
    }
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleRowTouchStart = (e: React.TouchEvent<HTMLDivElement>, m: ChatMessage) => {
    if (selectMode) return;
    const t = e.touches[0];
    if (!t) return;
    swipeTrackRef.current = {
      msg: m,
      startX: t.clientX,
      startY: t.clientY,
      engaged: false,
      cancelled: false,
      buzzed: false,
      offset: 0,
    };
    cancelLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      if (swipeTrackRef.current?.engaged) return;
      if (navigator.vibrate) navigator.vibrate(14);
      setContextMsg(m);
    }, 440);
  };

  const handleRowTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const track = swipeTrackRef.current;
    const t = e.touches[0];
    if (!track || !t || track.cancelled) return;

    const dx = t.clientX - track.startX;
    const dy = t.clientY - track.startY;

    if (!track.engaged) {
      // Cancel long press on any meaningful movement
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
        cancelLongPress();
      }
      // If vertical scroll or right-to-left drag, ignore swipe-to-reply completely
      if (Math.abs(dy) > 12 && Math.abs(dy) >= dx * 0.75) {
        track.cancelled = true;
        return;
      }
      if (dx < -10) {
        track.cancelled = true;
        return;
      }
      if (dx > SWIPE_DEADZONE_PX && dx > Math.abs(dy) * 1.65) {
        track.engaged = true;
        setSwipeActiveId(track.msg.id);
      } else {
        return;
      }
    }

    const rawOffset = Math.max(0, dx - SWIPE_DEADZONE_PX);
    // Smooth progressive resistance so it feels weighty and never annoying
    const eased = Math.min(SWIPE_MAX_PX, rawOffset * 0.68);
    track.offset = eased;
    setSwipeOffsetX(eased);

    if (eased >= SWIPE_TRIGGER_PX && !track.buzzed) {
      track.buzzed = true;
      if (navigator.vibrate) navigator.vibrate(12);
    }
  };

  const handleRowTouchEnd = () => {
    cancelLongPress();
    const track = swipeTrackRef.current;
    swipeTrackRef.current = null;
    if (!track) return;

    if (track.engaged && track.offset >= SWIPE_TRIGGER_PX) {
      startReplyTo(track.msg);
    }
    setSwipeOffsetX(0);
    setSwipeActiveId(null);
  };

  const handleBubbleTapMobile = (m: ChatMessage, e: React.MouseEvent) => {
    if (selectMode) return;
    // Don't hijack media lightbox button or audio controls
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, a, audio, video')) return;

    if (selfRole === 'mobile') {
      const now = Date.now();
      if (lastTapRef.current && lastTapRef.current.id === m.id && now - lastTapRef.current.time < 290) {
        lastTapRef.current = null;
        handleToggleStar(m);
      } else {
        lastTapRef.current = { id: m.id, time: now };
      }
    }
  };

  const openDesktopContextMenu = (e: React.MouseEvent, m: ChatMessage) => {
    e.preventDefault();
    if (selfRole === 'pc') {
      const menuW = 196;
      const menuH = getAttachmentSource(m.attachment) ? 256 : 216;
      const x = Math.max(12, Math.min(window.innerWidth - menuW - 12, e.clientX));
      const y = Math.max(12, Math.min(window.innerHeight - menuH - 12, e.clientY));
      setDesktopPopover({ msg: m, x, y });
    } else {
      setContextMsg(m);
    }
  };

  const [lightboxDownloadState, setLightboxDownloadState] = useState<'idle' | 'saving' | 'saved'>(
    'idle'
  );

  const handleLightboxDownload = () => {
    if (!lightboxMedia || lightboxDownloadState === 'saving') return;
    setLightboxDownloadState('saving');
    saveDownloadedDataUrl(
      lightboxMedia.url,
      lightboxMedia.name,
      lightboxMedia.isVideo ? 'video/mp4' : 'image/jpeg',
      selfRole === 'pc'
    );
    window.setTimeout(() => {
      setLightboxDownloadState('saved');
      window.setTimeout(() => setLightboxDownloadState('idle'), 1800);
    }, 350);
  };

  const jumpToStarredMessage = (id: string) => {
    setFavoritesOpen(false);
    setJumpHighlightId(id);
    window.setTimeout(() => {
      scrollToMessageSafe(id);
    }, 180);
    window.setTimeout(() => {
      setJumpHighlightId((cur) => (cur === id ? null : cur));
    }, 2200);
  };

  const peerTitle = remotePeer
    ? remotePeer.name
    : selfRole === 'mobile'
      ? 'Desktop PC'
      : 'Android Phone';

  const [mobileVvStyle, setMobileVvStyle] = useState<React.CSSProperties | undefined>(undefined);

  useEffect(() => {
    if (selfRole !== 'mobile' || typeof window === 'undefined') return;
    const syncViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        if (window.scrollY !== 0 || window.scrollX !== 0) {
          window.scrollTo(0, 0);
        }
        setMobileVvStyle({
          position: 'fixed',
          left: 0,
          right: 0,
          top: `${Math.max(0, Math.round(vv.offsetTop))}px`,
          height: `${Math.max(240, Math.round(vv.height))}px`,
          zIndex: 35,
        });
      } else {
        setMobileVvStyle({
          position: 'fixed',
          inset: 0,
          height: '100dvh',
          zIndex: 35,
        });
      }
    };
    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    window.addEventListener('scroll', syncViewport, { passive: true });
    return () => {
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('scroll', syncViewport);
    };
  }, [selfRole]);

  return (
    <div
      style={selfRole === 'mobile' ? mobileVvStyle : undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFilesSelected(e.dataTransfer.files);
      }}
      className="relative flex flex-col w-full h-full app-canvas overflow-hidden overscroll-none select-none"
    >
      {/* Subtle low-opacity atmospheric dark depth + wallpaper pattern + chat theme tint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 ambient-dark-depth opacity-85"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{ backgroundColor: activeChatTheme.canvasTint }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 chat-wallpaper-pattern"
      />

      {/* Dedicated Status-Bar Safe Area Strip on Mobile (stays locked & opaque even during Search/Keyboard) */}
      {selfRole === 'mobile' && (
        <div
          aria-hidden="true"
          className="relative z-30 mobile-status-bar-strip w-full shrink-0 bg-[var(--bg-canvas)]"
        />
      )}

      {/* Slim Clean Top Navbar — Rounded matching other pages on desktop, right-aligned 3-dot menu */}
      <header
        className={`relative z-30 app-header shrink-0 no-mobile-select ${
          selfRole === 'pc' ? 'rounded-[18px]' : 'rounded-b-[18px]'
        }`}
      >
        <div
          className={`h-[54px] pl-3 sm:pl-5 flex items-center justify-between gap-2.5 ${
            selfRole === 'pc' &&
            typeof window !== 'undefined' &&
            (new URLSearchParams(window.location.search).get('native_app') === 'desktop' ||
              '__TAURI_INTERNALS__' in window)
              ? 'pr-[78px]'
              : 'pr-3 sm:pr-5'
          }`}
        >
          {searchOpen ? (
            <div className="flex items-center gap-2 w-full">
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                aria-label="Close search"
                className="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <input
                ref={searchInputRef}
                type="text"
                autoComplete="off"
                name="ad_chat_search"
                data-form-type="other"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveMatchIdx(0);
                }}
                placeholder="Search messages..."
                className="flex-1 min-w-0 h-9 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />

              {searchQuery.trim() && (
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums px-1">
                    {searchMatches.length === 0
                      ? '0/0'
                      : `${Math.min(activeMatchIdx + 1, searchMatches.length)}/${searchMatches.length}`}
                  </span>
                  <button
                    type="button"
                    disabled={searchMatches.length === 0}
                    onClick={() =>
                      setActiveMatchIdx((i) => (i + 1) % Math.max(1, searchMatches.length))
                    }
                    aria-label="Previous match"
                    className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center disabled:opacity-30"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={searchMatches.length === 0}
                    onClick={() =>
                      setActiveMatchIdx(
                        (i) => (i - 1 + searchMatches.length) % Math.max(1, searchMatches.length)
                      )
                    }
                    aria-label="Next match"
                    className="w-8 h-8 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center disabled:opacity-30"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : selectMode ? (
            <>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedMsgIds([])}
                  aria-label="Cancel selection"
                  className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
                <span className="text-sm font-semibold tabular-nums">
                  {selectedMsgIds.length}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {selectedMsgIds.length === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = messages.find((m) => m.id === selectedMsgIds[0]);
                      if (target) startReplyTo(target);
                    }}
                    aria-label="Reply"
                    className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors"
                  >
                    <Reply className="w-[18px] h-[18px]" />
                  </button>
                )}
                {selectedMsgIds.length === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = messages.find((m) => m.id === selectedMsgIds[0]);
                      if (target) handleToggleStar(target);
                      setSelectedMsgIds([]);
                    }}
                    aria-label="Star message"
                    className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors"
                  >
                    <Star className="w-[18px] h-[18px]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const combined = messages
                      .filter((m) => selectedMsgIds.includes(m.id) && m.text)
                      .map((m) => m.text)
                      .join('\n');
                    if (combined) void handleCopyText(combined);
                    setSelectedMsgIds([]);
                  }}
                  aria-label="Copy selected"
                  className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors"
                >
                  <ThemedIcon kind="copy" size={18} sub fallback={<Copy className="w-[18px] h-[18px]" />} />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTargetIds([...selectedMsgIds])}
                  aria-label="Delete selected"
                  className="w-9 h-9 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white flex items-center justify-center transition-colors"
                >
                  <ThemedIcon kind="trash" size={17} sub fallback={<Trash2 className="w-[17px] h-[17px]" />} />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back"
                    className="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}

                <div className="flex items-center gap-2.5 min-w-0">
                  {illustrationMode ? (
                    <span className="w-8 h-8 flex items-center justify-center shrink-0">
                      {selfRole === 'mobile' ? (
                        <PcIllustration connected={Boolean(remotePeer)} size={28} />
                      ) : (
                        <PhoneIllustration connected={Boolean(remotePeer)} size={26} />
                      )}
                    </span>
                  ) : (
                    <span className="w-8 h-8 rounded-full bg-[var(--bg-icon-well)] text-[var(--text-primary)] flex items-center justify-center shrink-0">
                      {selfRole === 'mobile' ? (
                        <Laptop className="w-[15.5px] h-[15.5px]" strokeWidth={1.9} />
                      ) : (
                        <Smartphone className="w-[15.5px] h-[15.5px]" strokeWidth={1.9} />
                      )}
                    </span>
                  )}
                  <p className="font-display text-[15.5px] font-semibold truncate">{peerTitle}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Messages options"
                className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
              >
                <MoreVertical className="w-5 h-5" strokeWidth={2.4} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Bottom-Anchored Borderless Message Feed with Top Progressive Loader */}
      <div
        ref={scrollRef}
        onScroll={handleFeedScroll}
        onClick={() => {
          if (desktopPopover) setDesktopPopover(null);
        }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3.5 sm:px-6 py-3 space-y-[3px] no-scrollbar"
      >
        {loadingOlder && (
          <div className="flex items-center justify-center py-2.5">
            <NeutralTopSpinner />
          </div>
        )}

        {groupedTimeline.length === 0 && transfers.length === 0 ? (
          <div className="h-full" aria-hidden="true" />
        ) : (
          <>
            {groupedTimeline.map((entry) => {
              if (entry.type === 'day') {
                return (
                  <div key={entry.key} className="flex justify-center py-2.5 select-none">
                    <span className="px-3 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                      {entry.label}
                    </span>
                  </div>
                );
              }

              const m = entry.msg;
              const isMine = m.senderRole === selfRole;
              const isSelected = selectedMsgIds.includes(m.id);
              const isSearchHit =
                (searchOpen &&
                  searchMatches.length > 0 &&
                  searchMatches[Math.min(activeMatchIdx, searchMatches.length - 1)] === m.id) ||
                jumpHighlightId === m.id;

              const attachmentSrc = getAttachmentSource(m.attachment);
              const hasVisualMedia = Boolean(
                attachmentSrc && m.attachment && (m.attachment.isImage || m.attachment.isVideo)
              );
              const isPureVisualMedia = hasVisualMedia && !m.text && !m.replyTo;
              const isDocument = Boolean(
                m.attachment &&
                  !m.attachment.isImage &&
                  !m.attachment.isVideo &&
                  !m.attachment.isAudio
              );
              const knownDims = resolvedMediaDims[m.id];
              const effW =
                m.attachment?.width && m.attachment.width > 0
                  ? m.attachment.width
                  : knownDims?.width;
              const effH =
                m.attachment?.height && m.attachment.height > 0
                  ? m.attachment.height
                  : knownDims?.height;
              const lockedMediaBox =
                hasVisualMedia && m.attachment
                  ? computeMediaPreviewBox(
                      effW,
                      effH,
                      m.attachment.isVideo ? 'video' : 'image'
                    )
                  : null;

              const showTail = activeBubbleShape.showTail && entry.isFirstInGroup;
              const baseShapeRadius = isMine
                ? activeBubbleShape.mineRadius
                : activeBubbleShape.otherRadius;
              // Sharp 0px top-outer corner ONLY on tailed first-in-group bubbles; clean uniform corners on stacked bubbles
              const shapeRadius = showTail
                ? `${baseShapeRadius} ${isMine ? 'rounded-tr-none' : 'rounded-tl-none'}`
                : baseShapeRadius;

              const bubbleColors = isMine
                ? `${activeChatTheme.mineBg} ${activeChatTheme.mineText}`
                : `${activeChatTheme.otherBg} ${activeChatTheme.otherText}`;

              const timeFormatted = formatTime24(m.createdAt);
              const isSwipingThis = swipeActiveId === m.id && swipeOffsetX > 0;
              const swipeProgress = isSwipingThis ? Math.min(1, swipeOffsetX / SWIPE_TRIGGER_PX) : 0;

              return (
                <div
                  key={m.id}
                  ref={(node) => {
                    if (node) messageNodeMapRef.current.set(m.id, node);
                    else messageNodeMapRef.current.delete(m.id);
                  }}
                  onClick={(e) => {
                    if (selectMode) {
                      toggleSelectMessage(m.id);
                      return;
                    }
                    handleBubbleTapMobile(m, e);
                  }}
                  onDoubleClick={(e) => {
                    if (selectMode || selfRole === 'mobile') return;
                    const target = e.target as HTMLElement | null;
                    if (target && target.closest('button, a, audio, video')) return;
                    handleToggleStar(m);
                  }}
                  onContextMenu={(e) => openDesktopContextMenu(e, m)}
                  onTouchStart={(e) => handleRowTouchStart(e, m)}
                  onTouchMove={handleRowTouchMove}
                  onTouchEnd={handleRowTouchEnd}
                  onTouchCancel={handleRowTouchEnd}
                  className={`group relative flex items-center gap-2 rounded-lg px-0.5 transition-colors no-mobile-select ${
                    entry.isFirstInGroup ? 'mt-2' : ''
                  } ${isMine ? 'justify-end' : 'justify-start'} ${
                    isSelected || isSearchHit ? 'bg-[color-mix(in_srgb,var(--accent-core)_16%,transparent)]' : ''
                  }`}
                >
                  {/* WhatsApp-style emerging Reply indicator when dragging left-to-right */}
                  {isSwipingThis && (
                    <div
                      aria-hidden="true"
                      style={{
                        opacity: Math.min(1, swipeProgress * 1.15),
                        transform: `scale(${0.65 + swipeProgress * 0.35})`,
                      }}
                      className={`pointer-events-none absolute left-1.5 z-0 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                        swipeProgress >= 1
                          ? 'bg-[var(--accent-core)] text-white'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Reply className="w-4 h-4" />
                    </div>
                  )}

                  {selectMode && !isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}

                  {/* Sliding Bubble Wrapper — zero idle transition so bubbles NEVER shift left→right on entry */}
                  <div
                    style={{
                      transform: isSwipingThis ? `translate3d(${swipeOffsetX}px, 0, 0)` : undefined,
                      transition: isSwipingThis ? 'none' : undefined,
                    }}
                    className={`relative z-10 flex ${
                      isMine ? 'justify-end' : 'justify-start'
                    } max-w-[85%] sm:max-w-[66%]`}
                  >
                    {/* WhatsApp-Exact Media Bubble */}
                    {isPureVisualMedia && m.attachment && lockedMediaBox ? (
                      <div
                        style={{ width: `${lockedMediaBox.width + 6}px` }}
                        className={`relative p-[3px] max-w-[272px] sm:max-w-[310px] ${shapeRadius} ${bubbleColors}`}
                      >
                        {showTail && (
                          <BubbleTailSvg
                            isMine={isMine}
                            fill={isMine ? activeChatTheme.mineTailHex : activeChatTheme.otherTailHex}
                          />
                        )}

                        <div className={`relative overflow-hidden ${activeBubbleShape.mediaRadius}`}>
                          {m.attachment.isImage ? (
                            brokenMediaIds[m.id] ? (
                              <div
                                style={{ width: '100%', height: `${lockedMediaBox.height}px` }}
                                className="flex items-center justify-center bg-black/20"
                              >
                                <ImageOff className="w-8 h-8 text-[var(--text-primary)]/20" strokeWidth={1.5} />
                              </div>
                            ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                if (selectMode) return;
                                e.stopPropagation();
                                setLightboxMedia({
                                  id: m.id,
                                  url: attachmentSrc,
                                  name: m.attachment!.name,
                                  isVideo: false,
                                });
                              }}
                              className="block w-full focus-visible:outline-none"
                            >
                                <img
                                  src={attachmentSrc}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onLoad={(e) => {
                                    const img = e.currentTarget;
                                    recordMediaDimensions(m.id, img.naturalWidth, img.naturalHeight);
                                    handleInlineMediaLoaded();
                                  }}
                                  onError={() => {
                                    setBrokenMediaIds((prev) =>
                                      prev[m.id] ? prev : { ...prev, [m.id]: true }
                                    );
                                  }}
                                  style={{
                                    width: '100%',
                                    height: `${lockedMediaBox.height}px`,
                                  }}
                                  className="block w-full object-cover"
                                />
                              </button>
                            )
                            ) : brokenMediaIds[m.id] ? (
                              <div
                                style={{ width: '100%', height: `${lockedMediaBox.height}px` }}
                                className="flex items-center justify-center bg-black/25"
                              >
                                <VideoOff className="w-8 h-8 text-[var(--text-primary)]/20" strokeWidth={1.5} />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (selectMode) return;
                                  e.stopPropagation();
                                  setLightboxMedia({
                                    id: m.id,
                                    url: attachmentSrc,
                                    name: m.attachment!.name,
                                    isVideo: true,
                                  });
                                }}
                                className="relative block w-full bg-black focus-visible:outline-none"
                              >
                                <VideoBubbleThumb
                                  src={attachmentSrc}
                                  onLoadedMetadata={handleInlineMediaLoaded}
                                  onDimensions={(w, h) => recordMediaDimensions(m.id, w, h)}
                                  style={{
                                    width: '100%',
                                    height: `${lockedMediaBox.height}px`,
                                  }}
                                  className="block w-full object-cover"
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                                  <span className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center">
                                    <Play className="w-5 h-5 fill-white ml-0.5" />
                                  </span>
                                </span>
                              </button>
                          )}

                          {/* Bottom-right gradient scrim + star + 24h timestamp & equal double ticks */}
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-9 bg-gradient-to-t from-black/65 via-black/20 to-transparent flex items-end justify-end px-2 pb-1.5 gap-1">
                            {m.starred && (
                              <Star
                                className="w-2.5 h-2.5 fill-white text-white opacity-70 mb-[1px]"
                                aria-label="Starred"
                              />
                            )}
                            <span className="text-[11px] font-sans tabular-nums text-white/95 leading-none drop-shadow-sm">
                              {timeFormatted}
                            </span>
                            {isMine && <DoubleCheckIcon className="w-[15px] h-[11px] text-[#53BDEB]" />}
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* WhatsApp-Exact Text / Captioned Media / Document Bubble (vertical padding tightened by 1-2px) */
                      <div
                        style={
                          hasVisualMedia && lockedMediaBox
                            ? { width: `${lockedMediaBox.width + 6}px` }
                            : undefined
                        }
                        className={`relative min-w-[82px] ${shapeRadius} ${bubbleColors} ${
                          hasVisualMedia ? 'p-[3px]' : isDocument ? 'p-[5px]' : 'px-[10px] pt-[5px] pb-[5px]'
                        }`}
                      >
                        {showTail && (
                          <BubbleTailSvg
                            isMine={isMine}
                            fill={isMine ? activeChatTheme.mineTailHex : activeChatTheme.otherTailHex}
                          />
                        )}

                        {/* Quoted Reply Strip */}
                        {m.replyTo && (
                          <div
                            className={`${
                              hasVisualMedia ? 'm-1 mb-1.5' : 'mb-1.5'
                            } px-2.5 py-1.5 rounded-[7px] bg-black/22 border-l-[3px] ${activeChatTheme.replyBorder} text-left`}
                          >
                            <p className={`text-[11.5px] font-semibold truncate ${activeChatTheme.replyName}`}>
                              {m.replyTo.senderName}
                            </p>
                            <p className="text-[12px] opacity-80 truncate">{m.replyTo.text}</p>
                          </div>
                        )}

                        {/* Captioned Image */}
                        {m.attachment && m.attachment.isImage && attachmentSrc && (
                          brokenMediaIds[m.id] ? (
                            <div
                              style={
                                lockedMediaBox
                                  ? { width: '100%', height: `${lockedMediaBox.height}px` }
                                  : { width: '100%', height: '160px' }
                              }
                              className={`flex items-center justify-center bg-black/20 ${activeBubbleShape.mediaRadius}`}
                            >
                              <ImageOff className="w-8 h-8 text-[var(--text-primary)]/20" strokeWidth={1.5} />
                            </div>
                          ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              if (selectMode) return;
                              e.stopPropagation();
                              setLightboxMedia({
                                id: m.id,
                                url: attachmentSrc,
                                name: m.attachment!.name,
                                isVideo: false,
                              });
                            }}
                            className={`block w-full overflow-hidden ${activeBubbleShape.mediaRadius} focus-visible:outline-none`}
                          >
                            <img
                              src={attachmentSrc}
                              alt=""
                              referrerPolicy="no-referrer"
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                recordMediaDimensions(m.id, img.naturalWidth, img.naturalHeight);
                                handleInlineMediaLoaded();
                              }}
                              onError={() => {
                                setBrokenMediaIds((prev) =>
                                  prev[m.id] ? prev : { ...prev, [m.id]: true }
                                );
                              }}
                              style={
                                lockedMediaBox
                                  ? { width: '100%', height: `${lockedMediaBox.height}px` }
                                  : undefined
                              }
                              className="block w-full object-cover"
                            />
                          </button>
                          )
                        )}

                        {/* Captioned Video */}
                        {m.attachment && m.attachment.isVideo && attachmentSrc && (
                          <button
                            type="button"
                            onClick={(e) => {
                              if (selectMode) return;
                              e.stopPropagation();
                              setLightboxMedia({
                                id: m.id,
                                url: attachmentSrc,
                                name: m.attachment!.name,
                                isVideo: true,
                              });
                            }}
                            className={`relative block w-full bg-black overflow-hidden ${activeBubbleShape.mediaRadius} focus-visible:outline-none`}
                          >
                            <VideoBubbleThumb
                              src={attachmentSrc}
                              onLoadedMetadata={handleInlineMediaLoaded}
                              onDimensions={(w, h) => recordMediaDimensions(m.id, w, h)}
                              style={
                                lockedMediaBox
                                  ? { width: '100%', height: `${lockedMediaBox.height}px` }
                                  : undefined
                              }
                              className="block w-full object-cover"
                            />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                              <span className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center">
                                <Play className="w-4 h-4 fill-white ml-0.5" />
                              </span>
                            </span>
                          </button>
                        )}

                        {/* Audio */}
                        {m.attachment && m.attachment.isAudio && attachmentSrc && (
                          <div className="mb-1 w-[225px] max-w-full">
                            <audio src={toPlayableMediaUrl(attachmentSrc, m.attachment.mimeType)} controls className="w-full h-9" />
                          </div>
                        )}

                        {/* WhatsApp-Exact Document / PDF Card */}
                        {isDocument && m.attachment && (() => {
                          const badge = getFileExtensionBadge(m.attachment.name);
                          return (
                            <div className="space-y-1">
                              <div className="flex items-center gap-3 px-3 py-2.5 rounded-[8px] bg-black/20 min-w-[210px] max-w-[290px]">
                                <span
                                  className="w-9 h-10 rounded-[6px] flex items-center justify-center text-[10px] font-bold text-white shrink-0 shadow-sm"
                                  style={{ backgroundColor: badge.color }}
                                >
                                  {badge.ext}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13.5px] font-medium leading-snug break-all line-clamp-2">
                                    {renderHighlightedText(m.attachment.name, searchQuery)}
                                  </p>
                                  <p className="text-[11px] opacity-65 mt-0.5 tabular-nums">
                                    {badge.ext} · {formatBytes(m.attachment.sizeBytes)}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-1 px-1 pb-0.5">
                                {m.starred && (
                                  <Star
                                    className="w-2.5 h-2.5 fill-current opacity-50"
                                    aria-label="Starred"
                                  />
                                )}
                                <span className="text-[11px] font-sans tabular-nums opacity-65 leading-none">
                                  {timeFormatted}
                                </span>
                                {isMine && <DoubleCheckIcon className="w-[15px] h-[11px] text-[#53BDEB]" />}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Inline Text + WhatsApp Right-Floated Timestamp + Subtle Star (Zero direct copy icon!) */}
                        {!isDocument && (
                          <div className={hasVisualMedia ? 'px-2 pt-1.5 pb-1 relative' : 'relative'}>
                            {m.text ? (
                              <p className="text-[14.2px] leading-[1.36] whitespace-pre-wrap break-words">
                                {renderHighlightedText(m.text, searchQuery)}
                                <span
                                  aria-hidden="true"
                                  className={`inline-block align-bottom h-0 ${
                                    isMine
                                      ? m.starred
                                        ? 'w-[74px]'
                                        : 'w-[60px]'
                                      : m.starred
                                        ? 'w-[56px]'
                                        : 'w-[42px]'
                                  }`}
                                />
                              </p>
                            ) : (
                              <span className="inline-block w-[62px] h-3" />
                            )}

                            <span
                              className={`pointer-events-none absolute ${
                                hasVisualMedia ? 'bottom-[3px] right-[6px]' : 'bottom-[-1px] right-0'
                              } inline-flex items-center gap-1 text-[11px] font-sans tabular-nums opacity-70 leading-none select-none`}
                            >
                              {m.starred && (
                                <Star
                                  className="w-2.5 h-2.5 fill-current opacity-65"
                                  aria-label="Starred"
                                />
                              )}
                              <span>{timeFormatted}</span>
                              {isMine && <DoubleCheckIcon className="w-[15px] h-[11px] text-[#53BDEB]" />}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {selectMode && isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}
                </div>
              );
            })}

            {transfers.map((tr) => (
              <TransferSkeletonCard
                key={tr.transferId}
                transfer={tr}
                isMine={tr.senderRole === selfRole}
                bubbleBg={tr.senderRole === selfRole ? activeChatTheme.mineBg : activeChatTheme.otherBg}
              />
            ))}
          </>
        )}
      </div>

      {/* Drag-and-drop overlay */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white">
          <Paperclip className="w-7 h-7 text-[var(--accent-core)]" />
          <p className="text-sm font-medium">Drop files to send</p>
        </div>
      )}

      {/* Quoted Reply Banner — matched to composer input theme */}
      {replyTo && (
        <div className="relative z-20 px-2.5 sm:px-4 pt-1.5 shrink-0">
          <div className={`rounded-2xl px-3.5 py-2 flex items-center justify-between gap-3 ${activeChatTheme.composerClass}`}>
            <div className={`min-w-0 border-l-[3px] ${activeChatTheme.replyBorder} pl-2.5`}>
              <p className={`text-[11.5px] font-semibold truncate ${activeChatTheme.replyName}`}>
                {replyTo.senderName}
              </p>
              <p className="text-xs text-[var(--text-muted)] truncate">{replyTo.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="w-7 h-7 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Hidden Native File Inputs (snapshot FileList into Array BEFORE clearing value so Android WebView never clears live files) */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (picked.length > 0) void handleFilesSelected(picked, hdQuality);
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (picked.length > 0) void handleFilesSelected(picked, hdQuality);
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (picked.length > 0) void handleFilesSelected(picked, true);
        }}
      />

      {/* Quick Camera & Recent Media Strip */}
      {recentMediaOpen && (
        <div className="relative z-20 px-2.5 sm:px-4 pt-1.5 shrink-0">
          <div className="rounded-2xl surface-card border border-[var(--border-hairline)] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Quick Camera &amp; Recent Media
                </span>
                <button
                  type="button"
                  onClick={() => setHdQuality((v) => !v)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                    hdQuality
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-core)] border-[var(--accent-border)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
                  }`}
                >
                  {hdQuality ? 'HD' : 'Fast'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setRecentMediaOpen(false)}
                aria-label="Close recent media strip"
                className="w-6 h-6 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {/* Instant Camera Tile */}
              <button
                type="button"
                onClick={() => {
                  setRecentMediaOpen(false);
                  setCameraOpen(true);
                }}
                className="w-[68px] h-[68px] rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-core)] flex flex-col items-center justify-center gap-1 shrink-0 hover:brightness-110 transition-all cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                <span className="text-[10px] font-semibold">Camera</span>
              </button>

              {/* Full Gallery Picker Tile */}
              <button
                type="button"
                onClick={() => {
                  setRecentMediaOpen(false);
                  mediaInputRef.current?.click();
                }}
                className="w-[68px] h-[68px] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] flex flex-col items-center justify-center gap-1 shrink-0 hover:brightness-110 transition-all cursor-pointer"
              >
                <FolderOpen className="w-5 h-5" />
                <span className="text-[10px] font-medium">Gallery</span>
              </button>

              {loadingRecentMedia ? (
                <div className="w-[68px] h-[68px] rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
                  <ArcSpinner size={18} className="text-[var(--accent-core)]" />
                </div>
              ) : nativeRecentPhotos.length > 0 ? (
                nativeRecentPhotos.map((item) => {
                  const busy = sendingRecentId === `native-${item.id}`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSendNativeRecentPhoto(item)}
                      title={`Send ${item.name}`}
                      className="relative w-[68px] h-[68px] rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0 hover:border-[var(--accent-core)] transition-all active:scale-95 cursor-pointer"
                    >
                      <img
                        src={item.thumbDataUrl}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      {busy && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <ArcSpinner size={18} className="text-white" />
                        </div>
                      )}
                    </button>
                  );
                })
              ) : (
                fallbackRecentPhotos.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setRecentMediaOpen(false);
                      void session.sendGalleryPhotoToChat(item.photoObj);
                    }}
                    title={`Send ${item.name}`}
                    className="relative w-[68px] h-[68px] rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0 hover:border-[var(--accent-core)] transition-all active:scale-95 cursor-pointer"
                  >
                    <img
                      src={item.url}
                      alt={item.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Exact Auto-Growing Pill Composer Bar + Circular Send Button */}
      <form
        onSubmit={handleSendText}
        autoComplete="off"
        className={`relative z-20 px-2.5 sm:px-3.5 py-2 flex items-end gap-2 shrink-0 ${
          selfRole === 'pc' ? 'pb-3.5' : 'pb-[calc(0.5rem+env(safe-area-inset-bottom))]'
        }`}
      >
        <div
          data-snow-frost="input"
          style={{
            backgroundColor:
              appTheme === 'light'
                ? 'rgba(255, 255, 255, 0.92)'
                : 'color-mix(in srgb, var(--bg-elevated) 94%, var(--accent-core) 3.5%)',
          }}
          className={`relative overflow-hidden flex-1 min-w-0 flex items-end gap-1 rounded-[24px] pl-4 pr-2 py-1.5 min-h-[46px] ring-1 ${
            appTheme === 'light' ? 'ring-black/[0.06]' : 'ring-white/[0.05]'
          } shadow-[0_2px_10px_rgba(0,0,0,0.16)] transition-colors ${activeChatTheme.composerClass}`}
        >
          <textarea
            ref={composerInputRef}
            dir="auto"
            name="ad_chat_body"
            rows={1}
            autoComplete="off"
            autoCorrect="on"
            spellCheck={true}
            inputMode="text"
            enterKeyHint={isMobileRole ? 'enter' : 'send'}
            data-form-type="other"
            data-lpignore="true"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const ta = e.currentTarget;
              ta.style.height = 'auto';
              ta.style.height = `${Math.min(168, Math.max(24, ta.scrollHeight))}px`;
            }}
            onKeyDown={(e) => {
              if (!isMobileRole && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendText();
              }
            }}
            onScroll={() => {
              setComposerScrolling(true);
              if (composerScrollTimerRef.current) {
                window.clearTimeout(composerScrollTimerRef.current);
              }
              composerScrollTimerRef.current = window.setTimeout(() => {
                setComposerScrolling(false);
              }, 1000);
            }}
            placeholder="Message"
            style={{ maxHeight: '168px' }}
            className={`flex-1 min-w-0 py-1.5 bg-transparent text-[15px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none overflow-y-auto ${
              composerScrolling ? 'desktop-scroll-pane' : 'no-scrollbar'
            }`}
          />

          <button
            type="button"
            onClick={() => {
              composerInputRef.current?.blur();
              (document.activeElement as HTMLElement | null)?.blur?.();
              setRecentMediaOpen(false);
              setAttachSheetOpen(true);
            }}
            aria-label="Attach files or media"
            className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0 transition-transform active:scale-90"
          >
            <Paperclip className="w-[19px] h-[19px] -rotate-45" strokeWidth={1.9} />
          </button>

          {!draft.trim() && (
            <button
              type="button"
              onClick={() => {
                composerInputRef.current?.blur();
                (document.activeElement as HTMLElement | null)?.blur?.();
                setRecentMediaOpen(false);
                setCameraOpen(true);
              }}
              aria-label="Camera"
              className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0 transition-transform active:scale-90"
            >
              <Camera className="w-[19px] h-[19px]" strokeWidth={1.9} />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={!draft.trim()}
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.preventDefault()}
          aria-label="Send message"
          className="btn-primary-rust w-[46px] h-[46px] rounded-full text-white flex items-center justify-center shrink-0 disabled:opacity-40 disabled:pointer-events-none active:scale-95 transition-transform"
        >
          <SharpSendIcon className="w-[19px] h-[19px] ml-0.5" />
        </button>
      </form>

      {/* Compact WhatsApp-Desktop Floating Right-Click Popover (PC ONLY — portaled cleanly!) */}
      {desktopPopover && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[95]"
          onClick={() => setDesktopPopover(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setDesktopPopover(null);
          }}
        >
          <div
            role="menu"
            data-snow-modal="popover"
            data-snow-frost="card"
            aria-label="Message actions"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: `${desktopPopover.x}px`,
              top: `${desktopPopover.y}px`,
            }}
            className="fixed w-[192px] rounded-[13px] desktop-popover p-1.5 animate-popover-pop select-none overflow-hidden"
          >
            <button
              type="button"
              onClick={() => startReplyTo(desktopPopover.msg)}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
            >
              <Reply className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>Reply</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleToggleStar(desktopPopover.msg);
                setDesktopPopover(null);
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
            >
              <Star
                className={`w-4 h-4 ${
                  desktopPopover.msg.starred
                    ? 'fill-[var(--accent-core)] text-[var(--accent-core)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              />
              <span>{desktopPopover.msg.starred ? 'Unstar' : 'Star'}</span>
            </button>

            {desktopPopover.msg.text && (
              <button
                type="button"
                onClick={() => {
                  void handleCopyText(desktopPopover.msg.text);
                  setDesktopPopover(null);
                }}
                className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
              >
                <ThemedIcon kind="copy" size={16} sub fallback={<Copy className="w-4 h-4 text-[var(--text-secondary)]" />} />
                <span>Copy</span>
              </button>
            )}

            {getAttachmentSource(desktopPopover.msg.attachment) && (
              <button
                type="button"
                onClick={() => {
                  const att = desktopPopover.msg.attachment!;
                  saveDownloadedDataUrl(
                    getAttachmentSource(att),
                    att.name,
                    att.mimeType || 'application/octet-stream',
                    selfRole === 'pc'
                  );
                  setDesktopPopover(null);
                  session.pushToast('Saved to AD-Rusty', att.name, 'accent');
                }}
                className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
              >
                <ThemedIcon kind="download" size={16} sub fallback={<Download className="w-4 h-4 text-[var(--text-secondary)]" />} />
                <span>Download</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedMsgIds([desktopPopover.msg.id]);
                setDesktopPopover(null);
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
            >
              <CheckSquare className="w-4 h-4 text-[var(--text-secondary)]" />
              <span>Select</span>
            </button>

            <div className="my-1 border-t border-[var(--border-hairline)]" />

            <button
              type="button"
              onClick={() => {
                setDeleteTargetIds([desktopPopover.msg.id]);
                setDesktopPopover(null);
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[#8A3442]/24 text-[#E8A5AE] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors"
            >
              <ThemedIcon kind="trash" size={16} sub fallback={<Trash2 className="w-4 h-4" />} />
              <span>Delete</span>
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Clean Headerless Media Attachment Sheet */}
      <ActionSheet
        open={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        title="Attach"
      >
        <div className="space-y-3">
          <div className="space-y-2.5">
            <button
              type="button"
              data-snow-frost="card"
              onClick={() => mediaInputRef.current?.click()}
              className="group relative w-full h-[76px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-r from-[#0284C7]/25 via-[#10263C]/78 to-[#0E1118]/95 px-4 flex items-center gap-3.5 text-left"
            >
              <img
                src="/src/assets/images/art_gallery_frames_1797972794625.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-y-0 right-0 w-[55%] h-full object-cover art-fade-right opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0D1018]/92 via-[#0D1018]/55 to-transparent" />
              <span className="relative z-10 w-10 h-10 rounded-[12px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center shrink-0">
                <ImageIcon className="w-5 h-5" />
              </span>
              <div className="relative z-10 min-w-0">
                <p className="font-display text-[14.5px] font-semibold text-white">Photos &amp; Videos</p>
                <p className="text-[11.5px] text-white/65">Select from gallery</p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="card"
              onClick={() => void handleOpenAllFilesDirect()}
              className="group relative w-full h-[76px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-r from-[#0D9488]/25 via-[#103237]/78 to-[#0E1218]/95 px-4 flex items-center gap-3.5 text-left"
            >
              <img
                src="/src/assets/images/art_clipboard_sync_1797972793591.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-y-0 right-0 w-[55%] h-full object-cover art-fade-right opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A10]/92 via-[#0A0A10]/55 to-transparent" />
              <span className="relative z-10 w-10 h-10 rounded-[12px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center shrink-0">
                <FolderOpen className="w-5 h-5" />
              </span>
              <div className="relative z-10 min-w-0">
                <p className="font-display text-[14.5px] font-semibold text-white">Documents</p>
                <p className="text-[11.5px] text-white/65">PDF, archives, audio &amp; files</p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="card"
              onClick={() => {
                setAttachSheetOpen(false);
                setCameraOpen(true);
              }}
              className="group relative w-full h-[76px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-r from-[#6D28D9]/25 via-[#22173B]/78 to-[#101018]/95 px-4 flex items-center gap-3.5 text-left"
            >
              <img
                src="/src/assets/images/art_video_pip_1797975146479.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-y-0 right-0 w-[55%] h-full object-cover art-fade-right opacity-55"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A10]/92 via-[#0A0A10]/55 to-transparent" />
              <span className="relative z-10 w-10 h-10 rounded-[12px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </span>
              <div className="relative z-10 min-w-0">
                <p className="font-display text-[14.5px] font-semibold text-white">Camera</p>
                <p className="text-[11.5px] text-white/65">Take photo or record video</p>
              </div>
            </button>
          </div>

          <SheetOptionRow
            icon={<Sparkles className="w-[18px] h-[18px]" />}
            label="Original HD Quality"
            active={hdQuality}
            trailing={<OrangeCheckCircle checked={hdQuality} size="sm" />}
            onClick={() => setHdQuality((v) => !v)}
          />
        </div>
      </ActionSheet>

      {/* Mobile Long-Press Message Action Sheet */}
      <ActionSheet
        open={Boolean(contextMsg)}
        onClose={() => setContextMsg(null)}
        title="Message Actions"
      >
        {contextMsg && (
          <div className="space-y-2">
            <SheetOptionRow
              icon={<Reply className="w-[18px] h-[18px]" />}
              label="Reply"
              onClick={() => startReplyTo(contextMsg)}
            />

            <SheetOptionRow
              icon={
                <Star
                  className={`w-[18px] h-[18px] ${
                    contextMsg.starred ? 'fill-[var(--accent-core)] text-[var(--accent-core)]' : ''
                  }`}
                />
              }
              label={contextMsg.starred ? 'Remove from Starred' : 'Star Message'}
              onClick={() => {
                handleToggleStar(contextMsg);
                setContextMsg(null);
              }}
            />

            {getAttachmentSource(contextMsg.attachment) && (
              <SheetOptionRow
                icon={<ThemedIcon kind="download" size={18} sub fallback={<Download className="w-[18px] h-[18px]" />} />}
                label="Download"
                onClick={() => {
                  const att = contextMsg.attachment!;
                  saveDownloadedDataUrl(
                    getAttachmentSource(att),
                    att.name,
                    att.mimeType || 'application/octet-stream',
                    selfRole === 'pc'
                  );
                  setContextMsg(null);
                  session.pushToast('Saved to AD-Rusty', att.name, 'accent');
                }}
              />
            )}

            {contextMsg.text && (
              <SheetOptionRow
                icon={<ThemedIcon kind="copy" size={18} sub fallback={<Copy className="w-[18px] h-[18px]" />} />}
                label="Copy Text"
                onClick={() => {
                  void handleCopyText(contextMsg.text);
                  setContextMsg(null);
                }}
              />
            )}

            <SheetOptionRow
              icon={<CheckSquare className="w-[18px] h-[18px]" />}
              label="Select Multiple"
              onClick={() => {
                setSelectedMsgIds([contextMsg.id]);
                setContextMsg(null);
              }}
            />

            <SheetOptionRow
              icon={<Trash2 className="w-[18px] h-[18px]" />}
              label="Delete"
              danger
              onClick={() => {
                setDeleteTargetIds([contextMsg.id]);
                setContextMsg(null);
              }}
            />
          </div>
        )}
      </ActionSheet>

      {/* Starred / Favorite Messages Sheet — Tap to jump, swipe left/right to unstar */}
      <ActionSheet
        open={favoritesOpen}
        onClose={() => setFavoritesOpen(false)}
        title="Starred Messages"
        subtitle={
          starredMessages.length > 0
            ? `${starredMessages.length} saved · Tap to jump · Swipe to remove`
            : 'Double-tap or double-click any message to save it here'
        }
        showHeader
      >
        {starredMessages.length === 0 ? (
          <div className="py-10 flex flex-col items-center text-center gap-2">
            <span className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center">
              <Star className="w-5 h-5" />
            </span>
            <p className="text-sm font-medium text-[var(--text-primary)]">No starred messages yet</p>
            <p className="text-xs text-[var(--text-muted)] max-w-[240px]">
              Double-tap on mobile or double-click on PC to star important messages.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {starredMessages.map((m) => (
              <SwipeableStarredRow
                key={m.id}
                message={m}
                timeLabel={formatTime24(m.createdAt)}
                onJump={() => jumpToStarredMessage(m.id)}
                onRemove={() => handleToggleStar(m)}
              />
            ))}
          </div>
        )}
      </ActionSheet>

      {/* Clean Headerless Delete Confirmation Sheet */}
      <ActionSheet
        open={Boolean(deleteTargetIds && deleteTargetIds.length > 0)}
        onClose={() => setDeleteTargetIds(null)}
        title="Delete"
      >
        <div className="space-y-2.5">
          <SheetOptionRow
            icon={<Trash2 className="w-[18px] h-[18px]" />}
            label="Delete for Both Devices"
            danger
            onClick={() => {
              if (deleteTargetIds) session.deleteMessagesForEveryone(deleteTargetIds);
              setDeleteTargetIds(null);
              setSelectedMsgIds([]);
            }}
          />

          <SheetOptionRow
            icon={<X className="w-[18px] h-[18px]" />}
            label="Delete for Me Only"
            onClick={() => {
              if (deleteTargetIds) session.deleteMessagesForMe(deleteTargetIds);
              setDeleteTargetIds(null);
              setSelectedMsgIds([]);
            }}
          />
        </div>
      </ActionSheet>

      {/* Clean Headerless 3-Dot Messages Sheet: Themes, Bubble Shape, Search, Starred, HD & Clear */}
      <ActionSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Messages Options"
      >
        <div className="space-y-3">
          {/* Illustrated Chat Theme Cards */}
          <div className="grid grid-cols-5 gap-2">
            {CHAT_THEMES.map((t) => {
              const active = chatTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-snow-frost="card"
                  onClick={() => setChatTheme(t.id)}
                  className={`relative h-[68px] rounded-[14px] overflow-hidden flex flex-col justify-end p-1.5 text-left transition-all active:scale-95 ${
                    active ? 'opacity-100 shadow-md' : 'opacity-78 hover:opacity-100'
                  }`}
                >
                  <img
                    src={t.artwork}
                    alt={t.label}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background: `linear-gradient(180deg, ${t.swatch}55 0%, ${t.swatch}D8 100%)`,
                    }}
                  />
                  {active && (
                    <span className="absolute top-1.5 right-1.5 z-10">
                      <OrangeCheckCircle checked size="sm" />
                    </span>
                  )}
                  <span className="relative z-10 text-[10.5px] font-semibold text-white truncate">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Bubble Shape Selector */}
          <div className="grid grid-cols-4 gap-2">
            {BUBBLE_SHAPES.map((shape) => {
              const active = bubbleShape === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  data-snow-frost="row"
                  onClick={() => setBubbleShape(shape.id)}
                  className={`relative overflow-hidden h-[50px] rounded-[13px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                    active
                      ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className={`w-7 h-3.5 ${shape.mineRadius} ${
                      shape.showTail ? 'rounded-tr-none' : ''
                    } ${active ? 'bg-[var(--accent-core)]' : 'bg-zinc-500/45'}`}
                  />
                  <span className="text-[10.5px] font-medium leading-none">{shape.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <SheetOptionRow
              icon={<ThemedIcon kind="search" size={18} sub fallback={<Search className="w-[18px] h-[18px]" />} />}
              label="Search Messages"
              showChevron
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen(true);
                window.setTimeout(() => searchInputRef.current?.focus(), 120);
              }}
            />

            <SheetOptionRow
              icon={<Star className="w-[18px] h-[18px]" />}
              label="Starred Messages"
              description={
                starredMessages.length > 0
                  ? `${starredMessages.length} saved message${starredMessages.length === 1 ? '' : 's'}`
                  : 'Double-tap a message to favorite'
              }
              showChevron
              onClick={() => {
                setMenuOpen(false);
                setFavoritesOpen(true);
              }}
            />

            <SheetOptionRow
              icon={<Sparkles className="w-[18px] h-[18px]" />}
              label="Original HD Quality"
              active={hdQuality}
              trailing={<OrangeCheckCircle checked={hdQuality} size="sm" />}
              onClick={() => setHdQuality((v) => !v)}
            />

            <SheetOptionRow
              icon={<Bell className="w-[18px] h-[18px]" />}
              label="Message Notifications"
              description="Notify when app is unfocused"
              trailing={<LiquidSwitch checked={showMessageNotifications} size="sm" asSpan />}
              onClick={() => setShowMessageNotifications(!showMessageNotifications)}
            />

            {showMessageNotifications && (
              <SheetOptionRow
                icon={<Eye className="w-[18px] h-[18px]" />}
                label="Show Content in Notification"
                description={
                  showMessagePreviewInNotification
                    ? 'Shows text & photo preview'
                    : 'Shows new message count only'
                }
                trailing={
                  <LiquidSwitch checked={showMessagePreviewInNotification} size="sm" asSpan />
                }
                onClick={() =>
                  setShowMessagePreviewInNotification(!showMessagePreviewInNotification)
                }
              />
            )}

            {onOpenQr && (
              <SheetOptionRow
                icon={<QrCode className="w-[18px] h-[18px]" />}
                label="Pair via QR Code"
                showChevron
                onClick={() => {
                  setMenuOpen(false);
                  onOpenQr();
                }}
              />
            )}

            {messages.length > 0 && (
              <SheetOptionRow
                icon={<Trash2 className="w-[18px] h-[18px]" />}
                label="Clear Conversation"
                danger
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmClearOpen(true);
                }}
              />
            )}
          </div>
        </div>
      </ActionSheet>

      {/* Clear Conversation Confirmation Sheet */}
      <ActionSheet
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title="Clear Conversation"
      >
        <div className="space-y-2.5">
          <div className="px-2 pb-1 text-center">
            <p className="font-display text-[15px] font-semibold text-[var(--text-primary)]">
              Clear all messages?
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              This removes the chat history on both connected devices.
            </p>
          </div>
          <SheetOptionRow
            icon={<Trash2 className="w-[18px] h-[18px]" />}
            label="Clear All Messages"
            solidDanger
            onClick={() => {
              session.clearChat();
              setConfirmClearOpen(false);
            }}
          />
          <SheetOptionRow
            icon={<X className="w-[18px] h-[18px]" />}
            label="Cancel"
            onClick={() => setConfirmClearOpen(false)}
          />
        </div>
      </ActionSheet>

      {/* Fullscreen Media Lightbox — true edge-to-edge full-viewport zoom & swipe gallery */}
      {lightboxMedia && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100] bg-black animate-backdrop overflow-hidden select-none"
          onClick={() => setLightboxMedia(null)}
        >
          {/* Edge-to-Edge 100vw × 100dvh Zoom & Tape-Swipe Stage */}
          <div className="absolute inset-0 w-full h-full">
            <ZoomableMediaStage
              src={lightboxMedia.url}
              alt={lightboxMedia.name}
              isVideo={lightboxMedia.isVideo}
              prevSrc={lightboxIndex > 0 ? chatMediaItems[lightboxIndex - 1]?.url : null}
              prevIsVideo={lightboxIndex > 0 ? chatMediaItems[lightboxIndex - 1]?.isVideo : false}
              nextSrc={
                lightboxIndex >= 0 && lightboxIndex < chatMediaItems.length - 1
                  ? chatMediaItems[lightboxIndex + 1]?.url
                  : null
              }
              nextIsVideo={
                lightboxIndex >= 0 && lightboxIndex < chatMediaItems.length - 1
                  ? chatMediaItems[lightboxIndex + 1]?.isVideo
                  : false
              }
              canSwipePrev={lightboxIndex > 0}
              canSwipeNext={lightboxIndex >= 0 && lightboxIndex < chatMediaItems.length - 1}
              onSwipePrev={() => navigateLightbox(-1)}
              onSwipeNext={() => navigateLightbox(1)}
              className="max-w-full max-h-full w-auto h-auto object-contain"
            />
          </div>

          {/* Floating Translucent Top Bar */}
          <div
            className="fixed top-0 inset-x-0 z-30 flex items-center justify-between gap-3 px-4 sm:px-6 pb-4 pt-4 bg-gradient-to-b from-black/80 via-black/45 to-transparent mobile-status-safe-top"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="text-xs font-medium text-zinc-200 truncate">
                {lightboxMedia.name}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleLightboxDownload}
                className="h-9 px-3.5 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {lightboxDownloadState === 'saving' ? (
                  <ArcSpinner size={14} />
                ) : lightboxDownloadState === 'saved' ? (
                  <Check className="w-3.5 h-3.5 text-[var(--accent-soft)]" strokeWidth={2.6} />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{lightboxDownloadState === 'saved' ? 'Saved' : 'Download'}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl bg-transparent hover:bg-white/10 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* WhatsApp-Style In-App Camera with Snow/Ice Filter */}
      <WhatsAppCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureFile={(file, meta) => {
          void session.sendMediaFile(file, {
            hdQuality,
            replyTo: replyTo || undefined,
            width: meta?.width,
            height: meta?.height,
          });
          setReplyTo(null);
        }}
        onFallbackNativeCamera={() => cameraInputRef.current?.click()}
      />
    </div>
  );
};
