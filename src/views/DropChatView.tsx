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
  Laptop,
  Lock,
  Music,
  Paperclip,
  QrCode,
  Reply,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type {
  ChatMessage,
  ChatReplyPreview,
  MediaTransferProgress,
  PeerRole,
} from '../types/rusty';
import { ActionSheet } from '../components/ActionSheet';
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

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
  return target.toLocaleDateString([], { month: 'short', day: 'numeric', year: target.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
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
}> = ({ transfer, isMine }) => {
  const label = transfer.direction === 'sending' ? 'Sending' : 'Receiving';
  const kindIcon =
    transfer.mediaKind === 'image' ? (
      <ImageIcon className="w-5 h-5 text-zinc-500" />
    ) : transfer.mediaKind === 'video' ? (
      <Film className="w-5 h-5 text-zinc-500" />
    ) : transfer.mediaKind === 'audio' ? (
      <Music className="w-5 h-5 text-zinc-500" />
    ) : (
      <FileIcon className="w-5 h-5 text-zinc-500" />
    );

  const isVisualMedia = transfer.mediaKind === 'image' || transfer.mediaKind === 'video';

  return (
    <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`rounded-2xl p-2.5 max-w-[245px] w-full ${
          isMine
            ? 'bg-[#2A1912] border border-[#EA580C]/25 rounded-br-sm'
            : 'bg-[#16161B] border border-white/[0.06] rounded-bl-sm'
        }`}
      >
        {isVisualMedia ? (
          <div
            className={`relative w-full ${
              transfer.mediaKind === 'video' ? 'aspect-video' : 'aspect-[4/3]'
            } rounded-xl bg-[#0D0D11] media-skeleton-shimmer overflow-hidden flex flex-col items-center justify-center gap-2`}
          >
            <CircularProgressRing percent={transfer.percent} size={50} />
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-300 font-medium">
              {kindIcon}
              <span>{label}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-2 py-2 rounded-xl bg-[#0D0D11] media-skeleton-shimmer">
            <CircularProgressRing percent={transfer.percent} size={42} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-zinc-100 truncate">{transfer.name}</p>
              <p className="text-[10px] font-mono tabular-nums text-zinc-400 mt-0.5">
                {label} · {formatBytes(transfer.sizeBytes)}
              </p>
            </div>
          </div>
        )}

        {/* Crisp linear progress tick */}
        <div className="mt-2 space-y-1 px-0.5">
          <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#C2410C] to-[#FF7A33] transition-all duration-150"
              style={{ width: `${transfer.percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-zinc-400 gap-2">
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
  const [draft, setDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [inAppGalleryOpen, setInAppGalleryOpen] = useState(false);
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<string[]>([]);
  const [hdQuality, setHdQuality] = useState(true);

  // Reply, multi-select, long-press context menu, Telegram delete modal
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [contextMsg, setContextMsg] = useState<ChatMessage | null>(null);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const messages = session.state?.messages ?? [];
  const transfers = session.activeTransfers;
  const galleryPhotos = session.state?.gallery ?? [];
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
    // Stream files sequentially so live progress cards animate cleanly without saturating memory
    for (const file of list) {
      await session.sendMediaFile(file, {
        hdQuality: forceHd ?? hdQuality,
        replyTo: activeReply,
      });
    }
  };

  const handleSendSelectedGallery = async () => {
    if (selectedGalleryIds.length === 0) return;
    const chosen = galleryPhotos.filter((p) => selectedGalleryIds.includes(p.id));
    setSelectedGalleryIds([]);
    setInAppGalleryOpen(false);
    setAttachSheetOpen(false);
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    for (const photo of chosen) {
      await session.sendGalleryPhotoToChat(photo, activeReply);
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

  const accountLabel = selfRole === 'mobile' ? 'Mobile' : 'Desktop';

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
      className="relative flex flex-col w-full h-full bg-[#09090B] overflow-hidden"
    >
      {/* Slim Top Navbar — transforms into Multi-Select Bar when messages are selected */}
      <header className="h-[54px] px-3 sm:px-5 bg-[#0C0C0F] border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0 no-mobile-select">
        {selectMode ? (
          <>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedMsgIds([])}
                aria-label="Cancel selection"
                className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="text-sm font-semibold text-white font-mono tabular-nums">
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
                  className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors"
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
                className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors"
              >
                <Copy className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTargetIds([...selectedMsgIds])}
                aria-label="Delete selected"
                className="w-9 h-9 rounded-full hover:bg-red-500/15 text-red-400 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-[18px] h-[18px]" />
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
                  className="w-9 h-9 -ml-1 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}

              <div className="w-8 h-8 rounded-full bg-[#18181D] border border-white/[0.08] flex items-center justify-center text-zinc-200 shrink-0">
                {selfRole === 'mobile' ? (
                  <Smartphone className="w-4 h-4" />
                ) : (
                  <Laptop className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <p className="text-[14px] font-semibold text-white truncate">{accountLabel}</p>
                  <Lock className="w-3 h-3 text-emerald-400/80 shrink-0" aria-label="End-to-end encrypted" />
                </div>
                <p className="text-[11px] text-zinc-500 truncate">
                  {remotePeer ? remotePeer.name : 'End-to-end encrypted'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Messages menu"
              className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <ModernMenuIcon className="w-5 h-5" />
            </button>
          </>
        )}
      </header>

      {/* Full-Width Message Feed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5"
      >
        {groupedTimeline.length === 0 && transfers.length === 0 ? (
          <div className="h-full flex items-center justify-center pointer-events-none select-none">
            <MessagesChatIcon className="w-14 h-14 text-zinc-700/35" strokeWidth={1.25} />
          </div>
        ) : (
          <>
            {groupedTimeline.map((entry) => {
              if (entry.type === 'day') {
                return (
                  <div key={entry.key} className="flex justify-center py-2 select-none">
                    <span className="px-3 py-0.5 rounded-full bg-white/[0.04] text-[10px] font-medium text-zinc-500 tracking-wide">
                      {entry.label}
                    </span>
                  </div>
                );
              }

              const m = entry.msg;
              const isMine = m.senderRole === selfRole;
              const isSelected = selectedMsgIds.includes(m.id);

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
                  } ${isSelected ? 'bg-[#EA580C]/12' : ''}`}
                >
                  {selectMode && !isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}

                  <div
                    className={`relative max-w-[82%] sm:max-w-[64%] rounded-2xl px-3.5 py-2.5 transition-transform ${
                      isMine
                        ? 'bg-[#2A1912] border border-[#EA580C]/25 text-zinc-100 rounded-br-sm'
                        : 'bg-[#16161B] border border-white/[0.06] text-zinc-100 rounded-bl-sm'
                    }`}
                  >
                    {/* Quoted Reply Strip */}
                    {m.replyTo && (
                      <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-black/30 border-l-2 border-[#EA580C] text-left">
                        <p className="text-[10px] font-semibold text-[#FF8E47] truncate">
                          {m.replyTo.senderName}
                        </p>
                        <p className="text-[11px] text-zinc-300/90 truncate">{m.replyTo.text}</p>
                      </div>
                    )}

                    {/* Compact Media Previews */}
                    {m.attachment && m.attachment.isImage && m.attachment.dataUrl && (
                      <div className="mb-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            if (selectMode) return;
                            e.stopPropagation();
                            setLightboxImage({
                              url: m.attachment!.dataUrl,
                              name: m.attachment!.name,
                            });
                          }}
                          className="block rounded-xl overflow-hidden bg-black/40 focus-visible:outline-none"
                        >
                          <img
                            src={m.attachment.dataUrl}
                            alt={m.attachment.name}
                            referrerPolicy="no-referrer"
                            className="max-w-[205px] max-h-[165px] w-auto h-auto object-cover block"
                          />
                        </button>
                      </div>
                    )}

                    {m.attachment && m.attachment.isVideo && m.attachment.dataUrl && (
                      <div className="mb-1.5 rounded-xl overflow-hidden bg-black max-w-[225px]">
                        <video
                          src={m.attachment.dataUrl}
                          controls
                          playsInline
                          className="max-w-[225px] max-h-[168px] w-full block"
                        />
                      </div>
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
                        <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-black/25 mb-1.5">
                          <FileIcon className="w-4 h-4 shrink-0 text-zinc-300" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium truncate">{m.attachment.name}</p>
                            <p className="text-[10px] font-mono tabular-nums text-zinc-400">
                              {formatBytes(m.attachment.sizeBytes)}
                            </p>
                          </div>
                          {m.attachment.dataUrl && (
                            <a
                              href={m.attachment.dataUrl}
                              download={m.attachment.name}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Download ${m.attachment.name}`}
                              className="w-8 h-8 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      )}

                    {m.text && (
                      <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
                        {m.text}
                      </p>
                    )}

                    <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono tabular-nums text-zinc-400/80">
                      {m.attachment?.hdQuality && (
                        <span className="text-[9px] font-semibold tracking-wider text-zinc-400">HD</span>
                      )}
                      {m.attachment?.dataUrl && (m.attachment.isImage || m.attachment.isVideo) && (
                        <a
                          href={m.attachment.dataUrl}
                          download={m.attachment.name}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Save ${m.attachment.name}`}
                          className="hover:text-white transition-colors"
                        >
                          <Download className="w-3 h-3" />
                        </a>
                      )}
                      {m.text && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCopyText(m.text, m.id);
                          }}
                          aria-label="Copy message"
                          className="opacity-0 group-hover:opacity-100 hover:text-white transition-opacity hidden sm:inline-flex"
                        >
                          {copiedId === m.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                      <span>{formatTime(m.createdAt)}</span>
                    </div>
                  </div>

                  {selectMode && isMine && <OrangeCheckCircle checked={isSelected} size="sm" />}
                </div>
              );
            })}

            {/* Real-Time In-Progress Media Skeleton Cards (Sending & Receiving) */}
            {transfers.map((tr) => (
              <TransferSkeletonCard
                key={tr.transferId}
                transfer={tr}
                isMine={tr.senderRole === selfRole}
              />
            ))}
          </>
        )}
      </div>

      {/* Drag-and-drop overlay */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-[#09090B]/90 flex flex-col items-center justify-center gap-2">
          <Paperclip className="w-7 h-7 text-[#EA580C]" />
          <p className="text-sm font-medium text-white">Drop files to stream encrypted</p>
        </div>
      )}

      {/* Quoted Reply Banner */}
      {replyTo && (
        <div className="px-3 sm:px-5 py-2 bg-[#111115] border-t border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 border-l-2 border-[#EA580C] pl-2.5">
            <p className="text-[11px] font-semibold text-[#FF8E47] truncate">
              Replying to {replyTo.senderName}
            </p>
            <p className="text-xs text-zinc-400 truncate">{replyTo.text}</p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="w-7 h-7 rounded-full hover:bg-white/[0.08] text-zinc-400 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hidden Native File Inputs for WhatsApp-Style Picker */}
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

      {/* Full-Width Composer — unified matte input bar with matching media button */}
      <form
        onSubmit={handleSendText}
        className="px-3 sm:px-5 py-2.5 bg-[#0C0C0F] border-t border-white/[0.06] flex items-center gap-2 shrink-0"
      >
        <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-2xl bg-[#151519] border border-white/[0.07] pl-1.5 pr-3 h-11 focus-within:border-white/[0.18] transition-colors">
          <button
            type="button"
            onClick={() => setAttachSheetOpen(true)}
            aria-label="Attach media or files"
            className="w-8 h-8 rounded-xl bg-[#1D1D23] hover:bg-[#26262E] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition-colors active:scale-95"
          >
            <Paperclip className="w-[17px] h-[17px]" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message"
            className="flex-1 min-w-0 h-full bg-transparent px-1.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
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

      {/* WhatsApp-Style Attachment Picker Bottom Sheet */}
      <ActionSheet
        open={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        title="Send Media & Files"
      >
        <div className="space-y-4">
          {/* HD Quality Toggle */}
          <button
            type="button"
            onClick={() => setHdQuality((v) => !v)}
            className="w-full px-3.5 py-3 rounded-xl bg-[#18181E] flex items-center justify-between gap-3 interactive-card"
          >
            <div className="flex items-center gap-2.5 text-left">
              <Sparkles className="w-4 h-4 text-zinc-300 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-white">Original HD Quality</p>
                <p className="text-[11px] text-zinc-500">
                  {hdQuality ? 'Full uncompressed resolution' : 'Faster compressed photos'}
                </p>
              </div>
            </div>
            <OrangeCheckCircle checked={hdQuality} size="sm" />
          </button>

          {/* Clean 2x2 Action Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAttachSheetOpen(false);
                setInAppGalleryOpen(true);
              }}
              className="btn-specular rounded-xl p-3.5 flex flex-col items-start gap-2 text-left"
            >
              <ImageIcon className="w-5 h-5 text-[#EA580C]" />
              <div>
                <p className="text-xs font-semibold text-white">In-App Gallery</p>
                <p className="text-[10px] text-zinc-500">Multi-select synced photos</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="btn-specular rounded-xl p-3.5 flex flex-col items-start gap-2 text-left"
            >
              <Film className="w-5 h-5 text-zinc-200" />
              <div>
                <p className="text-xs font-semibold text-white">Photos &amp; Videos</p>
                <p className="text-[10px] text-zinc-500">Pick from device library</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="btn-specular rounded-xl p-3.5 flex flex-col items-start gap-2 text-left"
            >
              <Camera className="w-5 h-5 text-zinc-200" />
              <div>
                <p className="text-xs font-semibold text-white">Camera</p>
                <p className="text-[10px] text-zinc-500">Capture and send</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              className="btn-specular rounded-xl p-3.5 flex flex-col items-start gap-2 text-left"
            >
              <FolderOpen className="w-5 h-5 text-zinc-200" />
              <div>
                <p className="text-xs font-semibold text-white">All Files</p>
                <p className="text-[10px] text-zinc-500">APK, ZIP, PDF, Audio</p>
              </div>
            </button>
          </div>
        </div>
      </ActionSheet>

      {/* In-App Multi-Select Gallery Sheet */}
      <ActionSheet
        open={inAppGalleryOpen}
        onClose={() => {
          setInAppGalleryOpen(false);
          setSelectedGalleryIds([]);
        }}
        title="Select from Gallery"
      >
        <div className="space-y-4">
          {galleryPhotos.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center py-6">No synced photos yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 max-h-[46vh] overflow-y-auto">
              {galleryPhotos.map((photo) => {
                const picked = selectedGalleryIds.includes(photo.id);
                return (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() =>
                      setSelectedGalleryIds((prev) =>
                        prev.includes(photo.id)
                          ? prev.filter((x) => x !== photo.id)
                          : [...prev, photo.id]
                      )
                    }
                    className={`relative aspect-square rounded-xl overflow-hidden bg-[#18181D] interactive-card ${
                      picked ? 'ring-2 ring-[#EA580C]' : ''
                    }`}
                  >
                    <img
                      src={photo.url}
                      alt={photo.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-1.5 right-1.5">
                      <OrangeCheckCircle checked={picked} size="sm" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2">
            <RustButton
              variant="secondary"
              size="md"
              fullWidth
              onClick={() => mediaInputRef.current?.click()}
            >
              Device Library
            </RustButton>
            <RustButton
              variant="primary"
              size="md"
              fullWidth
              disabled={selectedGalleryIds.length === 0}
              onClick={() => void handleSendSelectedGallery()}
            >
              Send ({selectedGalleryIds.length})
            </RustButton>
          </div>
        </div>
      </ActionSheet>

      {/* Long-Press / Right-Click Native Message Action Sheet */}
      <ActionSheet
        open={Boolean(contextMsg)}
        onClose={() => setContextMsg(null)}
        title="Message"
      >
        {contextMsg && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => startReplyTo(contextMsg)}
              className="w-full h-11 px-3.5 rounded-xl bg-[#18181E] hover:bg-[#202028] text-xs font-medium text-white flex items-center gap-3 interactive-card"
            >
              <Reply className="w-4 h-4 text-zinc-300" />
              Reply
            </button>

            {contextMsg.text && (
              <button
                type="button"
                onClick={() => {
                  void handleCopyText(contextMsg.text, contextMsg.id);
                  setContextMsg(null);
                }}
                className="w-full h-11 px-3.5 rounded-xl bg-[#18181E] hover:bg-[#202028] text-xs font-medium text-white flex items-center gap-3 interactive-card"
              >
                <Copy className="w-4 h-4 text-zinc-300" />
                Copy Text
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSelectedMsgIds([contextMsg.id]);
                setContextMsg(null);
              }}
              className="w-full h-11 px-3.5 rounded-xl bg-[#18181E] hover:bg-[#202028] text-xs font-medium text-white flex items-center gap-3 interactive-card"
            >
              <CheckSquare className="w-4 h-4 text-zinc-300" />
              Select Multiple
            </button>

            <button
              type="button"
              onClick={() => {
                setDeleteTargetIds([contextMsg.id]);
                setContextMsg(null);
              }}
              className="w-full h-11 px-3.5 rounded-xl bg-red-500/12 hover:bg-red-500/20 text-xs font-medium text-red-400 flex items-center gap-3 interactive-card"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          </div>
        )}
      </ActionSheet>

      {/* Telegram-Style Delete Confirmation Sheet (One Side vs Both Sides) */}
      <ActionSheet
        open={Boolean(deleteTargetIds && deleteTargetIds.length > 0)}
        onClose={() => setDeleteTargetIds(null)}
        title={`Delete ${deleteTargetIds?.length === 1 ? 'Message' : `${deleteTargetIds?.length} Messages`}`}
      >
        <div className="space-y-2.5">
          <RustButton
            variant="danger"
            size="lg"
            fullWidth
            onClick={() => {
              if (deleteTargetIds) session.deleteMessagesForEveryone(deleteTargetIds);
              setDeleteTargetIds(null);
              setSelectedMsgIds([]);
            }}
          >
            <Trash2 className="w-4 h-4" />
            Delete for both PC &amp; Phone
          </RustButton>

          <RustButton
            variant="secondary"
            size="lg"
            fullWidth
            onClick={() => {
              if (deleteTargetIds) session.deleteMessagesForMe(deleteTargetIds);
              setDeleteTargetIds(null);
              setSelectedMsgIds([]);
            }}
          >
            Delete for me only
          </RustButton>
        </div>
      </ActionSheet>

      {/* Top Hamburger Menu Contextual Sheet */}
      <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Messages">
        <div className="space-y-2.5">
          <div className="px-3.5 py-2.5 rounded-xl bg-[#18181E] flex items-center justify-between text-xs">
            <span className="text-zinc-400">Encryption</span>
            <span className="font-mono text-emerald-400 text-[11px]">
              {session.e2eeMode === 'ecdh' ? 'AES-256-GCM · E2EE' : 'AES-256-GCM'}
            </span>
          </div>

          {onOpenQr && (
            <RustButton
              variant="secondary"
              size="md"
              fullWidth
              onClick={() => {
                setMenuOpen(false);
                onOpenQr();
              }}
            >
              <QrCode className="w-4 h-4 text-zinc-300" />
              Messages QR Code
            </RustButton>
          )}

          {messages.length > 0 && (
            <RustButton
              variant="danger"
              size="md"
              fullWidth
              onClick={() => {
                session.clearChat();
                setMenuOpen(false);
              }}
            >
              <Trash2 className="w-4 h-4" />
              Clear Conversation
            </RustButton>
          )}
        </div>
      </ActionSheet>

      {/* Fullscreen Lightbox for Compact Image Previews */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/94 flex flex-col justify-between p-4 sm:p-6 animate-backdrop"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="flex items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-medium text-zinc-300 truncate">{lightboxImage.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightboxImage.url}
                download={lightboxImage.name}
                className="btn-primary-rust h-9 px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </a>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl btn-specular text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 flex items-center justify-center my-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              referrerPolicy="no-referrer"
              className="max-h-[80vh] max-w-[90vw] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
