import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Snowflake, Video, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackStack';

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

  useBackHandler(open, onClose);

  useEffect(() => {
    if (!open) return;
    let active = true;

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

    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);

      // Frosted crystalline ice corners on camera lens
      const drawIce = (cx: number, cy: number, dx: number, dy: number) => {
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 92);
        g.addColorStop(0, 'rgba(220, 240, 255, 0.42)');
        g.addColorStop(0.6, 'rgba(200, 228, 255, 0.14)');
        g.addColorStop(1, 'rgba(200, 228, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(dx > 0 ? 0 : w - 92, dy > 0 ? 0 : h - 92, 92, 92);

        ctx.strokeStyle = 'rgba(235, 246, 255, 0.45)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = 0.25 + k * 0.32;
          const len = 42 + (k % 2) * 18;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + dx * Math.cos(ang) * len, cy + dy * Math.sin(ang) * len);
        }
        ctx.stroke();
      };
      drawIce(0, 0, 1, 1);
      drawIce(w, 0, -1, 1);
      drawIce(0, h, 1, -1);
      drawIce(w, h, -1, -1);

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
    const out = document.createElement('canvas');
    out.width = video.videoWidth;
    out.height = video.videoHeight;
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
      0.92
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
      <div className="relative w-full max-w-[400px] aspect-[3/4] rounded-[24px] overflow-hidden bg-zinc-950 shadow-2xl">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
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
            className="w-[68px] h-[68px] rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition-transform"
          >
            {mode === 'photo' ? (
              <span className="w-[54px] h-[54px] rounded-full bg-white flex items-center justify-center text-black">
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
            <RefreshCw className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
