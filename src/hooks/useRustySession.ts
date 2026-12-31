import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLocalMessages,
  deleteLocalMessages,
  loadLocalMessages,
  saveLocalMessage,
} from '../lib/localVault';
import {
  decryptJsonPayload,
  deriveEcdhSessionKey,
  derivePairKey,
  deriveRoomBaseKey,
  encryptJsonPayload,
  generateEcdhIdentity,
  type LocalEcdhIdentity,
} from '../lib/e2ee';
import {
  detectDeviceIdentity,
  getStableDeviceUid,
  saveCustomDeviceName,
} from '../lib/deviceInfo';
import {
  commitRemoteKeyboardToAndroid,
  dispatchAndroidRemoteSwipe,
  dispatchAndroidRemoteTouch,
  executeAndroidDeviceControl,
  getAndroidDeviceTelemetry,
  getAndroidNativeBridge,
  sanitizeServerOrigin,
  setAndroidBackgroundKeepAlive,
  syncAndroidRemoteKeyboardEndpoint,
} from '../lib/nativePermissions';
import type {
  ActivityToast,
  AudioChannel,
  AudioDevice,
  ChatFileAttachment,
  ChatMessage,
  ChatReplyPreview,
  ClipboardEntry,
  DesktopAppItem,
  DeviceControlAction,
  DeviceControlCommand,
  EncryptedEnvelope,
  GalleryPhoto,
  HandoffItem,
  HandoffKind,
  KeyboardEventPayload,
  MacroItem,
  MediaKind,
  MediaTransferProgress,
  MirrorControlPayload,
  NetworkDeviceControl,
  OtpMirrorItem,
  PeerDeviceTelemetry,
  PeerRole,
  ProximityState,
  RemoteFilesSignal,
  RoomStateSnapshot,
  TouchpadEventPayload,
  WebRtcSignalPayload,
  WorkspaceTabId,
} from '../types/rusty';
import { extractOtpCode, parseHandoffInput } from '../lib/smartDetectors';
import { normalizeMediaMime } from '../lib/mediaUrl';

const MAX_STREAM_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
const MAX_WS_FALLBACK_BYTES = 8 * 1024 * 1024; // 8 MB fallback only if HTTP upload unavailable

const SESSION_STORAGE_KEY = 'ad_rusty_host_room_v2';
const PIN_GRANT_STORAGE_PREFIX = 'ad_rusty_pin_grant_v2_';
const CHUNK_SIZE_CHARS = 48 * 1024;

function isNativeTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function applyKeyboardEventToFocusedElement(payload: KeyboardEventPayload): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || active === document.documentElement) {
    return false;
  }
  // Skip the KeyboardView receiver mirror textarea since subscribeKeyboard updates it directly
  if (active.dataset?.remoteKeyboardPad === 'true') {
    return false;
  }

  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (active.disabled || active.readOnly) return false;
    const unsupportedTypes = new Set([
      'button',
      'checkbox',
      'color',
      'file',
      'hidden',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ]);
    if (active instanceof HTMLInputElement && unsupportedTypes.has(active.type)) {
      return false;
    }

    const val = active.value;
    const start = active.selectionStart ?? val.length;
    const end = active.selectionEnd ?? val.length;

    const replaceRange = (from: number, to: number, insert: string) => {
      const safeFrom = Math.max(0, Math.min(val.length, from));
      const safeTo = Math.max(safeFrom, Math.min(val.length, to));
      const next = val.slice(0, safeFrom) + insert + val.slice(safeTo);
      setNativeInputValue(active, next);
      const caret = safeFrom + insert.length;
      try {
        active.setSelectionRange(caret, caret);
      } catch {
        // Some input types (e.g. number/email) disallow setSelectionRange
      }
    };

    if (payload.action === 'backspace') {
      const count = Math.max(1, Math.min(64, payload.deleteCount ?? 1));
      if (end > start) {
        replaceRange(start, end, '');
      } else {
        replaceRange(Math.max(0, start - count), start, '');
      }
      return true;
    }

    if (payload.action === 'text') {
      const del = Math.max(0, Math.min(64, payload.deleteCount ?? 0));
      const from = end > start ? start : Math.max(0, start - del);
      replaceRange(from, end, payload.text || '');
      return true;
    }

    if (payload.action === 'combo') {
      const key = (payload.key || '').toLowerCase();
      if (key === 'select_all') {
        active.select();
        return true;
      }
      if (key === 'copy') {
        const selected = val.slice(start, end);
        if (selected) void navigator.clipboard?.writeText(selected).catch(() => {});
        return true;
      }
      if (key === 'cut') {
        const selected = val.slice(start, end);
        if (selected) {
          void navigator.clipboard?.writeText(selected).catch(() => {});
          replaceRange(start, end, '');
        }
        return true;
      }
      if (key === 'paste') {
        void navigator.clipboard
          ?.readText()
          .then((clip) => {
            if (clip) replaceRange(start, end, clip);
          })
          .catch(() => {});
        return true;
      }
      if (key === 'undo') {
        try {
          document.execCommand('undo');
        } catch {
          // Ignore
        }
        return true;
      }
      return false;
    }

    if (payload.action === 'key') {
      const k = payload.key || '';
      if (k === 'Backspace') {
        if (end > start) replaceRange(start, end, '');
        else replaceRange(Math.max(0, start - 1), start, '');
        return true;
      }
      if (k === 'Delete') {
        if (end > start) replaceRange(start, end, '');
        else replaceRange(start, Math.min(val.length, start + 1), '');
        return true;
      }
      if (k === 'Enter') {
        if (active instanceof HTMLTextAreaElement) {
          replaceRange(start, end, '\n');
        } else {
          active.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })
          );
          active.dispatchEvent(
            new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true })
          );
          active.form?.requestSubmit?.();
        }
        return true;
      }
      if (k === 'ArrowLeft') {
        try {
          const nextPos = Math.max(0, start - 1);
          active.setSelectionRange(nextPos, nextPos);
        } catch {
          // Ignore
        }
        return true;
      }
      if (k === 'ArrowRight') {
        try {
          const nextPos = Math.min(val.length, end + 1);
          active.setSelectionRange(nextPos, nextPos);
        } catch {
          // Ignore
        }
        return true;
      }
      if (k === 'Home') {
        try {
          active.setSelectionRange(0, 0);
        } catch {
          // Ignore
        }
        return true;
      }
      if (k === 'End') {
        try {
          active.setSelectionRange(val.length, val.length);
        } catch {
          // Ignore
        }
        return true;
      }
      if (k === 'Escape') {
        active.blur();
        return true;
      }
    }
    return false;
  }

  if (active.isContentEditable) {
    try {
      if (payload.action === 'backspace') {
        const count = Math.max(1, Math.min(64, payload.deleteCount ?? 1));
        for (let i = 0; i < count; i += 1) {
          document.execCommand('delete');
        }
        return true;
      }
      if (payload.action === 'text') {
        const del = Math.max(0, Math.min(64, payload.deleteCount ?? 0));
        for (let i = 0; i < del; i += 1) {
          document.execCommand('delete');
        }
        if (payload.text) {
          document.execCommand('insertText', false, payload.text);
        }
        return true;
      }
      if (payload.action === 'key' && payload.key === 'Enter') {
        document.execCommand('insertLineBreak');
        return true;
      }
      if (payload.action === 'combo') {
        const key = (payload.key || '').toLowerCase();
        if (key === 'select_all') document.execCommand('selectAll');
        else if (key === 'undo') document.execCommand('undo');
        else if (key === 'copy') document.execCommand('copy');
        else if (key === 'cut') document.execCommand('cut');
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function readSavedHostRoom(): StoredRoomCreds | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY) || sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRoomCreds;
    if (parsed.roomId && parsed.token) return parsed;
  } catch {
    // Ignore
  }
  return null;
}

function saveHostRoom(creds: StoredRoomCreds) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(creds));
  } catch {
    // Ignore
  }
}

function readSavedPinGrant(roomId: string): string {
  if (!roomId) return '';
  try {
    return localStorage.getItem(`${PIN_GRANT_STORAGE_PREFIX}${roomId.toUpperCase()}`) || '';
  } catch {
    return '';
  }
}

function savePinGrant(roomId: string, grant: string) {
  if (!roomId) return;
  try {
    localStorage.setItem(`${PIN_GRANT_STORAGE_PREFIX}${roomId.toUpperCase()}`, grant);
  } catch {
    // Ignore storage error
  }
}

function clearSavedPinGrant(roomId: string) {
  if (!roomId) return;
  try {
    localStorage.removeItem(`${PIN_GRANT_STORAGE_PREFIX}${roomId.toUpperCase()}`);
  } catch {
    // Ignore storage error
  }
}

async function computeClipHash(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(clean);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest).slice(0, 16))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

