import React, { useState } from 'react';

export const AD_RUSTY_LOGO_SRC = '/src/assets/images/ad_rusty_logo_1797963541784.jpg';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 36, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-xl bg-[#09090B] border border-white/10 flex items-center justify-center shrink-0 ${className}`}
      >
        <span className="font-display font-bold text-sm bg-gradient-to-br from-[#FF7B33] via-[#EA580C] to-[#9A3412] bg-clip-text text-transparent">
          AD
        </span>
      </div>
    );
  }

  return (
    <img
      src={AD_RUSTY_LOGO_SRC}
      alt="AD Rusty emblem"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`rounded-xl object-cover shrink-0 border border-[#EA580C]/25 bg-[#09090B] ${className}`}
    />
  );
};
