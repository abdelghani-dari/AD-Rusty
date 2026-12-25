import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { RustySessionApi } from './useRustySession';
import type { PeerRole } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';

export type RelayCaptureMode = 'system' | 'mic';

export interface WasapiOutputDevice {
  id: string;
  name: string;
  is_default: boolean;
}

export interface AudioBridgeQrData {
  running: boolean;
  ip: string;
  port: number;
  token: string;
  sr: number;
  ch: number;
  json: string;
  svg: string;
}

export interface AudioBridgeStats {
  running: boolean;
  connected: boolean;
  source: string;
  sourceFlags: number;
  latencyMs: number;
  jitterMs: number;
  lossPercent: number;
  packetsReceived: number;
  packetsLost: number;
  packetsLate: number;
  underruns: number;
  bufferFillMs: number;
  targetBufferMs: number;
  volume: number;
  muted: boolean;
  channels: number;
  selectedDeviceId: string | null;
  ip: string;
  port: number;
}

export interface AudioRelayContextValue {
  resolvedRole: 'phone' | 'pc';
  captureMode: RelayCaptureMode;
  setCaptureMode: (mode: RelayCaptureMode) => void;
  devices: WasapiOutputDevice[];
  qrData: AudioBridgeQrData | null;
  stats: AudioBridgeStats;
  mobileStreaming: boolean;
  busy: boolean;
  errorMsg: string | null;
  hasNativeUdpBridge: boolean;
  refreshDevices: () => Promise<void>;
  refreshQrData: () => Promise<AudioBridgeQrData | null>;
  regenerateToken: () => Promise<void>;
  startPcReceiver: () => Promise<AudioBridgeQrData | null>;
  stopPcReceiver: () => Promise<void>;
  togglePcReceiver: () => Promise<void>;
  startMobileStream: (overrideConfigJson?: string, overrideMode?: RelayCaptureMode) => Promise<void>;
  stopMobileStream: () => void;
  toggleMobileStream: () => Promise<void>;
  selectOutputDevice: (deviceId: string) => Promise<void>;
  setChannelMode: (channels: 1 | 2) => Promise<void>;
  setBufferMs: (ms: number) => Promise<void>;
  setVolume: (vol: number) => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
}

const DEFAULT_STATS: AudioBridgeStats = {
  running: false,
  connected: false,
  source: 'Off',
  sourceFlags: 0,
  latencyMs: 0,
  jitterMs: 0,
  lossPercent: 0,
  packetsReceived: 0,
  packetsLost: 0,
  packetsLate: 0,
  underruns: 0,
  bufferFillMs: 0,
  targetBufferMs: 50,
  volume: 0.5,
  muted: false,
  channels: 2,
  selectedDeviceId: null,
  ip: '',
  port: 48720,
};

const AudioRelayContext = createContext<AudioRelayContextValue | null>(null);

