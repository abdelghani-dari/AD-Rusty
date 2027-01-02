import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AudioChannel,
  AudioDevice,
  ChatMessage,
  ClipboardEntry,
  DesktopAppItem,
  EncryptedEnvelope,
  GalleryPhoto,
  HandoffItem,
  MacroItem,
  NetworkDeviceControl,
  OtpMirrorItem,
  PcProcess,
  PeerRole,
  RoomPeer,
  RoomStateSnapshot,
} from './src/types/rusty.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface ConnectedClient {
  ws: WebSocket;
  peer: RoomPeer;
  publicJwk?: Record<string, unknown>;
}

interface PinGrant {
  grant: string;
  expiresAt: number;
}

interface ActiveRoom {
  roomId: string;
  token: string;
  pinSalt: string;
  pinHash: string;
  pinAttempts: number[];
  pinGrants: Map<string, PinGrant>;
  createdAt: number;
  lastActivityAt: number;
  clients: Map<string, ConnectedClient>;
  state: RoomStateSnapshot;
}

const rooms = new Map<string, ActiveRoom>();
const MAX_ROOM_MESSAGES = 400;
const MAX_ROOM_CLIPBOARD = 40;
const MAX_ROOM_GALLERY = 60;
const ROOM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const APP_VERSION = process.env.VITE_APP_VERSION || '1.2.0';
const DEFAULT_GITHUB_REPO = 'abdelghani-dari/AD-Rusty';
const STATE_FILE_PATH = path.resolve(__dirname, '.ad-rusty-state.json');

interface PersistedRoomRecord {
  roomId: string;
  token: string;
  pinSalt: string;
  pinHash: string;
  pinGrants: PinGrant[];
  createdAt: number;
  lastActivityAt: number;
  security: RoomStateSnapshot['security'];
  messages: ChatMessage[];
  clipboard: RoomStateSnapshot['clipboard'];
  macros: MacroItem[];
  proximity: RoomStateSnapshot['proximity'];
}

interface PersistedPairRecord {
  pairId: string;
  updatedAt: number;
  messages: ChatMessage[];
  clipboard: RoomStateSnapshot['clipboard'];
  macros: MacroItem[];
  security?: Partial<RoomStateSnapshot['security']>;
}

const persistedPairs = new Map<string, PersistedPairRecord>();

let persistTimer: NodeJS.Timeout | null = null;

function syncPairStoreFromRoom(room: ActiveRoom) {
  const pairId = room.state.pairId;
  if (!pairId) return;
  const savedMessages = room.state.messages
    .slice(-200)
    .filter((m) => {
      const size = (m.envelope?.ct?.length || 0) + (m.attachment?.dataUrl?.length || 0);
      return size < 6 * 1024 * 1024;
    });
  persistedPairs.set(pairId, {
    pairId,
    updatedAt: Date.now(),
    messages: savedMessages,
    clipboard: room.state.clipboard,
    macros: room.state.macros,
    security: {
      disconnectOnExit: room.state.security.disconnectOnExit,
      mutualDisconnect: room.state.security.mutualDisconnect,
    },
  });
}

function attachOrRestoreDevicePair(room: ActiveRoom): boolean {
  const peers = Array.from(room.clients.values()).map((c) => c.peer);
  const pcPeer = peers.find((p) => p.role === 'pc' && p.deviceUid);
  const mobilePeer = peers.find((p) => p.role === 'mobile' && p.deviceUid);
  if (!pcPeer?.deviceUid || !mobilePeer?.deviceUid) return false;
  const nextPairId = [pcPeer.deviceUid, mobilePeer.deviceUid].sort().join(':');
  if (room.state.pairId === nextPairId) return false;
  room.state.pairId = nextPairId;

  const saved = persistedPairs.get(nextPairId);
  if (saved) {
    const mergedMap = new Map<string, ChatMessage>();
    for (const m of saved.messages || []) {
      mergedMap.set(m.id, m);
    }
    for (const m of room.state.messages) {
      mergedMap.set(m.id, m);
    }
    room.state.messages = Array.from(mergedMap.values())
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-MAX_ROOM_MESSAGES);
    if (saved.clipboard && Array.isArray(saved.clipboard.entries) && saved.clipboard.entries.length > 0) {
      const seen = new Set(room.state.clipboard.entries.map((e) => e.id));
      for (const e of saved.clipboard.entries) {
        if (!seen.has(e.id)) room.state.clipboard.entries.push(e);
      }
      room.state.clipboard.entries = room.state.clipboard.entries.slice(0, MAX_ROOM_CLIPBOARD);
    }
    if (Array.isArray(saved.macros) && saved.macros.length > 0) {
      room.state.macros = saved.macros;
    }
  }
  syncPairStoreFromRoom(room);
  schedulePersistRooms();
  return true;
}

