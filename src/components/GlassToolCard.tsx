import React, { useState } from 'react';
import {
  Activity,
  Clipboard,
  Fingerprint,
  FolderOpen,
  Gauge,
  Keyboard,
  KeyRound,
  LayoutGrid,
  PictureInPicture2,
  Pointer,
  Settings,
  Smartphone,
  Tv,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { MessagesChatIcon, TabCountBadge, TabDotBadge } from './CustomIcons';
import { useAppPreferences } from '../hooks/useAppPreferences';
import { FluentIcon, type FluentIconId } from './FluentIllustrations';

export type ToolCardId = Exclude<WorkspaceTabId, 'connect'>;
export type ResizeEdge = 'top' | 'right' | 'bottom' | 'left';

export interface ToolCardSpec {
  id: ToolCardId;
  label: string;
  subtitle: string;
  artwork: string;
  artworkPosition?: string;
  glassGradient: string;
  ambientOrb: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}

export const TOOL_CARD_SPECS: Record<ToolCardId, ToolCardSpec> = {
  drop: {
    id: 'drop',
    label: 'Messages',
    subtitle: 'Encrypted chat & media',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#EA580C]/26 via-[#31160D]/72 to-[#101016]/94',
    ambientOrb: 'bg-[#EA580C]/24',
    icon: MessagesChatIcon,
  },
  mirror: {
    id: 'mirror',
    label: 'Mirror',
    subtitle: 'Live screen & rotate',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#4F46E5]/24 via-[#1A1C3C]/72 to-[#0F1118]/94',
    ambientOrb: 'bg-[#6366F1]/22',
    icon: Smartphone,
  },
  clipboard: {
    id: 'clipboard',
    label: 'Clipboard',
    subtitle: 'Live paste sync',
    artwork: '/src/assets/images/art_clipboard_sync_1797972793591.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#0D9488]/24 via-[#103237]/72 to-[#0E1318]/94',
    ambientOrb: 'bg-[#14B8A6]/22',
    icon: Clipboard,
  },
  touchpad: {
    id: 'touchpad',
    label: 'Touchpad',
    subtitle: 'Wireless mouse & keys',
    artwork: '/src/assets/images/art_touchpad_deck_1797972792592.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#D97706]/24 via-[#2B1F14]/72 to-[#111117]/94',
    ambientOrb: 'bg-[#F59E0B]/22',
    icon: Pointer,
  },
  keyboard: {
    id: 'keyboard',
    label: 'Keyboard',
    subtitle: 'Two-way live typing',
    artwork: '/src/assets/images/art_touchpad_deck_1797972792592.jpg',
    artworkPosition: 'object-left',
    glassGradient: 'from-[#EA580C]/24 via-[#261A14]/72 to-[#101118]/94',
    ambientOrb: 'bg-[#FB923C]/22',
    icon: Keyboard,
  },
  audio: {
    id: 'audio',
    label: 'Audio',
    subtitle: 'Per-app volume mix',
    artwork: '/src/assets/images/art_audio_waves_1797972793110.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#059669]/24 via-[#0D2E28]/72 to-[#0E1416]/94',
    ambientOrb: 'bg-[#10B981]/22',
    icon: Volume2,
  },
  gallery: {
    id: 'gallery',
    label: 'Files & Gallery',
    subtitle: 'Remote folders & roll',
    artwork: '/src/assets/images/art_gallery_frames_1797972794625.jpg',
    artworkPosition: 'object-top',
    glassGradient: 'from-[#0284C7]/24 via-[#112B44]/72 to-[#0F131C]/94',
    ambientOrb: 'bg-[#38BDF8]/22',
    icon: FolderOpen,
  },
  apps: {
    id: 'apps',
    label: 'Apps',
    subtitle: 'Launch PC shortcuts',
    artwork: '/src/assets/images/art_apps_launcher_1797975144043.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#C2410C]/24 via-[#2A1812]/72 to-[#121218]/94',
    ambientOrb: 'bg-[#F97316]/22',
    icon: LayoutGrid,
  },
  processes: {
    id: 'processes',
    label: 'Processes',
    subtitle: 'Running PC apps',
    artwork: '/src/assets/images/art_processes_pulse_1797975145665.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#BE123C]/22 via-[#2B151F]/72 to-[#121118]/94',
    ambientOrb: 'bg-[#F43F5E]/20',
    icon: Activity,
  },
  pip: {
    id: 'pip',
    label: 'Video PiP',
    subtitle: 'Floating PC video',
    artwork: '/src/assets/images/art_video_pip_1797975146479.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#6D28D9]/24 via-[#211738]/72 to-[#11111B]/94',
    ambientOrb: 'bg-[#8B5CF6]/22',
    icon: PictureInPicture2,
  },
  lock: {
    id: 'lock',
    label: 'Lock',
    subtitle: 'Auto proximity lock',
    artwork: '/src/assets/images/art_proximity_lock_1797975146680.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#B45309]/22 via-[#251B12]/72 to-[#121117]/94',
    ambientOrb: 'bg-[#D97706]/20',
    icon: Fingerprint,
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Themes, PIN & sync',
    artwork: '/src/assets/images/art_settings_dials_1797975147031.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#475569]/24 via-[#1C212E]/72 to-[#101218]/94',
    ambientOrb: 'bg-[#94A3B8]/18',
    icon: Settings,
  },
  network: {
    id: 'network',
    label: 'Wi-Fi Monitor',
    subtitle: 'Speed test & LAN devices',
    artwork: '/src/assets/images/art_settings_dials_1797975147031.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#EA580C]/24 via-[#241610]/74 to-[#101016]/94',
    ambientOrb: 'bg-[#FF9442]/22',
    icon: Wifi,
  },
  handoff: {
    id: 'handoff',
    label: 'Handoff',
    subtitle: 'Instant link continuation',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#F97316]/24 via-[#2C1810]/74 to-[#101016]/94',
    ambientOrb: 'bg-[#FB923C]/22',
    icon: Zap,
  },
  otp: {
    id: 'otp',
    label: 'OTP & 2FA',
    subtitle: 'Auto-paste codes & alerts',
    artwork: '/src/assets/images/art_proximity_lock_1797975146680.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#10B981]/24 via-[#102B24]/74 to-[#0F1316]/94',
    ambientOrb: 'bg-[#34D399]/22',
    icon: KeyRound,
  },
  koora: {
    id: 'koora',
    label: 'Koora Live',
    subtitle: 'Arryadia, 2M & live sports',
    artwork: '/src/assets/images/art_koora_live_1798395984143.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#10B981]/24 via-[#0F241D]/74 to-[#0D1116]/94',
    ambientOrb: 'bg-[#10B981]/22',
    icon: Tv,
  },
  boost: {
    id: 'boost',
    label: 'Boost & Clean',
    subtitle: 'Deep cache, RAM & speed boost',
    artwork: '/src/assets/images/art_settings_dials_1797975147031.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#EA580C]/28 via-[#26140D]/76 to-[#0E1016]/95',
    ambientOrb: 'bg-[#FF7A2F]/26',
    icon: Gauge,
  },
};

export const ORDERED_TOOL_IDS: ToolCardId[] = [
  'drop',
  'mirror',
  'koora',
  'boost',
  'clipboard',
  'handoff',
  'otp',
  'touchpad',
  'keyboard',
  'audio',
  'gallery',
  'apps',
  'processes',
  'pip',
  'network',
  'lock',
  'settings',
];

/**
 * Ultra-low-opacity ambient dark depth + subtle micro-dot surface finish.
 */
export const AmbientGlowBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <div className="absolute inset-0 ambient-dark-depth" />
    <div className="absolute inset-0 subtle-canvas-texture" />
  </div>
);

