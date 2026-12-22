import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clipboard,
  Copy,
  Download,
  File as FileIcon,
  Paperclip,
  Send,
  Trash2,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { ChatFileAttachment, PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface DropChatViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const DropChatView: React.FC<DropChatViewProps> = ({ session, selfRole }) => {
  const [draft, setDraft] = useState('');
  const [clipDraft, setClipDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [copiedClip, setCopiedClip] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const messages = session.state?.messages ?? [];
  const clipboard = session.state?.clipboard;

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
      // Clipboard read requires focus/permission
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

  return (
    <div
      className="max-w-4xl mx-auto h-[calc(100dvh-148px)] md:h-[calc(100vh-116px)] min-h-[440px] flex flex-col gap-3"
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
      {/* Ultra-slim Glass Clipboard Strip */}
      <div className="rounded-2xl glass-panel px-3 py-2 flex items-center gap-2">
        <Clipboard className="w-4 h-4 text-[#FF8A3D] shrink-0 ml-1" />
        <input
          type="text"
          value={clipDraft}
          onChange={(e) => setClipDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && clipDraft.trim()) {
              session.pushClipboard(clipDraft.trim());
              setClipDraft('');
            }
          }}
          placeholder={clipboard?.text || 'Instant clipboard sync...'}
          className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none truncate"
        />
        <RustButton variant="glass" size="sm" onClick={() => void handlePushClipboard()}>
          Push
        </RustButton>
        {clipboard?.text && (
          <RustButton variant="ghost" size="sm" onClick={() => void handleCopyClipboard()}>
            {copiedClip ? <Check className="w-3.5 h-3.5 text-[#FF8A3D]" /> : <Copy className="w-3.5 h-3.5" />}
          </RustButton>
        )}
      </div>

      {/* Borderless Glass Feed */}
      <div
        className={`relative flex-1 rounded-3xl glass-panel flex flex-col overflow-hidden transition-all ${
          dragging ? 'ring-2 ring-[#FF7A33]/70' : ''
        }`}
      >
        {messages.length > 0 && (
          <div className="px-4 pt-3 flex justify-end">
            <button
              type="button"
              onClick={session.clearChat}
              className="text-[11px] text-zinc-500 hover:text-zinc-200 flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-4 py-8">
              <p className="text-sm text-zinc-400">Drop files, paste screenshots, or send a message</p>
              <RustButton variant="glass" size="md" onClick={() => fileInputRef.current?.click()}>
                <Paperclip className="w-4 h-4 text-[#FF8A3D]" />
                Drop File
              </RustButton>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderRole === selfRole;
              return (
                <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[86%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      isMine
                        ? 'bg-gradient-to-br from-[#FF6B2B] via-[#EA580C] to-[#A63509] text-white'
                        : 'bg-white/[0.06] text-zinc-100'
                    }`}
                  >
                    {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}

                    {msg.attachment && (
                      <div className="space-y-2">
                        {msg.attachment.isImage && msg.attachment.dataUrl && (
                          <img
                            src={msg.attachment.dataUrl}
                            alt={msg.attachment.name}
                            className="max-h-60 rounded-xl object-contain bg-black/30"
                          />
                        )}
                        {msg.attachment.isVideo && msg.attachment.dataUrl && (
                          <video
                            src={msg.attachment.dataUrl}
                            controls
                            className="max-h-60 rounded-xl bg-black"
                          />
                        )}
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileIcon className="w-4 h-4 shrink-0 opacity-80" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium truncate">{msg.attachment.name}</p>
                              <p className="text-[10px] opacity-75 font-mono tabular-nums">
                                {formatBytes(msg.attachment.sizeBytes)}
                              </p>
                            </div>
                          </div>
                          {msg.attachment.dataUrl && (
                            <a
                              href={msg.attachment.dataUrl}
                              download={msg.attachment.name}
                              className="h-8 px-2.5 rounded-lg bg-black/25 hover:bg-black/45 text-xs font-medium flex items-center gap-1 shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Save
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <span className="mt-1 px-1 text-[10px] font-mono tabular-nums text-zinc-500">
                    {formatTime(msg.createdAt)}
                  </span>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Clean Minimal Composer */}
        <form
          onSubmit={handleSendText}
          className="p-3 bg-black/25 flex items-center gap-2"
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
          <RustButton
            variant="glass"
            size="md"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach file"
            className="px-3"
          >
            <Paperclip className="w-4 h-4 text-zinc-200" />
          </RustButton>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message..."
            className="flex-1 min-w-0 h-10 rounded-xl bg-white/[0.045] px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#FF7A33]/60"
          />

          <RustButton
            type="submit"
            variant="primary"
            size="md"
            disabled={!draft.trim()}
            className="px-4"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </RustButton>
        </form>
      </div>
    </div>
  );
};
