import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ChevronDown,
  Download,
  Gauge,
  Mic,
  MicOff,
  Radio,
  SlidersHorizontal,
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
import { RefreshArcIcon } from '../components/CustomIcons';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { RustButton } from '../components/RustButton';
import { VerticalControlPill } from '../components/VerticalControlPill';
import { HorizontalPillSlider } from '../components/HorizontalPillSlider';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { MinimalPageGlyph } from '../components/FluentIllustrations';
import { ViewportModal } from '../components/ViewportModal';

interface AudioMixerViewProps {
  session: RustySessionApi;
  selfRole?: PeerRole;
}

/** Active horizontal slider fill (warm orange when active, calm neutral gray when muted/disabled). */
function masterSliderFillStyle(value: number, active: boolean): React.CSSProperties {
  const pct = Math.max(0, Math.min(100, value));
  if (!active) {
    return {
      background: `linear-gradient(90deg, rgba(161,161,170,0.45) 0%, rgba(212,212,216,0.5) ${pct}%, rgba(148,163,184,0.18) ${pct}%)`,
    };
  }
  return {
    background: `linear-gradient(90deg, var(--accent-btn-bottom) 0%, var(--accent-grad-from) ${pct}%, rgba(148,163,184,0.18) ${pct}%)`,
  };
}

function inferTransport(label: string): AudioDevice['transport'] {
  const l = label.toLowerCase();
  if (/usb|dac|focusrite|scarlett|shure|rode|blue yeti|webcam|brio/.test(l)) return 'USB';
  if (/hdmi|displayport|monitor|nvidia|amd high def|lg |samsung |dell |asus /.test(l)) return 'HDMI';
  if (/virtual|vb-audio|voicemeeter|cable|obs/.test(l)) return 'Virtual';
  return 'Internal';
}

function cleanAppLabel(name: string): string {
  const base = name.replace(/\.exe$/i, '').trim();
  if (!base) return 'App';
  return base.length > 12 ? `${base.slice(0, 11)}…` : base;
}

const AudioQrScannerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onScanned: (rawJson: string) => void;
}> = ({ open, onClose, onScanned }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onScannedRef = useRef(onScanned);
  onScannedRef.current = onScanned;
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
                    onScannedRef.current(code.data);
                    onCloseRef.current();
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
  }, [open]);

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
            <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-white/75" />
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
  const { illustrationMode, illustrationScope } = useAppPreferences();
  const usePageGlyphs = illustrationMode && illustrationScope === 'all';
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
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [relayStatsOpen, setRelayStatsOpen] = useState(false);

  const [sectionOpen, setSectionOpen] = useState<{
    outputs: boolean;
    inputs: boolean;
    relay: boolean;
    apps: boolean;
  }>(() => {
    const defaults = { outputs: true, inputs: true, relay: false, apps: false };
    try {
      const raw = localStorage.getItem('ad_rusty_audio_sections_v1');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<typeof defaults>;
      return {
        outputs: typeof parsed.outputs === 'boolean' ? parsed.outputs : defaults.outputs,
        inputs: typeof parsed.inputs === 'boolean' ? parsed.inputs : defaults.inputs,
        relay: typeof parsed.relay === 'boolean' ? parsed.relay : defaults.relay,
        apps: typeof parsed.apps === 'boolean' ? parsed.apps : defaults.apps,
      };
    } catch {
      return defaults;
    }
  });

  const toggleSection = (key: 'outputs' | 'inputs' | 'relay' | 'apps') => {
    setSectionOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('ad_rusty_audio_sections_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const updater = useSharedUpdater(resolvedRole === 'phone' ? 'mobile' : 'pc');
  const apkUpgradeNeeded = resolvedRole === 'phone' && needsNativeApkUpgrade();

  const {
    captureMode,
    setCaptureMode,
    stats,
    mobileStreaming,
    busy,
    errorMsg,
    hasNativeUdpBridge,
    togglePcReceiver,
    startMobileStream,
    toggleMobileStream,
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
    session.phase !== 'disconnected' &&
    (session.phase === 'connected' ||
      session.bridgeConnected ||
      Boolean(session.state?.peers.some((p) => p.role === 'bridge' || p.role === 'pc')));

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
  const masterActive = controlsReady && !audio.masterMuted && masterVal > 0;
  const micMuted = Boolean(audio.micMuted);

  const relayActive = resolvedRole === 'phone' ? mobileStreaming : stats.running;
  const relayVolumePct = Math.round((stats.muted ? 0 : stats.volume) * 100);
  const bufferSliderPct = Math.max(0, Math.min(100, Math.round(((stats.targetBufferMs - 10) / 110) * 100)));

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 items-start select-none pb-4">
      {/* Left Column: PC Master Horizontal Volume + Collapsible Vertical Apps Audio Accordion */}
      <div className="lg:col-span-7 space-y-4">
        <section className="surface-card rounded-2xl p-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={!controlsReady}
              onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
              aria-label="Toggle PC speaker mute"
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 interactive-card disabled:opacity-45 ${
                usePageGlyphs ? 'bg-transparent hover:bg-white/[0.04]' : 'bg-[var(--bg-subtle)]'
              } ${
                audio.masterMuted ? 'text-[#E49AA6]' : 'text-[var(--text-primary)]'
              }`}
            >
              {audio.masterMuted ? (
                <VolumeX className="w-[18px] h-[18px]" />
              ) : usePageGlyphs ? (
                <MinimalPageGlyph kind="speaker" size={28} />
              ) : (
                <Volume2 className="w-[18px] h-[18px]" />
              )}
            </button>

            <div className="flex-1 min-w-0">
              <div className="flex justify-between items-baseline mb-2">
                <span className="text-sm font-semibold">PC Volume</span>
                <span className="text-xs font-mono font-semibold tabular-nums text-[var(--text-secondary)]">
                  {controlsReady ? `${masterVal}%` : '—'}
                </span>
              </div>
              <HorizontalPillSlider
                label="PC Volume"
                value={controlsReady ? masterVal : 0}
                muted={!masterActive}
                disabled={!controlsReady}
                heightClass="h-[34px]"
                onChange={(val) =>
                  session.updateMasterAudio({ volume: val, muted: false })
                }
              />
            </div>

            <button
              type="button"
              disabled={!controlsReady}
              onClick={() => session.togglePcMicMute()}
              aria-label={micMuted ? 'Unmute PC microphone' : 'Mute PC microphone'}
              title={micMuted ? 'PC Mic Muted' : 'Mute PC Mic'}
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 interactive-card disabled:opacity-45 ${
                usePageGlyphs ? 'bg-transparent hover:bg-white/[0.04]' : 'bg-[var(--bg-subtle)]'
              } ${
                micMuted ? 'text-[#E49AA6]' : 'text-[var(--text-primary)]'
              }`}
            >
              {micMuted ? (
                <MicOff className="w-[18px] h-[18px]" />
              ) : usePageGlyphs ? (
                <MinimalPageGlyph kind="mic" size={26} />
              ) : (
                <Mic className="w-[18px] h-[18px]" />
              )}
            </button>
          </div>
        </section>

        {/* Collapsible Apps Audio Accordion (closed by default, state persisted independently) */}
        <section className="surface-card rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('apps')}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="mixer" size={24} />
              ) : (
                <SlidersHorizontal className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="text-xs font-semibold truncate">Apps Audio</span>
              {controlsReady && audio.channels.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                  {audio.channels.length}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-200 ${
                sectionOpen.apps ? 'rotate-180' : ''
              }`}
            />
          </button>

          {sectionOpen.apps && (
            <div className="px-5 pb-5 pt-3 border-t border-[var(--border-hairline)]">
              {!controlsReady ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  Connect to your PC to control per-app volumes.
                </p>
              ) : audio.channels.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  Play audio on your PC and app sliders will appear here automatically.
                </p>
              ) : (
                <div className="flex flex-wrap items-start gap-4">
                  {audio.channels.map((ch) => {
                    const val = ch.muted ? 0 : ch.volume;
                    const isChannelActive = controlsReady && !ch.muted && val > 0;
                    return (
                      <div
                        key={ch.id}
                        className="flex flex-col items-center gap-1.5 w-[64px]"
                        title={ch.name}
                      >
                        <VerticalControlPill
                          value={val}
                          muted={ch.muted}
                          tone={isChannelActive ? 'accent' : 'neutral'}
                          heightClass="h-[144px]"
                          label={`${ch.name} volume`}
                          onChange={(next) =>
                            session.updateAudioChannel(ch.id, {
                              volume: next,
                              muted: next <= 0,
                            })
                          }
                          onIconClick={() =>
                            session.updateAudioChannel(ch.id, { muted: !ch.muted })
                          }
                          icon={
                            ch.muted || val === 0 ? (
                              <VolumeX className="w-[17px] h-[17px]" />
                            ) : (
                              <Volume2 className="w-[17px] h-[17px]" />
                            )
                          }
                        />
                        <span className="text-[10px] font-medium text-[var(--text-secondary)] truncate w-full text-center leading-tight">
                          {cleanAppLabel(ch.name)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Collapsible Output Devices Accordion — placed under Apps Audio */}
        <section className="surface-card rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('outputs')}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="output" size={24} />
              ) : (
                <Speaker className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="text-xs font-semibold truncate">Output Devices</span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-200 ${
                sectionOpen.outputs ? 'rotate-180' : ''
              }`}
            />
          </button>

          {sectionOpen.outputs && (
            <div className="px-5 pb-4 pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg-input)]">
                  <button
                    type="button"
                    onClick={() => setHost('pc')}
                    className={`h-7 px-3 rounded-lg text-[11px] transition-colors whitespace-nowrap ${
                      host === 'pc'
                        ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    PC
                  </button>
                  <button
                    type="button"
                    onClick={() => setHost('phone')}
                    className={`h-7 px-3 rounded-lg text-[11px] transition-colors whitespace-nowrap ${
                      host === 'phone'
                        ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Phone
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void scanLocalBrowserDevices(needsLabelPermission)}
                  aria-label="Rescan audio devices"
                  className="w-7 h-7 rounded-lg bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-secondary)] active:scale-95 transition-all"
                >
                  <RefreshArcIcon size={13} spinning={scanningDevices} />
                </button>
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
                    : `Open Audio on your ${host === 'pc' ? 'PC' : 'Phone'} once to sync devices.`}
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
                        className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center gap-3 transition-colors ${
                          active
                            ? 'bg-[var(--text-primary)]/[0.10] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                        }`}
                      >
                        <Speaker
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            active ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium truncate">{dev.name}</p>
                          <p className="text-[10.5px] text-[var(--text-muted)]">{dev.transport}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Collapsible Input Microphones Accordion — placed under Output Devices */}
        <section className="surface-card rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('inputs')}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="mic" size={24} sub />
              ) : (
                <Mic className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="text-xs font-semibold truncate">Input Microphones</span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-200 ${
                sectionOpen.inputs ? 'rotate-180' : ''
              }`}
            />
          </button>

          {sectionOpen.inputs && (
            <div className="px-5 pb-4 pt-1 border-t border-[var(--border-hairline)]">
              {inputs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3 text-center">
                  {host === resolvedRole
                    ? 'No microphones detected yet.'
                    : `Open Audio on your ${host === 'pc' ? 'PC' : 'Phone'} to sync microphones.`}
                </p>
              ) : (
                <div className="space-y-2 pt-1.5">
                  {inputs.map((dev) => {
                    const active = dev.id === activeIn;
                    return (
                      <button
                        key={dev.id}
                        type="button"
                        onClick={() => session.selectAudioDevice(host, 'input', dev.id)}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center gap-3 transition-colors ${
                          active
                            ? 'bg-[var(--text-primary)]/[0.10] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:brightness-110'
                        }`}
                      >
                        <Mic
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            active ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <p className="text-xs font-medium truncate flex-1">{dev.name}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Collapsible Audio Relay */}
      <div className="lg:col-span-5 grid grid-cols-1 gap-4 content-start">
        <section className="surface-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => toggleSection('relay')}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              {usePageGlyphs ? (
                <MinimalPageGlyph kind="relay" size={24} />
              ) : (
                <Radio className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
              )}
              <span className="text-xs font-semibold truncate">Audio Relay</span>
            </button>

            <div className="flex items-center gap-2.5 shrink-0">
              <LiquidSwitch
                checked={relayActive}
                disabled={busy}
                stopPropagation
                label={resolvedRole === 'phone' ? 'Toggle Phone audio stream' : 'Toggle PC audio receiver'}
                onChange={() => {
                  void (resolvedRole === 'phone' ? toggleMobileStream() : togglePcReceiver());
                }}
              />

              <button
                type="button"
                onClick={() => toggleSection('relay')}
                aria-label={sectionOpen.relay ? 'Collapse Audio Relay' : 'Expand Audio Relay'}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    sectionOpen.relay ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>

          {sectionOpen.relay && (
            <div className="px-5 pb-5 pt-3.5 border-t border-[var(--border-hairline)] space-y-4">
              {/* Mobile Source Picker */}
              {resolvedRole === 'phone' && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-input)]">
                  <button
                    type="button"
                    onClick={() => setCaptureMode('system')}
                    className={`h-9 px-2.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                      captureMode === 'system'
                        ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    System
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptureMode('mic')}
                    className={`h-9 px-2.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                      captureMode === 'mic'
                        ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] font-medium hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Mic
                  </button>
                </div>
              )}

              {/* Vertical Sliders: Active orange when Relay ON, calm neutral gray when Relay OFF */}
              <div className="flex items-center justify-center gap-6 py-1">
                <div className="flex flex-col items-center gap-1.5">
                  <VerticalControlPill
                    value={relayVolumePct}
                    muted={stats.muted}
                    tone={relayActive && !stats.muted && relayVolumePct > 0 ? 'accent' : 'neutral'}
                    heightClass="h-[150px]"
                    label="Relay Volume"
                    onChange={(next) => void setVolume(next / 100)}
                    onIconClick={() => void setMuted(!stats.muted)}
                    icon={
                      stats.muted || relayVolumePct === 0 ? (
                        <VolumeX className="w-[18px] h-[18px]" />
                      ) : (
                        <Volume2 className="w-[18px] h-[18px]" />
                      )
                    }
                  />
                  <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Volume</span>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <VerticalControlPill
                    value={bufferSliderPct}
                    tone={relayActive ? 'accent' : 'neutral'}
                    heightClass="h-[150px]"
                    label="Jitter Buffer"
                    formatValue={(pct) => `${Math.round((10 + (pct / 100) * 110) / 5) * 5}ms`}
                    onChange={(nextPct) => {
                      const ms = Math.max(10, Math.min(120, Math.round((10 + (nextPct / 100) * 110) / 5) * 5));
                      void setBufferMs(ms);
                    }}
                    icon={<Gauge className="w-[18px] h-[18px]" />}
                  />
                  <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Buffer</span>
                </div>
              </div>

              {/* Collapsible Stream Details Accordion */}
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setRelayStatsOpen((v) => !v)}
                  className="w-full py-1 flex items-center justify-between text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <span className="font-medium">Stream Details</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums">
                      {stats.connected
                        ? `${stats.latencyMs.toFixed(0)} ms`
                        : relayActive
                          ? `UDP ${stats.port}`
                          : stats.channels === 2
                            ? 'Stereo'
                            : 'Mono'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        relayStatsOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {relayStatsOpen && (
                  <div className="pt-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-muted)]">Channels</span>
                      <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-input)]">
                        <button
                          type="button"
                          onClick={() => void setChannelMode(2)}
                          className={`h-6 px-2.5 rounded-md text-[11px] transition-colors ${
                            stats.channels === 2
                              ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-muted)] font-medium'
                          }`}
                        >
                          Stereo
                        </button>
                        <button
                          type="button"
                          onClick={() => void setChannelMode(1)}
                          className={`h-6 px-2.5 rounded-md text-[11px] transition-colors ${
                            stats.channels === 1
                              ? 'bg-[var(--text-primary)]/[0.13] text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-muted)] font-medium'
                          }`}
                        >
                          Mono
                        </button>
                      </div>
                    </div>

                    {(stats.running || mobileStreaming) && (
                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[var(--border-hairline)] text-center">
                        <div>
                          <p className="text-[10.5px] text-[var(--text-muted)]">Latency</p>
                          <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                            {stats.connected ? `${stats.latencyMs.toFixed(0)} ms` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10.5px] text-[var(--text-muted)]">Jitter</p>
                          <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                            {stats.connected ? `${stats.jitterMs.toFixed(1)} ms` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10.5px] text-[var(--text-muted)]">Loss</p>
                          <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                            {stats.connected ? `${stats.lossPercent.toFixed(1)}%` : '0.0%'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10.5px] text-[var(--text-muted)]">Buffer</p>
                          <p className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                            {stats.connected
                              ? `${Math.round(stats.bufferFillMs)}/${stats.targetBufferMs}ms`
                              : `0/${stats.targetBufferMs}ms`}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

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
            </div>
          )}
        </section>
      </div>

      {/* Standalone Mobile Audio QR Scanner (only if manually invoked) */}
      <AudioQrScannerModal
        open={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        onScanned={(rawJson) => void startMobileStream(rawJson)}
      />
    </div>
  );
};
