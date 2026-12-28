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
  | 'alkass-2'
  | 'alkass-3'
  | 'alkass-4'
  | 'eurosport-1'
  | 'eurosport-2'
  | 'lequipe'
  | 'dubai-sports-1'
  | 'esport3';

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
  if (s.includes('alkass-4') || s.includes('alkass 4') || s.includes('al kass 4') || s.includes('alkass four')) {
    return 'alkass-4';
  }
  if (s.includes('alkass-3') || s.includes('alkass 3') || s.includes('al kass 3') || s.includes('alkass three')) {
    return 'alkass-3';
  }
  if (s.includes('alkass-2') || s.includes('alkass 2') || s.includes('al kass 2') || s.includes('alkass two')) {
    return 'alkass-2';
  }
  if (s.includes('alkass-1') || s.includes('alkass 1') || s.includes('al kass 1') || s.includes('alkass one') || s.includes('alkass')) {
    return 'alkass-1';
  }
  if (s.includes('eurosport-2') || s.includes('eurosport 2')) return 'eurosport-2';
  if (s.includes('eurosport-1') || s.includes('eurosport 1') || s.includes('eurosport')) return 'eurosport-1';
  if (s.includes('lequipe') || s.includes("l'equipe") || s.includes("l'équipe")) return 'lequipe';
  if (s.includes('dubai-sports') || s.includes('dubai sports')) return 'dubai-sports-1';
  if (s.includes('esport3') || s.includes('esport 3')) return 'esport3';
  return null;
}

const SNRT_ANGLES = [0, 72, 144, 216, 288] as const;

/* Official SNRT 5-pointed Moroccan star: 5 mathematically identical 72°-rotated arms around an inverted inner pentagon */
const SnrtStarSvg: React.FC<{
  color: string;
  colorDark: string;
  num: string;
  arabic: string;
}> = ({ color, colorDark, num, arabic }) => {
  const gradId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="12" y1="6" x2="52" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={color} />
          <stop offset="100%" stopColor={colorDark} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill="#FFFFFF" />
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
      <g stroke="#FFFFFF" strokeWidth="0.9" strokeLinecap="round">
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
        fill={colorDark}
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
        fill={colorDark}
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

/* Abu Dhabi Sports brand emblem: full-bleed royal blue + golden sheen, big brilliant numeral | vertical bar | Ad over golden sports */
const AdSportsSvg: React.FC<{ num: '1' | '2' }> = ({ num }) => {
  const bgId = React.useId();
  const goldId = React.useId();
  const numId = React.useId();
  const glowId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#071947" />
          <stop offset="52%" stopColor="#0F3585" />
          <stop offset="100%" stopColor="#1B2A52" />
        </linearGradient>
        <radialGradient id={glowId} cx="78%" cy="76%" r="62%">
          <stop offset="0%" stopColor="#FACC15" stopOpacity="0.34" />
          <stop offset="60%" stopColor="#F59E0B" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#071947" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={numId} x1="0" y1="12" x2="0" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="36" x2="0" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF9C3" />
          <stop offset="48%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${bgId})`} />
      <rect width="64" height="64" fill={`url(#${glowId})`} />
      {/* Subtle diagonal premium glass facet */}
      <polygon points="0,0 32,0 18,64 0,64" fill="#FFFFFF" fillOpacity="0.05" />
      {/* Big brilliant golden-silver channel number on the left */}
      <text
        x="14.5"
        y="43.5"
        textAnchor="middle"
        fill={`url(#${numId})`}
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="31"
        fontWeight="900"
        letterSpacing="-1"
      >
        {num}
      </text>
      {/* Crisp vertical golden-white separator bar */}
      <rect x="25.5" y="16" width="1.9" height="32" rx="0.95" fill="#FDE047" fillOpacity="0.88" />
      {/* Compact 'Ad' (uppercase A, lowercase d) over brilliant golden 'sports' */}
      <text
        x="45.5"
        y="31.5"
        textAnchor="middle"
        fill="#F8FAFC"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="17"
        fontWeight="900"
        letterSpacing="-0.5"
      >
        Ad
      </text>
      <text
        x="45.5"
        y="44.2"
        textAnchor="middle"
        fill={`url(#${goldId})`}
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="9.8"
        fontWeight="900"
        letterSpacing="0.2"
      >
        sports
      </text>
    </svg>
  );
};

/* Al Kass official minimalist emblem: deep burgundy gradient, iconic crisp white 7-hook + clean white pill with one/two/three/four */
const ALKASS_WORDS: Record<'1' | '2' | '3' | '4', string> = {
  '1': 'one',
  '2': 'two',
  '3': 'three',
  '4': 'four',
};

