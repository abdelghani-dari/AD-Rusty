import React, { useMemo } from 'react';
import QRCode from 'qrcode';
import { AD_RUSTY_LOGO_SRC } from './BrandLogo';

interface PremiumQrCodeProps {
  value: string;
  size?: number;
  label?: string;
  subtitle?: string;
}

function isInFinder(r: number, c: number, count: number): boolean {
  const topLeft = r < 7 && c < 7;
  const topRight = r < 7 && c >= count - 7;
  const bottomLeft = r >= count - 7 && c < 7;
  return topLeft || topRight || bottomLeft;
}

function isInCenterSafeZone(r: number, c: number, count: number): boolean {
  const center = (count - 1) / 2;
  const halfLogo = count * 0.145;
  return Math.abs(r - center) <= halfLogo && Math.abs(c - center) <= halfLogo;
}

export const PremiumQrCode: React.FC<PremiumQrCodeProps> = ({
  value,
  size = 248,
  label,
  subtitle,
}) => {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'https://ad-rusty.local', {
        errorCorrectionLevel: 'H',
      });
      const count = qr.modules.size;
      const data = qr.modules.data;
      return { count, data };
    } catch {
      return null;
    }
  }, [value]);

  const quiet = 3;
  const count = matrix?.count ?? 29;
  const viewBoxSize = count + quiet * 2;
  const logoSpan = Math.round(count * 0.27);
  const logoOffset = quiet + (count - logoSpan) / 2;

  return (
    <div className="inline-flex flex-col items-center">
      {/* Outer matte obsidian frame with molten-orange corner beacons */}
      <div className="relative p-3.5 rounded-2xl bg-[#111114] border border-white/[0.08] shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
        {/* Precision dark-orange corner accents */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-px -left-px w-6 h-6 rounded-tl-2xl border-t-2 border-l-2 border-[#FF7A33]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-px -right-px w-6 h-6 rounded-tr-2xl border-t-2 border-r-2 border-[#EA580C]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px -left-px w-6 h-6 rounded-bl-2xl border-b-2 border-l-2 border-[#EA580C]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px -right-px w-6 h-6 rounded-br-2xl border-b-2 border-r-2 border-[#9A3412]"
        />

        {/* High-contrast scannable QR surface */}
        <div
          className="relative rounded-xl overflow-hidden bg-[#FAF9F7]"
          style={{ width: size, height: size }}
        >
          {matrix && (
            <svg
              viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
              width={size}
              height={size}
              role="img"
              aria-label={label ? `QR code for ${label}` : 'AD Rusty pairing QR code'}
              className="block"
            >
              <defs>
                <linearGradient id="qr-rust-finder" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FF6B2B" />
                  <stop offset="55%" stopColor="#D9480F" />
                  <stop offset="100%" stopColor="#8C2606" />
                </linearGradient>
                <linearGradient id="qr-rust-dark" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#141418" />
                  <stop offset="100%" stopColor="#1E1815" />
                </linearGradient>
              </defs>

              <rect width={viewBoxSize} height={viewBoxSize} fill="#FAF9F7" />

              {/* Custom rounded dark-orange Finder Eyes */}
              {[
                { x: quiet, y: quiet },
                { x: quiet + count - 7, y: quiet },
                { x: quiet, y: quiet + count - 7 },
              ].map((pos, idx) => (
                <g key={idx} transform={`translate(${pos.x}, ${pos.y})`}>
                  <rect
                    x={0}
                    y={0}
                    width={7}
                    height={7}
                    rx={1.55}
                    fill="none"
                    stroke="url(#qr-rust-finder)"
                    strokeWidth={1.05}
                  />
                  <rect
                    x={1.9}
                    y={1.9}
                    width={3.2}
                    height={3.2}
                    rx={0.85}
                    fill="url(#qr-rust-finder)"
                  />
                </g>
              ))}

              {/* Precision rounded data modules */}
              {Array.from({ length: count }).map((_, r) =>
                Array.from({ length: count }).map((__, c) => {
                  if (isInFinder(r, c, count) || isInCenterSafeZone(r, c, count)) return null;
                  const bit = matrix.data[r * count + c];
                  if (!bit) return null;
                  return (
                    <rect
                      key={`${r}-${c}`}
                      x={quiet + c + 0.08}
                      y={quiet + r + 0.08}
                      width={0.84}
                      height={0.84}
                      rx={0.26}
                      fill="url(#qr-rust-dark)"
                    />
                  );
                })
              )}

              {/* Center obsidian shield housing AD Rusty logo */}
              <rect
                x={logoOffset - 0.6}
                y={logoOffset - 0.6}
                width={logoSpan + 1.2}
                height={logoSpan + 1.2}
                rx={1.8}
                fill="#09090B"
              />
            </svg>
          )}

          {/* Crisp centered AD Rusty logo */}
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            <div
              className="rounded-lg overflow-hidden bg-[#09090B] border border-[#EA580C]/50 shadow-md"
              style={{
                width: Math.round(size * 0.215),
                height: Math.round(size * 0.215),
              }}
            >
              <img
                src={AD_RUSTY_LOGO_SRC}
                alt="AD Rusty"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </div>

      {(label || subtitle) && (
        <div className="mt-3 text-center">
          {label && (
            <p className="text-sm font-semibold text-zinc-100 tracking-tight">{label}</p>
          )}
          {subtitle && (
            <p className="text-xs text-zinc-400 mt-0.5">{subtitle}</p>
          )}
        </div>
      )}
    </div>
  );
};
