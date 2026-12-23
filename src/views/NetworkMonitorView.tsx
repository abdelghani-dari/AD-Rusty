import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Gamepad2,
  Globe,
  Laptop,
  Play,
  RefreshCw,
  Router,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Video,
  Wifi,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { RustButton } from '../components/RustButton';

interface NetworkDevice {
  ip: string;
  mac: string;
  hostname?: string;
  isGateway?: boolean;
  isSelf?: boolean;
  online?: boolean;
}

interface NetworkScanResult {
  ssid: string;
  interfaceName: string;
  localIp: string;
  gatewayIp: string;
  devices: NetworkDevice[];
}

interface IspInfo {
  ip: string;
  isp: string;
  city: string;
  country: string;
}

type SpeedPhase = 'idle' | 'ping' | 'download' | 'upload' | 'done';

const TRUSTED_MACS_KEY = 'ad_rusty_trusted_macs_v1';
const GAUGE_TICKS = [0, 5, 10, 50, 100, 250, 500, 750, 1000];

const OUI_VENDORS: Record<string, string> = {
  '00:1A:2B': 'Cisco',
  '00:50:56': 'VMware',
  '08:00:27': 'VirtualBox',
  '0C:8B:FD': 'Intel',
  '10:02:B5': 'Intel',
  '14:AB:C5': 'Apple',
  '18:65:90': 'Apple',
  '1C:36:BB': 'Apple',
  '28:6A:BA': 'Apple',
  '3C:22:FB': 'Apple',
  '50:DE:06': 'Apple',
  '7C:D1:C3': 'Apple',
  'A4:83:E7': 'Apple',
  'BC:54:36': 'Apple',
  'F0:18:98': 'Apple',
  '04:D6:AA': 'Samsung',
  '10:2A:B3': 'Samsung',
  '24:4B:81': 'Samsung',
  '38:01:95': 'Samsung',
  '50:01:BB': 'Samsung',
  '64:B3:10': 'Samsung',
  '84:25:DB': 'Samsung',
  'A8:7C:01': 'Samsung',
  'CC:07:AB': 'Samsung',
  '04:CF:8C': 'Xiaomi',
  '14:F6:5A': 'Xiaomi',
  '28:6C:07': 'Xiaomi',
  '34:CE:00': 'Xiaomi',
  '50:64:2B': 'Xiaomi',
  '64:09:80': 'Xiaomi',
  '78:11:DC': 'Xiaomi',
  '9C:99:A0': 'Xiaomi',
  'F8:A4:5F': 'Xiaomi',
  '00:1E:10': 'Huawei',
  '04:C0:6F': 'Huawei',
  '24:09:95': 'Huawei',
  '48:46:FB': 'Huawei',
  '70:72:3C': 'Huawei',
  '88:CE:FA': 'Huawei',
  'D4:6E:0E': 'TP-Link',
  '50:C7:BF': 'TP-Link',
  '60:E3:27': 'TP-Link',
  '98:DA:C4': 'TP-Link',
  'B0:4E:26': 'TP-Link',
  'C0:25:E9': 'TP-Link',
  '18:D6:C7': 'TP-Link',
  '00:E0:4C': 'Realtek',
  '52:54:00': 'QEMU/KVM',
  'B8:27:EB': 'Raspberry Pi',
  'DC:A6:32': 'Raspberry Pi',
  '24:0A:C4': 'Espressif',
  '30:AE:A4': 'Espressif',
  'A4:CF:12': 'Espressif',
};

function lookupVendor(mac: string, isGateway?: boolean): string {
  if (isGateway) return 'Wi-Fi Router';
  const norm = mac.toUpperCase().replace(/-/g, ':');
  const prefix = norm.slice(0, 8);
  if (OUI_VENDORS[prefix]) return OUI_VENDORS[prefix];
  const secondHex = norm.charAt(1);
  if (secondHex === '2' || secondHex === '6' || secondHex === 'A' || secondHex === 'E') {
    return 'Private / Randomized MAC';
  }
  return 'Network Device';
}

