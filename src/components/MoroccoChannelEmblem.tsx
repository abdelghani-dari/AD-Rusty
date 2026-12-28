import React from 'react';

export type MoroccoChannelKey =
  | '2m'
  | 'al-aoula'
  | 'arryadia'
  | 'arrabia'
  | 'al-maghribia'
  | 'assadissa'
  | 'aflam'
  | 'tamazight'
  | 'laayoune'
  | 'medi1tv'
  | 'mbc-5'
  | 'chada-tv'
  | 'tele-maroc';

export function resolveMoroccoChannelKey(
  id?: string | null,
  name?: string | null
): MoroccoChannelKey | null {
  const s = `${id || ''} ${name || ''}`.toLowerCase().trim();
  if (!s) return null;
  if (/\b2m\b/.test(s) || s.includes('2m-maroc') || s.includes('2m maroc') || s.includes('2m monde')) {
    return '2m';
  }
  if (s.includes('laayoune') || s.includes('العيون')) return 'laayoune';
  if (s.includes('arryadia') || s.includes('arriadia') || s.includes('الرياضية')) return 'arryadia';
  if (s.includes('al-aoula') || s.includes('al aoula') || s.includes('alaoula') || s.includes('al oula') || s.includes('الأولى')) {
    return 'al-aoula';
  }
  if (s.includes('athaqafia') || s.includes('arrabia') || s.includes('الرابعة') || s.includes('الثقافية')) {
    return 'arrabia';
  }
  if (s.includes('maghribia') || s.includes('المغربية')) return 'al-maghribia';
  if (s.includes('assadissa') || s.includes('asadissa') || s.includes('السادسة')) return 'assadissa';
  if (s.includes('aflam') || s.includes('أفلام')) return 'aflam';
  if (s.includes('tamazight') || s.includes('تمازيغت')) return 'tamazight';
  if (s.includes('medi1') || s.includes('medi 1') || s.includes('m1')) {
    if (s.includes('medi') || id === 'medi1tv') return 'medi1tv';
  }
  if (s.includes('mbc-5') || s.includes('mbc 5') || s.includes('mbc5')) return 'mbc-5';
  if (s.includes('chada')) return 'chada-tv';
  if (s.includes('tele maroc') || s.includes('telemaroc') || s.includes('tele-maroc')) return 'tele-maroc';
  return null;
}

/* Official SNRT 5-pointed Moroccan star emblem with bold channel number and Arabic wordmark */
const SnrtStarSvg: React.FC<{
  color: string;
  colorDark: string;
  num: string;
  arabic: string;
  darkTile?: boolean;
}> = ({ color, colorDark, num, arabic, darkTile = false }) => {
  const gradId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="12" y1="6" x2="52" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={color} />
          <stop offset="100%" stopColor={colorDark} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={darkTile ? '#181A20' : '#FFFFFF'} />
      {/* 5-pointed SNRT star */}
      <polygon
        points="32,6 37.9,22.2 55,22.2 41.2,32.2 46.5,48.3 32,38.4 17.5,48.3 22.8,32.2 9,22.2 26.1,22.2"
        fill={`url(#${gradId})`}
      />
      {/* Interlaced inner pentagon highlight */}
      <polygon
        points="32,18.2 39.8,24.1 36.8,33.4 27.2,33.4 24.2,24.1"
        fill={darkTile ? '#181A20' : '#FFFFFF'}
      />
      {/* Channel number centered inside the star */}
      <text
        x="32"
        y="31.5"
        textAnchor="middle"
        fill={colorDark}
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="13.5"
        fontWeight="900"
      >
        {num}
      </text>
      {/* Arabic channel title underneath */}
      <text
        x="32"
        y="58.2"
        textAnchor="middle"
        fill={darkTile ? '#F59E0B' : colorDark}
        fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
        fontSize="10.2"
        fontWeight="800"
      >
        {arabic}
      </text>
    </svg>
  );
};

