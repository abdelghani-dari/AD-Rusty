import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Play,
  RotateCw,
  StopCircle,
  Tv,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { useBackHandler } from '../hooks/useBackStack';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface VideoPipViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  autoStartCapture?: boolean;
  onAutoStartHandled?: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const VideoPipView: React.FC<VideoPipViewProps> = ({
  session,
  selfRole,
  autoStartCapture = false,
  onAutoStartHandled,
}) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [requestingFromPc, setRequestingFromPc] = useState(false);
  const [incomingPhoneRequest, setIncomingPhoneRequest] = useState(false);
  const [muted, setMuted] = useState(false);
  const [localVideoUrl, setLocalVideoUrl] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [showHud, setShowHud] = useState(true);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Hardware Back exits fullscreen player cleanly before navigating back
  useBackHandler(isFullscreen, () => {
    setIsFullscreen(false);
    setRotated(false);
  });

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
    setReceiving(false);
    setRequestingFromPc(false);
    setIncomingPhoneRequest(false);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const startCast = useCallback(async () => {
    cleanup();
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        session.pushToast('Browser tab capture unavailable here', undefined, 'warning');
        return;
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 60 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        session.sendWebRtcSignal({ channel: 'pip', signalType: 'stop', senderRole: selfRole });
        cleanup();
      });
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          session.sendWebRtcSignal({
            channel: 'pip',
            signalType: 'ice',
            candidate: e.candidate.toJSON(),
            senderRole: selfRole,
          });
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      session.sendWebRtcSignal({
        channel: 'pip',
        signalType: 'offer',
        sdp: offer,
        senderRole: selfRole,
      });
      setStreaming(true);
      setIncomingPhoneRequest(false);
    } catch {
      // Cancelled by user
    }
  }, [cleanup, selfRole, session]);

  useEffect(() => {
    if (autoStartCapture && selfRole === 'pc') {
      onAutoStartHandled?.();
      void startCast();
    }
  }, [autoStartCapture, onAutoStartHandled, selfRole, startCast]);

  useEffect(() => {
    return session.subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'pip') return;
      try {
        if (signal.signalType === 'stop') {
          cleanup();
          return;
        }
        if (signal.signalType === 'request' && selfRole === 'pc') {
          setIncomingPhoneRequest(true);
          return;
        }
        if (signal.signalType === 'offer' && signal.sdp) {
          cleanup();
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;
          pc.onicecandidate = (e) => {
            if (e.candidate) {
              session.sendWebRtcSignal({
                channel: 'pip',
                signalType: 'ice',
                candidate: e.candidate.toJSON(),
                senderRole: selfRole,
              });
            }
          };
          pc.ontrack = (e) => {
            const [remote] = e.streams;
            if (videoRef.current && remote) {
              videoRef.current.srcObject = remote;
              void videoRef.current.play().catch(() => {});
              setReceiving(true);
              setRequestingFromPc(false);
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          session.sendWebRtcSignal({
            channel: 'pip',
            signalType: 'answer',
            sdp: answer,
            senderRole: selfRole,
          });
        } else if (signal.signalType === 'answer' && signal.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        } else if (signal.signalType === 'ice' && signal.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // Ignore transient ICE states
      }
    });
  }, [session, selfRole, cleanup]);

  const requestPcVideoFromPhone = () => {
    setRequestingFromPc(true);
    session.sendWebRtcSignal({ channel: 'pip', signalType: 'request', senderRole: 'mobile' });
  };

  const stopCast = () => {
    session.sendWebRtcSignal({ channel: 'pip', signalType: 'stop', senderRole: selfRole });
    cleanup();
  };

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture();
      }
    } catch {
      session.pushToast('Start a video stream first', undefined, 'warning');
    }
  };

  const hasVideo = streaming || receiving || Boolean(localVideoUrl);

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {selfRole === 'pc' && incomingPhoneRequest && !streaming && (
        <div className="surface-card rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EA580C]/16 text-[#EA580C] flex items-center justify-center shrink-0">
              <Tv className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold">Phone requested PC Video PiP</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Pick just the playing browser tab or video window—keep working normally on your PC.
              </p>
            </div>
          </div>
          <RustButton variant="primary" size="sm" onClick={() => void startCast()}>
            <Play className="w-3.5 h-3.5" />
            Pick Video Tab
          </RustButton>
        </div>
      )}

      {/* Video Stage (supports dedicated Fullscreen + Landscape Rotate) */}
      <div
        onClick={() => {
          if (isFullscreen) setShowHud((v) => !v);
        }}
        className={
          isFullscreen
            ? 'fixed inset-0 z-[70] bg-black flex items-center justify-center overflow-hidden'
            : 'relative w-full aspect-video rounded-2xl surface-card overflow-hidden flex items-center justify-center'
        }
      >
        <video
          ref={videoRef}
          src={localVideoUrl || undefined}
          autoPlay
          playsInline
          muted={muted || streaming}
          controls={Boolean(localVideoUrl) && !streaming}
          style={
            isFullscreen && rotated
              ? {
                  width: '100dvh',
                  height: '100dvw',
                  transform: 'rotate(90deg)',
                  maxWidth: 'none',
                  maxHeight: 'none',
                }
              : undefined
          }
          className={`bg-black object-contain transition-transform duration-200 ${
            isFullscreen ? 'w-full h-full' : 'w-full h-full'
          } ${hasVideo ? 'block' : 'hidden'}`}
        />

        {/* Floating Fullscreen Controls */}
        {isFullscreen && showHud && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 px-3 py-2 rounded-full bg-black/75 backdrop-blur-md"
          >
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setRotated((r) => !r)}
              aria-label="Rotate screen"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void togglePiP()}
              aria-label="Pop out PiP"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsFullscreen(false);
                setRotated(false);
              }}
              aria-label="Exit fullscreen"
              className="w-10 h-10 rounded-full bg-[#EA580C] text-white flex items-center justify-center"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {!hasVideo && (
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            {requestingFromPc ? (
              <Loader2 className="w-8 h-8 animate-spin opacity-50" />
            ) : (
              <PictureInPicture2 className="w-8 h-8 text-[var(--text-muted)]" strokeWidth={1.6} />
            )}
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-semibold">
                {selfRole === 'mobile'
                  ? requestingFromPc
                    ? 'Waiting for PC tab selection...'
                    : 'Watch a PC Video in PiP'
                  : 'Cast Only a Video Tab to Phone PiP'}
              </p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {selfRole === 'mobile'
                  ? 'Streams only the playing video tab from your PC so you can keep working on desktop uninterrupted.'
                  : 'Select a playing browser tab or video window—your phone plays it fullscreen or in floating PiP.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {selfRole === 'mobile' ? (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={requestPcVideoFromPhone}
                  disabled={requestingFromPc}
                >
                  <Tv className="w-4 h-4" />
                  {requestingFromPc ? 'Request Sent...' : 'Watch PC Video in PiP'}
                </RustButton>
              ) : (
                <RustButton variant="primary" size="md" onClick={() => void startCast()}>
                  <Play className="w-4 h-4" />
                  Pick Video Tab
                </RustButton>
              )}

              <input
                ref={fileRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setLocalVideoUrl(URL.createObjectURL(f));
                  e.target.value = '';
                }}
              />
              <RustButton variant="secondary" size="md" onClick={() => fileRef.current?.click()}>
                <Upload className="w-4 h-4" />
                Local Video
              </RustButton>
            </div>
          </div>
        )}
      </div>

      {/* Player Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <RustButton variant="secondary" size="md" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Unmute' : 'Audio'}
          </RustButton>

          {hasVideo && (
            <RustButton
              variant="secondary"
              size="md"
              onClick={() => {
                setShowHud(true);
                setIsFullscreen(true);
              }}
            >
              <Maximize2 className="w-4 h-4" />
              Fullscreen
            </RustButton>
          )}

          <RustButton variant="secondary" size="md" onClick={() => void togglePiP()}>
            <PictureInPicture2 className="w-4 h-4" />
            Pop Out PiP
          </RustButton>
        </div>

        {streaming || receiving ? (
          <RustButton variant="danger" size="md" onClick={stopCast}>
            <StopCircle className="w-4 h-4" />
            Stop
          </RustButton>
        ) : (
          selfRole === 'pc' &&
          hasVideo && (
            <RustButton variant="primary" size="md" onClick={() => void startCast()}>
              <Play className="w-4 h-4" />
              Pick Video Tab
            </RustButton>
          )
        )}
      </div>
    </div>
  );
};
