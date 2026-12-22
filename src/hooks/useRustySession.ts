import { useCallback, useEffect, useRef, useState } from 'react';
import { clearLocalMessages, loadLocalMessages, saveLocalMessage } from '../lib/localVault';
import type {
  ActivityToast,
  AudioChannel,
  ChatFileAttachment,
  ChatMessage,
  DesktopAppItem,
  GalleryPhoto,
  MacroItem,
  MirrorControlPayload,
  PeerRole,
  ProximityState,
  RoomStateSnapshot,
  TouchpadEventPayload,
  WebRtcSignalPayload,
  WorkspaceTabId,
} from '../types/rusty';

const SESSION_STORAGE_KEY = 'ad_rusty_host_room_v1';

interface StoredRoomCreds {
  roomId: string;
  token: string;
}

export type ConnectionPhase = 'initializing' | 'connected' | 'reconnecting' | 'error';

export function useRustySession(role: PeerRole, initialCreds?: StoredRoomCreds | null) {
  const [roomId, setRoomId] = useState<string>(initialCreds?.roomId || '');
  const [token, setToken] = useState<string>(initialCreds?.token || '');
  const [clientId, setClientId] = useState<string>('');
  const [phase, setPhase] = useState<ConnectionPhase>('initializing');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [state, setState] = useState<RoomStateSnapshot | null>(null);
  const [toasts, setToasts] = useState<ActivityToast[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const touchpadListenersRef = useRef<Set<(ev: TouchpadEventPayload) => void>>(new Set());
  const mirrorListenersRef = useRef<Set<(ev: MirrorControlPayload) => void>>(new Set());
  const webrtcListenersRef = useRef<Set<(ev: WebRtcSignalPayload) => void>>(new Set());

  const pushToast = useCallback((title: string, detail?: string, tone: ActivityToast['tone'] = 'neutral') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, detail, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const createFreshRoom = useCallback(async () => {
    setPhase('initializing');
    setErrorMsg('');
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (!res.ok) throw new Error('Unable to initialize local pairing room');
      const data = (await res.json()) as StoredRoomCreds;
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
      setRoomId(data.roomId);
      setToken(data.token);
      return data;
    } catch {
      setPhase('error');
      setErrorMsg('Could not reach the AD Rusty local relay.');
      return null;
    }
  }, []);

  // Bootstrap room credentials
  useEffect(() => {
    let cancelled = false;

    async function initCreds() {
      if (initialCreds?.roomId && initialCreds?.token) {
        try {
          const check = await fetch(
            `/api/rooms/${encodeURIComponent(initialCreds.roomId)}/verify?token=${encodeURIComponent(initialCreds.token)}`
          );
          if (check.ok) {
            if (!cancelled) {
              setRoomId(initialCreds.roomId.toUpperCase());
              setToken(initialCreds.token);
            }
            return;
          }
          if (!cancelled && role === 'mobile') {
            setPhase('error');
            setErrorMsg('This QR code session has expired. Scan the latest QR code on your PC.');
            return;
          }
        } catch {
          // Fall through
        }
      }

      if (role === 'pc') {
        const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as StoredRoomCreds;
            if (parsed.roomId && parsed.token) {
              const check = await fetch(
                `/api/rooms/${encodeURIComponent(parsed.roomId)}/verify?token=${encodeURIComponent(parsed.token)}`
              );
              if (check.ok) {
                if (!cancelled) {
                  setRoomId(parsed.roomId);
                  setToken(parsed.token);
                }
                return;
              }
            }
          } catch {
            // Create new room
          }
        }
        if (!cancelled) {
          await createFreshRoom();
        }
      }
    }

    initCreds();
    return () => {
      cancelled = true;
    };
  }, [role, initialCreds?.roomId, initialCreds?.token, createFreshRoom]);

  // Connect WebSocket once credentials exist
  useEffect(() => {
    if (!roomId || !token) return;

    let active = true;
    let attempts = 0;

    function connectSocket() {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const deviceName =
        role === 'mobile'
          ? /android/i.test(navigator.userAgent)
            ? 'Android Phone'
            : /iphone|ipad/i.test(navigator.userAgent)
              ? 'iPhone Companion'
              : 'Mobile Companion'
          : 'Windows PC';

      const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}&role=${role}&name=${encodeURIComponent(deviceName)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        attempts = 0;
        setPhase('connected');
        setErrorMsg('');
      };

      ws.onmessage = async (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(event.data));
          if (!msg || typeof msg.type !== 'string') return;

          switch (msg.type) {
            case 'room:init': {
              setClientId(msg.clientId || '');
              const serverState = msg.state as RoomStateSnapshot;
              const cachedMsgs = await loadLocalMessages();
              // Merge local IndexedDB history with active room messages idempotently
              const mergedMap = new Map<string, ChatMessage>();
              for (const m of cachedMsgs) mergedMap.set(m.id, m);
              for (const m of serverState.messages) mergedMap.set(m.id, m);
              const mergedMessages = Array.from(mergedMap.values()).sort(
                (a, b) => a.createdAt - b.createdAt
              );
              setState({ ...serverState, messages: mergedMessages });
              break;
            }
            case 'room:peers': {
              setState((prev) => (prev ? { ...prev, peers: msg.peers } : prev));
              break;
            }
            case 'chat:message': {
              const incoming = msg.message as ChatMessage;
              void saveLocalMessage(incoming);
              setState((prev) => {
                if (!prev) return prev;
                if (prev.messages.some((m) => m.id === incoming.id)) return prev;
                return { ...prev, messages: [...prev.messages, incoming] };
              });
              break;
            }
            case 'chat:cleared': {
              void clearLocalMessages();
              setState((prev) => (prev ? { ...prev, messages: [] } : prev));
              break;
            }
            case 'clipboard:updated': {
              setState((prev) => (prev ? { ...prev, clipboard: msg.clipboard } : prev));
              if (msg.clipboard?.updatedBy && msg.clipboard.updatedBy !== role) {
                pushToast('Clipboard synced', msg.clipboard.text.slice(0, 60), 'accent');
              }
              break;
            }
            case 'audio:updated': {
              setState((prev) => (prev ? { ...prev, audio: msg.audio } : prev));
              if (msg.switchedDevice && msg.actor !== role) {
                pushToast(
                  `${msg.switchedDevice.host === 'pc' ? 'PC' : 'Phone'} ${msg.switchedDevice.kind} switched`,
                  msg.switchedDevice.name,
                  'accent'
                );
              }
              break;
            }
            case 'apps:updated': {
              setState((prev) => (prev ? { ...prev, apps: msg.apps } : prev));
              break;
            }
            case 'app:launched': {
              setState((prev) => (prev ? { ...prev, apps: msg.apps } : prev));
              pushToast(`Launched ${msg.name}`, msg.executable, 'accent');
              break;
            }
            case 'processes:updated': {
              setState((prev) => (prev ? { ...prev, processes: msg.processes } : prev));
              break;
            }
            case 'process:killed': {
              setState((prev) => (prev ? { ...prev, processes: msg.processes } : prev));
              pushToast(`Ended ${msg.name}`, `PID ${msg.pid}`, 'warning');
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
            case 'mirror:control': {
              const payload = msg.payload as MirrorControlPayload;
              mirrorListenersRef.current.forEach((fn) => fn(payload));
              break;
            }
            case 'mirror:launch_scrcpy': {
              pushToast('Wireless scrcpy requested', 'Forwarded to Windows Bridge', 'accent');
              break;
            }
            case 'webrtc:signal': {
              const payload = msg.payload as WebRtcSignalPayload;
              webrtcListenersRef.current.forEach((fn) => fn(payload));
              break;
            }
            case 'gallery:updated': {
              setState((prev) => (prev ? { ...prev, gallery: msg.gallery } : prev));
              if (msg.addedId) {
                pushToast('Phone photo synced', 'Added to PC gallery', 'accent');
              }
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
              pushToast('PC Unlocked', `Approved via ${msg.proximity?.lastUnlockMethod || 'Phone'}`, 'accent');
              break;
            }
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onclose = (ev) => {
        if (!active) return;
        if (ev.code === 4001) {
          if (role === 'pc') {
            sessionStorage.removeItem(SESSION_STORAGE_KEY);
            void createFreshRoom();
          } else {
            setPhase('error');
            setErrorMsg('Session expired. Scan a fresh QR code from your PC.');
          }
          return;
        }
        setPhase('reconnecting');
        attempts += 1;
        const delay = Math.min(5000, 600 * attempts);
        reconnectTimerRef.current = window.setTimeout(connectSocket, delay);
      };
    }

    connectSocket();

    const pingInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 15000);

    return () => {
      active = false;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [roomId, token, role, createFreshRoom, pushToast]);

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const sendChatMessage = useCallback(
    (text: string, attachment?: ChatFileAttachment, kind: ChatMessage['kind'] = 'message') => {
      const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const message: ChatMessage = {
        id,
        senderRole: role,
        senderName: role === 'mobile' ? 'Phone' : 'Windows PC',
        text,
        createdAt: Date.now(),
        attachment,
        kind: attachment ? 'file' : kind,
      };
      void saveLocalMessage(message);
      setState((prev) =>
        prev && !prev.messages.some((m) => m.id === id)
          ? { ...prev, messages: [...prev.messages, message] }
          : prev
      );
      sendRaw({ type: 'chat:send', message });
    },
    [role, sendRaw]
  );

  const clearChat = useCallback(() => {
    void clearLocalMessages();
    setState((prev) => (prev ? { ...prev, messages: [] } : prev));
    sendRaw({ type: 'chat:clear' });
  }, [sendRaw]);

  const pushClipboard = useCallback(
    (text: string) => {
      setState((prev) =>
        prev ? { ...prev, clipboard: { text, updatedBy: role, updatedAt: Date.now() } } : prev
      );
      sendRaw({ type: 'clipboard:set', text });
      pushToast('Clipboard pushed', 'Synced across linked devices', 'accent');
    },
    [role, sendRaw, pushToast]
  );

  const updateAudioChannel = useCallback(
    (channelId: string, patch: Partial<Pick<AudioChannel, 'volume' | 'muted' | 'solo'>>) => {
      setState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          audio: {
            ...prev.audio,
            channels: prev.audio.channels.map((ch) =>
              ch.id === channelId ? { ...ch, ...patch } : ch
            ),
          },
        };
      });
      sendRaw({ type: 'audio:channel_update', channelId, ...patch });
    },
    [sendRaw]
  );

  const updateMasterAudio = useCallback(
    (patch: { volume?: number; muted?: boolean }) => {
      setState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          audio: {
            ...prev.audio,
            masterVolume: patch.volume ?? prev.audio.masterVolume,
            masterMuted: patch.muted ?? prev.audio.masterMuted,
          },
        };
      });
      sendRaw({ type: 'audio:master_update', ...patch });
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

  const togglePinApp = useCallback(
    (appId: string) => {
      setState((prev) =>
        prev
          ? {
              ...prev,
              apps: prev.apps.map((a) => (a.id === appId ? { ...a, pinned: !a.pinned } : a)),
            }
          : prev
      );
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

  const launchApp = useCallback(
    (appId: string) => {
      sendRaw({ type: 'app:launch', appId });
    },
    [sendRaw]
  );

  const killProcess = useCallback(
    (pid: number) => {
      setState((prev) =>
        prev ? { ...prev, processes: prev.processes.filter((p) => p.pid !== pid) } : prev
      );
      sendRaw({ type: 'process:kill', pid });
    },
    [sendRaw]
  );

  const addMacro = useCallback(
    (label: string, shortcut: string, category: MacroItem['category'] = 'System') => {
      const id = `mac-${Date.now().toString(36)}`;
      sendRaw({ type: 'macro:add', id, label, shortcut, category });
    },
    [sendRaw]
  );

  const deleteMacro = useCallback(
    (macroId: string) => {
      setState((prev) =>
        prev ? { ...prev, macros: prev.macros.filter((m) => m.id !== macroId) } : prev
      );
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

  const addGalleryPhoto = useCallback(
    (photo: GalleryPhoto) => {
      setState((prev) =>
        prev && !prev.gallery.some((g) => g.id === photo.id)
          ? { ...prev, gallery: [photo, ...prev.gallery] }
          : prev
      );
      sendRaw({ type: 'gallery:add', photo });
    },
    [sendRaw]
  );

  const removeGalleryPhoto = useCallback(
    (photoId: string) => {
      setState((prev) =>
        prev ? { ...prev, gallery: prev.gallery.filter((g) => g.id !== photoId) } : prev
      );
      sendRaw({ type: 'gallery:remove', photoId });
    },
    [sendRaw]
  );

  const updateProximity = useCallback(
    (patch: Partial<Pick<ProximityState, 'enabled' | 'thresholdDbm' | 'signalDbm' | 'autoLockDelaySec'>>) => {
      setState((prev) =>
        prev ? { ...prev, proximity: { ...prev.proximity, ...patch } } : prev
      );
      sendRaw({ type: 'proximity:update', ...patch });
    },
    [sendRaw]
  );

  const lockPc = useCallback(() => {
    setState((prev) =>
      prev ? { ...prev, proximity: { ...prev.proximity, locked: true } } : prev
    );
    sendRaw({ type: 'proximity:lock' });
  }, [sendRaw]);

  const requestUnlock = useCallback(() => {
    setState((prev) =>
      prev
        ? { ...prev, proximity: { ...prev.proximity, unlockRequestPending: true } }
        : prev
    );
    sendRaw({ type: 'proximity:request_unlock' });
  }, [sendRaw]);

  const approveUnlock = useCallback(
    (method: 'Biometric' | 'PIN' | 'Manual') => {
      setState((prev) =>
        prev
          ? {
              ...prev,
              proximity: {
                ...prev.proximity,
                locked: false,
                unlockRequestPending: false,
                lastUnlockMethod: method,
              },
            }
          : prev
      );
      sendRaw({ type: 'proximity:approve_unlock', method });
    },
    [sendRaw]
  );

  const subscribeTouchpad = useCallback((fn: (ev: TouchpadEventPayload) => void) => {
    touchpadListenersRef.current.add(fn);
    return () => {
      touchpadListenersRef.current.delete(fn);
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

  const buildPairingUrl = useCallback(
    (tab?: WorkspaceTabId | 'all') => {
      if (!roomId || !token) return window.location.origin;
      const url = new URL(window.location.origin);
      url.searchParams.set('mode', 'mobile');
      url.searchParams.set('room', roomId);
      url.searchParams.set('token', token);
      if (tab && tab !== 'all') {
        url.searchParams.set('tab', tab);
      }
      return url.toString();
    },
    [roomId, token]
  );

  const bridgeDownloadUrl =
    roomId && token
      ? `/api/bridge/download?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`
      : '#';

  const desktopLauncherUrl =
    roomId && token
      ? `/api/downloads/desktop-launcher?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`
      : '#';

  const androidPackUrl =
    roomId && token
      ? `/api/downloads/android-pack?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`
      : '#';

  return {
    roomId,
    token,
    clientId,
    phase,
    errorMsg,
    state,
    toasts,
    pushToast,
    regenerateRoom: createFreshRoom,
    buildPairingUrl,
    bridgeDownloadUrl,
    desktopLauncherUrl,
    androidPackUrl,
    sendChatMessage,
    clearChat,
    pushClipboard,
    updateAudioChannel,
    updateMasterAudio,
    selectAudioDevice,
    togglePinApp,
    addCustomApp,
    launchApp,
    killProcess,
    addMacro,
    deleteMacro,
    sendTouchpadEvent,
    sendMirrorControl,
    triggerNativeScrcpy,
    sendWebRtcSignal,
    addGalleryPhoto,
    removeGalleryPhoto,
    updateProximity,
    lockPc,
    requestUnlock,
    approveUnlock,
    subscribeTouchpad,
    subscribeMirrorControl,
    subscribeWebRtc,
  };
}

export type RustySessionApi = ReturnType<typeof useRustySession>;
