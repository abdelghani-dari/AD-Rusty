import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Bluetooth,
  Gauge,
  Laptop,
  Mic,
  MicOff,
  Radio,
  SlidersHorizontal,
  Smartphone,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { AudioDevice, PeerRole } from '../types/rusty';
import { OrangeCheckCircle, RefreshArcIcon } from '../components/CustomIcons';
import { RustButton } from '../components/RustButton';
import { VerticalControlPill } from '../components/VerticalControlPill';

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
  if (/bluetooth|hands-free|airpods|buds|bose|wh-1000|jbl|headset/.test(l)) return 'Bluetooth';
  if (/usb|dac|focusrite|scarlett|shure|rode|blue yeti|webcam|brio/.test(l)) return 'USB';
  if (/hdmi|displayport|monitor|nvidia|amd high def|lg |samsung |dell |asus /.test(l)) return 'HDMI';
  if (/virtual|vb-audio|voicemeeter|cable|obs/.test(l)) return 'Virtual';
  return 'Internal';
}

export const AudioMixerView: React.FC<AudioMixerViewProps> = ({ session, selfRole }) => {
  const resolvedRole: 'pc' | 'phone' =
    selfRole === 'mobile' ||
    session.state?.peers.find((p) => p.id === session.clientId)?.role === 'mobile'
      ? 'phone'
      : 'pc';

  const [host, setHost] = useState<'pc' | 'phone'>('pc');
  const [scanningDevices, setScanningDevices] = useState(false);
  const [needsLabelPermission, setNeedsLabelPermission] = useState(false);

  // Low-latency Wi-Fi Audio Relay (Turned OFF by default, 40ms default jitter target)
  const [relayOn, setRelayOn] = useState(false);
  const [relaySource, setRelaySource] = useState<'phone' | 'pc'>('phone');
  const [relayLatencyMs, setRelayLatencyMs] = useState(40);
  const [relayRawStudio, setRelayRawStudio] = useState(true);
  const [relayStatus, setRelayStatus] = useState<'Off' | 'Connecting' | 'Live' | 'Error'>('Off');

  const relayPcRef = useRef<RTCPeerConnection | null>(null);
  const relayStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const relayLatencyRef = useRef(relayLatencyMs);
  relayLatencyRef.current = relayLatencyMs;

  const stopRelayLocal = useCallback((notifyPeer = false) => {
    try {
      relayPcRef.current?.close();
    } catch {
      // Ignore
    }
    relayPcRef.current = null;
    relayStreamRef.current?.getTracks().forEach((t) => t.stop());
    relayStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    setRelayOn(false);
    setRelayStatus('Off');
    if (notifyPeer) {
      session.sendWebRtcSignal({
        channel: 'audio_relay',
        signalType: 'stop',
        senderRole: resolvedRole === 'phone' ? 'mobile' : 'pc',
      });
    }
  }, [resolvedRole, session]);

  const applyReceiverLatency = useCallback((pc: RTCPeerConnection, ms: number) => {
    const sec = Math.max(0.01, ms / 1000);
    for (const rx of pc.getReceivers()) {
      const r = rx as RTCRtpReceiver & { playoutDelayHint?: number; jitterBufferTarget?: number };
      try {
        if ('playoutDelayHint' in r) r.playoutDelayHint = sec;
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = ms;
      } catch {
        // Ignore unsupported browser property
      }
    }
  }, []);

  const startRelaySender = useCallback(
    async (rawStudio: boolean) => {
      stopRelayLocal(false);
      setRelayOn(true);
      setRelayStatus('Connecting');
      try {
        let stream: MediaStream | null = null;
        if (resolvedRole === 'pc' && navigator.mediaDevices?.getDisplayMedia) {
          try {
            const disp = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: {
                echoCancellation: !rawStudio,
                noiseSuppression: !rawStudio,
                autoGainControl: !rawStudio,
              },
            });
            disp.getVideoTracks().forEach((t) => t.stop());
            if (disp.getAudioTracks().length > 0) {
              stream = new MediaStream(disp.getAudioTracks());
            }
          } catch {
            stream = null;
          }
        }
        if (!stream && navigator.mediaDevices?.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: !rawStudio,
              noiseSuppression: !rawStudio,
              autoGainControl: !rawStudio,
              channelCount: 2,
              sampleRate: 48000,
            },
          });
        }
        if (!stream) {
          setRelayStatus('Error');
          setRelayOn(false);
          return;
        }
        relayStreamRef.current = stream;
        const pc = new RTCPeerConnection({ iceServers: [] });
        relayPcRef.current = pc;
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            session.sendWebRtcSignal({
              channel: 'audio_relay',
              signalType: 'ice',
              candidate: e.candidate.toJSON(),
              senderRole: resolvedRole === 'phone' ? 'mobile' : 'pc',
            });
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') setRelayStatus('Live');
          else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setRelayStatus('Error');
          }
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        session.sendWebRtcSignal({
          channel: 'audio_relay',
          signalType: 'offer',
          sdp: offer,
          senderRole: resolvedRole === 'phone' ? 'mobile' : 'pc',
        });
      } catch {
        setRelayStatus('Error');
        setRelayOn(false);
      }
    },
    [resolvedRole, session, stopRelayLocal]
  );

  useEffect(() => {
    const unsub = session.subscribeWebRtc(async (sig) => {
      if (sig.channel !== 'audio_relay') return;
      const mySenderRole = resolvedRole === 'phone' ? 'mobile' : 'pc';
      if (sig.senderRole === mySenderRole) return;

      if (sig.signalType === 'stop') {
        stopRelayLocal(false);
        return;
      }
      if (sig.signalType === 'request') {
        let raw = relayRawStudio;
        if (sig.mediaTitle) {
          try {
            const parsed = JSON.parse(sig.mediaTitle) as { rawStudio?: boolean; latencyMs?: number };
            if (typeof parsed.rawStudio === 'boolean') raw = parsed.rawStudio;
          } catch {
            // Ignore
          }
        }
        setRelaySource(resolvedRole);
        void startRelaySender(raw);
        return;
      }
      if (sig.signalType === 'offer' && sig.sdp) {
        stopRelayLocal(false);
        setRelayOn(true);
        setRelayStatus('Connecting');
        const pc = new RTCPeerConnection({ iceServers: [] });
        relayPcRef.current = pc;
        pc.ontrack = (ev) => {
          const [remoteStream] = ev.streams;
          if (remoteAudioRef.current && remoteStream) {
            remoteAudioRef.current.srcObject = remoteStream;
            void remoteAudioRef.current.play().catch(() => {});
          }
          applyReceiverLatency(pc, relayLatencyRef.current);
          setRelayStatus('Live');
        };
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            session.sendWebRtcSignal({
              channel: 'audio_relay',
              signalType: 'ice',
              candidate: e.candidate.toJSON(),
              senderRole: mySenderRole,
            });
          }
        };
        await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        session.sendWebRtcSignal({
          channel: 'audio_relay',
          signalType: 'answer',
          sdp: answer,
          senderRole: mySenderRole,
        });
        return;
      }
      if (sig.signalType === 'answer' && sig.sdp && relayPcRef.current) {
        await relayPcRef.current.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        setRelayStatus('Live');
        return;
      }
      if (sig.signalType === 'ice' && sig.candidate && relayPcRef.current) {
        try {
          await relayPcRef.current.addIceCandidate(new RTCIceCandidate(sig.candidate));
        } catch {
          // Ignore stale ICE
        }
      }
    });
    return () => {
      unsub();
    };
  }, [applyReceiverLatency, relayRawStudio, resolvedRole, session, startRelaySender, stopRelayLocal]);

  useEffect(() => {
    if (relayPcRef.current) {
      applyReceiverLatency(relayPcRef.current, relayLatencyMs);
    }
  }, [applyReceiverLatency, relayLatencyMs]);

  useEffect(() => {
    return () => {
      stopRelayLocal(false);
    };
  }, [stopRelayLocal]);

  const toggleRelay = () => {
    if (relayOn) {
      stopRelayLocal(true);
      return;
    }
    if (relaySource === resolvedRole) {
      void startRelaySender(relayRawStudio);
    } else {
      setRelayOn(true);
      setRelayStatus('Connecting');
      session.sendWebRtcSignal({
        channel: 'audio_relay',
        signalType: 'request',
        senderRole: resolvedRole === 'phone' ? 'mobile' : 'pc',
        mediaTitle: JSON.stringify({ latencyMs: relayLatencyMs, rawStudio: relayRawStudio }),
      });
    }
  };

  // Keep sync callback in a ref so useEffect NEVER loops infinitely when session state updates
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

  // Run device scan ONCE on mount — manual refresh triggers spin cleanly on click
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

      {/* Right Column: Real Detected PC / Phone Hardware Outputs & Microphones */}
      <div className="lg:col-span-5 grid grid-cols-1 gap-4">
        {/* Wi-Fi Low-Latency Audio Relay (Off by default, 40ms default vertical slider) */}
        <section className="surface-card rounded-2xl p-5 space-y-4">
          <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className={`w-4 h-4 ${relayOn ? 'text-[#EA580C]' : 'text-[var(--text-muted)]'}`} />
              <span className="text-xs font-semibold">Relay</span>
              <span className="text-[11px] text-[var(--text-muted)]">· {relayStatus}</span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={relayOn}
              aria-label="Toggle audio relay"
              onClick={toggleRelay}
              className={`relative inline-flex h-[24px] w-11 shrink-0 rounded-full transition-colors ${
                relayOn ? 'bg-[#EA580C]' : 'bg-zinc-500/30'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                  relayOn ? 'translate-x-[22px]' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="flex items-stretch gap-3">
            <div className="flex-1 space-y-3 min-w-0">
              {/* Direction Selector */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-input)]">
                <button
                  type="button"
                  data-snow-frost={relaySource === 'phone' ? 'tab' : undefined}
                  onClick={() => !relayOn && setRelaySource('phone')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                    relaySource === 'phone'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Phone → PC
                </button>
                <button
                  type="button"
                  data-snow-frost={relaySource === 'pc' ? 'tab' : undefined}
                  onClick={() => !relayOn && setRelaySource('pc')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                    relaySource === 'pc'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5" />
                  PC → Phone
                </button>
              </div>

              {/* Best Quality Options */}
              <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)] font-medium">Opus 48 kHz Wi-Fi</span>
                  <span className="font-mono text-[#FF9442] tabular-nums">{relayLatencyMs} ms</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRelayRawStudio((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 text-[11px] text-[var(--text-primary)] pt-1 border-t border-[var(--border-hairline)]"
                >
                  <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {relayRawStudio ? 'Studio Raw (Music / Low DSP)' : 'Voice Clean (Echo Cancel)'}
                  </span>
                  <span className="text-[10px] font-semibold text-[#FF9442]">
                    {relayRawStudio ? 'RAW' : 'VOICE'}
                  </span>
                </button>
              </div>
            </div>

            {/* Vertical Latency Slider (40ms default, 10–160ms) */}
            <VerticalControlPill
              value={Math.round(((relayLatencyMs - 10) / 150) * 100)}
              onChange={(pct) => setRelayLatencyMs(Math.round(10 + (pct / 100) * 150))}
              icon={<Gauge className="w-[17px] h-[17px]" strokeWidth={2} />}
              label={`Relay latency ${relayLatencyMs}ms`}
              heightClass="h-[118px] shrink-0"
            />
          </div>
        </section>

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
                      {dev.transport === 'Bluetooth' ? (
                        <Bluetooth className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                      ) : (
                        <Speaker className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
                      )}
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
    </div>
  );
};
