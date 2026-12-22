import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Download, KeyRound, ScanLine } from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

interface MobileQrScannerProps {
  onPaired: (creds: { roomId: string; token: string; tab?: WorkspaceTabId }) => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

export const MobileQrScanner: React.FC<MobileQrScannerProps> = ({
  onPaired,
  canInstallPwa,
  onInstallPwa,
}) => {
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'denied'>('starting');
  const [showCodeEntry, setShowCodeEntry] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [joining, setJoining] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('denied');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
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

        const scanFrame = () => {
          if (!active) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const img = ctx.getImageData(0, 0, c.width, c.height);
              const result = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'dontInvert',
              });
              if (result?.data) {
                try {
                  const parsed = new URL(result.data);
                  const room = (parsed.searchParams.get('room') || '').toUpperCase();
                  const token = parsed.searchParams.get('token') || '';
                  const tab = (parsed.searchParams.get('tab') as WorkspaceTabId) || 'drop';
                  if (room && token) {
                    active = false;
                    stream?.getTracks().forEach((t) => t.stop());
                    onPaired({ roomId: room, token, tab });
                    return;
                  }
                } catch {
                  // Not a valid pairing URL; continue scanning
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
      onPaired({ roomId: data.roomId, token: data.token, tab: 'drop' });
    } catch {
      setCodeError('Unable to connect.');
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#08080A] rust-ambient-bg text-zinc-100 flex flex-col justify-between p-5 safe-area-inset">
      {/* Minimal Top Brand */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={32} />
          <span className="font-display font-bold text-base tracking-tight text-white">
            AD Rusty
          </span>
        </div>

        {canInstallPwa && onInstallPwa && (
          <RustButton variant="glass" size="sm" onClick={onInstallPwa}>
            <Download className="w-3.5 h-3.5 text-[#FF8A3D]" />
            Install
          </RustButton>
        )}
      </header>

      {/* Center Live Camera QR Viewfinder */}
      <main className="my-auto py-6 flex flex-col items-center justify-center w-full max-w-sm mx-auto">
        <div className="relative w-full aspect-square max-w-[300px] rounded-3xl overflow-hidden glass-panel flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Brilliant Dark-Orange Corner Scanner Reticle */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-6">
            <span className="absolute top-0 left-0 w-9 h-9 rounded-tl-2xl border-t-[2.5px] border-l-[2.5px] border-[#FF7A33] shadow-[0_0_16px_rgba(255,122,51,0.5)]" />
            <span className="absolute top-0 right-0 w-9 h-9 rounded-tr-2xl border-t-[2.5px] border-r-[2.5px] border-[#EA580C]" />
            <span className="absolute bottom-0 left-0 w-9 h-9 rounded-bl-2xl border-b-[2.5px] border-l-[2.5px] border-[#EA580C]" />
            <span className="absolute bottom-0 right-0 w-9 h-9 rounded-br-2xl border-b-[2.5px] border-r-[2.5px] border-[#9A3412]" />
          </div>

          {cameraState !== 'active' && (
            <div className="px-6 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#EA580C]/15 flex items-center justify-center text-[#FF8A3D]">
                {cameraState === 'starting' ? (
                  <ScanLine className="w-5 h-5" />
                ) : (
                  <Camera className="w-5 h-5" />
                )}
              </div>
              <p className="text-sm font-medium text-zinc-200">
                {cameraState === 'starting'
                  ? 'Opening camera...'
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

        <h1 className="mt-6 text-lg font-semibold text-white text-center">
          Scan PC QR Code
        </h1>

        {showCodeEntry ? (
          <form onSubmit={handleJoinCode} className="mt-5 w-full space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="PC Room Code"
                autoComplete="off"
                className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-white/[0.05] text-sm font-mono tracking-wider text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF7A33]/60"
              />
              <RustButton type="submit" variant="primary" size="md" disabled={joining || !roomCode.trim()}>
                Link
              </RustButton>
            </div>
            {codeError && <p className="text-xs text-red-400 text-center">{codeError}</p>}
          </form>
        ) : (
          <div className="mt-5">
            <RustButton
              variant="glass"
              size="md"
              onClick={() => setShowCodeEntry(true)}
            >
              <KeyRound className="w-4 h-4 text-[#FF8A3D]" />
              Enter Room Code
            </RustButton>
          </div>
        )}
      </main>

      <div className="h-4" />
    </div>
  );
};
