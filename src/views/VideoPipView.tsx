import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import { ArcSpinner } from '../components/CustomIcons';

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
    <div className="max-w-4xl mx-auto space-y-4 select-none">
      {selfRole === 'pc' && incomingPhoneRequest && !streaming && (
        <div className="surface-card rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[#EA580C] flex items-center justify-center shrink-0">
              <Tv className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold">Phone requested Video PiP</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Pick a playing tab or video window to cast live
              </p>
            </div>
          </div>
          <RustButton variant="primary" size="sm" onClick={() => void startCast()}>
            <Play className="w-3.5 h-3.5" />
            Pick Video Tab
          </RustButton>
        </div>
      )}

      {/* Responsive Stage: Roomy vertical card on mobile idle (zero cramming/overflow), 16:9 when playing */}
      <div
        onClick={() => {
          if (isFullscreen) setShowHud((v) => !v);
        }}
        className={
          isFullscreen
            ? 'fixed inset-0 z-[70] bg-black flex items-center justify-center overflow-hidden'
            : hasVideo
              ? 'relative w-full aspect-video rounded-[20px] surface-card overflow-hidden flex items-center justify-center bg-black'
              : 'relative w-full min-h-[250px] sm:aspect-video rounded-[20px] surface-card overflow-hidden flex items-center justify-center'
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
          className={`bg-black object-contain transition-transform duration-200 w-full h-full ${
            hasVideo ? 'block' : 'hidden'
          }`}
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
              className={`w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center ${
                muted ? 'text-[#FF853D]' : 'text-white'
              }`}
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
              className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {!hasVideo && (
          <div className="w-full max-w-sm mx-auto flex flex-col items-center justify-center gap-4 px-5 py-7 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
              {requestingFromPc ? (
                <ArcSpinner size={24} />
              ) : (
                <PictureInPicture2 className="w-6 h-6" strokeWidth={1.7} />
              )}
            </div>

            <div className="space-y-1">
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                {selfRole === 'mobile'
                  ? requestingFromPc
                    ? 'Waiting for PC tab'
                    : 'Watch PC Video in PiP'
                  : 'Cast Video Tab to Phone'}
              </p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {selfRole === 'mobile'
                  ? 'Stream any playing PC tab in floating PiP'
                  : 'Share a single browser tab or video window'}
              </p>
            </div>

            <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 pt-1">
              {selfRole === 'mobile' ? (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={requestPcVideoFromPhone}
                  disabled={requestingFromPc}
                  className="w-full sm:w-auto"
                >
                  {requestingFromPc ? (
                    <ArcSpinner size={15} />
                  ) : (
                    <Tv className="w-4 h-4" />
                  )}
                  {requestingFromPc ? 'Waiting for PC' : 'Watch PC Video'}
                </RustButton>
              ) : (
                <RustButton
                  variant="primary"
                  size="md"
                  onClick={() => void startCast()}
                  className="w-full sm:w-auto"
                >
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
              <RustButton
                variant="secondary"
                size="md"
                onClick={() => fileRef.current?.click()}
                className="w-full sm:w-auto"
              >
                <Upload className="w-4 h-4" />
                Local Video
              </RustButton>
            </div>
          </div>
        )}
      </div>

      {/* Clean Responsive Player Controls Bar */}
      <div className="surface-card rounded-[16px] p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RustButton variant="secondary" size="sm" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-3.5 h-3.5 text-[#EA580C]" /> : <Volume2 className="w-3.5 h-3.5" />}
            {muted ? 'Unmute' : 'Audio'}
          </RustButton>

          {hasVideo && (
            <RustButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setShowHud(true);
                setIsFullscreen(true);
              }}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Fullscreen
            </RustButton>
          )}

          <RustButton variant="secondary" size="sm" onClick={() => void togglePiP()}>
            <PictureInPicture2 className="w-3.5 h-3.5" />
            Pop Out PiP
          </RustButton>
        </div>

        {streaming || receiving ? (
          <RustButton variant="danger" size="sm" onClick={stopCast}>
            <StopCircle className="w-3.5 h-3.5" />
            Stop
          </RustButton>
        ) : (
          selfRole === 'pc' &&
          hasVideo && (
            <RustButton variant="secondary" size="sm" onClick={() => void startCast()}>
              <Play className="w-3.5 h-3.5" />
              Switch Tab
            </RustButton>
          )
        )}
      </div>
    </div>
  );
};
