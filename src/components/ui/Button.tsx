'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'mint' | 'violet' | 'secondary' | 'ghost' | 'danger' | 'gold';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className,
  children,
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    // Linear monochrome inverse primary CTA — crisp white surface with near-black ink
    mint: 'bg-[#F7F8F8] text-[#08090A] font-medium border border-white/80 hover:bg-[#FFFFFF] active:scale-[0.985]',
    // Accessible indigo CTA meeting WCAG AA (>= 4.5:1) both resting and on hover
    violet: 'bg-[#4F5BC0] text-[#FFFFFF] font-medium border border-[#828FFF]/30 hover:bg-[#5E6AD2] active:scale-[0.985]',
    // Linear surface-2 control with #23252A hairline border
    secondary: 'bg-[#141516] text-[#F7F8F8] font-medium border border-[#23252A] hover:bg-[#18191A] hover:border-[#34343A] active:scale-[0.985]',
    ghost: 'bg-transparent text-[#8A8F98] hover:text-[#F7F8F8] hover:bg-[#141516]',
    danger: 'bg-[#F85149]/10 text-[#FF7B72] border border-[#F85149]/30 hover:bg-[#F85149]/18 font-medium',
    gold: 'bg-[#E3B341] text-[#08090A] font-semibold hover:bg-[#F0C259] active:scale-[0.985]',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs min-h-[36px] rounded-[8px]',
    md: 'px-4 py-2 text-sm min-h-[40px] rounded-[8px]',
    lg: 'px-5 py-2.5 text-sm sm:text-base min-h-[44px] rounded-[10px]',
  };

  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 transition-all duration-150 disabled:opacity-45 disabled:pointer-events-none cursor-pointer select-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
