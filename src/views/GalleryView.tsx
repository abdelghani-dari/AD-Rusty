import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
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
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
  Unlink2,
  X,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { MediaKind, PeerRole, RemoteFileEntry, RemoteFilesSignal } from '../types/rusty';
import { ActionSheet, SheetOptionRow } from '../components/ActionSheet';
import { RustButton } from '../components/RustButton';

interface GalleryViewProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  menuOpen?: boolean;
  onCloseMenu?: () => void;
}

type DirectoryHandleLike = {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileHandleLike | DirectoryHandleLike>;
  getDirectoryHandle: (name: string) => Promise<DirectoryHandleLike>;
  getFileHandle: (name: string) => Promise<FileHandleLike>;
};

type FileHandleLike = {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
};

const MAX_REMOTE_FILE_BYTES = 18 * 1024 * 1024;
const GALLERY_FILTER_SENTINEL = '__gallery__';

function classifyMediaKind(name: string, mimeType: string): MediaKind {
  const lower = name.toLowerCase();
  if (
    mimeType.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif)$/.test(lower)
  ) {
    return 'image';
  }
  if (mimeType.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|avi)$/.test(lower)) {
    return 'video';
  }
  if (mimeType.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/.test(lower)) {
    return 'audio';
  }
  return 'file';
}