export const AudioRelayProvider: React.FC<{
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}> = ({ session, selfRole, children }) => {
  const resolvedRole: 'phone' | 'pc' = selfRole === 'mobile' ? 'phone' : 'pc';
  const apiBase = session.serverOrigin || '';

  const [captureMode, setCaptureModeState] = useState<RelayCaptureMode>('system');
  const [devices, setDevices] = useState<WasapiOutputDevice[]>([]);
  const [qrData, setQrData] = useState<AudioBridgeQrData | null>(null);
  const [stats, setStats] = useState<AudioBridgeStats>(DEFAULT_STATS);
  const [mobileStreaming, setMobileStreaming] = useState<boolean>(() => {
    try {
      return Boolean(getAndroidNativeBridge()?.isUdpAudioBridgeStreaming?.());
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lastMobileConfigRef = useRef<string | null>(null);
  const captureModeRef = useRef<RelayCaptureMode>(captureMode);
  captureModeRef.current = captureMode;
  const mobileStreamingRef = useRef<boolean>(mobileStreaming);
  mobileStreamingRef.current = mobileStreaming;
  const hadLiveStreamRef = useRef<boolean>(false);
  const disconnectedSinceRef = useRef<number | null>(null);
  const autoStoppingPcRef = useRef<boolean>(false);

  const hasNativeUdpBridge = Boolean(getAndroidNativeBridge()?.startUdpAudioBridge);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/devices`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        devices?: WasapiOutputDevice[];
      };
      if (Array.isArray(data.devices)) {
        setDevices(data.devices);
      }
    } catch {
      // Offline or browser preview
    }
  }, [apiBase]);

  const refreshQrData = useCallback(async (): Promise<AudioBridgeQrData | null> => {
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/qr`, { cache: 'no-store' });
      if (!res.ok) return null;
      const data = (await res.json()) as AudioBridgeQrData;
      setQrData(data);
      return data;
    } catch {
      return null;
    }
  }, [apiBase]);

  const pollStats = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/stats`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as AudioBridgeStats;
      setStats(data);

      // If a live audio stream was previously receiving packets on PC and Android stopped sharing
      // from OS settings / cast pill / notification shade, auto-turn off the PC receiver cleanly.
      if (data.running && data.connected) {
        hadLiveStreamRef.current = true;
        disconnectedSinceRef.current = null;
      } else if (!data.running) {
        hadLiveStreamRef.current = false;
        disconnectedSinceRef.current = null;
        autoStoppingPcRef.current = false;
      } else if (
        resolvedRole === 'pc' &&
        hadLiveStreamRef.current &&
        data.running &&
        !data.connected &&
        !autoStoppingPcRef.current
      ) {
        const now = Date.now();
        if (disconnectedSinceRef.current === null) {
          disconnectedSinceRef.current = now;
        } else if (now - disconnectedSinceRef.current >= 3500) {
          autoStoppingPcRef.current = true;
          hadLiveStreamRef.current = false;
          disconnectedSinceRef.current = null;
          void fetch(`${apiBase}/api/audio-bridge/stop`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          })
            .then(async (r) => {
              if (r.ok) {
                const json = (await r.json()) as { stats?: AudioBridgeStats };
                if (json.stats) setStats(json.stats);
              }
            })
            .catch(() => {})
            .finally(() => {
              autoStoppingPcRef.current = false;
            });
        }
      }
    } catch {
      // Offline or browser preview
    }
  }, [apiBase, resolvedRole]);

  // Initial load of WASAPI outputs, QR payload, and current receiver state
  useEffect(() => {
    void refreshDevices();
    void refreshQrData();
    void pollStats();
  }, [refreshDevices, refreshQrData, pollStats]);

  // Lightweight 500 ms stats poll — automatically paused when window/tab is hidden
  useEffect(() => {
    let timer: number | null = null;

    const startPolling = () => {
      if (timer !== null) return;
      timer = window.setInterval(() => {
        if (document.hidden) return;
        void pollStats();
      }, 500);
    };

    const stopPolling = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void pollStats();
        startPolling();
      }
    };

    if (!document.hidden) {
      startPolling();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pollStats]);

  const startPcReceiver = useCallback(async (): Promise<AudioBridgeQrData | null> => {
    hadLiveStreamRef.current = false;
    disconnectedSinceRef.current = null;
    autoStoppingPcRef.current = false;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: AudioBridgeQrData;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'Could not start UDP 48720 receiver');
        return null;
      }
      if (json.data) {
        setQrData(json.data);
      }
      void pollStats();
      return json.data || null;
    } catch {
      setErrorMsg('PC audio receiver unreachable');
      return null;
    } finally {
      setBusy(false);
    }
  }, [apiBase, pollStats]);

  const stopPcReceiver = useCallback(async () => {
    hadLiveStreamRef.current = false;
    disconnectedSinceRef.current = null;
    autoStoppingPcRef.current = false;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        const json = (await res.json()) as { stats?: AudioBridgeStats };
        if (json.stats) setStats(json.stats);
      }
      void refreshQrData();
    } catch {
      // Ignore
    } finally {
      setBusy(false);
    }
  }, [apiBase, refreshQrData]);

  // Listen to native Android AudioBridgeService state changes + verify true native streaming state
  useEffect(() => {
    if (resolvedRole !== 'phone') return;

    const syncNativeStreamingState = () => {
      try {
        const bridge = getAndroidNativeBridge();
        if (!bridge?.isUdpAudioBridgeStreaming) return;
        const actuallyStreaming = Boolean(bridge.isUdpAudioBridgeStreaming());
        if (mobileStreamingRef.current && !actuallyStreaming) {
          setMobileStreaming(false);
          setBusy(false);
          void stopPcReceiver();
        } else if (!mobileStreamingRef.current && actuallyStreaming) {
          setMobileStreaming(true);
        }
      } catch {
        // Ignore bridge check failure
      }
    };

    const onNativeState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ active?: boolean; useMic?: boolean; error?: string | null }>)
        .detail;
      setBusy(false);
      if (detail?.active) {
        setMobileStreaming(true);
        setErrorMsg(null);
        if (typeof detail.useMic === 'boolean') {
          const nextMode: RelayCaptureMode = detail.useMic ? 'mic' : 'system';
          setCaptureModeState(nextMode);
          captureModeRef.current = nextMode;
        }
      } else {
        setMobileStreaming(false);
        if (detail?.error) {
          setErrorMsg(detail.error);
        }
        void stopPcReceiver();
      }
    };

    const onVisibilityOrFocus = () => {
      if (!document.hidden) {
        syncNativeStreamingState();
      }
    };

    window.addEventListener('ad-rusty-udp-audio-state', onNativeState);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    const nativeCheckTimer = window.setInterval(syncNativeStreamingState, 1000);
    return () => {
      window.removeEventListener('ad-rusty-udp-audio-state', onNativeState);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.clearInterval(nativeCheckTimer);
    };
  }, [resolvedRole, stopPcReceiver]);

  const togglePcReceiver = useCallback(async () => {
    if (stats.running) {
      await stopPcReceiver();
    } else {
      await startPcReceiver();
    }
  }, [startPcReceiver, stats.running, stopPcReceiver]);

  const regenerateToken = useCallback(async () => {
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBase}/api/audio-bridge/token/regenerate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: AudioBridgeQrData;
        error?: string;
      };
      if (json.ok && json.data) {
        setQrData(json.data);
      } else if (json.error) {
        setErrorMsg(json.error);
      }
    } catch {
      setErrorMsg('Could not regenerate token');
    }
  }, [apiBase]);

  const startMobileStream = useCallback(
    async (overrideConfigJson?: string, overrideMode?: RelayCaptureMode) => {
      const bridge = getAndroidNativeBridge();
      if (!bridge?.startUdpAudioBridge) {
        setErrorMsg('Update the AD Rusty Android APK to stream Wi-Fi UDP audio.');
        return;
      }
      const mode = overrideMode ?? captureModeRef.current;
      setBusy(true);
      setErrorMsg(null);

      let configJson = overrideConfigJson?.trim() || '';
      if (!configJson) {
        // Ensure PC UDP 48720 receiver is running and pull exact RFA1 JSON config automatically
        const started = await startPcReceiver();
        if (started?.json) {
          configJson = started.json;
        } else {
          const fetched = await refreshQrData();
          if (fetched?.json) {
            configJson = fetched.json;
          }
        }
      }

      if (!configJson) {
        setBusy(false);
        setErrorMsg('Could not reach PC audio receiver. Check Wi-Fi or scan PC QR.');
        return;
      }

      lastMobileConfigRef.current = configJson;
      try {
        bridge.startUdpAudioBridge(configJson, mode === 'mic');
      } catch {
        setBusy(false);
        setErrorMsg('Failed to launch Android audio bridge service.');
      }
    },
    [refreshQrData, startPcReceiver]
  );

  const stopMobileStream = useCallback(() => {
    const bridge = getAndroidNativeBridge();
    try {
      bridge?.stopUdpAudioBridge?.();
    } catch {
      // Ignore
    }
    setMobileStreaming(false);
    setBusy(false);
    setErrorMsg(null);
    void stopPcReceiver();
  }, [stopPcReceiver]);

  const toggleMobileStream = useCallback(async () => {
    if (mobileStreaming) {
      stopMobileStream();
      return;
    }
    await startMobileStream();
  }, [mobileStreaming, startMobileStream, stopMobileStream]);

  const setCaptureMode = useCallback(
    (mode: RelayCaptureMode) => {
      setCaptureModeState(mode);
      captureModeRef.current = mode;
      if (resolvedRole === 'phone' && mobileStreaming) {
        void startMobileStream(lastMobileConfigRef.current || undefined, mode);
      }
    },
    [mobileStreaming, resolvedRole, startMobileStream]
  );

  const selectOutputDevice = useCallback(
    async (deviceId: string) => {
      setErrorMsg(null);
      setStats((prev) => ({ ...prev, selectedDeviceId: deviceId }));
      try {
        const res = await fetch(`${apiBase}/api/audio-bridge/device`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          stats?: AudioBridgeStats;
          error?: string;
        };
        if (json.ok && json.stats) {
          setStats(json.stats);
        } else if (json.error) {
          setErrorMsg(json.error);
        }
      } catch {
        setErrorMsg('Could not change WASAPI output device');
      }
    },
    [apiBase]
  );

  const setChannelMode = useCallback(
    async (channels: 1 | 2) => {
      setErrorMsg(null);
      setStats((prev) => ({ ...prev, channels }));
      try {
        const res = await fetch(`${apiBase}/api/audio-bridge/channels`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channels }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: AudioBridgeQrData;
          error?: string;
        };
        if (json.ok && json.data) {
          setQrData(json.data);
          // If phone is currently streaming, restart with new channel layout seamlessly
          if (resolvedRole === 'phone' && mobileStreaming) {
            void startMobileStream(json.data.json, captureModeRef.current);
          }
        } else if (json.error) {
          setErrorMsg(json.error);
        }
      } catch {
        // Ignore
      }
    },
    [apiBase, mobileStreaming, resolvedRole, startMobileStream]
  );

  const setBufferMs = useCallback(
    async (ms: number) => {
      const clamped = Math.max(10, Math.min(120, Math.round(ms)));
      setStats((prev) => ({ ...prev, targetBufferMs: clamped }));
      try {
        const res = await fetch(`${apiBase}/api/audio-bridge/buffer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bufferMs: clamped }),
        });
        if (res.ok) {
          const json = (await res.json()) as { stats?: AudioBridgeStats };
          if (json.stats) setStats(json.stats);
        }
      } catch {
        // Ignore
      }
    },
    [apiBase]
  );

  const setVolume = useCallback(
    async (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      setStats((prev) => ({ ...prev, volume: clamped, muted: clamped === 0 ? prev.muted : false }));
      try {
        const res = await fetch(`${apiBase}/api/audio-bridge/volume`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ volume: clamped }),
        });
        if (res.ok) {
          const json = (await res.json()) as { stats?: AudioBridgeStats };
          if (json.stats) setStats(json.stats);
        }
      } catch {
        // Ignore
      }
    },
    [apiBase]
  );

  const setMuted = useCallback(
    async (muted: boolean) => {
      setStats((prev) => ({ ...prev, muted }));
      try {
        const res = await fetch(`${apiBase}/api/audio-bridge/muted`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ muted }),
        });
        if (res.ok) {
          const json = (await res.json()) as { stats?: AudioBridgeStats };
          if (json.stats) setStats(json.stats);
        }
      } catch {
        // Ignore
      }
    },
    [apiBase]
  );

  return (
    <AudioRelayContext.Provider
      value={{
        resolvedRole,
        captureMode,
        setCaptureMode,
        devices,
        qrData,
        stats,
        mobileStreaming,
        busy,
        errorMsg,
        hasNativeUdpBridge,
        refreshDevices,
        refreshQrData,
        regenerateToken,
        startPcReceiver,
        stopPcReceiver,
        togglePcReceiver,
        startMobileStream,
        stopMobileStream,
        toggleMobileStream,
        selectOutputDevice,
        setChannelMode,
        setBufferMs,
        setVolume,
        setMuted,
      }}
    >
      {children}
    </AudioRelayContext.Provider>
  );
};

export function useAudioRelay(): AudioRelayContextValue {
  const ctx = useContext(AudioRelayContext);
  if (!ctx) {
    throw new Error('useAudioRelay must be used within AudioRelayProvider');
  }
  return ctx;
}
