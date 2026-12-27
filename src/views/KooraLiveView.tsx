import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ActionSheet } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';
import { ArcSpinner } from '../components/CustomIcons';

export type KooraCategory = 'all' | 'morocco' | 'sports' | 'custom';
export type StreamServerKind = 'hls' | 'iframe';

export interface StreamServer {
  id: string;
  label: string;
  url: string;
  kind: StreamServerKind;
}

export interface KooraChannel {
  id: string;
  name: string;
  shortCode: string;
  subtitle: string;
  category: Exclude<KooraCategory, 'all'>;
  region: string;
  logoUrl: string;
  poster: string;
  accent: string;
  servers: StreamServer[];
  isCustom?: boolean;
  matchTokens?: string[];
}

const CUSTOM_CHANNELS_KEY = 'ad_rusty_koora_custom_v2';
const LAST_CHANNEL_KEY = 'ad_rusty_koora_last_channel_v2';

const POSTER_STADIUM = '/src/assets/images/art_koora_live_1798395984143.jpg';
const POSTER_PITCH = '/src/assets/images/thumb_arryadia_pitch_1798395986028.jpg';
const POSTER_STUDIO = '/src/assets/images/thumb_2m_studio_1798395987745.jpg';
const POSTER_ARENA = '/src/assets/images/thumb_sports_arena_1798395986110.jpg';

