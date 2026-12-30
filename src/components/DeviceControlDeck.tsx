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
import { PhoneIllustration } from './FluentIllustrations';
import { VerticalControlPill } from './VerticalControlPill';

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

interface HorizontalPillSliderProps {
  value: number;
  min?: number;
  max?: number;
  muted?: boolean;
  label: string;
  onChange: (next: number) => void;
  onCommit?: (next: number) => void;
}

const HorizontalPillSlider: React.FC<HorizontalPillSliderProps> = ({
  value,
  min = 0,
  max = 100,
  muted = false,
  label,
  onChange,
  onCommit,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latestRef = useRef(value);
  const [localVal, setLocalVal] = useState(value);

  useEffect(() => {
    if (!draggingRef.current) {
      latestRef.current = value;
      setLocalVal(value);
    }
  }, [value]);

  const ratio = Math.max(0, Math.min(1, ((muted ? min : localVal) - min) / Math.max(1, max - min)));
  const pct = ratio * 100;

  const computeVal = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return latestRef.current;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(min + t * (max - min));
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={muted ? 0 : localVal}
      onPointerDown={(e) => {
        draggingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        const next = computeVal(e.clientX);
        latestRef.current = next;
        setLocalVal(next);
        onChange(next);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        const next = computeVal(e.clientX);
        if (next !== latestRef.current) {
          latestRef.current = next;
          setLocalVal(next);
          onChange(next);
        }
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        const next = computeVal(e.clientX);
        latestRef.current = next;
        setLocalVal(next);
        onCommit?.(next);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      className="relative w-full h-[28px] rounded-[11px] bg-white/[0.07] overflow-hidden cursor-pointer touch-none select-none flex items-center"
    >
      <div
        className={`absolute inset-y-0 left-0 rounded-[11px] transition-[width] duration-75 ${
          muted ? 'bg-white/[0.08]' : 'bg-[var(--accent-core)]/45'
        }`}
        style={{ width: `${pct}%` }}
      />
      {/* Draggable pill thumb — visibly smaller than the 28px track height */}
      <div
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[5px] h-[14px] rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.45)] transition-[left] duration-75"
        style={{ left: `clamp(6px, calc(${pct}% - 9px), calc(100% - 11px))` }}
      />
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
  const { appTheme, accentColor } = useAppPreferences();
  const isLightTheme = appTheme === 'light';
  const isBlueAccent = accentColor === 'blue';
  const cardArtScrim = isLightTheme
    ? 'from-[#FFFFFF]/92 via-[#F6F8FC]/82 to-[#EEF2F7]/68'
    : appTheme === 'ember'
      ? 'from-[#170F0C]/92 via-[#1A120E]/82 to-[#130C0A]/74'
      : appTheme === 'slate'
        ? 'from-[#0E1522]/92 via-[#121B2B]/80 to-[#0C121D]/72'
        : 'from-[#0E1016]/92 via-[#11131B]/82 to-[#0D0E14]/72';
  const cardArtTone = isLightTheme
    ? isBlueAccent
      ? 'hue-rotate-[185deg] saturate-[0.65] brightness-[1.15] opacity-[0.22]'
      : 'saturate-[0.8] brightness-[1.12] opacity-[0.24]'
    : isBlueAccent
      ? 'hue-rotate-[190deg] saturate-[0.75] opacity-[0.26]'
      : appTheme === 'ember'
        ? 'sepia-[0.2] saturate-[1.08] opacity-[0.28]'
        : 'opacity-[0.24]';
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

  // Minimalist Full-Width Mobile Home Card controlling connected PC
  if (mode === 'mobile') {
    return (
      <section className="relative overflow-hidden rounded-[20px] surface-card p-4 mb-3 space-y-3.5">
        {/* Subtle theme-matched PC background artwork */}
        <img
          src="/src/assets/images/art_touchpad_deck_1797972792592.jpg"
          alt=""
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 w-full h-full object-cover object-right ${cardArtTone}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-r ${cardArtScrim}`}
        />

        <div className="relative z-10 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
              <Laptop className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
                {deviceName}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums truncate mt-0.5">
                {linkLabel}
                {pingMs !== null ? ` · ${pingMs} ms` : ''}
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
              className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[var(--text-secondary)] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                session.sendDeviceControl(ringing ? 'stop_ring' : 'ring_device', {
                  targetRole: 'pc',
                })
              }
              aria-label={ringing ? 'Stop ringing PC' : 'Ring PC'}
              className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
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

        {/* Full-Width Tactile Horizontal Sliders (taller bar + smaller draggable handle) */}
        <div className="relative z-10 space-y-2.5 pt-0.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => session.updateMasterAudio({ volume: pcMasterVol, muted: !pcMuted })}
              aria-label={pcMuted ? 'Unmute PC' : 'Mute PC'}
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                pcMuted
                  ? 'bg-red-500/15 text-red-400'
                  : 'bg-white/[0.06] text-[var(--accent-core)]'
              }`}
            >
              {pcMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between text-[11px] px-0.5">
                <span className="text-[var(--text-muted)] font-medium">PC Volume</span>
                <span className="text-[var(--text-primary)] font-semibold tabular-nums">
                  {pcMuted ? 'Muted' : `${pcMasterVol}%`}
                </span>
              </div>
              <HorizontalPillSlider
                label="PC Volume"
                value={pcMasterVol}
                muted={pcMuted}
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
              <span className="w-9 h-9 rounded-xl bg-white/[0.06] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                <Sun className="w-4 h-4" />
              </span>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center justify-between text-[11px] px-0.5">
                  <span className="text-[var(--text-muted)] font-medium">PC Brightness</span>
                  <span className="text-[var(--text-primary)] font-semibold tabular-nums">
                    {pcBrightness}%
                  </span>
                </div>
                <HorizontalPillSlider
                  label="PC Brightness"
                  min={5}
                  max={100}
                  value={pcBrightness}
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
      </section>
    );
  }

  // Desktop Hero Device Status Card + Remote Controls & Vertical Volume Sliders
  return (
    <div className="space-y-4">
      {/* Minimalist Borderless Hero Connected Phone Card with theme-matched backdrop */}
      <section className="relative overflow-hidden rounded-[20px] bg-white/[0.025] p-5 sm:p-6">
        <img
          src="/src/assets/images/art_mirror_screen_1797972790767.jpg"
          alt=""
          aria-hidden="true"
          className={`pointer-events-none select-none absolute inset-0 w-full h-full object-cover object-right ${cardArtTone}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-gradient-to-r ${cardArtScrim}`}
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
                  className="flex flex-col items-center gap-2 min-w-0"
                >
                  <VerticalControlPill
                    value={val}
                    label={`${label} volume`}
                    heightClass="h-[144px]"
                    className="w-full"
                    icon={<Icon className="w-4 h-4" />}
                    onChange={(next) => emitVolume(channel, next, true)}
                  />
                  <span className="text-[11px] font-medium text-[var(--text-muted)] truncate max-w-full">
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
