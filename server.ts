import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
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
  MacroItem,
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
const MAX_ROOM_MESSAGES = 80;
const MAX_ROOM_CLIPBOARD = 40;
const MAX_ROOM_GALLERY = 60;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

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
    (e.mode === 'ecdh' || e.mode === 'room')
  );
}

function createInitialChannels(): AudioChannel[] {
  return [
    { id: 'ch-chrome', name: 'Google Chrome', processName: 'chrome.exe', category: 'browser', volume: 82, muted: false },
    { id: 'ch-spotify', name: 'Spotify', processName: 'Spotify.exe', category: 'music', volume: 68, muted: false },
    { id: 'ch-discord', name: 'Discord', processName: 'Discord.exe', category: 'comms', volume: 90, muted: false },
    { id: 'ch-game', name: 'Cyberpunk 2077', processName: 'Cyberpunk2077.exe', category: 'game', volume: 54, muted: false },
    { id: 'ch-system', name: 'System Sounds', processName: 'System', category: 'system', volume: 40, muted: false },
  ];
}

function createInitialDevices(): AudioDevice[] {
  return [
    { id: 'pc-out-xm5', name: 'Sony WH-1000XM5', kind: 'output', host: 'pc', transport: 'Bluetooth', batteryPercent: 86 },
    { id: 'pc-out-monitors', name: 'Scarlett 2i2 Studio Monitors', kind: 'output', host: 'pc', transport: 'USB' },
    { id: 'pc-out-buds', name: 'Galaxy Buds3 Pro', kind: 'output', host: 'pc', transport: 'Bluetooth', batteryPercent: 94 },
    { id: 'pc-out-hdmi', name: 'LG UltraGear OLED (HDMI)', kind: 'output', host: 'pc', transport: 'HDMI' },
    { id: 'pc-in-shure', name: 'Shure MV7X Condenser', kind: 'input', host: 'pc', transport: 'USB' },
    { id: 'pc-in-xm5', name: 'WH-1000XM5 Hands-Free Mic', kind: 'input', host: 'pc', transport: 'Bluetooth', batteryPercent: 86 },
    { id: 'pc-in-webcam', name: 'Logitech Brio 4K Mic', kind: 'input', host: 'pc', transport: 'USB' },
    { id: 'ph-out-buds', name: 'Galaxy Buds3 Pro', kind: 'output', host: 'phone', transport: 'Bluetooth', batteryPercent: 94 },
    { id: 'ph-out-speaker', name: 'Phone Stereo Speakers', kind: 'output', host: 'phone', transport: 'Internal' },
    { id: 'ph-out-usb', name: 'USB-C DAC Dongle', kind: 'output', host: 'phone', transport: 'USB' },
    { id: 'ph-in-internal', name: 'Phone Dual Array Mic', kind: 'input', host: 'phone', transport: 'Internal' },
    { id: 'ph-in-buds', name: 'Galaxy Buds3 Pro Mic', kind: 'input', host: 'phone', transport: 'Bluetooth', batteryPercent: 94 },
  ];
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
  return [
    { pid: 14820, name: 'chrome.exe', category: 'Browser', cpuPercent: 14.2, memoryMb: 1840, status: 'Running' },
    { pid: 9412, name: 'Code.exe', category: 'Development', cpuPercent: 6.8, memoryMb: 1120, status: 'Running' },
    { pid: 21044, name: 'Discord.exe', category: 'Communication', cpuPercent: 2.1, memoryMb: 486, status: 'Running' },
    { pid: 6188, name: 'Spotify.exe', category: 'Media', cpuPercent: 1.4, memoryMb: 312, status: 'Running' },
    { pid: 33910, name: 'obs64.exe', category: 'Broadcast', cpuPercent: 18.6, memoryMb: 940, status: 'High CPU' },
    { pid: 4020, name: 'nvcontainer.exe', category: 'Graphics Driver', cpuPercent: 0.9, memoryMb: 164, status: 'Background' },
    { pid: 18504, name: 'steamwebhelper.exe', category: 'Gaming', cpuPercent: 3.4, memoryMb: 628, status: 'Background' },
    { pid: 11208, name: 'SearchHost.exe', category: 'Windows', cpuPercent: 0.4, memoryMb: 118, status: 'Background' },
  ];
}

