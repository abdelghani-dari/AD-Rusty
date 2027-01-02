export type StreamProfile = 'live-sports' | 'vod';

export interface SmartRefreshDecision {
  action: 'none' | 'bridge_resume' | 'smart_refresh' | 'failover';
  reason: 'healthy' | 'frozen_12s' | 'dead_stall' | 'loop_detected' | 'stream_ended' | 'fatal_error';
  attempt: number;
  backoffMs: number;
}

/**
 * Low-overhead luminance fingerprint detector for live streams.
 * Samples a tiny 16x9 downscaled frame every ~1.5s (never per-frame) so healthy
 * streams experience zero CPU/GPU overhead, while genuine stalls and IPTV ~12–95s
 * ring-buffer loops are caught quickly and healed silently before long replays.
 */
export class FrameLoopDetector {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private history: Array<{ ts: number; hash: string; playTime: number }> = [];
  private lastHash = '';
  private lastPlayTime = -1;
  private sameHashCount = 0;
  private frozenPlayTicks = 0;
  private readonly maxHistoryMs = 110_000;
  private readonly minLoopAgeMs = 12_000;
  private readonly maxLoopAgeMs = 95_000;
  private readonly sequenceLen = 3;

  private ensureContext(): CanvasRenderingContext2D | null {
    if (this.ctx) return this.ctx;
    if (typeof document === 'undefined') return null;
    try {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 9;
      this.canvas = c;
      this.ctx = c.getContext('2d', { willReadFrequently: true });
      return this.ctx;
    } catch {
      return null;
    }
  }

  public reset(): void {
    this.history = [];
    this.lastHash = '';
    this.lastPlayTime = -1;
    this.sameHashCount = 0;
    this.frozenPlayTicks = 0;
  }

