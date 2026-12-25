import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Download,
  Laptop,
  Mic,
  MicOff,
  QrCode,
  Radio,
  RotateCw,
  ScanLine,
  SlidersHorizontal,
  Smartphone,
  Speaker,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { useAudioRelay } from '../hooks/useAudioRelay';
import { needsNativeApkUpgrade } from '../lib/nativePermissions';
import { useSharedUpdater } from '../lib/appVersion';
import type { AudioDevice, PeerRole } from '../types/rusty';
import { OrangeCheckCircle, RefreshArcIcon } from '../components/CustomIcons';
import { RustButton } from '../components/RustButton';
import { ViewportModal } from '../components/ViewportModal';

interface AudioMixerViewProps {
  session: RustySessionApi;
  selfRole?: PeerRole;
}

function sliderFillStyle(value: number): React.CSSProperties {
  const pct = Math.max(0, Math.min(100, value));
  return {
    background: `linear-gradient(90deg, #9A3412 0%, #EA580C ${Math.round(pct * 0.7)}%, #FF7A33 ${pct}%, rgba(255,255,255,0.09) ${pct}%)`,
  };
}

function inferTransport(label: string): AudioDevice['transport'] {
  const l = label.toLowerCase();
  if (/usb|dac|focusrite|scarlett|shure|rode|blue yeti|webcam|brio/.test(l)) return 'USB';
  if (/hdmi|displayport|monitor|nvidia|amd high def|lg |samsung |dell |asus /.test(l)) return 'HDMI';
  if (/virtual|vb-audio|voicemeeter|cable|obs/.test(l)) return 'Virtual';
  return 'Internal';
}

const AudioQrScannerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onScanned: (rawJson: string) => void;
}> = ({ open, onClose, onScanned }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let rafId = 0;
    let stream: MediaStream | null = null;

    const start = async () => {
      setCamError(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const tick = () => {
          if (!active) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
              if (code?.data) {
                try {
                  const parsed = JSON.parse(code.data) as {
                    ip?: string;
                    port?: number;
                    token?: string;
                  };
                  if (parsed.ip && parsed.port && parsed.token) {
                    active = false;
                    onScanned(code.data);
                    onClose();
                    return;
                  }
                } catch {
                  // Keep scanning until valid RFA1 JSON QR is seen
                }
              }
            }
          }
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      } catch {
        if (active) setCamError('Allow camera access to scan the PC Audio QR code.');
      }
    };

    void start();
    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onScanned]);

  return (
    <ViewportModal open={open} onClose={onClose} maxWidthClass="max-w-sm">
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">Scan PC Audio QR</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {camError ? (
          <p className="text-xs text-red-400 py-6 text-center">{camError}</p>
        ) : (
          <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-[#EA580C]/80" />
          </div>
        )}
        <p className="text-[11px] text-[var(--text-muted)] text-center">
          Point at the Audio QR on your Windows PC
        </p>
      </div>
    </ViewportModal>
  );
};

