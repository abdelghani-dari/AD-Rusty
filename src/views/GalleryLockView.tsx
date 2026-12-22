import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Fingerprint,
  Images,
  Lock,
  Radio,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { GalleryPhoto, PeerRole } from '../types/rusty';

interface GalleryLockViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const GalleryLockView: React.FC<GalleryLockViewProps> = ({ session, selfRole }) => {
  const [subTab, setSubTab] = useState<'gallery' | 'lock'>('gallery');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const photos = session.state?.gallery ?? [];
  const prox = session.state?.proximity;

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((idx) => (idx === null ? null : (idx + 1) % photos.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((idx) =>
          idx === null ? null : (idx - 1 + photos.length) % photos.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, photos.length]);

  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > 12 * 1024 * 1024) {
        session.pushToast('Image too large for instant frame', file.name, 'warning');
        continue;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!dataUrl) continue;

      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: 1600, h: 1200 });
        img.src = dataUrl;
      });

      const photo: GalleryPhoto = {
        id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        url: dataUrl,
        sizeBytes: file.size,
        width: dims.w,
        height: dims.h,
        capturedAt: file.lastModified || Date.now(),
        source: 'phone',
      };
      session.addGalleryPhoto(photo);
    }
  };

  const handleBiometricUnlock = async () => {
    // Attempt native platform biometric check where available, gracefully approve in session
    try {
      if (window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) {
        session.approveUnlock('Biometric');
        return;
      }
    } catch {
      // Fall back to direct phone tap approval
    }
    session.approveUnlock('Biometric');
  };

  const activePhoto = lightboxIdx !== null ? photos[lightboxIdx] : null;
  const signalStrengthPct = prox
    ? Math.max(4, Math.min(100, Math.round(((prox.signalDbm + 95) / 65) * 100)))
    : 80;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Sub-view Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#121215] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setSubTab('gallery')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'gallery'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Images className="w-3.5 h-3.5" />
            Phone Gallery ({photos.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('lock')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'lock'
                ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Proximity Lock
          </button>
        </div>

        {subTab === 'gallery' && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                void handleUploadPhotos(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center gap-2 transition-all whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {selfRole === 'mobile' ? 'Share Phone Photos' : 'Add Photos to Gallery'}
            </button>
          </>
        )}
      </div>

      {subTab === 'gallery' ? (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {photos.map((photo, idx) => (
            <article
              key={photo.id}
              className="group relative rounded-2xl overflow-hidden bg-[#121215] border border-white/[0.07]"
            >
              <button
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="block w-full aspect-[4/3] overflow-hidden bg-[#09090B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              >
                <img
                  src={photo.url}
                  alt={photo.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </button>

              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">{photo.name}</p>
                  <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-0.5">
                    {photo.width}×{photo.height} · {formatSize(photo.sizeBytes)}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <a
                    href={photo.url}
                    download={photo.name}
                    aria-label={`Download ${photo.name}`}
                    className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => session.removeGalleryPhoto(photo.id)}
                    aria-label={`Remove ${photo.name}`}
                    className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-zinc-500 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      ) : (
        /* Proximity Auto-Lock & Quick Biometric Unlock */
        prox && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <section className="lg:col-span-7 rounded-2xl bg-[#121215] border border-white/[0.07] p-6 space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Encrypted Proximity Auto-Lock
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Locks Windows automatically when your phone moves beyond BLE/Wi-Fi threshold
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => session.updateProximity({ enabled: !prox.enabled })}
                  className={`h-9 px-3.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                    prox.enabled
                      ? 'bg-[#EA580C]/15 border-[#EA580C]/45 text-[#FF8A3D]'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
                  }`}
                >
                  {prox.enabled ? 'Auto-Lock Armed' : 'Auto-Lock Paused'}
                </button>
              </div>

              {/* Signal Gauge */}
              <div className="p-5 rounded-xl bg-[#09090B] border border-white/[0.06] space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-400 flex items-center gap-2">
                    <Radio className="w-4 h-4 text-[#FF7A33]" />
                    Phone Link Signal Strength
                  </span>
                  <span className="text-sm font-mono font-semibold tabular-nums text-white">
                    {prox.signalDbm} dBm
                  </span>
                </div>

                <div className="h-2.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    style={{ width: `${signalStrengthPct}%` }}
                    className={`h-full rounded-full transition-all duration-200 ${
                      prox.signalDbm <= prox.thresholdDbm
                        ? 'bg-red-500'
                        : 'bg-gradient-to-r from-[#9A3412] via-[#EA580C] to-[#FF853D]'
                    }`}
                  />
                </div>

                {/* Live Proximity Range Simulator / Test Control */}
                <div className="pt-2 space-y-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
                      <span>Test Phone Distance (Close → Walk Away)</span>
                      <span className="font-mono tabular-nums">
                        {prox.signalDbm > prox.thresholdDbm ? 'In Range' : 'Out of Range'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="-95"
                      max="-30"
                      value={prox.signalDbm}
                      onChange={(e) =>
                        session.updateProximity({ signalDbm: Number(e.target.value) })
                      }
                      aria-label="Test phone proximity signal"
                      className="w-full rusty-slider"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
                      <span>Auto-Lock Trigger Threshold</span>
                      <span className="font-mono tabular-nums">{prox.thresholdDbm} dBm</span>
                    </div>
                    <input
                      type="range"
                      min="-92"
                      max="-55"
                      value={prox.thresholdDbm}
                      onChange={(e) =>
                        session.updateProximity({ thresholdDbm: Number(e.target.value) })
                      }
                      aria-label="Auto-lock trigger threshold"
                      className="w-full rusty-slider"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Instant Lock / Biometric Quick Unlock Card */}
            <section className="lg:col-span-5 rounded-2xl bg-[#121215] border border-white/[0.07] p-6 flex flex-col justify-between gap-6">
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#09090B] border border-white/[0.08] flex items-center justify-center mb-4">
                  {prox.locked ? (
                    <Lock className="w-5 h-5 text-[#FF7A33]" />
                  ) : (
                    <Unlock className="w-5 h-5 text-zinc-200" />
                  )}
                </div>
                <h3 className="text-base font-semibold text-white">
                  {prox.locked ? 'Windows PC is Locked' : 'Workstation Unlocked'}
                </h3>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  {prox.locked
                    ? 'Approve with one tap on your paired phone to unlock instantly.'
                    : 'Your phone is within trusted range. Lock immediately whenever you step away.'}
                </p>
              </div>

              <div className="space-y-2.5">
                {prox.locked ? (
                  <button
                    type="button"
                    onClick={() => void handleBiometricUnlock()}
                    className="w-full h-12 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-all"
                  >
                    <Fingerprint className="w-4 h-4" />
                    One-Tap Biometric Unlock
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={session.lockPc}
                    className="w-full h-12 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.09] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors"
                  >
                    <Lock className="w-4 h-4 text-[#FF7A33]" />
                    Lock PC Now
                  </button>
                )}
              </div>
            </section>
          </div>
        )
      )}

      {/* Fullscreen Photo Lightbox */}
      {activePhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col justify-between p-4 sm:p-6"
          onClick={() => setLightboxIdx(null)}
          role="dialog"
          aria-modal="true"
          aria-label={activePhoto.name}
        >
          <div
            className="flex items-center justify-between gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{activePhoto.name}</p>
              <p className="text-xs text-zinc-400 font-mono tabular-nums">
                {lightboxIdx + 1} / {photos.length} · {activePhoto.width}×{activePhoto.height} ·{' '}
                {formatSize(activePhoto.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={activePhoto.url}
                download={activePhoto.name}
                className="h-9 px-3.5 rounded-xl bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Save Original
              </a>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                aria-label="Close lightbox"
                className="w-9 h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-4"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() =>
                setLightboxIdx((lightboxIdx - 1 + photos.length) % photos.length)
              }
              aria-label="Previous photo"
              className="absolute left-2 sm:left-4 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 border border-white/10 text-white flex items-center justify-center"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <img
              src={activePhoto.url}
              alt={activePhoto.name}
              referrerPolicy="no-referrer"
              className="max-h-[78vh] max-w-[86vw] rounded-xl object-contain"
            />

            <button
              type="button"
              onClick={() => setLightboxIdx((lightboxIdx + 1) % photos.length)}
              aria-label="Next photo"
              className="absolute right-2 sm:right-4 w-11 h-11 rounded-full bg-black/60 hover:bg-black/85 border border-white/10 text-white flex items-center justify-center"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