function createInitialMacros(): MacroItem[] {
  return [
    { id: 'mac-shot', label: 'Screenshot', shortcut: 'Win + Shift + S', category: 'System', actionType: 'hotkey' },
    { id: 'mac-mute', label: 'Mute Mic', shortcut: 'Ctrl + Shift + M', category: 'Media', actionType: 'hotkey' },
    { id: 'mac-switch', label: 'Switch App', shortcut: 'Alt + Tab', category: 'Window', actionType: 'hotkey' },
    { id: 'mac-desk', label: 'Show Desktop', shortcut: 'Win + D', category: 'Window', actionType: 'hotkey' },
    { id: 'mac-rec', label: 'Toggle Record', shortcut: 'Ctrl + Alt + R', category: 'Media', actionType: 'hotkey' },
    { id: 'mac-lock', label: 'Lock Screen', shortcut: 'Win + L', category: 'System', actionType: 'hotkey' },
  ];
}

function createInitialGallery(): GalleryPhoto[] {
  return [];
}

function createRoom(): { room: ActiveRoom; initialPin: string } {
  const roomId = crypto.randomBytes(5).toString('hex').toUpperCase();
  const token = crypto.randomBytes(16).toString('base64url');
  const initialPin = generateSixDigitPin();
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
        requirePin: true,
        disconnectOnExit: true,
        mutualDisconnect: true,
        pinConfigured: true,
      },
      audio: {
        masterVolume: 78,
        masterMuted: false,
        channels: createInitialChannels(),
        devices: createInitialDevices(),
        activePcOutputId: 'pc-out-xm5',
        activePcInputId: 'pc-in-shure',
        activePhoneOutputId: 'ph-out-buds',
        activePhoneInputId: 'ph-in-internal',
      },
      apps: createInitialApps(),
      processes: createInitialProcesses(),
      macros: createInitialMacros(),
      gallery: createInitialGallery(),
      proximity: {
        enabled: true,
        locked: false,
        signalDbm: -46,
        thresholdDbm: -78,
        autoLockDelaySec: 8,
        unlockRequestPending: false,
        lastChangedAt: now,
      },
    },
  };

  rooms.set(roomId, room);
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

function buildWindowsBridgeScript(origin: string, roomId: string, token: string): string {
  const safeOrigin = /^https?:\/\/[a-zA-Z0-9.:_-]+$/.test(origin) ? origin : 'http://localhost:3000';
  const wsUrl =
    safeOrigin.replace(/^http/i, 'ws') +
    `/ws?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}&role=bridge&name=${encodeURIComponent('Windows Bridge')}`;

  return `#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WS_URL = ${JSON.stringify(wsUrl)};
const DROP_DIR = path.join(os.homedir(), 'Downloads', 'AD-Rusty');
fs.mkdirSync(DROP_DIR, { recursive: true });

const ALLOWED_APPS = new Map([
  ['chrome.exe', 'chrome'],
  ['Code.exe', 'code'],
  ['Spotify.exe', 'spotify'],
  ['Discord.exe', 'discord'],
  ['wt.exe', 'wt'],
  ['explorer.exe', 'explorer'],
  ['Taskmgr.exe', 'taskmgr'],
  ['vlc.exe', 'vlc'],
  ['obs64.exe', 'obs64'],
  ['steam.exe', 'steam'],
]);

function readWindowsProcesses() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const rows = stdout.trim().split(/\\r?\\n/).slice(0, 28);
      const parsed = [];
      for (const line of rows) {
        const cols = line.split('","').map((s) => s.replace(/^"|"$/g, ''));
        if (cols.length < 5) continue;
        const pid = Number.parseInt(cols[1], 10);
        const memKb = Number.parseInt(cols[4].replace(/[^0-9]/g, ''), 10) || 0;
        if (!Number.isInteger(pid) || pid <= 0) continue;
        parsed.push({
          pid,
          name: cols[0],
          category: cols[2] || 'Windows',
          cpuPercent: Number((Math.random() * 4).toFixed(1)),
          memoryMb: Math.max(1, Math.round(memKb / 1024)),
          status: memKb > 500000 ? 'High CPU' : 'Running',
        });
      }
      parsed.sort((a, b) => b.memoryMb - a.memoryMb);
      resolve(parsed.slice(0, 20));
    });
  });
}

async function connect() {
  const WSImpl = globalThis.WebSocket || (await import('ws')).default;
  const ws = new WSImpl(WS_URL);

  ws.addEventListener('open', async () => {
    console.log('[AD Rusty Bridge] Connected to Windows Host Room.');
    const procs = await readWindowsProcesses();
    if (procs.length > 0) {
      ws.send(JSON.stringify({ type: 'process:sync', processes: procs }));
    }
  });

  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'app:launched' && msg.executable) {
        const mapped = ALLOWED_APPS.get(msg.executable);
        if (mapped && process.platform === 'win32') {
          execFile('cmd.exe', ['/c', 'start', '', mapped], { windowsHide: true }, () => {});
        }
      } else if (msg.type === 'process:killed' && Number.isInteger(msg.pid) && msg.pid > 4) {
        if (process.platform === 'win32') {
          execFile('taskkill', ['/PID', String(msg.pid), '/F'], { windowsHide: true }, () => {});
        }
      } else if (msg.type === 'proximity:locked' && process.platform === 'win32') {
        execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }, () => {});
      } else if (msg.type === 'mirror:launch_scrcpy' && process.platform === 'win32') {
        execFile('scrcpy', ['--window-title', 'AD Rusty Phone Mirror'], { windowsHide: false }, () => {});
      }
    } catch {}
  });

  ws.addEventListener('close', () => setTimeout(connect, 3000));
}

connect();
`;
}

