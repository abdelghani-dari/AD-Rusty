import React from 'react';
import { Check } from 'lucide-react';

interface IconProps {
  className?: string;
  stroke?: string;
  strokeWidth?: number;
}

/**
 * Sleek flagship pill-bubble Messages glyph (supports userSpaceOnUse SVG gradient strokes).
 */
export const MessagesChatIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  stroke = 'currentColor',
  strokeWidth = 1.9,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke={stroke}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 3.2c4.97 0 9 3.63 9 8.1 0 4.48-4.03 8.1-9 8.1a10 10 0 0 1-3.35-.57L4.2 20.5a.65.65 0 0 1-.86-.78l1.02-3.42A7.54 7.54 0 0 1 3 11.3c0-4.47 4.03-8.1 9-8.1Z" />
    <circle cx="8.8" cy="11.3" r="0.9" fill={stroke === 'currentColor' ? 'currentColor' : '#EA580C'} stroke="none" />
    <circle cx="12" cy="11.3" r="0.9" fill={stroke === 'currentColor' ? 'currentColor' : '#EA580C'} stroke="none" />
    <circle cx="15.2" cy="11.3" r="0.9" fill={stroke === 'currentColor' ? 'currentColor' : '#EA580C'} stroke="none" />
  </svg>
);

/**
 * Asymmetric-width modern hamburger menu icon (staggered 3 rounded bars replacing '...').
 */
export const ModernMenuIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  stroke = 'currentColor',
  strokeWidth = 2,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke={stroke}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="9" y1="12" x2="20" y2="12" />
    <line x1="6" y1="17" x2="20" y2="17" />
  </svg>
);

/**
 * Crisp geometric Send arrow icon for the Messages composer.
 */
export const SharpSendIcon: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M3.4 20.4 21.85 12.9a1 1 0 0 0 0-1.85L3.4 3.6a1 1 0 0 0-1.35 1.15l1.9 5.95a.8.8 0 0 0 .64.55l8.41.75-8.41.75a.8.8 0 0 0-.64.55l-1.9 5.95A1 1 0 0 0 3.4 20.4Z" />
  </svg>
);

/**
 * Custom WhatsApp-style equal-size double checkmark icon.
 * Both ticks have identical arm proportions and stroke weight so the second tick never looks cut off.
 */
export const DoubleCheckIcon: React.FC<{ className?: string }> = ({
  className = 'w-[16px] h-[11px]',
}) => (
  <svg
    viewBox="0 0 20 14"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path d="M1.5 7.4L5.2 11.2L12.8 3.2" />
    <path d="M6.8 7.4L10.5 11.2L18.1 3.2" />
  </svg>
);

/**
 * Numeric notification badge (1–99, capped at 99+) with crisp background cutout ring.
 */
export const TabCountBadge: React.FC<{
  count: number;
  className?: string;
  cutoutColor?: string;
  ringColor?: string;
}> = ({ count, className = '', cutoutColor, ringColor }) => {
  if (!count || count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  const ring = ringColor || cutoutColor || 'var(--badge-cutout)';
  return (
    <span
      aria-label={`${label} unread`}
      style={{
        boxShadow: `0 0 0 2px ${ring}`,
      }}
      className={`pointer-events-none absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-tr from-[#C2410C] via-[#EA580C] to-[#FF8E47] text-white text-[9.5px] font-bold font-mono leading-none inline-flex items-center justify-center tracking-tight z-20 ${className}`}
    >
      {label}
    </span>
  );
};

/**
 * Floating gradient orange activity dot with crisp background cutout ring for top-right of icons.
 */
export const TabDotBadge: React.FC<{
  show?: boolean;
  className?: string;
  cutoutColor?: string;
  ringColor?: string;
}> = ({ show = false, className = '', cutoutColor, ringColor }) => {
  if (!show) return null;
  const ring = ringColor || cutoutColor || 'var(--badge-cutout)';
  return (
    <span
      aria-hidden="true"
      style={{
        boxShadow: `0 0 0 2.2px ${ring}`,
      }}
      className={`pointer-events-none absolute -top-0.5 -right-0.5 w-[9px] h-[9px] rounded-full bg-gradient-to-tr from-[#C2410C] via-[#EA580C] to-[#FF8E47] z-20 ${className}`}
    />
  );
};

/**
 * Crisp orange circle with white checkmark for active/selected cards and multi-select items.
 */
export const OrangeCheckCircle: React.FC<{
  checked: boolean;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ checked, size = 'md', className = '' }) => {
  const dims = size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';
  const iconDims = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  if (!checked) {
    return (
      <span
        aria-hidden="true"
        className={`${dims} rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0 inline-flex items-center justify-center transition-colors ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${dims} rounded-full bg-[#EA580C] text-white shrink-0 inline-flex items-center justify-center shadow-[0_2px_10px_rgba(234,88,12,0.45)] transition-transform ${className}`}
    >
      <Check className={iconDims} strokeWidth={3} />
    </span>
  );
};

/**
 * Clean unified circular arc spinner matching the native pull-to-refresh aesthetic.
 */
export const ArcSpinner: React.FC<{
  className?: string;
  size?: number;
  progress?: number;
  spinning?: boolean;
}> = ({ className = '', size, progress = 1, spinning = true }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${spinning ? 'animate-spin' : ''} ${size ? '' : 'w-4 h-4'} ${className}`}
    style={!spinning ? { transform: `rotate(${Math.round(progress * 260)}deg)` } : undefined}
  >
    <circle
      cx="12"
      cy="12"
      r="9"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="2.3"
    />
    <path
      d="M21 12a9 9 0 0 0-9-9"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Sleek modern single-arc refresh icon — spins smoothly ONLY when actively refreshing.
 */
export const RefreshArcIcon: React.FC<{
  className?: string;
  size?: number;
  spinning?: boolean;
}> = ({ className = '', size, spinning = false }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={`shrink-0 transition-transform ${spinning ? 'animate-spin' : ''} ${size ? '' : 'w-4 h-4'} ${className}`}
  >
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 4v5h-5" />
  </svg>
);