function persistRoomsNow() {
  try {
    const now = Date.now();
    const records: PersistedRoomRecord[] = [];
    for (const room of rooms.values()) {
      if (now - room.lastActivityAt > ROOM_TTL_MS) continue;
      syncPairStoreFromRoom(room);
      const savedMessages = room.state.messages
        .slice(-200)
        .filter((m) => {
          const size = (m.envelope?.ct?.length || 0) + (m.attachment?.dataUrl?.length || 0);
          return size < 6 * 1024 * 1024;
        });
      records.push({
        roomId: room.roomId,
        token: room.token,
        pinSalt: room.pinSalt,
        pinHash: room.pinHash,
        pinGrants: Array.from(room.pinGrants.values()).filter((g) => g.expiresAt > now),
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
        security: room.state.security,
        messages: savedMessages,
        clipboard: room.state.clipboard,
        macros: room.state.macros,
        proximity: room.state.proximity,
      });
    }
    const pairRecords = Array.from(persistedPairs.values())
      .filter((p) => now - p.updatedAt <= ROOM_TTL_MS * 3)
      .slice(-40);
    const tmp = `${STATE_FILE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 2, rooms: records, pairs: pairRecords }), 'utf8');
    fs.renameSync(tmp, STATE_FILE_PATH);
  } catch {
    // Non-fatal persistence error
  }
}

function schedulePersistRooms() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistRoomsNow();
  }, 450);
}

function loadPersistedRooms() {
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) return;
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      rooms?: PersistedRoomRecord[];
      pairs?: PersistedPairRecord[];
    };
    const now = Date.now();
    if (Array.isArray(parsed?.pairs)) {
      for (const p of parsed.pairs) {
        if (p?.pairId && typeof p.pairId === 'string') {
          persistedPairs.set(p.pairId, p);
        }
      }
    }
    if (!Array.isArray(parsed?.rooms)) return;
    for (const rec of parsed.rooms) {
      if (!rec?.roomId || !rec?.token || !rec?.pinHash || !rec?.pinSalt) continue;
      if (now - (rec.lastActivityAt || 0) > ROOM_TTL_MS) continue;
      const grants = new Map<string, PinGrant>();
      if (Array.isArray(rec.pinGrants)) {
        for (const g of rec.pinGrants) {
          if (g?.grant && typeof g.expiresAt === 'number' && g.expiresAt > now) {
            grants.set(g.grant, g);
          }
        }
      }
      const room: ActiveRoom = {
        roomId: rec.roomId,
        token: rec.token,
        pinSalt: rec.pinSalt,
        pinHash: rec.pinHash,
        pinAttempts: [],
        pinGrants: grants,
        createdAt: rec.createdAt || now,
        lastActivityAt: rec.lastActivityAt || now,
        clients: new Map(),
        state: {
          roomId: rec.roomId,
          peers: [],
          messages: Array.isArray(rec.messages) ? rec.messages.slice(-MAX_ROOM_MESSAGES) : [],
          clipboard: rec.clipboard || {
            text: '',
            updatedBy: null,
            updatedAt: now,
            liveSyncEnabled: true,
            entries: [],
          },
          security: {
            requirePin: rec.security?.requirePin ?? true,
            disconnectOnExit: rec.security?.disconnectOnExit ?? false,
            mutualDisconnect: rec.security?.mutualDisconnect ?? false,
            pinConfigured: true,
          },
          audio: {
            masterVolume: 75,
            masterMuted: false,
            micMuted: false,
            brightness: 75,
            pcBluetoothEnabled: true,
            phoneBluetoothEnabled: true,
            channels: [],
            devices: [],
            activePcOutputId: '',
            activePcInputId: '',
            activePhoneOutputId: '',
            activePhoneInputId: '',
          },
          apps: createInitialApps(),
          processes: createInitialProcesses(),
          macros: Array.isArray(rec.macros) && rec.macros.length > 0 ? rec.macros : createInitialMacros(),
          gallery: [],
          proximity: rec.proximity || {
            enabled: true,
            locked: false,
            phoneLocked: false,
            signalDbm: -46,
            thresholdDbm: -78,
            autoLockDelaySec: 8,
            unlockRequestPending: false,
            lastChangedAt: now,
          },
        },
      };
      rooms.set(room.roomId, room);
    }
  } catch {
    // Ignore corrupted state file
  }
}

function safeTokenCompare(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function hashPin(pin: string, salt: string): string {
  return crypto.scryptSync(pin, salt, 32).toString('hex');
}

function generateSixDigitPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function verifyPinAgainstRoom(room: ActiveRoom, pin: string): boolean {
  const normalized = pin.trim();
  if (!/^\d{4,12}$/.test(normalized)) return false;
  const candidate = hashPin(normalized, room.pinSalt);
  return safeTokenCompare(room.pinHash, candidate);
}

function isEnvelopeValid(env: unknown): env is EncryptedEnvelope {
  if (!env || typeof env !== 'object') return false;
  const e = env as Record<string, unknown>;
  return (
    e.v === 1 &&
    typeof e.iv === 'string' &&
    e.iv.length >= 12 &&
    e.iv.length <= 64 &&
    typeof e.ct === 'string' &&
    e.ct.length >= 8 &&
    (e.mode === 'ecdh' || e.mode === 'room' || e.mode === 'pair')
  );
}

function createInitialChannels(): AudioChannel[] {
  return [];
}

function createInitialDevices(): AudioDevice[] {
  return [];
}

function createInitialApps(): DesktopAppItem[] {
  return [
    { id: 'app-chrome', name: 'Google Chrome', category: 'Media', executable: 'chrome.exe', publisher: 'Google', pinned: true },
    { id: 'app-vscode', name: 'VS Code', category: 'Dev', executable: 'Code.exe', publisher: 'Microsoft', pinned: true },
    { id: 'app-spotify', name: 'Spotify', category: 'Media', executable: 'Spotify.exe', publisher: 'Spotify AB', pinned: true },
    { id: 'app-discord', name: 'Discord', category: 'Social', executable: 'Discord.exe', publisher: 'Discord Inc.', pinned: true },
    { id: 'app-obs', name: 'OBS Studio', category: 'Creative', executable: 'obs64.exe', publisher: 'OBS Project', pinned: true },
    { id: 'app-terminal', name: 'Windows Terminal', category: 'Dev', executable: 'wt.exe', publisher: 'Microsoft', pinned: true },
    { id: 'app-steam', name: 'Steam', category: 'Games', executable: 'steam.exe', publisher: 'Valve', pinned: false },
    { id: 'app-blender', name: 'Blender 4.3', category: 'Creative', executable: 'blender.exe', publisher: 'Blender Foundation', pinned: false },
    { id: 'app-premiere', name: 'Premiere Pro', category: 'Creative', executable: 'Adobe Premiere Pro.exe', publisher: 'Adobe', pinned: false },
    { id: 'app-vlc', name: 'VLC Media Player', category: 'Media', executable: 'vlc.exe', publisher: 'VideoLAN', pinned: false },
    { id: 'app-figma', name: 'Figma Desktop', category: 'Creative', executable: 'Figma.exe', publisher: 'Figma', pinned: false },
    { id: 'app-explorer', name: 'File Explorer', category: 'System', executable: 'explorer.exe', publisher: 'Microsoft', pinned: false },
    { id: 'app-taskmgr', name: 'Task Manager', category: 'System', executable: 'Taskmgr.exe', publisher: 'Microsoft', pinned: false },
    { id: 'app-rustrover', name: 'RustRover', category: 'Dev', executable: 'rustrover64.exe', publisher: 'JetBrains', pinned: false },
  ];
}

function createInitialProcesses(): PcProcess[] {
  return [];
}

function syncAppRunningFlags(room: ActiveRoom) {
  const runningTokens = new Set<string>();
  for (const proc of room.state.processes) {
    const base = proc.name.toLowerCase().replace(/\.exe$/i, '').trim();
    if (base) runningTokens.add(base);
    if (proc.windowTitle) {
      runningTokens.add(proc.windowTitle.toLowerCase());
    }
  }
  for (const app of room.state.apps) {
    const exeBase = app.executable.toLowerCase().replace(/\.exe$/i, '').trim();
    const nameLower = app.name.toLowerCase().trim();
    let active = false;
    if (exeBase && runningTokens.has(exeBase)) {
      active = true;
    } else if (nameLower.length >= 3) {
      for (const token of runningTokens) {
        if (token.includes(nameLower) || (exeBase.length >= 3 && token.includes(exeBase))) {
          active = true;
          break;
        }
      }
    }
    app.isRunning = active;
  }
}

function createInitialMacros(): MacroItem[] {
  return [
    { id: 'mac-shot', label: 'Screenshot', shortcut: 'Win + Shift + S', category: 'System', actionType: 'hotkey' },
    { id: 'mac-switch', label: 'Switch App', shortcut: 'Alt + Tab', category: 'Window', actionType: 'hotkey' },
    { id: 'mac-desk', label: 'Show Desktop', shortcut: 'Win + D', category: 'Window', actionType: 'hotkey' },
    { id: 'mac-rec', label: 'Toggle Record', shortcut: 'Ctrl + Alt + R', category: 'Media', actionType: 'hotkey' },
    { id: 'mac-lock', label: 'Lock Screen', shortcut: 'Win + L', category: 'System', actionType: 'hotkey' },
  ];
}

function createInitialGallery(): GalleryPhoto[] {
  return [];
}

function createRoom(opts?: {
  preservePin?: string;
  requirePin?: boolean;
}): { room: ActiveRoom; initialPin: string } {
  const roomId = crypto.randomBytes(5).toString('hex').toUpperCase();
  const token = crypto.randomBytes(16).toString('base64url');
  const candidatePin =
    typeof opts?.preservePin === 'string' && /^\d{4,12}$/.test(opts.preservePin.trim())
      ? opts.preservePin.trim()
      : '';
  const initialPin = candidatePin || generateSixDigitPin();
  const pinSalt = crypto.randomBytes(16).toString('hex');
  const pinHash = hashPin(initialPin, pinSalt);
  const now = Date.now();

  const room: ActiveRoom = {
    roomId,
    token,
    pinSalt,
    pinHash,
    pinAttempts: [],
    pinGrants: new Map(),
    createdAt: now,
    lastActivityAt: now,
    clients: new Map(),
    state: {
      roomId,
      peers: [],
      messages: [],
      clipboard: {
        text: '',
        updatedBy: null,
        updatedAt: now,
        liveSyncEnabled: true,
        entries: [],
      },
      security: {
        requirePin: typeof opts?.requirePin === 'boolean' ? opts.requirePin : true,
        disconnectOnExit: false,
        mutualDisconnect: false,
        pinConfigured: true,
      },
      audio: {
        masterVolume: 75,
        masterMuted: false,
        micMuted: false,
        brightness: 75,
        channels: createInitialChannels(),
        devices: createInitialDevices(),
        activePcOutputId: '',
        activePcInputId: '',
        activePhoneOutputId: '',
        activePhoneInputId: '',
      },
      apps: createInitialApps(),
      processes: createInitialProcesses(),
      macros: createInitialMacros(),
      gallery: createInitialGallery(),
      proximity: {
        enabled: true,
        locked: false,
        phoneLocked: false,
        signalDbm: -46,
        thresholdDbm: -78,
        autoLockDelaySec: 8,
        unlockRequestPending: false,
        lastChangedAt: now,
      },
    },
  };

  rooms.set(roomId, room);
  schedulePersistRooms();
  return { room, initialPin };
}

function syncRoomPeers(room: ActiveRoom) {
  room.state.peers = Array.from(room.clients.values()).map((c) => c.peer);
}

function broadcast(room: ActiveRoom, payload: Record<string, unknown>, excludeClientId?: string) {
  const encoded = JSON.stringify(payload);
  for (const [id, client] of room.clients.entries()) {
    if (excludeClientId && id === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded);
    }
  }
}

function triggerMutualDisconnect(room: ActiveRoom, actorName: string, excludeClientId?: string) {
  const payload = JSON.stringify({
    type: 'session:mutual_disconnect',
    actor: actorName,
  });
  for (const [id, client] of room.clients.entries()) {
    if (excludeClientId && id === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      try {
        client.ws.send(payload);
        client.ws.close(4010, 'Disconnected by paired device');
      } catch {
        // Ignore closing errors
      }
    }
  }
}

function buildWindowsBridgeLauncherCmd(origin: string, roomId: string, token: string): string {
  const safeOrigin = /^https?:\/\/[a-zA-Z0-9.:_-]+$/.test(origin) ? origin : 'http://localhost:3000';
  const bridgePath = path.resolve(__dirname, 'native', 'pc-bridge.cjs');
  const rawBridge = fs.existsSync(bridgePath)
    ? fs.readFileSync(bridgePath, 'utf8')
    : `console.error('pc-bridge.cjs missing on server');`;
  const b64 = Buffer.from(rawBridge, 'utf8').toString('base64');
  const safeRoom = roomId.replace(/[^A-Z0-9]/g, '');
  const safeToken = token.replace(/[^a-zA-Z0-9_-]/g, '');

  return [
    '@echo off',
    'setlocal EnableExtensions',
    'title AD Rusty — Local PC Host Bridge',
    'color 0F',
    'echo.',
    'echo  ====================================================',
    'echo    AD RUSTY — Local PC Host Bridge (Zero Cloud)',
    'echo  ====================================================',
    'echo.',
    'where node >nul 2>nul',
    'if errorlevel 1 (',
    '  echo  [!] Node.js is required to run the lightweight .cmd host.',
    '  echo      Download Node.js LTS from https://nodejs.org/ OR install AD-Rusty-Setup.exe.',
    '  echo.',
    '  pause',
    '  exit /b 1',
    ')',
    `set "BRIDGE_FILE=%TEMP%\\ad-rusty-bridge-${safeRoom}.cjs"`,
    `set "BRIDGE_B64=${b64}"`,
    'node -e "const fs=require(\'fs\');fs.writeFileSync(process.env.BRIDGE_FILE,Buffer.from(process.env.BRIDGE_B64,\'base64\').toString(\'utf8\'));"',
    'if errorlevel 1 (',
    '  echo  [!] Failed to unpack AD Rusty PC Host Bridge.',
    '  pause',
    '  exit /b 1',
    ')',
    `echo  Connecting to ${safeOrigin} (Room ${safeRoom})...`,
    'echo  Keep this window minimized while controlling your PC from your phone.',
    'echo.',
    `node "%BRIDGE_FILE%" "--url=${safeOrigin}" "--room=${safeRoom}" "--token=${safeToken}"`,
    'echo.',
    'echo  Bridge stopped. Press any key to close.',
    'pause >nul',
    '',
  ].join('\r\n');
}

const MAX_MEDIA_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
const MEDIA_TTL_MS = 24 * 60 * 60 * 1000;
const MEDIA_BASE_DIR = path.resolve(os.tmpdir(), 'ad-rusty-media');

interface StoredMediaFile {
  path: string;
  name: string;
  mime: string;
  size: number;
  roomId: string;
  createdAt: number;
}

const mediaFiles = new Map<string, StoredMediaFile>();

try {
  fs.mkdirSync(MEDIA_BASE_DIR, { recursive: true });
} catch {
  // Ignore if created concurrently
}

function getMediaMetaPath(fileId: string): string {
  return path.resolve(MEDIA_BASE_DIR, `${fileId}.meta.json`);
}

function loadMediaMetaFromDisk(fileId: string): StoredMediaFile | null {
  if (!isStrictMediaFileId(fileId)) return null;
  const metaPath = getMediaMetaPath(fileId);
  if (!metaPath.startsWith(MEDIA_BASE_DIR + path.sep)) return null;
  try {
    const raw = fs.readFileSync(metaPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredMediaFile>;
    const binPath = path.resolve(MEDIA_BASE_DIR, `${fileId}.bin`);
    if (!binPath.startsWith(MEDIA_BASE_DIR + path.sep)) return null;
    if (!fs.existsSync(binPath)) return null;
    if (!parsed.roomId || !parsed.name) return null;
    const stat = fs.statSync(binPath);
    const entry: StoredMediaFile = {
      path: binPath,
      name: sanitizeMediaFileName(String(parsed.name)),
      mime: normalizeServerMime(String(parsed.mime || 'application/octet-stream')),
      size: typeof parsed.size === 'number' && parsed.size >= 0 ? parsed.size : stat.size,
      roomId: String(parsed.roomId).toUpperCase(),
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
    };
    mediaFiles.set(fileId, entry);
    return entry;
  } catch {
    return null;
  }
}

function hydrateMediaFilesFromDisk(): void {
  try {
    const entries = fs.readdirSync(MEDIA_BASE_DIR);
    for (const file of entries) {
      if (!file.endsWith('.meta.json')) continue;
      const fileId = file.slice(0, -'.meta.json'.length);
      if (isStrictMediaFileId(fileId)) {
        loadMediaMetaFromDisk(fileId);
      }
    }
  } catch {
    // Ignore on fresh startup
  }
}

hydrateMediaFilesFromDisk();

function isStrictMediaFileId(value: string): boolean {
  return /^[a-f0-9]{16,40}$/i.test(value);
}

function sanitizeMediaFileName(raw: string): string {
  const base = path.basename(String(raw || 'file')).replace(/[\r\n"\\/:*?<>|\x00-\x1f]/g, '_').trim();
  return (base || 'file').slice(0, 180);
}

function normalizeServerMime(raw: string): string {
  const clean = String(raw || '').split(';')[0].trim().toLowerCase();
  if (!clean || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean)) {
    return 'application/octet-stream';
  }
  return clean.slice(0, 120);
}

function mustForceAttachment(mime: string, fileName: string): boolean {
  const lowerName = fileName.toLowerCase();
  if (/\.(html?|xhtml|svg|xml|mht|js|mjs|cjs|exe|bat|cmd|ps1|sh|apk|msi|scr|vbs)$/i.test(lowerName)) {
    return true;
  }
  return (
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    mime === 'image/svg+xml' ||
    mime === 'text/javascript' ||
    mime === 'application/javascript' ||
    mime === 'application/xml' ||
    mime === 'text/xml' ||
    mime === 'application/x-msdownload' ||
    mime === 'application/vnd.android.package-archive'
  );
}

// Cleanup inactive rooms, expired PIN grants & expired temp media files periodically
setInterval(() => {
  const now = Date.now();
  const cutoff = now - ROOM_TTL_MS;
  for (const [id, room] of rooms.entries()) {
    for (const [k, v] of room.pinGrants.entries()) {
      if (v.expiresAt < now) room.pinGrants.delete(k);
    }
    if (room.clients.size === 0 && room.lastActivityAt < cutoff) {
      rooms.delete(id);
    }
  }
  const mediaCutoff = now - MEDIA_TTL_MS;
  for (const [fileId, entry] of mediaFiles.entries()) {
    if (entry.createdAt < mediaCutoff) {
      mediaFiles.delete(fileId);
      fs.promises.unlink(entry.path).catch(() => {});
      fs.promises.unlink(getMediaMetaPath(fileId)).catch(() => {});
    }
  }
}, 5 * 60 * 1000);

// Fast 3s dead-peer watchdog: evicts silent/half-open sockets (~10s silence) so closed apps show offline immediately
const PEER_STALE_TIMEOUT_MS = 10_000;
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let removedAny = false;
    for (const [cid, client] of Array.from(room.clients.entries())) {
      const lastSeen = client.peer.lastSeenAt || client.peer.connectedAt || now;
      if (now - lastSeen > PEER_STALE_TIMEOUT_MS) {
        room.clients.delete(cid);
        removedAny = true;
        try {
          client.ws.terminate();
        } catch {
          try {
            client.ws.close(4000, 'Heartbeat timeout');
          } catch {
            // Ignore
          }
        }
      }
    }
    if (removedAny) {
      syncRoomPeers(room);
      broadcast(room, { type: 'room:peers', peers: room.state.peers });
    }
  }
}, 3_000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.text({ type: 'text/plain', limit: '64kb' }));

  // Allow Capacitor Android APK (http/https://localhost) and local LAN clients to call pairing APIs
  app.use('/api', (req, res, next) => {
    const origin = String(req.headers.origin || '');
    const isLocalNativeOrigin =
      origin === 'http://localhost' ||
      origin === 'https://localhost' ||
      origin === 'capacitor://localhost' ||
      /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(
        origin
      );
    if (isLocalNativeOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,HEAD,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Accept,Range,X-Room-Id,X-Room-Token,X-File-Name,X-File-Mime'
      );
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Range,Accept-Ranges,Content-Length,Content-Disposition'
      );
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Expose detected local LAN IP for native/LAN pairing clients
  app.get('/api/host/info', (req, res) => {
    const ifaces = os.networkInterfaces();
    let lanIp = '';
    for (const entries of Object.values(ifaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (entry.family === 'IPv4' && !entry.internal) {
          if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) {
            lanIp = entry.address;
            break;
          }
          if (!lanIp) lanIp = entry.address;
        }
      }
      if (lanIp && /^192\.168\./.test(lanIp)) break;
    }
    const proto = ((req.headers['x-forwarded-proto'] as string) || req.protocol || 'http')
      .split(',')[0]
      .trim();
    const host = ((req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`)
      .split(',')[0]
      .trim();
    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const lanOrigin = isLocalHost && lanIp ? `http://${lanIp}:${PORT}` : `${proto}://${host}`;
    res.json({
      lanIp: lanIp || '127.0.0.1',
      port: PORT,
      lanOrigin,
      localOrigin: `${proto}://${host}`,
      isNativeHost: false,
    });
  });

  // Safe local host telemetry summary (hostname & OS stats, zero sensitive data)
  app.get('/api/device/telemetry', (_req, res) => {
    const rawHost = os.hostname() || 'AD Rusty Host';
    const platform = os.platform() === 'win32' ? 'windows' : 'web';
    res.json({
      role: 'pc',
      deviceName: rawHost.slice(0, 42),
      manufacturer: platform === 'windows' ? 'Windows PC' : 'Web Relay',
      platform,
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
      ringerMode: 'normal',
      ringing: false,
      volumes: { media: 70, ring: 70, notification: 70, alarm: 70, master: 70, muted: false },
      updatedAt: Date.now(),
    });
  });

  // Create a fresh ephemeral LAN pairing room (preserves existing PIN when rotating QR)
  app.post('/api/rooms', (req, res) => {
    const body = (req.body || {}) as { preservePin?: string; requirePin?: boolean };
    const { room, initialPin } = createRoom({
      preservePin: body.preservePin,
      requirePin: typeof body.requirePin === 'boolean' ? body.requirePin : undefined,
    });
    res.json({
      roomId: room.roomId,
      token: room.token,
      initialPin,
      createdAt: room.createdAt,
      security: room.state.security,
    });
  });

  // Verify an existing pairing room & token (never returns PIN or hash)
  app.get('/api/rooms/:roomId/verify', (req, res) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    const token = String(req.query.token || '');
    const room = rooms.get(roomId);
    if (!room || !safeTokenCompare(room.token, token)) {
      res.status(404).json({ valid: false });
      return;
    }
    res.json({
      valid: true,
      roomId: room.roomId,
      peerCount: room.clients.size,
      requirePin: room.state.security.requirePin,
    });
  });

  // Instant peer-offline beacon (called when app closes from background/tab or switches to another device)
  app.post('/api/rooms/:roomId/peer-offline', (req, res) => {
    const roomId = String(req.params.roomId || '').toUpperCase();
    let bodyObj: Record<string, unknown> = {};
    if (typeof req.body === 'string') {
      try {
        bodyObj = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        bodyObj = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      bodyObj = req.body as Record<string, unknown>;
    }
    const token = String(bodyObj.token || req.query.token || '');
    const role = String(bodyObj.role || '');
    const uid = String(bodyObj.uid || '').trim().toLowerCase();
    const unlink = Boolean(bodyObj.unlink);
    const room = rooms.get(roomId);
    if (!room || !safeTokenCompare(room.token, token)) {
      res.status(200).json({ ok: false });
      return;
    }

    let removed = 0;
    for (const [cid, client] of Array.from(room.clients.entries())) {
      const uidMatch = Boolean(uid && client.peer.deviceUid && client.peer.deviceUid.toLowerCase() === uid);
      const roleMatch = !uid && Boolean(role && client.peer.role === role);
      if (uidMatch || roleMatch) {
        room.clients.delete(cid);
        removed += 1;
        try {
          client.ws.close(unlink ? 4011 : 1001, unlink ? 'Switched to another device' : 'App closed');
        } catch {
          try {
            client.ws.terminate();
          } catch {
            // Ignore
          }
        }
      }
    }
    if (removed > 0) {
      syncRoomPeers(room);
      broadcast(room, { type: 'room:peers', peers: room.state.peers });
    }
    res.json({ ok: true, removed });
  });

  // Rate-limited 6-digit PIN verification issuing a room-lifetime grant token
  app.post('/api/rooms/verify-pin', (req, res) => {
    const roomId = String(req.body?.roomId || '').toUpperCase();
    const token = String(req.body?.token || '');
    const pin = String(req.body?.pin || '').trim();
    const room = rooms.get(roomId);

    if (!room || !safeTokenCompare(room.token, token)) {
      res.status(404).json({ ok: false, error: 'Room not found or expired' });
      return;
    }

    if (!room.state.security.requirePin) {
      const grant = crypto.randomBytes(16).toString('base64url');
      room.pinGrants.set(grant, { grant, expiresAt: Date.now() + ROOM_TTL_MS });
      schedulePersistRooms();
      res.json({ ok: true, pinGrant: grant });
      return;
    }

    const now = Date.now();
    room.pinAttempts = room.pinAttempts.filter((t) => now - t < 60_000);
    if (room.pinAttempts.length >= 8) {
      res.status(429).json({ ok: false, error: 'Too many attempts. Wait a minute.' });
      return;
    }
    room.pinAttempts.push(now);

    if (!verifyPinAgainstRoom(room, pin)) {
      res.status(403).json({ ok: false, error: 'Incorrect 6-digit password' });
      return;
    }

    const grant = crypto.randomBytes(16).toString('base64url');
    room.pinGrants.set(grant, { grant, expiresAt: now + ROOM_TTL_MS });
    schedulePersistRooms();
    res.json({ ok: true, pinGrant: grant });
  });

  // Join active room via short code
  app.post('/api/rooms/join-code', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-F0-9]/g, '');
    if (!code || code.length < 6) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found or expired' });
      return;
    }
    res.json({
      roomId: room.roomId,
      token: room.token,
      requirePin: room.state.security.requirePin,
    });
  });

  // Safe device boost & app cache scanner/cleaner (strictly scoped to AD Rusty's temp media cache)
  const scanServerMediaCache = () => {
    let bytes = 0;
    let files = 0;
    try {
      const entries = fs.readdirSync(MEDIA_BASE_DIR);
      for (const name of entries) {
        const full = path.resolve(MEDIA_BASE_DIR, name);
        if (!full.startsWith(MEDIA_BASE_DIR + path.sep)) continue;
        try {
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink() || !st.isFile()) continue;
          bytes += st.size;
          files += 1;
        } catch {
          // Skip transient files
        }
      }
    } catch {
      // Ignore missing cache dir
    }
    return { bytes, files };
  };

  app.get('/api/boost/scan', (_req, res) => {
    const mediaStats = scanServerMediaCache();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const ramPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;

    res.json({
      platform: 'node-server',
      ramPercent,
      ramUsedMb: Math.round(usedMem / (1024 * 1024)),
      ramTotalMb: Math.round(totalMem / (1024 * 1024)),
      storageTotalBytes: 0,
      storageFreeBytes: 0,
      categories: [
        {
          id: 'app_cache',
          bytes: mediaStats.bytes,
          files: mediaStats.files,
          available: true,
          detail: 'Relay media & temporary transfer cache',
        },
        {
          id: 'ram_network',
          bytes: 0,
          files: 1,
          available: true,
          detail: 'Memory release & active relay buffer flush',
        },
      ],
    });
  });

  app.post('/api/boost/clean', (req, res) => {
    const rawCats = Array.isArray(req.body?.categories) ? req.body.categories : ['app_cache', 'ram_network'];
    const selected = new Set<string>(
      rawCats.filter((c: unknown): c is string => typeof c === 'string')
    );

    const totalMemBefore = os.totalmem();
    const freeMemBefore = os.freemem();
    const ramBeforePercent =
      totalMemBefore > 0 ? Math.round(((totalMemBefore - freeMemBefore) / totalMemBefore) * 100) : 0;

    let totalFreedBytes = 0;
    let totalRemovedFiles = 0;
    const results: Array<{ id: string; freedBytes: number; removedFiles: number; note?: string }> = [];

    if (selected.has('app_cache')) {
      let freed = 0;
      let removed = 0;
      const now = Date.now();
      try {
        const entries = fs.readdirSync(MEDIA_BASE_DIR);
        for (const name of entries) {
          const full = path.resolve(MEDIA_BASE_DIR, name);
          if (!full.startsWith(MEDIA_BASE_DIR + path.sep)) continue;
          try {
            const st = fs.lstatSync(full);
            if (st.isSymbolicLink() || !st.isFile()) continue;
            // Skip brand-new uploads (< 15s old) so active transfers are never interrupted
            if (now - st.mtimeMs < 15_000) continue;
            fs.unlinkSync(full);
            freed += st.size;
            removed += 1;
            const fileId = name.replace(/\.(bin|meta\.json)$/, '');
            if (fileId) mediaFiles.delete(fileId);
          } catch {
            // Skip locked files
          }
        }
      } catch {
        // Ignore
      }
      totalFreedBytes += freed;
      totalRemovedFiles += removed;
      results.push({ id: 'app_cache', freedBytes: freed, removedFiles: removed });
    }

    if (selected.has('ram_network')) {
      // Prune expired media metadata references
      const now = Date.now();
      let pruned = 0;
      for (const [id, entry] of Array.from(mediaFiles.entries())) {
        if (now - entry.createdAt > MEDIA_TTL_MS || !fs.existsSync(entry.path)) {
          mediaFiles.delete(id);
          pruned += 1;
        }
      }
      results.push({
        id: 'ram_network',
        freedBytes: 0,
        removedFiles: pruned,
        note: 'Relay buffers flushed',
      });
    }

    const totalMemAfter = os.totalmem();
    const freeMemAfter = os.freemem();
    const usedMemAfter = Math.max(0, totalMemAfter - freeMemAfter);
    const ramAfterPercent =
      totalMemAfter > 0 ? Math.round((usedMemAfter / totalMemAfter) * 100) : ramBeforePercent;
    const ramFreedMb = Math.max(0, Math.round((freeMemAfter - freeMemBefore) / (1024 * 1024)));

    res.json({
      ok: true,
      platform: 'node-server',
      freedBytes: totalFreedBytes,
      removedFiles: totalRemovedFiles,
      dnsFlushed: false,
      ramBeforePercent,
      ramAfterPercent,
      ramFreedMb,
      ramUsedMb: Math.round(usedMemAfter / (1024 * 1024)),
      ramTotalMb: Math.round(totalMemAfter / (1024 * 1024)),
      storageFreeBytes: 0,
      results,
    });
  });

  // Native release metadata (pre-linked to abdelghani-dari/AD-Rusty for direct .exe & .apk URLs)
  app.get('/api/releases/info', (_req, res) => {
    const repo = (process.env.GITHUB_RELEASES_REPO || DEFAULT_GITHUB_REPO).trim().replace(/^\/+|\/+$/g, '');
    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) ? repo : DEFAULT_GITHUB_REPO;
    res.json({
      githubRepo: validRepo,
      currentVersion: APP_VERSION,
      windowsExeUrl: `https://github.com/${validRepo}/releases/latest/download/AD-Rusty-Setup.exe`,
      androidApkUrl: `https://github.com/${validRepo}/releases/latest/download/AD-Rusty.apk`,
    });
  });

  // Live GitHub Releases latest version check for in-app Auto-Updater
  app.get('/api/updates/check', async (_req, res) => {
    const repo = (process.env.GITHUB_RELEASES_REPO || DEFAULT_GITHUB_REPO).trim().replace(/^\/+|\/+$/g, '');
    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) ? repo : DEFAULT_GITHUB_REPO;
    const fallbackExe = `https://github.com/${validRepo}/releases/latest/download/AD-Rusty-Setup.exe`;
    const fallbackApk = `https://github.com/${validRepo}/releases/latest/download/AD-Rusty.apk`;
    try {
      const ghRes = await fetch(`https://api.github.com/repos/${validRepo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'AD-Rusty-Updater/1.1',
        },
      });
      if (!ghRes.ok) {
        res.json({
          ok: false,
          currentVersion: APP_VERSION,
          latestVersion: APP_VERSION,
          releaseNotes: '',
          windowsExeUrl: fallbackExe,
          androidApkUrl: fallbackApk,
          supportsDirectInstall: false,
        });
        return;
      }
      const data = (await ghRes.json()) as {
        tag_name?: string;
        body?: string;
        published_at?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      let windowsExeUrl = fallbackExe;
      let androidApkUrl = fallbackApk;
      for (const asset of data.assets || []) {
        const lower = (asset.name || '').toLowerCase();
        if (lower.endsWith('.exe') && asset.browser_download_url) {
          windowsExeUrl = asset.browser_download_url;
        } else if (lower.endsWith('.apk') && asset.browser_download_url) {
          androidApkUrl = asset.browser_download_url;
        }
      }
      res.json({
        ok: true,
        currentVersion: APP_VERSION,
        latestVersion: String(data.tag_name || APP_VERSION).replace(/^v/i, ''),
        releaseNotes: String(data.body || '').slice(0, 1600),
        publishedAt: data.published_at || '',
        releaseUrl: data.html_url || '',
        windowsExeUrl,
        androidApkUrl,
        supportsDirectInstall: false,
      });
    } catch {
      res.json({
        ok: false,
        currentVersion: APP_VERSION,
        latestVersion: APP_VERSION,
        releaseNotes: '',
        windowsExeUrl: fallbackExe,
        androidApkUrl: fallbackApk,
        supportsDirectInstall: false,
      });
    }
  });

  // Download 1-click double-clickable Windows PC Host launcher (.cmd)
  app.get('/api/bridge/download', (req, res) => {
    const roomId = String(req.query.roomId || '').toUpperCase();
    const token = String(req.query.token || '');
    const room = rooms.get(roomId);
    if (!room || !safeTokenCompare(room.token, token)) {
      res.status(403).send('Invalid pairing session token.');
      return;
    }

    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
    const origin = `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}`;
    const cmdLauncher = buildWindowsBridgeLauncherCmd(origin, room.roomId, room.token);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="AD-Rusty-Host.cmd"');
    res.send(cmdLauncher);
  });

  const networkDeviceControls = new Map<string, NetworkDeviceControl>();

  app.get('/api/network/controls', (_req, res) => {
    const controls: Record<string, NetworkDeviceControl> = {};
    for (const [k, v] of networkDeviceControls.entries()) {
      controls[k] = v;
    }
    res.json({ ok: true, controls });
  });

  app.post('/api/network/install-engine', (_req, res) => {
    res.json({
      ok: false,
      status: 'error',
      npcapAvailable: false,
      message: 'Run AD Rusty Windows desktop app on your PC to auto-install Npcap.',
    });
  });

  app.get('/api/network/engine-status', (_req, res) => {
    res.json({
      status: 'idle',
      message: 'Install Npcap on Windows PC for router-level Wi-Fi cutoff.',
      npcapAvailable: false,
    });
  });

  app.get('/api/unlock/status', (_req, res) => {
    res.json({ supported: false, helperInstalled: false, passwordConfigured: false });
  });

  app.post('/api/unlock/setup-helper', (_req, res) => {
    res.json({
      ok: false,
      helperInstalled: false,
      message: 'Run AD Rusty Windows desktop app on PC to register the Lock Screen helper.',
    });
  });

  app.post('/api/unlock/password', (_req, res) => {
    res.json({ ok: true, passwordConfigured: true });
  });

  app.delete('/api/unlock/password', (_req, res) => {
    res.json({ ok: true, passwordConfigured: false });
  });

  app.post('/api/unlock/trigger', (_req, res) => {
    res.json({ ok: true, helperInstalled: false, message: 'Unlock dispatched via paired session' });
  });

  const kbQueue: Array<{ seq: number; roomId: string; payload: unknown }> = [];
  let kbSeq = 0;

  app.post('/api/keyboard/event', (req, res) => {
    const rid = String(req.body?.roomId || '').trim();
    const payload = req.body?.payload;
    if (!payload) {
      res.status(400).json({ ok: false });
      return;
    }
    const room = rid ? rooms.get(rid) : undefined;
    if (payload.direction === 'to-phone' && rid) {
      kbSeq += 1;
      kbQueue.push({ seq: kbSeq, roomId: rid, payload });
      if (kbQueue.length > 256) kbQueue.shift();
    }
    if (room) {
      broadcast(room, {
        type: 'keyboard:event',
        payload,
        actor: String(req.body?.role || 'mobile'),
      });
    }
    res.json({ ok: true });
  });

  app.get('/api/keyboard/poll', (req, res) => {
    const rid = String(req.query.roomId || '').trim();
    const afterParam = req.query.after;
    if (afterParam === undefined) {
      res.json({ ok: true, seq: kbSeq, events: [] });
      return;
    }
    const after = Number(afterParam) || 0;
    const events = kbQueue
      .filter((item) => item.seq > after && (!rid || item.roomId === rid))
      .map((item) => item.payload);
    res.json({ ok: true, seq: kbSeq, events });
  });

  app.post('/api/network/device/control', (req, res) => {
    const ip = String(req.body?.ip || '').trim().slice(0, 64);
    const mac = String(req.body?.mac || '').trim().toUpperCase().slice(0, 32);
    const key = mac || ip;
    if (!key) {
      res.status(400).json({ ok: false, error: 'Missing device MAC or IP' });
      return;
    }
    const blocked = Boolean(req.body?.blocked);
    const rawPct = Number(req.body?.speedLimitPercent);
    const speedLimitPercent = blocked
      ? 0
      : Number.isFinite(rawPct)
        ? Math.max(0, Math.min(100, Math.round(rawPct)))
        : 100;
    const entry: NetworkDeviceControl = {
      ip,
      mac,
      blocked: blocked || speedLimitPercent === 0,
      speedLimitPercent,
      updatedAt: Date.now(),
    };
    networkDeviceControls.set(key, entry);
    res.json({ ok: true, control: entry, enforced: 'synced' });
  });

  // Safe public HLS stream proxy (solves Mixed Content http:// and missing CORS headers on FTA streams)
  const isPrivateOrReservedIpv4 = (ip: string): boolean => {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  };

  const isPrivateOrReservedIp = (ip: string): boolean => {
    const clean = ip.trim().toLowerCase();
    const version = net.isIP(clean);
    if (version === 4) return isPrivateOrReservedIpv4(clean);
    if (version === 6) {
      if (clean === '::' || clean === '::1') return true;
      if (clean.startsWith('::ffff:')) {
        const mapped = clean.slice('::ffff:'.length);
        if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
      }
      if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(clean)) return true;
      return false;
    }
    return true;
  };

  const validatePublicStreamUrl = async (rawUrl: string): Promise<URL | null> => {
    if (!rawUrl || rawUrl.length > 2048) return null;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return null;
    }
    if (net.isIP(host)) {
      return isPrivateOrReservedIp(host) ? null : parsed;
    }
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) return null;
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const sanitizeHeaderValue = (raw: string, maxLen = 256): string =>
    raw.replace(/[\r\n\x00-\x1f\x7f]+/g, '').trim().slice(0, maxLen);

  const validateSafeReferer = (raw: string): URL | null => {
    const clean = sanitizeHeaderValue(raw, 1024);
    if (!clean) return null;
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      if (parsed.username || parsed.password) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const trimLiveHlsWindow = (manifest: string): string => {
    if (manifest.includes('#EXT-X-ENDLIST') || manifest.includes('#EXT-X-STREAM-INF:')) {
      return manifest;
    }
    const lines = manifest.split(/\r?\n/);
    const headers: string[] = [];
    const segments: string[][] = [];
    let currentSeg: string[] = [];
    let seenSeg = false;
    for (const raw of lines) {
      const t = raw.trim();
      if (!t) continue;
      if (
        !seenSeg &&
        t.startsWith('#') &&
        !t.startsWith('#EXTINF:') &&
        !t.startsWith('#EXT-X-PROGRAM-DATE-TIME:')
      ) {
        headers.push(raw);
        continue;
      }
      seenSeg = true;
      currentSeg.push(raw);
      if (!t.startsWith('#')) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    }
    if (segments.length <= 32) {
      return manifest;
    }
    const keepCount = 22;
    const dropCount = segments.length - keepCount;
    let lastKey: string | null = null;
    let lastMap: string | null = null;
    let droppedDisc = 0;
    for (let i = 0; i < dropCount; i += 1) {
      for (const sLine of segments[i]) {
        const st = sLine.trim();
        if (st.startsWith('#EXT-X-KEY:')) lastKey = sLine;
        else if (st.startsWith('#EXT-X-MAP:')) lastMap = sLine;
        else if (
          st.startsWith('#EXT-X-DISCONTINUITY') &&
          !st.startsWith('#EXT-X-DISCONTINUITY-SEQUENCE:')
        ) {
          droppedDisc += 1;
        }
      }
    }
    let hasMediaSeq = false;
    let hasDiscSeq = false;
    let hasKeyInHeader = false;
    let hasMapInHeader = false;
    const out: string[] = [];
    for (const h of headers) {
      const ht = h.trim();
      if (ht.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
        hasMediaSeq = true;
        const seq = Number.parseInt(ht.slice('#EXT-X-MEDIA-SEQUENCE:'.length).trim(), 10);
        out.push(Number.isFinite(seq) ? `#EXT-X-MEDIA-SEQUENCE:${seq + dropCount}` : h);
      } else if (ht.startsWith('#EXT-X-DISCONTINUITY-SEQUENCE:')) {
        hasDiscSeq = true;
        const dseq = Number.parseInt(
          ht.slice('#EXT-X-DISCONTINUITY-SEQUENCE:'.length).trim(),
          10
        );
        out.push(
          Number.isFinite(dseq) ? `#EXT-X-DISCONTINUITY-SEQUENCE:${dseq + droppedDisc}` : h
        );
      } else if (ht.startsWith('#EXT-X-KEY:')) {
        hasKeyInHeader = true;
        out.push(lastKey ?? h);
      } else if (ht.startsWith('#EXT-X-MAP:')) {
        hasMapInHeader = true;
        out.push(lastMap ?? h);
      } else {
        out.push(h);
      }
    }
    if (!hasMediaSeq) out.push(`#EXT-X-MEDIA-SEQUENCE:${dropCount}`);
    if (!hasDiscSeq && droppedDisc > 0) out.push(`#EXT-X-DISCONTINUITY-SEQUENCE:${droppedDisc}`);
    if (!hasKeyInHeader && lastKey) out.push(lastKey);
    if (!hasMapInHeader && lastMap) out.push(lastMap);
    for (let i = dropCount; i < segments.length; i += 1) {
      out.push(...segments[i]);
    }
    return out.join('\n');
  };

  type TrProxyPayload = { url: string; referer?: string; ua?: string };
  const getTrProxyKey = (): Buffer | null => {
    const secret = String(process.env.TR_PROXY_SECRET || '').trim();
    return secret ? crypto.createHash('sha256').update(secret).digest() : null;
  };
  const encryptTrProxyTarget = (payload: TrProxyPayload): string => {
    const key = getTrProxyKey();
    if (!key) throw new Error('TR proxy secret is not configured');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  };
  const decryptTrProxyTarget = (token: string): TrProxyPayload | null => {
    try {
      const key = getTrProxyKey();
      if (!key || token.length > 8192) return null;
      const [iv, tag, data] = token.split('.');
      if (!iv || !tag || !data) return null;
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')) as TrProxyPayload;
      const parsed = new URL(payload.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return { url: parsed.toString(), referer: payload.referer, ua: payload.ua };
    } catch { return null; }
  };

  const rewriteHlsManifest = (
    rawManifest: string,
    baseUrl: string,
    extraQuery = '',
    secureTrHeaders?: { referer?: string; ua?: string }
  ): string => {
    const manifest = trimLiveHlsWindow(rawManifest);
    const wrap = (ref: string): string => {
      try {
        const abs = new URL(ref, baseUrl);
        if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return ref;
        if (secureTrHeaders) {
          const token = encryptTrProxyTarget({ url: abs.toString(), ...secureTrHeaders });
          return `/api/koora/proxy?tr=${encodeURIComponent(token)}`;
        }
        return `/api/koora/proxy?url=${encodeURIComponent(abs.toString())}${extraQuery}`;
      } catch {
        return ref;
      }
    };
    return manifest
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/g, (_m, uri: string) => `URI="${wrap(uri)}"`);
        }
        return wrap(trimmed);
      })
      .join('\n');
  };

  const activeMacStreamAborts = new Map<string, () => void>();
  const getMacSlotKey = (parsed: URL): string | null => {
    const mac = (parsed.searchParams.get('mac') || '').trim().toLowerCase();
    if (!mac) return null;
    return `${parsed.hostname.toLowerCase()}|${mac}`;
  };
  const releaseMacSlotBeforeOpen = async (slotKey: string | null) => {
    if (!slotKey) return;
    const prevAbort = activeMacStreamAborts.get(slotKey);
    if (prevAbort) {
      activeMacStreamAborts.delete(slotKey);
      try {
        prevAbort();
      } catch {
        // Ignore teardown error
      }
      await new Promise((r) => setTimeout(r, 280));
    }
  };
  const defaultStreamUaForUrl = (u: string): string => {
    const low = u.toLowerCase();
    if (
      low.includes('extension=ts') ||
      low.includes('output=ts') ||
      low.includes('play/live.php') ||
      low.endsWith('.ts')
    ) {
      return 'VLC/3.0.20 LibVLC/3.0.20';
    }
    return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  };
  const inspectMpegTsCodecs = (buf: Buffer): { validTs: boolean; videoCodec: string; audioCodec: string } => {
    let startIdx = -1;
    const maxScan = Math.min(buf.length, 4096);
    for (let i = 0; i < maxScan; i++) {
      if (
        buf[i] === 0x47 &&
        (i + 188 >= buf.length || buf[i + 188] === 0x47) &&
        (i + 376 >= buf.length || buf[i + 376] === 0x47)
      ) {
        startIdx = i;
        break;
      }
    }
    if (startIdx < 0) return { validTs: false, videoCodec: 'unknown', audioCodec: 'unknown' };
    let pmtPid = -1;
    let videoCodec = 'unknown';
    let audioCodec = 'unknown';
    for (let i = startIdx; i + 188 <= buf.length; i += 188) {
      if (buf[i] !== 0x47) continue;
      const pid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
      const pusi = (buf[i + 1] & 0x40) !== 0;
      const afc = (buf[i + 3] >> 4) & 0x03;
      if (afc === 2 || afc === 0) continue;
      let off = i + 4;
      if (afc === 3 && off < i + 188) off += 1 + buf[off];
      if (pusi && off < i + 188) off += 1 + buf[off];
      if (pid === 0 && off + 12 < i + 188) {
        const secLen = Math.min(((buf[off + 1] & 0x0f) << 8) | buf[off + 2], i + 188 - off - 3);
        const end = Math.min(off + 3 + secLen - 4, i + 188);
        for (let p = off + 8; p + 4 <= end; p += 4) {
          const prog = (buf[p] << 8) | buf[p + 1];
          const mpid = ((buf[p + 2] & 0x1f) << 8) | buf[p + 3];
          if (prog !== 0) {
            pmtPid = mpid;
            break;
          }
        }
      } else if (pid === pmtPid && off + 12 < i + 188) {
        const secLen = Math.min(((buf[off + 1] & 0x0f) << 8) | buf[off + 2], i + 188 - off - 3);
        const progInfoLen = ((buf[off + 10] & 0x0f) << 8) | buf[off + 11];
        let p = off + 12 + progInfoLen;
        const end = Math.min(off + 3 + secLen - 4, i + 188);
        while (p + 5 <= end) {
          const st = buf[p];
          const esLen = ((buf[p + 3] & 0x0f) << 8) | buf[p + 4];
          if (st === 0x1b) videoCodec = 'h264';
          else if (st === 0x24) videoCodec = 'hevc';
          else if ((st === 0x01 || st === 0x02) && videoCodec === 'unknown') videoCodec = 'mpeg2';
          else if (st === 0x0f || st === 0x11) audioCodec = 'aac';
          else if ((st === 0x03 || st === 0x04) && audioCodec === 'unknown') audioCodec = 'mp2';
          else if ((st === 0x81 || st === 0x87 || st === 0x06) && audioCodec === 'unknown') audioCodec = 'ac3';
          p += 5 + esLen;
        }
        if (videoCodec !== 'unknown') break;
      }
    }
    return { validTs: true, videoCodec, audioCodec };
  };

  const sanitizeByteRangeHeader = (raw: string | undefined): string | null => {
    if (!raw) return null;
    const s = raw.trim();
    if (!s.startsWith('bytes=') || s.length > 48 || s.includes(',')) return null;
    const rest = s.slice(6);
    const dashIdx = rest.indexOf('-');
    if (dashIdx < 0) return null;
    const a = rest.slice(0, dashIdx);
    const b = rest.slice(dashIdx + 1);
    if (!a && !b) return null;
    if ((a && !/^\d+$/.test(a)) || (b && !/^\d+$/.test(b))) return null;
    return `bytes=${a}-${b}`;
  };

  const extractTsPacketPts = (pkt: Uint8Array, offset: number): number | null => {
    if (offset + 188 > pkt.length || pkt[offset] !== 0x47) return null;
    const pusi = (pkt[offset + 1] & 0x40) !== 0;
    if (!pusi) return null;
    const pid = ((pkt[offset + 1] & 0x1f) << 8) | pkt[offset + 2];
    if (pid === 0 || pid === 0x1fff) return null;
    const afc = (pkt[offset + 3] >> 4) & 0x03;
    if (afc === 0 || afc === 2) return null;
    let off = offset + 4;
    if (afc === 3) {
      if (off >= offset + 188) return null;
      off += 1 + pkt[off];
    }
    if (off + 14 > offset + 188) return null;
    if (pkt[off] !== 0x00 || pkt[off + 1] !== 0x00 || pkt[off + 2] !== 0x01) return null;
    const streamId = pkt[off + 3];
    if (streamId < 0xc0 || streamId > 0xef) return null;
    const ptsDtsFlags = (pkt[off + 7] >> 6) & 0x03;
    if ((ptsDtsFlags & 0x02) === 0) return null;
    const p = off + 9;
    if (p + 5 > offset + 188) return null;
    const highBits = ((pkt[p] & 0x0e) >>> 1) * 0x40000000;
    const lowBits =
      ((pkt[p + 1] << 22) >>> 0) +
      (((pkt[p + 2] & 0xfe) << 14) >>> 0) +
      ((pkt[p + 3] << 7) >>> 0) +
      ((pkt[p + 4] & 0xfe) >>> 1);
    return highBits + lowBits;
  };

  const ptsDiffSigned = (a: number, b: number): number => {
    const MOD = 8589934592; // 2^33
    const HALF = 4294967296; // 2^32
    let d = a - b;
    if (d > HALF) d -= MOD;
    else if (d < -HALF) d += MOD;
    return d;
  };

  const sendProxyError = (
    res: express.Response,
    statusCode: number,
    error: string,
    detail: string,
    upstreamHost: string,
    upstreamStatus = statusCode
  ) => {
    const safeHdr = detail.replace(/[\r\n]+/g, ' ').slice(0, 220);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'X-Koora-Proxy-Error, X-Koora-Upstream-Status, X-Koora-Transport'
    );
    res.setHeader('X-Koora-Proxy-Error', safeHdr);
    res.setHeader('X-Koora-Upstream-Status', String(upstreamStatus));
    res.status(statusCode).json({
      ok: false,
      error,
      detail,
      upstreamHost,
      status: upstreamStatus,
    });
  };

  let trPlaylistCache: { expiresAt: number; channels: any[] } | null = null;

  app.get('/api/koora/tr-channels', async (_req, res) => {
    const source = String(process.env.TR_PLAYLIST_URL || '').trim();
    if (!source || !getTrProxyKey()) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ ok: false, error: 'TR playlist is not configured on the server' });
      return;
    }
    if (trPlaylistCache && trPlaylistCache.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json({ ok: true, channels: trPlaylistCache.channels });
      return;
    }
    try {
      const safeSource = await validatePublicStreamUrl(source);
      if (!safeSource) { res.status(400).json({ ok: false, error: 'Invalid TR playlist source' }); return; }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(safeSource.toString(), { signal: controller.signal, headers: { Accept: 'application/vnd.mpegurl, audio/x-mpegurl, text/plain, */*' } });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) { res.status(502).json({ ok: false, error: 'TR playlist source is unavailable' }); return; }
      if (Number(upstream.headers.get('content-length') || 0) > 12 * 1024 * 1024) { res.status(413).json({ ok: false, error: 'TR playlist is too large' }); return; }
      const raw = await upstream.text();
      if (Buffer.byteLength(raw, 'utf8') > 12 * 1024 * 1024 || !raw.trimStart().startsWith('#EXTM3U')) {
        res.status(400).json({ ok: false, error: 'Invalid M3U playlist' }); return;
      }
      type TrBucket = { name: string; group: string; servers: Array<{ id: string; label: string; url: string; kind: 'hls'; sourceSiteLabel: string; languageCode: string }> };
      const buckets = new Map<string, TrBucket>();
      let pending: { name: string; group: string } | null = null;
      for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('#EXTINF')) {
          const comma = line.indexOf(',');
          const attrs = comma >= 0 ? line.slice(0, comma) : line;
          const group = attrs.match(/group-title="([^"]*)"/i)?.[1]?.trim() || '';
          const name = comma >= 0 ? line.slice(comma + 1).trim() : '';
          pending = name && (/TURKISH/i.test(group) || /\bVIP\b/i.test(group)) ? { name, group } : null;
          continue;
        }
        if (line.startsWith('#') || !pending) continue;
        const [rawUrl, ...headerParts] = line.split('|');
        let streamUrl: URL;
        try {
          streamUrl = new URL(rawUrl.trim());
          if (streamUrl.protocol !== 'http:' && streamUrl.protocol !== 'https:') { pending = null; continue; }
        } catch { pending = null; continue; }
        let referer: string | undefined;
        let ua: string | undefined;
        for (const part of headerParts.join('&').split('&')) {
          const eq = part.indexOf('=');
          if (eq < 1) continue;
          const key = part.slice(0, eq).trim().toLowerCase();
          let value = part.slice(eq + 1).trim();
          try { value = decodeURIComponent(value); } catch { /* keep original */ }
          if (key === 'referer' || key === 'http-referer' || key === 'http-referrer') referer = value;
          if (key === 'user-agent' || key === 'http-user-agent') ua = value;
        }
        const key = pending.name.toLowerCase().replace(/\s+/g, ' ').trim();
        let bucket = buckets.get(key);
        if (!bucket) { bucket = { name: pending.name, group: pending.group, servers: [] }; buckets.set(key, bucket); }
        if (bucket.servers.length < 8) {
          const token = encryptTrProxyTarget({ url: streamUrl.toString(), referer, ua });
          bucket.servers.push({
            id: `tr-srv-${crypto.createHash('sha1').update(key + token).digest('hex').slice(0, 10)}`,
            label: `Server ${bucket.servers.length + 1}`,
            url: `/api/koora/proxy?tr=${encodeURIComponent(token)}`,
            kind: 'hls', sourceSiteLabel: 'TR playlist', languageCode: 'TR',
          });
        }
        pending = null;
      }
      const priority = (b: TrBucket): number => {
        if (/\bbein\b/i.test(b.name)) return -1;
        if (/\bVIP\b/i.test(b.group)) return 0;
        if (/TURKISH.*SPOR/i.test(b.group)) return 1;
        if (/TURKISH.*ULUSAL/i.test(b.group)) return 2;
        if (/TURKISH.*DIGER/i.test(b.group)) return 3;
        if (/TURKISH.*SINEMA/i.test(b.group)) return 4;
        return 5;
      };
      const channels = [...buckets.values()].filter((b) => b.servers.length > 0)
        .sort((a, b) => priority(a) - priority(b) || a.name.localeCompare(b.name, 'tr'))
        .map((b) => ({
          id: `tr-${crypto.createHash('sha1').update(b.group + ':' + b.name.toLowerCase()).digest('hex').slice(0, 12)}`,
          name: b.name, shortCode: b.name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 4).toUpperCase() || 'TR',
          subtitle: b.group, category: 'tr', region: 'Turkey', logoUrl: '', accent: '#E11D48',
          servers: b.servers, playlistId: 'tr', playlistName: 'TR', languageCode: 'TR',
        }));
      trPlaylistCache = { expiresAt: Date.now() + 60000, channels };
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json({ ok: true, channels });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to load TR playlist' });
    }
  });

  app.get('/api/koora/proxy', async (req, res) => {
    const trToken = String(req.query.tr || '').trim();
    const trPayload = trToken ? decryptTrProxyTarget(trToken) : null;
    if (trToken && !trPayload) {
      sendProxyError(res, 400, 'Invalid TR stream token', 'The encrypted stream token is invalid', '', 400);
      return;
    }
    const rawTarget = trPayload?.url || String(req.query.url || '').trim();
    const safeReferer = validateSafeReferer(trPayload?.referer || String(req.query.referer || ''));
    const safeUa = sanitizeHeaderValue(trPayload?.ua || String(req.query.ua || ''), 256);
    const byteRange = sanitizeByteRangeHeader(
      typeof req.headers.range === 'string' ? req.headers.range : undefined
    );
    let parsedHost = '';
    try {
      parsedHost = new URL(rawTarget).hostname;
    } catch {
      parsedHost = '';
    }

    const initialUrl = await validatePublicStreamUrl(rawTarget);
    if (!initialUrl) {
      sendProxyError(
        res,
        400,
        'Invalid or blocked stream URL',
        'URL failed validation or resolved to a private/unreachable host',
        parsedHost,
        400
      );
      return;
    }

    const slotKey = getMacSlotKey(initialUrl);
    await releaseMacSlotBeforeOpen(slotKey);

    const buildUpstreamHeaders = (targetStr: string, withRange: string | null) => {
      const h: Record<string, string> = {
        'User-Agent': safeUa || defaultStreamUaForUrl(targetStr),
        Accept: '*/*',
      };
      if (withRange) h.Range = withRange;
      if (safeReferer) {
        h.Referer = safeReferer.toString();
        h.Origin = safeReferer.origin;
      }
      return h;
    };

    const openValidatedUpstream = async (
      startUrl: URL,
      withRange: string | null
    ): Promise<{ url: URL; response: globalThis.Response } | { error: string; detail: string; status: number }> => {
      let cur = startUrl;
      for (let hop = 0; hop < 6; hop++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 14_000);
        let upstream: globalThis.Response;
        try {
          upstream = await fetch(cur.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: buildUpstreamHeaders(cur.toString(), withRange),
          });
        } catch (err) {
          clearTimeout(timer);
          const msg = err instanceof Error ? err.message : String(err);
          return { error: 'Upstream stream request failed', detail: `node-fetch: ${msg}`, status: 502 };
        }
        clearTimeout(timer);

        if (upstream.status >= 300 && upstream.status < 400) {
          void upstream.body?.cancel().catch(() => {});
          const loc = upstream.headers.get('location');
          if (!loc) {
            return {
              error: 'Invalid redirect from stream server',
              detail: `HTTP ${upstream.status} missing Location header`,
              status: 502,
            };
          }
          let nextCandidate: string;
          try {
            nextCandidate = new URL(loc, cur.toString()).toString();
          } catch {
            return {
              error: 'Malformed redirect from stream server',
              detail: `Malformed redirect Location: ${loc}`,
              status: 502,
            };
          }
          const validated = await validatePublicStreamUrl(nextCandidate);
          if (!validated) {
            return {
              error: 'Blocked redirect target',
              detail: 'Redirect target resolved to private or invalid address',
              status: 403,
            };
          }
          cur = validated;
          continue;
        }
        return { url: cur, response: upstream };
      }
      return { error: 'Too many redirects', detail: 'Exceeded 6 redirect hops', status: 502 };
    };

    const extraQuery =
      (safeReferer ? `&referer=${encodeURIComponent(safeReferer.toString())}` : '') +
      (safeUa ? `&ua=${encodeURIComponent(safeUa)}` : '');

    try {
      const opened = await openValidatedUpstream(initialUrl, byteRange);
      if ('error' in opened) {
        sendProxyError(res, opened.status, opened.error, opened.detail, parsedHost, opened.status);
        return;
      }

      const currentUrl = opened.url;
      const upstream = opened.response;
      const activeHost = currentUrl.hostname || parsedHost;

      if (!upstream.ok) {
        void upstream.body?.cancel().catch(() => {});
        sendProxyError(
          res,
          upstream.status || 502,
          'Upstream stream unavailable',
          `Upstream server returned HTTP ${upstream.status} via node-fetch`,
          activeHost,
          upstream.status || 502
        );
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const contentLengthHeader = upstream.headers.get('content-length');
      const contentRangeHeader = upstream.headers.get('content-range');
      const hasFiniteContentLength = Boolean(
        contentLengthHeader && /^\d+$/.test(contentLengthHeader.trim())
      );
      const pathname = currentUrl.pathname.toLowerCase();
      const queryLower = currentUrl.search.toLowerCase();
      const explicitlyTs =
        pathname.endsWith('.ts') ||
        queryLower.includes('extension=ts') ||
        queryLower.includes('output=ts');
      let looksLikePlaylist =
        !explicitlyTs &&
        (contentType.includes('mpegurl') ||
          pathname.endsWith('.m3u8') ||
          pathname.endsWith('.m3u'));

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Koora-Transport', 'node-fetch');

      let activeReader = upstream.body?.getReader() ?? null;
      if (!activeReader) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        const text = buf.toString('utf8');
        if (!explicitlyTs && text.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteHlsManifest(text.replace(/^\uFEFF/, ''), currentUrl.toString(), extraQuery, trPayload ? { referer: safeReferer?.toString(), ua: safeUa || undefined } : undefined);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.send(rewritten);
          return;
        }
        res.setHeader('Content-Type', contentType || 'application/octet-stream');
        res.send(buf);
        return;
      }

      // Peek first chunk to catch HLS manifests served as text/plain or octet-stream
      const firstRead = await activeReader.read();
      let pendingFirstChunk: Uint8Array | null =
        !firstRead.done && firstRead.value && firstRead.value.byteLength > 0 ? firstRead.value : null;
      // Some IPTV providers expose raw MPEG-TS on opaque URLs with no .ts suffix
      // and a generic content type. Sniff the transport stream sync packets so
      // browsers receive the correct MIME type and continuous-stream handling.
      const sniffedMpegTs = pendingFirstChunk
        ? inspectMpegTsCodecs(Buffer.from(pendingFirstChunk.subarray(0, Math.min(65_536, pendingFirstChunk.byteLength)))).validTs
        : false;

      if (!looksLikePlaylist && !explicitlyTs && pendingFirstChunk) {
        const headSample = Buffer.from(
          pendingFirstChunk.subarray(0, Math.min(64, pendingFirstChunk.byteLength))
        )
          .toString('utf8')
          .replace(/^\uFEFF/, '')
          .trimStart();
        if (headSample.startsWith('#EXTM3U')) {
          looksLikePlaylist = true;
        }
      }

      if (looksLikePlaylist) {
        const chunks: Buffer[] = [];
        let totalLen = 0;
        if (pendingFirstChunk) {
          chunks.push(Buffer.from(pendingFirstChunk));
          totalLen += pendingFirstChunk.byteLength;
        }
        while (totalLen <= 4 * 1024 * 1024) {
          const { done, value } = await activeReader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          totalLen += value.byteLength;
          if (totalLen > 4 * 1024 * 1024) break;
          chunks.push(Buffer.from(value));
        }
        void activeReader.cancel().catch(() => {});
        if (totalLen > 4 * 1024 * 1024) {
          sendProxyError(res, 502, 'Manifest too large', 'Upstream playlist exceeded 4 MB limit', activeHost, 502);
          return;
        }
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8').replace(/^\uFEFF/, '');
        if (text.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteHlsManifest(text, currentUrl.toString(), extraQuery, trPayload ? { referer: safeReferer?.toString(), ua: safeUa || undefined } : undefined);
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.send(rewritten);
          return;
        }
        res.setHeader('Content-Type', contentType || 'application/octet-stream');
        res.send(buf);
        return;
      }

      const isTsStream = explicitlyTs || contentType.includes('mp2t') || pathname.includes('/live/') || sniffedMpegTs;
      const fallbackType = isTsStream
        ? 'video/mp2t'
        : pathname.endsWith('.m4s') || pathname.endsWith('.mp4')
          ? 'video/mp4'
          : pathname.endsWith('.aac')
            ? 'audio/aac'
            : 'video/mp2t';
      res.setHeader(
        'Content-Type',
        isTsStream && !contentType.includes('mp2t') ? 'video/mp2t' : contentType || fallbackType
      );
      if (upstream.status === 206) {
        res.status(206);
        if (contentRangeHeader) res.setHeader('Content-Range', contentRangeHeader);
      }

      const isHlsChild = String(req.query.hls || '') === '1';
      const looksLikeHlsSegment =
        isHlsChild ||
        pathname.includes('fragment') ||
        pathname.includes('chunk') ||
        pathname.includes('seg') ||
        pathname.includes('seq=') ||
        pathname.includes('begin=') ||
        pathname.includes('dur=') ||
        pathname.includes('/hls') ||
        pathname.includes('hls_') ||
        queryLower.includes('starttime=');
      const isContinuousLiveTs =
        isTsStream &&
        !hasFiniteContentLength &&
        !byteRange &&
        !looksLikeHlsSegment &&
        (queryLower.includes('extension=ts') ||
          queryLower.includes('output=ts') ||
          pathname.includes('play/live.php') ||
          pathname.endsWith('.ts') ||
          contentType.includes('mp2t'));

      if (isContinuousLiveTs) {
        res.setHeader('X-Koora-Stitch', 'pts-v1');
      }

      let clientClosed = false;
      const teardown = () => {
        if (clientClosed) return;
        clientClosed = true;
        void activeReader?.cancel().catch(() => {});
        if (!res.writableEnded) {
          try {
            res.end();
          } catch {
            // Ignore
          }
        }
      };
      if (slotKey) {
        activeMacStreamAborts.set(slotKey, teardown);
      }
      req.on('close', teardown);
      res.flushHeaders?.();

      // MPEG-TS 188-byte PTS continuity stitcher state for infinite live streams
      let highestPts: number | null = null;
      let pmtPid = -1;
      let remainder = Buffer.alloc(0);
      let catchingUp = false;
      let catchupStartedAt = 0;
      let catchupPacketsSeen = 0;

      const stitchTsChunk = (incoming: Uint8Array): Buffer => {
        if (!isContinuousLiveTs) return Buffer.from(incoming);
        const combined = remainder.length > 0 ? Buffer.concat([remainder, Buffer.from(incoming)]) : Buffer.from(incoming);
        let pos = 0;
        const len = combined.length;
        while (pos < len) {
          if (combined[pos] === 0x47 && (pos + 188 >= len || combined[pos + 188] === 0x47)) {
            break;
          }
          pos += 1;
        }
        const outParts: Buffer[] = [];
        while (pos + 188 <= len) {
          if (combined[pos] !== 0x47) {
            pos += 1;
            continue;
          }
          const pid = ((combined[pos + 1] & 0x1f) << 8) | combined[pos + 2];
          if (pid === 0) {
            const pusi = (combined[pos + 1] & 0x40) !== 0;
            const afc = (combined[pos + 3] >> 4) & 0x03;
            if (afc === 1 || afc === 3) {
              let off = pos + 4;
              if (afc === 3 && off < pos + 188) off += 1 + combined[off];
              if (pusi && off < pos + 188) off += 1 + combined[off];
              if (off + 12 < pos + 188) {
                const prog = (combined[off + 8] << 8) | combined[off + 9];
                const mpid = ((combined[off + 10] & 0x1f) << 8) | combined[off + 11];
                if (prog !== 0 && mpid !== 0) pmtPid = mpid;
              }
            }
          }
          const pts = extractTsPacketPts(combined, pos);
          if (catchingUp) {
            catchupPacketsSeen += 1;
            const timedOut = Date.now() - catchupStartedAt > 3200 || catchupPacketsSeen > 24_000;
            if (pts !== null && highestPts !== null) {
              const diff = ptsDiffSigned(pts, highestPts);
              if (diff > 900 || Math.abs(diff) > 95 * 90_000) {
                catchingUp = false;
                highestPts = pts;
                outParts.push(combined.subarray(pos, pos + 188));
              } else if (pid === 0 || pid === pmtPid) {
                outParts.push(combined.subarray(pos, pos + 188));
              }
            } else if (timedOut) {
              catchingUp = false;
              if (pts !== null) highestPts = pts;
              outParts.push(combined.subarray(pos, pos + 188));
            } else if (pid === 0 || pid === pmtPid) {
              outParts.push(combined.subarray(pos, pos + 188));
            }
          } else {
            if (pts !== null) {
              if (highestPts === null) {
                highestPts = pts;
              } else {
                const diff = ptsDiffSigned(pts, highestPts);
                if (diff > 0 || Math.abs(diff) > 95 * 90_000) {
                  highestPts = pts;
                }
              }
            }
            outParts.push(combined.subarray(pos, pos + 188));
          }
          pos += 188;
        }
        remainder = pos < len && len - pos <= 65536 ? Buffer.from(combined.subarray(pos)) : Buffer.alloc(0);
        return outParts.length > 0 ? Buffer.concat(outParts) : Buffer.alloc(0);
      };

      const writeToClient = async (buf: Buffer): Promise<boolean> => {
        if (buf.length === 0 || clientClosed) return !clientClosed;
        const ok = res.write(buf);
        if (!ok) {
          await new Promise<void>((resolve) => {
            const onDrain = () => {
              res.off('close', onDrain);
              resolve();
            };
            res.once('drain', onDrain);
            res.once('close', onDrain);
          });
        }
        return !clientClosed;
      };

      const READ_STALL_TIMEOUT_MS = isContinuousLiveTs ? 7_000 : 18_000;
      let reconnects = 0;

      try {
        while (!clientClosed) {
          if (pendingFirstChunk) {
            const stitched = stitchTsChunk(pendingFirstChunk);
            pendingFirstChunk = null;
            if (!(await writeToClient(stitched))) break;
          }

          let stalledOrEof = false;
          while (!clientClosed && activeReader) {
            let stallTimer: ReturnType<typeof setTimeout> | null = null;
            const readResult = await Promise.race([
              activeReader.read(),
              new Promise<{ done: true; value: undefined; timedOut: true }>((resolve) => {
                stallTimer = setTimeout(
                  () => resolve({ done: true, value: undefined, timedOut: true }),
                  READ_STALL_TIMEOUT_MS
                );
              }),
            ]);
            if (stallTimer) clearTimeout(stallTimer);
            if ('timedOut' in readResult && readResult.timedOut) {
              void activeReader.cancel().catch(() => {});
              stalledOrEof = true;
              break;
            }
            const { done, value } = readResult;
            if (done || clientClosed) {
              stalledOrEof = true;
              break;
            }
            if (!value || value.byteLength === 0) continue;
            const stitched = stitchTsChunk(value);
            if (!(await writeToClient(stitched))) break;
          }

          if (clientClosed || !isContinuousLiveTs || !stalledOrEof || reconnects >= 24) {
            break;
          }

          reconnects += 1;
          await new Promise((r) => setTimeout(r, slotKey ? 200 : 90));
          if (clientClosed) break;

          const nextOpened = await openValidatedUpstream(initialUrl, null);
          if ('error' in nextOpened || !nextOpened.response.ok || !nextOpened.response.body) {
            break;
          }
          activeReader = nextOpened.response.body.getReader();
          remainder = Buffer.alloc(0);
          catchingUp = highestPts !== null;
          catchupStartedAt = Date.now();
          catchupPacketsSeen = 0;
        }
      } finally {
        req.off('close', teardown);
        if (slotKey && activeMacStreamAborts.get(slotKey) === teardown) {
          activeMacStreamAborts.delete(slotKey);
        }
        if (!res.writableEnded) {
          res.end();
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        sendProxyError(res, 502, 'Stream proxy request failed', msg, parsedHost, 502);
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.get('/api/koora/native-players', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, engine: 'web', players: [] });
  });

  // Honest byte-level stream reachability & codec probe (60s TTL cache, SSRF-safe)
  const probeCache = new Map<
    string,
    { ts: number; ok: boolean; busy: boolean; status: number; videoCodec: string; audioCodec: string }
  >();
  app.get('/api/koora/probe', async (req, res) => {
    const rawTarget = String(req.query.url || '').trim();
    const safeReferer = validateSafeReferer(String(req.query.referer || ''));
    const safeUa = sanitizeHeaderValue(String(req.query.ua || ''), 256);

    const cacheKey = `${rawTarget}|${safeReferer?.toString() || ''}|${safeUa || ''}`;
    const now = Date.now();
    const cached = probeCache.get(cacheKey);
    if (cached && !cached.busy && now - cached.ts < 60_000) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: cached.ok,
        busy: false,
        status: cached.status,
        videoCodec: cached.videoCodec,
        audioCodec: cached.audioCodec,
        localTranscoderAvailable: false,
      });
      return;
    }

    let currentUrl = await validatePublicStreamUrl(rawTarget);
    if (!currentUrl) {
      res.status(400).json({ ok: false, busy: false, status: 400 });
      return;
    }

    // CRITICAL: Never probe a single-connection MAC slot while that exact MAC is actively streaming!
    // Opening a parallel probe on the same MAC kicks the active IPTV live stream and causes freezes/replays.
    const probeSlotKey = getMacSlotKey(currentUrl);
    if (probeSlotKey && activeMacStreamAborts.has(probeSlotKey)) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        busy: true,
        skippedActiveMac: true,
        status: 200,
        videoCodec: 'ts',
        audioCodec: 'aac',
        localTranscoderAvailable: false,
      });
      return;
    }

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': safeUa || defaultStreamUaForUrl(currentUrl.toString()),
      Accept: '*/*',
      'Cache-Control': 'no-cache, no-store',
      Pragma: 'no-cache',
    };
    if (safeReferer) {
      upstreamHeaders.Referer = safeReferer.toString();
      upstreamHeaders.Origin = safeReferer.origin;
    }

    let ok = false;
    let busy = false;
    let status = 0;
    let videoCodec = 'unknown';
    let audioCodec = 'unknown';
    try {
      let upstream: globalThis.Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          upstream = await fetch(currentUrl.toString(), {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: upstreamHeaders,
          });
        } finally {
          clearTimeout(timer);
        }

        if (upstream.status >= 300 && upstream.status < 400) {
          void upstream.body?.cancel().catch(() => {});
          const loc = upstream.headers.get('location');
          if (!loc) break;
          const nextCandidate = new URL(loc, currentUrl.toString()).toString();
          const validated = await validatePublicStreamUrl(nextCandidate);
          if (!validated) break;
          currentUrl = validated;
          continue;
        }
        break;
      }

      if (upstream) {
        status = upstream.status;
        if (status === 461 || status === 429) {
          busy = true;
          void upstream.body?.cancel().catch(() => {});
        } else {
          const ct = (upstream.headers.get('content-type') || '').toLowerCase();
          const isHtmlError = ct.includes('text/html') && !currentUrl.pathname.toLowerCase().endsWith('.html');
          if (upstream.ok && !isHtmlError && upstream.body) {
            const reader = upstream.body.getReader();
            const chunks: Buffer[] = [];
            let total = 0;
            const deadline = Date.now() + 3200;
            try {
              while (total < 32_768 && Date.now() < deadline) {
                const remaining = Math.max(50, deadline - Date.now());
                const readResult = await Promise.race([
                  reader.read(),
                  new Promise<{ done: true; value: undefined }>((resolve) =>
                    setTimeout(() => resolve({ done: true, value: undefined }), remaining)
                  ),
                ]);
                if (readResult.done || !readResult.value) break;
                const chunk = Buffer.from(readResult.value);
                chunks.push(chunk);
                total += chunk.length;
                if (total >= 16_384) break;
              }
            } finally {
              void reader.cancel().catch(() => {});
            }
            const sample = Buffer.concat(chunks);
            if (sample.length > 0) {
              const asText = sample.toString('utf8').trimStart();
              if (asText.startsWith('#EXTM3U')) {
                ok = asText
                  .split(/\r?\n/)
                  .some((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
                videoCodec = 'hls';
              } else {
                const inspected = inspectMpegTsCodecs(sample);
                if (inspected.validTs) {
                  ok = true;
                  videoCodec = inspected.videoCodec;
                  audioCodec = inspected.audioCodec;
                } else if (ct.includes('video/') || ct.includes('audio/')) {
                  ok = sample.length >= 512;
                }
              }
            }
          } else {
            void upstream.body?.cancel().catch(() => {});
          }
        }
      }
    } catch {
      ok = false;
      status = 0;
    }

    if (!busy) {
      if (probeCache.size > 400) {
        const oldestKey = probeCache.keys().next().value;
        if (oldestKey) probeCache.delete(oldestKey);
      }
      probeCache.set(cacheKey, { ts: now, ok, busy, status, videoCodec, audioCodec });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok,
      busy,
      status,
      videoCodec,
      audioCodec,
      localTranscoderAvailable: false,
    });
  });

  // Discover ALL simultaneous active YouTube live streams on an official broadcaster channel
  // Returns direct embed URLs so multi-stream channels show YouTube Live 1, YouTube Live 2, YouTube Live 3...
  interface DiscoveredYoutubeLive {
    id: string;
    title: string;
    embedUrl: string;
  }
  const youtubeLivesCache = new Map<string, { ts: number; lives: DiscoveredYoutubeLive[] }>();
  const discoverYoutubeChannelLives = async (target: string): Promise<DiscoveredYoutubeLive[]> => {
    const clean = target.trim();
    if (!/^(@[A-Za-z0-9._-]{2,64}|UC[A-Za-z0-9_-]{22})$/.test(clean)) return [];
    const now = Date.now();
    const cached = youtubeLivesCache.get(clean);
    if (cached && now - cached.ts < 180_000) return cached.lives;

    const pageUrl = clean.startsWith('@')
      ? `https://www.youtube.com/${clean}/streams`
      : `https://www.youtube.com/channel/${clean}/streams`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const lives: DiscoveredYoutubeLive[] = [];
    try {
      const resp = await fetch(pageUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'SOCS=CAESHAgBEhJnd3NfMjAyNDA4MDEtMF9SQzIaAmVuIAEaBgiA5rS1Bg',
        },
      });
      if (resp.ok) {
        const html = await resp.text();
        const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
        if (match) {
          const data = JSON.parse(match[1]) as Record<string, unknown>;
          const seen = new Set<string>();
          const walk = (node: unknown) => {
            if (!node || typeof node !== 'object' || lives.length >= 6) return;
            const obj = node as Record<string, unknown>;
            if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
              const lv = obj.lockupViewModel as Record<string, unknown>;
              const contentId = typeof lv.contentId === 'string' ? lv.contentId : '';
              if (/^[A-Za-z0-9_-]{11}$/.test(contentId) && !seen.has(contentId)) {
                const rawStr = JSON.stringify(lv);
                if (/"LIVE"|LIVE_NOW|watching|البث الحي|مباشر/i.test(rawStr) && !/"UPCOMING"/i.test(rawStr)) {
                  seen.add(contentId);
                  const meta = lv.metadata as { lockupMetadataViewModel?: { title?: { content?: string } } } | undefined;
                  const title = (meta?.lockupMetadataViewModel?.title?.content || 'Live Stream').trim();
                  lives.push({
                    id: contentId,
                    title: title.slice(0, 96),
                    embedUrl: `https://www.youtube.com/embed/${contentId}?autoplay=1`,
                  });
                }
              }
            }
            if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
              const vr = obj.videoRenderer as Record<string, unknown>;
              const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
              if (/^[A-Za-z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
                const rawStr = JSON.stringify(vr);
                if (/"style":"LIVE"|BADGE_STYLE_TYPE_LIVE_NOW|watching|"iconType":"LIVE"/i.test(rawStr) && !/"UPCOMING"/i.test(rawStr)) {
                  seen.add(videoId);
                  const titleObj = vr.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
                  const title = (titleObj?.runs?.[0]?.text || titleObj?.simpleText || 'Live Stream').trim();
                  lives.push({
                    id: videoId,
                    title: title.slice(0, 96),
                    embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1`,
                  });
                }
              }
            }
            for (const key of Object.keys(obj)) {
              walk(obj[key]);
            }
          };
          walk(data);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      clearTimeout(timer);
    }

    if (youtubeLivesCache.size > 80) {
      const oldest = youtubeLivesCache.keys().next().value;
      if (oldest) youtubeLivesCache.delete(oldest);
    }
    youtubeLivesCache.set(clean, { ts: now, lives });
    return lives;
  };

  app.get('/api/koora/youtube-lives', async (req, res) => {
    const rawTarget = String(req.query.target || '').trim();
    if (!/^(@[A-Za-z0-9._-]{2,64}|UC[A-Za-z0-9_-]{22})$/.test(rawTarget)) {
      res.status(400).json({ ok: false, lives: [], error: 'Invalid YouTube channel handle or ID' });
      return;
    }
    const lives = await discoverYoutubeChannelLives(rawTarget);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, target: rawTarget, lives });
  });

  // Truthful on-air Replay detector: inspects live official sports channel streams & program titles
  // ONLY returns verified replays genuinely airing right now (never fakes replays from random finished scores!)
  interface VerifiedReplayProgram {
    id: string;
    title: string;
    channelId: string;
    channelName: string;
    embedUrl?: string;
    sourceLabel: string;
  }
  const replayScheduleCache: { ts: number; items: VerifiedReplayProgram[] } = { ts: 0, items: [] };
  const REPLAY_TITLE_RE =
    /\b(replay|re-run|rerun|encore|rediffusion|full match|match complet|highlights|classic match|rebroadcast)\b|إعادة|ملخص المباراة|مباراة كاملة/i;

  app.get('/api/koora/replays', async (_req, res) => {
    const now = Date.now();
    if (now - replayScheduleCache.ts < 180_000) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, replays: replayScheduleCache.items, checkedAt: replayScheduleCache.ts });
      return;
    }

    const officialFeeds: Array<{ target: string; channelId: string; channelName: string }> = [
      { target: 'UCRN5ho3UGhUi7ZCBe2G2f2w', channelId: 'arryadia', channelName: 'Arryadia HD' },
      { target: '@adsportstv', channelId: 'ad-sports-1', channelName: 'AD Sports 1 HD' },
      { target: '@AlkassTVSports', channelId: 'alkass-1', channelName: 'Al Kass 1 HD' },
    ];

    const verified: VerifiedReplayProgram[] = [];
    const results = await Promise.allSettled(
      officialFeeds.map(async (feed) => {
        const lives = await discoverYoutubeChannelLives(feed.target);
        return lives
          .filter((lv) => REPLAY_TITLE_RE.test(lv.title))
          .map((lv) => ({
            id: `yt-replay-${lv.id}`,
            title: lv.title,
            channelId: feed.channelId,
            channelName: feed.channelName,
            embedUrl: lv.embedUrl,
            sourceLabel: 'YouTube Live Schedule',
          }));
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled') {
        verified.push(...r.value);
      }
    }

    replayScheduleCache.ts = now;
    replayScheduleCache.items = verified;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, replays: verified, checkedAt: now });
  });


  const LEAGUE_NAME_BY_CODE: Record<string, string> = {
    'eng.1': 'Premier League',
    'eng.fa': 'FA Cup',
    'eng.league_cup': 'Carabao Cup',
    'eng.charity': 'Community Shield',
    'esp.1': 'La Liga',
    'esp.copa_del_rey': 'Copa del Rey',
    'esp.super_cup': 'Supercopa de España',
    'ger.1': 'Bundesliga',
    'ger.dfb_pokal': 'DFB-Pokal',
    'ger.super_cup': 'DFL-Supercup',
    'ita.1': 'Serie A',
    'ita.coppa_italia': 'Coppa Italia',
    'ita.super_cup': 'Supercoppa Italiana',
    'fra.1': 'Ligue 1',
    'fra.coupe_de_france': 'Coupe de France',
    'fra.super_cup': 'Trophée des Champions',
    'uefa.champions': 'UEFA Champions League',
    'uefa.europa': 'UEFA Europa League',
    'uefa.europa.conf': 'UEFA Conference League',
    'uefa.super_cup': 'UEFA Super Cup',
    'uefa.euro': 'UEFA Euro',
    'uefa.nations': 'UEFA Nations League',
    'caf.champions': 'CAF Champions League',
    'caf.confed': 'CAF Confederation Cup',
    'caf.nations': 'Africa Cup of Nations',
    'caf.super_cup': 'CAF Super Cup',
    'afc.champions': 'AFC Champions League Elite',
    'afc.cup': 'AFC Champions League Two',
    'conmebol.libertadores': 'Copa Libertadores',
    'conmebol.sudamericana': 'Copa Sudamericana',
    'conmebol.america': 'Copa América',
    'concacaf.champions': 'CONCACAF Champions Cup',
    'concacaf.gold': 'CONCACAF Gold Cup',
    'fifa.world': 'FIFA World Cup',
    'fifa.cwc': 'FIFA Club World Cup',
    'fifa.friendly': 'International Friendly',
    'fifa.worldq.caf': 'World Cup Qualifiers CAF',
    'fifa.worldq.uefa': 'World Cup Qualifiers UEFA',
    'fifa.worldq.conmebol': 'World Cup Qualifiers CONMEBOL',
    'fifa.worldq.afc': 'World Cup Qualifiers AFC',
    'fifa.worldq.concacaf': 'World Cup Qualifiers CONCACAF',
    'mar.1': 'Botola Pro Inwi',
  };

  const ALLOWED_LEAGUE_CODES = new Set<string>([
    'eng.1', 'eng.fa', 'eng.league_cup', 'eng.charity',
    'esp.1', 'esp.copa_del_rey', 'esp.super_cup',
    'ger.1', 'ger.dfb_pokal', 'ger.super_cup',
    'ita.1', 'ita.coppa_italia', 'ita.super_cup',
    'fra.1', 'fra.coupe_de_france', 'fra.super_cup',
    'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.super_cup',
    'uefa.euro', 'uefa.nations', 'uefa.worldq',
    'caf.champions', 'caf.confed', 'caf.nations', 'caf.super_cup',
    'afc.champions', 'afc.cup', 'afc.asian',
    'conmebol.libertadores', 'conmebol.sudamericana', 'conmebol.recopa', 'conmebol.america',
    'concacaf.champions', 'concacaf.gold', 'concacaf.nations',
    'fifa.world', 'fifa.cwc', 'fifa.intercontinental', 'fifa.olympics',
    'fifa.worldq.caf', 'fifa.worldq.uefa', 'fifa.worldq.conmebol', 'fifa.worldq.afc', 'fifa.worldq.concacaf',
    'mar.1',
  ]);

  const MOROCCO_TOKENS = [
    'morocco', 'maroc', 'botola', 'wydad', 'raja', 'far rabat', 'as far',
    'berkane', 'rsb', 'fus rabat', 'hassania', 'agadir', 'maghreb fez',
    'ittihad tanger', 'olympique safi', 'moghreb tetouan', 'difaa',
    'touarga', 'kacm', 'chabab mohammedia', 'coupe du trone', 'throne cup',
  ];

  const FIFA_TOP50_TEAMS = [
    'argentina', 'france', 'spain', 'england', 'brazil', 'portugal', 'netherlands',
    'belgium', 'italy', 'germany', 'uruguay', 'colombia', 'croatia', 'morocco',
    'japan', 'united states', 'usa', 'mexico', 'switzerland', 'senegal', 'iran',
    'denmark', 'south korea', 'korea republic', 'australia', 'austria', 'ukraine',
    'turkey', 'turkiye', 'ecuador', 'sweden', 'wales', 'poland', 'egypt', 'serbia',
    'hungary', 'canada', 'nigeria', 'algeria', 'ivory coast', "cote d'ivoire",
    'tunisia', 'cameroon', 'mali', 'south africa', 'peru', 'chile', 'venezuela',
    'paraguay', 'scotland', 'czech', 'norway', 'greece', 'romania', 'slovakia',
    'saudi arabia', 'qatar', 'iraq', 'uzbekistan', 'russia', 'panama', 'costa rica',
  ];

  const AMERICAS_GIANTS = [
    'boca juniors', 'river plate', 'flamengo', 'palmeiras', 'sao paulo', 'são paulo',
    'corinthians', 'santos', 'botafogo', 'fluminense', 'atletico mineiro',
    'gremio', 'internacional', 'penarol', 'peñarol', 'nacional', 'inter miami',
    'club america', 'club américa',
  ];

  const extractEspnLeagueCode = (ev: Record<string, unknown>): string => {
    const links = Array.isArray(ev.links) ? (ev.links as Array<{ href?: string }>) : [];
    for (const l of links) {
      const href = String(l?.href || '');
      const m = href.match(/\/soccer\/([^/]+)\//i);
      if (m && m[1]) {
        const code = m[1].toLowerCase();
        if (code && code !== 'match' && code !== 'scoreboard' && code !== 'all') {
          return code;
        }
      }
    }
    return '';
  };

  const isCuratedImportantMatch = (
    code: string,
    league: string,
    home: string,
    away: string
  ): boolean => {
    const codeLow = code.toLowerCase();
    const leagueLow = league.toLowerCase();
    const homeLow = home.toLowerCase();
    const awayLow = away.toLowerCase();

    if (
      MOROCCO_TOKENS.some(
        (t) => leagueLow.includes(t) || homeLow.includes(t) || awayLow.includes(t)
      )
    ) {
      return true;
    }

    if (ALLOWED_LEAGUE_CODES.has(codeLow)) return true;

    const isFifaTop50 = (n: string) =>
      FIFA_TOP50_TEAMS.some((t) => n === t || n.startsWith(`${t} `));

    if (codeLow.includes('friendly') || leagueLow.includes('international friendly')) {
      if (leagueLow.includes('club friendly')) return false;
      return isFifaTop50(homeLow) || isFifaTop50(awayLow);
    }

    if (leagueLow.includes('club friendly')) return false;

    const isLowerDiv =
      leagueLow.includes('2. bundesliga') ||
      leagueLow.includes('serie b') ||
      leagueLow.includes('ligue 2') ||
      leagueLow.includes('segunda') ||
      leagueLow.includes('national league') ||
      leagueLow.includes('league one') ||
      leagueLow.includes('league two') ||
      leagueLow.includes('championship');

    const allowedSubstrs = [
      'premier league', 'la liga', 'laliga', 'bundesliga', 'serie a', 'ligue 1',
      'fa cup', 'carabao cup', 'efl cup', 'community shield',
      'copa del rey', 'supercopa', 'dfb-pokal', 'dfb pokal', 'coppa italia', 'coupe de france',
      'champions league', 'europa league', 'conference league', 'uefa super cup',
      'caf ', 'africa cup', 'afcon', 'afc champions', 'afc cup', 'asian cup',
      'libertadores', 'sudamericana', 'concacaf champions', 'copa america', 'copa américa',
      'world cup', 'nations league', 'uefa euro', 'olympic', 'arab cup', 'arab club',
    ];
    if (!isLowerDiv && allowedSubstrs.some((s) => leagueLow.includes(s))) {
      return true;
    }

    if (
      (leagueLow.includes('final') || leagueLow.includes('copa') || leagueLow.includes('cup')) &&
      AMERICAS_GIANTS.some((g) => homeLow.includes(g) || awayLow.includes(g))
    ) {
      return true;
    }

    return false;
  };

  // Multi-source broadcast resolver (ESPN + TheSportsDB + LiveSoccerTV HTML metadata) with 15-min TTL cache
  const broadcastLookupCache = new Map<string, { fetchedAt: number; channels: string[] }>();
  const BROADCAST_TTL_MS = 15 * 60_000;
  const BROADCAST_PATTERN =
    /\b(beIN\s+SPORTS(?:\s+MAX|\s+XTRA|\s+ENGLISH|\s+FRENCH)?\s*\d{0,2}|AD\s+Sports\s*\d{0,2}|Abu\s+Dhabi\s+Sports\s*\d{0,2}|Alkass\s*\d{0,2}|Al\s+Kass\s*\d{0,2}|SSC\s*\d{0,2}|Arryadia|Al\s+Aoula|2M\s+Maroc|TNT\s+Sports\s*\d{0,2}|Sky\s+Sports\s+[A-Za-z0-9 ]{1,16}|Canal\+\s*[A-Za-z0-9 ]{0,12}|DAZN\s*\d{0,2}|Movistar(?:\+|\s+LaLiga|\s+Liga\s+de\s+Campeones)?\s*\d{0,2}|CBS\s+Sports|Paramount\+|USA\s+Network|NBC\s+Sports|Peacock|ESPN\s*\d{0,2}|SuperSport\s*[A-Za-z0-9 ]{0,12})\b/gi;

  const resolveExtraBroadcasters = async (homeName: string, awayName: string): Promise<string[]> => {
    const key = `${homeName.toLowerCase()}__${awayName.toLowerCase()}`;
    const cached = broadcastLookupCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < BROADCAST_TTL_MS) {
      return cached.channels;
    }
    const found: string[] = [];
    const seen = new Set<string>();
    const pushChannel = (raw: string) => {
      const cleaned = raw.replace(/\s+/g, ' ').trim();
      if (!cleaned || cleaned.length > 40) return;
      const k = cleaned.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      found.push(cleaned);
    };

    // Source 1: TheSportsDB free event lookup (strTVStation)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3200);
      const q = encodeURIComponent(`${homeName} vs ${awayName}`);
      const r = await fetch(`https://www.thesportsdb.com/api/v1/json/3/searchevents.php?e=${q}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'AD-Rusty/1.2' },
      });
      clearTimeout(timer);
      if (r.ok) {
        const data = (await r.json()) as {
          event?: Array<{ strTVStation?: string | null; strEvent?: string | null }>;
        };
        const list = Array.isArray(data.event) ? data.event : [];
        for (const item of list.slice(0, 3)) {
          if (item.strTVStation) {
            for (const part of String(item.strTVStation).split(/[,;|/]+/)) {
              pushChannel(part);
            }
          }
        }
      }
    } catch {
      // Soft fallback to next source
    }

    // Source 2: Defensive LiveSoccerTV search metadata fetch (only when still empty)
    if (found.length === 0) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3200);
        const q = encodeURIComponent(`${homeName} ${awayName}`);
        const r = await fetch(`https://www.livesoccertv.com/search/?q=${q}`, {
          signal: controller.signal,
          headers: {
            Accept: 'text/html',
            'User-Agent': 'Mozilla/5.0 (compatible; AD-Rusty/1.2)',
          },
        });
        clearTimeout(timer);
        if (r.ok) {
          const html = (await r.text()).slice(0, 120_000);
          const matches = html.match(BROADCAST_PATTERN) || [];
          for (const m of matches.slice(0, 8)) {
            pushChannel(m);
          }
        }
      } catch {
        // Ignore network/bot-block failures gracefully
      }
    }

    if (broadcastLookupCache.size > 200) broadcastLookupCache.clear();
    broadcastLookupCache.set(key, { fetchedAt: Date.now(), channels: found });
    return found;
  };

  // Live & today's curated important football matches from ESPN public soccer scoreboards (60s per-date server cache)
  const matchesCacheByDate = new Map<string, { fetchedAt: number; payload: unknown }>();
  app.get('/api/koora/matches', async (req, res) => {
    const now = Date.now();
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateKey = /^\d{8}$/.test(rawDate) ? rawDate : 'default';
    const cached = matchesCacheByDate.get(dateKey);
    if (cached && now - cached.fetchedAt < 60_000) {
      res.json(cached.payload);
      return;
    }
    try {
      const slugs = [
        'all',
        'caf.champions',
        'caf.confed',
        'afc.champions',
        'conmebol.libertadores',
        'conmebol.sudamericana',
        'concacaf.champions',
        'fifa.friendly',
      ];
      const results = await Promise.all(
        slugs.map(async (epSlug) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7500);
          const espnUrl =
            dateKey === 'default'
              ? `https://site.api.espn.com/apis/site/v2/sports/soccer/${epSlug}/scoreboard`
              : `https://site.api.espn.com/apis/site/v2/sports/soccer/${epSlug}/scoreboard?dates=${dateKey}`;
          try {
            const upstream = await fetch(espnUrl, {
              signal: controller.signal,
              headers: {
                Accept: 'application/json',
                'User-Agent': 'AD-Rusty/1.2',
              },
            });
            if (!upstream.ok) return { epSlug, leagueLabel: '', events: [] as Array<Record<string, unknown>> };
            const json = (await upstream.json()) as {
              leagues?: Array<{ name?: string }>;
              events?: Array<Record<string, unknown>>;
            };
            return {
              epSlug,
              leagueLabel: String(json?.leagues?.[0]?.name || ''),
              events: Array.isArray(json?.events) ? json.events : [],
            };
          } catch {
            return { epSlug, leagueLabel: '', events: [] as Array<Record<string, unknown>> };
          } finally {
            clearTimeout(timer);
          }
        })
      );

      const seenIds = new Set<string>();
      const matches: Array<{
        id: string;
        date: string;
        league: string;
        state: 'in' | 'pre' | 'post';
        statusDetail: string;
        clock: string;
        broadcast: string;
        broadcasts?: string[];
        home: { name: string; logo: string; score: string };
        away: { name: string; logo: string; score: string };
      }> = [];

      for (const batch of results) {
        for (const ev of batch.events) {
          const id = String(ev.id || '');
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);

          const competitions = Array.isArray(ev.competitions)
            ? (ev.competitions as Array<Record<string, unknown>>)
            : [];
          const comp = competitions[0];
          const competitors = Array.isArray(comp?.competitors)
            ? (comp.competitors as Array<Record<string, unknown>>)
            : [];
          const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
          const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
          const homeTeam = (home?.team || {}) as Record<string, unknown>;
          const awayTeam = (away?.team || {}) as Record<string, unknown>;
          const homeName = String(homeTeam.shortDisplayName || homeTeam.displayName || 'Home');
          const awayName = String(awayTeam.shortDisplayName || awayTeam.displayName || 'Away');
          if (!homeName || !awayName) continue;

          const extractedCode = extractEspnLeagueCode(ev);
          const effectiveCode = extractedCode || (batch.epSlug !== 'all' ? batch.epSlug : '');

          const seasonObj = (ev.season || {}) as Record<string, unknown>;
          const rawSlug = String(seasonObj.slug || '');
          const formattedSlug =
            rawSlug && rawSlug.toLowerCase() !== 'regular-season'
              ? rawSlug
                  .replace(/^\d{4}-\d{2}-/, '')
                  .split('-')
                  .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
                  .join(' ')
              : '';
          const leagueName =
            LEAGUE_NAME_BY_CODE[effectiveCode] ||
            (batch.epSlug !== 'all' && batch.leagueLabel ? batch.leagueLabel : '') ||
            formattedSlug ||
            'Football';

          if (!isCuratedImportantMatch(effectiveCode, leagueName, homeName, awayName)) {
            continue;
          }

          const statusObj = (ev.status || {}) as Record<string, unknown>;
          const statusType = (statusObj.type || {}) as Record<string, unknown>;
          const broadcastsArr = Array.isArray(comp?.broadcasts)
            ? (comp.broadcasts as Array<{ names?: string[] }>)
            : [];
          const geoBroadcastsArr = Array.isArray(comp?.geoBroadcasts)
            ? (comp.geoBroadcasts as Array<{ media?: { shortName?: string; name?: string } }>)
            : [];
          const rawBroadcastNames = [
            ...broadcastsArr.flatMap((b) => (Array.isArray(b.names) ? b.names : [])),
            ...geoBroadcastsArr.flatMap((g) => {
              const list: string[] = [];
              if (typeof g?.media?.shortName === 'string') list.push(g.media.shortName);
              if (typeof g?.media?.name === 'string') list.push(g.media.name);
              return list;
            }),
          ]
            .map((n) => String(n || '').trim())
            .filter(Boolean);
          const broadcastNames = Array.from(new Set(rawBroadcastNames));
          const stateRaw = String(statusType.state || 'pre');
          const state: 'in' | 'pre' | 'post' =
            stateRaw === 'in' || stateRaw === 'post' ? stateRaw : 'pre';

          matches.push({
            id,
            date: String(ev.date || ''),
            league: leagueName,
            state,
            statusDetail: String(statusType.shortDetail || ''),
            clock: String(statusObj.displayClock || ''),
            broadcast: broadcastNames[0] || '',
            broadcasts: broadcastNames,
            home: {
              name: homeName,
              logo: String(homeTeam.logo || ''),
              score: String(home?.score ?? ''),
            },
            away: {
              name: awayName,
              logo: String(awayTeam.logo || ''),
              score: String(away?.score ?? ''),
            },
          });
        }
      }

      const rank = { in: 0, pre: 1, post: 2 } as const;
      matches.sort((a, b) => {
        if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      // Enrich top live/upcoming matches missing ESPN broadcasts via cached free sources (capped at 6 parallel)
      const needsEnrich = matches
        .filter((m) => (m.state === 'in' || m.state === 'pre') && (!m.broadcasts || m.broadcasts.length === 0))
        .slice(0, 6);
      if (needsEnrich.length > 0) {
        await Promise.all(
          needsEnrich.map(async (m) => {
            const extra = await resolveExtraBroadcasters(m.home.name, m.away.name);
            if (extra.length > 0) {
              m.broadcasts = extra;
              m.broadcast = extra[0];
            }
          })
        );
      }

      const payload = { ok: true, source: 'espn+multi', date: dateKey, updatedAt: now, matches };
      if (matchesCacheByDate.size > 10) matchesCacheByDate.clear();
      matchesCacheByDate.set(dateKey, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.json({ ok: false, source: 'espn', date: dateKey, updatedAt: now, matches: [] });
    }
  });

  // Live match details: stats, scorers, lineups/formations, venue/referee, and live league standings
  const matchDetailCache = new Map<string, { fetchedAt: number; payload: unknown }>();
  const standingsCache = new Map<
    string,
    {
      fetchedAt: number;
      rows: Array<{
        rank: number;
        teamName: string;
        logo: string;
        played: string;
        won: string;
        drawn: string;
        lost: string;
        gd: string;
        points: string;
      }>;
    }
  >();

  app.get('/api/koora/match/:eventId', async (req, res) => {
    const eventId = String(req.params.eventId || '').trim();
    if (!/^\d{4,16}$/.test(eventId)) {
      res.status(400).json({ ok: false, error: 'Invalid match ID' });
      return;
    }

    const now = Date.now();
    const cached = matchDetailCache.get(eventId);
    if (cached && now - cached.fetchedAt < 30_000) {
      res.json(cached.payload);
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      let sd: Record<string, unknown> = {};
      try {
        const upstream = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`,
          {
            signal: controller.signal,
            headers: {
              Accept: 'application/json',
              'User-Agent': 'AD-Rusty/1.2',
            },
          }
        );
        if (!upstream.ok) {
          res.status(upstream.status).json({ ok: false, error: 'Match details unavailable' });
          return;
        }
        sd = (await upstream.json()) as Record<string, unknown>;
      } finally {
        clearTimeout(timer);
      }

      const header = (sd.header || {}) as Record<string, unknown>;
      const leagueObj = (header.league || {}) as Record<string, unknown>;
      const leagueName = String(leagueObj.name || '');
      const leagueSlug = String(leagueObj.slug || '').replace(/[^a-zA-Z0-9._-]/g, '');

      const comps = Array.isArray(header.competitions)
        ? (header.competitions as Array<Record<string, unknown>>)
        : [];
      const headerComp = comps[0] || {};
      const headerCompetitors = Array.isArray(headerComp.competitors)
        ? (headerComp.competitors as Array<Record<string, unknown>>)
        : [];
      const homeComp = headerCompetitors.find((c) => c.homeAway === 'home') || headerCompetitors[0];
      const awayComp = headerCompetitors.find((c) => c.homeAway === 'away') || headerCompetitors[1];
      const homeTeamObj = (homeComp?.team || {}) as Record<string, unknown>;
      const awayTeamObj = (awayComp?.team || {}) as Record<string, unknown>;
      const homeTeamId = String(homeTeamObj.id || '');
      const awayTeamId = String(awayTeamObj.id || '');

      // Venue & officials
      const gameInfo = (sd.gameInfo || {}) as Record<string, unknown>;
      const venueObj = (gameInfo.venue || {}) as Record<string, unknown>;
      const venueAddr = (venueObj.address || {}) as Record<string, unknown>;
      const officials = Array.isArray(gameInfo.officials)
        ? (gameInfo.officials as Array<Record<string, unknown>>)
        : [];
      const referee = String(officials[0]?.displayName || officials[0]?.fullName || '').trim();
      const venue = {
        name: String(venueObj.fullName || venueObj.shortName || '').trim(),
        city: String(venueAddr.city || '').trim(),
        country: String(venueAddr.country || '').trim(),
        attendance: typeof gameInfo.attendance === 'number' ? gameInfo.attendance : null,
      };

      // Key goal events
      const rawKeyEvents = Array.isArray(sd.keyEvents)
        ? (sd.keyEvents as Array<Record<string, unknown>>)
        : [];
      const goals = rawKeyEvents
        .filter((ev) => Boolean(ev.scoringPlay))
        .map((ev) => {
          const team = (ev.team || {}) as Record<string, unknown>;
          const teamId = String(team.id || '');
          const clockObj = (ev.clock || {}) as Record<string, unknown>;
          const typeObj = (ev.type || {}) as Record<string, unknown>;
          const participants = Array.isArray(ev.participants)
            ? (ev.participants as Array<Record<string, unknown>>)
            : [];
          const p0 = (participants[0]?.athlete || {}) as Record<string, unknown>;
          const rawText = String(ev.shortText || ev.text || '');
          const cleanedText = rawText
            .replace(/\s+(Goal|Penalty\s*-\s*Scored|Own\s*Goal).*$/i, '')
            .trim();
          const scorer = String(p0.shortName || p0.displayName || cleanedText || 'Goal').trim();
          const typeText = String(typeObj.text || '').toLowerCase();
          return {
            clock: String(clockObj.displayValue || ''),
            teamName: String(team.displayName || ''),
            homeAway:
              teamId && teamId === homeTeamId
                ? ('home' as const)
                : teamId && teamId === awayTeamId
                  ? ('away' as const)
                  : ('home' as const),
            scorer,
            isPenalty: typeText.includes('penalty'),
            isOwnGoal: typeText.includes('own goal'),
          };
        });

      // Boxscore stats comparison
      const boxscore = (sd.boxscore || {}) as Record<string, unknown>;
      const boxTeams = Array.isArray(boxscore.teams)
        ? (boxscore.teams as Array<Record<string, unknown>>)
        : [];
      const homeBox = boxTeams.find((t) => t.homeAway === 'home') || boxTeams[0];
      const awayBox = boxTeams.find((t) => t.homeAway === 'away') || boxTeams[1];
      const toStatMap = (teamObj: Record<string, unknown> | undefined) => {
        const m = new Map<string, string>();
        const arr = Array.isArray(teamObj?.statistics)
          ? (teamObj.statistics as Array<Record<string, unknown>>)
          : [];
        for (const s of arr) {
          const n = String(s.name || '');
          if (n) m.set(n, String(s.displayValue ?? '0'));
        }
        return m;
      };
      const hMap = toStatMap(homeBox);
      const aMap = toStatMap(awayBox);

      const statDefs: Array<{ key: string; label: string; isPercent?: boolean; fmt?: 'pct01' }> = [
        { key: 'possessionPct', label: 'Possession', isPercent: true },
        { key: 'totalShots', label: 'Total Shots' },
        { key: 'shotsOnTarget', label: 'Shots on Target' },
        { key: 'wonCorners', label: 'Corners' },
        { key: 'accuratePasses', label: 'Accurate Passes' },
        { key: 'passPct', label: 'Pass Accuracy', isPercent: true, fmt: 'pct01' },
        { key: 'saves', label: 'Saves' },
        { key: 'foulsCommitted', label: 'Fouls' },
        { key: 'offsides', label: 'Offsides' },
        { key: 'yellowCards', label: 'Yellow Cards' },
        { key: 'redCards', label: 'Red Cards' },
      ];

      const stats = statDefs
        .filter((d) => hMap.has(d.key) || aMap.has(d.key))
        .map((d) => {
          let hRaw = hMap.get(d.key) ?? '0';
          let aRaw = aMap.get(d.key) ?? '0';
          let hNum = Number.parseFloat(hRaw) || 0;
          let aNum = Number.parseFloat(aRaw) || 0;
          if (d.fmt === 'pct01') {
            if (hNum <= 1 && hNum > 0) hNum = Math.round(hNum * 100);
            if (aNum <= 1 && aNum > 0) aNum = Math.round(aNum * 100);
            hRaw = `${Math.round(hNum)}%`;
            aRaw = `${Math.round(aNum)}%`;
          } else if (d.isPercent) {
            hRaw = `${Math.round(hNum)}%`;
            aRaw = `${Math.round(aNum)}%`;
          }
          return {
            key: d.key,
            label: d.label,
            home: hRaw,
            away: aRaw,
            homeNum: hNum,
            awayNum: aNum,
            isPercent: Boolean(d.isPercent),
          };
        });

      // Rosters & Formations
      const rawRosters = Array.isArray(sd.rosters)
        ? (sd.rosters as Array<Record<string, unknown>>)
        : [];
      const parseSideRoster = (side: 'home' | 'away') => {
        const r =
          rawRosters.find((item) => item.homeAway === side) ||
          rawRosters[side === 'home' ? 0 : 1];
        if (!r) return null;
        const team = (r.team || {}) as Record<string, unknown>;
        const playersRaw = Array.isArray(r.roster)
          ? (r.roster as Array<Record<string, unknown>>)
          : [];
        const mapPlayer = (p: Record<string, unknown>) => {
          const ath = (p.athlete || {}) as Record<string, unknown>;
          const pos = (p.position || {}) as Record<string, unknown>;
          return {
            jersey: String(p.jersey || ''),
            name: String(ath.shortName || ath.displayName || ''),
            pos: String(pos.abbreviation || ''),
            place: Number.parseInt(String(p.formationPlace || '0'), 10) || 0,
            subbedIn: Boolean(p.subbedIn),
            subbedOut: Boolean(p.subbedOut),
          };
        };
        const starters = playersRaw
          .filter((p) => Boolean(p.starter))
          .map(mapPlayer)
          .sort((a, b) => (a.place || 99) - (b.place || 99));
        const subs = playersRaw.filter((p) => !p.starter).map(mapPlayer);
        return {
          teamName: String(team.shortDisplayName || team.displayName || ''),
          logo: String(team.logo || ''),
          formation: String(r.formation || ''),
          starters,
          subs,
        };
      };

      const rosters = {
        home: parseSideRoster('home'),
        away: parseSideRoster('away'),
      };

      // Standings (prefer v2 endpoint for team crests; fall back to summary.standings)
      let standingsRows: Array<{
        rank: number;
        teamName: string;
        logo: string;
        played: string;
        won: string;
        drawn: string;
        lost: string;
        gd: string;
        points: string;
      }> = [];

      if (leagueSlug) {
        const stCached = standingsCache.get(leagueSlug);
        if (stCached && now - stCached.fetchedAt < 180_000) {
          standingsRows = stCached.rows;
        } else {
          try {
            const stCtrl = new AbortController();
            const stTimer = setTimeout(() => stCtrl.abort(), 5000);
            try {
              const stRes = await fetch(
                `https://site.api.espn.com/apis/v2/sports/soccer/${encodeURIComponent(leagueSlug)}/standings`,
                {
                  signal: stCtrl.signal,
                  headers: { Accept: 'application/json', 'User-Agent': 'AD-Rusty/1.2' },
                }
              );
              if (stRes.ok) {
                const stJson = (await stRes.json()) as Record<string, unknown>;
                const children = Array.isArray(stJson.children)
                  ? (stJson.children as Array<Record<string, unknown>>)
                  : [];
                const stObj = (children[0]?.standings || stJson.standings || {}) as Record<
                  string,
                  unknown
                >;
                const entries = Array.isArray(stObj.entries)
                  ? (stObj.entries as Array<Record<string, unknown>>)
                  : [];
                standingsRows = entries.map((ent, idx) => {
                  const tm = (ent.team || {}) as Record<string, unknown>;
                  const logos = Array.isArray(tm.logos)
                    ? (tm.logos as Array<Record<string, unknown>>)
                    : [];
                  const statsArr = Array.isArray(ent.stats)
                    ? (ent.stats as Array<Record<string, unknown>>)
                    : [];
                  const getS = (keys: string[]) => {
                    const found = statsArr.find(
                      (x) =>
                        keys.includes(String(x.name || '')) ||
                        keys.includes(String(x.abbreviation || ''))
                    );
                    return String(found?.displayValue ?? '0');
                  };
                  const rankNum = Number.parseInt(getS(['rank', 'R']), 10) || idx + 1;
                  return {
                    rank: rankNum,
                    teamName: String(tm.shortDisplayName || tm.displayName || tm.name || ''),
                    logo: String(logos[0]?.href || ''),
                    played: getS(['gamesPlayed', 'GP']),
                    won: getS(['wins', 'W']),
                    drawn: getS(['ties', 'D']),
                    lost: getS(['losses', 'L']),
                    gd: getS(['pointDifferential', 'GD']),
                    points: getS(['points', 'P', 'PTS']),
                  };
                });
                standingsRows.sort((a, b) => a.rank - b.rank);
                if (standingsRows.length > 0) {
                  standingsCache.set(leagueSlug, { fetchedAt: now, rows: standingsRows });
                }
              }
            } finally {
              clearTimeout(stTimer);
            }
          } catch {
            // Fall through to summary standings
          }
        }
      }

      if (standingsRows.length === 0) {
        const sumStandings = (sd.standings || {}) as Record<string, unknown>;
        const groups = Array.isArray(sumStandings.groups)
          ? (sumStandings.groups as Array<Record<string, unknown>>)
          : [];
        const g0 = (groups[0]?.standings || {}) as Record<string, unknown>;
        const entries = Array.isArray(g0.entries)
          ? (g0.entries as Array<Record<string, unknown>>)
          : [];
        standingsRows = entries.map((ent, idx) => {
          const statsArr = Array.isArray(ent.stats)
            ? (ent.stats as Array<Record<string, unknown>>)
            : [];
          const getS = (keys: string[]) => {
            const found = statsArr.find(
              (x) =>
                keys.includes(String(x.name || '')) || keys.includes(String(x.abbreviation || ''))
            );
            return String(found?.displayValue ?? '0');
          };
          const rankNum = Number.parseInt(getS(['rank', 'R']), 10) || idx + 1;
          return {
            rank: rankNum,
            teamName: typeof ent.team === 'string' ? ent.team : '',
            logo: '',
            played: getS(['gamesPlayed', 'GP']),
            won: getS(['wins', 'W']),
            drawn: getS(['ties', 'D']),
            lost: getS(['losses', 'L']),
            gd: getS(['pointDifferential', 'GD']),
            points: getS(['points', 'P', 'PTS']),
          };
        });
        standingsRows.sort((a, b) => a.rank - b.rank);
      }

      const payload = {
        ok: true,
        eventId,
        league: leagueName,
        venue,
        referee,
        goals,
        stats,
        rosters,
        standings: standingsRows,
      };
      if (matchDetailCache.size > 50) {
        const firstKey = matchDetailCache.keys().next().value;
        if (firstKey) matchDetailCache.delete(firstKey);
      }
      matchDetailCache.set(eventId, { fetchedAt: now, payload });
      res.json(payload);
    } catch {
      res.status(502).json({ ok: false, error: 'Failed to load match details' });
    }
  });

  // Stream any file type (up to 5 GB) directly to disk without buffering in RAM
  app.post('/api/media/upload', (req, res) => {
    const roomParam = String(req.query.room || req.headers['x-room-id'] || '')
      .trim()
      .toUpperCase();
    const tokenParam = String(req.query.token || req.headers['x-room-token'] || '').trim();
    const room = rooms.get(roomParam);
    if (!room || !tokenParam || !safeTokenCompare(room.token, tokenParam)) {
      res.status(401).json({ ok: false, error: 'Unauthorized room credentials' });
      return;
    }

    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_MEDIA_UPLOAD_BYTES) {
      res.status(413).json({ ok: false, error: 'File exceeds 5 GB limit' });
      return;
    }

    const rawName = String(req.query.name || req.headers['x-file-name'] || 'file');
    const safeName = sanitizeMediaFileName(rawName);
    const mimeType = normalizeServerMime(
      String(req.query.mime || req.headers['x-file-mime'] || 'application/octet-stream')
    );

    const fileId = crypto.randomBytes(12).toString('hex');
    const targetPath = path.resolve(MEDIA_BASE_DIR, `${fileId}.bin`);
    if (!targetPath.startsWith(MEDIA_BASE_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid upload path' });
      return;
    }

    try {
      fs.mkdirSync(MEDIA_BASE_DIR, { recursive: true });
    } catch {
      // Ignore
    }

    const writeStream = fs.createWriteStream(targetPath, { flags: 'wx' });
    let bytesWritten = 0;
    let finished = false;

    const abortUpload = (statusCode: number, message: string) => {
      if (finished) return;
      finished = true;
      req.unpipe(writeStream);
      writeStream.destroy();
      fs.promises.unlink(targetPath).catch(() => {});
      if (!res.headersSent) {
        res.status(statusCode).json({ ok: false, error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      bytesWritten += chunk.length;
      if (bytesWritten > MAX_MEDIA_UPLOAD_BYTES) {
        abortUpload(413, 'File exceeds 5 GB limit');
        req.destroy();
      }
    });

    req.on('aborted', () => {
      abortUpload(499, 'Upload aborted');
    });
    req.on('error', () => {
      abortUpload(400, 'Upload stream error');
    });
    writeStream.on('error', () => {
      abortUpload(500, 'Disk write error');
    });

    writeStream.on('finish', () => {
      if (finished) return;
      finished = true;
      room.lastActivityAt = Date.now();
      const storedEntry: StoredMediaFile = {
        path: targetPath,
        name: safeName,
        mime: mimeType,
        size: bytesWritten,
        roomId: room.roomId,
        createdAt: Date.now(),
      };
      mediaFiles.set(fileId, storedEntry);
      fs.promises
        .writeFile(
          getMediaMetaPath(fileId),
          JSON.stringify({
            name: storedEntry.name,
            mime: storedEntry.mime,
            size: storedEntry.size,
            roomId: storedEntry.roomId,
            createdAt: storedEntry.createdAt,
          }),
          'utf8'
        )
        .catch(() => {});
      res.status(200).json({
        ok: true,
        fileId,
        fileName: safeName,
        mimeType,
        sizeBytes: bytesWritten,
        url: `/api/media/${fileId}?room=${encodeURIComponent(room.roomId)}&token=${encodeURIComponent(tokenParam)}`,
      });
    });

    req.pipe(writeStream);
  });

  // Serve uploaded media with strict room auth, path confinement, safe MIME headers & HTTP Range (206) support
  app.all('/api/media/:fileId', (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
      return;
    }

    const fileId = String(req.params.fileId || '');
    if (!isStrictMediaFileId(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid media ID' });
      return;
    }

    const entry = mediaFiles.get(fileId) || loadMediaMetaFromDisk(fileId);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'Media not found' });
      return;
    }

    const roomParam = String(req.query.room || req.headers['x-room-id'] || '')
      .trim()
      .toUpperCase();
    const tokenParam = String(req.query.token || req.headers['x-room-token'] || '').trim();
    const room = rooms.get(roomParam);
    if (
      !room ||
      room.roomId !== entry.roomId ||
      !tokenParam ||
      !safeTokenCompare(room.token, tokenParam)
    ) {
      res.status(401).json({ ok: false, error: 'Unauthorized' });
      return;
    }

    const resolvedPath = path.resolve(entry.path);
    if (!resolvedPath.startsWith(MEDIA_BASE_DIR + path.sep)) {
      res.status(403).json({ ok: false, error: 'Forbidden' });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolvedPath);
    } catch {
      mediaFiles.delete(fileId);
      res.status(404).json({ ok: false, error: 'Media file missing' });
      return;
    }

    const totalSize = stat.size;
    const explicitDownload = String(req.query.download || '') === '1';
    const forceDownload = explicitDownload || mustForceAttachment(entry.mime, entry.name);
    const contentType = mustForceAttachment(entry.mime, entry.name)
      ? 'application/octet-stream'
      : entry.mime;
    const encodedName = encodeURIComponent(entry.name);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    const asciiName = entry.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`
    );

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.status(416).end();
        return;
      }
      const startStr = match[1];
      const endStr = match[2];
      let start = startStr === '' ? 0 : Number.parseInt(startStr, 10);
      let end = endStr === '' ? totalSize - 1 : Number.parseInt(endStr, 10);
      if (startStr === '' && endStr !== '') {
        const suffix = Number.parseInt(endStr, 10);
        if (!Number.isFinite(suffix) || suffix <= 0) {
          res.setHeader('Content-Range', `bytes */${totalSize}`);
          res.status(416).end();
          return;
        }
        start = Math.max(0, totalSize - suffix);
        end = totalSize - 1;
      }
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        start >= totalSize
      ) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.status(416).end();
        return;
      }
      end = Math.min(end, totalSize - 1);
      const chunkLength = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkLength));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(resolvedPath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(totalSize));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(resolvedPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 25 * 1024 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/ws') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const parsedUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const roomId = (parsedUrl.searchParams.get('room') || '').toUpperCase();
    const token = parsedUrl.searchParams.get('token') || '';
    const pinGrant = parsedUrl.searchParams.get('pinGrant') || '';
    const roleParam = parsedUrl.searchParams.get('role') || 'pc';
    const role: PeerRole = roleParam === 'mobile' || roleParam === 'bridge' ? roleParam : 'pc';
    const rawName = (parsedUrl.searchParams.get('name') || '').trim().slice(0, 42);
    const rawBrand = (parsedUrl.searchParams.get('brand') || '').trim().slice(0, 42);
    const rawUid = (parsedUrl.searchParams.get('uid') || '').trim().replace(/[^a-fA-F0-9_-]/g, '').slice(0, 48).toLowerCase();
    const defaultName =
      role === 'mobile' ? 'Android Phone' : role === 'bridge' ? 'Windows Bridge' : 'Windows PC';

    const room = rooms.get(roomId);
    if (!room || !safeTokenCompare(room.token, token)) {
      ws.close(4001, 'Invalid pairing room or token');
      return;
    }

    // Enforce 6-digit PIN gate for remote mobile connections when enabled
    if (role === 'mobile' && room.state.security.requirePin) {
      const grantObj = room.pinGrants.get(pinGrant);
      if (!grantObj || grantObj.expiresAt < Date.now()) {
        ws.close(4003, 'PIN authentication required');
        return;
      }
      // Refresh room-lifetime grant so active paired sessions never re-prompt on reload/reconnect
      grantObj.expiresAt = Date.now() + ROOM_TTL_MS;
    }

    const clientId = crypto.randomBytes(6).toString('hex');
    const now = Date.now();
    const peer: RoomPeer = {
      id: clientId,
      deviceUid: rawUid || undefined,
      role,
      name: rawName || defaultName,
      deviceBrand: rawBrand || defaultName,
      connectedAt: now,
      lastSeenAt: now,
    };

    // Deterministic takeover: evict any previous stale socket for the same deviceUid or same mobile slot
    for (const [existingId, existingClient] of Array.from(room.clients.entries())) {
      const sameUid = Boolean(
        rawUid && existingClient.peer.deviceUid && existingClient.peer.deviceUid.toLowerCase() === rawUid
      );
      const replaceMobile = role === 'mobile' && existingClient.peer.role === 'mobile';
      if (sameUid || replaceMobile) {
        room.clients.delete(existingId);
        try {
          existingClient.ws.close(
            sameUid ? 1000 : 4011,
            sameUid ? 'Superseded by fresh reconnect' : 'Replaced by new device connection'
          );
        } catch {
          try {
            existingClient.ws.terminate();
          } catch {
            // Ignore
          }
        }
      }
    }

    const clientRecord: ConnectedClient = { ws, peer };
    room.clients.set(clientId, clientRecord);
    room.lastActivityAt = now;
    syncRoomPeers(room);
    const pairAttached = attachOrRestoreDevicePair(room);

    // Send full authoritative initial room snapshot
    ws.send(JSON.stringify({ type: 'room:init', clientId, state: room.state }));

    // Forward any already-registered peer ECDH public keys so handshake completes instantly
    for (const [otherId, otherClient] of room.clients.entries()) {
      if (otherId !== clientId && otherClient.publicJwk) {
        ws.send(
          JSON.stringify({
            type: 'e2ee:pubkey',
            clientId: otherId,
            role: otherClient.peer.role,
            publicJwk: otherClient.publicJwk,
          })
        );
      }
    }

    broadcast(room, { type: 'room:peers', peers: room.state.peers }, clientId);
    if (pairAttached && room.state.pairId) {
      broadcast(room, { type: 'room:pair_synced', pairId: room.state.pairId, state: room.state }, clientId);
    }

    let explicitDisconnectRequested = false;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8'));
        if (!msg || typeof msg.type !== 'string') return;
        room.lastActivityAt = Date.now();
        peer.lastSeenAt = room.lastActivityAt;

        switch (msg.type) {
          case 'ping': {
            if (ws.readyState === WebSocket.OPEN) {
              const clientTs = typeof msg.clientTs === 'number' ? msg.clientTs : undefined;
              ws.send(JSON.stringify({ type: 'pong', ts: Date.now(), clientTs }));
            }
            break;
          }

          case 'room:sync': {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'room:init', clientId, state: room.state }));
            }
            break;
          }

          case 'peer:rename': {
            const nextName = String(msg.name || '').trim().slice(0, 42);
            if (!nextName) return;
            peer.name = nextName;
            syncRoomPeers(room);
            broadcast(room, { type: 'room:peers', peers: room.state.peers });
            break;
          }

          // Zero-knowledge ECDH P-256 public key exchange
          case 'e2ee:pubkey': {
            if (!msg.publicJwk || typeof msg.publicJwk !== 'object') return;
            clientRecord.publicJwk = msg.publicJwk as Record<string, unknown>;
            broadcast(
              room,
              {
                type: 'e2ee:pubkey',
                clientId,
                role,
                publicJwk: msg.publicJwk,
              },
              clientId
            );
            break;
          }

          // Host security & session lifecycle settings
          case 'security:update': {
            if (typeof msg.requirePin === 'boolean') {
              room.state.security.requirePin = msg.requirePin;
            }
            if (typeof msg.disconnectOnExit === 'boolean') {
              room.state.security.disconnectOnExit = msg.disconnectOnExit;
            }
            if (typeof msg.mutualDisconnect === 'boolean') {
              room.state.security.mutualDisconnect = msg.mutualDisconnect;
            }
            if (typeof msg.newPin === 'string' && /^\d{4,12}$/.test(msg.newPin.trim())) {
              const salt = crypto.randomBytes(16).toString('hex');
              room.pinSalt = salt;
              room.pinHash = hashPin(msg.newPin.trim(), salt);
              room.pinGrants.clear();
              room.state.security.pinConfigured = true;
            }
            schedulePersistRooms();
            broadcast(room, { type: 'security:updated', security: room.state.security });
            break;
          }

          case 'session:disconnect': {
            explicitDisconnectRequested = true;
            if (pinGrant) room.pinGrants.delete(pinGrant);
            schedulePersistRooms();
            if (room.state.security.mutualDisconnect) {
              triggerMutualDisconnect(room, peer.name, clientId);
            }
            ws.close(1000, 'User disconnected');
            break;
          }

          case 'chat:send': {
            const incoming = msg.message as ChatMessage | undefined;
            if (!incoming || typeof incoming.id !== 'string') return;
            if (room.state.messages.some((m) => m.id === incoming.id)) return;

            const hasValidEnvelope = isEnvelopeValid(incoming.envelope);
            const sanitized: ChatMessage = {
              id: incoming.id.slice(0, 64),
              senderRole: role,
              senderName: peer.name,
              text: hasValidEnvelope
                ? ''
                : typeof incoming.text === 'string'
                  ? incoming.text.slice(0, 8000)
                  : '',
              createdAt: typeof incoming.createdAt === 'number' ? incoming.createdAt : Date.now(),
              kind: incoming.kind === 'clipboard' || incoming.kind === 'file' ? incoming.kind : 'message',
              encrypted: hasValidEnvelope,
              envelope: hasValidEnvelope ? incoming.envelope : undefined,
              replyTo:
                !hasValidEnvelope && incoming.replyTo
                  ? {
                      messageId: String(incoming.replyTo.messageId || '').slice(0, 64),
                      senderRole: incoming.replyTo.senderRole,
                      senderName: String(incoming.replyTo.senderName || '').slice(0, 42),
                      text: String(incoming.replyTo.text || '').slice(0, 240),
                      mediaKind: incoming.replyTo.mediaKind,
                    }
                  : undefined,
              attachment:
                !hasValidEnvelope && incoming.attachment
                  ? {
                      name: String(incoming.attachment.name || 'file').slice(0, 180),
                      mimeType: normalizeServerMime(
                        String(incoming.attachment.mimeType || 'application/octet-stream')
                      ),
                      sizeBytes: Number(incoming.attachment.sizeBytes) || 0,
                      dataUrl:
                        typeof incoming.attachment.dataUrl === 'string' &&
                        /^data:[a-zA-Z0-9.+/-]+;base64,/i.test(incoming.attachment.dataUrl)
                          ? incoming.attachment.dataUrl
                          : '',
                      url:
                        typeof incoming.attachment.url === 'string' &&
                        /^(\/api\/media\/|https?:\/\/)/i.test(incoming.attachment.url)
                          ? incoming.attachment.url.slice(0, 600)
                          : undefined,
                      fileId:
                        typeof incoming.attachment.fileId === 'string' &&
                        isStrictMediaFileId(incoming.attachment.fileId)
                          ? incoming.attachment.fileId
                          : undefined,
                      mediaKind: incoming.attachment.mediaKind || 'file',
                      isImage: Boolean(incoming.attachment.isImage),
                      isVideo: Boolean(incoming.attachment.isVideo),
                      isAudio: Boolean(incoming.attachment.isAudio),
                      hdQuality: Boolean(incoming.attachment.hdQuality),
                      width:
                        typeof incoming.attachment.width === 'number' && incoming.attachment.width > 0
                          ? incoming.attachment.width
                          : undefined,
                      height:
                        typeof incoming.attachment.height === 'number' && incoming.attachment.height > 0
                          ? incoming.attachment.height
                          : undefined,
                    }
                  : undefined,
            };

            room.state.messages.push(sanitized);
            if (room.state.messages.length > MAX_ROOM_MESSAGES) {
              room.state.messages = room.state.messages.slice(-MAX_ROOM_MESSAGES);
            }
            schedulePersistRooms();
            broadcast(room, { type: 'chat:message', message: sanitized });
            break;
          }

          // Telegram-style delete for everyone on both devices
          case 'chat:delete_everyone': {
            const ids = Array.isArray(msg.messageIds)
              ? msg.messageIds.filter((x: unknown): x is string => typeof x === 'string').slice(0, 100)
              : [];
            if (ids.length === 0) return;
            const idSet = new Set(ids);
            room.state.messages = room.state.messages.filter((m) => !idSet.has(m.id));
            schedulePersistRooms();
            broadcast(room, { type: 'chat:deleted_everyone', messageIds: ids, actor: role });
            break;
          }

          case 'chat:toggle_star': {
            const messageId = String(msg.messageId || '');
            if (!messageId) return;
            const target = room.state.messages.find((m) => m.id === messageId);
            if (!target) return;
            const nextStarred = typeof msg.starred === 'boolean' ? msg.starred : !target.starred;
            target.starred = nextStarred;
            schedulePersistRooms();
            broadcast(room, { type: 'chat:starred', messageId, starred: nextStarred });
            break;
          }

          case 'chat:clear': {
            room.state.messages = [];
            schedulePersistRooms();
            broadcast(room, { type: 'chat:cleared' });
            break;
          }

          // Real-time chunked encrypted media streaming relay (sender -> receiver + ack/retry)
          case 'media:start':
          case 'media:chunk':
          case 'media:complete':
          case 'media:cancel':
          case 'media:ack':
          case 'media:retry': {
            broadcast(
              room,
              {
                type: msg.type,
                senderRole: role,
                senderName: peer.name,
                payload: msg.payload,
              },
              clientId
            );
            break;
          }

          // Dedicated Live Clipboard history & sync (deduplicated per device + contentHash)
          case 'clipboard:set': {
            const hasEnv = isEnvelopeValid(msg.envelope);
            const text = hasEnv ? '' : typeof msg.text === 'string' ? msg.text.slice(0, 20000) : '';
            const id = String(msg.id || `clip-${crypto.randomBytes(4).toString('hex')}`).slice(0, 64);
            const sourceRole: 'pc' | 'mobile' = role === 'mobile' ? 'mobile' : 'pc';
            const rawHash = typeof msg.contentHash === 'string' ? msg.contentHash.trim().slice(0, 64) : '';
            const contentHash =
              rawHash ||
              (text
                ? crypto.createHash('sha256').update(text.trim()).digest('hex').slice(0, 32)
                : '');

            const entry: ClipboardEntry = {
              id,
              text,
              contentHash: contentHash || undefined,
              sourceRole,
              deviceName: peer.name,
              createdAt: Date.now(),
              encrypted: hasEnv,
              envelope: hasEnv ? msg.envelope : undefined,
            };

            // Remove any existing entry from the same device with identical content so it bumps to top instead of duplicating
            room.state.clipboard.entries = room.state.clipboard.entries.filter((e) => {
              if (e.id === entry.id) return false;
              if (e.sourceRole === sourceRole && contentHash && e.contentHash === contentHash) {
                return false;
              }
              if (
                e.sourceRole === sourceRole &&
                !hasEnv &&
                !e.encrypted &&
                e.text.trim() === text.trim()
              ) {
                return false;
              }
              return true;
            });

            room.state.clipboard.entries.unshift(entry);
            if (room.state.clipboard.entries.length > MAX_ROOM_CLIPBOARD) {
              room.state.clipboard.entries = room.state.clipboard.entries.slice(0, MAX_ROOM_CLIPBOARD);
            }
            room.state.clipboard.text = text;
            room.state.clipboard.updatedBy = role;
            room.state.clipboard.updatedAt = entry.createdAt;
            schedulePersistRooms();
            broadcast(room, {
              type: 'clipboard:updated',
              clipboard: room.state.clipboard,
              latestEntry: entry,
            });
            break;
          }

          case 'clipboard:toggle_live': {
            if (typeof msg.enabled === 'boolean') {
              room.state.clipboard.liveSyncEnabled = msg.enabled;
              schedulePersistRooms();
              broadcast(room, { type: 'clipboard:updated', clipboard: room.state.clipboard });
            }
            break;
          }

          case 'clipboard:delete': {
            const entryId = String(msg.entryId || '');
            if (!entryId) return;
            room.state.clipboard.entries = room.state.clipboard.entries.filter((e) => e.id !== entryId);
            schedulePersistRooms();
            broadcast(room, { type: 'clipboard:updated', clipboard: room.state.clipboard });
            break;
          }

          case 'clipboard:request_sync': {
            broadcast(room, { type: 'clipboard:request_sync', actor: role }, clientId);
            break;
          }

          case 'bridge:audio_sync': {
            if (role !== 'bridge') return;
            if (typeof msg.masterVolume === 'number' && Number.isFinite(msg.masterVolume)) {
              room.state.audio.masterVolume = Math.max(0, Math.min(100, Math.round(msg.masterVolume)));
            }
            if (typeof msg.masterMuted === 'boolean') {
              room.state.audio.masterMuted = msg.masterMuted;
            }
            if (Array.isArray(msg.channels)) {
              const allowedAudioCats = ['browser', 'music', 'comms', 'game', 'system'] as const;
              room.state.audio.channels = msg.channels.slice(0, 32).map((c: AudioChannel, i: number) => ({
                id: String(c?.id || `pid-${i}`).slice(0, 48),
                name: String(c?.name || 'Application').slice(0, 56),
                processName: String(c?.processName || 'app.exe').slice(0, 64),
                category: allowedAudioCats.includes(c?.category) ? c.category : 'system',
                volume: Math.max(0, Math.min(100, Math.round(Number(c?.volume) || 0))),
                muted: Boolean(c?.muted),
                solo: false,
              }));
            }
            broadcast(room, { type: 'audio:updated', audio: room.state.audio });
            break;
          }

          case 'audio:devices_sync': {
            if (role !== 'pc' && role !== 'mobile') return;
            const host: 'pc' | 'phone' = role === 'mobile' ? 'phone' : 'pc';
            if (!Array.isArray(msg.devices)) return;
            const allowedTransports: readonly AudioDevice['transport'][] = [
              'Bluetooth',
              'USB',
              'Analog',
              'HDMI',
              'Internal',
              'Virtual',
            ];
            const incomingDevices: AudioDevice[] = msg.devices
              .slice(0, 24)
              .filter((d: AudioDevice) => d && typeof d.id === 'string' && typeof d.name === 'string' && d.name.trim().length > 0)
              .map((d: AudioDevice) => ({
                id: String(d.id).slice(0, 96),
                name: String(d.name).trim().slice(0, 96),
                kind: d.kind === 'input' ? 'input' : 'output',
                host,
                transport: allowedTransports.includes(d.transport) ? d.transport : 'Internal',
              }));
            const otherHostDevices = room.state.audio.devices.filter((d) => d.host !== host);
            room.state.audio.devices = [...otherHostDevices, ...incomingDevices];

            const outputs = incomingDevices.filter((d) => d.kind === 'output');
            const inputs = incomingDevices.filter((d) => d.kind === 'input');
            if (host === 'pc') {
              if (!outputs.some((d) => d.id === room.state.audio.activePcOutputId)) {
                room.state.audio.activePcOutputId = outputs[0]?.id || '';
              }
              if (!inputs.some((d) => d.id === room.state.audio.activePcInputId)) {
                room.state.audio.activePcInputId = inputs[0]?.id || '';
              }
            } else {
              if (!outputs.some((d) => d.id === room.state.audio.activePhoneOutputId)) {
                room.state.audio.activePhoneOutputId = outputs[0]?.id || '';
              }
              if (!inputs.some((d) => d.id === room.state.audio.activePhoneInputId)) {
                room.state.audio.activePhoneInputId = inputs[0]?.id || '';
              }
            }
            broadcast(room, { type: 'audio:updated', audio: room.state.audio });
            break;
          }

          case 'audio:channel_update': {
            const { channelId, volume, muted, solo } = msg;
            const ch = room.state.audio.channels.find((c) => c.id === channelId);
            if (!ch) return;
            const changedChannel: { id: string; volume?: number; muted?: boolean } = { id: ch.id };
            if (typeof volume === 'number' && Number.isFinite(volume)) {
              ch.volume = Math.max(0, Math.min(100, Math.round(volume)));
              changedChannel.volume = ch.volume;
            }
            if (typeof muted === 'boolean') {
              ch.muted = muted;
              changedChannel.muted = ch.muted;
            }
            if (typeof solo === 'boolean') ch.solo = solo;
            broadcast(room, { type: 'audio:updated', audio: room.state.audio, changedChannel });
            break;
          }

          case 'audio:master_update': {
            const changedMaster: { volume?: number; muted?: boolean } = {};
            if (typeof msg.volume === 'number' && Number.isFinite(msg.volume)) {
              room.state.audio.masterVolume = Math.max(0, Math.min(100, Math.round(msg.volume)));
              changedMaster.volume = room.state.audio.masterVolume;
            }
            if (typeof msg.muted === 'boolean') {
              room.state.audio.masterMuted = msg.muted;
              changedMaster.muted = room.state.audio.masterMuted;
            }
            broadcast(room, { type: 'audio:updated', audio: room.state.audio, changedMaster });
            break;
          }

          case 'audio:mic_mute': {
            const nextMuted = typeof msg.muted === 'boolean' ? msg.muted : !room.state.audio.micMuted;
            room.state.audio.micMuted = nextMuted;
            broadcast(room, { type: 'audio:updated', audio: room.state.audio });
            break;
          }

          case 'system:brightness': {
            if (typeof msg.brightness === 'number' && Number.isFinite(msg.brightness)) {
              room.state.audio.brightness = Math.max(0, Math.min(100, Math.round(msg.brightness)));
              broadcast(room, { type: 'audio:updated', audio: room.state.audio });
            }
            break;
          }

          case 'audio:device_select': {
            const { host, kind, deviceId } = msg;
            const validDevice = room.state.audio.devices.find(
              (d) => d.id === deviceId && d.host === host && d.kind === kind
            );
            if (!validDevice) return;
            if (host === 'pc' && kind === 'output') room.state.audio.activePcOutputId = validDevice.id;
            if (host === 'pc' && kind === 'input') room.state.audio.activePcInputId = validDevice.id;
            if (host === 'phone' && kind === 'output') room.state.audio.activePhoneOutputId = validDevice.id;
            if (host === 'phone' && kind === 'input') room.state.audio.activePhoneInputId = validDevice.id;
            broadcast(room, {
              type: 'audio:updated',
              audio: room.state.audio,
              switchedDevice: validDevice,
              actor: role,
            });
            break;
          }

          case 'audio:bluetooth_toggle': {
            const targetHost: 'pc' | 'phone' = msg.host === 'phone' ? 'phone' : 'pc';
            const cur =
              targetHost === 'phone'
                ? room.state.audio.phoneBluetoothEnabled ?? true
                : room.state.audio.pcBluetoothEnabled ?? true;
            const nextEnabled = typeof msg.enabled === 'boolean' ? msg.enabled : !cur;
            if (targetHost === 'phone') {
              room.state.audio.phoneBluetoothEnabled = nextEnabled;
            } else {
              room.state.audio.pcBluetoothEnabled = nextEnabled;
            }
            broadcast(room, {
              type: 'audio:updated',
              audio: room.state.audio,
              bluetoothChange: { host: targetHost, enabled: nextEnabled },
              actor: role,
            });
            break;
          }

          case 'handoff:send': {
            const rawUrl = String(msg.url || '').trim().slice(0, 2048);
            if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
            const srcRole: 'pc' | 'mobile' = role === 'mobile' ? 'mobile' : 'pc';
            const targetRole: 'pc' | 'mobile' =
              msg.targetRole === 'pc' || msg.targetRole === 'mobile'
                ? msg.targetRole
                : srcRole === 'pc'
                  ? 'mobile'
                  : 'pc';
            const allowedKinds = ['youtube', 'maps', 'article', 'pdf', 'file', 'link'] as const;
            const kind = allowedKinds.includes(msg.kind) ? msg.kind : 'link';
            const item: HandoffItem = {
              id: String(msg.id || `ho-${crypto.randomBytes(4).toString('hex')}`).slice(0, 64),
              url: rawUrl,
              title: String(msg.title || rawUrl).trim().slice(0, 140),
              kind,
              timestampSec:
                typeof msg.timestampSec === 'number' && Number.isFinite(msg.timestampSec) && msg.timestampSec > 0
                  ? Math.round(msg.timestampSec)
                  : undefined,
              sourceRole: srcRole,
              targetRole,
              deviceName: peer.name,
              autoOpen: msg.autoOpen !== false,
              createdAt: Date.now(),
            };
            if (!Array.isArray(room.state.handoffs)) room.state.handoffs = [];
            room.state.handoffs = [item, ...room.state.handoffs.filter((h) => h.id !== item.id)].slice(0, 30);
            broadcast(room, {
              type: 'handoff:received',
              item,
              handoffs: room.state.handoffs,
            });
            break;
          }

          case 'handoff:delete': {
            const id = String(msg.id || '');
            if (!id || !Array.isArray(room.state.handoffs)) return;
            room.state.handoffs = room.state.handoffs.filter((h) => h.id !== id);
            broadcast(room, { type: 'handoff:updated', handoffs: room.state.handoffs });
            break;
          }

          case 'handoff:clear': {
            room.state.handoffs = [];
            broadcast(room, { type: 'handoff:updated', handoffs: [] });
            break;
          }

          case 'otp:push': {
            const code = typeof msg.code === 'string' ? msg.code.replace(/[^A-Za-z0-9-]/g, '').slice(0, 16) : '';
            const body = String(msg.body || '').trim().slice(0, 500);
            if (!code && !body) return;
            const item: OtpMirrorItem = {
              id: String(msg.id || `otp-${crypto.randomBytes(4).toString('hex')}`).slice(0, 64),
              code: code || undefined,
              sender: String(msg.sender || peer.name).trim().slice(0, 64),
              appName: String(msg.appName || 'Messages').trim().slice(0, 48),
              body: body || `Verification code: ${code}`,
              sourceRole: role === 'mobile' ? 'mobile' : 'pc',
              autoCopied: Boolean(code),
              createdAt: Date.now(),
              expiresAt: code ? Date.now() + 5 * 60 * 1000 : undefined,
            };
            if (!Array.isArray(room.state.otpFeed)) room.state.otpFeed = [];
            room.state.otpFeed = [item, ...room.state.otpFeed.filter((o) => o.id !== item.id)].slice(0, 40);
            broadcast(room, {
              type: 'otp:received',
              item,
              otpFeed: room.state.otpFeed,
            });
            break;
          }

          case 'otp:delete': {
            const id = String(msg.id || '');
            if (!id || !Array.isArray(room.state.otpFeed)) return;
            room.state.otpFeed = room.state.otpFeed.filter((o) => o.id !== id);
            broadcast(room, { type: 'otp:updated', otpFeed: room.state.otpFeed });
            break;
          }

          case 'otp:clear': {
            room.state.otpFeed = [];
            broadcast(room, { type: 'otp:updated', otpFeed: [] });
            break;
          }

          case 'network:device_control': {
            const ip = String(msg.ip || '').trim().slice(0, 64);
            const mac = String(msg.mac || '').trim().toUpperCase().slice(0, 32);
            const key = mac || ip;
            if (!key) return;
            const blocked = Boolean(msg.blocked);
            const rawPct = Number(msg.speedLimitPercent);
            const speedLimitPercent = blocked
              ? 0
              : Number.isFinite(rawPct)
                ? Math.max(0, Math.min(100, Math.round(rawPct)))
                : 100;
            const entry: NetworkDeviceControl = {
              ip,
              mac,
              blocked: blocked || speedLimitPercent === 0,
              speedLimitPercent,
              updatedAt: Date.now(),
            };
            networkDeviceControls.set(key, entry);
            if (!room.state.networkControls) room.state.networkControls = {};
            room.state.networkControls[key] = entry;
            broadcast(room, {
              type: 'network:controls_updated',
              controls: room.state.networkControls,
              changed: entry,
            });
            break;
          }

          case 'app:toggle_pin': {
            const appItem = room.state.apps.find((a) => a.id === msg.appId);
            if (!appItem) return;
            appItem.pinned = !appItem.pinned;
            broadcast(room, { type: 'apps:updated', apps: room.state.apps });
            break;
          }

          case 'app:add_custom': {
            const name = String(msg.name || '').trim().slice(0, 64);
            const executable = String(msg.executable || '').trim().slice(0, 120);
            if (!name || !executable) return;
            const id = String(msg.id || `app-${crypto.randomBytes(4).toString('hex')}`);
            if (room.state.apps.some((a) => a.id === id)) return;
            const allowedCats = ['Creative', 'Dev', 'Media', 'Social', 'Games', 'System'] as const;
            const category = allowedCats.includes(msg.category) ? msg.category : 'System';
            room.state.apps.unshift({
              id,
              name,
              executable,
              publisher: 'Custom Desktop Shortcut',
              category,
              pinned: true,
            });
            broadcast(room, { type: 'apps:updated', apps: room.state.apps });
            break;
          }

          case 'app:launch': {
            const appItem = room.state.apps.find((a) => a.id === msg.appId);
            if (!appItem) return;
            appItem.lastLaunchedAt = Date.now();
            broadcast(room, {
              type: 'app:launched',
              appId: appItem.id,
              appIdValue: appItem.appId,
              name: appItem.name,
              executable: appItem.executable,
              actor: role,
              apps: room.state.apps,
            });
            break;
          }

          case 'apps:refresh': {
            broadcast(room, { type: 'apps:refresh', actor: role }, clientId);
            break;
          }

          case 'apps:set_remote_uninstall': {
            if (role !== 'pc') return;
            const allowed = Boolean(msg.allowed);
            (room.state as { allowRemoteUninstall?: boolean }).allowRemoteUninstall = allowed;
            broadcast(room, { type: 'apps:remote_uninstall_updated', allowed });
            break;
          }

          case 'app:uninstall': {
            const stateObj = room.state as { allowRemoteUninstall?: boolean };
            if (role !== 'pc' && !stateObj.allowRemoteUninstall) {
              broadcast(room, {
                type: 'app:uninstalled',
                ok: false,
                name: String(msg.name || 'App'),
                detail: 'Disabled on PC — enable it from the PC Apps menu',
                actor: role,
              });
              return;
            }
            const appId = String(msg.appId || '');
            const name = String(msg.name || '').trim();
            const executable = String(msg.executable || '').trim();
            const removeLeftovers = Boolean(msg.removeLeftovers);
            broadcast(room, {
              type: 'app:uninstall',
              appId,
              name,
              executable,
              removeLeftovers,
              actor: role,
            });
            break;
          }

          case 'app:focus': {
            broadcast(
              room,
              {
                type: 'app:focus',
                appId: String(msg.appId || ''),
                name: String(msg.name || ''),
                executable: String(msg.executable || ''),
                actor: role,
              },
              clientId
            );
            break;
          }

          case 'process:kill': {
            const pid = Number(msg.pid);
            if (!Number.isInteger(pid) || pid <= 4) return;
            const found = room.state.processes.find((p) => p.pid === pid);
            if (!found) return;
            room.state.processes = room.state.processes.filter((p) => p.pid !== pid);
            syncAppRunningFlags(room);
            broadcast(room, {
              type: 'process:killed',
              pid,
              name: found.windowTitle || found.name,
              actor: role,
              processes: room.state.processes,
            });
            broadcast(room, { type: 'apps:updated', apps: room.state.apps });
            break;
          }

          case 'bridge:processes_sync':
          case 'process:sync': {
            if (role !== 'bridge') return;
            if (Array.isArray(msg.processes)) {
              room.state.processes = msg.processes
                .filter((p: PcProcess) => p && Number.isInteger(Number(p.pid)) && Number(p.pid) > 4)
                .slice(0, 45)
                .map((p: PcProcess) => ({
                  pid: Number(p.pid),
                  name: String(p.name || 'app.exe').slice(0, 80),
                  windowTitle: typeof p.windowTitle === 'string' ? p.windowTitle.slice(0, 96) : undefined,
                  category: String(p.category || 'System').slice(0, 40),
                  cpuPercent: Number(p.cpuPercent) || 0,
                  memoryMb: Number(p.memoryMb) || 0,
                  status: p.status === 'High CPU' || p.status === 'Background' ? p.status : 'Running',
                }));
              syncAppRunningFlags(room);
              broadcast(room, { type: 'processes:updated', processes: room.state.processes });
              broadcast(room, { type: 'apps:updated', apps: room.state.apps });
            }
            break;
          }

          case 'bridge:apps_sync': {
            if (role !== 'bridge') return;
            if (Array.isArray(msg.apps) && msg.apps.length > 0) {
              const pinnedByKey = new Set(
                room.state.apps
                  .filter((a) => a.pinned)
                  .map((a) => a.name.toLowerCase())
              );
              const allowedCats = ['Creative', 'Dev', 'Media', 'Social', 'Games', 'System'] as const;
              const synced: DesktopAppItem[] = msg.apps.slice(0, 120).map((a: DesktopAppItem, idx: number) => {
                const name = String(a?.name || 'Application').trim().slice(0, 64);
                const category = allowedCats.includes(a?.category) ? a.category : 'System';
                const rawIcon = typeof a?.iconDataUrl === 'string' ? a.iconDataUrl : '';
                const iconDataUrl =
                  rawIcon.length > 0 &&
                  rawIcon.length <= 280_000 &&
                  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(rawIcon)
                    ? rawIcon
                    : undefined;
                return {
                  id: String(a?.id || `pc-app-${idx}`).slice(0, 48),
                  name,
                  category,
                  executable: String(a?.executable || name).slice(0, 120),
                  appId: typeof a?.appId === 'string' ? a.appId.slice(0, 220) : undefined,
                  publisher: String(a?.publisher || 'Installed on PC').slice(0, 64),
                  pinned: pinnedByKey.size > 0 ? pinnedByKey.has(name.toLowerCase()) || Boolean(a?.pinned) : Boolean(a?.pinned),
                  iconDataUrl,
                };
              });
              room.state.apps = synced;
              syncAppRunningFlags(room);
              broadcast(room, { type: 'apps:updated', apps: room.state.apps });
            }
            break;
          }

          case 'macro:add': {
            const label = String(msg.label || '').trim().slice(0, 32);
            const shortcut = String(msg.shortcut || '').trim().slice(0, 36);
            if (!label || !shortcut) return;
            const id = String(msg.id || `mac-${crypto.randomBytes(4).toString('hex')}`);
            if (room.state.macros.some((m) => m.id === id)) return;
            room.state.macros.push({
              id,
              label,
              shortcut,
              category: msg.category || 'System',
              actionType: 'hotkey',
            });
            broadcast(room, { type: 'macros:updated', macros: room.state.macros });
            break;
          }

          case 'macro:delete': {
            room.state.macros = room.state.macros.filter((m) => m.id !== msg.macroId);
            broadcast(room, { type: 'macros:updated', macros: room.state.macros });
            break;
          }

          case 'touchpad:event': {
            broadcast(room, { type: 'touchpad:event', payload: msg.payload, actor: role }, clientId);
            break;
          }

          case 'keyboard:event': {
            broadcast(room, { type: 'keyboard:event', payload: msg.payload, actor: role }, clientId);
            break;
          }

          case 'keyboard:focus': {
            broadcast(
              room,
              { type: 'keyboard:focus', active: Boolean(msg.active), actor: role },
              clientId
            );
            break;
          }

          case 'mirror:control': {
            broadcast(room, { type: 'mirror:control', payload: msg.payload, actor: role }, clientId);
            break;
          }

          case 'mirror:launch_scrcpy': {
            broadcast(room, { type: 'mirror:launch_scrcpy', actor: role });
            break;
          }

          case 'audio:pcm': {
            broadcast(
              room,
              {
                type: 'audio:pcm',
                senderRole: role,
                sampleRate: msg.sampleRate || 48000,
                channels: msg.channels || 2,
                pcm: msg.pcm || '',
              },
              clientId
            );
            break;
          }

          case 'webrtc:signal': {
            broadcast(room, { type: 'webrtc:signal', payload: msg.payload }, clientId);
            break;
          }

          case 'files:signal': {
            broadcast(room, { type: 'files:signal', payload: msg.payload }, clientId);
            break;
          }

          case 'gallery:add': {
            const photo = msg.photo as GalleryPhoto | undefined;
            if (!photo || typeof photo.id !== 'string' || typeof photo.url !== 'string') return;
            const isSafePhotoUrl =
              /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(photo.url) ||
              photo.url.startsWith('/src/assets/images/');
            if (!isSafePhotoUrl) return;
            if (room.state.gallery.some((g) => g.id === photo.id)) return;
            const devSrc: 'phone' | 'pc' =
              photo.deviceSource === 'pc' || role === 'pc' ? 'pc' : 'phone';
            const safeFolder = String(photo.folder || (devSrc === 'pc' ? 'Pictures' : 'Camera'))
              .trim()
              .slice(0, 48);
            const safePhoto: GalleryPhoto = {
              id: photo.id.slice(0, 64),
              name: String(photo.name || 'Photo.jpg').slice(0, 140),
              url: photo.url,
              sizeBytes: Number(photo.sizeBytes) || 0,
              width: Number(photo.width) || 1280,
              height: Number(photo.height) || 960,
              capturedAt: Number(photo.capturedAt) || Date.now(),
              source: devSrc,
              deviceSource: devSrc,
              folder: safeFolder || 'All',
            };
            room.state.gallery.unshift(safePhoto);
            if (room.state.gallery.length > MAX_ROOM_GALLERY) {
              room.state.gallery = room.state.gallery.slice(0, MAX_ROOM_GALLERY);
            }
            broadcast(room, { type: 'gallery:updated', gallery: room.state.gallery, addedId: safePhoto.id });
            break;
          }

          case 'gallery:remove': {
            room.state.gallery = room.state.gallery.filter((g) => g.id !== msg.photoId);
            broadcast(room, { type: 'gallery:updated', gallery: room.state.gallery });
            break;
          }

          case 'proximity:update': {
            const p = room.state.proximity;
            if (typeof msg.enabled === 'boolean') p.enabled = msg.enabled;
            if (typeof msg.thresholdDbm === 'number') p.thresholdDbm = Math.max(-95, Math.min(-45, msg.thresholdDbm));
            if (typeof msg.signalDbm === 'number') p.signalDbm = Math.max(-99, Math.min(-25, msg.signalDbm));
            if (typeof msg.autoLockDelaySec === 'number') p.autoLockDelaySec = Math.max(2, Math.min(60, msg.autoLockDelaySec));
            if (p.enabled && p.signalDbm <= p.thresholdDbm && !p.locked) {
              p.locked = true;
              p.lastChangedAt = Date.now();
              broadcast(room, { type: 'proximity:locked', proximity: p });
            } else {
              broadcast(room, { type: 'proximity:updated', proximity: p });
            }
            break;
          }

          case 'proximity:lock': {
            room.state.proximity.locked = true;
            room.state.proximity.unlockRequestPending = false;
            room.state.proximity.lastChangedAt = Date.now();
            broadcast(room, { type: 'proximity:locked', proximity: room.state.proximity, actor: role });
            break;
          }

          case 'proximity:request_unlock': {
            room.state.proximity.unlockRequestPending = true;
            room.state.proximity.lastChangedAt = Date.now();
            broadcast(room, { type: 'proximity:updated', proximity: room.state.proximity });
            break;
          }

          case 'proximity:approve_unlock': {
            room.state.proximity.locked = false;
            room.state.proximity.unlockRequestPending = false;
            room.state.proximity.signalDbm = Math.max(room.state.proximity.signalDbm, -48);
            room.state.proximity.lastUnlockMethod =
              msg.method === 'Biometric' || msg.method === 'PIN' ? msg.method : 'Manual';
            room.state.proximity.lastChangedAt = Date.now();
            broadcast(room, { type: 'proximity:unlocked', proximity: room.state.proximity, actor: role });
            break;
          }

          case 'proximity:lock_phone': {
            room.state.proximity.phoneLocked = true;
            room.state.proximity.lastChangedAt = Date.now();
            broadcast(room, { type: 'proximity:phone_locked', proximity: room.state.proximity, actor: role });
            break;
          }

          case 'proximity:unlock_phone': {
            room.state.proximity.phoneLocked = false;
            room.state.proximity.lastChangedAt = Date.now();
            broadcast(room, { type: 'proximity:phone_unlocked', proximity: room.state.proximity, actor: role });
            break;
          }

          case 'device:telemetry': {
            const rawTel = msg.telemetry as Record<string, unknown> | undefined;
            if (!rawTel || typeof rawTel !== 'object') return;
            const telRole: 'pc' | 'mobile' = role === 'mobile' ? 'mobile' : 'pc';
            const clampOptPct = (v: unknown): number | null =>
              typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null;
            const clampOptGb = (v: unknown): number | null =>
              typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1_000_000
                ? Math.round(v * 10) / 10
                : null;
            const rawVols = (rawTel.volumes && typeof rawTel.volumes === 'object'
              ? rawTel.volumes
              : {}) as Record<string, unknown>;
            const clampVol = (v: unknown, fb = 50): number =>
              typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : fb;
            const ringer =
              rawTel.ringerMode === 'vibrate' || rawTel.ringerMode === 'silent'
                ? rawTel.ringerMode
                : 'normal';
            const sig =
              rawTel.signalQuality === 'Excellent' ||
              rawTel.signalQuality === 'Good' ||
              rawTel.signalQuality === 'Fair' ||
              rawTel.signalQuality === 'Weak'
                ? rawTel.signalQuality
                : 'Unknown';

            const sanitized = {
              role: telRole,
              deviceName: String(rawTel.deviceName || peer.name || 'Device').trim().slice(0, 48),
              manufacturer: typeof rawTel.manufacturer === 'string' ? rawTel.manufacturer.trim().slice(0, 36) : undefined,
              platform:
                rawTel.platform === 'android' || rawTel.platform === 'windows' || rawTel.platform === 'web'
                  ? rawTel.platform
                  : 'other',
              batteryPercent: clampOptPct(rawTel.batteryPercent),
              charging: Boolean(rawTel.charging),
              storageUsedGb: clampOptGb(rawTel.storageUsedGb),
              storageTotalGb: clampOptGb(rawTel.storageTotalGb),
              networkType: String(rawTel.networkType || 'Wi-Fi').slice(0, 24),
              networkLabel: String(rawTel.networkLabel || 'Wi-Fi').slice(0, 40),
              signalQuality: sig,
              pingMs: typeof rawTel.pingMs === 'number' && Number.isFinite(rawTel.pingMs) ? Math.max(0, Math.min(9999, Math.round(rawTel.pingMs))) : null,
              torchOn: Boolean(rawTel.torchOn),
              torchAvailable: Boolean(rawTel.torchAvailable),
              dndOn: Boolean(rawTel.dndOn),
              dndAccessGranted: typeof rawTel.dndAccessGranted === 'boolean' ? rawTel.dndAccessGranted : undefined,
              ringerMode: ringer,
              ringing: Boolean(rawTel.ringing),
              brightness: clampOptPct(rawTel.brightness),
              volumes: {
                media: clampVol(rawVols.media, 50),
                ring: clampVol(rawVols.ring, 50),
                notification: clampVol(rawVols.notification, 50),
                alarm: clampVol(rawVols.alarm, 50),
                master: typeof rawVols.master === 'number' ? clampVol(rawVols.master, 50) : undefined,
                muted: typeof rawVols.muted === 'boolean' ? rawVols.muted : undefined,
              },
              appVersion: typeof rawTel.appVersion === 'string' ? rawTel.appVersion.slice(0, 20) : undefined,
              updatedAt: Date.now(),
            };

            const roomStateAny = room.state as unknown as Record<string, unknown>;
            const prevMap = (roomStateAny.deviceTelemetry && typeof roomStateAny.deviceTelemetry === 'object'
              ? roomStateAny.deviceTelemetry
              : {}) as Record<string, unknown>;
            roomStateAny.deviceTelemetry = { ...prevMap, [telRole]: sanitized };
            broadcast(room, { type: 'device:telemetry', role: telRole, telemetry: sanitized }, clientId);
            break;
          }

          case 'device:control': {
            const rawCmd = msg.command as Record<string, unknown> | undefined;
            if (!rawCmd || typeof rawCmd !== 'object') return;
            const allowedActions = new Set([
              'toggle_torch',
              'set_torch',
              'set_dnd',
              'set_ringer',
              'set_volume',
              'ring_device',
              'stop_ring',
              'lock_device',
              'sleep_device',
              'set_brightness',
              'request_state',
            ]);
            const action = String(rawCmd.action || '');
            if (!allowedActions.has(action)) return;
            const targetRole = rawCmd.targetRole === 'pc' ? 'pc' : 'mobile';
            const allowedChannels = new Set(['media', 'ring', 'notification', 'alarm', 'master']);
            const channel =
              typeof rawCmd.channel === 'string' && allowedChannels.has(rawCmd.channel)
                ? rawCmd.channel
                : undefined;
            const mode =
              rawCmd.mode === 'normal' || rawCmd.mode === 'vibrate' || rawCmd.mode === 'silent'
                ? rawCmd.mode
                : undefined;
            const value =
              typeof rawCmd.value === 'number' && Number.isFinite(rawCmd.value)
                ? Math.max(0, Math.min(100, Math.round(rawCmd.value)))
                : undefined;
            const enabled = typeof rawCmd.enabled === 'boolean' ? rawCmd.enabled : undefined;

            broadcast(
              room,
              {
                type: 'device:control',
                fromRole: role,
                command: {
                  targetRole,
                  action,
                  channel,
                  value,
                  enabled,
                  mode,
                  timestamp: Date.now(),
                },
              },
              clientId
            );
            break;
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      room.clients.delete(clientId);
      syncRoomPeers(room);
      broadcast(room, { type: 'room:peers', peers: room.state.peers });

      // Clear live OS process & audio session telemetry cleanly if the local PC Host Bridge disconnects
      if (role === 'bridge') {
        const stillHasBridge = Array.from(room.clients.values()).some((c) => c.peer.role === 'bridge');
        if (!stillHasBridge) {
          room.state.processes = [];
          room.state.audio.channels = [];
          syncAppRunningFlags(room);
          broadcast(room, { type: 'processes:updated', processes: room.state.processes });
          broadcast(room, { type: 'apps:updated', apps: room.state.apps });
          broadcast(room, { type: 'audio:updated', audio: room.state.audio });
        }
        return;
      }

      if (!explicitDisconnectRequested && room.state.security.mutualDisconnect && room.state.security.disconnectOnExit) {
        // Only trigger mutual disconnect if this was a real paired session (another pc/mobile role was connected)
        const hasOtherUserRoles = Array.from(room.clients.values()).some(
          (c) => c.peer.role !== role && c.peer.role !== 'bridge'
        );
        if (hasOtherUserRoles) {
          triggerMutualDisconnect(room, peer.name, clientId);
        }
      }
    });
  });

  loadPersistedRooms();

  if (!IS_PROD) {
    // Safety kill-switches for browsers that still hold the old dev-mode Workbox SW
    // or cached index.html importing registerDevSW().
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('export default function registerDevSW() {}\n');
    });
    app.get('/dev-dist/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
        self.addEventListener('install', () => self.skipWaiting());
        self.addEventListener('activate', (event) => {
          event.waitUntil((async () => {
            try {
              const keys = await caches.keys();
              await Promise.all(keys.map((k) => caches.delete(k)));
            } catch {}
            try {
              await self.registration.unregister();
            } catch {}
            try {
              const clients = await self.clients.matchAll({ type: 'window' });
              for (const client of clients) client.navigate(client.url);
            } catch {}
          })());
        });
      `);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: false,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AD Rusty server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AD Rusty server:', err);
  process.exit(1);
});