interface GlassToolCardProps {
  toolId: ToolCardId;
  variant: 'tall' | 'compact' | 'wide' | 'grid' | 'list';
  onClick?: () => void;
  onSelectTool?: (toolId: ToolCardId) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  className?: string;
  badgeCount?: number;
  showBadgeDot?: boolean;
  editMode?: boolean;
  isSelectedInEdit?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  onStartResize?: (edge: ResizeEdge, e: React.PointerEvent<HTMLDivElement>) => void;
}

/**
 * Neutral frosted-glass icon badge: crisp white icon on subtle neutral frosted surface,
 * with optional floating notification count (99+) or gradient orange dot badge.
 */
const FrostedIconGlyph: React.FC<{
  toolId: ToolCardId;
  Icon: React.FC<{ className?: string; strokeWidth?: number }>;
  size?: 'sm' | 'md';
  badgeCount?: number;
  showBadgeDot?: boolean;
  illustrationMode?: boolean;
  isLightTheme?: boolean;
}> = ({
  toolId,
  Icon,
  size = 'sm',
  badgeCount,
  showBadgeDot,
  illustrationMode = false,
  isLightTheme = false,
}) => (
  <span
    className={`relative flex items-center justify-center shrink-0 ${
      illustrationMode
        ? size === 'md'
          ? 'w-12 h-12'
          : 'w-11 h-11'
        : size === 'md'
          ? `w-10 h-10 rounded-[12px] backdrop-blur-md ${
              isLightTheme
                ? 'bg-slate-900/[0.08] text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
                : 'bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
            }`
          : `w-9 h-9 rounded-[11px] backdrop-blur-md ${
              isLightTheme
                ? 'bg-slate-900/[0.08] text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
                : 'bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
            }`
    }`}
  >
    {illustrationMode ? (
      <FluentIcon id={toolId as FluentIconId} size={size === 'md' ? 40 : 36} />
    ) : (
      <Icon className={size === 'md' ? 'w-[19px] h-[19px]' : 'w-[17px] h-[17px]'} strokeWidth={1.9} />
    )}
    {typeof badgeCount === 'number' && badgeCount > 0 ? (
      <TabCountBadge count={badgeCount} cutoutColor={isLightTheme ? '#F1F5F9' : '#12131B'} />
    ) : showBadgeDot ? (
      <TabDotBadge show cutoutColor={isLightTheme ? '#F1F5F9' : '#12131B'} />
    ) : null}
  </span>
);

