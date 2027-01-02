import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { decodeTrPlaylist } from '../data/trPlaylist';
import { createPortal } from 'react-dom';
import type HlsType from 'hls.js';
import type mpegtsType from 'mpegts.js';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GripVertical,
  Info,
  Maximize2,
  Minimize2,
  MoreVertical,
  PictureInPicture2,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  Tv,
  Upload,
} from 'lucide-react';
import {
  FrameLoopDetector,
  SmartRefreshController,
  getHlsProfileConfig,
  getMpegTsProfileConfig,
  streamDiagnostics,
} from '../lib/streamEngine';
import { ActionSheet } from '../components/ActionSheet';
import { ThemedIcon } from '../components/FluentIllustrations';
import { StreamDiagnosticsModal } from '../components/StreamDiagnosticsModal';
import { RustButton } from '../components/RustButton';
import { ArcSpinner, OrangeCheckCircle } from '../components/CustomIcons';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { MatchDetailsPanel, type MatchDetailData } from '../components/MatchDetailsPanel';
import { OverlayScrollArea } from '../components/OverlayScrollArea';
import { useBackHandler } from '../hooks/useBackStack';
import { BUILTIN_BEIN_CHANNELS } from '../data/beinCatalog';
import { BUILTIN_POPULAR_SPORTS_CHANNELS } from '../data/popularSportsCatalog';
import { patchKooraSession, readKooraSession } from '../lib/kooraSession';
import {
  MoroccoChannelEmblem,
  resolveMoroccoChannelKey,
} from '../components/MoroccoChannelEmblem';
import {
  SportsChannelEmblem,
  hasSportsChannelEmblem,
} from '../components/SportsChannelEmblem';
import { TurkishChannelEmblem } from '../components/TurkishChannelEmblem';

let hlsLightPromise: Promise<typeof HlsType> | null = null;
function loadHlsLight(): Promise<typeof HlsType> {
  if (!hlsLightPromise) {
    hlsLightPromise = import('hls.js/light').then(
      (mod) => mod.default as unknown as typeof HlsType
    );
  }
  return hlsLightPromise;
}

let mpegtsPromise: Promise<typeof mpegtsType> | null = null;
function loadMpegTs(): Promise<typeof mpegtsType> {
  if (!mpegtsPromise) {
    mpegtsPromise = import('mpegts.js').then((mod) => {
      const lib = mod.default;
      try {
        if (lib?.LoggingControl) {
          lib.LoggingControl.enableAll = false;
          lib.LoggingControl.enableError = false;
          lib.LoggingControl.enableWarn = false;
          lib.LoggingControl.enableInfo = false;
          lib.LoggingControl.enableVerbose = false;
          lib.LoggingControl.enableDebug = false;
        }
      } catch {
        // Ignore if LoggingControl is read-only
      }
      return lib;
    });
  }
  return mpegtsPromise;
}

export type KooraSubTab = 'channels' | 'matches';
export type KooraCategory = string;
export type StreamServerKind = 'hls' | 'iframe';

export interface StreamServer {
  id: string;
  label: string;
  url: string;
  kind: StreamServerKind;
  sourceSiteLabel?: string;
  sourceSiteUrl?: string;
  languageCode?: string;
}

export interface KooraChannel {
  id: string;
  name: string;
  shortCode: string;
  subtitle: string;
  category: string;
  region: string;
  logoUrl: string;
  accent: string;
  servers: StreamServer[];
  isCustom?: boolean;
  playlistId?: string;
  playlistName?: string;
  matchTokens?: string[];
  languageCode?: string;
  youtubeTarget?: string;
}

interface VerifiedReplayProgram {
  id: string;
  title: string;
  channelId: string;
  channelName: string;
  embedUrl?: string;
  sourceLabel: string;
}

export interface LiveMatchTeam {
  name: string;
  logo: string;
  score: string;
}

export interface MatchBroadcastSourceEntry {
  name: string;
  source: string;
}

export interface LiveMatchItem {
  id: string;
  date: string;
  league: string;
  state: 'in' | 'pre' | 'post';
  statusDetail: string;
  clock: string;
  broadcast: string;
  broadcasts?: string[];
  broadcastSources?: MatchBroadcastSourceEntry[];
  home: LiveMatchTeam;
  away: LiveMatchTeam;
}

const CUSTOM_CHANNELS_KEY = 'ad_rusty_koora_custom_v2';
const LAST_CHANNEL_KEY = 'ad_rusty_koora_last_channel_v2';
const CHANNEL_SERVER_MAP_KEY = 'ad_rusty_koora_channel_servers_v1';
const MATCH_STREAMS_KEY = 'ad_rusty_koora_match_streams_v1';
const GOALS_EXPANDED_KEY = 'ad_rusty_koora_goals_expanded_v1';
const HIDDEN_CHANNELS_KEY = 'ad_rusty_koora_hidden_channels_v1';
const HIDDEN_PLAYLISTS_KEY = 'ad_rusty_koora_hidden_playlists_v1';
const CHANNEL_ORDER_KEY = 'ad_rusty_koora_channel_order_v1';
const AUDIO_PREFS_KEY = 'ad_rusty_koora_audio_prefs_v1';

function readLocalAudioPrefs(): { volume: number; muted: boolean } {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { volume: 0.85, muted: false };
    const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
    const vol =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : 0.85;
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : false;
    return { volume: vol, muted };
  } catch {
    return { volume: 0.85, muted: false };
  }
}

function writeLocalAudioPrefs(volume: number, muted: boolean): void {
  try {
    localStorage.setItem(
      AUDIO_PREFS_KEY,
      JSON.stringify({ volume: Math.max(0, Math.min(1, volume)), muted: Boolean(muted) })
    );
  } catch {
    // Ignore storage error
  }
}

const IPTV_ORG_MA = 'https://iptv-org.github.io/iptv/countries/ma.m3u';
const IPTV_ORG_SPORTS = 'https://iptv-org.github.io/iptv/categories/sports.m3u';
const IPTV_ORG_SITE = 'https://iptv-org.github.io';
const YOUTUBE_SITE = 'https://www.youtube.com';

const SNRT_LIVE_SITE = 'https://snrtlive.ma';

const FREE_TV_SITE = 'https://github.com/Free-TV/IPTV';

const BASE_CHANNELS: KooraChannel[] = [
  // Exact Morocco Order (1–9): 2M, Arryadia, Al Aoula, Laayoune, Tamazight, Assadissa, MBC 5, Medi1TV, Chada TV
  {
    id: '2m-maroc',
    name: '2M Maroc HD',
    shortCode: '2M',
    subtitle: 'Morocco National & Monde',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: '',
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
        url: 'https://cdn-globecast.akamaized.net/live/eds/2m_monde/hls_video_ts_tuhawxpiemz257adfc/2m_monde.m3u8|Referer=http://www.radio2m.ma/&User-Agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0',
        kind: 'hls',
        sourceSiteLabel: 'radio2m.ma',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: '2m-s3',
        label: 'Server 3',
        url: 'http://185.9.2.18/chid_218/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: '2m-s4',
        label: 'Server 4',
        url: 'https://d2qh3gh0k5vp3v.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-n6pess5lwbghr/2M_ES.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'cloudfront.net',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: '2m-s5',
        label: 'Server 5',
        url: 'https://n-2-2.eu.cdn-redge.media/livehls/oeu/mt/live/2m_monde/live.livx/playlist.m3u8?bitrate=1192000&audioId=1&videoId=12',
        kind: 'hls',
        sourceSiteLabel: 'cdn-redge.media',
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
    logoUrl: '',
    accent: '#EA580C',
    matchTokens: ['arryadia', 'arriadia', 'arryadia tnt'],
    youtubeTarget: 'UCRN5ho3UGhUi7ZCBe2G2f2w',
    servers: [
      {
        id: 'arr-s1',
        label: 'Server 1',
        url: 'http://149.100.11.252:8000/play/a065/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
      {
        id: 'arr-s2',
        label: 'SNRT Official HD',
        url: 'https://snrt.player.easybroadcast.io/events/73_arryadia_k2tgcj0',
        kind: 'iframe',
        sourceSiteLabel: 'snrtlive.ma',
        sourceSiteUrl: SNRT_LIVE_SITE,
      },
      {
        id: 'arr-s3',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCRN5ho3UGhUi7ZCBe2G2f2w&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
      },
    ],
  },
  {
    id: 'al-aoula',
    name: 'Al Aoula HD',
    shortCode: 'A1',
    subtitle: 'SNRT Morocco First Channel',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: '',
    accent: '#2563EB',
    matchTokens: ['al aoula', 'alaoula', 'al oula'],
    youtubeTarget: 'UCuSyI3P8JZOD1nPa_pqjutg',
    servers: [
      {
        id: 'aoula-s1',
        label: 'SNRT Official HD',
        url: 'https://snrt.player.easybroadcast.io/events/73_aloula_w1dqfwm',
        kind: 'iframe',
        sourceSiteLabel: 'snrtlive.ma',
        sourceSiteUrl: SNRT_LIVE_SITE,
      },
      {
        id: 'aoula-s2',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCuSyI3P8JZOD1nPa_pqjutg&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
      },
    ],
  },
  {
    id: 'laayoune-tv',
    name: 'Laayoune TV HD',
    shortCode: 'LYN',
    subtitle: 'SNRT Regional Live',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: '',
    accent: '#F59E0B',
    matchTokens: ['laayoune'],
    servers: [
      {
        id: 'lyn-s1',
        label: 'SNRT Official HD',
        url: 'https://snrt.player.easybroadcast.io/events/73_laayoune_pgagr52',
        kind: 'iframe',
        sourceSiteLabel: 'snrtlive.ma',
        sourceSiteUrl: SNRT_LIVE_SITE,
      },
    ],
  },
  {
    id: 'tamazight-tv',
    name: 'Tamazight TV HD',
    shortCode: 'TMZ',
    subtitle: 'SNRT Tamazight Live',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: '',
    accent: '#0EA5E9',
    matchTokens: ['tamazight'],
    servers: [
      {
        id: 'tmz-s1',
        label: 'SNRT Official HD',
        url: 'https://snrt.player.easybroadcast.io/events/73_tamazight_tccybxt',
        kind: 'iframe',
        sourceSiteLabel: 'snrtlive.ma',
        sourceSiteUrl: SNRT_LIVE_SITE,
      },
    ],
  },
  {
    id: 'assadissa',
    name: 'Assadissa HD',
    shortCode: 'A6',
    subtitle: 'SNRT Channel 6 Live',
    category: 'morocco',
    region: 'Morocco',
    logoUrl: '',
    accent: '#10B981',
    matchTokens: ['assadissa', 'asadissa'],
    servers: [
      {
        id: 'a6-s1',
        label: 'SNRT Official HD',
        url: 'https://snrt.player.easybroadcast.io/events/73_assadissa_7b7u5n1',
        kind: 'iframe',
        sourceSiteLabel: 'snrtlive.ma',
        sourceSiteUrl: SNRT_LIVE_SITE,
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
    logoUrl: '',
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
    logoUrl: '',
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
    logoUrl: '',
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
      {
        id: 'chd-s2',
        label: 'Server 2',
        url: 'https://edge19.vedge.infomaniak.com/livecast/ik:chadatv/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_MA,
      },
    ],
  },
  // Verified Arab & European Major Football FTA Channels
  {
    id: 'ad-sports-1',
    name: 'AD Sports 1 HD',
    shortCode: 'AD1',
    subtitle: 'Italian & Arab Football FTA',
    category: 'sports',
    region: 'UAE',
    logoUrl: '',
    accent: '#1D4ED8',
    languageCode: 'AR',
    matchTokens: ['ad sports 1', 'abu dhabi sports 1', 'ad sports', 'abu dhabi sports'],
    youtubeTarget: '@adsportstv',
    servers: [
      {
        id: 'ads1-s1',
        label: 'Server 1 (Orange CDN)',
        url: 'https://vo-live.cdb.cdn.orange.com/Content/Channel/AbuDhabiSportsChannel1/HLS/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ads1-s2',
        label: 'Server 2 (Orange Media)',
        url: 'https://vo-live-media.cdb.cdn.orange.com/Content/Channel/AbuDhabiSportsChannel1/HLS/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ads1-s3',
        label: 'Server 3 (ADMN HD)',
        url: 'https://admn-live-cdn-lb.starzplayarabia.com/out/v1/admn_tv_enc/abudhabi_sports_1/abudhabi_sports_1_hls_nd/index.m3u8|Referer=https://adtv.ae/',
        kind: 'hls',
        sourceSiteLabel: 'adtv.ae',
        sourceSiteUrl: 'https://adtv.ae',
        languageCode: 'AR',
      },
      {
        id: 'ads1-s4',
        label: 'Server 4 (Mangomolo)',
        url: 'https://admdn1.cdn.mangomolo.com/adsports1/smil:adsports1.stream.smil/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ads1-yt',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCF8Fpc7bPHC8Jrflci-mUiQ&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'ad-sports-2',
    name: 'AD Sports 2 HD',
    shortCode: 'AD2',
    subtitle: 'Serie A Cups & Live Football',
    category: 'sports',
    region: 'UAE',
    logoUrl: '',
    accent: '#1D4ED8',
    languageCode: 'AR',
    matchTokens: ['ad sports 2', 'abu dhabi sports 2'],
    youtubeTarget: '@ADSportsTV2',
    servers: [
      {
        id: 'ads2-s1',
        label: 'Server 1 (Orange CDN)',
        url: 'https://vo-live.cdb.cdn.orange.com/Content/Channel/AbuDhabiSportsChannel2/HLS/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ads2-s2',
        label: 'Server 2 (Orange Media)',
        url: 'https://vo-live-media.cdb.cdn.orange.com/Content/Channel/AbuDhabiSportsChannel2/HLS/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ads2-s3',
        label: 'Server 3 (ADMN HD)',
        url: 'https://admn-live-cdn-lb.starzplayarabia.com/out/v1/admn_tv_enc/abudhabi_sports_2/abudhabi_sports_2_hls_nd/index.m3u8|Referer=https://adtv.ae/',
        kind: 'hls',
        sourceSiteLabel: 'adtv.ae',
        sourceSiteUrl: 'https://adtv.ae',
        languageCode: 'AR',
      },
      {
        id: 'ads2-s4',
        label: 'Server 4 (Mangomolo)',
        url: 'https://admdn5.cdn.mangomolo.com/adsports2/smil:adsports2.stream.smil/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ads2-yt',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCF8Fpc7bPHC8Jrflci-mUiQ&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'alkass-1',
    name: 'Al Kass 1 HD',
    shortCode: 'AK1',
    subtitle: 'AFC & Arab Football FTA',
    category: 'sports',
    region: 'Qatar',
    logoUrl: '',
    accent: '#9F1239',
    languageCode: 'AR',
    matchTokens: ['alkass 1', 'al kass 1', 'alkass one', 'alkass'],
    youtubeTarget: '@AlkassTVSports',
    servers: [
      {
        id: 'ak1-s1',
        label: 'Server 1 (Alkass GCP)',
        url: 'https://liveeu-gcp.alkassdigital.net/alkass1-p/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ak1-s2',
        label: 'Server 2 (Google CDN)',
        url: 'https://googlecdn1.alkassdigital.net/livestream/qbc1/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ak1-s3',
        label: 'Server 3 (Akamai)',
        url: 'https://alkasmsl4.akamaized.net/hls/live/2003123/alkass1laoGlw/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ak1-yt',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCS_yHXNb5w5S74KQL_TK8Yw&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'alkass-2',
    name: 'Al Kass 2 HD',
    shortCode: 'AK2',
    subtitle: 'AFC & Cup Matches FTA',
    category: 'sports',
    region: 'Qatar',
    logoUrl: '',
    accent: '#9F1239',
    languageCode: 'AR',
    matchTokens: ['alkass 2', 'al kass 2', 'alkass two'],
    youtubeTarget: '@AlkassTVSports',
    servers: [
      {
        id: 'ak2-s1',
        label: 'Server 1 (Alkass GCP)',
        url: 'https://liveeu-gcp.alkassdigital.net/alkass2-p/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ak2-s2',
        label: 'Server 2 (Google CDN)',
        url: 'https://googlecdn1.alkassdigital.net/livestream/qbc2/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ak2-s3',
        label: 'Server 3 (Akamai)',
        url: 'https://alkasmsl4.akamaized.net/hls/live/2003123/alkass2baIzzy/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ak2-yt',
        label: 'YouTube Live',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCS_yHXNb5w5S74KQL_TK8Yw&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
        sourceSiteUrl: YOUTUBE_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'alkass-3',
    name: 'Al Kass 3 HD',
    shortCode: 'AK3',
    subtitle: 'QSL & Asian Football FTA',
    category: 'sports',
    region: 'Qatar',
    logoUrl: '',
    accent: '#9F1239',
    languageCode: 'AR',
    matchTokens: ['alkass 3', 'al kass 3', 'alkass three'],
    servers: [
      {
        id: 'ak3-s1',
        label: 'Server 1 (Alkass GCP)',
        url: 'https://liveeu-gcp.alkassdigital.net/alkass3-p/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ak3-s2',
        label: 'Server 2 (Google CDN)',
        url: 'https://googlecdn1.alkassdigital.net/livestream/qbc3/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'alkass-4',
    name: 'Al Kass 4 HD',
    shortCode: 'AK4',
    subtitle: 'Qatar & Arab Football FTA',
    category: 'sports',
    region: 'Qatar',
    logoUrl: '',
    accent: '#9F1239',
    languageCode: 'AR',
    matchTokens: ['alkass 4', 'al kass 4', 'alkass four'],
    servers: [
      {
        id: 'ak4-s1',
        label: 'Server 1 (Google CDN)',
        url: 'https://googlecdn1.alkassdigital.net/livestream/qbc4/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'AR',
      },
      {
        id: 'ak4-s2',
        label: 'Server 2 (Alkass GCP)',
        url: 'https://liveeu-gcp.alkassdigital.net/alkass4-p/main.m3u8|Referer=https://www.alkass.net/',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'eurosport-1',
    name: 'Eurosport 1 HD',
    shortCode: 'ES1',
    subtitle: 'European Live Sports & Football',
    category: 'sports',
    region: 'Europe',
    logoUrl: '',
    accent: '#1E3A8A',
    languageCode: 'EN',
    matchTokens: ['eurosport 1', 'eurosport'],
    servers: [
      {
        id: 'es1-s1',
        label: 'Server 1 (EN)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_1_en/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'EN',
      },
      {
        id: 'es1-s2',
        label: 'Server 2 (FR 1080p)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_1/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'FR',
      },
      {
        id: 'es1-s3',
        label: 'Server 3 (IT)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_1_it/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'IT',
      },
    ],
  },
  {
    id: 'eurosport-2',
    name: 'Eurosport 2 HD',
    shortCode: 'ES2',
    subtitle: 'European Live Sports & Cups',
    category: 'sports',
    region: 'Europe',
    logoUrl: '',
    accent: '#1E3A8A',
    languageCode: 'EN',
    matchTokens: ['eurosport 2'],
    servers: [
      {
        id: 'es2-s1',
        label: 'Server 1 (EN)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_2_en/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'EN',
      },
      {
        id: 'es2-s2',
        label: 'Server 2 (FR 1080p)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_2/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'FR',
      },
      {
        id: 'es2-s3',
        label: 'Server 3 (IT)',
        url: 'https://r.eu.cdn-redge.media/livehls/oeu/mt/live/eurosport_2_it/live.livx/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'IT',
      },
    ],
  },
  {
    id: 'lequipe-fr',
    name: "L'Équipe HD",
    shortCode: 'LEQ',
    subtitle: 'France Football & Cups 1080p',
    category: 'sports',
    region: 'France',
    logoUrl: '',
    accent: '#D91920',
    languageCode: 'FR',
    matchTokens: ["l'equipe", "l'équipe", 'lequipe'],
    servers: [
      {
        id: 'leq-s1',
        label: 'Server 1 (1080p FR)',
        url: 'https://dq37unyetkpcz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-m04j89j7k5gtp/LEquipe_FR.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'FR',
      },
    ],
  },
  {
    id: 'dubai-sports-1',
    name: 'Dubai Sports 1 HD',
    shortCode: 'DS1',
    subtitle: 'UAE & European Football FTA',
    category: 'sports',
    region: 'UAE',
    logoUrl: '',
    accent: '#1D4ED8',
    languageCode: 'AR',
    matchTokens: ['dubai sports 1', 'dubai sports'],
    servers: [
      {
        id: 'ds1-s1',
        label: 'Server 1',
        url: 'https://dmitnthfr.cdn.mgmlcdn.com/dubaisports/smil:dubaisports.stream.smil/chunklist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
      {
        id: 'ds1-s2',
        label: 'Server 2',
        url: 'https://dmitwlvvll.cdn.mangomolo.com/dubaisportshd/smil:dubaisportshd.smil/index.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'Free-TV/IPTV',
        sourceSiteUrl: FREE_TV_SITE,
        languageCode: 'AR',
      },
    ],
  },
  {
    id: 'esport3',
    name: 'Esport3 HD',
    shortCode: 'E3',
    subtitle: 'Catalonia & Spain Football FTA',
    category: 'sports',
    region: 'Spain',
    logoUrl: '',
    accent: '#047857',
    languageCode: 'ES',
    matchTokens: ['esport3', 'esport 3'],
    servers: [
      {
        id: 'e3-s1',
        label: 'Server 1 (ES)',
        url: 'https://directes-tv-int.3catdirectes.cat/live-content/esport3-hls/master.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
        sourceSiteUrl: IPTV_ORG_SPORTS,
        languageCode: 'ES',
      },
    ],
  },
];

const PUBLIC_M3U_PLAYLISTS: Array<{ url: string; siteLabel: string; siteUrl: string }> = [
  { url: IPTV_ORG_MA, siteLabel: 'iptv-org.github.io', siteUrl: IPTV_ORG_MA },
  { url: IPTV_ORG_SPORTS, siteLabel: 'iptv-org.github.io', siteUrl: IPTV_ORG_SPORTS },
];

const SKIPPED_SYNC_HOSTS = ['edge02.cdn.omxx.net'];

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
    low.includes('output=ts') ||
    low.includes('/live/') ||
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

function isXtreamLiveUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(splitStreamUrlWithHeaders(rawUrl).url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 3 && /^\d+$/.test(parts[2])) {
      return true;
    }
    if (
      parts.length === 4 &&
      parts[0].toLowerCase() === 'live' &&
      /^\d+(?:\.ts)?$/i.test(parts[3])
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isLikelyMpegTsStream(rawUrl: string): boolean {
  const low = splitStreamUrlWithHeaders(rawUrl).url.toLowerCase();
  if (low.includes('.m3u8') || low.includes('playlist') || low.includes('manifest') || low.includes('chunklist')) {
    return false;
  }
  if (low.includes('.mp4') || low.includes('.webm')) {
    return false;
  }
  return (
    /\.ts(\?|$)/i.test(low) ||
    low.includes('extension=ts') ||
    low.includes('output=ts') ||
    low.includes('/live/') ||
    isXtreamLiveUrl(rawUrl)
  );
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

function getNativeAndroidStreamProxyOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    const bridge = (
      window as unknown as { AdRustyAndroid?: { getLocalStreamProxyOrigin?: () => string } }
    ).AdRustyAndroid;
    const origin = bridge?.getLocalStreamProxyOrigin?.();
    if (typeof origin === 'string' && origin.startsWith('http://127.0.0.1:')) {
      return origin.replace(/\/+$/, '');
    }
  } catch {
    // Ignore bridge lookup errors
  }
  return '';
}

function getDesktopLoopbackProxyOrigin(): string {
  if (typeof window === 'undefined') return '';
  const loc = window.location;
  if (
    loc.protocol === 'http:' &&
    (loc.hostname === '127.0.0.1' || loc.hostname === 'localhost') &&
    Boolean(loc.port)
  ) {
    return loc.origin.replace(/\/+$/, '');
  }
  return '';
}

function resolveStreamProxyBase(apiBase: string): string {
  // 1. Standalone Android APK: ALWAYS prefer the phone's own on-device loopback relay
  //    so streams work identically to Preview even when PC is offline/asleep or on another subnet.
  const nativeAndroidOrigin = getNativeAndroidStreamProxyOrigin();
  if (nativeAndroidOrigin) return nativeAndroidOrigin;

  // 2. Desktop Windows Tauri / Local loopback dev server: ALWAYS prefer same-origin loopback
  //    (e.g. http://127.0.0.1:47321) over LAN IP (http://192.168.x.x:47321) to avoid CORS & firewall blocks.
  const desktopLoopback = getDesktopLoopbackProxyOrigin();
  if (desktopLoopback) return desktopLoopback;

  // 3. Fallback to explicit paired LAN server origin if provided.
  const cleanBase = (apiBase || '').replace(/\/+$/, '');
  if (cleanBase) return cleanBase;
  return '';
}

function hasLocalBackend(apiBase: string): boolean {
  if (resolveStreamProxyBase(apiBase)) return true;
  if (typeof window === 'undefined') return false;
  const loc = window.location;
  if (loc.hostname.endsWith('.github.io')) return false;
  const isStandaloneCapacitor =
    (loc.protocol === 'capacitor:' || loc.hostname === 'localhost') && !loc.port;
  return !isStandaloneCapacitor;
}

function toAbsoluteEndpoint(pathAndQuery: string): string {
  if (typeof window === 'undefined') return pathAndQuery;
  try {
    return new URL(pathAndQuery, window.location.origin).toString();
  } catch {
    return pathAndQuery;
  }
}

function isSingleConnectionMacUrl(rawUrl: string): boolean {
  const low = splitStreamUrlWithHeaders(rawUrl).url.toLowerCase();
  return low.includes('mac=') || low.includes('/play/live.php');
}

function buildM3u8VariantUrl(rawUrl: string): string | null {
  const { url, referer, userAgent } = splitStreamUrlWithHeaders(rawUrl);
  let swapped: string | null = null;
  if (/extension=ts/i.test(url)) {
    swapped = url.replace(/extension=ts/i, 'extension=m3u8');
  } else if (/output=ts/i.test(url)) {
    swapped = url.replace(/output=ts/i, 'output=m3u8');
  } else {
    try {
      const parsed = new URL(url);
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length === 3 && /^\d+$/.test(parts[2])) {
        parsed.pathname = `/live/${parts[0]}/${parts[1]}/${parts[2]}.m3u8`;
        swapped = parsed.toString();
      } else if (
        parts.length === 4 &&
        parts[0].toLowerCase() === 'live' &&
        /^\d+(?:\.ts)?$/i.test(parts[3])
      ) {
        parsed.pathname = `/live/${parts[1]}/${parts[2]}/${parts[3].replace(/\.ts$/i, '')}.m3u8`;
        swapped = parsed.toString();
      }
    } catch {
      swapped = null;
    }
  }
  if (!swapped || swapped === url) return null;
  const headerParts: string[] = [];
  if (userAgent) headerParts.push(`User-Agent=${encodeURIComponent(userAgent)}`);
  if (referer) headerParts.push(`Referer=${encodeURIComponent(referer)}`);
  return headerParts.length > 0 ? `${swapped}|${headerParts.join('&')}` : swapped;
}

let cachedHevcMseSupport: boolean | null = null;
function browserSupportsHevcMse(): boolean {
  if (cachedHevcMseSupport !== null) return cachedHevcMseSupport;
  if (typeof window === 'undefined' || typeof MediaSource === 'undefined') {
    cachedHevcMseSupport = false;
    return false;
  }
  try {
    cachedHevcMseSupport =
      typeof MediaSource.isTypeSupported === 'function' &&
      (MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"') ||
        MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L120.90"') ||
        MediaSource.isTypeSupported('video/mp4; codecs="hvc1.2.4.L150.90"'));
  } catch {
    cachedHevcMseSupport = false;
  }
  return cachedHevcMseSupport;
}

function resolvePlayableHlsUrl(
  rawUrl: string,
  apiBase: string,
  opts?: { transcodeH264?: boolean; cacheBust?: number; userAgent?: string }
): string {
  const { url, referer, userAgent } = splitStreamUrlWithHeaders(rawUrl);
  const params = new URLSearchParams();
  params.set('url', url);
  if (referer) params.set('referer', referer);
  const effectiveUserAgent = opts?.userAgent || userAgent;
  if (effectiveUserAgent) params.set('ua', effectiveUserAgent);
  if (opts?.transcodeH264) params.set('transcode', 'h264');
  if (opts?.cacheBust) params.set('_cb', String(opts.cacheBust));

  const proxyBase = resolveStreamProxyBase(apiBase);
  if (proxyBase) {
    return `${proxyBase}/api/koora/proxy?${params.toString()}`;
  }
  if (hasLocalBackend(apiBase)) {
    return toAbsoluteEndpoint(`/api/koora/proxy?${params.toString()}`);
  }
  return url;
}

function resolveProbeUrl(rawUrl: string, apiBase: string): string | null {
  const { url, referer, userAgent } = splitStreamUrlWithHeaders(rawUrl);
  if (!isSafeHttpUrl(url)) return null;
  const params = new URLSearchParams();
  params.set('url', url);
  if (referer) params.set('referer', referer);
  if (userAgent) params.set('ua', userAgent);

  const proxyBase = resolveStreamProxyBase(apiBase);
  if (proxyBase) {
    return `${proxyBase}/api/koora/probe?${params.toString()}`;
  }
  if (hasLocalBackend(apiBase)) {
    return toAbsoluteEndpoint(`/api/koora/probe?${params.toString()}`);
  }
  return null;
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

function stripTrailingPromoPipe(rawName: string): string {
  const parts = rawName.split('|');
  if (parts.length <= 1) return rawName;
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i].trim();
    if (!seg) continue;
    // Only strip trailing promo/emoji segments (keep country prefixes like "AR | beIN Sports 1")
    if (
      i > 0 &&
      /(free\s*iptv|iptv\s*world|t\.me\/|telegram|whatsapp|🌟|⭐|🔥)/i.test(seg)
    ) {
      continue;
    }
    kept.push(seg);
  }
  return kept.join(' | ');
}

function isArabicBeinChannel(name: string): boolean {
  return /^AR\s*[·|]\s*be\s*IN\s*(?:sports?)?\b/i.test(name.trim());
}

function normalizeImportedChannelName(rawName: string): string {
  const cleanedPipe = stripTrailingPromoPipe(rawName)
    .replace(/[ⓧ✕✖]/g, ' ')
    .replace(/#+/g, ' ');
  const arabicBein = cleanedPipe.match(/^\s*AR\s*\|\s*(be\s*IN\b.*)$/i);
  const sourceName = arabicBein ? arabicBein[1] : cleanedPipe;
  const normalized = sourceName
    .replace(/^[\s┃[\](•·\-–—]+(?:EN|FR|ES|US|UK|MA|VIP|HD|4K|FHD|HEVC)?[\s┃[\])•·:\-–—]+/i, '')
    .replace(
      /(?:\s*[-–|]?\s*(?:\bS\d+\b|\bServer\s*\d+\b|\bBackup\s*\d*\b|\bLink\s*\d+\b|\bMirror\s*\d+\b))+$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
  return arabicBein && normalized ? `AR · ${normalized}` : normalized;
}

function isSectionDividerEntryName(rawName: string): boolean {
  const cleanedPipe = stripTrailingPromoPipe(rawName).trim();
  return /^#{2,}|#{2,}$/.test(cleanedPipe);
}

function buildShortCode(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}${words[words.length - 1].replace(/\D/g, '').slice(0, 1)}`.toUpperCase() || name.slice(0, 3).toUpperCase();
  }
  return name.slice(0, 3).toUpperCase() || 'TV';
}

function detectChannelLanguageCode(
  name?: string,
  subtitle?: string,
  playlistName?: string
): string | undefined {
  const raw = `${name || ''} ${subtitle || ''} ${playlistName || ''}`.trim();
  if (!raw) return undefined;
  const upper = raw.toUpperCase();

  // Explicit 2-letter / country-prefix markers: [EN], (FR), UK:, FR |, ES -, etc.
  if (/(^|[\s[\](|:_-])(EN|ENG|UK|USA|US|ENGLISH)([\s[\])|:_-]|$)/.test(upper)) return 'EN';
  if (/(^|[\s[\](|:_-])(FR|FRA|FRENCH|FRANCE)([\s[\])|:_-]|$)/.test(upper)) return 'FR';
  if (/(^|[\s[\](|:_-])(ES|ESP|SPAIN|SPANISH|LATAM)([\s[\])|:_-]|$)/.test(upper)) return 'ES';
  if (/(^|[\s[\](|:_-])(IT|ITA|ITALY|ITALIAN)([\s[\])|:_-]|$)/.test(upper)) return 'IT';
  if (/(^|[\s[\](|:_-])(DE|GER|GERMAN|GERMANY)([\s[\])|:_-]|$)/.test(upper)) return 'DE';
  if (/(^|[\s[\](|:_-])(PT|POR|PORTUGAL|BR|BRAZIL)([\s[\])|:_-]|$)/.test(upper)) return 'PT';
  if (/(^|[\s[\](|:_-])(TR|TUR|TURKEY|TURKISH)([\s[\])|:_-]|$)/.test(upper)) return 'TR';
  if (/(^|[\s[\](|:_-])(NL|NED|DUTCH)([\s[\])|:_-]|$)/.test(upper)) return 'NL';
  if (/(^|[\s[\](|:_-])(AR|ARA|ARABIC|MENA|MAROC|MOROCCO)([\s[\])|:_-]|$)/.test(upper)) return 'AR';

  // Broadcaster-based commentary language inference
  if (/\b(CANAL\+|CANAL PLUS|RMC SPORT|L['’]EQUIPE|TF1|M6|BEIN SPORTS? FR|DAZN FR)\b/i.test(raw)) {
    return 'FR';
  }
  if (/\b(SKY SPORTS|TNT SPORTS|BT SPORT|PREMIER SPORTS|NBC SPORTS|USA NETWORK|PEACOCK|CBS SPORTS|ESPN|OPTUS|SUPERSPORT|ASTRO|HUB PREMIER|STAN SPORT|BEIN SPORTS? EN|ENGLISH)\b/i.test(raw)) {
    return 'EN';
  }
  if (/\b(MOVISTAR|DAZN LALIGA|GOL PLAY|TUDN|ESPN DEPORTES|FOX DEPORTES|DIRECTV SPORTS)\b/i.test(raw)) {
    return 'ES';
  }
  if (/\b(SKY SPORT UNO|SKY SPORT CALCIO|DAZN IT|RAI SPORT|MEDIASET)\b/i.test(raw)) {
    return 'IT';
  }
  if (/\b(SKY SPORT DE|SKY BUNDESLIGA|SPORT1|DAZN DE|RTL)\b/i.test(raw)) {
    return 'DE';
  }
  if (/\b(SPORT TV|ELEVEN PT|BENFICA TV|PREMIERE BR)\b/i.test(raw)) {
    return 'PT';
  }
  if (/\b(BEIN|AD SPORTS|ABU DHABI SPORTS|ALKASS|AL KASS|ARRYADIA|AL AOULA|2M|SSC|SHAHID|ON TIME|MBC|CHADA|MEDI1)\b/i.test(raw)) {
    return 'AR';
  }
  return undefined;
}

function isSportsChannelCandidate(ch: KooraChannel): boolean {
  const hay = `${ch.name} ${ch.subtitle || ''} ${ch.playlistName || ''}`.toLowerCase();
  return /\b(sport|sports|football|soccer|foot|futbol|calcio|liga|laliga|premier|epl|ucl|champions|bein|sky sport|tnt|bt sport|canal\+|canal plus|rmc|dazn|espn|fox sports|nbc|supersport|optus|movistar|ssc|ad sports|alkass|al kass|arryadia|arena sport|eleven|setanta|viaplay|ziggo|cosmote|nova sport|tudn|gol|match tv)\b/i.test(
    hay
  );
}

function parseImportedM3uToChannels(rawText: string, fileName: string, maxChannels = 250): KooraChannel[] {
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
      languageCode?: string;
    }
  >();

  const stamp = Date.now();
  const playlistDisplayName = cleanFileName.replace(/\.(m3u8?|txt)$/i, '').trim() || 'Playlist';
  const playlistSlug = `pl:${playlistDisplayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || stamp}`;

  for (const entry of entries) {
    if (isSectionDividerEntryName(entry.name)) continue;
    const cleanName = normalizeImportedChannelName(entry.name);
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    const detectedLang = detectChannelLanguageCode(cleanName, entry.group, playlistDisplayName);

    let bucket = grouped.get(key);
    if (!bucket) {
      if (grouped.size >= maxChannels) break;
      bucket = {
        name: cleanName,
        logo: entry.logo || '',
        group: entry.group || cleanFileName,
        servers: [],
        seenUrls: new Set<string>(),
        languageCode: detectedLang,
      };
      grouped.set(key, bucket);
    }

    if (!bucket.logo && entry.logo) {
      bucket.logo = entry.logo;
    }
    if (!bucket.languageCode && detectedLang) {
      bucket.languageCode = detectedLang;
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
      languageCode: detectedLang || bucket.languageCode,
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
      category: isArabicBeinChannel(bucket.name) ? 'bein' : playlistSlug,
      region: playlistDisplayName,
      logoUrl: bucket.logo,
      accent: isArabicBeinChannel(bucket.name) ? '#32105F' : '#EA580C',
      servers: bucket.servers,
      isCustom: true,
      playlistId: playlistSlug,
      playlistName: playlistDisplayName,
      languageCode: bucket.languageCode,
    });
  }
  return channels;
}

const MAJOR_LEAGUE_PATTERNS = [
  /champions\s*league/i,
  /\bucl\b/i,
  /europa\s*(league|conference)/i,
  /premier\s*league/i,
  /la\s*liga|spanish\s*laliga|primera\s*divisi/i,
  /serie\s*a\b|italian\s*serie\s*a/i,
  /bundesliga/i,
  /ligue\s*1\b|french\s*ligue/i,
  /botola|moroc/i,
  /\bafcon\b|\bcaf\b|africa\s*cup/i,
  /world\s*cup|fifa/i,
  /uefa\s*euro|european\s*championship|nations\s*league/i,
  /copa\s*am[eé]rica|libertadores/i,
  /saudi\s*pro/i,
];

function isMajorCompetition(league: string): boolean {
  return MAJOR_LEAGUE_PATTERNS.some((rx) => rx.test(league || ''));
}

function sortMatchesIntelligently(list: LiveMatchItem[]): LiveMatchItem[] {
  const tierOf = (m: LiveMatchItem): number => {
    if (m.state === 'in') return isMajorCompetition(m.league) ? 0 : 1;
    if (m.state === 'post') return 2;
    return 3;
  };
  return [...list].sort((a, b) => {
    const ta = tierOf(a);
    const tb = tierOf(b);
    if (ta !== tb) return ta - tb;
    const da = new Date(a.date).getTime() || 0;
    const db = new Date(b.date).getTime() || 0;
    // Recently finished (FT) sorted most recent first; Live & Upcoming sorted earliest first
    if (ta === 2) return db - da;
    if (da !== db) return da - db;
    return a.home.name.localeCompare(b.home.name);
  });
}

const CLIENT_LEAGUE_NAME_BY_CODE: Record<string, string> = {
  'eng.1': 'Premier League',
  'eng.fa': 'FA Cup',
  'eng.league_cup': 'Carabao Cup',
  'eng.charity': 'Community Shield',
  'esp.1': 'La Liga',
  'esp.copa_del_rey': 'Copa del Rey',
  'esp.super_cup': 'Supercopa de España',
  'ger.1': 'Bundesliga',
  'ger.dfb_pokal': 'DFB-Pokal',
  'ger.super_cup': 'DFL-Supercup',
  'ita.1': 'Serie A',
  'ita.coppa_italia': 'Coppa Italia',
  'ita.super_cup': 'Supercoppa Italiana',
  'fra.1': 'Ligue 1',
  'fra.coupe_de_france': 'Coupe de France',
  'fra.super_cup': 'Trophée des Champions',
  'uefa.champions': 'UEFA Champions League',
  'uefa.europa': 'UEFA Europa League',
  'uefa.europa.conf': 'UEFA Conference League',
  'uefa.super_cup': 'UEFA Super Cup',
  'uefa.euro': 'UEFA Euro',
  'uefa.nations': 'UEFA Nations League',
  'caf.champions': 'CAF Champions League',
  'caf.confed': 'CAF Confederation Cup',
  'caf.nations': 'Africa Cup of Nations',
  'caf.super_cup': 'CAF Super Cup',
  'afc.champions': 'AFC Champions League Elite',
  'afc.cup': 'AFC Champions League Two',
  'conmebol.libertadores': 'Copa Libertadores',
  'conmebol.sudamericana': 'Copa Sudamericana',
  'conmebol.america': 'Copa América',
  'concacaf.champions': 'CONCACAF Champions Cup',
  'concacaf.gold': 'CONCACAF Gold Cup',
  'fifa.world': 'FIFA World Cup',
  'fifa.cwc': 'FIFA Club World Cup',
  'fifa.friendly': 'International Friendly',
  'fifa.worldq.caf': 'World Cup Qualifiers CAF',
  'fifa.worldq.uefa': 'World Cup Qualifiers UEFA',
  'fifa.worldq.conmebol': 'World Cup Qualifiers CONMEBOL',
  'fifa.worldq.afc': 'World Cup Qualifiers AFC',
  'fifa.worldq.concacaf': 'World Cup Qualifiers CONCACAF',
  'mar.1': 'Botola Pro Inwi',
};

const CLIENT_ALLOWED_LEAGUE_CODES = new Set<string>([
  'eng.1', 'eng.fa', 'eng.league_cup', 'eng.charity',
  'esp.1', 'esp.copa_del_rey', 'esp.super_cup',
  'ger.1', 'ger.dfb_pokal', 'ger.super_cup',
  'ita.1', 'ita.coppa_italia', 'ita.super_cup',
  'fra.1', 'fra.coupe_de_france', 'fra.super_cup',
  'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.super_cup',
  'uefa.euro', 'uefa.nations', 'uefa.worldq',
  'caf.champions', 'caf.confed', 'caf.nations', 'caf.super_cup',
  'afc.champions', 'afc.cup', 'afc.asian',
  'conmebol.libertadores', 'conmebol.sudamericana', 'conmebol.recopa', 'conmebol.america',
  'concacaf.champions', 'concacaf.gold', 'concacaf.nations',
  'fifa.world', 'fifa.cwc', 'fifa.intercontinental', 'fifa.olympics',
  'fifa.worldq.caf', 'fifa.worldq.uefa', 'fifa.worldq.conmebol', 'fifa.worldq.afc', 'fifa.worldq.concacaf',
  'mar.1',
]);

const CLIENT_MOROCCO_TOKENS = [
  'morocco', 'maroc', 'botola', 'wydad', 'raja', 'far rabat', 'as far',
  'berkane', 'rsb', 'fus rabat', 'hassania', 'agadir', 'maghreb fez',
  'ittihad tanger', 'olympique safi', 'moghreb tetouan', 'difaa',
  'touarga', 'kacm', 'chabab mohammedia', 'coupe du trone', 'throne cup',
];

const CLIENT_FIFA_TOP50 = [
  'argentina', 'france', 'spain', 'england', 'brazil', 'portugal', 'netherlands',
  'belgium', 'italy', 'germany', 'uruguay', 'colombia', 'croatia', 'morocco',
  'japan', 'united states', 'usa', 'mexico', 'switzerland', 'senegal', 'iran',
  'denmark', 'south korea', 'korea republic', 'australia', 'austria', 'ukraine',
  'turkey', 'turkiye', 'ecuador', 'sweden', 'wales', 'poland', 'egypt', 'serbia',
  'hungary', 'canada', 'nigeria', 'algeria', 'ivory coast', "cote d'ivoire",
  'tunisia', 'cameroon', 'mali', 'south africa', 'peru', 'chile', 'venezuela',
  'paraguay', 'scotland', 'czech', 'norway', 'greece', 'romania', 'slovakia',
  'saudi arabia', 'qatar', 'iraq', 'uzbekistan', 'russia', 'panama', 'costa rica',
];

const CLIENT_AMERICAS_GIANTS = [
  'boca juniors', 'river plate', 'flamengo', 'palmeiras', 'sao paulo', 'são paulo',
  'corinthians', 'santos', 'botafogo', 'fluminense', 'atletico mineiro',
  'gremio', 'internacional', 'penarol', 'peñarol', 'nacional', 'inter miami',
  'club america', 'club américa',
];

function extractClientEspnLeagueCode(ev: Record<string, unknown>): string {
  const links = Array.isArray(ev.links) ? (ev.links as Array<{ href?: string }>) : [];
  for (const l of links) {
    const href = String(l?.href || '');
    const m = href.match(/\/soccer\/([^/]+)\//i);
    if (m && m[1]) {
      const code = m[1].toLowerCase();
      if (code && code !== 'match' && code !== 'scoreboard' && code !== 'all') return code;
    }
  }
  return '';
}

function isCuratedImportantMatch(
  league: string,
  home: string,
  away: string,
  code = ''
): boolean {
  const codeLow = code.toLowerCase();
  const leagueLow = (league || '').toLowerCase();
  const homeLow = (home || '').toLowerCase();
  const awayLow = (away || '').toLowerCase();

  if (
    CLIENT_MOROCCO_TOKENS.some(
      (t) => leagueLow.includes(t) || homeLow.includes(t) || awayLow.includes(t)
    )
  ) {
    return true;
  }

  if (codeLow && CLIENT_ALLOWED_LEAGUE_CODES.has(codeLow)) return true;

  const isTop50 = (n: string) =>
    CLIENT_FIFA_TOP50.some((t) => n === t || n.startsWith(`${t} `));

  if (codeLow.includes('friendly') || leagueLow.includes('international friendly')) {
    if (leagueLow.includes('club friendly')) return false;
    return isTop50(homeLow) || isTop50(awayLow);
  }

  if (leagueLow.includes('club friendly') || leagueLow === 'regular season') return false;

  const isLowerDiv =
    leagueLow.includes('2. bundesliga') ||
    leagueLow.includes('serie b') ||
    leagueLow.includes('ligue 2') ||
    leagueLow.includes('segunda') ||
    leagueLow.includes('national league') ||
    leagueLow.includes('league one') ||
    leagueLow.includes('league two') ||
    leagueLow.includes('championship');

  const allowedSubstrs = [
    'premier league', 'la liga', 'laliga', 'bundesliga', 'serie a', 'ligue 1',
    'fa cup', 'carabao cup', 'efl cup', 'community shield',
    'copa del rey', 'supercopa', 'dfb-pokal', 'dfb pokal', 'coppa italia', 'coupe de france',
    'champions league', 'europa league', 'conference league', 'uefa super cup',
    'caf ', 'africa cup', 'afcon', 'afc champions', 'afc cup', 'asian cup',
    'libertadores', 'sudamericana', 'concacaf champions', 'copa america', 'copa américa',
    'world cup', 'nations league', 'uefa euro', 'olympic', 'arab cup', 'arab club',
  ];
  if (!isLowerDiv && allowedSubstrs.some((s) => leagueLow.includes(s))) return true;

  if (
    (leagueLow.includes('final') || leagueLow.includes('copa') || leagueLow.includes('cup')) &&
    CLIENT_AMERICAS_GIANTS.some((g) => homeLow.includes(g) || awayLow.includes(g))
  ) {
    return true;
  }

  return false;
}

function parseEspnEventsToMatches(
  events: Array<Record<string, unknown>>,
  fallbackSlug = '',
  fallbackLeagueLabel = ''
): LiveMatchItem[] {
  const parsed = events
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
      const homeName = String(homeTeam.shortDisplayName || homeTeam.displayName || 'Home');
      const awayName = String(awayTeam.shortDisplayName || awayTeam.displayName || 'Away');
      const statusObj = (ev.status || {}) as Record<string, unknown>;
      const statusType = (statusObj.type || {}) as Record<string, unknown>;
      const seasonObj = (ev.season || {}) as Record<string, unknown>;
      const rawSlug = String(seasonObj.slug || '');
      const extractedCode = extractClientEspnLeagueCode(ev) || (fallbackSlug !== 'all' ? fallbackSlug : '');
      const formattedSlug =
        rawSlug && rawSlug.toLowerCase() !== 'regular-season'
          ? rawSlug
              .replace(/^\d{4}-\d{2}-/, '')
              .split('-')
              .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
              .join(' ')
          : '';
      const leagueName =
        CLIENT_LEAGUE_NAME_BY_CODE[extractedCode] ||
        (fallbackSlug !== 'all' && fallbackLeagueLabel ? fallbackLeagueLabel : '') ||
        formattedSlug ||
        'Football';
      const broadcastsArr = Array.isArray(comp?.broadcasts)
        ? (comp.broadcasts as Array<{ names?: string[] }>)
        : [];
      const geoBroadcastsArr = Array.isArray(comp?.geoBroadcasts)
        ? (comp.geoBroadcasts as Array<{ media?: { shortName?: string; name?: string } }>)
        : [];
      const broadcastNames = Array.from(
        new Set([
          ...broadcastsArr.flatMap((b) => (Array.isArray(b.names) ? b.names : [])),
          ...geoBroadcastsArr.flatMap((gb) =>
            [gb.media?.shortName, gb.media?.name].filter((x): x is string => Boolean(x && x.trim()))
          ),
        ])
      ).sort((a, b) => {
        const rank = (s: string) => {
          const low = s.toLowerCase();
          if (low.includes('bein') && /\d/.test(low)) return 0;
          if (low.includes('bein')) return 1;
          if (/arryadia|ad sports|abu dhabi|al\s*kass|ssc/.test(low)) return 2;
          if (/sky sport|tnt sport|canal|dazn|movistar/.test(low)) return 3;
          return 4;
        };
        return rank(a) - rank(b);
      });
      const stateRaw = String(statusType.state || 'pre');
      const state: 'in' | 'pre' | 'post' =
        stateRaw === 'in' || stateRaw === 'post' ? stateRaw : 'pre';

      return {
        id: String(ev.id || ''),
        date: String(ev.date || ''),
        league: leagueName,
        _code: extractedCode,
        state,
        statusDetail: String(statusType.shortDetail || ''),
        clock: String(statusObj.displayClock || ''),
        broadcast: broadcastNames[0] || '',
        broadcasts: broadcastNames,
        broadcastSources: broadcastNames.map((name) => ({ name, source: 'ESPN' })),
        home: {
          name: homeName,
          logo: String(homeTeam.logo || ''),
          score: String(home?.score ?? ''),
        },
        away: {
          name: awayName,
          logo: String(awayTeam.logo || ''),
          score: String(away?.score ?? ''),
        },
      };
    })
    .filter(
      (m) =>
        m.id &&
        m.home.name &&
        m.away.name &&
        isCuratedImportantMatch(m.league, m.home.name, m.away.name, m._code)
    )
    .map(({ _code: _ignored, ...rest }) => rest);

  return sortMatchesIntelligently(parsed);
}

const MATCHES_CACHE_KEY = 'ad_rusty_koora_matches_cache_v2';

function getLocalDateYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function readCachedMatchesForToday(): LiveMatchItem[] {
  try {
    const raw = localStorage.getItem(MATCHES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { dateKey?: string; matches?: LiveMatchItem[] };
    if (parsed?.dateKey === getLocalDateYmd() && Array.isArray(parsed.matches)) {
      return parsed.matches.filter((m) =>
        isCuratedImportantMatch(m.league, m.home.name, m.away.name)
      );
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

function writeCachedMatchesForToday(dateKey: string, items: LiveMatchItem[]): void {
  try {
    localStorage.setItem(MATCHES_CACHE_KEY, JSON.stringify({ dateKey, matches: items }));
  } catch {
    // Ignore quota errors
  }
}

function formatMatchKickoff(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '';
  }
}

function normalizeMatchToken(str: string): string {
  return (str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function formatLiveStatusLabel(clock?: string, statusDetail?: string): string {
  const raw = (clock || statusDetail || '').trim();
  if (!raw) return 'In play';
  const cleaned = raw
    .replace(/\bLIVE\b/gi, '')
    .replace(/[·•|\-–—]+\s*$/g, '')
    .replace(/^\s*[·•|\-–—]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'In play';
}

const BROADCAST_BRAND_NUM_RE =
  /\b(be\s*in(?:\s*sports?)?|ad\s*sports?|abu\s*dhabi(?:\s*sports?)?|al\s*kass|sky\s*sports?(?:\s*premier\s*league|\s*football|\s*main\s*event)?|tnt\s*sports?|canal\s*plus|canal|dazn|espn|eurosport|bahrain\s*sports?|movistar(?:\s*laliga)?|arryadia|ssc(?:\s*extra)?|rmc\s*sport|irib(?:\s*tv)?|tennis\s*channel)(?:\s+(?:hd|4k|uhd|max|xtra|extra|premium|english|en|fr|ar|arabic|mena))*\s*(\d{1,2})\b/gi;

// 365Scores exact MENA broadcaster resolver (direct public CORS API, zero auth)
interface S365GameLite {
  id: number;
  home: string;
  away: string;
}

const EMPTY_STRING_LIST: string[] = [];
const EMPTY_SERVER_LIST: StreamServer[] = [];

const s365DailyIndexCache = new Map<string, Promise<S365GameLite[]>>();
const s365GameTvCache = new Map<number, Promise<string[]>>();

function formatDmy365(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const TEAM_CANONICAL_ALIASES: Record<string, string> = {
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  'nottm forest': 'nottingham forest',
  'nott m forest': 'nottingham forest',
  'c palace': 'crystal palace',
  wolves: 'wolverhampton wanderers',
  spurs: 'tottenham hotspur',
  tottenham: 'tottenham hotspur',
  psg: 'paris saint germain',
  'paris sg': 'paris saint germain',
  inter: 'inter milan',
  internazionale: 'inter milan',
  'ath bilbao': 'athletic club',
  'athletic bilbao': 'athletic club',
  atletico: 'atletico madrid',
  'atl madrid': 'atletico madrid',
  'real betis': 'betis',
  'west ham': 'west ham united',
  newcastle: 'newcastle united',
  brighton: 'brighton hove albion',
  ipswich: 'ipswich town',
  coventry: 'coventry city',
  leicester: 'leicester city',
  leeds: 'leeds united',
  'bayern munich': 'bayern',
  'fc bayern': 'bayern',
  'borussia dortmund': 'dortmund',
  'bayer leverkusen': 'leverkusen',
  'rb leipzig': 'leipzig',
  'ac milan': 'milan',
};

function canonicalTeamTokens(raw: string): string {
  let n = normalizeMatchToken(raw)
    .replace(/\b(fc|cf|sc|ac|as|afc|cd|ud|rc|rcd|ssc|fk|sk|club|de|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (TEAM_CANONICAL_ALIASES[n]) {
    n = TEAM_CANONICAL_ALIASES[n];
  }
  return n;
}

function teamsMatchFlexible(aRaw: string, bRaw: string): boolean {
  const a = canonicalTeamTokens(aRaw);
  const b = canonicalTeamTokens(bRaw);
  if (a.length < 3 || b.length < 3) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const wa = a.split(' ').filter((w) => w.length >= 4);
  const wb = b.split(' ').filter((w) => w.length >= 4);
  if (wa.length === 0 || wb.length === 0) return false;
  return wa.some((w) => wb.includes(w));
}

function fetch365DailyGames(dateRangeKey: string, startDmy: string, endDmy: string): Promise<S365GameLite[]> {
  const existing = s365DailyIndexCache.get(dateRangeKey);
  if (existing) return existing;
  const p = fetch(
    `https://webws.365scores.com/web/games/allscores/?appTypeId=5&langId=1&sports=1&startDate=${encodeURIComponent(startDmy)}&endDate=${encodeURIComponent(endDmy)}&userCountryId=131`
  )
    .then(async (res) => {
      if (!res.ok) return [] as S365GameLite[];
      const data = (await res.json()) as {
        games?: Array<{
          id?: number;
          homeCompetitor?: { name?: string };
          awayCompetitor?: { name?: string };
        }>;
      };
      return (data.games || [])
        .filter((g) => typeof g.id === 'number' && g.homeCompetitor?.name && g.awayCompetitor?.name)
        .map((g) => ({
          id: g.id as number,
          home: String(g.homeCompetitor?.name || ''),
          away: String(g.awayCompetitor?.name || ''),
        }));
    })
    .catch(() => [] as S365GameLite[]);
  s365DailyIndexCache.set(dateRangeKey, p);
  return p;
}

function fetch365GameTvNetworks(gameId: number): Promise<string[]> {
  const existing = s365GameTvCache.get(gameId);
  if (existing) return existing;
  const fetchForCountry = async (countryId: number): Promise<string[]> => {
    try {
      const res = await fetch(
        `https://webws.365scores.com/web/game/?appTypeId=5&langId=1&gameId=${gameId}&userCountryId=${countryId}`
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        game?: { tvNetworks?: Array<{ name?: string }> };
      };
      return Array.from(
        new Set(
          (data.game?.tvNetworks || [])
            .map((tv) => String(tv?.name || '').trim())
            .filter((name) => name.length >= 2)
        )
      );
    } catch {
      return [];
    }
  };
  const p = (async () => {
    // 131 = Egypt (MENA beIN Sports HD exact channel numbers); fallback 148 = Morocco (Arryadia / local)
    const mena = await fetchForCountry(131);
    if (mena.length > 0) return mena;
    return fetchForCountry(148);
  })();
  s365GameTvCache.set(gameId, p);
  return p;
}

async function resolve365MatchChannels(
  homeName: string,
  awayName: string,
  matchDateIso?: string
): Promise<string[]> {
  const baseDate = matchDateIso ? new Date(matchDateIso) : new Date();
  const safeDate = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
  const startDate = new Date(safeDate.getTime() - 86_400_000);
  const endDate = new Date(safeDate.getTime() + 86_400_000);
  const startDmy = formatDmy365(startDate);
  const endDmy = formatDmy365(endDate);
  const rangeKey = `${startDmy}__${endDmy}`;

  const games = await fetch365DailyGames(rangeKey, startDmy, endDmy);
  const found =
    games.find((g) => teamsMatchFlexible(homeName, g.home) && teamsMatchFlexible(awayName, g.away)) ||
    games.find((g) => teamsMatchFlexible(homeName, g.away) && teamsMatchFlexible(awayName, g.home));
  if (!found) return [];
  return fetch365GameTvNetworks(found.id);
}

function formatMatchDateFull(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} · ${hh}:${min}`;
  } catch {
    return iso || '';
  }
}

function extractBroadcasterTokens(rawNames: string[]): Array<{ brand: string; num: string; norm: string }> {
  const out: Array<{ brand: string; num: string; norm: string }> = [];
  const seen = new Set<string>();
  for (const raw of rawNames) {
    const norm = normalizeMatchToken(raw);
    if (norm.length < 2) continue;
    let m: RegExpExecArray | null;
    BROADCAST_BRAND_NUM_RE.lastIndex = 0;
    while ((m = BROADCAST_BRAND_NUM_RE.exec(norm)) !== null) {
      const bRaw = m[1].replace(/\s+/g, ' ').trim();
      let brand = bRaw;
      if (bRaw.startsWith('be in') || bRaw.startsWith('bein')) brand = 'bein';
      else if (bRaw.startsWith('ad sport') || bRaw.startsWith('abu dhabi')) brand = 'adsports';
      else if (bRaw.startsWith('al kass') || bRaw.startsWith('alkass')) brand = 'alkass';
      else if (bRaw.startsWith('sky sport')) brand = 'skysports';
      else if (bRaw.startsWith('tnt sport')) brand = 'tntsports';
      else if (bRaw.startsWith('canal')) brand = 'canal';
      else if (bRaw.startsWith('movistar')) brand = 'movistar';
      else if (bRaw.startsWith('rmc')) brand = 'rmc';
      else if (bRaw.startsWith('ssc')) brand = 'ssc';
      else if (bRaw.startsWith('eurosport')) brand = 'eurosport';
      else if (bRaw.startsWith('bahrain')) brand = 'bahrainsports';
      else if (bRaw.startsWith('irib')) brand = 'irib';
      else if (bRaw.startsWith('tennis')) brand = 'tennischannel';
      const num = m[2];
      const key = `${brand}:${num}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ brand, num, norm });
      }
    }
  }
  return out;
}

function findSmartBroadcastChannels(
  match: LiveMatchItem,
  channels: KooraChannel[],
  verifiedChannels: string[] = []
): { primary: KooraChannel | null; secondary: KooraChannel[]; exactMatched: boolean } {
  const allBroadcasts = Array.from(
    new Set(
      [
        ...verifiedChannels,
        match.broadcast,
        ...(Array.isArray(match.broadcasts) ? match.broadcasts : []),
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    )
  );
  const broadcastNorms = allBroadcasts.map(normalizeMatchToken).filter((s) => s.length >= 2);
  const broadcastPairs = extractBroadcasterTokens(allBroadcasts);
  const leagueNorm = normalizeMatchToken(match.league);
  const homeNorm = normalizeMatchToken(match.home.name);
  const awayNorm = normalizeMatchToken(match.away.name);
  const combinedText = `${leagueNorm} ${homeNorm} ${awayNorm} ${broadcastNorms.join(' ')}`;

  const picked: KooraChannel[] = [];
  const seenIds = new Set<string>();
  const addChannel = (ch: KooraChannel | undefined | null) => {
    if (!ch || seenIds.has(ch.id) || ch.servers.length === 0) return;
    seenIds.add(ch.id);
    picked.push(ch);
  };

  let exactMatched = false;

  // 1. Direct custom/imported channel matching the exact fixture teams (highest priority)
  if (homeNorm.length >= 3 && awayNorm.length >= 3) {
    for (const ch of channels) {
      if (ch.servers.length === 0) continue;
      const chNorm = normalizeMatchToken(ch.name);
      if (chNorm.includes(homeNorm) && chNorm.includes(awayNorm)) {
        addChannel(ch);
        exactMatched = true;
      }
    }
  }

  // 2. Scored exact broadcaster matching (brand + exact channel number beats brand-only)
  if (broadcastNorms.length > 0) {
    const scoredBroadcast = channels
      .filter((ch) => ch.servers.length > 0)
      .map((ch) => {
        const chNorm = normalizeMatchToken(ch.name);
        const chPairs = extractBroadcasterTokens([ch.name, ...(ch.matchTokens || [])]);
        const tokens = (ch.matchTokens || []).map(normalizeMatchToken).filter((t) => t.length >= 3);
        let score = 0;

        // Exact brand + channel number match (e.g. "beIN SPORTS 3" === "beIN 3 HD")
        for (const bp of broadcastPairs) {
          if (chPairs.some((cp) => cp.brand === bp.brand && cp.num === bp.num)) {
            score = Math.max(score, ch.isCustom ? 165 : 155);
          } else if (chPairs.some((cp) => cp.brand === bp.brand && cp.num !== bp.num)) {
            // Explicitly penalize matching a different channel number of the same network
            score = Math.min(score, -10);
          }
        }

        if (score === 0) {
          for (const bNorm of broadcastNorms) {
            if (bNorm.length < 3) continue;
            if (chNorm === bNorm) {
              score = Math.max(score, ch.isCustom ? 140 : 130);
            } else if (chNorm.includes(bNorm) || bNorm.includes(chNorm)) {
              // Avoid matching "beIN 1" against "beIN 10" or "beIN 2"
              const numB = bNorm.match(/\b(\d{1,2})\b/)?.[1];
              const numC = chNorm.match(/\b(\d{1,2})\b/)?.[1];
              if (numB && numC && numB !== numC) continue;
              score = Math.max(score, ch.isCustom ? 98 : 92);
            } else if (tokens.some((tok) => bNorm === tok || bNorm.includes(tok))) {
              score = Math.max(score, 85);
            }
          }
        }
        return { ch, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const item of scoredBroadcast) {
      addChannel(item.ch);
      if (item.score >= 92) exactMatched = true;
    }
  }

  const ad1 = channels.find((c) => c.id === 'ad-sports-1' || /ad sports 1|abu dhabi sports 1/i.test(c.name));
  const ak1 = channels.find((c) => c.id === 'alkass-1' || /alkass 1|al kass 1/i.test(c.name));
  const arryadia = channels.find((c) => c.id === 'arryadia' || /arryadia/i.test(c.name));

  // 3. Single-channel regional rights fallback ONLY for exclusive single-broadcaster leagues
  // (NEVER dump multiple numbered beIN channels like beIN 1 + 2 + 3 onto a single match!)
  const isMoroccanFixture =
    /\b(botola|morocco|moroccan|raja|wydad|berkane|far rabat|fus rabat|hassania|ittihad tanger|mas fez|olympic safi|kawkab|difaa)\b/i.test(
      combinedText
    );
  const isItalianFixture =
    /\b(serie a|coppa italia|supercoppa|italian|juventus|inter milan|internazionale|ac milan|milan|napoli|roma|lazio|atalanta|fiorentina|bologna|torino)\b/i.test(
      combinedText
    );
  const isAfcOrArabFixture =
    /\b(afc|asian|qatar|saudi|uae|gulf|arab cup|al hilal|al nassr|al ittihad|al ahli|al sadd|al duhail|al ain)\b/i.test(
      combinedText
    );

  if (picked.length === 0) {
    if (isMoroccanFixture) {
      addChannel(arryadia);
    } else if (isItalianFixture) {
      addChannel(ad1);
    } else if (isAfcOrArabFixture) {
      addChannel(ak1);
    }
  }

  // Strictly prioritize verified broadcaster channels (beIN Sports / exact channel numbers first)
  // NEVER blindly dump unrelated server/M3U channels when no verified broadcast match exists!
  if (picked.length > 1) {
    const scorePriority = (ch: KooraChannel) => {
      const pairs = extractBroadcasterTokens([ch.name, ...(ch.matchTokens || [])]);
      const exactPairHit = broadcastPairs.some((bp) =>
        pairs.some((cp) => cp.brand === bp.brand && cp.num === bp.num)
      );
      const isBein = pairs.some((cp) => cp.brand === 'bein') || ch.category === 'bein';
      return (exactPairHit ? 200 : 0) + (isBein ? 50 : 0) + (ch.isCustom ? 10 : 0);
    };
    picked.sort((a, b) => scorePriority(b) - scorePriority(a));
  }

  return {
    primary: picked[0] ?? null,
    secondary: picked.slice(1),
    exactMatched,
  };
}

function buildMatchServers(
  match: LiveMatchItem,
  channels: KooraChannel[],
  customMatchServers: StreamServer[],
  verifiedChannels: string[] = []
): { servers: StreamServer[]; matchedChannel: KooraChannel | null } {
  const { primary, secondary, exactMatched } = findSmartBroadcastChannels(
    match,
    channels,
    verifiedChannels
  );
  const pool: StreamServer[] = [...customMatchServers];
  const seen = new Set(pool.map((s) => s.url));

  const appendChannelServers = (ch: KooraChannel, maxPerChannel: number) => {
    const lang =
      ch.languageCode || detectChannelLanguageCode(ch.name, ch.subtitle, ch.playlistName);
    let added = 0;
    for (const srv of ch.servers) {
      if (added >= maxPerChannel) break;
      if (seen.has(srv.url)) continue;
      seen.add(srv.url);
      pool.push({
        ...srv,
        id: `m-${match.id}-${ch.id}-${srv.id}`,
        sourceSiteLabel: ch.name,
        languageCode: srv.languageCode || lang,
      });
      added += 1;
    }
  };

  if (primary) {
    // When strictly locked to an exact matched channel, keep all working servers from THAT channel
    appendChannelServers(primary, exactMatched ? 6 : 4);
  }
  const primaryPairs = primary ? extractBroadcasterTokens([primary.name, ...(primary.matchTokens || [])]) : [];
  for (const extraCh of secondary) {
    if (pool.length >= 10) break;
    if (exactMatched && primaryPairs.length > 0) {
      // Strictly exclude any different channel number of the same broadcaster network
      const extraPairs = extractBroadcasterTokens([extraCh.name, ...(extraCh.matchTokens || [])]);
      const sameBrand = extraPairs.some((ep) =>
        primaryPairs.some((pp) => pp.brand === ep.brand)
      );
      if (sameBrand) {
        const sameFeed = extraPairs.some((ep) =>
          primaryPairs.some((pp) => pp.brand === ep.brand && pp.num === ep.num)
        );
        if (!sameFeed) continue;
      }
    }
    appendChannelServers(extraCh, extraCh.isCustom ? 2 : 2);
  }

  const servers = pool.slice(0, 10).map((srv, idx) => ({
    ...srv,
    label: `Server ${idx + 1}`,
  }));

  return { servers, matchedChannel: primary };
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
      .map((c) => {
        const lang = c.languageCode || detectChannelLanguageCode(c.name, c.subtitle, c.playlistName);
        const normalizedName = normalizeImportedChannelName(c.name);
        // Older app versions stripped the leading "AR |" marker during import.
        // Restore the AR label for saved imported beIN channels as well as fresh imports.
        const migratedArabicBeinName =
          !isArabicBeinChannel(normalizedName) && /\bbein\b/i.test(normalizedName)
            ? `AR · ${normalizedName}`
            : normalizedName;
        const arabicBein = isArabicBeinChannel(migratedArabicBeinName);
        return {
          ...c,
          name: migratedArabicBeinName || c.name,
          category: arabicBein ? 'bein' : c.category,
          accent: arabicBein ? '#32105F' : c.accent,
          shortCode: c.shortCode || c.name.slice(0, 3).toUpperCase(),
          logoUrl: c.logoUrl || '',
          languageCode: lang,
          servers: c.servers
            .filter((s) => s && (s.kind === 'hls' || s.kind === 'iframe'))
            .map((s) => ({
              ...s,
              sourceSiteLabel: s.sourceSiteLabel || 'custom',
              sourceSiteUrl: s.sourceSiteUrl || s.url,
              languageCode: s.languageCode || lang,
            })),
        };
      })
      .filter((c) => c.servers.length > 0);
  } catch {
    return [];
  }
}

function readLastChannelId(customs: KooraChannel[]): string {
  try {
    const saved = localStorage.getItem(LAST_CHANNEL_KEY);
    if (
      saved &&
      (BASE_CHANNELS.some((c) => c.id === saved) ||
        BUILTIN_BEIN_CHANNELS.some((c) => c.id === saved) ||
        BUILTIN_POPULAR_SPORTS_CHANNELS.some((c) => c.id === saved) ||
        customs.some((c) => c.id === saved))
    ) {
      return saved;
    }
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

function readStringArrayStorage(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/* Solid filled media icons (optically centered inside circle: balanced left/right whitespace) */
const FilledPlayIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M7.2 5.45c0-1.1 1.2-1.78 2.15-1.2l9.1 5.55a1.4 1.4 0 0 1 0 2.4l-9.1 5.55c-.95.58-2.15-.1-2.15-1.2V5.45Z" />
  </svg>
);

/* Minimalist ~72% open circular reset icon with compact arrowhead (white -> orange gradient on hover) */
const MinimalResetIcon: React.FC<{ className?: string; gradientHover?: boolean }> = ({
  className = 'w-5 h-5',
  gradientHover = false,
}) => {
  const gradId = React.useId();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {gradientHover && (
        <defs>
          <linearGradient id={gradId} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF9A4D" />
            <stop offset="100%" style={{ stopColor: 'var(--accent-core)' }} />
          </linearGradient>
        </defs>
      )}
      <path
        d="M19.2 12.6A7.3 7.3 0 1 1 16.4 6.2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        className={gradientHover ? 'transition-opacity duration-200 group-hover:opacity-0' : ''}
      />
      <path
        d="M14.3 6.55h2.55V4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={gradientHover ? 'transition-opacity duration-200 group-hover:opacity-0' : ''}
      />
      {gradientHover && (
        <>
          <path
            d="M19.2 12.6A7.3 7.3 0 1 1 16.4 6.2"
            stroke={`url(#${gradId})`}
            strokeWidth="1.85"
            strokeLinecap="round"
            className="opacity-0 transition-opacity duration-200 group-hover:opacity-100"
          />
          <path
            d="M14.3 6.55h2.55V4"
            stroke={`url(#${gradId})`}
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="opacity-0 transition-opacity duration-200 group-hover:opacity-100"
          />
        </>
      )}
    </svg>
  );
};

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

/* Minimalist open-arc -5s / +5s circular seek icons matching MinimalResetIcon aesthetic */
const SeekBack5Icon: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M11.4 8.9A11.4 11.4 0 1 1 6.7 19.3"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M11.6 5.3v3.9h3.9"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="17.8"
      y="21.5"
      textAnchor="middle"
      fill="currentColor"
      fontSize="10.2"
      fontWeight="700"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.4"
    >
      -5
    </text>
  </svg>
);

const SeekForward5Icon: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M24.6 8.9A11.4 11.4 0 1 0 29.3 19.3"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M24.4 5.3v3.9h-3.9"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="18.2"
      y="21.5"
      textAnchor="middle"
      fill="currentColor"
      fontSize="10.2"
      fontWeight="700"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.4"
    >
      +5
    </text>
  </svg>
);

/* Matching slashed broadcast signal-off twin for Lucide Radio icon (never red) */
const RadioOffIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" opacity="0.72" />
    <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" opacity="0.72" />
    <circle cx="12" cy="12" r="2" opacity="0.72" />
    <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" opacity="0.72" />
    <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" opacity="0.72" />
    <line x1="3.5" y1="20.5" x2="20.5" y2="3.5" strokeWidth="2.2" />
  </svg>
);

/* Crisp pure-SVG playlist tab mini-logo (white top with purple beIN + purple bottom with white SPORTS; clean margins, never touches sides) */
const BeinTabMiniLogo: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[18px] h-[18px] rounded-[4px] overflow-hidden shrink-0 select-none shadow-[0_1px_2px_rgba(0,0,0,0.25)]"
    aria-hidden="true"
  >
    <rect x="0" y="0" width="24" height="12.5" fill="#FFFFFF" />
    <rect x="0" y="12.5" width="24" height="11.5" fill="#5B21B6" />
    <text
      x="12"
      y="9.1"
      textAnchor="middle"
      fill="#5B21B6"
      fontFamily="system-ui, -apple-system, sans-serif"
      fontSize="7.0"
      letterSpacing="-0.25"
    >
      <tspan fontWeight="500">be</tspan>
      <tspan fontWeight="900">IN</tspan>
    </text>
    <text
      x="12"
      y="19.8"
      textAnchor="middle"
      fill="#FFFFFF"
      fontFamily="system-ui, -apple-system, sans-serif"
      fontSize="4.35"
      fontWeight="900"
      letterSpacing="-0.1"
    >
      SPORTS
    </text>
  </svg>
);

const TurkishTabMiniLogo: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[18px] h-[18px] rounded-[4px] shrink-0 select-none shadow-[0_1px_2px_rgba(0,0,0,0.25)]"
    aria-hidden="true"
  >
    <rect width="24" height="24" fill="#E30A17" />
    <circle cx="10.2" cy="12" r="5.1" fill="#FFFFFF" />
    <circle cx="11.65" cy="12" r="4.1" fill="#E30A17" />
    <polygon
      points="16.8,9.1 17.55,11.15 19.75,11.15 17.98,12.42 18.68,14.5 16.8,13.2 14.92,14.5 15.62,12.42 13.85,11.15 16.05,11.15"
      fill="#FFFFFF"
      transform="rotate(-18 16.8 12)"
    />
  </svg>
);

const MoroccoTabMiniFlag: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[18px] h-[18px] rounded-[4px] shrink-0 select-none shadow-[0_1px_2px_rgba(0,0,0,0.25)]"
    aria-hidden="true"
  >
    <rect width="24" height="24" fill="#C1272D" />
    <polygon
      points="12,7.1 13.25,10.95 17.3,10.95 14.0,13.3 15.25,17.15 12,14.8 8.75,17.15 10.0,13.3 6.7,10.95 10.75,10.95"
      fill="none"
      stroke="#22C55E"
      strokeWidth="1.4"
      strokeLinejoin="miter"
    />
  </svg>
);

const SportsFtaTabMiniIcon: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[18px] h-[18px] rounded-[4px] shrink-0 select-none shadow-[0_1px_2px_rgba(0,0,0,0.32)]"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="sfta-bg" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0F172A" />
        <stop offset="100%" stopColor="#1E293B" />
      </linearGradient>
      <radialGradient id="sfta-ball" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="68%" stopColor="#F1F5F9" />
        <stop offset="100%" stopColor="#94A3B8" />
      </radialGradient>
    </defs>
    <rect width="24" height="24" fill="url(#sfta-bg)" />
    <circle cx="12" cy="12" r="8.8" fill="url(#sfta-ball)" />
    {/* Classic bold pentagon core + crisp soccer panel seams */}
    <polygon points="12,7.3 16.0,10.2 14.5,14.9 9.5,14.9 8.0,10.2" fill="#0F172A" />
    <g stroke="#0F172A" strokeWidth="1.1" strokeLinecap="round" fill="none" opacity="0.88">
      <line x1="12" y1="7.3" x2="12" y2="3.4" />
      <line x1="16.0" y1="10.2" x2="20.4" y2="8.8" />
      <line x1="14.5" y1="14.9" x2="17.2" y2="19.1" />
      <line x1="9.5" y1="14.9" x2="6.8" y2="19.1" />
      <line x1="8.0" y1="10.2" x2="3.6" y2="8.8" />
    </g>
    {/* Subtle curved side edge patches */}
    <path d="M9.6,3.6 L12,4.4 L14.4,3.6" fill="#0F172A" />
    <path d="M19.8,7.0 L19.6,9.5 L20.8,11.3" fill="#0F172A" />
    <path d="M4.2,7.0 L4.4,9.5 L3.2,11.3" fill="#0F172A" />
    <path d="M14.9,20.3 L16.6,18.4 L18.6,18.0" fill="#0F172A" />
    <path d="M9.1,20.3 L7.4,18.4 L5.4,18.0" fill="#0F172A" />
  </svg>
);

function parseBeinMeta(name: string): { primary: string; quality: string; isNumber: boolean } {
  const clean = name.toUpperCase().replace(/\s+/g, ' ').trim();
  const numMatch = clean.match(/(?:SPORTS?|MAX|XTRA|NBA|MOVIES|SERIES)?\s*(\d{1,2})\b/);
  const quality = clean.includes('4K')
    ? '4K'
    : clean.includes('HEVC')
      ? 'HEVC'
      : clean.includes('UHD')
        ? 'UHD'
        : clean.includes('FHD')
          ? 'FHD'
          : clean.includes('HD')
            ? 'HD'
            : clean.includes('MAX')
              ? 'MAX'
              : '';

  if (numMatch) {
    return { primary: numMatch[1], quality, isNumber: true };
  }

  const afterSports = clean
    .replace(/^BEIN\s*(?:SPORTS?)?\s*/i, '')
    .replace(/\b(4K|HEVC|UHD|FHD|HD|LIVE)\b/g, '')
    .trim();
  const firstWord = afterSports.split(/\s+/).filter(Boolean)[0] || '';
  if (firstWord) {
    return { primary: firstWord.slice(0, 6), quality, isNumber: false };
  }
  return { primary: 'SPORTS', quality, isNumber: false };
}

/* Reversed split two-tone beIN badge: crisp white top with purple "beIN" + deep purple bottom with white channel ID & matched-size low-opacity quality tag */
const BeinVectorEmblem: React.FC<{
  name: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'arabic';
}> = ({
  name,
  size = 'md',
  variant = 'default',
}) => {
  const { primary, quality, isNumber } = parseBeinMeta(name);
  const topInk = variant === 'arabic' ? '#3B176D' : '#5B21B6';
  const bottomFill = variant === 'arabic' ? '#32105F' : '#5B21B6';
  const bottomAccent = variant === 'arabic' ? '#6D28D9' : '#7C3AED';
  const boxClass =
    size === 'lg'
      ? 'w-20 h-20 rounded-[16px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-[8px]'
        : 'w-10 h-10 rounded-[9px]';

  const beinTextClass =
    size === 'lg' ? 'text-[22px]' : size === 'sm' ? 'text-[10.5px]' : 'text-[11.5px]';

  const hasPairedQuality = isNumber && Boolean(quality);
  const bottomWordClass = hasPairedQuality
    ? size === 'lg'
      ? 'text-[16px]'
      : size === 'sm'
        ? 'text-[8.5px]'
        : 'text-[9.5px]'
    : isNumber
      ? size === 'lg'
        ? 'text-[21px]'
        : size === 'sm'
          ? 'text-[11px]'
          : 'text-[12px]'
      : primary.length >= 6
        ? size === 'lg'
          ? 'text-[12.5px]'
          : size === 'sm'
            ? 'text-[6.5px]'
            : 'text-[7.2px]'
        : size === 'lg'
          ? 'text-[15px]'
          : size === 'sm'
            ? 'text-[7.8px]'
            : 'text-[8.5px]';

  return (
    <div
      className={`${boxClass} relative flex flex-col shrink-0 overflow-hidden select-none shadow-[0_1px_3px_rgba(0,0,0,0.22)]`}
    >
      {/* Top half: Clean White with deep beIN purple "beIN" ("be" lighter, "IN" bolder) */}
      <div className="h-[50%] w-full bg-white flex items-center justify-center px-0.5 leading-none">
        <span className={`${beinTextClass} font-display tracking-[-0.04em] leading-none`} style={{ color: topInk }}>
          <span className="font-normal">be</span>
          <span className="font-black">IN</span>
        </span>
      </div>
      {/* Bottom half: Official beIN Purple with white channel ID + matched-size lower-opacity quality tag */}
      <div className="h-[50%] w-full flex items-center justify-center gap-[2px] px-0.5 leading-none" style={{ background: `linear-gradient(145deg, ${bottomAccent} 0%, ${bottomFill} 72%)` }}>
        <span
          className={`${bottomWordClass} font-display font-black text-white tracking-[-0.03em] tabular-nums leading-none`}
        >
          {primary}
        </span>
        {hasPairedQuality && (
          <span
            className={`${bottomWordClass} font-display font-bold text-white/55 tracking-[-0.03em] leading-none`}
          >
            {quality}
          </span>
        )}
      </div>
    </div>
  );
};

/* Flat borderless circle-free illustrated broadcast emblem for channels without a logo */
const FlatChannelEmblem: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => (
  <svg viewBox="0 0 40 40" fill="none" className={`${className} shrink-0`} aria-hidden="true">
    <rect x="4" y="10" width="32" height="21" rx="5.5" fill="currentColor" fillOpacity="0.14" />
    <rect x="7.5" y="13.5" width="25" height="14" rx="3" fill="currentColor" fillOpacity="0.16" />
    <path d="M16.8 17.4L24.5 20.5L16.8 23.6V17.4Z" fill="currentColor" fillOpacity="0.55" />
    <path
      d="M14.5 5.5L20 10L25.5 5.5"
      stroke="currentColor"
      strokeOpacity="0.45"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <rect x="14" y="33" width="12" height="2.4" rx="1.2" fill="currentColor" fillOpacity="0.32" />
  </svg>
);

/* Flat borderless circle-free illustrated football crest for teams without a logo */
const FlatTeamEmblem: React.FC<{ className?: string; label?: string }> = ({
  className = 'w-10 h-10',
  label,
}) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    className={`${className} shrink-0 text-[var(--text-muted)]`}
    aria-label={label}
    role={label ? 'img' : undefined}
  >
    <path
      d="M20 3.5L33 8.6V19c0 8.1-5.4 14.3-13 17.5C12.4 33.3 7 27.1 7 19V8.6L20 3.5Z"
      fill="currentColor"
      fillOpacity="0.15"
    />
    <path
      d="M20 6.8L30 10.8V19c0 6.3-4.1 11.4-10 14.1V6.8Z"
      fill="currentColor"
      fillOpacity="0.14"
    />
    <path
      d="M10.5 14.2L29.5 22.8"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <circle cx="20" cy="18.6" r="4.2" fill="currentColor" fillOpacity="0.34" />
  </svg>
);

const ChannelLogoBadge: React.FC<{
  channelId?: string;
  name: string;
  shortCode: string;
  logoUrl?: string;
  accent: string;
  size?: 'sm' | 'md';
}> = ({ channelId, name, logoUrl, size = 'md' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const boxClass = size === 'sm' ? 'w-9 h-9 rounded-[8px]' : 'w-10 h-10 rounded-[9px]';

  if (/\bbein\b/i.test(name)) {
    return <BeinVectorEmblem name={name} size={size} variant={isArabicBeinChannel(name) ? 'arabic' : 'default'} />;
  }

  const moroccoKey = resolveMoroccoChannelKey(channelId, name);
  if (moroccoKey) {
    return <MoroccoChannelEmblem channelKey={moroccoKey} size={size} />;
  }

  if (channelId && hasSportsChannelEmblem(channelId)) {
    return <SportsChannelEmblem channelId={channelId} size={size} />;
  }
  if (channelId?.startsWith('tr-')) return <TurkishChannelEmblem channelId={channelId} name={name} size={size} />;

  if (logoUrl && !failed) {
    return (
      <div
        className={`${boxClass} bg-white/[0.96] flex items-center justify-center p-1.5 shrink-0 overflow-hidden`}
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
    <FlatChannelEmblem
      className={`${size === 'sm' ? 'w-9 h-9' : 'w-10 h-10'} text-[var(--text-muted)]`}
    />
  );
};

const TeamCrest: React.FC<{ name: string; logo: string; size?: 'sm' | 'md' | 'lg' }> = ({
  name,
  logo,
  size = 'lg',
}) => {
  const [err, setErr] = useState(false);

  useEffect(() => {
    setErr(false);
  }, [logo]);

  const cls = size === 'lg' ? 'w-10 h-10' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';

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
  return <FlatTeamEmblem className={cls} label={name} />;
};

type ServerProbeStatus = 'checking' | 'online' | 'offline';

/* Compact broadcast-signal server tile (32x32 rounded square, muted dark green online, neutral gray offline — never red) */
const ServerStatusTile: React.FC<{
  index: number;
  status?: ServerProbeStatus;
}> = ({ index, status }) => {
  if (status === 'checking') {
    return (
      <span
        aria-label="Checking server"
        className="w-[32px] h-[32px] rounded-[9px] bg-[var(--bg-icon-well)] flex items-center justify-center shrink-0 select-none"
      >
        <ArcSpinner size={13} className="text-[var(--text-muted)] opacity-65" />
      </span>
    );
  }

  if (status === 'offline') {
    return (
      <span
        aria-label="Server unavailable"
        className="w-[32px] h-[32px] rounded-[9px] bg-[var(--bg-icon-well)] text-[var(--text-muted)]/55 flex flex-col items-center justify-center gap-[1px] shrink-0 select-none"
      >
        <span className="text-[8.5px] font-bold tabular-nums leading-none opacity-75">
          {index + 1}
        </span>
        <RadioOffIcon className="w-3.5 h-3.5" />
      </span>
    );
  }

  if (status === 'online') {
    return (
      <span
        aria-label="Server verified working"
        className="w-[32px] h-[32px] rounded-[9px] bg-emerald-500/[0.11] text-emerald-600/85 dark:text-emerald-400/75 flex flex-col items-center justify-center gap-[1px] shrink-0 select-none"
      >
        <span className="text-[8.5px] font-bold tabular-nums leading-none opacity-85">
          {index + 1}
        </span>
        <Radio className="w-3.5 h-3.5" strokeWidth={2.2} />
      </span>
    );
  }

  return (
    <span className="w-[32px] h-[32px] rounded-[9px] bg-[var(--bg-icon-well)] text-[var(--text-muted)]/60 flex flex-col items-center justify-center gap-[1px] shrink-0 select-none">
      <span className="text-[8.5px] font-bold tabular-nums leading-none opacity-80">
        {index + 1}
      </span>
      <Radio className="w-3.5 h-3.5 opacity-60" strokeWidth={2} />
    </span>
  );
};

/* Quiet broadcast-signal indicator for the Server trigger pill (muted green Radio vs neutral gray slashed RadioOff) */
const ServerTriggerDot: React.FC<{ status?: ServerProbeStatus }> = ({ status }) => {
  if (status === 'checking') {
    return <ArcSpinner size={12} className="text-[var(--text-muted)] opacity-60 shrink-0" />;
  }
  if (status === 'online') {
    return (
      <Radio
        aria-label="Stream verified"
        className="w-3.5 h-3.5 text-emerald-600/85 dark:text-emerald-400/75 shrink-0"
        strokeWidth={2.2}
      />
    );
  }
  if (status === 'offline') {
    return (
      <RadioOffIcon
        className="w-3.5 h-3.5 text-[var(--text-muted)]/55 shrink-0"
      />
    );
  }
  return (
    <Radio
      aria-hidden="true"
      className="w-3.5 h-3.5 text-[var(--text-muted)]/45 shrink-0"
      strokeWidth={2}
    />
  );
};

/* Stacked interlocking athletic VS monogram with true transparent SVG mask cutout gap */
const StackedVsMark: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => {
  const uid = React.useId().replace(/:/g, '');
  const maskId = `vs-cutout-${uid}`;
  const gradId = `vs-orange-${uid}`;
  const sPath =
    'M95 54C91 49 84 46 75 46C61 46 51 54 49 65C47 75 53 81 64 84L74 87C80 88.5 82 91 81 95C80 99 75 102 68 102C60 102 54 99 49 93L39 103C46 111 56 115 69 115C85 115 96 107 98 94C100 84 94 77 82 74L72 71.5C66 70 64 67.5 65 64C66 60 70 57.5 76 57.5C82 57.5 87 60 91 64L100 55L95 54Z';

  return (
    <svg viewBox="0 0 112 122" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="12" y1="12" x2="54" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9A4D" />
          <stop offset="100%" style={{ stopColor: 'var(--accent-core)' }} />
        </linearGradient>
        <mask id={maskId}>
          <rect x="0" y="0" width="112" height="122" fill="white" />
          <path
            d={sPath}
            fill="black"
            stroke="black"
            strokeWidth="10"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </mask>
      </defs>
      {/* Bold italic V in premium orange with transparent knockout where S tucks in */}
      <path
        d="M8 14H28L36 69L60 14H80L43 96H22L8 14Z"
        fill={`url(#${gradId})`}
        mask={`url(#${maskId})`}
      />
      {/* Crisp white S nestled tightly against V */}
      <path d={sPath} fill="#FFFFFF" />
    </svg>
  );
};

const ModernMenuIcon: React.FC<{ className?: string }> = ({ className = 'w-[17px] h-[17px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M3.5 5.5H16.5M6 10H16.5M9 14.5H16.5"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

interface SortableChannelRowProps {
  channel: KooraChannel;
  isSelected: boolean;
  showSelectedBadge: boolean;
  isDesktopBrowseCentered: boolean;
  deleteMode: boolean;
  reorderMode: boolean;
  touchDraggingThis?: boolean;
  touchDragOffsetY?: number;
  onSelect: (ch: KooraChannel) => void;
  onStageDelete: (ch: KooraChannel, e: React.MouseEvent) => void;
  onTouchLongPressStart?: (ch: KooraChannel, startY: number, el: HTMLDivElement) => void;
  onTouchLongPressMove?: (clientY: number) => void;
  onTouchLongPressEnd?: () => void;
}

const ChannelRowInner: React.FC<{
  channel: KooraChannel;
  showSelectedBadge: boolean;
  deleteMode: boolean;
  reorderMode: boolean;
  dragHandleAttributes?: React.HTMLAttributes<HTMLSpanElement>;
  dragHandleListeners?: Record<string, unknown>;
  onStageDelete?: (ch: KooraChannel, e: React.MouseEvent) => void;
}> = ({
  channel,
  showSelectedBadge,
  deleteMode,
  reorderMode,
  dragHandleAttributes,
  dragHandleListeners,
  onStageDelete,
}) => {
  const primarySource = channel.servers[0]?.sourceSiteLabel || 'iptv-org.github.io';
  const serverCountLabel = `${channel.servers.length} ${channel.servers.length === 1 ? 'server' : 'servers'}`;

  return (
    <>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <ChannelLogoBadge
          channelId={channel.id}
          name={channel.name}
          shortCode={channel.shortCode}
          logoUrl={channel.logoUrl}
          accent={channel.accent}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium truncate text-[var(--text-primary)]">
            {channel.name}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
            {serverCountLabel} · {primarySource}
          </p>
        </div>
      </div>

      {(reorderMode || showSelectedBadge || deleteMode) && (
        <div className="flex items-center gap-2 shrink-0">
          {reorderMode && (
            <span
              data-drag-handle="true"
              aria-label={`Drag to reorder ${channel.name}`}
              title={`Drag to reorder ${channel.name}`}
              {...(dragHandleAttributes ?? {})}
              {...((dragHandleListeners ?? {}) as React.HTMLAttributes<HTMLSpanElement>)}
              onClick={(e) => e.stopPropagation()}
              className="text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] flex items-center justify-center p-2 -m-1.5 rounded-lg touch-none cursor-grab active:cursor-grabbing select-none"
            >
              <GripVertical className="w-4 h-4" />
            </span>
          )}
          {showSelectedBadge && (
            <span
              aria-hidden="true"
              className="w-4 h-4 rounded-full bg-[var(--accent-core)] text-white inline-flex items-center justify-center shrink-0 animate-check-pop"
            >
              <Check className="w-2.5 h-2.5" strokeWidth={3.2} />
            </span>
          )}
          {deleteMode && onStageDelete && (
            <button
              type="button"
              onClick={(e) => onStageDelete(channel, e)}
              aria-label={`Delete ${channel.name}`}
              title={`Delete ${channel.name}`}
              className="w-7 h-7 flex items-center justify-center text-[var(--text-primary)]/35 hover:text-red-400 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </>
  );
};

const SortableChannelRow: React.FC<SortableChannelRowProps> = ({
  channel,
  showSelectedBadge,
  isDesktopBrowseCentered,
  deleteMode,
  reorderMode,
  touchDraggingThis = false,
  touchDragOffsetY = 0,
  onSelect,
  onStageDelete,
  onTouchLongPressStart,
  onTouchLongPressMove,
  onTouchLongPressEnd,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: channel.id, disabled: !reorderMode });

  const rowElRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPress, []);

  useEffect(() => {
    const node = rowElRef.current;
    if (!node) return;
    const handleNativeTouchMove = (e: TouchEvent) => {
      if (!longPressTriggeredRef.current) return;
      const t = e.touches[0];
      if (!t) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      onTouchLongPressMove?.(t.clientY);
    };
    node.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    return () => {
      node.removeEventListener('touchmove', handleNativeTouchMove);
    };
  }, [onTouchLongPressMove]);

  const clampedTransform = transform ? { ...transform, x: 0, scaleX: 1, scaleY: 1 } : null;
  const style: React.CSSProperties = touchDraggingThis
    ? {
        transform: `translate3d(0, ${touchDragOffsetY}px, 0) scale(1.015)`,
        transition: 'none',
        zIndex: 40,
        position: 'relative',
      }
    : {
        transform: CSS.Translate.toString(clampedTransform),
        transition,
        opacity: isDragging ? 0.32 : 1,
        zIndex: isDragging ? 0 : undefined,
      };

  return (
    <div
      ref={(node) => {
        rowElRef.current = node;
        setNodeRef(node);
      }}
      data-channel-row-id={channel.id}
      style={style}
      role="button"
      tabIndex={0}
      onTouchStart={(e) => {
        if (reorderMode || !onTouchLongPressStart) return;
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button, [data-drag-handle="true"]')) return;
        const t = e.touches[0];
        if (!t) return;
        longPressTriggeredRef.current = false;
        touchStartPosRef.current = { x: t.clientX, y: t.clientY };
        clearLongPress();
        const startY = t.clientY;
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          if (!rowElRef.current) return;
          longPressTriggeredRef.current = true;
          onTouchLongPressStart(channel, startY, rowElRef.current);
        }, 320);
      }}
      onTouchMove={(e) => {
        if (longPressTriggeredRef.current) return;
        const t = e.touches[0];
        if (!t) return;
        const s = touchStartPosRef.current;
        if (s && (Math.abs(t.clientX - s.x) > 8 || Math.abs(t.clientY - s.y) > 8)) {
          clearLongPress();
        }
      }}
      onTouchEnd={() => {
        clearLongPress();
        touchStartPosRef.current = null;
        if (longPressTriggeredRef.current) {
          longPressTriggeredRef.current = false;
          onTouchLongPressEnd?.();
        }
      }}
      onTouchCancel={() => {
        clearLongPress();
        touchStartPosRef.current = null;
        if (longPressTriggeredRef.current) {
          longPressTriggeredRef.current = false;
          onTouchLongPressEnd?.();
        }
      }}
      onClick={() => {
        if (reorderMode || longPressTriggeredRef.current) return;
        onSelect(channel);
      }}
      onKeyDown={(e) => {
        if (reorderMode) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(channel);
        }
      }}
      className={`group w-full rounded-[16px] surface-card ${
        isDesktopBrowseCentered ? 'px-5 py-3.5' : 'px-3.5 py-3'
      } flex items-center justify-between gap-3 ${
        reorderMode
          ? 'select-none'
          : 'cursor-pointer hover:brightness-105 active:scale-[0.995] transition-colors no-mobile-select'
      } focus-visible:outline-none ${
        showSelectedBadge ? 'surface-card-selected' : ''
      } ${isDragging ? 'border border-dashed border-[var(--accent-core)]/45' : ''} ${
        touchDraggingThis ? 'shadow-[0_18px_40px_rgba(0,0,0,0.52)] ring-1 ring-[var(--accent-core)]/60 touch-none select-none' : ''
      }`}
    >
      <ChannelRowInner
        channel={channel}
        showSelectedBadge={showSelectedBadge}
        deleteMode={deleteMode}
        reorderMode={reorderMode}
        dragHandleAttributes={reorderMode ? (attributes as React.HTMLAttributes<HTMLSpanElement>) : undefined}
        dragHandleListeners={reorderMode ? (listeners as Record<string, unknown>) : undefined}
        onStageDelete={onStageDelete}
      />
    </div>
  );
};

export interface KooraMobileDetailState {
  active: boolean;
  title: string;
  onBack: () => void;
}

interface KooraLiveViewProps {
  selfRole?: 'pc' | 'mobile' | 'bridge';
  apiBase?: string;
  activeSubTab?: KooraSubTab;
  onChangeSubTab?: (tab: KooraSubTab) => void;
  onMobileDetailStateChange?: (detail: KooraMobileDetailState | null) => void;
  defaultCategory?: KooraCategory;
  prioritizeMorocco?: boolean;
}

export const KooraLiveView: React.FC<KooraLiveViewProps> = ({
  selfRole = 'pc',
  apiBase = '',
  activeSubTab: controlledSubTab,
  onChangeSubTab,
  onMobileDetailStateChange,
  defaultCategory = 'all',
  prioritizeMorocco = false,
}) => {
  const initialSession = useMemo(() => readKooraSession(), []);
  const subTab: KooraSubTab = controlledSubTab ?? initialSession.subTab;

  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    if (selfRole === 'mobile') return false;
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (selfRole === 'mobile' || typeof window === 'undefined') {
      setIsDesktopViewport(false);
      return;
    }
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, [selfRole]);

  const [customChannels, setCustomChannels] = useState<KooraChannel[]>(() => readCustomChannels());
  const [trChannels, setTrChannels] = useState<KooraChannel[]>([]);

  useEffect(() => {
    try {
      const parsed = parseImportedM3uToChannels(decodeTrPlaylist(), 'TR.m3u', 600);
      const bundled = parsed.map((channel, index): KooraChannel => ({
        ...channel,
        id: `tr-${index + 1}`,
        category: 'tr',
        region: 'Turkey',
        accent: '#E30A17',
        isCustom: false,
        playlistId: undefined,
        playlistName: undefined,
        servers: channel.servers.map((server) => ({
          ...server,
          // The original M3U entries contain no VLCOPT headers. VLC itself is the
          // working reference client, so use its UA for opaque provider stream paths.
          url: `${server.url}${server.url.includes('|') ? '&' : '|'}User-Agent=${encodeURIComponent('VLC/3.0.20 LibVLC/3.0.20')}`,
          languageCode: 'TR',
        })),
      }));
      setTrChannels(bundled);
    } catch (error) {
      console.error('Unable to load bundled TR playlist', error);
      setTrChannels([]);
    }
  }, []);
  const [hiddenChannelIds, setHiddenChannelIds] = useState<string[]>(() =>
    readStringArrayStorage(HIDDEN_CHANNELS_KEY)
  );
  const [hiddenPlaylists, setHiddenPlaylists] = useState<string[]>(() =>
    readStringArrayStorage(HIDDEN_PLAYLISTS_KEY)
  );
  const [channelOrder, setChannelOrder] = useState<string[]>(() =>
    readStringArrayStorage(CHANNEL_ORDER_KEY)
  );
  const [channelDeleteMode, setChannelDeleteMode] = useState(false);
  const [channelReorderMode, setChannelReorderMode] = useState(false);
  const [playlistDeleteMode, setPlaylistDeleteMode] = useState(false);
  const [draftChannelOrder, setDraftChannelOrder] = useState<string[] | null>(null);
  const [draftDeletedChannelIds, setDraftDeletedChannelIds] = useState<string[]>([]);
  const [draftDeletedPlaylists, setDraftDeletedPlaylists] = useState<string[]>([]);
  const hasPendingChannelEdits =
    draftDeletedChannelIds.length > 0 ||
    draftDeletedPlaylists.length > 0 ||
    draftChannelOrder !== null;
  const [activeDragChannelId, setActiveDragChannelId] = useState<string | null>(null);
  const [touchDragChannelId, setTouchDragChannelId] = useState<string | null>(null);
  const [touchDragOffsetY, setTouchDragOffsetY] = useState<number>(0);
  const touchDragStateRef = useRef<{
    channelId: string;
    startY: number;
    lastY: number;
  } | null>(null);
  const channelReorderModeRef = useRef<boolean>(false);
  channelReorderModeRef.current = channelReorderMode;
  const activeDragChannelIdRef = useRef<string | null>(null);
  activeDragChannelIdRef.current = activeDragChannelId || touchDragChannelId;
  const lastLiveAutoReconnectRef = useRef<number>(0);

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 8 } })
  );

  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'delete-channel'; channel: KooraChannel }
    | { kind: 'delete-playlist'; playlistId: string; label: string; count: number }
    | { kind: 'reset-all' }
    | null
  >(null);

  const [dynamicServers, setDynamicServers] = useState<Record<string, StreamServer[]>>({});
  const [youtubeLiveServers, setYoutubeLiveServers] = useState<Record<string, StreamServer[]>>({});
  const [verifiedReplays, setVerifiedReplays] = useState<VerifiedReplayProgram[]>([]);
  const [replaysLoading, setReplaysLoading] = useState(false);
  const [syncingSources, setSyncingSources] = useState(false);

  const [category, setCategory] = useState<KooraCategory>(defaultCategory);
  const [query, setQuery] = useState('');
  const [savedChannelServers, setSavedChannelServers] = useState<Record<string, number>>(() =>
    readSavedChannelServers()
  );

  // Channels circular overflow menu (Desktop floating popover + Mobile bottom sheet)
  const [channelMenuOpen, setChannelMenuOpen] = useState(false);
  const [channelMenuSheetOpen, setChannelMenuSheetOpen] = useState(false);
  const channelMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const channelMenuPopoverRef = useRef<HTMLDivElement | null>(null);
  const [channelMenuPos, setChannelMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    placement: 'bottom' | 'top';
    ready: boolean;
  }>({ left: 12, placement: 'bottom', ready: false });

  // Native horizontal scrollbar keeps playlist tabs directly draggable with a mouse or touchpad.
  const playlistTabsScrollRef = useRef<HTMLDivElement | null>(null);
  const playlistDragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startScrollLeft: 0, moved: false });
  const suppressNextPlaylistClickRef = useRef(false);
  const [canScrollTabsLeft, setCanScrollTabsLeft] = useState(false);
  const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);

  // Version-gated session selection: starts empty on fresh open/close/update, survives tab switches & backgrounding
  const [hasDesktopSelection, setHasDesktopSelection] = useState<boolean>(
    () => initialSession.hasDesktopSelection
  );
  const [desktopSelectionKind, setDesktopSelectionKind] = useState<'match' | 'channel' | null>(
    () => initialSession.desktopSelectionKind
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(
    () => initialSession.mobileDetailOpen
  );
  const [mobileDetailKind, setMobileDetailKind] = useState<'match' | 'channel' | null>(
    () => initialSession.mobileDetailKind
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => initialSession.selectedChannelId);
  const [serverIdx, setServerIdx] = useState<number>(() => {
    if (!initialSession.selectedChannelId) return 0;
    const map = readSavedChannelServers();
    return map[initialSession.selectedChannelId] ?? 0;
  });

  // Live Matches state (booted immediately from today's local cache for 0ms open)
  const [matches, setMatches] = useState<LiveMatchItem[]>(() => readCachedMatchesForToday());
  const [replayArchiveMatches] = useState<LiveMatchItem[]>([]);
  const [matchesLoading, setMatchesLoading] = useState<boolean>(() => readCachedMatchesForToday().length === 0);
  const lastMatchesDateKeyRef = useRef<string>(getLocalDateYmd());
  const [matchFilter, setMatchFilter] = useState<'all' | 'in' | 'post' | 'replays'>('all');
  const [matchQuery, setMatchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(
    () => initialSession.selectedMatchId
  );
  const [matchDetail, setMatchDetail] = useState<MatchDetailData | null>(null);
  const [matchDetailLoading, setMatchDetailLoading] = useState(false);
  const [goalsExpanded, setGoalsExpanded] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(GOALS_EXPANDED_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [matchCustomStreams, setMatchCustomStreams] = useState<Record<string, StreamServer[]>>(() =>
    readMatchStreams()
  );
  const [resolvedLiveMatchStreams, setResolvedLiveMatchStreams] = useState<
    Record<string, StreamServer[]>
  >({});
  const resolvedMatchFetchedAtRef = useRef<Record<string, number>>({});
  const [resolved365Broadcasts, setResolved365Broadcasts] = useState<
    Record<string, { channels: string[]; loading: boolean }>
  >({});

  // One-time Apple FLIP transition refs (Desktop Centered Browse -> Docked Right Sidebar)
  const listPanelRef = useRef<HTMLElement | null>(null);
  const pendingFlipRectRef = useRef<DOMRect | null>(null);
  const shouldAnimateStageRef = useRef<boolean>(false);

  // Server picker, portaled floating popover, desktop context menu & mobile pull-to-refresh refs/state
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mobileListScrollRef = useRef<HTMLDivElement | null>(null);
  const lastPresentedTimeRef = useRef<number>(-1);
  const lastCapturedTimeRef = useRef<number>(-1);
  const liveMirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMirroredMediaTimeRef = useRef<number>(-1);
  const stallAnchorTimeRef = useRef<number | null>(null);
  // Samsung Tizen OS / LG WebOS / Smart TV browsers render hardware-decoded <video> on a dedicated
  // AVPlay punch-through plane behind the browser compositor. Calling ctx.drawImage(video) or painting
  // opaque bg-black / opacity-transition layers on <video> blanks the video plane while audio keeps playing.
  const isSmartTvBrowser = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /\b(Tizen|SMART-TV|SmartTV|SamsungBrowser.*TV|Web0S|WebOS|NetCast|VIDAA|HbbTV|Viera|BRAVIA)\b/i.test(
      ua
    );
  }, []);
  const [diagModalOpen, setDiagModalOpen] = useState(false);
  const pullContentRef = useRef<HTMLDivElement | null>(null);
  const pullBadgeRef = useRef<HTMLDivElement | null>(null);
  const pullSpinnerRef = useRef<HTMLDivElement | null>(null);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [serverSheetOpen, setServerSheetOpen] = useState(false);
  const [serverHealthMap, setServerHealthMap] = useState<Record<string, ServerProbeStatus>>({});
  const serverMenuRef = useRef<HTMLDivElement | null>(null);
  const serverTriggerRef = useRef<HTMLButtonElement | null>(null);
  const serverPopoverRef = useRef<HTMLDivElement | null>(null);
  const [serverMenuPos, setServerMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    placement: 'bottom' | 'top';
    ready: boolean;
  }>({ left: 12, placement: 'bottom', ready: false });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const probeClientCacheRef = useRef<Map<string, { ts: number; status: 'online' | 'offline' }>>(
    new Map()
  );
  const matchesRef = useRef<LiveMatchItem[]>([]);
  matchesRef.current = matches;
  const lastMatchesRefreshRef = useRef<number>(0);

  // Instant match detail cache & prefetch tracking
  const matchDetailCacheRef = useRef<Map<string, MatchDetailData>>(new Map());
  const matchDetailInFlightRef = useRef<Set<string>>(new Set());

  // Add Match Stream sheet state
  const [matchStreamOpen, setMatchStreamOpen] = useState(false);
  const [matchStreamUrl, setMatchStreamUrl] = useState('');
  const [matchStreamKind, setMatchStreamKind] = useState<'auto' | 'hls' | 'iframe'>('auto');
  const [matchStreamError, setMatchStreamError] = useState<string | null>(null);

  // Player state
  const [playerState, setPlayerState] = useState<'loading' | 'playing' | 'paused' | 'error'>('loading');
  const [hasVideoFrame, setHasVideoFrame] = useState(false);
  const [hasFrozenFrame, setHasFrozenFrame] = useState(false);
  const [isBufferingOverFrame, setIsBufferingOverFrame] = useState(false);
  const [switchingServerLabel, setSwitchingServerLabel] = useState<string | null>(null);
  const [isAtLiveEdge, setIsAtLiveEdge] = useState(true);
  const [canRewind, setCanRewind] = useState(false);
  const [seekFeedback, setSeekFeedback] = useState<{ dir: -1 | 1; totalSec: number } | null>(null);
  const initialAudioPrefs = useMemo(() => readLocalAudioPrefs(), []);
  const [muted, setMuted] = useState<boolean>(() => initialAudioPrefs.muted);
  const [volume, setVolume] = useState<number>(() => initialAudioPrefs.volume);
  const volumeRef = useRef<number>(initialAudioPrefs.volume);
  const mutedRef = useRef<boolean>(initialAudioPrefs.muted);
  const lastNonZeroVolumeRef = useRef<number>(
    initialAudioPrefs.volume > 0.05 ? initialAudioPrefs.volume : 0.85
  );
  const [volumeOpen, setVolumeOpen] = useState(false);
  const soundDragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startVol: number;
    dragging: boolean;
    holdTimer: number | null;
  } | null>(null);
  const suppressNextSoundClickRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const effectiveFullscreen = isFullscreen || pseudoFullscreen;
  const [controlsVisible, setControlsVisible] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [reloadSpinning, setReloadSpinning] = useState(false);
  const reloadSpinTimerRef = useRef<number | null>(null);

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
  const videoHostRef = useRef<HTMLDivElement | null>(null);
  const docPipWindowRef = useRef<Window | null>(null);
  const frozenFrameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastStreamEntityKeyRef = useRef<string | null>(null);
  const playerWrapRef = useRef<HTMLDivElement | null>(null);
  const volumePopoverRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const mpegtsRef = useRef<mpegtsType.Player | null>(null);
  const autoTriedRef = useRef<Set<string>>(new Set());
  const loopDetectorRef = useRef<FrameLoopDetector | null>(null);
  const smartRefreshRef = useRef<SmartRefreshController | null>(null);
  if (!loopDetectorRef.current) loopDetectorRef.current = new FrameLoopDetector();
  if (!smartRefreshRef.current) smartRefreshRef.current = new SmartRefreshController();
  const [nativePlayers, setNativePlayers] = useState<Array<{ id: string; name: string }>>([]);
  const manualServerLockRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(false);
  const engineActiveRef = useRef<boolean>(false);
  const isActivelyStreamingRef = useRef<boolean>(false);
  const manualBehindLiveRef = useRef<boolean>(false);
  const autoResumeTimerRef = useRef<number | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);
  const seekHoldIntervalRef = useRef<number | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const stageClickTimerRef = useRef<number | null>(null);
  const lastStageTapAtRef = useRef<number>(0);
  const lastStageTapZoneRef = useRef<'left' | 'center' | 'right' | null>(null);
  const lastClickPlayRevertRef = useRef<{ toggled: boolean; wasPaused: boolean } | null>(null);
  const isTouchDeviceRef = useRef<boolean>(selfRole === 'mobile');
  const [watermarkImgError, setWatermarkImgError] = useState(false);

  const toggleGoalsExpanded = useCallback(() => {
    setGoalsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(GOALS_EXPANDED_KEY, String(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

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

  const setMobileLandscapeFullscreen = useCallback(
    (enabled: boolean) => {
      if (isDesktopViewport && selfRole !== 'mobile') return;
      try {
        const bridge = (
          window as unknown as {
            AdRustyAndroid?: { setVideoFullscreenMode?: (flag: boolean) => void };
          }
        ).AdRustyAndroid;
        bridge?.setVideoFullscreenMode?.(enabled);
      } catch {
        // Ignore bridge error outside Android APK
      }
      try {
        const ori = window.screen?.orientation as
          | (ScreenOrientation & { lock?: (orientation: string) => Promise<void>; unlock?: () => void })
          | undefined;
        if (enabled) {
          void ori?.lock?.('landscape')?.catch(() => {});
        } else {
          ori?.unlock?.();
        }
      } catch {
        // Ignore browser orientation lock restrictions
      }
    },
    [isDesktopViewport, selfRole]
  );

  const exitFullscreenNow = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    setPseudoFullscreen(false);
    setMobileLandscapeFullscreen(false);
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      }
    } catch {
      // Ignore fullscreen exit error
    }
    setIsFullscreen(false);
  }, [setMobileLandscapeFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(
        document.fullscreenElement ||
          (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
      );
      setIsFullscreen(fs);
      if (fs) {
        setControlsVisible(true);
        scheduleHideControls(2000);
      } else {
        setPseudoFullscreen(false);
        setMobileLandscapeFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange as EventListener);
    };
  }, [scheduleHideControls, setMobileLandscapeFullscreen]);

  // Restore orientation & system bars cleanly if component unmounts while fullscreen
  useEffect(() => {
    return () => {
      setMobileLandscapeFullscreen(false);
      document.documentElement.removeAttribute('data-koora-fullscreen');
      try {
        docPipWindowRef.current?.close();
      } catch {
        // Ignore
      }
    };
  }, [setMobileLandscapeFullscreen]);

  // Suppress falling snow, frost corners, and frozen ice cleanly while in fullscreen
  useEffect(() => {
    if (effectiveFullscreen) {
      document.documentElement.dataset.kooraFullscreen = 'true';
    } else {
      document.documentElement.removeAttribute('data-koora-fullscreen');
    }
  }, [effectiveFullscreen]);

  // Guarantee center Pause button & overlays NEVER remain stuck during active live playback
  useEffect(() => {
    if (playerState === 'playing' && hasVideoFrame && controlsVisible && !volumeOpen && !seekFeedback) {
      scheduleHideControls(2200);
    }
  }, [playerState, hasVideoFrame, controlsVisible, volumeOpen, seekFeedback, scheduleHideControls]);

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

  useEffect(() => {
    if (!serverMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const insideTrigger = Boolean(serverTriggerRef.current?.contains(target));
      const insideMenu = Boolean(serverPopoverRef.current?.contains(target));
      if (!insideTrigger && !insideMenu) {
        setServerMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setServerMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [serverMenuOpen]);

  // Space-aware floating popover positioning (opens below if space fits, otherwise flips cleanly above with identical 8px gap)
  useLayoutEffect(() => {
    if (!serverMenuOpen) {
      setServerMenuPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const computePos = () => {
      const trigger = serverTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pop = serverPopoverRef.current;
      const menuW = pop ? Math.max(242, pop.offsetWidth) : 252;
      const menuH = pop ? pop.offsetHeight : Math.min(320, 62 * Math.max(1, activeServersRef.current.length) + 12);
      const GAP = 8;
      const EDGE = 12;

      const spaceBelow = vh - rect.bottom - EDGE;
      const spaceAbove = rect.top - EDGE;
      const openAbove = spaceBelow < menuH + GAP && spaceAbove > spaceBelow;
      const clampedLeft = Math.max(EDGE, Math.min(vw - menuW - EDGE, rect.right - menuW));

      if (openAbove) {
        setServerMenuPos({
          bottom: Math.max(EDGE, vh - rect.top + GAP),
          left: clampedLeft,
          placement: 'top',
          ready: true,
        });
      } else {
        setServerMenuPos({
          top: Math.max(EDGE, rect.bottom + GAP),
          left: clampedLeft,
          placement: 'bottom',
          ready: true,
        });
      }
    };

    computePos();
    const rafId = window.requestAnimationFrame(computePos);
    const onViewportChange = () => computePos();
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [serverMenuOpen]);

  // Close desktop right-click context menu on Escape, resize, or scroll
  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onDismiss = () => setContextMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onDismiss);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onDismiss);
    };
  }, [contextMenu]);

  // Space-aware positioning for the circular Channels overflow menu popover
  useEffect(() => {
    if (!channelMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const insideTrigger = Boolean(channelMenuTriggerRef.current?.contains(target));
      const insideMenu = Boolean(channelMenuPopoverRef.current?.contains(target));
      if (!insideTrigger && !insideMenu) {
        setChannelMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChannelMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [channelMenuOpen]);

  useLayoutEffect(() => {
    if (!channelMenuOpen) {
      setChannelMenuPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const computePos = () => {
      const trigger = channelMenuTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pop = channelMenuPopoverRef.current;
      const menuW = pop ? Math.max(216, pop.offsetWidth) : 224;
      const menuH = pop ? pop.offsetHeight : 184;
      const GAP = 8;
      const EDGE = 12;
      const spaceBelow = vh - rect.bottom - EDGE;
      const spaceAbove = rect.top - EDGE;
      const openAbove = spaceBelow < menuH + GAP && spaceAbove > spaceBelow;
      const clampedLeft = Math.max(EDGE, Math.min(vw - menuW - EDGE, rect.right - menuW));
      if (openAbove) {
        setChannelMenuPos({
          bottom: Math.max(EDGE, vh - rect.top + GAP),
          left: clampedLeft,
          placement: 'top',
          ready: true,
        });
      } else {
        setChannelMenuPos({
          top: Math.max(EDGE, rect.bottom + GAP),
          left: clampedLeft,
          placement: 'bottom',
          ready: true,
        });
      }
    };
    computePos();
    const rafId = window.requestAnimationFrame(computePos);
    window.addEventListener('scroll', computePos, true);
    window.addEventListener('resize', computePos);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', computePos, true);
      window.removeEventListener('resize', computePos);
    };
  }, [channelMenuOpen]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (reloadSpinTimerRef.current !== null) {
        window.clearTimeout(reloadSpinTimerRef.current);
      }
      if (stageClickTimerRef.current !== null) {
        window.clearTimeout(stageClickTimerRef.current);
      }
      if (autoResumeTimerRef.current !== null) {
        window.clearTimeout(autoResumeTimerRef.current);
      }
      if (seekFeedbackTimerRef.current !== null) {
        window.clearTimeout(seekFeedbackTimerRef.current);
      }
      if (seekHoldIntervalRef.current !== null) {
        window.clearInterval(seekHoldIntervalRef.current);
      }
    };
  }, [clearHideTimer]);

  const hiddenChannelSet = useMemo(
    () => new Set([...hiddenChannelIds, ...draftDeletedChannelIds]),
    [hiddenChannelIds, draftDeletedChannelIds]
  );
  const hiddenPlaylistSet = useMemo(
    () => new Set([...hiddenPlaylists, ...draftDeletedPlaylists]),
    [hiddenPlaylists, draftDeletedPlaylists]
  );

  const effectiveChannelOrder = draftChannelOrder ?? channelOrder;

  const allChannels = useMemo<KooraChannel[]>(() => {
    const mergeChannelServers = (ch: KooraChannel): KooraChannel => {
      const ytLives = youtubeLiveServers[ch.id] || [];
      const extras = dynamicServers[ch.id] || [];
      if (ytLives.length === 0 && extras.length === 0) return ch;

      // Replace generic YouTube fallback with numbered active simultaneous YouTube Live 1, 2, 3 when discovered
      const baseServers =
        ytLives.length > 0
          ? ch.servers.filter((s) => !s.url.includes('youtube.com/embed/live_stream'))
          : ch.servers;
      const seen = new Set(baseServers.map((s) => s.url));
      const uniqueYt = ytLives.filter((s) => !seen.has(s.url));
      uniqueYt.forEach((s) => seen.add(s.url));
      const uniqueExtras = extras.filter((s) => !seen.has(s.url));

      const combined = [...baseServers, ...uniqueYt, ...uniqueExtras].slice(0, 8);
      return { ...ch, servers: combined };
    };

    const mergedMorocco = BASE_CHANNELS.filter((c) => c.category === 'morocco').map(mergeChannelServers);
    const mergedSports = [
      ...BASE_CHANNELS.filter((c) => c.category !== 'morocco'),
      ...BUILTIN_POPULAR_SPORTS_CHANNELS,
    ].map(mergeChannelServers);

    // Exact default All-tab ordering: Morocco (1-9) -> BeIN Sports -> Sports FTA -> Custom
    const combined: KooraChannel[] = [
      ...mergedMorocco,
      ...BUILTIN_BEIN_CHANNELS,
      ...trChannels,
      ...mergedSports,
      ...customChannels,
    ];
    const visible = combined.filter((ch) => {
      if (hiddenChannelSet.has(ch.id)) return false;
      if (ch.category === 'bein' && hiddenPlaylistSet.has('bein')) return false;
      if (!ch.isCustom && ch.category === 'morocco' && hiddenPlaylistSet.has('morocco')) return false;
      if (!ch.isCustom && ch.category === 'sports' && hiddenPlaylistSet.has('sports')) return false;
      if (!ch.isCustom && ch.category === 'tr' && hiddenPlaylistSet.has('tr')) return false;
      if (ch.isCustom && !ch.playlistId && hiddenPlaylistSet.has('my-streams')) return false;
      if (ch.playlistId && hiddenPlaylistSet.has(ch.playlistId)) return false;
      return true;
    });

    if (effectiveChannelOrder.length === 0) return visible;
    const rankMap = new Map<string, number>();
    effectiveChannelOrder.forEach((id, idx) => rankMap.set(id, idx));
    return [...visible].sort((a, b) => {
      const ra = rankMap.get(a.id);
      const rb = rankMap.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [
    dynamicServers,
    youtubeLiveServers,
    customChannels,
    trChannels,
    hiddenChannelSet,
    hiddenPlaylistSet,
    effectiveChannelOrder,
  ]);

  const activeMatch = useMemo(
    () =>
      selectedMatchId
        ? matches.find((m) => m.id === selectedMatchId) ??
          replayArchiveMatches.find((m) => m.id === selectedMatchId) ??
          null
        : null,
    [matches, replayArchiveMatches, selectedMatchId]
  );

  const activeMatch365Entry = activeMatch ? resolved365Broadcasts[activeMatch.id] : undefined;
  const activeMatchVerifiedChannels = activeMatch365Entry?.channels ?? EMPTY_STRING_LIST;
  const activeMatchDirectStreams = activeMatch
    ? resolvedLiveMatchStreams[activeMatch.id] ?? EMPTY_SERVER_LIST
    : EMPTY_SERVER_LIST;

  const activeMatchResolution = useMemo(() => {
    if (!activeMatch) return { servers: [] as StreamServer[], matchedChannel: null as KooraChannel | null };
    const mergedDirect = [
      ...(matchCustomStreams[activeMatch.id] || []),
      ...(resolvedLiveMatchStreams[activeMatch.id] || []),
    ];
    return buildMatchServers(
      activeMatch,
      allChannels,
      mergedDirect,
      activeMatchVerifiedChannels
    );
  }, [activeMatch, allChannels, matchCustomStreams, resolvedLiveMatchStreams, activeMatchVerifiedChannels]);

  // Exact single-channel MENA TV broadcaster lookup via 365Scores for the selected match (live, upcoming, and FT)
  useEffect(() => {
    if (!activeMatch) return;
    const matchId = activeMatch.id;
    const existing = resolved365Broadcasts[matchId];
    if (existing && (!existing.loading || existing.channels.length > 0)) return;

    let cancelled = false;
    setResolved365Broadcasts((prev) =>
      prev[matchId] ? prev : { ...prev, [matchId]: { channels: [], loading: true } }
    );

    void resolve365MatchChannels(
      activeMatch.home.name,
      activeMatch.away.name,
      activeMatch.date
    )
      .then((tvList) => {
        if (cancelled) return;
        setResolved365Broadcasts((prev) => ({
          ...prev,
          [matchId]: { channels: tvList, loading: false },
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setResolved365Broadcasts((prev) => ({
          ...prev,
          [matchId]: { channels: [], loading: false },
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [activeMatch?.id, activeMatch?.home.name, activeMatch?.away.name, activeMatch?.date]);

  // Auto-resolve real live match HLS streams from external match aggregators (beiinmatch.com -> barecrop HLS)
  useEffect(() => {
    if (!activeMatch || activeMatch.state === 'post') return;
    const matchId = activeMatch.id;
    const lastTs = resolvedMatchFetchedAtRef.current[matchId] || 0;
    if (Date.now() - lastTs < 120_000) return;

    const proxyBase = resolveStreamProxyBase(apiBase);
    if (!proxyBase && !hasLocalBackend(apiBase)) return;

    let cancelled = false;
    resolvedMatchFetchedAtRef.current[matchId] = Date.now();
    const qs = new URLSearchParams({
      home: activeMatch.home.name,
      away: activeMatch.away.name,
      league: activeMatch.league || '',
    });
    const endpoint = proxyBase
      ? `${proxyBase}/api/koora/match-streams?${qs.toString()}`
      : `/api/koora/match-streams?${qs.toString()}`;

    void fetch(endpoint)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; servers?: StreamServer[] } | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.servers) || data.servers.length === 0) {
          return;
        }
        setResolvedLiveMatchStreams((prev) => ({
          ...prev,
          [matchId]: data.servers!,
        }));
      })
      .catch(() => {
        // Non-fatal — broadcaster channels still play cleanly
      });

    return () => {
      cancelled = true;
    };
  }, [activeMatch, apiBase]);

  const activeMatchServers = activeMatchResolution.servers;
  const activeMatchedChannel = activeMatchResolution.matchedChannel;

  const activeChannel = useMemo(
    () => (selectedId ? allChannels.find((c) => c.id === selectedId) ?? null : null),
    [allChannels, selectedId]
  );

  useEffect(() => {
    setWatermarkImgError(false);
  }, [activeChannel?.id, activeChannel?.logoUrl]);

  // Adaptive visibility: Desktop stays in centered Browse Mode until first click; Mobile uses strict two-page master-detail
  const stageKind: 'match' | 'channel' | null = isDesktopViewport
    ? hasDesktopSelection
      ? desktopSelectionKind
      : null
    : mobileDetailOpen
      ? mobileDetailKind
      : null;

  const showStage =
    stageKind === 'match'
      ? Boolean(activeMatch)
      : stageKind === 'channel'
        ? Boolean(activeChannel)
        : false;

  // Strict match isolation: when stage displays a match, NEVER fall back to an unrelated TV channel
  const isMatchMode = showStage && stageKind === 'match' && Boolean(activeMatch);
  const activeEntityKey = !showStage
    ? ''
    : isMatchMode && activeMatch
      ? `match:${activeMatch.id}`
      : activeChannel?.id || '';
  // Publish selected match's returned broadcast channels to the top Info (i) modal green box
  useEffect(() => {
    if (!isMatchMode || !activeMatch) {
      streamDiagnostics.setActiveMatchInfo(null);
      return;
    }
    const items: Array<{ name: string; source: string; matched?: boolean }> = [];
    const seen = new Set<string>();
    const matchedPairs = activeMatchedChannel
      ? extractBroadcasterTokens([
          activeMatchedChannel.name,
          ...(activeMatchedChannel.matchTokens || []),
        ])
      : [];
    const matchedNorm = activeMatchedChannel ? normalizeMatchToken(activeMatchedChannel.name) : '';

    const pushChannel = (name: string, source: string, forceMatched = false) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = `${source.toLowerCase()}::${clean.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      let isMatched = forceMatched;
      if (!isMatched && activeMatchedChannel) {
        const pairs = extractBroadcasterTokens([clean]);
        if (pairs.length > 0 && matchedPairs.length > 0) {
          isMatched = pairs.some((p) =>
            matchedPairs.some((mp) => mp.brand === p.brand && mp.num === p.num)
          );
        } else {
          const n = normalizeMatchToken(clean);
          isMatched = Boolean(
            n.length >= 3 &&
              (matchedNorm === n || matchedNorm.includes(n) || n.includes(matchedNorm))
          );
        }
      }
      items.push({ name: clean, source, matched: isMatched });
    };

    for (const ch of activeMatchVerifiedChannels) {
      pushChannel(ch, '365Scores');
    }
    if (Array.isArray(activeMatch.broadcastSources) && activeMatch.broadcastSources.length > 0) {
      for (const src of activeMatch.broadcastSources) {
        pushChannel(src.name, src.source);
      }
    } else {
      const fallbackList = Array.from(
        new Set(
          [
            activeMatch.broadcast,
            ...(Array.isArray(activeMatch.broadcasts) ? activeMatch.broadcasts : []),
          ].filter(Boolean)
        )
      );
      for (const name of fallbackList) {
        pushChannel(name, 'ESPN');
      }
    }
    const directStreams = activeMatchDirectStreams;
    for (const srv of directStreams) {
      pushChannel(
        srv.label || 'Live Stream',
        srv.sourceSiteLabel || 'beiinmatch.com',
        true
      );
    }

    const statusLabel =
      activeMatch.state === 'in'
        ? `Live${activeMatch.clock ? ` ${activeMatch.clock}` : ''}`
        : activeMatch.state === 'post'
          ? 'FT'
          : activeMatch.statusDetail || 'Upcoming';

    streamDiagnostics.setActiveMatchInfo({
      matchId: activeMatch.id,
      matchName: `${activeMatch.home.name} vs ${activeMatch.away.name}`,
      date: formatMatchDateFull(activeMatch.date),
      league: activeMatch.league || '',
      status: statusLabel,
      matchedChannelName: activeMatchedChannel?.name || '',
      checkingSources: Boolean(activeMatch365Entry?.loading),
      channels: items,
    });
  }, [
    isMatchMode,
    activeMatch,
    activeMatchedChannel,
    activeMatchVerifiedChannels,
    activeMatch365Entry?.loading,
    activeMatchDirectStreams,
  ]);

  useEffect(() => {
    return () => {
      streamDiagnostics.setActiveMatchInfo(null);
    };
  }, []);

  const activeServersList = !showStage
    ? []
    : isMatchMode
      ? activeMatchServers
      : activeChannel?.servers || [];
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

  const closeMobileDetail = useCallback(() => {
    setServerMenuOpen(false);
    setServerSheetOpen(false);
    setMobileDetailOpen(false);
    setMobileDetailKind(null);
    patchKooraSession({ mobileDetailOpen: false, mobileDetailKind: null });
  }, []);

  // Native Android Back button & browser Back pops Watch Screen -> Browse List before leaving Koora Live
  useBackHandler(!isDesktopViewport && mobileDetailOpen, closeMobileDetail);
  // Higher-priority LIFO Back handler: pressing Back while in Fullscreen ALWAYS exits fullscreen first
  useBackHandler(effectiveFullscreen, () => {
    void exitFullscreenNow();
  });

  // Sync Mobile Shell top-left header Back arrow & title with active Watch Screen
  useEffect(() => {
    if (!onMobileDetailStateChange) return;
    if (!isDesktopViewport && showStage) {
      const title =
        isMatchMode && activeMatch
          ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
          : activeChannel?.name || 'Koora Live';
      onMobileDetailStateChange({
        active: true,
        title,
        onBack: closeMobileDetail,
      });
    } else {
      onMobileDetailStateChange(null);
    }
  }, [
    isDesktopViewport,
    showStage,
    isMatchMode,
    activeMatch,
    activeChannel,
    closeMobileDetail,
    onMobileDetailStateChange,
  ]);

  useEffect(() => {
    return () => {
      onMobileDetailStateChange?.(null);
    };
  }, [onMobileDetailStateChange]);

  // Apple-grade one-time FLIP compositor glide when desktop transitions from Centered Browse -> Docked Right Sidebar
  useLayoutEffect(() => {
    if (!isDesktopViewport || !hasDesktopSelection) return;
    const firstRect = pendingFlipRectRef.current;
    const el = listPanelRef.current;
    pendingFlipRectRef.current = null;
    if (!firstRect || !el) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const lastRect = el.getBoundingClientRect();
    const dx = firstRect.left - lastRect.left;
    const dy = firstRect.top - lastRect.top;
    const sx = firstRect.width / Math.max(1, lastRect.width);
    if (Math.abs(dx) < 2 && Math.abs(sx - 1) < 0.02) return;

    el.style.transformOrigin = 'top left';
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scaleX(${sx})`;
    void el.offsetWidth;

    let rafId = 0;
    let fallbackTimer = 0;
    const cleanup = () => {
      el.style.transition = '';
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.willChange = '';
      shouldAnimateStageRef.current = false;
    };
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target !== el || ev.propertyName !== 'transform') return;
      el.removeEventListener('transitionend', onEnd);
      window.clearTimeout(fallbackTimer);
      cleanup();
    };

    rafId = window.requestAnimationFrame(() => {
      el.addEventListener('transitionend', onEnd);
      el.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0) scaleX(1)';
      fallbackTimer = window.setTimeout(() => {
        el.removeEventListener('transitionend', onEnd);
        cleanup();
      }, 400);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(fallbackTimer);
      el.removeEventListener('transitionend', onEnd);
      cleanup();
    };
  }, [hasDesktopSelection, isDesktopViewport]);

  // Dynamic Playlist Tabs: All, Morocco (flag), BeIN Sports, Sports FTA (AD Sports / Al Kass), plus imported M3U playlists
  const playlistTabs = useMemo<
    Array<{ id: string; label: string; deletable: boolean; icon?: 'bein' | 'morocco' | 'sports' | 'turkey' }>
  >(() => {
    const tabs: Array<{ id: string; label: string; deletable: boolean; icon?: 'bein' | 'morocco' | 'sports' | 'turkey' }> = [];
    if (prioritizeMorocco && !hiddenPlaylistSet.has('morocco')) {
      tabs.push({ id: 'morocco', label: 'Morocco', deletable: true, icon: 'morocco' });
    }
    tabs.push({ id: 'all', label: 'All', deletable: false });
    if (!prioritizeMorocco && !hiddenPlaylistSet.has('morocco')) {
      tabs.push({ id: 'morocco', label: 'Morocco', deletable: true, icon: 'morocco' });
    }
    if (!hiddenPlaylistSet.has('bein')) {
      tabs.push({ id: 'bein', label: 'BeIN Sports', deletable: true, icon: 'bein' });
    }
    if (trChannels.length > 0 && !hiddenPlaylistSet.has('tr')) {
      tabs.push({ id: 'tr', label: 'TR', deletable: false, icon: 'turkey' });
    }
    if (!hiddenPlaylistSet.has('sports')) {
      tabs.push({ id: 'sports', label: 'Sports FTA', deletable: true, icon: 'sports' });
    }
    const seenImported = new Set<string>();
    let hasLooseCustom = false;
    for (const ch of customChannels) {
      if (isArabicBeinChannel(ch.name)) continue;
      if (ch.playlistId && ch.playlistName) {
        if (hiddenPlaylistSet.has(ch.playlistId)) continue;
        if (!seenImported.has(ch.playlistId)) {
          seenImported.add(ch.playlistId);
          tabs.push({ id: ch.playlistId, label: ch.playlistName, deletable: true });
        }
      } else if (!hiddenPlaylistSet.has('my-streams')) {
        hasLooseCustom = true;
      }
    }
    if (hasLooseCustom) {
      tabs.push({ id: 'my-streams', label: 'My Streams', deletable: true });
    }
    return tabs;
  }, [customChannels, trChannels, hiddenPlaylistSet, prioritizeMorocco]);

  useEffect(() => {
    if (!playlistTabs.some((t) => t.id === category)) {
      setCategory('all');
    }
  }, [playlistTabs, category]);

  const syncPlaylistTabsOverflow = useCallback(() => {
    const el = playlistTabsScrollRef.current;
    if (!el) {
      setCanScrollTabsLeft(false);
      setCanScrollTabsRight(false);
      return;
    }
    setCanScrollTabsLeft(el.scrollLeft > 4);
    setCanScrollTabsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    syncPlaylistTabsOverflow();
    const el = playlistTabsScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncPlaylistTabsOverflow());
    ro.observe(el);
    return () => ro.disconnect();
  }, [playlistTabs, subTab, isDesktopViewport, showStage, syncPlaylistTabsOverflow]);

  const scrollPlaylistTabsBy = (deltaX: number) => {
    const el = playlistTabsScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: deltaX, behavior: 'smooth' });
  };

  const handlePlaylistTabsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = playlistTabsScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    playlistDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
    suppressNextPlaylistClickRef.current = false;
  };

  const handlePlaylistTabsPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = playlistDragRef.current;
    const el = playlistTabsScrollRef.current;
    if (!drag.active || !el || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) >= 5) {
      drag.moved = true;
      suppressNextPlaylistClickRef.current = true;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    if (drag.moved) {
      el.scrollLeft = drag.startScrollLeft - dx;
      syncPlaylistTabsOverflow();
    }
  };

  const handlePlaylistTabsPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = playlistDragRef.current;
    const el = playlistTabsScrollRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const didMove = drag.moved;
    drag.active = false;
    drag.pointerId = -1;
    drag.moved = false;
    if (el) {
      try {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    if (didMove) {
      window.setTimeout(() => {
        suppressNextPlaylistClickRef.current = false;
      }, 60);
    }
  };

  const handlePlaylistTabsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = playlistTabsScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      syncPlaylistTabsOverflow();
      e.preventDefault();
    }
  };

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allChannels.filter((ch) => {
      if (category !== 'all') {
        if (category === 'my-streams') {
          if (!ch.isCustom || ch.playlistId) return false;
        } else if (category.startsWith('pl:')) {
          if (ch.playlistId !== category && ch.category !== category) return false;
        } else if (
          category === 'bein'
            ? ch.category !== 'bein' && !isArabicBeinChannel(ch.name)
            : ch.category !== category
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q) ||
        ch.region.toLowerCase().includes(q)
      );
    });
  }, [allChannels, category, query]);

  const replayMatches = useMemo(() => {
    const seen = new Set<string>();
    const combined: LiveMatchItem[] = [];
    for (const m of [...matches, ...replayArchiveMatches]) {
      if (m.state !== 'post') continue;
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      combined.push(m);
    }
    return combined;
  }, [matches, replayArchiveMatches]);

  const filteredMatches = useMemo(() => {
    const q = matchQuery.trim().toLowerCase();
    const sourceList = matchFilter === 'replays' ? replayMatches : matches;
    return sourceList.filter((m) => {
      if (matchFilter === 'in' && m.state !== 'in') return false;
      if (matchFilter === 'post' && m.state !== 'post') return false;
      if (!q) return true;
      return (
        m.home.name.toLowerCase().includes(q) ||
        m.away.name.toLowerCase().includes(q) ||
        m.league.toLowerCase().includes(q)
      );
    });
  }, [matches, replayMatches, matchFilter, matchQuery]);

  useEffect(() => {
    if (!selectedId) return;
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

  const fetchLiveMatches = useCallback(
    async (opts?: { silent?: boolean }) => {
      const todayKey = getLocalDateYmd();
      const dayRolledOver = lastMatchesDateKeyRef.current !== todayKey;
      if (dayRolledOver) {
        lastMatchesDateKeyRef.current = todayKey;
      }
      if (!opts?.silent && (matchesRef.current.length === 0 || dayRolledOver)) {
        setMatchesLoading(true);
      }
      try {
        const cleanBase = (apiBase || '').replace(/\/+$/, '');
        const localUrl = cleanBase
          ? `${cleanBase}/api/koora/matches?date=${todayKey}`
          : `/api/koora/matches?date=${todayKey}`;
        let nextMatches: LiveMatchItem[] = [];

        if (hasLocalBackend(apiBase)) {
          try {
            const res = await fetch(localUrl);
            if (res.ok) {
              const data = (await res.json()) as { matches?: LiveMatchItem[] };
              if (Array.isArray(data.matches)) {
                nextMatches = data.matches.filter((m) =>
                  isCuratedImportantMatch(m.league, m.home.name, m.away.name)
                );
              }
            }
          } catch {
            // Fall through to direct public scoreboard fetch
          }
        }

        if (nextMatches.length === 0) {
          const directSlugs = [
            'all',
            'caf.champions',
            'caf.confed',
            'afc.champions',
            'conmebol.libertadores',
            'conmebol.sudamericana',
            'concacaf.champions',
            'fifa.friendly',
          ];
          const seen = new Set<string>();
          const batches = await Promise.all(
            directSlugs.map(async (slug) => {
              try {
                const res = await fetch(
                  `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${todayKey}`
                );
                if (!res.ok) return [] as LiveMatchItem[];
                const data = (await res.json()) as {
                  leagues?: Array<{ name?: string }>;
                  events?: Array<Record<string, unknown>>;
                };
                if (!Array.isArray(data.events)) return [] as LiveMatchItem[];
                return parseEspnEventsToMatches(
                  data.events,
                  slug,
                  String(data?.leagues?.[0]?.name || '')
                );
              } catch {
                return [] as LiveMatchItem[];
              }
            })
          );
          const merged: LiveMatchItem[] = [];
          for (const list of batches) {
            for (const item of list) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
              }
            }
          }
          nextMatches = merged;
        }

        if (nextMatches.length > 0) {
          // Multi-source TV broadcaster enrichment (TheSportsDB daily soccer TV listings) for Web/Mobile/AD-Lite
          try {
            const isoDate = `${todayKey.slice(0, 4)}-${todayKey.slice(4, 6)}-${todayKey.slice(6, 8)}`;
            const tsdbRes = await fetch(
              `https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d=${isoDate}&s=Soccer`
            );
            if (tsdbRes.ok) {
              const tsdbJson = (await tsdbRes.json()) as {
                events?: Array<{ strHomeTeam?: string; strAwayTeam?: string; strTVStation?: string }>;
              };
              const tvRows = (tsdbJson.events || [])
                .filter((e) => e.strHomeTeam && e.strAwayTeam && e.strTVStation)
                .map((e) => ({
                  home: normalizeMatchToken(e.strHomeTeam || ''),
                  away: normalizeMatchToken(e.strAwayTeam || ''),
                  stations: String(e.strTVStation || '')
                    .split(/[,;/|\n]+/)
                    .map((s) => s.trim())
                    .filter((s) => s.length >= 2 && !/^(null|tbd)$/i.test(s)),
                }))
                .filter((r) => r.stations.length > 0);
              if (tvRows.length > 0) {
                const stripClub = (s: string) =>
                  s
                    .split(/\s+/)
                    .filter((w) => !['fc', 'cf', 'sc', 'ac', 'as', 'cd', 'ud', 'rc', 'club', 'de', 'the'].includes(w))
                    .join(' ');
                const teamSimilar = (a: string, b: string) => {
                  const na = stripClub(a);
                  const nb = stripClub(b);
                  if (na.length < 3 || nb.length < 3) return false;
                  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
                  const wa = na.split(/\s+/).filter((w) => w.length >= 4);
                  const wb = nb.split(/\s+/).filter((w) => w.length >= 4);
                  return wa.some((w) => wb.includes(w));
                };
                nextMatches = nextMatches.map((m) => {
                  const mh = normalizeMatchToken(m.home.name);
                  const ma = normalizeMatchToken(m.away.name);
                  const existingSources: MatchBroadcastSourceEntry[] =
                    Array.isArray(m.broadcastSources) && m.broadcastSources.length > 0
                      ? [...m.broadcastSources]
                      : Array.from(
                          new Set(
                            [m.broadcast, ...(Array.isArray(m.broadcasts) ? m.broadcasts : [])].filter(
                              Boolean
                            )
                          )
                        ).map((name) => ({ name, source: 'ESPN' }));
                  const merged = new Set<string>(
                    [m.broadcast, ...(Array.isArray(m.broadcasts) ? m.broadcasts : [])].filter(Boolean)
                  );
                  for (const row of tvRows) {
                    if (teamSimilar(mh, row.home) && teamSimilar(ma, row.away)) {
                      row.stations.forEach((st) => {
                        merged.add(st);
                        if (
                          !existingSources.some(
                            (e) =>
                              e.source === 'TheSportsDB' &&
                              e.name.toLowerCase() === st.toLowerCase()
                          )
                        ) {
                          existingSources.push({ name: st, source: 'TheSportsDB' });
                        }
                      });
                    }
                  }
                  const ordered = Array.from(merged).sort((a, b) => {
                    const rank = (s: string) => {
                      const low = s.toLowerCase();
                      if (low.includes('bein') && /\d/.test(low)) return 0;
                      if (low.includes('bein')) return 1;
                      if (/arryadia|ad sports|abu dhabi|al\s*kass|ssc/.test(low)) return 2;
                      if (/sky sport|tnt sport|canal|dazn|movistar/.test(low)) return 3;
                      return 4;
                    };
                    return rank(a) - rank(b);
                  });
                  return {
                    ...m,
                    broadcast: ordered[0] || '',
                    broadcasts: ordered,
                    broadcastSources: existingSources,
                  };
                });
              }
            }
          } catch {
            // Secondary TV listing source optional
          }
        }

        if (nextMatches.length > 0 || dayRolledOver) {
          nextMatches = sortMatchesIntelligently(nextMatches);
          setMatches(nextMatches);
          writeCachedMatchesForToday(todayKey, nextMatches);
        }
        lastMatchesRefreshRef.current = Date.now();
      } catch {
        // Non-fatal
      } finally {
        setMatchesLoading(false);
      }
    },
    [apiBase]
  );

  // Discover simultaneous YouTube Live streams (YouTube Live 1, YouTube Live 2, YouTube Live 3...) for the active channel
  useEffect(() => {
    const targetCh = BASE_CHANNELS.find((c) => c.id === selectedId);
    if (!targetCh?.youtubeTarget || !hasLocalBackend(apiBase)) return;
    if (youtubeLiveServers[targetCh.id]) return;

    let aborted = false;
    const cleanBase = resolveStreamProxyBase(apiBase);
    const endpoint = cleanBase
      ? `${cleanBase}/api/koora/youtube-lives?target=${encodeURIComponent(targetCh.youtubeTarget)}`
      : `/api/koora/youtube-lives?target=${encodeURIComponent(targetCh.youtubeTarget)}`;

    void fetch(endpoint)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lives?: Array<{ id: string; title: string; embedUrl: string }> } | null) => {
        if (aborted || !data || !Array.isArray(data.lives) || data.lives.length === 0) return;
        const mapped: StreamServer[] = data.lives.map((lv, idx) => ({
          id: `yt-live-${targetCh.id}-${lv.id}`,
          label: data.lives!.length > 1 ? `YouTube Live ${idx + 1}` : 'YouTube Live',
          url: lv.embedUrl,
          kind: 'iframe',
          sourceSiteLabel: lv.title || 'youtube.com',
          sourceSiteUrl: YOUTUBE_SITE,
          languageCode: targetCh.languageCode,
        }));
        setYoutubeLiveServers((prev) => ({ ...prev, [targetCh.id]: mapped }));
      })
      .catch(() => {
        // Non-fatal
      });

    return () => {
      aborted = true;
    };
  }, [selectedId, apiBase, youtubeLiveServers]);

  // Truthful on-air Replays fetch when user opens the Replays filter tab
  useEffect(() => {
    if (matchFilter !== 'replays' || !hasLocalBackend(apiBase)) return;
    let aborted = false;
    setReplaysLoading(true);
    const cleanBase = resolveStreamProxyBase(apiBase);
    const endpoint = cleanBase ? `${cleanBase}/api/koora/replays` : '/api/koora/replays';
    void fetch(endpoint)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { replays?: VerifiedReplayProgram[] } | null) => {
        if (aborted) return;
        setVerifiedReplays(Array.isArray(data?.replays) ? data!.replays : []);
      })
      .catch(() => {
        if (!aborted) setVerifiedReplays([]);
      })
      .finally(() => {
        if (!aborted) setReplaysLoading(false);
      });
    return () => {
      aborted = true;
    };
  }, [matchFilter, apiBase]);

  useEffect(() => {
    void syncLivePlaylists();
  }, [syncLivePlaylists]);

  // Smart visibility-aware live match refresh + automatic 00:00 local midnight rollover
  // Pauses background polling while a video stream is actively playing so 100% of Wi-Fi stays focused on the stream!
  useEffect(() => {
    void fetchLiveMatches({ silent: matchesRef.current.length > 0 });
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (isActivelyStreamingRef.current) return;
      const dayChanged = lastMatchesDateKeyRef.current !== getLocalDateYmd();
      const hasLive = matchesRef.current.some((m) => m.state === 'in');
      const elapsed = Date.now() - lastMatchesRefreshRef.current;
      if (dayChanged || (hasLive ? elapsed >= 28_000 : elapsed >= 95_000)) {
        void fetchLiveMatches({ silent: !dayChanged });
      }
    }, 30_000);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (isActivelyStreamingRef.current) return;
      const dayChanged = lastMatchesDateKeyRef.current !== getLocalDateYmd();
      if (dayChanged || Date.now() - lastMatchesRefreshRef.current >= 20_000) {
        void fetchLiveMatches({ silent: !dayChanged });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchLiveMatches]);

  // Shared match detail fetcher + parser with in-memory cache so switching matches is instant (0ms flash)
  const fetchMatchDetailById = useCallback(
    async (eventId: string, fallbackLeague: string): Promise<MatchDetailData | null> => {
      const parseClientSummary = (sd: Record<string, unknown>): MatchDetailData => {
        const header = (sd.header || {}) as Record<string, unknown>;
        const leagueObj = (header.league || {}) as Record<string, unknown>;
        const comps = Array.isArray(header.competitions)
          ? (header.competitions as Array<Record<string, unknown>>)
          : [];
        const hComps = Array.isArray(comps[0]?.competitors)
          ? (comps[0].competitors as Array<Record<string, unknown>>)
          : [];
        const homeId = String(
          ((hComps.find((c) => c.homeAway === 'home') || hComps[0])?.team as Record<string, unknown>)
            ?.id || ''
        );
        const awayId = String(
          ((hComps.find((c) => c.homeAway === 'away') || hComps[1])?.team as Record<string, unknown>)
            ?.id || ''
        );

        const gameInfo = (sd.gameInfo || {}) as Record<string, unknown>;
        const venueObj = (gameInfo.venue || {}) as Record<string, unknown>;
        const venueAddr = (venueObj.address || {}) as Record<string, unknown>;
        const officials = Array.isArray(gameInfo.officials)
          ? (gameInfo.officials as Array<Record<string, unknown>>)
          : [];

        const rawEvents = Array.isArray(sd.keyEvents)
          ? (sd.keyEvents as Array<Record<string, unknown>>)
          : [];
        const goals = rawEvents
          .filter((ev) => Boolean(ev.scoringPlay))
          .map((ev) => {
            const tm = (ev.team || {}) as Record<string, unknown>;
            const tid = String(tm.id || '');
            const clk = (ev.clock || {}) as Record<string, unknown>;
            const parts = Array.isArray(ev.participants)
              ? (ev.participants as Array<Record<string, unknown>>)
              : [];
            const p0 = (parts[0]?.athlete || {}) as Record<string, unknown>;
            const cleaned = String(ev.shortText || ev.text || '')
              .replace(/\s+(Goal|Penalty\s*-\s*Scored|Own\s*Goal).*$/i, '')
              .trim();
            return {
              clock: String(clk.displayValue || ''),
              teamName: String(tm.displayName || ''),
              homeAway: (tid && tid === awayId ? 'away' : tid && tid === homeId ? 'home' : 'home') as
                | 'home'
                | 'away',
              scorer: String(p0.shortName || p0.displayName || cleaned || 'Goal'),
            };
          });

        const boxTeams = Array.isArray((sd.boxscore as Record<string, unknown>)?.teams)
          ? ((sd.boxscore as Record<string, unknown>).teams as Array<Record<string, unknown>>)
          : [];
        const hBox = boxTeams.find((t) => t.homeAway === 'home') || boxTeams[0];
        const aBox = boxTeams.find((t) => t.homeAway === 'away') || boxTeams[1];
        const toMap = (t: Record<string, unknown> | undefined) => {
          const m = new Map<string, string>();
          const arr = Array.isArray(t?.statistics)
            ? (t.statistics as Array<Record<string, unknown>>)
            : [];
          for (const s of arr) if (s.name) m.set(String(s.name), String(s.displayValue ?? '0'));
          return m;
        };
        const hm = toMap(hBox);
        const am = toMap(aBox);
        const defs: Array<{ key: string; label: string; isPercent?: boolean; pct01?: boolean }> = [
          { key: 'possessionPct', label: 'Possession', isPercent: true },
          { key: 'totalShots', label: 'Total Shots' },
          { key: 'shotsOnTarget', label: 'Shots on Target' },
          { key: 'wonCorners', label: 'Corners' },
          { key: 'accuratePasses', label: 'Accurate Passes' },
          { key: 'passPct', label: 'Pass Accuracy', isPercent: true, pct01: true },
          { key: 'saves', label: 'Saves' },
          { key: 'foulsCommitted', label: 'Fouls' },
          { key: 'offsides', label: 'Offsides' },
          { key: 'yellowCards', label: 'Yellow Cards' },
          { key: 'redCards', label: 'Red Cards' },
        ];
        const stats = defs
          .filter((d) => hm.has(d.key) || am.has(d.key))
          .map((d) => {
            let hStr = hm.get(d.key) ?? '0';
            let aStr = am.get(d.key) ?? '0';
            let hNum = Number.parseFloat(hStr) || 0;
            let aNum = Number.parseFloat(aStr) || 0;
            if (d.pct01) {
              if (hNum <= 1 && hNum > 0) hNum = Math.round(hNum * 100);
              if (aNum <= 1 && aNum > 0) aNum = Math.round(aNum * 100);
              hStr = `${Math.round(hNum)}%`;
              aStr = `${Math.round(aNum)}%`;
            } else if (d.isPercent) {
              hStr = `${Math.round(hNum)}%`;
              aStr = `${Math.round(aNum)}%`;
            }
            return { key: d.key, label: d.label, home: hStr, away: aStr, homeNum: hNum, awayNum: aNum, isPercent: Boolean(d.isPercent) };
          });

        const rawRosters = Array.isArray(sd.rosters)
          ? (sd.rosters as Array<Record<string, unknown>>)
          : [];
        const parseSide = (side: 'home' | 'away') => {
          const r = rawRosters.find((x) => x.homeAway === side) || rawRosters[side === 'home' ? 0 : 1];
          if (!r) return null;
          const tm = (r.team || {}) as Record<string, unknown>;
          const arr = Array.isArray(r.roster) ? (r.roster as Array<Record<string, unknown>>) : [];
          const mapP = (p: Record<string, unknown>) => {
            const ath = (p.athlete || {}) as Record<string, unknown>;
            const pos = (p.position || {}) as Record<string, unknown>;
            return {
              jersey: String(p.jersey || ''),
              name: String(ath.shortName || ath.displayName || ''),
              pos: String(pos.abbreviation || ''),
              place: Number.parseInt(String(p.formationPlace || '0'), 10) || 0,
              subbedIn: Boolean(p.subbedIn),
              subbedOut: Boolean(p.subbedOut),
            };
          };
          return {
            teamName: String(tm.shortDisplayName || tm.displayName || ''),
            logo: String(tm.logo || ''),
            formation: String(r.formation || ''),
            starters: arr
              .filter((p) => Boolean(p.starter))
              .map(mapP)
              .sort((a, b) => (a.place || 99) - (b.place || 99)),
            subs: arr.filter((p) => !p.starter).map(mapP),
          };
        };

        const stGroups = Array.isArray((sd.standings as Record<string, unknown>)?.groups)
          ? ((sd.standings as Record<string, unknown>).groups as Array<Record<string, unknown>>)
          : [];
        const entries = Array.isArray((stGroups[0]?.standings as Record<string, unknown>)?.entries)
          ? ((stGroups[0].standings as Record<string, unknown>).entries as Array<Record<string, unknown>>)
          : [];
        const standings = entries
          .map((ent, idx) => {
            const sArr = Array.isArray(ent.stats)
              ? (ent.stats as Array<Record<string, unknown>>)
              : [];
            const getS = (keys: string[]) =>
              String(
                sArr.find(
                  (x) => keys.includes(String(x.name || '')) || keys.includes(String(x.abbreviation || ''))
                )?.displayValue ?? '0'
              );
            const teamObj = typeof ent.team === 'object' && ent.team ? (ent.team as Record<string, unknown>) : null;
            const logos = Array.isArray(teamObj?.logos) ? (teamObj.logos as Array<Record<string, unknown>>) : [];
            return {
              rank: Number.parseInt(getS(['rank', 'R']), 10) || idx + 1,
              teamName:
                typeof ent.team === 'string'
                  ? ent.team
                  : String(teamObj?.displayName || teamObj?.shortDisplayName || ''),
              logo: String(logos[0]?.href || teamObj?.logo || ''),
              played: getS(['gamesPlayed', 'GP']),
              won: getS(['wins', 'W']),
              drawn: getS(['ties', 'D']),
              lost: getS(['losses', 'L']),
              gd: getS(['pointDifferential', 'GD']),
              points: getS(['points', 'P', 'PTS']),
            };
          })
          .sort((a, b) => a.rank - b.rank);

        return {
          eventId,
          league: String(leagueObj.name || fallbackLeague),
          venue: {
            name: String(venueObj.fullName || venueObj.shortName || ''),
            city: String(venueAddr.city || ''),
            country: String(venueAddr.country || ''),
            attendance: typeof gameInfo.attendance === 'number' ? gameInfo.attendance : null,
          },
          referee: String(officials[0]?.displayName || officials[0]?.fullName || ''),
          goals,
          stats,
          rosters: { home: parseSide('home'), away: parseSide('away') },
          standings,
        };
      };

      try {
        const cleanBase = (apiBase || '').replace(/\/+$/, '');
        if (hasLocalBackend(apiBase)) {
          try {
            const endpoint = cleanBase
              ? `${cleanBase}/api/koora/match/${encodeURIComponent(eventId)}`
              : `/api/koora/match/${encodeURIComponent(eventId)}`;
            const res = await fetch(endpoint);
            if (res.ok) {
              const json = (await res.json()) as { ok?: boolean } & Partial<MatchDetailData>;
              if (json.ok) {
                const normalized: MatchDetailData = {
                  eventId: json.eventId || eventId,
                  league: json.league || fallbackLeague,
                  venue: json.venue || { name: '', city: '', country: '', attendance: null },
                  referee: json.referee || '',
                  goals: Array.isArray(json.goals) ? json.goals : [],
                  stats: Array.isArray(json.stats) ? json.stats : [],
                  rosters: json.rosters || { home: null, away: null },
                  standings: Array.isArray(json.standings) ? json.standings : [],
                };
                matchDetailCacheRef.current.set(eventId, normalized);
                return normalized;
              }
            }
          } catch {
            // Fall through to direct public ESPN summary fetch
          }
        }

        const direct = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${encodeURIComponent(eventId)}`
        );
        if (direct.ok) {
          const sd = (await direct.json()) as Record<string, unknown>;
          const parsed = parseClientSummary(sd);
          matchDetailCacheRef.current.set(eventId, parsed);
          return parsed;
        }
      } catch {
        // Non-fatal
      }
      return null;
    },
    [apiBase]
  );

  const prefetchMatchDetail = useCallback(
    (match: LiveMatchItem) => {
      if (matchDetailCacheRef.current.has(match.id) || matchDetailInFlightRef.current.has(match.id)) {
        return;
      }
      matchDetailInFlightRef.current.add(match.id);
      void fetchMatchDetailById(match.id, match.league).finally(() => {
        matchDetailInFlightRef.current.delete(match.id);
      });
    },
    [fetchMatchDetailById]
  );

  // Quietly prefetch top priority matches ONLY when not actively streaming video (keeps 100% Wi-Fi on active stream)
  useEffect(() => {
    if (matches.length === 0 || isActivelyStreamingRef.current) return;
    let cancelled = false;
    const queue = matches.slice(0, 6);
    const run = async () => {
      for (let i = 0; i < queue.length; i += 2) {
        if (cancelled || isActivelyStreamingRef.current) return;
        const batch = queue.slice(i, i + 2);
        await Promise.allSettled(
          batch.map((m) => {
            if (matchDetailCacheRef.current.has(m.id) || matchDetailInFlightRef.current.has(m.id)) {
              return Promise.resolve();
            }
            matchDetailInFlightRef.current.add(m.id);
            return fetchMatchDetailById(m.id, m.league).finally(() => {
              matchDetailInFlightRef.current.delete(m.id);
            });
          })
        );
      }
    };
    const timer = window.setTimeout(() => void run(), 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [matches, fetchMatchDetailById]);

  // Load live match stats, scorers, formations/lineups, and live standings (instant from cache, silent refresh for live games)
  useEffect(() => {
    if (!isMatchMode || !activeMatch?.id) return;
    let cancelled = false;
    const eventId = activeMatch.id;
    const cached = matchDetailCacheRef.current.get(eventId);
    if (cached) {
      setMatchDetail(cached);
      setMatchDetailLoading(false);
    }

    const loadDetails = async (silent: boolean) => {
      if (!silent) setMatchDetailLoading(true);
      const result = await fetchMatchDetailById(eventId, activeMatch.league);
      if (!cancelled) {
        if (result) setMatchDetail(result);
        setMatchDetailLoading(false);
      }
    };

    if (!cached || activeMatch.state === 'in') {
      void loadDetails(Boolean(cached));
    }

    const poll = window.setInterval(() => {
      if (
        activeMatch.state === 'in' &&
        !isActivelyStreamingRef.current &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        void loadDetails(true);
      }
    }, 20_000);

    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        activeMatch.state === 'in' &&
        !isActivelyStreamingRef.current
      ) {
        void loadDetails(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isMatchMode, activeMatch?.id, activeMatch?.state, activeMatch?.league, fetchMatchDetailById]);

  const activeServerUrlsKey = useMemo(
    () => activeServersList.map((s) => s.url).join('|'),
    [activeServersList]
  );

  // Honest byte-level server reachability probe:
  // - Only runs when the user actually opens the Server picker menu (so 100% of Wi-Fi stays focused on the live stream!)
  // - Never background-probes single-connection MAC IPTV hosts (prevents HTTP 461 slot lockouts)
  useEffect(() => {
    if (!showStage || activeServersList.length === 0) return;
    if (!serverMenuOpen && !serverSheetOpen) return;
    let cancelled = false;
    const now = Date.now();
    const toProbe: StreamServer[] = [];

    const immediateUpdates: Record<string, ServerProbeStatus> = {};
    for (const srv of activeServersList) {
      if (srv.kind === 'iframe') {
        immediateUpdates[srv.url] = 'online';
        continue;
      }
      const cached = probeClientCacheRef.current.get(srv.url);
      if (cached && now - cached.ts < 120_000) {
        immediateUpdates[srv.url] = cached.status;
        continue;
      }
      if (isSingleConnectionMacUrl(srv.url)) {
        continue;
      }
      immediateUpdates[srv.url] = 'checking';
      toProbe.push(srv);
    }

    if (Object.keys(immediateUpdates).length > 0) {
      setServerHealthMap((prev) => ({ ...prev, ...immediateUpdates }));
    }

    if (toProbe.length === 0) return;

    const runProbe = async () => {
      for (let i = 0; i < toProbe.length; i += 2) {
        if (cancelled) return;
        const batch = toProbe.slice(i, i + 2);
        await Promise.allSettled(
          batch.map(async (srv) => {
            const probeEndpoint = resolveProbeUrl(srv.url, apiBase);
            if (!probeEndpoint) return;
            try {
              const controller = new AbortController();
              const timer = window.setTimeout(() => controller.abort(), 5500);
              try {
                const res = await fetch(probeEndpoint, { signal: controller.signal });
                const data = res.ok
                  ? ((await res.json()) as {
                      ok?: boolean;
                      busy?: boolean;
                      videoCodec?: string | null;
                      localTranscoderAvailable?: boolean;
                    })
                  : { ok: false };

                if (data.busy) {
                  return;
                }
                const codecPlayable =
                  data.videoCodec !== 'hevc' ||
                  browserSupportsHevcMse() ||
                  Boolean(data.localTranscoderAvailable);
                const status: 'online' | 'offline' =
                  Boolean(data.ok) && codecPlayable ? 'online' : 'offline';
                probeClientCacheRef.current.set(srv.url, { ts: Date.now(), status });
                if (!cancelled) {
                  setServerHealthMap((prev) => ({ ...prev, [srv.url]: status }));
                }
              } finally {
                window.clearTimeout(timer);
              }
            } catch {
              probeClientCacheRef.current.set(srv.url, { ts: Date.now(), status: 'offline' });
              if (!cancelled) {
                setServerHealthMap((prev) => ({ ...prev, [srv.url]: 'offline' }));
              }
            }
          })
        );
      }
    };

    void runProbe();
    return () => {
      cancelled = true;
    };
  }, [showStage, activeEntityKey, activeServerUrlsKey, apiBase, serverMenuOpen, serverSheetOpen]);

  // Capture exact last rendered video frame into a backing canvas right when stalling/stopping/reconnecting.
  // Uses live <video> if its decoded frame is fresh, otherwise falls back to the continuous ~120ms GPU mirror
  // so it NEVER falls back to an older frame from 10s earlier when MSE drains and readyState drops below 2.
  const captureFrozenFrame = useCallback((force = false) => {
    // Smart TV browsers (Samsung Tizen / WebOS) use a zero-copy hardware video plane:
    // NEVER call ctx.drawImage(video) on them or the hardware video layer blanks out.
    if (isSmartTvBrowser) {
      setIsBufferingOverFrame(true);
      return false;
    }
    const video = videoRef.current;
    const canvas = frozenFrameCanvasRef.current;
    if (!canvas) return false;

    const mirror = liveMirrorCanvasRef.current;
    const mirrorTime = lastMirroredMediaTimeRef.current;
    const hasFreshVideo = Boolean(
      video &&
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        video.readyState >= 2 &&
        (mirrorTime < 0 || video.currentTime >= mirrorTime - 0.12)
    );

    if (hasFreshVideo && video) {
      const cur = video.currentTime;
      if (!force && lastCapturedTimeRef.current >= 0 && Math.abs(cur - lastCapturedTimeRef.current) < 0.02) {
        setIsBufferingOverFrame(true);
        return true;
      }
      try {
        if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
        if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        lastCapturedTimeRef.current = cur;
        setHasFrozenFrame(true);
        setIsBufferingOverFrame(true);
        return true;
      } catch {
        // Fall through to mirror canvas
      }
    }

    if (mirror && mirror.width > 0 && mirror.height > 0 && mirrorTime >= 0) {
      try {
        if (canvas.width !== mirror.width) canvas.width = mirror.width;
        if (canvas.height !== mirror.height) canvas.height = mirror.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(mirror, 0, 0, canvas.width, canvas.height);
        lastCapturedTimeRef.current = mirrorTime;
        setHasFrozenFrame(true);
        setIsBufferingOverFrame(true);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }, [isSmartTvBrowser]);

  // Attach VLC-grade MPEG-TS / HLS Light / local H.264 transcode / native video stream only when stage is active
  useEffect(() => {
    engineActiveRef.current = false;
    const switchedChannel = lastStreamEntityKeyRef.current !== activeEntityKey;
    lastStreamEntityKeyRef.current = activeEntityKey;

    const resetFreezeSurfaces = () => {
      lastPresentedTimeRef.current = -1;
      lastCapturedTimeRef.current = -1;
      lastMirroredMediaTimeRef.current = -1;
      stallAnchorTimeRef.current = null;
      if (frozenFrameCanvasRef.current) {
        frozenFrameCanvasRef.current.width = 0;
        frozenFrameCanvasRef.current.height = 0;
      }
      if (liveMirrorCanvasRef.current) {
        liveMirrorCanvasRef.current.width = 0;
        liveMirrorCanvasRef.current.height = 0;
      }
      setHasFrozenFrame(false);
      setIsBufferingOverFrame(false);
    };

    if (switchedChannel) {
      resetFreezeSurfaces();
    }

    const destroyEngines = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // Ignore
        }
        hlsRef.current = null;
      }
      if (mpegtsRef.current) {
        try {
          mpegtsRef.current.pause();
          mpegtsRef.current.unload();
          mpegtsRef.current.detachMediaElement();
          mpegtsRef.current.destroy();
        } catch {
          // Ignore
        }
        mpegtsRef.current = null;
      }
    };

    destroyEngines();

    if (!showStage || !activeServer || !activeEntityKey) {
      setHasVideoFrame(false);
      resetFreezeSurfaces();
      setSwitchingServerLabel(null);
      setPlayerState('error');
      const v = videoRef.current;
      if (v) {
        v.removeAttribute('src');
        v.load();
      }
      return;
    }

    const activeChannelTitle =
      isMatchMode && activeMatch
        ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
        : activeChannel?.name || activeEntityKey;

    streamDiagnostics.setActiveStream({
      channelName: activeChannelTitle,
      serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
      url: activeServer.url,
      engine: activeServer.kind,
    });

    if (activeServer.kind === 'iframe') {
      setHasVideoFrame(true);
      resetFreezeSurfaces();
      setSwitchingServerLabel(null);
      setPlayerState('playing');
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    userPausedRef.current = false;
    manualBehindLiveRef.current = false;
    engineActiveRef.current = true;
    isActivelyStreamingRef.current = true;
    setIsAtLiveEdge(true);
    setCanRewind(false);
    setSeekFeedback(null);
    setHasVideoFrame(false);
    setPlayerState('loading');
    video.muted = mutedRef.current;
    video.volume = volumeRef.current;

    let cancelled = false;
    let frameCheckTimer: number | null = null;
    let fallbackDelayTimer: number | null = null;
    let liveWatchdogTimer: number | null = null;
    let tvWaitingOverlayTimer: number | null = null;
    let mirrorIntervalTimer: number | null = null;
    let mirrorRvfcHandle: number | null = null;
    let frameConfirmed = false;
    let nativeCleanup: (() => void) | null = null;
    let triedNoWorker = false;
    let triedHlsNoWorker = false;
    let triedTranscode = false;
    let triedM3u8 = false;
    let triedNativeHls = false;
    let triedDirectFallback = false;

    // Continuous low-cost GPU live frame mirror (~120ms cadence) so when a stream stalls/drops,
    // the frozen frame is guaranteed to match the EXACT last played frame (never a 10s-old frame).
    // Disabled on Smart TV browsers (Samsung Tizen / WebOS) to keep hardware AVPlay zero-copy intact.
    let lastMirrorWallMs = 0;
    const mirrorCurrentVideoFrame = () => {
      if (isSmartTvBrowser || cancelled || !video || video.paused || video.readyState < 2) return;
      if (video.videoWidth <= 0 || video.videoHeight <= 0) return;
      const cur = video.currentTime;
      if (!Number.isFinite(cur) || cur <= lastMirroredMediaTimeRef.current + 0.02) return;
      const now = performance.now();
      if (now - lastMirrorWallMs < 120) return;
      lastMirrorWallMs = now;
      try {
        let mirror = liveMirrorCanvasRef.current;
        if (!mirror) {
          mirror = document.createElement('canvas');
          liveMirrorCanvasRef.current = mirror;
        }
        const scale = video.videoWidth > 1280 ? 1280 / video.videoWidth : 1;
        const targetW = Math.max(1, Math.round(video.videoWidth * scale));
        const targetH = Math.max(1, Math.round(video.videoHeight * scale));
        if (mirror.width !== targetW) mirror.width = targetW;
        if (mirror.height !== targetH) mirror.height = targetH;
        const ctx = mirror.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, targetW, targetH);
        lastMirroredMediaTimeRef.current = cur;
      } catch {
        // Ignore cross-origin tainted frame error
      }
    };

    // Pure native video playback (like VLC): never run per-frame requestVideoFrameCallback canvas copies
    // that force 60fps GPU-to-2D-canvas readbacks during live playback.
    void mirrorCurrentVideoFrame;

    const parsedActiveServer = splitStreamUrlWithHeaders(activeServer.url);
    const rawDirectUrl = parsedActiveServer.url;
    const requiresCustomHeaders = Boolean(
      parsedActiveServer.referer || parsedActiveServer.userAgent
    );

    // Lightweight diagnostic probe when a proxy stream fails before first frame so Error Info shows exact upstream status/cause
    const probeProxyFailureDetail = (targetUrl: string, fallbackCode: string, fallbackDetail: string) => {
      if (!targetUrl.includes('/api/koora/proxy')) {
        streamDiagnostics.record({
          level: 'error',
          channelName: activeChannelTitle,
          serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
          engine: 'mpegts',
          code: fallbackCode,
          detail: fallbackDetail,
          url: targetUrl,
        });
        return;
      }
      const ac = new AbortController();
      const abortTimer = window.setTimeout(() => ac.abort(), 3200);
      void fetch(targetUrl, { method: 'GET', signal: ac.signal })
        .then(async (res) => {
          const proxyErr = res.headers.get('x-koora-proxy-error') || undefined;
          const upstreamStatus = res.headers.get('x-koora-upstream-status') || undefined;
          const transport = res.headers.get('x-koora-transport') || undefined;
          let detail = fallbackDetail;
          let payloadHint = '';
          if (!res.ok) {
            try {
              const text = (await res.text()).slice(0, 260);
              const parsed = JSON.parse(text) as { detail?: string; error?: string };
              if (parsed?.detail) detail = parsed.detail;
              else if (parsed?.error) detail = parsed.error;
              else detail = text || detail;
            } catch {
              // Keep fallback detail
            }
          } else {
            const contentType = res.headers.get('content-type') || 'unknown content-type';
            try {
              const reader = res.body?.getReader();
              if (reader) {
                const first = await reader.read();
                const bytes = first.value ? Array.from(first.value.slice(0, 16)) : [];
                const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');
                const ascii = bytes.map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
                const isHls = ascii.includes('#EXTM3U');
                const isTs = bytes.length > 0 && bytes[0] === 0x47;
                const isHtml = ascii.toLowerCase().includes('<!doctype') || ascii.toLowerCase().includes('<html');
                payloadHint = `content-type=${contentType}; payload=${isHls ? 'HLS' : isTs ? 'MPEG-TS-like' : isHtml ? 'HTML' : 'unknown'}; first-bytes=${hex}`;
                await reader.cancel().catch(() => {});
              } else {
                payloadHint = `content-type=${contentType}; response body unavailable`;
              }
            } catch (probeError) {
              payloadHint = `content-type=${contentType}; payload probe failed: ${probeError instanceof Error ? probeError.message : String(probeError)}`;
            }
          }
          ac.abort();
          const diagnosticDetail = [detail, transport ? `transport=${transport}` : '', payloadHint].filter(Boolean).join(' | ');
          streamDiagnostics.record({
            level: 'error',
            channelName: activeChannelTitle,
            serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
            engine: 'mpegts',
            code: fallbackCode,
            detail: diagnosticDetail,
            httpStatus: upstreamStatus ? Number(upstreamStatus) || res.status : res.status,
            proxyError: proxyErr,
            url: targetUrl,
          });
        })
        .catch(() => {
          streamDiagnostics.record({
            level: 'error',
            channelName: activeChannelTitle,
            serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
            engine: 'mpegts',
            code: fallbackCode,
            detail: fallbackDetail,
            url: targetUrl,
          });
        })
        .finally(() => {
          window.clearTimeout(abortTimer);
        });
    };

    const clearTimers = () => {
      if (frameCheckTimer !== null) {
        window.clearTimeout(frameCheckTimer);
        frameCheckTimer = null;
      }
      if (fallbackDelayTimer !== null) {
        window.clearTimeout(fallbackDelayTimer);
        fallbackDelayTimer = null;
      }
    };

    const clearWatchdog = () => {
      if (liveWatchdogTimer !== null) {
        window.clearInterval(liveWatchdogTimer);
        liveWatchdogTimer = null;
      }
      if (tvWaitingOverlayTimer !== null) {
        window.clearTimeout(tvWaitingOverlayTimer);
        tvWaitingOverlayTimer = null;
      }
    };

    const loopDetector = loopDetectorRef.current!;
    const smartRefresh = smartRefreshRef.current!;
    loopDetector.reset();
    if (switchedChannel) {
      smartRefresh.reset();
    }

    // Smart Background Refresh:
    // - Never touches healthy streams.
    // - Only fires on genuine stalls, EOF drops, fatal errors, or detected ~30s IPTV ring-buffer loops.
    // - Uses bounded backoff + fresh session nonce + frozen last frame so recovery is seamless.
    const triggerSmartRefresh = (
      reason: 'dead_stall' | 'loop_detected' | 'stream_ended' | 'fatal_error'
    ) => {
      if (cancelled || userPausedRef.current || manualBehindLiveRef.current) return;
      const hasBackups = activeServersRef.current.length > 1;
      const decision = smartRefresh.decide(reason, hasBackups);
      if (decision.action === 'none') return;
      if (decision.action === 'failover') {
        captureFrozenFrame(true);
        failOrAutoAdvance();
        return;
      }
      lastLiveAutoReconnectRef.current = Date.now();
      captureFrozenFrame(true);
      streamDiagnostics.record({
        level: 'warn',
        channelName: activeChannelTitle,
        serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
        engine: 'smart-refresh',
        code: `smart_refresh:${reason}`,
        detail: `Background recovery triggered (${reason}) after ${decision.backoffMs}ms`,
        url: activeServer.url,
      });
      if (decision.backoffMs > 0) {
        if (fallbackDelayTimer !== null) window.clearTimeout(fallbackDelayTimer);
        fallbackDelayTimer = window.setTimeout(() => {
          if (!cancelled && !userPausedRef.current) {
            captureFrozenFrame(true);
            setReloadNonce((n) => n + 1);
          }
        }, decision.backoffMs);
      } else {
        setReloadNonce((n) => n + 1);
      }
    };

    const markActiveUrlHealth = (status: 'online' | 'offline') => {
      probeClientCacheRef.current.set(activeServer.url, { ts: Date.now(), status });
      setServerHealthMap((prev) =>
        prev[activeServer.url] === status ? prev : { ...prev, [activeServer.url]: status }
      );
    };

    const isMacStream = isSingleConnectionMacUrl(activeServer.url);
    const localBackendReady = hasLocalBackend(apiBase);
    const hevcMseSupported = browserSupportsHevcMse();
    const m3u8Variant = buildM3u8VariantUrl(activeServer.url);

    const failOrAutoAdvance = () => {
      if (cancelled) return;
      clearTimers();
      engineActiveRef.current = false;
      isActivelyStreamingRef.current = false;
      destroyEngines();
      markActiveUrlHealth('offline');
      if (!manualServerLockRef.current) {
        const attemptKey = `${activeEntityKey}:${activeServer.id}`;
        autoTriedRef.current.add(attemptKey);
        const nextIdx = activeServersRef.current.findIndex(
          (srv, idx) =>
            idx !== safeServerIdx && !autoTriedRef.current.has(`${activeEntityKey}:${srv.id}`)
        );
        if (nextIdx >= 0) {
          const nextSrv = activeServersRef.current[nextIdx];
          setSwitchingServerLabel(`Switching to ${nextSrv?.label || `Server ${nextIdx + 1}`}...`);
          setPlayerState('loading');
          const advance = () => {
            if (cancelled) return;
            setServerIdx(nextIdx);
            persistServerForChannel(activeEntityKey, nextIdx);
          };
          fallbackDelayTimer = window.setTimeout(advance, isMacStream ? 420 : 280);
          return;
        }
      }
      setSwitchingServerLabel(null);
      setHasVideoFrame(false);
      setPlayerState('error');
      streamDiagnostics.record({
        level: 'error',
        channelName: activeChannelTitle,
        serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
        engine: 'player',
        code: 'playback_failed',
        detail: 'All playback routes failed for this server. Tap Copy Error to inspect upstream/decoder cause.',
        url: activeServer.url,
      });
    };

    // Keep the Live dot BRIGHT RED on entry and throughout our 2–5s safety delay cushion (grays out ONLY when paused or >12s behind live!)
    const syncLiveBufferIndicators = () => {
      if (cancelled || !video) return;
      let start = 0;
      let end = 0;
      let valid = false;
      if (video.seekable && video.seekable.length > 0) {
        start = video.seekable.start(0);
        end = video.seekable.end(video.seekable.length - 1);
        valid = Number.isFinite(start) && Number.isFinite(end) && end > start;
      } else if (video.buffered && video.buffered.length > 0) {
        start = video.buffered.start(0);
        end = video.buffered.end(video.buffered.length - 1);
        valid = Number.isFinite(start) && Number.isFinite(end) && end > start;
      }
      if (!valid) {
        if (!userPausedRef.current && !manualBehindLiveRef.current) {
          setIsAtLiveEdge(true);
        }
        return;
      }
      const hlsSyncPos =
        hlsRef.current &&
        typeof hlsRef.current.liveSyncPosition === 'number' &&
        Number.isFinite(hlsRef.current.liveSyncPosition)
          ? hlsRef.current.liveSyncPosition
          : null;
      const liveTarget = hlsSyncPos !== null ? Math.min(end, hlsSyncPos) : end;
      const lag = Math.max(0, liveTarget - video.currentTime);
      setCanRewind(video.currentTime - start >= 1.2);
      if (userPausedRef.current) {
        setIsAtLiveEdge(false);
        return;
      }
      if (manualBehindLiveRef.current) {
        if (lag <= 12.0) {
          manualBehindLiveRef.current = false;
          setIsAtLiveEdge(true);
        } else {
          setIsAtLiveEdge(false);
        }
      } else {
        setIsAtLiveEdge(lag <= 14.0);
      }
    };

    // Pure VLC-style linear playback:
    // NEVER seek or flush the decoder during healthy live playback — play sequentially from the buffer!
    // Only bridge a genuine unbuffered hole when the watchdog confirms playback is actually stuck.
    const bridgeBrokenBufferHole = () => {
      if (cancelled || !video.buffered || video.buffered.length <= 1) return false;
      const cur = video.currentTime;
      const bCount = video.buffered.length;
      const bEnd = video.buffered.end(bCount - 1);
      for (let i = 0; i < bCount - 1; i += 1) {
        const rangeEnd = video.buffered.end(i);
        const nextStart = video.buffered.start(i + 1);
        if (cur >= rangeEnd - 0.4 && nextStart > rangeEnd + 0.05) {
          try {
            video.currentTime = Math.min(bEnd - 0.5, nextStart + 0.1);
            return true;
          } catch {
            return false;
          }
        }
      }
      return false;
    };

    const restoreContinuityAnchorIfJumped = () => {
      // Smart TV hardware MSE decoders blink/shake when live playback is seeked backward after a micro-stall
      if (isSmartTvBrowser) {
        stallAnchorTimeRef.current = null;
        return false;
      }
      const anchor = stallAnchorTimeRef.current;
      if (anchor === null || cancelled || userPausedRef.current || manualBehindLiveRef.current) {
        return false;
      }
      if (video.readyState < 2 || !Number.isFinite(video.currentTime)) return false;
      const cur = video.currentTime;
      if (cur - anchor > 2.5) {
        // Player jumped ahead after a stall — check if the exact stopped point is still buffered/seekable and restore it!
        let anchorAvailable = false;
        try {
          if (video.buffered) {
            for (let i = 0; i < video.buffered.length; i += 1) {
              if (anchor >= video.buffered.start(i) - 0.15 && anchor <= video.buffered.end(i) - 0.15) {
                anchorAvailable = true;
                break;
              }
            }
          }
          if (!anchorAvailable && video.seekable && video.seekable.length > 0) {
            const sStart = video.seekable.start(0);
            const sEnd = video.seekable.end(video.seekable.length - 1);
            if (anchor >= sStart + 0.2 && anchor <= sEnd - 0.2) {
              anchorAvailable = true;
            }
          }
        } catch {
          anchorAvailable = false;
        }
        stallAnchorTimeRef.current = null;
        if (anchorAvailable) {
          try {
            video.currentTime = anchor + 0.04;
            streamDiagnostics.record({
              level: 'info',
              channelName: activeChannelTitle,
              serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
              engine: 'continuity',
              code: 'continuity_anchor_restored',
              detail: `Prevented ${(cur - anchor).toFixed(1)}s scene jump; resumed from ${anchor.toFixed(2)}s`,
              url: activeServer.url,
            });
            return true;
          } catch {
            // Ignore seek failure
          }
        }
      } else if (cur >= anchor + 0.15) {
        stallAnchorTimeRef.current = null;
      }
      return false;
    };

    const clearFrozenOverlayIfAdvancing = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
        lastPresentedTimeRef.current = video.currentTime;
        lastCapturedTimeRef.current = -1;
        setHasVideoFrame(true);
        setHasFrozenFrame(false);
        setIsBufferingOverFrame(false);
      }
    };

    const onFrameReady = () => {
      if (cancelled) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        const wasConfirmed = frameConfirmed;
        frameConfirmed = true;
        clearTimers();
        markActiveUrlHealth('online');
        streamDiagnostics.clearErrorBadge();
        setSwitchingServerLabel(null);
        restoreContinuityAnchorIfJumped();
        clearFrozenOverlayIfAdvancing();
        mirrorCurrentVideoFrame();
        if (!wasConfirmed && !userPausedRef.current && !volumeOpen) {
          setControlsVisible(false);
        }
        syncLiveBufferIndicators();
      }
    };

    const onTimeUpdate = () => {
      if (cancelled) return;
      const cur = video.currentTime;
      const moved =
        lastPresentedTimeRef.current < 0 || Math.abs(cur - lastPresentedTimeRef.current) >= 0.03;
      if (moved && video.videoWidth > 0 && video.readyState >= 2) {
        if (restoreContinuityAnchorIfJumped()) {
          return;
        }
        lastPresentedTimeRef.current = cur;
        if (!frameConfirmed && cur > 0) {
          frameConfirmed = true;
          clearTimers();
          markActiveUrlHealth('online');
          streamDiagnostics.clearErrorBadge();
          setSwitchingServerLabel(null);
        }
        lastCapturedTimeRef.current = -1;
        if (tvWaitingOverlayTimer !== null) {
          window.clearTimeout(tvWaitingOverlayTimer);
          tvWaitingOverlayTimer = null;
        }
        setHasVideoFrame(true);
        setHasFrozenFrame(false);
        setIsBufferingOverFrame(false);
      }
      syncLiveBufferIndicators();
    };

    const onVideoWaiting = () => {
      if (cancelled || !frameConfirmed || userPausedRef.current) return;
      if (isSmartTvBrowser) {
        // Debounce waiting indicator on Smart TV browsers so brief <1.8s HLS segment transitions
        // never mount/unmount overlays over Tizen's hardware video plane (eliminating flicker/blinking).
        if (tvWaitingOverlayTimer === null) {
          tvWaitingOverlayTimer = window.setTimeout(() => {
            tvWaitingOverlayTimer = null;
            if (!cancelled && !userPausedRef.current && video.readyState < 3) {
              setIsBufferingOverFrame(true);
            }
          }, 1800);
        }
        return;
      }
      if (stallAnchorTimeRef.current === null) {
        const bestTime = Math.max(
          Number.isFinite(video.currentTime) ? video.currentTime : 0,
          lastMirroredMediaTimeRef.current
        );
        if (bestTime > 0.2) {
          stallAnchorTimeRef.current = bestTime;
        }
      }
      captureFrozenFrame(true);
      setIsBufferingOverFrame(true);
    };

    const tryAutoPlay = (timeoutMs = 11000) => {
      armPatientHealthCheck(timeoutMs);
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
              if (!cancelled) {
                userPausedRef.current = true;
                setPlayerState('paused');
              }
            }
          );
        }
      );
    };

    const startHlsEngine = async (hlsTargetUrl: string, enableWorker = true): Promise<boolean> => {
      if (cancelled) return false;
      try {
        const Hls = await loadHlsLight();
        if (cancelled) return false;
        if (Hls.isSupported()) {
          destroyEngines();
          const hls = new Hls({
            ...getHlsProfileConfig('live-sports'),
            ...(isSmartTvBrowser
              ? {
                  // Calmer live edge + deeper buffer on Smart TV browsers to prevent micro-stutter & decoder resets
                  lowLatencyMode: false,
                  liveSyncDurationCount: 4,
                  liveMaxLatencyDurationCount: 10,
                  maxBufferLength: 24,
                  maxMaxBufferLength: 36,
                  backBufferLength: 10,
                  nudgeMaxRetry: 8,
                }
              : {}),
            enableWorker,
          });
          hlsRef.current = hls;
          armPatientHealthCheck(13500);
          hls.loadSource(hlsTargetUrl);
          hls.attachMedia(video);

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            tryAutoPlay(12500);
          });

          let mediaRetries = 0;
          let networkRetries = 0;
          let triedTsFromHls = false;
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (!data.fatal || cancelled) return;
            const resp = (data as {
              response?: { code?: number; text?: string };
              networkDetails?: XMLHttpRequest;
              frag?: { url?: string };
              url?: string;
              error?: Error;
              reason?: string;
            });
            const httpCode = Number(resp.response?.code || 0);
            let proxyHeaderErr: string | undefined;
            try {
              proxyHeaderErr =
                resp.networkDetails?.getResponseHeader?.('X-Koora-Proxy-Error') || undefined;
            } catch {
              proxyHeaderErr = undefined;
            }
            const errSuffix = resp.error?.message
              ? ` (${resp.error.message})`
              : resp.reason
                ? ` (${resp.reason})`
                : '';
            streamDiagnostics.record({
              level: frameConfirmed ? 'warn' : 'error',
              channelName: activeChannelTitle,
              serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
              engine: enableWorker ? 'hls' : 'hls-inline',
              code: `hls:${String(data.type)}:${String(data.details)}`,
              detail: `${data.details || 'HLS error'}${errSuffix}${!enableWorker ? ' (inline mode)' : ''}`,
              httpStatus: httpCode > 0 ? httpCode : undefined,
              proxyError: proxyHeaderErr,
              url: resp.url || resp.frag?.url || hlsTargetUrl,
            });
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 3) {
              mediaRetries += 1;
              hls.recoverMediaError();
              return;
            }
            // Continue from the exact next unloaded segment on transient drops so NO scene is skipped!
            // Only jump to live edge (-1) when the server confirms the old segment expired (404 / 410).
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && frameConfirmed && networkRetries < 3) {
              networkRetries += 1;
              const segmentExpired = httpCode === 404 || httpCode === 410;
              try {
                if (segmentExpired) {
                  hls.startLoad(-1);
                } else {
                  hls.startLoad();
                }
              } catch {
                // Fall through
              }
              return;
            }
            if (!frameConfirmed && enableWorker && !triedHlsNoWorker) {
              triedHlsNoWorker = true;
              void startHlsEngine(hlsTargetUrl, false).then((ok) => {
                if (!ok && !cancelled) failOrAutoAdvance();
              });
              return;
            }
            if (
              !frameConfirmed &&
              !triedDirectFallback &&
              !requiresCustomHeaders &&
              hlsTargetUrl !== rawDirectUrl &&
              rawDirectUrl.startsWith('https://')
            ) {
              triedDirectFallback = true;
              void startHlsEngine(rawDirectUrl, true).then((ok) => {
                if (!ok && !cancelled) failOrAutoAdvance();
              });
              return;
            }
            if (!frameConfirmed && !triedTsFromHls && data.details === 'manifestParsingError') {
              triedTsFromHls = true;
              void startMpegTsEngine(
                resolvePlayableHlsUrl(activeServer.url, apiBase, {
                  cacheBust: smartRefresh.nextSessionNonce(),
                  userAgent: trCompatibleUserAgent,
                }),
                true
              ).then((ok) => {
                if (!ok && !cancelled) {
                  failOrAutoAdvance();
                }
              });
              return;
            }
            if (!frameConfirmed && !triedNativeHls && video.canPlayType('application/vnd.apple.mpegurl')) {
              triedNativeHls = true;
              destroyEngines();
              video.src = hlsTargetUrl;
              armPatientHealthCheck(9000);
              video.load();
              tryAutoPlay(9000);
              return;
            }
            if (frameConfirmed && !userPausedRef.current && !manualBehindLiveRef.current) {
              triggerSmartRefresh('fatal_error');
              return;
            }
            failOrAutoAdvance();
          });
          return true;
        }
      } catch (err) {
        streamDiagnostics.record({
          level: 'error',
          channelName: activeChannelTitle,
          serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
          engine: 'hls',
          code: 'hls_init_exception',
          detail: err instanceof Error ? err.message : String(err),
          url: hlsTargetUrl,
        });
      }
      return false;
    };

    const runTsFallbackChain = (reason: string) => {
      if (cancelled || frameConfirmed) return;
      destroyEngines();
      streamDiagnostics.record({
        level: 'warn',
        channelName: activeChannelTitle,
        serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
        engine: 'mpegts',
        code: 'mpegts_fallback',
        detail: `MPEG-TS fallback route failed or timed out: ${reason}`,
        url: activeServer.url,
      });
      const lowReason = reason.toLowerCase();
      const isFormatUnsupported =
        lowReason.includes('formatunsupported') ||
        lowReason.includes('non mpeg-ts') ||
        lowReason.includes('unsupported media');
      const likelyCodecReject =
        !isFormatUnsupported &&
        (lowReason.includes('mse') ||
          lowReason.includes('codec') ||
          lowReason.includes('media') ||
          lowReason.includes('demux') ||
          !hevcMseSupported);

      // 1. If desktop lacks HEVC MSE decode (or MSE rejected the stream), switch to local H.264+AAC transcode relay
      if (!triedTranscode && localBackendReady && !getNativeAndroidStreamProxyOrigin() && likelyCodecReject) {
        triedTranscode = true;
        const transcodeUrl = resolvePlayableHlsUrl(activeServer.url, apiBase, {
          transcodeH264: true,
          cacheBust: smartRefresh.nextSessionNonce(),
        });
        fallbackDelayTimer = window.setTimeout(() => {
          if (cancelled || frameConfirmed) return;
          void startMpegTsEngine(transcodeUrl, false).then((ok) => {
            if (!ok && !cancelled) runTsFallbackChain('transcode_init_failed');
          });
        }, isMacStream ? 300 : 80);
        return;
      }

      // 2. If worker mode failed before any frame (and payload wasn't an outright non-TS format error), retry inline without Blob Worker
      if (!isFormatUnsupported && !triedNoWorker && !triedTranscode) {
        triedNoWorker = true;
        fallbackDelayTimer = window.setTimeout(() => {
          if (cancelled || frameConfirmed) return;
          void startMpegTsEngine(
            resolvePlayableHlsUrl(activeServer.url, apiBase, {
              cacheBust: smartRefresh.nextSessionNonce(),
            }),
            false
          ).then((ok) => {
            if (!ok && !cancelled) runTsFallbackChain('inline_worker_failed');
          });
        }, isMacStream ? 300 : 80);
        return;
      }

      // 3. If raw TS still stalled and provider supports extension=m3u8 HLS segments, try HLS fallback
      if (!triedM3u8 && m3u8Variant) {
        triedM3u8 = true;
        const hlsUrl = resolvePlayableHlsUrl(m3u8Variant, apiBase, {
          cacheBust: smartRefresh.nextSessionNonce(),
        });
        fallbackDelayTimer = window.setTimeout(() => {
          if (cancelled || frameConfirmed) return;
          void startHlsEngine(hlsUrl).then((ok) => {
            if (!ok && !cancelled) {
              if (!triedNativeHls && video.canPlayType('application/vnd.apple.mpegurl')) {
                triedNativeHls = true;
                video.src = hlsUrl;
                armPatientHealthCheck(9000);
                video.load();
                tryAutoPlay(9000);
              } else {
                failOrAutoAdvance();
              }
            }
          });
        }, isMacStream ? 260 : 80);
        return;
      }

      failOrAutoAdvance();
    };

    function armPatientHealthCheck(timeoutMs = 11500) {
      if (frameCheckTimer !== null) {
        window.clearTimeout(frameCheckTimer);
        frameCheckTimer = null;
      }
      if (frameConfirmed) return;
      frameCheckTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (video && video.videoWidth > 0 && video.videoHeight > 0) {
          frameConfirmed = true;
          markActiveUrlHealth('online');
          setSwitchingServerLabel(null);
          setHasVideoFrame(true);
        } else if (isTsStream && (!triedTranscode || !triedM3u8)) {
          streamDiagnostics.record({
            level: 'error',
            channelName: activeChannelTitle,
            serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
            engine: 'mpegts',
            code: 'mpegts_no_video_frame',
            detail: `No decoded video frame within ${timeoutMs}ms; worker=${!triedNoWorker ? 'initial' : 'inline'}, transcode-tried=${triedTranscode}, m3u8-tried=${triedM3u8}`,
            url: activeServer.url,
          });
          runTsFallbackChain('timeout_no_video_frame');
        } else {
          failOrAutoAdvance();
        }
      }, timeoutMs);
    }

    const startMpegTsEngine = async (targetUrl: string, useWorker: boolean): Promise<boolean> => {
      if (cancelled) return false;
      try {
        const mpegts = await loadMpegTs();
        if (cancelled) return false;
        if (!mpegts.isSupported()) {
          streamDiagnostics.record({
            level: 'error',
            channelName: activeChannelTitle,
            serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
            engine: 'mpegts',
            code: 'mpegts_not_supported',
            detail: 'mpegts.js reports Media Source Extensions are unsupported in this WebView.',
            url: targetUrl,
          });
          return false;
        }
        destroyEngines();
        const isAndroidNative = Boolean(getNativeAndroidStreamProxyOrigin());
        const effectiveWorker = isAndroidNative ? false : useWorker;
        const player = mpegts.createPlayer(
          {
            type: 'mpegts',
            isLive: true,
            cors: true,
            url: targetUrl,
          },
          {
            enableWorker: effectiveWorker,
            ...getMpegTsProfileConfig('live-sports', isAndroidNative),
          }
        );
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        const getBufferedRemainingSec = () => {
          try {
            if (!video.buffered || video.buffered.length === 0) return 0;
            const end = video.buffered.end(video.buffered.length - 1);
            return Math.max(0, end - video.currentTime);
          } catch {
            return 0;
          }
        };
        const deferRefreshUntilBufferDrains = (reason: 'stream_ended' | 'fatal_error') => {
          const remaining = getBufferedRemainingSec();
          if (remaining > 0.75) {
            // Play every remaining buffered frame right down to the exact millisecond before reconnecting!
            const waitMs = Math.min(8000, Math.floor((remaining - 0.35) * 1000));
            window.setTimeout(() => {
              if (cancelled || mpegtsRef.current !== player || userPausedRef.current) return;
              triggerSmartRefresh(reason);
            }, waitMs);
            return;
          }
          triggerSmartRefresh(reason);
        };
        let handledInstanceError = false;
        player.on(mpegts.Events.ERROR, (errType, errDetail) => {
          if (cancelled || handledInstanceError || mpegtsRef.current !== player) return;
          handledInstanceError = true;
          const reason = `${String(errType || '')}:${String(errDetail || '')}`;
          if (!frameConfirmed) {
            probeProxyFailureDetail(targetUrl, `mpegts:${reason}`, `MPEG-TS boot failed (${reason})`);
          } else {
            streamDiagnostics.record({
              level: 'warn',
              channelName: activeChannelTitle,
              serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
              engine: 'mpegts',
              code: `mpegts:${reason}`,
              detail: `Live MPEG-TS interrupted (${reason})`,
              url: targetUrl,
            });
          }
          // Defer teardown/fallback off mpegts.js's internal emit call stack so destroy() never nulls _emitter mid-dispatch!
          window.setTimeout(() => {
            if (cancelled || mpegtsRef.current !== player) return;
            if (frameConfirmed && !userPausedRef.current) {
              deferRefreshUntilBufferDrains('fatal_error');
              return;
            }
            runTsFallbackChain(reason);
          }, 0);
        });
        player.on(mpegts.Events.LOADING_COMPLETE, () => {
          if (cancelled || handledInstanceError || mpegtsRef.current !== player || !frameConfirmed || userPausedRef.current) {
            return;
          }
          handledInstanceError = true;
          window.setTimeout(() => {
            if (cancelled || mpegtsRef.current !== player) return;
            deferRefreshUntilBufferDrains('stream_ended');
          }, 0);
        });
        player.load();
        const waitMs =
          !triedTranscode && localBackendReady && !hevcMseSupported && !isAndroidNative
            ? 6500
            : 12000;
        tryAutoPlay(waitMs);
        return true;
      } catch (error) {
        streamDiagnostics.record({
          level: 'error',
          channelName: activeChannelTitle,
          serverLabel: activeServer.label || `Server ${safeServerIdx + 1}`,
          engine: 'mpegts',
          code: 'mpegts_init_exception',
          detail: error instanceof Error ? error.message : String(error),
          url: targetUrl,
        });
        return false;
      }
    };

    // Pure passthrough playback (like VLC): no periodic 1.5s canvas-sampling watchdog or
    // forced mid-stream refreshes — let mpegts.js / hls.js stream continuously untouched.
    void loopDetector;

    video.addEventListener('loadeddata', onFrameReady);
    video.addEventListener('resize', onFrameReady);
    video.addEventListener('playing', onFrameReady);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('waiting', onVideoWaiting);
    video.addEventListener('stalled', onVideoWaiting);
    video.addEventListener('seeked', syncLiveBufferIndicators);

    const isTurkishPlaylistChannel = activeChannel?.id.startsWith('tr-') === true;
    const trCompatibleUserAgent = isTurkishPlaylistChannel
      ? 'VLC/3.0.20 LibVLC/3.0.20'
      : undefined;
    const playableUrl = resolvePlayableHlsUrl(activeServer.url, apiBase, {
      cacheBust: reloadNonce > 0 ? smartRefresh.nextSessionNonce() : undefined,
      userAgent: trCompatibleUserAgent,
    });
    const baseStreamUrlLow = splitStreamUrlWithHeaders(activeServer.url).url.toLowerCase();
    // The bundled TR provider endpoints are opaque URLs that return non-HLS media (the diagnostics show HTTP 200 without #EXTM3U). Use the same MPEG-TS player path as the working TV channels first.
    const isTsStream =
      isLikelyMpegTsStream(activeServer.url) || activeChannel?.id.startsWith('tr-') === true;
    const isHlsUrl =
      !isTsStream &&
      (baseStreamUrlLow.includes('.m3u8') ||
        baseStreamUrlLow.includes('.m3u') ||
        baseStreamUrlLow.includes('playlist') ||
        baseStreamUrlLow.includes('manifest') ||
        baseStreamUrlLow.includes('chunklist') ||
        baseStreamUrlLow.includes('master'));

    const bootPlayback = async () => {
      const isAndroidNative = Boolean(getNativeAndroidStreamProxyOrigin());
      if (isTsStream) {
        if (
          !hevcMseSupported &&
          isAndroidNative &&
          !manualServerLockRef.current &&
          /hevc/i.test(activeServer.label) &&
          activeServersRef.current.some((s) => s.id !== activeServer.id && !/hevc/i.test(s.label))
        ) {
          failOrAutoAdvance();
          return;
        }
        const started = await startMpegTsEngine(playableUrl, !isAndroidNative);
        if (started || cancelled) return;
        runTsFallbackChain('worker_boot_failed');
        return;
      }

      // Many TR provider URLs have opaque paths (no .m3u8/.ts suffix). Probe them
      // with HLS first; a raw MPEG-TS response falls through to the TS engine.
      if (isHlsUrl || activeChannel?.id.startsWith('tr-')) {
        const startedHls = await startHlsEngine(playableUrl);
        if (startedHls || cancelled) return;
      }

      if (cancelled) return;
      const isDirectFile = baseStreamUrlLow.includes('.mp4') || baseStreamUrlLow.includes('.webm');
      if (!isDirectFile) {
        const started = await startMpegTsEngine(playableUrl, true);
        if (started || cancelled) return;
      }

      if (cancelled) return;
      video.src = playableUrl;
      const onCanPlay = () => tryAutoPlay(11500);
      const onError = () => {
        if (
          !frameConfirmed &&
          !triedDirectFallback &&
          !requiresCustomHeaders &&
          playableUrl !== rawDirectUrl &&
          rawDirectUrl.startsWith('https://')
        ) {
          triedDirectFallback = true;
          video.src = rawDirectUrl;
          armPatientHealthCheck(9500);
          video.load();
          return;
        }
        failOrAutoAdvance();
      };
      video.addEventListener('canplay', onCanPlay);
      video.addEventListener('error', onError);
      nativeCleanup = () => {
        video.removeEventListener('canplay', onCanPlay);
        video.removeEventListener('error', onError);
      };
      armPatientHealthCheck(11500);
      video.load();
    };

    void bootPlayback();

    return () => {
      cancelled = true;
      engineActiveRef.current = false;
      isActivelyStreamingRef.current = false;
      clearTimers();
      clearWatchdog();
      if (mirrorIntervalTimer !== null) {
        window.clearInterval(mirrorIntervalTimer);
        mirrorIntervalTimer = null;
      }
      if (
        mirrorRvfcHandle !== null &&
        typeof videoWithRvfc.cancelVideoFrameCallback === 'function'
      ) {
        try {
          videoWithRvfc.cancelVideoFrameCallback(mirrorRvfcHandle);
        } catch {
          // Ignore
        }
        mirrorRvfcHandle = null;
      }
      video.removeEventListener('loadeddata', onFrameReady);
      video.removeEventListener('resize', onFrameReady);
      video.removeEventListener('playing', onFrameReady);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('waiting', onVideoWaiting);
      video.removeEventListener('stalled', onVideoWaiting);
      video.removeEventListener('seeked', syncLiveBufferIndicators);
      nativeCleanup?.();
      destroyEngines();
      video.removeAttribute('src');
      video.load();
    };
  }, [
    showStage,
    activeEntityKey,
    activeChannel?.id,
    activeServer?.id,
    activeServer?.url,
    activeServer?.kind,
    apiBase,
    reloadNonce,
    safeServerIdx,
    persistServerForChannel,
    captureFrozenFrame,
  ]);

  // Smooth GPU-composited mobile top pull-to-refresh (guaranteed crisp spin after release)
  const handlePullRefresh = useCallback(async () => {
    const startedAt = Date.now();
    setPullRefreshing(true);
    try {
      if (subTab === 'matches') {
        const tasks: Promise<unknown>[] = [fetchLiveMatches({ silent: true })];
        if (isMatchMode && activeMatch?.id) {
          tasks.push(
            fetchMatchDetailById(activeMatch.id, activeMatch.league).then((res) => {
              if (res) setMatchDetail(res);
            })
          );
        }
        await Promise.allSettled(tasks);
      } else {
        await syncLivePlaylists();
      }
      const elapsed = Date.now() - startedAt;
      const minSpinMs = 640;
      if (elapsed < minSpinMs) {
        await new Promise((resolve) => window.setTimeout(resolve, minSpinMs - elapsed));
      }
    } finally {
      setPullRefreshing(false);
    }
  }, [subTab, fetchLiveMatches, isMatchMode, activeMatch?.id, activeMatch?.league, fetchMatchDetailById, syncLivePlaylists]);

  const handlePullRefreshRef = useRef(handlePullRefresh);
  handlePullRefreshRef.current = handlePullRefresh;

  useEffect(() => {
    if (isDesktopViewport) return;
    const rootEl = rootRef.current;
    const resolveScrollEl = (): HTMLElement | null => {
      if (!showStage) return mobileListScrollRef.current;
      if (rootEl) {
        const ov = window.getComputedStyle(rootEl).overflowY;
        if (ov === 'auto' || ov === 'scroll') return rootEl;
      }
      const mainEl = rootEl?.closest('main') as HTMLElement | null;
      if (mainEl) {
        const ov = window.getComputedStyle(mainEl).overflowY;
        if (ov === 'auto' || ov === 'scroll') return mainEl;
      }
      return rootEl;
    };
    const scrollEl = resolveScrollEl();
    if (!scrollEl) return;

    let startX = 0;
    let startY = 0;
    let tracking = false;
    let engaged = false;
    let edgeMode: 'top' | 'bottom' | null = null;
    let pullY = 0;
    let hapticFired = false;
    let snapTimer: number | null = null;
    const THRESHOLD = 52;

    const applyPullDom = (px: number, animate: boolean) => {
      const content = pullContentRef.current;
      const badge = pullBadgeRef.current;
      const spinner = pullSpinnerRef.current;
      const ease = '260ms cubic-bezier(0.22, 1, 0.36, 1)';
      if (content) {
        content.style.transition = animate ? `transform ${ease}` : 'none';
        content.style.transform = Math.abs(px) > 0.2 ? `translate3d(0, ${px.toFixed(1)}px, 0)` : '';
      }
      if (badge) {
        const positivePx = Math.max(0, px);
        const progress = Math.min(1, positivePx / THRESHOLD);
        badge.style.transition = animate ? `transform ${ease}, opacity 180ms ease-out` : 'none';
        badge.style.opacity = positivePx > 2 ? String(Math.min(1, (positivePx - 2) / 36)) : '0';
        badge.style.transform = `translate3d(0, ${Math.max(0, positivePx * 0.42)}px, 0) scale(${
          0.72 + progress * 0.28
        })`;
      }
      if (spinner && !animate && px > 0) {
        spinner.style.transform = `rotate(${Math.round(px * 4.2)}deg)`;
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (channelReorderModeRef.current || activeDragChannelIdRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-pull="true"], input, textarea, [role="dialog"]')) return;
      const hasVerticalOverflow = scrollEl.scrollHeight > scrollEl.clientHeight + 4;
      const atTop = scrollEl.scrollTop <= 1;
      const atBottom =
        hasVerticalOverflow &&
        scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 2;
      if (!atTop && !atBottom) return;
      if (snapTimer !== null) {
        window.clearTimeout(snapTimer);
        snapTimer = null;
      }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      tracking = true;
      engaged = false;
      edgeMode = null;
      pullY = 0;
      hapticFired = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      if (channelReorderModeRef.current || activeDragChannelIdRef.current) {
        tracking = false;
        engaged = false;
        edgeMode = null;
        pullY = 0;
        applyPullDom(0, true);
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const hasVerticalOverflow = scrollEl.scrollHeight > scrollEl.clientHeight + 4;
      const atTop = scrollEl.scrollTop <= 1;
      const atBottom =
        hasVerticalOverflow &&
        scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 2;

      if (!engaged) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          tracking = false;
          return;
        }
        if (dy > 7 && atTop && dy > Math.abs(dx) * 1.15) {
          engaged = true;
          edgeMode = 'top';
          startY = t.clientY;
          if (e.cancelable) e.preventDefault();
        } else if (dy < -7 && atBottom && Math.abs(dy) > Math.abs(dx) * 1.15) {
          engaged = true;
          edgeMode = 'bottom';
          startY = t.clientY;
          if (e.cancelable) e.preventDefault();
        }
        return;
      }

      if (edgeMode === 'top') {
        if (dy <= 0) {
          pullY = 0;
          applyPullDom(0, false);
          return;
        }
        if (e.cancelable) e.preventDefault();
        pullY = 84 * (1 - Math.exp(-dy / 165));
        if (pullY >= THRESHOLD && !hapticFired) {
          hapticFired = true;
          try {
            navigator.vibrate?.(8);
          } catch {
            // Ignore unsupported vibrate
          }
        } else if (pullY < THRESHOLD - 6) {
          hapticFired = false;
        }
        applyPullDom(pullY, false);
      } else if (edgeMode === 'bottom') {
        if (dy >= 0) {
          pullY = 0;
          applyPullDom(0, false);
          return;
        }
        if (e.cancelable) e.preventDefault();
        // Smooth Apple-like bottom gum rubber-band overscroll (no spinner)
        pullY = -66 * (1 - Math.exp(-Math.abs(dy) / 165));
        applyPullDom(pullY, false);
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      const wasEngaged = engaged;
      const finalEdge = edgeMode;
      const finalPull = pullY;
      tracking = false;
      engaged = false;
      edgeMode = null;
      pullY = 0;
      if (!wasEngaged) return;

      if (finalEdge === 'top' && finalPull >= THRESHOLD) {
        applyPullDom(48, true);
        void handlePullRefreshRef.current().finally(() => {
          snapTimer = window.setTimeout(() => {
            applyPullDom(0, true);
            snapTimer = null;
          }, 120);
        });
      } else {
        applyPullDom(0, true);
      }
    };

    scrollEl.addEventListener('touchstart', onTouchStart, { passive: true });
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false });
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: true });
    scrollEl.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (snapTimer !== null) window.clearTimeout(snapTimer);
      scrollEl.removeEventListener('touchstart', onTouchStart);
      scrollEl.removeEventListener('touchmove', onTouchMove);
      scrollEl.removeEventListener('touchend', onTouchEnd);
      scrollEl.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isDesktopViewport, showStage, subTab]);

  const handleDesktopContextMenu = (e: React.MouseEvent) => {
    if (!isDesktopViewport) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, a, [contenteditable="true"]')) return;
    e.preventDefault();
    setServerMenuOpen(false);
    const menuW = 204;
    const menuH = 196;
    const x = Math.max(10, Math.min(e.clientX, window.innerWidth - menuW - 10));
    const y = Math.max(10, Math.min(e.clientY, window.innerHeight - menuH - 10));
    setContextMenu({ x, y });
  };

  useEffect(() => {
    volumeRef.current = volume;
    mutedRef.current = muted;
    writeLocalAudioPrefs(volume, muted);
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.volume = volume;
  }, [muted, volume]);

  // Keep OS Media Session & native PiP branded cleanly as "AD Rusty" (never raw localhost IP)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!showStage) return;
    const title =
      isMatchMode && activeMatch
        ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
        : activeChannel?.name || 'AD Rusty Live';
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: 'AD Rusty',
        album: 'Koora Live',
      });
    } catch {
      // Ignore unsupported MediaMetadata
    }
  }, [showStage, isMatchMode, activeMatch, activeChannel?.name]);

  // Restore saved server index when switching between Channels and Matches tabs
  useEffect(() => {
    if (!activeEntityKey) return;
    manualServerLockRef.current = false;
    const saved = savedChannelServers[activeEntityKey];
    const nextIdx =
      typeof saved === 'number' && saved >= 0 && saved < activeServersList.length ? saved : 0;
    setServerIdx(nextIdx);
  }, [subTab, activeEntityKey]);

  // Capture centered browse list rect before the VERY FIRST desktop selection for Apple-fluid FLIP glide
  const armFirstDesktopFlipIfNeeded = () => {
    if (isDesktopViewport && !hasDesktopSelection && listPanelRef.current) {
      pendingFlipRectRef.current = listPanelRef.current.getBoundingClientRect();
      shouldAnimateStageRef.current = true;
    } else {
      pendingFlipRectRef.current = null;
      shouldAnimateStageRef.current = false;
    }
  };

  // Select channel: triggers one-time FLIP glide on desktop (or pushes dedicated Watch page on mobile)
  const handleSelectChannel = (channel: KooraChannel) => {
    armFirstDesktopFlipIfNeeded();
    manualServerLockRef.current = false;
    autoTriedRef.current.clear();
    setServerMenuOpen(false);
    setServerSheetOpen(false);
    const savedIdx = savedChannelServers[channel.id];
    const nextIdx =
      typeof savedIdx === 'number' && savedIdx >= 0 && savedIdx < channel.servers.length
        ? savedIdx
        : 0;
    setSelectedId(channel.id);
    setServerIdx(nextIdx);
    if (isDesktopViewport) {
      setHasDesktopSelection(true);
      setDesktopSelectionKind('channel');
      patchKooraSession({
        hasDesktopSelection: true,
        desktopSelectionKind: 'channel',
        selectedChannelId: channel.id,
      });
    } else {
      setMobileDetailOpen(true);
      setMobileDetailKind('channel');
      patchKooraSession({
        mobileDetailOpen: true,
        mobileDetailKind: 'channel',
        selectedChannelId: channel.id,
      });
    }
  };

  const handleSelectServer = (idx: number) => {
    if (!activeEntityKey) return;
    manualServerLockRef.current = true;
    autoTriedRef.current.clear();
    setServerIdx(idx);
    persistServerForChannel(activeEntityKey, idx);
    setServerMenuOpen(false);
    setServerSheetOpen(false);
  };

  const handleOpenServerPicker = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 640 && selfRole !== 'mobile') {
      setServerMenuOpen((prev) => !prev);
    } else {
      setServerSheetOpen(true);
    }
  };

  const handleSelectMatch = (match: LiveMatchItem) => {
    armFirstDesktopFlipIfNeeded();
    manualServerLockRef.current = false;
    autoTriedRef.current.clear();
    setServerMenuOpen(false);
    setServerSheetOpen(false);
    const cached = matchDetailCacheRef.current.get(match.id);
    if (cached) {
      setMatchDetail(cached);
      setMatchDetailLoading(false);
    }
    setSelectedMatchId(match.id);
    const key = `match:${match.id}`;
    const savedIdx = savedChannelServers[key];
    setServerIdx(typeof savedIdx === 'number' && savedIdx >= 0 ? savedIdx : 0);
    if (isDesktopViewport) {
      setHasDesktopSelection(true);
      setDesktopSelectionKind('match');
      patchKooraSession({
        hasDesktopSelection: true,
        desktopSelectionKind: 'match',
        selectedMatchId: match.id,
      });
    } else {
      setMobileDetailOpen(true);
      setMobileDetailKind('match');
      patchKooraSession({
        mobileDetailOpen: true,
        mobileDetailKind: 'match',
        selectedMatchId: match.id,
      });
    }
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

  const toggleFullscreenNow = useCallback(async () => {
    const target = playerWrapRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (!target) return;
    if (effectiveFullscreen || doc.fullscreenElement || doc.webkitFullscreenElement) {
      await exitFullscreenNow();
      return;
    }

    const isMobileLike = !isDesktopViewport || selfRole === 'mobile';
    const isCapacitorNative =
      typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
          ?.isNativePlatform?.()
      );

    if (isMobileLike) {
      setMobileLandscapeFullscreen(true);
    }

    // Inside native Android Capacitor WebView on mobile, full-viewport pseudoFullscreen paired
    // with native immersive landscape mode guarantees true edge-to-edge playback with all
    // custom Koora controls intact and zero WebView fullscreen layout collapse.
    if (isMobileLike && isCapacitorNative) {
      setPseudoFullscreen(true);
      setControlsVisible(true);
      scheduleHideControls(2000);
      return;
    }

    try {
      if (target.requestFullscreen) {
        await target.requestFullscreen();
      } else if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
      } else if (isMobileLike) {
        setPseudoFullscreen(true);
      } else if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    } catch {
      if (isMobileLike) {
        setPseudoFullscreen(true);
      }
    }
  }, [
    effectiveFullscreen,
    exitFullscreenNow,
    isDesktopViewport,
    scheduleHideControls,
    selfRole,
    setMobileLandscapeFullscreen,
  ]);

  const getVideoLiveBounds = useCallback((video: HTMLVideoElement): { start: number; end: number } | null => {
    if (video.seekable && video.seekable.length > 0) {
      const start = video.seekable.start(0);
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        return { start, end };
      }
    }
    if (video.buffered && video.buffered.length > 0) {
      const start = video.buffered.start(0);
      const end = video.buffered.end(video.buffered.length - 1);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        return { start, end };
      }
    }
    return null;
  }, []);

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      void video
        .play()
        .then(() => {
          setPlayerState('playing');
          scheduleHideControls(2000);
        })
        .catch(() => {});
    } else {
      userPausedRef.current = true;
      manualBehindLiveRef.current = true;
      setIsAtLiveEdge(false);
      video.pause();
      setPlayerState('paused');
      clearHideTimer();
      setControlsVisible(true);
    }
  }, [clearHideTimer, scheduleHideControls]);

  const handleVideoPauseEvent = useCallback(() => {
    // Ignore programmatic pauses caused by engine teardown, loading, or server failover
    if (!engineActiveRef.current || switchingServerLabel || !hasVideoFrame) return;
    if (userPausedRef.current) {
      setPlayerState('paused');
      return;
    }
    // Never leave a live stream stuck paused on its own: silently recover transient pauses
    if (autoResumeTimerRef.current !== null) {
      window.clearTimeout(autoResumeTimerRef.current);
    }
    autoResumeTimerRef.current = window.setTimeout(() => {
      autoResumeTimerRef.current = null;
      const v = videoRef.current;
      if (!v || !engineActiveRef.current || userPausedRef.current) return;
      if (v.paused) {
        void v.play().catch(() => {
          if (!v.muted) {
            v.muted = true;
            setMuted(true);
            void v.play().catch(() => {});
          }
        });
      }
    }, 420);
  }, [switchingServerLabel, hasVideoFrame]);

  const stopSeekHold = useCallback(() => {
    if (seekHoldIntervalRef.current !== null) {
      window.clearInterval(seekHoldIntervalRef.current);
      seekHoldIntervalRef.current = null;
    }
  }, []);

  const applySeekStep = useCallback(
    (dir: -1 | 1) => {
      const video = videoRef.current;
      if (!video || !hasVideoFrame) return;
      const bounds = getVideoLiveBounds(video);
      if (!bounds) return;

      const hlsSyncPos =
        hlsRef.current &&
        typeof hlsRef.current.liveSyncPosition === 'number' &&
        Number.isFinite(hlsRef.current.liveSyncPosition)
          ? hlsRef.current.liveSyncPosition
          : null;
      const liveEdge =
        hlsSyncPos !== null
          ? Math.max(bounds.start, Math.min(bounds.end - 0.5, hlsSyncPos))
          : Math.max(bounds.start, bounds.end - 0.5);

      if (dir === 1 && !manualBehindLiveRef.current && liveEdge - video.currentTime <= 12.0) {
        stopSeekHold();
        setIsAtLiveEdge(true);
        return;
      }

      let nextTime = video.currentTime + dir * 5;
      if (dir === -1) {
        nextTime = Math.max(bounds.start, nextTime);
        if (video.currentTime - nextTime < 0.25) {
          stopSeekHold();
          return;
        }
        manualBehindLiveRef.current = true;
        setIsAtLiveEdge(liveEdge - nextTime <= 12.0);
      } else {
        if (nextTime >= liveEdge - 6.0) {
          nextTime = liveEdge;
          manualBehindLiveRef.current = false;
          setIsAtLiveEdge(true);
          stopSeekHold();
        } else {
          manualBehindLiveRef.current = true;
          setIsAtLiveEdge(false);
        }
      }

      try {
        video.currentTime = nextTime;
      } catch {
        return;
      }

      setCanRewind(nextTime - bounds.start >= 1.0);
      setSeekFeedback((prev) =>
        prev && prev.dir === dir
          ? { dir, totalSec: prev.totalSec + 5 }
          : { dir, totalSec: 5 }
      );
      if (seekFeedbackTimerRef.current !== null) {
        window.clearTimeout(seekFeedbackTimerRef.current);
      }
      seekFeedbackTimerRef.current = window.setTimeout(() => {
        setSeekFeedback(null);
        seekFeedbackTimerRef.current = null;
      }, 1100);

      setControlsVisible(true);
      if (playerState === 'playing') {
        scheduleHideControls(2400);
      }
    },
    [hasVideoFrame, getVideoLiveBounds, stopSeekHold, playerState, scheduleHideControls]
  );

  const startSeekHold = useCallback(
    (dir: -1 | 1, e: React.PointerEvent) => {
      e.stopPropagation();
      if (dir === 1 && isAtLiveEdge) return;
      if (dir === -1 && !canRewind) return;
      stopSeekHold();
      applySeekStep(dir);
      seekHoldIntervalRef.current = window.setInterval(() => {
        applySeekStep(dir);
      }, 500);
    },
    [isAtLiveEdge, canRewind, stopSeekHold, applySeekStep]
  );

  // Clicking the bottom-left Live button performs a clean live reconnect while keeping last frame visible
  const handleJumpToLive = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      captureFrozenFrame();
      manualBehindLiveRef.current = false;
      userPausedRef.current = false;
      setIsAtLiveEdge(true);
      autoTriedRef.current.clear();
      setReloadSpinning(true);
      if (reloadSpinTimerRef.current !== null) {
        window.clearTimeout(reloadSpinTimerRef.current);
      }
      reloadSpinTimerRef.current = window.setTimeout(() => {
        setReloadSpinning(false);
        reloadSpinTimerRef.current = null;
      }, 1160);
      setReloadNonce((n) => n + 1);
      scheduleHideControls(2000);
    },
    [captureFrozenFrame, scheduleHideControls]
  );

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeServer?.kind !== 'hls') return;
    if (playerState === 'error' || playerState === 'loading') return;

    if (volumeOpen) {
      setVolumeOpen(false);
      return;
    }

    const rect = playerWrapRef.current?.getBoundingClientRect();
    let zone: 'left' | 'center' | 'right' = 'center';
    if (rect && rect.width > 0) {
      const ratio = (e.clientX - rect.left) / rect.width;
      if (ratio < 0.32) zone = 'left';
      else if (ratio > 0.68) zone = 'right';
      else zone = 'center';
    }

    const now = Date.now();
    // 3-zone double-click / double-tap: Left -> -5s, Center -> Fullscreen, Right -> +5s
    if (now - lastStageTapAtRef.current < 260 && lastStageTapZoneRef.current === zone) {
      if (stageClickTimerRef.current !== null) {
        window.clearTimeout(stageClickTimerRef.current);
        stageClickTimerRef.current = null;
      }
      // Revert instant single-click Play/Pause if click #1 had toggled it on desktop
      const revert = lastClickPlayRevertRef.current;
      lastClickPlayRevertRef.current = null;
      if (revert?.toggled) {
        const video = videoRef.current;
        if (video) {
          if (revert.wasPaused) {
            userPausedRef.current = true;
            video.pause();
            setPlayerState('paused');
          } else {
            userPausedRef.current = false;
            void video.play().then(() => setPlayerState('playing')).catch(() => {});
          }
        }
      }
      if (zone === 'left') {
        lastStageTapAtRef.current = now;
        applySeekStep(-1);
      } else if (zone === 'right') {
        lastStageTapAtRef.current = now;
        if (!isAtLiveEdge) {
          applySeekStep(1);
        }
      } else {
        lastStageTapAtRef.current = 0;
        lastStageTapZoneRef.current = null;
        void toggleFullscreenNow();
      }
      return;
    }

    lastStageTapAtRef.current = now;
    lastStageTapZoneRef.current = zone;
    if (stageClickTimerRef.current !== null) {
      window.clearTimeout(stageClickTimerRef.current);
      stageClickTimerRef.current = null;
    }

    // 0ms instant response on single click / tap (zero artificial delay!)
    if (isTouchDeviceRef.current || selfRole === 'mobile') {
      lastClickPlayRevertRef.current = null;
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

    const wasPaused = Boolean(videoRef.current?.paused);
    lastClickPlayRevertRef.current = { toggled: true, wasPaused };
    handleTogglePlay();
    stageClickTimerRef.current = window.setTimeout(() => {
      stageClickTimerRef.current = null;
      lastClickPlayRevertRef.current = null;
    }, 280);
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
    if (suppressNextSoundClickRef.current) {
      suppressNextSoundClickRef.current = false;
      return;
    }
    setVolumeOpen((prev) => {
      const next = !prev;
      if (next) {
        clearHideTimer();
        setControlsVisible(true);
      } else if (playerState === 'playing') {
        scheduleHideControls(2000);
      }
      return next;
    });
  };

  const handleSoundPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }
    const startVol = muted ? 0 : volume;
    const holdTimer = window.setTimeout(() => {
      const st = soundDragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      st.dragging = true;
      suppressNextSoundClickRef.current = true;
      clearHideTimer();
      setControlsVisible(true);
      setVolumeOpen(true);
    }, 150);
    soundDragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startVol,
      dragging: false,
      holdTimer,
    };
  };

  const handleSoundPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = soundDragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dy = e.clientY - st.startY;
    // Vertical drag ONLY (up = louder, down = quieter)
    if (!st.dragging && Math.abs(dy) >= 6) {
      st.dragging = true;
      suppressNextSoundClickRef.current = true;
      if (st.holdTimer !== null) {
        window.clearTimeout(st.holdTimer);
        st.holdTimer = null;
      }
      clearHideTimer();
      setControlsVisible(true);
      setVolumeOpen(true);
    }
    if (!st.dragging) return;
    e.stopPropagation();
    const nextVol = Math.max(0, Math.min(1, st.startVol + -dy / 130));
    const nextMuted = nextVol <= 0.005;
    if (videoRef.current) {
      videoRef.current.volume = nextVol;
      videoRef.current.muted = nextMuted;
    }
    setVolume(nextVol);
    if (nextMuted) {
      setMuted(true);
    } else {
      lastNonZeroVolumeRef.current = nextVol;
      setMuted(false);
    }
  };

  const handleSoundPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = soundDragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (st.holdTimer !== null) {
      window.clearTimeout(st.holdTimer);
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    soundDragStateRef.current = null;
  };

  const handleVerticalVolumeChange = (pct: number) => {
    const nextVol = Math.max(0, Math.min(1, pct / 100));
    const nextMuted = nextVol <= 0.005;
    // Apply immediately to the <video> element for 0ms audio response without rebuffering
    if (videoRef.current) {
      videoRef.current.volume = nextVol;
      videoRef.current.muted = nextMuted;
    }
    setVolume(nextVol);
    if (nextMuted) {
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

    // 1. Close active AD Rusty branded Document PiP window if open
    if (docPipWindowRef.current && !docPipWindowRef.current.closed) {
      try {
        docPipWindowRef.current.close();
      } catch {
        // Ignore
      }
      return;
    }

    // 2. Prefer Document Picture-in-Picture (Edge WebView2 / Chrome 116+) for AD Rusty obsidian + orange branding with ZERO localhost IP bar!
    const docPipApi = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (docPipApi?.requestWindow && videoHostRef.current) {
      try {
        const pipWin = await docPipApi.requestWindow({ width: 420, height: 236 });
        docPipWindowRef.current = pipWin;
        const pipDoc = pipWin.document;
        const streamLabel =
          isMatchMode && activeMatch
            ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
            : activeChannel?.name || 'Koora Live';
        pipDoc.title = `AD Rusty · ${streamLabel}`;

        const style = pipDoc.createElement('style');
        style.textContent = `
          * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
          html, body { width: 100%; height: 100%; overflow: hidden; background: #06070B; font-family: system-ui, -apple-system, sans-serif; color: #fff; }
          .pip-wrap { position: relative; width: 100%; height: 100%; background: #000; display: flex; align-items: center; justify-content: center; }
          .pip-wrap video { width: 100%; height: 100%; object-fit: contain; background: #000; }
          .pip-top { position: absolute; top: 0; left: 0; right: 0; padding: 8px 10px; background: linear-gradient(to bottom, rgba(6,7,11,0.88), transparent); display: flex; align-items: center; justify-content: space-between; gap: 8px; opacity: 0; transition: opacity 160ms ease; z-index: 5; }
          .pip-bot { position: absolute; bottom: 0; left: 0; right: 0; padding: 8px 10px; background: linear-gradient(to top, rgba(6,7,11,0.92), transparent); display: flex; align-items: center; justify-content: space-between; gap: 8px; opacity: 0; transition: opacity 160ms ease; z-index: 5; }
          .pip-wrap:hover .pip-top, .pip-wrap:hover .pip-bot { opacity: 1; }
          .pip-brand { display: flex; align-items: center; gap: 6px; min-width: 0; }
          .pip-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--accent-core, #7c93d4); flex-shrink: 0; }
          .pip-title { font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: rgba(255,255,255,0.94); }
          .pip-btn { border: 0; background: rgba(255,255,255,0.12); color: #fff; border-radius: 999px; height: 28px; padding: 0 10px; font-size: 11px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; transition: background 140ms ease; }
          .pip-btn:hover { background: var(--accent-strong, #3c4e86); }
          .pip-live { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600; color: rgba(255,255,255,0.9); }
          .pip-live-dot { width: 7px; height: 7px; border-radius: 999px; background: #EF4444; box-shadow: 0 0 6px rgba(239,68,68,0.8); }
        `;
        pipDoc.head.appendChild(style);

        const wrap = pipDoc.createElement('div');
        wrap.className = 'pip-wrap';

        const topBar = pipDoc.createElement('div');
        topBar.className = 'pip-top';
        const brand = pipDoc.createElement('div');
        brand.className = 'pip-brand';
        const brandDot = pipDoc.createElement('span');
        brandDot.className = 'pip-dot';
        const titleEl = pipDoc.createElement('span');
        titleEl.className = 'pip-title';
        titleEl.textContent = `AD Rusty · ${streamLabel}`;
        brand.appendChild(brandDot);
        brand.appendChild(titleEl);
        const returnBtn = pipDoc.createElement('button');
        returnBtn.className = 'pip-btn';
        returnBtn.textContent = 'Return';
        returnBtn.onclick = () => pipWin.close();
        topBar.appendChild(brand);
        topBar.appendChild(returnBtn);

        const botBar = pipDoc.createElement('div');
        botBar.className = 'pip-bot';
        const leftGrp = pipDoc.createElement('div');
        leftGrp.style.display = 'flex';
        leftGrp.style.alignItems = 'center';
        leftGrp.style.gap = '6px';

        const playBtn = pipDoc.createElement('button');
        playBtn.className = 'pip-btn';
        const syncPlayBtn = () => {
          playBtn.textContent = video.paused ? 'Play' : 'Pause';
        };
        syncPlayBtn();
        playBtn.onclick = () => {
          handleTogglePlay();
          window.setTimeout(syncPlayBtn, 40);
        };

        const muteBtn = pipDoc.createElement('button');
        muteBtn.className = 'pip-btn';
        const syncMuteBtn = () => {
          muteBtn.textContent = video.muted || video.volume <= 0.005 ? 'Unmute' : 'Mute';
        };
        syncMuteBtn();
        muteBtn.onclick = () => {
          const nextMuted = !(video.muted || video.volume <= 0.005);
          video.muted = nextMuted;
          setMuted(nextMuted);
          if (!nextMuted && video.volume <= 0.05) {
            const restored = lastNonZeroVolumeRef.current > 0.05 ? lastNonZeroVolumeRef.current : 0.8;
            video.volume = restored;
            setVolume(restored);
          }
          syncMuteBtn();
        };

        leftGrp.appendChild(playBtn);
        leftGrp.appendChild(muteBtn);

        const liveBadge = pipDoc.createElement('span');
        liveBadge.className = 'pip-live';
        const liveDot = pipDoc.createElement('span');
        liveDot.className = 'pip-live-dot';
        const liveTxt = pipDoc.createElement('span');
        liveTxt.textContent = 'Live';
        liveBadge.appendChild(liveDot);
        liveBadge.appendChild(liveTxt);

        botBar.appendChild(leftGrp);
        botBar.appendChild(liveBadge);

        wrap.appendChild(video);
        wrap.appendChild(topBar);
        wrap.appendChild(botBar);
        pipDoc.body.appendChild(wrap);

        const restoreVideoBack = () => {
          docPipWindowRef.current = null;
          if (videoHostRef.current && video.parentElement !== videoHostRef.current) {
            videoHostRef.current.appendChild(video);
            if (!userPausedRef.current && video.paused) {
              void video.play().catch(() => {});
            }
          }
        };
        pipWin.addEventListener('pagehide', restoreVideoBack, { once: true });
        return;
      } catch {
        // Fallback to native video PiP below
      }
    }

    // 3. Fallback: Native browser Picture-in-Picture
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
    await toggleFullscreenNow();
  };

  const handleReloadStream = (e: React.MouseEvent) => {
    e.stopPropagation();
    captureFrozenFrame();
    autoTriedRef.current.clear();
    setReloadSpinning(true);
    if (reloadSpinTimerRef.current !== null) {
      window.clearTimeout(reloadSpinTimerRef.current);
    }
    reloadSpinTimerRef.current = window.setTimeout(() => {
      setReloadSpinning(false);
      reloadSpinTimerRef.current = null;
    }, 1160);
    setReloadNonce((n) => n + 1);
  };

  // Detect installed hardware native players (VLC / mpv) on Desktop
  useEffect(() => {
    if (!hasLocalBackend(apiBase)) return;
    let alive = true;
    void fetch(apiBase ? `${apiBase.replace(/\/+$/, '')}/api/koora/native-players` : '/api/koora/native-players')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { players?: Array<{ id: string; name: string }> } | null) => {
        if (alive && Array.isArray(data?.players)) {
          setNativePlayers(data.players);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [apiBase]);

  const canOpenNativeVlc =
    nativePlayers.length > 0 ||
    (typeof window !== 'undefined' &&
      Boolean(
        (
          window as unknown as {
            AdRustyAndroid?: { openInExternalPlayer?: (url: string, title?: string) => boolean };
          }
        ).AdRustyAndroid?.openInExternalPlayer
      ));

  const handleOpenInNativePlayer = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!activeServer?.url) return;
      const parsed = splitStreamUrlWithHeaders(activeServer.url);
      const title =
        isMatchMode && activeMatch
          ? `${activeMatch.home.name} vs ${activeMatch.away.name}`
          : activeChannel?.name || 'AD Rusty Live';

      const androidBridge =
        typeof window !== 'undefined'
          ? (
              window as unknown as {
                AdRustyAndroid?: { openInExternalPlayer?: (url: string, title?: string) => boolean };
              }
            ).AdRustyAndroid
          : undefined;
      if (androidBridge?.openInExternalPlayer) {
        androidBridge.openInExternalPlayer(parsed.url, title);
        return;
      }

      if (nativePlayers.length > 0) {
        try {
          const endpoint = apiBase
            ? `${apiBase.replace(/\/+$/, '')}/api/koora/open-vlc`
            : '/api/koora/open-vlc';
          await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: parsed.url,
              title,
              ua: parsed.userAgent,
              referer: parsed.referer,
            }),
          });
        } catch {
          // Ignore network error
        }
      }
    },
    [activeServer, isMatchMode, activeMatch, activeChannel, nativePlayers.length, apiBase]
  );

  // Full Android TV D-Pad / Desktop keyboard remote navigation
  useEffect(() => {
    if (!showStage) return;
    const onRemoteKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const key = e.key;
      if (key === 'MediaPlayPause' || (key === ' ' && tag !== 'button' && tag !== 'a')) {
        e.preventDefault();
        handleTogglePlay();
        return;
      }
      if (key === 'm' || key === 'M' || key === 'AudioVolumeMute') {
        e.preventDefault();
        if (muted || volume <= 0.005) {
          const restored = lastNonZeroVolumeRef.current > 0.05 ? lastNonZeroVolumeRef.current : 0.8;
          if (videoRef.current) {
            videoRef.current.volume = restored;
            videoRef.current.muted = false;
          }
          setVolume(restored);
          setMuted(false);
        } else {
          if (videoRef.current) videoRef.current.muted = true;
          setMuted(true);
        }
        return;
      }
      if (key === 'f' || key === 'F') {
        e.preventDefault();
        void toggleFullscreenNow();
        return;
      }
      if (key === 'r' || key === 'R') {
        e.preventDefault();
        captureFrozenFrame();
        autoTriedRef.current.clear();
        setReloadNonce((n) => n + 1);
        return;
      }
      if (key === 'Escape' && effectiveFullscreen) {
        e.preventDefault();
        void toggleFullscreenNow();
        return;
      }
      if (
        (key === 'ChannelUp' || key === 'PageUp' || key === 'ChannelDown' || key === 'PageDown') &&
        filteredChannels.length > 1
      ) {
        e.preventDefault();
        const delta = key === 'ChannelUp' || key === 'PageUp' ? -1 : 1;
        const curIdx = activeChannel
          ? filteredChannels.findIndex((c) => c.id === activeChannel.id)
          : -1;
        const nextIdx =
          curIdx >= 0
            ? (curIdx + delta + filteredChannels.length) % filteredChannels.length
            : 0;
        const nextCh = filteredChannels[nextIdx];
        if (nextCh) handleSelectChannel(nextCh);
      }
    };
    window.addEventListener('keydown', onRemoteKey);
    return () => window.removeEventListener('keydown', onRemoteKey);
  }, [
    showStage,
    handleTogglePlay,
    toggleFullscreenNow,
    effectiveFullscreen,
    captureFrozenFrame,
    muted,
    volume,
    filteredChannels,
    activeChannel,
  ]);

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
    manualServerLockRef.current = false;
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
    manualServerLockRef.current = false;
    autoTriedRef.current.clear();
    setCategory(isArabicBeinChannel(firstImported.name) ? 'bein' : firstImported.playlistId || 'all');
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
      const nextCh = allChannels.find((c) => !c.isCustom);
      if (nextCh) handleSelectChannel(nextCh);
    }
    setFormError(null);
  };

  const stageDeleteChannel = (channel: KooraChannel, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmAction({ kind: 'delete-channel', channel });
  };

  const stageDeletePlaylist = (playlistId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const tab = playlistTabs.find((t) => t.id === playlistId);
    const count = allChannels.filter((ch) => {
      if (playlistId === 'my-streams') return Boolean(ch.isCustom && !ch.playlistId);
      if (playlistId.startsWith('pl:')) return ch.playlistId === playlistId || ch.category === playlistId;
      return ch.category === playlistId;
    }).length;
    setConfirmAction({
      kind: 'delete-playlist',
      playlistId,
      label: tab?.label || playlistId,
      count,
    });
  };

  const handleChannelDragStart = (event: DragStartEvent) => {
    setActiveDragChannelId(String(event.active.id));
  };

  const handleChannelDragCancel = () => {
    setActiveDragChannelId(null);
  };

  const handleChannelDragEnd = (event: DragEndEvent) => {
    setActiveDragChannelId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const currentVisibleIds = allChannels.map((c) => c.id);
    const oldIdx = currentVisibleIds.indexOf(activeId);
    const newIdx = currentVisibleIds.indexOf(overId);
    if (oldIdx < 0 || newIdx < 0) return;
    const reordered = arrayMove(currentVisibleIds, oldIdx, newIdx);
    setDraftChannelOrder(reordered);
  };

  // Mobile single-gesture long-press: enters edit mode (shows grips + delete icons) AND immediately drags the held card
  const handleTouchLongPressStart = useCallback(
    (ch: KooraChannel, startY: number) => {
      if (navigator.vibrate) navigator.vibrate(18);
      setChannelReorderMode(true);
      setChannelDeleteMode(true);
      setTouchDragChannelId(ch.id);
      setTouchDragOffsetY(0);
      touchDragStateRef.current = { channelId: ch.id, startY, lastY: startY };
    },
    []
  );

  const handleTouchLongPressMove = useCallback(
    (clientY: number) => {
      const drag = touchDragStateRef.current;
      if (!drag) return;
      drag.lastY = clientY;
      setTouchDragOffsetY(clientY - drag.startY);

      const els = Array.from(
        document.querySelectorAll<HTMLElement>('[data-channel-row-id]')
      );
      if (els.length === 0) return;
      const targetEl = els.find((el) => {
        if (el.dataset.channelRowId === drag.channelId) return false;
        const r = el.getBoundingClientRect();
        return clientY >= r.top + r.height * 0.15 && clientY <= r.bottom - r.height * 0.15;
      });
      const overId = targetEl?.dataset.channelRowId;
      if (!overId) return;

      const currentVisibleIds = allChannels.map((c) => c.id);
      const oldIdx = currentVisibleIds.indexOf(drag.channelId);
      const newIdx = currentVisibleIds.indexOf(overId);
      if (oldIdx >= 0 && newIdx >= 0 && oldIdx !== newIdx) {
        const rect = targetEl.getBoundingClientRect();
        drag.startY = rect.top + rect.height / 2;
        setTouchDragOffsetY(clientY - drag.startY);
        const reordered = arrayMove(currentVisibleIds, oldIdx, newIdx);
        setDraftChannelOrder(reordered);
      }
    },
    [allChannels]
  );

  const handleTouchLongPressEnd = useCallback(() => {
    touchDragStateRef.current = null;
    setTouchDragChannelId(null);
    setTouchDragOffsetY(0);
  }, []);

  const handleTouchLongPressMoveRef = useRef(handleTouchLongPressMove);
  handleTouchLongPressMoveRef.current = handleTouchLongPressMove;
  const handleTouchLongPressEndRef = useRef(handleTouchLongPressEnd);
  handleTouchLongPressEndRef.current = handleTouchLongPressEnd;

  // Global non-passive scroll lock while an initial long-press drag is active so finger movement ONLY drags the card
  useEffect(() => {
    if (!touchDragChannelId) return;
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (e.cancelable) e.preventDefault();
      handleTouchLongPressMoveRef.current(t.clientY);
    };
    const onEnd = () => {
      handleTouchLongPressEndRef.current();
    };
    const scroller = mobileListScrollRef.current;
    const prevOverflow = scroller?.style.overflowY ?? '';
    const prevTouchAction = scroller?.style.touchAction ?? '';
    if (scroller) {
      scroller.style.overflowY = 'hidden';
      scroller.style.touchAction = 'none';
    }
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      if (scroller) {
        scroller.style.overflowY = prevOverflow;
        scroller.style.touchAction = prevTouchAction;
      }
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [touchDragChannelId]);

  const handleSaveChannelEdits = () => {
    let nextCustom = customChannels;
    let customChanged = false;
    let nextHiddenChannels = hiddenChannelIds;
    let hiddenChannelsChanged = false;
    let nextHiddenPlaylists = hiddenPlaylists;
    let hiddenPlaylistsChanged = false;

    if (draftDeletedChannelIds.length > 0) {
      const delSet = new Set(draftDeletedChannelIds);
      const customIdsToRemove = new Set(
        nextCustom.filter((c) => delSet.has(c.id)).map((c) => c.id)
      );
      if (customIdsToRemove.size > 0) {
        nextCustom = nextCustom.filter((c) => !customIdsToRemove.has(c.id));
        customChanged = true;
      }
      const builtInToHide = draftDeletedChannelIds.filter((id) => !customIdsToRemove.has(id));
      if (builtInToHide.length > 0) {
        nextHiddenChannels = Array.from(new Set([...nextHiddenChannels, ...builtInToHide]));
        hiddenChannelsChanged = true;
      }
    }

    if (draftDeletedPlaylists.length > 0) {
      for (const pid of draftDeletedPlaylists) {
        if (pid === 'bein' || pid === 'morocco') {
          if (!nextHiddenPlaylists.includes(pid)) {
            nextHiddenPlaylists = [...nextHiddenPlaylists, pid];
            hiddenPlaylistsChanged = true;
          }
        } else if (pid === 'my-streams') {
          nextCustom = nextCustom.filter((c) => Boolean(c.playlistId));
          customChanged = true;
        } else {
          nextCustom = nextCustom.filter((c) => c.playlistId !== pid && c.category !== pid);
          customChanged = true;
        }
      }
    }

    if (customChanged) {
      setCustomChannels(nextCustom);
      try {
        localStorage.setItem(CUSTOM_CHANNELS_KEY, JSON.stringify(nextCustom));
      } catch {
        // Ignore
      }
    }
    if (hiddenChannelsChanged) {
      setHiddenChannelIds(nextHiddenChannels);
      try {
        localStorage.setItem(HIDDEN_CHANNELS_KEY, JSON.stringify(nextHiddenChannels));
      } catch {
        // Ignore
      }
    }
    if (hiddenPlaylistsChanged) {
      setHiddenPlaylists(nextHiddenPlaylists);
      try {
        localStorage.setItem(HIDDEN_PLAYLISTS_KEY, JSON.stringify(nextHiddenPlaylists));
      } catch {
        // Ignore
      }
    }
    if (draftChannelOrder !== null) {
      const delSet = new Set(draftDeletedChannelIds);
      const cleanedOrder = draftChannelOrder.filter((id) => !delSet.has(id));
      setChannelOrder(cleanedOrder);
      try {
        localStorage.setItem(CHANNEL_ORDER_KEY, JSON.stringify(cleanedOrder));
      } catch {
        // Ignore
      }
    }

    if (selectedId && draftDeletedChannelIds.includes(selectedId)) {
      const fallback = allChannels.find((c) => c.id !== selectedId) ?? null;
      if (fallback) {
        handleSelectChannel(fallback);
      } else {
        setSelectedId(null);
      }
    }

    setDraftDeletedChannelIds([]);
    setDraftDeletedPlaylists([]);
    setDraftChannelOrder(null);
    setChannelDeleteMode(false);
    setChannelReorderMode(false);
    setPlaylistDeleteMode(false);
  };

  const executeConfirmAction = () => {
    if (!confirmAction) return;
    if (confirmAction.kind === 'delete-channel') {
      const targetId = confirmAction.channel.id;
      setDraftDeletedChannelIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
    } else if (confirmAction.kind === 'delete-playlist') {
      const pid = confirmAction.playlistId;
      setDraftDeletedPlaylists((prev) => (prev.includes(pid) ? prev : [...prev, pid]));
      if (category === pid) {
        setCategory('all');
      }
    } else if (confirmAction.kind === 'reset-all') {
      setHiddenChannelIds([]);
      setHiddenPlaylists([]);
      setCustomChannels([]);
      setChannelOrder([]);
      setDraftDeletedChannelIds([]);
      setDraftDeletedPlaylists([]);
      setDraftChannelOrder(null);
      setChannelDeleteMode(false);
      setChannelReorderMode(false);
      setPlaylistDeleteMode(false);
      setCategory('all');
      try {
        localStorage.removeItem(HIDDEN_CHANNELS_KEY);
        localStorage.removeItem(HIDDEN_PLAYLISTS_KEY);
        localStorage.removeItem(CUSTOM_CHANNELS_KEY);
        localStorage.removeItem(CHANNEL_ORDER_KEY);
      } catch {
        // Ignore
      }
      void syncLivePlaylists();
    }
    setConfirmAction(null);
  };

  const handleOpenChannelMenu = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 640 && selfRole !== 'mobile') {
      setChannelMenuOpen((prev) => !prev);
    } else {
      setChannelMenuSheetOpen(true);
    }
  };

  const matchFilterTabs: { id: 'all' | 'in' | 'post' | 'replays'; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'in', label: 'Live' },
    { id: 'post', label: 'FT' },
    { id: 'replays', label: 'Replays' },
  ];

  const showBottomTape =
    activeServer?.kind === 'hls' &&
    playerState !== 'error' &&
    (controlsVisible || volumeOpen || playerState === 'paused');

  const effectiveVolumePct = muted ? 0 : Math.round(volume * 100);
  const isReplayMode = isMatchMode && activeMatch?.state === 'post';
  const isResolvingMatchBroadcast =
    isMatchMode &&
    Boolean(activeMatch) &&
    activeServersList.length === 0 &&
    Boolean(activeMatch365Entry?.loading);
  const noMatchStreamAvailable =
    isMatchMode &&
    Boolean(activeMatch) &&
    activeServersList.length === 0 &&
    !activeMatch365Entry?.loading;

  const showWatermarkBackdrop =
    isResolvingMatchBroadcast ||
    noMatchStreamAvailable ||
    (activeServer?.kind === 'hls' &&
      !hasFrozenFrame &&
      (!hasVideoFrame || playerState === 'error' || playerState === 'loading'));

  const isReloadActive = reloadSpinning || (activeServer?.kind === 'hls' && playerState === 'loading');

  const activeGoals = matchDetail && matchDetail.eventId === activeMatch?.id ? matchDetail.goals : [];
  const hasGoals = activeGoals.length > 0;
  const showGoalsDrawer = isMatchMode && Boolean(activeMatch) && hasGoals && goalsExpanded;

  // Known broadcaster identity for the bar next to the Server picker (strictly hidden on Matches when no real streams exist)
  const displayBroadcasterChannel = isMatchMode ? activeMatchedChannel : activeChannel;
  const showBroadcasterServerBar =
    showStage &&
    (isMatchMode
      ? activeServersList.length > 0 || Boolean(displayBroadcasterChannel)
      : Boolean(displayBroadcasterChannel) || activeServersList.length > 0);
  const activeServerHealth = activeServer ? serverHealthMap[activeServer.url] : undefined;

  const isDesktopBrowseCentered = isDesktopViewport && !showStage;
  const showListPanel = isDesktopViewport || !showStage;

  return (
    <div
      ref={rootRef}
      onContextMenu={handleDesktopContextMenu}
      style={
        !isDesktopViewport && showStage
          ? { WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }
          : undefined
      }
      className={`relative w-full max-w-5xl mx-auto select-none ${
        isDesktopViewport
          ? 'pb-0 pr-3 flex-1 min-h-0 h-full flex flex-col overflow-y-clip overflow-x-visible'
          : showStage
            ? 'flex-1 h-full min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-8'
            : 'flex-1 h-full min-h-0 flex flex-col overflow-hidden pb-0'
      }`}
    >
      {/* Adaptive Layout:
          - Desktop Browse (no selection yet): centered ~2x-width list, zero player stage
          - Desktop Watch (selected): 12-col split (8 cols Stage + 4 cols Sidebar, one-time FLIP glide)
          - Mobile Browse (no detail open): pinned header + full-width scrollable Matches/Channels cards
          - Mobile Watch (detail open): full-width dedicated Match/Channel Watch & Stats page */}
      <div
        className={
          isDesktopBrowseCentered
            ? 'w-full flex-1 min-h-0 flex justify-center overflow-y-clip overflow-x-visible'
            : isDesktopViewport
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch flex-1 min-h-0 overflow-y-clip overflow-x-visible'
              : showStage
                ? 'w-full flex flex-col gap-3.5'
                : 'w-full flex-1 min-h-0 flex flex-col gap-3 overflow-hidden'
        }
      >
        {/* Stage Column (Rendered ONLY when a Match or Channel is actively selected) */}
        {showStage && (
          <OverlayScrollArea
            desktopOnly
            className={
              isDesktopViewport
                ? `lg:col-span-8 lg:h-full ${
                    !effectiveFullscreen && shouldAnimateStageRef.current ? 'koora-stage-enter' : ''
                  }`
                : effectiveFullscreen
                  ? 'w-full'
                  : 'w-full koora-mobile-detail-enter'
            }
            viewportClassName="flex flex-col gap-3.5 lg:pb-6"
            containOverscroll
          >
            <div
              ref={playerWrapRef}
              data-koora-stage="true"
              data-no-pull="true"
              data-snow-frost={effectiveFullscreen ? undefined : 'card'}
              data-snow-size={effectiveFullscreen ? undefined : 'lg'}
              onClick={handleStageClick}
              onPointerMove={handleStagePointerMove}
              onMouseLeave={handleStageMouseLeave}
              className={
                effectiveFullscreen
                  ? `fixed inset-0 z-[200] w-screen h-dvh rounded-none border-0 overflow-hidden cursor-pointer ${
                      isSmartTvBrowser && hasVideoFrame ? 'bg-transparent' : 'bg-black'
                    }`
                  : `relative w-full aspect-video shrink-0 rounded-[18px] sm:rounded-[20px] overflow-hidden border border-[var(--border-hairline)] shadow-[0_18px_48px_rgba(0,0,0,0.45)] cursor-pointer ${
                      isSmartTvBrowser && hasVideoFrame ? 'bg-transparent' : 'bg-[#06070B]'
                    }`
              }
            >
              {/* Subtle broadcast pattern + Stremio-style sweeping opacity wave on channel/match logos while loading (zero spinner) */}
              {showWatermarkBackdrop && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center koora-stage-pattern">
                  {isMatchMode && activeMatch ? (
                    <div
                      className={`flex items-center justify-center gap-4 sm:gap-6 ${
                        !noMatchStreamAvailable && playerState !== 'error' && !hasVideoFrame && !hasFrozenFrame
                          ? 'koora-logo-loading-wave'
                          : 'opacity-[0.14]'
                      }`}
                    >
                      <div className="w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center">
                        {activeMatch.home.logo ? (
                          <img
                            src={activeMatch.home.logo}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <FlatTeamEmblem className="w-14 h-14 sm:w-16 sm:h-16 text-white" />
                        )}
                      </div>
                      <StackedVsMark className="w-12 h-12 sm:w-16 sm:h-16 shrink-0" />
                      <div className="w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center">
                        {activeMatch.away.logo ? (
                          <img
                            src={activeMatch.away.logo}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <FlatTeamEmblem className="w-14 h-14 sm:w-16 sm:h-16 text-white" />
                        )}
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center ${
                        !noMatchStreamAvailable && playerState !== 'error' && !hasVideoFrame && !hasFrozenFrame
                          ? 'koora-logo-loading-wave'
                          : 'opacity-[0.16]'
                      }`}
                    >
                      {(() => {
                        const maKey = activeChannel
                          ? resolveMoroccoChannelKey(activeChannel.id, activeChannel.name)
                          : null;
                        if (activeChannel && /\bbein\b/i.test(activeChannel.name)) {
                          return <BeinVectorEmblem name={activeChannel.name} size="lg" variant={isArabicBeinChannel(activeChannel.name) ? 'arabic' : 'default'} />;
                        }
                        if (maKey) {
                          return <MoroccoChannelEmblem channelKey={maKey} size="lg" />;
                        }
                        if (activeChannel && hasSportsChannelEmblem(activeChannel.id)) {
                          return <SportsChannelEmblem channelId={activeChannel.id} size="lg" />;
                        }
                        if (activeChannel?.id.startsWith('tr-')) return <TurkishChannelEmblem channelId={activeChannel.id} name={activeChannel.name} size="lg" />;
                        if (activeChannel?.logoUrl && !watermarkImgError) {
                          return (
                            <img
                              src={activeChannel.logoUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              onError={() => setWatermarkImgError(true)}
                              className="w-full h-full object-contain"
                            />
                          );
                        }
                        return <FlatChannelEmblem className="w-16 h-16 text-white/30" />;
                      })()}
                    </div>
                  )}
                </div>
              )}

              {/* Intense realistic frozen ice overlay on broken / offline / not-started / finished streams (strictly hidden in fullscreen) */}
              {!effectiveFullscreen && (noMatchStreamAvailable || playerState === 'error') && (
                <div aria-hidden="true" className="koora-stream-frozen-ice" />
              )}

              {/* Backing frozen-frame canvas: keeps the exact last decoded frame painted during stalls/reconnects (omitted on Smart TV browsers to preserve hardware video punch-through) */}
              {!isSmartTvBrowser && (
                <canvas
                  ref={frozenFrameCanvasRef}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 w-full h-full object-contain bg-black transition-opacity duration-150 ${
                    hasFrozenFrame && !hasVideoFrame ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}

              {activeServer?.kind === 'hls' && (
                <div ref={videoHostRef} className="absolute inset-0 w-full h-full bg-transparent">
                  <video
                    ref={videoRef}
                    playsInline
                    autoPlay
                    poster={
                      isSmartTvBrowser
                        ? undefined
                        : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
                    }
                    onPlay={() => {
                      setSwitchingServerLabel(null);
                      setPlayerState('playing');
                    }}
                    onPause={handleVideoPauseEvent}
                    className={
                      isSmartTvBrowser
                        ? 'absolute inset-0 w-full h-full object-contain bg-transparent opacity-100'
                        : `absolute inset-0 w-full h-full object-contain bg-transparent transition-opacity duration-150 ${
                            hasVideoFrame ? 'opacity-100' : 'opacity-0'
                          }`
                    }
                  />
                </div>
              )}

              {/* Subtle channel logo pulsing loading badge floating over the EXACT held stopped frame (zero stale backdrop swap) */}
              {!noMatchStreamAvailable &&
                activeServer?.kind === 'hls' &&
                !switchingServerLabel &&
                !userPausedRef.current &&
                (hasFrozenFrame || hasVideoFrame) &&
                (isBufferingOverFrame || (hasFrozenFrame && !hasVideoFrame)) && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <div
                      className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border border-white/12 flex items-center justify-center p-2.5 shadow-xl koora-logo-loading-wave ${
                        isSmartTvBrowser ? 'bg-black/65' : 'bg-black/45 backdrop-blur-md'
                      }`}
                    >
                      {(() => {
                        if (isMatchMode && activeMatch) {
                          return (
                            <div className="flex items-center justify-center gap-1.5">
                              {activeMatch.home.logo ? (
                                <img
                                  src={activeMatch.home.logo}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="w-6 h-6 object-contain"
                                />
                              ) : (
                                <FlatTeamEmblem className="w-5 h-5 text-white/85" />
                              )}
                              {activeMatch.away.logo ? (
                                <img
                                  src={activeMatch.away.logo}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="w-6 h-6 object-contain"
                                />
                              ) : (
                                <FlatTeamEmblem className="w-5 h-5 text-white/85" />
                              )}
                            </div>
                          );
                        }
                        const maKey = activeChannel
                          ? resolveMoroccoChannelKey(activeChannel.id, activeChannel.name)
                          : null;
                        if (activeChannel && /\bbein\b/i.test(activeChannel.name)) {
                          return <BeinVectorEmblem name={activeChannel.name} size="sm" variant={isArabicBeinChannel(activeChannel.name) ? 'arabic' : 'default'} />;
                        }
                        if (maKey) {
                          return <MoroccoChannelEmblem channelKey={maKey} size="sm" />;
                        }
                        if (activeChannel && hasSportsChannelEmblem(activeChannel.id)) {
                          return <SportsChannelEmblem channelId={activeChannel.id} size="sm" />;
                        }
                        if (activeChannel?.id.startsWith('tr-')) return <TurkishChannelEmblem channelId={activeChannel.id} name={activeChannel.name} size="sm" />;
                        if (activeChannel?.logoUrl && !watermarkImgError) {
                          return (
                            <img
                              src={activeChannel.logoUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          );
                        }
                        return <ArcSpinner size={24} className="text-[var(--accent-soft)]" />;
                      })()}
                    </div>
                  </div>
                )}

              {activeServer?.kind === 'iframe' && (
                <iframe
                  key={`${activeServer.url}-${reloadNonce}`}
                  src={splitStreamUrlWithHeaders(activeServer.url).url}
                  title={isMatchMode && activeMatch ? `${activeMatch.home.name} vs ${activeMatch.away.name}` : activeChannel?.name || 'Live Stream'}
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="absolute inset-0 w-full h-full border-0 bg-black"
                />
              )}

              {/* Clean minimalist "No stream available" overlay (zero Add Stream clutter) */}
              {noMatchStreamAvailable && activeMatch && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-6 text-center"
                >
                  <p className="text-[13px] font-medium text-white/70 tracking-tight drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
                    {activeMatch.state === 'post'
                      ? 'Match finished · Not streamed'
                      : activeMatch.state === 'pre'
                        ? 'This match is not streamed yet'
                        : 'This match is not streamed on available channels'}
                  </p>
                  {activeServersList.length > 0 && (
                    <button
                      type="button"
                      onClick={handleReloadStream}
                      aria-label="Retry stream"
                      className="group p-2 text-white/75 hover:text-white active:scale-95 flex items-center justify-center transition-transform cursor-pointer"
                    >
                      <MinimalResetIcon
                        gradientHover
                        className={`w-6 h-6 ${isReloadActive ? 'animate-reload-spin text-[var(--accent-soft)]' : ''}`}
                      />
                    </button>
                  )}
                </div>
              )}

            {/* Calm Auto-Failover Indicator (only when actively stepping across servers) */}
            {!noMatchStreamAvailable && activeServer?.kind === 'hls' && switchingServerLabel && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="px-3.5 py-2 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center gap-2 text-white/90 text-[12px] font-medium tracking-tight shadow-lg">
                  <span>{switchingServerLabel}</span>
                </div>
              </div>
            )}

            {/* Center flat open-arc retry icon + compact Error Info button ONLY when stream actually errored */}
            {!noMatchStreamAvailable &&
              activeServer?.kind === 'hls' &&
              !switchingServerLabel &&
              !hasFrozenFrame &&
              playerState === 'error' && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleReloadStream}
                    aria-label="Reload stream"
                    className="group p-3 text-white/80 hover:text-white active:scale-95 flex items-center justify-center transition-transform cursor-pointer"
                  >
                    <MinimalResetIcon
                      gradientHover
                      className={`w-11 h-11 sm:w-12 sm:h-12 ${
                        isReloadActive ? 'animate-reload-spin text-[var(--accent-soft)]' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDiagModalOpen(true);
                    }}
                    className="h-8 px-3 rounded-full bg-black/60 hover:bg-black/75 border border-white/15 backdrop-blur-md text-[11.5px] font-medium text-white/85 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5 text-[#FF8A4C]" />
                    <span>Error Info</span>
                  </button>
                </div>
              )}

            {/* Center Controls: Low-opacity -5s / Compact Darker-Orange Play-Pause / +5s + Left/Right Cumulative Skip Readout */}
            {!noMatchStreamAvailable &&
              activeServer?.kind === 'hls' &&
              hasVideoFrame &&
              !switchingServerLabel &&
              (controlsVisible || playerState === 'paused' || Boolean(seekFeedback)) && (
                <div
                  className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-colors duration-200 ${
                    playerState === 'paused' ? 'bg-black/25' : ''
                  }`}
                >
                  {/* Minimalist Far-Left / Far-Right Cumulative Seek Readout (never crowds center Play button) */}
                  {seekFeedback && (
                    <div
                      aria-live="polite"
                      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${
                        seekFeedback.dir === -1 ? 'left-4 sm:left-8' : 'right-4 sm:right-8'
                      } px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-sm text-white/92 font-semibold tabular-nums tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)] transition-all ${
                        seekFeedback.totalSec >= 100
                          ? 'text-[13px] sm:text-[14px]'
                          : 'text-[15px] sm:text-[17px]'
                      }`}
                    >
                      {seekFeedback.dir === -1 ? `-${seekFeedback.totalSec}s` : `+${seekFeedback.totalSec}s`}
                    </div>
                  )}

                  <div className="flex items-center justify-center gap-6 sm:gap-9">
                    {/* -5s Rewind */}
                    <button
                      type="button"
                      disabled={!canRewind}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => startSeekHold(-1, e)}
                      onPointerUp={stopSeekHold}
                      onPointerLeave={stopSeekHold}
                      onPointerCancel={stopSeekHold}
                      aria-label="Rewind 5 seconds"
                      title="Rewind 5 seconds (hold to skip further)"
                      className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all duration-150 ${
                        canRewind
                          ? 'pointer-events-auto text-white opacity-30 hover:opacity-95 hover:bg-black/30 active:scale-95 cursor-pointer'
                          : 'pointer-events-none text-white/60 opacity-15'
                      }`}
                    >
                      <SeekBack5Icon className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]" />
                    </button>

                    {/* Compact Darker-Orange Play / Pause Circle with Larger Crisp Icon */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePlay();
                      }}
                      aria-label={playerState === 'playing' ? 'Pause' : 'Play'}
                      className={`pointer-events-auto w-[56px] h-[56px] sm:w-[62px] sm:h-[62px] rounded-full btn-primary-rust text-white active:scale-95 flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.42)] transition-all cursor-pointer ${
                        playerState === 'paused' ? 'opacity-100' : 'opacity-85 hover:opacity-100'
                      }`}
                    >
                      {playerState === 'playing' ? (
                        <FilledPauseIcon className="w-8 h-8 sm:w-9 sm:h-9" />
                      ) : (
                        <FilledPlayIcon className="w-8 h-8 sm:w-9 sm:h-9 translate-x-[1px]" />
                      )}
                    </button>

                    {/* +5s Forward (non-clickable when already live) */}
                    <button
                      type="button"
                      disabled={isAtLiveEdge}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => startSeekHold(1, e)}
                      onPointerUp={stopSeekHold}
                      onPointerLeave={stopSeekHold}
                      onPointerCancel={stopSeekHold}
                      aria-label="Forward 5 seconds"
                      title={isAtLiveEdge ? 'Already at live edge' : 'Forward 5 seconds (hold to skip further)'}
                      className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all duration-150 ${
                        !isAtLiveEdge
                          ? 'pointer-events-auto text-white opacity-30 hover:opacity-95 hover:bg-black/30 active:scale-95 cursor-pointer'
                          : 'pointer-events-none text-white/60 opacity-15'
                      }`}
                    >
                      <SeekForward5Icon className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]" />
                    </button>
                  </div>
                </div>
              )}

            {/* Seamless Fading Black Bottom Control Tape */}
            {!noMatchStreamAvailable && activeServer?.kind === 'hls' && playerState !== 'error' && (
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
                            if (muted || volume <= 0.005) {
                              const restored = lastNonZeroVolumeRef.current > 0.05 ? lastNonZeroVolumeRef.current : 0.8;
                              if (videoRef.current) {
                                videoRef.current.volume = restored;
                                videoRef.current.muted = false;
                              }
                              setVolume(restored);
                              setMuted(false);
                            } else {
                              if (videoRef.current) {
                                videoRef.current.muted = true;
                              }
                              setMuted(true);
                            }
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
                      onPointerDown={handleSoundPointerDown}
                      onPointerMove={handleSoundPointerMove}
                      onPointerUp={handleSoundPointerEnd}
                      onPointerCancel={handleSoundPointerEnd}
                      aria-label={volumeOpen ? 'Hide volume slider' : 'Show volume slider'}
                      title="Click to toggle volume · Hold and drag up or down"
                      className="w-9 h-9 text-white/90 hover:text-white flex items-center justify-center transition-colors cursor-pointer touch-none"
                    >
                      <FilledVolumeIcon muted={muted} level={volume} className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Bottom-left LIVE / REPLAY Status & Reconnect Button (Always clickable to refresh stream cleanly) */}
                  <button
                    type="button"
                    onClick={handleJumpToLive}
                    title={
                      isReplayMode
                        ? 'Refresh broadcast replay'
                        : isAtLiveEdge
                          ? 'Reconnect live edge'
                          : 'Jump back to live'
                    }
                    aria-label={
                      isReplayMode
                        ? 'Refresh broadcast replay'
                        : isAtLiveEdge
                          ? 'Reconnect live edge'
                          : 'Jump back to live'
                    }
                    className="ml-0.5 flex items-center gap-1.5 px-2 h-7 rounded-full hover:bg-white/[0.12] active:scale-95 transition-all cursor-pointer group/live select-none"
                  >
                    {isReplayMode ? (
                      <>
                        <span className="w-2 h-2 rounded-full bg-[var(--accent-soft)]" />
                        <span className="text-[11.5px] font-semibold tracking-tight text-white/95">
                          Replay
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          className={`w-2 h-2 rounded-full transition-colors ${
                            isAtLiveEdge
                              ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.75)]'
                              : 'bg-white/40 group-hover/live:bg-red-500/80'
                          }`}
                        />
                        <span
                          className={`text-[11.5px] font-semibold tracking-tight transition-colors ${
                            isAtLiveEdge
                              ? 'text-white/95'
                              : 'text-white/65 group-hover/live:text-white'
                          }`}
                        >
                          Live
                        </span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleReloadStream}
                    aria-label="Reload stream"
                    title="Reload stream"
                    className="group w-9 h-9 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <MinimalResetIcon
                      gradientHover
                      className={`w-[18px] h-[18px] ${
                        isReloadActive ? 'animate-reload-spin text-[var(--accent-soft)]' : ''
                      }`}
                    />
                  </button>
                  {canOpenNativeVlc && activeServer?.kind === 'hls' && (
                    <button
                      type="button"
                      onClick={(e) => void handleOpenInNativePlayer(e)}
                      aria-label="Open in VLC"
                      title="Open in VLC (Hardware Decode)"
                      className="w-9 h-9 text-white/85 hover:text-[var(--accent-soft)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-[17px] h-[17px]" strokeWidth={2.1} />
                    </button>
                  )}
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
                    aria-label={effectiveFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    title={effectiveFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    className="w-9 h-9 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {effectiveFullscreen ? (
                      <Minimize2 className="w-[18px] h-[18px]" strokeWidth={2.1} />
                    ) : (
                      <Maximize2 className="w-[18px] h-[18px]" strokeWidth={2.1} />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Unified Connected Top Scoreboard (100% Opaque Dotted Pattern, Sticky Top, Zero Border, Continuous Split-Top Frost) */}
          {isMatchMode && activeMatch && (
            <div
              data-snow-frost={showGoalsDrawer ? 'split-top' : 'card'}
              className={`sticky top-0 z-20 shrink-0 surface-card sticky-scoreboard-card border-0 px-4 py-2.5 sm:px-5 ${
                showGoalsDrawer ? 'rounded-t-[18px] rounded-b-none' : 'rounded-[18px]'
              }`}
            >
              <div className={`grid grid-cols-[1fr_auto_1fr] items-center gap-3 ${hasGoals ? 'pr-6' : ''}`}>
                {/* Home Team */}
                <div className="flex items-center justify-end gap-2.5 min-w-0">
                  <span className="text-xs sm:text-[13px] font-medium text-[var(--text-secondary)] truncate text-right">
                    {activeMatch.home.name}
                  </span>
                  <TeamCrest name={activeMatch.home.name} logo={activeMatch.home.logo} size="md" />
                </div>

                {/* Center Score + Minute / FT / Local Kickoff */}
                <div className="flex flex-col items-center justify-center px-2 min-w-[82px] shrink-0">
                  <span className="text-[18px] sm:text-[20px] font-bold tracking-tight tabular-nums text-[var(--text-primary)] leading-none whitespace-nowrap">
                    {activeMatch.state === 'pre'
                      ? formatMatchKickoff(activeMatch.date) || 'VS'
                      : `${activeMatch.home.score || '0'} - ${activeMatch.away.score || '0'}`}
                  </span>
                  <span
                    className={`mt-1.5 text-[11px] font-semibold tabular-nums leading-none whitespace-nowrap ${
                      activeMatch.state === 'in'
                        ? 'text-[var(--accent-core)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {activeMatch.state === 'in' ? (
                      formatLiveStatusLabel(activeMatch.clock, activeMatch.statusDetail)
                    ) : activeMatch.state === 'post' ? (
                      <>
                        {activeMatch.statusDetail || 'FT'}
                        {activeServersList.length > 0 && (
                          <span className="text-[var(--accent-core)]/90 font-medium"> · Replay</span>
                        )}
                      </>
                    ) : (
                      activeMatch.league
                    )}
                  </span>
                </div>

                {/* Away Team */}
                <div className="flex items-center justify-start gap-2.5 min-w-0">
                  <TeamCrest name={activeMatch.away.name} logo={activeMatch.away.logo} size="md" />
                  <span className="text-xs sm:text-[13px] font-medium text-[var(--text-secondary)] truncate text-left">
                    {activeMatch.away.name}
                  </span>
                </div>
              </div>

              {/* Minimalist Goal Scorers Accordion Toggle (persisted in localStorage) */}
              {hasGoals && (
                <button
                  type="button"
                  onClick={toggleGoalsExpanded}
                  aria-expanded={goalsExpanded}
                  aria-label={goalsExpanded ? 'Hide goal scorers' : 'Show goal scorers'}
                  title={goalsExpanded ? 'Hide goal scorers' : 'Show goal scorers'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      goalsExpanded ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>
              )}
            </div>
          )}

          {/* Flush Connected Non-Sticky Goal Scorers Strip (0px gap, flat top, continuous split-bottom frost, scrolls away under sticky scoreboard) */}
          {showGoalsDrawer && (
            <div
              data-snow-frost="split-bottom"
              className="-mt-3.5 shrink-0 surface-card scoreboard-goals-attached border-0 border-t border-[var(--border-hairline)]/55 rounded-t-none rounded-b-[18px] px-4 py-2.5 sm:px-5 grid grid-cols-2 gap-4 text-[11.5px] text-[var(--text-muted)] tabular-nums"
            >
              <div className="space-y-0.5 text-right pr-1">
                {activeGoals
                  .filter((g) => g.homeAway === 'home')
                  .map((g, idx) => (
                    <p key={`hg-${idx}`} className="truncate">
                      <span className="text-[var(--text-secondary)]">{g.scorer}</span>{' '}
                      <span className="text-[var(--accent-soft)] font-medium">{g.clock}</span>
                    </p>
                  ))}
              </div>
              <div className="space-y-0.5 text-left pl-1">
                {activeGoals
                  .filter((g) => g.homeAway === 'away')
                  .map((g, idx) => (
                    <p key={`ag-${idx}`} className="truncate">
                      <span className="text-[var(--accent-soft)] font-medium">{g.clock}</span>{' '}
                      <span className="text-[var(--text-secondary)]">{g.scorer}</span>
                    </p>
                  ))}
              </div>
            </div>
          )}

          {/* Clean Borderless Broadcaster Info + Space-Aware Server Picker (omitted completely if match has zero real streams) */}
          {showBroadcasterServerBar && (
            <div
              className={`shrink-0 surface-card rounded-[18px] px-3.5 py-2.5 sm:px-5 sm:py-3 flex flex-nowrap sm:flex-wrap items-center gap-2.5 sm:gap-3 ${
                displayBroadcasterChannel ? 'justify-between' : 'justify-end'
              }`}
            >
              {/* Borderless channel/broadcaster identity — hidden completely on Matches when broadcaster is unknown */}
              {displayBroadcasterChannel && (
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <ChannelLogoBadge
                    channelId={displayBroadcasterChannel.id}
                    name={displayBroadcasterChannel.name}
                    shortCode={displayBroadcasterChannel.shortCode}
                    logoUrl={displayBroadcasterChannel.logoUrl}
                    accent={displayBroadcasterChannel.accent}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-[13px] sm:text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)] truncate leading-snug">
                      {displayBroadcasterChannel.name}
                    </h2>
                    {activeServer && (
                      <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-[var(--text-muted)] mt-0.5 min-w-0">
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
                          <span className="truncate">{activeServer.label}</span>
                        )}
                        <span className="h-3 w-px bg-[var(--border-hairline)] shrink-0" aria-hidden="true" />
                        {activeServer.sourceSiteUrl && isSafeHttpUrl(activeServer.sourceSiteUrl) ? (
                          <a
                            href={activeServer.sourceSiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={activeServer.sourceSiteUrl}
                            className="hover:text-[var(--text-primary)] hover:underline underline-offset-2 transition-colors truncate"
                          >
                            {activeServer.sourceSiteLabel || 'iptv-org.github.io'}
                          </a>
                        ) : activeServer.sourceSiteLabel ? (
                          <span title={activeServer.sourceSiteLabel} className="truncate">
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
                    )}
                  </div>
                </div>
              )}

              {/* Server Picker Trigger (Portaled Floating Popover on Desktop + Bottom Sheet on Mobile) */}
              <div className="flex items-center gap-2 shrink-0">
                {activeServersList.length > 0 && (
                  <div ref={serverMenuRef} className="relative">
                    <button
                      ref={serverTriggerRef}
                      type="button"
                      onClick={handleOpenServerPicker}
                      aria-haspopup="listbox"
                      aria-expanded={serverMenuOpen || serverSheetOpen}
                      className="h-9 min-h-[36px] px-2.5 sm:px-3 rounded-[11px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer"
                    >
                      {playerState === 'loading' && activeServer?.kind === 'hls' ? (
                        <ArcSpinner size={12} className="text-[var(--accent-soft)] shrink-0" />
                      ) : (
                        <ServerTriggerDot status={activeServerHealth} />
                      )}
                      <span className="whitespace-nowrap">
                        {activeServer?.label || 'Server 1'}
                      </span>
                      {activeServer?.languageCode && (
                        <span className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] opacity-75">
                          {activeServer.languageCode}
                        </span>
                      )}
                      {activeServersList.length > 1 && (
                        <span className="hidden sm:inline text-[11px] text-[var(--text-muted)] tabular-nums">
                          ({activeServersList.length})
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                          serverMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

            {/* Live Match Stats, Formations & League Standings under the stream */}
            {isMatchMode && activeMatch && (
              <div className="shrink-0">
                <MatchDetailsPanel
                  detail={matchDetail && matchDetail.eventId === activeMatch.id ? matchDetail : null}
                  loading={matchDetailLoading}
                  homeName={activeMatch.home.name}
                  awayName={activeMatch.away.name}
                  homeLogo={activeMatch.home.logo}
                  awayLogo={activeMatch.away.logo}
                />
              </div>
            )}
          </OverlayScrollArea>
        )}

        {/* Browse List / Docked Right Sidebar (Hidden on Mobile while inside Watch Detail Screen) */}
        {showListPanel && (
          <section
            ref={listPanelRef}
            className={
              isDesktopBrowseCentered
                ? 'w-full max-w-5xl mx-auto flex flex-col gap-3 h-full min-h-0 overflow-y-clip overflow-x-visible'
                : isDesktopViewport
                  ? 'lg:col-span-4 flex flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-y-clip lg:overflow-x-visible'
                  : 'w-full flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden'
            }
          >
            {subTab === 'channels' ? (
              <>
                {/* Compact Channels Controls Header */}
                <div className="surface-card rounded-[18px] p-3.5 space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <div data-snow-frost="input" className="relative flex-1 min-w-0 rounded-xl overflow-hidden">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center">
                    <ThemedIcon kind="search" size={18} sub fallback={<Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />} />
                  </span>
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search channels..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none"
                  />
                </div>
                {(hasPendingChannelEdits || channelReorderMode || channelDeleteMode) && (
                  <RustButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleSaveChannelEdits}
                    className="h-9 px-3.5 shrink-0"
                  >
                    {hasPendingChannelEdits ? 'Save' : 'Done'}
                  </RustButton>
                )}
                <button
                  ref={channelMenuTriggerRef}
                  type="button"
                  onClick={handleOpenChannelMenu}
                  data-snow-surface={isDesktopViewport ? 'circle' : undefined}
                  data-snow-frost={!isDesktopViewport ? 'button' : undefined}
                  aria-label="Channel and playlist options"
                  aria-haspopup="menu"
                  aria-expanded={channelMenuOpen || channelMenuSheetOpen}
                  title="Channel & playlist options"
                  className={
                    isDesktopViewport
                      ? 'w-9 h-9 rounded-full bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-all cursor-pointer'
                      : 'w-9 h-9 rounded-xl bg-[var(--bg-subtle)]/75 hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer'
                  }
                >
                  {syncingSources ? (
                    <ArcSpinner size={15} className="text-[var(--accent-soft)]" />
                  ) : isDesktopViewport ? (
                    <MoreVertical className="w-4 h-4" />
                  ) : (
                    <ModernMenuIcon className="w-[17px] h-[17px]" />
                  )}
                </button>
              </div>

              {/* Snow-Frosted Horizontal Playlist Slider with smooth mouse click-and-drag + floating glass overlay arrows */}
              <div className="flex items-center gap-1.5">
                <div
                  data-snow-frost="card"
                  className="relative flex-1 min-w-0 p-1 rounded-[12px] frost-tab-track overflow-hidden"
                >
                  {canScrollTabsLeft && (
                    <button
                      type="button"
                      onClick={() => scrollPlaylistTabsBy(-135)}
                      aria-label="Scroll playlists left"
                      className="absolute left-1 top-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full bg-[var(--bg-card)]/65 backdrop-blur-md border border-[var(--border-hairline)] hover:bg-[var(--bg-card)]/90 text-[var(--text-primary)]/90 flex items-center justify-center shadow-sm transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <div
                    ref={playlistTabsScrollRef}
                    onScroll={syncPlaylistTabsOverflow}
                    onPointerDown={handlePlaylistTabsPointerDown}
                    onPointerMove={handlePlaylistTabsPointerMove}
                    onPointerUp={handlePlaylistTabsPointerEnd}
                    onPointerCancel={handlePlaylistTabsPointerEnd}
                    onWheel={handlePlaylistTabsWheel}
                    onClickCapture={(e) => {
                      if (suppressNextPlaylistClickRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        suppressNextPlaylistClickRef.current = false;
                      }
                    }}
                    className="w-full flex items-center gap-1 overflow-x-auto koora-playlist-scrollbar select-none cursor-grab active:cursor-grabbing"
                  >
                    {playlistTabs.map((tab) => {
                      const active = category === tab.id;
                      return (
                        <div
                          key={tab.id}
                          className={`relative shrink-0 flex items-center rounded-[8px] transition-colors duration-150 ${
                            active
                              ? 'frost-tab-active'
                              : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                          }`}
                          data-snow-frost={active ? 'tab' : undefined}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setCategory(tab.id);
                            }}
                            className={`h-7 ${
                              playlistDeleteMode && tab.deletable ? 'pl-2.5 pr-1' : 'px-2.5'
                            } rounded-[8px] text-[11.5px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer`}
                          >
                            {tab.icon === 'bein' && <BeinTabMiniLogo />}
                            {tab.icon === 'morocco' && <MoroccoTabMiniFlag />}
                            {tab.icon === 'sports' && <SportsFtaTabMiniIcon />}
                            {tab.icon === 'turkey' && <TurkishTabMiniLogo />}
                            <span className="max-w-[110px] truncate">{tab.label}</span>
                          </button>
                          {playlistDeleteMode && tab.deletable && (
                            <button
                              type="button"
                              onClick={(e) => stageDeletePlaylist(tab.id, e)}
                              aria-label={`Delete ${tab.label} playlist`}
                              title={`Delete ${tab.label} playlist`}
                              className="w-5 h-5 mr-1 text-[var(--text-primary)]/40 hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {canScrollTabsRight && (
                    <button
                      type="button"
                      onClick={() => scrollPlaylistTabsBy(135)}
                      aria-label="Scroll playlists right"
                      className="absolute right-1 top-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full bg-[var(--bg-card)]/65 backdrop-blur-md border border-[var(--border-hairline)] hover:bg-[var(--bg-card)]/90 text-[var(--text-primary)]/90 flex items-center justify-center shadow-sm transition-all cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {playlistDeleteMode && !hasPendingChannelEdits && (
                  <button
                    type="button"
                    onClick={() => setPlaylistDeleteMode(false)}
                    className="h-9 px-2.5 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[11.5px] font-medium text-[var(--text-primary)] shrink-0 transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                )}
              </div>
            </div>

            {/* Channel Card List (Home-matched pull-to-refresh sits cleanly below Search header, above cards only) */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              {!isDesktopViewport && (
                <div
                  ref={pullBadgeRef}
                  aria-hidden="true"
                  style={{ opacity: 0, transform: 'translate3d(0, 0px, 0) scale(0.72)' }}
                  className="pointer-events-none absolute -top-1 left-0 right-0 z-20 flex items-center justify-center will-change-transform"
                >
                  <div ref={pullSpinnerRef} className="will-change-transform">
                    <ArcSpinner
                      size={26}
                      className="text-[var(--text-primary)] opacity-75"
                      progress={1}
                      spinning={pullRefreshing}
                    />
                  </div>
                </div>
              )}
              <div
                ref={pullContentRef}
                className="flex-1 min-h-0 flex flex-col will-change-transform"
              >
            <OverlayScrollArea
              scrollRef={mobileListScrollRef}
              disableInertia={channelReorderMode || Boolean(touchDragChannelId)}
              disableTopBounce={!isDesktopViewport}
              className="flex-1 min-h-0"
              viewportClassName="space-y-2 pb-6 lg:pb-2"
              containOverscroll
            >
              {filteredChannels.length === 0 ? (
                <div className="surface-card rounded-[16px] py-10 px-5 text-center space-y-2.5">
                  <Tv className="w-5 h-5 text-[var(--text-muted)] mx-auto" />
                  <p className="text-xs text-[var(--text-muted)]">
                    {category === 'my-streams'
                      ? 'No custom streams added yet.'
                      : 'No channels match your filter.'}
                  </p>
                  <RustButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFormError(null);
                      setAddOpen(true);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Stream
                  </RustButton>
                </div>
              ) : (
                <DndContext
                  sensors={dndSensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleChannelDragStart}
                  onDragCancel={handleChannelDragCancel}
                  onDragEnd={handleChannelDragEnd}
                >
                  <SortableContext
                    items={filteredChannels.map((c) => c.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {filteredChannels.map((ch) => {
                      const isSelected = ch.id === activeChannel?.id;
                      return (
                        <SortableChannelRow
                          key={ch.id}
                          channel={ch}
                          isSelected={isSelected}
                          showSelectedBadge={showStage && stageKind === 'channel' && isSelected}
                          isDesktopBrowseCentered={isDesktopBrowseCentered}
                          deleteMode={channelDeleteMode}
                          reorderMode={channelReorderMode}
                          touchDraggingThis={touchDragChannelId === ch.id}
                          touchDragOffsetY={touchDragChannelId === ch.id ? touchDragOffsetY : 0}
                          onSelect={handleSelectChannel}
                          onStageDelete={stageDeleteChannel}
                          onTouchLongPressStart={handleTouchLongPressStart}
                          onTouchLongPressMove={handleTouchLongPressMove}
                          onTouchLongPressEnd={handleTouchLongPressEnd}
                        />
                      );
                    })}
                  </SortableContext>
                  {typeof document !== 'undefined' &&
                    createPortal(
                      <DragOverlay
                        adjustScale={false}
                        dropAnimation={{ duration: 180, easing: 'ease-out' }}
                      >
                        {(() => {
                          const activeCh = activeDragChannelId
                            ? filteredChannels.find((c) => c.id === activeDragChannelId)
                            : null;
                          if (!activeCh) return null;
                          const isSelected = activeCh.id === activeChannel?.id;
                          return (
                            <div
                              className={`w-full rounded-[16px] surface-card ${
                                isDesktopBrowseCentered ? 'px-5 py-3.5' : 'px-3.5 py-3'
                              } flex items-center justify-between gap-3 cursor-grabbing select-none shadow-[0_18px_40px_rgba(0,0,0,0.52)] ring-1 ring-[var(--accent-core)]/55`}
                            >
                              <ChannelRowInner
                                channel={activeCh}
                                showSelectedBadge={showStage && stageKind === 'channel' && isSelected}
                                deleteMode={false}
                                reorderMode
                              />
                            </div>
                          );
                        })()}
                      </DragOverlay>,
                      document.body
                    )}
                </DndContext>
              )}
            </OverlayScrollArea>
              </div>
            </div>
              </>
            ) : (
              <>
                {/* Matches Controls Header */}
                <div className="surface-card rounded-[18px] p-3.5 space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <div data-snow-frost="input" className="relative flex-1 min-w-0 rounded-xl overflow-hidden">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center">
                    <ThemedIcon kind="search" size={18} sub fallback={<Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />} />
                  </span>
                  <input
                    type="text"
                    value={matchQuery}
                    onChange={(e) => setMatchQuery(e.target.value)}
                    placeholder="Search team or league..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void fetchLiveMatches()}
                  disabled={matchesLoading}
                  data-snow-surface="circle"
                  aria-label="Refresh matches"
                  title="Refresh matches"
                  className="group w-9 h-9 rounded-full bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-all cursor-pointer"
                >
                  <MinimalResetIcon
                    gradientHover
                    className={`w-[17px] h-[17px] ${
                      matchesLoading ? 'animate-reload-spin text-[var(--accent-soft)]' : ''
                    }`}
                  />
                </button>
              </div>

              <div data-snow-frost="card" className="grid grid-cols-4 gap-0.5 p-1 rounded-[12px] frost-tab-track">
                {matchFilterTabs.map((tab) => {
                  const active = matchFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-snow-frost={active ? 'tab' : undefined}
                      onClick={() => setMatchFilter(tab.id)}
                      className={`h-7 rounded-[8px] text-[11.5px] whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                        active
                          ? 'frost-tab-active'
                          : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Match Card List (Home-matched pull-to-refresh sits cleanly below Search header, above cards only) */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              {!isDesktopViewport && (
                <div
                  ref={pullBadgeRef}
                  aria-hidden="true"
                  style={{ opacity: 0, transform: 'translate3d(0, 0px, 0) scale(0.72)' }}
                  className="pointer-events-none absolute -top-1 left-0 right-0 z-20 flex items-center justify-center will-change-transform"
                >
                  <div ref={pullSpinnerRef} className="will-change-transform">
                    <ArcSpinner
                      size={26}
                      className="text-[var(--text-primary)] opacity-75"
                      progress={1}
                      spinning={pullRefreshing}
                    />
                  </div>
                </div>
              )}
              <div
                ref={pullContentRef}
                className="flex-1 min-h-0 flex flex-col will-change-transform"
              >
            <OverlayScrollArea
              scrollRef={mobileListScrollRef}
              disableTopBounce={!isDesktopViewport}
              className="flex-1 min-h-0"
              viewportClassName="space-y-2 pb-6 lg:pb-2"
              containOverscroll
            >
              {matchFilter === 'replays' ? (
                replaysLoading ? (
                  <div className="surface-card rounded-[16px] py-10 px-5 text-center">
                    <p className="text-xs text-[var(--text-muted)]">Checking live TV replay schedules...</p>
                  </div>
                ) : verifiedReplays.length === 0 ? (
                  <div className="surface-card rounded-[16px] py-10 px-5 text-center space-y-1.5">
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      No match replays currently airing on TV schedules.
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Only verified on-air match replays appear here.
                    </p>
                  </div>
                ) : (
                  verifiedReplays.map((rp) => {
                    const targetCh = allChannels.find((c) => c.id === rp.channelId);
                    return (
                      <button
                        key={rp.id}
                        type="button"
                        onClick={() => {
                          if (targetCh) {
                            handleSelectChannel(targetCh);
                          }
                        }}
                        className="w-full text-left rounded-[16px] surface-card px-3.5 py-3 flex items-center gap-3 hover:brightness-105 active:scale-[0.995] transition-all cursor-pointer"
                      >
                        {targetCh && (
                          <ChannelLogoBadge
                            channelId={targetCh.id}
                            name={targetCh.name}
                            shortCode={targetCh.shortCode}
                            logoUrl={targetCh.logoUrl}
                            accent={targetCh.accent}
                            size="sm"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-[2px] rounded-[4px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] text-[8.5px] font-bold tracking-wider leading-none shrink-0">
                              REPLAY
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)] truncate">
                              {rp.channelName}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-[var(--text-primary)] truncate mt-1">
                            {rp.title}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )
              ) : matchesLoading && matches.length === 0 ? (
                <div className="surface-card rounded-[16px] py-10 px-5 text-center">
                  <p className="text-xs text-[var(--text-muted)]">Checking matches...</p>
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="surface-card rounded-[16px] py-10 px-5 text-center">
                  <p className="text-xs text-[var(--text-muted)]">
                    {matchFilter === 'in'
                      ? 'No live matches right now.'
                      : 'No matches found.'}
                  </p>
                </div>
              ) : (
                filteredMatches.map((m) => {
                  const isSelected = m.id === activeMatch?.id;
                  const isLive = m.state === 'in';
                  const isReplayView = false;
                  return (
                    <div
                      key={m.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => prefetchMatchDetail(m)}
                      onFocus={() => prefetchMatchDetail(m)}
                      onClick={() => handleSelectMatch(m)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectMatch(m);
                        }
                      }}
                      className={`group relative overflow-hidden w-full rounded-[16px] surface-card ${
                        isDesktopBrowseCentered ? 'px-6 py-3.5' : 'px-3 py-2.5'
                      } cursor-pointer hover:brightness-105 active:scale-[0.995] transition-all focus-visible:outline-none ${
                        showStage && stageKind === 'match' && isSelected ? 'surface-card-selected' : ''
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[16px] koora-match-pattern opacity-80 group-hover:opacity-100 transition-opacity duration-200"
                      />
                      <div className="relative z-10 grid grid-cols-3 items-center gap-2">
                        {/* Home Team: Crest + Compact Name */}
                        <div className="flex flex-col items-center gap-1 min-w-0">
                          <TeamCrest name={m.home.name} logo={m.home.logo} size="md" />
                          <span className="text-[10.5px] font-medium text-[var(--text-muted)] opacity-80 truncate max-w-full text-center leading-tight">
                            {m.home.name}
                          </span>
                        </div>

                        {/* Center: Small Red LIVE Badge or Matte REPLAY Badge + Bigger Score + Clearer FT/HT/Minute/Local Kickoff */}
                        <div className="flex flex-col items-center justify-center gap-0.5 min-w-0">
                          {isLive ? (
                            <span className="mb-0.5 px-1.5 py-[2px] rounded-[4px] bg-red-600 text-white text-[8.5px] font-bold tracking-wider leading-none">
                              LIVE
                            </span>
                          ) : isReplayView ? (
                            <span className="mb-0.5 px-1.5 py-[2px] rounded-[4px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] text-[8.5px] font-bold tracking-wider leading-none">
                              REPLAY
                            </span>
                          ) : null}
                          <span className="text-[19px] font-bold tracking-tight tabular-nums text-[var(--text-primary)] leading-tight">
                            {m.state === 'pre'
                              ? formatMatchKickoff(m.date) || 'VS'
                              : `${m.home.score || '0'} - ${m.away.score || '0'}`}
                          </span>
                          <span
                            className={`text-[11.5px] font-semibold tabular-nums truncate max-w-full ${
                              isLive
                                ? 'text-[var(--accent-soft)]'
                                : m.state === 'post'
                                  ? 'text-[var(--text-secondary)]'
                                  : 'text-[var(--text-muted)] font-medium opacity-80'
                            }`}
                          >
                            {isLive
                              ? formatLiveStatusLabel(m.clock, m.statusDetail)
                              : m.state === 'post'
                                ? m.statusDetail || 'FT'
                                : m.league}
                          </span>
                        </div>

                        {/* Away Team: Crest + Compact Name */}
                        <div className="flex flex-col items-center gap-1 min-w-0">
                          <TeamCrest name={m.away.name} logo={m.away.logo} size="md" />
                          <span className="text-[10.5px] font-medium text-[var(--text-muted)] opacity-80 truncate max-w-full text-center leading-tight">
                            {m.away.name}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </OverlayScrollArea>
              </div>
            </div>
              </>
            )}
          </section>
        )}
      </div>

      {/* Minimalist Add Stream / Import M3U Modal */}
      <ActionSheet open={addOpen} onClose={() => setAddOpen(false)} title="Add Stream">
        <div className="space-y-3.5">
          {/* Frosted Mode Switcher */}
          <div className="grid grid-cols-2 gap-0.5 p-1 rounded-[12px] frost-tab-track">
            {([
              { id: 'single', label: 'Single Stream' },
              { id: 'm3u', label: 'Import M3U' },
            ] as const).map((tab) => {
              const active = addTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-snow-frost={active ? 'tab' : undefined}
                  onClick={() => {
                    setAddTab(tab.id);
                    setFormError(null);
                  }}
                  className={`h-8 rounded-[8px] text-xs transition-all cursor-pointer ${
                    active
                      ? 'frost-tab-active'
                      : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {addTab === 'single' ? (
            <form onSubmit={handleSaveCustomChannel} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Channel name"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Mode</label>
                <div className="grid grid-cols-2 gap-0.5 p-1 rounded-[12px] frost-tab-track">
                  {(['hls', 'iframe'] as const).map((k) => {
                    const active = newKind === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        data-snow-frost={active ? 'tab' : undefined}
                        onClick={() => setNewKind(k)}
                        className={`h-7 rounded-[8px] text-xs transition-all cursor-pointer ${
                          active
                            ? 'frost-tab-active'
                            : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {k === 'hls' ? 'HLS' : 'Embed'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Server 1</label>
                <input
                  type="text"
                  inputMode="url"
                  value={newUrl1}
                  onChange={(e) => setNewUrl1(e.target.value)}
                  placeholder="Stream URL"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Server 2</label>
                <input
                  type="text"
                  inputMode="url"
                  value={newUrl2}
                  onChange={(e) => setNewUrl2(e.target.value)}
                  placeholder="Backup URL (optional)"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Logo</label>
                <input
                  type="url"
                  value={newLogoUrl}
                  onChange={(e) => setNewLogoUrl(e.target.value)}
                  placeholder="Logo URL (optional)"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
                />
              </div>

              {formError && <p className="text-[11.5px] text-red-400">{formError}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <RustButton type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                  Cancel
                </RustButton>
                <RustButton type="submit" variant="primary" size="sm">
                  Save
                </RustButton>
              </div>
            </form>
          ) : (
            <form onSubmit={handleImportM3uSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Playlist File</label>
                <input
                  ref={m3uFileInputRef}
                  type="file"
                  accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
                  onChange={handleM3uFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  data-snow-frost="card"
                  onClick={() => m3uFileInputRef.current?.click()}
                  className="group w-full px-4 py-5 rounded-2xl bg-[color-mix(in_srgb,var(--accent-core)_5%,transparent)] hover:bg-[color-mix(in_srgb,var(--accent-core)_10%,transparent)] border-2 border-dashed border-white/15 hover:border-[var(--accent-soft)]/75 flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-[var(--accent-soft)] transition-transform group-hover:-translate-y-0.5" />
                  <span className="truncate max-w-full">
                    {m3uFileName || 'Upload .m3u / .m3u8'}
                  </span>
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Source Name</label>
                <input
                  type="text"
                  value={m3uFileName}
                  onChange={(e) => setM3uFileName(e.target.value)}
                  placeholder="my-playlist.m3u"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">Playlist Text</label>
                <textarea
                  rows={3}
                  value={m3uRawText}
                  onChange={(e) => setM3uRawText(e.target.value)}
                  placeholder="Paste #EXTM3U content..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-input)] border-0 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none resize-none"
                />
              </div>

              {formError && <p className="text-[11.5px] text-red-400">{formError}</p>}

              <div className="flex items-center justify-between gap-2 pt-1">
                {customChannels.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearAllCustom}
                    className="text-xs text-red-400/85 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    Clear ({customChannels.length})
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <RustButton type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                    Cancel
                  </RustButton>
                  <RustButton type="submit" variant="primary" size="sm">
                    Import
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
        title={activeMatch ? `${activeMatch.home.name} vs ${activeMatch.away.name}` : 'Add Stream'}
      >
        <form onSubmit={handleSaveMatchStream} className="space-y-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--text-muted)]">Stream URL</label>
            <input
              type="text"
              inputMode="url"
              value={matchStreamUrl}
              onChange={(e) => setMatchStreamUrl(e.target.value)}
              placeholder="Stream or embed URL"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 outline-none shadow-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--text-muted)]">Mode</label>
            <div className="grid grid-cols-3 gap-0.5 p-1 rounded-[12px] frost-tab-track">
              {(['auto', 'hls', 'iframe'] as const).map((mode) => {
                const active = matchStreamKind === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    data-snow-frost={active ? 'tab' : undefined}
                    onClick={() => setMatchStreamKind(mode)}
                    className={`h-7 rounded-[8px] text-xs transition-all cursor-pointer ${
                      active
                        ? 'frost-tab-active'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mode === 'auto' ? 'Auto' : mode === 'hls' ? 'HLS' : 'Embed'}
                  </button>
                );
              })}
            </div>
          </div>

          {matchStreamError && <p className="text-[11.5px] text-red-400">{matchStreamError}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <RustButton type="button" variant="secondary" size="sm" onClick={() => setMatchStreamOpen(false)}>
              Cancel
            </RustButton>
            <RustButton type="submit" variant="primary" size="sm">
              Play
            </RustButton>
          </div>
        </form>
      </ActionSheet>

      {/* Portaled Space-Aware Floating Server Popover (Desktop — snow-frosted, never pushes layout, flips above/below with exact 8px gap) */}
      {serverMenuOpen &&
        activeServersList.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={serverPopoverRef}
            data-snow-frost="card"
            role="listbox"
            aria-label="Stream servers"
            style={{
              top: serverMenuPos.placement === 'bottom' ? serverMenuPos.top : undefined,
              bottom: serverMenuPos.placement === 'top' ? serverMenuPos.bottom : undefined,
              left: serverMenuPos.left,
              visibility: serverMenuPos.ready ? 'visible' : 'hidden',
              transformOrigin: serverMenuPos.placement === 'top' ? 'bottom right' : 'top right',
            }}
            className="desktop-popover fixed z-[90] min-w-[234px] max-w-[284px] max-h-[min(320px,calc(100vh-24px))] overflow-y-auto no-scrollbar rounded-[14px] p-1.5 space-y-0.5 animate-popover-pop select-none"
          >
            {activeServersList.map((srv, idx) => {
              const isSelected = idx === safeServerIdx;
              const health = serverHealthMap[srv.url];
              const srcMeta = formatStreamSource(srv.url);
              return (
                <button
                  key={srv.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-snow-frost={isSelected ? 'row' : undefined}
                  onClick={() => handleSelectServer(idx)}
                  className={`relative overflow-hidden w-full px-2 py-1.5 rounded-[10px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                      : 'hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <ServerStatusTile index={idx} status={health} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium truncate text-[var(--text-primary)] leading-tight flex items-center gap-1.5">
                        <span className="truncate">{srv.label}</span>
                        {srv.languageCode && (
                          <span className="text-[9.5px] font-semibold tracking-wider text-[var(--text-muted)] opacity-70 shrink-0">
                            {srv.languageCode}
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5 leading-tight">
                        {srv.sourceSiteLabel || srcMeta.label}
                      </p>
                    </div>
                  </div>
                  {isSelected && (
                    <span className="shrink-0">
                      <OrangeCheckCircle checked size="sm" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}

      {/* Mobile Bottom Sheet Server Picker */}
      <ActionSheet
        open={serverSheetOpen}
        onClose={() => setServerSheetOpen(false)}
        title="Select Server"
        showHeader
      >
        <div className="space-y-2">
          {activeServersList.map((srv, idx) => {
            const isSelected = idx === safeServerIdx;
            const health = serverHealthMap[srv.url];
            const srcMeta = formatStreamSource(srv.url);
            return (
              <button
                key={srv.id}
                type="button"
                data-snow-frost="row"
                onClick={() => handleSelectServer(idx)}
                className={`relative overflow-hidden w-full min-h-[54px] px-3.5 py-2.5 rounded-[15px] flex items-center justify-between gap-3 text-left transition-transform duration-100 active:scale-[0.985] ${
                  isSelected
                    ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]'
                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <ServerStatusTile index={idx} status={health} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium leading-snug truncate flex items-center gap-1.5">
                      <span className="truncate">{srv.label}</span>
                      {srv.languageCode && (
                        <span className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] opacity-70 shrink-0">
                          {srv.languageCode}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] leading-tight text-[var(--text-muted)] truncate mt-0.5">
                      {srv.sourceSiteLabel || srcMeta.label}
                    </p>
                  </div>
                </div>
                {isSelected && (
                  <span className="shrink-0">
                    <OrangeCheckCircle checked size="sm" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </ActionSheet>

      {/* Desktop Right-Click Context Menu (matching Messages popover style) */}
      {contextMenu &&
        isDesktopViewport &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[95]"
              onClick={() => setContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu(null);
              }}
            />
            <div
              data-snow-frost="card"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="fixed z-[96] w-[204px] rounded-[13px] desktop-popover p-1.5 animate-popover-pop select-none overflow-hidden"
            >
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  if (subTab === 'matches') {
                    void fetchLiveMatches();
                    if (isMatchMode && activeMatch?.id) {
                      void fetchMatchDetailById(activeMatch.id, activeMatch.league).then((res) => {
                        if (res) setMatchDetail(res);
                      });
                    }
                  } else {
                    void syncLivePlaylists();
                  }
                }}
                className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <MinimalResetIcon className="w-[15px] h-[15px] text-[var(--text-secondary)] shrink-0" />
                <span>{subTab === 'matches' ? 'Refresh Matches' : 'Refresh Channels'}</span>
              </button>

              {showStage && activeServer && (
                <button
                  type="button"
                  onClick={(e) => {
                    setContextMenu(null);
                    handleReloadStream(e);
                  }}
                  className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <MinimalResetIcon className="w-[15px] h-[15px] text-[var(--accent-soft)] shrink-0" />
                  <span>Reload Stream</span>
                </button>
              )}

              {subTab === 'channels' && (
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    setFormError(null);
                    setAddOpen(true);
                  }}
                  className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-[15px] h-[15px] text-[var(--text-secondary)] shrink-0" />
                  <span>Add Stream / M3U</span>
                </button>
              )}

              {onChangeSubTab && (
                <>
                  <div className="my-1 h-px bg-[var(--border-hairline)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      onChangeSubTab(subTab === 'matches' ? 'channels' : 'matches');
                    }}
                    className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    {subTab === 'matches' ? (
                      <>
                        <Tv className="w-[15px] h-[15px] text-[var(--text-secondary)] shrink-0" />
                        <span>Switch to Channels</span>
                      </>
                    ) : (
                      <>
                        <Trophy className="w-[15px] h-[15px] text-[var(--text-secondary)] shrink-0" />
                        <span>Switch to Matches</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </>,
          document.body
        )}

      {/* Portaled Snow-Frosted Channel & Playlist Actions Popover (Desktop) */}
      {channelMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={channelMenuPopoverRef}
            data-snow-frost="card"
            role="menu"
            aria-label="Channel and playlist options"
            style={{
              top: channelMenuPos.placement === 'bottom' ? channelMenuPos.top : undefined,
              bottom: channelMenuPos.placement === 'top' ? channelMenuPos.bottom : undefined,
              left: channelMenuPos.left,
              visibility: channelMenuPos.ready ? 'visible' : 'hidden',
              transformOrigin: channelMenuPos.placement === 'top' ? 'bottom right' : 'top right',
            }}
            className="desktop-popover fixed z-[92] w-[224px] rounded-[14px] p-1.5 space-y-0.5 animate-popover-pop select-none overflow-hidden"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setChannelMenuOpen(false);
                setFormError(null);
                setAddOpen(true);
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[12.5px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent-soft)] shrink-0" />
              <span>Add Stream / Import M3U</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={syncingSources}
              onClick={() => {
                setChannelMenuOpen(false);
                void syncLivePlaylists();
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-[var(--bg-subtle)] text-[12.5px] font-medium text-[var(--text-primary)] flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <MinimalResetIcon
                className={`w-[15px] h-[15px] text-[var(--text-secondary)] shrink-0 ${
                  syncingSources ? 'animate-reload-spin text-[var(--accent-soft)]' : ''
                }`}
              />
              <span>Refresh Channels</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setChannelMenuOpen(false);
                setChannelReorderMode((prev) => {
                  const next = !prev;
                  if (next) setChannelDeleteMode(false);
                  return next;
                });
              }}
              className={`w-full h-9 px-2.5 rounded-[9px] text-[12.5px] font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                channelReorderMode
                  ? 'bg-[color-mix(in_srgb,var(--accent-core)_14%,transparent)] text-[var(--accent-soft)]'
                  : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <ArrowUpDown className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              <span>{channelReorderMode ? 'Done Reordering' : 'Reorder Channels'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setChannelMenuOpen(false);
                setChannelDeleteMode((prev) => {
                  const next = !prev;
                  if (next) setChannelReorderMode(false);
                  return next;
                });
              }}
              className={`w-full h-9 px-2.5 rounded-[9px] text-[12.5px] font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                channelDeleteMode
                  ? 'bg-red-500/12 text-red-400'
                  : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <Trash2 className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              <span>{channelDeleteMode ? 'Done Deleting Channels' : 'Delete Channels'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setChannelMenuOpen(false);
                setPlaylistDeleteMode((prev) => !prev);
              }}
              className={`w-full h-9 px-2.5 rounded-[9px] text-[12.5px] font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                playlistDeleteMode
                  ? 'bg-red-500/12 text-red-400'
                  : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <Trash2 className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              <span>{playlistDeleteMode ? 'Done Deleting Playlists' : 'Delete Playlists'}</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-hairline)]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setChannelMenuOpen(false);
                setConfirmAction({ kind: 'reset-all' });
              }}
              className="w-full h-9 px-2.5 rounded-[9px] hover:bg-red-500/10 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-red-400 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-[15px] h-[15px] shrink-0" />
              <span>Reset Playlists & Channels</span>
            </button>
          </div>,
          document.body
        )}

      {/* Mobile Channel & Playlist Actions Bottom Sheet */}
      <ActionSheet
        open={channelMenuSheetOpen}
        onClose={() => setChannelMenuSheetOpen(false)}
        title="Channels & Playlists"
        showHeader
      >
        <div className="space-y-2">
          <button
            type="button"
            data-snow-frost="row"
            onClick={() => {
              setChannelMenuSheetOpen(false);
              setFormError(null);
              setAddOpen(true);
            }}
            className="relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[13.5px] font-medium text-[var(--text-primary)] flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer"
          >
            <Plus className="w-[18px] h-[18px] text-[var(--accent-soft)] shrink-0" />
            <span>Add Stream / Import M3U</span>
          </button>

          <button
            type="button"
            data-snow-frost="row"
            disabled={syncingSources}
            onClick={() => {
              setChannelMenuSheetOpen(false);
              void syncLivePlaylists();
            }}
            className="relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[13.5px] font-medium text-[var(--text-primary)] flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer disabled:opacity-50"
          >
            <MinimalResetIcon
              className={`w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0 ${
                syncingSources ? 'animate-reload-spin text-[var(--accent-soft)]' : ''
              }`}
            />
            <span>Refresh Channels</span>
          </button>

          <button
            type="button"
            data-snow-frost="row"
            onClick={() => {
              setChannelMenuSheetOpen(false);
              setChannelReorderMode((prev) => {
                const next = !prev;
                if (next) setChannelDeleteMode(false);
                return next;
              });
            }}
            className={`relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] text-[13.5px] font-medium flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer ${
              channelReorderMode
                ? 'bg-[color-mix(in_srgb,var(--accent-core)_15%,transparent)] text-[var(--accent-soft)]'
                : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[var(--text-primary)]'
            }`}
          >
            <ArrowUpDown className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />
            <span>{channelReorderMode ? 'Done Reordering' : 'Reorder Channels'}</span>
          </button>

          <button
            type="button"
            data-snow-frost="row"
            onClick={() => {
              setChannelMenuSheetOpen(false);
              setChannelDeleteMode((prev) => {
                const next = !prev;
                if (next) setChannelReorderMode(false);
                return next;
              });
            }}
            className={`relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] text-[13.5px] font-medium flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer ${
              channelDeleteMode
                ? 'bg-red-500/15 text-red-400'
                : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[var(--text-primary)]'
            }`}
          >
            <Trash2 className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />
            <span>{channelDeleteMode ? 'Done Deleting Channels' : 'Delete Channels'}</span>
          </button>

          <button
            type="button"
            data-snow-frost="row"
            onClick={() => {
              setChannelMenuSheetOpen(false);
              setPlaylistDeleteMode((prev) => !prev);
            }}
            className={`relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] text-[13.5px] font-medium flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer ${
              playlistDeleteMode
                ? 'bg-red-500/15 text-red-400'
                : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-active-row)] text-[var(--text-primary)]'
            }`}
          >
            <Trash2 className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />
            <span>{playlistDeleteMode ? 'Done Deleting Playlists' : 'Delete Playlists'}</span>
          </button>

          <button
            type="button"
            data-snow-frost="row"
            onClick={() => {
              setChannelMenuSheetOpen(false);
              setConfirmAction({ kind: 'reset-all' });
            }}
            className="relative overflow-hidden w-full min-h-[50px] px-3.5 py-2.5 rounded-[14px] bg-[var(--bg-subtle)] hover:bg-red-500/12 text-[13.5px] font-medium text-red-400/90 flex items-center gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer"
          >
            <RotateCcw className="w-[18px] h-[18px] shrink-0" />
            <span>Reset Playlists & Channels</span>
          </button>
        </div>
      </ActionSheet>

      {/* Delete Channel / Delete Playlist / Reset Confirmation: Centered Modal on Desktop, Bottom Sheet on Mobile */}
      {confirmAction && isDesktopViewport && typeof document !== 'undefined'
        ? createPortal(
            <div
              onClick={() => setConfirmAction(null)}
              className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-backdrop"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                data-snow-frost="card"
                role="dialog"
                aria-modal="true"
                className="w-full max-w-[400px] surface-card rounded-[20px] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.65)] border border-[var(--border-hairline)] space-y-4"
              >
                <h3 className="font-display text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {confirmAction.kind === 'delete-channel'
                    ? 'Delete Channel?'
                    : confirmAction.kind === 'delete-playlist'
                      ? 'Delete Playlist?'
                      : 'Reset Playlists & Channels?'}
                </h3>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  {confirmAction.kind === 'delete-channel' && (
                    <>
                      Remove <span className="font-semibold text-[var(--text-primary)]">{confirmAction.channel.name}</span> from your channels list? Click Save afterward to apply permanently.
                    </>
                  )}
                  {confirmAction.kind === 'delete-playlist' && (
                    <>
                      Remove the <span className="font-semibold text-[var(--text-primary)]">{confirmAction.label}</span> playlist
                      {confirmAction.count > 0 ? ` (${confirmAction.count} ${confirmAction.count === 1 ? 'channel' : 'channels'})` : ''}? Click Save afterward to apply permanently.
                    </>
                  )}
                  {confirmAction.kind === 'reset-all' && (
                    <>
                      Restore all default Morocco &amp; beIN playlists and channels, and clear imported playlists and hidden items?
                    </>
                  )}
                </p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <RustButton type="button" variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                    Cancel
                  </RustButton>
                  <button
                    type="button"
                    onClick={executeConfirmAction}
                    className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-xs font-semibold text-white transition-all cursor-pointer"
                  >
                    {confirmAction.kind === 'reset-all' ? 'Reset' : 'Delete'}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : (
          <ActionSheet
            open={Boolean(confirmAction)}
            onClose={() => setConfirmAction(null)}
            title={
              confirmAction?.kind === 'delete-channel'
                ? 'Delete Channel?'
                : confirmAction?.kind === 'delete-playlist'
                  ? 'Delete Playlist?'
                  : 'Reset Playlists & Channels?'
            }
            showHeader
          >
            <div className="space-y-4">
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {confirmAction?.kind === 'delete-channel' && (
                  <>
                    Remove <span className="font-semibold text-[var(--text-primary)]">{confirmAction.channel.name}</span> from your channels list? Tap Save afterward to apply permanently.
                  </>
                )}
                {confirmAction?.kind === 'delete-playlist' && (
                  <>
                    Remove the <span className="font-semibold text-[var(--text-primary)]">{confirmAction.label}</span> playlist
                    {confirmAction.count > 0 ? ` (${confirmAction.count} ${confirmAction.count === 1 ? 'channel' : 'channels'})` : ''}? Tap Save afterward to apply permanently.
                  </>
                )}
                {confirmAction?.kind === 'reset-all' && (
                  <>
                    Restore all default Morocco &amp; beIN playlists and channels, and clear imported playlists and hidden items?
                  </>
                )}
              </p>
              <div className="flex items-center justify-end gap-2">
                <RustButton type="button" variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                  Cancel
                </RustButton>
                <button
                  type="button"
                  onClick={executeConfirmAction}
                  className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-xs font-semibold text-white transition-all cursor-pointer"
                >
                  {confirmAction?.kind === 'reset-all' ? 'Reset' : 'Delete'}
                </button>
              </div>
            </div>
          </ActionSheet>
        )}
      <StreamDiagnosticsModal open={diagModalOpen} onClose={() => setDiagModalOpen(false)} />
    </div>
  );
};
