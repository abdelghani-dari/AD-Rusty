import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  Bluetooth,
  ChevronRight,
  Flashlight,
  HardDrive,
  Info,
  Laptop,
  Link2,
  Lock,
  LogOut,
  MonitorSmartphone,
  Moon,
  Plane,
  RefreshCw,
  Signal,
  Smartphone,
  Sun,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
  Zap,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { RoomPeer } from '../types/rusty';
import { APP_VERSION } from '../lib/appVersion';
import { useAppPreferences } from '../hooks/useAppPreferences';
import {
  MiniHomeIllustration,
  PcIllustration,
  PhoneIllustration,
  ThemedIcon,
  VerticalBatteryIllustration,
  type MinimalPageGlyphKind,
} from './FluentIllustrations';
import { VerticalControlPill } from './VerticalControlPill';
import { HorizontalPillSlider } from './HorizontalPillSlider';

interface DeviceControlDeckProps {
  mode: 'desktop' | 'mobile';
  session: RustySessionApi;
  peer: RoomPeer;
  onOpenMirror?: () => void;
  onDisconnect?: () => void;
}

type PhoneVolumeChannel = 'media' | 'ring' | 'notification' | 'alarm';

const PHONE_VOLUME_ROWS: Array<{
  channel: PhoneVolumeChannel;
  label: string;
  glyph: MinimalPageGlyphKind;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { channel: 'media', label: 'Media', glyph: 'speaker', icon: Volume2 },
  { channel: 'ring', label: 'Ring', glyph: 'ring', icon: Bell },
  { channel: 'notification', label: 'Notifications', glyph: 'bell', icon: BellRing },
  { channel: 'alarm', label: 'Alarm', glyph: 'activity', icon: AlarmClock },
];

const BatteryGlyph: React.FC<{ percent: number | null; charging: boolean }> = ({
  percent,
  charging,
}) => {
  const safe = percent === null ? null : Math.max(0, Math.min(100, Math.round(percent)));
  const fillColor =
    safe === null
      ? 'bg-[var(--text-muted)]/40'
      : safe <= 15
        ? 'bg-red-400'
        : safe <= 30
          ? 'bg-amber-400'
          : 'bg-emerald-400';

  return (
    <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
      <div className="relative flex items-center">
        <div className="w-[34px] h-[16px] rounded-[5px] p-[2px] bg-white/[0.08] flex items-center">
          <div
            className={`h-full rounded-[3px] transition-all duration-300 ${fillColor}`}
            style={{ width: `${safe === null ? 0 : Math.max(10, safe)}%` }}
          />
        </div>
        <div className="w-[2.5px] h-[6px] rounded-r-sm bg-white/[0.16] ml-[1.5px]" />
      </div>
      <span className="text-[var(--text-primary)] font-semibold">
        {safe === null ? '—' : `${safe}%`}
      </span>
      {charging && (
        <span className="inline-flex items-center gap-0.5 text-[11px] text-emerald-400">
          <BatteryCharging className="w-3.5 h-3.5" />
          Charging
        </span>
      )}
    </div>
  );
};