function guessMimeType(name: string, existing: string): string {
  if (existing) return existing;
  const lower = name.toLowerCase();
  if (/\.png$/.test(lower)) return 'image/png';
  if (/\.jpe?g$/.test(lower)) return 'image/jpeg';
  if (/\.webp$/.test(lower)) return 'image/webp';
  if (/\.gif$/.test(lower)) return 'image/gif';
  if (/\.mp4$/.test(lower)) return 'video/mp4';
  if (/\.webm$/.test(lower)) return 'video/webm';
  if (/\.mov$/.test(lower)) return 'video/quicktime';
  if (/\.mp3$/.test(lower)) return 'audio/mpeg';
  if (/\.wav$/.test(lower)) return 'audio/wav';
  if (/\.pdf$/.test(lower)) return 'application/pdf';
  return 'application/octet-stream';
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

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

async function buildImageThumbnailDataUrl(file: File, maxDim = 360): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || maxDim) * ratio));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || maxDim) * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return await readFileAsDataUrl(file);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  session,
  selfRole,
  menuOpen = false,
  onCloseMenu,
}) => {
  const peerRole: PeerRole = selfRole === 'pc' ? 'mobile' : 'pc';
  const peerLabel = peerRole === 'pc' ? 'PC' : 'Phone';
  const selfLabel = selfRole === 'pc' ? 'PC' : 'Phone';

  const [scopeTab, setScopeTab] = useState<'remote' | 'shared'>('remote');
  const [viewFilter, setViewFilter] = useState<'all' | 'gallery'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Remote explorer state (browsing the connected peer's folder)
  const [remoteAccessStatus, setRemoteAccessStatus] = useState<
    'idle' | 'requesting' | 'granted' | 'denied' | 'revoked'
  >('idle');
  const [remoteRootName, setRemoteRootName] = useState('');
  const [remoteDirPath, setRemoteDirPath] = useState('');
  const [remoteEntries, setRemoteEntries] = useState<RemoteFileEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);

  // Local provider state (sharing our own folder with the peer — zero upfront upload!)
  const dirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const fallbackFilesRef = useRef<Map<string, File>>(new Map());
  const [sharedRootName, setSharedRootName] = useState<string>('');
  const [sharedItemCount, setSharedItemCount] = useState<number>(0);
  const [incomingRequest, setIncomingRequest] = useState<{ fromName: string } | null>(null);

  // Lazy media cache (thumbnails & full files fetched on-demand by path)
  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});
  const [fullCache, setFullCache] = useState<Record<string, { dataUrl: string; mimeType: string; name: string }>>({});
  const requestedThumbsRef = useRef<Set<string>>(new Set());
  const pendingDownloadsRef = useRef<Set<string>>(new Set());
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);

  // Fullscreen lightbox for remote/local media
  const [lightboxEntry, setLightboxEntry] = useState<RemoteFileEntry | null>(null);

  const fallbackFolderInputRef = useRef<HTMLInputElement | null>(null);

  // Attach webkitdirectory cleanly via DOM attribute so TS stays 100% strict
  useEffect(() => {
    const el = fallbackFolderInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

  // Helper: list directory from local provider (DirectoryHandle or fallback File map)
  const listLocalDirectory = useCallback(async (dirPath: string): Promise<RemoteFileEntry[]> => {
    const handle = dirHandleRef.current;
    const isGalleryMode = dirPath === GALLERY_FILTER_SENTINEL;

    if (handle) {
      const results: RemoteFileEntry[] = [];
      if (isGalleryMode) {
        const walk = async (dir: DirectoryHandleLike, prefix: string, depth: number) => {
          if (results.length >= 240 || depth > 4) return;
          for await (const entry of dir.values()) {
            if (results.length >= 240) break;
            const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name;
            if (entry.kind === 'directory') {
              await walk(entry, entryPath, depth + 1);
            } else {
              const mediaKind = classifyMediaKind(entry.name, '');
              if (mediaKind === 'image' || mediaKind === 'video') {
                try {
                  const file = await entry.getFile();
                  results.push({
                    path: entryPath,
                    name: entry.name,
                    kind: 'file',
                    sizeBytes: file.size,
                    mimeType: guessMimeType(entry.name, file.type),
                    lastModified: file.lastModified || Date.now(),
                    mediaKind,
                    parentPath: prefix,
                  });
                } catch {
                  // Skip unreadable file
                }
              }
            }
          }
        };
        await walk(handle, '', 0);
        return results.sort((a, b) => b.lastModified - a.lastModified);
      }

      let targetDir = handle;
      const cleanParts = dirPath.split('/').filter(Boolean);
      for (const part of cleanParts) {
        targetDir = await targetDir.getDirectoryHandle(part);
      }
      for await (const entry of targetDir.values()) {
        const entryPath = dirPath ? `${dirPath}/${entry.name}` : entry.name;
        if (entry.kind === 'directory') {
          results.push({
            path: entryPath,
            name: entry.name,
            kind: 'directory',
            sizeBytes: 0,
            mimeType: 'inode/directory',
            lastModified: 0,
            mediaKind: 'file',
            parentPath: dirPath,
          });
        } else {
          try {
            const file = await entry.getFile();
            const mime = guessMimeType(entry.name, file.type);
            results.push({
              path: entryPath,
              name: entry.name,
              kind: 'file',
              sizeBytes: file.size,
              mimeType: mime,
              lastModified: file.lastModified || Date.now(),
              mediaKind: classifyMediaKind(entry.name, mime),
              parentPath: dirPath,
            });
          } catch {
            // Skip unreadable entry
          }
        }
      }
      return results.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    }

    // Fallback: in-memory File map (from webkitdirectory picker — still zero upload!)
    const map = fallbackFilesRef.current;
    if (map.size === 0) return [];

    if (isGalleryMode) {
      const media: RemoteFileEntry[] = [];
      for (const [path, file] of map.entries()) {
        const mime = guessMimeType(file.name, file.type);
        const mediaKind = classifyMediaKind(file.name, mime);
        if (mediaKind === 'image' || mediaKind === 'video') {
          const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
          media.push({
            path,
            name: file.name,
            kind: 'file',
            sizeBytes: file.size,
            mimeType: mime,
            lastModified: file.lastModified || Date.now(),
            mediaKind,
            parentPath,
          });
        }
        if (media.length >= 240) break;
      }
      return media.sort((a, b) => b.lastModified - a.lastModified);
    }

    const prefix = dirPath ? `${dirPath}/` : '';
    const subdirs = new Set<string>();
    const files: RemoteFileEntry[] = [];

    for (const [path, file] of map.entries()) {
      if (prefix && !path.startsWith(prefix)) continue;
      const rest = prefix ? path.slice(prefix.length) : path;
      if (!rest) continue;
      const slashIdx = rest.indexOf('/');
      if (slashIdx !== -1) {
        subdirs.add(rest.slice(0, slashIdx));
      } else {
        const mime = guessMimeType(file.name, file.type);
        files.push({
          path,
          name: file.name,
          kind: 'file',
          sizeBytes: file.size,
          mimeType: mime,
          lastModified: file.lastModified || Date.now(),
          mediaKind: classifyMediaKind(file.name, mime),
          parentPath: dirPath,
        });
      }
    }

    const dirEntries: RemoteFileEntry[] = Array.from(subdirs)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({
        path: dirPath ? `${dirPath}/${name}` : name,
        name,
        kind: 'directory',
        sizeBytes: 0,
        mimeType: 'inode/directory',
        lastModified: 0,
        mediaKind: 'file',
        parentPath: dirPath,
      }));

    files.sort((a, b) => a.name.localeCompare(b.name));
    return [...dirEntries, ...files];
  }, []);

  // Helper: read single requested file on demand from local provider
  const readLocalFile = useCallback(async (filePath: string): Promise<File | null> => {
    const handle = dirHandleRef.current;
    if (handle) {
      const parts = filePath.split('/').filter(Boolean);
      if (parts.length === 0) return null;
      let dir = handle;
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i]);
      }
      const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
      return await fileHandle.getFile();
    }
    return fallbackFilesRef.current.get(filePath) || null;
  }, []);

  const announceSharedFolder = useCallback(
    async (rootName: string) => {
      setSharedRootName(rootName);
      setIncomingRequest(null);
      const topEntries = await listLocalDirectory('');
      setSharedItemCount(topEntries.length);

      session.sendFilesSignal({
        action: 'access_granted',
        fromRole: selfRole,
        fromName: session.deviceName,
        targetRole: peerRole,
        rootName,
        entries: topEntries,
        dirPath: '',
      });
      session.pushToast('Folder linked live', rootName, 'accent');
    },
    [listLocalDirectory, peerRole, selfRole, session]
  );

  // Pick a real local folder (zero upfront upload!)
  const handlePickLocalFolder = useCallback(async () => {
    const win = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const handle = await win.showDirectoryPicker({ mode: 'read' });
        fallbackFilesRef.current.clear();
        dirHandleRef.current = handle;
        await announceSharedFolder(handle.name || `${selfLabel} Folder`);
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        // Fallback below if blocked by iframe/browser policy
      }
    }
    fallbackFolderInputRef.current?.click();
  }, [announceSharedFolder, selfLabel]);

  const handleFallbackFolderSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    dirHandleRef.current = null;
    const map = new Map<string, File>();
    let rootName = `${selfLabel} Folder`;

    for (const file of Array.from(files)) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = rel.split('/').filter(Boolean);
      if (parts.length > 1) {
        rootName = parts[0];
        const insidePath = parts.slice(1).join('/');
        map.set(insidePath, file);
      } else {
        map.set(file.name, file);
      }
    }

    fallbackFilesRef.current = map;
    await announceSharedFolder(rootName);
  };

  const handleRevokeLocalShare = useCallback(() => {
    dirHandleRef.current = null;
    fallbackFilesRef.current.clear();
    setSharedRootName('');
    setSharedItemCount(0);
    setIncomingRequest(null);
    session.sendFilesSignal({
      action: 'access_revoked',
      fromRole: selfRole,
      fromName: session.deviceName,
      targetRole: peerRole,
    });
    session.pushToast('Folder access unlinked', undefined, 'neutral');
    onCloseMenu?.();
  }, [onCloseMenu, peerRole, selfRole, session]);

  const handleRequestRemoteAccess = useCallback(() => {
    setRemoteAccessStatus('requesting');
    session.sendFilesSignal({
      action: 'access_request',
      fromRole: selfRole,
      fromName: session.deviceName,
      targetRole: peerRole,
    });
    session.pushToast(`Requested ${peerLabel} files`, 'Waiting for approval', 'accent');
  }, [peerLabel, peerRole, selfRole, session]);

  const requestRemoteList = useCallback(
    (dirPath: string) => {
      setRemoteLoading(true);
      session.sendFilesSignal({
        action: 'list_req',
        fromRole: selfRole,
        targetRole: peerRole,
        dirPath,
      });
    },
    [peerRole, selfRole, session]
  );

  const requestRemoteFile = useCallback(
    (entry: RemoteFileEntry, thumbnail: boolean, autoDownload = false) => {
      if (thumbnail) {
        if (requestedThumbsRef.current.has(entry.path) || thumbCache[entry.path]) return;
        requestedThumbsRef.current.add(entry.path);
      } else {
        if (fullCache[entry.path]) {
          if (autoDownload) {
            const a = document.createElement('a');
            a.href = fullCache[entry.path].dataUrl;
            a.download = entry.name;
            a.click();
          }
          return;
        }
        setLoadingFilePath(entry.path);
        if (autoDownload) pendingDownloadsRef.current.add(entry.path);
      }

      session.sendFilesSignal({
        action: 'file_req',
        fromRole: selfRole,
        targetRole: peerRole,
        filePath: entry.path,
        fileName: entry.name,
        mimeType: entry.mimeType,
        thumbnail,
      });
    },
    [fullCache, peerRole, selfRole, session, thumbCache]
  );

  // Subscribe to real-time files:signal events from connected peer
  useEffect(() => {
    return session.subscribeFilesSignal((payload: RemoteFilesSignal) => {
      if (payload.fromRole === selfRole) return;
      if (payload.targetRole && payload.targetRole !== selfRole) return;

      switch (payload.action) {
        case 'access_request': {
          setIncomingRequest({ fromName: payload.fromName || peerLabel });
          session.pushToast(
            `${payload.fromName || peerLabel} requested files`,
            'Approve to share a folder',
            'accent'
          );
          break;
        }

        case 'access_granted': {
          setRemoteAccessStatus('granted');
          setRemoteRootName(payload.rootName || `${peerLabel} Files`);
          setRemoteDirPath(payload.dirPath || '');
          setRemoteEntries(payload.entries || []);
          setRemoteLoading(false);
          setScopeTab('remote');
          requestedThumbsRef.current.clear();
          setThumbCache({});
          setFullCache({});
          session.pushToast(`${peerLabel} shared folder`, payload.rootName, 'accent');
          break;
        }

        case 'access_denied': {
          setRemoteAccessStatus('denied');
          setRemoteLoading(false);
          session.pushToast(`${peerLabel} declined file access`, undefined, 'neutral');
          break;
        }

        case 'access_revoked': {
          setRemoteAccessStatus('revoked');
          setRemoteRootName('');
          setRemoteDirPath('');
          setRemoteEntries([]);
          setLightboxEntry(null);
          requestedThumbsRef.current.clear();
          setThumbCache({});
          setFullCache({});
          session.pushToast(`${peerLabel} unlinked folder access`, undefined, 'neutral');
          break;
        }

        case 'list_req': {
          if (!dirHandleRef.current && fallbackFilesRef.current.size === 0) {
            session.sendFilesSignal({
              action: 'access_revoked',
              fromRole: selfRole,
              targetRole: peerRole,
            });
            return;
          }
          const reqPath = payload.dirPath || '';
          void listLocalDirectory(reqPath).then((entries) => {
            session.sendFilesSignal({
              action: 'list_res',
              fromRole: selfRole,
              targetRole: peerRole,
              dirPath: reqPath,
              entries,
            });
          });
          break;
        }

        case 'list_res': {
          setRemoteLoading(false);
          if (payload.dirPath !== GALLERY_FILTER_SENTINEL) {
            setRemoteDirPath(payload.dirPath || '');
          }
          setRemoteEntries(payload.entries || []);
          break;
        }

        case 'file_req': {
          const targetPath = payload.filePath;
          if (!targetPath) return;
          void (async () => {
            try {
              const file = await readLocalFile(targetPath);
              if (!file) {
                session.sendFilesSignal({
                  action: 'file_res',
                  fromRole: selfRole,
                  targetRole: peerRole,
                  filePath: targetPath,
                  thumbnail: payload.thumbnail,
                  error: 'File not found',
                });
                return;
              }
              if (!payload.thumbnail && file.size > MAX_REMOTE_FILE_BYTES) {
                session.sendFilesSignal({
                  action: 'file_res',
                  fromRole: selfRole,
                  targetRole: peerRole,
                  filePath: targetPath,
                  thumbnail: false,
                  error: 'File exceeds 18 MB live transfer limit',
                });
                return;
              }

              const mime = guessMimeType(file.name, file.type);
              const mediaKind = classifyMediaKind(file.name, mime);
              let dataUrl = '';
              if (payload.thumbnail && mediaKind === 'image') {
                dataUrl = await buildImageThumbnailDataUrl(file, 360);
              } else {
                dataUrl = await readFileAsDataUrl(file);
              }

              session.sendFilesSignal({
                action: 'file_res',
                fromRole: selfRole,
                targetRole: peerRole,
                filePath: targetPath,
                fileName: file.name,
                mimeType: mime,
                thumbnail: Boolean(payload.thumbnail),
                dataUrl,
              });
            } catch {
              session.sendFilesSignal({
                action: 'file_res',
                fromRole: selfRole,
                targetRole: peerRole,
                filePath: targetPath,
                thumbnail: payload.thumbnail,
                error: 'Could not read file',
              });
            }
          })();
          break;
        }

        case 'file_res': {
          const path = payload.filePath;
          if (!path) return;
          setLoadingFilePath((cur) => (cur === path ? null : cur));
          if (payload.error) {
            pendingDownloadsRef.current.delete(path);
            if (!payload.thumbnail) {
              session.pushToast('File transfer failed', payload.error, 'warning');
            }
            return;
          }
          if (!payload.dataUrl) return;
          if (payload.thumbnail) {
            setThumbCache((prev) => ({ ...prev, [path]: payload.dataUrl! }));
          } else {
            const name = payload.fileName || path.split('/').pop() || 'file';
            const mimeType = payload.mimeType || 'application/octet-stream';
            setFullCache((prev) => ({
              ...prev,
              [path]: { dataUrl: payload.dataUrl!, mimeType, name },
            }));
            if (pendingDownloadsRef.current.has(path)) {
              pendingDownloadsRef.current.delete(path);
              const a = document.createElement('a');
              a.href = payload.dataUrl;
              a.download = name;
              a.click();
            }
          }
          break;
        }
      }
    });
  }, [listLocalDirectory, peerLabel, peerRole, readLocalFile, selfRole, session]);

  // Trigger remote directory refresh when switching All Files <-> Gallery Only
  const handleToggleViewFilter = (next: 'all' | 'gallery') => {
    setViewFilter(next);
    if (remoteAccessStatus === 'granted') {
      requestRemoteList(next === 'gallery' ? GALLERY_FILTER_SENTINEL : remoteDirPath);
    }
  };

  // Lazily request thumbnails for visible remote images (batched gently so it's instant & zero lag)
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
    const imageCandidates = visibleRemoteEntries
      .filter((e) => e.kind === 'file' && e.mediaKind === 'image')
      .slice(0, 18);
    imageCandidates.forEach((entry, idx) => {
      if (requestedThumbsRef.current.has(entry.path) || thumbCache[entry.path]) return;
      window.setTimeout(() => {
        requestRemoteFile(entry, true, false);
      }, idx * 45);
    });
  }, [remoteAccessStatus, requestRemoteFile, scopeTab, thumbCache, visibleRemoteEntries]);

  const mediaEntries = useMemo(
    () =>
      visibleRemoteEntries.filter(
        (e) => e.kind === 'file' && (e.mediaKind === 'image' || e.mediaKind === 'video')
      ),
    [visibleRemoteEntries]
  );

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
    // Non-media file: download directly on demand
    requestRemoteFile(entry, false, true);
  };

  const lightboxIndex = lightboxEntry
    ? mediaEntries.findIndex((m) => m.path === lightboxEntry.path)
    : -1;

  const stepLightbox = (delta: number) => {
    if (mediaEntries.length === 0 || lightboxIndex === -1) return;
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
      {/* Hidden fallback folder input (no upload until peer requests a specific file) */}
      <input
        ref={fallbackFolderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFallbackFolderSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Incoming Peer Permission Request Banner */}
      {incomingRequest && (
        <div className="surface-card rounded-[20px] p-4 border border-[#EA580C]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[13px] bg-[#EA580C] text-white flex items-center justify-center shrink-0">
              <FolderOpen className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                {incomingRequest.fromName} wants to browse your files
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                Zero cloud upload · Files stream on demand only while linked
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <RustButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setIncomingRequest(null);
                session.sendFilesSignal({
                  action: 'access_denied',
                  fromRole: selfRole,
                  targetRole: peerRole,
                });
              }}
            >
              Deny
            </RustButton>
            <RustButton
              variant="primary"
              size="sm"
              onClick={() => void handlePickLocalFolder()}
            >
              Allow &amp; Pick Folder
            </RustButton>
          </div>
        </div>
      )}

      {/* Top Scope Switcher + Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex p-1 rounded-[14px] bg-[var(--bg-input)]">
          <button
            type="button"
            onClick={() => setScopeTab('remote')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'remote'
                ? 'bg-[#EA580C] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {peerRole === 'pc' ? (
              <Laptop className="w-3.5 h-3.5" />
            ) : (
              <Smartphone className="w-3.5 h-3.5" />
            )}
            {peerLabel} Files
          </button>
          <button
            type="button"
            onClick={() => setScopeTab('shared')}
            className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
              scopeTab === 'shared'
                ? 'bg-[#EA580C] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Shared by Me
            {sharedRootName && (
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
            )}
          </button>
        </div>

        {/* Instant All Files <-> Gallery Only Toggle */}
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
                <Folder className="w-3.5 h-3.5" />
                All Files
              </button>
              <button
                type="button"
                onClick={() => handleToggleViewFilter('gallery')}
                className={`h-8 px-3 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors ${
                  viewFilter === 'gallery'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Images className="w-3.5 h-3.5" />
                Gallery Only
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
              <RefreshCw className={`w-3.5 h-3.5 ${remoteLoading ? 'animate-spin' : ''}`} />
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
                <Loader2 className="w-6 h-6 animate-spin text-[#EA580C]" />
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
                  ? `Accept the prompt on your ${peerLabel} and pick any folder to browse live with zero upload.`
                  : `Request live read-only access to any folder on your ${peerLabel}. Files stay on device until opened.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <RustButton
                variant="primary"
                size="md"
                onClick={handleRequestRemoteAccess}
                disabled={remoteAccessStatus === 'requesting'}
              >
                <FolderOpen className="w-4 h-4" />
                {remoteAccessStatus === 'requesting'
                  ? 'Request Sent...'
                  : `Request ${peerLabel} Access`}
              </RustButton>

              <RustButton
                variant="secondary"
                size="md"
                onClick={() => void handlePickLocalFolder()}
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

            {/* File / Gallery Listing */}
            {remoteLoading ? (
              <div className="min-h-[34vh] flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#EA580C]" />
              </div>
            ) : visibleRemoteEntries.length === 0 ? (
              <div className="min-h-[34vh] flex flex-col items-center justify-center gap-2 select-none">
                <Images className="w-10 h-10 text-zinc-600/40" strokeWidth={1.3} />
                <p className="text-xs text-[var(--text-muted)]">
                  {viewFilter === 'gallery' ? 'No photos or videos found' : 'Folder is empty'}
                </p>
              </div>
            ) : viewFilter === 'gallery' ? (
              /* Gallery Only Grid */
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {visibleRemoteEntries.map((entry) => {
                  const thumb = thumbCache[entry.path] || fullCache[entry.path]?.dataUrl;
                  const isBusy = loadingFilePath === entry.path;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => openEntry(entry)}
                      className="group relative aspect-square rounded-[16px] overflow-hidden bg-[var(--bg-surface)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={entry.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
                          {entry.mediaKind === 'video' ? (
                            <Film className="w-7 h-7" />
                          ) : (
                            <ImageIcon className="w-7 h-7" />
                          )}
                          <span className="text-[10.5px] px-2 truncate max-w-full">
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
                          <Loader2 className="w-5 h-5 animate-spin text-white" />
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
              /* All Files Explorer List */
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
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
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
                          onClick={() => requestRemoteFile(entry, false, true)}
                          disabled={isBusy}
                          aria-label={`Download ${entry.name}`}
                          className="w-9 h-9 rounded-[10px] bg-[var(--bg-subtle)] hover:bg-[#EA580C] text-[var(--text-primary)] hover:text-white flex items-center justify-center shrink-0 transition-colors"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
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
        /* TAB 2: Shared By Me (Local Provider Status & Controls) */
        <div className="surface-card rounded-[22px] p-6 sm:p-8 flex flex-col items-center text-center gap-4">
          <div
            className={`w-14 h-14 rounded-[18px] flex items-center justify-center ${
              sharedRootName
                ? 'bg-[#EA580C] text-white'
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
                ? `${sharedItemCount} top-level items visible to your ${peerLabel}. Files are read on demand and never uploaded to any cloud.`
                : `Pick any folder on your ${selfLabel} so your ${peerLabel} can browse it live and pull only the files you open.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <RustButton
              variant="primary"
              size="md"
              onClick={() => void handlePickLocalFolder()}
            >
              <FolderPlus className="w-4 h-4" />
              {sharedRootName ? 'Change Shared Folder' : 'Pick Folder to Share'}
            </RustButton>

            {sharedRootName && (
              <RustButton variant="danger" size="md" onClick={handleRevokeLocalShare}>
                <Unlink2 className="w-4 h-4" />
                Unlink &amp; Revoke
              </RustButton>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen Media Lightbox */}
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
              <p className="text-[11px] text-zinc-400">
                {formatBytes(lightboxEntry.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => requestRemoteFile(lightboxEntry, false, true)}
                className="h-9 px-3.5 rounded-[11px] bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download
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

          <div
            className="relative flex-1 flex items-center justify-center my-4 min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={() => stepLightbox(-1)}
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
                  className="max-h-[78vh] max-w-[90vw] rounded-xl bg-black"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 text-zinc-300">
                  <Loader2 className="w-8 h-8 animate-spin text-[#EA580C]" />
                  <p className="text-xs">Loading video from {peerLabel}...</p>
                </div>
              )
            ) : activeLightboxMedia || activeLightboxThumb ? (
              <img
                src={activeLightboxMedia?.dataUrl || activeLightboxThumb || ''}
                alt={lightboxEntry.name}
                className="max-h-[78vh] max-w-[90vw] rounded-xl object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-3 text-zinc-300">
                <Loader2 className="w-8 h-8 animate-spin text-[#EA580C]" />
                <p className="text-xs">Loading photo from {peerLabel}...</p>
              </div>
            )}

            {mediaEntries.length > 1 && (
              <button
                type="button"
                onClick={() => stepLightbox(1)}
                aria-label="Next"
                className="absolute right-2 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top-Right Menu Bottom Sheet (Share, Request, Unlink / Revoke Access) */}
      <ActionSheet
        open={menuOpen}
        onClose={() => onCloseMenu?.()}
        title="Remote Files & Gallery"
        subtitle={
          sharedRootName
            ? `Sharing "${sharedRootName}"`
            : remoteRootName
              ? `Viewing ${peerLabel}: ${remoteRootName}`
              : 'Live zero-upload folder explorer'
        }
      >
        <div className="space-y-2.5">
          <SheetOptionRow
            icon={<FolderPlus className="w-4.5 h-4.5" />}
            label={sharedRootName ? 'Change Shared Folder' : `Share ${selfLabel} Folder`}
            description="Pick any local folder to expose live"
            showChevron
            onClick={() => {
              onCloseMenu?.();
              void handlePickLocalFolder();
            }}
          />

          <SheetOptionRow
            icon={<FolderOpen className="w-4.5 h-4.5" />}
            label={`Request ${peerLabel} Files`}
            description={`Ask your ${peerLabel} to share a folder`}
            showChevron
            onClick={() => {
              onCloseMenu?.();
              handleRequestRemoteAccess();
            }}
          />

          {remoteAccessStatus === 'granted' && (
            <SheetOptionRow
              icon={<Images className="w-4.5 h-4.5" />}
              label={viewFilter === 'gallery' ? 'Show All Files' : 'Gallery Only View'}
              description="Switch between full folders and media grid"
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
              description={`Immediately close ${peerLabel} access to "${sharedRootName}"`}
              danger
              onClick={handleRevokeLocalShare}
            />
          )}
        </div>
      </ActionSheet>
    </div>
  );
};
