import React from 'react';

interface DesktopAppIconProps {
  executable: string;
  name?: string;
  iconDataUrl?: string;
  size?: number;
  isRunning?: boolean;
}

/**
 * Displays real extracted Windows/Android app logo images when available (`iconDataUrl`),
 * with clean minimalist vector brand icons as instant fallback.
 */
export const DesktopAppIcon: React.FC<DesktopAppIconProps> = ({
  executable,
  name,
  iconDataUrl,
  size = 28,
  isRunning = false,
}) => {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [iconDataUrl]);

  if (iconDataUrl && !imgFailed && /^data:image\/(png|jpeg|webp);base64,/i.test(iconDataUrl)) {
    return (
      <img
        src={iconDataUrl}
        alt={name || executable}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size }}
        className="rounded-[9px] object-contain shrink-0 select-none pointer-events-none"
      />
    );
  }

  const key = `${executable} ${name || ''}`.toLowerCase();
  const accent = isRunning ? '#22C55E' : 'var(--accent-core)';
  const base = 'currentColor';
  const cls = 'text-[var(--text-primary)]/85 transition-colors';

  // --- Adobe Creative Suite ---
  if (key.includes('photoshop') || /\bps\b/.test(key)) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M7.4 15.8V8.4H10.1C11.5 8.4 12.3 9.2 12.3 10.5C12.3 11.8 11.5 12.6 10.1 12.6H7.4" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16.9 11.2C16.5 10.7 15.9 10.5 15.2 10.5C14.3 10.5 13.8 11 13.8 11.7C13.8 12.3 14.3 12.6 15.4 12.9C16.5 13.2 17.1 13.7 17.1 14.5C17.1 15.4 16.3 15.9 15.2 15.9C14.4 15.9 13.7 15.6 13.3 15.1" stroke={base} strokeWidth="1.55" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('illustrator') || /\bai\b/.test(key)) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M7.2 15.8L9.8 8.4L12.4 15.8M8.1 13.4H11.5" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15.8 11V15.8" stroke={base} strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="15.8" cy="8.7" r="0.95" fill={accent} />
      </svg>
    );
  }

  if (key.includes('afterfx') || key.includes('after effects') || /\bae\b/.test(key)) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M6.8 15.8L9.2 8.4L11.6 15.8M7.7 13.4H10.7" stroke={accent} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13.6 13.3H17.3C17.3 11.7 16.4 10.8 15.3 10.8C14.1 10.8 13.4 11.8 13.4 13.3C13.4 14.9 14.3 15.9 15.6 15.9C16.3 15.9 16.9 15.6 17.2 15.2" stroke={base} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('premiere')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M7.6 15.8V8.4H10.5C11.9 8.4 12.7 9.2 12.7 10.5C12.7 11.8 11.9 12.6 10.5 12.6H7.6" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14.8 15.8V10.8C14.8 10.8 15.6 10.2 16.8 10.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('lightroom')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M7.8 8.4V15.6H12" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14.4 15.6V10.8C14.4 10.8 15.3 10.2 16.6 10.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('indesign')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M8.4 8.5V15.7" stroke={accent} strokeWidth="1.75" strokeLinecap="round" />
        <path d="M15.8 8.3V15.7M15.8 11.4C15.2 10.9 14.5 10.7 13.8 10.7C12.4 10.7 11.6 11.7 11.6 13.2C11.6 14.7 12.4 15.7 13.8 15.7C14.5 15.7 15.2 15.4 15.8 14.9" stroke={base} strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('acrobat') || key.includes('pdf')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M6 3.5H14.5L18.5 7.5V20.5H6V3.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M14 3.5V8H18.5" stroke={base} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8.5 15.5C10.8 14.2 11.8 10.2 11.2 9C10.7 10.6 12.5 14 15.5 14.4C13.6 14.4 10.2 14.8 8.5 15.5Z" stroke={accent} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('creative cloud') || key.includes('adobe')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="3" width="18" height="18" rx="4" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 16.5L12 7.2L16.5 16.5H13.8L12 12.3L10.7 15H12.5" stroke={accent} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // --- Microsoft Office Suite ---
  if (key.includes('excel') || key.includes('xlsx')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="4" y="3.5" width="16" height="17" rx="2.8" stroke={base} strokeWidth="1.6" />
        <path d="M13 3.5V20.5M13 9H20M13 14.5H20" stroke={base} strokeOpacity="0.55" strokeWidth="1.35" />
        <path d="M6.8 9.2L10.6 14.8M10.6 9.2L6.8 14.8" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('winword') || /\bword\b/.test(key)) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="4" y="3.5" width="16" height="17" rx="2.8" stroke={base} strokeWidth="1.6" />
        <path d="M13.5 8H17.5M13.5 12H17.5M13.5 16H17.5" stroke={base} strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M6.3 9L7.6 15L9 10.6L10.4 15L11.7 9" stroke={accent} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('powerpnt') || key.includes('powerpoint')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="13.5" cy="12" r="6.8" stroke={base} strokeWidth="1.6" />
        <path d="M13.5 5.2V12H20.3" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="3.5" y="7.5" width="7.2" height="9" rx="1.8" fill="var(--bg-elevated)" stroke={accent} strokeWidth="1.5" />
        <path d="M6 14.2V9.8H7.5C8.3 9.8 8.8 10.3 8.8 11C8.8 11.7 8.3 12.2 7.5 12.2H6" stroke={base} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('outlook')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="5" width="17" height="14" rx="2.8" stroke={base} strokeWidth="1.6" />
        <path d="M4.5 7L12 12.5L19.5 7" stroke={accent} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('teams')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="6.5" width="10" height="11" rx="2.2" stroke={accent} strokeWidth="1.6" />
        <path d="M6.8 10H10.2M8.5 10V14.5" stroke={accent} strokeWidth="1.65" strokeLinecap="round" />
        <circle cx="16.5" cy="8.5" r="2.1" stroke={base} strokeWidth="1.5" />
        <path d="M13.8 16.5C14.2 14.5 15.3 13.5 17 13.5C18.6 13.5 19.7 14.5 20.1 16.5" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  // --- Browsers ---
  if (key.includes('brave')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M7 5.5L12 3.8L17 5.5L19.5 9.5L17.6 16.4L12 20.4L6.4 16.4L4.5 9.5L7 5.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M8.5 9.6L12 8.2L15.5 9.6L14.3 14.6L12 16.4L9.7 14.6L8.5 9.6Z" stroke={accent} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M10.5 12.2H13.5" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('chrome')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <circle cx="12" cy="12" r="3.6" fill={accent} />
        <path d="M12 8.4H20.2M8.9 13.8L4.8 6.7M15.1 13.8L11 20.9" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('msedge') || key.includes('edge')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M20.2 14.2C20.5 9.4 16.8 5 11.8 5C7.1 5 3.6 8.8 3.8 13.5C4 17.6 7.5 20 11.6 19.8C14.8 19.6 17.1 18.2 18.4 16.8" stroke={base} strokeWidth="1.65" strokeLinecap="round" />
        <path d="M19.8 13.8C16.2 14.5 13 13.3 12 11.3C11.2 9.7 12.7 8.4 14.5 8.8" stroke={accent} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M9.8 13.2C8.6 14.5 9 16.8 11.2 17.5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('firefox')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="8.6" stroke={base} strokeWidth="1.6" />
        <path d="M16.2 7.2C14.2 6.8 12.6 8.2 12.6 10C12.6 11.8 14.6 12.4 14.2 14.4C13.8 16.2 11.5 17.1 9.5 16C7.6 14.9 7.2 12.2 8.2 9.8" stroke={accent} strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('opera')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <ellipse cx="12" cy="12" rx="7.6" ry="9" stroke={accent} strokeWidth="1.7" />
        <ellipse cx="12" cy="12" rx="3.4" ry="5.6" stroke={base} strokeWidth="1.5" />
      </svg>
    );
  }

  // --- Creative / AI / Dev Tools ---
  if (key.includes('antigravity')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M6.5 17.5L12 5.2L17.5 17.5" stroke={base} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <ellipse cx="12" cy="13.8" rx="8.4" ry="3.2" transform="rotate(-14 12 13.8)" stroke={accent} strokeWidth="1.6" />
        <circle cx="12" cy="5.5" r="1.4" fill={accent} />
      </svg>
    );
  }

  if (key.includes('craft')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M6.5 5.5H14.5L18.5 9.5V18.5H6.5V5.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M14 5.5V10H18.5" stroke={base} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M13.8 14.5C13.2 15.2 12.3 15.6 11.4 15.6C9.8 15.6 8.8 14.5 8.8 12.8C8.8 11.1 9.8 10 11.4 10C12.3 10 13.1 10.4 13.6 11" stroke={accent} strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('cursor')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M12 3.2L19.6 7.6V16.4L12 20.8L4.4 16.4V7.6L12 3.2Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M9 8.6L16.5 12L12.2 13.4L10.8 17.4L9 8.6Z" stroke={accent} strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('code') || key.includes('vscode')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M16.5 3.5L20.5 5.4V18.6L16.5 20.5L7.5 12L16.5 3.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M16.5 3.5L4 14.5L6.5 16.5L16.5 8.5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16.5 20.5L4 9.5L6.5 7.5L16.5 15.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('filezilla')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="3.5" width="17" height="17" rx="3.8" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 15.5L9.4 8.4H14.8M8.7 11.8H12.5" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12.2 12.2H16.6L12.4 16.2H16.8" stroke={base} strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('notion')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="4" y="4" width="16" height="16" rx="3" stroke={base} strokeWidth="1.6" />
        <path d="M8.5 16V8.5L15.5 16V8.5" stroke={accent} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('obsidian')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M12 3.2L17.8 8.2L16.2 17.5L11.2 20.8L6.5 15.8L7.6 7.8L12 3.2Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 3.2L10.8 11.8L16.2 17.5M10.8 11.8L6.5 15.8" stroke={accent} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('figma')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M9.5 4.5H12V9.5H9.5C8.1 9.5 7 8.4 7 7C7 5.6 8.1 4.5 9.5 4.5Z" stroke={base} strokeWidth="1.5" />
        <path d="M12 4.5H14.5C15.9 4.5 17 5.6 17 7C17 8.4 15.9 9.5 14.5 9.5H12V4.5Z" stroke={accent} strokeWidth="1.5" />
        <path d="M9.5 9.5H12V14.5H9.5C8.1 14.5 7 13.4 7 12C7 10.6 8.1 9.5 9.5 9.5Z" stroke={base} strokeWidth="1.5" />
        <circle cx="14.5" cy="12" r="2.5" stroke={base} strokeWidth="1.5" />
        <path d="M9.5 14.5H12V17C12 18.4 10.9 19.5 9.5 19.5C8.1 19.5 7 18.4 7 17C7 15.6 8.1 14.5 9.5 14.5Z" stroke={base} strokeWidth="1.5" />
      </svg>
    );
  }

  if (key.includes('docker')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M4.2 13.2H18.4C19.6 13.2 20.5 12.2 20.5 11C19.2 11 18.3 11.4 17.8 12M4.2 13.2C4.2 17 7 19 11.2 19C15.2 19 18 16.8 18.8 13.2" stroke={base} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7.5 10.5H10V13H7.5V10.5ZM10.8 10.5H13.3V13H10.8V10.5ZM14.1 10.5H16.6V13H14.1V10.5ZM10.8 7.3H13.3V9.8H10.8V7.3Z" stroke={accent} strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('postman')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="8.6" stroke={base} strokeWidth="1.6" />
        <path d="M8.5 14.8L15.8 8.2M15.8 8.2H11.5M15.8 8.2V12.5" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('github')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="8.8" stroke={base} strokeWidth="1.6" />
        <path d="M9.5 18.6V16.2C9.5 15.2 9.8 14.5 10.2 14.1C7.9 13.8 6.8 12.4 6.8 10.2C6.8 9.2 7.2 8.3 7.8 7.6C7.6 7 7.6 6.1 8 5.4C8.8 5.4 9.6 5.9 10.2 6.4C11.4 6.1 12.6 6.1 13.8 6.4C14.4 5.9 15.2 5.4 16 5.4C16.4 6.1 16.4 7 16.2 7.6C16.8 8.3 17.2 9.2 17.2 10.2C17.2 12.4 16.1 13.8 13.8 14.1C14.2 14.5 14.5 15.2 14.5 16.2V18.6" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('android studio') || key.includes('studio64')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M12 4.5L6.5 19.5M12 4.5L17.5 19.5" stroke={base} strokeWidth="1.65" strokeLinecap="round" />
        <circle cx="12" cy="7.5" r="2" stroke={accent} strokeWidth="1.6" />
        <path d="M7.5 15.2C10.2 16.5 13.8 16.5 16.5 15.2" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('idea') || key.includes('webstorm') || key.includes('pycharm') || key.includes('jetbrains')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="3.5" width="17" height="17" rx="3.2" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 16H13.5" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <path d="M8.5 8V12.5M12.5 8H14.5C15.5 8 16 8.6 16 9.6C16 10.6 15.5 11.2 14.5 11.2H12.5" stroke={base} strokeWidth="1.55" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('notepad')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="4.5" y="3.5" width="15" height="17" rx="2.6" stroke={base} strokeWidth="1.6" />
        <path d="M8 8.5H16M8 12H13.5M8 15.5H12" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M14.5 15.5H17.5M16 14V17" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  // --- Social / Comms / Media ---
  if (key.includes('discord')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path
          d="M8.5 6.8C10.8 6.2 13.2 6.2 15.5 6.8L18.5 8.4C19.6 11.4 19.8 14.6 19 17.6L16.2 19L14.8 17.2C13 17.6 11 17.6 9.2 17.2L7.8 19L5 17.6C4.2 14.6 4.4 11.4 5.5 8.4L8.5 6.8Z"
          stroke={base}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="9.6" cy="12.6" r="1.25" fill={accent} />
        <circle cx="14.4" cy="12.6" r="1.25" fill={accent} />
      </svg>
    );
  }

  if (key.includes('spotify')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 9.8C10.5 8.8 14.2 9.1 16.8 10.6" stroke={accent} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M8.3 12.9C10.8 12.1 13.8 12.4 15.9 13.6" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M9.2 15.8C11.1 15.2 13.3 15.4 14.9 16.3" stroke={base} strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('slack')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M9.5 5.5V18.5M14.5 5.5V18.5" stroke={base} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M5.5 9.5H18.5M5.5 14.5H18.5" stroke={accent} strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('telegram')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M20.2 4.8L3.8 11.4L9.8 13.4L17.4 7.8L12.1 14.8L16.8 18.8L20.2 4.8Z" stroke={base} strokeWidth="1.55" strokeLinejoin="round" />
        <path d="M9.8 13.4L11 18.2L13.5 15.8" stroke={accent} strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('whatsapp')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M12 3.5C7.3 3.5 3.5 7.2 3.5 11.8C3.5 13.5 4 15.1 4.9 16.4L3.8 20.4L8 19.3C9.2 19.9 10.6 20.2 12 20.2C16.7 20.2 20.5 16.5 20.5 11.8C20.5 7.2 16.7 3.5 12 3.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M9.2 9.4C9.5 11.6 11.4 13.8 14.5 14.6" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('zoom')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="6.5" width="12.5" height="11" rx="2.8" stroke={base} strokeWidth="1.6" />
        <path d="M16 10.2L20.5 7.8V16.2L16 13.8V10.2Z" stroke={accent} strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('obs')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <path d="M12 5.5C9.5 6.8 9.2 10 11.5 11.6C9 12.2 7.5 15 9.2 17.2M12 18.5C14.5 17.2 14.8 14 12.5 12.4C15 11.8 16.5 9 14.8 6.8" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('capcut')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M4.5 7.5L18.5 16.5M4.5 16.5L18.5 7.5" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <path d="M4.5 7.5V16.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('davinci') || key.includes('resolve')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="7.5" r="3.1" stroke={accent} strokeWidth="1.6" />
        <circle cx="8" cy="15" r="3.1" stroke={base} strokeWidth="1.6" />
        <circle cx="16" cy="15" r="3.1" stroke={base} strokeWidth="1.6" />
      </svg>
    );
  }

  if (key.includes('vlc')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M10.5 4.5H13.5L17 18.5H7L10.5 4.5Z" stroke={accent} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M9.4 9.5H14.6M8.2 14H15.8M5 19.5H19" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('blender')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="14" cy="13.5" r="5" stroke={accent} strokeWidth="1.6" />
        <circle cx="14" cy="13.5" r="1.8" fill={base} />
        <path d="M4.5 11.5H10.5M7 7L12 10M6 16.5L10 14.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('fl studio') || key.includes('fl64') || key.includes('audacity')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M4 13.5V10.5M7.5 16V8M11 18.5V5.5M14.5 15V9M18 17V7M21 13.5V10.5" stroke={base} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M11 18.5V5.5M14.5 15V9" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  // --- Games & Remote ---
  if (key.includes('steam')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <circle cx="14.8" cy="9.4" r="2.2" stroke={accent} strokeWidth="1.6" />
        <circle cx="9.6" cy="14.8" r="1.8" stroke={base} strokeWidth="1.5" />
        <path d="M13 11L11 13.4M4 13L7.9 14.4" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('epic')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M5.5 3.5H18.5V16.8L12 20.5L5.5 16.8V3.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M9.5 8H14.5M9.5 11.5H13.5M9.5 15H14.5M9.5 8V15" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('anydesk') || key.includes('teamviewer')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="5" y="7.8" width="8.5" height="8.5" rx="1.6" transform="rotate(-45 5 12)" stroke={accent} strokeWidth="1.6" />
        <path d="M13.5 6.8L18.7 12L13.5 17.2" stroke={base} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // --- System ---
  if (key.includes('wt') || key.includes('term') || key.includes('cmd') || key.includes('powershell') || key.includes('pwsh')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="4.5" width="18" height="15" rx="3" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 9.5L10.8 12L7.5 14.5" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12.8 14.5H16.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('explorer')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M3.5 7.5C3.5 6.4 4.4 5.5 5.5 5.5H9.5L11.5 7.5H18.5C19.6 7.5 20.5 8.4 20.5 9.5V17.5C20.5 18.6 19.6 19.5 18.5 19.5H5.5C4.4 19.5 3.5 18.6 3.5 17.5V7.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M3.5 11H20.5" stroke={accent} strokeWidth="1.5" />
      </svg>
    );
  }

  if (key.includes('taskmgr')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="3" stroke={base} strokeWidth="1.6" />
        <path d="M6.5 13H9L10.8 9L13.2 15.5L15 12H17.5" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (key.includes('rust')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="7.5" stroke={accent} strokeWidth="1.7" strokeDasharray="3 2" />
        <circle cx="12" cy="12" r="3" stroke={base} strokeWidth="1.6" />
      </svg>
    );
  }

  // Distinct monogram fallback for any unrecognized app (instead of generic + box)
  const labelSource = (name || executable || 'A').replace(/\.exe$/i, '').trim();
  const initials = labelSource
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2) || 'A';

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.2" stroke={base} strokeWidth="1.5" />
      <circle cx="17.5" cy="6.5" r="1.4" fill={accent} />
      <text
        x="12"
        y="15"
        textAnchor="middle"
        fill={base}
        fontSize={initials.length > 1 ? '8.5' : '10'}
        fontWeight="700"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {initials}
      </text>
    </svg>
  );
};
