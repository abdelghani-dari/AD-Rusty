import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
  /** Enable kinetic staggered A + D sweep animation (used in Launch splash). */
  animated?: boolean;
  /** Force bright silver/white styling (kept for prop compatibility). */
  forceLight?: boolean;
}

/**
 * Zoomed AD Rusty brand emblem: warm orange gradient rounded-square badge,
 * pure white geometric A + D monogram, and subtle winter snow sparkle accents.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 32,
  className = '',
  animated = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgGrad = `ad-rust-bg-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="AD Rusty"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={bgGrad} x1="8" y1="6" x2="92" y2="94" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9442" />
          <stop offset="52%" stopColor="#EA580C" />
          <stop offset="100%" stopColor="#9A3412" />
        </linearGradient>
      </defs>

      {/* Rounded-square orange gradient badge */}
      <rect x="0" y="0" width="100" height="100" rx="22.5" fill={`url(#${bgGrad})`} />

      {/* Subtle clean winter snow/sparkle accents */}
      <g stroke="#FFFFFF" strokeOpacity="0.62" strokeWidth="1.5" strokeLinecap="round">
        <line x1="77.2" y1="16.4" x2="82.8" y2="22.0" />
        <line x1="82.8" y1="16.4" x2="77.2" y2="22.0" />
        <line x1="80.0" y1="15.2" x2="80.0" y2="23.2" />
      </g>
      <circle cx="17.5" cy="80.5" r="1.4" fill="#FFFFFF" fillOpacity="0.52" />
      <circle cx="84.5" cy="77.5" r="1.6" fill="#FFFFFF" fillOpacity="0.58" />
      <circle cx="16.5" cy="17.5" r="1.2" fill="#FFFFFF" fillOpacity="0.48" />

      {/* Zoomed pure white geometric A + D */}
      <g transform="translate(50 50) scale(0.94) translate(-50 -50)">
        <path
          d="M13 14.5H36L49.2 85.5H33.5L26.6 50.5L25.2 85.5H13V14.5Z"
          fill="#FFFFFF"
          className={animated ? 'animate-splash-a' : undefined}
        />
        <path
          d="M44 15.2C66.5 10.2 88.5 24.8 88.5 50.2C88.5 75.8 66.8 89.8 49.5 85.8L46.4 68.4C58.8 70.6 70.5 63.4 70.5 50.2C70.5 36.8 59 29.8 46.8 32.2L44 15.2Z"
          fill="#FFFFFF"
          fillOpacity="0.97"
          className={animated ? 'animate-splash-d' : undefined}
        />
      </g>
    </svg>
  );
};
