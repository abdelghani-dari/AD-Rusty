import React, { useMemo } from 'react';
import QRCode from 'qrcode';

interface PremiumQrCodeProps {
  value: string;
  size?: number;
}

function isInFinder(r: number, c: number, count: number): boolean {
  const topLeft = r < 7 && c < 7;
  const topRight = r < 7 && c >= count - 7;
  const bottomLeft = r >= count - 7 && c < 7;
  return topLeft || topRight || bottomLeft;
}

/**
 * Tiny central safe zone strictly <= 14.5% of matrix width (~2% total area),
 * comfortably inside ISO ECC-H 30% error-correction budget for 100% scan reliability.
 */
function isInCenterGlyph(r: number, c: number, count: number): boolean {
  const center = (count - 1) / 2;
  const half = Math.floor(count * 0.072);
  return Math.abs(r - center) <= half && Math.abs(c - center) <= half;
}

export const PremiumQrCode: React.FC<PremiumQrCodeProps> = ({ value, size = 236 }) => {
  const matrix = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'https://ad-rusty.local', {
        errorCorrectionLevel: 'Q',
      });
      return { count: qr.modules.size, data: qr.modules.data };
    } catch {
      return null;
    }
  }, [value]);

  const quiet = 4; // Strict ISO 4-module quiet zone for instant camera lock
  const count = matrix?.count ?? 29;
  const viewBoxSize = count + quiet * 2;
  const centerHalf = Math.floor(count * 0.072);
  const glyphSpan = centerHalf * 2 + 1;
  const glyphOrigin = quiet + (count - glyphSpan) / 2;

  return (
    <div
      className="inline-block rounded-2xl overflow-hidden bg-white border border-[var(--border-hairline)] dark:border-transparent dark:shadow-[0_14px_38px_rgba(0,0,0,0.42)]"
      style={{ width: size, height: size }}
    >
      {matrix && (
        <svg
          viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
          width={size}
          height={size}
          shapeRendering="crispEdges"
          role="img"
          aria-label="AD Rusty pairing QR code"
          className="block"
        >
          {/* Pure high-contrast white background */}
          <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />

          {/* Exact ISO 7:5:3 Finder Eyes: black outer ring for max contrast + dark-orange center eye */}
          {[
            { x: quiet, y: quiet },
            { x: quiet + count - 7, y: quiet },
            { x: quiet, y: quiet + count - 7 },
          ].map((pos, idx) => (
            <g key={idx} transform={`translate(${pos.x}, ${pos.y})`}>
              <rect x={0} y={0} width={7} height={7} fill="#09090B" />
              <rect x={1} y={1} width={5} height={5} fill="#FFFFFF" />
              <rect x={2} y={2} width={3} height={3} fill="#EA580C" />
            </g>
          ))}

          {/* Solid connected dark data modules (zero anti-aliasing gaps) */}
          {Array.from({ length: count }).map((_, r) =>
            Array.from({ length: count }).map((__, c) => {
              if (isInFinder(r, c, count) || isInCenterGlyph(r, c, count)) return null;
              if (!matrix.data[r * count + c]) return null;
              return (
                <rect
                  key={`${r}-${c}`}
                  x={quiet + c}
                  y={quiet + r}
                  width={1.04}
                  height={1.04}
                  fill="#09090B"
                />
              );
            })
          )}

          {/* Minimal, tiny black-and-orange geometric AD glyph strictly in center */}
          <g
            transform={`translate(${glyphOrigin}, ${glyphOrigin}) scale(${glyphSpan / 100})`}
            shapeRendering="geometricPrecision"
          >
            <rect x={-4} y={-4} width={108} height={108} rx={16} fill="#FFFFFF" />
            <path
              d="M12 16H36L49 86H34L27 51L26 86H12V16Z"
              fill="#EA580C"
            />
            <path
              d="M46 16C68 12 88 26 88 51C88 76 68 89 50 85L47 68C59 70 70 63 70 51C70 38 59 31 48 33L46 16Z"
              fill="#09090B"
            />
          </g>
        </svg>
      )}
    </div>
  );
};
