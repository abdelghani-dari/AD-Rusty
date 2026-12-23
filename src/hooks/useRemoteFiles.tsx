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
import { ActionSheet } from '../components/ActionSheet';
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

const MAX_REMOTE_FILE_BYTES = 18 * 1024 * 1024;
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
  fullCache: Record<string, { dataUrl: string; mimeType: string; name: string }>;
  loadingFilePath: string | null;
  pickLocalFolder: () => Promise<void>;
  revokeLocalShare: () => void;
  requestRemoteAccess: () => void;
  requestRemoteList: (dirPath: string) => void;
  requestRemoteFile: (entry: RemoteFileEntry, thumbnail: boolean, autoDownload?: boolean) => void;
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

  const [remoteAccessStatus, setRemoteAccessStatus] = useState<RemoteAccessStatus>('idle');
  const [remoteRootName, setRemoteRootName] = useState('');
  const [remoteDirPath, setRemoteDirPath] = useState('');
  const [remoteEntries, setRemoteEntries] = useState<RemoteFileEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);

  const dirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const fallbackFilesRef = useRef<Map<string, File>>(new Map());
  const [sharedRootName, setSharedRootName] = useState('');
  const [sharedItemCount, setSharedItemCount] = useState(0);
  const [incomingRequest, setIncomingRequest] = useState<{ fromName: string } | null>(null);

  // Optional PIN check modal before dispatching a remote access request
  const [pinPromptOpen, setPinPromptOpen] = useState(false);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [pinError, setPinError] = useState(false);
  const [pinVerifiedSession, setPinVerifiedSession] = useState(false);
  const pinInputsRef = useRef<Array<HTMLInputElement | null>>([]);

  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});
  const [fullCache, setFullCache] = useState<
    Record<string, { dataUrl: string; mimeType: string; name: string }>
  >({});
  const requestedThumbsRef = useRef<Set<string>>(new Set());
  const pendingDownloadsRef = useRef<Set<string>>(new Set());
  const [loadingFilePath, setLoadingFilePath] = useState<string | null>(null);

  const fallbackFolderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = fallbackFolderInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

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

  const pickLocalFolder = useCallback(async () => {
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

  const revokeLocalShare = useCallback(() => {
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

  // Global real-time files:signal listener (works regardless of active tab!)
  useEffect(() => {
    return session.subscribeFilesSignal((payload: RemoteFilesSignal) => {
      if (payload.fromRole === selfRole) return;
      if (payload.targetRole && payload.targetRole !== selfRole) return;

      switch (payload.action) {
        case 'access_request': {
          setIncomingRequest({ fromName: payload.fromName || peerLabel });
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
              const dataUrl =
                payload.thumbnail && mediaKind === 'image'
                  ? await buildImageThumbnailDataUrl(file, 360)
                  : await readFileAsDataUrl(file);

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
        fullCache,
        loadingFilePath,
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
              <div className="w-11 h-11 rounded-[14px] bg-[#EA580C]/16 text-[#EA580C] flex items-center justify-center shrink-0">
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
                onClick={() => void pickLocalFolder()}
              >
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
          <div className="w-11 h-11 mx-auto rounded-[14px] bg-[#EA580C]/16 text-[#EA580C] flex items-center justify-center">
            <Lock className="w-5 h-5" />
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
                className={`w-10 h-12 rounded-[12px] bg-[var(--bg-input)] text-center text-lg font-mono font-semibold focus:outline-none focus:ring-2 ${
                  pinError ? 'ring-2 ring-[#DC2626]' : 'focus:ring-[#EA580C]'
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