  private sampleFrameHash(video: HTMLVideoElement): { hash: string; meanLuma: number } | null {
    if (video.videoWidth < 16 || video.videoHeight < 16 || video.readyState < 2) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx) return null;
    try {
      ctx.drawImage(video, 0, 0, 16, 9);
      const data = ctx.getImageData(0, 0, 16, 9).data;
      // Compute 144 luma samples -> downsample into 36 2x2 blocks quantized 0..15
      const blocks: number[] = [];
      let total = 0;
      for (let by = 0; by < 9; by += 1) {
        for (let bx = 0; bx < 16; bx += 2) {
          const i1 = (by * 16 + bx) * 4;
          const i2 = (by * 16 + bx + 1) * 4;
          const l1 = 0.299 * data[i1] + 0.587 * data[i1 + 1] + 0.114 * data[i1 + 2];
          const l2 = 0.299 * data[i2] + 0.587 * data[i2 + 1] + 0.114 * data[i2 + 2];
          const avg = (l1 + l2) * 0.5;
          total += avg;
          blocks.push(Math.min(15, Math.floor(avg / 16)));
        }
      }
      const meanLuma = total / (16 * 9);
      return {
        hash: blocks.map((n) => n.toString(16)).join(''),
        meanLuma,
      };
    } catch {
      // Cross-origin tainted video surface — gracefully fall back to playTime tracking only
      return null;
    }
  }

  private hashesClose(a: string, b: string): boolean {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) {
      const va = parseInt(a[i], 16);
      const vb = parseInt(b[i], 16);
      const d = Math.abs(va - vb);
      if (d > 1) diff += 1;
      if (diff > 6) return false;
    }
    return true;
  }

  public sample(
    video: HTMLVideoElement,
    now = Date.now(),
    skipCanvasSampling = false
  ): 'healthy' | 'frozen_12s' | 'dead_stall' | 'loop_detected' {
    const curTime = video.currentTime;
    const playAdvancing = this.lastPlayTime < 0 || Math.abs(curTime - this.lastPlayTime) >= 0.04;

    if (playAdvancing) {
      this.frozenPlayTicks = 0;
    } else {
      this.frozenPlayTicks += 1;
    }
    this.lastPlayTime = curTime;

    // On Smart TV browsers (Samsung Tizen / WebOS), NEVER call ctx.drawImage(video) because GPU readback
    // glitches/blinks the hardware AVPlay punch-through plane; rely purely on playhead progress with calmer thresholds.
    if (skipCanvasSampling) {
      if (this.frozenPlayTicks === 5) return 'frozen_12s';
      if (this.frozenPlayTicks >= 9) return 'dead_stall';
      return 'healthy';
    }

    const frame = this.sampleFrameHash(video);

    // If canvas sampling isn't available (e.g. tainted cross-origin frame), use clock-based stall checks only
    // At 1.5s sample interval: 3 ticks = ~4.5s gentle bridge resume, 5 ticks = ~7.5s fast reconnect
    if (!frame || frame.meanLuma < 8) {
      if (this.frozenPlayTicks === 3) return 'frozen_12s';
      if (this.frozenPlayTicks >= 5) return 'dead_stall';
      return 'healthy';
    }

    const sameAsLast = this.lastHash ? this.hashesClose(frame.hash, this.lastHash) : false;
    if (sameAsLast && !playAdvancing) {
      this.sameHashCount += 1;
    } else {
      this.sameHashCount = 0;
    }
    this.lastHash = frame.hash;

    if (this.sameHashCount >= 5 || this.frozenPlayTicks >= 5) {
      return 'dead_stall';
    }
    if (this.sameHashCount === 3 || this.frozenPlayTicks === 3) {
      return 'frozen_12s';
    }

    // Record only moving, visually distinct samples into the ~110s loop-detection ring buffer
    if (playAdvancing && !sameAsLast) {
      this.history.push({ ts: now, hash: frame.hash, playTime: curTime });
      const cutoff = now - this.maxHistoryMs;
      while (this.history.length > 0 && this.history[0].ts < cutoff) {
        this.history.shift();
      }

      // Check whether the latest 3-frame sequence matches an earlier 3-frame sequence 14s–70s ago
      const n = this.history.length;
      if (n >= this.sequenceLen * 2 + 2) {
        const tailStart = n - this.sequenceLen;
        const tailTs = this.history[n - 1].ts;
        for (let i = 0; i <= tailStart - this.sequenceLen; i += 1) {
          const age = tailTs - this.history[i + this.sequenceLen - 1].ts;
          if (age < this.minLoopAgeMs || age > this.maxLoopAgeMs) continue;
          let matched = true;
          for (let k = 0; k < this.sequenceLen; k += 1) {
            if (!this.hashesClose(this.history[i + k].hash, this.history[tailStart + k].hash)) {
              matched = false;
              break;
            }
          }
          if (matched) {
            this.history = [];
            return 'loop_detected';
          }
        }
      }
    }

    return 'healthy';
  }
}

/**
 * Bounded Smart Background Refresh state machine.
 * - Never touches a healthy stream.
 * - Resets retry counter after 25s of clean continuous playback.
 * - Escalates gracefully: 3s -> 6s -> 12s fresh-socket reconnect -> automatic backup failover.
 */
export class SmartRefreshController {
  private attempts = 0;
  private lastRefreshAt = 0;
  private healthySince = 0;
  private nonceSeq = 1;
  private readonly maxAttemptsPerServer = 3;

  public reset(): void {
    this.attempts = 0;
    this.lastRefreshAt = 0;
    this.healthySince = 0;
  }

  public noteHealthy(now = Date.now()): void {
    if (this.healthySince === 0) {
      this.healthySince = now;
    } else if (this.attempts > 0 && now - this.healthySince >= 25_000) {
      this.attempts = 0;
    }
  }

  public nextSessionNonce(): number {
    this.nonceSeq += 1;
    return Date.now() + this.nonceSeq;
  }