function mbpsToProgress(mbps: number): number {
  const clamped = Math.max(0, Math.min(1000, mbps));
  if (clamped === 0) return 0;
  for (let i = 0; i < GAUGE_TICKS.length - 1; i++) {
    const lo = GAUGE_TICKS[i];
    const hi = GAUGE_TICKS[i + 1];
    if (clamped <= hi) {
      const seg = (clamped - lo) / (hi - lo);
      return (i + seg) / (GAUGE_TICKS.length - 1);
    }
  }
  return 1;
}

function loadTrustedMacs(): Set<string> {
  try {
    const raw = localStorage.getItem(TRUSTED_MACS_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export const NetworkMonitorView: React.FC<{ session: RustySessionApi }> = ({ session }) => {
  const apiBase = session.serverOrigin || '';

  const [scan, setScan] = useState<NetworkScanResult>({
    ssid: '',
    interfaceName: '',
    localIp: '',
    gatewayIp: '',
    devices: [],
  });
  const [scanning, setScanning] = useState(false);
  const [trustedMacs, setTrustedMacs] = useState<Set<string>>(() => loadTrustedMacs());
  const [isp, setIsp] = useState<IspInfo | null>(null);

  const [speedPhase, setSpeedPhase] = useState<SpeedPhase>('idle');
  const [liveMbps, setLiveMbps] = useState(0);
  const [downloadMbps, setDownloadMbps] = useState<number | null>(null);
  const [uploadMbps, setUploadMbps] = useState<number | null>(null);
  const [pingIdle, setPingIdle] = useState<number | null>(null);
  const [pingDown, setPingDown] = useState<number | null>(null);
  const [pingUp, setPingUp] = useState<number | null>(null);
  const [testMode, setTestMode] = useState<'internet' | 'lan'>('internet');
  const abortRef = useRef<AbortController | null>(null);

  const runWifiScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await fetch(`${apiBase}/api/network/scan`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as NetworkScanResult;
        const devs = Array.isArray(data.devices) ? data.devices : [];
        // Auto-trust PC itself and Gateway on first scan
        setTrustedMacs((prev) => {
          const next = new Set(prev);
          let changed = false;
          for (const d of devs) {
            if ((d.isSelf || d.isGateway) && d.mac && !next.has(d.mac)) {
              next.add(d.mac);
              changed = true;
            }
          }
          if (changed) {
            try {
              localStorage.setItem(TRUSTED_MACS_KEY, JSON.stringify(Array.from(next)));
            } catch {
              // Ignore
            }
          }
          return changed ? next : prev;
        });
        setScan({
          ssid: data.ssid || '',
          interfaceName: data.interfaceName || '',
          localIp: data.localIp || '',
          gatewayIp: data.gatewayIp || '',
          devices: devs.sort((a, b) => {
            if (a.isGateway !== b.isGateway) return a.isGateway ? -1 : 1;
            if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
            return (a.online ? 0 : 1) - (b.online ? 0 : 1);
          }),
        });
      }
    } catch {
      // Ignore transient errors
    } finally {
      setScanning(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void runWifiScan();
    fetch('https://ipwho.is/', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.ip) {
          setIsp({
            ip: String(d.ip),
            isp: String(d.connection?.isp || d.connection?.org || 'Local ISP'),
            city: String(d.city || ''),
            country: String(d.country || ''),
          });
        }
      })
      .catch(() => {});
  }, [runWifiScan]);

  const toggleTrust = (mac: string) => {
    setTrustedMacs((prev) => {
      const next = new Set(prev);
      if (next.has(mac)) next.delete(mac);
      else next.add(mac);
      try {
        localStorage.setItem(TRUSTED_MACS_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const runSpeedTest = async () => {
    if (speedPhase !== 'idle' && speedPhase !== 'done') {
      abortRef.current?.abort();
      setSpeedPhase('idle');
      setLiveMbps(0);
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    setDownloadMbps(null);
    setUploadMbps(null);
    setPingIdle(null);
    setPingDown(null);
    setPingUp(null);
    setLiveMbps(0);

    try {
      // 1. Measure Idle Ping
      setSpeedPhase('ping');
      let useInternet = true;
      const samples: number[] = [];
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        try {
          await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, {
            cache: 'no-store',
            signal: ac.signal,
          });
          samples.push(Math.round(performance.now() - t0));
        } catch {
          useInternet = false;
          break;
        }
      }
      if (!useInternet) {
        setTestMode('lan');
        const t0 = performance.now();
        await fetch(`${apiBase}/api/host/info`, { cache: 'no-store', signal: ac.signal });
        setPingIdle(Math.max(1, Math.round(performance.now() - t0)));
      } else {
        setTestMode('internet');
        setPingIdle(Math.max(1, Math.min(...samples)));
      }

      // 2. Measure Download Speed (streaming progress)
      setSpeedPhase('download');
      const dlUrl = useInternet
        ? `https://speed.cloudflare.com/__down?bytes=16000000&r=${Math.random()}`
        : `${apiBase}/api/network/speedtest/download?r=${Math.random()}`;
      const dlStart = performance.now();
      const dlRes = await fetch(dlUrl, { cache: 'no-store', signal: ac.signal });
      const reader = dlRes.body?.getReader();
      let totalBytes = 0;
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          const elapsedSec = Math.max(0.05, (performance.now() - dlStart) / 1000);
          const curMbps = (totalBytes * 8) / (elapsedSec * 1_000_000);
          setLiveMbps(curMbps);
          setDownloadMbps(curMbps);
        }
      } else {
        const buf = await dlRes.arrayBuffer();
        totalBytes = buf.byteLength;
        const elapsedSec = Math.max(0.05, (performance.now() - dlStart) / 1000);
        const curMbps = (totalBytes * 8) / (elapsedSec * 1_000_000);
        setLiveMbps(curMbps);
        setDownloadMbps(curMbps);
      }

      // Measure loaded download ping
      if (useInternet) {
        const pt0 = performance.now();
        await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, {
          cache: 'no-store',
          signal: ac.signal,
        }).catch(() => {});
        setPingDown(Math.max(1, Math.round(performance.now() - pt0)));
      }

      // 3. Measure Upload Speed
      setSpeedPhase('upload');
      setLiveMbps(0);
      const upBytes = useInternet ? 4 * 1024 * 1024 : 2 * 1024 * 1024;
      const payload = new Uint8Array(upBytes);
      const upUrl = useInternet
        ? 'https://speed.cloudflare.com/__up'
        : `${apiBase}/api/network/speedtest/upload`;
      const upStart = performance.now();
      await fetch(upUrl, {
        method: 'POST',
        body: payload,
        cache: 'no-store',
        signal: ac.signal,
      });
      const upElapsed = Math.max(0.05, (performance.now() - upStart) / 1000);
      const finalUp = (upBytes * 8) / (upElapsed * 1_000_000);
      setLiveMbps(finalUp);
      setUploadMbps(finalUp);

      if (useInternet) {
        const pt1 = performance.now();
        await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, {
          cache: 'no-store',
          signal: ac.signal,
        }).catch(() => {});
        setPingUp(Math.max(1, Math.round(performance.now() - pt1)));
      }

      setSpeedPhase('done');
    } catch {
      setSpeedPhase('idle');
    }
  };

  const progress = mbpsToProgress(liveMbps);
  const startAngle = -215;
  const sweepAngle = 250;
  const needleAngle = startAngle + progress * sweepAngle;
  const arcLen = 2 * Math.PI * 102 * (sweepAngle / 360);
  const dashOffset = arcLen * (1 - progress);

  const unknownCount = useMemo(
    () => scan.devices.filter((d) => !d.isSelf && !d.isGateway && !trustedMacs.has(d.mac)).length,
    [scan.devices, trustedMacs]
  );

  const running = speedPhase !== 'idle' && speedPhase !== 'done';
  const dlScore = downloadMbps ?? 0;

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-6">
      {/* Orange Speed Test Gauge Card (Speedtest-inspired layout) */}
      <div className="rounded-[22px] surface-card p-5 sm:p-6 space-y-5">
        {/* Top Download / Upload / Ping Row */}
        <div className="grid grid-cols-2 gap-4 text-center border-b border-[var(--border-hairline)] pb-4">
          <div className="space-y-1">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[var(--text-secondary)]">
              <ArrowDown className="w-3.5 h-3.5 text-[#FF9442]" />
              Download <span className="opacity-60">Mbps</span>
            </div>
            <p className="font-display text-2xl font-bold tabular-nums">
              {downloadMbps !== null ? downloadMbps.toFixed(2) : '— —'}
            </p>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[var(--text-secondary)]">
              <ArrowUp className="w-3.5 h-3.5 text-[#EA580C]" />
              Upload <span className="opacity-60">Mbps</span>
            </div>
            <p className="font-display text-2xl font-bold tabular-nums">
              {uploadMbps !== null ? uploadMbps.toFixed(2) : '— —'}
            </p>
          </div>
        </div>

        {/* Ping + Capability Dots */}
        <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-[var(--text-secondary)]">
          <span className="font-medium">Ping ms</span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
            {pingIdle ?? '—'}
          </span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <ArrowDown className="w-3 h-3 text-[#FF9442]" />
            {pingDown ?? '—'}
          </span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <ArrowUp className="w-3 h-3 text-[#EA580C]" />
            {pingUp ?? '—'}
          </span>
        </div>

        <div className="flex items-center justify-center gap-6 text-[var(--text-secondary)]">
          {[
            { Icon: Globe, active: dlScore >= 5, label: 'Web' },
            { Icon: Gamepad2, active: (pingIdle ?? 999) < 80 && dlScore >= 15, label: 'Gaming' },
            { Icon: Play, active: dlScore >= 25, label: '4K Video' },
            { Icon: Video, active: (uploadMbps ?? dlScore) >= 5, label: 'Calls' },
          ].map(({ Icon, active, label }) => (
            <div key={label} title={label} className="flex flex-col items-center gap-1.5">
              <Icon className={`w-5 h-5 ${active ? 'text-[#FF9442]' : 'opacity-45'}`} />
              <div className="flex gap-0.5">
                {[0, 1, 2, 3, 4].map((dot) => (
                  <span
                    key={dot}
                    className={`w-1 h-1 rounded-full ${
                      active ? 'bg-[#EA580C]' : 'bg-white/20'
                    }`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* SVG Semicircular Orange Speedometer Gauge */}
        <div className="relative flex flex-col items-center justify-center pt-2">
          <svg viewBox="0 0 260 215" className="w-[250px] sm:w-[275px] overflow-visible">
            <defs>
              <linearGradient id="speed-orange-grad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#FF9442" />
                <stop offset="55%" stopColor="#EA580C" />
                <stop offset="100%" stopColor="#F97316" />
              </linearGradient>
            </defs>

            {/* Track Arc */}
            <circle
              cx="130"
              cy="125"
              r="102"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.1"
              strokeWidth="18"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} 999`}
              transform="rotate(145 130 125)"
            />

            {/* Active Orange Progress Arc */}
            <circle
              cx="130"
              cy="125"
              r="102"
              fill="none"
              stroke="url(#speed-orange-grad)"
              strokeWidth="18"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} 999`}
              strokeDashoffset={dashOffset}
              transform="rotate(145 130 125)"
              style={{ transition: 'stroke-dashoffset 140ms ease-out' }}
            />

            {/* Scale Tick Labels */}
            {GAUGE_TICKS.map((tick, idx) => {
              const frac = idx / (GAUGE_TICKS.length - 1);
              const ang = ((startAngle + frac * sweepAngle) * Math.PI) / 180;
              const tx = 130 + Math.cos(ang) * 76;
              const ty = 125 + Math.sin(ang) * 76;
              return (
                <text
                  key={tick}
                  x={tx}
                  y={ty}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="fill-current opacity-55 text-[10px] font-semibold"
                >
                  {tick}
                </text>
              );
            })}

            {/* Needle */}
            <g
              transform={`rotate(${needleAngle + 90} 130 125)`}
              style={{ transition: 'transform 140ms ease-out' }}
            >
              <polygon points="127,125 133,125 130,48" fill="url(#speed-orange-grad)" opacity="0.92" />
              <circle cx="130" cy="125" r="7" fill="#EA580C" />
            </g>

            {/* Live Mbps Readout */}
            <text
              x="130"
              y="165"
              textAnchor="middle"
              className="fill-current font-display text-[32px] font-bold tabular-nums"
            >
              {liveMbps.toFixed(2)}
            </text>
            <text
              x="130"
              y="188"
              textAnchor="middle"
              className="fill-current opacity-65 text-[12px] font-medium"
            >
              {speedPhase === 'upload' ? '↑ Mbps' : '↓ Mbps'}
            </text>
          </svg>

          <div className="mt-2 flex items-center gap-3">
            <RustButton variant="primary" size="md" onClick={() => void runSpeedTest()}>
              <Activity className="w-4 h-4" />
              {running ? 'Stop Test' : speedPhase === 'done' ? 'Test Again' : 'Start Speed Test'}
            </RustButton>
            {testMode === 'lan' && speedPhase !== 'idle' && (
              <span className="text-[11px] text-[var(--text-muted)]">LAN Throughput Mode</span>
            )}
          </div>
        </div>

        {/* Bottom ISP & Local Wi-Fi Info */}
        <div className="pt-3 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#EA580C]/14 text-[#FF9442] flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold truncate">{isp?.isp || 'Local Network'}</p>
              <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                {isp ? `${isp.ip}${isp.city ? ` · ${isp.city}` : ''}` : scan.localIp || 'Connected'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/[0.06] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold truncate">{scan.ssid || scan.interfaceName || 'Wi-Fi LAN'}</p>
              <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                PC {scan.localIp || '—'} · Router {scan.gatewayIp || '—'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Connected Devices on My Wi-Fi (NetCut / ElmoCut Monitor Style) */}
      <div className="rounded-[22px] surface-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold flex items-center gap-2">
              My Wi-Fi Devices
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/[0.08]">
                {scan.devices.length}
              </span>
              {unknownCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EA580C]/20 text-[#FF9442] flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3" />
                  {unknownCount} New
                </span>
              )}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Monitor every device connected to your Wi-Fi and spot unknown connections
            </p>
          </div>
          <RustButton
            variant="secondary"
            size="sm"
            loading={scanning}
            onClick={() => void runWifiScan()}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            Scan
          </RustButton>
        </div>

        {scan.devices.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            {scanning ? 'Scanning your Wi-Fi subnet...' : 'Tap Scan to list devices on your Wi-Fi'}
          </div>
        ) : (
          <div className="space-y-2">
            {scan.devices.map((dev) => {
              const trusted = dev.isSelf || dev.isGateway || trustedMacs.has(dev.mac);
              const vendor = lookupVendor(dev.mac, dev.isGateway);
              const Icon = dev.isGateway
                ? Router
                : dev.isSelf
                  ? Laptop
                  : Smartphone;
              return (
                <div
                  key={`${dev.ip}-${dev.mac}`}
                  className="rounded-[15px] bg-[var(--bg-subtle)] px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        trusted
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-[#EA580C]/18 text-[#FF9442]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-semibold truncate">
                          {dev.isSelf
                            ? 'This PC'
                            : dev.isGateway
                              ? 'Wi-Fi Router'
                              : dev.hostname || vendor}
                        </p>
                        {!trusted && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#EA580C]/20 text-[#FF9442]">
                            Unknown
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                        {dev.ip} · {dev.mac} · {vendor}
                      </p>
                    </div>
                  </div>

                  {!dev.isSelf && !dev.isGateway && (
                    <button
                      type="button"
                      onClick={() => toggleTrust(dev.mac)}
                      className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-colors ${
                        trusted
                          ? 'bg-emerald-500/12 text-emerald-400 hover:bg-emerald-500/20'
                          : 'bg-[#EA580C]/18 text-[#FF9442] hover:bg-[#EA580C]/28'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {trusted ? 'Trusted' : 'Trust'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