function deduplicateClipboardEntries(entries: ClipboardEntry[]): ClipboardEntry[] {
  const seen = new Set<string>();
  const out: ClipboardEntry[] = [];
  for (const e of entries) {
    const clean = (e.text || '').trim();
    if (!clean) continue;
    const key = `${e.sourceRole}::${clean}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

export interface StoredRoomCreds {
  roomId: string;
  token: string;
  initialPin?: string;
  serverOrigin?: string;
  lanOrigin?: string;
  /** Monotonic nonce bumped on every QR scan so re-scanning the same room reconnects immediately */
  pairNonce?: number;
}

export type ConnectionPhase =
  | 'initializing'
  | 'pin_required'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export function detectMediaKind(mimeType: string, name: string): MediaKind {
  const lower = (mimeType || '').toLowerCase();
  const lowerName = (name || '').toLowerCase();
  if (lower.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(lowerName)) {
    return 'image';
  }
  if (lower.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v)$/.test(lowerName)) {
    return 'video';
  }
  if (lower.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/.test(lowerName)) {
    return 'audio';
  }
  return 'file';
}

async function measureMediaDimensions(
  file: File,
  mediaKind: MediaKind
): Promise<{ width?: number; height?: number }> {
  if (mediaKind !== 'image' && mediaKind !== 'video') return {};
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return {};
  const objectUrl = URL.createObjectURL(file);
  return new Promise<{ width?: number; height?: number }>((resolve) => {
    let settled = false;
    const done = (dims: { width?: number; height?: number }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore
      }
      resolve(dims);
    };
    const timer = window.setTimeout(() => done({}), 2500);
    if (mediaKind === 'image') {
      const img = new Image();
      img.onload = () =>
        done(
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : {}
        );
      img.onerror = () => done({});
      img.src = objectUrl;
    } else {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      const tryCapture = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          done({ width: video.videoWidth, height: video.videoHeight });
        }
      };
      video.onloadedmetadata = tryCapture;
      video.onloadeddata = tryCapture;
      video.onerror = () => done({});
      video.src = objectUrl;
    }
  });
}

async function compressImageIfNeeded(file: File, hdQuality: boolean): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
  if (!rawDataUrl) return '';
  if (hdQuality || !file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 450_000) {
    return rawDataUrl;
  }
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(rawDataUrl);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

interface IncomingChunkBuffer {
  meta: MediaTransferProgress;
  chunks: string[];
}

export function useRustySession(role: PeerRole, initialCreds?: StoredRoomCreds | null) {
  const [roomId, setRoomId] = useState<string>(initialCreds?.roomId || '');
  const [token, setToken] = useState<string>(initialCreds?.token || '');
  const [localPin, setLocalPin] = useState<string>(initialCreds?.initialPin || '');
  const [lanOrigin, setLanOrigin] = useState<string>(initialCreds?.lanOrigin || '');
  const [regenerating, setRegenerating] = useState<boolean>(false);
  const serverOrigin =
    role === 'mobile' ? sanitizeServerOrigin(initialCreds?.serverOrigin) : '';
  const apiBase = serverOrigin || '';
  const [pinGrant, setPinGrant] = useState<string>(() => {
    if (role !== 'mobile') return '';
    return readSavedPinGrant(initialCreds?.roomId || '');
  });
  const [clientId, setClientId] = useState<string>('');
  const [phase, setPhase] = useState<ConnectionPhase>('initializing');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [state, setState] = useState<RoomStateSnapshot | null>(null);
  const [toasts, setToasts] = useState<ActivityToast[]>([]);
  const [deviceUid] = useState<string>(() => getStableDeviceUid());
  const [deviceName, setDeviceName] = useState<string>(role === 'mobile' ? 'Android Phone' : 'Windows PC');
  const [deviceBrand, setDeviceBrand] = useState<string>(role === 'mobile' ? 'Android Phone' : 'Windows PC');
  const [identityReady, setIdentityReady] = useState(false);
  const [e2eeFingerprint, setE2eeFingerprint] = useState<string>('');
  const [e2eeMode, setE2eeMode] = useState<'ecdh' | 'room' | 'pair'>('room');
  const [activeTransfers, setActiveTransfers] = useState<MediaTransferProgress[]>([]);
  const [remoteKeyboardActive, setRemoteKeyboardActive] = useState<boolean>(false);
  const [remoteKeyboardActor, setRemoteKeyboardActor] = useState<PeerRole | null>(null);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [localTelemetry, setLocalTelemetry] = useState<PeerDeviceTelemetry | null>(null);
  const remoteKbTimeoutRef = useRef<number | null>(null);
  const lastSentTelemetryHashRef = useRef<string>('');
  const webChimeTimerRef = useRef<number | null>(null);
  const webChimeActiveRef = useRef<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualDisconnectedRef = useRef<boolean>(false);
  const ecdhIdentityRef = useRef<LocalEcdhIdentity | null>(null);
  const ecdhKeyRef = useRef<CryptoKey | null>(null);
  const roomKeyRef = useRef<CryptoKey | null>(null);
  const pairIdRef = useRef<string>('');
  const pairKeyRef = useRef<CryptoKey | null>(null);
  const devicePairKeyRef = useRef<CryptoKey | null>(null);
  const devicePairScopeRef = useRef<string>('');
  const incomingBuffersRef = useRef<Map<string, IncomingChunkBuffer>>(new Map());
  const outgoingChunksRef = useRef<
    Map<string, { chunks: string[]; messageId: string; createdAt: number }>
  >(new Map());
  const localHiddenIdsRef = useRef<Set<string>>(new Set());
  const localPinRef = useRef<string>(localPin);
  const securityRef = useRef<{
    disconnectOnExit: boolean;
    mutualDisconnect: boolean;
    requirePin?: boolean;
  }>({ disconnectOnExit: false, mutualDisconnect: false });

  const touchpadListenersRef = useRef<Set<(ev: TouchpadEventPayload) => void>>(new Set());
  const keyboardListenersRef = useRef<Set<(ev: KeyboardEventPayload) => void>>(new Set());
  const mirrorListenersRef = useRef<Set<(ev: MirrorControlPayload) => void>>(new Set());
  const webrtcListenersRef = useRef<Set<(ev: WebRtcSignalPayload) => void>>(new Set());
  const audioPcmListenersRef = useRef<
    Set<(ev: { senderRole: PeerRole; sampleRate: number; channels: number; pcm: string }) => void>
  >(new Set());
  const filesListenersRef = useRef<Set<(ev: RemoteFilesSignal) => void>>(new Set());
  const stateRef = useRef<RoomStateSnapshot | null>(null);
  stateRef.current = state;
  const lastNonZeroVolRef = useRef<number>(50);
  const audioOptimisticLockRef = useRef<{
    masterMutedUntil: number;
    masterMutedVal?: boolean;
    masterVolumeUntil: number;
    masterVolumeVal?: number;
    brightnessUntil: number;
    brightnessVal?: number;
    micMutedUntil: number;
    micMutedVal?: boolean;
  }>({
    masterMutedUntil: 0,
    masterVolumeUntil: 0,
    brightnessUntil: 0,
    micMutedUntil: 0,
  });
  const telemetryOptimisticRef = useRef<
    Record<string, { value: number | boolean | string; until: number; sentAt?: number }>
  >({});
  const lastControlResultTsRef = useRef<number>(0);

  const pushToast = useCallback((title: string, detail?: string, tone: ActivityToast['tone'] = 'neutral') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, detail, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  // Detect real device brand/model once and pre-warm ECDH keypair in parallel for instant QR/PIN handshake
  useEffect(() => {
    let active = true;
    void detectDeviceIdentity(role).then((id) => {
      if (!active) return;
      setDeviceName(id.name);
      setDeviceBrand(id.brand);
      setIdentityReady(true);
    });
    if (!ecdhIdentityRef.current && typeof crypto !== 'undefined' && crypto.subtle) {
      void generateEcdhIdentity()
        .then((ident) => {
          if (active && !ecdhIdentityRef.current) {
            ecdhIdentityRef.current = ident;
          }
        })
        .catch(() => {
          // Subtle crypto unavailable on insecure non-localhost origin
        });
    }
    return () => {
      active = false;
    };
  }, [role]);

  // Keep latest localPin & security flags in refs for pagehide listener & room rotation
  useEffect(() => {
    localPinRef.current = localPin;
  }, [localPin]);

  useEffect(() => {
    if (state?.security) {
      securityRef.current = {
        disconnectOnExit: state.security.disconnectOnExit,
        mutualDisconnect: state.security.mutualDisconnect,
        requirePin: state.security.requirePin,
      };
    }
  }, [state?.security]);

  const ensurePairKey = useCallback(async (nextPairId?: string): Promise<CryptoKey | null> => {
    const clean = (nextPairId || pairIdRef.current || '').trim().toLowerCase();
    if (!clean || typeof crypto === 'undefined' || !crypto.subtle) return null;
    if (pairIdRef.current === clean && pairKeyRef.current) {
      return pairKeyRef.current;
    }
    try {
      const key = await derivePairKey(clean);
      pairIdRef.current = clean;
      pairKeyRef.current = key;
      return key;
    } catch {
      return null;
    }
  }, []);

  const getVaultScopeId = useCallback(
    () => devicePairScopeRef.current || pairIdRef.current || roomId || undefined,
    [roomId]
  );

  const ensureDevicePairKey = useCallback(
    async (peers?: Array<{ role: string; deviceUid?: string }>) => {
      if (!peers || typeof crypto === 'undefined' || !crypto.subtle) return;
      const pcUid = peers.find((p) => p.role === 'pc')?.deviceUid;
      const mobUid = peers.find((p) => p.role === 'mobile')?.deviceUid;
      if (!pcUid || !mobUid) return;
      const scope = [pcUid, mobUid].sort().join('::');
      if (devicePairScopeRef.current === scope && devicePairKeyRef.current) return;
      try {
        const key = await derivePairKey(`device-pair:${scope}`);
        devicePairScopeRef.current = scope;
        devicePairKeyRef.current = key;
      } catch {
        // Ignore
      }
    },
    []
  );

  const getActiveCryptoKey = useCallback(async (): Promise<{
    key: CryptoKey | null;
    mode: 'ecdh' | 'room' | 'pair';
  }> => {
    if (devicePairKeyRef.current) return { key: devicePairKeyRef.current, mode: 'pair' };
    if (pairKeyRef.current) return { key: pairKeyRef.current, mode: 'pair' };
    if (ecdhKeyRef.current) return { key: ecdhKeyRef.current, mode: 'ecdh' };
    if (roomKeyRef.current) return { key: roomKeyRef.current, mode: 'room' };
    if (roomId && token && typeof crypto !== 'undefined' && crypto.subtle) {
      const derived = await deriveRoomBaseKey(roomId, token);
      roomKeyRef.current = derived;
      return { key: derived, mode: 'room' };
    }
    return { key: null, mode: 'room' };
  }, [roomId, token]);

  const decryptEnvelopeAuto = useCallback(
    async <T,>(envelope: EncryptedEnvelope): Promise<T | null> => {
      const candidates: Array<CryptoKey | null> = [];
      if (envelope.mode === 'pair') {
        candidates.push(devicePairKeyRef.current, pairKeyRef.current, ecdhKeyRef.current, roomKeyRef.current);
      } else if (envelope.mode === 'ecdh') {
        candidates.push(ecdhKeyRef.current, devicePairKeyRef.current, pairKeyRef.current, roomKeyRef.current);
      } else {
        candidates.push(roomKeyRef.current, devicePairKeyRef.current, pairKeyRef.current, ecdhKeyRef.current);
      }
      if (!roomKeyRef.current && roomId && token && typeof crypto !== 'undefined' && crypto.subtle) {
        try {
          roomKeyRef.current = await deriveRoomBaseKey(roomId, token);
          candidates.push(roomKeyRef.current);
        } catch {
          // Ignore
        }
      }
      for (const candidate of candidates) {
        if (!candidate) continue;
        try {
          return await decryptJsonPayload<T>(candidate, envelope);
        } catch {
          // Try next key
        }
      }
      return null;
    },
    [roomId, token]
  );

  const decryptMessageIfNeeded = useCallback(
    async (msg: ChatMessage): Promise<ChatMessage> => {
      if (!msg.encrypted || !msg.envelope) return msg;
      const decoded = await decryptEnvelopeAuto<{
        text?: string;
        replyTo?: ChatReplyPreview;
        attachment?: ChatFileAttachment;
      }>(msg.envelope);
      if (!decoded) {
        return { ...msg, text: 'Encrypted message' };
      }
      return {
        ...msg,
        text: typeof decoded.text === 'string' ? decoded.text : '',
        replyTo: decoded.replyTo,
        attachment: decoded.attachment,
      };
    },
    [decryptEnvelopeAuto]
  );

  const decryptClipboardEntryIfNeeded = useCallback(
    async (entry: ClipboardEntry): Promise<ClipboardEntry> => {
      if (!entry.encrypted || !entry.envelope) return entry;
      const decoded = await decryptEnvelopeAuto<{ text?: string }>(entry.envelope);
      if (!decoded) return { ...entry, text: '' };
      return { ...entry, text: typeof decoded.text === 'string' ? decoded.text : '' };
    },
    [decryptEnvelopeAuto]
  );

  // Discover real PC LAN IPv4 origin for QR pairing (critical for native Rust .exe)
  const refreshHostInfo = useCallback(async () => {
    if (role !== 'pc') return '';
    try {
      const res = await fetch('/api/host/info');
      if (!res.ok) return '';
      const info = (await res.json()) as { lanOrigin?: string };
      const clean = sanitizeServerOrigin(info.lanOrigin);
      if (clean) {
        setLanOrigin(clean);
        return clean;
      }
    } catch {
      // Ignore if unavailable
    }
    return '';
  }, [role]);

  const createFreshRoom = useCallback(
    async (manual = false) => {
      if (manual) setRegenerating(true);
      setPhase('initializing');
      setErrorMsg('');

      // Close existing socket cleanly before rotating room credentials
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Rotating room');
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }

      const existingPin = manual ? localPinRef.current || readSavedHostRoom()?.initialPin || '' : '';
      const existingRequirePin =
        manual ? securityRef.current.requirePin : undefined;

      let lastErr = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(`${apiBase}/api/rooms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              existingPin
                ? { preservePin: existingPin, requirePin: existingRequirePin }
                : {}
            ),
          });
          if (!res.ok) {
            lastErr = `Relay responded with ${res.status}`;
          } else {
            const data = (await res.json()) as StoredRoomCreds;
            if (data.roomId && data.token) {
              const keptPin = existingPin || data.initialPin || '';
              const savedCreds: StoredRoomCreds = { ...data, initialPin: keptPin };
              saveHostRoom(savedCreds);
              setRoomId(data.roomId);
              setToken(data.token);
              setLocalPin(keptPin);
              const cleanLan = sanitizeServerOrigin(data.lanOrigin);
              if (cleanLan) setLanOrigin(cleanLan);
              else void refreshHostInfo();
              if (manual) {
                setRegenerating(false);
                pushToast('New QR ready', `Room ${data.roomId}`, 'accent');
              }
              return savedCreds;
            }
            lastErr = 'Invalid room payload';
          }
        } catch {
          lastErr = 'Could not reach the AD Rusty local relay.';
        }
        if (attempt < 2) {
          await new Promise((r) => window.setTimeout(r, 280 * (attempt + 1)));
        }
      }

      if (manual) setRegenerating(false);
      setPhase('error');
      setErrorMsg(lastErr || 'Could not reach the AD Rusty local relay.');
      return null;
    },
    [apiBase, pushToast, refreshHostInfo]
  );

  // Bootstrap room credentials (zero-delay QR/PIN handoff; WebSocket enforces 4003/4001 in 1 RTT)
  useEffect(() => {
    let cancelled = false;

    async function initCreds() {
      if (role === 'pc') {
        void refreshHostInfo();
      }

      if (initialCreds?.roomId && initialCreds?.token) {
        const upperRoom = initialCreds.roomId.toUpperCase();
        const existingGrant = readSavedPinGrant(upperRoom);
        manualDisconnectedRef.current = false;
        setRoomId(upperRoom);
        setToken(initialCreds.token);
        if (existingGrant) {
          setPinGrant((prev) => prev || existingGrant);
        }
        setErrorMsg('');
        setPhase('initializing');

        // Non-blocking background verify ONLY to pick up lanOrigin (never delays WS connect)
        void fetch(
          `${apiBase}/api/rooms/${encodeURIComponent(upperRoom)}/verify?token=${encodeURIComponent(initialCreds.token)}`
        )
          .then(async (check) => {
            if (cancelled || !check.ok) return;
            const info = (await check.json()) as { lanOrigin?: string };
            if (!cancelled && info.lanOrigin) {
              const cleanLan = sanitizeServerOrigin(info.lanOrigin);
              if (cleanLan) setLanOrigin(cleanLan);
            }
          })
          .catch(() => {
            // WS close/error handler will surface reachability cleanly
          });
        return;
      }

      if (role === 'pc') {
        const parsed = readSavedHostRoom();
        if (parsed?.roomId && parsed?.token) {
          try {
            const check = await fetch(
              `/api/rooms/${encodeURIComponent(parsed.roomId)}/verify?token=${encodeURIComponent(parsed.token)}`
            );
            if (check.ok) {
              const info = (await check.json()) as { lanOrigin?: string };
              saveHostRoom(parsed);
              if (!cancelled) {
                setRoomId(parsed.roomId);
                setToken(parsed.token);
                if (parsed.initialPin) setLocalPin(parsed.initialPin);
                if (info.lanOrigin) {
                  const cleanLan = sanitizeServerOrigin(info.lanOrigin);
                  if (cleanLan) setLanOrigin(cleanLan);
                }
              }
              return;
            }
          } catch {
            // Fall through and create fresh room
          }
        }
        if (!cancelled) {
          await createFreshRoom(false);
        }
      }
    }

    void initCreds();
    return () => {
      cancelled = true;
    };
  }, [
    role,
    initialCreds?.roomId,
    initialCreds?.token,
    initialCreds?.serverOrigin,
    initialCreds?.pairNonce,
    apiBase,
    createFreshRoom,
    refreshHostInfo,
  ]);

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Submit 6-digit PIN from mobile before connecting WS
  const submitPairingPin = useCallback(
    async (pin: string): Promise<{ ok: boolean; error?: string }> => {
      if (!roomId || !token) return { ok: false, error: 'Missing room credentials' };
      try {
        const res = await fetch(`${apiBase}/api/rooms/verify-pin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId, token, pin: pin.trim() }),
        });
        const data = (await res.json()) as { ok?: boolean; pinGrant?: string; error?: string };
        if (!res.ok || !data.ok || !data.pinGrant) {
          return { ok: false, error: data.error || 'Incorrect password' };
        }
        savePinGrant(roomId, data.pinGrant);
        setPinGrant(data.pinGrant);
        setPhase('initializing');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Connection failed' };
      }
    },
    [apiBase, roomId, token]
  );

  // Establish WebSocket + ECDH P-256 End-to-End Encryption handshake
  useEffect(() => {
    if (!roomId || !token || !identityReady) return;
    if (phase === 'pin_required' || phase === 'disconnected') return;

    let disposed = false;
    let triggerConnect: (() => void) | null = null;
    let reconnectAttempt = 0;
    let lastWsActivityAt = Date.now();
    let connectStartedAt = 0;
    let connectTimeoutTimer: number | null = null;
    ecdhKeyRef.current = null;
    roomKeyRef.current = null;
    setE2eeMode('room');
    setE2eeFingerprint('');

    // Prepare crypto keys in parallel so WebSocket opens in 0ms without waiting on PBKDF2/ECDH
    const cryptoReadyPromise: Promise<void> = (async () => {
      try {
        if (typeof crypto !== 'undefined' && crypto.subtle) {
          const [derivedRoomKey, ecdhIdent] = await Promise.all([
            deriveRoomBaseKey(roomId, token),
            ecdhIdentityRef.current ? Promise.resolve(ecdhIdentityRef.current) : generateEcdhIdentity(),
          ]);
          if (!disposed) {
            roomKeyRef.current = derivedRoomKey;
            ecdhIdentityRef.current = ecdhIdent;
          }
        }
      } catch {
        // Subtle crypto unavailable on insecure non-localhost origin
      }
    })();

    function setupCryptoAndConnect() {
      if (disposed) return;

      function connect() {
        if (disposed) return;
        if (connectTimeoutTimer) {
          window.clearTimeout(connectTimeoutTimer);
          connectTimeoutTimer = null;
        }
        // Abort any previous hanging/stale socket before opening a fresh one
        const prevSock = wsRef.current;
        if (prevSock && prevSock.readyState !== WebSocket.CLOSED) {
          wsRef.current = null;
          try {
            prevSock.close(1000, 'Reconnecting');
          } catch {
            // Ignore
          }
        }
        let wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        let wsHost = window.location.host;
        if (apiBase) {
          try {
            const parsedOrigin = new URL(apiBase);
            wsProto = parsedOrigin.protocol === 'https:' ? 'wss:' : 'ws:';
            wsHost = parsedOrigin.host;
          } catch {
            // Fallback to current window host
          }
        }
        const params = new URLSearchParams({
          room: roomId,
          token,
          role,
          name: deviceName,
          brand: deviceBrand,
          uid: deviceUid,
        });
        if (pinGrant) params.set('pinGrant', pinGrant);
        const wsUrl = `${wsProto}//${wsHost}/ws?${params.toString()}`;
        connectStartedAt = Date.now();
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        // Fast 4.5s connect timeout so dead LAN IPs never stall in CONNECTING for 60s
        connectTimeoutTimer = window.setTimeout(() => {
          if (disposed || wsRef.current !== ws) return;
          if (ws.readyState === WebSocket.CONNECTING) {
            try {
              ws.close(4000, 'Connect timeout');
            } catch {
              // Ignore
            }
          }
        }, 4_500);

        ws.addEventListener('open', () => {
          if (disposed || wsRef.current !== ws) return;
          if (connectTimeoutTimer) {
            window.clearTimeout(connectTimeoutTimer);
            connectTimeoutTimer = null;
          }
          reconnectAttempt = 0;
          lastWsActivityAt = Date.now();
          setPhase('connected');
          setErrorMsg('');
          const sendPubKey = () => {
            if (disposed || ws.readyState !== WebSocket.OPEN || !ecdhIdentityRef.current) return;
            ws.send(
              JSON.stringify({
                type: 'e2ee:pubkey',
                publicJwk: ecdhIdentityRef.current.publicJwk,
              })
            );
          };
          if (ecdhIdentityRef.current) {
            sendPubKey();
          } else {
            void cryptoReadyPromise.then(sendPubKey);
          }
        });

        // Serialize media:* frames per socket so media:complete NEVER overtakes async chunk decryption on cold start
        let mediaQueue: Promise<void> = Promise.resolve();
        const enqueueMediaTask = (fn: () => Promise<void> | void) => {
          mediaQueue = mediaQueue.then(async () => {
            if (disposed) return;
            try {
              await fn();
            } catch {
              // Keep queue alive
            }
          });
        };

        ws.addEventListener('message', async (ev) => {
          if (disposed) return;
          lastWsActivityAt = Date.now();
          try {
            const msg = JSON.parse(String(ev.data));
            if (!msg || typeof msg.type !== 'string') return;
            if (msg.type === 'pong') {
              if (typeof msg.clientTs === 'number') {
                const rtt = Math.max(1, Math.min(9999, Math.round(Date.now() - msg.clientTs)));
                setPingMs(rtt);
              }
              return;
            }

            switch (msg.type) {
              case 'e2ee:pubkey': {
                if (!ecdhIdentityRef.current) {
                  await cryptoReadyPromise;
                }
                if (msg.publicJwk && ecdhIdentityRef.current) {
                  try {
                    const derived = await deriveEcdhSessionKey(
                      ecdhIdentityRef.current.keyPair.privateKey,
                      ecdhIdentityRef.current.publicJwk,
                      msg.publicJwk as JsonWebKey,
                      roomId
                    );
                    ecdhKeyRef.current = derived.key;
                    setE2eeMode('ecdh');
                    setE2eeFingerprint(derived.fingerprint);
                  } catch {
                    // Ignore malformed key
                  }
                }
                break;
              }

              case 'room:init':
              case 'room:pair_synced': {
                if (msg.type === 'room:init') {
                  setClientId(msg.clientId || '');
                }
                const snapshot = msg.state as RoomStateSnapshot;
                if (snapshot.pairId) {
                  await ensurePairKey(snapshot.pairId);
                }
                await ensureDevicePairKey(snapshot.peers);
                const vaultScope = devicePairScopeRef.current || snapshot.pairId || snapshot.roomId || roomId;
                const localMsgs = await loadLocalMessages(vaultScope);
                const localIdSet = new Set(localMsgs.map((m) => m.id));
                const remoteSlice = (snapshot.messages || []).slice(-60);
                // Decrypt in small sequential batches & skip corrupt >2 MB legacy inline ciphertexts to prevent startup OOM
                const decryptedRemote: ChatMessage[] = [];
                for (let i = 0; i < remoteSlice.length; i += 6) {
                  const batch = remoteSlice.slice(i, i + 6).map((m) => {
                    if (m.encrypted && m.envelope && typeof m.envelope.ct === 'string' && m.envelope.ct.length > 2_000_000) {
                      return Promise.resolve({ ...m, encrypted: false, envelope: undefined, text: m.text || 'Media attachment' });
                    }
                    return decryptMessageIfNeeded(m);
                  });
                  const resolved = await Promise.all(batch);
                  decryptedRemote.push(...resolved);
                }
                const mergedMap = new Map<string, ChatMessage>();
                for (const m of localMsgs) {
                  if (!localHiddenIdsRef.current.has(m.id)) mergedMap.set(m.id, m);
                }
                for (const m of decryptedRemote) {
                  if (!localHiddenIdsRef.current.has(m.id)) {
                    const existing = mergedMap.get(m.id);
                    if (existing && m.text === 'Encrypted message' && existing.text && existing.text !== 'Encrypted message') {
                      continue;
                    }
                    mergedMap.set(m.id, m);
                    if (m.text !== 'Encrypted message' && !localIdSet.has(m.id)) {
                      void saveLocalMessage(m, vaultScope);
                    }
                  }
                }
                const mergedMessages = Array.from(mergedMap.values())
                  .sort((a, b) => a.createdAt - b.createdAt)
                  .slice(-80);
                const decryptedClipEntries = deduplicateClipboardEntries(
                  await Promise.all(
                    (snapshot.clipboard.entries || []).map((e) => decryptClipboardEntryIfNeeded(e))
                  )
                );
                setState({
                  ...snapshot,
                  messages: mergedMessages,
                  clipboard: {
                    ...snapshot.clipboard,
                    entries: decryptedClipEntries,
                    text: decryptedClipEntries[0]?.text || snapshot.clipboard.text || '',
                  },
                });
                break;
              }

              case 'room:peers': {
                void ensureDevicePairKey(msg.peers);
                setState((prev) => (prev ? { ...prev, peers: msg.peers } : prev));
                break;
              }

              case 'security:updated': {
                setState((prev) => (prev ? { ...prev, security: msg.security } : prev));
                break;
              }

              case 'session:mutual_disconnect': {
                disposed = true;
                manualDisconnectedRef.current = true;
                clearSavedPinGrant(roomId);
                setPinGrant('');
                setPhase('disconnected');
                setState((prev) =>
                  prev ? { ...prev, peers: prev.peers.filter((p) => p.role === role) } : prev
                );
                pushToast('Disconnected', `${msg.actor || 'Paired device'} ended the session`, 'warning');
                break;
              }

              case 'chat:message': {
                const rawIncoming = msg.message as ChatMessage;
                const incoming = await decryptMessageIfNeeded(rawIncoming);
                if (localHiddenIdsRef.current.has(incoming.id)) break;
                void saveLocalMessage(incoming, getVaultScopeId());
                if (
                  incoming.senderRole !== role &&
                  (document.hidden || !document.hasFocus()) &&
                  typeof Notification !== 'undefined' &&
                  Notification.permission === 'granted'
                ) {
                  try {
                    const body =
                      incoming.text?.trim() ||
                      (incoming.attachment ? `Sent ${incoming.attachment.name}` : 'New message');
                    new Notification(incoming.senderName || 'AD Rusty', {
                      body: body.slice(0, 140),
                      icon: '/pwa-192x192.png',
                      badge: '/pwa-192x192.png',
                      tag: 'ad-rusty-message',
                    });
                  } catch {
                    // Ignore notification restriction
                  }
                }
                setState((prev) => {
                  if (!prev) return prev;
                  if (prev.messages.some((m) => m.id === incoming.id)) return prev;
                  return { ...prev, messages: [...prev.messages, incoming] };
                });
                break;
              }

              case 'chat:deleted_everyone': {
                const ids = Array.isArray(msg.messageIds) ? (msg.messageIds as string[]) : [];
                if (ids.length === 0) break;
                const idSet = new Set(ids);
                void deleteLocalMessages(ids);
                setState((prev) =>
                  prev ? { ...prev, messages: prev.messages.filter((m) => !idSet.has(m.id)) } : prev
                );
                break;
              }

              case 'chat:starred': {
                const targetId = String(msg.messageId || '');
                const starred = Boolean(msg.starred);
                if (!targetId) break;
                setState((prev) => {
                  if (!prev) return prev;
                  const nextMessages = prev.messages.map((m) => {
                    if (m.id !== targetId) return m;
                    const updated = { ...m, starred };
                    void saveLocalMessage(updated, getVaultScopeId());
                    return updated;
                  });
                  return { ...prev, messages: nextMessages };
                });
                break;
              }

              case 'chat:cleared': {
                void clearLocalMessages(getVaultScopeId());
                setState((prev) => (prev ? { ...prev, messages: [] } : prev));
                break;
              }

              case 'media:start': {
                enqueueMediaTask(() => {
                  const p = msg.payload as {
                    transferId: string;
                    name: string;
                    mimeType: string;
                    sizeBytes: number;
                    mediaKind: MediaKind;
                    totalChunks: number;
                    replyTo?: ChatReplyPreview;
                    hdQuality?: boolean;
                    width?: number;
                    height?: number;
                  };
                  if (!p?.transferId) return;
                  const meta: MediaTransferProgress = {
                    transferId: p.transferId,
                    senderRole: msg.senderRole as PeerRole,
                    senderName: String(msg.senderName || 'Peer'),
                    name: p.name,
                    mimeType: p.mimeType,
                    sizeBytes: p.sizeBytes,
                    mediaKind: p.mediaKind,
                    receivedChunks: 0,
                    totalChunks: Math.max(1, p.totalChunks),
                    percent: 2,
                    direction: 'receiving',
                    startedAt: Date.now(),
                    replyTo: p.replyTo,
                    hdQuality: p.hdQuality,
                    width: typeof p.width === 'number' && p.width > 0 ? p.width : undefined,
                    height: typeof p.height === 'number' && p.height > 0 ? p.height : undefined,
                  };
                  incomingBuffersRef.current.set(p.transferId, {
                    meta,
                    chunks: new Array(meta.totalChunks).fill(''),
                  });
                  setActiveTransfers((prev) => [
                    ...prev.filter((t) => t.transferId !== p.transferId),
                    meta,
                  ]);
                });
                break;
              }

              case 'media:chunk': {
                enqueueMediaTask(async () => {
                  const p = msg.payload as {
                    transferId: string;
                    chunkIndex: number;
                    envelope?: EncryptedEnvelope;
                    chunk?: string;
                  };
                  const entry = incomingBuffersRef.current.get(p?.transferId);
                  if (!entry) return;
                  let chunkData = p.chunk || '';
                  if (p.envelope) {
                    let dec = await decryptEnvelopeAuto<{ chunk: string }>(p.envelope);
                    // On a fresh connection, peer key exchange can finish milliseconds after the first media chunk.
                    if (!dec) {
                      await new Promise((r) => window.setTimeout(r, 250));
                      dec = await decryptEnvelopeAuto<{ chunk: string }>(p.envelope);
                    }
                    if (dec && typeof dec.chunk === 'string') chunkData = dec.chunk;
                  }
                  entry.chunks[p.chunkIndex] = chunkData;
                  entry.meta.receivedChunks = entry.chunks.filter(Boolean).length;
                  entry.meta.percent = Math.min(
                    99,
                    Math.max(4, Math.round((entry.meta.receivedChunks / entry.meta.totalChunks) * 100))
                  );
                  const updatedMeta = { ...entry.meta };
                  setActiveTransfers((prev) =>
                    prev.map((t) => (t.transferId === p.transferId ? updatedMeta : t))
                  );
                });
                break;
              }

              case 'media:complete': {
                enqueueMediaTask(() => {
                  const p = msg.payload as { transferId: string; messageId: string; createdAt: number };
                  const entry = incomingBuffersRef.current.get(p?.transferId);
                  if (!entry) return;
                  const missingIndices: number[] = [];
                  for (let idx = 0; idx < entry.meta.totalChunks; idx++) {
                    if (!entry.chunks[idx]) missingIndices.push(idx);
                  }
                  if (missingIndices.length > 0 && ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        type: 'media:retry',
                        payload: {
                          transferId: p.transferId,
                          missingIndices: missingIndices.slice(0, 40),
                          messageId: p.messageId,
                          createdAt: p.createdAt,
                        },
                      })
                    );
                    return;
                  }

                  const fullDataUrl = entry.chunks.join('');
                  incomingBuffersRef.current.delete(p.transferId);
                  setActiveTransfers((prev) => prev.filter((t) => t.transferId !== p.transferId));
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        type: 'media:ack',
                        payload: { transferId: p.transferId },
                      })
                    );
                  }
                  if (/^data:[^,]*;base64,/i.test(fullDataUrl)) {
                    const assembled: ChatMessage = {
                      id: p.messageId || `msg-${p.transferId}`,
                      senderRole: entry.meta.senderRole,
                      senderName: entry.meta.senderName,
                      text: '',
                      createdAt: p.createdAt || Date.now(),
                      kind: 'file',
                      encrypted: true,
                      replyTo: entry.meta.replyTo,
                      attachment: {
                        name: entry.meta.name,
                        mimeType: entry.meta.mimeType,
                        sizeBytes: entry.meta.sizeBytes,
                        dataUrl: fullDataUrl,
                        mediaKind: entry.meta.mediaKind,
                        isImage: entry.meta.mediaKind === 'image',
                        isVideo: entry.meta.mediaKind === 'video',
                        isAudio: entry.meta.mediaKind === 'audio',
                        hdQuality: entry.meta.hdQuality,
                        width: entry.meta.width,
                        height: entry.meta.height,
                      },
                    };
                    void saveLocalMessage(assembled, getVaultScopeId());
                    setState((prev) => {
                      if (!prev) return prev;
                      if (prev.messages.some((m) => m.id === assembled.id)) return prev;
                      return { ...prev, messages: [...prev.messages, assembled] };
                    });
                  }
                });
                break;
              }

              case 'media:retry': {
                enqueueMediaTask(async () => {
                  const p = msg.payload as {
                    transferId: string;
                    missingIndices: number[];
                    messageId: string;
                    createdAt: number;
                  };
                  const cached = outgoingChunksRef.current.get(p?.transferId);
                  if (!cached || !Array.isArray(p.missingIndices)) return;
                  const { key, mode } = await getActiveCryptoKey();
                  for (const idx of p.missingIndices) {
                    const chunk = cached.chunks[idx];
                    if (typeof chunk !== 'string') continue;
                    if (ws.readyState !== WebSocket.OPEN) break;
                    if (key) {
                      const envelope = await encryptJsonPayload(key, { chunk }, mode);
                      ws.send(
                        JSON.stringify({
                          type: 'media:chunk',
                          payload: { transferId: p.transferId, chunkIndex: idx, envelope },
                        })
                      );
                    } else {
                      ws.send(
                        JSON.stringify({
                          type: 'media:chunk',
                          payload: { transferId: p.transferId, chunkIndex: idx, chunk },
                        })
                      );
                    }
                  }
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        type: 'media:complete',
                        payload: {
                          transferId: p.transferId,
                          messageId: cached.messageId,
                          createdAt: cached.createdAt,
                        },
                      })
                    );
                  }
                });
                break;
              }

              case 'media:ack': {
                const p = msg.payload as { transferId: string };
                if (p?.transferId) {
                  outgoingChunksRef.current.delete(p.transferId);
                }
                break;
              }

              case 'media:cancel': {
                const p = msg.payload as { transferId: string };
                if (p?.transferId) {
                  incomingBuffersRef.current.delete(p.transferId);
                  outgoingChunksRef.current.delete(p.transferId);
                  setActiveTransfers((prev) => prev.filter((t) => t.transferId !== p.transferId));
                }
                break;
              }

              case 'clipboard:updated': {
                const incomingClip = msg.clipboard as RoomStateSnapshot['clipboard'];
                const decryptedEntries = deduplicateClipboardEntries(
                  await Promise.all(
                    (incomingClip.entries || []).map((e) => decryptClipboardEntryIfNeeded(e))
                  )
                );
                const latestText = decryptedEntries[0]?.text || incomingClip.text || '';
                setState((prev) =>
                  prev
                    ? {
                        ...prev,
                        clipboard: {
                          ...incomingClip,
                          entries: decryptedEntries,
                          text: latestText,
                        },
                      }
                    : prev
                );
                // If Live Auto-Sync is enabled and the update came from the remote peer, write to local clipboard
                if (
                  incomingClip.liveSyncEnabled &&
                  msg.latestEntry &&
                  msg.latestEntry.sourceRole !== (role === 'mobile' ? 'mobile' : 'pc') &&
                  latestText
                ) {
                  if (role === 'pc') {
                    void fetch('/api/clipboard/write', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ text: latestText }),
                    }).catch(() => {});
                  } else {
                    getAndroidNativeBridge()?.writeClipboardText?.(latestText);
                  }
                  if (document.hasFocus()) {
                    void navigator.clipboard?.writeText(latestText).catch(() => {});
                  }
                }
                break;
              }

              case 'clipboard:request_sync': {
                // Remote peer requested our live clipboard text — use native Android bridge or browser API
                if ((msg.actor || msg.requesterRole) !== role) {
                  void (async () => {
                    try {
                      const nativeClip = role === 'mobile' ? getAndroidNativeBridge()?.readClipboardText?.() : '';
                      const text = nativeClip && nativeClip.trim()
                        ? nativeClip
                        : await navigator.clipboard?.readText();
                      const clean = (text || '').trim();
                      if (!clean) return;
                      const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                      const contentHash = await computeClipHash(clean);
                      const { key, mode } = await getActiveCryptoKey();
                      if (ws.readyState !== WebSocket.OPEN) return;
                      if (key) {
                        const envelope = await encryptJsonPayload(key, { text: clean }, mode);
                        ws.send(JSON.stringify({ type: 'clipboard:set', id, contentHash, envelope }));
                      } else {
                        ws.send(JSON.stringify({ type: 'clipboard:set', id, contentHash, text: clean }));
                      }
                    } catch {
                      // Browser denied clipboard read when unfocused; native Rust host handles PC automatically
                    }
                  })();
                }
                break;
              }

              case 'audio:updated': {
                const incoming = msg.audio;
                const nowMs = Date.now();
                const lock = audioOptimisticLockRef.current;
                if (incoming && typeof incoming.masterVolume === 'number' && incoming.masterVolume > 0 && !incoming.masterMuted) {
                  lastNonZeroVolRef.current = incoming.masterVolume;
                }
                const mergedAudio = {
                  ...incoming,
                  masterVolume: (() => {
                    if (
                      nowMs < lock.masterVolumeUntil &&
                      typeof lock.masterVolumeVal === 'number'
                    ) {
                      if (
                        typeof incoming.masterVolume === 'number' &&
                        Math.abs(incoming.masterVolume - lock.masterVolumeVal) <= 1
                      ) {
                        lock.masterVolumeUntil = 0;
                        return incoming.masterVolume;
                      }
                      return lock.masterVolumeVal;
                    }
                    return incoming.masterVolume;
                  })(),
                  brightness: (() => {
                    if (nowMs < lock.brightnessUntil && typeof lock.brightnessVal === 'number') {
                      if (
                        typeof incoming.brightness === 'number' &&
                        Math.abs(incoming.brightness - lock.brightnessVal) <= 1
                      ) {
                        lock.brightnessUntil = 0;
                        return incoming.brightness;
                      }
                      return lock.brightnessVal;
                    }
                    return incoming.brightness;
                  })(),
                  masterMuted: (() => {
                    if (
                      nowMs < lock.masterMutedUntil &&
                      typeof lock.masterMutedVal === 'boolean'
                    ) {
                      if (incoming.masterMuted === lock.masterMutedVal) {
                        lock.masterMutedUntil = 0;
                      }
                      return lock.masterMutedVal;
                    }
                    return incoming.masterMuted;
                  })(),
                  micMuted: (() => {
                    if (nowMs < lock.micMutedUntil && typeof lock.micMutedVal === 'boolean') {
                      if (incoming.micMuted === lock.micMutedVal) {
                        lock.micMutedUntil = 0;
                      }
                      return lock.micMutedVal;
                    }
                    return incoming.micMuted;
                  })(),
                };
                setState((prev) => (prev ? { ...prev, audio: mergedAudio } : prev));
                if (msg.bluetoothChange && msg.bluetoothChange.host === 'phone' && role === 'mobile') {
                  getAndroidNativeBridge()?.setBluetoothEnabled?.(Boolean(msg.bluetoothChange.enabled));
                }
                if (msg.switchedDevice && msg.actor !== role) {
                  pushToast(
                    `${msg.switchedDevice.host === 'pc' ? 'PC' : 'Phone'} ${msg.switchedDevice.kind}`,
                    msg.switchedDevice.name,
                    'accent'
                  );
                }
                break;
              }

              case 'handoff:received': {
                const item = msg.item as HandoffItem | undefined;
                const list = Array.isArray(msg.handoffs) ? (msg.handoffs as HandoffItem[]) : undefined;
                setState((prev) =>
                  prev
                    ? {
                        ...prev,
                        handoffs: list ?? (item ? [item, ...(prev.handoffs || []).filter((h) => h.id !== item.id)].slice(0, 30) : prev.handoffs),
                      }
                    : prev
                );
                if (item && item.targetRole === (role === 'mobile' ? 'mobile' : 'pc')) {
                  const dedupeKey = `${item.id}:${item.createdAt}`;
                  const seenSet =
                    ((window as unknown as { __adRustyOpenedHandoffs?: Set<string> })
                      .__adRustyOpenedHandoffs ??= new Set<string>());
                  if (!seenSet.has(dedupeKey)) {
                    seenSet.add(dedupeKey);
                    if (seenSet.size > 60) {
                      const first = seenSet.values().next().value;
                      if (first) seenSet.delete(first);
                    }
                    if (role === 'mobile') {
                      const openedNative = getAndroidNativeBridge()?.openExternalUrl?.(item.url);
                      if (!openedNative) {
                        const anchor = document.createElement('a');
                        anchor.href = item.url;
                        anchor.target = '_blank';
                        anchor.rel = 'noopener noreferrer';
                        document.body.appendChild(anchor);
                        anchor.click();
                        anchor.remove();
                      }
                    } else if (role === 'pc' && !msg.serverOpened) {
                      void fetch(`${apiBase}/api/handoff/open`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url: item.url }),
                      }).catch(() => {});
                    }
                  }
                }
                break;
              }

              case 'handoff:updated': {
                const list = Array.isArray(msg.handoffs) ? (msg.handoffs as HandoffItem[]) : [];
                setState((prev) => (prev ? { ...prev, handoffs: list } : prev));
                break;
              }

              case 'otp:received': {
                const item = msg.item as OtpMirrorItem | undefined;
                const feed = Array.isArray(msg.otpFeed) ? (msg.otpFeed as OtpMirrorItem[]) : undefined;
                setState((prev) =>
                  prev
                    ? {
                        ...prev,
                        otpFeed: feed ?? (item ? [item, ...(prev.otpFeed || []).filter((o) => o.id !== item.id)].slice(0, 40) : prev.otpFeed),
                      }
                    : prev
                );
                if (item && role === 'pc' && item.sourceRole === 'mobile') {
                  if (item.code && item.autoCopied !== false) {
                    void fetch(`${apiBase}/api/clipboard/write`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ text: item.code }),
                    }).catch(() => {});
                    if (document.hasFocus()) {
                      void navigator.clipboard?.writeText(item.code).catch(() => {});
                    }
                    pushToast(`Code ${item.code} copied`, `${item.appName} · ${item.sender}`, 'accent');
                  } else {
                    pushToast(item.sender || item.appName, item.body.slice(0, 72), 'neutral');
                  }
                  window.dispatchEvent(new CustomEvent('ad-rusty-otp-arrived', { detail: item }));
                }
                break;
              }

              case 'otp:updated': {
                const feed = Array.isArray(msg.otpFeed) ? (msg.otpFeed as OtpMirrorItem[]) : [];
                setState((prev) => (prev ? { ...prev, otpFeed: feed } : prev));
                break;
              }

              case 'network:controls_updated': {
                const controls = (msg.controls || {}) as Record<string, NetworkDeviceControl>;
                setState((prev) => (prev ? { ...prev, networkControls: controls } : prev));
                break;
              }

              case 'apps:updated': {
                setState((prev) => (prev ? { ...prev, apps: msg.apps } : prev));
                break;
              }

              case 'apps:remote_uninstall_updated': {
                const allowed = Boolean(msg.allowed);
                setState((prev) => (prev ? { ...prev, allowRemoteUninstall: allowed } : prev));
                break;
              }

              case 'app:uninstalled': {
                setState((prev) => (prev ? { ...prev, apps: msg.apps || prev.apps } : prev));
                pushToast(
                  msg.ok === false ? `Could not uninstall ${msg.name}` : `Uninstalling ${msg.name}`,
                  msg.detail || (msg.removeLeftovers ? 'Removing app and leftover files' : 'Running uninstaller'),
                  msg.ok === false ? 'warning' : 'neutral'
                );
                break;
              }

              case 'app:launched': {
                setState((prev) => (prev ? { ...prev, apps: msg.apps || prev.apps } : prev));
                pushToast(`Launched ${msg.name}`, msg.executable, 'accent');
                break;
              }

              case 'processes:updated': {
                setState((prev) => (prev ? { ...prev, processes: msg.processes } : prev));
                break;
              }

              case 'process:killed': {
                setState((prev) => (prev ? { ...prev, processes: msg.processes } : prev));
                pushToast(`Closed ${msg.name}`, `PID ${msg.pid}`, 'warning');
                break;
              }

              case 'macros:updated': {
                setState((prev) => (prev ? { ...prev, macros: msg.macros } : prev));
                break;
              }

              case 'touchpad:event': {
                const payload = msg.payload as TouchpadEventPayload;
                touchpadListenersRef.current.forEach((fn) => fn(payload));
                break;
              }

              case 'keyboard:focus': {
                const actor = (typeof msg.actor === 'string' ? msg.actor : '') as PeerRole | '';
                const active = Boolean(msg.active);
                if (actor && actor !== role) {
                  if (remoteKbTimeoutRef.current) {
                    window.clearTimeout(remoteKbTimeoutRef.current);
                    remoteKbTimeoutRef.current = null;
                  }
                  setRemoteKeyboardActive(active);
                  setRemoteKeyboardActor(active ? actor : null);
                  if (active) {
                    remoteKbTimeoutRef.current = window.setTimeout(() => {
                      setRemoteKeyboardActive(false);
                      setRemoteKeyboardActor(null);
                      remoteKbTimeoutRef.current = null;
                    }, 15000);
                  }
                }
                break;
              }

              case 'keyboard:event': {
                const payload = msg.payload as KeyboardEventPayload;
                const actor = typeof msg.actor === 'string' ? msg.actor : '';
                if (payload && actor !== role) {
                  if (remoteKbTimeoutRef.current) {
                    window.clearTimeout(remoteKbTimeoutRef.current);
                  }
                  setRemoteKeyboardActive(true);
                  setRemoteKeyboardActor((actor as PeerRole) || (role === 'pc' ? 'mobile' : 'pc'));
                  remoteKbTimeoutRef.current = window.setTimeout(() => {
                    setRemoteKeyboardActive(false);
                    setRemoteKeyboardActor(null);
                    remoteKbTimeoutRef.current = null;
                  }, 3200);
                  if (role === 'mobile' && payload.direction === 'to-phone') {
                    const handledByNative = commitRemoteKeyboardToAndroid(payload);
                    if (!handledByNative) {
                      applyKeyboardEventToFocusedElement(payload);
                    }
                  } else if (
                    role === 'pc' &&
                    payload.direction === 'to-pc' &&
                    !isNativeTauriRuntime()
                  ) {
                    applyKeyboardEventToFocusedElement(payload);
                  }
                  keyboardListenersRef.current.forEach((fn) => fn(payload));
                }
                break;
              }

              case 'mirror:control': {
                const payload = msg.payload as MirrorControlPayload;
                const actor = typeof msg.actor === 'string' ? msg.actor : '';
                if (payload && role === 'mobile' && actor !== 'mobile') {
                  if (
                    payload.kind === 'swipe' &&
                    typeof payload.endXRatio === 'number' &&
                    typeof payload.endYRatio === 'number'
                  ) {
                    dispatchAndroidRemoteSwipe(
                      payload.xRatio ?? 0.5,
                      payload.yRatio ?? 0.5,
                      payload.endXRatio,
                      payload.endYRatio,
                      payload.durationMs ?? 180
                    );
                  } else {
                    const gestureKind =
                      payload.kind === 'nav' && payload.navAction
                        ? payload.navAction
                        : payload.kind || 'click';
                    dispatchAndroidRemoteTouch(
                      payload.xRatio ?? 0.5,
                      payload.yRatio ?? 0.5,
                      gestureKind,
                      payload.scrollY ?? 0
                    );
                  }
                }
                mirrorListenersRef.current.forEach((fn) => fn(payload));
                break;
              }

              case 'mirror:launch_scrcpy': {
                pushToast('Native scrcpy triggered', 'Windows Bridge launching', 'accent');
                break;
              }

              case 'audio:pcm': {
                const pcm = typeof msg.pcm === 'string' ? msg.pcm : '';
                if (pcm) {
                  const ev = {
                    senderRole: (msg.senderRole as PeerRole) || 'pc',
                    sampleRate: Number(msg.sampleRate) || 48000,
                    channels: Number(msg.channels) || 2,
                    pcm,
                  };
                  audioPcmListenersRef.current.forEach((fn) => fn(ev));
                }
                break;
              }

              case 'webrtc:signal': {
                const payload = msg.payload as WebRtcSignalPayload;
                webrtcListenersRef.current.forEach((fn) => fn(payload));
                break;
              }

              case 'files:signal': {
                const payload = msg.payload as RemoteFilesSignal;
                filesListenersRef.current.forEach((fn) => fn(payload));
                break;
              }

              case 'gallery:updated': {
                setState((prev) => (prev ? { ...prev, gallery: msg.gallery } : prev));
                break;
              }

              case 'proximity:updated': {
                setState((prev) => (prev ? { ...prev, proximity: msg.proximity } : prev));
                break;
              }

              case 'proximity:locked': {
                setState((prev) => (prev ? { ...prev, proximity: msg.proximity } : prev));
                pushToast('PC Locked', 'Proximity guard engaged', 'warning');
                break;
              }

              case 'proximity:unlocked': {
                setState((prev) => (prev ? { ...prev, proximity: msg.proximity } : prev));
                pushToast('PC Unlocked', msg.proximity?.lastUnlockMethod || 'Approved', 'accent');
                break;
              }

              case 'proximity:phone_locked': {
                setState((prev) => (prev ? { ...prev, proximity: msg.proximity } : prev));
                pushToast('Phone Locked', 'Screen shield engaged', 'warning');
                break;
              }

              case 'proximity:phone_unlocked': {
                setState((prev) => (prev ? { ...prev, proximity: msg.proximity } : prev));
                pushToast('Phone Unlocked', 'Screen shield cleared', 'accent');
                break;
              }

              case 'device:telemetry': {
                const telRole = msg.role === 'mobile' ? 'mobile' : 'pc';
                const tel = msg.telemetry as PeerDeviceTelemetry | undefined;
                if (tel && typeof tel === 'object') {
                  const nowMs = Date.now();
                  const optMap = telemetryOptimisticRef.current;

                  // Immediately clear optimistic lock & surface honest error when native command fails
                  const ctrlRes = tel.lastControlResult;
                  if (
                    ctrlRes &&
                    typeof ctrlRes.timestamp === 'number' &&
                    ctrlRes.timestamp > lastControlResultTsRef.current
                  ) {
                    lastControlResultTsRef.current = ctrlRes.timestamp;
                    if (!ctrlRes.ok && !ctrlRes.pending) {
                      const failRole = ctrlRes.targetRole || telRole;
                      switch (ctrlRes.action) {
                        case 'set_dnd':
                          delete optMap[`${failRole}:dndOn`];
                          break;
                        case 'set_ringer':
                          delete optMap[`${failRole}:ringerMode`];
                          break;
                        case 'toggle_wifi':
                          delete optMap[`${failRole}:wifiEnabled`];
                          break;
                        case 'toggle_bluetooth':
                          delete optMap[`${failRole}:bluetoothEnabled`];
                          break;
                        case 'toggle_airplane':
                          delete optMap[`${failRole}:airplaneMode`];
                          break;
                        case 'toggle_power_saver':
                          delete optMap[`${failRole}:powerSaverOn`];
                          break;
                        case 'toggle_torch':
                        case 'set_torch':
                          delete optMap[`${failRole}:torchOn`];
                          break;
                        case 'set_volume':
                          for (const ch of ['media', 'ring', 'notification', 'alarm', 'master']) {
                            delete optMap[`${failRole}:vol.${ch}`];
                          }
                          break;
                        default:
                          break;
                      }
                      if (ctrlRes.reason) {
                        pushToast('Phone control unavailable', ctrlRes.reason, 'warning');
                      }
                    }
                  }

                  const mergedTel: PeerDeviceTelemetry = {
                    ...tel,
                    volumes: { ...(tel.volumes || { media: 50, ring: 50, notification: 50, alarm: 50 }) },
                  };
                  const incomingTs = typeof tel.updatedAt === 'number' ? tel.updatedAt : nowMs;
                  const resolveField = <T extends number | boolean | string>(
                    key: string,
                    incoming: T,
                    tolerance = 0,
                    acceptFreshAfterMs?: number
                  ): T => {
                    const entry = optMap[key];
                    if (!entry || nowMs >= entry.until) {
                      if (entry) delete optMap[key];
                      return incoming;
                    }
                    if (typeof incoming === 'number' && typeof entry.value === 'number') {
                      if (Math.abs(incoming - entry.value) <= tolerance) {
                        delete optMap[key];
                        return incoming;
                      }
                      // For quantized Android volume streams, accept a genuinely newer hardware snapshot cleanly
                      if (
                        acceptFreshAfterMs &&
                        typeof entry.sentAt === 'number' &&
                        incomingTs > entry.sentAt + acceptFreshAfterMs
                      ) {
                        delete optMap[key];
                        return incoming;
                      }
                      return entry.value as T;
                    }
                    if (incoming === entry.value) {
                      delete optMap[key];
                      return incoming;
                    }
                    return entry.value as T;
                  };

                  mergedTel.torchOn = resolveField(`${telRole}:torchOn`, Boolean(mergedTel.torchOn));
                  mergedTel.dndOn = resolveField(`${telRole}:dndOn`, Boolean(mergedTel.dndOn));
                  mergedTel.ringing = resolveField(`${telRole}:ringing`, Boolean(mergedTel.ringing));
                  mergedTel.ringerMode = resolveField(
                    `${telRole}:ringerMode`,
                    mergedTel.ringerMode || 'normal'
                  ) as PeerDeviceTelemetry['ringerMode'];
                  if (typeof mergedTel.wifiEnabled === 'boolean' || optMap[`${telRole}:wifiEnabled`]) {
                    mergedTel.wifiEnabled = resolveField(
                      `${telRole}:wifiEnabled`,
                      Boolean(mergedTel.wifiEnabled)
                    );
                  }
                  if (typeof mergedTel.bluetoothEnabled === 'boolean' || optMap[`${telRole}:bluetoothEnabled`]) {
                    mergedTel.bluetoothEnabled = resolveField(
                      `${telRole}:bluetoothEnabled`,
                      Boolean(mergedTel.bluetoothEnabled)
                    );
                  }
                  if (typeof mergedTel.airplaneMode === 'boolean' || optMap[`${telRole}:airplaneMode`]) {
                    mergedTel.airplaneMode = resolveField(
                      `${telRole}:airplaneMode`,
                      Boolean(mergedTel.airplaneMode)
                    );
                  }
                  if (typeof mergedTel.powerSaverOn === 'boolean' || optMap[`${telRole}:powerSaverOn`]) {
                    mergedTel.powerSaverOn = resolveField(
                      `${telRole}:powerSaverOn`,
                      Boolean(mergedTel.powerSaverOn)
                    );
                  }
                  if (typeof mergedTel.brightness === 'number') {
                    mergedTel.brightness = resolveField(
                      `${telRole}:brightness`,
                      mergedTel.brightness,
                      1,
                      550
                    );
                  } else if (
                    optMap[`${telRole}:brightness`] &&
                    nowMs < optMap[`${telRole}:brightness`].until
                  ) {
                    mergedTel.brightness = optMap[`${telRole}:brightness`].value as number;
                  }
                  for (const ch of ['media', 'ring', 'notification', 'alarm', 'master'] as const) {
                    if (typeof mergedTel.volumes[ch] === 'number') {
                      mergedTel.volumes[ch] = resolveField(
                        `${telRole}:vol.${ch}`,
                        mergedTel.volumes[ch] as number,
                        1,
                        550
                      );
                    } else if (
                      optMap[`${telRole}:vol.${ch}`] &&
                      nowMs < optMap[`${telRole}:vol.${ch}`].until
                    ) {
                      mergedTel.volumes[ch] = optMap[`${telRole}:vol.${ch}`].value as number;
                    }
                  }
                  if (typeof mergedTel.volumes.muted === 'boolean') {
                    mergedTel.volumes.muted = resolveField(
                      `${telRole}:vol.muted`,
                      mergedTel.volumes.muted
                    );
                  } else if (
                    optMap[`${telRole}:vol.muted`] &&
                    nowMs < optMap[`${telRole}:vol.muted`].until
                  ) {
                    mergedTel.volumes.muted = optMap[`${telRole}:vol.muted`].value as boolean;
                  }

                  setState((prev) =>
                    prev
                      ? {
                          ...prev,
                          deviceTelemetry: {
                            ...(prev.deviceTelemetry || {}),
                            [telRole]: mergedTel,
                          },
                        }
                      : prev
                  );
                }
                break;
              }

              case 'device:control': {
                const cmd = msg.command as DeviceControlCommand | undefined;
                if (cmd && cmd.targetRole === role) {
                  window.dispatchEvent(
                    new CustomEvent('ad-rusty-incoming-device-control', { detail: cmd })
                  );
                }
                break;
              }
            }
          } catch {
            // Ignore non-JSON frames
          }
        });

        ws.addEventListener('close', (ev) => {
          if (disposed) return;
          if (wsRef.current !== ws && wsRef.current !== null) return;
          if (connectTimeoutTimer) {
            window.clearTimeout(connectTimeoutTimer);
            connectTimeoutTimer = null;
          }
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (ev.code === 4003) {
            clearSavedPinGrant(roomId);
            setPinGrant('');
            setPhase('pin_required');
            return;
          }
          if (ev.code === 4011) {
            manualDisconnectedRef.current = true;
            setPhase('disconnected');
            setState((prev) =>
              prev ? { ...prev, peers: prev.peers.filter((p) => p.role === role) } : prev
            );
            pushToast('Disconnected', 'Replaced by another device connection', 'warning');
            return;
          }
          if (ev.code === 4010 || manualDisconnectedRef.current) {
            setPhase('disconnected');
            return;
          }
          if (ev.code === 4001) {
            if (role === 'pc') {
              void createFreshRoom();
              return;
            }
            // During brief PC sleep/lock wakeups, LAN server may briefly reject before room reload; retry before failing
            if (reconnectAttempt < 3) {
              setPhase('reconnecting');
              const delayMs = [600, 1400, 2600][reconnectAttempt] ?? 2600;
              reconnectAttempt += 1;
              reconnectTimerRef.current = window.setTimeout(connect, delayMs);
              return;
            }
            setPhase('error');
            setErrorMsg('Session expired. Scan the latest QR code on your PC.');
            return;
          }
          setPhase('reconnecting');
          const backoffDelays = [180, 450, 900, 1500, 2500];
          const delayMs = backoffDelays[Math.min(reconnectAttempt, backoffDelays.length - 1)];
          reconnectAttempt += 1;
          reconnectTimerRef.current = window.setTimeout(connect, delayMs);
        });
      }

      triggerConnect = connect;
      connect();
    }

    setupCryptoAndConnect();

    const sendOfflineBeacon = () => {
      const endpoint = `${apiBase}/api/rooms/${encodeURIComponent(roomId)}/peer-offline`;
      const payload = JSON.stringify({ token, role, uid: deviceUid });
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
          navigator.sendBeacon(endpoint, blob);
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        void fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Ignore
      }
    };

    const handlePageHide = (ev: Event) => {
      // On mobile Android WebView, turning off the screen or switching apps fires `pagehide`
      // (sometimes with persisted=false). Keep the paired socket & keep-alive service running
      // until the user explicitly disconnects or swipes the app away from Recents!
      if (role === 'mobile' && ev.type === 'pagehide') {
        return;
      }
      if (securityRef.current.disconnectOnExit && wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'session:disconnect' }));
        } catch {
          // Ignore
        }
      }
      // Notify relay when app/tab actually closes so paired peer sees offline right away
      sendOfflineBeacon();
      try {
        wsRef.current?.close(1001, 'Page closing');
      } catch {
        // Ignore
      }
    };
    const handleVisibilityOrOnline = () => {
      if (disposed) return;
      if (document.visibilityState === 'hidden') return;
      // Returning to foreground: refresh watchdog timestamp so a sleeping mobile tab never self-kills a live socket
      lastWsActivityAt = Date.now();
      const cur = wsRef.current;
      if (cur && cur.readyState === WebSocket.OPEN) {
        try {
          cur.send(JSON.stringify({ type: 'ping' }));
          cur.send(JSON.stringify({ type: 'room:sync' }));
        } catch {
          // Ignore
        }
        // On mobile with Live Sync enabled, auto-read clipboard when app returns to foreground
        if (role === 'mobile') {
          void (async () => {
            try {
              const nativeClip = getAndroidNativeBridge()?.readClipboardText?.() || '';
              const clipText = nativeClip.trim() ? nativeClip : await navigator.clipboard?.readText();
              const clean = (clipText || '').trim();
              if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
              const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
              const contentHash = await computeClipHash(clean);
              const { key, mode } = await getActiveCryptoKey();
              if (key) {
                const envelope = await encryptJsonPayload(key, { text: clean }, mode);
                wsRef.current.send(
                  JSON.stringify({ type: 'clipboard:set', id, contentHash, envelope })
                );
              } else {
                wsRef.current.send(
                  JSON.stringify({ type: 'clipboard:set', id, contentHash, text: clean })
                );
              }
            } catch {
              // Ignore
            }
          })();
        }
      } else if (
        !manualDisconnectedRef.current &&
        (!cur ||
          cur.readyState === WebSocket.CLOSED ||
          (cur.readyState === WebSocket.CONNECTING && Date.now() - connectStartedAt > 2_500))
      ) {
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        reconnectAttempt = 0;
        triggerConnect?.();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('pageshow', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('focus', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    // Fast 3s heartbeat; never kill WebSocket while backgrounded (Android native keep-alive keeps session alive)
    const pingInterval = window.setInterval(() => {
      const cur = wsRef.current;
      if (!cur || cur.readyState !== WebSocket.OPEN) return;
      const elapsed = Date.now() - lastWsActivityAt;
      if (!document.hidden && elapsed > 26_000) {
        try {
          cur.close(4000, 'Heartbeat timeout');
        } catch {
          // Ignore
        }
        return;
      }
      try {
        cur.send(JSON.stringify({ type: 'ping', clientTs: Date.now() }));
      } catch {
        // Ignore
      }
    }, 3_000);

    return () => {
      disposed = true;
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('pageshow', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('focus', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.clearInterval(pingInterval);
      if (connectTimeoutTimer) window.clearTimeout(connectTimeoutTimer);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [
    roomId,
    token,
    pinGrant,
    apiBase,
    role,
    deviceUid,
    deviceName,
    deviceBrand,
    identityReady,
    initialCreds?.pairNonce,
    phase === 'pin_required',
    phase === 'disconnected',
    createFreshRoom,
    ensurePairKey,
    getVaultScopeId,
    decryptClipboardEntryIfNeeded,
    decryptEnvelopeAuto,
    decryptMessageIfNeeded,
    pushToast,
  ]);

  const buildPairingUrl = useCallback(
    (tab: WorkspaceTabId | 'all' = 'all') => {
      if (!roomId || !token) return '';
      const isLocalLoopback =
        window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
      const origin = isLocalLoopback && lanOrigin ? lanOrigin : window.location.origin;
      const params = new URLSearchParams({
        mode: 'mobile',
        room: roomId,
        token,
      });
      if (tab !== 'all') params.set('tab', tab);
      return `${origin}/?${params.toString()}`;
    },
    [lanOrigin, roomId, token]
  );

  const sendChatMessage = useCallback(
    async (text: string, options?: { replyTo?: ChatReplyPreview; kind?: ChatMessage['kind'] }) => {
      const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const createdAt = Date.now();
      const plainMessage: ChatMessage = {
        id,
        senderRole: role,
        senderName: deviceName,
        text,
        createdAt,
        replyTo: options?.replyTo,
        kind: options?.kind || 'message',
        encrypted: true,
      };

      void saveLocalMessage(plainMessage, getVaultScopeId());
      setState((prev) =>
        prev ? { ...prev, messages: [...prev.messages, plainMessage] } : prev
      );

      const { key, mode } = await getActiveCryptoKey();
      if (key) {
        const envelope = await encryptJsonPayload(
          key,
          { text, replyTo: options?.replyTo },
          mode
        );
        sendRaw({
          type: 'chat:send',
          message: {
            id,
            senderRole: role,
            senderName: deviceName,
            text: '',
            createdAt,
            kind: plainMessage.kind,
            encrypted: true,
            envelope,
          },
        });
      } else {
        sendRaw({ type: 'chat:send', message: plainMessage });
      }
    },
    [role, deviceName, getActiveCryptoKey, getVaultScopeId, sendRaw]
  );

  // Disk-streamed HTTP upload up to 5 GB (zero RAM/base64 bloat, HTTP Range playable) with fresh-connection handshake & WS fallback for small files
  const sendMediaFile = useCallback(
    async (
      file: File,
      options?: { hdQuality?: boolean; replyTo?: ChatReplyPreview; width?: number; height?: number }
    ): Promise<void> => {
      if (file.size > MAX_STREAM_UPLOAD_BYTES) {
        pushToast('File exceeds 5 GB transfer limit', file.name, 'warning');
        return;
      }

      // Wait for BOTH WebSocket OPEN and initial room state so the very first media message on a fresh connection never drops
      const waitForReadySession = async (maxWaitMs = 6000): Promise<WebSocket | null> => {
        const start = Date.now();
        const deadline = start + maxWaitMs;
        let requestedSync = false;
        while (Date.now() < deadline) {
          const sock = wsRef.current;
          if (sock && sock.readyState === WebSocket.OPEN) {
            if (stateRef.current !== null) return sock;
            if (!requestedSync && Date.now() - start >= 800) {
              requestedSync = true;
              try {
                sock.send(JSON.stringify({ type: 'room:sync' }));
              } catch {
                // Ignore sync send error
              }
            }
          }
          await new Promise((r) => window.setTimeout(r, 120));
        }
        return wsRef.current && wsRef.current.readyState === WebSocket.OPEN ? wsRef.current : null;
      };

      const hdQuality = options?.hdQuality ?? true;
      const cleanMime = normalizeMediaMime(file.type, 'application/octet-stream');
      const mediaKind = detectMediaKind(cleanMime, file.name);
      const transferId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const messageId = `msg-${transferId}`;
      const startedAt = Date.now();

      // Prefer caller-measured camera dimensions, falling back to probing the selected file before sending
      const measuredDims =
        options?.width && options.width > 0 && options?.height && options.height > 0
          ? { width: options.width, height: options.height }
          : await measureMediaDimensions(file, mediaKind);

      const initialTransfer: MediaTransferProgress = {
        transferId,
        senderRole: role,
        senderName: deviceName,
        name: file.name,
        mimeType: cleanMime,
        sizeBytes: file.size,
        mediaKind,
        receivedChunks: 0,
        totalChunks: 1,
        percent: 2,
        direction: 'sending',
        startedAt,
        replyTo: options?.replyTo,
        hdQuality,
        width: measuredDims.width,
        height: measuredDims.height,
      };
      setActiveTransfers((prev) => [...prev, initialTransfer]);

      const openWs = await waitForReadySession(6000);
      if (!openWs) {
        setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
        pushToast('Connection paused — retry sending', file.name, 'warning');
        return;
      }

      // Ensure encryption key is ready before dispatching metadata/chunks
      const { key, mode } = await getActiveCryptoKey();

      // Try direct disk-streamed HTTP upload first (supports any file type up to 5 GB with Range playback)
      const uploadViaHttp = (): Promise<{
        fileId: string;
        sizeBytes: number;
        mimeType: string;
        fileName: string;
        url: string;
      } | null> =>
        new Promise((resolve) => {
          if (!roomId || !token) {
            resolve(null);
            return;
          }
          const qs = new URLSearchParams({
            room: roomId,
            token,
            name: file.name || 'file',
            mime: cleanMime,
          });
          const endpoint = `${apiBase}/api/media/upload?${qs.toString()}`;
          const xhr = new XMLHttpRequest();
          xhr.open('POST', endpoint, true);
          xhr.timeout = 0; // Allow multi-GB LAN uploads without premature timeout
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.setRequestHeader('X-File-Mime', cleanMime);

          xhr.upload.onprogress = (evt) => {
            if (!evt.lengthComputable || evt.total <= 0) return;
            const pct = Math.min(98, Math.max(4, Math.round((evt.loaded / evt.total) * 100)));
            setActiveTransfers((prev) =>
              prev.map((t) =>
                t.transferId === transferId
                  ? { ...t, receivedChunks: evt.loaded, totalChunks: evt.total, percent: pct }
                  : t
              )
            );
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                const parsed = JSON.parse(xhr.responseText || '{}') as {
                  ok?: boolean;
                  fileId?: string;
                  sizeBytes?: number;
                  mimeType?: string;
                  fileName?: string;
                  url?: string;
                };
                if (parsed.ok && parsed.fileId) {
                  const fullUrl = `${apiBase}/api/media/${encodeURIComponent(
                    parsed.fileId
                  )}?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`;
                  resolve({
                    fileId: parsed.fileId,
                    sizeBytes: typeof parsed.sizeBytes === 'number' ? parsed.sizeBytes : file.size,
                    mimeType: normalizeMediaMime(parsed.mimeType || cleanMime),
                    fileName: parsed.fileName || file.name,
                    url: fullUrl,
                  });
                  return;
                }
              } catch {
                // Fall through
              }
            }
            resolve(null);
          };
          xhr.onerror = () => resolve(null);
          xhr.onabort = () => resolve(null);
          xhr.send(file);
        });

      const uploaded = await uploadViaHttp();
      if (uploaded) {
        const createdAt = Date.now();
        const finalMsg: ChatMessage = {
          id: messageId,
          senderRole: role,
          senderName: deviceName,
          text: '',
          createdAt,
          kind: 'file',
          encrypted: Boolean(key),
          replyTo: options?.replyTo,
          attachment: {
            name: uploaded.fileName,
            mimeType: uploaded.mimeType,
            sizeBytes: uploaded.sizeBytes,
            dataUrl: '',
            url: uploaded.url,
            fileId: uploaded.fileId,
            mediaKind,
            isImage: mediaKind === 'image',
            isVideo: mediaKind === 'video',
            isAudio: mediaKind === 'audio',
            hdQuality,
            width: measuredDims.width,
            height: measuredDims.height,
          },
        };

        await waitForReadySession(3000);
        if (key) {
          const envelope = await encryptJsonPayload(
            key,
            { text: '', replyTo: options?.replyTo, attachment: finalMsg.attachment },
            mode
          );
          sendRaw({
            type: 'chat:send',
            message: {
              id: messageId,
              senderRole: role,
              senderName: deviceName,
              text: '',
              createdAt,
              kind: 'file',
              encrypted: true,
              envelope,
            },
          });
        } else {
          sendRaw({ type: 'chat:send', message: finalMsg });
        }

        void saveLocalMessage(finalMsg, getVaultScopeId());
        setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
        setState((prev) => {
          if (!prev) return prev;
          if (prev.messages.some((m) => m.id === finalMsg.id)) return prev;
          return { ...prev, messages: [...prev.messages, finalMsg] };
        });
        return;
      }

      // Fallback to chunked WebSocket transfer only for small files when HTTP upload endpoint is unreachable
      if (file.size > MAX_WS_FALLBACK_BYTES) {
        setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
        pushToast('Stream upload failed — check connection', file.name, 'warning');
        return;
      }

      const dataUrl = await compressImageIfNeeded(file, hdQuality);
      if (!dataUrl) {
        setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
        pushToast('Could not read selected file', file.name, 'warning');
        return;
      }

      const totalChunks = Math.max(1, Math.ceil(dataUrl.length / CHUNK_SIZE_CHARS));
      const chunkArray: string[] = [];
      for (let i = 0; i < totalChunks; i++) {
        chunkArray.push(dataUrl.slice(i * CHUNK_SIZE_CHARS, (i + 1) * CHUNK_SIZE_CHARS));
      }

      const createdAt = Date.now();
      outgoingChunksRef.current.set(transferId, { chunks: chunkArray, messageId, createdAt });
      window.setTimeout(() => outgoingChunksRef.current.delete(transferId), 45_000);

      sendRaw({
        type: 'media:start',
        payload: {
          transferId,
          name: file.name,
          mimeType: cleanMime,
          sizeBytes: file.size,
          mediaKind,
          totalChunks,
          replyTo: options?.replyTo,
          hdQuality,
          width: measuredDims.width,
          height: measuredDims.height,
        },
      });

      for (let i = 0; i < totalChunks; i++) {
        const activeWs = await waitForReadySession(4000);
        if (!activeWs) break;

        let bpGuard = 0;
        while (activeWs.bufferedAmount > 384 * 1024 && bpGuard < 40) {
          await new Promise((r) => window.setTimeout(r, 35));
          bpGuard++;
        }

        const chunk = chunkArray[i];
        if (key) {
          const envelope = await encryptJsonPayload(key, { chunk }, mode);
          sendRaw({
            type: 'media:chunk',
            payload: { transferId, chunkIndex: i, envelope },
          });
        } else {
          sendRaw({
            type: 'media:chunk',
            payload: { transferId, chunkIndex: i, chunk },
          });
        }

        const pct = Math.min(99, Math.max(8, Math.round(((i + 1) / totalChunks) * 100)));
        setActiveTransfers((prev) =>
          prev.map((t) =>
            t.transferId === transferId ? { ...t, receivedChunks: i + 1, totalChunks, percent: pct } : t
          )
        );

        await new Promise((r) => window.setTimeout(r, totalChunks <= 3 ? 30 : 12));
      }

      await waitForReadySession(3000);
      sendRaw({
        type: 'media:complete',
        payload: { transferId, messageId, createdAt },
      });

      const finalMsg: ChatMessage = {
        id: messageId,
        senderRole: role,
        senderName: deviceName,
        text: '',
        createdAt,
        kind: 'file',
        encrypted: true,
        replyTo: options?.replyTo,
        attachment: {
          name: file.name,
          mimeType: cleanMime,
          sizeBytes: file.size,
          dataUrl,
          mediaKind,
          isImage: mediaKind === 'image',
          isVideo: mediaKind === 'video',
          isAudio: mediaKind === 'audio',
          hdQuality,
          width: measuredDims.width,
          height: measuredDims.height,
        },
      };

      if (dataUrl.length <= 13_500_000) {
        if (key) {
          const envelope = await encryptJsonPayload(
            key,
            { text: '', replyTo: options?.replyTo, attachment: finalMsg.attachment },
            mode
          );
          sendRaw({
            type: 'chat:send',
            message: {
              id: messageId,
              senderRole: role,
              senderName: deviceName,
              text: '',
              createdAt,
              kind: 'file',
              encrypted: true,
              envelope,
            },
          });
        } else {
          sendRaw({ type: 'chat:send', message: finalMsg });
        }
      }

      void saveLocalMessage(finalMsg, getVaultScopeId());
      setActiveTransfers((prev) => prev.filter((t) => t.transferId !== transferId));
      setState((prev) => {
        if (!prev) return prev;
        if (prev.messages.some((m) => m.id === finalMsg.id)) return prev;
        return { ...prev, messages: [...prev.messages, finalMsg] };
      });
    },
    [apiBase, deviceName, getActiveCryptoKey, getVaultScopeId, pushToast, role, roomId, sendRaw, token]
  );

  // Send a synced gallery photo directly into Messages (in-app gallery multi-send)
  const sendGalleryPhotoToChat = useCallback(
    async (photo: GalleryPhoto, replyTo?: ChatReplyPreview) => {
      try {
        const res = await fetch(photo.url);
        const blob = await res.blob();
        const file = new File([blob], photo.name, { type: blob.type || 'image/jpeg' });
        await sendMediaFile(file, { hdQuality: true, replyTo });
      } catch {
        pushToast('Unable to attach photo', photo.name, 'warning');
      }
    },
    [pushToast, sendMediaFile]
  );

  // Telegram-style delete for me only
  const deleteMessagesForMe = useCallback((messageIds: string[]) => {
    if (messageIds.length === 0) return;
    const idSet = new Set(messageIds);
    messageIds.forEach((id) => localHiddenIdsRef.current.add(id));
    void deleteLocalMessages(messageIds);
    setState((prev) =>
      prev ? { ...prev, messages: prev.messages.filter((m) => !idSet.has(m.id)) } : prev
    );
  }, []);

  // Telegram-style delete for everyone (both PC & Phone)
  const deleteMessagesForEveryone = useCallback(
    (messageIds: string[]) => {
      if (messageIds.length === 0) return;
      const idSet = new Set(messageIds);
      void deleteLocalMessages(messageIds);
      setState((prev) =>
        prev ? { ...prev, messages: prev.messages.filter((m) => !idSet.has(m.id)) } : prev
      );
      sendRaw({ type: 'chat:delete_everyone', messageIds });
    },
    [sendRaw]
  );

  const toggleStarMessage = useCallback(
    (messageId: string) => {
      if (!messageId) return;
      let nextStarred = true;
      const scope = getVaultScopeId();
      setState((prev) => {
        if (!prev) return prev;
        const nextMessages = prev.messages.map((m) => {
          if (m.id !== messageId) return m;
          nextStarred = !m.starred;
          const updated = { ...m, starred: nextStarred };
          void saveLocalMessage(updated, scope);
          return updated;
        });
        return { ...prev, messages: nextMessages };
      });
      sendRaw({ type: 'chat:toggle_star', messageId, starred: nextStarred });
    },
    [getVaultScopeId, sendRaw]
  );

  const clearChat = useCallback(() => {
    void clearLocalMessages(getVaultScopeId());
    setState((prev) => (prev ? { ...prev, messages: [] } : prev));
    sendRaw({ type: 'chat:clear' });
  }, [getVaultScopeId, sendRaw]);

  // Encrypted Live Clipboard push with contentHash deduplication
  const pushClipboard = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const contentHash = await computeClipHash(clean);
      const { key, mode } = await getActiveCryptoKey();
      if (key) {
        const envelope = await encryptJsonPayload(key, { text: clean }, mode);
        sendRaw({ type: 'clipboard:set', id, contentHash, envelope });
      } else {
        sendRaw({ type: 'clipboard:set', id, contentHash, text: clean });
      }
    },
    [getActiveCryptoKey, sendRaw]
  );

  const toggleLiveClipboard = useCallback(
    (enabled: boolean) => {
      setState((prev) =>
        prev ? { ...prev, clipboard: { ...prev.clipboard, liveSyncEnabled: enabled } } : prev
      );
      sendRaw({ type: 'clipboard:toggle_live', enabled });
    },
    [sendRaw]
  );

  const deleteClipboardEntry = useCallback(
    (entryId: string) => {
      setState((prev) =>
        prev
          ? {
              ...prev,
              clipboard: {
                ...prev.clipboard,
                entries: prev.clipboard.entries.filter((e) => e.id !== entryId),
              },
            }
          : prev
      );
      sendRaw({ type: 'clipboard:delete', entryId });
    },
    [sendRaw]
  );

  const requestRemoteClipboardSync = useCallback(() => {
    sendRaw({ type: 'clipboard:request_sync' });
  }, [sendRaw]);

  const updateSecuritySettings = useCallback(
    (patch: {
      requirePin?: boolean;
      disconnectOnExit?: boolean;
      mutualDisconnect?: boolean;
      newPin?: string;
    }) => {
      if (patch.newPin && /^\d{4,12}$/.test(patch.newPin.trim())) {
        const cleanPin = patch.newPin.trim();
        setLocalPin(cleanPin);
        const existing = readSavedHostRoom();
        if (existing) {
          saveHostRoom({ ...existing, initialPin: cleanPin });
        }
      }
      setState((prev) =>
        prev
          ? {
              ...prev,
              security: {
                ...prev.security,
                requirePin: patch.requirePin ?? prev.security.requirePin,
                disconnectOnExit: patch.disconnectOnExit ?? prev.security.disconnectOnExit,
                mutualDisconnect: patch.mutualDisconnect ?? prev.security.mutualDisconnect,
              },
            }
          : prev
      );
      sendRaw({ type: 'security:update', ...patch });
    },
    [sendRaw]
  );

  const renameDevice = useCallback(
    (nextName: string) => {
      const clean = nextName.trim().slice(0, 36);
      if (!clean) return;
      saveCustomDeviceName(clean);
      setDeviceName(clean);
      sendRaw({ type: 'peer:rename', name: clean });
      pushToast('Device name saved', clean, 'neutral');
    },
    [pushToast, sendRaw]
  );

  const disconnectSession = useCallback(() => {
    manualDisconnectedRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    clearSavedPinGrant(roomId);
    setPinGrant('');
    sendRaw({ type: 'session:disconnect' });
    setPhase('disconnected');
    setState((prev) =>
      prev ? { ...prev, peers: prev.peers.filter((p) => p.role === role) } : prev
    );
    const sock = wsRef.current;
    wsRef.current = null;
    try {
      sock?.close(1000, 'User disconnected');
    } catch {
      // Ignore
    }
  }, [role, roomId, sendRaw]);

  /** Non-destructive pull-to-refresh sync: NEVER drops connection or flashes QR! */
  const refreshSession = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:sync' }));
      ws.send(JSON.stringify({ type: 'ping' }));
      return;
    }
    if (phase === 'disconnected' || phase === 'error') {
      setPhase('initializing');
    }
  }, [phase]);

  const reconnectSession = useCallback(() => {
    manualDisconnectedRef.current = false;
    setPhase('initializing');
  }, []);

  const updateAudioChannel = useCallback(
    (channelId: string, patch: Partial<Pick<AudioChannel, 'volume' | 'muted' | 'solo'>>) => {
      setState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          audio: {
            ...prev.audio,
            channels: prev.audio.channels.map((c) => (c.id === channelId ? { ...c, ...patch } : c)),
          },
        };
      });
      sendRaw({ type: 'audio:channel_update', channelId, ...patch });
    },
    [sendRaw]
  );

  const updateMasterAudio = useCallback(
    (patch: { volume?: number; muted?: boolean }) => {
      const cur = stateRef.current?.audio;
      const curVol = cur?.masterVolume ?? 50;
      if (curVol > 0) lastNonZeroVolRef.current = curVol;

      const resolvedPatch: { volume?: number; muted?: boolean } = { ...patch };
      if (typeof patch.volume === 'number') {
        const clamped = Math.max(0, Math.min(100, Math.round(patch.volume)));
        resolvedPatch.volume = clamped;
        if (clamped > 0) {
          lastNonZeroVolRef.current = clamped;
          if (patch.muted === undefined) resolvedPatch.muted = false;
        } else if (patch.muted === undefined) {
          resolvedPatch.muted = true;
        }
      } else if (patch.muted === false && curVol <= 0) {
        resolvedPatch.volume = Math.max(10, lastNonZeroVolRef.current || 50);
      }

      const nowMs = Date.now();
      if (typeof resolvedPatch.volume === 'number') {
        audioOptimisticLockRef.current.masterVolumeUntil = nowMs + 1600;
        audioOptimisticLockRef.current.masterVolumeVal = resolvedPatch.volume;
        telemetryOptimisticRef.current['pc:vol.master'] = {
          value: resolvedPatch.volume,
          until: nowMs + 1800,
        };
        telemetryOptimisticRef.current['pc:vol.media'] = {
          value: resolvedPatch.volume,
          until: nowMs + 1800,
        };
      }
      if (typeof resolvedPatch.muted === 'boolean') {
        audioOptimisticLockRef.current.masterMutedUntil = nowMs + 1200;
        audioOptimisticLockRef.current.masterMutedVal = resolvedPatch.muted;
        telemetryOptimisticRef.current['pc:vol.muted'] = {
          value: resolvedPatch.muted,
          until: nowMs + 1400,
        };
      }

      setState((prev) => {
        if (!prev) return prev;
        const pcTel = prev.deviceTelemetry?.pc;
        return {
          ...prev,
          audio: {
            ...prev.audio,
            masterVolume: resolvedPatch.volume ?? prev.audio.masterVolume,
            masterMuted: resolvedPatch.muted ?? prev.audio.masterMuted,
          },
          deviceTelemetry: pcTel
            ? {
                ...prev.deviceTelemetry,
                pc: {
                  ...pcTel,
                  volumes: {
                    ...pcTel.volumes,
                    ...(typeof resolvedPatch.volume === 'number'
                      ? { master: resolvedPatch.volume, media: resolvedPatch.volume }
                      : {}),
                    ...(typeof resolvedPatch.muted === 'boolean'
                      ? { muted: resolvedPatch.muted }
                      : {}),
                  },
                },
              }
            : prev.deviceTelemetry,
        };
      });
      sendRaw({ type: 'audio:master_update', ...resolvedPatch });
    },
    [sendRaw]
  );

  const selectAudioDevice = useCallback(
    (host: 'pc' | 'phone', kind: 'output' | 'input', deviceId: string) => {
      setState((prev) => {
        if (!prev) return prev;
        const nextAudio = { ...prev.audio };
        if (host === 'pc' && kind === 'output') nextAudio.activePcOutputId = deviceId;
        if (host === 'pc' && kind === 'input') nextAudio.activePcInputId = deviceId;
        if (host === 'phone' && kind === 'output') nextAudio.activePhoneOutputId = deviceId;
        if (host === 'phone' && kind === 'input') nextAudio.activePhoneInputId = deviceId;
        return { ...prev, audio: nextAudio };
      });
      sendRaw({ type: 'audio:device_select', host, kind, deviceId });
    },
    [sendRaw]
  );

  const syncBrowserAudioDevices = useCallback(
    (host: 'pc' | 'phone', devices: AudioDevice[]) => {
      sendRaw({ type: 'audio:devices_sync', host, devices });
    },
    [sendRaw]
  );

  const togglePinApp = useCallback(
    (appId: string) => {
      setState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          apps: prev.apps.map((a) => (a.id === appId ? { ...a, pinned: !a.pinned } : a)),
        };
      });
      sendRaw({ type: 'app:toggle_pin', appId });
    },
    [sendRaw]
  );

  const addCustomApp = useCallback(
    (name: string, executable: string, category: DesktopAppItem['category']) => {
      const id = `app-${Date.now().toString(36)}`;
      sendRaw({ type: 'app:add_custom', id, name, executable, category });
    },
    [sendRaw]
  );

  const launchDesktopApp = useCallback(
    (appId: string) => {
      sendRaw({ type: 'app:launch', appId });
    },
    [sendRaw]
  );

  const refreshNativeApps = useCallback(() => {
    sendRaw({ type: 'apps:refresh' });
  }, [sendRaw]);

  const setAllowRemoteUninstall = useCallback(
    (allowed: boolean) => {
      setState((prev) => (prev ? { ...prev, allowRemoteUninstall: allowed } : prev));
      sendRaw({ type: 'apps:set_remote_uninstall', allowed });
    },
    [sendRaw]
  );

  const uninstallApp = useCallback(
    (appId: string, name: string, executable: string, removeLeftovers: boolean) => {
      sendRaw({
        type: 'app:uninstall',
        appId,
        name,
        executable,
        removeLeftovers,
      });
    },
    [sendRaw]
  );

  const killProcess = useCallback(
    (pid: number) => {
      sendRaw({ type: 'process:kill', pid });
    },
    [sendRaw]
  );

  const addMacro = useCallback(
    (label: string, shortcut: string, category: MacroItem['category']) => {
      const id = `mac-${Date.now().toString(36)}`;
      sendRaw({ type: 'macro:add', id, label, shortcut, category });
    },
    [sendRaw]
  );

  const deleteMacro = useCallback(
    (macroId: string) => {
      sendRaw({ type: 'macro:delete', macroId });
    },
    [sendRaw]
  );

  const sendTouchpadEvent = useCallback(
    (payload: TouchpadEventPayload) => {
      sendRaw({ type: 'touchpad:event', payload });
    },
    [sendRaw]
  );

  // Keep native Android InputMethodService synced so PC -> Phone typing works even when AD Rusty is backgrounded
  useEffect(() => {
    if (role !== 'mobile') return;
    const effectiveOrigin =
      apiBase || (typeof window !== 'undefined' ? window.location.origin : '');
    if (!effectiveOrigin || !roomId || !token) return;
    syncAndroidRemoteKeyboardEndpoint(effectiveOrigin, roomId, token);
  }, [role, apiBase, roomId, token]);

  const sendKeyboardEvent = useCallback(
    (payload: KeyboardEventPayload) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'keyboard:event', payload }));
        return;
      }
      // Instant HTTP fallback if WebSocket is reconnecting or temporarily unavailable
      const targetBase = apiBase || '';
      void fetch(`${targetBase}/api/keyboard/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId, token, role, payload }),
      }).catch(() => {});
    },
    [apiBase, roomId, token, role]
  );

  const sendKeyboardFocus = useCallback(
    (active: boolean) => {
      if (active) {
        setRemoteKeyboardActive(false);
        setRemoteKeyboardActor(null);
      }
      sendRaw({ type: 'keyboard:focus', active });
    },
    [sendRaw]
  );

  const sendMirrorControl = useCallback(
    (payload: MirrorControlPayload) => {
      sendRaw({ type: 'mirror:control', payload });
    },
    [sendRaw]
  );

  const triggerNativeScrcpy = useCallback(() => {
    sendRaw({ type: 'mirror:launch_scrcpy' });
  }, [sendRaw]);

  const sendWebRtcSignal = useCallback(
    (payload: WebRtcSignalPayload) => {
      sendRaw({ type: 'webrtc:signal', payload });
    },
    [sendRaw]
  );

  const sendAudioPcm = useCallback(
    (packet: { sampleRate: number; channels: number; pcm: string }) => {
      sendRaw({
        type: 'audio:pcm',
        sampleRate: packet.sampleRate,
        channels: packet.channels,
        pcm: packet.pcm,
      });
    },
    [sendRaw]
  );

  const sendFilesSignal = useCallback(
    (payload: RemoteFilesSignal) => {
      sendRaw({ type: 'files:signal', payload });
    },
    [sendRaw]
  );

  const addGalleryPhoto = useCallback(
    (photo: GalleryPhoto) => {
      sendRaw({ type: 'gallery:add', photo });
    },
    [sendRaw]
  );

  const removeGalleryPhoto = useCallback(
    (photoId: string) => {
      sendRaw({ type: 'gallery:remove', photoId });
    },
    [sendRaw]
  );

  const updateProximity = useCallback(
    (patch: Partial<Pick<ProximityState, 'enabled' | 'thresholdDbm' | 'signalDbm' | 'autoLockDelaySec'>>) => {
      sendRaw({ type: 'proximity:update', ...patch });
    },
    [sendRaw]
  );

  const lockPc = useCallback(() => {
    sendRaw({ type: 'proximity:lock' });
  }, [sendRaw]);

  const requestUnlock = useCallback(() => {
    sendRaw({ type: 'proximity:request_unlock' });
  }, [sendRaw]);

  const approveUnlock = useCallback(
    (
      method: 'Biometric' | 'PIN' | 'Manual' = 'Biometric',
      password?: string,
      skipHostTrigger?: boolean
    ) => {
      sendRaw({
        type: 'proximity:approve_unlock',
        method,
        ...(password ? { password } : {}),
        ...(skipHostTrigger ? { skipHostTrigger: true } : {}),
      });
    },
    [sendRaw]
  );

  const togglePcMicMute = useCallback(
    (muted?: boolean) => {
      const currentMicMuted = Boolean(stateRef.current?.audio?.micMuted);
      const resolved = typeof muted === 'boolean' ? muted : !currentMicMuted;
      audioOptimisticLockRef.current.micMutedUntil = Date.now() + 750;
      audioOptimisticLockRef.current.micMutedVal = resolved;
      setState((prev) =>
        prev ? { ...prev, audio: { ...prev.audio, micMuted: resolved } } : prev
      );
      sendRaw({ type: 'audio:mic_mute', muted: resolved });
    },
    [sendRaw]
  );

  const setPcBrightness = useCallback(
    (brightness: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(brightness)));
      const nowMs = Date.now();
      audioOptimisticLockRef.current.brightnessUntil = nowMs + 1800;
      audioOptimisticLockRef.current.brightnessVal = clamped;
      telemetryOptimisticRef.current['pc:brightness'] = {
        value: clamped,
        until: nowMs + 2000,
      };
      setState((prev) => {
        if (!prev) return prev;
        const pcTel = prev.deviceTelemetry?.pc;
        return {
          ...prev,
          audio: { ...prev.audio, brightness: clamped },
          deviceTelemetry: pcTel
            ? {
                ...prev.deviceTelemetry,
                pc: { ...pcTel, brightness: clamped },
              }
            : prev.deviceTelemetry,
        };
      });
      sendRaw({ type: 'system:brightness', brightness: clamped });
    },
    [sendRaw]
  );

  const toggleBluetooth = useCallback(
    (host: 'pc' | 'phone', enabled?: boolean) => {
      let resolved = enabled;
      setState((prev) => {
        if (!prev) return prev;
        const cur =
          host === 'phone'
            ? prev.audio.phoneBluetoothEnabled ?? true
            : prev.audio.pcBluetoothEnabled ?? true;
        const nextVal = typeof enabled === 'boolean' ? enabled : !cur;
        resolved = nextVal;
        return {
          ...prev,
          audio:
            host === 'phone'
              ? { ...prev.audio, phoneBluetoothEnabled: nextVal }
              : { ...prev.audio, pcBluetoothEnabled: nextVal },
        };
      });
      if (host === 'phone' && role === 'mobile' && typeof resolved === 'boolean') {
        getAndroidNativeBridge()?.setBluetoothEnabled?.(resolved);
      } else if (host === 'pc' && role === 'pc' && typeof resolved === 'boolean') {
        void fetch(`${apiBase}/api/bluetooth/set`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: resolved }),
        }).catch(() => {});
      }
      sendRaw({ type: 'audio:bluetooth_toggle', host, enabled: resolved });
    },
    [apiBase, role, sendRaw]
  );

  const sendHandoff = useCallback(
    (payload: {
      url: string;
      title?: string;
      kind?: HandoffKind;
      timestampSec?: number;
      targetRole?: 'pc' | 'mobile';
      autoOpen?: boolean;
    }) => {
      const cleanUrl = payload.url.trim();
      if (!/^https?:\/\//i.test(cleanUrl)) return;
      const srcRole: 'pc' | 'mobile' = role === 'mobile' ? 'mobile' : 'pc';
      const targetRole: 'pc' | 'mobile' =
        payload.targetRole || (srcRole === 'pc' ? 'mobile' : 'pc');
      const item: HandoffItem = {
        id: `ho-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url: cleanUrl,
        title: (payload.title || cleanUrl).trim().slice(0, 140),
        kind: payload.kind || 'link',
        timestampSec: payload.timestampSec,
        sourceRole: srcRole,
        targetRole,
        deviceName,
        autoOpen: payload.autoOpen !== false,
        createdAt: Date.now(),
      };
      setState((prev) =>
        prev
          ? {
              ...prev,
              handoffs: [item, ...(prev.handoffs || []).filter((h) => h.id !== item.id)].slice(0, 30),
            }
          : prev
      );
      sendRaw({ type: 'handoff:send', ...item });
      pushToast(
        targetRole === 'pc' ? 'Sent to PC' : 'Sent to Phone',
        item.title,
        'accent'
      );
    },
    [deviceName, pushToast, role, sendRaw]
  );

  const deleteHandoff = useCallback(
    (id: string) => {
      setState((prev) =>
        prev ? { ...prev, handoffs: (prev.handoffs || []).filter((h) => h.id !== id) } : prev
      );
      sendRaw({ type: 'handoff:delete', id });
    },
    [sendRaw]
  );

  const clearHandoffs = useCallback(() => {
    setState((prev) => (prev ? { ...prev, handoffs: [] } : prev));
    sendRaw({ type: 'handoff:clear' });
  }, [sendRaw]);

  const pushOtpNotification = useCallback(
    (payload: {
      code?: string;
      sender: string;
      appName?: string;
      body: string;
      autoCopy?: boolean;
    }) => {
      const detectedCode = payload.code || extractOtpCode(payload.body) || undefined;
      const item: OtpMirrorItem = {
        id: `otp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code: detectedCode,
        sender: (payload.sender || deviceName).trim().slice(0, 64),
        appName: (payload.appName || 'Messages').trim().slice(0, 48),
        body: (payload.body || (detectedCode ? `Verification code: ${detectedCode}` : '')).trim().slice(0, 500),
        sourceRole: role === 'mobile' ? 'mobile' : 'pc',
        autoCopied: Boolean(detectedCode && payload.autoCopy !== false),
        createdAt: Date.now(),
        expiresAt: detectedCode ? Date.now() + 5 * 60 * 1000 : undefined,
      };
      if (!item.code && !item.body) return;
      setState((prev) =>
        prev
          ? {
              ...prev,
              otpFeed: [item, ...(prev.otpFeed || []).filter((o) => o.id !== item.id)].slice(0, 40),
            }
          : prev
      );
      sendRaw({
        type: 'otp:push',
        id: item.id,
        code: item.code,
        sender: item.sender,
        appName: item.appName,
        body: item.body,
        autoCopy: payload.autoCopy !== false,
      });
    },
    [deviceName, role, sendRaw]
  );

  const deleteOtpItem = useCallback(
    (id: string) => {
      setState((prev) =>
        prev ? { ...prev, otpFeed: (prev.otpFeed || []).filter((o) => o.id !== id) } : prev
      );
      sendRaw({ type: 'otp:delete', id });
    },
    [sendRaw]
  );

  const clearOtpFeed = useCallback(() => {
    setState((prev) => (prev ? { ...prev, otpFeed: [] } : prev));
    sendRaw({ type: 'otp:clear' });
  }, [sendRaw]);

  const setNetworkDeviceControl = useCallback(
    async (payload: { ip: string; mac: string; blocked: boolean; speedLimitPercent: number }) => {
      const key = (payload.mac || payload.ip || '').trim().toUpperCase();
      if (!key) return;
      const pct = payload.blocked ? 0 : Math.max(0, Math.min(100, Math.round(payload.speedLimitPercent)));
      const entry: NetworkDeviceControl = {
        ip: payload.ip,
        mac: payload.mac.toUpperCase(),
        blocked: payload.blocked || pct === 0,
        speedLimitPercent: pct,
        updatedAt: Date.now(),
      };
      setState((prev) =>
        prev
          ? {
              ...prev,
              networkControls: {
                ...(prev.networkControls || {}),
                [key]: entry,
              },
            }
          : prev
      );
      sendRaw({
        type: 'network:device_control',
        ip: entry.ip,
        mac: entry.mac,
        blocked: entry.blocked,
        speedLimitPercent: entry.speedLimitPercent,
      });
      try {
        await fetch(`${apiBase}/api/network/device/control`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
        });
      } catch {
        // WS sync already dispatched
      }
    },
    [apiBase, sendRaw]
  );

  // Android native Share sheet -> Instant Handoff to PC, plus Android notification -> OTP mirror
  useEffect(() => {
    if (role !== 'mobile' || phase !== 'connected') return;

    const handleShareText = (rawText: string) => {
      const parsed = parseHandoffInput(rawText);
      if (parsed) {
        sendHandoff({
          url: parsed.url,
          title: parsed.title,
          kind: parsed.kind,
          timestampSec: parsed.timestampSec,
          targetRole: 'pc',
          autoOpen: true,
        });
      }
    };

    const pending = getAndroidNativeBridge()?.consumePendingShareText?.();
    if (pending && pending.trim()) {
      handleShareText(pending);
    }

    const onShareEvent = (ev: Event) => {
      const text = (ev as CustomEvent<{ text?: string }>).detail?.text;
      if (text) handleShareText(text);
    };

    const onAndroidNotif = (ev: Event) => {
      const detail = (ev as CustomEvent<{ appName?: string; sender?: string; body?: string }>).detail;
      if (!detail?.body) return;
      const code = extractOtpCode(detail.body);
      pushOtpNotification({
        code: code || undefined,
        sender: detail.sender || detail.appName || 'Phone',
        appName: detail.appName || 'Notification',
        body: detail.body,
        autoCopy: true,
      });
    };

    window.addEventListener('ad-rusty-share-handoff', onShareEvent);
    window.addEventListener('ad-rusty-android-notification', onAndroidNotif);
    return () => {
      window.removeEventListener('ad-rusty-share-handoff', onShareEvent);
      window.removeEventListener('ad-rusty-android-notification', onAndroidNotif);
    };
  }, [phase, pushOtpNotification, role, sendHandoff]);

  const focusDesktopApp = useCallback(
    (app: DesktopAppItem) => {
      sendRaw({
        type: 'app:focus',
        appId: app.id,
        name: app.name,
        executable: app.executable,
      });
    },
    [sendRaw]
  );

  const requestAppWindowStream = useCallback(
    (app: DesktopAppItem) => {
      sendRaw({
        type: 'app:focus',
        appId: app.id,
        name: app.name,
        executable: app.executable,
      });
      sendRaw({
        type: 'webrtc:signal',
        payload: {
          channel: 'mirror',
          signalType: 'request',
          senderRole: role,
          appName: app.name,
          windowTitle: app.name,
        },
      });
    },
    [role, sendRaw]
  );

  const lockPhone = useCallback(() => {
    sendRaw({ type: 'proximity:lock_phone' });
  }, [sendRaw]);

  const unlockPhone = useCallback(() => {
    sendRaw({ type: 'proximity:unlock_phone' });
  }, [sendRaw]);

  const subscribeTouchpad = useCallback((fn: (ev: TouchpadEventPayload) => void) => {
    touchpadListenersRef.current.add(fn);
    return () => {
      touchpadListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeKeyboard = useCallback((fn: (ev: KeyboardEventPayload) => void) => {
    keyboardListenersRef.current.add(fn);
    return () => {
      keyboardListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeMirrorControl = useCallback((fn: (ev: MirrorControlPayload) => void) => {
    mirrorListenersRef.current.add(fn);
    return () => {
      mirrorListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeWebRtc = useCallback((fn: (ev: WebRtcSignalPayload) => void) => {
    webrtcListenersRef.current.add(fn);
    return () => {
      webrtcListenersRef.current.delete(fn);
    };
  }, []);

  const subscribeAudioPcm = useCallback(
    (
      fn: (ev: { senderRole: PeerRole; sampleRate: number; channels: number; pcm: string }) => void
    ) => {
      audioPcmListenersRef.current.add(fn);
      return () => {
        audioPcmListenersRef.current.delete(fn);
      };
    },
    []
  );

  const stopBrowserRingChime = useCallback(() => {
    webChimeActiveRef.current = false;
    if (webChimeTimerRef.current) {
      window.clearInterval(webChimeTimerRef.current);
      webChimeTimerRef.current = null;
    }
  }, []);

  const startBrowserRingChime = useCallback(() => {
    stopBrowserRingChime();
    webChimeActiveRef.current = true;
    const playTone = () => {
      if (!webChimeActiveRef.current) return;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const freqs = [880, 1174, 1397];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = f;
          gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
          gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + idx * 0.14 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.13);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + idx * 0.14);
          osc.stop(ctx.currentTime + idx * 0.14 + 0.14);
        });
        window.setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 700);
      } catch {
        // Ignore audio policy errors
      }
    };
    playTone();
    webChimeTimerRef.current = window.setInterval(playTone, 1400);
    window.setTimeout(() => stopBrowserRingChime(), 25_000);
  }, [stopBrowserRingChime]);

  const publishTelemetryIfChanged = useCallback(
    (tel: PeerDeviceTelemetry, force = false) => {
      const enriched: PeerDeviceTelemetry = {
        ...tel,
        role: role === 'mobile' ? 'mobile' : 'pc',
        deviceName: tel.deviceName || deviceName,
        pingMs: pingMs ?? tel.pingMs ?? null,
        updatedAt: Date.now(),
      };
      setLocalTelemetry(enriched);
      const hash = JSON.stringify({
        n: enriched.deviceName,
        b: enriched.batteryPercent,
        c: enriched.charging,
        su: enriched.storageUsedGb,
        st: enriched.storageTotalGb,
        nt: enriched.networkLabel,
        sq: enriched.signalQuality,
        we: enriched.wifiEnabled,
        bt: enriched.bluetoothEnabled,
        ap: enriched.airplaneMode,
        ps: enriched.powerSaverOn,
        t: enriched.torchOn,
        d: enriched.dndOn,
        r: enriched.ringerMode,
        rg: enriched.ringing,
        br: enriched.brightness,
        v: enriched.volumes,
      });
      if (!force && hash === lastSentTelemetryHashRef.current) return;
      lastSentTelemetryHashRef.current = hash;
      sendRaw({ type: 'device:telemetry', telemetry: enriched });
    },
    [deviceName, pingMs, role, sendRaw]
  );

  const collectLocalTelemetry = useCallback(async (): Promise<PeerDeviceTelemetry> => {
    if (role === 'mobile') {
      const nativeTel = getAndroidDeviceTelemetry();
      if (nativeTel) return nativeTel;
      let batteryPercent: number | null = null;
      let charging = false;
      try {
        const navAny = navigator as Navigator & {
          getBattery?: () => Promise<{ level: number; charging: boolean }>;
        };
        if (typeof navAny.getBattery === 'function') {
          const b = await navAny.getBattery();
          batteryPercent = Math.round(b.level * 100);
          charging = Boolean(b.charging);
        }
      } catch {
        // Ignore
      }
      return {
        role: 'mobile',
        deviceName,
        manufacturer: deviceBrand,
        platform: 'web',
        batteryPercent,
        charging,
        storageUsedGb: null,
        storageTotalGb: null,
        networkType: 'Wi-Fi',
        networkLabel: 'Wi-Fi',
        signalQuality: 'Good',
        torchOn: false,
        torchAvailable: false,
        dndOn: false,
        ringerMode: 'normal',
        ringing: webChimeActiveRef.current,
        volumes: { media: 70, ring: 70, notification: 70, alarm: 70 },
        updatedAt: Date.now(),
      };
    }

    try {
      const res = await fetch(`${apiBase}/api/device/telemetry`);
      if (res.ok) {
        const data = (await res.json()) as PeerDeviceTelemetry;
        if (data && typeof data === 'object') {
          return {
            ...data,
            role: 'pc',
            deviceName: deviceName || data.deviceName,
            ringing: Boolean(data.ringing || webChimeActiveRef.current),
            updatedAt: Date.now(),
          };
        }
      }
    } catch {
      // Fallback below
    }
    return {
      role: 'pc',
      deviceName,
      manufacturer: deviceBrand,
      platform: isNativeTauriRuntime() ? 'windows' : 'web',
      batteryPercent: null,
      charging: false,
      storageUsedGb: null,
      storageTotalGb: null,
      networkType: 'Wi-Fi',
      networkLabel: 'Local Network',
      signalQuality: 'Excellent',
      torchOn: false,
      torchAvailable: false,
      dndOn: false,
      ringerMode: stateRef.current?.audio.masterMuted ? 'silent' : 'normal',
      ringing: webChimeActiveRef.current,
      brightness: stateRef.current?.audio.brightness ?? null,
      volumes: {
        media: stateRef.current?.audio.masterVolume ?? 65,
        ring: stateRef.current?.audio.masterVolume ?? 65,
        notification: stateRef.current?.audio.masterVolume ?? 65,
        alarm: stateRef.current?.audio.masterVolume ?? 65,
        master: stateRef.current?.audio.masterVolume ?? 65,
        muted: Boolean(stateRef.current?.audio.masterMuted),
      },
      updatedAt: Date.now(),
    };
  }, [apiBase, deviceBrand, deviceName, role]);

  const refreshDeviceTelemetry = useCallback(
    async (force = true) => {
      const targetRole: 'pc' | 'mobile' = role === 'pc' ? 'mobile' : 'pc';
      sendRaw({
        type: 'device:control',
        command: { targetRole, action: 'request_state', timestamp: Date.now() },
      });
      const tel = await collectLocalTelemetry();
      publishTelemetryIfChanged(tel, force);
    },
    [collectLocalTelemetry, publishTelemetryIfChanged, role, sendRaw]
  );

  // Keep Android foreground service + Wi-Fi lock active while paired so app-switching never drops connection
  useEffect(() => {
    if (role === 'mobile') {
      const pcPeer = state?.peers?.find((p) => p.role === 'pc' || p.role === 'bridge');
      setAndroidBackgroundKeepAlive(phase === 'connected' && Boolean(pcPeer), pcPeer?.name || 'PC');
    }
  }, [phase, role, state?.peers]);

  // Real-time bidirectional telemetry sync & incoming remote control execution
  useEffect(() => {
    if (phase !== 'connected') return;
    let active = true;
    lastSentTelemetryHashRef.current = '';
    void collectLocalTelemetry().then((tel) => {
      if (active) publishTelemetryIfChanged(tel, true);
    });

    const onNativeAndroidTelemetry = (evt: Event) => {
      const detail = (evt as CustomEvent<PeerDeviceTelemetry>).detail;
      if (detail && typeof detail === 'object') {
        publishTelemetryIfChanged(detail, true);
      }
    };

    const onIncomingControl = (evt: Event) => {
      const cmd = (evt as CustomEvent<DeviceControlCommand>).detail;
      if (!cmd || cmd.targetRole !== role) return;

      if (role === 'mobile') {
        const updated = executeAndroidDeviceControl(cmd);
        if (updated) {
          publishTelemetryIfChanged(updated, true);
          return;
        }
        if (cmd.action === 'ring_device') {
          startBrowserRingChime();
          pushToast('Finding this device', 'Ringing now', 'accent');
        } else if (cmd.action === 'stop_ring') {
          stopBrowserRingChime();
        }
        void collectLocalTelemetry().then((tel) => {
          if (active) publishTelemetryIfChanged(tel, true);
        });
        return;
      }

      // PC side (native desktop handles most actions directly in lan_server.rs; browser/web handles chime & sync)
      if (cmd.action === 'ring_device') {
        if (!isNativeTauriRuntime()) {
          startBrowserRingChime();
        }
        pushToast('Ring PC triggered', 'Paired device is locating this PC', 'accent');
      } else if (cmd.action === 'stop_ring') {
        stopBrowserRingChime();
      }
      if (isNativeTauriRuntime()) {
        window.setTimeout(() => {
          void collectLocalTelemetry().then((tel) => {
            if (active) publishTelemetryIfChanged(tel, true);
          });
        }, 650);
        if (cmd.action === 'toggle_wifi' || cmd.action === 'toggle_bluetooth') {
          window.setTimeout(() => {
            void collectLocalTelemetry().then((tel) => {
              if (active) publishTelemetryIfChanged(tel, true);
            });
          }, 1250);
        }
      } else {
        void collectLocalTelemetry().then((tel) => {
          if (active) publishTelemetryIfChanged(tel, true);
        });
      }
    };

    window.addEventListener('ad-rusty-device-telemetry', onNativeAndroidTelemetry);
    window.addEventListener('ad-rusty-incoming-device-control', onIncomingControl);

    // Lightweight periodic poll so hardware volume buttons on PC or battery % changes sync in real time
    const pollMs = role === 'pc' ? 1400 : 8000;
    const pollTimer = window.setInterval(() => {
      if (!active || document.hidden) return;
      void collectLocalTelemetry().then((tel) => {
        if (active) publishTelemetryIfChanged(tel, false);
      });
    }, pollMs);

    return () => {
      active = false;
      window.removeEventListener('ad-rusty-device-telemetry', onNativeAndroidTelemetry);
      window.removeEventListener('ad-rusty-incoming-device-control', onIncomingControl);
      window.clearInterval(pollTimer);
      stopBrowserRingChime();
    };
  }, [
    phase,
    role,
    collectLocalTelemetry,
    publishTelemetryIfChanged,
    pushToast,
    startBrowserRingChime,
    stopBrowserRingChime,
  ]);

  const sendDeviceControl = useCallback(
    (
      action: DeviceControlAction,
      options?: {
        targetRole?: 'pc' | 'mobile';
        channel?: 'media' | 'ring' | 'notification' | 'alarm' | 'master';
        value?: number;
        enabled?: boolean;
        mode?: 'normal' | 'vibrate' | 'silent';
        permission?: 'dnd' | 'accessibility';
      }
    ) => {
      const targetRole: 'pc' | 'mobile' =
        options?.targetRole || (role === 'pc' ? 'mobile' : 'pc');
      const command: DeviceControlCommand = {
        targetRole,
        action,
        channel: options?.channel,
        value:
          typeof options?.value === 'number'
            ? Math.max(0, Math.min(100, Math.round(options.value)))
            : undefined,
        enabled: options?.enabled,
        mode: options?.mode,
        permission: options?.permission,
        timestamp: Date.now(),
      };

      // Record optimistic locks so delayed telemetry/echo packets never snap sliders or blink toggles
      const nowMs = Date.now();
      const optMap = telemetryOptimisticRef.current;
      const curTel = stateRef.current?.deviceTelemetry?.[targetRole];
      if (action === 'toggle_torch') {
        const nextVal = typeof command.enabled === 'boolean' ? command.enabled : !curTel?.torchOn;
        optMap[`${targetRole}:torchOn`] = { value: nextVal, until: nowMs + 1800, sentAt: nowMs };
      } else if (action === 'set_torch' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:torchOn`] = { value: command.enabled, until: nowMs + 1800, sentAt: nowMs };
      } else if (action === 'set_dnd' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:dndOn`] = { value: command.enabled, until: nowMs + 1800, sentAt: nowMs };
      } else if (action === 'set_ringer' && command.mode) {
        optMap[`${targetRole}:ringerMode`] = { value: command.mode, until: nowMs + 1800, sentAt: nowMs };
      } else if (action === 'toggle_wifi' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:wifiEnabled`] = { value: command.enabled, until: nowMs + 3200, sentAt: nowMs };
      } else if (action === 'toggle_bluetooth' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:bluetoothEnabled`] = { value: command.enabled, until: nowMs + 3200, sentAt: nowMs };
      } else if (action === 'toggle_airplane' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:airplaneMode`] = { value: command.enabled, until: nowMs + 3200, sentAt: nowMs };
      } else if (action === 'toggle_power_saver' && typeof command.enabled === 'boolean') {
        optMap[`${targetRole}:powerSaverOn`] = { value: command.enabled, until: nowMs + 3200, sentAt: nowMs };
      } else if (action === 'ring_device') {
        optMap[`${targetRole}:ringing`] = { value: true, until: nowMs + 2200, sentAt: nowMs };
      } else if (action === 'stop_ring') {
        optMap[`${targetRole}:ringing`] = { value: false, until: nowMs + 2200, sentAt: nowMs };
      } else if (action === 'set_brightness' && typeof command.value === 'number') {
        optMap[`${targetRole}:brightness`] = { value: command.value, until: nowMs + 1800, sentAt: nowMs };
        if (targetRole === 'pc') {
          audioOptimisticLockRef.current.brightnessUntil = nowMs + 1800;
          audioOptimisticLockRef.current.brightnessVal = command.value;
        }
      } else if (action === 'set_volume') {
        if (typeof command.value === 'number') {
          const ch = command.channel || 'media';
          optMap[`${targetRole}:vol.${ch}`] = { value: command.value, until: nowMs + 1800, sentAt: nowMs };
          if (ch === 'master') {
            optMap[`${targetRole}:vol.media`] = { value: command.value, until: nowMs + 1800, sentAt: nowMs };
            if (targetRole === 'pc') {
              audioOptimisticLockRef.current.masterVolumeUntil = nowMs + 1800;
              audioOptimisticLockRef.current.masterVolumeVal = command.value;
            }
          }
        }
        if (typeof command.enabled === 'boolean') {
          optMap[`${targetRole}:vol.muted`] = { value: command.enabled, until: nowMs + 1500, sentAt: nowMs };
          if (targetRole === 'pc') {
            audioOptimisticLockRef.current.masterMutedUntil = nowMs + 1500;
            audioOptimisticLockRef.current.masterMutedVal = command.enabled;
          }
        }
      }

      // Optimistic local state update so sliders & toggles feel zero-latency
      setState((prev) => {
        if (!prev?.deviceTelemetry?.[targetRole]) return prev;
        const cur = prev.deviceTelemetry[targetRole]!;
        const next: PeerDeviceTelemetry = {
          ...cur,
          volumes: { ...cur.volumes },
          updatedAt: nowMs,
        };
        if (action === 'toggle_torch') {
          next.torchOn = typeof command.enabled === 'boolean' ? command.enabled : !cur.torchOn;
        } else if (action === 'set_torch' && typeof command.enabled === 'boolean') {
          next.torchOn = command.enabled;
        } else if (action === 'set_dnd' && typeof command.enabled === 'boolean') {
          next.dndOn = command.enabled;
        } else if (action === 'set_ringer' && command.mode) {
          next.ringerMode = command.mode;
        } else if (action === 'toggle_wifi' && typeof command.enabled === 'boolean') {
          next.wifiEnabled = command.enabled;
        } else if (action === 'toggle_bluetooth' && typeof command.enabled === 'boolean') {
          next.bluetoothEnabled = command.enabled;
        } else if (action === 'toggle_airplane' && typeof command.enabled === 'boolean') {
          next.airplaneMode = command.enabled;
        } else if (action === 'toggle_power_saver' && typeof command.enabled === 'boolean') {
          next.powerSaverOn = command.enabled;
        } else if (action === 'ring_device') {
          next.ringing = true;
        } else if (action === 'stop_ring') {
          next.ringing = false;
        } else if (action === 'set_brightness' && typeof command.value === 'number') {
          next.brightness = command.value;
        } else if (action === 'set_volume') {
          if (typeof command.value === 'number') {
            const ch = command.channel || 'media';
            next.volumes[ch] = command.value;
            if (ch === 'master') next.volumes.media = command.value;
          }
          if (typeof command.enabled === 'boolean') {
            next.volumes.muted = command.enabled;
          }
        }
        return {
          ...prev,
          audio:
            targetRole === 'pc' && (action === 'set_volume' || action === 'set_brightness')
              ? {
                  ...prev.audio,
                  ...(action === 'set_brightness' && typeof command.value === 'number'
                    ? { brightness: command.value }
                    : {}),
                  ...(action === 'set_volume' && typeof command.value === 'number' && (command.channel || 'master') === 'master'
                    ? { masterVolume: command.value }
                    : {}),
                  ...(action === 'set_volume' && typeof command.enabled === 'boolean'
                    ? { masterMuted: command.enabled }
                    : {}),
                }
              : prev.audio,
          deviceTelemetry: {
            ...prev.deviceTelemetry,
            [targetRole]: next,
          },
        };
      });

      sendRaw({ type: 'device:control', command });
    },
    [role, sendRaw]
  );

  const peerRoleKey: 'pc' | 'mobile' = role === 'pc' ? 'mobile' : 'pc';
  const peerTelemetry: PeerDeviceTelemetry | null =
    state?.deviceTelemetry?.[peerRoleKey] || null;

  const subscribeFilesSignal = useCallback((fn: (ev: RemoteFilesSignal) => void) => {
    filesListenersRef.current.add(fn);
    return () => {
      filesListenersRef.current.delete(fn);
    };
  }, []);

  const bridgeDownloadUrl =
    roomId && token
      ? `/api/bridge/download?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`
      : '#';

  const bridgeConnected = Boolean(state?.peers.some((p) => p.role === 'bridge'));

  return {
    roomId,
    token,
    localPin,
    lanOrigin,
    serverOrigin,
    regenerating,
    clientId,
    deviceUid,
    phase,
    errorMsg,
    state,
    toasts,
    deviceName,
    deviceBrand,
    e2eeFingerprint,
    e2eeMode,
    activeTransfers,
    bridgeDownloadUrl,
    bridgeConnected,
    pingMs,
    localTelemetry,
    peerTelemetry,
    sendDeviceControl,
    refreshDeviceTelemetry,
    pushToast,
    buildPairingUrl,
    regenerateRoom: () => createFreshRoom(true),
    submitPairingPin,
    updateSecuritySettings,
    renameDevice,
    disconnectSession,
    refreshSession,
    reconnectSession,
    sendChatMessage,
    sendMediaFile,
    sendGalleryPhotoToChat,
    deleteMessagesForMe,
    deleteMessagesForEveryone,
    toggleStarMessage,
    clearChat,
    pushClipboard,
    toggleLiveClipboard,
    deleteClipboardEntry,
    requestRemoteClipboardSync,
    updateAudioChannel,
    updateMasterAudio,
    togglePcMicMute,
    setPcBrightness,
    toggleBluetooth,
    sendHandoff,
    deleteHandoff,
    clearHandoffs,
    pushOtpNotification,
    deleteOtpItem,
    clearOtpFeed,
    setNetworkDeviceControl,
    selectAudioDevice,
    syncBrowserAudioDevices,
    togglePinApp,
    addCustomApp,
    launchApp: launchDesktopApp,
    launchDesktopApp,
    focusDesktopApp,
    requestAppWindowStream,
    refreshNativeApps,
    setAllowRemoteUninstall,
    uninstallApp,
    killProcess,
    addMacro,
    deleteMacro,
    remoteKeyboardActive,
    remoteKeyboardActor,
    sendTouchpadEvent,
    sendKeyboardEvent,
    sendKeyboardFocus,
    sendMirrorControl,
    triggerNativeScrcpy,
    sendWebRtcSignal,
    sendAudioPcm,
    sendFilesSignal,
    addGalleryPhoto,
    removeGalleryPhoto,
    updateProximity,
    lockPc,
    lockPhone,
    unlockPhone,
    requestUnlock,
    approveUnlock,
    subscribeTouchpad,
    subscribeKeyboard,
    subscribeMirrorControl,
    subscribeWebRtc,
    subscribeAudioPcm,
    subscribeFilesSignal,
  };
}

export type RustySessionApi = ReturnType<typeof useRustySession>;
