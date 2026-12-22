import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clipboard,
  Copy,
  Download,
  File as FileIcon,
  Laptop,
  MoreHorizontal,
  Paperclip,
  Send,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { ChatFileAttachment, PeerRole } from '../types/rusty';
import { ActionSheet } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';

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

export const DropChatView: React.FC<DropChatViewProps> = ({
  session,
  selfRole,
  onBack,
  onOpenQr,
}) => {
  const [draft, setDraft] = useState('');
  const [clipDraft, setClipDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedClip, setCopiedClip] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<ChatFileAttachment | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const messages = session.state?.messages ?? [];
  const clipboard = session.state?.clipboard;
  const peers = session.state?.peers ?? [];
  const otherPeer = peers.find((p) => p.role !== selfRole && p.role !== 'bridge');

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleFiles = async (fileList: FileList | File[]) => {
    for (const file of Array.from(fileList)) {
      if (file.size > 18 * 1024 * 1024) {
        session.pushToast('File over 18 MB', 'Use Windows Bridge for multi-GB LAN files', 'warning');
        continue;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;

      const attachment: ChatFileAttachment = {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl,
        isImage: file.type.startsWith('image/'),
        isVideo: file.type.startsWith('video/'),
      };
      session.sendChatMessage('', attachment, 'file');
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    session.sendChatMessage(text, undefined, 'message');
    setDraft('');
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleFiles(files);
    }
  };

  const handlePushClipboard = async () => {
    if (clipDraft.trim()) {
      session.pushClipboard(clipDraft.trim());
      setClipDraft('');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) session.pushClipboard(text.trim());
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyClipboard = async () => {
    if (!clipboard?.text) return;
    try {
      await navigator.clipboard.writeText(clipboard.text);
      setCopiedClip(true);
      window.setTimeout(() => setCopiedClip(false), 1500);
    } catch {
      // Ignore
    }
  };

  const accountTitle = selfRole === 'mobile' ? 'Mobile' : 'Desktop';
  const subtitle = otherPeer
    ? `Linked · ${otherPeer.name}`
    : selfRole === 'mobile'
      ? 'Direct local channel'
      : 'Waiting for phone';

  return (
    <div
      className={`h-full w-full flex flex-col bg-[#09090B] ${
        dragging ? 'ring-2 ring-inset ring-[#EA580C]' : ''
      }`}
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
      }}
    >
      {/* WhatsApp-style Clean Minimal Top Bar */}
      <header className="h-[58px] px-3 sm:px-6 border-b border-white/[0.06] bg-[#0B0B0E] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-9 h-9 -ml-1 rounded-full hover:bg-white/[0.06] flex items-center justify-center text-zinc-200 transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <div className="w-9 h-9 rounded-full bg-[#17171C] flex items-center justify-center text-zinc-200 shrink-0">
            {selfRole === 'mobile' ? (
              <Smartphone className="w-4 h-4" />
            ) : (
              <Laptop className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-white leading-tight truncate">
              {accountTitle}
            </h1>
            <p className="text-[11px] text-zinc-500 leading-tight truncate mt-0.5">{subtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Chat options"
          className="w-9 h-9 rounded-full hover:bg-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white transition-colors shrink-0"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>
      </header>

      {/* Edge-to-Edge Full-Height Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-12">
            <p className="text-sm text-zinc-500">No messages yet</p>
            <p className="text-xs text-zinc-600 max-w-xs">
              Send text, paste screenshots, or attach photos and files directly across your local network.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderRole === selfRole;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[82%] sm:max-w-[62%] rounded-2xl overflow-hidden ${
                    msg.attachment && !msg.text
                      ? isMine
                        ? 'bg-[#1D1512] p-1.5'
                        : 'bg-[#151519] p-1.5'
                      : isMine
                        ? 'bg-[#EA580C] text-white px-3.5 py-2'
                        : 'bg-[#17171C] text-zinc-100 px-3.5 py-2'
                  }`}
                >
                  {msg.text && (
                    <p className="text-[14px] leading-snug whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>
                  )}

                  {msg.attachment && (
                    <div className="space-y-1.5">
                      {msg.attachment.isImage && msg.attachment.dataUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewMedia(msg.attachment!)}
                          className="block rounded-xl overflow-hidden bg-black/40 focus-visible:outline-none"
                        >
                          <img
                            src={msg.attachment.dataUrl}
                            alt={msg.attachment.name}
                            className="max-w-[200px] sm:max-w-[220px] max-h-[160px] object-cover rounded-xl"
                          />
                        </button>
                      )}

                      {msg.attachment.isVideo && msg.attachment.dataUrl && (
                        <video
                          src={msg.attachment.dataUrl}
                          controls
                          playsInline
                          className="max-w-[220px] sm:max-w-[240px] max-h-[165px] rounded-xl bg-black"
                        />
                      )}

                      {!msg.attachment.isImage && !msg.attachment.isVideo && (
                        <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-black/25 min-w-[180px]">
                          <FileIcon className="w-4 h-4 text-zinc-300 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-zinc-100 truncate">
                              {msg.attachment.name}
                            </p>
                            <p className="text-[10px] font-mono tabular-nums text-zinc-400">
                              {formatBytes(msg.attachment.sizeBytes)}
                            </p>
                          </div>
                          {msg.attachment.dataUrl && (
                            <a
                              href={msg.attachment.dataUrl}
                              download={msg.attachment.name}
                              aria-label={`Save ${msg.attachment.name}`}
                              className="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-white shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      )}

                      {(msg.attachment.isImage || msg.attachment.isVideo) && msg.attachment.dataUrl && (
                        <div className="flex items-center justify-between gap-2 px-1.5 pb-0.5">
                          <span className="text-[10px] font-mono tabular-nums text-zinc-400 truncate max-w-[140px]">
                            {formatBytes(msg.attachment.sizeBytes)}
                          </span>
                          <a
                            href={msg.attachment.dataUrl}
                            download={msg.attachment.name}
                            className="text-[11px] font-medium text-zinc-300 hover:text-white flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            Save
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <span className="mt-1 px-1 text-[10px] font-mono tabular-nums text-zinc-600">
                  {formatTime(msg.createdAt)}
                </span>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Edge-to-Edge Clean Composer */}
      <form
        onSubmit={handleSendText}
        className="px-3 sm:px-6 py-3 border-t border-white/[0.06] bg-[#0B0B0E] flex items-center gap-2.5 shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach photo, video, or file"
          className="w-10 h-10 rounded-full hover:bg-white/[0.07] flex items-center justify-center text-zinc-400 hover:text-white shrink-0 transition-colors"
        >
          <Paperclip className="w-[19px] h-[19px]" />
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message"
          className="flex-1 min-w-0 h-10 rounded-full bg-[#151519] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
        />

        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="w-10 h-10 rounded-full btn-primary-rust disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center text-white shrink-0 transition-all active:scale-95"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      {/* Smooth Animated Contextual Bottom Sheet (...) */}
      <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Messages Options">
        <div className="space-y-5">
          {/* LAN Clipboard Sync */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300 flex items-center gap-2">
                <Clipboard className="w-4 h-4 text-zinc-400" />
                LAN Clipboard
              </span>
              {clipboard?.text && (
                <button
                  type="button"
                  onClick={() => void handleCopyClipboard()}
                  className="text-xs font-medium text-zinc-300 hover:text-white flex items-center gap-1"
                >
                  {copiedClip ? <Check className="w-3.5 h-3.5 text-[#EA580C]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedClip ? 'Copied' : 'Copy latest'}
                </button>
              )}
            </div>

            {clipboard?.text && (
              <p className="text-xs text-zinc-400 bg-[#0B0B0E] rounded-xl px-3.5 py-2.5 truncate font-mono">
                {clipboard.text}
              </p>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={clipDraft}
                onChange={(e) => setClipDraft(e.target.value)}
                placeholder="Type or leave empty to push clipboard..."
                className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#0B0B0E] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-white/20"
              />
              <RustButton variant="primary" size="md" onClick={() => void handlePushClipboard()}>
                Push
              </RustButton>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="pt-3 border-t border-white/[0.06] space-y-2">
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
                Show Messages QR Code
              </RustButton>
            )}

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
              Clear Local History
            </RustButton>
          </div>
        </div>
      </ActionSheet>

      {/* Compact Media Lightbox on Tap */}
      {previewMedia && (
        <div
          className="fixed inset-0 z-50 bg-black/92 flex flex-col justify-between p-4"
          onClick={() => setPreviewMedia(null)}
        >
          <div className="flex items-center justify-between gap-3" onClick={(e) => e.stopPropagation()}>
            <span className="text-xs font-medium text-zinc-200 truncate">{previewMedia.name}</span>
            <div className="flex items-center gap-2">
              <a
                href={previewMedia.dataUrl}
                download={previewMedia.name}
                className="h-9 px-3.5 rounded-xl btn-primary-rust text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </a>
              <button
                type="button"
                onClick={() => setPreviewMedia(null)}
                aria-label="Close preview"
                className="w-9 h-9 rounded-xl bg-white/10 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
            <img
              src={previewMedia.dataUrl}
              alt={previewMedia.name}
              className="max-h-[82vh] max-w-[90vw] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