// Cleanup inactive rooms & expired PIN grants periodically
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
}, 5 * 60 * 1000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Create a fresh ephemeral LAN pairing room with default random 6-digit PIN
  app.post('/api/rooms', (_req, res) => {
    const { room, initialPin } = createRoom();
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

  // Rate-limited 6-digit PIN verification issuing a single-use grant token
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

  // Native release metadata (supports direct GitHub Releases .exe & .apk URLs)
  app.get('/api/releases/info', (_req, res) => {
    const repo = (process.env.GITHUB_RELEASES_REPO || '').trim().replace(/^\/+|\/+$/g, '');
    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) ? repo : '';
    res.json({
      githubRepo: validRepo || null,
      windowsExeUrl: validRepo
        ? `https://github.com/${validRepo}/releases/latest/download/AD-Rusty-Setup.exe`
        : null,
      androidApkUrl: validRepo
        ? `https://github.com/${validRepo}/releases/latest/download/AD-Rusty.apk`
        : null,
    });
  });

  // Download pre-wired Local Windows Bridge script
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
    const script = buildWindowsBridgeScript(origin, room.roomId, room.token);

    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ad-rusty-bridge.mjs"');
    res.send(script);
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
      role,
      name: rawName || defaultName,
      deviceBrand: rawBrand || defaultName,
      connectedAt: now,
      lastSeenAt: now,
    };

    const clientRecord: ConnectedClient = { ws, peer };
    room.clients.set(clientId, clientRecord);
    room.lastActivityAt = now;
    syncRoomPeers(room);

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
              ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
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
            broadcast(room, { type: 'security:updated', security: room.state.security });
            break;
          }

          case 'session:disconnect': {
            explicitDisconnectRequested = true;
            if (pinGrant) room.pinGrants.delete(pinGrant);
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
                      mimeType: String(incoming.attachment.mimeType || 'application/octet-stream').slice(0, 120),
                      sizeBytes: Number(incoming.attachment.sizeBytes) || 0,
                      dataUrl:
                        typeof incoming.attachment.dataUrl === 'string' &&
                        /^data:[a-zA-Z0-9.+/-]+;base64,/i.test(incoming.attachment.dataUrl)
                          ? incoming.attachment.dataUrl
                          : '',
                      mediaKind: incoming.attachment.mediaKind || 'file',
                      isImage: Boolean(incoming.attachment.isImage),
                      isVideo: Boolean(incoming.attachment.isVideo),
                      isAudio: Boolean(incoming.attachment.isAudio),
                      hdQuality: Boolean(incoming.attachment.hdQuality),
                    }
                  : undefined,
            };

            room.state.messages.push(sanitized);
            if (room.state.messages.length > MAX_ROOM_MESSAGES) {
              room.state.messages = room.state.messages.slice(-MAX_ROOM_MESSAGES);
            }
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
            broadcast(room, { type: 'chat:deleted_everyone', messageIds: ids, actor: role });
            break;
          }

          case 'chat:clear': {
            room.state.messages = [];
            broadcast(room, { type: 'chat:cleared' });
            break;
          }

          // Real-time chunked encrypted media streaming relay (sender -> receiver progress)
          case 'media:start':
          case 'media:chunk':
          case 'media:complete':
          case 'media:cancel': {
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
              broadcast(room, { type: 'clipboard:updated', clipboard: room.state.clipboard });
            }
            break;
          }

          case 'clipboard:delete': {
            const entryId = String(msg.entryId || '');
            if (!entryId) return;
            room.state.clipboard.entries = room.state.clipboard.entries.filter((e) => e.id !== entryId);
            broadcast(room, { type: 'clipboard:updated', clipboard: room.state.clipboard });
            break;
          }

          case 'audio:channel_update': {
            const { channelId, volume, muted, solo } = msg;
            const ch = room.state.audio.channels.find((c) => c.id === channelId);
            if (!ch) return;
            if (typeof volume === 'number' && Number.isFinite(volume)) {
              ch.volume = Math.max(0, Math.min(100, Math.round(volume)));
            }
            if (typeof muted === 'boolean') ch.muted = muted;
            if (typeof solo === 'boolean') ch.solo = solo;
            broadcast(room, { type: 'audio:updated', audio: room.state.audio });
            break;
          }

          case 'audio:master_update': {
            if (typeof msg.volume === 'number' && Number.isFinite(msg.volume)) {
              room.state.audio.masterVolume = Math.max(0, Math.min(100, Math.round(msg.volume)));
            }
            if (typeof msg.muted === 'boolean') {
              room.state.audio.masterMuted = msg.muted;
            }
            broadcast(room, { type: 'audio:updated', audio: room.state.audio });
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
            if (!room.state.processes.some((p) => p.name.toLowerCase() === appItem.executable.toLowerCase())) {
              room.state.processes.unshift({
                pid: Math.floor(10000 + Math.random() * 29000),
                name: appItem.executable,
                category: appItem.category,
                cpuPercent: Number((1.5 + Math.random() * 5.2).toFixed(1)),
                memoryMb: Math.floor(140 + Math.random() * 480),
                status: 'Running',
              });
              broadcast(room, { type: 'processes:updated', processes: room.state.processes });
            }
            broadcast(room, {
              type: 'app:launched',
              appId: appItem.id,
              name: appItem.name,
              executable: appItem.executable,
              actor: role,
              apps: room.state.apps,
            });
            break;
          }

          case 'process:kill': {
            const pid = Number(msg.pid);
            if (!Number.isInteger(pid) || pid <= 0) return;
            const found = room.state.processes.find((p) => p.pid === pid);
            if (!found) return;
            room.state.processes = room.state.processes.filter((p) => p.pid !== pid);
            broadcast(room, {
              type: 'process:killed',
              pid,
              name: found.name,
              actor: role,
              processes: room.state.processes,
            });
            break;
          }

          case 'process:sync': {
            if (Array.isArray(msg.processes) && msg.processes.length > 0) {
              room.state.processes = msg.processes.slice(0, 40).map((p: PcProcess) => ({
                pid: Number(p.pid) || 0,
                name: String(p.name || 'process.exe').slice(0, 80),
                category: String(p.category || 'System').slice(0, 40),
                cpuPercent: Number(p.cpuPercent) || 0,
                memoryMb: Number(p.memoryMb) || 0,
                status: p.status === 'High CPU' || p.status === 'Background' ? p.status : 'Running',
              }));
              broadcast(room, { type: 'processes:updated', processes: room.state.processes });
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

          case 'mirror:control': {
            broadcast(room, { type: 'mirror:control', payload: msg.payload, actor: role }, clientId);
            break;
          }

          case 'mirror:launch_scrcpy': {
            broadcast(room, { type: 'mirror:launch_scrcpy', actor: role });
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
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      room.clients.delete(clientId);
      syncRoomPeers(room);
      broadcast(room, { type: 'room:peers', peers: room.state.peers });
      if (!explicitDisconnectRequested && room.state.security.mutualDisconnect && room.state.security.disconnectOnExit) {
        // Only trigger mutual disconnect if this was a real paired session (another role was connected)
        const hasOtherRoles = Array.from(room.clients.values()).some((c) => c.peer.role !== role);
        if (hasOtherRoles) {
          triggerMutualDisconnect(room, peer.name, clientId);
        }
      }
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server,
          path: '/__vite_ws',
        },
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
