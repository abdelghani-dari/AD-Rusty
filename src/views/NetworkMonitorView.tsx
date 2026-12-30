import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Gauge,
  Globe,
  Laptop,
  RotateCcw,
  Router,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { NetworkDeviceControl } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { ArcSpinner, LoadingButtonLabel } from '../components/CustomIcons';
import { ActionSheet } from '../components/ActionSheet';
import { ViewportModal } from '../components/ViewportModal';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { useBackHandler } from '../hooks/useBackStack';
import { ThemedIcon } from '../components/FluentIllustrations';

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
  callerIp?: string;
  npcapAvailable?: boolean;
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
const DEVICE_NAMES_KEY = 'ad_rusty_device_names_v1';
const OUI_CACHE_KEY = 'ad_rusty_oui_cache_v1';
const NET_CONTROLS_KEY = 'ad_rusty_net_controls_v1';
const GAUGE_TICKS = [0, 5, 10, 50, 100, 250, 500, 750, 1000];

const OUI_VENDORS: Record<string, string> = {
  '00:1A:2B': 'Cisco',
  '00:50:56': 'VMware',
  '08:00:27': 'VirtualBox',
  '0C:8B:FD': 'Intel',
  '10:02:B5': 'Intel',
  'DC:97:BA': 'Intel',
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
  '68:58:A0': 'Honor',
  '70:72:3C': 'Huawei',
  '88:CE:FA': 'Huawei',
  'D4:6E:0E': 'TP-Link',
  '50:C7:BF': 'TP-Link',
  '60:E3:27': 'TP-Link',
  '98:DA:C4': 'TP-Link',
  'B0:4E:26': 'TP-Link',
  'C0:25:E9': 'TP-Link',
  '18:D6:C7': 'TP-Link',
  '84:93:B2': 'Sagemcom',
  '00:E0:4C': 'Realtek',
  '52:54:00': 'QEMU/KVM',
  'B8:27:EB': 'Raspberry Pi',
  'DC:A6:32': 'Raspberry Pi',
  '24:0A:C4': 'Espressif',
  '30:AE:A4': 'Espressif',
  'A4:CF:12': 'Espressif',
  'AC:67:B2': 'Espressif',
  'F4:F5:D8': 'Google',
  '3C:5A:B4': 'Google',
  '54:60:09': 'Google',
  'A4:77:33': 'Google',
  '94:65:2D': 'OnePlus',
  'C0:EE:FB': 'OnePlus',
  'AC:37:43': 'HTC',
  '2C:5B:B8': 'Oppo',
  'A4:3B:FA': 'Oppo',
  'E8:9F:80': 'Honor',
  'C4:17:FE': 'Honor',
  '74:51:BA': 'Honor',
  'AC:9E:17': 'Asus',
  '04:D4:C4': 'Asus',
  '38:D5:47': 'Asus',
  'B4:2E:99': 'Gigabyte',
  'D8:BB:C1': 'MSI',
  '00:25:64': 'Dell',
  'F8:BC:12': 'Dell',
  '3C:D9:2B': 'HP',
  '98:E7:F4': 'HP',
  '54:EE:75': 'Lenovo',
  'C8:5B:76': 'Lenovo',
  '00:1B:63': 'Apple',
  'AC:BC:32': 'Apple',
  '00:09:DF': 'LG',
  'A8:23:FE': 'LG',
  '58:A2:B5': 'LG',
  '00:1D:BA': 'Sony',
  'AC:9B:0A': 'Sony',
  '70:9E:29': 'PlayStation',
  '28:18:78': 'Microsoft',
  '7C:1E:52': 'Microsoft',
  'FC:65:DE': 'Amazon',
  '44:65:0D': 'Amazon',
};

function loadOuiCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(OUI_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function lookupVendor(mac: string, isGateway: boolean | undefined, ouiCache: Record<string, string>): string {
  if (isGateway) return 'Wi-Fi Router';
  if (!mac) return 'Network Device';
  const norm = mac.toUpperCase().replace(/-/g, ':');
  const prefix = norm.slice(0, 8);
  if (OUI_VENDORS[prefix]) return OUI_VENDORS[prefix];
  if (ouiCache[prefix]) return ouiCache[prefix];
  const secondHex = norm.charAt(1);
  if (secondHex === '2' || secondHex === '6' || secondHex === 'A' || secondHex === 'E') {
    return 'Private MAC (Phone/Tablet)';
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

function loadDeviceNames(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DEVICE_NAMES_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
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
  const [deviceNames, setDeviceNames] = useState<Record<string, string>>(() => loadDeviceNames());
  const [localControls, setLocalControls] = useState<Record<string, NetworkDeviceControl>>({});
  const [restoringAll, setRestoringAll] = useState(false);
  const [ouiCache, setOuiCache] = useState<Record<string, string>>(() => loadOuiCache());
  const [isp, setIsp] = useState<IspInfo | null>(null);

  const [selectedDevice, setSelectedDevice] = useState<NetworkDevice | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draftBlocked, setDraftBlocked] = useState(false);
  const [draftSpeedPct, setDraftSpeedPct] = useState(100);
  const [draftTrusted, setDraftTrusted] = useState(false);
  const [networkInfoOpen, setNetworkInfoOpen] = useState(false);
  const [engineInstallState, setEngineInstallState] = useState<{
    status: 'idle' | 'installing' | 'ready' | 'error';
    message: string;
  }>({ status: 'idle', message: '' });
  const enginePollRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem(NET_CONTROLS_KEY);
    } catch {
      // Ignore
    }
    return () => {
      if (enginePollRef.current) window.clearInterval(enginePollRef.current);
    };
  }, []);

  // When PC clears all network controls (e.g., Restore All or fresh boot), drop optimistic local overrides
  useEffect(() => {
    const remote = session.state?.networkControls;
    if (remote && Object.keys(remote).length === 0) {
      setLocalControls({});
    }
  }, [session.state?.networkControls]);

  const deviceControls = useMemo<Record<string, NetworkDeviceControl>>(() => {
    return { ...localControls, ...(session.state?.networkControls || {}) };
  }, [localControls, session.state?.networkControls]);

  const hasActiveControls = useMemo(() => {
    return Object.values(deviceControls).some(
      (c) => Boolean(c.blocked) || (typeof c.speedLimitPercent === 'number' && c.speedLimitPercent < 100)
    );
  }, [deviceControls]);

  const handleRestoreAllDevices = useCallback(async () => {
    if (restoringAll) return;
    setRestoringAll(true);
    setLocalControls({});
    try {
      localStorage.removeItem(NET_CONTROLS_KEY);
    } catch {
      // Ignore
    }
    try {
      await fetch(`${apiBase}/api/network/restore-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
    } catch {
      // Fallback: restore each individually via session channel
      for (const ctrl of Object.values(deviceControls)) {
        if (ctrl.blocked || ctrl.speedLimitPercent < 100) {
          void session.setNetworkDeviceControl({
            ip: ctrl.ip,
            mac: ctrl.mac,
            blocked: false,
            speedLimitPercent: 100,
          });
        }
      }
    } finally {
      setRestoringAll(false);
    }
  }, [apiBase, deviceControls, restoringAll, session]);

  const getControlForDevice = useCallback(
    (dev: NetworkDevice): { blocked: boolean; speedLimitPercent: number } => {
      const key = (dev.mac || dev.ip || '').toUpperCase();
      const found = deviceControls[key] || deviceControls[dev.ip];
      if (!found) return { blocked: false, speedLimitPercent: 100 };
      return {
        blocked: Boolean(found.blocked) || found.speedLimitPercent <= 0,
        speedLimitPercent: found.blocked ? 0 : Math.max(0, Math.min(100, found.speedLimitPercent)),
      };
    },
    [deviceControls]
  );

  const applyDeviceControl = useCallback(
    (dev: NetworkDevice, nextBlocked: boolean, nextPct: number) => {
      const key = (dev.mac || dev.ip || '').toUpperCase();
      if (!key) return;
      const clampedPct = nextBlocked ? 0 : Math.max(0, Math.min(100, Math.round(nextPct)));
      const blocked = nextBlocked || clampedPct === 0;
      const entry: NetworkDeviceControl = {
        ip: dev.ip,
        mac: (dev.mac || '').toUpperCase(),
        blocked,
        speedLimitPercent: clampedPct,
        updatedAt: Date.now(),
      };
      setLocalControls((prev) => {
        const next = { ...prev, [key]: entry };
        try {
          localStorage.setItem(NET_CONTROLS_KEY, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
      void session.setNetworkDeviceControl({
        ip: entry.ip,
        mac: entry.mac,
        blocked: entry.blocked,
        speedLimitPercent: entry.speedLimitPercent,
      });
    },
    [session]
  );

  const formatSpeedPill = useCallback((pct: number) => {
    if (pct <= 0) return 'OFF';
    if (pct >= 100) return 'MAX';
    return `${pct}%`;
  }, []);

  const [speedPhase, setSpeedPhase] = useState<SpeedPhase>('idle');
  const [liveMbps, setLiveMbps] = useState(0);
  const [gaugeDirection, setGaugeDirection] = useState<'down' | 'up'>('down');
  const [downloadMbps, setDownloadMbps] = useState<number | null>(null);
  const [uploadMbps, setUploadMbps] = useState<number | null>(null);
  const [pingIdle, setPingIdle] = useState<number | null>(null);
  const [pingDown, setPingDown] = useState<number | null>(null);
  const [pingUp, setPingUp] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  useBackHandler(Boolean(selectedDevice), () => setSelectedDevice(null));
  useBackHandler(networkInfoOpen, () => setNetworkInfoOpen(false));

  const runWifiScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await fetch(`${apiBase}/api/network/scan`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as NetworkScanResult;
        const devs = Array.isArray(data.devices) ? data.devices : [];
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
          callerIp: data.callerIp || '',
          npcapAvailable: typeof data.npcapAvailable === 'boolean' ? data.npcapAvailable : undefined,
          devices: devs.sort((a, b) => {
            if (a.isGateway !== b.isGateway) return a.isGateway ? -1 : 1;
            if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
            return (a.online ? 0 : 1) - (b.online ? 0 : 1);
          }),
        });

        // Resolve unknown MAC vendors asynchronously via maclookup.app & cache locally
        const prefixesToLookup = Array.from(
          new Set(
            devs
              .map((d) => d.mac?.toUpperCase().replace(/-/g, ':').slice(0, 8) || '')
              .filter((p) => {
                if (!p || OUI_VENDORS[p] || ouiCache[p]) return false;
                const second = p.charAt(1);
                return second !== '2' && second !== '6' && second !== 'A' && second !== 'E';
              })
          )
        ).slice(0, 8);

        if (prefixesToLookup.length > 0) {
          void Promise.all(
            prefixesToLookup.map(async (prefix) => {
              try {
                const r = await fetch(`https://api.maclookup.app/v2/macs/${encodeURIComponent(prefix)}`, {
                  cache: 'force-cache',
                });
                if (!r.ok) return null;
                const j = (await r.json()) as { found?: boolean; company?: string };
                if (j.found && j.company) {
                  return [prefix, j.company.split(/[,\s]+/)[0]] as const;
                }
              } catch {
                // Ignore offline/rate-limit
              }
              return null;
            })
          ).then((resolved) => {
            const entries = resolved.filter((x): x is readonly [string, string] => Boolean(x));
            if (entries.length === 0) return;
            setOuiCache((prev) => {
              const next = { ...prev };
              for (const [k, v] of entries) next[k] = v;
              try {
                localStorage.setItem(OUI_CACHE_KEY, JSON.stringify(next));
              } catch {
                // Ignore
              }
              return next;
            });
          });
        }
      }
    } catch {
      // Ignore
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
    if (!mac) return;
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

  const saveDeviceName = (mac: string, name: string) => {
    if (!mac) return;
    const clean = name.trim();
    setDeviceNames((prev) => {
      const next = { ...prev };
      if (clean) next[mac] = clean;
      else delete next[mac];
      try {
        localStorage.setItem(DEVICE_NAMES_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const isPhoneCaller = Boolean(scan.callerIp && scan.callerIp !== '127.0.0.1' && scan.callerIp !== '::1' && scan.callerIp !== scan.localIp);

  const getDeviceDisplayName = (dev: NetworkDevice): string => {
    if (dev.mac && deviceNames[dev.mac]) return deviceNames[dev.mac];
    if (scan.callerIp && dev.ip === scan.callerIp && !dev.isSelf) {
      return session.peerTelemetry?.deviceName || session.deviceName || 'This Phone';
    }
    if (dev.isSelf) {
      const hostClean =
        dev.hostname && dev.hostname.trim() && dev.hostname.trim() !== dev.ip
          ? dev.hostname.replace(/\.(local|lan|home)$/i, '')
          : '';
      return hostClean || session.localTelemetry?.deviceName || (isPhoneCaller ? 'Host PC' : 'This PC');
    }
    if (dev.isGateway) return 'Wi-Fi Router';
    if (dev.hostname && dev.hostname.trim() && dev.hostname.trim() !== dev.ip) {
      return dev.hostname.replace(/\.(local|lan|home|arpa)$/i, '');
    }
    const brand = lookupVendor(dev.mac, dev.isGateway, ouiCache);
    if (brand !== 'Network Device' && !brand.startsWith('Private MAC')) {
      return `${brand} · .${dev.ip.split('.').pop()}`;
    }
    return dev.ip;
  };

  const openNpcapDownloadOnPc = useCallback(async () => {
    const url = 'https://npcap.com/#download';
    try {
      const res = await fetch(`${apiBase}/api/handoff/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (res.ok) {
        setEngineInstallState({
          status: 'idle',
          message: 'Opened npcap.com on PC — install Npcap, then tap Refresh.',
        });
        return;
      }
    } catch {
      // Fallback to browser link below
    }
    window.location.href = url;
  }, [apiBase]);

  const triggerEngineInstall = useCallback(async () => {
    if (engineInstallState.status === 'installing') return;
    setEngineInstallState({ status: 'installing', message: 'Starting Npcap installer on PC...' });
    try {
      const res = await fetch(`${apiBase}/api/network/install-engine`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: 'idle' | 'installing' | 'ready' | 'error';
        message?: string;
        npcapAvailable?: boolean;
      };
      if (data.npcapAvailable || data.status === 'ready') {
        setEngineInstallState({ status: 'ready', message: 'Wi-Fi Cut Engine active' });
        setScan((prev) => ({ ...prev, npcapAvailable: true }));
        void runWifiScan();
        return;
      }
      if (!res.ok || data.ok === false || data.status === 'error') {
        setEngineInstallState({
          status: 'error',
          message:
            data.message ||
            'Update AD Rusty Desktop on PC or open npcap.com to install the driver.',
        });
        return;
      }

      if (enginePollRef.current) window.clearInterval(enginePollRef.current);
      enginePollRef.current = window.setInterval(async () => {
        try {
          const stRes = await fetch(`${apiBase}/api/network/engine-status`, { cache: 'no-store' });
          if (!stRes.ok) return;
          const st = (await stRes.json()) as {
            status?: 'idle' | 'installing' | 'ready' | 'error';
            message?: string;
            npcapAvailable?: boolean;
          };
          const nextStatus = st.npcapAvailable ? 'ready' : st.status || 'installing';
          setEngineInstallState({
            status: nextStatus,
            message: st.message || (st.npcapAvailable ? 'Wi-Fi Cut Engine active' : 'Installing...'),
          });
          if (st.npcapAvailable || nextStatus === 'ready' || nextStatus === 'error') {
            if (enginePollRef.current) {
              window.clearInterval(enginePollRef.current);
              enginePollRef.current = null;
            }
            if (st.npcapAvailable) {
              setScan((prev) => ({ ...prev, npcapAvailable: true }));
              void runWifiScan();
            }
          }
        } catch {
          // Keep polling quietly
        }
      }, 900);
    } catch {
      setEngineInstallState({
        status: 'error',
        message: 'PC host unreachable — open npcap.com on PC to install Npcap.',
      });
    }
  }, [apiBase, engineInstallState.status, runWifiScan]);

  const runSpeedTest = async () => {
    if (speedPhase !== 'idle' && speedPhase !== 'done') {
      abortRef.current?.abort();
      xhrRef.current?.abort();
      xhrRef.current = null;
      setSpeedPhase('idle');
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    setDownloadMbps(null);
    setUploadMbps(null);
    setPingIdle(null);
    setPingDown(null);
    setPingUp(null);
    setGaugeDirection('down');

    let smoothed = liveMbps > 0 ? liveMbps * 0.35 : 0;

    try {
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
        const t0 = performance.now();
        await fetch(`${apiBase}/api/host/info`, { cache: 'no-store', signal: ac.signal });
        setPingIdle(Math.max(1, Math.round(performance.now() - t0)));
      } else {
        setPingIdle(Math.max(1, Math.min(...samples)));
      }

      setSpeedPhase('download');
      setGaugeDirection('down');
      const dlUrl = useInternet
        ? `https://speed.cloudflare.com/__down?bytes=16000000&r=${Math.random()}`
        : `${apiBase}/api/network/speedtest/download?r=${Math.random()}`;
      const dlStart = performance.now();
      const dlRes = await fetch(dlUrl, { cache: 'no-store', signal: ac.signal });
      const reader = dlRes.body?.getReader();
      let totalBytes = 0;
      let finalDown = 0;
      let firstByteAt = 0;
      const win: Array<{ t: number; b: number }> = [];
      let lastUiUpdate = 0;

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const now = performance.now();
          if (!firstByteAt) firstByteAt = now;
          totalBytes += value.byteLength;
          win.push({ t: now, b: totalBytes });
          while (win.length > 2 && now - win[0].t > 1400) {
            win.shift();
          }

          const totalSec = Math.max(0.12, (now - firstByteAt) / 1000);
          const avgMbps = (totalBytes * 8) / (totalSec * 1_000_000);
          let windowMbps = avgMbps;
          if (win.length >= 2 && now - win[0].t >= 220) {
            const dt = (now - win[0].t) / 1000;
            const db = totalBytes - win[0].b;
            if (dt > 0.15 && db > 0) {
              windowMbps = (db * 8) / (dt * 1_000_000);
            }
          }

          if (now - firstByteAt >= 200) {
            const target = windowMbps * 0.65 + avgMbps * 0.35;
            smoothed = smoothed > 0 ? smoothed * 0.72 + target * 0.28 : target;
            finalDown = avgMbps;
            if (now - lastUiUpdate >= 65) {
              lastUiUpdate = now;
              setLiveMbps(smoothed);
              setDownloadMbps(smoothed);
            }
          }
        }
        const dlElapsedSec = Math.max(0.1, (performance.now() - (firstByteAt || dlStart)) / 1000);
        if (totalBytes > 0) {
          finalDown = (totalBytes * 8) / (dlElapsedSec * 1_000_000);
        }
      } else {
        const buf = await dlRes.arrayBuffer();
        totalBytes = buf.byteLength;
        const elapsedSec = Math.max(0.1, (performance.now() - dlStart) / 1000);
        finalDown = (totalBytes * 8) / (elapsedSec * 1_000_000);
      }

      if (finalDown > 0) {
        smoothed = finalDown;
        setLiveMbps(finalDown);
        setDownloadMbps(finalDown);
      }

      if (useInternet) {
        const pt0 = performance.now();
        await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, {
          cache: 'no-store',
          signal: ac.signal,
        }).catch(() => {});
        setPingDown(Math.max(1, Math.round(performance.now() - pt0)));
      }

      // True server-acknowledged chunked upload (eliminates OS TCP-buffer fake 80+ Mbps spike!)
      setSpeedPhase('upload');
      setGaugeDirection('up');
      const upUrl = useInternet
        ? 'https://speed.cloudflare.com/__up'
        : `${apiBase}/api/network/speedtest/upload`;

      const warmupSize = useInternet ? 192 * 1024 : 256 * 1024;
      const chunkSize = useInternet ? 384 * 1024 : 512 * 1024;
      const warmupChunk = new Uint8Array(warmupSize);
      const measureChunk = new Uint8Array(chunkSize);
      // Warmup handshake chunk so TLS / TCP slow-start does not skew upload speed
      const warmStart = performance.now();
      await fetch(upUrl, {
        method: 'POST',
        body: warmupChunk,
        cache: 'no-store',
        signal: ac.signal,
      });
      const warmSec = Math.max(0.05, (performance.now() - warmStart) / 1000);
      const warmMbps = (warmupSize * 8) / (warmSec * 1_000_000);
      smoothed = smoothed > 0 ? smoothed * 0.45 + warmMbps * 0.55 : warmMbps;
      setLiveMbps(smoothed);
      setUploadMbps(warmMbps);

      const chunkSpeeds: number[] = [];
      let measuredBytes = 0;
      let measuredSec = 0;
      const uploadBudgetStart = performance.now();
      const maxChunks = useInternet ? 6 : 5;

      for (let i = 0; i < maxChunks; i++) {
        if (ac.signal.aborted) throw new Error('Aborted');
        if (i >= 2 && performance.now() - uploadBudgetStart > 5200) break;
        const cStart = performance.now();
        await fetch(upUrl, {
          method: 'POST',
          body: measureChunk,
          cache: 'no-store',
          signal: ac.signal,
        });
        const cSec = Math.max(0.025, (performance.now() - cStart) / 1000);
        const cMbps = (chunkSize * 8) / (cSec * 1_000_000);
        chunkSpeeds.push(cMbps);
        measuredBytes += chunkSize;
        measuredSec += cSec;
        const runningAvg = (measuredBytes * 8) / (measuredSec * 1_000_000);
        smoothed = smoothed > 0 ? smoothed * 0.55 + runningAvg * 0.45 : runningAvg;
        setLiveMbps(smoothed);
        setUploadMbps(runningAvg);
      }

      let finalUp = warmMbps;
      if (chunkSpeeds.length >= 3) {
        const sorted = [...chunkSpeeds].sort((a, b) => a - b);
        const trimmed = sorted.slice(0, sorted.length - 1);
        finalUp = trimmed.reduce((acc, v) => acc + v, 0) / trimmed.length;
      } else if (measuredSec > 0) {
        finalUp = (measuredBytes * 8) / (measuredSec * 1_000_000);
      }

      setUploadMbps(finalUp);

      if (useInternet) {
        const pt1 = performance.now();
        await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, {
          cache: 'no-store',
          signal: ac.signal,
        }).catch(() => {});
        setPingUp(Math.max(1, Math.round(performance.now() - pt1)));
      }

      // Settle center gauge cleanly on the measured Download result (Upload remains visible in metric card)
      setGaugeDirection('down');
      setLiveMbps(finalDown > 0 ? finalDown : finalUp);
      setSpeedPhase('done');
    } catch {
      xhrRef.current = null;
      setSpeedPhase('idle');
    }
  };

  const progress = mbpsToProgress(liveMbps);
  const startAngle = -215;
  const sweepAngle = 250;
  const needleAngle = startAngle + progress * sweepAngle;
  const arcLen = 2 * Math.PI * 102 * (sweepAngle / 360);
  const dashOffset = arcLen * (1 - progress);
  const running = speedPhase !== 'idle' && speedPhase !== 'done';

  // Build subtle tick lines: major ticks at labeled numbers + minor ticks between them
  const subDivisions = (GAUGE_TICKS.length - 1) * 4;

  const openDeviceModal = useCallback(
    (dev: NetworkDevice) => {
      const ctrl = getControlForDevice(dev);
      setSelectedDevice(dev);
      setRenameDraft(dev.mac ? deviceNames[dev.mac] || '' : '');
      setDraftBlocked(ctrl.blocked || ctrl.speedLimitPercent <= 0);
      setDraftSpeedPct(ctrl.blocked ? 0 : ctrl.speedLimitPercent);
      setDraftTrusted(Boolean(dev.isSelf || dev.isGateway || (dev.mac && trustedMacs.has(dev.mac))));
    },
    [deviceNames, getControlForDevice, trustedMacs]
  );

  const commitDeviceModal = useCallback(() => {
    if (!selectedDevice) return;
    if (selectedDevice.mac) {
      saveDeviceName(selectedDevice.mac, renameDraft);
      if (!selectedDevice.isSelf && !selectedDevice.isGateway) {
        setTrustedMacs((prev) => {
          const next = new Set(prev);
          if (draftTrusted) next.add(selectedDevice.mac);
          else next.delete(selectedDevice.mac);
          try {
            localStorage.setItem(TRUSTED_MACS_KEY, JSON.stringify(Array.from(next)));
          } catch {
            // Ignore
          }
          return next;
        });
      }
    }
    if (!selectedDevice.isGateway) {
      applyDeviceControl(selectedDevice, draftBlocked, draftBlocked ? 0 : draftSpeedPct);
    }
    setSelectedDevice(null);
  }, [applyDeviceControl, draftBlocked, draftSpeedPct, draftTrusted, renameDraft, selectedDevice]);

  const deviceModalContent = selectedDevice ? (() => {
    const internetOn = !draftBlocked && draftSpeedPct > 0;
    const estBaseMbps = downloadMbps && downloadMbps > 5 ? downloadMbps : 100;
    const estLimitMbps = Math.max(0.5, (estBaseMbps * draftSpeedPct) / 100);
    const canControlInternet = !selectedDevice.isGateway;
    const needsNpcapHint =
      scan.npcapAvailable === false &&
      !selectedDevice.isSelf &&
      !selectedDevice.isGateway &&
      (draftBlocked || draftSpeedPct < 100);

    return (
      <div className="space-y-4">
        {/* Wi-Fi Internet ON/OFF & Vertical Speed Slider Control (saved on bottom Save button) */}
        {canControlInternet && (
          <div className="rounded-2xl bg-[var(--bg-subtle)] p-4 flex items-stretch gap-3.5">
            <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {internetOn ? (
                    <Wifi className="w-4 h-4 text-[var(--accent-soft)] shrink-0" />
                  ) : (
                    <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold truncate">Internet Access</span>
                </div>
                <LiquidSwitch
                  checked={internetOn}
                  label="Toggle internet access for device"
                  onChange={() => {
                    if (internetOn) {
                      setDraftBlocked(true);
                      setDraftSpeedPct(0);
                    } else {
                      setDraftBlocked(false);
                      setDraftSpeedPct((prev) => (prev > 0 ? prev : 100));
                    }
                  }}
                />
              </div>

              <div className="space-y-0.5">
                <p
                  className={`font-display text-lg font-bold tabular-nums leading-tight ${
                    !internetOn
                      ? 'text-red-400'
                      : draftSpeedPct >= 100
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--accent-soft)]'
                  }`}
                >
                  {!internetOn
                    ? 'Internet Cut'
                    : draftSpeedPct >= 100
                      ? 'Unlimited'
                      : `${draftSpeedPct}% Speed`}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {!internetOn
                    ? 'Wi-Fi traffic paused for this device'
                    : draftSpeedPct >= 100
                      ? 'Full Wi-Fi bandwidth allowed'
                      : `Capped around ~${estLimitMbps.toFixed(estLimitMbps < 10 ? 1 : 0)} Mbps`}
                </p>
              </div>

              {/* Clean Quick Presets */}
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg-input)]">
                {[
                  { label: 'Cut', pct: 0 },
                  { label: '25%', pct: 25 },
                  { label: '50%', pct: 50 },
                  { label: 'Max', pct: 100 },
                ].map((preset) => {
                  const active =
                    (preset.pct === 0 && !internetOn) ||
                    (preset.pct > 0 && internetOn && draftSpeedPct === preset.pct);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setDraftBlocked(preset.pct === 0);
                        setDraftSpeedPct(preset.pct);
                      }}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? preset.pct === 0
                            ? 'bg-red-500/20 text-red-400'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vertical Speed Control Pill (matches Latency / Volume / Brightness) */}
            <VerticalControlPill
              value={internetOn ? draftSpeedPct : 0}
              onChange={(pct) => {
                setDraftBlocked(pct <= 0);
                setDraftSpeedPct(pct);
              }}
              formatValue={formatSpeedPill}
              icon={
                internetOn ? (
                  <Gauge className="w-[17px] h-[17px]" strokeWidth={2} />
                ) : (
                  <WifiOff className="w-[16px] h-[16px]" strokeWidth={2} />
                )
              }
              label={`Wi-Fi speed ${internetOn ? `${draftSpeedPct}%` : 'Cut'}`}
              heightClass="h-[146px] shrink-0"
            />
          </div>
        )}

        {needsNpcapHint && (
          <div className="rounded-xl bg-[color-mix(in_srgb,var(--accent-core)_12%,transparent)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-[11.5px]">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-[var(--text-primary)] leading-snug">
                {engineInstallState.message || 'Wi-Fi Cut Engine needs Npcap driver on PC'}
              </p>
              <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                One-click install enables real NetCut-level phone &amp; Wi-Fi cutoff
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {engineInstallState.status === 'error' && (
                <button
                  type="button"
                  onClick={() => void openNpcapDownloadOnPc()}
                  className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)] text-[11px] font-medium transition-colors"
                >
                  Open npcap.com
                </button>
              )}
              <button
                type="button"
                disabled={engineInstallState.status === 'installing'}
                onClick={() => void triggerEngineInstall()}
                className="shrink-0 h-8 px-3 rounded-lg btn-primary-rust text-white text-[11px] font-semibold flex items-center justify-center transition-colors disabled:opacity-80"
              >
                <LoadingButtonLabel
                  loading={engineInstallState.status === 'installing'}
                  spinnerSize={13}
                >
                  Enable Now
                </LoadingButtonLabel>
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-[var(--text-muted)]">Device Name</label>
          <input
            type="text"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            placeholder={getDeviceDisplayName(selectedDevice)}
            className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border-0 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none shadow-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">IP Address</span>
            <p className="font-mono font-semibold truncate">{selectedDevice.ip}</p>
          </div>
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">MAC Address</span>
            <p className="font-mono font-semibold truncate">{selectedDevice.mac || '—'}</p>
          </div>
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Brand / Vendor</span>
            <p className="font-semibold truncate">
              {lookupVendor(selectedDevice.mac, selectedDevice.isGateway, ouiCache)}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Hostname</span>
            <p className="font-semibold truncate">{selectedDevice.hostname || 'Unknown'}</p>
          </div>
        </div>

        {!selectedDevice.isSelf && !selectedDevice.isGateway && selectedDevice.mac && (
          <button
            type="button"
            onClick={() => setDraftTrusted((v) => !v)}
            className="w-full h-10 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <ShieldCheck
              className={`w-4 h-4 ${draftTrusted ? 'text-emerald-400' : 'text-[var(--accent-soft)]'}`}
            />
            {draftTrusted ? 'Trusted Device (Tap to Untrust)' : 'Mark as Trusted'}
          </button>
        )}

        <RustButton
          variant="primary"
          size="md"
          onClick={commitDeviceModal}
          className="w-full"
        >
          Save
        </RustButton>
      </div>
    );
  })() : null;

  const networkInfoContent = (
    <div className="grid grid-cols-2 gap-2.5 text-xs">
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">ISP</span>
        <p className="font-semibold truncate">{isp?.isp || 'Local Network'}</p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">Public IP</span>
        <p className="font-mono font-semibold truncate">{isp?.ip || '—'}</p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">Wi-Fi Network</span>
        <p className="font-semibold truncate">{scan.ssid || scan.interfaceName || 'LAN'}</p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">Location</span>
        <p className="font-semibold truncate">
          {isp?.city ? `${isp.city}, ${isp.country}` : 'Local'}
        </p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">PC Local IP</span>
        <p className="font-mono font-semibold truncate">{scan.localIp || '—'}</p>
      </div>
      <div className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-0.5">
        <span className="text-[10.5px] text-[var(--text-muted)]">Router Gateway</span>
        <p className="font-mono font-semibold truncate">{scan.gatewayIp || '—'}</p>
      </div>
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-6">
      {/* Minimalist Speed Test Card */}
      <div className="rounded-[22px] surface-card p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4 text-center pb-3 border-b border-white/[0.04]">
          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[var(--text-secondary)]">
              <ArrowDown className="w-3.5 h-3.5 text-[var(--accent-soft)]" />
              Download <span className="opacity-55">Mbps</span>
            </div>
            <p className="font-display text-2xl font-bold tabular-nums">
              {downloadMbps !== null ? downloadMbps.toFixed(2) : '— —'}
            </p>
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[var(--text-secondary)]">
              <ArrowUp className="w-3.5 h-3.5 text-[var(--accent-core)]" />
              Upload <span className="opacity-55">Mbps</span>
            </div>
            <p className="font-display text-2xl font-bold tabular-nums">
              {uploadMbps !== null ? uploadMbps.toFixed(2) : '— —'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-[var(--text-secondary)]">
          <span className="font-medium opacity-75">Ping ms</span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400/80" />
            {pingIdle ?? '—'}
          </span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <ArrowDown className="w-3 h-3 text-[var(--accent-soft)]" />
            {pingDown ?? '—'}
          </span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <ArrowUp className="w-3 h-3 text-[var(--accent-core)]" />
            {pingUp ?? '—'}
          </span>
        </div>

        {/* SVG Semicircular Speedometer Gauge */}
        <div className="relative flex flex-col items-center justify-center pt-1">
          <svg viewBox="0 0 260 215" className="w-[250px] sm:w-[275px] overflow-visible">
            <defs>
              {/* Computed in the rotated circle's local coordinate space: 0° = 0 Mbps (darker orange) -> sweep end (lighter glowing orange) */}
              {(() => {
                const localHeadDeg = Math.max(18, progress * sweepAngle);
                const headRad = (localHeadDeg * Math.PI) / 180;
                return (
                  <linearGradient
                    id="speed-orange-grad"
                    gradientUnits="userSpaceOnUse"
                    x1={232}
                    y1={125}
                    x2={130 + Math.cos(headRad) * 102}
                    y2={125 + Math.sin(headRad) * 102}
                  >
                    <stop offset="0%" style={{ stopColor: 'var(--accent-btn-bottom)' }} />
                    <stop offset="100%" style={{ stopColor: 'var(--accent-grad-from)' }} />
                  </linearGradient>
                );
              })()}
              <linearGradient
                id="speed-needle-grad"
                gradientUnits="userSpaceOnUse"
                x1="130"
                y1="125"
                x2="130"
                y2="50"
              >
                <stop offset="0%" style={{ stopColor: 'var(--accent-btn-bottom)' }} />
                <stop offset="100%" style={{ stopColor: 'var(--accent-soft)' }} />
              </linearGradient>
            </defs>

            {/* Track Arc */}
            <circle
              cx="130"
              cy="125"
              r="102"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="17"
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
              strokeWidth="17"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} 999`}
              strokeDashoffset={dashOffset}
              transform="rotate(145 130 125)"
              style={{ transition: 'stroke-dashoffset 140ms ease-out' }}
            />

            {/* Subtle Clock-style Radial Divider Ticks (barely visible) */}
            {Array.from({ length: subDivisions + 1 }).map((_, idx) => {
              const isMajor = idx % 4 === 0;
              const frac = idx / subDivisions;
              const ang = ((startAngle + frac * sweepAngle) * Math.PI) / 180;
              const rOuter = 90;
              const rInner = isMajor ? 83 : 86;
              return (
                <line
                  key={idx}
                  x1={130 + Math.cos(ang) * rInner}
                  y1={125 + Math.sin(ang) * rInner}
                  x2={130 + Math.cos(ang) * rOuter}
                  y2={125 + Math.sin(ang) * rOuter}
                  stroke="currentColor"
                  strokeOpacity={isMajor ? 0.22 : 0.1}
                  strokeWidth={isMajor ? 1.4 : 1}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Scale Tick Labels */}
            {GAUGE_TICKS.map((tick, idx) => {
              const frac = idx / (GAUGE_TICKS.length - 1);
              const ang = ((startAngle + frac * sweepAngle) * Math.PI) / 180;
              const tx = 130 + Math.cos(ang) * 72;
              const ty = 125 + Math.sin(ang) * 72;
              return (
                <text
                  key={tick}
                  x={tx}
                  y={ty}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="fill-current opacity-50 text-[9.5px] font-semibold"
                >
                  {tick}
                </text>
              );
            })}

            {/* Needle: low-opacity theme color only when idle, orange when testing or finished */}
            <g
              transform={`rotate(${needleAngle + 90} 130 125)`}
              style={{ transition: 'transform 140ms ease-out' }}
              opacity={speedPhase === 'idle' ? 0.34 : 0.86}
            >
              <polygon
                points="127.5,125 132.5,125 130,50"
                fill={speedPhase === 'idle' ? 'currentColor' : 'url(#speed-needle-grad)'}
              />
              <circle
                cx="130"
                cy="125"
                r="6.5"
                fill={speedPhase === 'idle' ? 'currentColor' : 'var(--accent-core)'}
              />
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
              className="fill-current opacity-60 text-[12px] font-medium"
            >
              {gaugeDirection === 'up' ? '↑ Mbps' : '↓ Mbps'}
            </text>
          </svg>

          <div className="mt-2">
            <RustButton variant="primary" size="md" onClick={() => void runSpeedTest()}>
              {running ? (
                <ArcSpinner className="w-4 h-4 opacity-80" />
              ) : (
                <ThemedIcon kind="speed" size={18} fallback={<Activity className="w-4 h-4" />} />
              )}
              {running ? 'Stop' : 'Start'}
            </RustButton>
          </div>
        </div>

        {/* Minimalist Clickable Network Info Bar */}
        <button
          type="button"
          onClick={() => setNetworkInfoOpen(true)}
          className="w-full pt-3 border-t border-white/[0.04] flex items-center justify-between gap-3 text-left group"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/[0.05] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
              <ThemedIcon kind="wifi" size={19} sub fallback={<Wifi className="w-4 h-4" />} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {scan.ssid || 'Wi-Fi'} · {isp?.isp || 'Local Network'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {isp?.city ? `${isp.city} · ` : ''}Network details
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0 transition-colors" />
        </button>
      </div>

      {/* Connected Devices — Clean Minimalist Cards (No outer container background) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[15px] font-semibold">Wi-Fi Devices</h2>
            <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
              {scan.devices.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {hasActiveControls && (
              <button
                type="button"
                disabled={restoringAll}
                onClick={() => void handleRestoreAllDevices()}
                data-snow-frost="btn"
                className="h-9 px-3 rounded-xl bg-emerald-500/14 hover:bg-emerald-500/22 text-emerald-400 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${restoringAll ? 'animate-spin' : ''}`} />
                Restore All
              </button>
            )}
            <button
              type="button"
              onClick={() => void runWifiScan()}
              aria-label="Scan Wi-Fi"
              data-snow-frost="btn"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-secondary)] flex items-center justify-center transition-all"
            >
              <ArcSpinner size={16} spinning={scanning} className={scanning ? 'opacity-85' : 'opacity-75'} />
            </button>
          </div>
        </div>

        {scan.devices.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            {scanning ? 'Scanning Wi-Fi...' : 'No devices found yet'}
          </div>
        ) : (
          <div className="space-y-2">
            {scan.devices.map((dev) => {
              const trusted = dev.isSelf || dev.isGateway || trustedMacs.has(dev.mac);
              const ctrl = getControlForDevice(dev);
              const isCut = !dev.isGateway && (ctrl.blocked || ctrl.speedLimitPercent === 0);
              const isLimited = !dev.isGateway && !isCut && ctrl.speedLimitPercent < 100;
              const displayName = getDeviceDisplayName(dev);
              const Icon = isCut ? WifiOff : dev.isGateway ? Router : dev.isSelf ? Laptop : Smartphone;
              const deviceGlyph = dev.isGateway ? 'wifi' : dev.isSelf ? 'monitor' : 'smartphone';
              return (
                <div
                  key={`${dev.ip}-${dev.mac}`}
                  onClick={() => openDeviceModal(dev)}
                  className="w-full rounded-[16px] surface-card px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:brightness-105 active:scale-[0.995] transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isCut
                          ? 'bg-[#8A3442]/18 text-[#E8A5AE]'
                          : trusted
                            ? 'bg-emerald-500/12 text-emerald-400'
                            : 'bg-[color-mix(in_srgb,var(--accent-core)_14%,transparent)] text-[var(--accent-soft)]'
                      }`}
                    >
                      {isCut ? (
                        <Icon className="w-4 h-4" />
                      ) : (
                        <ThemedIcon kind={deviceGlyph} size={20} sub={!dev.isSelf} fallback={<Icon className="w-4 h-4" />} />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold truncate">{displayName}</p>
                      {(isCut || isLimited) && (
                        <p
                          className={`text-[10.5px] font-medium ${
                            isCut ? 'text-red-400' : 'text-[var(--accent-soft)]'
                          }`}
                        >
                          {isCut ? 'Internet Cut' : `Limited · ${ctrl.speedLimitPercent}%`}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!dev.isSelf && !dev.isGateway && dev.mac && (
                      <button
                        type="button"
                        aria-label={trusted ? 'Trusted device' : 'Trust device'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrust(dev.mac);
                        }}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                          trusted
                            ? 'text-emerald-400 hover:bg-emerald-500/10'
                            : 'text-[var(--accent-soft)] hover:bg-[color-mix(in_srgb,var(--accent-core)_12%,transparent)]'
                        }`}
                      >
                        {trusted ? (
                          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Mobile Bottom Sheet / Viewport-Centered Desktop Modal for Device Control & Info */}
      {selectedDevice && (
        <>
          <div className="md:hidden">
            <ActionSheet
              open={Boolean(selectedDevice)}
              onClose={() => setSelectedDevice(null)}
              title={getDeviceDisplayName(selectedDevice)}
              showHeader
            >
              {deviceModalContent}
            </ActionSheet>
          </div>
          <ViewportModal
            open={Boolean(selectedDevice)}
            onClose={() => setSelectedDevice(null)}
            desktopOnly
            snowModalId="device-info"
            title={getDeviceDisplayName(selectedDevice)}
          >
            {deviceModalContent}
          </ViewportModal>
        </>
      )}

      {/* Mobile Bottom Sheet / Viewport-Centered Desktop Modal for Network Details */}
      {networkInfoOpen && (
        <>
          <div className="md:hidden">
            <ActionSheet
              open={networkInfoOpen}
              onClose={() => setNetworkInfoOpen(false)}
              title="Network Details"
              showHeader
            >
              {networkInfoContent}
            </ActionSheet>
          </div>
          <ViewportModal
            open={networkInfoOpen}
            onClose={() => setNetworkInfoOpen(false)}
            desktopOnly
            snowModalId="network-info"
            title={
              <>
                <Globe className="w-4 h-4 text-[var(--accent-soft)]" />
                <span>Network Details</span>
              </>
            }
          >
            {networkInfoContent}
          </ViewportModal>
        </>
      )}
    </div>
  );
};
