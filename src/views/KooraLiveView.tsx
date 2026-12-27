import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Check,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Plus,
  RotateCw,
  Search,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { ActionSheet } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';
import { ArcSpinner } from '../components/CustomIcons';
import { VerticalControlPill } from '../components/VerticalControlPill';

export type KooraSubTab = 'channels' | 'matches';
export type KooraCategory = 'all' | 'morocco' | 'sports' | 'custom';
export type StreamServerKind = 'hls' | 'iframe';

export interface StreamServer {
  id: string;
  label: string;
  url: string;
  kind: StreamServerKind;
  sourceSiteLabel?: string;
  sourceSiteUrl?: string;
}

export interface KooraChannel {
  id: string;
  name: string;
  shortCode: string;
  subtitle: string;
  category: Exclude<KooraCategory, 'all'>;
  region: string;
  logoUrl: string;
  accent: string;
  servers: StreamServer[];
  isCustom?: boolean;
  matchTokens?: string[];
}

export interface LiveMatchTeam {
  name: string;
  logo: string;
  score: string;
}

export interface LiveMatchItem {
  id: string;
  date: string;
  league: string;
  state: 'in' | 'pre' | 'post';
  statusDetail: string;
  clock: string;
  broadcast: string;
  home: LiveMatchTeam;
  away: LiveMatchTeam;
}

const CUSTOM_CHANNELS_KEY = 'ad_rusty_koora_custom_v2';
const LAST_CHANNEL_KEY = 'ad_rusty_koora_last_channel_v2';
const CHANNEL_SERVER_MAP_KEY = 'ad_rusty_koora_channel_servers_v1';
const MATCH_STREAMS_KEY = 'ad_rusty_koora_match_streams_v1';

const IPTV_ORG_MA = 'https://iptv-org.github.io/iptv/countries/ma.m3u';
const IPTV_ORG_SPORTS = 'https://iptv-org.github.io/iptv/categories/sports.m3u';
const IPTV_ORG_SITE = 'https://iptv-org.github.io';
const YOUTUBE_SITE = 'https://www.youtube.com';

