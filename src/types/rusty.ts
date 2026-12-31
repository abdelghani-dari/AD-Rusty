export type WorkspaceTabId =
  | 'connect'
  | 'drop'
  | 'clipboard'
  | 'handoff'
  | 'otp'
  | 'touchpad'
  | 'keyboard'
  | 'audio'
  | 'apps'
  | 'processes'
  | 'pip'
  | 'mirror'
  | 'gallery'
  | 'network'
  | 'boost'
  | 'koora'
  | 'lock'
  | 'settings';

export type PeerRole = 'pc' | 'mobile' | 'bridge';

export type MediaKind = 'image' | 'video' | 'audio' | 'file';

export interface EncryptedEnvelope {
  v: 1;
  iv: string;
  ct: string;
  mode: 'ecdh' | 'room' | 'pair';
}

export interface RoomPeer {
  id: string;
  deviceUid?: string;
  role: PeerRole;
  name: string;
  deviceBrand?: string;
  connectedAt: number;
  lastSeenAt: number;
}

export interface ChatFileAttachment {
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  url?: string;
  fileId?: string;
  mediaKind: MediaKind;
  isImage: boolean;
  isVideo: boolean;
  isAudio?: boolean;
  hdQuality?: boolean;
  width?: number;
  height?: number;
}

export interface ChatReplyPreview {
  messageId: string;
  senderRole: PeerRole;
  senderName: string;
  text: string;
  mediaKind?: MediaKind;
}

export interface ChatMessage {
  id: string;
  senderRole: PeerRole;
  senderName: string;
  text: string;
  createdAt: number;
  attachment?: ChatFileAttachment;
  replyTo?: ChatReplyPreview;
  kind?: 'message' | 'clipboard' | 'file';
  starred?: boolean;
  encrypted?: boolean;
  envelope?: EncryptedEnvelope;
}

export interface MediaTransferProgress {
  transferId: string;
  senderRole: PeerRole;
  senderName: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  mediaKind: MediaKind;
  receivedChunks: number;
  totalChunks: number;
  percent: number;
  direction: 'sending' | 'receiving';
  startedAt: number;
  replyTo?: ChatReplyPreview;
  hdQuality?: boolean;
  width?: number;
  height?: number;
}

export interface ClipboardEntry {
  id: string;
  text: string;
  contentHash?: string;
  sourceRole: 'pc' | 'mobile';
  deviceName: string;
  createdAt: number;
  encrypted?: boolean;
  envelope?: EncryptedEnvelope;
}

export interface ClipboardState {
  text: string;
  updatedBy: PeerRole | null;
  updatedAt: number;
  liveSyncEnabled: boolean;
  entries: ClipboardEntry[];
}

export interface SecuritySettingsState {
  requirePin: boolean;
  disconnectOnExit: boolean;
  mutualDisconnect: boolean;
  pinConfigured: boolean;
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
  transport: 'Bluetooth' | 'USB' | 'Analog' | 'HDMI' | 'Internal' | 'Virtual';
  batteryPercent?: number;
}

export interface AudioState {
  masterVolume: number;
  masterMuted: boolean;
  micMuted?: boolean;
  brightness?: number;
  pcBluetoothEnabled?: boolean;
  phoneBluetoothEnabled?: boolean;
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
  appId?: string;
  iconDataUrl?: string;
  isRunning?: boolean;
  lastLaunchedAt?: number;
}

export interface PcProcess {
  pid: number;
  name: string;
  windowTitle?: string;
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
  mediaAction?: 'play_pause' | 'next' | 'prev' | 'vol_up' | 'vol_down' | 'mute' | 'mic_mute';
  macroId?: string;
  macroLabel?: string;
  shortcut?: string;
  timestamp: number;
}

export interface KeyboardEventPayload {
  direction: 'to-pc' | 'to-phone';
  action: 'text' | 'key' | 'combo' | 'backspace';
  text?: string;
  key?: string;
  modifiers?: {
    ctrl?: boolean;
    alt?: boolean;
    shift?: boolean;
    meta?: boolean;
  };
  deleteCount?: number;
  directUnicode?: boolean;
  timestamp: number;
}

export interface PcUnlockStatus {
  helperInstalled: boolean;
  passwordConfigured: boolean;
  supported: boolean;
  lastMessage?: string;
}

export interface MirrorControlPayload {
  kind: 'tap' | 'move' | 'click' | 'scroll' | 'nav' | 'swipe';
  xRatio?: number;
  yRatio?: number;
  endXRatio?: number;
  endYRatio?: number;
  durationMs?: number;
  dx?: number;
  dy?: number;
  button?: 'left' | 'right' | 'double';
  scrollY?: number;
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
  source: 'phone' | 'pc' | 'sample';
  deviceSource: 'phone' | 'pc';
  folder: string;
}

export interface ProximityState {
  enabled: boolean;
  locked: boolean;
  phoneLocked?: boolean;
  signalDbm: number;
  thresholdDbm: number;
  autoLockDelaySec: number;
  unlockRequestPending: boolean;
  lastUnlockMethod?: 'Biometric' | 'PIN' | 'Manual';
  lastChangedAt: number;
}

export type HandoffKind = 'youtube' | 'maps' | 'article' | 'pdf' | 'file' | 'link';

