import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  Images,
  Laptop,
  Smartphone,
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
  const [deviceTab, setDeviceTab] = useState<'phone' | 'pc'>(
    selfRole === 'pc' ? 'phone' : 'pc'
  );
  const [activeFolder, setActiveFolder] = useState<string>('All');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const folderRef = useRef<HTMLInputElement | null>(null);

  const allPhotos = session.state?.gallery ?? [];

  const devicePhotos = useMemo(
    () => allPhotos.filter((p) => (p.deviceSource || 'phone') === deviceTab),
    [allPhotos, deviceTab]
  );

  const folders = useMemo(() => {
    const names = new Set<string>(['All']);
    for (const p of devicePhotos) {
      if (p.folder) names.add(p.folder);
    }
    return Array.from(names);
  }, [devicePhotos]);

  const visiblePhotos = useMemo(() => {
    if (activeFolder === 'All') return devicePhotos;
    return devicePhotos.filter((p) => p.folder === activeFolder);
  }, [devicePhotos, activeFolder]);

  useEffect(() => {
    if (!folders.includes(activeFolder)) {
      setActiveFolder('All');
    }
  }, [folders, activeFolder]);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((i) => (i === null ? null : (i + 1) % visiblePhotos.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((i) =>
          i === null ? null : (i - 1 + visiblePhotos.length) % visiblePhotos.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, visiblePhotos.length]);

  const handleUpload = async (files: FileList | null, fromFolderPicker = false) => {
    if (!files?.length) return;
    const myDevice: 'phone' | 'pc' = selfRole === 'mobile' ? 'phone' : 'pc';
    let count = 0;

    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) continue;
      if (count >= 20) break;
      count++;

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

      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const folderName =
        fromFolderPicker && relPath.includes('/')
          ? relPath.split('/')[0]
          : activeFolder !== 'All'
            ? activeFolder
            : myDevice === 'pc'
              ? 'Pictures'
              : 'Camera';

      const photo: GalleryPhoto = {
        id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        url: dataUrl,
        sizeBytes: file.size,
        width: dims.w,
        height: dims.h,
        capturedAt: file.lastModified || Date.now(),
        source: myDevice,
        deviceSource: myDevice,
        folder: folderName,
      };
      session.addGalleryPhoto(photo);
    }

    setDeviceTab(myDevice);
  };

  const activePhoto = lightboxIdx !== null ? visiblePhotos[lightboxIdx] : null;

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Top Bar: Phone <-> PC Bidirectional Switcher + Import Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#111114]">
          <button
            type="button"
            onClick={() => {
              setDeviceTab('phone');
              setActiveFolder('All');
            }}
            className={`h-8 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              deviceTab === 'phone' ? 'bg-[#1F1F27] text-white' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Phone Gallery
          </button>
          <button
            type="button"
            onClick={() => {
              setDeviceTab('pc');
              setActiveFolder('All');
            }}
            className={`h-8 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              deviceTab === 'pc' ? 'bg-[#1F1F27] text-white' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            PC Gallery
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files, false);
              e.target.value = '';
            }}
          />
          <input
            ref={folderRef}
            type="file"
            accept="image/*"
            multiple
            webkitdirectory=""
            className="hidden"
            onChange={(e) => {
              void handleUpload(e.target.files, true);
              e.target.value = '';
            }}
          />
          <RustButton variant="secondary" size="sm" onClick={() => folderRef.current?.click()}>
            <FolderOpen className="w-3.5 h-3.5" />
            Add Folder
          </RustButton>
          <RustButton variant="primary" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5" />
            Add Photos
          </RustButton>
        </div>
      </div>

      {/* Native Gallery Folder Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {folders.map((folder) => {
          const active = activeFolder === folder;
          const count =
            folder === 'All'
              ? devicePhotos.length
              : devicePhotos.filter((p) => p.folder === folder).length;
          return (
            <button
              key={folder}
              type="button"
              onClick={() => setActiveFolder(folder)}
              className={`h-8 px-3.5 rounded-xl text-xs font-medium flex items-center gap-2 shrink-0 transition-colors ${
                active
                  ? 'bg-[#EA580C] text-white'
                  : 'bg-[#111114] text-zinc-400 hover:text-white hover:bg-[#19191F]'
              }`}
            >
              <span>{folder}</span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  active ? 'text-white/80' : 'text-zinc-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Photo Grid or Quiet Empty Icon */}
      {visiblePhotos.length === 0 ? (
        <div className="min-h-[42vh] flex items-center justify-center select-none pointer-events-none">
          <Images className="w-12 h-12 text-zinc-700/35" strokeWidth={1.3} />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {visiblePhotos.map((photo, idx) => (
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

              <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-2">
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
      )}

      {activePhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/94 flex flex-col justify-between p-4 sm:p-6 animate-backdrop"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="flex items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-200 truncate">{activePhoto.name}</p>
              <p className="text-[10px] text-zinc-500">{activePhoto.folder}</p>
            </div>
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
              onClick={() =>
                setLightboxIdx((lightboxIdx - 1 + visiblePhotos.length) % visiblePhotos.length)
              }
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
              onClick={() => setLightboxIdx((lightboxIdx + 1) % visiblePhotos.length)}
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
