import React, { useId, useState } from 'react';
import { useAppPreferences } from '../hooks/useAppPreferences';

interface BrandLogoProps {
  size?: number;
  className?: string;
  /** Enable kinetic staggered A + D sweep animation (used in Launch splash). */
  animated?: boolean;
  /** Force bright silver D arc on always-dark surfaces (e.g. floating dark sidebar). */
  forceLight?: boolean;
}

const BURST_PARTICLES = [
  { dx: '-24px', dy: '-22px', r: 2.3 },
  { dx: '26px', dy: '-20px', r: 2.1 },
  { dx: '-28px', dy: '14px', r: 1.9 },
  { dx: '28px', dy: '18px', r: 2.2 },
  { dx: '0px', dy: '-30px', r: 2.0 },
  { dx: '-14px', dy: '26px', r: 1.8 },
  { dx: '16px', dy: '26px', r: 1.8 },
];

/**
 * Clean, background-free geometric AD Rusty emblem:
 * - Warm orange Rust gradient slanted A
 * - Theme-adaptive beveled D (bright silver-white on dark, deep obsidian on light)
 * - Visible falling snow, subtle snow cap on top edges, and click-to-burst snow spread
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
  const [burstKey, setBurstKey] = useState(0);
  const { snowMode } = useAppPreferences();
  const animateSnowParticles = animated || snowMode;

  const triggerSnowBurst = () => {
    setBurstKey((k) => k + 1);
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="AD Rusty"
      onClick={triggerSnowBurst}
      className={`shrink-0 overflow-visible cursor-pointer select-none ${className}`}
    >
      <defs>
        <linearGradient id={gradA} x1="16" y1="14" x2="42" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" style={{ stopColor: 'var(--accent-grad-from, #8ea5e6)' }} />
          <stop offset="55%" style={{ stopColor: 'var(--accent-btn-top, #5064a1)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--accent-btn-bottom, #384778)' }} />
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

      {/* Left Geometric A in warm orange Rust gradient */}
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
        <path
          d="M46.2 18.6C65.2 14.8 83.2 27.6 83.2 50.2C83.2 72.4 65.8 84.2 51.6 81.6L52.6 85.6C67.8 88.4 86.5 74.6 86.5 50.2C86.5 26 66 11.8 45.2 16L46.2 18.6Z"
          style={forceLight ? { fill: '#71717A' } : { fill: 'var(--logo-d-bevel, #71717A)' }}
          fillOpacity="0.45"
        />
      </g>

      {/* Subtle accumulated snow cap resting on top edges of A and D */}
      <path
        d="M12.5 15.5C16.5 12.2 23.5 12.6 28.5 13.8C32.5 14.6 35.5 13.6 37 15.2C32 16.5 20 16.5 12.5 15.5Z"
        fill="#FFFFFF"
        fillOpacity="0.82"
      />
      <path
        d="M46.5 15.0C57.5 11.2 71.5 14.2 79.5 22.8C72.5 18.2 59.5 15.8 47.5 17.6L46.5 15.0Z"
        fill="#FFFFFF"
        fillOpacity="0.72"
      />

      {/* Visible animated falling winter snow particles (active only when snow mode or splash is on to save idle GPU/CPU) */}
      {animateSnowParticles && (
        <g className="pointer-events-none">
          <circle cx="19" cy="4" r="2.6" fill="#FFFFFF" className="animate-logo-snow-1" />
          <circle cx="78" cy="6" r="2.8" fill="#FFFFFF" className="animate-logo-snow-2" />
          <circle cx="51" cy="2" r="2.3" style={{ fill: 'var(--accent-grad-from, #8ea5e6)' }} className="animate-logo-snow-3" />
          <circle cx="34" cy="9" r="2.0" fill="#FFFFFF" className="animate-logo-snow-4" />
        </g>
      )}

      {/* Interactive click-to-spread snow burst */}
      {burstKey > 0 && (
        <g key={burstKey} className="pointer-events-none">
          {BURST_PARTICLES.map((p, i) => (
            <circle
              key={i}
              cx="50"
              cy="46"
              r={p.r}
              style={
                {
                  fill: i % 3 === 0 ? 'var(--accent-grad-from, #8ea5e6)' : '#FFFFFF',
                  '--sx': p.dx,
                  '--sy': p.dy,
                } as React.CSSProperties
              }
              className="animate-logo-snow-burst"
            />
          ))}
        </g>
      )}
    </svg>
  );
};
