import React from 'react';

interface RustButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

export const RustButton: React.FC<RustButtonProps> = ({
  variant = 'secondary',
  size = 'md',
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
        ? 'h-12 px-5 text-sm rounded-xl'
        : 'h-10 px-4 text-xs rounded-xl';

  const variantClass =
    variant === 'primary'
      ? 'btn-primary-rust text-white font-semibold'
      : variant === 'danger'
        ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 font-semibold shadow-[inset_0_1px_0_rgba(248,113,113,0.18)]'
        : variant === 'ghost'
          ? 'bg-transparent hover:bg-white/[0.06] text-zinc-300 hover:text-white font-medium'
          : 'btn-specular text-zinc-100 font-medium';

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap overflow-hidden max-w-full shrink-0 select-none active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/70 ${sizeClass} ${variantClass} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      <span className="inline-flex items-center justify-center gap-2 min-w-0 truncate">
        {children}
      </span>
    </button>
  );
};