export const AudioMixerView: React.FC<AudioMixerViewProps> = ({ session, selfRole }) => {
  const resolvedRole: 'pc' | 'phone' =
    selfRole === 'mobile' ||
    session.state?.peers.find((p) => p.id === session.clientId)?.role === 'mobile'
      ? 'phone'
      : 'pc';

  const [host, setHost] = useState<'pc' | 'phone'>(() =>
    resolvedRole === 'pc' ? 'phone' : 'pc'
  );
  const [scanningDevices, setScanningDevices] = useState(false);
  const [needsLabelPermission, setNeedsLabelPermission] = useState(false);
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [qrScanOpen, setQrScanOpen] = useState(false);

  const updater = useSharedUpdater(resolvedRole === 'phone' ? 'mobile' : 'pc');
  const apkUpgradeNeeded = resolvedRole === 'phone' && needsNativeApkUpgrade();

  const {
    captureMode,
    setCaptureMode,
    devices: wasapiDevices,
    qrData,
    stats,
    mobileStreaming,
    busy,
    errorMsg,
    hasNativeUdpBridge,
    refreshDevices,
    regenerateToken,
    togglePcReceiver,
    startMobileStream,
    toggleMobileStream,
    selectOutputDevice,
    setChannelMode,
    setBufferMs,
    setVolume,
    setMuted,
  } = useAudioRelay();

  const syncBrowserAudioRef = useRef(session.syncBrowserAudioDevices);
  syncBrowserAudioRef.current = session.syncBrowserAudioDevices;
  const didInitialScanRef = useRef(false);

  const audio = session.state?.audio;
  const controlsReady =
    session.phase === 'connected' ||
    session.bridgeConnected ||
    Boolean(session.state?.peers.some((p) => p.role === 'bridge' || p.role === 'pc'));

  const scanLocalBrowserDevices = useCallback(
    async (requestPermission = false) => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      setScanningDevices(true);
      try {
        if (requestPermission && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
        }
        const raw = await navigator.mediaDevices.enumerateDevices();
        const audioOnly = raw.filter((d) => d.kind === 'audiooutput' || d.kind === 'audioinput');
        const hasMissingLabels = audioOnly.some((d) => !d.label);
        setNeedsLabelPermission(hasMissingLabels);

        const seen = new Set<string>();
        const mapped: AudioDevice[] = [];
        let outIdx = 1;
        let inIdx = 1;
        for (const d of audioOnly) {
          const id = d.deviceId || `${d.kind}-${mapped.length}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const isOutput = d.kind === 'audiooutput';
          const fallbackName = isOutput
            ? resolvedRole === 'phone'
              ? `Phone Speaker ${outIdx++}`
              : `System Output ${outIdx++}`
            : resolvedRole === 'phone'
              ? `Phone Mic ${inIdx++}`
              : `System Microphone ${inIdx++}`;
          const name = (d.label || fallbackName).trim();
          mapped.push({
            id: `${resolvedRole}-${id}`,
            name,
            kind: isOutput ? 'output' : 'input',
            host: resolvedRole,
            transport: inferTransport(name),
          });
        }
        syncBrowserAudioRef.current(resolvedRole, mapped);
      } catch {
        // Permission dismissed or unavailable
      } finally {
        window.setTimeout(() => setScanningDevices(false), 320);
      }
    },
    [resolvedRole]
  );

  useEffect(() => {
    if (didInitialScanRef.current) return;
    didInitialScanRef.current = true;
    void scanLocalBrowserDevices(false);
  }, [scanLocalBrowserDevices]);

  if (!audio) return null;

  const outputs = audio.devices.filter((d) => d.host === host && d.kind === 'output');
  const inputs = audio.devices.filter((d) => d.host === host && d.kind === 'input');
  const activeOut = host === 'pc' ? audio.activePcOutputId : audio.activePhoneOutputId;
  const activeIn = host === 'pc' ? audio.activePcInputId : audio.activePhoneInputId;
  const masterVal = audio.masterMuted ? 0 : audio.masterVolume;
  const micMuted = Boolean(audio.micMuted);

  const relayActive = resolvedRole === 'phone' ? mobileStreaming : stats.running;
  const relayVolumePct = Math.round((stats.muted ? 0 : stats.volume) * 100);
  const bufferSliderPct = Math.round(((stats.targetBufferMs - 10) / 110) * 100);
  const statusSummary =
    resolvedRole === 'phone'
      ? mobileStreaming
        ? captureMode === 'mic'
          ? 'Live · Microphone'
          : 'Live · System Audio'
        : stats.connected
          ? `Live · ${stats.source}`
          : 'Off'
      : stats.connected
        ? `Live · ${stats.source}`
        : stats.running
          ? `Listening · UDP ${stats.port}`
          : 'Off';

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 items-start select-none">
      {/* Left/Wide Tile: Real Windows Master, Mic Mute & Per-App WASAPI Mixer */}
      <section className="lg:col-span-7 surface-card rounded-2xl p-5 space-y-5">
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--border-hairline)]">
          <button
            type="button"
            disabled={!controlsReady}
            onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
            aria-label="Toggle PC speaker mute"
            className={`w-10 h-10 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 interactive-card disabled:opacity-45 ${
              audio.masterMuted ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
            }`}
          >
            {audio.masterMuted ? (
              <VolumeX className="w-[18px] h-[18px]" />
            ) : (
              <Volume2 className="w-[18px] h-[18px]" />
            )}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex justify-between items-baseline mb-2.5">
              <span className="text-sm font-semibold">PC Master Volume</span>
              <span className="text-xs font-sans font-semibold tabular-nums text-[var(--text-secondary)]">
                {controlsReady ? `${masterVal}%` : '—'}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              disabled={!controlsReady}
              value={masterVal}
              onChange={(e) =>
                session.updateMasterAudio({ volume: Number(e.target.value), muted: false })
              }
              aria-label="Master Volume"
              style={sliderFillStyle(controlsReady ? masterVal : 0)}
              className="w-full rusty-audio-slider disabled:opacity-45"
            />
          </div>

          <button
            type="button"
            disabled={!controlsReady}
            onClick={() => session.togglePcMicMute()}
            aria-label={micMuted ? 'Unmute PC microphone' : 'Mute PC microphone'}
            title={micMuted ? 'PC Mic Muted' : 'Mute PC Mic'}
            className={`w-10 h-10 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 interactive-card disabled:opacity-45 ${
              micMuted ? 'text-[#EA580C]' : 'text-[var(--text-primary)]'
            }`}
          >
            {micMuted ? <MicOff className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
          </button>
        </div>

        {/* Real Windows Volume Mixer Per-App Channels */}
        {!controlsReady ? (
          <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-6 text-center space-y-2">
            <SlidersHorizontal className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-xs font-semibold">Waiting for PC Connection</p>
            <p className="text-[11px] text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
              Open AD Rusty on your Windows PC to sync Master Volume, Mic mute, and live per-app audio sliders automatically.
            </p>
          </div>
        ) : audio.channels.length === 0 ? (
          <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-6 text-center space-y-1.5">
            <Volume2 className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-xs font-semibold">No Active Audio Apps on PC</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Play audio in any Windows app and its live volume slider appears here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {audio.channels.map((ch) => {
              const val = ch.muted ? 0 : ch.volume;
              return (
                <div
                  key={ch.id}
                  className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => session.updateAudioChannel(ch.id, { muted: !ch.muted })}
                        aria-label={`Mute ${ch.name}`}
                        className={`w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0 interactive-card ${
                          ch.muted ? 'text-[#EA580C]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {ch.muted ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <span className="text-xs font-medium truncate">{ch.name}</span>
                    </div>
                    <span className="text-xs font-sans tabular-nums text-[var(--text-muted)] shrink-0">
                      {val}%
                    </span>
                  </div>

                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={val}
                    onChange={(e) =>
                      session.updateAudioChannel(ch.id, {
                        volume: Number(e.target.value),
                        muted: false,
                      })
                    }
                    aria-label={`${ch.name} volume`}
                    style={sliderFillStyle(val)}
                    className="w-full rusty-audio-slider"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Right Column: Minimal Zero-Lag Wi-Fi UDP Audio Relay + Hardware Devices */}
      <div className="lg:col-span-5 grid grid-cols-1 gap-4">
        <section className="surface-card rounded-2xl p-5 space-y-4">
          {/* Header Row: Title + Clean Status + QR trigger + Master ON/OFF switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Radio
                className={`w-4 h-4 shrink-0 ${
                  relayActive || stats.connected ? 'text-[#EA580C]' : 'text-[var(--text-muted)]'
                }`}
              />
              <span className="text-sm font-semibold whitespace-nowrap">Audio Relay</span>
              <span className="text-xs text-[var(--text-muted)] truncate">
                · {statusSummary}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {resolvedRole === 'pc' ? (
                <button
                  type="button"
                  onClick={() => setShowQrPanel((v) => !v)}
                  aria-label="Toggle Audio QR code"
                  title="Show Audio QR"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                    showQrPanel
                      ? 'bg-[#EA580C]/16 text-[#EA580C]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                  }`}
                >
                  <QrCode className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setQrScanOpen(true)}
                  aria-label="Scan PC Audio QR"
                  title="Scan PC Audio QR"
                  className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110 flex items-center justify-center transition-colors"
                >
                  <ScanLine className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                role="switch"
                disabled={busy}
                aria-checked={relayActive}
                aria-label={resolvedRole === 'phone' ? 'Toggle Phone audio stream' : 'Toggle PC audio receiver'}
                onClick={() =>
                  void (resolvedRole === 'phone' ? toggleMobileStream() : togglePcReceiver())
                }
                className={`relative inline-flex h-[26px] w-12 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                  relayActive ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-[3px] ${
                    relayActive ? 'translate-x-[25px]' : 'translate-x-[3px]'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Mobile 1-Tap Source Picker: System Audio (flags=0) or Microphone (flags=1) */}
          {resolvedRole === 'phone' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-input)]">
              <button
                type="button"
                onClick={() => setCaptureMode('system')}
                className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  captureMode === 'system'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                System Audio
              </button>
              <button
                type="button"
                onClick={() => setCaptureMode('mic')}
                className={`h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  captureMode === 'mic'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                Microphone
              </button>
            </div>
          )}

          {/* Windows WASAPI Output Device + Stereo/Mono Switch */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <select
                aria-label="PC Audio Output Device"
                value={stats.selectedDeviceId || ''}
                onChange={(e) => void selectOutputDevice(e.target.value)}
                onFocus={() => void refreshDevices()}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:border-[#EA580C] truncate"
              >
                <option value="">Default PC Output</option>
                {wasapiDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.is_default ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-input)] shrink-0">
              <button
                type="button"
                onClick={() => void setChannelMode(2)}
                className={`h-9 px-2.5 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                  stats.channels === 2
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Stereo
              </button>
              <button
                type="button"
                onClick={() => void setChannelMode(1)}
                className={`h-9 px-2.5 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                  stats.channels === 1
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Mono
              </button>
            </div>
          </div>

          {/* Relay Volume (default 50%) + Mute */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void setMuted(!stats.muted)}
              aria-label={stats.muted ? 'Unmute relay' : 'Mute relay'}
              className={`w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 interactive-card ${
                stats.muted ? 'text-[#EA580C]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {stats.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)] font-medium">Volume</span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {relayVolumePct}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={relayVolumePct}
                onChange={(e) => void setVolume(Number(e.target.value) / 100)}
                aria-label="Relay volume"
                style={sliderFillStyle(relayVolumePct)}
                className="w-full rusty-audio-slider"
              />
            </div>
          </div>

          {/* Jitter Buffer (default 50 ms, range 10–120 ms) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)] font-medium">Jitter Buffer</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {stats.targetBufferMs} ms
              </span>
            </div>
            <input
              type="range"
              min="10"
              max="120"
              step="5"
              value={stats.targetBufferMs}
              onChange={(e) => void setBufferMs(Number(e.target.value))}
              aria-label="Jitter buffer milliseconds"
              style={sliderFillStyle(bufferSliderPct)}
              className="w-full rusty-audio-slider"
            />
          </div>

          {/* Steady Live Numbers (500ms poll, paused when hidden, zero jumping progress bars) */}
          {(stats.running || mobileStreaming) && (
            <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[var(--border-hairline)] text-center">
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Latency</p>
                <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                  {stats.connected ? `${stats.latencyMs.toFixed(0)} ms` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Jitter</p>
                <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                  {stats.connected ? `${stats.jitterMs.toFixed(1)} ms` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Loss</p>
                <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                  {stats.connected ? `${stats.lossPercent.toFixed(1)}%` : '0.0%'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-muted)]">Buffer</p>
                <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                  {stats.connected
                    ? `${Math.round(stats.bufferFillMs)}/${stats.targetBufferMs}ms`
                    : `0/${stats.targetBufferMs}ms`}
                </p>
              </div>
            </div>
          )}

          {/* Collapsible Clean QR Panel on PC (optional standalone scan) */}
          {resolvedRole === 'pc' && showQrPanel && qrData && (
            <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center gap-4">
              {qrData.svg && (
                <div className="w-28 h-28 rounded-xl bg-white p-1.5 shrink-0 overflow-hidden">
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrData.svg)}`}
                    alt="Wi-Fi Audio QR Code"
                    className="w-full h-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div>
                  <p className="text-xs font-semibold">Wi-Fi UDP Pair</p>
                  <p className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] truncate mt-0.5">
                    {qrData.ip}:{qrData.port} · 48 kHz {qrData.ch === 1 ? 'Mono' : 'Stereo'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void regenerateToken()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EA580C] hover:underline"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  New Token
                </button>
                <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                  Allow inbound UDP {qrData.port} in Windows Firewall if blocked.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="space-y-2">
              <p className="text-xs text-red-400 leading-snug">{errorMsg}</p>
              {resolvedRole === 'phone' && (!hasNativeUdpBridge || apkUpgradeNeeded) && (
                <RustButton
                  variant="primary"
                  size="sm"
                  onClick={() => void updater.installUpdateNow()}
                >
                  <Download className="w-3.5 h-3.5" />
                  {updater.phase === 'downloading'
                    ? `Downloading APK ${updater.percent}%`
                    : 'Update Android APK'}
                </RustButton>
              )}
            </div>
          )}
        </section>

        {/* Detected PC / Phone Hardware Outputs */}
        <section className="surface-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">Output Devices</span>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-input)]">
                <button
                  type="button"
                  onClick={() => setHost('pc')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    host === 'pc'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5" />
                  PC
                </button>
                <button
                  type="button"
                  onClick={() => setHost('phone')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    host === 'phone'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Phone
                </button>
              </div>
              <button
                type="button"
                onClick={() => void scanLocalBrowserDevices(needsLabelPermission)}
                aria-label="Rescan audio devices"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-secondary)] active:scale-95 transition-all"
              >
                <RefreshArcIcon size={14} spinning={scanningDevices} />
              </button>
            </div>
          </div>

          {needsLabelPermission && host === resolvedRole && (
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3 flex items-center justify-between gap-3">
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                Allow audio access to display real speaker &amp; headset names.
              </p>
              <RustButton
                variant="secondary"
                size="sm"
                onClick={() => void scanLocalBrowserDevices(true)}
              >
                Allow
              </RustButton>
            </div>
          )}

          {outputs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-3 text-center">
              {host === resolvedRole
                ? 'No audio outputs detected yet.'
                : `Open Audio on your ${host === 'pc' ? 'PC' : 'Phone'} once to sync its real audio devices.`}
            </p>
          ) : (
            <div className="space-y-2">
              {outputs.map((dev) => {
                const active = dev.id === activeOut;
                return (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => session.selectAudioDevice(host, 'output', dev.id)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Speaker className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{dev.name}</p>
                        <p className="text-[10.5px] text-[var(--text-muted)]">{dev.transport}</p>
                      </div>
                    </div>
                    <OrangeCheckCircle checked={active} size="sm" />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="surface-card rounded-2xl p-5 space-y-3">
          <span className="text-xs font-semibold block">Input Microphones</span>
          {inputs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-3 text-center">
              {host === resolvedRole
                ? 'No microphones detected yet.'
                : `Open Audio on your ${host === 'pc' ? 'PC' : 'Phone'} to sync microphones.`}
            </p>
          ) : (
            <div className="space-y-2">
              {inputs.map((dev) => {
                const active = dev.id === activeIn;
                return (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => session.selectAudioDevice(host, 'input', dev.id)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? 'bg-[var(--bg-active-row)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Mic className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                      <p className="text-xs font-medium truncate">{dev.name}</p>
                    </div>
                    <OrangeCheckCircle checked={active} size="sm" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Optional Mobile QR Scanner Modal for standalone RFA1 pairing */}
      <AudioQrScannerModal
        open={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        onScanned={(rawJson) => void startMobileStream(rawJson)}
      />
    </div>
  );
};
