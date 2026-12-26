import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface PromptPayload {
  kind: 'files' | 'mirror' | 'pip' | 'window-stream';
  title: string;
  subtitle: string;
}

function decodePromptPayload(): PromptPayload {
  try {
    const raw = new URLSearchParams(window.location.search).get('data') || '';
    if (raw) {
      const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
      const binary = atob(b64 + pad);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const decoded = JSON.parse(new TextDecoder('utf-8').decode(bytes)) as Partial<PromptPayload>;
      if (decoded.title) {
        return {
          kind: decoded.kind || 'files',
          title: decoded.title,
          subtitle: decoded.subtitle || 'Connected phone sent a request',
        };
      }
    }
  } catch {
    // Fallback
  }
  return {
    kind: 'files',
    title: 'Phone permission request',
    subtitle: 'Open AD Rusty or respond below',
  };
}

/**
 * Frameless Windows taskbar notification card styled identically to AD Rusty.
 * Flush edge-to-edge so Windows 11 DWM handles the single crisp rounded corner cleanly.
 */
export const DesktopPermissionToastWindow: React.FC = () => {
  const payload = useMemo(() => decodePromptPayload(), []);

  const sendDecision = (accepted: boolean | null) => {
    void fetch('/api/window/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'decide',
        kind: payload.kind,
        accepted,
      }),
    }).catch(() => {});
  };

  return (
    <div className="w-screen h-screen bg-[#0D0F16] text-white border border-white/[0.08] p-4 flex flex-col justify-between overflow-hidden select-none">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="shrink-0 flex items-center justify-center">
            <BrandLogo size={32} />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-white truncate">{payload.title}</p>
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">{payload.subtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => sendDecision(null)}
          aria-label="Dismiss"
          className="w-7 h-7 rounded-lg hover:bg-white/[0.1] text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => sendDecision(false)}
          className="h-9 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.13] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
        >
          Refuse
        </button>
        <button
          type="button"
          onClick={() => sendDecision(true)}
          className="h-9 rounded-[10px] btn-primary-rust text-xs font-semibold text-white flex items-center justify-center transition-all cursor-pointer"
        >
          Accept
        </button>
      </div>
    </div>
  );
};
