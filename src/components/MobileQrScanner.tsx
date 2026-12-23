import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { ArrowLeft, Camera, KeyRound, ScanLine } from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { useBackHandler } from '../hooks/useBackStack';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

interface MobileQrScannerProps {
  onPaired: (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => void;
  onClose?: () => void;
  promptHint?: string;
}

export const MobileQrScanner: React.FC<MobileQrScannerProps> = ({
  onPaired,
  onClose,
  promptHint,
}) => {
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'denied'>('starting');
  const [showCodeEntry, setShowCodeEntry] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [joining, setJoining] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useBackHandler(showCodeEntry, () => setShowCodeEntry(false));

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastDecodeTs = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('denied');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const vid = videoRef.current;
        if (vid) {
          vid.srcObject = stream;
          await vid.play().catch(() => {});
        }
        setCameraState('active');

        const scanFrame = (now: number) => {
          if (!active) return;
          if (now - lastDecodeTs >= 90) {
            lastDecodeTs = now;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth > 0) {
              // Downscale ultra-high-res phone feeds to max 720px for crisp, instant jsQR decoding
              const maxDim = 720;
              const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
              const w = Math.max(1, Math.round(v.videoWidth * scale));
              const h = Math.max(1, Math.round(v.videoHeight * scale));
              c.width = w;
              c.height = h;
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const img = ctx.getImageData(0, 0, w, h);
                const result = jsQR(img.data, img.width, img.height, {
                  inversionAttempts: 'attemptBoth',
                });
                if (result?.data) {
                  try {
                    const parsed = new URL(result.data);
                    const room = (parsed.searchParams.get('room') || '').toUpperCase();
                    const token = parsed.searchParams.get('token') || '';
                    const tab = (parsed.searchParams.get('tab') as WorkspaceTabId) || undefined;
                    if (room && token) {
                      active = false;
                      stream?.getTracks().forEach((t) => t.stop());
                      onPaired({ roomId: room, token, tab });
                      return;
                    }
                  } catch {
                    // Ignore non-pairing QR payloads and keep scanning
                  }
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };

        rafId = requestAnimationFrame(scanFrame);
      } catch {
        if (active) setCameraState('denied');
      }
    }

    void startCamera();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onPaired]);

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (!cleaned) return;
    setJoining(true);
    setCodeError('');
    try {
      const res = await fetch('/api/rooms/join-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleaned }),
      });
      if (!res.ok) {
        setCodeError('Code not found on your PC.');
        setJoining(false);
        return;
      }
      const data = (await res.json()) as { roomId: string; token: string };
      onPaired({ roomId: data.roomId, token: data.token });
    } catch {
      setCodeError('Unable to connect.');
      setJoining(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 h-dvh w-full bg-[#09090B] text-zinc-100 flex flex-col justify-between">
      {/* Slim Top Navbar */}
      <header className="bg-[#0C0C0F] border-b border-white/[0.06] shrink-0 mobile-status-safe-top">
        <div className="h-[54px] px-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : (
              <div className="pl-1">
                <BrandLogo size={28} />
              </div>
            )}
            <span className="text-sm font-semibold text-white">Scan PC QR</span>
          </div>

          <button
            type="button"
            onClick={() => setShowCodeEntry((v) => !v)}
            className="h-8 px-3 rounded-lg btn-specular text-xs font-medium text-zinc-200 flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
            {showCodeEntry ? 'Camera' : 'Code'}
          </button>
        </div>
      </header>

      {/* Center Live Viewfinder or Code Entry */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 py-6">
        {!showCodeEntry ? (
          <>
            <div className="relative w-full max-w-[300px] aspect-square rounded-2xl overflow-hidden bg-[#111114] border border-white/[0.08] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {/* Clean Minimal White Scan Frame */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-7">
                <span className="absolute top-0 left-0 w-7 h-7 rounded-tl-xl border-t-2 border-l-2 border-white/85" />
                <span className="absolute top-0 right-0 w-7 h-7 rounded-tr-xl border-t-2 border-r-2 border-white/85" />
                <span className="absolute bottom-0 left-0 w-7 h-7 rounded-bl-xl border-b-2 border-l-2 border-white/85" />
                <span className="absolute bottom-0 right-0 w-7 h-7 rounded-br-xl border-b-2 border-r-2 border-white/85" />
              </div>

              {cameraState !== 'active' && (
                <div className="px-6 text-center flex flex-col items-center gap-3">
                  {cameraState === 'starting' ? (
                    <ScanLine className="w-7 h-7 text-zinc-400" strokeWidth={1.6} />
                  ) : (
                    <Camera className="w-7 h-7 text-zinc-400" strokeWidth={1.6} />
                  )}
                  <p className="text-xs text-zinc-400">
                    {cameraState === 'starting'
                      ? 'Starting camera...'
                      : 'Camera unavailable'}
                  </p>
                  {cameraState === 'denied' && (
                    <RustButton
                      variant="primary"
                      size="sm"
                      onClick={() => setShowCodeEntry(true)}
                    >
                      Enter PC Code
                    </RustButton>
                  )}
                </div>
              )}
            </div>

            <p className="mt-5 text-sm font-medium text-white text-center">
              {promptHint || 'Point at the QR code on your PC'}
            </p>
            <p className="mt-1 text-xs text-zinc-500 text-center">
              Links over local Wi-Fi instantly
            </p>
          </>
        ) : (
          <form onSubmit={handleJoinCode} className="w-full max-w-xs space-y-3">
            <div className="text-center mb-4">
              <p className="text-sm font-semibold text-white">Enter PC Room Code</p>
              <p className="text-xs text-zinc-500 mt-1">Shown below the QR code on your desktop</p>
            </div>
            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="e.g. A7K9P2"
              autoComplete="off"
              autoFocus
              className="w-full h-12 px-4 rounded-xl bg-[#111114] border border-white/[0.08] text-center text-base font-mono tracking-[0.2em] text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
            />
            {codeError && <p className="text-xs text-red-400 text-center">{codeError}</p>}
            <RustButton
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              disabled={joining || !roomCode.trim()}
            >
              {joining ? 'Linking...' : 'Link PC'}
            </RustButton>
          </form>
        )}
      </main>

      <div className="h-4 shrink-0" />
    </div>
  );
};