const BASE_CHANNELS: KooraChannel[] = [
  {
    id: '2m-maroc',
    name: '2M Maroc HD',
    shortCode: '2M',
    subtitle: 'Morocco National & Monde',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://i.imgur.com/MvpntzA.png',
    poster: POSTER_STUDIO,
    accent: '#DC2626',
    matchTokens: ['2m', '2m monde', '2m maroc'],
    servers: [
      {
        id: '2m-s1',
        label: 'Server 1',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/2m_monde/live.livx/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: '2m-s2',
        label: 'Server 2',
        url: 'https://d2qh3gh0k5vp3v.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-n6pess5lwbghr/2M_ES.m3u8',
        kind: 'hls',
      },
      {
        id: '2m-s3',
        label: 'Server 3',
        url: 'http://185.9.2.18/chid_218/index.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'arryadia',
    name: 'Arryadia HD',
    shortCode: 'ARR',
    subtitle: 'SNRT Moroccan Sports',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://i.imgur.com/XjzK3gZ.png',
    poster: POSTER_PITCH,
    accent: '#EA580C',
    matchTokens: ['arryadia', 'arriadia'],
    servers: [
      {
        id: 'arr-s1',
        label: 'Server 1',
        url: 'http://149.100.11.252:8000/play/a065/index.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'bein-xtra',
    name: 'beIN SPORTS XTRA',
    shortCode: 'XTRA',
    subtitle: 'Live Football & Highlights',
    category: 'sports',
    region: 'International',
    logoUrl: 'https://i.ibb.co/HT49GPmB/XTRA-2.png',
    poster: POSTER_STADIUM,
    accent: '#7C3AED',
    matchTokens: ['bein sports xtra', 'bein xtra'],
    servers: [
      {
        id: 'bx-s1',
        label: 'Server 1',
        url: 'https://bein-xtra-bein.amagi.tv/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'bx-s2',
        label: 'Server 2',
        url: 'https://dc1644a9jazgj.cloudfront.net/beIN_Sports_Xtra_Espanol.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'bein-news',
    name: 'beIN SPORTS NEWS',
    shortCode: 'beIN',
    subtitle: 'Live Sports News',
    category: 'sports',
    region: 'MENA',
    logoUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/BeIN_Sports_News_logo.svg',
    poster: POSTER_ARENA,
    accent: '#7C3AED',
    matchTokens: ['bein sports news', 'bein news'],
    servers: [
      {
        id: 'bn-s1',
        label: 'Server 1',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCJ5v_MCY6GNUBTO8-D3XoAg&autoplay=1&rel=0',
        kind: 'iframe',
      },
      {
        id: 'bn-s2',
        label: 'Server 2',
        url: 'https://www.youtube.com/embed/live_stream?channel=UC5_YPu0p_t9v8kT22v3a5tA&autoplay=1&rel=0',
        kind: 'iframe',
      },
    ],
  },
  {
    id: 'mbc-5',
    name: 'MBC 5 HD',
    shortCode: 'MBC5',
    subtitle: 'Maghreb & Morocco HD',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://i.imgur.com/fRWaDyF.png',
    poster: POSTER_STUDIO,
    accent: '#EA580C',
    matchTokens: ['mbc 5', 'mbc5'],
    servers: [
      {
        id: 'mbc5-s1',
        label: 'Server 1',
        url: 'https://shd-gcp-live.edgenextcdn.net/live/bitmovin-mbc-5/ee6b000cee0629411b666ab26cb13e9b/index.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'medi1tv',
    name: 'Medi1TV HD',
    shortCode: 'M1',
    subtitle: 'Maghreb, Arabic & Afrique',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://i.imgur.com/F5OFQsp.jpeg',
    poster: POSTER_STUDIO,
    accent: '#0284C7',
    matchTokens: ['medi1tv', 'medi 1'],
    servers: [
      {
        id: 'm1-s1',
        label: 'Server 1',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-maghreb_jnbspmg/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'm1-s2',
        label: 'Server 2',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-arabic_g90v4ec/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'm1-s3',
        label: 'Server 3',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-afrique_tm7tu45/playlist.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'chada-tv',
    name: 'Chada TV HD',
    shortCode: 'CHD',
    subtitle: 'Morocco Live TV',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://freebox.cdn.scw.iliad.fr/medium_Logo_chada_tv_2ee1412d38.png',
    poster: POSTER_STUDIO,
    accent: '#D97706',
    matchTokens: ['chada tv'],
    servers: [
      {
        id: 'chd-s1',
        label: 'Server 1',
        url: 'https://edge13.vedge.infomaniak.com/livecast/ik:chadatv/manifest.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'real-madrid-tv',
    name: 'Real Madrid TV HD',
    shortCode: 'RMTV',
    subtitle: 'Club Football Live',
    category: 'sports',
    region: 'Spain',
    logoUrl: 'https://i.imgur.com/5pMo7dL.png',
    poster: POSTER_STADIUM,
    accent: '#2563EB',
    matchTokens: ['real madrid tv'],
    servers: [
      {
        id: 'rm-s1',
        label: 'Server 1',
        url: 'https://rmtv.akamaized.net/hls/live/2043154/rmtv-en-web/master.m3u8',
        kind: 'hls',
      },
      {
        id: 'rm-s2',
        label: 'Server 2',
        url: 'http://88.212.15.50/live/real_madrid_tv/index.m3u8',
        kind: 'hls',
      },
      {
        id: 'rm-s3',
        label: 'Server 3',
        url: 'http://90.163.85.113:8093/stream/26/index.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'fifa-plus',
    name: 'FIFA+ Live HD',
    shortCode: 'FIFA',
    subtitle: 'World Football Coverage',
    category: 'sports',
    region: 'Global',
    logoUrl: 'https://i.imgur.com/xy9ZxVO.png',
    poster: POSTER_PITCH,
    accent: '#059669',
    matchTokens: ['fifa+'],
    servers: [
      {
        id: 'fp-s1',
        label: 'Server 1',
        url: 'https://95cedebd.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/Vml6aW9fRklGQVBsdXNFbmdsaXNoX0hMUw/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'fp-s2',
        label: 'Server 2',
        url: 'https://37b4c228.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWZyX0ZJRkFQbHVzRnJlbmNoX0hMUw/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'fp-s3',
        label: 'Server 3',
        url: 'https://d2w9q46ikgrcwx.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-of5cbk3sav3w5/v1/sysdata_s_p_a_fifa_7/samsungheadend_us/latest/main/hls/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'fp-s4',
        label: 'Server 4',
        url: 'https://d63fabad.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWVzX0ZJRkFQbHVzU3BhbmlzaF9ITFM/playlist.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'cbs-golazo',
    name: 'CBS Sports Golazo',
    shortCode: 'GOL',
    subtitle: '24/7 Football Studio',
    category: 'sports',
    region: 'International',
    logoUrl: 'https://i.imgur.com/eMjutHS.png',
    poster: POSTER_ARENA,
    accent: '#0284C7',
    matchTokens: ['cbs sports golazo', 'cbs sports hq'],
    servers: [
      {
        id: 'cbs-s1',
        label: 'Server 1',
        url: 'https://dai.google.com/linear/hls/event/7f3Wv6f7QEKfQna22jHqLQ/master.m3u8',
        kind: 'hls',
      },
      {
        id: 'cbs-s2',
        label: 'Server 2',
        url: 'https://jmp2.uk/plu-5e9f2c05172a0f0007db4786.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'al-iraqia-sport',
    name: 'Al Iraqia Sport',
    shortCode: 'IRQ',
    subtitle: 'MENA Football Live',
    category: 'sports',
    region: 'MENA',
    logoUrl: 'https://i.imgur.com/DrrlxTO.png',
    poster: POSTER_PITCH,
    accent: '#059669',
    matchTokens: ['al iraqia sport', 'iraqia sport'],
    servers: [
      {
        id: 'irq-s1',
        label: 'Server 1',
        url: 'https://imn-live.esite-lab.com/hls/iraqia-sports-1.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'bahrain-sports-1',
    name: 'Bahrain Sports 1',
    shortCode: 'BHR',
    subtitle: 'Gulf Sports Live',
    category: 'sports',
    region: 'Bahrain',
    logoUrl: 'https://i.imgur.com/fBpLsbC.png',
    poster: POSTER_ARENA,
    accent: '#DC2626',
    matchTokens: ['bahrain sports 1'],
    servers: [
      {
        id: 'bhr-s1',
        label: 'Server 1',
        url: 'https://5c7b683162943.streamlock.net/live/ngrp:sportsone_all/playlist.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'oman-sports',
    name: 'Oman Sports TV',
    shortCode: 'OMN',
    subtitle: 'Arab Sports Live',
    category: 'sports',
    region: 'Oman',
    logoUrl: 'https://i.imgur.com/1omi7p8.png',
    poster: POSTER_PITCH,
    accent: '#EA580C',
    matchTokens: ['oman sports'],
    servers: [
      {
        id: 'omn-s1',
        label: 'Server 1',
        url: 'https://partneta.cdn.mgmlcdn.com/omsport/smil:omsport.stream.smil/chunklist.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'jordan-sport',
    name: 'Jordan Sport HD',
    shortCode: 'JOR',
    subtitle: 'MENA Matches HD',
    category: 'sports',
    region: 'Jordan',
    logoUrl: 'https://i.imgur.com/2EmrZPQ.png',
    poster: POSTER_STADIUM,
    accent: '#16A34A',
    matchTokens: ['jordan sport'],
    servers: [
      {
        id: 'jor-s1',
        label: 'Server 1',
        url: 'https://jrtv-live.ercdn.net/jordansporthd/jordansporthd.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'africa24-sport',
    name: 'Africa 24 Sport',
    shortCode: 'AF24',
    subtitle: 'African Football Live',
    category: 'sports',
    region: 'Africa',
    logoUrl: 'https://i0.wp.com/africa24tv.com/wp-content/uploads/2023/12/LOGO-AFRICASPORT-4-HD-sans-fond.png?fit=512%2C107&ssl=1',
    poster: POSTER_PITCH,
    accent: '#059669',
    matchTokens: ['africa 24 sport'],
    servers: [
      {
        id: 'af24-s1',
        label: 'Server 1',
        url: 'https://africa24.vedge.infomaniak.com/livecast/ik:africa24sport/manifest.m3u8',
        kind: 'hls',
      },
    ],
  },
  {
    id: 'red-bull-tv',
    name: 'Red Bull TV HD',
    shortCode: 'RBTV',
    subtitle: 'Live Sports & Events',
    category: 'sports',
    region: 'Global',
    logoUrl: 'https://images.pluto.tv/channels/5e7cb84a172a0f0007da69e4/colorLogoPNG.png',
    poster: POSTER_ARENA,
    accent: '#DC2626',
    matchTokens: ['red bull tv'],
    servers: [
      {
        id: 'rb-s1',
        label: 'Server 1',
        url: 'https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8',
        kind: 'hls',
      },
      {
        id: 'rb-s2',
        label: 'Server 2',
        url: 'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8',
        kind: 'hls',
      },
      {
        id: 'rb-s3',
        label: 'Server 3',
        url: 'https://0b73ace69ebb45eaa249bb87837cb958.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-644-WORBUSENFAST-LG_US/644/lgtv/hls/master/playlist.m3u8',
        kind: 'hls',
      },
    ],
  },
];

const PUBLIC_M3U_PLAYLISTS = [
  'https://iptv-org.github.io/iptv/countries/ma.m3u',
  'https://iptv-org.github.io/iptv/categories/sports.m3u',
];

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function inferServerKind(url: string): StreamServerKind {
  const low = url.toLowerCase();
  if (low.includes('youtube.com/embed') || low.includes('player.') || low.includes('/embed')) {
    return 'iframe';
  }
  return 'hls';
}

/**
 * Extracts a clean, clickable source label (registrable domain without TLD) and origin URL.
 */
function formatStreamSource(rawUrl: string): { label: string; href: string; host: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { label: 'stream', href: '', host: '' };
    }
    const host = parsed.hostname.replace(/^www\./i, '');
    const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    if (isIpv4) {
      return { label: host, href: parsed.origin, host };
    }
    const parts = host.split('.').filter(Boolean);
    const label = parts.length >= 2 ? parts[parts.length - 2] : host;
    return { label, href: parsed.origin, host };
  } catch {
    return { label: 'stream', href: '', host: '' };
  }
}

/**
 * Routes HLS streams through our local server proxy whenever a backend is available
 * (Web Preview, Windows Desktop, or paired Mobile APK) to eliminate Mixed Content and CORS blocks.
 */
function resolvePlayableHlsUrl(rawUrl: string, apiBase: string): string {
  const cleanBase = (apiBase || '').replace(/\/+$/, '');
  if (cleanBase) {
    return `${cleanBase}/api/koora/proxy?url=${encodeURIComponent(rawUrl)}`;
  }
  if (typeof window !== 'undefined') {
    const loc = window.location;
    const isStandaloneCapacitor =
      (loc.protocol === 'capacitor:' || loc.hostname === 'localhost') && !loc.port;
    if (!isStandaloneCapacitor) {
      return `/api/koora/proxy?url=${encodeURIComponent(rawUrl)}`;
    }
  }
  return rawUrl;
}

interface ParsedM3uEntry {
  name: string;
  url: string;
  logo?: string;
}

function parseM3uEntries(raw: string): ParsedM3uEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ParsedM3uEntry[] = [];
  let pendingName = '';
  let pendingLogo = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#EXTINF')) {
      const commaIdx = trimmed.lastIndexOf(',');
      pendingName = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : '';
      const logoMatch = trimmed.match(/tvg-logo="([^"]+)"/i);
      pendingLogo = logoMatch && isSafeHttpUrl(logoMatch[1]) ? logoMatch[1] : '';
    } else if (!trimmed.startsWith('#') && isSafeHttpUrl(trimmed)) {
      if (pendingName) {
        entries.push({
          name: pendingName,
          url: trimmed,
          logo: pendingLogo || undefined,
        });
      }
      pendingName = '';
      pendingLogo = '';
    }
  }
  return entries;
}

function readCustomChannels(): KooraChannel[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CHANNELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is KooraChannel =>
          Boolean(c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.servers))
      )
      .map((c) => ({
        ...c,
        shortCode: c.shortCode || c.name.slice(0, 3).toUpperCase(),
        logoUrl: c.logoUrl || '',
        poster: c.poster || POSTER_STADIUM,
        servers: c.servers.filter((s) => s && (s.kind === 'hls' || s.kind === 'iframe')),
      }))
      .filter((c) => c.servers.length > 0);
  } catch {
    return [];
  }
}

function readLastChannelId(): string {
  try {
    const saved = localStorage.getItem(LAST_CHANNEL_KEY);
    if (saved && BASE_CHANNELS.some((c) => c.id === saved)) return saved;
    return BASE_CHANNELS[0].id;
  } catch {
    return BASE_CHANNELS[0].id;
  }
}

const ChannelLogoBadge: React.FC<{
  name: string;
  shortCode: string;
  logoUrl?: string;
  accent: string;
  size?: 'sm' | 'md';
}> = ({ name, shortCode, logoUrl, accent, size = 'md' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const boxClass = size === 'sm' ? 'w-9 h-9 rounded-[10px]' : 'w-11 h-11 rounded-[12px]';

  if (logoUrl && !failed) {
    return (
      <div
        className={`${boxClass} bg-white/[0.95] border border-white/10 flex items-center justify-center p-1.5 shrink-0 overflow-hidden shadow-xs`}
      >
        <img
          src={logoUrl}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: `${accent}22`, borderColor: `${accent}44` }}
      className={`${boxClass} border flex items-center justify-center shrink-0 font-display text-[11px] font-bold tracking-tight text-[var(--text-primary)]`}
    >
      {shortCode}
    </div>
  );
};

interface KooraLiveViewProps {
  selfRole?: 'pc' | 'mobile' | 'bridge';
  apiBase?: string;
}

export const KooraLiveView: React.FC<KooraLiveViewProps> = ({
  selfRole: _selfRole = 'pc',
  apiBase = '',
}) => {
  const [customChannels, setCustomChannels] = useState<KooraChannel[]>(() => readCustomChannels());
  const [dynamicServers, setDynamicServers] = useState<Record<string, StreamServer[]>>({});
  const [syncingSources, setSyncingSources] = useState(false);

  const [category, setCategory] = useState<KooraCategory>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => readLastChannelId());
  const [serverIdx, setServerIdx] = useState<number>(0);

  const [playerState, setPlayerState] = useState<'loading' | 'playing' | 'paused' | 'error'>('loading');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Add Custom Stream sheet state
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLogoUrl, setNewLogoUrl] = useState('');
  const [newUrl1, setNewUrl1] = useState('');
  const [newUrl2, setNewUrl2] = useState('');
  const [newKind, setNewKind] = useState<'hls' | 'iframe'>('hls');
  const [formError, setFormError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const autoTriedRef = useRef<Set<string>>(new Set());

  // Merge base verified channels + live synced public FTA backup servers + user custom channels
  const allChannels = useMemo<KooraChannel[]>(() => {
    const mergedBase = BASE_CHANNELS.map((ch) => {
      const extras = dynamicServers[ch.id] || [];
      if (extras.length === 0) return ch;

      const seen = new Set(ch.servers.map((s) => s.url));
      const uniqueExtras = extras.filter((s) => !seen.has(s.url));
      if (uniqueExtras.length === 0) return ch;

      const combined = [...ch.servers, ...uniqueExtras].slice(0, 5).map((s, idx) => ({
        ...s,
        label: `Server ${idx + 1}`,
      }));
      return { ...ch, servers: combined };
    });
    return [...mergedBase, ...customChannels];
  }, [dynamicServers, customChannels]);

  const activeChannel = useMemo(
    () => allChannels.find((c) => c.id === selectedId) ?? allChannels[0],
    [allChannels, selectedId]
  );

  const activeServer = activeChannel?.servers[serverIdx] ?? activeChannel?.servers[0];
  const activeSource = useMemo(
    () => (activeServer ? formatStreamSource(activeServer.url) : null),
    [activeServer]
  );

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allChannels.filter((ch) => {
      if (category !== 'all' && ch.category !== category) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q) ||
        ch.region.toLowerCase().includes(q)
      );
    });
  }, [allChannels, category, query]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_CHANNEL_KEY, selectedId);
    } catch {
      // Ignore
    }
  }, [selectedId]);

  const syncLivePlaylists = useCallback(async () => {
    setSyncingSources(true);
    try {
      const results = await Promise.allSettled(
        PUBLIC_M3U_PLAYLISTS.map(async (url) => {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 7000);
          try {
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok) return [];
            const txt = await res.text();
            return parseM3uEntries(txt);
          } finally {
            window.clearTimeout(timer);
          }
        })
      );

      const entries = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      if (entries.length === 0) return;

      const byChannel: Record<string, StreamServer[]> = {};
      for (const base of BASE_CHANNELS) {
        const tokens = base.matchTokens || [];
        if (tokens.length === 0) continue;
        const matches: StreamServer[] = [];
        for (const entry of entries) {
          const lowName = entry.name.toLowerCase();
          if (lowName.includes('omxx')) continue;
          if (entry.url.includes('edge02.cdn.omxx.net')) continue;
          if (entry.url.includes('cdn-globecast.akamaized.net')) continue;
          if (tokens.some((tok) => lowName.includes(tok))) {
            matches.push({
              id: `dyn-${base.id}-${matches.length + 1}`,
              label: `Server ${matches.length + 1}`,
              url: entry.url,
              kind: 'hls',
            });
          }
        }
        if (matches.length > 0) {
          byChannel[base.id] = matches.slice(0, 3);
        }
      }
      setDynamicServers(byChannel);
    } catch {
      // Keep verified built-in servers
    } finally {
      setSyncingSources(false);
    }
  }, []);

  useEffect(() => {
    void syncLivePlaylists();
  }, [syncLivePlaylists]);

  useEffect(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!activeServer || !activeChannel) return;

    if (activeServer.kind === 'iframe') {
      setPlayerError(null);
      setPlayerState('playing');
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    setPlayerState('loading');
    setPlayerError(null);
    video.muted = muted;
    video.volume = volume;

    const failOrAutoAdvance = (fallbackMsg: string) => {
      const attemptKey = `${activeChannel.id}:${activeServer.id}`;
      autoTriedRef.current.add(attemptKey);
      const nextIdx = activeChannel.servers.findIndex(
        (srv, idx) => idx !== serverIdx && !autoTriedRef.current.has(`${activeChannel.id}:${srv.id}`)
      );
      if (nextIdx >= 0) {
        setServerIdx(nextIdx);
        return;
      }
      setPlayerState('error');
      setPlayerError(fallbackMsg);
    };

    const tryAutoPlay = () => {
      video.play().then(
        () => setPlayerState('playing'),
        () => {
          video.muted = true;
          setMuted(true);
          video.play().then(
            () => setPlayerState('playing'),
            () => setPlayerState('paused')
          );
        }
      );
    };

    const playableUrl = resolvePlayableHlsUrl(activeServer.url, apiBase);
    const isHlsUrl =
      activeServer.url.toLowerCase().includes('.m3u8') ||
      activeServer.url.toLowerCase().includes('.m3u') ||
      activeServer.url.toLowerCase().includes('playlist') ||
      activeServer.url.toLowerCase().includes('manifest') ||
      activeServer.url.toLowerCase().includes('chunklist') ||
      activeServer.url.toLowerCase().includes('master');

    if (isHlsUrl && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
        maxBufferLength: 20,
        fragLoadingTimeOut: 12000,
        manifestLoadingTimeOut: 10000,
        levelLoadingTimeOut: 10000,
      });
      hlsRef.current = hls;
      hls.loadSource(playableUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        tryAutoPlay();
      });

      let mediaRetries = 0;
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          hls.recoverMediaError();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        failOrAutoAdvance('Stream is unavailable on this server right now. Try another server or retry.');
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    video.src = playableUrl;
    const onCanPlay = () => tryAutoPlay();
    const onError = () => {
      failOrAutoAdvance('Stream could not load on this server. Try switching servers.');
    };
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onError);
    video.load();

    return () => {
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onError);
      video.removeAttribute('src');
      video.load();
    };
  }, [activeChannel?.id, activeServer?.id, activeServer?.url, activeServer?.kind, apiBase, reloadNonce]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.volume = volume;
  }, [muted, volume]);

  const handleSelectChannel = (channel: KooraChannel) => {
    autoTriedRef.current.clear();
    setSelectedId(channel.id);
    setServerIdx(0);
    setPlayerError(null);
  };

  const handleSwitchNextServer = () => {
    if (!activeChannel || activeChannel.servers.length <= 1) {
      autoTriedRef.current.clear();
      setReloadNonce((n) => n + 1);
      return;
    }
    setServerIdx((prev) => (prev + 1) % activeChannel.servers.length);
  };

  const handleTogglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPlayerState('playing')).catch(() => {});
    } else {
      video.pause();
      setPlayerState('paused');
    }
  };

  const handleTogglePip = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore
    }
  };

  const handleToggleFullscreen = async () => {
    const target = playerWrapRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await target.requestFullscreen();
      }
    } catch {
      // Ignore
    }
  };

  const handleSaveCustomChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanLogo = newLogoUrl.trim();
    const cleanUrl1 = newUrl1.trim();
    const cleanUrl2 = newUrl2.trim();
    if (!cleanName) {
      setFormError('Enter a channel name.');
      return;
    }
    if (!isSafeHttpUrl(cleanUrl1)) {
      setFormError('Enter a valid http:// or https:// stream URL.');
      return;
    }
    if (cleanUrl2 && !isSafeHttpUrl(cleanUrl2)) {
      setFormError('Backup server URL must start with http:// or https://.');
      return;
    }
    if (cleanLogo && !isSafeHttpUrl(cleanLogo)) {
      setFormError('Logo image URL must start with http:// or https://.');
      return;
    }

    const servers: StreamServer[] = [
      {
        id: `cust-s1-${Date.now()}`,
        label: 'Server 1',
        url: cleanUrl1,
        kind: newKind === 'iframe' ? 'iframe' : inferServerKind(cleanUrl1),
      },
    ];
    if (cleanUrl2) {
      servers.push({
        id: `cust-s2-${Date.now()}`,
        label: 'Server 2',
        url: cleanUrl2,
        kind: newKind === 'iframe' ? 'iframe' : inferServerKind(cleanUrl2),
      });
    }

    const created: KooraChannel = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      shortCode: cleanName.slice(0, 3).toUpperCase(),
      subtitle: 'Custom Stream',
      category: 'custom',
      region: 'Custom',
      logoUrl: cleanLogo || '',
      poster: POSTER_STADIUM,
      accent: '#EA580C',
      servers,
      isCustom: true,
    };

    const next = [created, ...customChannels];
    setCustomChannels(next);
    try {
      localStorage.setItem(CUSTOM_CHANNELS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
    autoTriedRef.current.clear();
    setSelectedId(created.id);
    setServerIdx(0);
    setNewName('');
    setNewLogoUrl('');
    setNewUrl1('');
    setNewUrl2('');
    setFormError(null);
    setAddOpen(false);
  };

  const handleDeleteCustom = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = customChannels.filter((c) => c.id !== id);
    setCustomChannels(next);
    try {
      localStorage.setItem(CUSTOM_CHANNELS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
    if (selectedId === id) {
      autoTriedRef.current.clear();
      setSelectedId(BASE_CHANNELS[0].id);
      setServerIdx(0);
    }
  };

  const categoryTabs: { id: KooraCategory; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'morocco', label: 'Morocco' },
    { id: 'sports', label: 'Sports' },
    { id: 'custom', label: 'Custom' },
  ];

  return (
    <div className="w-full max-w-6xl mx-auto pb-8 select-none">
      {/* Split Full-Page Layout: Cinema Player + Compact Channel List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Primary Live Video Stage + Server Switcher */}
        <div className="lg:col-span-8 flex flex-col gap-3.5">
          <div
            ref={playerWrapRef}
            className="relative w-full aspect-video rounded-[20px] overflow-hidden bg-[#07080C] border border-[var(--border-hairline)] shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
          >
            {activeServer?.kind === 'hls' && (
              <video
                ref={videoRef}
                playsInline
                autoPlay
                poster={activeChannel?.poster}
                onPlay={() => setPlayerState('playing')}
                onPause={() => setPlayerState('paused')}
                className="w-full h-full object-contain bg-black"
              />
            )}

            {activeServer?.kind === 'iframe' && (
              <iframe
                key={`${activeServer.url}-${reloadNonce}`}
                src={activeServer.url}
                title={activeChannel?.name || 'Live Stream'}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="no-referrer"
                className="w-full h-full border-0 bg-black"
              />
            )}

            {activeServer?.kind === 'hls' && playerState === 'loading' && (
              <div className="pointer-events-none absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3">
                <ArcSpinner size={30} className="text-white" />
                <p className="text-xs font-medium text-white/80">
                  Connecting to {activeServer.label}...
                </p>
              </div>
            )}

            {activeServer?.kind === 'hls' && playerState === 'error' && (
              <div className="absolute inset-0 bg-black/82 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center gap-4">
                <div className="space-y-1.5 max-w-md">
                  <p className="font-display text-sm font-semibold text-white">
                    {activeServer.label} didn&apos;t respond
                  </p>
                  <p className="text-xs text-white/65 leading-relaxed">
                    {playerError || 'Try another server for this channel.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {activeChannel && activeChannel.servers.length > 1 && (
                    <RustButton variant="primary" size="sm" onClick={handleSwitchNextServer}>
                      Try Next Server
                    </RustButton>
                  )}
                  <RustButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      autoTriedRef.current.clear();
                      setReloadNonce((n) => n + 1);
                    }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </RustButton>
                </div>
              </div>
            )}

            {activeServer?.kind === 'hls' && playerState !== 'error' && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pt-8 pb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={playerState === 'playing' ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    {playerState === 'playing' ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4 ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/18 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const nextVol = Number(e.target.value);
                      setVolume(nextVol);
                      if (nextVol > 0 && muted) setMuted(false);
                    }}
                    aria-label="Stream volume"
                    className="hidden sm:block w-24 accent-[#EA580C] cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      autoTriedRef.current.clear();
                      setReloadNonce((n) => n + 1);
                    }}
                    aria-label="Reload stream"
                    title="Reload stream"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/18 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTogglePip()}
                    aria-label="Picture in Picture"
                    title="Picture in Picture"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/18 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    aria-label="Fullscreen"
                    title="Fullscreen"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/18 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Now Playing Info (with clickable stream source) + Multi-Server Switcher Bar */}
          {activeChannel && (
            <div className="surface-card rounded-[18px] px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <ChannelLogoBadge
                  name={activeChannel.name}
                  shortCode={activeChannel.shortCode}
                  logoUrl={activeChannel.logoUrl}
                  accent={activeChannel.accent}
                  size="sm"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                    {activeChannel.name}
                  </h2>
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mt-0.5 truncate">
                    {activeSource && activeSource.href ? (
                      <a
                        href={activeSource.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={activeSource.host}
                        className="hover:text-[var(--text-primary)] hover:underline underline-offset-2 transition-colors truncate"
                      >
                        {activeSource.label}
                      </a>
                    ) : (
                      <span className="truncate">{activeChannel.subtitle}</span>
                    )}
                    <span className="opacity-50">·</span>
                    <span className="shrink-0">{activeChannel.region}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeChannel.servers.map((srv, idx) => {
                  const isActive = idx === serverIdx;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setServerIdx(idx);
                        setPlayerError(null);
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#EA580C] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {srv.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right (Desktop) / Below (Mobile): Compact Channel List with Real Channel Icons */}
        <section className="lg:col-span-4 surface-card rounded-[20px] flex flex-col overflow-hidden lg:max-h-[calc(100vh-130px)]">
          {/* Header & Controls */}
          <div className="p-3.5 space-y-2.5 border-b border-[var(--border-hairline)]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Channels
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void syncLivePlaylists()}
                  disabled={syncingSources}
                  aria-label="Sync stream servers"
                  title="Sync stream servers"
                  className="h-8 w-8 rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingSources ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setAddOpen(true);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search channels..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/20"
              />
            </div>

            {/* Category Tabs */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]/75">
              {categoryTabs.map((tab) => {
                const active = category === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategory(tab.id)}
                    className={`h-7 rounded-lg text-[11.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Scrollable List Rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {filteredChannels.length === 0 ? (
              <div className="py-10 px-5 text-center space-y-2.5">
                <Tv className="w-5 h-5 text-[var(--text-muted)] mx-auto" />
                <p className="text-xs text-[var(--text-muted)]">
                  {category === 'custom'
                    ? 'No custom streams added yet.'
                    : 'No channels match your filter.'}
                </p>
                {category === 'custom' && (
                  <RustButton variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="w-3.5 h-3.5" />
                    Add Stream
                  </RustButton>
                )}
              </div>
            ) : (
              filteredChannels.map((ch) => {
                const isSelected = ch.id === activeChannel?.id;
                return (
                  <div
                    key={ch.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectChannel(ch)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectChannel(ch);
                      }
                    }}
                    className={`group px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-[var(--bg-active-row)] ${
                      isSelected
                        ? 'bg-[var(--bg-active-row)]'
                        : 'hover:bg-[var(--bg-subtle)]/55'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <ChannelLogoBadge
                        name={ch.name}
                        shortCode={ch.shortCode}
                        logoUrl={ch.logoUrl}
                        accent={ch.accent}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">
                          {ch.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
                          {ch.region} · {ch.servers.length} {ch.servers.length === 1 ? 'server' : 'servers'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {ch.isCustom && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteCustom(ch.id, e)}
                          aria-label={`Remove ${ch.name}`}
                          className="w-7 h-7 rounded-lg hover:bg-red-500/15 text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-[#EA580C]/16 text-[#EA580C]'
                            : 'text-[var(--text-muted)] opacity-60 group-hover:opacity-100'
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 ml-0.5" />
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Add Custom Stream Sheet */}
      <ActionSheet open={addOpen} onClose={() => setAddOpen(false)} title="Add Custom Stream">
        <form onSubmit={handleSaveCustomChannel} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Channel name
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Sports HD 1"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Player type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['hls', 'iframe'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setNewKind(k)}
                  className={`h-9 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                    newKind === k
                      ? 'bg-[#EA580C]/15 border-[#EA580C]/40 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                  }`}
                >
                  {k === 'hls' ? 'HLS (.m3u8)' : 'Embed (iframe)'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Server 1 URL
            </label>
            <input
              type="url"
              value={newUrl1}
              onChange={(e) => setNewUrl1(e.target.value)}
              placeholder="https://example.com/live/playlist.m3u8"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Server 2 URL <span className="text-[var(--text-muted)]">(optional)</span>
            </label>
            <input
              type="url"
              value={newUrl2}
              onChange={(e) => setNewUrl2(e.target.value)}
              placeholder="Backup stream URL"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Channel logo URL <span className="text-[var(--text-muted)]">(optional)</span>
            </label>
            <input
              type="url"
              value={newLogoUrl}
              onChange={(e) => setNewLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
            />
          </div>

          {formError && <p className="text-xs text-red-400">{formError}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <RustButton type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
              Cancel
            </RustButton>
            <RustButton type="submit" variant="primary" size="sm">
              Save Channel
            </RustButton>
          </div>
        </form>
      </ActionSheet>
    </div>
  );
};
