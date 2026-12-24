import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  File as FileIcon,
  FileAudio,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Images,
  Laptop,
  Search,
  Smartphone,
  Unlink2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole, RemoteFileEntry } from '../types/rusty';
import { GALLERY_FILTER_SENTINEL, useRemoteFiles } from '../hooks/useRemoteFiles';
import { useBackHandler } from '../hooks/useBackStack';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';
import { ArcSpinner, RefreshArcIcon } from '../components/CustomIcons';
import { ZoomableMediaStage } from '../components/ZoomableMediaStage';

interface GalleryViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  menuOpen?: boolean;
  onCloseMenu?: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime24(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  menuOpen = false,
  onCloseMenu,
}) => {
  const {
    peerRole,
    peerLabel,
    selfLabel,
    remoteAccessStatus,
    remoteRootName,
    remoteDirPath,
    remoteEntries,
    remoteLoading,
    sharedRootName,
    sharedItemCount,
    thumbCache,
    fullCache,
    loadingFilePath,
    pickLocalFolder,
    revokeLocalShare,
    requestRemoteAccess,
    requestRemoteList,
    requestRemoteFile,
  } = useRemoteFiles();

  const [scopeTab, setScopeTab] = useState<'remote' | 'shared'>('remote');
  const [viewFilter, setViewFilter] = useState<'all' | 'gallery'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxEntry, setLightboxEntry] = useState<RemoteFileEntry | null>(null);
  const [savedPaths, setSavedPaths] = useState<Record<string, boolean>>({});
  const [downloadingPaths, setDownloadingPaths] = useState<Record<string, boolean>>({});

  // Hardware Back button closes fullscreen media lightbox cleanly
  useBackHandler(Boolean(lightboxEntry), () => setLightboxEntry(null));

  const triggerDownload = (entry: RemoteFileEntry) => {
    setDownloadingPaths((prev) => ({ ...prev, [entry.path]: true }));
    requestRemoteFile(entry, false, true);
    window.setTimeout(() => {
      setDownloadingPaths((prev) => ({ ...prev, [entry.path]: false }));
      setSavedPaths((prev) => ({ ...prev, [entry.path]: true }));
      window.setTimeout(() => {
        setSavedPaths((prev) => ({ ...prev, [entry.path]: false }));
      }, 1800);
    }, fullCache[entry.path] ? 380 : 750);
  };

  const visibleRemoteEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return remoteEntries.filter((entry) => {
      if (viewFilter === 'gallery' && entry.mediaKind !== 'image' && entry.mediaKind !== 'video') {
        return false;
      }
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [remoteEntries, searchQuery, viewFilter]);

  useEffect(() => {
    if (remoteAccessStatus !== 'granted' || scopeTab !== 'remote') return;
    const mediaCandidates = visibleRemoteEntries
      .filter((e) => e.kind === 'file' && (e.mediaKind === 'image' || e.mediaKind === 'video'))
      .slice(0, 60);
    mediaCandidates.forEach((entry, idx) => {
      if (thumbCache[entry.path]) return;
      window.setTimeout(() => {
        requestRemoteFile(entry, true, false);
      }, idx * 24);
    });
  }, [remoteAccessStatus, requestRemoteFile, scopeTab, thumbCache, visibleRemoteEntries]);

  const mediaEntries = useMemo(
    () =>
      visibleRemoteEntries.filter(
        (e) => e.kind === 'file' && (e.mediaKind === 'image' || e.mediaKind === 'video')
      ),
    [visibleRemoteEntries]
  );

  const handleToggleViewFilter = (next: 'all' | 'gallery') => {
    setViewFilter(next);
    if (remoteAccessStatus === 'granted') {
      requestRemoteList(next === 'gallery' ? GALLERY_FILTER_SENTINEL : remoteDirPath);
    }
  };

  const openEntry = (entry: RemoteFileEntry) => {
    if (entry.kind === 'directory') {
      setViewFilter('all');
      requestRemoteList(entry.path);
      return;
    }
    if (entry.mediaKind === 'image' || entry.mediaKind === 'video') {
      setLightboxEntry(entry);
      if (!fullCache[entry.path]) {
        requestRemoteFile(entry, false, false);
      }
      return;
    }
    requestRemoteFile(entry, false, true);
  };

  const lightboxIndex = lightboxEntry
    ? mediaEntries.findIndex((m) => m.path === lightboxEntry.path)
    : -1;

  const stepLightbox = (delta: number) => {
    if (mediaEntries.length === 0 || lightboxIndex === -1) return;
    const nextIdx = (lightboxIndex + delta + mediaEntries.length) % mediaEntries.length;
    const next = mediaEntries[nextIdx];
    if (!next) return;
    setLightboxEntry(next);
    if (!fullCache[next.path]) {
      requestRemoteFile(next, false, false);
    }
  };

  useEffect(() => {
    if (!lightboxEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxEntry(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
    const next = mediaEntries[(lightboxIndex + delta + mediaEntries.length) % mediaEntries.length];
    setLightboxEntry(next);
    if (!fullCache[next.path]) {
      requestRemoteFile(next, false, false);
    }
  };

  const breadcrumbs = useMemo(() => {
    if (!remoteDirPath) return [];
    const parts = remoteDirPath.split('/').filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [remoteDirPath]);

  const activeLightboxMedia = lightboxEntry ? fullCache[lightboxEntry.path] : null;
  const activeLightboxThumb = lightboxEntry ? thumbCache[lightboxEntry.path] : null;

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-4">
      {/* Top Scope Switcher + Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-1 rounded-[14px] bg-[var(--bg-input)]">
          <button
            type="button"
            onClick={() => setScopeTab('remote')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'remote'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {peerRole === 'pc' ? (
              <Laptop className={`w-3.5 h-3.5 ${scopeTab === 'remote' ? 'text-[#EA580C]' : ''}`} />
            ) : (
              <Smartphone className={`w-3.5 h-3.5 ${scopeTab === 'remote' ? 'text-[#EA580C]' : ''}`} />
            )}
            {peerLabel} Files
          </button>
          <button
            type="button"
            onClick={() => setScopeTab('shared')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'shared'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FolderOpen className={`w-3.5 h-3.5 ${scopeTab === 'shared' ? 'text-[#EA580C]' : ''}`} />
            Shared by Me
          </button>
        </div>

        {scopeTab === 'remote' && remoteAccessStatus === 'granted' && (
          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-[12px] bg-[var(--bg-input)]">
              <button
                type="button"
                onClick={() => handleToggleViewFilter('all')}
                className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors ${
                  viewFilter === 'all'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Folder className={`w-3.5 h-3.5 ${viewFilter === 'all' ? 'text-[#EA580C]' : ''}`} />
                All Files
              </button>
              <button
                type="button"
                onClick={() => handleToggleViewFilter('gallery')}
                className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors ${
                  viewFilter === 'gallery'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Images
                  className={`w-3.5 h-3.5 ${viewFilter === 'gallery' ? 'text-[#EA580C]' : ''}`}
                />
                Gallery
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                requestRemoteList(
                  viewFilter === 'gallery' ? GALLERY_FILTER_SENTINEL : remoteDirPath
                )
              }
              aria-label="Refresh folder"
              className="w-9 h-9 rounded-[11px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)]"
            >
              <RefreshArcIcon size={14} spinning={remoteLoading} />
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Remote Peer Explorer */}
      {scopeTab === 'remote' ? (
        remoteAccessStatus !== 'granted' ? (
          <div className="surface-card rounded-[22px] p-7 sm:p-10 flex flex-col items-center text-center gap-4">
            <div className="w-14 h-14 rounded-[18px] bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)]">
              {remoteAccessStatus === 'requesting' ? (
                <ArcSpinner size={24} className="opacity-65" />
              ) : (
                <FolderOpen className="w-6 h-6" />
              )}
            </div>

            <div className="max-w-sm space-y-1.5">
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {remoteAccessStatus === 'requesting'
                  ? `Waiting for ${peerLabel} Approval`
                  : remoteAccessStatus === 'denied'
                    ? `${peerLabel} Declined Access`
                    : remoteAccessStatus === 'revoked'
                      ? `${peerLabel} Unlinked Folder`
                      : `Browse ${peerLabel} Files Live`}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {remoteAccessStatus === 'requesting'
                  ? `A popup appeared on your ${peerLabel}—accept and pick any folder to stay linked until revoked.`
                  : `Send a live access request to your ${peerLabel}. Files stream on demand with zero cloud upload.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <RustButton
                variant="primary"
                size="md"
                onClick={requestRemoteAccess}
                disabled={remoteAccessStatus === 'requesting'}
              >
                {remoteAccessStatus === 'requesting' ? (
                  <ArcSpinner size={15} />
                ) : (
                  <FolderOpen className="w-4 h-4" />
                )}
                {remoteAccessStatus === 'requesting'
                  ? 'Waiting'
                  : `Request ${peerLabel} Access`}
              </RustButton>

              <RustButton
                variant="secondary"
                size="md"
                onClick={() => void pickLocalFolder()}
              >
                <FolderPlus className="w-4 h-4" />
                Share My {selfLabel} Folder
              </RustButton>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Breadcrumb & Search Bar */}
            <div className="surface-card rounded-[16px] p-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
                {remoteDirPath && viewFilter === 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = remoteDirPath.includes('/')
                        ? remoteDirPath.slice(0, remoteDirPath.lastIndexOf('/'))
                        : '';
                      requestRemoteList(parent);
                    }}
                    aria-label="Go up one folder"
                    className="w-8 h-8 rounded-[10px] bg-[var(--bg-subtle)] hover:brightness-110 flex items-center justify-center text-[var(--text-primary)] shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setViewFilter('all');
                    requestRemoteList('');
                  }}
                  className="h-8 px-2.5 rounded-[9px] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
                >
                  {remoteRootName}
                </button>

                {viewFilter === 'all' &&
                  breadcrumbs.map((crumb) => (
                    <React.Fragment key={crumb.path}>
                      <span className="text-[var(--text-muted)] text-xs">/</span>
                      <button
                        type="button"
                        onClick={() => requestRemoteList(crumb.path)}
                        className="h-8 px-2 rounded-[9px] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  ))}

                {viewFilter === 'gallery' && (
                  <span className="text-[11px] font-medium text-[#EA580C] px-1">
                    · Media Gallery
                  </span>
                )}
              </div>

              <div className="relative w-full sm:w-52">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter files..."
                  className="w-full h-8 pl-8 pr-3 rounded-[10px] bg-[var(--bg-input)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
            </div>

            {remoteLoading ? (
              <div className="min-h-[34vh] flex items-center justify-center">
                <ArcSpinner size={24} className="opacity-50" />
              </div>
            ) : visibleRemoteEntries.length === 0 ? (
              <div className="min-h-[34vh] flex flex-col items-center justify-center gap-2 select-none">
                <Images className="w-10 h-10 text-zinc-600/40" strokeWidth={1.3} />
                <p className="text-xs text-[var(--text-muted)]">
                  {viewFilter === 'gallery' ? 'No photos or videos found' : 'Folder is empty'}
                </p>
              </div>
            ) : viewFilter === 'gallery' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {visibleRemoteEntries.map((entry) => {
                  const thumb = thumbCache[entry.path] || fullCache[entry.path]?.dataUrl;
                  const isBusy = loadingFilePath === entry.path;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => openEntry(entry)}
                      className="group relative aspect-square rounded-[16px] overflow-hidden bg-[var(--bg-surface)] text-left focus-visible:outline-none"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={entry.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] bg-white/[0.04] animate-pulse">
                          {entry.mediaKind === 'video' ? (
                            <Film className="w-7 h-7 opacity-60" />
                          ) : (
                            <ImageIcon className="w-7 h-7 opacity-60" />
                          )}
                          <span className="text-[10.5px] px-2 truncate max-w-full opacity-70">
                            {entry.name}
                          </span>
                        </div>
                      )}

                      {entry.mediaKind === 'video' && (
                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/65 text-[10px] font-semibold text-white">
                          Video
                        </span>
                      )}

                      {isBusy && (
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          <ArcSpinner size={20} className="text-white" />
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/75 via-black/25 to-transparent">
                        <p className="text-[11px] font-medium text-white truncate">{entry.name}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="surface-card rounded-[18px] divide-y divide-[var(--border-hairline)] overflow-hidden">
                {visibleRemoteEntries.map((entry) => {
                  const thumb = thumbCache[entry.path];
                  const isBusy = loadingFilePath === entry.path;
                  return (
                    <div
                      key={entry.path}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openEntry(entry)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        {entry.kind === 'directory' ? (
                          <span className="w-10 h-10 rounded-[11px] bg-[#EA580C]/15 text-[#EA580C] flex items-center justify-center shrink-0">
                            <Folder className="w-4.5 h-4.5" />
                          </span>
                        ) : thumb ? (
                          <img
                            src={thumb}
                            alt={entry.name}
                            className="w-10 h-10 rounded-[11px] object-cover shrink-0 bg-black/30"
                          />
                        ) : (
                          <span className="w-10 h-10 rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center shrink-0">
                            {entry.mediaKind === 'image' ? (
                              <ImageIcon className="w-4.5 h-4.5" />
                            ) : entry.mediaKind === 'video' ? (
                              <Film className="w-4.5 h-4.5" />
                            ) : entry.mediaKind === 'audio' ? (
                              <FileAudio className="w-4.5 h-4.5" />
                            ) : (
                              <FileIcon className="w-4.5 h-4.5" />
                            )}
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                            {entry.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                            {entry.kind === 'directory'
                              ? 'Folder'
                              : `${formatBytes(entry.sizeBytes)}${
                                  entry.lastModified ? ` · ${formatTime24(entry.lastModified)}` : ''
                                }`}
                          </p>
                        </div>
                      </button>

                      {entry.kind === 'file' && (
                        <button
                          type="button"
                          onClick={() => triggerDownload(entry)}
                          disabled={isBusy || Boolean(downloadingPaths[entry.path])}
                          aria-label={`Download ${entry.name}`}
                          className="w-9 h-9 rounded-[10px] bg-[var(--bg-subtle)] hover:brightness-110 text-[var(--text-primary)] flex items-center justify-center shrink-0 transition-colors"
                        >
                          {isBusy || downloadingPaths[entry.path] ? (
                            <ArcSpinner size={15} />
                          ) : savedPaths[entry.path] ? (
                            <Check className="w-4 h-4 text-emerald-400" strokeWidth={2.5} />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
        <div className="surface-card rounded-[22px] p-6 sm:p-8 flex flex-col items-center text-center gap-4">
          <div
            className={`w-14 h-14 rounded-[18px] flex items-center justify-center ${
              sharedRootName
                ? 'bg-[#EA580C]/16 text-[#EA580C]'
                : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
            }`}
          >
            <FolderOpen className="w-6 h-6" />
          </div>

          <div className="max-w-sm space-y-1.5">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {sharedRootName ? `Sharing "${sharedRootName}"` : `Share a ${selfLabel} Folder`}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {sharedRootName
                ? `${sharedItemCount} items linked live with your ${peerLabel}. Stays open across tabs until unlinked.`
                : `Pick any local folder so your ${peerLabel} can browse it live with zero cloud uploads.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <RustButton
              variant="primary"
              size="md"
              onClick={() => void pickLocalFolder()}
            >
              <FolderPlus className="w-4 h-4" />
              {sharedRootName ? 'Change Shared Folder' : 'Pick Folder to Share'}
            </RustButton>

            {sharedRootName && (
              <RustButton variant="danger" size="md" onClick={revokeLocalShare}>
                <Unlink2 className="w-4 h-4" />
                Unlink &amp; Revoke
              </RustButton>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen Media Lightbox — click anywhere on dark backdrop around photo/video to close */}
      {lightboxEntry && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col justify-between p-4 sm:p-6 animate-backdrop"
          onClick={() => setLightboxEntry(null)}
        >
          <div
            className="flex items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{lightboxEntry.name}</p>
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {formatBytes(lightboxEntry.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => triggerDownload(lightboxEntry)}
                className="h-9 px-3.5 rounded-[11px] bg-white/12 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
              >
                {downloadingPaths[lightboxEntry.path] || loadingFilePath === lightboxEntry.path ? (
                  <ArcSpinner size={14} />
                ) : savedPaths[lightboxEntry.path] ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2.6} />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{savedPaths[lightboxEntry.path] ? 'Saved' : 'Download'}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxEntry(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-[11px] bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 flex items-center justify-center my-4 min-h-0">
            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(-1);
                }}
                aria-label="Previous"
                className="absolute left-2 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {lightboxEntry.mediaKind === 'video' ? (
              activeLightboxMedia ? (
                <video
                  src={activeLightboxMedia.dataUrl}
                  controls
                  autoPlay
                  playsInline
                  onClick={(e) => e.stopPropagation()}
                  className="max-h-[78vh] max-w-[90vw] rounded-xl bg-black"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 text-zinc-300 pointer-events-none">
                  <ArcSpinner size={28} className="opacity-65" />
                  <p className="text-xs">Loading video from {peerLabel}</p>
                </div>
              )
            ) : activeLightboxMedia || activeLightboxThumb ? (
              <div onClick={(e) => e.stopPropagation()} className="inline-flex items-center justify-center">
                <ZoomableMediaStage
                  src={activeLightboxMedia?.dataUrl || activeLightboxThumb || ''}
                  alt={lightboxEntry.name}
                  className="max-h-[78vh] max-w-[90vw] rounded-xl object-contain"
                />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-zinc-300 pointer-events-none">
                <ArcSpinner size={28} className="opacity-65" />
                <p className="text-xs">Loading photo from {peerLabel}</p>
              </div>
            )}

            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stepLightbox(1);
                }}
                aria-label="Next"
                className="absolute right-2 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clean Headerless Top-Right Menu Bottom Sheet */}
      <ActionSheet open={menuOpen} onClose={() => onCloseMenu?.()} title="Files Options">
        <div className="space-y-2">
          <SheetOptionRow
            icon={<FolderPlus className="w-4.5 h-4.5" />}
            label={sharedRootName ? 'Change Shared Folder' : `Share ${selfLabel} Folder`}
            showChevron
            onClick={() => {
              onCloseMenu?.();
              void pickLocalFolder();
            }}
          />

          <SheetOptionRow
            icon={<FolderOpen className="w-4.5 h-4.5" />}
            label={`Request ${peerLabel} Files`}
            showChevron
            onClick={() => {
              onCloseMenu?.();
              requestRemoteAccess();
            }}
          />

          {remoteAccessStatus === 'granted' && (
            <SheetOptionRow
              icon={<Images className="w-4.5 h-4.5" />}
              label={viewFilter === 'gallery' ? 'Show All Files' : 'Gallery Only'}
              active={viewFilter === 'gallery'}
              onClick={() => {
                handleToggleViewFilter(viewFilter === 'gallery' ? 'all' : 'gallery');
                onCloseMenu?.();
              }}
            />
          )}

          {sharedRootName && (
            <SheetOptionRow
              icon={<Unlink2 className="w-4.5 h-4.5" />}
              label="Unlink & Revoke Access"
              danger
              onClick={() => {
                revokeLocalShare();
                onCloseMenu?.();
              }}
            />
          )}
        </div>
      </ActionSheet>
    </div>
  );
};
