import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
  /** Enable kinetic staggered A + D sweep animation (used in Launch splash). */
  animated?: boolean;
  /** Force bright silver D arc on always-dark surfaces (e.g. floating dark sidebar). */
  forceLight?: boolean;
}

/**
 * Clean, background-free geometric AD Rusty emblem faithfully preserving
 * the exact slanted A (dark-orange Rust gradient) and theme-adaptive beveled D
 * (brushed silver-white on dark themes, deep obsidian-black on Daylight/Light theme).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 32,
  className = '',
  animated = false,
  forceLight = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradA = `ad-rust-a-${uid}`;
  const gradD = `ad-silver-d-${uid}`;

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
        <linearGradient id={gradA} x1="16" y1="14" x2="42" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF853D" />
          <stop offset="48%" stopColor="#EA580C" />
          <stop offset="100%" stopColor="#7C1D05" />
        </linearGradient>
        <linearGradient id={gradD} x1="48" y1="14" x2="90" y2="86" gradientUnits="userSpaceOnUse">
          <stop
            offset="0%"
            style={forceLight ? { stopColor: '#FAFAFA' } : { stopColor: 'var(--logo-d-start, #FAFAFA)' }}
          />
          <stop
            offset="100%"
            style={forceLight ? { stopColor: '#D4D4D8' } : { stopColor: 'var(--logo-d-end, #D4D4D8)' }}
          />
        </linearGradient>
      </defs>

      {/* Left Geometric A in dark-orange Rust gradient */}
      <path
        d="M12 16C12 14.9 12.9 14 14 14H35.5C36.5 14 37.3 14.7 37.5 15.7L49.5 84.3C49.7 85.4 48.8 86.5 47.6 86.5H34.2C33.2 86.5 32.4 85.8 32.2 84.8L26.4 51.5L25.5 84.6C25.5 85.7 24.6 86.5 23.5 86.5H14C12.9 86.5 12 85.6 12 84.5V16Z"
        fill={`url(#${gradA})`}
        className={animated ? 'animate-splash-a' : undefined}
      />

      {/* Right Theme-Adaptive Beveled D Arc */}
      <g className={animated ? 'animate-splash-d' : undefined}>
        <path
          d="M44 15.2C66.5 10.2 88.5 24.8 88.5 50.2C88.5 75.8 66.8 89.8 49.5 85.8L46.4 68.4C58.8 70.6 70.5 63.4 70.5 50.2C70.5 36.8 59 29.8 46.8 32.2L44 15.2Z"
          fill={`url(#${gradD})`}
        />
        {/* Subtle inner bevel shadow adapting to Light/Dark themes */}
        <path
          d="M46.2 18.6C65.2 14.8 83.2 27.6 83.2 50.2C83.2 72.4 65.8 84.2 51.6 81.6L52.6 85.6C67.8 88.4 86.5 74.6 86.5 50.2C86.5 26 66 11.8 45.2 16L46.2 18.6Z"
          style={forceLight ? { fill: '#71717A' } : { fill: 'var(--logo-d-bevel, #71717A)' }}
          fillOpacity="0.45"
        />
      </g>
    </svg>
  );
};
