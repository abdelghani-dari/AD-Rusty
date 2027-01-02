import React from 'react';
type Props = { channelId: string; name: string; size?: 'sm' | 'md' | 'lg' };
const PALETTES = [['#E11D48','#9F1239'],['#111827','#374151'],['#2563EB','#1D4ED8'],['#7C3AED','#5B21B6'],['#0891B2','#155E75'],['#B91C1C','#7F1D1D'],['#0F766E','#115E59'],['#D97706','#92400E']] as const;
export const TurkishChannelEmblem: React.FC<Props> = ({ channelId, name, size = 'md' }) => {
  const hash = Array.from(channelId).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const [primary, secondary] = PALETTES[hash % PALETTES.length];
  const label = name.replace(/\b(HD|FHD|UHD|4K|TR)\b/gi, '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).join(' ').slice(0, 12).toUpperCase();
  const box = size === 'lg' ? 'w-20 h-20 rounded-[16px]' : size === 'sm' ? 'w-9 h-9 rounded-[8px]' : 'w-10 h-10 rounded-[9px]';
  return <div className={`${box} shrink-0 overflow-hidden bg-white shadow-sm`}>
    <svg viewBox="0 0 64 64" className="w-full h-full select-none" role="img" aria-label={`${name} Turkish channel emblem`}>
      <defs><linearGradient id={`tr-${channelId}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={primary}/><stop offset="1" stopColor={secondary}/></linearGradient></defs>
      <rect width="64" height="64" rx="9" fill={`url(#tr-${channelId})`}/>
      <path d="M17 12a11 11 0 1 0 0 22a9 9 0 1 1 0-22Z" fill="#fff"/>
      <path d="m27 14 2.2 5.4 5.8.4-4.5 3.7 1.5 5.6-5-3.1-4.9 3.1 1.5-5.6-4.5-3.7 5.8-.4Z" fill="#fff"/>
      <path d="M7 42h50v15H7z" fill="#fff" fillOpacity=".96"/>
      <text x="32" y="52.2" textAnchor="middle" fill={secondary} fontFamily="Arial,sans-serif" fontSize={label.length>8?7.2:label.length>5?8.5:10} fontWeight="900">{label||'TURK'}</text>
    </svg>
  </div>;
};
