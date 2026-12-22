import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckSquare,
  Copy,
  Download,
  File as FileIcon,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Palette,
  Paperclip,
  Play,
  QrCode,
  Reply,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { CHAT_THEMES, useAppPreferences } from '../hooks/useAppPreferences';
import type {
  ChatMessage,
  ChatReplyPreview,
  MediaTransferProgress,
  PeerRole,
} from '../types/rusty';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';
import {
  MessagesChatIcon,
  ModernMenuIcon,
  OrangeCheckCircle,
  SharpSendIcon,
} from '../components/CustomIcons';

interface DropChatViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  onBack?: () => void;
  onOpenQr?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Clean 24-hour timestamp without AM/PM (e.g., 21:04).
 */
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
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return target.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: target.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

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
          stroke="#EA580C"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 140ms ease-out' }}
        />
      </svg>
      <span className="absolute text-[10px] font-mono font-semibold tabular-nums text-white">
        {percent}%
      </span>
    </div>
  );
};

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
      <FileIcon className="w-4 h-4 text-zinc-400" />
    );

  const isVisualMedia = transfer.mediaKind === 'image' || transfer.mediaKind === 'video';

  return (
    <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`rounded-2xl overflow-hidden max-w-[248px] w-full ${bubbleBg} ${
          isMine ? 'rounded-br-sm' : 'rounded-bl-sm'
        }`}
      >
        {isVisualMedia ? (
          <div
            className={`relative w-full ${
              transfer.mediaKind === 'video' ? 'aspect-video' : 'aspect-[4/3]'
            } bg-black/35 media-skeleton-shimmer overflow-hidden flex flex-col items-center justify-center gap-2`}
          >
            <CircularProgressRing percent={transfer.percent} size={50} />
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-200 font-medium">
              {kindIcon}
              <span>{label}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-3 py-2.5 bg-black/25 media-skeleton-shimmer">
            <CircularProgressRing percent={transfer.percent} size={42} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-white truncate">{transfer.name}</p>
              <p className="text-[10px] font-mono tabular-nums text-zinc-300/75 mt-0.5">
                {label} · {formatBytes(transfer.sizeBytes)}
              </p>
            </div>
          </div>
        )}

        <div className="px-2.5 py-2 space-y-1">
          <div className="h-1 w-full rounded-full bg-white/[0.1] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#C2410C] to-[#FF7A33] transition-all duration-150"
              style={{ width: `${transfer.percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-zinc-300/75 gap-2">
            <span className="truncate">{transfer.name}</span>
            <span className="font-mono tabular-nums shrink-0">{transfer.percent}%</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const DropChatView: React.FC<DropChatViewProps> = ({
  session,
  selfRole,
  onBack,
  onOpenQr,
}) => {
  const { chatTheme, setChatTheme, activeChatTheme } = useAppPreferences();

  const [draft, setDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [hdQuality, setHdQuality] = useState(true);

  // Reply, multi-select, long-press context menu, Telegram delete modal
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [contextMsg, setContextMsg] = useState<ChatMessage | null>(null);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{
    url: string;
    name: string;
    isVideo: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const messages = session.state?.messages ?? [];
  const transfers = session.activeTransfers;
  const peers = session.state?.peers ?? [];
  const remotePeer = peers.find((p) => p.role !== selfRole && p.role !== 'bridge');
  const selectMode = selectedMsgIds.length > 0;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, transfers.length]);

  const groupedTimeline = useMemo(() => {
    const items: Array<
      | { type: 'day'; key: string; label: string }
      | { type: 'msg'; key: string; msg: ChatMessage }
    > = [];
    let lastDay = '';
    for (const m of messages) {
      const dayKey = getDayKey(m.createdAt);
      if (dayKey !== lastDay) {
        lastDay = dayKey;
        items.push({ type: 'day', key: `day-${dayKey}`, label: formatDayBadge(m.createdAt) });
      }
      items.push({ type: 'msg', key: m.id, msg: m });
    }
    return items;
  }, [messages]);

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    setDraft('');
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    await session.sendChatMessage(cleaned, { replyTo: activeReply });
  };

  const handleFilesSelected = async (files: FileList | File[] | null, forceHd?: boolean) => {
    if (!files) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    setAttachSheetOpen(false);
    for (const file of list) {
      await session.sendMediaFile(file, {
        hdQuality: forceHd ?? hdQuality,
        replyTo: activeReply,
      });
    }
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
    setSelectedMsgIds([]);
  };

  const handleCopyText = async (text: string, id?: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (id) {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId(null), 1400);
      }
      session.pushToast('Copied', undefined, 'neutral');
    } catch {
      // Ignore clipboard deny
    }
  };

  const handleLongPressStart = (m: ChatMessage) => {
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(14);
      setContextMsg(m);
    }, 420);
  };

  const handleLongPressEnd = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const peerTitle = remotePeer ? remotePeer.name : selfRole === 'mobile' ? 'Desktop PC' : 'Android Phone';
  const peerSubtitle = remotePeer ? 'Connected on local Wi-Fi' : 'Waiting for paired device';

  return (
    <div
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
      className="relative flex flex-col w-full h-full app-canvas overflow-hidden"
    >
      {/* Subtle low-opacity gray editorial wallpaper pattern + active chat tint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{ backgroundColor: activeChatTheme.canvasTint }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 chat-wallpaper-pattern"
      />

      {/* Slim Clean Top Navbar — zero green lock badge or redundant device icon */}
      <header className="relative z-20 h-[54px] px-3 sm:px-5 app-header border-b flex items-center justify-between gap-3 shrink-0 no-mobile-select">
        {selectMode ? (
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
              <span className="text-sm font-semibold font-mono tabular-nums">
                {selectedMsgIds.length} selected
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
                <Copy className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTargetIds([...selectedMsgIds])}
                aria-label="Delete selected"
                className="w-9 h-9 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-[17px] h-[17px]" />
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

              <div className="min-w-0 leading-tight">
                <p className="font-display text-[15px] font-semibold truncate">{peerTitle}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">{peerSubtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Messages options"
              className="w-9 h-9 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors shrink-0"
            >
              <ModernMenuIcon className="w-5 h-5" />
            </button>
          </>
        )}
      </header>

      {/* Full-Width Borderless Message Feed */}
      <div
        ref={scrollRef}
        className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2 no-scrollbar"
      >
        {groupedTimeline.length === 0 && transfers.length === 0 ? (
          <div className="h-full flex items-center justify-center pointer-events-none select-none">
            <MessagesChatIcon className="w-14 h-14 text-zinc-500/25" strokeWidth={1.25} />
          </div>
        ) : (
          <>
            {groupedTimeline.map((entry) => {
              if (entry.type === 'day') {
                return (
                  <div key={entry.key} className="flex justify-center py-2 select-none">
                    <span className="px-3 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--text-muted)] tracking-wide">
                      {entry.label}
                    </span>
                  </div>
                );
              }

              const m = entry.msg;
              const isMine = m.senderRole === selfRole;
              const isSelected = selectedMsgIds.includes(m.id);
              const isPureVisualMedia =
                Boolean(m.attachment?.dataUrl && (m.attachment.isImage || m.attachment.isVideo)) &&
                !m.text &&
                !m.replyTo;

              const bubbleColors = isMine
                ? `${activeChatTheme.mineBg} ${activeChatTheme.mineText} rounded-br-[6px]`
                : `${activeChatTheme.otherBg} ${activeChatTheme.otherText} rounded-bl-[6px]`;

              return (
                <div
                  key={m.id}
                  onClick={() => {
                    if (selectMode) toggleSelectMessage(m.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMsg(m);
                  }}
                  onTouchStart={() => {
                    if (!selectMode) handleLongPressStart(m);
                  }}
                  onTouchEnd={handleLongPressEnd}
                  onTouchMove={handleLongPressEnd}
                  onTouchCancel={handleLongPressEnd}
                  className={`group flex items-center gap-2.5 rounded-xl px-1 py-0.5 transition-colors no-mobile-select ${
                    isMine ? 'justify-end' : 'justify-start'
                  } ${isSelected ? 'bg-[#EA580C]/16' : ''}`}
                >
                  {selectMode && !isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}

                  {/* WhatsApp-style tight borderless media bubble (zero outer padding) */}
                  {isPureVisualMedia && m.attachment ? (
                    <div
                      className={`relative overflow-hidden rounded-[18px] max-w-[260px] sm:max-w-[300px] ${
                        isMine ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'
                      }`}
                    >
                      {m.attachment.isImage ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setLightboxMedia({
                              url: m.attachment!.dataUrl,
                              name: m.attachment!.name,
                              isVideo: false,
                            });
                          }}
                          className="block w-full focus-visible:outline-none"
                        >
                          <img
                            src={m.attachment.dataUrl}
                            alt={m.attachment.name}
                            referrerPolicy="no-referrer"
                            className="block max-w-[260px] sm:max-w-[300px] max-h-[320px] w-auto h-auto object-cover"
                          />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setLightboxMedia({
                              url: m.attachment!.dataUrl,
                              name: m.attachment!.name,
                              isVideo: true,
                            });
                          }}
                          className="relative block bg-black focus-visible:outline-none"
                        >
                          <video
                            src={m.attachment.dataUrl}
                            playsInline
                            muted
                            preload="metadata"
                            className="block max-w-[260px] sm:max-w-[300px] max-h-[300px] w-auto h-auto object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <span className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center">
                              <Play className="w-5 h-5 fill-white ml-0.5" />
                            </span>
                          </span>
                        </button>
                      )}

                      {/* Floating 24-hour timestamp overlay inside bottom-right of tight media */}
                      <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-[10px] font-mono tabular-nums text-white/95 leading-none">
                        {formatTime24(m.createdAt)}
                      </span>
                    </div>
                  ) : (
                    /* Borderless Text / Captioned Media / File Bubble */
                    <div
                      className={`relative max-w-[82%] sm:max-w-[64%] rounded-[18px] overflow-hidden ${bubbleColors} ${
                        m.attachment && (m.attachment.isImage || m.attachment.isVideo) ? 'p-0' : 'px-3.5 py-2.5'
                      }`}
                    >
                      {/* Quoted Reply Strip */}
                      {m.replyTo && (
                        <div
                          className={`${
                            m.attachment && (m.attachment.isImage || m.attachment.isVideo)
                              ? 'm-2 mb-1.5'
                              : 'mb-2'
                          } px-2.5 py-1.5 rounded-lg bg-black/25 border-l-2 ${activeChatTheme.replyBorder} text-left`}
                        >
                          <p className={`text-[10.5px] font-semibold truncate ${activeChatTheme.replyName}`}>
                            {m.replyTo.senderName}
                          </p>
                          <p className="text-[11px] opacity-80 truncate">{m.replyTo.text}</p>
                        </div>
                      )}

                      {/* Captioned / Replied Image Media — flush to bubble edges */}
                      {m.attachment && m.attachment.isImage && m.attachment.dataUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setLightboxMedia({
                              url: m.attachment!.dataUrl,
                              name: m.attachment!.name,
                              isVideo: false,
                            });
                          }}
                          className="block w-full focus-visible:outline-none"
                        >
                          <img
                            src={m.attachment.dataUrl}
                            alt={m.attachment.name}
                            referrerPolicy="no-referrer"
                            className="block w-full max-w-[280px] max-h-[280px] object-cover"
                          />
                        </button>
                      )}

                      {/* Captioned / Replied Video Media */}
                      {m.attachment && m.attachment.isVideo && m.attachment.dataUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setLightboxMedia({
                              url: m.attachment!.dataUrl,
                              name: m.attachment!.name,
                              isVideo: true,
                            });
                          }}
                          className="relative block w-full bg-black focus-visible:outline-none"
                        >
                          <video
                            src={m.attachment.dataUrl}
                            playsInline
                            muted
                            preload="metadata"
                            className="block w-full max-w-[280px] max-h-[260px] object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <span className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center">
                              <Play className="w-4 h-4 fill-white ml-0.5" />
                            </span>
                          </span>
                        </button>
                      )}

                      {m.attachment && m.attachment.isAudio && m.attachment.dataUrl && (
                        <div className="mb-1.5 w-[225px] max-w-full">
                          <audio src={m.attachment.dataUrl} controls className="w-full h-9" />
                        </div>
                      )}

                      {m.attachment &&
                        !m.attachment.isImage &&
                        !m.attachment.isVideo &&
                        !m.attachment.isAudio && (
                          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-black/20 mb-1">
                            <FileIcon className="w-4 h-4 shrink-0 opacity-85" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium truncate">{m.attachment.name}</p>
                              <p className="text-[10px] font-mono tabular-nums opacity-65">
                                {formatBytes(m.attachment.sizeBytes)}
                              </p>
                            </div>
                          </div>
                        )}

                      <div
                        className={
                          m.attachment && (m.attachment.isImage || m.attachment.isVideo)
                            ? 'px-3 py-2'
                            : ''
                        }
                      >
                        {m.text && (
                          <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
                            {m.text}
                          </p>
                        )}

                        <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono tabular-nums opacity-60">
                          {m.text && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyText(m.text, m.id);
                              }}
                              aria-label="Copy message"
                              className="opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity hidden sm:inline-flex"
                            >
                              {copiedId === m.id ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                          <span>{formatTime24(m.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {selectMode && isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}
                </div>
              );
            })}

            {/* Real-Time In-Progress Media Skeleton Cards */}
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
          <Paperclip className="w-7 h-7 text-[#EA580C]" />
          <p className="text-sm font-medium">Drop files to send</p>
        </div>
      )}

      {/* Quoted Reply Banner */}
      {replyTo && (
        <div className="relative z-20 px-3 sm:px-5 py-2 app-header border-t flex items-center justify-between gap-3 shrink-0">
          <div className={`min-w-0 border-l-2 ${activeChatTheme.replyBorder} pl-2.5`}>
            <p className={`text-[11px] font-semibold truncate ${activeChatTheme.replyName}`}>
              Replying to {replyTo.senderName}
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
      )}

      {/* Hidden Native File Inputs */}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files, hdQuality);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files, hdQuality);
          e.target.value = '';
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept="*/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files, true);
          e.target.value = '';
        }}
      />

      {/* Full-Width Borderless Composer */}
      <form
        onSubmit={handleSendText}
        className="relative z-20 px-3 sm:px-5 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] app-header border-t flex items-center gap-2 shrink-0"
      >
        <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-2xl bg-[var(--bg-input)] pl-1.5 pr-3 h-11">
          <button
            type="button"
            onClick={() => setAttachSheetOpen(true)}
            aria-label="Attach media or files"
            className="w-8 h-8 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-secondary)] flex items-center justify-center shrink-0 transition-all active:scale-95"
          >
            <Paperclip className="w-[17px] h-[17px]" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message"
            className="flex-1 min-w-0 h-full bg-transparent px-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="btn-primary-rust w-11 h-11 rounded-2xl text-white flex items-center justify-center shrink-0 disabled:opacity-35 disabled:pointer-events-none"
        >
          <SharpSendIcon className="w-[18px] h-[18px]" />
        </button>
      </form>

      {/* Visual Artwork Media Attachment Bottom Sheet (No In-App Gallery!) */}
      <ActionSheet
        open={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        title="Send Media & Files"
        subtitle="Encrypted direct local transfer"
      >
        <div className="space-y-3.5">
          {/* Illustrated Visual Cards Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="group relative col-span-2 h-[96px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-r from-[#0284C7]/30 via-[#10263C]/78 to-[#0E1118]/95 p-4 flex items-center gap-3.5 text-left"
            >
              <img
                src="/src/assets/images/art_gallery_frames_1797972794625.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-y-0 right-0 w-[62%] h-full object-cover art-fade-right opacity-70 group-hover:opacity-85 transition-opacity"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0D1018]/90 via-[#0D1018]/50 to-transparent" />
              <span className="relative z-10 w-10 h-10 rounded-[12px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center shrink-0">
                <Film className="w-5 h-5" />
              </span>
              <div className="relative z-10 min-w-0">
                <p className="font-display text-[15px] font-semibold text-white">Photos &amp; Videos</p>
                <p className="text-[11.5px] text-white/65">Multi-select from your device library</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="group relative h-[108px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-br from-[#6D28D9]/30 via-[#22173B]/78 to-[#101018]/95 p-3.5 flex flex-col justify-between text-left"
            >
              <img
                src="/src/assets/images/art_video_pip_1797975146479.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-70 transition-opacity"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A10]/92 via-[#0A0A10]/35 to-transparent" />
              <span className="relative z-10 w-9 h-9 rounded-[11px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center">
                <Camera className="w-[18px] h-[18px]" />
              </span>
              <div className="relative z-10">
                <p className="font-display text-[14px] font-semibold text-white">Camera</p>
                <p className="text-[10.5px] text-white/65">Snap &amp; send now</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              className="group relative h-[108px] rounded-[16px] overflow-hidden glass-bento-card bg-gradient-to-br from-[#0D9488]/30 via-[#103237]/78 to-[#0E1218]/95 p-3.5 flex flex-col justify-between text-left"
            >
              <img
                src="/src/assets/images/art_clipboard_sync_1797972793591.jpg"
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-70 transition-opacity"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A10]/92 via-[#0A0A10]/35 to-transparent" />
              <span className="relative z-10 w-9 h-9 rounded-[11px] bg-white/[0.12] backdrop-blur-md text-white flex items-center justify-center">
                <FolderOpen className="w-[18px] h-[18px]" />
              </span>
              <div className="relative z-10">
                <p className="font-display text-[14px] font-semibold text-white">All Files</p>
                <p className="text-[10.5px] text-white/65">APK, ZIP, PDF, Audio</p>
              </div>
            </button>
          </div>

          {/* HD Quality Toggle Row inside Bottom Sheet */}
          <SheetOptionRow
            icon={<Sparkles className="w-[18px] h-[18px]" />}
            label="Original HD Quality"
            description={hdQuality ? 'Full uncompressed resolution' : 'Faster standard compression'}
            trailing={<OrangeCheckCircle checked={hdQuality} size="sm" />}
            onClick={() => setHdQuality((v) => !v)}
          />
        </div>
      </ActionSheet>

      {/* Long-Press / Right-Click Message Action Sheet (includes Download + HD info!) */}
      <ActionSheet
        open={Boolean(contextMsg)}
        onClose={() => setContextMsg(null)}
        title="Message Options"
        subtitle={
          contextMsg
            ? `${formatTime24(contextMsg.createdAt)}${
                contextMsg.attachment?.hdQuality ? ' · Original HD' : ''
              }`
            : undefined
        }
      >
        {contextMsg && (
          <div className="space-y-2">
            <SheetOptionRow
              icon={<Reply className="w-[18px] h-[18px]" />}
              label="Reply"
              description="Quote this message in your response"
              onClick={() => startReplyTo(contextMsg)}
            />

            {contextMsg.attachment?.dataUrl && (
              <SheetOptionRow
                icon={<Download className="w-[18px] h-[18px]" />}
                label="Download Media"
                description={`${contextMsg.attachment.name} · ${formatBytes(contextMsg.attachment.sizeBytes)}`}
                href={contextMsg.attachment.dataUrl}
                download={contextMsg.attachment.name}
                onClick={() => setContextMsg(null)}
              />
            )}

            {contextMsg.text && (
              <SheetOptionRow
                icon={<Copy className="w-[18px] h-[18px]" />}
                label="Copy Text"
                description="Copy message to clipboard"
                onClick={() => {
                  void handleCopyText(contextMsg.text, contextMsg.id);
                  setContextMsg(null);
                }}
              />
            )}

            <SheetOptionRow
              icon={<CheckSquare className="w-[18px] h-[18px]" />}
              label="Select Multiple"
              description="Batch copy or delete messages"
              onClick={() => {
                setSelectedMsgIds([contextMsg.id]);
                setContextMsg(null);
              }}
            />

            <SheetOptionRow
              icon={<Trash2 className="w-[18px] h-[18px]" />}
              label="Delete Message"
              description="Remove for you or both devices"
              danger
              onClick={() => {
                setDeleteTargetIds([contextMsg.id]);
                setContextMsg(null);
              }}
            />
          </div>
        )}
      </ActionSheet>

      {/* Telegram-Style Delete Confirmation Sheet */}
      <ActionSheet
        open={Boolean(deleteTargetIds && deleteTargetIds.length > 0)}
        onClose={() => setDeleteTargetIds(null)}
        title={`Delete ${deleteTargetIds?.length === 1 ? 'Message' : `${deleteTargetIds?.length} Messages`}`}
      >
        <div className="space-y-2.5">
          <SheetOptionRow
            icon={<Trash2 className="w-[18px] h-[18px]" />}
            label="Delete for Both Devices"
            description="Removes permanently from PC and Phone"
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
            description="Keeps the copy on the other device"
            onClick={() => {
              if (deleteTargetIds) session.deleteMessagesForMe(deleteTargetIds);
              setDeleteTargetIds(null);
              setSelectedMsgIds([]);
            }}
          />
        </div>
      </ActionSheet>

      {/* Messages Top Menu Sheet — Chat Theme Switcher + HD Quality + QR + Clear */}
      <ActionSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Messages"
        subtitle="Customize chat theme & media quality"
      >
        <div className="space-y-4">
          {/* Chat Theme Picker */}
          <div className="space-y-2">
            <p className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider px-1 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" />
              Chat Theme
            </p>
            <div className="grid grid-cols-5 gap-2">
              {CHAT_THEMES.map((t) => {
                const active = chatTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setChatTheme(t.id)}
                    className={`py-2.5 px-1.5 rounded-[14px] flex flex-col items-center gap-1.5 transition-all active:scale-95 ${
                      active ? 'bg-[#EA580C] text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-full ring-2 ring-white/30 flex items-center justify-center"
                      style={{ backgroundColor: t.swatch }}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
                    </span>
                    <span className="text-[10px] font-semibold truncate max-w-full">
                      {t.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <SheetOptionRow
              icon={<Sparkles className="w-[18px] h-[18px]" />}
              label="Original HD Quality"
              description={hdQuality ? 'Sending full resolution media' : 'Sending compressed media'}
              trailing={<OrangeCheckCircle checked={hdQuality} size="sm" />}
              onClick={() => setHdQuality((v) => !v)}
            />

            {onOpenQr && (
              <SheetOptionRow
                icon={<QrCode className="w-[18px] h-[18px]" />}
                label="Messages QR Code"
                description="Open this conversation directly on phone"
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
                description="Remove all messages from this chat"
                danger
                onClick={() => {
                  session.clearChat();
                  setMenuOpen(false);
                }}
              />
            )}
          </div>
        </div>
      </ActionSheet>

      {/* Fullscreen Media Lightbox (Images & Videos) */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 sm:p-6 animate-backdrop"
          onClick={() => setLightboxMedia(null)}
        >
          <div
            className="flex items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-medium text-zinc-200 truncate">{lightboxMedia.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightboxMedia.url}
                download={lightboxMedia.name}
                className="btn-primary-rust h-9 px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 flex items-center justify-center my-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {lightboxMedia.isVideo ? (
              <video
                src={lightboxMedia.url}
                controls
                autoPlay
                playsInline
                className="max-h-[82vh] max-w-[92vw] rounded-xl"
              />
            ) : (
              <img
                src={lightboxMedia.url}
                alt={lightboxMedia.name}
                referrerPolicy="no-referrer"
                className="max-h-[82vh] max-w-[92vw] rounded-xl object-contain"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
