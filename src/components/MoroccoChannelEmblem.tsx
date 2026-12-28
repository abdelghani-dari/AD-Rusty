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
  | 'tele-maroc'
  | 'ad-sports-1'
  | 'ad-sports-2'
  | 'alkass-1'
  | 'alkass-2';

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
  if (
    s.includes('al-aoula') ||
    s.includes('al aoula') ||
    s.includes('alaoula') ||
    s.includes('al oula') ||
    s.includes('الأولى')
  ) {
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
  if (s.includes('ad-sports-2') || s.includes('ad sports 2') || s.includes('abu dhabi sports 2')) {
    return 'ad-sports-2';
  }
  if (s.includes('ad-sports-1') || s.includes('ad sports 1') || s.includes('abu dhabi sports 1') || s.includes('ad sports')) {
    return 'ad-sports-1';
  }
  if (s.includes('alkass-2') || s.includes('alkass 2') || s.includes('al kass 2')) {
    return 'alkass-2';
  }
  if (s.includes('alkass-1') || s.includes('alkass 1') || s.includes('al kass 1') || s.includes('alkass')) {
    return 'alkass-1';
  }
  return null;
}

const SNRT_ANGLES = [0, 72, 144, 216, 288] as const;

/* Official SNRT 5-pointed Moroccan star: 5 mathematically identical 72°-rotated arms around an inverted inner pentagon */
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
      {/* 5 identical arms rotated every 72° around (32, 27.5) so the top triangle matches the exact size & thickness of all 4 others */}
      <g fill={`url(#${gradId})`}>
        {SNRT_ANGLES.map((deg) => (
          <polygon
            key={deg}
            points="32,5.3 37.9,19.1 26.1,19.1"
            transform={`rotate(${deg} 32 27.5)`}
          />
        ))}
      </g>
      {/* Crisp subtle white interlocking separators between the 5 arms */}
      <g stroke={darkTile ? '#181A20' : '#FFFFFF'} strokeWidth="0.9" strokeLinecap="round">
        {SNRT_ANGLES.map((deg) => (
          <line
            key={deg}
            x1="37.9"
            y1="19.1"
            x2="35.3"
            y2="23.0"
            transform={`rotate(${deg} 32 27.5)`}
          />
        ))}
      </g>
      {/* Channel number optically centered inside the inverted pentagon */}
      <text
        x="32"
        y="32.2"
        textAnchor="middle"
        fill={darkTile ? '#F59E0B' : colorDark}
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="14.2"
        fontWeight="900"
      >
        {num}
      </text>
      {/* Arabic channel title underneath */}
      <text
        x="32"
        y="58.4"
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

const TWO_M_BLADES: Array<{ deg: number; color: string }> = [
  { deg: 0, color: '#F97316' },
  { deg: 45, color: '#E11D48' },
  { deg: 90, color: '#C026D3' },
  { deg: 135, color: '#7C3AED' },
  { deg: 180, color: '#2563EB' },
  { deg: 225, color: '#0891B2' },
  { deg: 270, color: '#16A34A' },
  { deg: 315, color: '#EAB308' },
];

const AdSportsSvg: React.FC<{ num: '1' | '2' }> = ({ num }) => {
  const gradId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0C2D6B" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${gradId})`} />
      {/* Subtle diagonal broadcast ribbon */}
      <polygon points="38,0 64,0 64,64 26,64" fill="#FFFFFF" fillOpacity="0.07" />
      <text
        x="24"
        y="34"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="21"
        fontWeight="900"
        letterSpacing="-1"
      >
        AD
      </text>
      <rect x="40" y="15" width="16" height="21" rx="4" fill="#38BDF8" />
      <text
        x="48"
        y="31.5"
        textAnchor="middle"
        fill="#082F49"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="16"
        fontWeight="900"
      >
        {num}
      </text>
      <text
        x="32"
        y="51.5"
        textAnchor="middle"
        fill="#BAE6FD"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="9.5"
        fontWeight="800"
        letterSpacing="1.1"
      >
        SPORTS
      </text>
    </svg>
  );
};

const AlKassSvg: React.FC<{ num: '1' | '2' }> = ({ num }) => {
  const gradId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6D102A" />
          <stop offset="100%" stopColor="#9F1239" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${gradId})`} />
      <rect x="0" y="42" width="64" height="22" fill="#18080E" fillOpacity="0.45" />
      <text
        x="26"
        y="33"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="14.5"
        fontWeight="900"
        letterSpacing="-0.3"
      >
        KASS
      </text>
      <rect x="46" y="16" width="12.5" height="20" rx="3.5" fill="#F59E0B" />
      <text
        x="52.25"
        y="31"
        textAnchor="middle"
        fill="#2A0A12"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="14.5"
        fontWeight="900"
      >
        {num}
      </text>
      <text
        x="32"
        y="55.5"
        textAnchor="middle"
        fill="#FDE68A"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="8.6"
        fontWeight="800"
        letterSpacing="1"
      >
        AL KASS HD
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
            {/* Left solid charcoal-black rectangle with bold white 2M */}
            <rect x="4.5" y="14.5" width="27.5" height="35" rx="1.6" fill="#18181B" />
            <text
              x="18.25"
              y="38.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="17.5"
              fontWeight="900"
              letterSpacing="-0.9"
            >
              2M
            </text>
            {/* Right pale sky-tinted square housing the tight 8-blade interlocking pinwheel */}
            <rect x="33" y="14.5" width="26.5" height="35" rx="1.6" fill="#EFF6FF" />
            <g transform="translate(46.25 32)">
              {TWO_M_BLADES.map((blade) => (
                <polygon
                  key={blade.deg}
                  points="1.4,-3.8 6.4,-4.9 2.3,-11.9 -2.5,-8.6"
                  fill={blade.color}
                  transform={`rotate(${blade.deg})`}
                />
              ))}
              <circle cx="0" cy="0" r="3.6" fill="#EFF6FF" />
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
            <rect x="5" y="5" width="54" height="54" rx="10" fill="#DC1F2A" />
            <path d="M5 42.5h54V49a10 10 0 0 1-10 10H15A10 10 0 0 1 5 49v-6.5Z" fill="#111114" />
            {/* Centered Arabic شدى with generous side margins — never overflows left or collides with TV */}
            <text
              x="32"
              y="29.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
              fontSize="16"
              fontWeight="800"
            >
              شدى
            </text>
            {/* Clean non-overlapping CHADA TV wordmark in the dark base strip */}
            <text
              x="32"
              y="53.6"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="8.4"
              fontWeight="800"
              letterSpacing="0.7"
            >
              CHADA <tspan fill="#F87171">TV</tspan>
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

      case 'ad-sports-1':
        return <AdSportsSvg num="1" />;

      case 'ad-sports-2':
        return <AdSportsSvg num="2" />;

      case 'alkass-1':
        return <AlKassSvg num="1" />;

      case 'alkass-2':
        return <AlKassSvg num="2" />;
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