export const MoroccoChannelEmblem: React.FC<{
  channelKey: MoroccoChannelKey;
  size?: 'sm' | 'md' | 'lg';
}> = ({ channelKey, size = 'md' }) => {
  const boxClass =
    size === 'lg'
      ? 'w-20 h-20 rounded-[16px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-[8px]'
        : 'w-10 h-10 rounded-[9px]';

  const renderSvg = () => {
    switch (channelKey) {
      case '2m':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#FFFFFF" />
            {/* Left solid black square with crisp white 2M */}
            <rect x="6" y="15" width="27" height="34" rx="2.5" fill="#111114" />
            <text
              x="19.5"
              y="38.2"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="17"
              fontWeight="900"
              letterSpacing="-0.8"
            >
              2M
            </text>
            {/* Right colorful 8-petal geometric pinwheel burst */}
            <g transform="translate(46.5 32)">
              <polygon points="0,-3 2.8,-11.5 -1.4,-12.2" fill="#EF4444" />
              <polygon points="2.2,-2.2 10.6,-6.8 8.2,-10.2" fill="#F97316" />
              <polygon points="3,0 12.2,1.6 11.4,-2.6" fill="#EAB308" />
              <polygon points="2.2,2.2 9.4,9.2 11.4,5.4" fill="#22C55E" />
              <polygon points="0,3 -1.2,12.2 3,11.4" fill="#06B6D4" />
              <polygon points="-2.2,2.2 -9.4,9.2 -5.4,11.4" fill="#2563EB" />
              <polygon points="-3,0 -11.8,-2.2 -11.4,2.2" fill="#7C3AED" />
              <polygon points="-2.2,-2.2 -8.4,-10.0 -10.8,-6.2" fill="#EC4899" />
              <circle cx="0" cy="0" r="3.4" fill="#FFFFFF" />
            </g>
          </svg>
        );

      case 'al-aoula':
        return (
          <SnrtStarSvg
            color="#F58220"
            colorDark="#D96208"
            num="1"
            arabic="الأولى"
          />
        );

      case 'arryadia':
        return (
          <SnrtStarSvg
            color="#0B74C4"
            colorDark="#00529B"
            num="3"
            arabic="الرياضية"
          />
        );

      case 'arrabia':
        return (
          <SnrtStarSvg
            color="#8F247A"
            colorDark="#6A1459"
            num="4"
            arabic="الثقافية"
          />
        );

      case 'al-maghribia':
        return (
          <SnrtStarSvg
            color="#8C99B0"
            colorDark="#64748B"
            num="5"
            arabic="المغربية"
          />
        );

      case 'assadissa':
        return (
          <SnrtStarSvg
            color="#1EA45B"
            colorDark="#0F7A3E"
            num="6"
            arabic="السادسة"
          />
        );

      case 'aflam':
        return (
          <SnrtStarSvg
            color="#C42525"
            colorDark="#911515"
            num="7"
            arabic="أفلام"
          />
        );

      case 'tamazight':
        return (
          <SnrtStarSvg
            color="#DDA328"
            colorDark="#B37910"
            num="8"
            arabic="تمازيغت"
          />
        );

      case 'laayoune':
        return (
          <SnrtStarSvg
            color="#F59E0B"
            colorDark="#D97706"
            num="1"
            arabic="العيون"
            darkTile
          />
        );

      case 'medi1tv':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#FFFFFF" />
            {/* Modern M1 mark: bold geometric black M + vibrant red 1 */}
            <path
              d="M9 46V21.5c0-2.2 2.4-3.5 4.2-2.2l11.3 9.2 11.3-9.2c1.8-1.3 4.2 0 4.2 2.2V46h-7.2V30.8L24.5 37.5l-8.3-6.7V46H9Z"
              fill="#111216"
            />
            <path
              d="M44.5 23.2L51.2 18.5H55V46h-7.4V26.6l-3.1 2.2v-5.6Z"
              fill="#E62020"
            />
          </svg>
        );

      case 'mbc-5':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#FFFFFF" />
            <text
              x="32"
              y="40.5"
              textAnchor="middle"
              fill="#00AEEF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="36"
              fontWeight="900"
            >
              5
            </text>
            <text
              x="32"
              y="55.5"
              textAnchor="middle"
              fill="#0284C7"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="12.5"
              fontWeight="900"
              letterSpacing="0.4"
            >
              mbc
            </text>
          </svg>
        );

      case 'chada-tv':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#FFFFFF" />
            <rect x="6" y="6" width="52" height="52" rx="10" fill="#E11D2A" />
            <path d="M6 42h52v6a10 10 0 0 1-10 10H16A10 10 0 0 1 6 48v-6Z" fill="#111114" />
            <text
              x="30"
              y="32"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
              fontSize="18"
              fontWeight="800"
            >
              شدى
            </text>
            <text
              x="49"
              y="37"
              textAnchor="middle"
              fill="#FFFFFF"
              fillOpacity="0.92"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="7.2"
              fontWeight="800"
            >
              TV
            </text>
            <text
              x="32"
              y="52.8"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="9.2"
              fontWeight="800"
              letterSpacing="1.1"
            >
              CHADA
            </text>
          </svg>
        );

      case 'tele-maroc':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#0F172A" />
            <text
              x="32"
              y="37"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="21"
              fontWeight="900"
              letterSpacing="-0.8"
            >
              T<tspan fill="#F97316">M</tspan>
            </text>
            <text
              x="32"
              y="52"
              textAnchor="middle"
              fill="#94A3B8"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="7.5"
              fontWeight="800"
              letterSpacing="0.8"
            >
              MAROC
            </text>
          </svg>
        );
    }
  };

  return (
    <div
      className={`${boxClass} relative flex items-center justify-center shrink-0 overflow-hidden select-none shadow-[0_1px_3px_rgba(0,0,0,0.22)]`}
    >
      {renderSvg()}
    </div>
  );
};