const BASE_CHANNELS: KooraChannel[] = [
  {
    id: '2m-maroc',
    name: '2M Maroc HD',
    shortCode: '2M',
    subtitle: 'Morocco National & Monde',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: 'https://i.imgur.com/MvpntzA.png',
    accent: '#DC2626',
    matchTokens: ['2m', '2m monde', '2m maroc'],
    servers: [
      {
        id: '2m-s1',
        label: 'Server 1',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/2m_monde/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: '2m-s2',
        label: 'Server 2',
        url: 'https://d2qh3gh0k5vp3v.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-n6pess5lwbghr/2M_ES.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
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
    accent: '#EA580C',
    matchTokens: ['arryadia', 'arriadia'],
    servers: [
      {
        id: 'arr-s1',
        label: 'Server 1',
        url: 'http://149.100.11.252:8000/play/a065/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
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
    accent: '#7C3AED',
    matchTokens: ['bein sports xtra', 'bein xtra'],
    servers: [
      {
        id: 'bx-s1',
        label: 'Server 1',
        url: 'https://bein-xtra-bein.amagi.tv/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'bx-s2',
        label: 'Server 2',
        url: 'https://dc1644a9jazgj.cloudfront.net/beIN_Sports_Xtra_Espanol.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#7C3AED',
    matchTokens: ['bein sports news', 'bein news'],
    servers: [
      {
        id: 'bn-s1',
        label: 'Server 1',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCJ5v_MCY6GNUBTO8-D3XoAg&autoplay=1&rel=0',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
      },
      {
        id: 'bn-s2',
        label: 'Server 2',
        url: 'https://www.youtube.com/embed/live_stream?channel=UC5_YPu0p_t9v8kT22v3a5tA&autoplay=1&rel=0',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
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
    accent: '#EA580C',
    matchTokens: ['mbc 5', 'mbc5'],
    servers: [
      {
        id: 'mbc5-s1',
        label: 'Server 1',
        url: 'https://shd-gcp-live.edgenextcdn.net/live/bitmovin-mbc-5/ee6b000cee0629411b666ab26cb13e9b/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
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
    accent: '#0284C7',
    matchTokens: ['medi1tv', 'medi 1'],
    servers: [
      {
        id: 'm1-s1',
        label: 'Server 1',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-maghreb_jnbspmg/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: 'm1-s2',
        label: 'Server 2',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-arabic_g90v4ec/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: 'm1-s3',
        label: 'Server 3',
        url: 'https://cdn.live.easybroadcast.io/abr_corp/83_medi1tv-afrique_tm7tu45/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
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
    accent: '#D97706',
    matchTokens: ['chada tv'],
    servers: [
      {
        id: 'chd-s1',
        label: 'Server 1',
        url: 'https://edge13.vedge.infomaniak.com/livecast/ik:chadatv/manifest.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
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
    accent: '#2563EB',
    matchTokens: ['real madrid tv'],
    servers: [
      {
        id: 'rm-s1',
        label: 'Server 1',
        url: 'https://rmtv.akamaized.net/hls/live/2043154/rmtv-en-web/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'rm-s2',
        label: 'Server 2',
        url: 'http://88.212.15.50/live/real_madrid_tv/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'rm-s3',
        label: 'Server 3',
        url: 'http://90.163.85.113:8093/stream/26/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#059669',
    matchTokens: ['fifa+'],
    servers: [
      {
        id: 'fp-s1',
        label: 'Server 1',
        url: 'https://95cedebd.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/Vml6aW9fRklGQVBsdXNFbmdsaXNoX0hMUw/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'fp-s2',
        label: 'Server 2',
        url: 'https://37b4c228.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWZyX0ZJRkFQbHVzRnJlbmNoX0hMUw/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'fp-s3',
        label: 'Server 3',
        url: 'https://d2w9q46ikgrcwx.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-of5cbk3sav3w5/v1/sysdata_s_p_a_fifa_7/samsungheadend_us/latest/main/hls/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'fp-s4',
        label: 'Server 4',
        url: 'https://d63fabad.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWVzX0ZJRkFQbHVzU3BhbmlzaF9ITFM/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#0284C7',
    matchTokens: ['cbs sports golazo', 'cbs sports hq'],
    servers: [
      {
        id: 'cbs-s1',
        label: 'Server 1',
        url: 'https://dai.google.com/linear/hls/event/7f3Wv6f7QEKfQna22jHqLQ/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'cbs-s2',
        label: 'Server 2',
        url: 'https://jmp2.uk/plu-5e9f2c05172a0f0007db4786.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#059669',
    matchTokens: ['al iraqia sport', 'iraqia sport'],
    servers: [
      {
        id: 'irq-s1',
        label: 'Server 1',
        url: 'https://imn-live.esite-lab.com/hls/iraqia-sports-1.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#DC2626',
    matchTokens: ['bahrain sports 1'],
    servers: [
      {
        id: 'bhr-s1',
        label: 'Server 1',
        url: 'https://5c7b683162943.streamlock.net/live/ngrp:sportsone_all/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#EA580C',
    matchTokens: ['oman sports'],
    servers: [
      {
        id: 'omn-s1',
        label: 'Server 1',
        url: 'https://partneta.cdn.mgmlcdn.com/omsport/smil:omsport.stream.smil/chunklist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#16A34A',
    matchTokens: ['jordan sport'],
    servers: [
      {
        id: 'jor-s1',
        label: 'Server 1',
        url: 'https://jrtv-live.ercdn.net/jordansporthd/jordansporthd.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#059669',
    matchTokens: ['africa 24 sport'],
    servers: [
      {
        id: 'af24-s1',
        label: 'Server 1',
        url: 'https://africa24.vedge.infomaniak.com/livecast/ik:africa24sport/manifest.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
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
    accent: '#DC2626',
    matchTokens: ['red bull tv'],
    servers: [
      {
        id: 'rb-s1',
        label: 'Server 1',
        url: 'https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'rb-s2',
        label: 'Server 2',
        url: 'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
      {
        id: 'rb-s3',
        label: 'Server 3',
        url: 'https://0b73ace69ebb45eaa249bb87837cb958.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-644-WORBUSENFAST-LG_US/644/lgtv/hls/master/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
      },
    ],
  },
];

const PUBLIC_M3U_PLAYLISTS: Array<{ url: string; siteLabel: string; siteUrl: string }> = [
  { url: IPTV_ORG_MA, siteLabel: 'iptv-org.github.io', siteUrl: IPTV_ORG_MA },
  { url: IPTV_ORG_SPORTS, siteLabel: 'iptv-org.github.io', siteUrl: IPTV_ORG_SPORTS },
];

const SKIPPED_SYNC_HOSTS = ['185.9.2.18', 'edge02.cdn.omxx.net', 'cdn-globecast.akamaized.net'];

interface ParsedStreamUrl {
  url: string;
  referer?: string;
  userAgent?: string;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function splitStreamUrlWithHeaders(rawInput: string): ParsedStreamUrl {
  const trimmed = (rawInput || '').trim();
  const pipeIdx = trimmed.indexOf('|');
  if (pipeIdx < 0) {
    return { url: trimmed };
  }
  const baseUrl = trimmed.slice(0, pipeIdx).trim();
  const headerPart = trimmed.slice(pipeIdx + 1).trim();
  let referer: string | undefined;
  let userAgent: string | undefined;
  if (headerPart) {
    for (const pair of headerPart.split('&')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = pair.slice(0, eqIdx).trim().toLowerCase();
      let val = pair.slice(eqIdx + 1).trim();
      try {
        val = decodeURIComponent(val);
      } catch {
        // Keep raw value if not percent-encoded
      }
      val = val.replace(/[\r\n]/g, '').trim();
      if (!val) continue;
      if (key === 'referer' || key === 'referrer') {
        if (isSafeHttpUrl(val)) referer = val;
      } else if (key === 'user-agent' || key === 'ua') {
        userAgent = val.slice(0, 320);
      }
    }
  }
  return { url: baseUrl, referer, userAgent };
}

function isSafeStreamInput(rawInput: string): boolean {
  const { url } = splitStreamUrlWithHeaders(rawInput);
  return isSafeHttpUrl(url);
}

function inferServerKind(rawUrl: string): StreamServerKind {
  const low = splitStreamUrlWithHeaders(rawUrl).url.toLowerCase();
  if (
    low.includes('.m3u8') ||
    low.includes('.m3u') ||
    low.includes('.mp4') ||
    low.includes('.webm') ||
    low.includes('.ts') ||
    low.includes('extension=ts') ||
    low.includes('playlist') ||
    low.includes('manifest') ||
    low.includes('chunklist') ||
    low.includes('master')
  ) {
    return 'hls';
  }
  if (
    low.includes('youtube.com/embed') ||
    low.includes('player.') ||
    low.includes('/embed') ||
    low.endsWith('.html') ||
    low.includes('.html?')
  ) {
    return 'iframe';
  }
  return 'hls';
}

function formatStreamSource(rawUrl: string): { label: string; href: string; host: string } {
  try {
    const { url } = splitStreamUrlWithHeaders(rawUrl);
    const parsed = new URL(url);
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

function hasLocalBackend(apiBase: string): boolean {
  if ((apiBase || '').trim()) return true;
  if (typeof window === 'undefined') return false;
  const loc = window.location;
  const isStandaloneCapacitor =
    (loc.protocol === 'capacitor:' || loc.hostname === 'localhost') && !loc.port;
  return !isStandaloneCapacitor;
}

function resolvePlayableHlsUrl(rawUrl: string, apiBase: string): string {
  const { url, referer, userAgent } = splitStreamUrlWithHeaders(rawUrl);
  const params = new URLSearchParams();
  params.set('url', url);
  if (referer) params.set('referer', referer);
  if (userAgent) params.set('ua', userAgent);

  const cleanBase = (apiBase || '').replace(/\/+$/, '');
  if (cleanBase) {
    return `${cleanBase}/api/koora/proxy?${params.toString()}`;
  }
  if (hasLocalBackend(apiBase)) {
    return `/api/koora/proxy?${params.toString()}`;
  }
  return url;
}

interface ParsedM3uEntry {
  name: string;
  url: string;
  logo?: string;
  group?: string;
  siteLabel: string;
  siteUrl: string;
}

function parseM3uEntries(raw: string, siteLabel: string, siteUrl: string): ParsedM3uEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ParsedM3uEntry[] = [];
  let pendingName = '';
  let pendingLogo = '';
  let pendingGroup = '';
  let pendingUa = '';
  let pendingReferer = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#EXTINF')) {
      const commaIdx = trimmed.lastIndexOf(',');
      pendingName = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : '';
      const logoMatch = trimmed.match(/tvg-logo="([^"]+)"/i);
      pendingLogo = logoMatch && isSafeHttpUrl(logoMatch[1]) ? logoMatch[1] : '';
      const groupMatch = trimmed.match(/group-title="([^"]+)"/i);
      pendingGroup = groupMatch ? groupMatch[1].trim() : '';
      pendingUa = '';
      pendingReferer = '';
    } else if (trimmed.startsWith('#EXTVLCOPT:')) {
      const opt = trimmed.slice('#EXTVLCOPT:'.length).trim();
      const eqIdx = opt.indexOf('=');
      if (eqIdx > 0) {
        const k = opt.slice(0, eqIdx).trim().toLowerCase();
        const v = opt.slice(eqIdx + 1).trim();
        if (k === 'http-user-agent') pendingUa = v;
        if (k === 'http-referrer' || k === 'http-referer') pendingReferer = v;
      }
    } else if (!trimmed.startsWith('#') && isSafeStreamInput(trimmed)) {
      let finalUrl = trimmed;
      if ((pendingUa || pendingReferer) && !trimmed.includes('|')) {
        const headerParts: string[] = [];
        if (pendingUa) headerParts.push(`User-Agent=${encodeURIComponent(pendingUa)}`);
        if (pendingReferer && isSafeHttpUrl(pendingReferer)) {
          headerParts.push(`Referer=${encodeURIComponent(pendingReferer)}`);
        }
        if (headerParts.length > 0) {
          finalUrl = `${trimmed}|${headerParts.join('&')}`;
        }
      }
      if (pendingName) {
        entries.push({
          name: pendingName,
          url: finalUrl,
          logo: pendingLogo || undefined,
          group: pendingGroup || undefined,
          siteLabel,
          siteUrl,
        });
      }
      pendingName = '';
      pendingLogo = '';
      pendingGroup = '';
      pendingUa = '';
      pendingReferer = '';
    }
  }
  return entries;
}

function normalizeImportedChannelName(rawName: string): string {
  return rawName
    .replace(/^[\s┃|[\](•·\-]+(?:AR|EN|FR|ES|US|UK|MA|VIP|HD|4K|FHD|HEVC)?[\s┃|[\])•·:\-]+/i, '')
    .replace(
      /(?:\s*[-–|]?\s*(?:\bS\d+\b|\bServer\s*\d+\b|\bBackup\s*\d*\b|\bLink\s*\d+\b|\bMirror\s*\d+\b))+$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function buildShortCode(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}${words[words.length - 1].replace(/\D/g, '').slice(0, 1)}`.toUpperCase() || name.slice(0, 3).toUpperCase();
  }
  return name.slice(0, 3).toUpperCase() || 'TV';
}

function parseImportedM3uToChannels(rawText: string, fileName: string): KooraChannel[] {
  const cleanFileName = (fileName || 'playlist.m3u').trim();
  const entries = parseM3uEntries(rawText, cleanFileName, '');
  if (entries.length === 0) return [];

  const grouped = new Map<
    string,
    {
      name: string;
      logo: string;
      group: string;
      servers: StreamServer[];
      seenUrls: Set<string>;
    }
  >();

  const stamp = Date.now();

  for (const entry of entries) {
    const cleanName = normalizeImportedChannelName(entry.name) || entry.name.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();

    let bucket = grouped.get(key);
    if (!bucket) {
      if (grouped.size >= 250) break;
      bucket = {
        name: cleanName,
        logo: entry.logo || '',
        group: entry.group || cleanFileName,
        servers: [],
        seenUrls: new Set<string>(),
      };
      grouped.set(key, bucket);
    }

    if (!bucket.logo && entry.logo) {
      bucket.logo = entry.logo;
    }

    if (bucket.seenUrls.has(entry.url) || bucket.servers.length >= 8) continue;
    bucket.seenUrls.add(entry.url);

    const srvIdx = bucket.servers.length + 1;
    bucket.servers.push({
      id: `imp-${stamp}-${grouped.size}-${srvIdx}`,
      label: `Server ${srvIdx}`,
      url: entry.url,
      kind: inferServerKind(entry.url),
      sourceSiteLabel: cleanFileName,
    });
  }

  const channels: KooraChannel[] = [];
  let idx = 0;
  for (const bucket of grouped.values()) {
    idx += 1;
    channels.push({
      id: `imp-ch-${stamp}-${idx}`,
      name: bucket.name,
      shortCode: buildShortCode(bucket.name),
      subtitle: bucket.group || cleanFileName,
      category: 'custom',
      region: cleanFileName,
      logoUrl: bucket.logo,
      accent: '#EA580C',
      servers: bucket.servers,
      isCustom: true,
    });
  }
  return channels;
}

function parseEspnEventsToMatches(events: Array<Record<string, unknown>>): LiveMatchItem[] {
  const rank = { in: 0, pre: 1, post: 2 } as const;
  return events
    .map((ev) => {
      const competitions = Array.isArray(ev.competitions)
        ? (ev.competitions as Array<Record<string, unknown>>)
        : [];
      const comp = competitions[0];
      const competitors = Array.isArray(comp?.competitors)
        ? (comp.competitors as Array<Record<string, unknown>>)
        : [];
      const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
      const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
      const homeTeam = (home?.team || {}) as Record<string, unknown>;
      const awayTeam = (away?.team || {}) as Record<string, unknown>;
      const statusObj = (ev.status || {}) as Record<string, unknown>;
      const statusType = (statusObj.type || {}) as Record<string, unknown>;
      const seasonObj = (ev.season || {}) as Record<string, unknown>;
      const rawSlug = String(seasonObj.slug || '');
      const leagueName = rawSlug
        ? rawSlug
            .replace(/^\d{4}-\d{2}-/, '')
            .split('-')
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
            .join(' ')
        : 'Football';
      const broadcastsArr = Array.isArray(comp?.broadcasts)
        ? (comp.broadcasts as Array<{ names?: string[] }>)
        : [];
      const broadcastNames = broadcastsArr.flatMap((b) => (Array.isArray(b.names) ? b.names : []));
      const stateRaw = String(statusType.state || 'pre');
      const state: 'in' | 'pre' | 'post' =
        stateRaw === 'in' || stateRaw === 'post' ? stateRaw : 'pre';

      return {
        id: String(ev.id || ''),
        date: String(ev.date || ''),
        league: leagueName,
        state,
        statusDetail: String(statusType.shortDetail || ''),
        clock: String(statusObj.displayClock || ''),
        broadcast: broadcastNames[0] || '',
        home: {
          name: String(homeTeam.shortDisplayName || homeTeam.displayName || 'Home'),
          logo: String(homeTeam.logo || ''),
          score: String(home?.score ?? ''),
        },
        away: {
          name: String(awayTeam.shortDisplayName || awayTeam.displayName || 'Away'),
          logo: String(awayTeam.logo || ''),
          score: String(away?.score ?? ''),
        },
      };
    })
    .filter((m) => m.id && m.home.name && m.away.name)
    .sort((a, b) => {
      if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });
}

function formatMatchKickoff(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function pickChannelForMatch(match: LiveMatchItem, channels: KooraChannel[]): KooraChannel {
  const text = `${match.league} ${match.home.name} ${match.away.name} ${match.broadcast}`.toLowerCase();
  const findById = (id: string) => channels.find((c) => c.id === id);
  if (
    text.includes('moroc') ||
    text.includes('botola') ||
    text.includes('raja') ||
    text.includes('wydad') ||
    text.includes('berkane')
  ) {
    return findById('arryadia') || channels[0];
  }
  if (text.includes('real madrid')) {
    return findById('real-madrid-tv') || findById('bein-xtra') || channels[0];
  }
  if (text.includes('africa') || text.includes('caf') || text.includes('afcon')) {
    return findById('africa24-sport') || findById('arryadia') || channels[0];
  }
  if (text.includes('fifa') || text.includes('world')) {
    return findById('fifa-plus') || findById('bein-xtra') || channels[0];
  }
  if (text.includes('golazo') || text.includes('cbs')) {
    return findById('cbs-golazo') || findById('bein-xtra') || channels[0];
  }
  return findById('bein-xtra') || findById('fifa-plus') || findById('cbs-golazo') || channels[0];
}

function buildMatchServers(
  match: LiveMatchItem,
  channels: KooraChannel[],
  customMatchServers: StreamServer[]
): StreamServer[] {
  const primary = pickChannelForMatch(match, channels);
  const fallbackIds = ['bein-xtra', 'fifa-plus', 'real-madrid-tv', 'arryadia', 'cbs-golazo'];
  const pool: StreamServer[] = [...customMatchServers];
  const seen = new Set(pool.map((s) => s.url));

  const pushFromChannel = (ch: KooraChannel | undefined, maxTake: number) => {
    if (!ch) return;
    let added = 0;
    for (const srv of ch.servers) {
      if (seen.has(srv.url)) continue;
      seen.add(srv.url);
      pool.push({
        ...srv,
        id: `m-${match.id}-${srv.id}`,
        sourceSiteLabel: ch.name,
      });
      added += 1;
      if (added >= maxTake) break;
    }
  };

  pushFromChannel(primary, 2);
  for (const id of fallbackIds) {
    if (pool.length >= 6) break;
    const ch = channels.find((c) => c.id === id);
    if (ch && ch.id !== primary.id) {
      pushFromChannel(ch, 1);
    }
  }

  return pool.slice(0, 6).map((srv, idx) => ({
    ...srv,
    label: `Server ${idx + 1}`,
  }));
}

function readMatchStreams(): Record<string, StreamServer[]> {
  try {
    const raw = localStorage.getItem(MATCH_STREAMS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StreamServer[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        const clean = v.filter(
          (s): s is StreamServer =>
            Boolean(s && typeof s.url === 'string' && isSafeHttpUrl(s.url) && (s.kind === 'hls' || s.kind === 'iframe'))
        );
        if (clean.length > 0) out[k] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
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
        servers: c.servers
          .filter((s) => s && (s.kind === 'hls' || s.kind === 'iframe'))
          .map((s) => ({
            ...s,
            sourceSiteLabel: s.sourceSiteLabel || 'custom',
            sourceSiteUrl: s.sourceSiteUrl || s.url,
          })),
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

function readSavedChannelServers(): Record<string, number> {
  try {
    const raw = localStorage.getItem(CHANNEL_SERVER_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/* Solid filled media icons (optically centered triangle centroid at x=12, y=12) */
const FilledPlayIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M8.4 5.15c0-1.15 1.26-1.85 2.24-1.25l9.72 6.85a1.45 1.45 0 0 1 0 2.5l-9.72 6.85c-.98.6-2.24-.1-2.24-1.25V5.15Z" />
  </svg>
);

const FilledPauseIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <rect x="6" y="4.5" width="4.5" height="15" rx="1.4" />
    <rect x="13.5" y="4.5" width="4.5" height="15" rx="1.4" />
  </svg>
);

const FilledVolumeIcon: React.FC<{ muted: boolean; level: number; className?: string }> = ({
  muted,
  level,
  className = 'w-5 h-5',
}) => {
  if (muted || level <= 0) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M4 9.5A1.5 1.5 0 0 1 5.5 8h3.1l4.4-3.7c.9-.75 2.25-.1 2.25 1.07v13.26c0 1.17-1.35 1.82-2.25 1.07L8.6 16H5.5A1.5 1.5 0 0 1 4 14.5v-5Z" />
        <path
          d="M17.2 9.4a.9.9 0 0 1 1.28 0L20 10.92l1.52-1.52a.9.9 0 1 1 1.28 1.28L21.28 12.2l1.52 1.52a.9.9 0 0 1-1.28 1.28L20 13.48 18.48 15a.9.9 0 0 1-1.28-1.28l1.52-1.52-1.52-1.52a.9.9 0 0 1 0-1.28Z"
          opacity="0.9"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M4 9.5A1.5 1.5 0 0 1 5.5 8h3.1l4.4-3.7c.9-.75 2.25-.1 2.25 1.07v13.26c0 1.17-1.35 1.82-2.25 1.07L8.6 16H5.5A1.5 1.5 0 0 1 4 14.5v-5Z" />
      <path d="M17.5 8.5a.9.9 0 0 1 1.27.08A5.7 5.7 0 0 1 20.2 12a5.7 5.7 0 0 1-1.43 3.42.9.9 0 1 1-1.35-1.19A3.9 3.9 0 0 0 18.4 12a3.9 3.9 0 0 0-.98-2.23.9.9 0 0 1 .08-1.27Z" />
      {level > 0.45 && (
        <path d="M19.8 6.1a.9.9 0 0 1 1.27.06A8.8 8.8 0 0 1 23.2 12a8.8 8.8 0 0 1-2.13 5.84.9.9 0 1 1-1.34-1.2A7 7 0 0 0 21.4 12a7 7 0 0 0-1.67-4.64.9.9 0 0 1 .07-1.26Z" />
      )}
    </svg>
  );
};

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

  const boxClass = size === 'sm' ? 'w-9 h-9 rounded-[10px]' : 'w-10 h-10 rounded-[11px]';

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

const TeamCrest: React.FC<{ name: string; logo: string; size?: 'md' | 'lg' }> = ({
  name,
  logo,
  size = 'lg',
}) => {
  const [err, setErr] = useState(false);
  const cls = size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  if (logo && !err) {
    return (
      <img
        src={logo}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setErr(true)}
        className={`${cls} object-contain shrink-0`}
      />
    );
  }
  return (
    <span
      className={`${cls} rounded-full bg-white/10 text-xs font-semibold text-white/75 flex items-center justify-center shrink-0`}
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
};

interface KooraLiveViewProps {
  selfRole?: 'pc' | 'mobile' | 'bridge';
  apiBase?: string;
  activeSubTab?: KooraSubTab;
  onChangeSubTab?: (tab: KooraSubTab) => void;
}

export const KooraLiveView: React.FC<KooraLiveViewProps> = ({
  selfRole = 'pc',
  apiBase = '',
  activeSubTab: controlledSubTab,
}) => {
  const subTab: KooraSubTab = controlledSubTab ?? 'channels';

  const [customChannels, setCustomChannels] = useState<KooraChannel[]>(() => readCustomChannels());
  const [dynamicServers, setDynamicServers] = useState<Record<string, StreamServer[]>>({});
  const [syncingSources, setSyncingSources] = useState(false);

  const [category, setCategory] = useState<KooraCategory>('all');
  const [query, setQuery] = useState('');
  const [savedChannelServers, setSavedChannelServers] = useState<Record<string, number>>(() =>
    readSavedChannelServers()
  );
  const [selectedId, setSelectedId] = useState<string>(() => readLastChannelId());
  const [serverIdx, setServerIdx] = useState<number>(() => {
    const initialId = readLastChannelId();
    const map = readSavedChannelServers();
    return map[initialId] ?? 0;
  });

  // Live Matches state
  const [matches, setMatches] = useState<LiveMatchItem[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchFilter, setMatchFilter] = useState<'all' | 'in' | 'pre' | 'post'>('all');
  const [matchQuery, setMatchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [matchCustomStreams, setMatchCustomStreams] = useState<Record<string, StreamServer[]>>(() =>
    readMatchStreams()
  );

  // Add Match Stream sheet state
  const [matchStreamOpen, setMatchStreamOpen] = useState(false);
  const [matchStreamUrl, setMatchStreamUrl] = useState('');
  const [matchStreamKind, setMatchStreamKind] = useState<'auto' | 'hls' | 'iframe'>('auto');
  const [matchStreamError, setMatchStreamError] = useState<string | null>(null);

  // Player state
  const [playerState, setPlayerState] = useState<'loading' | 'playing' | 'paused' | 'error'>('loading');
  const [hasVideoFrame, setHasVideoFrame] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const lastNonZeroVolumeRef = useRef(0.85);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Add Custom Stream / Import M3U sheet state
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'single' | 'm3u'>('single');
  const [newName, setNewName] = useState('');
  const [newLogoUrl, setNewLogoUrl] = useState('');
  const [newUrl1, setNewUrl1] = useState('');
  const [newUrl2, setNewUrl2] = useState('');
  const [newKind, setNewKind] = useState<'hls' | 'iframe'>('hls');
  const [m3uFileName, setM3uFileName] = useState('');
  const [m3uRawText, setM3uRawText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const m3uFileInputRef = useRef<HTMLInputElement | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const volumePopoverRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const autoTriedRef = useRef<Set<string>>(new Set());
  const hideControlsTimerRef = useRef<number | null>(null);
  const isTouchDeviceRef = useRef<boolean>(selfRole === 'mobile');

  const persistServerForChannel = useCallback((channelId: string, idx: number) => {
    setSavedChannelServers((prev) => {
      if (prev[channelId] === idx) return prev;
      const next = { ...prev, [channelId]: idx };
      try {
        localStorage.setItem(CHANNEL_SERVER_MAP_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(
    (delayMs = 2000) => {
      clearHideTimer();
      hideControlsTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        setVolumeOpen(false);
      }, delayMs);
    },
    [clearHideTimer]
  );

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (fs) {
        setControlsVisible(true);
        scheduleHideControls(2000);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [scheduleHideControls]);

  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (volumePopoverRef.current && !volumePopoverRef.current.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [volumeOpen]);

  useEffect(() => () => clearHideTimer(), [clearHideTimer]);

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

  const activeMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? matches[0] ?? null,
    [matches, selectedMatchId]
  );

  const activeMatchServers = useMemo<StreamServer[]>(() => {
    if (!activeMatch) return [];
    return buildMatchServers(activeMatch, allChannels, matchCustomStreams[activeMatch.id] || []);
  }, [activeMatch, allChannels, matchCustomStreams]);

  const activeChannel = useMemo(
    () => allChannels.find((c) => c.id === selectedId) ?? allChannels[0],
    [allChannels, selectedId]
  );

  const isMatchMode = subTab === 'matches' && Boolean(activeMatch && activeMatchServers.length > 0);
  const activeEntityKey = isMatchMode && activeMatch ? `match:${activeMatch.id}` : activeChannel?.id || '';
  const activeServersList = isMatchMode ? activeMatchServers : activeChannel?.servers || [];
  const activeServersRef = useRef<StreamServer[]>(activeServersList);
  activeServersRef.current = activeServersList;

  // Clamp active server index safely within current channel/match servers
  const safeServerIdx = activeServersList.length > 0
    ? Math.min(serverIdx, Math.max(0, activeServersList.length - 1))
    : 0;
  const activeServer = activeServersList[safeServerIdx] ?? activeServersList[0];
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

  const filteredMatches = useMemo(() => {
    const q = matchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (matchFilter !== 'all' && m.state !== matchFilter) return false;
      if (!q) return true;
      return (
        m.home.name.toLowerCase().includes(q) ||
        m.away.name.toLowerCase().includes(q) ||
        m.league.toLowerCase().includes(q)
      );
    });
  }, [matches, matchFilter, matchQuery]);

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
        PUBLIC_M3U_PLAYLISTS.map(async (src) => {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 7000);
          try {
            const res = await fetch(src.url, { signal: controller.signal });
            if (!res.ok) return [];
            const txt = await res.text();
            return parseM3uEntries(txt, src.siteLabel, src.siteUrl);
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
        const matchesFound: StreamServer[] = [];
        for (const entry of entries) {
          const lowName = entry.name.toLowerCase();
          if (SKIPPED_SYNC_HOSTS.some((bad) => entry.url.includes(bad))) continue;
          if (tokens.some((tok) => lowName.includes(tok))) {
            matchesFound.push({
              id: `dyn-${base.id}-${matchesFound.length + 1}`,
              label: `Server ${matchesFound.length + 1}`,
              url: entry.url,
              kind: 'hls',
              sourceSiteLabel: entry.siteLabel,
              sourceSiteUrl: entry.siteUrl,
            });
          }
        }
        if (matchesFound.length > 0) {
          byChannel[base.id] = matchesFound.slice(0, 3);
        }
      }
      setDynamicServers(byChannel);
    } catch {
      // Keep verified built-in servers
    } finally {
      setSyncingSources(false);
    }
  }, []);

  const fetchLiveMatches = useCallback(async () => {
    setMatchesLoading(true);
    try {
      const cleanBase = (apiBase || '').replace(/\/+$/, '');
      const localUrl = cleanBase ? `${cleanBase}/api/koora/matches` : '/api/koora/matches';
      let nextMatches: LiveMatchItem[] = [];

      if (hasLocalBackend(apiBase)) {
        try {
          const res = await fetch(localUrl);
          if (res.ok) {
            const data = (await res.json()) as { matches?: LiveMatchItem[] };
            if (Array.isArray(data.matches)) {
              nextMatches = data.matches;
            }
          }
        } catch {
          // Fall through to direct public scoreboard fetch
        }
      }

      if (nextMatches.length === 0) {
        const res = await fetch(
          'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard'
        );
        if (res.ok) {
          const data = (await res.json()) as { events?: Array<Record<string, unknown>> };
          if (Array.isArray(data.events)) {
            nextMatches = parseEspnEventsToMatches(data.events);
          }
        }
      }

      setMatches(nextMatches);
      if (nextMatches.length > 0) {
        setSelectedMatchId((prev) => prev || nextMatches[0].id);
      }
    } catch {
      // Non-fatal
    } finally {
      setMatchesLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void syncLivePlaylists();
  }, [syncLivePlaylists]);

  useEffect(() => {
    void fetchLiveMatches();
    const interval = window.setInterval(() => {
      void fetchLiveMatches();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [fetchLiveMatches]);

  // Attach HLS / video stream with automatic server failover & video-frame health check
  useEffect(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!activeServer || !activeEntityKey) return;

    if (activeServer.kind === 'iframe') {
      setHasVideoFrame(true);
      setPlayerState('playing');
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    setHasVideoFrame(false);
    setPlayerState('loading');
    video.muted = muted;
    video.volume = volume;

    let cancelled = false;
    let frameCheckTimer: number | null = null;

    const failOrAutoAdvance = () => {
      if (cancelled) return;
      const attemptKey = `${activeEntityKey}:${activeServer.id}`;
      autoTriedRef.current.add(attemptKey);
      const nextIdx = activeServersRef.current.findIndex(
        (srv, idx) =>
          idx !== safeServerIdx && !autoTriedRef.current.has(`${activeEntityKey}:${srv.id}`)
      );
      if (nextIdx >= 0) {
        setServerIdx(nextIdx);
        persistServerForChannel(activeEntityKey, nextIdx);
        return;
      }
      setHasVideoFrame(false);
      setPlayerState('error');
    };

    const startVideoFrameCheck = () => {
      if (frameCheckTimer !== null) window.clearTimeout(frameCheckTimer);
      frameCheckTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          setHasVideoFrame(true);
        } else {
          failOrAutoAdvance();
        }
      }, 4500);
    };

    const onLoadedData = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setHasVideoFrame(true);
      }
    };

    const tryAutoPlay = () => {
      startVideoFrameCheck();
      video.play().then(
        () => {
          if (!cancelled) setPlayerState('playing');
        },
        () => {
          video.muted = true;
          setMuted(true);
          video.play().then(
            () => {
              if (!cancelled) setPlayerState('playing');
            },
            () => {
              if (!cancelled) setPlayerState('paused');
            }
          );
        }
      );
    };

    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('resize', onLoadedData);

    const playableUrl = resolvePlayableHlsUrl(activeServer.url, apiBase);
    const baseStreamUrlLow = splitStreamUrlWithHeaders(activeServer.url).url.toLowerCase();
    const isHlsUrl =
      baseStreamUrlLow.includes('.m3u8') ||
      baseStreamUrlLow.includes('.m3u') ||
      baseStreamUrlLow.includes('playlist') ||
      baseStreamUrlLow.includes('manifest') ||
      baseStreamUrlLow.includes('chunklist') ||
      baseStreamUrlLow.includes('master');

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
        failOrAutoAdvance();
      });

      return () => {
        cancelled = true;
        if (frameCheckTimer !== null) window.clearTimeout(frameCheckTimer);
        video.removeEventListener('loadeddata', onLoadedData);
        video.removeEventListener('resize', onLoadedData);
        hls.destroy();
        hlsRef.current = null;
      };
    }

    video.src = playableUrl;
    const onCanPlay = () => tryAutoPlay();
    const onError = () => failOrAutoAdvance();
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onError);
    video.load();

    return () => {
      cancelled = true;
      if (frameCheckTimer !== null) window.clearTimeout(frameCheckTimer);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('resize', onLoadedData);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onError);
      video.removeAttribute('src');
      video.load();
    };
  }, [
    activeEntityKey,
    activeServer?.id,
    activeServer?.url,
    activeServer?.kind,
    apiBase,
    reloadNonce,
    safeServerIdx,
    persistServerForChannel,
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.volume = volume;
  }, [muted, volume]);

  // Restore saved server index when switching between Channels and Matches tabs
  useEffect(() => {
    if (!activeEntityKey) return;
    const saved = savedChannelServers[activeEntityKey];
    const nextIdx =
      typeof saved === 'number' && saved >= 0 && saved < activeServersList.length ? saved : 0;
    setServerIdx(nextIdx);
  }, [subTab, activeEntityKey]);

  // Select channel: restore previously saved server for this channel, or default to Server 1 (0)
  const handleSelectChannel = (channel: KooraChannel) => {
    autoTriedRef.current.clear();
    const savedIdx = savedChannelServers[channel.id];
    const nextIdx =
      typeof savedIdx === 'number' && savedIdx >= 0 && savedIdx < channel.servers.length
        ? savedIdx
        : 0;
    setSelectedId(channel.id);
    setServerIdx(nextIdx);
  };

  const handleSelectServer = (idx: number) => {
    if (!activeEntityKey) return;
    setServerIdx(idx);
    persistServerForChannel(activeEntityKey, idx);
  };

  const handleSelectMatch = (match: LiveMatchItem) => {
    autoTriedRef.current.clear();
    setSelectedMatchId(match.id);
    const key = `match:${match.id}`;
    const savedIdx = savedChannelServers[key];
    setServerIdx(typeof savedIdx === 'number' && savedIdx >= 0 ? savedIdx : 0);
  };

  const handleSaveMatchStream = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    const cleanUrl = matchStreamUrl.trim();
    if (!isSafeStreamInput(cleanUrl)) {
      setMatchStreamError('Enter a valid http:// or https:// stream or embed URL.');
      return;
    }
    const resolvedKind: StreamServerKind =
      matchStreamKind === 'auto' ? inferServerKind(cleanUrl) : matchStreamKind;
    const src = formatStreamSource(cleanUrl);
    const newSrv: StreamServer = {
      id: `match-cust-${Date.now()}`,
      label: 'Server 1',
      url: cleanUrl,
      kind: resolvedKind,
      sourceSiteLabel: src.host || 'custom',
      sourceSiteUrl: src.href || splitStreamUrlWithHeaders(cleanUrl).url,
    };
    setMatchCustomStreams((prev) => {
      const existing = prev[activeMatch.id] || [];
      const deduped = existing.filter((s) => s.url !== cleanUrl);
      const next = { ...prev, [activeMatch.id]: [newSrv, ...deduped].slice(0, 4) };
      try {
        localStorage.setItem(MATCH_STREAMS_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    autoTriedRef.current.clear();
    setServerIdx(0);
    persistServerForChannel(`match:${activeMatch.id}`, 0);
    setMatchStreamUrl('');
    setMatchStreamKind('auto');
    setMatchStreamError(null);
    setMatchStreamOpen(false);
  };

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video
        .play()
        .then(() => {
          setPlayerState('playing');
          scheduleHideControls(2000);
        })
        .catch(() => {});
    } else {
      video.pause();
      setPlayerState('paused');
      clearHideTimer();
      setControlsVisible(true);
    }
  }, [clearHideTimer, scheduleHideControls]);

  const handleStageClick = () => {
    if (activeServer?.kind !== 'hls') return;
    if (playerState === 'error' || playerState === 'loading') return;

    if (volumeOpen) {
      setVolumeOpen(false);
      return;
    }

    if (isTouchDeviceRef.current || selfRole === 'mobile') {
      if (controlsVisible) {
        clearHideTimer();
        setControlsVisible(false);
      } else {
        setControlsVisible(true);
        if (playerState === 'playing') {
          scheduleHideControls(2500);
        }
      }
      return;
    }

    handleTogglePlay();
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') {
      isTouchDeviceRef.current = true;
      return;
    }
    isTouchDeviceRef.current = false;
    setControlsVisible(true);
    if (playerState === 'playing' && !volumeOpen) {
      scheduleHideControls(2000);
    } else {
      clearHideTimer();
    }
  };

  const handleStageMouseLeave = () => {
    if (isTouchDeviceRef.current || volumeOpen) return;
    if (playerState === 'playing') {
      clearHideTimer();
      setControlsVisible(false);
    }
  };

  const handleSoundButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const isEffectivelyMuted = muted || volume <= 0.001;
    // Closed & muted -> single click immediately unmutes
    if (!volumeOpen && isEffectivelyMuted) {
      const restored = lastNonZeroVolumeRef.current > 0.05 ? lastNonZeroVolumeRef.current : 0.8;
      setVolume(restored);
      setMuted(false);
      return;
    }
    // Already open -> clicking icon mutes immediately
    if (volumeOpen) {
      setMuted(true);
      setVolumeOpen(false);
      return;
    }
    // Closed & unmuted -> reveal Audio-style VerticalControlPill popover
    clearHideTimer();
    setControlsVisible(true);
    setVolumeOpen(true);
  };

  const handleVerticalVolumeChange = (pct: number) => {
    const nextVol = Math.max(0, Math.min(1, pct / 100));
    setVolume(nextVol);
    if (nextVol <= 0.005) {
      setMuted(true);
    } else {
      lastNonZeroVolumeRef.current = nextVol;
      setMuted(false);
    }
  };

  const handleTogglePip = async (e: React.MouseEvent) => {
    e.stopPropagation();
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

  const handleToggleFullscreen = async (e: React.MouseEvent) => {
    e.stopPropagation();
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

  const handleReloadStream = (e: React.MouseEvent) => {
    e.stopPropagation();
    autoTriedRef.current.clear();
    setReloadNonce((n) => n + 1);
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
    if (!isSafeStreamInput(cleanUrl1)) {
      setFormError('Enter a valid http:// or https:// stream URL.');
      return;
    }
    if (cleanUrl2 && !isSafeStreamInput(cleanUrl2)) {
      setFormError('Backup server URL must start with http:// or https://.');
      return;
    }
    if (cleanLogo && !isSafeHttpUrl(cleanLogo)) {
      setFormError('Logo image URL must start with http:// or https://.');
      return;
    }

    const src1 = formatStreamSource(cleanUrl1);
    const servers: StreamServer[] = [
      {
        id: `cust-s1-${Date.now()}`,
        label: 'Server 1',
        url: cleanUrl1,
        kind: newKind === 'iframe' ? 'iframe' : inferServerKind(cleanUrl1),
        sourceSiteLabel: src1.host || 'custom',
        sourceSiteUrl: src1.href || splitStreamUrlWithHeaders(cleanUrl1).url,
      },
    ];
    if (cleanUrl2) {
      const src2 = formatStreamSource(cleanUrl2);
      servers.push({
        id: `cust-s2-${Date.now()}`,
        label: 'Server 2',
        url: cleanUrl2,
        kind: newKind === 'iframe' ? 'iframe' : inferServerKind(cleanUrl2),
        sourceSiteLabel: src2.host || 'custom',
        sourceSiteUrl: src2.href || splitStreamUrlWithHeaders(cleanUrl2).url,
      });
    }

    const created: KooraChannel = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      shortCode: buildShortCode(cleanName),
      subtitle: 'Custom Stream',
      category: 'custom',
      region: 'Custom',
      logoUrl: cleanLogo || '',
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

  const handleM3uFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setM3uFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setM3uRawText(text);
    };
    reader.onerror = () => {
      setFormError('Could not read the selected file.');
    };
    reader.readAsText(file);
  };

  const handleImportM3uSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = m3uRawText.trim();
    if (!raw) {
      setFormError('Choose an .m3u / .m3u8 file or paste playlist content.');
      return;
    }
    const label = m3uFileName.trim() || 'playlist.m3u';
    const parsedChannels = parseImportedM3uToChannels(raw, label);
    if (parsedChannels.length === 0) {
      setFormError('No valid #EXTINF stream entries were found in this playlist.');
      return;
    }

    // Merge imported channels into customChannels (combining servers when names match)
    const mergedMap = new Map<string, KooraChannel>();
    for (const ch of customChannels) {
      mergedMap.set(ch.name.trim().toLowerCase(), ch);
    }
    const newChannels: KooraChannel[] = [];
    for (const incoming of parsedChannels) {
      const key = incoming.name.trim().toLowerCase();
      const existing = mergedMap.get(key);
      if (existing) {
        const seen = new Set(existing.servers.map((s) => s.url));
        const extras = incoming.servers.filter((s) => !seen.has(s.url));
        const combined = [...existing.servers, ...extras].slice(0, 8).map((s, idx) => ({
          ...s,
          label: `Server ${idx + 1}`,
        }));
        mergedMap.set(key, {
          ...existing,
          logoUrl: existing.logoUrl || incoming.logoUrl,
          servers: combined,
        });
      } else {
        mergedMap.set(key, incoming);
        newChannels.push(incoming);
      }
    }

    const updatedExisting = customChannels.map(
      (ch) => mergedMap.get(ch.name.trim().toLowerCase()) ?? ch
    );
    const next = [...newChannels, ...updatedExisting];

    try {
      localStorage.setItem(CUSTOM_CHANNELS_KEY, JSON.stringify(next));
    } catch {
      setFormError('Playlist is too large for browser storage. Try a smaller .m3u file.');
      return;
    }

    setCustomChannels(next);
    const firstImported = parsedChannels[0];
    const targetId = mergedMap.get(firstImported.name.trim().toLowerCase())?.id ?? firstImported.id;
    autoTriedRef.current.clear();
    setCategory('custom');
    setSelectedId(targetId);
    setServerIdx(0);
    setM3uRawText('');
    setM3uFileName('');
    if (m3uFileInputRef.current) m3uFileInputRef.current.value = '';
    setFormError(null);
    setAddOpen(false);
  };

  const handleClearAllCustom = () => {
    setCustomChannels([]);
    try {
      localStorage.removeItem(CUSTOM_CHANNELS_KEY);
    } catch {
      // Ignore
    }
    if (customChannels.some((c) => c.id === selectedId)) {
      handleSelectChannel(BASE_CHANNELS[0]);
    }
    setFormError(null);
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
      handleSelectChannel(BASE_CHANNELS[0]);
    }
  };

  const categoryTabs: { id: KooraCategory; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'morocco', label: 'Morocco' },
    { id: 'sports', label: 'Sports' },
    { id: 'custom', label: 'Custom' },
  ];

  const matchFilterTabs: { id: 'all' | 'in' | 'pre' | 'post'; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'in', label: 'Live' },
    { id: 'pre', label: 'Soon' },
    { id: 'post', label: 'FT' },
  ];

  const showBottomTape =
    activeServer?.kind === 'hls' &&
    playerState !== 'error' &&
    (controlsVisible || volumeOpen || playerState === 'paused');

  const effectiveVolumePct = muted ? 0 : Math.round(volume * 100);
  const showWatermarkBackdrop =
    activeServer?.kind === 'hls' && (!hasVideoFrame || playerState === 'error' || playerState === 'loading');

  return (
    <div className="w-full max-w-6xl mx-auto pb-8 select-none">
      {/* Split Full-Page Layout: Cinema Player + Right Sidebar (Channels or Matches) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Primary Live Video Stage + Match/Channel Info & Server Switcher */}
        <div className="lg:col-span-8 flex flex-col gap-3.5">
          <div
            ref={playerWrapRef}
            onClick={handleStageClick}
            onPointerMove={handleStagePointerMove}
            onMouseLeave={handleStageMouseLeave}
            className={`relative w-full aspect-video ${
              isFullscreen ? 'rounded-none' : 'rounded-[20px]'
            } overflow-hidden bg-[#06070B] border border-[var(--border-hairline)] shadow-[0_18px_48px_rgba(0,0,0,0.45)] cursor-pointer`}
          >
            {/* Subtle floating logo backdrop (no square box, no border, locked inside aspect-video) */}
            {showWatermarkBackdrop && activeChannel && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                style={{
                  background:
                    'radial-gradient(circle at 50% 48%, rgba(234, 88, 12, 0.06) 0%, rgba(12, 13, 19, 0.94) 58%, #06070B 100%)',
                }}
              >
                <div className="relative flex items-center justify-center">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
                    {isMatchMode && activeMatch ? (
                      <div className="flex items-center gap-3 opacity-30">
                        <TeamCrest name={activeMatch.home.name} logo={activeMatch.home.logo} size="md" />
                        <TeamCrest name={activeMatch.away.name} logo={activeMatch.away.logo} size="md" />
                      </div>
                    ) : activeChannel.logoUrl ? (
                      <img
                        src={activeChannel.logoUrl}
                        alt={activeChannel.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain opacity-[0.18] grayscale-[30%]"
                      />
                    ) : (
                      <span className="font-display text-2xl font-bold text-white/15">
                        {activeChannel.shortCode}
                      </span>
                    )}
                  </div>
                  {playerState === 'loading' && (
                    <div className="absolute -bottom-8 left-1/2 -translate-x-1/2">
                      <ArcSpinner size={20} className="text-[#EA580C]/85" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeServer?.kind === 'hls' && (
              <video
                ref={videoRef}
                playsInline
                autoPlay
                onPlay={() => setPlayerState('playing')}
                onPause={() => setPlayerState('paused')}
                className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-300 ${
                  hasVideoFrame ? 'opacity-100 bg-black' : 'opacity-0'
                }`}
              />
            )}

            {activeServer?.kind === 'iframe' && (
              <iframe
                key={`${activeServer.url}-${reloadNonce}`}
                src={splitStreamUrlWithHeaders(activeServer.url).url}
                title={isMatchMode && activeMatch ? `${activeMatch.home.name} vs ${activeMatch.away.name}` : activeChannel?.name || 'Live Stream'}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full border-0 bg-black"
              />
            )}

            {/* Broken state: flat minimalist single-arrow reset icon (no background, no glassmorphism) */}
            {activeServer?.kind === 'hls' && playerState === 'error' && (
              <div className="absolute inset-0 flex items-center justify-center">
                <button
                  type="button"
                  onClick={handleReloadStream}
                  aria-label="Reload stream"
                  className="p-3 text-white/85 hover:text-white active:scale-95 flex items-center justify-center transition-all cursor-pointer"
                >
                  <RotateCw className="w-10 h-10 sm:w-11 sm:h-11" strokeWidth={1.9} />
                </button>
              </div>
            )}

            {/* Centered Flat Minimalist Orange Play Button when Paused (no border, no glow, centered big icon) */}
            {activeServer?.kind === 'hls' && playerState === 'paused' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePlay();
                  }}
                  aria-label="Play"
                  className="pointer-events-auto w-[72px] h-[72px] sm:w-[82px] sm:h-[82px] rounded-full bg-[#EA580C] hover:bg-[#F97316] text-white active:scale-95 flex items-center justify-center transition-all cursor-pointer"
                >
                  <FilledPlayIcon className="w-10 h-10 sm:w-11 sm:h-11" />
                </button>
              </div>
            )}

            {/* Seamless Fading Black Bottom Control Tape */}
            {activeServer?.kind === 'hls' && playerState !== 'error' && (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/92 via-black/58 to-transparent px-3.5 pb-2.5 flex items-end justify-between gap-3 transition-opacity duration-200 ${
                  showBottomTape ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTogglePlay();
                    }}
                    aria-label={playerState === 'playing' ? 'Pause' : 'Play'}
                    className="w-9 h-9 text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {playerState === 'playing' ? (
                      <FilledPauseIcon className="w-5 h-5" />
                    ) : (
                      <FilledPlayIcon className="w-5 h-5" />
                    )}
                  </button>

                  {/* Sound button + Audio-page style VerticalControlPill Popover */}
                  <div ref={volumePopoverRef} className="relative flex items-center justify-center">
                    {volumeOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 rounded-[14px] bg-[#0B0C12]/90 backdrop-blur-md shadow-2xl"
                      >
                        <VerticalControlPill
                          value={effectiveVolumePct}
                          muted={muted}
                          onChange={handleVerticalVolumeChange}
                          onIconClick={() => {
                            setMuted(true);
                            setVolumeOpen(false);
                          }}
                          label="Stream volume"
                          heightClass="h-36"
                          className="w-[48px] bg-white/[0.06] border-white/12"
                          icon={<FilledVolumeIcon muted={muted} level={volume} className="w-4 h-4" />}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleSoundButtonClick}
                      aria-label={muted || volume === 0 ? 'Unmute' : volumeOpen ? 'Mute' : 'Volume'}
                      className="w-9 h-9 text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <FilledVolumeIcon muted={muted} level={volume} className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Flat single-arrow reset/reload icon (no background, fixed height) */}
                  <button
                    type="button"
                    onClick={handleReloadStream}
                    aria-label="Reload stream"
                    title="Reload stream"
                    className="w-9 h-9 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-[18px] h-[18px]" strokeWidth={2.1} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => void handleTogglePip(e)}
                    aria-label="Picture in Picture"
                    title="Picture in Picture"
                    className="w-9 h-9 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <PictureInPicture2 className="w-[18px] h-[18px]" strokeWidth={2.1} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => void handleToggleFullscreen(e)}
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    className="w-9 h-9 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-[18px] h-[18px]" strokeWidth={2.1} />
                    ) : (
                      <Maximize2 className="w-[18px] h-[18px]" strokeWidth={2.1} />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Match Context Strip when in Matches tab */}
          {subTab === 'matches' && activeMatch && (
            <div className="surface-card rounded-[18px] px-4 py-3.5 sm:px-6 grid grid-cols-3 items-center gap-3">
              <div className="flex flex-col items-center gap-1.5 min-w-0">
                <TeamCrest name={activeMatch.home.name} logo={activeMatch.home.logo} size="lg" />
                <span className="text-[11px] font-medium text-[var(--text-muted)] opacity-85 truncate max-w-full text-center">
                  {activeMatch.home.name}
                </span>
              </div>

              <div className="flex flex-col items-center justify-center gap-1 min-w-0">
                {activeMatch.state === 'in' && (
                  <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-semibold tracking-wide leading-none">
                    LIVE
                  </span>
                )}
                <span className="text-lg sm:text-xl font-bold tabular-nums text-[var(--text-primary)] leading-tight">
                  {activeMatch.state === 'pre'
                    ? formatMatchKickoff(activeMatch.date) || 'VS'
                    : `${activeMatch.home.score || '0'} - ${activeMatch.away.score || '0'}`}
                </span>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums truncate max-w-full">
                  {activeMatch.state === 'in'
                    ? activeMatch.clock || activeMatch.statusDetail
                    : activeMatch.state === 'post'
                      ? activeMatch.statusDetail || 'FT'
                      : activeMatch.league}
                </span>
              </div>

              <div className="flex flex-col items-center gap-1.5 min-w-0">
                <TeamCrest name={activeMatch.away.name} logo={activeMatch.away.logo} size="lg" />
                <span className="text-[11px] font-medium text-[var(--text-muted)] opacity-85 truncate max-w-full text-center">
                  {activeMatch.away.name}
                </span>
              </div>
            </div>
          )}

          {/* Now Playing Info (stream host | clickable source website) + Multi-Server Switcher */}
          {(activeChannel || isMatchMode) && (
            <div className="surface-card rounded-[18px] px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                {isMatchMode && activeMatch ? (
                  <div className="w-9 h-9 rounded-[10px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 overflow-hidden p-1">
                    <TeamCrest name={activeMatch.home.name} logo={activeMatch.home.logo} size="md" />
                  </div>
                ) : activeChannel ? (
                  <ChannelLogoBadge
                    name={activeChannel.name}
                    shortCode={activeChannel.shortCode}
                    logoUrl={activeChannel.logoUrl}
                    accent={activeChannel.accent}
                    size="sm"
                  />
                ) : null}
                <div className="min-w-0">
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                    {isMatchMode && activeMatch
                      ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
                      : activeChannel?.name}
                  </h2>
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-0.5 min-w-0">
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
                      <span className="truncate">{activeServer?.label || 'Stream'}</span>
                    )}
                    <span className="h-3 w-px bg-[var(--border-hairline)] shrink-0" aria-hidden="true" />
                    {activeServer?.sourceSiteUrl && isSafeHttpUrl(activeServer.sourceSiteUrl) ? (
                      <a
                        href={activeServer.sourceSiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={activeServer.sourceSiteUrl}
                        className="hover:text-[var(--text-primary)] hover:underline underline-offset-2 transition-colors truncate"
                      >
                        {activeServer.sourceSiteLabel || 'iptv-org.github.io'}
                      </a>
                    ) : activeServer?.sourceSiteLabel ? (
                      <span
                        title={activeServer.sourceSiteLabel}
                        className="truncate"
                      >
                        {activeServer.sourceSiteLabel}
                      </span>
                    ) : (
                      <a
                        href={IPTV_ORG_SITE}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[var(--text-primary)] hover:underline underline-offset-2 transition-colors truncate"
                      >
                        iptv-org.github.io
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeServersList.map((srv, idx) => {
                  const isActive = idx === safeServerIdx;
                  const showSpinner = isActive && playerState === 'loading';
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => handleSelectServer(idx)}
                      className={`relative h-8 px-3 rounded-[9px] text-xs whitespace-nowrap shrink-0 inline-flex items-center justify-center transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className={showSpinner ? 'opacity-0 select-none' : 'opacity-100'}>
                        {srv.label}
                      </span>
                      {showSpinner && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <ArcSpinner size={14} className="text-[#FF7A33]" />
                        </span>
                      )}
                    </button>
                  );
                })}
                {isMatchMode && activeMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      setMatchStreamError(null);
                      setMatchStreamOpen(true);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Stream</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right (Desktop) / Below (Mobile): Channels Card List OR Live Matches Card List */}
        {subTab === 'channels' ? (
          <section className="lg:col-span-4 flex flex-col gap-3 lg:max-h-[calc(100vh-130px)]">
            {/* Compact Controls Header (no redundant title; Search + Refresh & Add inline) */}
            <div className="surface-card rounded-[18px] p-3.5 space-y-2.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search channels..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/20"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void syncLivePlaylists()}
                  disabled={syncingSources}
                  className="h-9 px-2.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center min-w-[56px] shrink-0 transition-colors cursor-pointer"
                >
                  {syncingSources ? (
                    <ArcSpinner size={14} className="text-[var(--text-primary)]" />
                  ) : (
                    <span>Refresh</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setAddOpen(true);
                  }}
                  className="h-9 px-2.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-0.5 p-1 rounded-[12px] bg-[var(--bg-input)]">
                {categoryTabs.map((tab) => {
                  const active = category === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCategory(tab.id)}
                      className={`h-7 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                          : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Channel Card List (no snow stacking, orange checkmark circle on active row) */}
            <div data-no-snow="true" className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {filteredChannels.length === 0 ? (
                <div data-no-snow="true" className="surface-card rounded-[16px] py-10 px-5 text-center space-y-2.5">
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
                  const primarySource = ch.servers[0]?.sourceSiteLabel || 'iptv-org.github.io';
                  return (
                    <div
                      key={ch.id}
                      data-no-snow="true"
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectChannel(ch)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectChannel(ch);
                        }
                      }}
                      className={`group w-full rounded-[16px] surface-card px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer hover:brightness-105 active:scale-[0.995] transition-all focus-visible:outline-none ${
                        isSelected ? 'surface-card-selected' : ''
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
                            {primarySource} · {ch.servers.length} {ch.servers.length === 1 ? 'server' : 'servers'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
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
                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="w-4 h-4 rounded-full bg-[#EA580C] text-white inline-flex items-center justify-center shrink-0 animate-check-pop"
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={3.2} />
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        ) : (
          <section className="lg:col-span-4 flex flex-col gap-3 lg:max-h-[calc(100vh-130px)]">
            {/* Matches Controls Header (no redundant title; Search + Refresh inline) */}
            <div className="surface-card rounded-[18px] p-3.5 space-y-2.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={matchQuery}
                    onChange={(e) => setMatchQuery(e.target.value)}
                    placeholder="Search team or league..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/20"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchLiveMatches()}
                  disabled={matchesLoading}
                  className="h-9 px-2.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center min-w-[56px] shrink-0 transition-colors cursor-pointer"
                >
                  {matchesLoading ? (
                    <ArcSpinner size={14} className="text-[var(--text-primary)]" />
                  ) : (
                    <span>Refresh</span>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-0.5 p-1 rounded-[12px] bg-[var(--bg-input)]">
                {matchFilterTabs.map((tab) => {
                  const active = matchFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMatchFilter(tab.id)}
                      className={`h-7 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                          : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Minimalist Match Cards (no snow stacking, subtle low-orange tint on active card) */}
            <div data-no-snow="true" className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {matchesLoading && matches.length === 0 ? (
                <div data-no-snow="true" className="surface-card rounded-[16px] py-12 flex items-center justify-center">
                  <ArcSpinner size={24} className="text-[#EA580C]" />
                </div>
              ) : filteredMatches.length === 0 ? (
                <div data-no-snow="true" className="surface-card rounded-[16px] py-10 px-5 text-center">
                  <p className="text-xs text-[var(--text-muted)]">No matches found for this filter.</p>
                </div>
              ) : (
                filteredMatches.map((m) => {
                  const isSelected = m.id === activeMatch?.id;
                  const isLive = m.state === 'in';
                  return (
                    <div
                      key={m.id}
                      data-no-snow="true"
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectMatch(m)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectMatch(m);
                        }
                      }}
                      className={`w-full rounded-[16px] surface-card px-3.5 py-3.5 cursor-pointer hover:brightness-105 active:scale-[0.995] transition-all focus-visible:outline-none ${
                        isSelected ? 'surface-card-selected' : ''
                      }`}
                    >
                      <div className="grid grid-cols-3 items-center gap-2">
                        {/* Home Team: Big Logo + Small Low-Opacity Name Underneath */}
                        <div className="flex flex-col items-center gap-1.5 min-w-0">
                          <TeamCrest name={m.home.name} logo={m.home.logo} size="lg" />
                          <span className="text-[10.5px] font-medium text-[var(--text-muted)] opacity-75 truncate max-w-full text-center leading-tight">
                            {m.home.name}
                          </span>
                        </div>

                        {/* Center: Red LIVE Badge (if live) + Score or Kickoff + Minute/FT */}
                        <div className="flex flex-col items-center justify-center gap-1 min-w-0">
                          {isLive && (
                            <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[9.5px] font-semibold tracking-wide leading-none">
                              LIVE
                            </span>
                          )}
                          <span className="text-[17px] font-bold tabular-nums text-[var(--text-primary)] leading-none">
                            {m.state === 'pre'
                              ? formatMatchKickoff(m.date) || 'VS'
                              : `${m.home.score || '0'} - ${m.away.score || '0'}`}
                          </span>
                          <span className="text-[10.5px] text-[var(--text-muted)] opacity-80 tabular-nums truncate max-w-full">
                            {isLive
                              ? m.clock || m.statusDetail
                              : m.state === 'post'
                                ? m.statusDetail || 'FT'
                                : m.league}
                          </span>
                        </div>

                        {/* Away Team: Big Logo + Small Low-Opacity Name Underneath */}
                        <div className="flex flex-col items-center gap-1.5 min-w-0">
                          <TeamCrest name={m.away.name} logo={m.away.logo} size="lg" />
                          <span className="text-[10.5px] font-medium text-[var(--text-muted)] opacity-75 truncate max-w-full text-center leading-tight">
                            {m.away.name}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}
      </div>

      {/* Add Custom Stream or Import Local M3U Sheet */}
      <ActionSheet open={addOpen} onClose={() => setAddOpen(false)} title="Add Stream or Playlist">
        <div className="space-y-3.5">
          {/* Mode Switcher: Single Stream | Import M3U */}
          <div className="grid grid-cols-2 gap-0.5 p-1 rounded-[12px] bg-[var(--bg-input)]">
            {([
              { id: 'single', label: 'Single Stream' },
              { id: 'm3u', label: 'Import M3U' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setAddTab(tab.id);
                  setFormError(null);
                }}
                className={`h-8 rounded-[8px] text-xs transition-colors cursor-pointer ${
                  addTab === tab.id
                    ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                    : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {addTab === 'single' ? (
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
                <div className="grid grid-cols-2 gap-0.5 p-1 rounded-[12px] bg-[var(--bg-input)]">
                  {(['hls', 'iframe'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setNewKind(k)}
                      className={`h-8 rounded-[8px] text-xs transition-colors cursor-pointer ${
                        newKind === k
                          ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                          : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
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
                  type="text"
                  inputMode="url"
                  value={newUrl1}
                  onChange={(e) => setNewUrl1(e.target.value)}
                  placeholder="https://.../live.m3u8 or url|User-Agent=...&Referer=..."
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Server 2 URL <span className="text-[var(--text-muted)]">(optional)</span>
                </label>
                <input
                  type="text"
                  inputMode="url"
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
          ) : (
            <form onSubmit={handleImportM3uSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Local playlist file (.m3u / .m3u8)
                </label>
                <input
                  ref={m3uFileInputRef}
                  type="file"
                  accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
                  onChange={handleM3uFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => m3uFileInputRef.current?.click()}
                  className="w-full px-3.5 py-3.5 rounded-xl bg-[var(--bg-input)] border border-dashed border-[var(--border-hairline)] hover:border-white/25 flex items-center justify-center gap-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#FF7A33] shrink-0" />
                  <span className="truncate">
                    {m3uFileName ? m3uFileName : 'Choose .m3u or .m3u8 file from device'}
                  </span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Source label <span className="text-[var(--text-muted)]">(shown under channel)</span>
                </label>
                <input
                  type="text"
                  value={m3uFileName}
                  onChange={(e) => setM3uFileName(e.target.value)}
                  placeholder="e.g. my-sports.m3u"
                  className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Or paste #EXTM3U content
                </label>
                <textarea
                  rows={4}
                  value={m3uRawText}
                  onChange={(e) => setM3uRawText(e.target.value)}
                  placeholder={'#EXTM3U\n#EXTINF:-1 tvg-logo="https://...",Sports 1 S1\nhttps://example.com/live.m3u8'}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25 resize-none"
                />
              </div>

              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                Stored locally in your browser. Entries sharing a channel name (S1, S2, S3) group into servers automatically, with support for <span className="text-[var(--text-secondary)]">|User-Agent=…&amp;Referer=…</span>.
              </p>

              {formError && <p className="text-xs text-red-400">{formError}</p>}

              <div className="flex items-center justify-between gap-2 pt-1">
                {customChannels.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearAllCustom}
                    className="text-xs text-red-400/85 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    Clear custom ({customChannels.length})
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <RustButton type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                    Cancel
                  </RustButton>
                  <RustButton type="submit" variant="primary" size="sm">
                    Import Playlist
                  </RustButton>
                </div>
              </div>
            </form>
          )}
        </div>
      </ActionSheet>

      {/* Attach Stream / Embed URL to Active Match */}
      <ActionSheet
        open={matchStreamOpen}
        onClose={() => setMatchStreamOpen(false)}
        title={activeMatch ? `${activeMatch.home.name} vs ${activeMatch.away.name}` : 'Add Match Stream'}
      >
        <form onSubmit={handleSaveMatchStream} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Stream or embed URL
            </label>
            <input
              type="text"
              inputMode="url"
              value={matchStreamUrl}
              onChange={(e) => setMatchStreamUrl(e.target.value)}
              placeholder="https://... (.m3u8, embed, or url|User-Agent=...&Referer=...)"
              className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-white/25"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Player mode
            </label>
            <div className="grid grid-cols-3 gap-0.5 p-1 rounded-[12px] bg-[var(--bg-input)]">
              {(['auto', 'hls', 'iframe'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setMatchStreamKind(mode)}
                  className={`h-8 rounded-[8px] text-xs transition-colors cursor-pointer ${
                    matchStreamKind === mode
                      ? 'bg-[var(--text-primary)]/[0.065] text-[#FF7A33] font-semibold'
                      : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mode === 'auto' ? 'Auto' : mode === 'hls' ? 'HLS (.m3u8)' : 'Embed'}
                </button>
              ))}
            </div>
          </div>

          {matchStreamError && <p className="text-xs text-red-400">{matchStreamError}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <RustButton type="button" variant="secondary" size="sm" onClick={() => setMatchStreamOpen(false)}>
              Cancel
            </RustButton>
            <RustButton type="submit" variant="primary" size="sm">
              Play as Server 1
            </RustButton>
          </div>
        </form>
      </ActionSheet>
    </div>
  );
};