const AlKassSvg: React.FC<{ num: '1' | '2' | '3' | '4' }> = ({ num }) => {
  const gradId = React.useId();
  const word = ALKASS_WORDS[num];
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#831032" />
          <stop offset="55%" stopColor="#650B25" />
          <stop offset="100%" stopColor="#3F0616" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${gradId})`} />
      {/* Subtle diagonal broadcast depth */}
      <polygon points="34,0 64,0 64,64 20,64" fill="#FFFFFF" fillOpacity="0.045" />
      {/* Authentic white Al Kass 7-shaped curved L-hook mark on the left */}
      <path
        d="M9.5 18.5H24.5C26.4 18.5 27.8 19.9 27.8 21.8V45.5C27.8 46.9 26.7 48 25.3 48H22.2V24.2H9.5C8.1 24.2 7 23.1 7 21.7V21C7 19.6 8.1 18.5 9.5 18.5Z"
        fill="#FFFFFF"
      />
      {/* Crisp white rounded-outline badge holding one / two / three / four */}
      <rect
        x="31.5"
        y="25.5"
        width="25.5"
        height="17"
        rx="4.2"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.9"
      />
      <text
        x="44.25"
        y="37.2"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize={word.length >= 5 ? '7.8' : word.length === 4 ? '8.6' : '9.6'}
        fontWeight="700"
        letterSpacing="-0.15"
      >
        {word}
      </text>
    </svg>
  );
};

const EurosportSvg: React.FC<{ num: '1' | '2' }> = ({ num }) => {
  const bgId = React.useId();
  return (
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#071236" />
          <stop offset="100%" stopColor="#12276B" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#${bgId})`} />
      {/* Signature Eurosport red corner accent */}
      <rect x="0" y="55" width="64" height="9" fill="#E11D48" />
      {/* Crisp white star + E1 / E2 */}
      <polygon
        points="16,15 17.9,20.2 23.4,20.2 18.9,23.4 20.6,28.6 16,25.5 11.4,28.6 13.1,23.4 8.6,20.2 14.1,20.2"
        fill="#FFFFFF"
      />
      <text
        x="41"
        y="37.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="24"
        fontWeight="900"
        letterSpacing="-1"
      >
        E{num}
      </text>
      <text
        x="32"
        y="50.5"
        textAnchor="middle"
        fill="#93C5FD"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize="7.4"
        fontWeight="800"
        letterSpacing="1.1"
      >
        EUROSPORT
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
            colorDark="#C27803"
            num="1"
            arabic="العيون"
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
            {/* Full-bleed edge-to-edge Chada brand tile (no outer white frame): red top, thin white rule, pure black bottom */}
            <rect x="0" y="0" width="64" height="44" fill="#E10613" />
            <rect x="0" y="44" width="64" height="1.2" fill="#FFFFFF" />
            <rect x="0" y="45.2" width="64" height="18.8" fill="#09090B" />
            {/* Centered bold Arabic شدى */}
            <text
              x="32"
              y="28.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
              fontSize="19"
              fontWeight="800"
            >
              شدى
            </text>
            {/* Clean centered CHADA wordmark ONLY (no TV suffix) */}
            <text
              x="32"
              y="58.2"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="10.8"
              fontWeight="600"
              letterSpacing="1.35"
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

      case 'ad-sports-1':
        return <AdSportsSvg num="1" />;

      case 'ad-sports-2':
        return <AdSportsSvg num="2" />;

      case 'alkass-1':
        return <AlKassSvg num="1" />;

      case 'alkass-2':
        return <AlKassSvg num="2" />;

      case 'alkass-3':
        return <AlKassSvg num="3" />;

      case 'alkass-4':
        return <AlKassSvg num="4" />;

      case 'eurosport-1':
        return <EurosportSvg num="1" />;

      case 'eurosport-2':
        return <EurosportSvg num="2" />;

      case 'lequipe':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#D91920" />
            <text
              x="32"
              y="36.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="11.5"
              fontWeight="900"
              letterSpacing="0.3"
            >
              L&apos;ÉQUIPE
            </text>
            <rect x="14" y="42.5" width="36" height="2.2" rx="1.1" fill="#FFFFFF" fillOpacity="0.85" />
          </svg>
        );

      case 'dubai-sports-1':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#0B2466" />
            <polygon points="36,0 64,0 64,64 24,64" fill="#1D4ED8" fillOpacity="0.45" />
            <text
              x="32"
              y="34"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="20"
              fontWeight="900"
              letterSpacing="-0.5"
            >
              DS<tspan fill="#38BDF8">1</tspan>
            </text>
            <text
              x="32"
              y="50"
              textAnchor="middle"
              fill="#CBD5E1"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="7.4"
              fontWeight="800"
              letterSpacing="1.1"
            >
              DUBAI SPORTS
            </text>
          </svg>
        );

      case 'esport3':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full select-none" aria-hidden="true">
            <rect width="64" height="64" fill="#065F46" />
            <polygon points="0,44 64,34 64,64 0,64" fill="#047857" />
            <text
              x="32"
              y="39"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="24"
              fontWeight="900"
              letterSpacing="-0.8"
            >
              E<tspan fill="#6EE7B7">3</tspan>
            </text>
            <text
              x="32"
              y="53"
              textAnchor="middle"
              fill="#D1FAE5"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontSize="7.5"
              fontWeight="800"
              letterSpacing="1"
            >
              ESPORT3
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
