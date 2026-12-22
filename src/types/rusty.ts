export type WorkspaceTabId =
  | 'connect'
  | 'drop'
  | 'touchpad'
  | 'audio'
  | 'apps'
  | 'processes'
  | 'pip'
  | 'mirror'
  | 'gallery'
  | 'lock';

export type PeerRole = 'pc' | 'mobile' | 'bridge';

export interface RoomPeer {
  id: string;
  role: PeerRole;
  name: string;
  connectedAt: number;
  lastSeenAt: number;
}

export interface ChatFileAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  isImage: boolean;
  isVideo: boolean;
}

export interface ChatMessage {
  id: string;
  senderRole: PeerRole;
  senderName: string;
  text: string;
  createdAt: number;
  attachment?: ChatFileAttachment;
  kind?: 'message' | 'clipboard' | 'file';
}

export interface ClipboardState {
  text: string;
  updatedBy: PeerRole | null;
  updatedAt: number;
}

export interface AudioChannel {
  id: string;
  name: string;
  processName: string;
  category: 'browser' | 'game' | 'music' | 'comms' | 'system';
  volume: number; // 0-100
  muted: boolean;
  solo?: boolean;
}

export interface AudioDevice {
  id: string;
  name: string;
  kind: 'output' | 'input';
  host: 'pc' | 'phone';
  transport: 'Bluetooth' | 'USB' | 'Analog' | 'HDMI' | 'Internal';
  batteryPercent?: number;
}

export interface AudioState {
  masterVolume: number;
  masterMuted: boolean;
  channels: AudioChannel[];
  devices: AudioDevice[];
  activePcOutputId: string;
  activePcInputId: string;
  activePhoneOutputId: string;
  activePhoneInputId: string;
}

export interface DesktopAppItem {
  id: string;
  name: string;
  category: 'Creative' | 'Dev' | 'Media' | 'Social' | 'Games' | 'System';
  executable: string;
  publisher: string;
  pinned: boolean;
  lastLaunchedAt?: number;
}

export interface PcProcess {
  pid: number;
  name: string;
  category: string;
  cpuPercent: number;
  memoryMb: number;
  status: 'Running' | 'Background' | 'High CPU';
}

export interface MacroItem {
  id: string;
  label: string;
  shortcut: string;
  category: 'Media' | 'Window' | 'App' | 'System';
  actionType: 'hotkey' | 'media' | 'launch';
}

export interface TouchpadEventPayload {
  kind: 'move' | 'click' | 'scroll' | 'media' | 'macro';
  dx?: number;
  dy?: number;
  button?: 'left' | 'right' | 'middle' | 'double';
  scrollY?: number;
  mediaAction?: 'play_pause' | 'next' | 'prev' | 'vol_up' | 'vol_down' | 'mute';
  macroId?: string;
  macroLabel?: string;
  shortcut?: string;
  timestamp: number;
}

export interface MirrorControlPayload {
  kind: 'tap' | 'nav';
  xRatio?: number;
  yRatio?: number;
  navAction?: 'back' | 'home' | 'recents' | 'power' | 'vol_up' | 'vol_down';
  timestamp: number;
}

export interface GalleryPhoto {
  id: string;
  name: string;
  url: string;
  sizeBytes: number;
  width: number;
  height: number;
  capturedAt: number;
  source: 'phone' | 'sample';
}

export interface ProximityState {
  enabled: boolean;
  locked: boolean;
  signalDbm: number; // e.g., -42 dBm (strong) to -92 dBm (far)
  thresholdDbm: number; // auto-lock threshold e.g., -78 dBm
  autoLockDelaySec: number;
  unlockRequestPending: boolean;
  lastUnlockMethod?: 'Biometric' | 'PIN' | 'Manual';
  lastChangedAt: number;
}

export interface RoomStateSnapshot {
  roomId: string;
  peers: RoomPeer[];
  messages: ChatMessage[];
  clipboard: ClipboardState;
  audio: AudioState;
  apps: DesktopAppItem[];
  processes: PcProcess[];
  macros: MacroItem[];
  gallery: GalleryPhoto[];
  proximity: ProximityState;
}

export interface ActivityToast {
  id: string;
  title: string;
  detail?: string;
  tone: 'accent' | 'neutral' | 'warning';
}

export type WebRtcChannel = 'pip' | 'mirror';

export interface WebRtcSignalPayload {
  channel: WebRtcChannel;
  signalType: 'offer' | 'answer' | 'ice' | 'stop' | 'request';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  senderRole: PeerRole;
  mediaTitle?: string;
}
