import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { FolderOpen, Lock } from 'lucide-react';
import type { RustySessionApi } from './useRustySession';
import type { MediaKind, PeerRole, RemoteFileEntry, RemoteFilesSignal } from '../types/rusty';
import { getAndroidNativeBridge } from '../lib/nativePermissions';
import { useAppPreferences } from './useAppPreferences';
import { ActionSheet } from '../components/ActionSheet';
import { ArcSpinner } from '../components/CustomIcons';
import { RustButton } from '../components/RustButton';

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

const MAX_REMOTE_FILE_BYTES = 40 * 1024 * 1024;
export const GALLERY_FILTER_SENTINEL = '__gallery__';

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

async function buildVideoThumbnailDataUrl(file: File, maxDim = 260): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video thumb timeout')), 4500);
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
        const target = Math.min(dur * 0.9, Math.max(0.4, dur * 0.1));
        try {
          video.currentTime = target;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      };
      video.onseeked = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onloadeddata = () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
          window.clearTimeout(timer);
          resolve();
        }
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Video decode failed'));
      };
    });
    const vw = video.videoWidth || maxDim;
    const vh = video.videoHeight || maxDim;
    const ratio = Math.min(1, maxDim / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * ratio));
    canvas.height = Math.max(1, Math.round(vh * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.68);
  } catch {
    return '';
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function saveDownloadedDataUrl(
  dataUrl: string,
  fileName: string,
  mimeType: string,
  preferLocalPc = false
): boolean {
  if (
    dataUrl.startsWith('/api/media/') ||
    dataUrl.startsWith('http://') ||
    dataUrl.startsWith('https://')
  ) {
    const downloadUrl = dataUrl.includes('/api/media/')
      ? `${dataUrl}${dataUrl.includes('?') ? '&' : '?'}download=1`
      : dataUrl;

    // Fetch first so the app NEVER navigates to a JSON error page or opens a new in-app screen
    void fetch(downloadUrl)
      .then(async (res) => {
        if (!res.ok) {
          return;
        }
        const blob = await res.blob();
        const bridge = getAndroidNativeBridge();
        if (bridge?.saveDownloadedFile && blob.size <= 16 * 1024 * 1024) {
          const b64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const raw = String(reader.result || '');
              const idx = raw.indexOf(',');
              resolve(idx !== -1 ? raw.slice(idx + 1) : raw);
            };
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
          if (b64 && bridge.saveDownloadedFile(fileName, mimeType || blob.type, b64)) {
            return;
          }
        }
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        a.rel = 'noopener noreferrer';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      })
      .catch(() => {
        // Fallback only for CORS/opaque network downloads (never navigates current tab)
        try {
          const iframe = document.createElement('iframe');
          iframe.style.display = 'none';
          iframe.src = downloadUrl;
          document.body.appendChild(iframe);
          window.setTimeout(() => {
            try {
              document.body.removeChild(iframe);
            } catch {
              // Ignore
            }
          }, 15_000);
        } catch {
          // Ignore
        }
      });
    return true;
  }
  if (dataUrl.startsWith('blob:')) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  }
  const bridge = getAndroidNativeBridge();
  if (bridge?.saveDownloadedFile) {
    const commaIdx = dataUrl.indexOf(',');
    const b64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    if (bridge.saveDownloadedFile(fileName, mimeType, b64)) {
      return true;
    }
  }
  const isTauriDesktop =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
  if (preferLocalPc || isTauriDesktop) {
    void fetch('/api/files/save-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, base64: dataUrl }),
    })
      .then((res) => {
        if (!res.ok) throw new Error('save-download failed');
      })
      .catch(() => {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
    return true;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export type RemoteAccessStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'revoked';

interface RemoteFilesContextValue {
  selfRole: PeerRole;
  peerRole: PeerRole;
  peerLabel: string;
  selfLabel: string;
  remoteAccessStatus: RemoteAccessStatus;
  remoteRootName: string;
  remoteDirPath: string;
  remoteEntries: RemoteFileEntry[];
  remoteLoading: boolean;
  sharedRootName: string;
  sharedItemCount: number;
  hasPendingRequest: boolean;
  thumbCache: Record<string, string>;
  previewCache: Record<string, { dataUrl: string; mimeType: string; name: string }>;
  fullCache: Record<string, { dataUrl: string; mimeType: string; name: string }>;
  loadingFilePath: string | null;
  downloadProgress: Record<string, number>;
  hdProgress: Record<string, number>;
  savedPaths: Record<string, boolean>;
  gallerySelectMode: boolean;
  setGallerySelectMode: React.Dispatch<React.SetStateAction<boolean>>;
  galleryFilter: 'all' | 'gallery';
  setGalleryFilter: React.Dispatch<React.SetStateAction<'all' | 'gallery'>>;
  pickLocalFolder: () => Promise<void>;
  revokeLocalShare: () => void;
  requestRemoteAccess: () => void;
  requestRemoteList: (dirPath: string) => void;
  requestRemoteFile: (
    entry: RemoteFileEntry,
    thumbnail: boolean,
    autoDownload?: boolean,
    hd?: boolean
  ) => void;
}

const RemoteFilesContext = createContext<RemoteFilesContextValue | null>(null);

interface RemoteFilesProviderProps {
  session: RustySessionApi;
  selfRole: PeerRole;
  children: React.ReactNode;
}

/**
 * Persistent app-level Remote Files provider:
 * - Keeps folder handles & active remote connections alive across tab switches until explicitly revoked
 * - Renders a real-time global permission popup on whichever tab the peer currently has open
 * - Supports optional 6-digit PIN gate when Pairing PIN is active in Settings
 */
export const RemoteFilesProvider: React.FC<RemoteFilesProviderProps> = ({
  session,
  selfRole,
  children,
}) => {
  const peerRole: PeerRole = selfRole === 'pc' ? 'mobile' : 'pc';
  const peerLabel = peerRole === 'pc' ? 'PC' : 'Phone';
  const selfLabel = selfRole === 'pc' ? 'PC' : 'Phone';
  const { showAccessNotifications } = useAppPreferences();
  const showAccessNotificationsRef = useRef(showAccessNotifications);
  showAccessNotificationsRef.current = showAccessNotifications;

  const [remoteAccessStatus, setRemoteAccessStatus] = useState<RemoteAccessStatus>('idle');
  const [remoteRootName, setRemoteRootName] = useState('');
  const [remoteDirPath, setRemoteDirPath] = useState('');
  const [remoteEntries, setRemoteEntries] = useState<RemoteFileEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);

  const dirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const nativeAndroidSharedRef = useRef(false);
  const fallbackFilesRef = useRef<Map<string, File>>(new Map());
  const [sharedRootName, setSharedRootName] = useState('');
  const [sharedItemCount, setSharedItemCount] = useState(0);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [incomingRequest, setIncomingRequest] = useState<{ fromName: string } | null>(null);

  // Optional PIN check modal before dispatching a remote access request
  const [pinPromptOpen, setPinPromptOpen] = useState(false);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [pinError, setPinError] = useState(false);
  const [pinVerifiedSession, setPinVerifiedSession] = useState(false);
  const pinInputsRef = useRef<Array<HTMLInputElement | null>>([]);

  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});
  const [previewCache, setPreviewCache] = useState<
    Record<string, { dataUrl: string; mimeType: string; name: string }>
  >({});
  const [fullCache, setFullCache] = useState<
    Record<string, { dataUrl: string; mimeType: string; name: string }>
  >({});
  const requestedThumbsRef = useRef<Set<string>>(new Set());
  const pendingDownloadsRef = useRef<Set<string>>(new Set());
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [hdProgress, setHdProgress] = useState<Record<string, number>>({});
  const [savedPaths, setSavedPaths] = useState<Record<string, boolean>>({});
  const [gallerySelectMode, setGallerySelectMode] = useState(false);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'gallery'>('all');

  const fallbackFolderInputRef = useRef<HTMLInputElement | null>(null);
  const isMobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  useEffect(() => {
    const el = fallbackFolderInputRef.current;
    // Only set webkitdirectory on desktop browsers; mobile browsers ignore/block webkitdirectory and work cleanly with multi-file picker
    if (el && !isMobileUa) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, [isMobileUa]);

  const listLocalDirectory = useCallback(async (dirPath: string): Promise<RemoteFileEntry[]> => {
    const handle = dirHandleRef.current;
    const isGalleryMode =
      dirPath === GALLERY_FILTER_SENTINEL ||
      dirPath.startsWith(`${GALLERY_FILTER_SENTINEL}:`);
    const galleryBaseDir = dirPath.startsWith(`${GALLERY_FILTER_SENTINEL}:`)
      ? dirPath.slice(GALLERY_FILTER_SENTINEL.length + 1)
      : '';

    if (nativeAndroidSharedRef.current) {
      const bridge = getAndroidNativeBridge();
      if (bridge?.listSharedFolder) {
        try {
          const rawJson = bridge.listSharedFolder(dirPath);
          const parsed = JSON.parse(rawJson || '[]') as Array<{
            path: string;
            name: string;
            kind: 'directory' | 'file';
            sizeBytes: number;
            mimeType: string;
            lastModified: number;
          }>;
          const entries: RemoteFileEntry[] = parsed.map((item) => {
            const mime = guessMimeType(item.name, item.mimeType || '');
            const parentPath = item.path.includes('/')
              ? item.path.slice(0, item.path.lastIndexOf('/'))
              : '';
            return {
              path: item.path,
              name: item.name,
              kind: item.kind,
              sizeBytes: item.sizeBytes || 0,
              mimeType: item.kind === 'directory' ? 'inode/directory' : mime,
              lastModified: item.lastModified || 0,
              mediaKind: item.kind === 'directory' ? 'file' : classifyMediaKind(item.name, mime),
              parentPath,
            };
          });
          if (isGalleryMode) {
            return entries.sort((a, b) => b.lastModified - a.lastModified);
          }
          return entries.sort((a, b) => {
            if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
            return a.name.localeCompare(b.name);
          });
        } catch {
          return [];
        }
      }
    }

    if (handle) {
      const results: RemoteFileEntry[] = [];
      if (isGalleryMode) {
        let startDir = handle;
        const baseParts = galleryBaseDir.split('/').filter(Boolean);
        for (const part of baseParts) {
          startDir = await startDir.getDirectoryHandle(part);
        }
        const walk = async (dir: DirectoryHandleLike, prefix: string, depth: number) => {
          if (results.length >= 320 || depth > 5) return;
          for await (const entry of dir.values()) {
            if (results.length >= 320) break;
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
        await walk(startDir, galleryBaseDir, 0);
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

    const map = fallbackFilesRef.current;
    if (map.size === 0) return [];

    if (isGalleryMode) {
      const media: RemoteFileEntry[] = [];
      const basePrefix = galleryBaseDir ? `${galleryBaseDir}/` : '';
      for (const [path, file] of map.entries()) {
        if (basePrefix && !path.startsWith(basePrefix)) continue;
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
        if (media.length >= 320) break;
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

  const readLocalFile = useCallback(async (filePath: string): Promise<File | null> => {
    if (nativeAndroidSharedRef.current) {
      const bridge = getAndroidNativeBridge();
      if (bridge?.readSharedFileBase64) {
        try {
          const res = JSON.parse(bridge.readSharedFileBase64(filePath)) as {
            ok?: boolean;
            name?: string;
            mimeType?: string;
            base64?: string;
          };
          if (!res.ok || !res.base64) return null;
          const binary = atob(res.base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const name = res.name || filePath.split('/').pop() || 'file';
          const mime = guessMimeType(name, res.mimeType || '');
          return new File([bytes], name, { type: mime });
        } catch {
          return null;
        }
      }
    }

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

  const pickLocalFolder = useCallback(async () => {
    setPickingFolder(true);
    try {
      // 1. Native Android APK SAF System Folder Picker
      const androidBridge = getAndroidNativeBridge();
      if (androidBridge?.pickSharedFolder) {
        const picked = await new Promise<{ ok: boolean; rootName: string }>((resolve) => {
          let settled = false;
          const onPicked = (ev: Event) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('ad-rusty-folder-picked', onPicked);
            const detail = (ev as CustomEvent<{ ok?: boolean; rootName?: string }>).detail;
            resolve({
              ok: Boolean(detail?.ok),
              rootName: detail?.rootName || `${selfLabel} Folder`,
            });
          };
          window.addEventListener('ad-rusty-folder-picked', onPicked, { once: true });
          androidBridge.pickSharedFolder?.();
          window.setTimeout(() => {
            if (settled) return;
            settled = true;
            window.removeEventListener('ad-rusty-folder-picked', onPicked);
            resolve({ ok: false, rootName: '' });
          }, 60000);
        });

        if (picked.ok) {
          dirHandleRef.current = null;
          fallbackFilesRef.current.clear();
          nativeAndroidSharedRef.current = true;
          await announceSharedFolder(picked.rootName);
        }
        return;
      }

      // 2. Desktop File System Access API
      const win = window as Window & {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
      };
      if (typeof win.showDirectoryPicker === 'function') {
        try {
          const handle = await win.showDirectoryPicker({ mode: 'read' });
          nativeAndroidSharedRef.current = false;
          fallbackFilesRef.current.clear();
          dirHandleRef.current = handle;
          await announceSharedFolder(handle.name || `${selfLabel} Folder`);
          return;
        } catch (err) {
          if ((err as DOMException)?.name === 'AbortError') return;
        }
      }

      // 3. Mobile Web / Browser multi-file or directory input fallback
      fallbackFolderInputRef.current?.click();
    } finally {
      window.setTimeout(() => setPickingFolder(false), 320);
    }
  }, [announceSharedFolder, selfLabel]);

  const handleFallbackFolderSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    dirHandleRef.current = null;
    nativeAndroidSharedRef.current = false;
    const map = new Map<string, File>();
    let rootName = `${selfLabel} Files`;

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

  const revokeLocalShare = useCallback(() => {
    dirHandleRef.current = null;
    nativeAndroidSharedRef.current = false;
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
  }, [peerRole, selfRole, session]);

  const dispatchAccessRequest = useCallback(() => {
    setRemoteAccessStatus('requesting');
    session.sendFilesSignal({
      action: 'access_request',
      fromRole: selfRole,
      fromName: session.deviceName,
      targetRole: peerRole,
    });
    session.pushToast(`Requested ${peerLabel} files`, 'Waiting for approval', 'accent');
  }, [peerLabel, peerRole, selfRole, session]);

  const requestRemoteAccess = useCallback(() => {
    const requirePin = Boolean(session.state?.security?.requirePin);
    // If PIN is enabled and this peer is mobile & hasn't confirmed file access PIN yet, prompt cleanly
    if (requirePin && selfRole === 'mobile' && !pinVerifiedSession) {
      setPinDigits(['', '', '', '', '', '']);
      setPinError(false);
      setPinPromptOpen(true);
      window.setTimeout(() => pinInputsRef.current[0]?.focus(), 140);
      return;
    }
    dispatchAccessRequest();
  }, [dispatchAccessRequest, pinVerifiedSession, selfRole, session.state?.security?.requirePin]);

  const verifyFileAccessPin = useCallback(
    async (code: string) => {
      if (!session.roomId || code.length !== 6) return;
      const res = await session.submitPairingPin(code);
      if (res.ok) {
        setPinVerifiedSession(true);
        setPinPromptOpen(false);
        setPinError(false);
        dispatchAccessRequest();
      } else {
        setPinError(true);
        setPinDigits(['', '', '', '', '', '']);
        window.setTimeout(() => pinInputsRef.current[0]?.focus(), 80);
      }
    },
    [dispatchAccessRequest, session]
  );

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

  const markSavedPath = useCallback((path: string) => {
    setDownloadProgress((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
    setSavedPaths((prev) => ({ ...prev, [path]: true }));
    window.setTimeout(() => {
      setSavedPaths((prev) => {
        const next = { ...prev };
        delete next[path];
        return next;
      });
    }, 2200);
  }, []);

  const requestRemoteFile = useCallback(
    (entry: RemoteFileEntry, thumbnail: boolean, autoDownload = false, hd = false) => {
      if (thumbnail) {
        if (requestedThumbsRef.current.has(entry.path) || thumbCache[entry.path]) return;
        requestedThumbsRef.current.add(entry.path);
      } else if (autoDownload || hd) {
        if (fullCache[entry.path]) {
          if (autoDownload) {
            saveDownloadedDataUrl(
              fullCache[entry.path].dataUrl,
              entry.name,
              fullCache[entry.path].mimeType,
              selfRole === 'pc'
            );
            markSavedPath(entry.path);
            session.pushToast('Saved to AD-Rusty', entry.name, 'accent');
          }
          return;
        }
        setLoadingFilePath(entry.path);
        if (autoDownload) {
          pendingDownloadsRef.current.add(entry.path);
          setDownloadProgress((prev) => ({ ...prev, [entry.path]: 14 }));
        } else if (hd) {
          setHdProgress((prev) => ({ ...prev, [entry.path]: 16 }));
        }
      } else {
        if (fullCache[entry.path] || previewCache[entry.path]) return;
        setLoadingFilePath(entry.path);
      }

      session.sendFilesSignal({
        action: 'file_req',
        fromRole: selfRole,
        targetRole: peerRole,
        filePath: entry.path,
        fileName: entry.name,
        mimeType: entry.mimeType,
        thumbnail,
        preview: !thumbnail && !autoDownload && !hd && entry.mediaKind === 'image',
        hd: Boolean(hd || autoDownload),
      });
    },
    [fullCache, markSavedPath, peerRole, previewCache, selfRole, session, thumbCache]
  );

  // Smooth progress ticker for active pending downloads & HD preloads
  useEffect(() => {
    const activeKeys = [...Object.keys(downloadProgress), ...Object.keys(hdProgress)];
    if (activeKeys.length === 0) return;
    const timer = window.setInterval(() => {
      setDownloadProgress((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v < 88) {
            next[k] = Math.min(88, v + Math.max(4, Math.round((88 - v) * 0.28)));
            changed = true;
          } else {
            next[k] = v;
          }
        }
        return changed ? next : prev;
      });
      setHdProgress((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v < 90) {
            next[k] = Math.min(90, v + Math.max(5, Math.round((90 - v) * 0.26)));
            changed = true;
          } else {
            next[k] = v;
          }
        }
        return changed ? next : prev;
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, [downloadProgress, hdProgress]);

  // Global real-time files:signal listener (works regardless of active tab!)
  useEffect(() => {
    return session.subscribeFilesSignal((payload: RemoteFilesSignal) => {
      if (payload.fromRole === selfRole) return;
      if (payload.targetRole && payload.targetRole !== selfRole) return;

      switch (payload.action) {
        case 'access_request': {
          const fromName = payload.fromName || peerLabel;
          setIncomingRequest({ fromName });
          const isTauri =
            typeof window !== 'undefined' &&
            Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
          if (
            selfRole === 'pc' &&
            isTauri &&
            showAccessNotificationsRef.current &&
            (document.hidden || !document.hasFocus())
          ) {
            let useIsland = true;
            try {
              const rawPrefs = localStorage.getItem('ad_rusty_prefs_v2');
              if (rawPrefs) {
                const parsedPrefs = JSON.parse(rawPrefs) as { dynamicIslandEnabled?: boolean };
                if (typeof parsedPrefs.dynamicIslandEnabled === 'boolean') {
                  useIsland = parsedPrefs.dynamicIslandEnabled;
                }
              }
            } catch {
              // Default to island
            }
            void fetch('/api/window/prompt', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'open',
                kind: 'files',
                style: useIsland ? 'island' : 'toast',
                title: `${fromName} requests file access`,
                subtitle: 'Accept to share a PC folder or refuse',
              }),
            }).catch(() => {});
          }
          break;
        }

        case 'access_granted': {
          setRemoteAccessStatus('granted');
          setRemoteRootName(payload.rootName || `${peerLabel} Files`);
          setRemoteDirPath(payload.dirPath || '');
          setRemoteEntries(payload.entries || []);
          setRemoteLoading(false);
          requestedThumbsRef.current.clear();
          setThumbCache({});
          setPreviewCache({});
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
          requestedThumbsRef.current.clear();
          setThumbCache({});
          setPreviewCache({});
          setFullCache({});
          session.pushToast(`${peerLabel} unlinked folder access`, undefined, 'neutral');
          break;
        }

        case 'list_req': {
          if (
            !nativeAndroidSharedRef.current &&
            !dirHandleRef.current &&
            fallbackFilesRef.current.size === 0
          ) {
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
          if (
            payload.dirPath !== undefined &&
            payload.dirPath !== GALLERY_FILTER_SENTINEL &&
            !payload.dirPath.startsWith(`${GALLERY_FILTER_SENTINEL}:`)
          ) {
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
              // Fast native Android thumbnail path (avoids reading 12MB photos across WebView bridge)
              if (payload.thumbnail && nativeAndroidSharedRef.current) {
                const bridge = getAndroidNativeBridge();
                if (bridge?.readSharedThumbnailBase64) {
                  try {
                    const thumbRes = JSON.parse(bridge.readSharedThumbnailBase64(targetPath, 260)) as {
                      ok?: boolean;
                      dataUrl?: string;
                    };
                    if (thumbRes.ok && thumbRes.dataUrl) {
                      session.sendFilesSignal({
                        action: 'file_res',
                        fromRole: selfRole,
                        targetRole: peerRole,
                        filePath: targetPath,
                        fileName: targetPath.split('/').pop() || 'thumb.jpg',
                        mimeType: 'image/jpeg',
                        thumbnail: true,
                        dataUrl: thumbRes.dataUrl,
                      });
                      return;
                    }
                  } catch {
                    // Fall through to standard file read
                  }
                }
              }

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
              const dataUrl =
                payload.thumbnail && mediaKind === 'image'
                  ? await buildImageThumbnailDataUrl(file, 260)
                  : payload.thumbnail && mediaKind === 'video'
                    ? await buildVideoThumbnailDataUrl(file, 260)
                    : payload.preview && !payload.hd && mediaKind === 'image'
                      ? await buildImageThumbnailDataUrl(file, 1280)
                      : await readFileAsDataUrl(file);
              if (payload.thumbnail && !dataUrl) return;

              session.sendFilesSignal({
                action: 'file_res',
                fromRole: selfRole,
                targetRole: peerRole,
                filePath: targetPath,
                fileName: file.name,
                mimeType: mime,
                thumbnail: Boolean(payload.thumbnail),
                preview: Boolean(payload.preview && !payload.hd),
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
            setDownloadProgress((prev) => {
              const next = { ...prev };
              delete next[path];
              return next;
            });
            setHdProgress((prev) => {
              const next = { ...prev };
              delete next[path];
              return next;
            });
            if (!payload.thumbnail) {
              session.pushToast('File transfer failed', payload.error, 'warning');
            }
            return;
          }
          if (!payload.dataUrl) return;
          if (payload.thumbnail) {
            setThumbCache((prev) => ({ ...prev, [path]: payload.dataUrl! }));
          } else if (payload.preview) {
            const name = payload.fileName || path.split('/').pop() || 'file';
            const mimeType = payload.mimeType || 'image/jpeg';
            setPreviewCache((prev) => ({
              ...prev,
              [path]: { dataUrl: payload.dataUrl!, mimeType, name },
            }));
          } else {
            const name = payload.fileName || path.split('/').pop() || 'file';
            const mimeType = payload.mimeType || 'application/octet-stream';
            setHdProgress((prev) => {
              if (prev[path] === undefined) return prev;
              const next = { ...prev };
              delete next[path];
              return next;
            });
            setFullCache((prev) => ({
              ...prev,
              [path]: { dataUrl: payload.dataUrl!, mimeType, name },
            }));
            if (pendingDownloadsRef.current.has(path)) {
              pendingDownloadsRef.current.delete(path);
              saveDownloadedDataUrl(payload.dataUrl, name, mimeType, selfRole === 'pc');
              markSavedPath(path);
              session.pushToast('Saved to AD-Rusty', name, 'accent');
            }
          }
          break;
        }
      }
    });
  }, [listLocalDirectory, markSavedPath, peerLabel, peerRole, readLocalFile, selfRole, session]);

  const pickLocalFolderRef = useRef(pickLocalFolder);
  pickLocalFolderRef.current = pickLocalFolder;

  useEffect(() => {
    if (selfRole !== 'pc') return;
    const onPromptDecision = (ev: Event) => {
      try {
        const raw = (ev as CustomEvent<string>).detail;
        if (!raw) return;
        const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const parsed = JSON.parse(atob(b64 + pad)) as {
          kind?: string;
          accepted?: boolean | null;
        };
        if (parsed.kind !== 'files') return;
        setIncomingRequest(null);
        if (parsed.accepted === true) {
          void pickLocalFolderRef.current();
        } else if (parsed.accepted === false) {
          session.sendFilesSignal({
            action: 'access_denied',
            fromRole: selfRole,
            targetRole: peerRole,
          });
        }
      } catch {
        // Ignore malformed prompt decision
      }
    };
    window.addEventListener('ad-rusty-prompt-decision', onPromptDecision);
    return () => window.removeEventListener('ad-rusty-prompt-decision', onPromptDecision);
  }, [peerRole, selfRole, session]);

  return (
    <RemoteFilesContext.Provider
      value={{
        selfRole,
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
        hasPendingRequest: Boolean(incomingRequest),
        thumbCache,
        previewCache,
        fullCache,
        loadingFilePath,
        downloadProgress,
        hdProgress,
        savedPaths,
        gallerySelectMode,
        setGallerySelectMode,
        galleryFilter,
        setGalleryFilter,
        pickLocalFolder,
        revokeLocalShare,
        requestRemoteAccess,
        requestRemoteList,
        requestRemoteFile,
      }}
    >
      {children}

      {/* Hidden fallback directory picker kept mounted at root level */}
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

      {/* Global Real-Time Permission Popup (fires on ANY active tab!) */}
      <ActionSheet
        open={Boolean(incomingRequest)}
        onClose={() => {
          setIncomingRequest(null);
          session.sendFilesSignal({
            action: 'access_denied',
            fromRole: selfRole,
            targetRole: peerRole,
          });
        }}
        title="File Access Request"
      >
        {incomingRequest && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent-core)] flex items-center justify-center shrink-0">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-semibold leading-snug">
                  {incomingRequest.fromName} requests file access
                </p>
                <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                  Pick a folder to share live until you unlink it
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <RustButton
                variant="secondary"
                size="lg"
                fullWidth
                onClick={() => {
                  setIncomingRequest(null);
                  session.sendFilesSignal({
                    action: 'access_denied',
                    fromRole: selfRole,
                    targetRole: peerRole,
                  });
                }}
              >
                Refuse
              </RustButton>
              <RustButton
                variant="primary"
                size="lg"
                fullWidth
                disabled={pickingFolder}
                onClick={() => void pickLocalFolder()}
                className={pickingFolder ? 'btn-progress-sweep' : ''}
              >
                {pickingFolder ? <ArcSpinner size={15} /> : null}
                Accept &amp; Pick
              </RustButton>
            </div>
          </div>
        )}
      </ActionSheet>

      {/* Optional 6-Box OTP PIN Verification Sheet for Remote File Access */}
      <ActionSheet
        open={pinPromptOpen}
        onClose={() => setPinPromptOpen(false)}
        title="Enter 6-Digit PIN"
      >
        <div className="space-y-4 pt-1 text-center">
          <div className="w-11 h-11 mx-auto flex items-center justify-center">
            <svg viewBox="0 0 28 28" className="w-8 h-8" fill="none" aria-hidden="true">
              <path
                d="M9.5 12V8.8a4.5 4.5 0 0 1 9 0V12"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                className="text-[var(--text-primary)] opacity-85"
              />
              <rect
                x="6"
                y="12"
                width="16"
                height="11.5"
                rx="3.5"
                style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent-core)' }}
                strokeWidth="1.9"
              />
              <circle cx="14" cy="17.6" r="1.4" style={{ fill: 'var(--accent-grad-from)' }} />
            </svg>
          </div>
          <p className="font-display text-[15px] font-semibold">Enter PC Pairing PIN</p>
          <div
            className={`flex items-center justify-center gap-2 ${
              pinError ? 'animate-otp-shake' : ''
            }`}
          >
            {pinDigits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  pinInputsRef.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={1}
                value={digit}
                placeholder=" "
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(-1);
                  const next = [...pinDigits];
                  next[idx] = val;
                  setPinDigits(next);
                  setPinError(false);
                  if (val && idx < 5) {
                    pinInputsRef.current[idx + 1]?.focus();
                  }
                  if (next.every((d) => d.length === 1)) {
                    void verifyFileAccessPin(next.join(''));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Backspace' && !pinDigits[idx] && idx > 0) {
                    pinInputsRef.current[idx - 1]?.focus();
                  }
                }}
                className={`pin-digit-box w-10 h-12 rounded-[12px] text-center text-lg font-mono font-bold border-0 outline-none focus:outline-none focus:ring-0 transition-all ${
                  pinError ? 'pin-digit-error' : ''
                }`}
              />
            ))}
          </div>
          {pinError && <p className="text-xs text-[#EF4444]">Incorrect PIN — try again</p>}
        </div>
      </ActionSheet>
    </RemoteFilesContext.Provider>
  );
};

export function useRemoteFiles(): RemoteFilesContextValue {
  const ctx = useContext(RemoteFilesContext);
  if (!ctx) {
    throw new Error('useRemoteFiles must be used within RemoteFilesProvider');
  }
  return ctx;
}
