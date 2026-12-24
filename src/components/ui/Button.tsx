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
  className,
  children,
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    // Primary focus CTA — crisp GitHub/Linear high-craft contrast (no flat toy neon shadows)
    mint: 'bg-[#238636] text-[#F7F8F8] font-medium border border-[#3FB950]/45 hover:bg-[#2EA043] active:scale-[0.985]',
    // Linear subtle primary CTA — signature Linear #5E6AD2 without purple bloat
    violet: 'bg-[#5E6AD2] text-[#FFFFFF] font-medium border border-[#828FFF]/35 hover:bg-[#6E7AE6] active:scale-[0.985]',
    // Linear elevated neutral surface button
    secondary: 'bg-[#141516] text-[#F7F8F8] font-medium border border-[#23252A] hover:bg-[#191A1B] hover:border-[#34343A] active:scale-[0.985]',
    ghost: 'bg-transparent text-[#8A8F98] hover:text-[#F7F8F8] hover:bg-[#141516]',
    danger: 'bg-[#F85149]/12 text-[#FF7B72] border border-[#F85149]/35 hover:bg-[#F85149]/20 font-medium',
    gold: 'bg-[#E3B341] text-[#08090A] font-semibold hover:bg-[#F0C259] active:scale-[0.985]',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs min-h-[36px] rounded-[8px]',
    md: 'px-4 py-2 text-sm min-h-[40px] rounded-[8px]',
    lg: 'px-5 py-2.5 text-sm sm:text-base min-h-[44px] rounded-[10px]',
  };

  return (
    <button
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