const GlassToolCardInner: React.FC<GlassToolCardProps> = ({
  toolId,
  variant,
  onClick,
  onSelectTool,
  onContextMenu,
  className = '',
  badgeCount,
  showBadgeDot,
  editMode = false,
  isSelectedInEdit = false,
  isDragging = false,
  isDropTarget = false,
  onStartResize,
}) => {
  const spec = TOOL_CARD_SPECS[toolId];
  const Icon = spec.icon;
  const [imgFailed, setImgFailed] = useState(false);
  const { hideCardDescriptions, illustrationMode, accentColor, appTheme } = useAppPreferences();
  const isBlueAccent = accentColor === 'blue';
  const isLightTheme = appTheme === 'light';
  const isEmberTheme = appTheme === 'ember';
  const isSlateTheme = appTheme === 'slate';
  const showArtwork = Boolean(spec.artwork && !imgFailed);
  const showDesc = !hideCardDescriptions;

  const isWarmArtTool =
    toolId === 'drop' ||
    toolId === 'keyboard' ||
    toolId === 'apps' ||
    toolId === 'network' ||
    toolId === 'handoff' ||
    toolId === 'boost' ||
    toolId === 'touchpad' ||
    toolId === 'lock' ||
    toolId === 'koora';

  const effectiveGradient = isLightTheme
    ? isBlueAccent
      ? 'from-[#E6EEFB]/92 via-[#EEF3FA]/88 to-[#F7F9FC]/96'
      : 'from-[#FBF0E8]/92 via-[#F7F3EF]/88 to-[#F8F9FB]/96'
    : isEmberTheme
      ? isBlueAccent
        ? 'from-[#2A2338]/40 via-[#1C1414]/80 to-[#110C0B]/96'
        : 'from-[#6B2D14]/38 via-[#26140E]/80 to-[#110B09]/96'
      : isSlateTheme
        ? isBlueAccent
          ? 'from-[#294070]/42 via-[#131D30]/82 to-[#0C121D]/96'
          : 'from-[#4E2E20]/34 via-[#151D2B]/82 to-[#0C121D]/96'
        : isBlueAccent && isWarmArtTool
          ? 'from-[#2A3A63]/36 via-[#141A2B]/80 to-[#0D1018]/95'
          : spec.glassGradient;

  const effectiveOrb = isLightTheme
    ? isBlueAccent
      ? 'bg-blue-400/20'
      : 'bg-orange-400/20'
    : isBlueAccent && isWarmArtTool
      ? 'bg-[var(--accent-soft)]'
      : spec.ambientOrb;

  const artToneClass = isLightTheme
    ? isBlueAccent
      ? isWarmArtTool
        ? 'hue-rotate-[195deg] saturate-[0.68] brightness-[1.16] contrast-[0.94]'
        : 'saturate-[0.78] brightness-[1.14] contrast-[0.94]'
      : 'saturate-[0.9] brightness-[1.12] contrast-[0.94]'
    : isEmberTheme
      ? isBlueAccent
        ? isWarmArtTool
          ? 'hue-rotate-[175deg] saturate-[0.75] brightness-[0.92]'
          : 'sepia-[0.14] saturate-[0.9] brightness-[0.94]'
        : 'sepia-[0.26] saturate-[1.08] brightness-[0.94]'
      : isSlateTheme
        ? isBlueAccent
          ? isWarmArtTool
            ? 'hue-rotate-[195deg] saturate-[0.78] brightness-[0.96]'
            : 'saturate-[0.88] brightness-[0.96]'
          : 'saturate-[0.92] brightness-[0.95]'
        : isBlueAccent && isWarmArtTool
          ? 'hue-rotate-[195deg] saturate-[0.74]'
          : '';

  const scrimBottomClass = isLightTheme
    ? 'from-[#F5F7FB]/92 via-[#F5F7FB]/48 to-[#F5F7FB]/22'
    : isEmberTheme
      ? 'from-[#120B09]/92 via-[#150D0A]/36 to-[#120B09]/20'
      : isSlateTheme
        ? 'from-[#0B111C]/92 via-[#0E1624]/34 to-[#0B111C]/18'
        : 'from-[#090A10]/92 via-[#090A10]/28 to-[#090A10]/18';

  const scrimLeftClass = isLightTheme
    ? 'from-[#F6F8FC]/92 via-[#F6F8FC]/56 to-transparent'
    : isEmberTheme
      ? 'from-[#140C0A]/90 via-[#160E0B]/50 to-transparent'
      : isSlateTheme
        ? 'from-[#0D1320]/90 via-[#0F1726]/48 to-transparent'
        : 'from-[#0E0F15]/88 via-[#0E0F15]/48 to-transparent';

  const titleTextClass = isLightTheme ? 'text-slate-900' : 'text-white';
  const subtitleTextClass = isLightTheme ? 'text-slate-600' : 'text-white/62';
  const artOpacityTall = isLightTheme
    ? 'opacity-[0.42] group-hover:opacity-[0.54]'
    : 'opacity-[0.62] group-hover:opacity-[0.75]';
  const artOpacityWide = isLightTheme
    ? 'opacity-[0.44] group-hover:opacity-[0.56]'
    : 'opacity-[0.68] group-hover:opacity-[0.8]';
  const artOpacityCompact = isLightTheme
    ? 'opacity-[0.38] group-hover:opacity-[0.5]'
    : 'opacity-[0.58] group-hover:opacity-[0.72]';
  const triggerActivate = () => {
    if (onSelectTool) onSelectTool(toolId);
    else onClick?.();
  };

  const editOuterClass = editMode
    ? isDragging
      ? 'scale-[1.03] shadow-[0_22px_46px_rgba(0,0,0,0.68)] z-40'
      : isDropTarget
        ? 'opacity-85 scale-[0.985]'
        : ''
    : '';

  const renderEditHandles = () => {
    if (!editMode || !isSelectedInEdit) return null;
    const showHandles = Boolean(onStartResize);
    return (
      <>
        {/* Inset selection outline ONLY on the currently selected card */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[3px] rounded-[12.5px] ring-[1.5px] ring-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.3)] transition-all duration-150 z-20"
        />

        {showHandles && onStartResize && (
          <>
            {/* Top-edge handle seated dead-center ON the top outline stroke */}
            <div
              role="presentation"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartResize('top', e);
              }}
              className="absolute top-[3px] left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 h-11 w-16 flex items-center justify-center touch-none cursor-ns-resize"
            >
              <span className="h-[3.5px] w-8 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.85)]" />
            </div>

            {/* Bottom-edge handle seated dead-center ON the bottom outline stroke */}
            <div
              role="presentation"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartResize('bottom', e);
              }}
              className="absolute bottom-[3px] left-1/2 -translate-x-1/2 translate-y-1/2 z-30 h-11 w-16 flex items-center justify-center touch-none cursor-ns-resize"
            >
              <span className="h-[3.5px] w-8 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.85)]" />
            </div>

            {/* Left-edge handle seated dead-center ON the left outline stroke */}
            <div
              role="presentation"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartResize('left', e);
              }}
              className="absolute top-1/2 left-[3px] -translate-x-1/2 -translate-y-1/2 z-30 w-11 h-16 flex items-center justify-center touch-none cursor-ew-resize"
            >
              <span className="w-[3.5px] h-8 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.85)]" />
            </div>

            {/* Right-edge handle seated dead-center ON the right outline stroke */}
            <div
              role="presentation"
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartResize('right', e);
              }}
              className="absolute top-1/2 right-[3px] translate-x-1/2 -translate-y-1/2 z-30 w-11 h-16 flex items-center justify-center touch-none cursor-ew-resize"
            >
              <span className="w-[3.5px] h-8 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.85)]" />
            </div>
          </>
        )}
      </>
    );
  };

  const innerCard = (() => {
    if (variant === 'tall') {
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!editMode) triggerActivate();
          }}
          onKeyDown={(e) => {
            if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              triggerActivate();
            }
          }}
          className={`group relative w-full h-full overflow-hidden rounded-[15px] glass-bento-card bg-gradient-to-br ${effectiveGradient} p-3.5 flex flex-col justify-between text-left focus-visible:outline-none`}
        >
          {showArtwork ? (
            <>
              <img
                src={spec.artwork}
                alt={spec.label}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`bento-art-motion absolute inset-0 w-full h-full object-cover ${spec.artworkPosition || 'object-center'} ${artToneClass} ${artOpacityTall} transition-opacity duration-300`}
              />
              <div className={`absolute inset-0 bg-gradient-to-t ${scrimBottomClass}`} />
            </>
          ) : (
            <div className={`absolute -bottom-8 -right-8 w-28 h-28 rounded-full blur-2xl ${effectiveOrb}`} />
          )}

          <div className="relative z-10 flex items-center justify-between">
            <FrostedIconGlyph toolId={toolId} Icon={Icon} size="md" badgeCount={badgeCount} showBadgeDot={showBadgeDot} illustrationMode={illustrationMode} isLightTheme={isLightTheme} />
          </div>

          <div className="relative z-10 min-w-0 pt-2">
            <p className={`font-display text-[15px] font-semibold ${titleTextClass} tracking-tight leading-snug truncate`}>
              {spec.label}
            </p>
            {showDesc && (
              <p className={`text-[11px] ${subtitleTextClass} leading-tight mt-0.5 truncate`}>
                {spec.subtitle}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (variant === 'wide') {
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!editMode) triggerActivate();
          }}
          onKeyDown={(e) => {
            if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              triggerActivate();
            }
          }}
          className={`group relative w-full h-full overflow-hidden rounded-[15px] glass-bento-card bg-gradient-to-r ${effectiveGradient} px-3.5 py-3 flex items-center justify-between gap-3 text-left focus-visible:outline-none`}
        >
          {showArtwork ? (
            <>
              <img
                src={spec.artwork}
                alt={spec.label}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`bento-art-motion absolute inset-y-0 right-0 w-[68%] h-full object-cover object-right art-fade-right ${artToneClass} ${artOpacityWide} transition-opacity duration-300`}
              />
              <div className={`absolute inset-0 bg-gradient-to-r ${scrimLeftClass}`} />
            </>
          ) : (
            <div className={`absolute -right-6 -bottom-6 w-28 h-28 rounded-full blur-2xl ${effectiveOrb}`} />
          )}

          <div className="relative z-10 flex items-center gap-3 min-w-0">
            <FrostedIconGlyph toolId={toolId} Icon={Icon} size="md" badgeCount={badgeCount} showBadgeDot={showBadgeDot} illustrationMode={illustrationMode} isLightTheme={isLightTheme} />
            <div className="min-w-0">
              <p className={`font-display text-[14.5px] font-semibold ${titleTextClass} tracking-tight leading-snug truncate`}>
                {spec.label}
              </p>
            {showDesc && (
              <p className={`text-[11px] ${subtitleTextClass} leading-tight mt-0.5 truncate`}>
                {spec.subtitle}
              </p>
            )}
          </div>
          </div>
        </div>
      );
    }

    if (variant === 'list') {
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!editMode) triggerActivate();
          }}
          onKeyDown={(e) => {
            if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              triggerActivate();
            }
          }}
          className={`group relative w-full h-[68px] overflow-hidden rounded-[14px] glass-bento-card bg-gradient-to-r ${effectiveGradient} px-3.5 flex items-center gap-3 text-left focus-visible:outline-none`}
        >
          {showArtwork ? (
            <>
              <img
                src={spec.artwork}
                alt={spec.label}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`bento-art-motion absolute inset-y-0 right-0 w-[56%] h-full object-cover object-center art-fade-right ${artToneClass} ${artOpacityCompact} transition-opacity duration-300`}
              />
              <div className={`absolute inset-0 bg-gradient-to-r ${scrimLeftClass}`} />
            </>
          ) : (
            <div className={`absolute right-2 top-1/2 -translate-y-1/2 w-24 h-16 rounded-full blur-2xl ${effectiveOrb}`} />
          )}

          <div className="relative z-10">
            <FrostedIconGlyph toolId={toolId} Icon={Icon} size="md" badgeCount={badgeCount} showBadgeDot={showBadgeDot} illustrationMode={illustrationMode} isLightTheme={isLightTheme} />
          </div>

          <div className="relative z-10 min-w-0 flex-1 pr-4">
            <p className={`font-display text-[14px] font-semibold ${titleTextClass} tracking-tight leading-snug truncate`}>
              {spec.label}
            </p>
            {showDesc && (
              <p className={`text-[11px] ${subtitleTextClass} leading-tight mt-0.5 truncate`}>
                {spec.subtitle}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (variant === 'grid') {
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!editMode) triggerActivate();
          }}
          onKeyDown={(e) => {
            if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              triggerActivate();
            }
          }}
          className={`group relative w-full min-h-[112px] overflow-hidden rounded-[15px] glass-bento-card bg-gradient-to-br ${effectiveGradient} p-3 flex flex-col justify-between text-left focus-visible:outline-none`}
        >
          {showArtwork ? (
            <>
              <img
                src={spec.artwork}
                alt={spec.label}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={`bento-art-motion absolute inset-0 w-full h-full object-cover ${spec.artworkPosition || 'object-center'} ${artToneClass} ${artOpacityCompact} transition-opacity duration-300`}
              />
              <div className={`absolute inset-0 bg-gradient-to-t ${scrimBottomClass}`} />
            </>
          ) : (
            <div className={`absolute -bottom-6 -right-6 w-24 h-24 rounded-full blur-2xl ${effectiveOrb}`} />
          )}

          <div className="relative z-10 flex items-start gap-2.5">
            <FrostedIconGlyph toolId={toolId} Icon={Icon} size="sm" badgeCount={badgeCount} showBadgeDot={showBadgeDot} illustrationMode={illustrationMode} isLightTheme={isLightTheme} />
          </div>

          <div className="relative z-10 min-w-0 pt-2.5">
            <p className={`font-display text-[13.5px] font-semibold ${titleTextClass} tracking-tight leading-snug truncate`}>
              {spec.label}
            </p>
            {showDesc && (
              <p className={`text-[10.5px] ${subtitleTextClass} leading-tight mt-0.5 truncate`}>
                {spec.subtitle}
              </p>
            )}
          </div>
        </div>
      );
    }

    // 'compact' — small square/landscape Bento cell
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!editMode) triggerActivate();
        }}
        onKeyDown={(e) => {
          if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            triggerActivate();
          }
        }}
        className={`group relative w-full h-full overflow-hidden rounded-[15px] glass-bento-card bg-gradient-to-br ${effectiveGradient} px-3 py-2.5 flex items-center gap-2.5 text-left focus-visible:outline-none`}
      >
        {showArtwork ? (
          <>
            <img
              src={spec.artwork}
              alt={spec.label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`bento-art-motion absolute inset-y-0 right-0 w-[72%] h-full object-cover object-right art-fade-right ${artToneClass} ${artOpacityCompact} transition-opacity duration-300`}
            />
            <div className={`absolute inset-0 bg-gradient-to-r ${scrimLeftClass}`} />
          </>
        ) : (
          <div className={`absolute -bottom-6 -right-6 w-24 h-24 rounded-full blur-2xl ${effectiveOrb}`} />
        )}

        <div className="relative z-10">
          <FrostedIconGlyph toolId={toolId} Icon={Icon} size="sm" badgeCount={badgeCount} showBadgeDot={showBadgeDot} illustrationMode={illustrationMode} isLightTheme={isLightTheme} />
        </div>

        <div className="relative z-10 min-w-0 flex-1">
          <p className={`font-display text-[13.5px] font-semibold ${titleTextClass} tracking-tight leading-snug truncate`}>
            {spec.label}
          </p>
          {showDesc && (
            <p className={`text-[10px] ${subtitleTextClass} leading-tight mt-0.5 truncate`}>
              {spec.subtitle}
            </p>
          )}
        </div>
      </div>
    );
  })();

  return (
    <div
      onContextMenu={onContextMenu}
      className={`relative w-full h-full transition-transform duration-150 ${editOuterClass} ${className}`}
    >
      {innerCard}
      {renderEditHandles()}
    </div>
  );
};

export const GlassToolCard = React.memo(GlassToolCardInner);
GlassToolCard.displayName = 'GlassToolCard';
