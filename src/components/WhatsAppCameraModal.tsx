import React, { useEffect, useRef, useState } from 'react';
import { Camera, Snowflake, SwitchCamera, Video, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';
import { ArcSpinner } from './CustomIcons';

interface WhatsAppCameraModalProps {
  open: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => void;
  onFallbackNativeCamera: () => void;
}

interface CamFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  alpha: number;
  phase: number;
}

/**
 * WhatsApp-style in-app Camera viewfinder:
 * - Rounded 3:4 aspect ratio viewfinder
 * - Live Snow & Frozen Ice corner filter toggle (baked into captured photos)
 * - Photo & Video recording modes + Front/Rear camera flip
 */
export const WhatsAppCameraModal: React.FC<WhatsAppCameraModalProps> = ({
  open,
  onClose,
  onCaptureFile,
  onFallbackNativeCamera,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [snowFilter, setSnowFilter] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [videoReady, setVideoReady] = useState(false);

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) {
      setVideoReady(false);
      return;
    }
    let active = true;
    setVideoReady(false);

    async function startCamera() {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (!navigator.mediaDevices?.getUserMedia) {
        onClose();
        onFallbackNativeCamera();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 1706 } },
          audio: mode === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      } catch {
        if (active) {
          onClose();
          onFallbackNativeCamera();
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setRecording(false);
    };
  }, [open, facing, mode, onClose, onFallbackNativeCamera]);

  useEffect(() => {
    if (!recording) {
      setRecSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Live Snow & Frozen Ice preview overlay canvas
  useEffect(() => {
    if (!open || !snowFilter) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 360;
    const h = 480;
    canvas.width = w;
    canvas.height = h;

    const flakes: CamFlake[] = Array.from({ length: 42 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1 + Math.random() * 2.2,
      vy: 0.7 + Math.random() * 1.4,
      alpha: 0.35 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
    }));

    // Deterministic per-corner micro-speckles for realistic frozen lens filter
    const cornerSeeds = [101, 203, 307, 409];
    const randFor = (s: number) => {
      let v = s;
      return () => {
        v = (Math.imul(1664525, v) + 1013904223) >>> 0;
        return v / 4294967296;
      };
    };

    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);

      // Realistic organic micro-speckle & hairline rim frost on camera corners
      const corners: Array<[number, number, number, number]> = [
        [0, 0, 1, 1],
        [w, 0, -1, 1],
        [w, h, -1, -1],
        [0, h, 1, -1],
      ];
      for (let c = 0; c < corners.length; c++) {
        const [cx, cy, dx, dy] = corners[c];
        const r = randFor(cornerSeeds[c]);
        const weight = 0.5 + r() * 0.65;
        const spread = 56 + r() * 38;
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, spread);
        g.addColorStop(0, `rgba(225, 242, 255, ${(0.34 * weight).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(205, 232, 255, ${(0.12 * weight).toFixed(3)})`);
        g.addColorStop(1, 'rgba(205, 232, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(dx > 0 ? 0 : w - spread, dy > 0 ? 0 : h - spread, spread, spread);

        for (let i = 0; i < 34; i++) {
          const dist = Math.pow(r(), 1.65) * spread;
          const ang = r() * (Math.PI * 0.5);
          const px = cx + dx * Math.cos(ang) * dist;
          const py = cy + dy * Math.sin(ang) * dist;
          const size = 0.6 + r() * 1.1;
          const a = (0.28 + r() * 0.55) * (1 - dist / spread) * weight;
          ctx.fillStyle = `rgba(235, 248, 255, ${a.toFixed(3)})`;
          ctx.fillRect(px, py, size, size);
        }

        ctx.strokeStyle = `rgba(235, 248, 255, ${(0.28 * weight).toFixed(3)})`;
        ctx.lineWidth = 0.45;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = 0.14 + r() * 1.2;
          const len = 12 + r() * (spread * 0.42);
          const sx = cx + dx * r() * 6;
          const sy = cy + dy * r() * 6;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + dx * Math.cos(ang) * len, sy + dy * Math.sin(ang) * len);
        }
        ctx.stroke();
      }

      for (const f of flakes) {
        f.phase += 0.03;
        f.x += Math.sin(f.phase) * 0.4;
        f.y += f.vy;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha.toFixed(2)})`;
        ctx.fill();
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [open, snowFilter]);

  if (!open) return null;

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const maxDim = 1440;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const out = document.createElement('canvas');
    out.width = Math.round(video.videoWidth * scale);
    out.height = Math.round(video.videoHeight * scale);
    const ctx = out.getContext('2d');
    if (!ctx) return;

    if (facing === 'user') {
      ctx.translate(out.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, out.width, out.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    if (snowFilter && canvasRef.current) {
      ctx.drawImage(canvasRef.current, 0, 0, out.width, out.height);
    }

    out.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
        onCaptureFile(file);
        onClose();
      },
      'image/jpeg',
      0.85
    );
  };

  const toggleVideoRecord = () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') return;
    chunksRef.current = [];
    const mr = new MediaRecorder(stream);
    recorderRef.current = mr;
    mr.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    mr.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      if (blob.size > 0) {
        const file = new File([blob], `video-${Date.now()}.webm`, { type: 'video/webm' });
        onCaptureFile(file);
        onClose();
      }
    };
    mr.start();
    setRecording(true);
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col items-center justify-center p-4 select-none">
      {/* Compact Top Bar */}
      <div className="w-full max-w-[400px] flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close camera"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
        >
          <X className="w-5 h-5" />
        </button>

        {recording && (
          <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-mono font-semibold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            {Math.floor(recSeconds / 60)}:{String(recSeconds % 60).padStart(2, '0')}
          </span>
        )}

        <button
          type="button"
          onClick={() => setSnowFilter((s) => !s)}
          aria-label="Toggle Snow & Ice Filter"
          className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
            snowFilter
              ? 'bg-[#38BDF8]/25 text-[#BAE6FD] ring-1 ring-[#38BDF8]/60'
              : 'bg-white/10 text-zinc-200 hover:bg-white/20'
          }`}
        >
          <Snowflake className="w-4 h-4" />
          Snow
        </button>
      </div>

      {/* WhatsApp-aspect 3:4 Viewfinder */}
      <div className="relative w-full max-w-[400px] aspect-[3/4] rounded-[24px] overflow-hidden bg-black shadow-2xl">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedData={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          } ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
        {!videoReady && (
          <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/[0.06] flex items-center justify-center">
              <Camera className="w-6 h-6 text-white/55" />
            </div>
            <ArcSpinner size={20} className="text-[#EA580C]" />
          </div>
        )}
        {snowFilter && (
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />
        )}
      </div>

      {/* Bottom WhatsApp-style Shutter & Mode Strip */}
      <div className="w-full max-w-[400px] mt-4 space-y-3">
        <div className="flex items-center justify-center gap-5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => !recording && setMode('photo')}
            className={mode === 'photo' ? 'text-[#FF9442]' : 'text-zinc-400'}
          >
            PHOTO
          </button>
          <button
            type="button"
            onClick={() => !recording && setMode('video')}
            className={mode === 'video' ? 'text-[#FF9442]' : 'text-zinc-400'}
          >
            VIDEO
          </button>
        </div>

        <div className="flex items-center justify-around">
          <div className="w-11 h-11" />
          <button
            type="button"
            aria-label={mode === 'photo' ? 'Take photo' : 'Record video'}
            onClick={() => (mode === 'photo' ? capturePhoto() : toggleVideoRecord())}
            className={`w-[68px] h-[68px] rounded-full border-4 flex items-center justify-center active:scale-95 transition-transform ${
              mode === 'photo' ? 'border-[#EA580C]/85' : 'border-white'
            }`}
          >
            {mode === 'photo' ? (
              <span className="w-[54px] h-[54px] rounded-full bg-gradient-to-br from-[#FF7A33] to-[#EA580C] flex items-center justify-center text-white shadow-[0_0_20px_rgba(234,88,12,0.45)]">
                <Camera className="w-5 h-5" />
              </span>
            ) : (
              <span
                className={`transition-all flex items-center justify-center ${
                  recording
                    ? 'w-7 h-7 rounded-lg bg-red-500'
                    : 'w-[54px] h-[54px] rounded-full bg-red-500 text-white'
                }`}
              >
                {!recording && <Video className="w-5 h-5" />}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label="Flip camera"
            onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
            className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
