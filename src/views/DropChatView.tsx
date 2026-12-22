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
  const [uploadingName, setUploadingName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const messages = session.state?.messages ?? [];
  const clipboard = session.state?.clipboard;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    for (const file of files) {
      if (file.size > 18 * 1024 * 1024) {
        session.pushToast('File exceeds browser frame limit', 'Use Windows Bridge for multi-GB LAN files', 'warning');
        continue;
      }
      setUploadingName(file.name);
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      setUploadingName('');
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

  const handlePushFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        session.pushClipboard(text.trim());
        return;
      }
    } catch {
      // Fall back to inline input
    }
    if (clipDraft.trim()) {
      session.pushClipboard(clipDraft.trim());
      setClipDraft('');
    }
  };

  const handleCopySyncedClipboard = async () => {
    if (!clipboard?.text) return;
    try {
      await navigator.clipboard.writeText(clipboard.text);
      setCopiedClip(true);
      window.setTimeout(() => setCopiedClip(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      className="max-w-5xl mx-auto h-[calc(100vh-140px)] min-h-[540px] flex flex-col gap-4"
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) {
          void handleFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Slim Instant LAN Clipboard Bar */}
      <section className="rounded-2xl bg-[#121215] border border-white/[0.07] px-4 py-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
        <div className="flex items-center gap-2.5 text-zinc-300 shrink-0">
          <Clipboard className="w-4 h-4 text-[#FF7A33]" />
          <span className="text-xs font-semibold text-white whitespace-nowrap">LAN Clipboard</span>
        </div>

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
          placeholder={
            clipboard?.text
              ? clipboard.text
              : 'Paste or type text to sync instantly across PC & phone...'
          }
          className="flex-1 min-w-[180px] bg-[#09090B] border border-white/[0.07] rounded-xl px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]/60"
        />

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handlePushFromClipboard()}
            className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#EA580C] to-[#C2410C] hover:brightness-110 text-xs font-semibold text-white transition-all whitespace-nowrap"
          >
            Push
          </button>
          <button
            type="button"
            onClick={() => void handleCopySyncedClipboard()}
            disabled={!clipboard?.text}
            className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] disabled:opacity-40 border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedClip ? <Check className="w-3.5 h-3.5 text-[#FF7A33]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedClip ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>

      {/* Direct Chat & Zero-Cloud File Drop Area */}
      <section
        className={`relative flex-1 rounded-2xl bg-[#121215] border transition-colors flex flex-col overflow-hidden ${
          dragging ? 'border-[#FF7A33] bg-[#EA580C]/[0.06]' : 'border-white/[0.07]'
        }`}
      >
        {/* Minimal Feed Header */}
        <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <p className="text-xs text-zinc-400">
            Stored locally on PC &amp; Phone · Drop files or paste screenshots directly
          </p>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={session.clearChat}
              className="text-xs text-zinc-500 hover:text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-3.5">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <p className="text-sm font-medium text-zinc-300">Ready for instant local drops</p>
              <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                Send messages, paste screenshots, or drop photos and videos directly between your devices with zero compression.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 h-9 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
              >
                Choose File to Drop
              </button>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderRole === selfRole;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 mb-1 px-1 text-[11px] text-zinc-500">
                    <span>{msg.senderName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatTime(msg.createdAt)}</span>
                  </div>

                  <div
                    className={`max-w-[82%] sm:max-w-[68%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      isMine
                        ? 'bg-gradient-to-br from-[#EA580C] to-[#B83B0A] text-white'
                        : 'bg-[#18181D] border border-white/[0.07] text-zinc-100'
                    }`}
                  >
                    {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}

                    {msg.attachment && (
                      <div className="space-y-2">
                        {msg.attachment.isImage && msg.attachment.dataUrl && (
                          <img
                            src={msg.attachment.dataUrl}
                            alt={msg.attachment.name}
                            className="max-h-64 rounded-xl object-contain bg-black/40"
                          />
                        )}
                        {msg.attachment.isVideo && msg.attachment.dataUrl && (
                          <video
                            src={msg.attachment.dataUrl}
                            controls
                            className="max-h-64 rounded-xl bg-black"
                          />
                        )}
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileIcon className="w-4 h-4 shrink-0 opacity-80" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium truncate">{msg.attachment.name}</p>
                              <p className="text-[11px] opacity-75 font-mono tabular-nums">
                                {formatBytes(msg.attachment.sizeBytes)}
                              </p>
                            </div>
                          </div>
                          {msg.attachment.dataUrl && (
                            <a
                              href={msg.attachment.dataUrl}
                              download={msg.attachment.name}
                              className="h-8 px-2.5 rounded-lg bg-black/25 hover:bg-black/40 text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Save
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {uploadingName && (
          <div className="px-5 py-2 border-t border-white/[0.06] bg-[#09090B] text-xs text-[#FF8A3D]">
            Transferring {uploadingName}...
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSendText}
          className="p-3.5 border-t border-white/[0.07] bg-[#0E0E11] flex items-center gap-2.5"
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
            aria-label="Attach files or media"
            className="w-10 h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white shrink-0 transition-colors"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message or drop files..."
            className="flex-1 h-10 bg-[#141418] border border-white/[0.07] rounded-xl px-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#EA580C]/60"
          />

          <button
            type="submit"
            disabled={!draft.trim()}
            className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-2 shrink-0 transition-all whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </section>
    </div>
  );
};
