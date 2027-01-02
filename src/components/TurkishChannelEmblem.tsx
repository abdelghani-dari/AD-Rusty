import React from 'react';

type Props = { channelId: string; name: string; size?: 'sm' | 'md' | 'lg' };

export const TurkishChannelEmblem: React.FC<Props> = ({ channelId, name, size = 'md' }) => {
  const cleanName = name
    .replace(/\b(TURKEY|TURKISH|TR|HD|FHD|UHD|4K|HEVC)\b/gi, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleanName.split(' ').filter(Boolean);
  const label = (words.length > 1
    ? words.slice(0, 3).map((word) => word[0]).join('')
    : (words[0] || 'TV').slice(0, 5)
  ).slice(0, 4).toUpperCase();

  const box = size === 'lg'
    ? 'w-20 h-20 rounded-[16px]'
    : size === 'sm'
      ? 'w-9 h-9 rounded-[8px]'
      : 'w-10 h-10 rounded-[9px]';
  const gradientId = `tr-flag-${channelId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <div className={`${box} relative shrink-0 overflow-hidden bg-[#E30A17] shadow-sm`}>
      <svg viewBox="0 0 64 64" className="w-full h-full select-none" role="img" aria-label={`TR ${name}`}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F21B2D" />
            <stop offset="1" stopColor="#B5091B" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="9" fill={`url(#${gradientId})`} />
        <circle cx="23" cy="24" r="15" fill="#fff" />
        <circle cx="29" cy="20" r="12.2" fill="#D70A20" />
        <path d="m42 12 2.9 7.1 7.6.5-5.9 4.8 1.9 7.3-6.5-4-6.4 4 1.9-7.3-5.9-4.8 7.6-.5Z" fill="#fff" />
        <rect x="6" y="43" width="52" height="15" rx="4" fill="#170B10" fillOpacity=".78" />
        <text x="32" y="53.5" textAnchor="middle" fill="#fff" fontFamily="Arial,sans-serif" fontSize="9.5" fontWeight="900" letterSpacing=".5">
          {label || 'TV'}
        </text>
        <rect x="43" y="4" width="17" height="11" rx="3.5" fill="#fff" />
        <text x="51.5" y="12" textAnchor="middle" fill="#D70A20" fontFamily="Arial,sans-serif" fontSize="6.5" fontWeight="900">
          TR
        </text>
      </svg>
    </div>
  );
};
