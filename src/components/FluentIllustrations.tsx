import React from 'react';
import { useAppPreferences } from '../hooks/useAppPreferences';

export type FluentIconId =
  | 'connect'
  | 'home'
  | 'koora'
  | 'drop'
  | 'keyboard'
  | 'mirror'
  | 'audio'
  | 'apps'
  | 'pip'
  | 'gallery'
  | 'clipboard'
  | 'handoff'
  | 'otp'
  | 'network'
  | 'boost'
  | 'lock'
  | 'settings'
  | 'appearance'
  | 'motion'
  | 'permissions'
  | 'security'
  | 'island'
  | 'download'
  | 'touchpad'
  | 'processes';

interface FluentIconProps {
  id: FluentIconId;
  size?: number;
  className?: string;
}

/**
 * Crisp 2.5D layered vector illustrations inspired by Windows Fluent & TwinDesk.
 * Clean dual-shape offset geometry with subtle frosted translucency — zero heavy glow.
 */
export const PhoneIllustration: React.FC<{
  connected?: boolean;
  size?: number;
  className?: string;
}> = ({ connected = false, size = 28, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-scr`} x1="8" y1="3" x2="24" y2="29" gradientUnits="userSpaceOnUse">
          {connected ? (
            <>
              <stop offset="0%" stopColor="#60A5FA" />
              <stop offset="55%" stopColor="#6366F1" />
              <stop offset="100%" stopColor="#A78BFA" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#475569" />
              <stop offset="100%" stopColor="#1E293B" />
            </>
          )}
        </linearGradient>
        <linearGradient id={`${uid}-frame`} x1="6" y1="2" x2="26" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#CBD5E1" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#64748B" stopOpacity="0.72" />
        </linearGradient>
      </defs>
      {/* Subtle outer frame */}
      <rect x="7.5" y="2.5" width="17" height="27" rx="4.2" fill={`url(#${uid}-frame)`} />
      {/* Inner glass screen */}
      <rect x="9.2" y="4.2" width="13.6" height="23.6" rx="2.9" fill={`url(#${uid}-scr)`} />
      {/* Subtle diagonal sheen */}
      <path
        d="M9.2 7.1C9.2 5.5 10.5 4.2 12.1 4.2H18.5L9.2 18.5V7.1Z"
        fill="#FFFFFF"
        fillOpacity={connected ? '0.18' : '0.07'}
      />
      {/* Home indicator bar */}
      <rect x="13.3" y="24.6" width="5.4" height="1.35" rx="0.675" fill="#FFFFFF" fillOpacity={connected ? '0.88' : '0.45'} />
    </svg>
  );
};

export const PcIllustration: React.FC<{
  connected?: boolean;
  size?: number;
  className?: string;
}> = ({ connected = true, size = 34, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-scr`} x1="4" y1="5" x2="28" y2="23" gradientUnits="userSpaceOnUse">
          {connected ? (
            <>
              <stop offset="0%" style={{ stopColor: 'var(--accent-grad-from, #60A5FA)' }} />
              <stop offset="55%" style={{ stopColor: 'var(--accent-core, #6366F1)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--accent-btn-bottom, #4F46E5)' }} />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#475569" />
              <stop offset="100%" stopColor="#1E293B" />
            </>
          )}
        </linearGradient>
        <linearGradient id={`${uid}-frame`} x1="3" y1="4" x2="29" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#CBD5E1" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#64748B" stopOpacity="0.72" />
        </linearGradient>
      </defs>
      {/* Monitor / Laptop lid */}
      <rect x="4" y="5.5" width="24" height="17" rx="3.2" fill={`url(#${uid}-frame)`} />
      <rect x="5.6" y="7.1" width="20.8" height="13.8" rx="2.1" fill={`url(#${uid}-scr)`} />
      {/* Subtle diagonal glass sheen */}
      <path
        d="M5.6 9.2C5.6 8 6.5 7.1 7.7 7.1H17L5.6 18.2V9.2Z"
        fill="#FFFFFF"
        fillOpacity={connected ? '0.18' : '0.07'}
      />
      {/* Minimalist base */}
      <rect x="1.8" y="23.8" width="28.4" height="2.6" rx="1.3" fill={`url(#${uid}-frame)`} />
      <rect x="12.5" y="24.5" width="7" height="1.1" rx="0.55" fill="#FFFFFF" fillOpacity="0.45" />
    </svg>
  );
};

export const MiniHomeIllustration: React.FC<{
  kind: 'volume' | 'muted' | 'brightness' | 'lock' | 'ring';
  size?: number;
  className?: string;
}> = ({ kind, size = 18, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  const s = { width: size, height: size };
  switch (kind) {
    case 'volume':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-v`} x1="3" y1="6" x2="16" y2="18" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: 'var(--accent-grad-from, #93C5FD)' }} />
              <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #4F46E5)' }} />
            </linearGradient>
          </defs>
          <path d="M4.5 9.5h3l4.6-3.7a.9.9 0 0 1 1.45.7v11a.9.9 0 0 1-1.45.7L7.5 14.5h-3A1.3 1.3 0 0 1 3.2 13.2v-2.4A1.3 1.3 0 0 1 4.5 9.5Z" fill={`url(#${uid}-v)`} />
          <path d="M16.5 9.3a3.8 3.8 0 0 1 0 5.4" stroke="currentColor" strokeOpacity="0.7" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M19.1 7.1a6.9 6.9 0 0 1 0 9.8" stroke="currentColor" strokeOpacity="0.38" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'muted':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M4.5 9.5h3l4.6-3.7a.9.9 0 0 1 1.45.7v11a.9.9 0 0 1-1.45.7L7.5 14.5h-3A1.3 1.3 0 0 1 3.2 13.2v-2.4A1.3 1.3 0 0 1 4.5 9.5Z" fill="currentColor" fillOpacity="0.45" />
          <path d="M16.2 9.8l4.4 4.4M20.6 9.8l-4.4 4.4" stroke="#F87171" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'brightness':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-b`} x1="7" y1="7" x2="17" y2="17" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: 'var(--accent-grad-from, #FDE047)' }} />
              <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #F59E0B)' }} />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="4.4" fill={`url(#${uid}-b)`} />
          <path d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5" stroke="currentColor" strokeOpacity="0.58" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M8.5 10.5V8a3.5 3.5 0 1 1 7 0v2.5" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2" strokeLinecap="round" />
          <rect x="5.4" y="10.2" width="13.2" height="10" rx="2.8" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.4" />
          <circle cx="12" cy="15.1" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'ring':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M12 3.6a5.6 5.6 0 0 0-5.6 5.6v3.2L4.9 15a.9.9 0 0 0 .78 1.35h12.64a.9.9 0 0 0 .78-1.35l-1.5-2.6V9.2A5.6 5.6 0 0 0 12 3.6Z" fill="currentColor" fillOpacity="0.88" />
          <path d="M9.8 18.2a2.3 2.3 0 0 0 4.4 0" stroke="currentColor" strokeOpacity="0.68" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
  }
};

export type MinimalPageGlyphKind =
  | 'palette'
  | 'motion'
  | 'permissions'
  | 'security'
  | 'camera'
  | 'media'
  | 'bell'
  | 'unlock'
  | 'typing'
  | 'unicode'
  | 'standby'
  | 'shield'
  | 'speaker'
  | 'mic'
  | 'mixer'
  | 'output'
  | 'relay'
  | 'browserCache'
  | 'appCache'
  | 'tempTrash'
  | 'shaderChip'
  | 'ramBolt'
  | 'ramCard'
  | 'storageCard'
  | 'copy'
  | 'check'
  | 'trash'
  | 'send'
  | 'refresh'
  | 'search'
  | 'plus'
  | 'play'
  | 'download'
  | 'upload'
  | 'link'
  | 'external'
  | 'folder'
  | 'mirror'
  | 'pip'
  | 'clipboard'
  | 'handoff'
  | 'otp'
  | 'wifi'
  | 'lock'
  | 'apps'
  | 'smartphone'
  | 'monitor'
  | 'unlink'
  | 'disconnect'
  | 'key'
  | 'reorder'
  | 'gridLayout'
  | 'listLayout'
  | 'reset'
  | 'torch'
  | 'dnd'
  | 'bluetooth'
  | 'airplane'
  | 'batterySaver'
  | 'ring'
  | 'vibrate'
  | 'silent'
  | 'cpu'
  | 'activity'
  | 'speed'
  | 'chat'
  | 'scanQr'
  | 'pin'
  | 'info';

/**
 * Meaningful minimalist theme-matched 2.5D page glyphs (distinct from sidebar FluentIcon set).
 * - `tone="theme"` (default): rich theme accent gradient + frosted secondary planes.
 * - `tone="light"`: crisp white-to-frosted-white for icons seated inside filled buttons & sliders.
 * - `tone="muted"`: calm neutral gray for inactive/off quick-action tiles.
 * - Submenu items (`sub={true}`) use a slightly deeper, shifted sister tone at calmer opacity.
 */
export const MinimalPageGlyph: React.FC<{
  kind: MinimalPageGlyphKind;
  size?: number;
  sub?: boolean;
  tone?: 'theme' | 'light' | 'muted';
  className?: string;
}> = ({ kind, size = 26, sub = false, tone = 'theme', className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  const s = { width: size, height: size };
  const toneClass =
    tone === 'light'
      ? ''
      : tone === 'muted'
        ? 'opacity-70'
        : sub
          ? 'opacity-80'
          : '';
  const gradDef = (
    <defs>
      <linearGradient id={`${uid}-g`} x1="2.5" y1="2.5" x2="21.5" y2="21.5" gradientUnits="userSpaceOnUse">
        {tone === 'light' ? (
          <>
            <stop stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="1" stopColor="#E2E8F0" stopOpacity="0.82" />
          </>
        ) : tone === 'muted' ? (
          <>
            <stop stopColor="#A1A1AA" stopOpacity="0.85" />
            <stop offset="1" stopColor="#71717A" stopOpacity="0.72" />
          </>
        ) : sub ? (
          <>
            <stop style={{ stopColor: 'color-mix(in srgb, var(--accent-core, #60A5FA) 58%, #94A3B8 42%)' }} />
            <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--accent-btn-bottom, #384778) 62%, #1E293B 38%)' }} />
          </>
        ) : (
          <>
            <stop style={{ stopColor: 'var(--accent-grad-from, #8ea5e6)' }} />
            <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #384778)' }} />
          </>
        )}
      </linearGradient>
      <linearGradient id={`${uid}-soft`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
        {tone === 'light' ? (
          <>
            <stop stopColor="#FFFFFF" stopOpacity="0.72" />
            <stop offset="1" stopColor="#CBD5E1" stopOpacity="0.48" />
          </>
        ) : tone === 'muted' ? (
          <>
            <stop stopColor="#A1A1AA" stopOpacity="0.48" />
            <stop offset="1" stopColor="#52525B" stopOpacity="0.34" />
          </>
        ) : (
          <>
            <stop stopColor="#E2E8F0" stopOpacity={sub ? '0.52' : '0.68'} />
            <stop offset="1" stopColor="#64748B" stopOpacity={sub ? '0.32' : '0.42'} />
          </>
        )}
      </linearGradient>
    </defs>
  );

  switch (kind) {
    case 'palette':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          {/* Layered swatch fan + artist palette */}
          <rect x="3" y="5.5" width="9" height="13.5" rx="2.8" transform="rotate(-12 7.5 12.2)" fill={`url(#${uid}-soft)`} />
          <rect x="8.2" y="4.2" width="10.5" height="14.8" rx="3.2" fill={`url(#${uid}-g)`} />
          <circle cx="13.5" cy="9.2" r="1.5" fill="#FFFFFF" fillOpacity="0.88" />
          <circle cx="13.5" cy="14.2" r="2.1" fill="#FFFFFF" fillOpacity="0.28" />
        </svg>
      );
    case 'motion':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          {/* Flowing kinetic curve + leading orb */}
          <path d="M3.2 16.5c2.4-6.4 6.2-9 11.4-7.5" stroke={`url(#${uid}-soft)`} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M5.8 18.8c3-4.6 6.4-6.4 10.6-5.2" stroke={`url(#${uid}-soft)`} strokeOpacity="0.65" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16.8" cy="10.4" r="4.4" fill={`url(#${uid}-g)`} />
          <circle cx="15.6" cy="9.2" r="1.3" fill="#FFFFFF" fillOpacity="0.45" />
        </svg>
      );
    case 'permissions':
    case 'shield':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 2.4 4.2 5.6v5.6c0 4.9 3.3 8.8 7.8 10.4 4.5-1.6 7.8-5.5 7.8-10.4V5.6L12 2.4Z" fill={`url(#${uid}-g)`} fillOpacity="0.88" />
          <path d="M12 2.4 4.2 5.6v5.6c0 4.9 3.3 8.8 7.8 10.4V2.4Z" fill="#FFFFFF" fillOpacity="0.1" />
          <path d="M8.8 12.1 11 14.3l4.3-4.4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'security':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M8.2 10.5V7.8a3.8 3.8 0 1 1 7.6 0v2.7" stroke={`url(#${uid}-soft)`} strokeWidth="2.3" strokeLinecap="round" />
          <rect x="4.6" y="10" width="14.8" height="11.2" rx="3.4" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="14.8" r="1.6" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="11.2" y="15.8" width="1.6" height="2.6" rx="0.8" fill="#FFFFFF" fillOpacity="0.82" />
        </svg>
      );
    case 'camera':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M8.6 5.4h6.8l1.4 2.2H19a2.4 2.4 0 0 1 2.4 2.4v7.6A2.4 2.4 0 0 1 19 20H5a2.4 2.4 0 0 1-2.4-2.4V10A2.4 2.4 0 0 1 5 7.6h2.2l1.4-2.2Z" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="13.6" r="3.4" fill="#0F172A" fillOpacity="0.45" />
          <circle cx="12" cy="13.6" r="2" fill="#FFFFFF" fillOpacity="0.72" />
        </svg>
      );
    case 'media':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3" y="4.5" width="18" height="15" rx="3.2" fill={`url(#${uid}-g)`} />
          <circle cx="8.6" cy="9.6" r="1.7" fill="#FFFFFF" fillOpacity="0.85" />
          <path d="M5.4 17.5 10 12.6l3 2.8 2.4-2.3 3.2 4.4H5.4Z" fill="#FFFFFF" fillOpacity="0.62" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 3.2a5.8 5.8 0 0 0-5.8 5.8v3.3l-1.5 2.7a.9.9 0 0 0 .78 1.35h13.04a.9.9 0 0 0 .78-1.35l-1.5-2.7V9A5.8 5.8 0 0 0 12 3.2Z" fill={`url(#${uid}-g)`} />
          <path d="M9.6 18.2a2.5 2.5 0 0 0 4.8 0" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'unlock':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M8.5 10.4V7.5a3.5 3.5 0 0 1 6.7-1.4" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
          <rect x="4.8" y="10.2" width="14.4" height="10.6" rx="3" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="15.4" r="1.6" fill="#FFFFFF" fillOpacity="0.88" />
        </svg>
      );
    case 'typing':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="2.2" y="5.6" width="19.6" height="12.8" rx="3.2" fill={`url(#${uid}-g)`} />
          <rect x="5.2" y="8.8" width="2.4" height="2" rx="0.65" fill="#FFFFFF" fillOpacity="0.85" />
          <rect x="8.8" y="8.8" width="2.4" height="2" rx="0.65" fill="#FFFFFF" fillOpacity="0.85" />
          <rect x="12.4" y="8.8" width="2.4" height="2" rx="0.65" fill="#FFFFFF" fillOpacity="0.85" />
          <rect x="16" y="8.8" width="2.8" height="2" rx="0.65" fill="#FFFFFF" fillOpacity="0.72" />
          <rect x="7" y="12.8" width="10" height="2.2" rx="1.1" fill="#FFFFFF" fillOpacity="0.92" />
        </svg>
      );
    case 'unicode':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="2.6" y="3.8" width="11.6" height="11.6" rx="3" fill={`url(#${uid}-g)`} />
          <path d="M6.3 11.7 8.4 7l2.1 4.7M7 10.3h2.8" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="10.2" y="9" width="11.2" height="11.2" rx="3" fill={`url(#${uid}-soft)`} />
          <path d="M17.6 13.4c-.7-.5-1.9-.5-2.4.3-.4.6 0 1.4.8 1.5l1.6.1c-1.4.4-2.5 1.3-2.5 2.4" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.45" strokeLinecap="round" />
        </svg>
      );
    case 'standby':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.2" y="4.2" width="17.6" height="12.4" rx="3" fill={`url(#${uid}-g)`} />
          <rect x="5" y="6" width="14" height="8.8" rx="1.6" fill="#0F172A" fillOpacity="0.34" />
          <circle cx="12" cy="10.4" r="1.8" fill="#FFFFFF" fillOpacity="0.88" />
          <rect x="8" y="18.2" width="8" height="1.9" rx="0.95" fill={`url(#${uid}-soft)`} />
        </svg>
      );
    case 'speaker':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4 9.2h3.4l5-4a1 1 0 0 1 1.6.8v12a1 1 0 0 1-1.6.8l-5-4H4a1.4 1.4 0 0 1-1.4-1.4v-2.8A1.4 1.4 0 0 1 4 9.2Z" fill={`url(#${uid}-g)`} />
          <path d="M16.6 9a4.2 4.2 0 0 1 0 6" stroke={`url(#${uid}-soft)`} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M19.4 6.6a7.6 7.6 0 0 1 0 10.8" stroke={`url(#${uid}-soft)`} strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="8.2" y="3" width="7.6" height="11.2" rx="3.8" fill={`url(#${uid}-g)`} />
          <path d="M5.8 11.4a6.2 6.2 0 0 0 12.4 0M12 17.6v3.1M9 20.7h6" stroke={`url(#${uid}-soft)`} strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'mixer':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="4.2" y="3.8" width="3.6" height="16.4" rx="1.8" fill={`url(#${uid}-soft)`} fillOpacity="0.45" />
          <rect x="4.2" y="10.2" width="3.6" height="10" rx="1.8" fill={`url(#${uid}-g)`} />
          <rect x="10.2" y="3.8" width="3.6" height="16.4" rx="1.8" fill={`url(#${uid}-soft)`} fillOpacity="0.45" />
          <rect x="10.2" y="6.8" width="3.6" height="13.4" rx="1.8" fill={`url(#${uid}-g)`} />
          <rect x="16.2" y="3.8" width="3.6" height="16.4" rx="1.8" fill={`url(#${uid}-soft)`} fillOpacity="0.45" />
          <rect x="16.2" y="12.8" width="3.6" height="7.4" rx="1.8" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'output':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="5" y="2.8" width="14" height="18.4" rx="3.4" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="7.6" r="1.4" fill="#FFFFFF" fillOpacity="0.75" />
          <circle cx="12" cy="14.6" r="3.6" fill="#0F172A" fillOpacity="0.4" />
          <circle cx="12" cy="14.6" r="1.5" fill="#FFFFFF" fillOpacity="0.86" />
        </svg>
      );
    case 'relay':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <circle cx="12" cy="12" r="3.1" fill={`url(#${uid}-g)`} />
          <path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8" stroke={`url(#${uid}-g)`} strokeWidth="2" strokeLinecap="round" />
          <path d="M5 5a9.9 9.9 0 0 0 0 14M19 5a9.9 9.9 0 0 1 0 14" stroke={`url(#${uid}-soft)`} strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'browserCache':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 3.8 3 8.4 12 13l9-4.6L12 3.8Z" fill={`url(#${uid}-g)`} />
          <path d="M3.8 12.6 12 16.8l8.2-4.2" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3.8 16.2 12 20.4l8.2-4.2" stroke={`url(#${uid}-soft)`} strokeOpacity="0.6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'appCache':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4.6 7v10c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3V7H4.6Z" fill={`url(#${uid}-soft)`} />
          <ellipse cx="12" cy="7" rx="7.4" ry="3" fill={`url(#${uid}-g)`} />
          <path d="M4.6 12c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.3" />
        </svg>
      );
    case 'tempTrash':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4.5 6.8h15M9.2 4h5.6" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" />
          <path d="M6.4 7.4h11.2l-.9 11.4a2.1 2.1 0 0 1-2.1 2H9.4a2.1 2.1 0 0 1-2.1-2L6.4 7.4Z" fill={`url(#${uid}-g)`} />
          <path d="M10.2 11v5.6M13.8 11v5.6" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'shaderChip':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M9.4 2.8v2.6M14.6 2.8v2.6M9.4 18.6v2.6M14.6 18.6v2.6M2.8 9.4h2.6M2.8 14.6h2.6M18.6 9.4h2.6M18.6 14.6h2.6" stroke={`url(#${uid}-soft)`} strokeWidth="1.8" strokeLinecap="round" />
          <rect x="5.4" y="5.4" width="13.2" height="13.2" rx="3" fill={`url(#${uid}-g)`} />
          <rect x="9" y="9" width="6" height="6" rx="1.4" fill="#FFFFFF" fillOpacity="0.32" />
        </svg>
      );
    case 'ramBolt':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M13.5 2.8 5 13.2h5.8l-1.2 8 9.4-10.8h-5.8l.3-7.6Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'ramCard':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="2.8" y="6.6" width="18.4" height="9.8" rx="2.6" fill={`url(#${uid}-g)`} />
          <rect x="5.8" y="9.5" width="3.1" height="4" rx="0.9" fill="#FFFFFF" fillOpacity="0.72" />
          <rect x="10.45" y="9.5" width="3.1" height="4" rx="0.9" fill="#FFFFFF" fillOpacity="0.72" />
          <rect x="15.1" y="9.5" width="3.1" height="4" rx="0.9" fill="#FFFFFF" fillOpacity="0.72" />
          <path d="M6.4 16.8v2.4M10.1 16.8v2.4M13.9 16.8v2.4M17.6 16.8v2.4" stroke={`url(#${uid}-soft)`} strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'storageCard':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3" y="4.8" width="18" height="14.4" rx="3.4" fill={`url(#${uid}-g)`} />
          <path d="M3 13.6h18" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.4" />
          <circle cx="16.8" cy="16.4" r="1.4" fill="#FFFFFF" fillOpacity="0.88" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="4" y="3.5" width="11.5" height="13.5" rx="2.6" fill={`url(#${uid}-soft)`} />
          <rect x="8.5" y="7" width="11.5" height="13.5" rx="2.6" fill={`url(#${uid}-g)`} />
          <path d="M11.6 11.4h5.3M11.6 14.6h3.6" stroke="#FFFFFF" strokeOpacity="0.8" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'check':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <circle cx="12" cy="12" r="9.2" fill={`url(#${uid}-g)`} />
          <path d="m8.2 12.2 2.6 2.6 5.2-5.4" stroke="#FFFFFF" strokeOpacity="0.94" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'trash':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4.5 6.8h15M9.2 4h5.6" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" />
          <path d="M6.4 7.4h11.2l-.9 11.4a2.1 2.1 0 0 1-2.1 2H9.4a2.1 2.1 0 0 1-2.1-2L6.4 7.4Z" fill={`url(#${uid}-g)`} />
          <path d="M10.2 11v5.6M13.8 11v5.6" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'send':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M3.4 5.2 20.6 12 3.4 18.8l2.8-6.1 7.6-.7-7.6-.7L3.4 5.2Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M19.2 12a7.2 7.2 0 1 1-2.1-5.1" stroke={`url(#${uid}-g)`} strokeWidth="2.3" strokeLinecap="round" />
          <path d="M14.4 7h4.8V2.2" fill={`url(#${uid}-soft)`} stroke={`url(#${uid}-g)`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'search':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <circle cx="10.5" cy="10.5" r="6.4" stroke={`url(#${uid}-g)`} strokeWidth="2.3" />
          <path d="m15.4 15.4 4.8 4.8" stroke={`url(#${uid}-soft)`} strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.4" y="3.4" width="17.2" height="17.2" rx="5.2" fill={`url(#${uid}-g)`} />
          <path d="M12 7.8v8.4M7.8 12h8.4" stroke="#FFFFFF" strokeOpacity="0.92" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'play':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M6.4 4.9c0-1 1.1-1.6 1.9-1.1l11.2 7.1a1.3 1.3 0 0 1 0 2.2L8.3 20.2c-.8.5-1.9-.1-1.9-1.1V4.9Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'download':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="4" y="16.4" width="16" height="3.6" rx="1.8" fill={`url(#${uid}-soft)`} />
          <path d="M12 4v9.6m0 0-3.6-3.6M12 13.6l3.6-3.6" stroke={`url(#${uid}-g)`} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'upload':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="4" y="16.4" width="16" height="3.6" rx="1.8" fill={`url(#${uid}-soft)`} />
          <path d="M12 14V4.4m0 0L8.4 8M12 4.4 15.6 8" stroke={`url(#${uid}-g)`} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'link':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M9.8 14.2 14.2 9.8" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
          <path d="m12.8 7.2 1.8-1.8a3.8 3.8 0 0 1 5.4 5.4l-1.8 1.8M11.2 16.8l-1.8 1.8a3.8 3.8 0 0 1-5.4-5.4l1.8-1.8" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'external':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.8" y="6.8" width="13.4" height="13.4" rx="3" fill={`url(#${uid}-soft)`} />
          <path d="M13 4h7v7M11 13l9-9" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'folder':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M3 7a2.6 2.6 0 0 1 2.6-2.6h4.2l2.1 2.2h6.5A2.6 2.6 0 0 1 21 9.2v8.2a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 17.4V7Z" fill={`url(#${uid}-soft)`} />
          <rect x="3" y="8.8" width="18" height="11.2" rx="2.6" fill={`url(#${uid}-g)`} />
          <path d="M7.5 13.4h9" stroke="#FFFFFF" strokeOpacity="0.52" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'mirror':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="2.6" y="4.2" width="14.2" height="10.4" rx="2.5" fill={`url(#${uid}-soft)`} />
          <path d="M7.4 17.4h4.6" stroke={`url(#${uid}-soft)`} strokeWidth="1.9" strokeLinecap="round" />
          <rect x="13.4" y="8.2" width="8" height="12.2" rx="2.2" fill={`url(#${uid}-g)`} />
          <path d="M16.2 18.2h2.4" stroke="#FFFFFF" strokeOpacity="0.82" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'pip':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="2.8" y="4.4" width="18.4" height="14.8" rx="3" fill={`url(#${uid}-soft)`} />
          <rect x="11.2" y="10.6" width="8.6" height="7" rx="1.9" fill={`url(#${uid}-g)`} />
          <path d="m14.6 12.6 2.6 1.5-2.6 1.5v-3Z" fill="#FFFFFF" fillOpacity="0.9" />
        </svg>
      );
    case 'clipboard':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="5" y="4.8" width="14" height="16.2" rx="3" fill={`url(#${uid}-g)`} />
          <rect x="8.6" y="2.8" width="6.8" height="3.6" rx="1.4" fill={`url(#${uid}-soft)`} />
          <path d="M8.6 11.4h6.8M8.6 14.8h4.8" stroke="#FFFFFF" strokeOpacity="0.78" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'handoff':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M13.6 2.8 5.2 13.4h6l-1.3 7.8 9-10.8h-6l.7-7.6Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'otp':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 2.8 4.4 6v5.6c0 4.8 3.2 8.7 7.6 10 4.4-1.3 7.6-5.2 7.6-10V6L12 2.8Z" fill={`url(#${uid}-g)`} />
          <circle cx="9.2" cy="12" r="1.2" fill="#FFFFFF" fillOpacity="0.9" />
          <circle cx="12" cy="12" r="1.2" fill="#FFFFFF" fillOpacity="0.9" />
          <circle cx="14.8" cy="12" r="1.2" fill="#FFFFFF" fillOpacity="0.9" />
        </svg>
      );
    case 'wifi':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M3.2 9.4a13 13 0 0 1 17.6 0" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M6.4 13a8.5 8.5 0 0 1 11.2 0" stroke={`url(#${uid}-g)`} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="17.8" r="2.2" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'lock':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M8.2 10.6V7.8a3.8 3.8 0 0 1 7.6 0v2.8" stroke={`url(#${uid}-soft)`} strokeWidth="2.2" strokeLinecap="round" />
          <rect x="4.8" y="10.2" width="14.4" height="10.8" rx="3" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="15.4" r="1.6" fill="#FFFFFF" fillOpacity="0.88" />
        </svg>
      );
    case 'apps':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.5" y="3.5" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-g)`} />
          <rect x="13.1" y="3.5" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-soft)`} />
          <rect x="3.5" y="13.1" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-soft)`} />
          <rect x="13.1" y="13.1" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'smartphone':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="6.4" y="2.8" width="11.2" height="18.4" rx="2.8" fill={`url(#${uid}-g)`} />
          <path d="M10.2 18.2h3.6" stroke="#FFFFFF" strokeOpacity="0.84" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'monitor':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3" y="4" width="18" height="12.4" rx="2.8" fill={`url(#${uid}-g)`} />
          <path d="M8.6 19.6h6.8M12 16.4v3.2" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'unlink':
    case 'disconnect':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M10.5 4.2H6.8A2.8 2.8 0 0 0 4 7v10a2.8 2.8 0 0 0 2.8 2.8h3.7" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M15.4 8.2 19.6 12l-4.2 3.8M19.2 12H9.6" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'key':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <circle cx="8.6" cy="12" r="4.6" fill={`url(#${uid}-g)`} />
          <circle cx="8.6" cy="12" r="1.6" fill="#0F172A" fillOpacity="0.45" />
          <path d="M13 12h7.6M17.6 12v3M20.2 12v2.2" stroke={`url(#${uid}-soft)`} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'reorder':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="4" y="5.4" width="16" height="2.8" rx="1.4" fill={`url(#${uid}-soft)`} />
          <rect x="4" y="10.6" width="16" height="2.8" rx="1.4" fill={`url(#${uid}-g)`} />
          <rect x="4" y="15.8" width="16" height="2.8" rx="1.4" fill={`url(#${uid}-soft)`} />
        </svg>
      );
    case 'gridLayout':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.4" y="3.4" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-g)`} />
          <rect x="13.2" y="3.4" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-soft)`} />
          <rect x="3.4" y="13.2" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-soft)`} />
          <rect x="13.2" y="13.2" width="7.4" height="7.4" rx="2.2" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'listLayout':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="3.4" y="4.2" width="17.2" height="4.2" rx="1.8" fill={`url(#${uid}-g)`} />
          <rect x="3.4" y="9.9" width="17.2" height="4.2" rx="1.8" fill={`url(#${uid}-soft)`} />
          <rect x="3.4" y="15.6" width="17.2" height="4.2" rx="1.8" fill={`url(#${uid}-g)`} fillOpacity="0.82" />
        </svg>
      );
    case 'reset':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M5 12a7 7 0 1 0 2.1-5" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M4.8 4.4V8.8H9.2" stroke={`url(#${uid}-soft)`} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'torch':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M7.4 3.4h9.2v2.4l-2.1 2.8v11a1.8 1.8 0 0 1-1.8 1.8h-1.4a1.8 1.8 0 0 1-1.8-1.8v-11L7.4 5.8V3.4Z" fill={`url(#${uid}-g)`} />
          <rect x="10.8" y="11" width="2.4" height="4.2" rx="1.2" fill="#FFFFFF" fillOpacity="0.85" />
        </svg>
      );
    case 'dnd':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M19.2 14.8A7.6 7.6 0 0 1 9.2 4.8a7.8 7.8 0 1 0 10 10Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'bluetooth':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="m7.2 7.4 9.6 9.2-4.8 4.2V3.2l4.8 4.2-9.6 9.2" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'airplane':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 3.2c.9 0 1.6.7 1.6 1.6v4.6l6.2 3.6v2.1l-6.2-1.8v4.3l2.2 1.6v1.6L12 19.6l-3.8 1.2v-1.6l2.2-1.6v-4.3l-6.2 1.8V13l6.2-3.6V4.8c0-.9.7-1.6 1.6-1.6Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'batterySaver':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="6.5" y="4.8" width="11" height="16.4" rx="2.8" fill={`url(#${uid}-soft)`} />
          <rect x="9.6" y="2.6" width="4.8" height="2.2" rx="1" fill={`url(#${uid}-g)`} />
          <path d="M12.6 8.4 9.4 13.4h2.6l-.6 4.2 3.2-5h-2.6l.6-4.2Z" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'ring':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 3.6a5.6 5.6 0 0 0-5.6 5.6v3.2L4.9 15a.9.9 0 0 0 .78 1.35h12.64a.9.9 0 0 0 .78-1.35l-1.5-2.6V9.2A5.6 5.6 0 0 0 12 3.6Z" fill={`url(#${uid}-g)`} />
          <path d="M9.6 18.2a2.5 2.5 0 0 0 4.8 0" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'vibrate':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="7.8" y="4.4" width="8.4" height="15.2" rx="2.2" fill={`url(#${uid}-g)`} />
          <path d="M4.6 8.2v7.6M19.4 8.2v7.6" stroke={`url(#${uid}-soft)`} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'silent':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M12 3.8a5.4 5.4 0 0 0-5.4 5.4v3.1L5.2 14.8a.9.9 0 0 0 .78 1.35h12.04a.9.9 0 0 0 .78-1.35l-1.4-2.5V9.2A5.4 5.4 0 0 0 12 3.8Z" fill={`url(#${uid}-soft)`} />
          <path d="M4.2 4.2 19.8 19.8" stroke={`url(#${uid}-g)`} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'cpu':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <rect x="5.6" y="5.6" width="12.8" height="12.8" rx="3" fill={`url(#${uid}-g)`} />
          <rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.4" fill="#FFFFFF" fillOpacity="0.45" />
          <path d="M9.5 3v2.4M14.5 3v2.4M9.5 18.6V21M14.5 18.6V21M3 9.5h2.4M3 14.5h2.4M18.6 9.5H21M18.6 14.5H21" stroke={`url(#${uid}-soft)`} strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M3 12.8h4.2l2.4-6.4 4.2 11.2 2.8-6.4H21" stroke={`url(#${uid}-g)`} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'speed':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4.2 16.8a8.4 8.4 0 1 1 15.6 0" stroke={`url(#${uid}-soft)`} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M12 14.8 16.4 9.6" stroke={`url(#${uid}-g)`} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="15.2" r="2.1" fill={`url(#${uid}-g)`} />
        </svg>
      );
    case 'chat':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4 6.6A3.2 3.2 0 0 1 7.2 3.4h9.6A3.2 3.2 0 0 1 20 6.6v7.6a3.2 3.2 0 0 1-3.2 3.2H9.6L5 20.6v-3.2A3 3 0 0 1 4 14.2V6.6Z" fill={`url(#${uid}-g)`} />
          <path d="M8.4 9.2h7.2M8.4 12.4h4.8" stroke="#FFFFFF" strokeOpacity="0.82" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'scanQr':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M4 8V5.6A1.6 1.6 0 0 1 5.6 4H8M16 4h2.4A1.6 1.6 0 0 1 20 5.6V8M20 16v2.4a1.6 1.6 0 0 1-1.6 1.6H16M8 20H5.6A1.6 1.6 0 0 1 4 18.4V16" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
          <rect x="7.4" y="7.4" width="3.8" height="3.8" rx="1" fill={`url(#${uid}-g)`} />
          <rect x="12.8" y="7.4" width="3.8" height="3.8" rx="1" fill={`url(#${uid}-g)`} />
          <rect x="7.4" y="12.8" width="3.8" height="3.8" rx="1" fill={`url(#${uid}-g)`} />
          <rect x="13.2" y="13.2" width="3.4" height="3.4" rx="1" fill={`url(#${uid}-soft)`} />
        </svg>
      );
    case 'pin':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <path d="M8 4.4h8l-1.4 5.4 2.8 2.8v1.8H6.6v-1.8l2.8-2.8L8 4.4Z" fill={`url(#${uid}-g)`} />
          <path d="M12 14.4V20.6" stroke={`url(#${uid}-soft)`} strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'info':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${toneClass} ${className}`} aria-hidden="true">
          {gradDef}
          <circle cx="12" cy="12" r="8.8" fill={`url(#${uid}-g)`} />
          <circle cx="12" cy="8.2" r="1.25" fill="#FFFFFF" fillOpacity="0.92" />
          <path d="M12 11.4v4.8" stroke="#FFFFFF" strokeOpacity="0.92" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
  }
};

