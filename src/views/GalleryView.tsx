import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { GalleryPhoto, PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';

interface GalleryViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
}

export const GalleryView: React.FC<GalleryViewProps> = ({ session, selfRole }) => {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const photos = session.state?.gallery ?? [];

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') setLightboxIdx((i) => (i === null ? null : (i + 1) % photos.length));
      if (e.key === 'ArrowLeft') setLightboxIdx((i) => (i === null ? null : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, photos.length]);

  const handleUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) continue;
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

  const activePhoto = lightboxIdx !== null ? photos[lightboxIdx] : null;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-mono tabular-nums text-zinc-500">
          {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
        </span>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files);
              e.target.value = '';
            }}
          />
          <RustButton variant="primary" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5" />
            {selfRole === 'mobile' ? 'Share Photos' : 'Add Photos'}
          </RustButton>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {photos.map((photo, idx) => (
          <div
            key={photo.id}
            className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#111114]"
          >
            <button
              type="button"
              onClick={() => setLightboxIdx(idx)}
              className="w-full h-full block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            >
              <img
                src={photo.url}
                alt={photo.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </button>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-2">
              <span className="text-[11px] text-white truncate">{photo.name}</span>
              <div className="pointer-events-auto flex items-center gap-1 shrink-0">
                <a
                  href={photo.url}
                  download={photo.name}
                  aria-label={`Download ${photo.name}`}
                  className="w-7 h-7 rounded-lg bg-black/60 hover:bg-[#EA580C] text-white flex items-center justify-center transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => session.removeGalleryPhoto(photo.id)}
                  aria-label={`Remove ${photo.name}`}
                  className="w-7 h-7 rounded-lg bg-black/60 hover:bg-red-500/80 text-white flex items-center justify-center transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {activePhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/94 flex flex-col justify-between p-4 sm:p-6 animate-backdrop"
          onClick={() => setLightboxIdx(null)}
        >
          <div className="flex items-center justify-between gap-3" onClick={(e) => e.stopPropagation()}>
            <span className="text-xs font-medium text-zinc-200 truncate">{activePhoto.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={activePhoto.url}
                download={activePhoto.name}
                className="btn-primary-rust h-9 px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </a>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl btn-specular text-white flex items-center justify-center"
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
              onClick={() => setLightboxIdx((lightboxIdx - 1 + photos.length) % photos.length)}
              aria-label="Previous"
              className="absolute left-2 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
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
              aria-label="Next"
              className="absolute right-2 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
