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
        ? 'h-12 px-5 text-sm rounded-[14px]'
        : 'h-10 px-4 text-xs rounded-xl';

  const variantClass =
    variant === 'primary'
      ? 'btn-primary-rust text-white font-semibold'
      : variant === 'danger'
        ? 'bg-[#8A3442]/24 hover:bg-[#9B3B4B]/34 text-[#ECAAB4] ring-1 ring-inset ring-[#B44B5C]/22 font-medium'
        : variant === 'ghost'
          ? 'bg-transparent hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium'
          : 'btn-specular font-medium';

  return (
    <button
      type={type}
      data-snow-frost={variant === 'danger' ? 'danger' : undefined}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap overflow-hidden max-w-full shrink-0 select-none active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-core)]/60 ${sizeClass} ${variantClass} ${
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
