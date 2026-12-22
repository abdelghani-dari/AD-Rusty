import React, { useState } from 'react';
import {
  Activity,
  Clipboard,
  Fingerprint,
  Images,
  LayoutGrid,
  PictureInPicture2,
  Pointer,
  Settings,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import type { WorkspaceTabId } from '../types/rusty';
import { MessagesChatIcon } from './CustomIcons';

export type ToolCardId = Exclude<WorkspaceTabId, 'connect'>;

export interface ToolCardSpec {
  id: ToolCardId;
  label: string;
  subtitle: string;
  artwork?: string;
  artworkPosition?: string;
  glassGradient: string;
  ambientOrb: string;
  badgeClass: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}

export const TOOL_CARD_SPECS: Record<ToolCardId, ToolCardSpec> = {
  drop: {
    id: 'drop',
    label: 'Messages',
    subtitle: 'Encrypted chat & media',
    artwork: '/src/assets/images/art_messages_rust_1797972792678.jpg',
    artworkPosition: 'object-center',
    glassGradient: 'from-[#EA580C]/28 via-[#3B180C]/62 to-[#101018]/92',
    ambientOrb: 'bg-[#EA580C]/25',
    badgeClass: 'bg-[#EA580C]/25 text-[#FDBA74]',
    icon: MessagesChatIcon,
  },
  mirror: {
    id: 'mirror',
    label: 'Mirror',
    subtitle: 'Live screen & touch',
    artwork: '/src/assets/images/art_mirror_screen_1797972790767.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#4F46E5]/26 via-[#1B1D42]/62 to-[#0F111A]/92',
    ambientOrb: 'bg-[#6366F1]/25',
    badgeClass: 'bg-[#6366F1]/26 text-[#C7D2FE]',
    icon: Smartphone,
  },
  clipboard: {
    id: 'clipboard',
    label: 'Clipboard',
    subtitle: 'Live PC paste sync',
    artwork: '/src/assets/images/art_clipboard_sync_1797972793591.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#0D9488]/26 via-[#10383C]/60 to-[#0E1318]/92',
    ambientOrb: 'bg-[#14B8A6]/24',
    badgeClass: 'bg-[#14B8A6]/24 text-[#99F6E4]',
    icon: Clipboard,
  },
  touchpad: {
    id: 'touchpad',
    label: 'Touchpad',
    subtitle: 'Wireless mouse & keys',
    artwork: '/src/assets/images/art_touchpad_deck_1797972792592.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#D97706]/24 via-[#2B1F14]/60 to-[#111117]/92',
    ambientOrb: 'bg-[#F59E0B]/22',
    badgeClass: 'bg-[#F59E0B]/24 text-[#FDE68A]',
    icon: Pointer,
  },
  audio: {
    id: 'audio',
    label: 'Audio',
    subtitle: 'Per-app volume mixer',
    artwork: '/src/assets/images/art_audio_waves_1797972793110.jpg',
    artworkPosition: 'object-right',
    glassGradient: 'from-[#059669]/26 via-[#0C332C]/62 to-[#0E1416]/92',
    ambientOrb: 'bg-[#10B981]/24',
    badgeClass: 'bg-[#10B981]/24 text-[#A7F3D0]',
    icon: SlidersHorizontal,
  },
  gallery: {
    id: 'gallery',
    label: 'Gallery',
    subtitle: 'PC & phone rolls',
    artwork: '/src/assets/images/art_gallery_frames_1797972794625.jpg',
    artworkPosition: 'object-top',
    glassGradient: 'from-[#0284C7]/28 via-[#10304B]/60 to-[#0F131C]/92',
    ambientOrb: 'bg-[#38BDF8]/25',
    badgeClass: 'bg-[#38BDF8]/24 text-[#BAE6FD]',
    icon: Images,
  },
  apps: {
    id: 'apps',
    label: 'Apps',
    subtitle: 'Launch PC shortcuts',
    glassGradient: 'from-[#C2410C]/26 via-[#2C1814]/65 to-[#13121A]/90',
    ambientOrb: 'bg-[#F97316]/24',
    badgeClass: 'bg-[#F97316]/24 text-[#FED7AA]',
    icon: LayoutGrid,
  },
  processes: {
    id: 'processes',
    label: 'Processes',
    subtitle: 'CPU & task kill',
    glassGradient: 'from-[#BE123C]/24 via-[#2F1521]/65 to-[#131119]/90',
    ambientOrb: 'bg-[#F43F5E]/22',
    badgeClass: 'bg-[#F43F5E]/22 text-[#FECDD3]',
    icon: Activity,
  },
  pip: {
    id: 'pip',
    label: 'Video PiP',
    subtitle: 'Floating PC video',
    glassGradient: 'from-[#6D28D9]/26 via-[#23183E]/65 to-[#12111C]/90',
    ambientOrb: 'bg-[#8B5CF6]/24',
    badgeClass: 'bg-[#8B5CF6]/24 text-[#DDD6FE]',
    icon: PictureInPicture2,
  },
  lock: {
    id: 'lock',
    label: 'Lock',
    subtitle: 'Auto proximity lock',
    glassGradient: 'from-[#B45309]/24 via-[#291C12]/65 to-[#131218]/90',
    ambientOrb: 'bg-[#D97706]/24',
    badgeClass: 'bg-[#D97706]/24 text-[#FDE68A]',
    icon: Fingerprint,
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    subtitle: 'PIN & sync rules',
    glassGradient: 'from-[#475569]/26 via-[#1D2332]/65 to-[#11131B]/90',
    ambientOrb: 'bg-[#94A3B8]/20',
    badgeClass: 'bg-[#94A3B8]/22 text-[#E2E8F0]',
    icon: Settings,
  },
};

export const ORDERED_TOOL_IDS: ToolCardId[] = [
  'drop',
  'mirror',
  'clipboard',
  'touchpad',
  'audio',
  'gallery',
  'apps',
  'processes',
  'pip',
  'lock',
  'settings',
];

/**
 * Ambient low-opacity radial glow backdrop rendered behind glassmorphism surfaces.
 */
export const AmbientGlowBackdrop: React.FC = () => (
  <div
    className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    aria-hidden="true"
  >
    <div
      className="absolute -top-24 -left-20 w-[320px] h-[320px] md:w-[520px] md:h-[520px] rounded-full blur-[110px] opacity-[0.15]"
      style={{ background: 'radial-gradient(circle, #EA580C 0%, transparent 72%)' }}
    />
    <div
      className="absolute top-[28%] -right-24 w-[300px] h-[300px] md:w-[480px] md:h-[480px] rounded-full blur-[120px] opacity-[0.14]"
      style={{ background: 'radial-gradient(circle, #4F46E5 0%, transparent 72%)' }}
    />
    <div
      className="absolute -bottom-24 left-[12%] w-[280px] h-[280px] md:w-[440px] md:h-[440px] rounded-full blur-[115px] opacity-[0.11]"
      style={{ background: 'radial-gradient(circle, #0D9488 0%, transparent 72%)' }}
    />
  </div>
);

interface GlassToolCardProps {
  toolId: ToolCardId;
  variant: 'tall' | 'compact' | 'wide' | 'grid' | 'list';
  onClick: () => void;
  className?: string;
}

export const GlassToolCard: React.FC<GlassToolCardProps> = ({
  toolId,
  variant,
  onClick,
  className = '',
}) => {
  const spec = TOOL_CARD_SPECS[toolId];
  const Icon = spec.icon;
  const [imgFailed, setImgFailed] = useState(false);
  const showArtwork = Boolean(spec.artwork && !imgFailed);

  if (variant === 'tall') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group relative overflow-hidden rounded-[13px] glass-bento-card bg-gradient-to-br ${spec.glassGradient} p-3.5 flex flex-col justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${className}`}
      >
        {showArtwork ? (
          <>
            <img
              src={spec.artwork}
              alt={spec.label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`absolute inset-0 w-full h-full object-cover ${spec.artworkPosition || 'object-center'} opacity-[0.54] group-hover:opacity-[0.66] group-hover:scale-[1.03] transition-all duration-300`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090A10]/92 via-[#090A10]/28 to-[#090A10]/20" />
          </>
        ) : (
          <div className={`absolute -bottom-8 -right-8 w-28 h-28 rounded-full blur-2xl ${spec.ambientOrb}`} />
        )}

        {/* Top-left frosted glyph badge */}
        <div className="relative z-10 flex items-center justify-between">
          <span className={`w-8 h-8 rounded-[9px] backdrop-blur-md flex items-center justify-center ${spec.badgeClass}`}>
            <Icon className="w-[16px] h-[16px]" strokeWidth={1.9} />
          </span>
        </div>

        {/* Bottom-left crisp title & low-opacity subtitle */}
        <div className="relative z-10 min-w-0 pt-6">
          <p className="font-display text-[15px] font-semibold text-white tracking-tight leading-snug truncate">
            {spec.label}
          </p>
          <p className="text-[11px] text-zinc-300/65 leading-tight mt-0.5 truncate">
            {spec.subtitle}
          </p>
        </div>
      </button>
    );
  }

  if (variant === 'wide') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group relative overflow-hidden rounded-[13px] glass-bento-card bg-gradient-to-r ${spec.glassGradient} px-3.5 py-3 flex items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${className}`}
      >
        {showArtwork ? (
          <>
            <img
              src={spec.artwork}
              alt={spec.label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-y-0 right-0 w-[68%] h-full object-cover object-right art-fade-right opacity-[0.65] group-hover:opacity-[0.78] group-hover:scale-[1.03] transition-all duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0E0F15]/88 via-[#0E0F15]/48 to-transparent" />
          </>
        ) : (
          <div className={`absolute -right-6 -bottom-6 w-28 h-28 rounded-full blur-2xl ${spec.ambientOrb}`} />
        )}

        <div className="relative z-10 flex items-center gap-3 min-w-0">
          <span className={`w-9 h-9 rounded-[10px] backdrop-blur-md flex items-center justify-center shrink-0 ${spec.badgeClass}`}>
            <Icon className="w-[18px] h-[18px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[14.5px] font-semibold text-white tracking-tight leading-snug truncate">
              {spec.label}
            </p>
            <p className="text-[11px] text-zinc-300/60 leading-tight mt-0.5 truncate">
              {spec.subtitle}
            </p>
          </div>
        </div>
      </button>
    );
  }

  if (variant === 'list') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group relative w-full h-[64px] overflow-hidden rounded-[12px] glass-bento-card bg-gradient-to-r ${spec.glassGradient} px-3.5 flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${className}`}
      >
        {showArtwork ? (
          <>
            <img
              src={spec.artwork}
              alt={spec.label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-y-0 right-0 w-[52%] h-full object-cover object-center art-fade-right opacity-[0.58] group-hover:opacity-[0.72] transition-opacity duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0D0E14]/82 via-[#0D0E14]/45 to-transparent" />
          </>
        ) : (
          <div className={`absolute right-2 top-1/2 -translate-y-1/2 w-24 h-16 rounded-full blur-2xl ${spec.ambientOrb}`} />
        )}

        <span className={`relative z-10 w-9 h-9 rounded-[10px] backdrop-blur-md flex items-center justify-center shrink-0 ${spec.badgeClass}`}>
          <Icon className="w-[17px] h-[17px]" strokeWidth={1.9} />
        </span>

        <div className="relative z-10 min-w-0 flex-1">
          <p className="font-display text-[14px] font-semibold text-white tracking-tight leading-snug truncate">
            {spec.label}
          </p>
          <p className="text-[11px] text-zinc-300/58 leading-tight mt-0.5 truncate">
            {spec.subtitle}
          </p>
        </div>
      </button>
    );
  }

  if (variant === 'grid') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`group relative min-h-[104px] overflow-hidden rounded-[13px] glass-bento-card bg-gradient-to-br ${spec.glassGradient} p-3 flex flex-col justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${className}`}
      >
        {showArtwork ? (
          <>
            <img
              src={spec.artwork}
              alt={spec.label}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`absolute inset-0 w-full h-full object-cover ${spec.artworkPosition || 'object-center'} opacity-[0.44] group-hover:opacity-[0.58] group-hover:scale-[1.03] transition-all duration-300`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0B10]/90 via-[#0A0B10]/40 to-[#0A0B10]/20" />
          </>
        ) : (
          <div className={`absolute -bottom-6 -right-6 w-24 h-24 rounded-full blur-2xl ${spec.ambientOrb}`} />
        )}

        <div className="relative z-10 flex items-start gap-2.5">
          <span className={`w-8 h-8 rounded-[9px] backdrop-blur-md flex items-center justify-center shrink-0 ${spec.badgeClass}`}>
            <Icon className="w-[16px] h-[16px]" strokeWidth={1.9} />
          </span>
        </div>

        <div className="relative z-10 min-w-0 pt-2.5">
          <p className="font-display text-[13.5px] font-semibold text-white tracking-tight leading-snug truncate">
            {spec.label}
          </p>
          <p className="text-[10.5px] text-zinc-300/58 leading-tight mt-0.5 truncate">
            {spec.subtitle}
          </p>
        </div>
      </button>
    );
  }

  // 'compact' — stacked 1-row Bento cell (top-left badge + text right next to it, low-opacity art blended softly)
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden rounded-[13px] glass-bento-card bg-gradient-to-br ${spec.glassGradient} px-3 py-2.5 flex items-start gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${className}`}
    >
      {showArtwork ? (
        <>
          <img
            src={spec.artwork}
            alt={spec.label}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-y-0 right-0 w-[72%] h-full object-cover object-right art-fade-right opacity-[0.52] group-hover:opacity-[0.66] group-hover:scale-[1.03] transition-all duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0C0D14]/84 via-[#0C0D14]/45 to-transparent" />
        </>
      ) : (
        <div className={`absolute -bottom-6 -right-6 w-24 h-24 rounded-full blur-2xl ${spec.ambientOrb}`} />
      )}

      {/* Top-left badge with title & subtitle cleanly to the right */}
      <span className={`relative z-10 w-8 h-8 rounded-[9px] backdrop-blur-md flex items-center justify-center shrink-0 mt-0.5 ${spec.badgeClass}`}>
        <Icon className="w-[15px] h-[15px]" strokeWidth={1.9} />
      </span>

      <div className="relative z-10 min-w-0 flex-1">
        <p className="font-display text-[13.5px] font-semibold text-white tracking-tight leading-snug truncate">
          {spec.label}
        </p>
        <p className="text-[10px] text-zinc-300/58 leading-tight mt-0.5 truncate">
          {spec.subtitle}
        </p>
      </div>
    </button>
  );
};
