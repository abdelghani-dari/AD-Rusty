export interface BuiltinBeinServerSpec {
  id: string;
  label: string;
  url: string;
  kind: 'hls' | 'iframe';
  sourceSiteLabel: string;
}

export interface BuiltinBeinChannelSpec {
  id: string;
  name: string;
  shortCode: string;
  subtitle: string;
  category: 'bein';
  region: string;
  logoUrl: string;
  accent: string;
  matchTokens: string[];
  servers: BuiltinBeinServerSpec[];
}

const BASE_OTT = 'http://main.light-ott.net:80/play/live.php?mac=A0:BB:3E:02:40:2B&stream=';
const SRC_4K = 'bein-sports-4k.m3u';
const SRC_HEVC = 'bein-sports-hevc.m3u';

function tsUrl(streamId: number): string {
  return `${BASE_OTT}${streamId}&extension=ts`;
}

function buildNumberedBein(
  num: number,
  s1: number,
  s2: number,
  s3: number,
  hevc: number
): BuiltinBeinChannelSpec {
  return {
    id: `bein-sports-${num}`,
    name: `beIN SPORTS ${num} 4K`,
    shortCode: `B${num}`,
    subtitle: 'beIN SPORTS 4K & HEVC',
    category: 'bein',
    region: 'MENA',
    logoUrl: '',
    accent: '#6D28D9',
    matchTokens: [
      `bein sports ${num}`,
      `bein sport ${num}`,
      `bein ${num}`,
      `bein sports hd ${num}`,
      `bein sports premium ${num}`,
      ...(num === 1 ? ['bein sports', 'bein sports en espanol', 'bein sports connect'] : []),
    ],
    servers: [
      { id: `bein-${num}-4k-1`, label: '4K Server 1', url: tsUrl(s1), kind: 'hls', sourceSiteLabel: SRC_4K },
      { id: `bein-${num}-4k-2`, label: '4K Server 2', url: tsUrl(s2), kind: 'hls', sourceSiteLabel: SRC_4K },
      { id: `bein-${num}-4k-3`, label: '4K Server 3', url: tsUrl(s3), kind: 'hls', sourceSiteLabel: SRC_4K },
      { id: `bein-${num}-hevc`, label: 'HEVC Server', url: tsUrl(hevc), kind: 'hls', sourceSiteLabel: SRC_HEVC },
    ],
  };
}

export const BUILTIN_BEIN_CHANNELS: BuiltinBeinChannelSpec[] = [
  buildNumberedBein(1, 242268, 985127, 985136, 798795),
  buildNumberedBein(2, 242267, 985128, 985137, 798796),
  buildNumberedBein(3, 242266, 985129, 985138, 798797),
  buildNumberedBein(4, 242265, 985130, 985139, 798798),
  buildNumberedBein(5, 242264, 985131, 985140, 798799),
  buildNumberedBein(6, 242263, 985132, 985141, 798800),
  buildNumberedBein(7, 242262, 985133, 985142, 798802),
  buildNumberedBein(8, 242261, 985134, 985143, 798804),
  buildNumberedBein(9, 242260, 985135, 985144, 798805),
  {
    id: 'bein-sports-global-4k',
    name: 'beIN SPORTS GLOBAL 4K',
    shortCode: 'BGL',
    subtitle: 'beIN SPORTS 4K',
    category: 'bein',
    region: 'MENA',
    logoUrl: '',
    accent: '#6D28D9',
    matchTokens: ['bein sports global', 'bein global'],
    servers: [
      { id: 'bein-global-4k-1', label: '4K Server 1', url: tsUrl(242287), kind: 'hls', sourceSiteLabel: SRC_4K },
      { id: 'bein-global-4k-2', label: '4K Server 2', url: tsUrl(985125), kind: 'hls', sourceSiteLabel: SRC_4K },
    ],
  },
  {
    id: 'bein-sports-news-4k',
    name: 'beIN SPORTS NEWS 4K',
    shortCode: 'BNS',
    subtitle: 'beIN SPORTS 4K & News',
    category: 'bein',
    region: 'MENA',
    logoUrl: '',
    accent: '#6D28D9',
    matchTokens: ['bein sports news', 'bein news'],
    servers: [
      { id: 'bein-news-4k-1', label: '4K Server 1', url: tsUrl(242288), kind: 'hls', sourceSiteLabel: SRC_4K },
      { id: 'bein-news-4k-2', label: '4K Server 2', url: tsUrl(985126), kind: 'hls', sourceSiteLabel: SRC_4K },
      {
        id: 'bein-news-yt',
        label: 'YouTube Backup',
        url: 'https://www.youtube.com/embed/live_stream?channel=UCJBE8qN2L8q6v7c6n0W6xKg&autoplay=1',
        kind: 'iframe',
        sourceSiteLabel: 'youtube.com',
      },
    ],
  },
  {
    id: 'bein-xtra',
    name: 'beIN SPORTS XTRA',
    shortCode: 'XTRA',
    subtitle: 'Live Football & Highlights',
    category: 'bein',
    region: 'International',
    logoUrl: '',
    accent: '#6D28D9',
    matchTokens: ['bein sports xtra', 'bein xtra'],
    servers: [
      {
        id: 'bx-s1',
        label: 'Server 1',
        url: 'https://bein-xtra-bein.amagi.tv/playlist.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
      },
      {
        id: 'bx-s2',
        label: 'Server 2',
        url: 'https://dc1644a9jazgj.cloudfront.net/beIN_Sports_Xtra_Espanol.m3u8',
        kind: 'hls',
        sourceSiteLabel: 'iptv-org.github.io',
      },
    ],
  },
];
