import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { ArrowLeft, Camera, KeyRound, ScanLine, Settings, ShieldAlert } from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { useBackHandler } from '../hooks/useBackStack';
import {
  getPermissionStatuses,
  getSavedLastServerOrigin,
  hasAndroidPermissionBridge,
  isNativeCapacitorRuntime,
  openNativeAppSettings,
  requestSinglePermission,
  sanitizeServerOrigin,
  saveLastServerOrigin,
  type PermissionStatus,
} from '../lib/nativePermissions';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

interface MobileQrScannerProps {
  onPaired: (creds: {
    roomId: string;
    token: string;
    tab?: WorkspaceTabId;
    serverOrigin?: string;
  }) => void;
  onClose?: () => void;
  promptHint?: string;
}

export const MobileQrScanner: React.FC<MobileQrScannerProps> = ({
  onPaired,
  onClose,
  promptHint,
}) => {
  const isNativeApk = isNativeCapacitorRuntime();
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'denied'>('starting');
  const [cameraPermStatus, setCameraPermStatus] = useState<PermissionStatus>('prompt');
  const [retryCounter, setRetryCounter] = useState(0);
  const [showCodeEntry, setShowCodeEntry] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [pcHostInput, setPcHostInput] = useState(() => getSavedLastServerOrigin());
  const [codeError, setCodeError] = useState('');
  const [joining, setJoining] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onPairedRef = useRef(onPaired);
  onPairedRef.current = onPaired;
  const cameraStateRef = useRef(cameraState);
  cameraStateRef.current = cameraState;

  useBackHandler(showCodeEntry, () => setShowCodeEntry(false));

  // Automatically retry camera ONLY if it was previously denied and permission is now granted
  useEffect(() => {
    const onPermsChanged = () => {
      void getPermissionStatuses().then((map) => {
        setCameraPermStatus(map.camera);
        if (map.camera === 'granted' && cameraStateRef.current === 'denied') {
          setRetryCounter((c) => c + 1);
        }
      });
    };
    window.addEventListener('ad-rusty-permissions-changed', onPermsChanged);
    window.addEventListener('focus', onPermsChanged);
    return () => {
      window.removeEventListener('ad-rusty-permissions-changed', onPermsChanged);
      window.removeEventListener('focus', onPermsChanged);
    };
  }, []);

  useEffect(() => {
    if (showCodeEntry) return;
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastDecodeTs = 0;

    async function startCamera() {
      setCameraState('starting');

      // On Android APK, explicitly ensure runtime CAMERA permission is granted BEFORE opening WebView camera
      if (hasAndroidPermissionBridge()) {
        const perm = await requestSinglePermission('camera');
        if (!active) return;
        setCameraPermStatus(perm);
        if (perm !== 'granted') {
          setCameraState('denied');
          return;
        }
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        if (active) setCameraState('denied');
        return;
      }

      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to default camera if rear-facing constraints fail on some Android devices
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const vid = videoRef.current;
        if (vid) {
          vid.srcObject = stream;
          await vid.play().catch(() => {});
        }
        setCameraPermStatus('granted');
        setCameraState('active');

        const scanFrame = (now: number) => {
          if (!active) return;
          if (now - lastDecodeTs >= 90) {
            lastDecodeTs = now;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth > 0) {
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
                    const scannedOrigin = sanitizeServerOrigin(parsed.origin);
                    if (room && token) {
                      active = false;
                      stream?.getTracks().forEach((t) => t.stop());
                      if (scannedOrigin) {
                        saveLastServerOrigin(scannedOrigin);
                      }
                      if (navigator.vibrate) navigator.vibrate(14);
                      onPairedRef.current({
                        roomId: room,
                        token,
                        tab,
                        serverOrigin: isNativeApk ? scannedOrigin : undefined,
                      });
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
        if (active) {
          const map = await getPermissionStatuses();
          setCameraPermStatus(map.camera === 'granted' ? 'denied' : map.camera);
          setCameraState('denied');
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [isNativeApk, retryCounter, showCodeEntry]);

  const handleRequestCameraAccess = useCallback(async () => {
    if (cameraPermStatus === 'permanently_denied' && hasAndroidPermissionBridge()) {
      openNativeAppSettings();
      return;
    }
    const status = await requestSinglePermission('camera');
    setCameraPermStatus(status);
    if (status === 'granted') {
      setRetryCounter((c) => c + 1);
    }
  }, [cameraPermStatus]);

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (!cleaned) return;
    setJoining(true);
    setCodeError('');

    let targetOrigin = '';
    if (isNativeApk) {
      targetOrigin = sanitizeServerOrigin(pcHostInput || getSavedLastServerOrigin());
      if (!targetOrigin) {
        setCodeError('Enter your PC Wi-Fi address (e.g. 192.168.1.10:47321) or scan the PC QR once.');
        setJoining(false);
        return;
      }
      saveLastServerOrigin(targetOrigin);
    }

    try {
      const res = await fetch(`${targetOrigin}/api/rooms/join-code`, {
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
      onPaired({
        roomId: data.roomId,
        token: data.token,
        serverOrigin: isNativeApk ? targetOrigin : undefined,
      });
    } catch {
      setCodeError('Unable to reach PC on Wi-Fi. Check the address or scan the QR.');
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
                <div className="px-6 text-center flex flex-col items-center gap-3 z-10">
                  {cameraState === 'starting' ? (
                    <ScanLine className="w-7 h-7 text-zinc-400 animate-pulse" strokeWidth={1.6} />
                  ) : (
                    <ShieldAlert className="w-7 h-7 text-[#EA580C]" strokeWidth={1.7} />
                  )}
                  <p className="text-xs font-medium text-zinc-200">
                    {cameraState === 'starting'
                      ? 'Opening camera...'
                      : cameraPermStatus === 'permanently_denied'
                        ? 'Camera blocked in Android Settings'
                        : 'Camera permission required'}
                  </p>
                  {cameraState === 'denied' && (
                    <div className="flex flex-col items-center gap-2 w-full">
                      <RustButton
                        variant="primary"
                        size="sm"
                        onClick={() => void handleRequestCameraAccess()}
                      >
                        {cameraPermStatus === 'permanently_denied' ? (
                          <>
                            <Settings className="w-3.5 h-3.5" />
                            Open App Settings
                          </>
                        ) : (
                          <>
                            <Camera className="w-3.5 h-3.5" />
                            Allow Camera Access
                          </>
                        )}
                      </RustButton>
                      <button
                        type="button"
                        onClick={() => setShowCodeEntry(true)}
                        className="text-[11.5px] text-zinc-400 hover:text-white underline underline-offset-2 pt-0.5"
                      >
                        Enter PC Code instead
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <p className="mt-5 text-sm font-medium text-white text-center">
              {promptHint || 'Point at the QR code on your PC'}
            </p>
            <p className="mt-1 text-xs text-zinc-500 text-center">
              Links directly over your local Wi-Fi
            </p>
          </>
        ) : (
          <form onSubmit={handleJoinCode} className="w-full max-w-xs space-y-3">
            <div className="text-center mb-4">
              <p className="text-sm font-semibold text-white">Enter PC Room Code</p>
              <p className="text-xs text-zinc-500 mt-1">Shown below the QR code on your desktop</p>
            </div>
            {isNativeApk && (
              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400">PC Wi-Fi Address</label>
                <input
                  type="text"
                  value={pcHostInput}
                  onChange={(e) => setPcHostInput(e.target.value)}
                  placeholder="http://192.168.1.10:47321"
                  autoComplete="off"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#111114] border border-white/[0.08] text-center text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
                />
              </div>
            )}
            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="e.g. A7K9P2B4C1"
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