export interface HandoffItem {
  id: string;
  url: string;
  title: string;
  kind: HandoffKind;
  timestampSec?: number;
  sourceRole: 'pc' | 'mobile';
  targetRole: 'pc' | 'mobile';
  deviceName: string;
  autoOpen: boolean;
  createdAt: number;
}

export interface OtpMirrorItem {
  id: string;
  code?: string;
  sender: string;
  appName: string;
  body: string;
  sourceRole: 'pc' | 'mobile';
  autoCopied?: boolean;
  createdAt: number;
  expiresAt?: number;
}

export interface NetworkDeviceControl {
  ip: string;
  mac: string;
  blocked: boolean;
  speedLimitPercent: number; // 0 = cut, 1..99 = limited %, 100 = unlimited
  updatedAt: number;
}

export interface PeerDeviceTelemetry {
  role: 'pc' | 'mobile';
  deviceName: string;
  manufacturer?: string;
  platform?: 'android' | 'windows' | 'web' | 'other';
  batteryPercent: number | null;
  charging: boolean;
  storageUsedGb: number | null;
  storageTotalGb: number | null;
  networkType: string;
  networkLabel: string;
  signalQuality: 'Excellent' | 'Good' | 'Fair' | 'Weak' | 'Unknown';
  pingMs?: number | null;
  wifiEnabled?: boolean;
  bluetoothEnabled?: boolean;
  airplaneMode?: boolean;
  powerSaverOn?: boolean;
  torchOn: boolean;
  torchAvailable: boolean;
  dndOn: boolean;
  dndAccessGranted?: boolean;
  accessibilityEnabled?: boolean;
  ringerMode: 'normal' | 'vibrate' | 'silent';
  ringing: boolean;
  brightness?: number | null;
  lastControlResult?: DeviceControlResult | null;
  volumes: {
    media: number;
    ring: number;
    notification: number;
    alarm: number;
    master?: number;
    muted?: boolean;
  };
  appVersion?: string;
  updatedAt: number;
}

export interface DeviceControlResult {
  action: DeviceControlAction;
  targetRole: 'pc' | 'mobile';
  ok: boolean;
  pending?: boolean;
  reason?: string;
  permissionNeeded?: 'dnd' | 'accessibility' | null;
  timestamp: number;
}

export type DeviceControlAction =
  | 'toggle_torch'
  | 'set_torch'
  | 'set_dnd'
  | 'set_ringer'
  | 'set_volume'
  | 'ring_device'
  | 'stop_ring'
  | 'lock_device'
  | 'sleep_device'
  | 'set_brightness'
  | 'toggle_wifi'
  | 'toggle_bluetooth'
  | 'toggle_airplane'
  | 'toggle_power_saver'
  | 'open_permission_settings'
  | 'request_state';

export interface DeviceControlCommand {
  targetRole: 'pc' | 'mobile';
  action: DeviceControlAction;
  channel?: 'media' | 'ring' | 'notification' | 'alarm' | 'master';
  value?: number;
  enabled?: boolean;
  mode?: 'normal' | 'vibrate' | 'silent';
  permission?: 'dnd' | 'accessibility';
  timestamp: number;
}

export interface RoomStateSnapshot {
  roomId: string;
  pairId?: string;
  peers: RoomPeer[];
  messages: ChatMessage[];
  clipboard: ClipboardState;
  security: SecuritySettingsState;
  audio: AudioState;
  apps: DesktopAppItem[];
  processes: PcProcess[];
  macros: MacroItem[];
  gallery: GalleryPhoto[];
  proximity: ProximityState;
  handoffs?: HandoffItem[];
  otpFeed?: OtpMirrorItem[];
  networkControls?: Record<string, NetworkDeviceControl>;
  deviceTelemetry?: Partial<Record<'pc' | 'mobile', PeerDeviceTelemetry>>;
  allowRemoteUninstall?: boolean;
}

export interface ActivityToast {
  id: string;
  title: string;
  detail?: string;
  tone: 'accent' | 'neutral' | 'warning';
}

export type WebRtcChannel = 'pip' | 'mirror' | 'audio_relay';

export interface WebRtcSignalPayload {
  channel: WebRtcChannel;
  signalType:
    | 'offer'
    | 'answer'
    | 'ice'
    | 'stop'
    | 'request'
    | 'frame'
    | 'cast-start'
    | 'request-phone-mirror'
    | 'request-screen'
    | 'request-declined'
    | 'quality';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  frame?: string;
  senderRole: PeerRole;
  mediaTitle?: string;
  appName?: string;
  windowTitle?: string;
  qualityPreset?: 'smooth' | 'balanced' | 'crisp';
}

export interface RemoteFileEntry {
  path: string;
  name: string;
  kind: 'file' | 'directory';
  sizeBytes: number;
  mimeType: string;
  lastModified: number;
  mediaKind: MediaKind;
  parentPath: string;
}

export interface RemoteFilesSignal {
  action:
    | 'access_request'
    | 'access_granted'
    | 'access_denied'
    | 'access_revoked'
    | 'list_req'
    | 'list_res'
    | 'file_req'
    | 'file_res';
  fromRole: PeerRole;
  fromName?: string;
  targetRole: PeerRole;
  requestId?: string;
  rootName?: string;
  dirPath?: string;
  filePath?: string;
  entries?: RemoteFileEntry[];
  totalCount?: number;
  dataUrl?: string;
  thumbnail?: boolean;
  preview?: boolean;
  hd?: boolean;
  mimeType?: string;
  fileName?: string;
  error?: string;
}
