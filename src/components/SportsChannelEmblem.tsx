import React from 'react';

interface SportsEmblemSpec {
  top?: string;
  main: string;
  sub?: string;
  bg: [string, string];
  fg: string;
  accent: string;
  variant?: 'split' | 'slash' | 'pill' | 'frame' | 'bold';
  italic?: boolean;
}

const SPORTS_EMBLEM_MAP: Record<string, SportsEmblemSpec> = {
  'fifa-plus': {
    main: 'FIFA',
    sub: 'PLUS',
    bg: ['#0A193F', '#1D4ED8'],
    fg: '#FFFFFF',
    accent: '#38BDF8',
    variant: 'slash',
  },
  'cbs-golazo': {
    top: 'CBS',
    main: 'GOLZ',
    bg: ['#082F49', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
    italic: true,
  },
  'cbs-sports-hq': {
    top: 'CBS',
    main: 'HQ',
    bg: ['#0F172A', '#1E40AF'],
    fg: '#FFFFFF',
    accent: '#38BDF8',
    variant: 'split',
  },
  'real-madrid-tv': {
    main: 'RM',
    sub: 'TV',
    bg: ['#FFFFFF', '#F1F5F9'],
    fg: '#0F172A',
    accent: '#D97706',
    variant: 'frame',
  },
  mutv: {
    main: 'MU',
    sub: 'TV',
    bg: ['#991B1B', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'slash',
    italic: true,
  },
  'inter-tv': {
    main: 'INT',
    sub: 'TV',
    bg: ['#090D1F', '#1D4ED8'],
    fg: '#FFFFFF',
    accent: '#D4AF37',
    variant: 'frame',
  },
  'ktv-sport': {
    top: 'KTV',
    main: 'SP',
    bg: ['#064E3B', '#059669'],
    fg: '#FFFFFF',
    accent: '#34D399',
    variant: 'split',
  },
  'ktv-sport-plus': {
    top: 'KTV',
    main: 'SP+',
    bg: ['#022C22', '#047857'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
  },
  'oman-sports': {
    main: 'OMN',
    sub: 'SPORT',
    bg: ['#7F1D1D', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#22C55E',
    variant: 'slash',
  },
  'bahrain-sports-1': {
    top: 'BH',
    main: '1',
    bg: ['#9F1239', '#E11D48'],
    fg: '#FFFFFF',
    accent: '#FECDD3',
    variant: 'pill',
  },
  'bahrain-sports-2': {
    top: 'BH',
    main: '2',
    bg: ['#881337', '#BE123C'],
    fg: '#FFFFFF',
    accent: '#FDE047',
    variant: 'pill',
  },
  'al-iraqia-sport': {
    main: 'IRQ',
    sub: 'SPORT',
    bg: ['#14532D', '#16A34A'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'slash',
  },
  'jordan-sport': {
    main: 'JOR',
    sub: 'SPORT',
    bg: ['#7F1D1D', '#B91C1C'],
    fg: '#FFFFFF',
    accent: '#4ADE80',
    variant: 'slash',
  },
  'a-spor': {
    main: 'A',
    sub: 'SPOR',
    bg: ['#C2410C', '#EA580C'],
    fg: '#FFFFFF',
    accent: '#FDE047',
    variant: 'bold',
    italic: true,
  },
  'trt-spor-yildiz': {
    top: 'TRT',
    main: '★',
    bg: ['#0369A1', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
  },
  'ht-spor': {
    main: 'HT',
    sub: 'SPOR',
    bg: ['#991B1B', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FFFFFF',
    variant: 'bold',
    italic: true,
  },
  'sport1-de': {
    main: 'S1',
    sub: 'DE',
    bg: ['#18181B', '#27272A'],
    fg: '#FACC15',
    accent: '#F59E0B',
    variant: 'pill',
    italic: true,
  },
  teledeporte: {
    main: 'tdp',
    bg: ['#BE123C', '#E11D48'],
    fg: '#FFFFFF',
    accent: '#FDA4AF',
    variant: 'bold',
    italic: true,
  },
  'orf-sport-plus': {
    main: 'ORF',
    sub: 'SP+',
    bg: ['#991B1B', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FFFFFF',
    variant: 'split',
  },
  'tvr-sport': {
    main: 'TVR',
    sub: 'SPORT',
    bg: ['#1E3A8A', '#2563EB'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'slash',
  },
  'eurovision-sport': {
    main: 'EBU',
    sub: 'LIVE',
    bg: ['#0C4A6E', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#38BDF8',
    variant: 'frame',
  },
  'dazn-combat': {
    main: 'DAZN',
    sub: 'FIGHT',
    bg: ['#09090B', '#18181B'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'frame',
  },
  'fox-deportes': {
    top: 'FOX',
    main: 'DEP',
    bg: ['#0F172A', '#1D4ED8'],
    fg: '#FFFFFF',
    accent: '#F97316',
    variant: 'split',
    italic: true,
  },
  'fubo-sports': {
    main: 'fubo',
    sub: 'TV',
    bg: ['#C2410C', '#F97316'],
    fg: '#FFFFFF',
    accent: '#FED7AA',
    variant: 'bold',
    italic: true,
  },
  'nbc-sports-now': {
    top: 'NBC',
    main: 'NOW',
    bg: ['#0B1736', '#1E3A8A'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
  },
  'espn-ocho': {
    top: 'ESPN',
    main: '8',
    bg: ['#991B1B', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FDE047',
    variant: 'pill',
    italic: true,
  },
  'tyc-sports': {
    main: 'TyC',
    sub: 'SP',
    bg: ['#0369A1', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#FFFFFF',
    variant: 'slash',
    italic: true,
  },
  talksport: {
    main: 'tS',
    sub: 'LIVE',
    bg: ['#18181B', '#27272A'],
    fg: '#FACC15',
    accent: '#EAB308',
    variant: 'bold',
  },
  'red-bull-tv': {
    main: 'RB',
    sub: 'TV',
    bg: ['#0F172A', '#1E293B'],
    fg: '#FFFFFF',
    accent: '#E11D48',
    variant: 'slash',
    italic: true,
  },
  'tennis-channel': {
    main: 'TC',
    sub: 'LIVE',
    bg: ['#14532D', '#16A34A'],
    fg: '#FFFFFF',
    accent: '#BEF264',
    variant: 'pill',
  },
  'pga-tour': {
    main: 'PGA',
    sub: 'TOUR',
    bg: ['#0F172A', '#1E3A8A'],
    fg: '#FFFFFF',
    accent: '#EF4444',
    variant: 'frame',
  },
  'nhl-network': {
    main: 'NHL',
    bg: ['#09090B', '#27272A'],
    fg: '#FFFFFF',
    accent: '#94A3B8',
    variant: 'frame',
    italic: true,
  },
  'rally-tv': {
    main: 'WRC',
    sub: 'TV',
    bg: ['#18181B', '#27272A'],
    fg: '#FFFFFF',
    accent: '#F97316',
    variant: 'slash',
    italic: true,
  },
  'bellator-mma': {
    main: 'MMA',
    sub: 'BLLA',
    bg: ['#18181B', '#7F1D1D'],
    fg: '#FFFFFF',
    accent: '#EF4444',
    variant: 'slash',
  },
  'glory-kickboxing': {
    main: 'GLR',
    sub: 'KBX',
    bg: ['#18181B', '#78350F'],
    fg: '#FFFFFF',
    accent: '#F59E0B',
    variant: 'slash',
  },
  'fuel-tv': {
    main: 'FUEL',
    bg: ['#18181B', '#C2410C'],
    fg: '#FFFFFF',
    accent: '#F97316',
    variant: 'bold',
    italic: true,
  },
  'a-sports-pk': {
    main: 'A',
    sub: 'SPORTS',
    bg: ['#064E3B', '#059669'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'bold',
  },
  'ptv-sports': {
    main: 'PTV',
    sub: 'SP',
    bg: ['#14532D', '#15803D'],
    fg: '#FFFFFF',
    accent: '#86EFAC',
    variant: 'split',
  },
  'ten-sports-pk': {
    main: 'TEN',
    sub: 'SP',
    bg: ['#1E3A8A', '#2563EB'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'bold',
    italic: true,
  },
  'dd-sports': {
    main: 'DD',
    sub: 'SP',
    bg: ['#0C4A6E', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#F97316',
    variant: 'pill',
  },
  'willow-sports': {
    main: 'WLW',
    sub: 'CRIC',
    bg: ['#134E4A', '#0D9488'],
    fg: '#FFFFFF',
    accent: '#5EEAD4',
    variant: 'slash',
  },
  'africa-24-sport': {
    top: 'AF24',
    main: 'SP',
    bg: ['#14532D', '#16A34A'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
  },
  'varzesh-tv': {
    main: 'VRZ',
    sub: 'TV',
    bg: ['#115E59', '#0D9488'],
    fg: '#FFFFFF',
    accent: '#99F6E4',
    variant: 'slash',
  },
  'irib-3': {
    top: 'IRIB',
    main: '3',
    bg: ['#1E3A8A', '#1D4ED8'],
    fg: '#FFFFFF',
    accent: '#93C5FD',
    variant: 'pill',
  },
  antenasport: {
    main: 'AS',
    sub: 'RO',
    bg: ['#9F1239', '#E11D48'],
    fg: '#FFFFFF',
    accent: '#FFFFFF',
    variant: 'bold',
    italic: true,
  },
  'san-marino-sport': {
    main: 'SMR',
    sub: 'SP',
    bg: ['#0369A1', '#0284C7'],
    fg: '#FFFFFF',
    accent: '#BAE6FD',
    variant: 'frame',
  },
  'stadium-tv': {
    main: 'STM',
    sub: 'LIVE',
    bg: ['#1E3A8A', '#2563EB'],
    fg: '#FFFFFF',
    accent: '#60A5FA',
    variant: 'bold',
  },
  sportsgrid: {
    main: 'GRD',
    sub: 'LIVE',
    bg: ['#09090B', '#14532D'],
    fg: '#FFFFFF',
    accent: '#4ADE80',
    variant: 'frame',
  },
  'tsn-the-ocho': {
    main: 'TSN',
    sub: '8',
    bg: ['#991B1B', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FECACA',
    variant: 'bold',
    italic: true,
  },
  'trace-sport-stars': {
    main: 'TRC',
    sub: 'STAR',
    bg: ['#4C1D95', '#7C3AED'],
    fg: '#FFFFFF',
    accent: '#DDD6FE',
    variant: 'slash',
  },
  'world-of-freesports': {
    main: 'WOF',
    bg: ['#0C4A6E', '#0EA5E9'],
    fg: '#FFFFFF',
    accent: '#E0F2FE',
    variant: 'bold',
    italic: true,
  },
  'more-than-sports': {
    main: 'MTS',
    sub: 'TV',
    bg: ['#134E4A', '#0F766E'],
    fg: '#FFFFFF',
    accent: '#5EEAD4',
    variant: 'split',
  },
  'ftf-sports': {
    main: 'FTF',
    sub: 'SP',
    bg: ['#9A3412', '#EA580C'],
    fg: '#FFFFFF',
    accent: '#FED7AA',
    variant: 'bold',
    italic: true,
  },
  unbeaten: {
    main: 'UNB',
    bg: ['#0F172A', '#334155'],
    fg: '#FFFFFF',
    accent: '#F97316',
    variant: 'slash',
  },
  strongman: {
    main: 'SCL',
    bg: ['#78350F', '#B45309'],
    fg: '#FFFFFF',
    accent: '#FDE047',
    variant: 'bold',
  },
  'world-poker-tour': {
    main: 'WPT',
    bg: ['#7F1D1D', '#991B1B'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'frame',
  },
  flohockey: {
    top: 'FLO',
    main: 'HKY',
    bg: ['#0C4A6E', '#0369A1'],
    fg: '#FFFFFF',
    accent: '#38BDF8',
    variant: 'split',
  },
  floracing: {
    top: 'FLO',
    main: 'RCE',
    bg: ['#7F1D1D', '#DC2626'],
    fg: '#FFFFFF',
    accent: '#FACC15',
    variant: 'split',
  },
  'racer-intl': {
    main: 'RCR',
    bg: ['#18181B', '#BE123C'],
    fg: '#FFFFFF',
    accent: '#FB7185',
    variant: 'slash',
    italic: true,
  },
};

export function hasSportsChannelEmblem(channelId?: string | null): boolean {
  if (!channelId) return false;
  return Boolean(SPORTS_EMBLEM_MAP[channelId]);
}

export const SportsChannelEmblem: React.FC<{
  channelId: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ channelId, size = 'md' }) => {
  const spec = SPORTS_EMBLEM_MAP[channelId];
  const gradId = React.useId();

  if (!spec) return null;

  const boxClass =
    size === 'lg'
      ? 'w-20 h-20 rounded-[16px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-[8px]'
        : 'w-10 h-10 rounded-[9px]';

  const variant = spec.variant || 'bold';
  const mainLen = spec.main.length;
  const mainFontSize =
    variant === 'split'
      ? mainLen >= 4
        ? 16
        : mainLen === 3
          ? 19
          : 22
      : variant === 'pill'
        ? mainLen === 1
          ? 27
          : 20
        : mainLen >= 4
          ? 18
          : mainLen === 3
            ? 21
            : mainLen === 2
              ? 26
              : 30;

  return (
    <div
      className={`${boxClass} relative flex items-center justify-center shrink-0 overflow-hidden select-none shadow-[0_1px_3px_rgba(0,0,0,0.22)]`}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={spec.bg[0]} />
            <stop offset="100%" stopColor={spec.bg[1]} />
          </linearGradient>
        </defs>

        <rect width="64" height="64" fill={`url(#${gradId})`} />

        {variant === 'slash' && (
          <>
            <polygon points="44,0 64,0 64,22" fill={spec.accent} fillOpacity="0.22" />
            <polygon points="0,56 64,46 64,64 0,64" fill={spec.accent} fillOpacity="0.16" />
            <rect x="10" y="54" width="44" height="3.2" rx="1.6" fill={spec.accent} />
          </>
        )}

        {variant === 'split' && (
          <>
            <rect x="0" y="0" width="64" height="25" fill="#FFFFFF" fillOpacity="0.12" />
            <rect x="0" y="25" width="64" height="1.5" fill={spec.accent} fillOpacity="0.7" />
          </>
        )}

        {variant === 'frame' && (
          <>
            <rect
              x="4.5"
              y="4.5"
              width="55"
              height="55"
              rx="10"
              fill="none"
              stroke={spec.accent}
              strokeWidth="2.4"
              strokeOpacity="0.85"
            />
          </>
        )}

        {variant === 'pill' && (
          <rect
            x="10"
            y="26"
            width="44"
            height="28"
            rx="8"
            fill={spec.accent}
            fillOpacity="0.22"
          />
        )}

        {variant === 'bold' && (
          <rect x="14" y="52" width="36" height="3.2" rx="1.6" fill={spec.accent} />
        )}

        {spec.top && (
          <text
            x="32"
            y={variant === 'split' ? '17.8' : '19.5'}
            textAnchor="middle"
            fill={spec.accent}
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="11.5"
            fontWeight="900"
            letterSpacing="0.8"
          >
            {spec.top}
          </text>
        )}

        <text
          x="32"
          y={
            spec.top
              ? variant === 'split'
                ? '47.5'
                : '48.5'
              : spec.sub
                ? '35.5'
                : '40.5'
          }
          textAnchor="middle"
          fill={spec.fg}
          fontFamily="system-ui, -apple-system, sans-serif"
          fontSize={mainFontSize}
          fontWeight="900"
          fontStyle={spec.italic ? 'italic' : 'normal'}
          letterSpacing={mainLen >= 4 ? '-0.6' : '-0.3'}
        >
          {spec.main}
        </text>

        {spec.sub && !spec.top && (
          <text
            x="32"
            y="49.5"
            textAnchor="middle"
            fill={spec.accent}
            fontFamily="system-ui, -apple-system, sans-serif"
            fontSize="9.8"
            fontWeight="900"
            letterSpacing="1"
          >
            {spec.sub}
          </text>
        )}
      </svg>
    </div>
  );
};