  public decide(
    reason: 'frozen_12s' | 'dead_stall' | 'loop_detected' | 'stream_ended' | 'fatal_error',
    hasBackupServers: boolean,
    now = Date.now()
  ): SmartRefreshDecision {
    if (reason === 'frozen_12s') {
      return { action: 'bridge_resume', reason, attempt: this.attempts, backoffMs: 0 };
    }

    this.healthySince = 0;

    // Never thrash or turn live video into a 2-5s slideshow!
    const minGuardMs = reason === 'loop_detected' ? 14_000 : 12_000;
    if (this.lastRefreshAt > 0 && now - this.lastRefreshAt < minGuardMs) {
      return { action: 'none', reason, attempt: this.attempts, backoffMs: 0 };
    }

    if (this.attempts >= this.maxAttemptsPerServer) {
      if (hasBackupServers) {
        this.attempts = 0;
        this.lastRefreshAt = now;
        return { action: 'failover', reason, attempt: this.maxAttemptsPerServer, backoffMs: 0 };
      }
      // Single-server channel: back off calmly instead of hammering upstream
      this.lastRefreshAt = now;
      return { action: 'smart_refresh', reason, attempt: this.attempts + 1, backoffMs: 12_000 };
    }

    this.attempts += 1;
    this.lastRefreshAt = now;
    const firstBackoff =
      reason === 'stream_ended' || reason === 'dead_stall' || reason === 'loop_detected'
        ? 350
        : 900;
    const backoffMs = this.attempts === 1 ? firstBackoff : this.attempts === 2 ? 3_500 : 8_000;
    return {
      action: 'smart_refresh',
      reason,
      attempt: this.attempts,
      backoffMs,
    };
  }
}

/**
 * Tuned playback options for Live Sports vs VOD/Local File profiles.
 * Live sports intentionally disable mid-playback latency-chasing seeks to avoid
 * decoder flushes, micro-stutters, and clock jumps.
 */
export function getMpegTsProfileConfig(profile: StreamProfile, isAndroidNative: boolean) {
  if (profile === 'vod') {
    return {
      enableStashBuffer: true,
      stashInitialSize: isAndroidNative ? 1024 * 1024 : 2 * 1024 * 1024,
      lazyLoad: true,
      autoCleanupSourceBuffer: true,
      autoCleanupMaxBackwardDuration: 180,
      autoCleanupMinBackwardDuration: 90,
      fixAudioTimestampGap: true,
      isLive: false,
      liveBufferLatencyChasing: false,
    };
  }
  return {
    enableStashBuffer: true,
    // Fast live-edge start (384KB Android / 512KB Desktop) + gentle live-latency chasing
    // so live sports channels stay genuinely live instead of drifting 20-45s behind.
    stashInitialSize: isAndroidNative ? 384 * 1024 : 512 * 1024,
    lazyLoad: false,
    autoCleanupSourceBuffer: true,
    autoCleanupMaxBackwardDuration: 45,
    autoCleanupMinBackwardDuration: 20,
    fixAudioTimestampGap: true,
    isLive: true,
    liveBufferLatencyChasing: true,
    liveBufferLatencyMaxLatency: 12,
    liveBufferLatencyMinRemain: 3.5,
  };
}

export function getHlsProfileConfig(profile: StreamProfile) {
  if (profile === 'vod') {
    return {
      enableWorker: true,
      lowLatencyMode: false,
      liveDurationInfinity: false,
      backBufferLength: 180,
      maxBufferLength: 60,
      maxMaxBufferLength: 120,
      maxBufferHole: 0.5,
      nudgeMaxRetry: 8,
      fragLoadingMaxRetry: 6,
      fragLoadingRetryDelay: 700,
      levelLoadingMaxRetry: 6,
      manifestLoadingMaxRetry: 4,
      fragLoadingTimeOut: 18000,
      manifestLoadingTimeOut: 15000,
      levelLoadingTimeOut: 15000,
    };
  }
  return {
    enableWorker: true,
    lowLatencyMode: false,
    // Keep live sports synced near the live edge with gentle 1.08x catchup (no harsh skips)
    liveSyncDurationCount: 3,
    liveMaxLatencyDurationCount: 8,
    maxLiveSyncPlaybackRate: 1.08,
    liveDurationInfinity: true,
    backBufferLength: 60,
    maxBufferLength: 30,
    maxMaxBufferLength: 60,
    maxBufferHole: 0.8,
    nudgeMaxRetry: 10,
    fragLoadingMaxRetry: 6,
    fragLoadingRetryDelay: 700,
    levelLoadingMaxRetry: 6,
    manifestLoadingMaxRetry: 4,
    fragLoadingTimeOut: 18000,
    manifestLoadingTimeOut: 14000,
    levelLoadingTimeOut: 14000,
  };
}

