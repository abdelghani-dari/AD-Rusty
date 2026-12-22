import React from 'react';

interface RustButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'glass' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  corners?: boolean;
  fullWidth?: boolean;
}

export const RustButton: React.FC<RustButtonProps> = ({
  variant = 'glass',
  size = 'md',
  corners = true,
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...props
}) => {
  const sizeClass =
    size === 'sm'
      ? 'h-9 px-3.5 text-xs rounded-xl'
      : size === 'lg'
        ? 'h-12 px-6 text-sm rounded-2xl'
        : 'h-10 px-4 text-xs rounded-xl';

  const variantClass =
    variant === 'primary'
      ? 'bg-gradient-to-br from-[#FF7530] via-[#EA580C] to-[#A63509] text-white font-semibold shadow-[0_12px_32px_-10px_rgba(234,88,12,0.65)] hover:brightness-110'
      : variant === 'danger'
        ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 font-semibold'
        : variant === 'ghost'
          ? 'bg-transparent hover:bg-white/[0.06] text-zinc-300 hover:text-white font-medium'
          : 'rust-corner-btn text-zinc-100 font-medium';

  const showCorners = corners && variant === 'glass';

  return (
    <button
      type={type}
      className={`group relative inline-flex items-center justify-center gap-2 whitespace-nowrap overflow-hidden max-w-full shrink-0 select-none active:scale-[0.97] disabled:opacity-40 disabled:pointer-events-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A33]/70 ${sizeClass} ${variantClass} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {showCorners && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-2.5 h-2.5 rounded-tl-xl border-t-[1.5px] border-l-[1.5px] border-[#FF7A33]/65 group-hover:border-[#FF8A3D] transition-colors"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 w-2.5 h-2.5 rounded-br-xl border-b-[1.5px] border-r-[1.5px] border-[#EA580C]/65 group-hover:border-[#FF7A33] transition-colors"
          />
        </>
      )}
      <span className="inline-flex items-center justify-center gap-2 min-w-0 truncate">
        {children}
      </span>
    </button>
  );
};
