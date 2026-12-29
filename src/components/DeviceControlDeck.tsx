import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  Flashlight,
  HardDrive,
  Laptop,
  Link2,
  Lock,
  MonitorSmartphone,
  Moon,
  RefreshCw,
  Signal,
  Smartphone,
  Sun,
  Unlink2,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { RoomPeer } from '../types/rusty';
import { APP_VERSION } from '../lib/appVersion';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { FluentIcon, PhoneIllustration } from './FluentIllustrations';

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
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { channel: 'media', label: 'Media', icon: Volume2 },
  { channel: 'ring', label: 'Ring', icon: Bell },
  { channel: 'notification', label: 'Notifications', icon: BellRing },
  { channel: 'alarm', label: 'Alarm', icon: AlarmClock },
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

  // Local optimistic drag states so sliders stay silky-smooth while hardware key changes still sync live
  const [draggingChannel, setDraggingChannel] = useState<string | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, number>>({});
  const lastEmitRef = useRef<Record<string, number>>({});

  // Request fresh peer telemetry snapshot on mount
  useEffect(() => {
    session.refreshDeviceTelemetry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer.id]);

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

  const torchOn = Boolean(telemetry?.torchOn);
  const dndOn = Boolean(telemetry?.dndOn);
  const ringerMode = telemetry?.ringerMode || 'normal';
  const ringing = Boolean(telemetry?.ringing);

  const emitVolume = (channel: PhoneVolumeChannel | 'master', value: number, force = false) => {
    const clamped = Math.max(0, Math.min(100, Math.round(value)));
    setDraftValues((prev) => ({ ...prev, [channel]: clamped }));
    const now = Date.now();
    if (!force && now - (lastEmitRef.current[channel] || 0) < 75) return;
    lastEmitRef.current[channel] = now;
    session.sendDeviceControl('set_volume', {
      targetRole,
      channel,
      value: clamped,
    });
  };

  const emitBrightness = (value: number, force = false) => {
    const clamped = Math.max(5, Math.min(100, Math.round(value)));
    setDraftValues((prev) => ({ ...prev, brightness: clamped }));
    const now = Date.now();
    if (!force && now - (lastEmitRef.current.brightness || 0) < 90) return;
    lastEmitRef.current.brightness = now;
    session.sendDeviceControl('set_brightness', {
      targetRole,
      value: clamped,
    });
  };

  const getVolumeValue = (channel: PhoneVolumeChannel | 'master'): number => {
    if (draggingChannel === channel && typeof draftValues[channel] === 'number') {
      return draftValues[channel];
    }
    if (channel === 'master') {
      const fromTelemetry = telemetry?.volumes?.master ?? telemetry?.volumes?.media;
      if (typeof fromTelemetry === 'number') return fromTelemetry;
      return session.state?.audio?.masterVolume ?? 50;
    }
    const v = telemetry?.volumes?.[channel];
    return typeof v === 'number' ? v : 50;
  };

  const pcMuted = Boolean(telemetry?.volumes?.muted ?? session.state?.audio?.masterMuted);
  const pcMasterVol = getVolumeValue('master');
  const pcBrightness =
    draggingChannel === 'brightness' && typeof draftValues.brightness === 'number'
      ? draftValues.brightness
      : typeof telemetry?.brightness === 'number'
        ? telemetry.brightness
        : typeof session.state?.audio?.brightness === 'number'
          ? session.state.audio.brightness
          : null;

  // Compact Mobile Home Card controlling connected PC
  if (mode === 'mobile') {
    return (
      <section className="rounded-[18px] surface-card p-3.5 mb-3 space-y-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
              {illustrationMode ? (
                <FluentIcon id="mirror" size={22} />
              ) : (
                <Laptop className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {deviceName}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                Connected{pingMs !== null ? ` · ${pingMs} ms` : ''}
                {batteryPercent !== null ? ` · ${batteryPercent}%` : ''}
                {storageUsed !== null && storageTotal !== null
                  ? ` · ${storageUsed}/${storageTotal} GB`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => session.sendDeviceControl('lock_device', { targetRole: 'pc' })}
              aria-label="Lock PC"
              className="w-8 h-8 rounded-lg bg-white/[0.05] text-[var(--text-secondary)] flex items-center justify-center"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                session.sendDeviceControl(ringing ? 'stop_ring' : 'ring_device', {
                  targetRole: 'pc',
                })
              }
              aria-label={ringing ? 'Stop ringing PC' : 'Ring PC'}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                ringing
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'btn-primary-rust text-white'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{ringing ? 'Stop' : 'Ring'}</span>
            </button>
          </div>
        </div>

        {/* Bidirectional Live PC Volume Slider (compact horizontal on mobile) */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => session.updateMasterAudio({ volume: pcMasterVol, muted: !pcMuted })}
            aria-label={pcMuted ? 'Unmute PC' : 'Mute PC'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
              pcMuted
                ? 'bg-red-500/15 text-red-400'
                : 'bg-white/[0.05] text-[var(--accent-core)]'
            }`}
          >
            {pcMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <div className="flex-1 min-w-0 max-w-[220px]">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-[var(--text-muted)] font-medium">PC Volume</span>
              <span className="text-[var(--text-primary)] font-semibold tabular-nums">
                {pcMuted ? 'Muted' : `${pcMasterVol}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={pcMasterVol}
              onPointerDown={() => setDraggingChannel('master')}
              onPointerUp={() => {
                emitVolume('master', draftValues.master ?? pcMasterVol, true);
                setDraggingChannel(null);
              }}
              onBlur={() => setDraggingChannel(null)}
              onChange={(e) => emitVolume('master', Number(e.target.value))}
              className="w-full h-1.5 accent-[var(--accent-core)] cursor-pointer"
            />
          </div>
        </div>

        {pcBrightness !== null && (
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-white/[0.05] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
              <Sun className="w-4 h-4" />
            </span>
            <div className="flex-1 min-w-0 max-w-[220px]">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[var(--text-muted)] font-medium">PC Brightness</span>
                <span className="text-[var(--text-primary)] font-semibold tabular-nums">
                  {pcBrightness}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={pcBrightness}
                onPointerDown={() => setDraggingChannel('brightness')}
                onPointerUp={() => {
                  emitBrightness(draftValues.brightness ?? pcBrightness, true);
                  setDraggingChannel(null);
                }}
                onBlur={() => setDraggingChannel(null)}
                onChange={(e) => emitBrightness(Number(e.target.value))}
                className="w-full h-1.5 accent-[var(--accent-core)] cursor-pointer"
              />
            </div>
          </div>
        )}
      </section>
    );
  }

  // Desktop Hero Device Status Card + Remote Controls & Vertical Volume Sliders
  return (
    <div className="space-y-4">
      {/* Minimalist Borderless Hero Connected Phone Card */}
      <section className="rounded-[20px] bg-white/[0.025] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left: Phone Illustration + Identity + Battery + Actions (Primary on RIGHT) */}
          <div className="flex items-center gap-5 min-w-0">
            <div className="hidden sm:flex shrink-0 items-center justify-center">
              <PhoneIllustration connected size={84} />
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
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>

                {onDisconnect && (
                  <button
                    type="button"
                    onClick={onDisconnect}
                    className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-red-500/15 hover:text-red-400 text-[var(--text-secondary)] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Unlink2 className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    session.sendDeviceControl(ringing ? 'stop_ring' : 'ring_device', {
                      targetRole: 'mobile',
                    })
                  }
                  className={`h-9 px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    ringing
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-white/[0.05] hover:bg-white/[0.09] text-[var(--text-primary)]'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  {ringing ? 'Stop ring' : 'Ring'}
                </button>

                {onOpenMirror && (
                  <button
                    type="button"
                    onClick={onOpenMirror}
                    className="btn-primary-rust h-9 px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
                  >
                    <MonitorSmartphone className="w-3.5 h-3.5" />
                    Show screen
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Clean Unboxed Key-Value Telemetry Specs */}
          <div className="lg:min-w-[260px] lg:pl-6 lg:border-l border-white/[0.05] grid grid-cols-2 lg:grid-cols-1 gap-x-6 gap-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <HardDrive className="w-3.5 h-3.5 text-amber-400/80" />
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
                <Wifi className="w-3.5 h-3.5 text-sky-400/80" />
                Network
              </span>
              <span className="font-medium text-[var(--text-primary)] truncate max-w-[150px]">
                {networkLabel}
              </span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <Signal className="w-3.5 h-3.5 text-emerald-400/80" />
                Signal
              </span>
              <span className="font-medium text-[var(--text-primary)]">{signalQuality}</span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <Link2 className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                Link
              </span>
              <span className="font-medium text-[var(--text-primary)]">{linkLabel}</span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <Smartphone className="w-3.5 h-3.5 text-[var(--accent-core)] opacity-80" />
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
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Quick Toggles: Torch, DND, Ringer Mode */}
        <div className="lg:col-span-5 rounded-[20px] bg-white/[0.025] p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Quick Actions
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">Live sync</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() =>
                session.sendDeviceControl('toggle_torch', {
                  targetRole: 'mobile',
                  enabled: !torchOn,
                })
              }
              className={`h-14 px-3.5 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                torchOn
                  ? 'bg-amber-500/18 text-amber-200'
                  : 'bg-white/[0.04] hover:bg-white/[0.07] text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  torchOn
                    ? 'bg-amber-400/20 text-amber-300'
                    : 'bg-white/[0.05] text-[var(--text-secondary)]'
                }`}
              >
                <Flashlight className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">Torch</p>
                <p className="text-[11px] text-[var(--text-muted)]">{torchOn ? 'On' : 'Off'}</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                session.sendDeviceControl('set_dnd', {
                  targetRole: 'mobile',
                  enabled: !dndOn,
                })
              }
              className={`h-14 px-3.5 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                dndOn
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                  : 'bg-white/[0.04] hover:bg-white/[0.07] text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  dndOn
                    ? 'bg-[var(--accent-core)]/20 text-[var(--accent-core)]'
                    : 'bg-white/[0.05] text-[var(--text-secondary)]'
                }`}
              >
                <Moon className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">Do not disturb</p>
                <p className="text-[11px] text-[var(--text-muted)]">{dndOn ? 'Active' : 'Off'}</p>
              </div>
            </button>
          </div>

          {/* 3-Segment Ringer Selector */}
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">Ringer mode</p>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04]">
              {(
                [
                  { id: 'normal', label: 'Ring', Icon: Bell },
                  { id: 'vibrate', label: 'Vibrate', Icon: Vibrate },
                  { id: 'silent', label: 'Silent', Icon: BellOff },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = ringerMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      session.sendDeviceControl('set_ringer', {
                        targetRole: 'mobile',
                        mode: id,
                      })
                    }
                    className={`h-8 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-core)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Real-Time Bidirectional Vertical Volume Sliders (matching Audio Mixer aesthetic) */}
        <div className="lg:col-span-7 rounded-[20px] bg-white/[0.025] p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Phone Volumes
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Synced with hardware keys
            </span>
          </div>

          <div className="grid grid-cols-4 gap-3 pt-1">
            {PHONE_VOLUME_ROWS.map(({ channel, label, icon: Icon }) => {
              const val = getVolumeValue(channel);
              return (
                <div
                  key={channel}
                  className="rounded-2xl bg-white/[0.035] px-2.5 py-3 flex flex-col items-center justify-between gap-2.5"
                >
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
                    {val}%
                  </span>
                  <div className="relative h-[108px] w-8 flex items-center justify-center">
                    <div className="relative w-[6px] h-full rounded-full bg-white/[0.09] overflow-hidden">
                      <div
                        className="absolute inset-x-0 bottom-0 rounded-full bg-[var(--accent-core)] transition-[height] duration-100"
                        style={{ height: `${val}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={val}
                      aria-label={`${label} volume`}
                      onPointerDown={() => setDraggingChannel(channel)}
                      onPointerUp={() => {
                        emitVolume(channel, draftValues[channel] ?? val, true);
                        setDraggingChannel(null);
                      }}
                      onBlur={() => setDraggingChannel(null)}
                      onChange={(e) => emitVolume(channel, Number(e.target.value))}
                      className="absolute w-[108px] h-8 -rotate-90 opacity-0 cursor-pointer"
                    />
                    <div
                      className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-md transition-[bottom] duration-100"
                      style={{ bottom: `calc(${val}% - 7px)` }}
                    />
                  </div>
                  <div className="flex flex-col items-center gap-1 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-[var(--accent-core)]" />
                    <span className="text-[10.5px] font-medium text-[var(--text-muted)] truncate max-w-full">
                      {label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