export function buildVlcLaunchUri(rawUrl: string): string {
  const clean = rawUrl.trim();
  if (!clean) return '';
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    return `vlc://${clean}`;
  }
  return clean;
}

export type StreamDiagLevel = 'info' | 'warn' | 'error';

export interface StreamDiagnosticEvent {
  id: number;
  ts: number;
  level: StreamDiagLevel;
  channelName: string;
  serverLabel: string;
  url: string;
  engine: string;
  code: string;
  detail: string;
  httpStatus?: number;
  proxyError?: string;
}

export interface MatchBroadcastDebugItem {
  name: string;
  source: string;
  matched?: boolean;
}

export interface ActiveMatchDiagnosticInfo {
  matchId: string;
  matchName: string;
  date: string;
  league: string;
  status: string;
  matchedChannelName: string;
  checkingSources?: boolean;
  channels: MatchBroadcastDebugItem[];
}

export interface StreamDiagnosticSnapshot {
  platform: string;
  hevcMse: boolean;
  activeChannel: string;
  activeServer: string;
  activeUrl: string;
  activeEngine: string;
  lastError: StreamDiagnosticEvent | null;
  events: StreamDiagnosticEvent[];
  activeMatchInfo: ActiveMatchDiagnosticInfo | null;
}

function sanitizeDiagUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const pipeIdx = trimmed.indexOf('|');
  const mainPart = pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed;
  try {
    const parsed = new URL(mainPart);
    const sensitive = ['password', 'pass', 'pwd', 'token', 'auth', 'key', 'sig', 'secret'];
    parsed.searchParams.forEach((_v, k) => {
      if (sensitive.includes(k.toLowerCase())) {
        parsed.searchParams.set(k, '***');
      }
    });
    return parsed.toString();
  } catch {
    return mainPart.slice(0, 200);
  }
}

function detectRuntimePlatform(): string {
  if (typeof window === 'undefined') return 'server';
  const w = window as unknown as {
    AdRustyAndroid?: unknown;
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };
  const ua = navigator.userAgent || '';
  if (w.AdRustyAndroid) return 'android-apk';
  if (
    w.__TAURI__ ||
    w.__TAURI_INTERNALS__ ||
    window.location.search.includes('native_app=desktop')
  ) {
    return 'desktop-windows-tauri';
  }
  if (/android/i.test(ua)) return 'mobile-web-android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'mobile-web-ios';
  return 'web-desktop';
}