/**
 * Borderless vertical animated Battery illustration (matches Phone/PC 2.5D illustrations):
 * Displays vertical charge level with gentle animated liquid wave + charging bolt when plugged in.
 */
export const VerticalBatteryIllustration: React.FC<{
  percent: number | null;
  charging?: boolean;
  height?: number;
  className?: string;
}> = ({ percent, charging = false, height = 36, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  const clamped = percent !== null ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
  const fillH = Math.max(0, (clamped / 100) * 24);
  const fillY = 30.5 - fillH;
  const isLow = percent !== null && clamped <= 20 && !charging;
  const width = Math.round(height * 0.72);

  return (
    <div
      className={`inline-flex items-center gap-1.5 select-none ${className}`}
      title={percent !== null ? `${clamped}%${charging ? ' · Charging' : ''}` : 'Battery'}
    >
      <svg width={width} height={height} viewBox="0 0 26 36" fill="none" aria-hidden="true" className="shrink-0">
        <defs>
          <linearGradient id={`${uid}-body`} x1="3" y1="5" x2="23" y2="33" gradientUnits="userSpaceOnUse">
            <stop stopColor="rgba(255,255,255,0.16)" />
            <stop offset="1" stopColor="rgba(255,255,255,0.05)" />
          </linearGradient>
          <linearGradient id={`${uid}-fill`} x1="13" y1="6" x2="13" y2="32" gradientUnits="userSpaceOnUse">
            {charging ? (
              <>
                <stop stopColor="#4ADE80" />
                <stop offset="1" stopColor="#16A34A" />
              </>
            ) : isLow ? (
              <>
                <stop stopColor="#F59E0B" />
                <stop offset="1" stopColor="#DC2626" />
              </>
            ) : (
              <>
                <stop style={{ stopColor: 'var(--accent-grad-from, #8BA6E9)' }} />
                <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #4E66AA)' }} />
              </>
            )}
          </linearGradient>
          <clipPath id={`${uid}-clip`}>
            <rect x="4.5" y="6.5" width="17" height="24" rx="4" />
          </clipPath>
        </defs>

        {/* Battery terminal cap */}
        <rect x="9.2" y="1.8" width="7.6" height="2.8" rx="1.4" fill="currentColor" fillOpacity="0.38" />

        {/* Sleek vertical body shell (no outer box) */}
        <rect
          x="3.2"
          y="5.2"
          width="19.6"
          height="26.6"
          rx="5.2"
          fill={`url(#${uid}-body)`}
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="1.2"
        />

        {/* Animated liquid charge wave clipped inside body */}
        {percent !== null && clamped > 0 && (
          <g clipPath={`url(#${uid}-clip)`}>
            <rect
              x="4.5"
              y={fillY}
              width="17"
              height={fillH + 2}
              fill={`url(#${uid}-fill)`}
              fillOpacity="0.92"
            />
            <path
              d={`M 0 ${fillY} Q 6.5 ${fillY - 2.2} 13 ${fillY} T 26 ${fillY} T 39 ${fillY} L 39 34 L 0 34 Z`}
              fill="#FFFFFF"
              fillOpacity={charging ? '0.24' : '0.14'}
            >
              <animateTransform
                attributeName="transform"
                type="translate"
                from="0 0"
                to="-13 0"
                dur={charging ? '1.8s' : '3.4s'}
                repeatCount="indefinite"
              />
            </path>
          </g>
        )}

        {/* Charging bolt or crisp highlight */}
        {charging && (
          <path
            d="M13.8 11.4 9.8 18.6h3.1l-.7 5 4-7.2h-3.1l.7-5Z"
            fill="#FFFFFF"
            fillOpacity="0.95"
          />
        )}
      </svg>

      {percent !== null && (
        <span className="font-mono text-[12px] font-semibold tabular-nums text-[var(--text-primary)]/90">
          {clamped}%
        </span>
      )}
    </div>
  );
};

/**
 * Automatic Full-Website Illustration Icon switch:
 * Renders `<MinimalPageGlyph>` when `illustrationMode && illustrationScope === 'all'`,
 * otherwise renders the fallback Lucide icon.
 */
export const ThemedIcon: React.FC<{
  kind: MinimalPageGlyphKind;
  fallback: React.ReactNode;
  size?: number;
  sub?: boolean;
  tone?: 'theme' | 'light' | 'muted';
  className?: string;
}> = ({ kind, fallback, size = 18, sub = false, tone = 'theme', className = '' }) => {
  const { illustrationMode, illustrationScope } = useAppPreferences();
  if (illustrationMode && illustrationScope === 'all') {
    return <MinimalPageGlyph kind={kind} size={size} sub={sub} tone={tone} className={className} />;
  }
  return <>{fallback}</>;
};

export const FluentIcon: React.FC<FluentIconProps> = ({ id, size = 20, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');
  const s = { width: size, height: size };

  switch (id) {
    case 'connect':
    case 'home':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-roof`} x1="2.5" y1="3" x2="21.5" y2="13" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: 'var(--accent-grad-from, #8ea5e6)' }} />
              <stop offset="1" style={{ stopColor: 'var(--accent-btn-top, #5064a1)' }} />
            </linearGradient>
            <linearGradient id={`${uid}-body`} x1="5" y1="9" x2="19" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#E2E8F0" stopOpacity="0.95" />
              <stop offset="1" stopColor="#94A3B8" stopOpacity="0.86" />
            </linearGradient>
          </defs>
          <path d="M5 10.6V19.2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8.6L12 4.4 5 10.6Z" fill={`url(#${uid}-body)`} />
          <path d="M9.6 21.2v-5.1a2.4 2.4 0 0 1 4.8 0v5.1H9.6Z" fill="#1E293B" fillOpacity="0.72" />
          <path d="M2.8 11.4 12 3.3l9.2 8.1a1.1 1.1 0 0 1-1.45 1.65L12 6.2l-7.75 6.85A1.1 1.1 0 0 1 2.8 11.4Z" fill={`url(#${uid}-roof)`} />
        </svg>
      );

    case 'koora':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-tv`} x1="2.2" y1="3.6" x2="21.8" y2="18.2" gradientUnits="userSpaceOnUse">
              <stop stopColor="#34D399" />
              <stop offset="1" stopColor="#059669" />
            </linearGradient>
          </defs>
          {/* Clean minimalist green TV (no ball) */}
          <rect x="2.2" y="3.8" width="19.6" height="14.2" rx="3.4" fill={`url(#${uid}-tv)`} />
          {/* TV stand */}
          <rect x="7.4" y="19.2" width="9.2" height="1.8" rx="0.9" fill="#94A3B8" fillOpacity="0.68" />
          {/* Smooth white filled play triangle in middle */}
          <path d="M9.9 7.95c0-.6.66-.96 1.17-.64l4.75 2.95c.48.3.48 1.0 0 1.3l-4.75 2.95c-.51.32-1.17-.04-1.17-.64V7.95Z" fill="#FFFFFF" />
        </svg>
      );

    case 'drop':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="3" x2="22" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#60A5FA" />
              <stop offset="1" stopColor="#2563EB" />
            </linearGradient>
          </defs>
          <path d="M12 3C6.8 3 2.5 6.7 2.5 11.2c0 2.1.9 4 2.5 5.4L4 20.8l4.4-1.8c1.1.3 2.3.5 3.6.5 5.2 0 9.5-3.7 9.5-8.3S17.2 3 12 3Z" fill={`url(#${uid}-a)`} />
          <circle cx="8.2" cy="11.3" r="1.25" fill="#EFF6FF" />
          <circle cx="12" cy="11.3" r="1.25" fill="#EFF6FF" />
          <circle cx="15.8" cy="11.3" r="1.25" fill="#EFF6FF" />
        </svg>
      );

    case 'keyboard':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="6" x2="22" y2="19" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94A3B8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
          </defs>
          <rect x="2.2" y="6" width="19.6" height="12.5" rx="3" fill={`url(#${uid}-a)`} />
          <rect x="5" y="9" width="2.2" height="2" rx="0.6" fill="#F1F5F9" />
          <rect x="8.3" y="9" width="2.2" height="2" rx="0.6" fill="#F1F5F9" />
          <rect x="11.6" y="9" width="2.2" height="2" rx="0.6" fill="#F1F5F9" />
          <rect x="14.9" y="9" width="4" height="2" rx="0.6" fill="#F1F5F9" />
          <rect x="5" y="12.5" width="3" height="2" rx="0.6" fill="#CBD5E1" />
          <rect x="9" y="12.5" width="6.2" height="2.2" rx="0.8" fill="#FFFFFF" />
          <rect x="16.2" y="12.5" width="2.7" height="2" rx="0.6" fill="#CBD5E1" />
        </svg>
      );

    case 'mirror':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="4" x2="18" y2="17" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94A3B8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
            <linearGradient id={`${uid}-b`} x1="12" y1="7.5" x2="21.5" y2="21" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: 'var(--accent-grad-from, #8ea5e6)' }} />
              <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #384778)' }} />
            </linearGradient>
          </defs>
          <rect x="2.2" y="4.2" width="15" height="11.6" rx="2.6" fill={`url(#${uid}-a)`} />
          <rect x="4" y="6" width="11.4" height="8" rx="1.4" fill="#0F172A" fillOpacity="0.35" />
          <rect x="6.5" y="17.2" width="6.4" height="1.5" rx="0.75" fill="#64748B" fillOpacity="0.8" />
          <rect x="13" y="8" width="8.8" height="13.4" rx="2.4" fill={`url(#${uid}-b)`} />
          <rect x="15.8" y="19" width="3.2" height="1" rx="0.5" fill="#FFFFFF" fillOpacity="0.72" />
        </svg>
      );

    case 'audio':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="3" y1="5" x2="17" y2="19" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94A3B8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
          </defs>
          <path d="M4 9.2h3.4l5.2-4.2a1 1 0 0 1 1.6.8v12.4a1 1 0 0 1-1.6.8l-5.2-4.2H4a1.4 1.4 0 0 1-1.4-1.4v-2.8A1.4 1.4 0 0 1 4 9.2Z" fill={`url(#${uid}-a)`} />
          <path d="M16.8 9.2a4.2 4.2 0 0 1 0 5.6" stroke="#93C5FD" strokeOpacity="0.85" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M19.3 6.8a7.4 7.4 0 0 1 0 10.4" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'apps':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <rect x="3" y="3" width="8.2" height="8.2" rx="2.4" fill="#60A5FA" />
          <rect x="12.8" y="3" width="8.2" height="8.2" rx="2.4" fill="#3B82F6" fillOpacity="0.72" />
          <rect x="3" y="12.8" width="8.2" height="8.2" rx="2.4" fill="#818CF8" fillOpacity="0.78" />
          <rect x="12.8" y="12.8" width="8.2" height="8.2" rx="2.4" fill="#38BDF8" />
        </svg>
      );

    case 'pip':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#C084FC" />
              <stop offset="1" stopColor="#7C3AED" />
            </linearGradient>
          </defs>
          <rect x="2.5" y="4.5" width="19" height="15" rx="3" fill={`url(#${uid}-a)`} fillOpacity="0.86" />
          <rect x="11.2" y="11" width="8.6" height="6.6" rx="1.8" fill="#F5F3FF" fillOpacity="0.92" />
          <path d="M14.4 13l2.6 1.3-2.6 1.3V13Z" fill="#7C3AED" />
        </svg>
      );

    case 'gallery':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FCD34D" />
              <stop offset="1" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <path d="M3 6.8A2.8 2.8 0 0 1 5.8 4h4.1l2 2.4h6.3A2.8 2.8 0 0 1 21 9.2v8.2a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 17.4V6.8Z" fill={`url(#${uid}-a)`} />
          <path d="M3 10.2h18v7.2a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 17.4v-7.2Z" fill="#FEF3C7" fillOpacity="0.28" />
          <circle cx="9" cy="13.2" r="1.5" fill="#FFFFFF" fillOpacity="0.86" />
          <path d="M6.8 18.2l3.8-3.4 2.8 2.3 2.4-2.1 2.2 3.2H6.8Z" fill="#FFFFFF" fillOpacity="0.72" />
        </svg>
      );

    case 'clipboard':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="5" y1="4" x2="19" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#5EEAD4" />
              <stop offset="1" stopColor="#0D9488" />
            </linearGradient>
          </defs>
          <rect x="4.5" y="4.5" width="15" height="17" rx="2.8" fill={`url(#${uid}-a)`} />
          <rect x="8.2" y="2.5" width="7.6" height="4" rx="1.5" fill="#CCFBF1" />
          <rect x="7.8" y="10.2" width="8.4" height="1.8" rx="0.9" fill="#FFFFFF" fillOpacity="0.9" />
          <rect x="7.8" y="13.6" width="6.2" height="1.8" rx="0.9" fill="#FFFFFF" fillOpacity="0.7" />
        </svg>
      );

    case 'handoff':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="1" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <path d="M13.6 2.5L4.8 13.1h6.1L9.6 21.5l9.6-11.2h-6.1l.5-7.8Z" fill={`url(#${uid}-a)`} />
          <path d="M13.6 2.5L8.2 13.1h2.7L13.6 2.5Z" fill="#FFFFFF" fillOpacity="0.35" />
        </svg>
      );

    case 'otp':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="4" y1="2.5" x2="20" y2="21.5" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: 'var(--accent-grad-from, #8ea5e6)' }} />
              <stop offset="1" style={{ stopColor: 'var(--accent-btn-bottom, #384778)' }} />
            </linearGradient>
          </defs>
          <path d="M12 2.4 4.2 5.6v5.7c0 5 3.3 8.9 7.8 10.3 4.5-1.4 7.8-5.3 7.8-10.3V5.6L12 2.4Z" fill={`url(#${uid}-a)`} />
          <circle cx="12" cy="10.2" r="2.1" fill="#F8FAFC" />
          <rect x="11.1" y="11.6" width="1.8" height="3.6" rx="0.9" fill="#F8FAFC" />
        </svg>
      );

    case 'network':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="5" x2="22" y2="19" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <path d="M2.6 9.3a14.4 14.4 0 0 1 18.8 0" stroke={`url(#${uid}-a)`} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M6 12.9a9.5 9.5 0 0 1 12 0" stroke="#7DD3FC" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M9.4 16.3a4.6 4.6 0 0 1 5.2 0" stroke="#BAE6FD" strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="12" cy="19.2" r="1.8" fill="#38BDF8" />
        </svg>
      );

    case 'boost':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="3" y1="6" x2="21" y2="19" gradientUnits="userSpaceOnUse">
              <stop stopColor="#34D399" />
              <stop offset="1" stopColor="#0EA5E9" />
            </linearGradient>
          </defs>
          <path d="M4.2 17.5a8.8 8.8 0 1 1 15.6 0" stroke={`url(#${uid}-a)`} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="12" cy="15.8" r="2.2" fill="#F0FDF4" />
          <path d="M12 15.8l4.1-4.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'lock':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="5" y1="9" x2="19" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#A5B4FC" />
              <stop offset="1" stopColor="#6366F1" />
            </linearGradient>
          </defs>
          <path d="M8.2 10.5V7.8a3.8 3.8 0 1 1 7.6 0v2.7" stroke="#CBD5E1" strokeWidth="2.3" strokeLinecap="round" />
          <rect x="4.8" y="10" width="14.4" height="11" rx="3.2" fill={`url(#${uid}-a)`} />
          <circle cx="12" cy="14.8" r="1.6" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="11.2" y="15.8" width="1.6" height="2.6" rx="0.8" fill="#FFFFFF" fillOpacity="0.88" />
        </svg>
      );

    case 'settings':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#CBD5E1" />
              <stop offset="1" stopColor="#64748B" />
            </linearGradient>
          </defs>
          <path
            d="M12 1.8l1.9 2.3 2.9-.4 1 2.8 2.7 1.2-.7 2.9 1.7 2.4-2 2.2-.1 2.9-2.8.9-1.6 2.5-3-.8-3 .8-1.6-2.5-2.8-.9-.1-2.9-2-2.2 1.7-2.4-.7-2.9 2.7-1.2 1-2.8 2.9.4L12 1.8Z"
            fill={`url(#${uid}-a)`}
          />
          <circle cx="12" cy="12" r="3.9" fill="#0F172A" fillOpacity="0.58" />
          <circle cx="12" cy="12" r="2.3" fill="#E2E8F0" fillOpacity="0.92" />
        </svg>
      );

    case 'appearance':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#60A5FA" />
              <stop offset="0.5" stopColor="#A78BFA" />
              <stop offset="1" stopColor="#FB923C" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="9.2" fill={`url(#${uid}-a)`} />
          <circle cx="8.6" cy="9.5" r="1.4" fill="#FFFFFF" fillOpacity="0.9" />
          <circle cx="13.5" cy="8.2" r="1.3" fill="#FFFFFF" fillOpacity="0.85" />
          <circle cx="15.8" cy="12.4" r="1.3" fill="#FFFFFF" fillOpacity="0.85" />
          <circle cx="10.2" cy="15.2" r="2" fill="#0F172A" fillOpacity="0.45" />
        </svg>
      );

    case 'motion':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#C4B5FD" />
              <stop offset="1" stopColor="#7C3AED" />
            </linearGradient>
          </defs>
          <path d="M12 2.5l2.2 6.8 6.8 2.2-6.8 2.2-2.2 6.8-2.2-6.8-6.8-2.2 6.8-2.2L12 2.5Z" fill={`url(#${uid}-a)`} />
          <circle cx="18.2" cy="6" r="1.8" fill="#DDD6FE" />
        </svg>
      );

    case 'permissions':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="4" y1="2.5" x2="20" y2="21.5" gradientUnits="userSpaceOnUse">
              <stop stopColor="#34D399" />
              <stop offset="1" stopColor="#059669" />
            </linearGradient>
          </defs>
          <path d="M12 2.6L4.5 5.8v5.5c0 4.9 3.2 8.7 7.5 10.2 4.3-1.5 7.5-5.3 7.5-10.2V5.8L12 2.6Z" fill={`url(#${uid}-a)`} />
          <path d="M8.8 12.1l2.2 2.2 4.4-4.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'security':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-a`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FBBF24" />
              <stop offset="1" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <circle cx="8.5" cy="12" r="5" fill={`url(#${uid}-a)`} />
          <circle cx="8.5" cy="12" r="1.8" fill="#FFFBEB" />
          <path d="M13 11h7.5v2.4h-2v2.2h-2.3v-2.2H13V11Z" fill="#FDE68A" />
        </svg>
      );

    case 'island':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <rect x="2" y="7.5" width="20" height="9" rx="4.5" fill="#1E293B" />
          <circle cx="7.2" cy="12" r="2.2" fill="#60A5FA" />
          <rect x="11" y="10.8" width="7.2" height="2.4" rx="1.2" fill="#CBD5E1" fillOpacity="0.85" />
        </svg>
      );

    case 'download':
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <rect x="3" y="14" width="18" height="6.5" rx="2.5" fill="#64748B" fillOpacity="0.7" />
          <path d="M12 3.5v10m0 0l-4-4m4 4l4-4" stroke="#60A5FA" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    default:
      return (
        <svg {...s} viewBox="0 0 24 24" fill="none" className={`shrink-0 ${className}`} aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="4" fill="#60A5FA" fillOpacity="0.85" />
          <circle cx="12" cy="12" r="3.2" fill="#FFFFFF" fillOpacity="0.9" />
        </svg>
      );
  }
};
