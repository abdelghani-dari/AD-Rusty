import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  Laptop,
  Lock,
  QrCode,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from 'lucide-react';
import { APP_VERSION, DEFAULT_GITHUB_REPO } from '../lib/appVersion';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

interface LandingPageProps {
  isMobileViewport: boolean;
  onScanQr: () => void;
  onOpenDashboard?: () => void;
}

interface ReleaseDownloadState {
  version: string;
  windowsExeUrl: string;
  androidApkUrl: string;
  releasesPageUrl: string;
}

const DEFAULT_RELEASES: ReleaseDownloadState = {
  version: APP_VERSION,
  windowsExeUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty-Setup.exe`,
  androidApkUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/AD-Rusty.apk`,
  releasesPageUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest`,
};

export const LandingPage: React.FC<LandingPageProps> = ({
  isMobileViewport,
  onScanQr,
  onOpenDashboard,
}) => {
  const [release, setRelease] = useState<ReleaseDownloadState>(DEFAULT_RELEASES);

  useEffect(() => {
    let active = true;
    fetch('/api/releases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setRelease((prev) => ({
          version: (data.version || prev.version).replace(/^v/i, ''),
          windowsExeUrl: data.windowsExeUrl || prev.windowsExeUrl,
          androidApkUrl: data.androidApkUrl || prev.androidApkUrl,
          releasesPageUrl: data.releasesPageUrl || prev.releasesPageUrl,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const scrollToDownloads = () => {
    document.getElementById('downloads')?.scrollIntoView({ behavior: 'smooth' });
  };
  const primaryAction = isMobileViewport ? onScanQr : scrollToDownloads;

  return (
    <div
      id="top"
      className="h-full w-full overflow-y-auto overflow-x-hidden scroll-smooth bg-[#08080C] text-[#F4F4F6] selection:bg-[#EA580C]/30 selection:text-white [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.22)_transparent]"
    >
      {/* Subtle architectural dark atmospheric depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 ambient-dark-depth opacity-80"
      />

      {/* Clean Minimal Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#08080C]/80 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto h-16 px-5 sm:px-8 flex items-center justify-between gap-4">
          <a href="#top" className="flex items-center gap-2.5 shrink-0">
            <BrandLogo size={28} forceLight />
            <span className="font-display font-bold text-[15px] tracking-tight text-white">
              AD Rusty
            </span>
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-[13px] font-medium text-zinc-400"
          >
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#security" className="hover:text-white transition-colors">
              Privacy
            </a>
            <a href="#downloads" className="hover:text-white transition-colors">
              Downloads
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="#downloads"
              className="hidden sm:inline-flex h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-semibold text-zinc-200 items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </a>
            <RustButton variant="primary" size="sm" onClick={primaryAction}>
              {isMobileViewport ? (
                <>
                  <QrCode className="w-3.5 h-3.5" />
                  Scan QR
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Install App
                </>
              )}
            </RustButton>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Editorial Hero Section */}
        <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20 pb-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-[13px] font-medium text-zinc-400">
                Pure-Rust LAN Companion · v{release.version}
              </p>

              <h1 className="font-display text-[38px] sm:text-[52px] font-bold tracking-[-0.03em] leading-[1.06] text-white">
                Your PC and phone, linked directly over Wi-Fi.
              </h1>

              <p className="text-[15px] sm:text-[16px] leading-relaxed text-zinc-400 max-w-xl">
                AD Rusty turns your desktop and Android phone into one private local workspace.
                Send original-quality media, sync clipboards, mirror screens, and control system
                audio directly over your LAN with end-to-end encryption and zero cloud servers.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {isMobileViewport ? (
                  <a
                    href={release.androidApkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-12 px-5 rounded-xl btn-rust-primary text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Download Android App
                  </a>
                ) : (
                  <a
                    href={release.windowsExeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-12 px-5 rounded-xl btn-rust-primary text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    Download for Windows (.exe)
                  </a>
                )}

                <a
                  href="#downloads"
                  className="h-12 px-5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.09] text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors"
                >
                  <ArrowRight className="w-4 h-4 text-[#FB923C]" />
                  Desktop &amp; Android Apps
                </a>
              </div>

              <div className="pt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-zinc-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#FB923C]" />
                  ECDH P-256 + AES-256-GCM
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[#FB923C]" />
                  100% Local Network
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#FB923C]" />
                  Lightweight Rust Binary
                </span>
              </div>
            </div>

            {/* Clean Visual Editorial Showcase (No QR code exposed on landing page) */}
            <div className="lg:col-span-6">
              <div className="relative rounded-[26px] border border-white/[0.08] bg-[#0F1016]/90 p-3 sm:p-4 shadow-[0_28px_80px_rgba(0,0,0,0.65)]">
                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-7 relative h-[220px] sm:h-[260px] rounded-[18px] overflow-hidden border border-white/[0.07]">
                    <img
                      src="/src/assets/images/art_mirror_screen_1797972790767.jpg"
                      alt="Live screen mirroring over local Wi-Fi"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-85"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/35 to-transparent" />
                    <div className="absolute bottom-3.5 left-3.5 right-3.5">
                      <p className="font-display text-sm font-semibold text-white">
                        Live Screen Mirror
                      </p>
                      <p className="text-[11px] text-zinc-300/80 mt-0.5">
                        Real-time WebRTC display & window streaming
                      </p>
                    </div>
                  </div>

                  <div className="col-span-5 flex flex-col gap-3">
                    <div className="relative flex-1 rounded-[18px] overflow-hidden border border-white/[0.07]">
                      <img
                        src="/src/assets/images/art_messages_rust_1797972792678.jpg"
                        alt="Encrypted local messaging"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover opacity-85"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/40 to-transparent" />
                      <div className="absolute bottom-3 left-3 right-3">
                        <p className="font-display text-xs font-semibold text-white">
                          Local Drop Chat
                        </p>
                        <p className="text-[10.5px] text-zinc-300/75 mt-0.5">
                          Full-res files & photos
                        </p>
                      </div>
                    </div>

                    <div className="relative flex-1 rounded-[18px] overflow-hidden border border-white/[0.07]">
                      <img
                        src="/src/assets/images/art_touchpad_deck_1797972792592.jpg"
                        alt="Precision touchpad and volume control"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover opacity-85"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/40 to-transparent" />
                      <div className="absolute bottom-3 left-3 right-3">
                        <p className="font-display text-xs font-semibold text-white">
                          Touchpad & Audio
                        </p>
                        <p className="text-[10.5px] text-zinc-300/75 mt-0.5">
                          Native Windows host control
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Asymmetric Editorial Bento Features */}
        <section id="features" className="max-w-6xl mx-auto px-5 sm:px-8 py-14 border-t border-white/[0.06]">
          <div className="max-w-xl mb-10">
            <p className="text-[13px] font-medium text-zinc-400">Built for daily speed</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1.5">
              Everything between your desk and pocket, zero cloud middlemen.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <article className="md:col-span-7 relative min-h-[250px] rounded-[22px] overflow-hidden border border-white/[0.08] bg-[#101118] flex flex-col justify-end p-6">
              <img
                src="/src/assets/images/art_messages_rust_1797972792678.jpg"
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/75 to-transparent" />
              <div className="relative z-10 max-w-md space-y-1.5">
                <h3 className="font-display text-lg font-semibold text-white">
                  Encrypted Messages & Full-Resolution Drop
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-300/85">
                  Send messages, videos, documents, and uncompressed photos directly over local
                  Wi-Fi with reply gestures, search, starred items, and local encrypted history.
                </p>
              </div>
            </article>

            <article className="md:col-span-5 relative min-h-[250px] rounded-[22px] overflow-hidden border border-white/[0.08] bg-[#101118] flex flex-col justify-end p-6">
              <img
                src="/src/assets/images/art_clipboard_sync_1797972793591.jpg"
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/75 to-transparent" />
              <div className="relative z-10 space-y-1.5">
                <h3 className="font-display text-lg font-semibold text-white">
                  Instant Two-Way Clipboard
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-300/85">
                  Copy a link, code, or snippet on Windows and paste it on Android a moment later,
                  with clean per-device history.
                </p>
              </div>
            </article>

            <article className="md:col-span-5 relative min-h-[240px] rounded-[22px] overflow-hidden border border-white/[0.08] bg-[#101118] flex flex-col justify-end p-6">
              <img
                src="/src/assets/images/art_gallery_frames_1797972794625.jpg"
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/75 to-transparent" />
              <div className="relative z-10 space-y-1.5">
                <h3 className="font-display text-lg font-semibold text-white">
                  On-Demand Remote Files & Gallery
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-300/85">
                  Browse shared folders and preview full-resolution media across devices with
                  explicit per-session permission approval.
                </p>
              </div>
            </article>

            <article className="md:col-span-7 relative min-h-[240px] rounded-[22px] overflow-hidden border border-white/[0.08] bg-[#101118] flex flex-col justify-end p-6">
              <img
                src="/src/assets/images/art_audio_waves_1797972793110.jpg"
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-45"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080C] via-[#08080C]/75 to-transparent" />
              <div className="relative z-10 max-w-md space-y-1.5">
                <h3 className="font-display text-lg font-semibold text-white">
                  Precision Touchpad, Audio Mixer & App Launcher
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-300/85">
                  Control PC volume, per-app audio levels, display brightness, running windows, and
                  custom keyboard shortcuts straight from your phone.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Security & Architecture Strip */}
        <section id="security" className="max-w-6xl mx-auto px-5 sm:px-8 py-14 border-t border-white/[0.06]">
          <div className="relative rounded-[24px] overflow-hidden border border-white/[0.08] bg-[#101118] p-7 sm:p-10">
            <img
              src="/src/assets/images/art_proximity_lock_1797975146680.jpg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-25"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080C] via-[#08080C]/90 to-[#08080C]/65" />

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-[#FB923C]">
                  <Lock className="w-3.5 h-3.5" />
                  Zero-Cloud Security Architecture
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Nothing leaves your local Wi-Fi.
                </h2>
                <p className="text-[14px] leading-relaxed text-zinc-300/85 max-w-xl">
                  The Windows app embeds a lightweight native Rust LAN relay directly on your PC.
                  Every pairing uses rotating QR tokens, a 6-digit security PIN, and ephemeral
                  ECDH P-256 + AES-256-GCM encryption.
                </p>
              </div>

              <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3">
                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] px-4 py-3.5">
                  <p className="text-xs font-semibold text-white">One-Tap Lock & Biometric Unlock</p>
                  <p className="text-[12px] text-zinc-400 mt-1">
                    Lock your PC or phone remotely in one tap whenever you step away.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] px-4 py-3.5">
                  <p className="text-xs font-semibold text-white">Seamless In-App Updates</p>
                  <p className="text-[12px] text-zinc-400 mt-1">
                    Automatic silent Windows upgrades and instant live Android updates with zero manual reinstalls.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Native Downloads Section */}
        <section id="downloads" className="max-w-6xl mx-auto px-5 sm:px-8 py-14 border-t border-white/[0.06]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-[13px] font-medium text-zinc-400">Native Apps · v{release.version}</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1">
                Install the native desktop & mobile apps.
              </h2>
            </div>
            <a
              href={release.releasesPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-zinc-400 hover:text-white inline-flex items-center gap-1.5 transition-colors"
            >
              View GitHub Releases
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-[22px] border border-white/[0.08] bg-[#101118]/90 p-6 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="w-11 h-11 rounded-[14px] bg-white/[0.06] text-[#FB923C] flex items-center justify-center">
                  <Laptop className="w-5 h-5" strokeWidth={1.9} />
                </div>
                <h3 className="font-display text-lg font-semibold text-white">
                  AD Rusty for Windows
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-400">
                  Pure-Rust Tauri v2 desktop app (~2.4 MB) with built-in LAN server, Core Audio
                  mixer, native app launcher, and silent background auto-updates.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={release.windowsExeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 px-5 rounded-xl btn-rust-primary text-xs font-semibold inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download .exe
                </a>
                <span className="text-[11.5px] text-zinc-500">
                  Required for PC dashboard &amp; LAN host
                </span>
              </div>
            </div>

            <div className="rounded-[22px] border border-white/[0.08] bg-[#101118]/90 p-6 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="w-11 h-11 rounded-[14px] bg-white/[0.06] text-[#FB923C] flex items-center justify-center">
                  <Smartphone className="w-5 h-5" strokeWidth={1.9} />
                </div>
                <h3 className="font-display text-lg font-semibold text-white">
                  AD Rusty for Android
                </h3>
                <p className="text-[13.5px] leading-relaxed text-zinc-400">
                  Lightweight native Android APK (~2.9 MB) with instant QR camera pairing, live
                  in-app OTA updates, customizable Bento home, and background folder sync.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={release.androidApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 px-5 rounded-xl btn-rust-primary text-xs font-semibold inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download .apk
                </a>
                <button
                  type="button"
                  onClick={onScanQr}
                  className="h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Scan QR Now
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] mt-8">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-2.5">
            <BrandLogo size={20} forceLight />
            <span>AD Rusty · Private Local LAN Companion</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={scrollToDownloads}
              className="text-zinc-300 hover:text-white font-medium transition-colors"
            >
              Download Apps
            </button>
            <a
              href={release.releasesPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Releases
            </a>
            {onOpenDashboard && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Open web workspace"
                onDoubleClick={onOpenDashboard}
                className="inline-flex items-center justify-center w-5 h-5 cursor-default select-none group"
              >
                <span className="w-[5px] h-[5px] rounded-full bg-zinc-600/55 group-hover:bg-zinc-400/75 transition-colors" />
              </span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};