export const DeviceControlDeck: React.FC<DeviceControlDeckProps> = ({
  mode,
  session,
  peer,
  onOpenMirror,
  onDisconnect,
}) => {
  const { illustrationMode } = useAppPreferences();
  const telemetry = session.peerTelemetry;
  const pingMs = session.pingMs ?? telemetry?.pingMs ?? null;
  const targetRole: 'mobile' | 'pc' = mode === 'desktop' ? 'mobile' : 'pc';

  // Local optimistic drag/hold states so sliders and toggles stay silky-smooth with zero blink/snap-back
  const [draggingChannel, setDraggingChannel] = useState<string | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, number>>({});
  const [optimisticToggles, setOptimisticToggles] = useState<
    Record<string, { value: boolean | string; until: number }>
  >({});
  const [setupPrompt, setSetupPrompt] = useState<{
    permission: 'dnd' | 'accessibility';
    reason: string;
  } | null>(null);
  const lastEmitRef = useRef<Record<string, number>>({});
  const holdUntilRef = useRef<Record<string, number>>({});
  const trailingTimersRef = useRef<Record<string, number>>({});
  const pendingValsRef = useRef<Record<string, number>>({});
  const lastHandledResultTsRef = useRef<number>(0);

  // Request fresh peer telemetry snapshot on mount
  useEffect(() => {
    session.refreshDeviceTelemetry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.id]);

  // Cleanup any pending trailing emit timers on unmount
  useEffect(() => {
    const timers = trailingTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const setOptimisticToggle = (key: string, value: boolean | string, ttlMs = 3000) => {
    setOptimisticToggles((prev) => ({
      ...prev,
      [key]: { value, until: Date.now() + ttlMs },
    }));
  };

  const resolveToggleBool = (key: string, serverVal: boolean): boolean => {
    const lock = optimisticToggles[key];
    if (lock && Date.now() < lock.until && typeof lock.value === 'boolean') {
      return lock.value;
    }
    return serverVal;
  };

  const resolveToggleString = (key: string, serverVal: string): string => {
    const lock = optimisticToggles[key];
    if (lock && Date.now() < lock.until && typeof lock.value === 'string') {
      return lock.value;
    }
    return serverVal;
  };

  // Clear expired optimistic toggle locks and slider drafts when incoming telemetry matches or TTL expires
  useEffect(() => {
    const hasDrafts = Object.keys(draftValues).length > 0;
    const hasToggles = Object.keys(optimisticToggles).length > 0;
    if (!hasDrafts && !hasToggles) return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      setDraftValues((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const ch of Object.keys(next)) {
          if (draggingChannel === ch) continue;
          const holdUntil = holdUntilRef.current[ch] || 0;
          if (now >= holdUntil) {
            delete next[ch];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setOptimisticToggles((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (now >= next[k].until) {
            delete next[k];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 350);

    return () => window.clearInterval(timer);
  }, [draggingChannel, draftValues, optimisticToggles]);

  const deviceName = telemetry?.deviceName?.trim() || peer.name || (mode === 'desktop' ? 'Phone' : 'PC');
  const batteryPercent = telemetry?.batteryPercent ?? null;
  const charging = Boolean(telemetry?.charging);
  const storageUsed = telemetry?.storageUsedGb ?? null;
  const storageTotal = telemetry?.storageTotalGb ?? null;
  const storagePct =
    storageUsed !== null && storageTotal !== null && storageTotal > 0
      ? Math.max(2, Math.min(100, Math.round((storageUsed / storageTotal) * 100)))
      : null;
  const networkLabel = telemetry?.networkLabel || telemetry?.networkType || 'Wi-Fi';
  const signalQuality = telemetry?.signalQuality || 'Good';
  const linkLabel = telemetry?.networkType || 'Wi-Fi';
  const peerVersion = telemetry?.appVersion || APP_VERSION;

  const torchOn = resolveToggleBool('torchOn', Boolean(telemetry?.torchOn));
  const dndOn = resolveToggleBool('dndOn', Boolean(telemetry?.dndOn));
  const ringerMode = resolveToggleString('ringerMode', telemetry?.ringerMode || 'normal');
  const ringing = resolveToggleBool('ringing', Boolean(telemetry?.ringing));

  const dispatchVolume = (channel: PhoneVolumeChannel | 'master', clamped: number) => {
    lastEmitRef.current[channel] = Date.now();
    holdUntilRef.current[channel] = Date.now() + 2200;
    if (mode === 'mobile' && channel === 'master') {
      session.updateMasterAudio({ volume: clamped, muted: clamped <= 0 });
      return;
    }
    session.sendDeviceControl('set_volume', {
      targetRole,
      channel,
      value: clamped,
    });
  };

  const emitVolume = (channel: PhoneVolumeChannel | 'master', value: number, force = false) => {
    const clamped = Math.max(0, Math.min(100, Math.round(value)));
    setDraftValues((prev) => ({ ...prev, [channel]: clamped }));
    pendingValsRef.current[channel] = clamped;
    holdUntilRef.current[channel] = Date.now() + 2200;

    if (force) {
      if (trailingTimersRef.current[channel]) {
        window.clearTimeout(trailingTimersRef.current[channel]);
        delete trailingTimersRef.current[channel];
      }
      dispatchVolume(channel, clamped);
      return;
    }

    const now = Date.now();
    const elapsed = now - (lastEmitRef.current[channel] || 0);
    if (elapsed >= 65) {
      if (trailingTimersRef.current[channel]) {
        window.clearTimeout(trailingTimersRef.current[channel]);
        delete trailingTimersRef.current[channel];
      }
      dispatchVolume(channel, clamped);
    } else if (!trailingTimersRef.current[channel]) {
      trailingTimersRef.current[channel] = window.setTimeout(() => {
        delete trailingTimersRef.current[channel];
        const latest = pendingValsRef.current[channel];
        if (typeof latest === 'number') {
          dispatchVolume(channel, latest);
        }
      }, 65 - elapsed);
    }
  };

  const dispatchBrightness = (clamped: number) => {
    lastEmitRef.current.brightness = Date.now();
    holdUntilRef.current.brightness = Date.now() + 2400;
    if (mode === 'mobile') {
      session.setPcBrightness(clamped);
      return;
    }
    session.sendDeviceControl('set_brightness', {
      targetRole,
      value: clamped,
    });
  };

  const emitBrightness = (value: number, force = false) => {
    const clamped = Math.max(5, Math.min(100, Math.round(value)));
    setDraftValues((prev) => ({ ...prev, brightness: clamped }));
    pendingValsRef.current.brightness = clamped;
    holdUntilRef.current.brightness = Date.now() + 2400;

    if (force) {
      if (trailingTimersRef.current.brightness) {
        window.clearTimeout(trailingTimersRef.current.brightness);
        delete trailingTimersRef.current.brightness;
      }
      dispatchBrightness(clamped);
      return;
    }

    const now = Date.now();
    const elapsed = now - (lastEmitRef.current.brightness || 0);
    if (elapsed >= 75) {
      if (trailingTimersRef.current.brightness) {
        window.clearTimeout(trailingTimersRef.current.brightness);
        delete trailingTimersRef.current.brightness;
      }
      dispatchBrightness(clamped);
    } else if (!trailingTimersRef.current.brightness) {
      trailingTimersRef.current.brightness = window.setTimeout(() => {
        delete trailingTimersRef.current.brightness;
        const latest = pendingValsRef.current.brightness;
        if (typeof latest === 'number') {
          dispatchBrightness(latest);
        }
      }, 75 - elapsed);
    }
  };

  const getServerVolumeValue = (channel: PhoneVolumeChannel | 'master'): number => {
    if (channel === 'master') {
      if (mode === 'mobile' && typeof session.state?.audio?.masterVolume === 'number') {
        return session.state.audio.masterVolume;
      }
      const fromTelemetry = telemetry?.volumes?.master ?? telemetry?.volumes?.media;
      if (typeof fromTelemetry === 'number') return fromTelemetry;
      return session.state?.audio?.masterVolume ?? 50;
    }
    const v = telemetry?.volumes?.[channel];
    return typeof v === 'number' ? v : 50;
  };

  const getVolumeValue = (channel: PhoneVolumeChannel | 'master'): number => {
    const draft = draftValues[channel];
    if (typeof draft === 'number') {
      if (draggingChannel === channel) return draft;
      const holdUntil = holdUntilRef.current[channel] || 0;
      const serverVal = getServerVolumeValue(channel);
      if (Date.now() < holdUntil && Math.abs(serverVal - draft) > 1) {
        return draft;
      }
    }
    return getServerVolumeValue(channel);
  };

  const serverPcMuted =
    mode === 'mobile' && typeof session.state?.audio?.masterMuted === 'boolean'
      ? session.state.audio.masterMuted
      : Boolean(telemetry?.volumes?.muted ?? session.state?.audio?.masterMuted);
  const pcMuted = resolveToggleBool('pcMuted', serverPcMuted);
  const pcMasterVol = getVolumeValue('master');
  const serverPcBrightness =
    mode === 'mobile' && typeof session.state?.audio?.brightness === 'number'
      ? session.state.audio.brightness
      : typeof telemetry?.brightness === 'number'
        ? telemetry.brightness
        : typeof session.state?.audio?.brightness === 'number'
          ? session.state.audio.brightness
          : null;
  const pcBrightness = (() => {
    const draft = draftValues.brightness;
    if (typeof draft === 'number') {
      if (draggingChannel === 'brightness') return draft;
      const holdUntil = holdUntilRef.current.brightness || 0;
      if (
        Date.now() < holdUntil &&
        (serverPcBrightness === null || Math.abs(serverPcBrightness - draft) > 1)
      ) {
        return draft;
      }
    }
    return serverPcBrightness;
  })();

  const [mobileSpecsOpen, setMobileSpecsOpen] = useState(false);
  const serverPcBtOn =
    typeof telemetry?.bluetoothEnabled === 'boolean'
      ? telemetry.bluetoothEnabled
      : Boolean(session.state?.audio?.pcBluetoothEnabled ?? false);
  const serverPhoneBtOn =
    typeof telemetry?.bluetoothEnabled === 'boolean'
      ? telemetry.bluetoothEnabled
      : Boolean(session.state?.audio?.phoneBluetoothEnabled ?? false);
  const serverWifiConnected =
    typeof telemetry?.wifiEnabled === 'boolean'
      ? telemetry.wifiEnabled
      : networkLabel.toLowerCase() !== 'offline';
  const pcBtOn = resolveToggleBool('pcBtOn', serverPcBtOn);
  const phoneBtOn = resolveToggleBool('phoneBtOn', serverPhoneBtOn);
  const wifiConnected = resolveToggleBool('wifiConnected', serverWifiConnected);
  const airplaneOn = resolveToggleBool('airplaneOn', Boolean(telemetry?.airplaneMode));
  const powerSaverOn = resolveToggleBool('powerSaverOn', Boolean(telemetry?.powerSaverOn));

  // Immediately revert optimistic toggles & surface 1-tap guided setup prompt when Android reports failure
  useEffect(() => {
    const res = telemetry?.lastControlResult;
    if (!res || typeof res.timestamp !== 'number') return;
    if (res.timestamp <= lastHandledResultTsRef.current) return;
    lastHandledResultTsRef.current = res.timestamp;
    if (res.ok || res.pending) {
      if (res.ok && res.action === 'set_dnd') setSetupPrompt(null);
      return;
    }
    const actionKeyMap: Record<string, string | null> = {
      set_dnd: 'dndOn',
      set_ringer: 'ringerMode',
      toggle_wifi: 'wifiConnected',
      toggle_bluetooth: 'phoneBtOn',
      toggle_airplane: 'airplaneOn',
      toggle_power_saver: 'powerSaverOn',
      toggle_torch: 'torchOn',
      set_torch: 'torchOn',
    };
    const key = actionKeyMap[res.action] ?? null;
    if (key) {
      setOptimisticToggles((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (res.permissionNeeded === 'dnd' || res.permissionNeeded === 'accessibility') {
      setSetupPrompt({
        permission: res.permissionNeeded,
        reason:
          res.reason ||
          (res.permissionNeeded === 'dnd'
            ? 'Enable Do Not Disturb Access on your phone for Silent & DND.'
            : 'Enable AD Rusty Accessibility on your phone for silent Quick Settings toggles.'),
      });
    }
  }, [telemetry?.lastControlResult]);

  // Clear setup prompt once Accessibility is actually enabled on phone
  useEffect(() => {
    if (setupPrompt?.permission === 'accessibility' && telemetry?.accessibilityEnabled) {
      setSetupPrompt(null);
    }
  }, [setupPrompt, telemetry?.accessibilityEnabled]);

  // Drop draft values as soon as incoming telemetry catches up or a genuinely newer snapshot arrives
  useEffect(() => {
    const telTs = telemetry?.updatedAt || 0;
    setDraftValues((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const ch of Object.keys(next)) {
        if (draggingChannel === ch) continue;
        const sentAt = lastEmitRef.current[ch] || 0;
        const freshHardwareReply = sentAt > 0 && telTs > sentAt + 450;
        if (ch === 'brightness') {
          if (
            (serverPcBrightness !== null && Math.abs(serverPcBrightness - next[ch]) <= 1) ||
            freshHardwareReply
          ) {
            delete next[ch];
            changed = true;
          }
        } else {
          const sv = getServerVolumeValue(ch as PhoneVolumeChannel | 'master');
          if (Math.abs(sv - next[ch]) <= 1 || freshHardwareReply) {
            delete next[ch];
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draggingChannel,
    serverPcBrightness,
    session.state?.audio?.masterVolume,
    telemetry?.updatedAt,
    telemetry?.volumes?.master,
    telemetry?.volumes?.media,
    telemetry?.volumes?.ring,
    telemetry?.volumes?.notification,
    telemetry?.volumes?.alarm,
  ]);

  // Minimalist Full-Width Mobile Home Card controlling connected PC
  if (mode === 'mobile') {
    return (
      <section
        data-snow-frost="card"
        className="relative overflow-hidden rounded-[20px] surface-card p-4 mb-3 space-y-3.5"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,color-mix(in_srgb,var(--accent-core)_10%,transparent)_0%,transparent_64%)]"
        />

        <div className="relative z-10 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            {illustrationMode ? (
              <div className="w-11 h-11 flex items-center justify-center shrink-0">
                <PcIllustration connected size={42} />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
                <Laptop className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
                {deviceName}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 flex items-center gap-1">
                <span>Connected</span>
                {pingMs !== null && (
                  <span className="font-mono tabular-nums text-[var(--accent-core)]/55">
                    · {pingMs} ms
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {batteryPercent !== null && (
              <VerticalBatteryIllustration
                percent={batteryPercent}
                charging={charging}
                height={34}
              />
            )}
            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !ringing;
                setOptimisticToggle('ringing', next);
                session.sendDeviceControl(next ? 'ring_device' : 'stop_ring', {
                  targetRole: 'pc',
                });
              }}
              aria-label={ringing ? 'Stop ringing PC' : 'Ring PC'}
              className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                ringing
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'btn-primary-rust text-white'
              }`}
            >
              <ThemedIcon
                kind="ring"
                size={18}
                tone="light"
                fallback={
                  illustrationMode ? (
                    <MiniHomeIllustration kind="ring" size={17} />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )
                }
              />
              <span>{ringing ? 'Stop' : 'Ring'}</span>
            </button>
          </div>
        </div>

        {/* Full-Width Zero-Lag Horizontal Sliders (no labels above — low-opacity % inside bar) */}
        <div className="relative z-10 space-y-2.5 pt-0.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !pcMuted;
                setOptimisticToggle('pcMuted', next);
                session.updateMasterAudio({ volume: pcMasterVol, muted: next });
              }}
              aria-label={pcMuted ? 'Unmute PC' : 'Mute PC'}
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                pcMuted
                  ? 'bg-[#8A3442]/20 text-[#E8A5AE]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_74%,var(--accent-core)_8%)] backdrop-blur-md text-[var(--accent-core)]'
              }`}
            >
              {illustrationMode ? (
                <MiniHomeIllustration kind={pcMuted ? 'muted' : 'volume'} size={19} />
              ) : pcMuted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <div className="flex-1 min-w-0">
              <HorizontalPillSlider
                label="PC Volume"
                value={pcMasterVol}
                muted={pcMuted}
                showInsideValue
                heightClass="h-[40px]"
                onChange={(next) => {
                  setDraggingChannel('master');
                  emitVolume('master', next);
                }}
                onCommit={(next) => {
                  emitVolume('master', next, true);
                  setDraggingChannel(null);
                }}
              />
            </div>
          </div>

          {pcBrightness !== null && (
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-[color-mix(in_srgb,var(--bg-canvas)_74%,var(--accent-core)_8%)] backdrop-blur-md text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                {illustrationMode ? (
                  <MiniHomeIllustration kind="brightness" size={19} />
                ) : (
                  <Sun className="w-4 h-4" />
                )}
              </span>
              <div className="flex-1 min-w-0">
                <HorizontalPillSlider
                  label="PC Brightness"
                  min={5}
                  max={100}
                  value={pcBrightness}
                  showInsideValue
                  heightClass="h-[40px]"
                  onChange={(next) => {
                    setDraggingChannel('brightness');
                    emitBrightness(next);
                  }}
                  onCommit={(next) => {
                    emitBrightness(next, true);
                    setDraggingChannel(null);
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Squared Minimalist PC Quick-Control Tiles below Brightness */}
        <div className="relative z-10 grid grid-cols-4 gap-2 pt-0.5">
          <button
            type="button"
            data-snow-frost="btn"
            onClick={() => {
              const next = !wifiConnected;
              setOptimisticToggle('wifiConnected', next, 4000);
              session.sendDeviceControl('toggle_wifi', { targetRole: 'pc', enabled: next });
            }}
            className={`rounded-[14px] px-2 py-2.5 backdrop-blur-md flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              wifiConnected
                ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] text-[var(--text-muted)]'
            }`}
          >
            <ThemedIcon
              kind="wifi"
              size={22}
              tone={wifiConnected ? 'theme' : 'muted'}
              fallback={<Wifi className="w-[18px] h-[18px]" />}
            />
            <span className="text-[10.5px] font-medium truncate max-w-full">Wi-Fi</span>
          </button>

          <button
            type="button"
            data-snow-frost="btn"
            onClick={() => {
              const next = !pcBtOn;
              setOptimisticToggle('pcBtOn', next, 4000);
              session.sendDeviceControl('toggle_bluetooth', { targetRole: 'pc', enabled: next });
              session.toggleBluetooth('pc', next);
            }}
            className={`rounded-[14px] px-2 py-2.5 backdrop-blur-md flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              pcBtOn
                ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] text-[var(--text-muted)]'
            }`}
          >
            <ThemedIcon
              kind="bluetooth"
              size={22}
              tone={pcBtOn ? 'theme' : 'muted'}
              fallback={<Bluetooth className="w-[18px] h-[18px]" />}
            />
            <span className="text-[10.5px] font-medium truncate max-w-full">
              {pcBtOn ? 'BT On' : 'BT Off'}
            </span>
          </button>

          <button
            type="button"
            data-snow-frost="btn"
            onClick={() => session.sendDeviceControl('lock_device', { targetRole: 'pc' })}
            className="rounded-[14px] px-2 py-2.5 bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] backdrop-blur-md text-[var(--text-primary)] flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <ThemedIcon kind="lock" size={22} tone="muted" fallback={<Lock className="w-[18px] h-[18px]" />} />
            <span className="text-[10.5px] font-medium truncate max-w-full">Lock PC</span>
          </button>

          <button
            type="button"
            data-snow-frost="btn"
            onClick={() => setMobileSpecsOpen((v) => !v)}
            className={`relative rounded-[14px] px-2 py-2.5 backdrop-blur-md flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              mobileSpecsOpen
                ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] text-[var(--text-secondary)]'
            }`}
          >
            <ThemedIcon
              kind="info"
              size={22}
              tone={mobileSpecsOpen ? 'theme' : 'muted'}
              fallback={<Info className="w-[18px] h-[18px]" />}
            />
            <span className="text-[10.5px] font-medium truncate max-w-full">Info</span>
            <ChevronRight
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-[var(--text-muted)]/75 transition-transform duration-200 ${
                mobileSpecsOpen ? 'rotate-90' : ''
              }`}
            />
          </button>
        </div>

        {mobileSpecsOpen && (
          <div className="relative z-10 grid grid-cols-2 gap-x-4 gap-y-1.5 px-3 py-2.5 rounded-xl bg-[color-mix(in_srgb,var(--bg-canvas)_78%,var(--accent-core)_5%)] backdrop-blur-md text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Link</span>
              <span className="font-medium text-[var(--text-primary)] truncate">{linkLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Storage</span>
              <span className="font-medium text-[var(--text-primary)] tabular-nums">
                {storageUsed !== null && storageTotal !== null ? `${storageUsed}/${storageTotal} GB` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Signal</span>
              <span className="font-medium text-[var(--text-primary)]">{signalQuality}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Version</span>
              <span className="font-medium text-[var(--text-primary)] tabular-nums">{peerVersion}</span>
            </div>
          </div>
        )}
      </section>
    );
  }

  // Desktop Hero Device Status Card + Remote Controls & Vertical Volume Sliders
  return (
    <div className="space-y-4">
      {/* Clean Minimalist Hero Connected Phone Card (pure surface + subtle radial accent glow) */}
      <section
        data-snow-frost="card"
        className="relative overflow-hidden rounded-[20px] surface-card p-5 sm:p-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,color-mix(in_srgb,var(--accent-core)_10%,transparent)_0%,transparent_64%)]"
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left: Phone Illustration + Identity + Battery + Actions (Primary on RIGHT) */}
          <div className="flex items-center gap-5 min-w-0">
            <div className="hidden sm:flex shrink-0 items-center justify-center">
              <PhoneIllustration connected size={94} />
            </div>

            <div className="min-w-0 space-y-2.5">
              <div>
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-5 h-5 text-[var(--accent-core)] sm:hidden shrink-0" />
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] truncate">
                    {deviceName}
                  </h2>
                </div>
                <p className="text-xs sm:text-[13px] text-[var(--text-muted)] tabular-nums mt-0.5">
                  {linkLabel}
                  {pingMs !== null ? ` · ${pingMs} ms` : ''}
                </p>
              </div>

              <BatteryGlyph percent={batteryPercent} charging={charging} />

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => session.refreshDeviceTelemetry()}
                  title="Refresh device info"
                  aria-label="Refresh device info"
                  className="w-9 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ThemedIcon kind="refresh" size={16} sub fallback={<RefreshCw className="w-3.5 h-3.5" />} />
                </button>

                {onDisconnect && (
                  <button
                    type="button"
                    onClick={onDisconnect}
                    className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.085] text-[var(--text-secondary)] hover:text-[#E8A5AE] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ThemedIcon kind="disconnect" size={16} sub fallback={<LogOut className="w-3.5 h-3.5" />} />
                    Disconnect
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const next = !ringing;
                    setOptimisticToggle('ringing', next);
                    session.sendDeviceControl(next ? 'ring_device' : 'stop_ring', {
                      targetRole: 'mobile',
                    });
                  }}
                  className={`h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    ringing
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-primary)]'
                  }`}
                >
                  <ThemedIcon kind="bell" size={15} sub fallback={<Bell className="w-3.5 h-3.5" />} />
                  {ringing ? 'Stop ring' : 'Ring'}
                </button>

                {onOpenMirror && (
                  <button
                    type="button"
                    data-snow-frost="btn"
                    onClick={onOpenMirror}
                    className="btn-primary-rust h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
                  >
                    <ThemedIcon kind="mirror" size={17} tone="light" fallback={<MonitorSmartphone className="w-3.5 h-3.5" />} />
                    Show screen
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Clean Unboxed Key-Value Telemetry Specs (unified low-opacity theme accent icons) */}
          <div className="lg:min-w-[260px] lg:pl-6 lg:border-l border-white/[0.05] grid grid-cols-2 lg:grid-cols-1 gap-x-6 gap-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <ThemedIcon kind="storageCard" size={16} sub fallback={<HardDrive className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-60" />} />
                Storage
              </span>
              <div className="text-right min-w-[104px]">
                <span className="font-medium text-[var(--text-primary)] tabular-nums">
                  {storageUsed !== null && storageTotal !== null
                    ? `${storageUsed} of ${storageTotal} GB`
                    : '—'}
                </span>
                {storagePct !== null && (
                  <div className="h-[3px] w-full rounded-full bg-white/[0.08] overflow-hidden mt-1">
                    <div
                      className="h-full rounded-full bg-[var(--accent-core)] transition-all duration-300"
                      style={{ width: `${storagePct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <ThemedIcon kind="wifi" size={16} sub fallback={<Wifi className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-60" />} />
                Network
              </span>
              <span className="font-medium text-[var(--text-primary)] truncate max-w-[150px]">
                {networkLabel}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <ThemedIcon kind="relay" size={16} sub fallback={<Signal className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-60" />} />
                Signal
              </span>
              <span className="font-medium text-[var(--text-primary)]">{signalQuality}</span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <ThemedIcon kind="link" size={16} sub fallback={<Link2 className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-60" />} />
                Link
              </span>
              <span className="font-medium text-[var(--text-primary)]">{linkLabel}</span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <ThemedIcon kind="smartphone" size={16} sub fallback={<Smartphone className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-60" />} />
                AD Rusty
              </span>
              <span className="font-medium text-[var(--text-primary)] tabular-nums">
                {peerVersion}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Phone Controls + Real-Time Bidirectional Vertical Volume Sliders */}
      {/* Phone Volumes (LEFT, left-aligned fixed-gap pills) + Quick Actions (RIGHT, minimalist tiles) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT: Real-Time Bidirectional Vertical Volume Sliders (left-aligned with clean fixed gap) */}
        <div
          data-snow-frost="card"
          className="lg:col-span-5 relative overflow-hidden rounded-[20px] surface-card p-5 flex flex-col justify-between gap-4"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--accent-core)_8%,transparent)_0%,transparent_64%)]"
          />

          <div className="relative z-10 flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Phone Volumes
            </h3>
            <span className="text-[11px] text-[var(--text-muted)] truncate">
              Hardware keys
            </span>
          </div>

          <div className="relative z-10 flex items-end justify-start gap-3 sm:gap-3.5 flex-wrap pt-1">
            {PHONE_VOLUME_ROWS.map(({ channel, label, glyph, icon: Icon }) => {
              const isRingLocked = channel === 'ring' && ringerMode === 'silent';
              const val = isRingLocked ? 0 : getVolumeValue(channel);
              return (
                <div
                  key={channel}
                  className={`flex flex-col items-center gap-2 shrink-0 transition-opacity ${
                    isRingLocked ? 'opacity-55' : ''
                  }`}
                >
                  <VerticalControlPill
                    value={val}
                    label={`${label} volume`}
                    heightClass="h-[144px]"
                    disabled={isRingLocked}
                    muted={isRingLocked}
                    icon={<Icon className="w-4 h-4" />}
                    renderIcon={(filled) => (
                      <ThemedIcon
                        kind={isRingLocked ? 'silent' : glyph}
                        size={19}
                        tone={filled && !isRingLocked ? 'light' : 'theme'}
                        fallback={<Icon className="w-4 h-4" />}
                      />
                    )}
                    onChange={(next) => {
                      if (isRingLocked) return;
                      setDraggingChannel(channel);
                      emitVolume(channel, next);
                    }}
                    onCommit={(next) => {
                      if (isRingLocked) return;
                      emitVolume(channel, next, true);
                      setDraggingChannel(null);
                    }}
                  />
                  <span className="text-[11px] font-medium text-[var(--text-muted)] truncate max-w-[74px]">
                    {isRingLocked ? 'Silent' : label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Minimalist Quick Actions (Torch, DND, Wi-Fi, Bluetooth, Airplane, Power Saver + Ringer Mode) */}
        <div
          data-snow-frost="card"
          className="lg:col-span-7 relative overflow-hidden rounded-[20px] surface-card p-5 flex flex-col justify-between gap-4"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,color-mix(in_srgb,var(--accent-core)_8%,transparent)_0%,transparent_64%)]"
          />

          <div className="relative z-10 flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Quick Actions
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">Live sync</span>
          </div>

          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !torchOn;
                setOptimisticToggle('torchOn', next);
                session.sendDeviceControl('toggle_torch', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                torchOn
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="torch"
                size={22}
                tone={torchOn ? 'theme' : 'muted'}
                fallback={<Flashlight className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Torch</p>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                  {torchOn ? 'On' : 'Off'}
                </p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !dndOn;
                setOptimisticToggle('dndOn', next);
                session.sendDeviceControl('set_dnd', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                dndOn
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="dnd"
                size={22}
                tone={dndOn ? 'theme' : 'muted'}
                fallback={<Moon className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Do not disturb</p>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                  {dndOn ? 'Active' : 'Off'}
                </p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !wifiConnected;
                setOptimisticToggle('wifiConnected', next, 4000);
                session.sendDeviceControl('toggle_wifi', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                wifiConnected
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="wifi"
                size={22}
                tone={wifiConnected ? 'theme' : 'muted'}
                fallback={<Wifi className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Wi-Fi</p>
                <p className="text-[10.5px] text-[var(--text-muted)] truncate leading-tight mt-0.5">
                  {wifiConnected ? networkLabel : 'Off'}
                </p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !phoneBtOn;
                setOptimisticToggle('phoneBtOn', next, 4000);
                session.sendDeviceControl('toggle_bluetooth', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                phoneBtOn
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="bluetooth"
                size={22}
                tone={phoneBtOn ? 'theme' : 'muted'}
                fallback={<Bluetooth className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Bluetooth</p>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                  {phoneBtOn ? 'On' : 'Off'}
                </p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !airplaneOn;
                setOptimisticToggle('airplaneOn', next, 4000);
                session.sendDeviceControl('toggle_airplane', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                airplaneOn
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="airplane"
                size={22}
                tone={airplaneOn ? 'theme' : 'muted'}
                fallback={<Plane className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Airplane</p>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                  {airplaneOn ? 'On' : 'Off'}
                </p>
              </div>
            </button>

            <button
              type="button"
              data-snow-frost="btn"
              onClick={() => {
                const next = !powerSaverOn;
                setOptimisticToggle('powerSaverOn', next, 4000);
                session.sendDeviceControl('toggle_power_saver', {
                  targetRole: 'mobile',
                  enabled: next,
                });
              }}
              className={`h-[52px] px-3 rounded-xl backdrop-blur-md flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                powerSaverOn
                  ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_62%,var(--accent-core)_24%)] text-[var(--text-primary)]'
                  : 'bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] hover:bg-[color-mix(in_srgb,var(--bg-canvas)_68%,var(--accent-core)_8%)] text-[var(--text-primary)]'
              }`}
            >
              <ThemedIcon
                kind="batterySaver"
                size={22}
                tone={powerSaverOn ? 'theme' : 'muted'}
                fallback={<Zap className="w-[18px] h-[18px] text-[var(--text-secondary)] shrink-0" />}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium truncate leading-tight">Power Saver</p>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                  {powerSaverOn ? 'On' : 'Off'}
                </p>
              </div>
            </button>
          </div>

          {/* 3-Segment Ringer Selector */}
          <div className="relative z-10">
            <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">Ringer mode</p>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[color-mix(in_srgb,var(--bg-canvas)_76%,var(--accent-core)_4%)] backdrop-blur-md">
              {(
                [
                  { id: 'normal', label: 'Ring', glyph: 'ring' as const, Icon: Bell },
                  { id: 'vibrate', label: 'Vibrate', glyph: 'vibrate' as const, Icon: Vibrate },
                  { id: 'silent', label: 'Silent', glyph: 'silent' as const, Icon: BellOff },
                ] as const
              ).map(({ id, label, glyph, Icon }) => {
                const active = ringerMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setOptimisticToggle('ringerMode', id);
                      session.sendDeviceControl('set_ringer', {
                        targetRole: 'mobile',
                        mode: id,
                      });
                    }}
                    className={`h-8 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[color-mix(in_srgb,var(--bg-canvas)_58%,var(--accent-core)_26%)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <ThemedIcon kind={glyph} size={18} tone={active ? 'theme' : 'muted'} fallback={<Icon className="w-3.5 h-3.5" />} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {setupPrompt && (
            <div className="relative z-10 flex items-center justify-between gap-2.5 rounded-xl bg-[color-mix(in_srgb,var(--bg-canvas)_74%,var(--accent-core)_10%)] px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-[var(--text-primary)] leading-snug">
                  {setupPrompt.reason}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    session.sendDeviceControl('open_permission_settings', {
                      targetRole: 'mobile',
                      permission: setupPrompt.permission,
                    });
                  }}
                  className="btn-primary-rust h-7 px-2.5 rounded-lg text-[11px] font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  Open on Phone
                </button>
                <button
                  type="button"
                  aria-label="Dismiss prompt"
                  onClick={() => setSetupPrompt(null)}
                  className="h-7 w-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/[0.08] flex items-center justify-center cursor-pointer"
                >
                  ×
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