function detectHevcSupport(): boolean {
  if (typeof window === 'undefined' || typeof MediaSource === 'undefined') return false;
  try {
    return (
      typeof MediaSource.isTypeSupported === 'function' &&
      (MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"') ||
        MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L120.90"'))
    );
  } catch {
    return false;
  }
}

class StreamDiagnosticsBus {
  private seq = 1;
  private listeners = new Set<() => void>();
  private snapshot: StreamDiagnosticSnapshot = {
    platform: detectRuntimePlatform(),
    hevcMse: detectHevcSupport(),
    activeChannel: '',
    activeServer: '',
    activeUrl: '',
    activeEngine: '',
    lastError: null,
    events: [],
    activeMatchInfo: null,
  };

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private emit(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore subscriber errors
      }
    });
  }

  public getSnapshot = (): StreamDiagnosticSnapshot => this.snapshot;

  public setActiveMatchInfo(info: ActiveMatchDiagnosticInfo | null): void {
    const prev = this.snapshot.activeMatchInfo;
    if (prev === null && info === null) return;
    if (prev !== null && info !== null && JSON.stringify(prev) === JSON.stringify(info)) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      activeMatchInfo: info,
    };
    this.emit();
  }

  public setActiveStream(info: {
    channelName: string;
    serverLabel: string;
    url: string;
    engine?: string;
  }): void {
    const cleanUrl = sanitizeDiagUrl(info.url);
    const nextEngine = info.engine ?? this.snapshot.activeEngine;
    if (
      this.snapshot.activeChannel === info.channelName &&
      this.snapshot.activeServer === info.serverLabel &&
      this.snapshot.activeUrl === cleanUrl &&
      this.snapshot.activeEngine === nextEngine
    ) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      platform: detectRuntimePlatform(),
      hevcMse: detectHevcSupport(),
      activeChannel: info.channelName,
      activeServer: info.serverLabel,
      activeUrl: cleanUrl,
      activeEngine: nextEngine,
    };
    this.emit();
  }

  public record(ev: Omit<StreamDiagnosticEvent, 'id' | 'ts'>): void {
    const entry: StreamDiagnosticEvent = {
      ...ev,
      id: this.seq++,
      ts: Date.now(),
      url: sanitizeDiagUrl(ev.url),
    };
    const nextEvents = [entry, ...this.snapshot.events].slice(0, 30);
    this.snapshot = {
      ...this.snapshot,
      platform: detectRuntimePlatform(),
      hevcMse: detectHevcSupport(),
      activeChannel: ev.channelName || this.snapshot.activeChannel,
      activeServer: ev.serverLabel || this.snapshot.activeServer,
      activeUrl: entry.url || this.snapshot.activeUrl,
      activeEngine: ev.engine || this.snapshot.activeEngine,
      lastError: ev.level === 'error' ? entry : this.snapshot.lastError,
      events: nextEvents,
    };
    this.emit();
  }

  public clearErrorBadge(): void {
    if (!this.snapshot.lastError) return;
    this.snapshot = { ...this.snapshot, lastError: null };
    this.emit();
  }

  public clearAll(): void {
    this.snapshot = {
      ...this.snapshot,
      lastError: null,
      events: [],
    };
    this.emit();
  }

  public formatReport(): string {
    const s = this.snapshot;
    const lines: string[] = [
      '=== AD Rusty Stream Diagnostics ===',
      `Time: ${new Date().toISOString()}`,
      `Platform: ${s.platform}`,
      `Origin: ${typeof window !== 'undefined' ? window.location.origin : 'n/a'}`,
      `HEVC MSE: ${s.hevcMse ? 'supported' : 'no'}`,
      `Channel: ${s.activeChannel || 'none'}`,
      `Server: ${s.activeServer || 'none'}`,
      `Engine: ${s.activeEngine || 'none'}`,
      `Stream URL: ${s.activeUrl || 'none'}`,
    ];
    if (s.activeMatchInfo) {
      const m = s.activeMatchInfo;
      lines.push(
        '',
        '--- Selected Match Channels ---',
        `Match: ${m.matchName}`,
        `League: ${m.league || 'n/a'}`,
        `Date: ${m.date || 'n/a'}`,
        `Status: ${m.status || 'n/a'}`,
        `Matched Channel: ${m.matchedChannelName || 'none'}`,
        ...(m.channels.length > 0
          ? m.channels.map((ch) => `  - ${ch.name} [${ch.source}]${ch.matched ? ' (matched)' : ''}`)
          : ['  - (no channels returned)'])
      );
    }
    if (s.lastError) {
      lines.push(
        '',
        '--- Latest Failure ---',
        `Code: ${s.lastError.code}`,
        `HTTP Status: ${s.lastError.httpStatus ?? 'n/a'}`,
        `Detail: ${s.lastError.detail}`,
        ...(s.lastError.proxyError ? [`Proxy Detail: ${s.lastError.proxyError}`] : [])
      );
    }
    if (s.events.length > 0) {
      lines.push('', '--- Recent Stream Log (newest first) ---');
      for (const e of s.events.slice(0, 18)) {
        const t = new Date(e.ts).toISOString().slice(11, 23);
        const statusPart = e.httpStatus ? ` [HTTP ${e.httpStatus}]` : '';
        const proxyPart = e.proxyError ? ` | proxy=${e.proxyError}` : '';
        lines.push(
          `[${t}] [${e.level.toUpperCase()}] (${e.engine}) ${e.channelName} / ${e.serverLabel}: ${e.code}${statusPart} — ${e.detail}${proxyPart}`
        );
      }
    }
    return lines.join('\n');
  }
}

export const streamDiagnostics = new StreamDiagnosticsBus();

