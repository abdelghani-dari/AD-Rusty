import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Circle,
  PictureInPicture2,
  Play,
  Radio,
  Square,
  StopCircle,
  Terminal,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole, WebRtcChannel } from '../types/rusty';

interface MirrorPipViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const MirrorPipView: React.FC<MirrorPipViewProps> = ({ session, selfRole }) => {
  const [mode, setMode] = useState<WebRtcChannel>('pip');
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [muted, setMuted] = useState(false);
  const [streamStatus, setStreamStatus] = useState('Idle');
  const [localVideoUrl, setLocalVideoUrl] = useState<string | null>(null);
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupRtc = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreaming(false);
    setReceiving(false);
    setStreamStatus('Idle');
  }, []);

  useEffect(() => {
    return () => {
      cleanupRtc();
    };
  }, [cleanupRtc]);

  // Listen to remote touch/nav control signals from PC while mirroring on Phone
  useEffect(() => {
    return session.subscribeMirrorControl((ev) => {
      if (ev.kind === 'tap' && typeof ev.xRatio === 'number' && typeof ev.yRatio === 'number') {
        setTapDot({ x: ev.xRatio * 100, y: ev.yRatio * 100 });
        window.setTimeout(() => setTapDot(null), 320);
      } else if (ev.kind === 'nav' && ev.navAction) {
        session.pushToast(`Remote key · ${ev.navAction.toUpperCase()}`, 'Received from PC', 'accent');
      }
    });
  }, [session]);

  // Listen to WebRTC signaling over the paired WebSocket room
  useEffect(() => {
    return session.subscribeWebRtc(async (signal) => {
      if (signal.channel !== mode) return;

      try {
        if (signal.signalType === 'stop') {
          cleanupRtc();
          return;
        }

        if (signal.signalType === 'offer' && signal.sdp) {
          cleanupRtc();
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;

          pc.onicecandidate = (e) => {
            if (e.candidate) {
              session.sendWebRtcSignal({
                channel: mode,
                signalType: 'ice',
                candidate: e.candidate.toJSON(),
                senderRole: selfRole,
              });
            }
          };

          pc.ontrack = (e) => {
            const [remoteStream] = e.streams;
            if (videoRef.current && remoteStream) {
              videoRef.current.srcObject = remoteStream;
              void videoRef.current.play().catch(() => {});
              setReceiving(true);
              setStreamStatus(mode === 'pip' ? 'Receiving PC Video PiP' : 'Live Phone Mirror + Audio');
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          session.sendWebRtcSignal({
            channel: mode,
            signalType: 'answer',
            sdp: answer,
            senderRole: selfRole,
          });
        } else if (signal.signalType === 'answer' && signal.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          setStreamStatus('Peer connected · Streaming live');
        } else if (signal.signalType === 'ice' && signal.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        setStreamStatus('Connection interrupted');
      }
    });
  }, [session, mode, selfRole, cleanupRtc]);

  const startBroadcast = async (useCameraFallback = false) => {
    cleanupRtc();
    try {
      let stream: MediaStream;
      if (!useCameraFallback && navigator.mediaDevices?.getDisplayMedia) {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 } },
          audio: true,
        });
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: true,
        });
      }

      localStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        session.sendWebRtcSignal({ channel: mode, signalType: 'stop', senderRole: selfRole });
        cleanupRtc();
      });

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          session.sendWebRtcSignal({
            channel: mode,
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: selfRole,
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      session.sendWebRtcSignal({
        channel: mode,
        signalType: 'offer',
        sdp: offer,
        senderRole: selfRole,
      });

      setStreaming(true);
      setStreamStatus(
        mode === 'pip'
          ? 'Broadcasting PC tab/video to Phone PiP'
          : 'Broadcasting live screen + audio to PC'
      );
    } catch {
      session.pushToast('Capture cancelled or unavailable', 'Grant screen or media permission to stream', 'warning');
    }
  };

  const stopBroadcast = () => {
    session.sendWebRtcSignal({ channel: mode, signalType: 'stop', senderRole: selfRole });
    cleanupRtc();
  };

  const handlePopOutPiP = async () => {
    const vid = videoRef.current;
    if (!vid) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof vid.requestPictureInPicture === 'function') {
        await vid.requestPictureInPicture();
      } else {
        session.pushToast('Picture-in-Picture', 'Use fullscreen video player on this browser', 'neutral');
      }
    } catch {
      session.pushToast('Start or load a video first', 'PiP requires an active video stream', 'warning');
    }
  };

  const handlePickLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLocalVideoUrl(url);
    setStreamStatus(`Loaded ${file.name} · Ready for PiP`);
    e.target.value = '';
  };

  const handleMirrorTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'mirror') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    setTapDot({ x: xRatio * 100, y: yRatio * 100 });
    window.setTimeout(() => setTapDot(null), 260);
    session.sendMirrorControl({
      kind: 'tap',
      xRatio: Number(xRatio.toFixed(3)),
      yRatio: Number(yRatio.toFixed(3)),
      timestamp: Date.now(),
    });
  };

  const sendNav = (navAction: 'back' | 'home' | 'recents') => {
    session.sendMirrorControl({ kind: 'nav', navAction, timestamp: Date.now() });
    session.pushToast(`Sent ${navAction} to Phone`, 'scrcpy remote control', 'accent');
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Mode Selector + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#121215] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              cleanupRtc();
              setMode('pip');
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              mode === 'pip'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
            PC Video PiP
          </button>
          <button
            type="button"
            onClick={() => {
              cleanupRtc();
              setMode('mirror');
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              mode === 'mirror'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Phone Mirror + Audio
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {mode === 'mirror' && selfRole === 'pc' && (
            <button
              type="button"
              onClick={session.triggerNativeScrcpy}
              className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5 text-[#FF7A33]" />
              Native scrcpy + sndcpy
            </button>
          )}

          {streaming ? (
            <button
              type="button"
              onClick={stopBroadcast}
              className="h-9 px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-xs font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <StopCircle className="w-4 h-4" />
              Stop Stream
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startBroadcast(false)}
              className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center gap-2 transition-all whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {mode === 'pip'
                ? 'Cast Browser Video / Tab'
                : selfRole === 'mobile'
                  ? 'Share Phone Screen + Audio'
                  : 'Start Live Capture'}
            </button>
          )}
        </div>
      </div>

      {/* Main Viewport Stage */}
      <section className="rounded-2xl bg-[#121215] border border-white/[0.07] p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <p className="text-xs text-zinc-400">
            {mode === 'pip'
              ? 'Pull a playing Chrome tab or local video directly into a floating Picture-in-Picture window on your phone.'
              : 'Live WebRTC screen & audio mirror with remote touch input and native wireless scrcpy support.'}
          </p>
          <span className="text-xs font-mono text-zinc-400 whitespace-nowrap">{streamStatus}</span>
        </div>

        <div
          onClick={handleMirrorTap}
          className={`relative w-full aspect-video max-h-[480px] rounded-xl bg-[#09090B] border border-white/[0.06] overflow-hidden flex items-center justify-center ${
            mode === 'mirror' ? 'cursor-pointer' : ''
          }`}
        >
          <video
            ref={videoRef}
            src={localVideoUrl || undefined}
            autoPlay
            playsInline
            muted={muted || streaming}
            controls={Boolean(localVideoUrl) && !streaming}
            className={`w-full h-full object-contain ${
              streaming || receiving || localVideoUrl ? 'block' : 'hidden'
            }`}
          />

          {!streaming && !receiving && !localVideoUrl && (
            <div className="text-center px-6 py-12 max-w-md">
              <p className="text-sm font-semibold text-zinc-200">
                {mode === 'pip' ? 'Ready to extract PC video to PiP' : 'Ready for real-time Phone Mirror'}
              </p>
              <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                {mode === 'pip'
                  ? 'Click Cast Browser Video / Tab on your PC to stream directly over WebRTC, or pick a local video clip to test Picture-in-Picture right now.'
                  : 'Open Mirror & PiP on your paired phone to broadcast its screen & audio here, or trigger native scrcpy via the Windows Bridge.'}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {mode === 'pip' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void startBroadcast(false)}
                      className="h-9 px-4 rounded-xl bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors"
                    >
                      Share Chrome Tab Video
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="video/*"
                      onChange={handlePickLocalVideo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Load Local Video
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startBroadcast(true)}
                    className="h-9 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                  >
                    Test Camera + Audio Stream
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live tap ripple on Mirror viewport */}
          {tapDot && (
            <span
              style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full border-2 border-[#FF7A33] bg-[#EA580C]/25"
            />
          )}
        </div>

        {/* Bottom Viewport Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="h-9 px-3.5 rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-colors"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-[#FF7A33]" /> : <Volume2 className="w-3.5 h-3.5" />}
              {muted ? 'Unmute Audio' : 'Audio On'}
            </button>

            <button
              type="button"
              onClick={() => void handlePopOutPiP()}
              className="h-9 px-3.5 rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-colors"
            >
              <PictureInPicture2 className="w-3.5 h-3.5 text-[#FF7A33]" />
              Pop Out PiP
            </button>
          </div>

          {mode === 'mirror' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sendNav('back')}
                aria-label="Android Back"
                className="h-9 px-3.5 rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => sendNav('home')}
                aria-label="Android Home"
                className="h-9 px-3.5 rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
              >
                <Circle className="w-3.5 h-3.5" />
                Home
              </button>
              <button
                type="button"
                onClick={() => sendNav('recents')}
                aria-label="Android Recents"
                className="h-9 px-3.5 rounded-xl bg-[#18181D] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
              >
                <Square className="w-3.5 h-3.5" />
                Recents
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
