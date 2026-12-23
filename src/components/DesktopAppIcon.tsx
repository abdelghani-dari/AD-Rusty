import React from 'react';

interface DesktopAppIconProps {
  executable: string;
  size?: number;
  isRunning?: boolean;
}

/**
 * Recognizable minimalist vector icons styled cleanly in theme-adaptive monochrome + accent.
 * When `isRunning` is true, accent strokes smoothly shift to emerald green (#22C55E) instead of orange.
 */
export const DesktopAppIcon: React.FC<DesktopAppIconProps> = ({
  executable,
  size = 28,
  isRunning = false,
}) => {
  const key = executable.toLowerCase();
  const accent = isRunning ? '#22C55E' : '#EA580C';
  const base = 'currentColor';
  const cls = 'text-[var(--text-primary)]/85 transition-colors';

  if (key.includes('chrome')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <circle cx="12" cy="12" r="3.6" fill={accent} />
        <path d="M12 8.4H20.2M8.9 13.8L4.8 6.7M15.1 13.8L11 20.9" stroke={base} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('code')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <path d="M16.5 3.5L20.5 5.4V18.6L16.5 20.5L7.5 12L16.5 3.5Z" stroke={base} strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M16.5 3.5L4 14.5L6.5 16.5L16.5 8.5" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16.5 20.5L4 9.5L6.5 7.5L16.5 15.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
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

  if (key.includes('obs')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="12" cy="12" r="9" stroke={base} strokeWidth="1.6" />
        <path d="M12 5.5C9.5 6.8 9.2 10 11.5 11.6C9 12.2 7.5 15 9.2 17.2M12 18.5C14.5 17.2 14.8 14 12.5 12.4C15 11.8 16.5 9 14.8 6.8" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('wt') || key.includes('term') || key.includes('cmd')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3" y="4.5" width="18" height="15" rx="3" stroke={base} strokeWidth="1.6" />
        <path d="M7.5 9.5L10.8 12L7.5 14.5" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12.8 14.5H16.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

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

  if (key.includes('blender')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <circle cx="14" cy="13.5" r="5" stroke={accent} strokeWidth="1.6" />
        <circle cx="14" cy="13.5" r="1.8" fill={base} />
        <path d="M4.5 11.5H10.5M7 7L12 10M6 16.5L10 14.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (key.includes('premiere')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
        <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" stroke={base} strokeWidth="1.6" />
        <path d="M8 15.5V8.5H11C12.4 8.5 13.2 9.3 13.2 10.6C13.2 11.9 12.4 12.7 11 12.7H8" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15.2 15.5V10.8C15.2 10.8 16 10.2 17 10.5" stroke={base} strokeWidth="1.6" strokeLinecap="round" />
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

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cls}>
      <rect x="4" y="4" width="16" height="16" rx="4" stroke={base} strokeWidth="1.6" />
      <path d="M9 12H15M12 9V15" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};
