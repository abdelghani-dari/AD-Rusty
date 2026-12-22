import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PictureInPicture2,
  Play,
  StopCircle,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface VideoPipViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const VideoPipView: React.FC<VideoPipViewProps> = ({ session, selfRole }) => {
  const [streaming, setStreaming] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [muted, setMuted] = useState(false);
  const [localVideoUrl, setLocalVideoUrl] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
    setReceiving(false);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  useEffect(() => {
    return session.subscribeWebRtc(async (signal) => {
      if (signal.channel !== 'pip') return;
      try {
        if (signal.signalType === 'stop') {
          cleanup();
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

  const startCast = async () => {
    cleanup();
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        session.pushToast('Screen capture unavailable on this browser', undefined, 'warning');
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
    } catch {
      // Cancelled
    }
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
      session.pushToast('Start or load a video first', undefined, 'warning');
    }
  };

  const hasVideo = streaming || receiving || Boolean(localVideoUrl);

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="relative w-full aspect-video rounded-3xl glass-panel overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          src={localVideoUrl || undefined}
          autoPlay
          playsInline
          muted={muted || streaming}
          controls={Boolean(localVideoUrl) && !streaming}
          className={`w-full h-full object-contain bg-black ${hasVideo ? 'block' : 'hidden'}`}
        />

        {!hasVideo && (
          <div className="flex flex-col items-center gap-4 px-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EA580C]/15 flex items-center justify-center text-[#FF8A3D]">
              <PictureInPicture2 className="w-6 h-6" />
            </div>
            <p className="text-sm text-zinc-300">
              {selfRole === 'mobile'
                ? 'Waiting for PC video stream...'
                : 'Stream any browser video directly to Phone PiP'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {selfRole === 'pc' && (
                <RustButton variant="primary" size="md" onClick={() => void startCast()}>
                  <Play className="w-4 h-4" />
                  Cast Tab Video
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
              <RustButton variant="glass" size="md" onClick={() => fileRef.current?.click()}>
                <Upload className="w-4 h-4 text-[#FF8A3D]" />
                Local Video
              </RustButton>
            </div>
          </div>
        )}
      </div>

      {/* Minimal Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <RustButton variant="glass" size="md" onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX className="w-4 h-4 text-[#FF8A3D]" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Unmute' : 'Audio'}
          </RustButton>

          <RustButton variant="glass" size="md" onClick={() => void togglePiP()}>
            <PictureInPicture2 className="w-4 h-4 text-[#FF8A3D]" />
            Pop Out PiP
          </RustButton>
        </div>

        {streaming ? (
          <RustButton variant="danger" size="md" onClick={stopCast}>
            <StopCircle className="w-4 h-4" />
            Stop
          </RustButton>
        ) : (
          selfRole === 'pc' &&
          hasVideo && (
            <RustButton variant="primary" size="md" onClick={() => void startCast()}>
              <Play className="w-4 h-4" />
              Cast Tab
            </RustButton>
          )
        )}
      </div>
    </div>
  );
};
