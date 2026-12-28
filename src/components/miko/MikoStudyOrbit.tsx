'use client';

import React from 'react';

/**
 * Subtle Doctor Strange-inspired floating study artifacts orbiting around 3D MIKO:
 * - Arcane dashed study geometry rings
 * - Open book with gently flipping page
 * - Warm glowing desk study lamp
 * - Mini laptop with animated typing lines & blinking cursor
 * - Tiny floating sparkle stars & stacked books
 *
 * Strictly pointer-events-none, GPU-only transforms/opacity, and reduced-motion safe.
 */
export function MikoStudyOrbit() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible select-none z-0"
    >
      {/* Rotating Doctor Strange-style arcane study geometry rings */}
      <svg
        viewBox="0 0 340 340"
        className="w-[310px] h-[310px] sm:w-[350px] sm:h-[350px] opacity-65 miko-orbit-spin"
        fill="none"
      >
        <circle
          cx="170"
          cy="170"
          r="150"
          stroke="url(#arcane-ring-grad)"
          strokeWidth="1.4"
          strokeDasharray="7 8"
        />
        <circle
          cx="170"
          cy="170"
          r="130"
          stroke="#8B95FF"
          strokeOpacity="0.5"
          strokeWidth="1.1"
          strokeDasharray="18 10 4 10"
        />
        {/* Inner rotated square runes */}
        <rect
          x="78"
          y="78"
          width="184"
          height="184"
          stroke="#3FB950"
          strokeOpacity="0.32"
          strokeWidth="1.1"
          transform="rotate(45 170 170)"
        />
        <rect
          x="88"
          y="88"
          width="164"
          height="164"
          stroke="#E3B341"
          strokeOpacity="0.28"
          strokeWidth="1.1"
          transform="rotate(15 170 170)"
        />
        <defs>
          <linearGradient id="arcane-ring-grad" x1="0" y1="0" x2="340" y2="340">
            <stop offset="0%" stopColor="#3FB950" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#E3B341" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#5E6AD2" stopOpacity="0.8" />
          </linearGradient>
        </defs>
      </svg>

      {/* Top-Left: Floating Open Book with Turning Pages */}
      <div className="miko-artifact-float-a absolute -left-3 sm:-left-10 top-6 sm:top-4 z-20 flex items-center justify-center">
        <svg viewBox="0 0 64 46" className="w-12 h-9 sm:w-14 sm:h-10 drop-shadow-[0_4px_12px_rgba(63,185,80,0.28)]" fill="none">
          {/* Spine & cover */}
          <path d="M6 12 Q18 6 32 14 Q46 6 58 12 L58 38 Q46 32 32 40 Q18 32 6 38 Z" fill="#1E293B" stroke="#3FB950" strokeWidth="1.5" strokeOpacity="0.7" />
          {/* Left page */}
          <path d="M9 13 Q20 8 31 15 L31 37 Q20 30 9 35 Z" fill="#E2E8F0" fillOpacity="0.9" />
          {/* Right page */}
          <path d="M55 13 Q44 8 33 15 L33 37 Q44 30 55 35 Z" fill="#CBD5E1" fillOpacity="0.86" />
          {/* Faint text lines */}
          <path d="M13 19 H26 M13 24 H25 M13 29 H22" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M38 19 H50 M38 24 H49 M38 29 H46" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          {/* Animated flipping center page */}
          <path
            d="M32 14 Q42 8 51 13 L51 34 Q42 29 32 36 Z"
            fill="#F8FAFC"
            stroke="#94A3B8"
            strokeWidth="0.8"
            className="miko-page-turn"
            style={{ transformOrigin: '32px 25px' }}
          />
        </svg>
      </div>

      {/* Top-Right: Floating Classic Table Lamp */}
      <div className="miko-artifact-float-b absolute -right-2 sm:-right-9 top-4 sm:top-3 z-20 flex items-center justify-center">
        <svg viewBox="0 0 60 68" className="w-11 h-12 sm:w-13 sm:h-14 drop-shadow-[0_0_16px_rgba(227,179,65,0.35)]" fill="none">
          {/* Soft warm downward light cone */}
          <path d="M16 30 L5 60 H55 L44 30 Z" fill="url(#lamp-beam)" className="miko-lamp-glow" />
          {/* Classic stepped base */}
          <ellipse cx="30" cy="59" rx="12" ry="3.5" fill="#9A7B3E" />
          <path d="M21 57 C21 54 25 52.5 30 52.5 C35 52.5 39 54 39 57 V58.5 H21 Z" fill="#C9A255" stroke="#85652B" strokeWidth="0.8" />
          {/* Straight brass stem */}
          <rect x="28.2" y="30" width="3.6" height="23.5" rx="1.5" fill="#D4AF62" stroke="#85652B" strokeWidth="0.7" />
          {/* Tiny pull-chain & bead */}
          <line x1="36.5" y1="30" x2="36.5" y2="39" stroke="#E3C378" strokeWidth="1" strokeLinecap="round" />
          <circle cx="36.5" cy="40.2" r="1.4" fill="#FDE68A" />
          {/* Subtle warm bulb peeking beneath shade */}
          <ellipse cx="30" cy="30.5" rx="4.2" ry="2.6" fill="#FEF3C7" />
          {/* Classic flared lampshade */}
          <path
            d="M19 10 H41 L49 30 H11 Z"
            fill="url(#classic-shade)"
            stroke="#E3B341"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Top & bottom shade trim */}
          <path d="M19 10 H41" stroke="#FDE68A" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M11 30 H49" stroke="#D9A441" strokeWidth="1.6" strokeLinecap="round" />
          <defs>
            <linearGradient id="classic-shade" x1="30" y1="10" x2="30" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF7DB" stopOpacity="0.95" />
              <stop offset="65%" stopColor="#F5D07A" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#E3B341" stopOpacity="0.9" />
            </linearGradient>
            <linearGradient id="lamp-beam" x1="30" y1="30" x2="30" y2="60" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {/* Bottom-Right: Mini Floating Laptop Typing */}
      <div className="miko-artifact-float-c absolute -right-3 sm:-right-10 bottom-6 sm:bottom-8 z-20 flex items-center justify-center">
        <svg viewBox="0 0 64 46" className="w-12 h-9 sm:w-14 sm:h-10 drop-shadow-[0_4px_12px_rgba(94,106,210,0.3)]" fill="none">
          {/* Screen frame */}
          <rect x="10" y="6" width="44" height="27" rx="3.5" fill="#0F172A" stroke="#8B95FF" strokeWidth="1.5" strokeOpacity="0.75" />
          {/* Animated typing lines */}
          <rect x="15" y="12" width="18" height="2.4" rx="1.2" fill="#3FB950" className="miko-type-line-1" />
          <rect x="15" y="17.5" width="26" height="2.4" rx="1.2" fill="#8DD6FF" className="miko-type-line-2" />
          <rect x="15" y="23" width="14" height="2.4" rx="1.2" fill="#E3B341" className="miko-type-line-3" />
          {/* Blinking cursor */}
          <rect x="31" y="22.4" width="2" height="3.8" rx="0.5" fill="#F8FAFC" className="miko-cursor-blink" />
          {/* Laptop base */}
          <path d="M4 36 H60 L56 41 H8 Z" fill="#334155" stroke="#64748B" strokeWidth="1" />
        </svg>
      </div>

      {/* Bottom-Left: Tiny Floating Stacked Books */}
      <div className="miko-artifact-float-b absolute -left-2 sm:-left-8 bottom-8 sm:bottom-10 z-20 flex items-center justify-center">
        <svg viewBox="0 0 54 44" className="w-10 h-8 sm:w-11 sm:h-9 drop-shadow-[0_4px_10px_rgba(0,0,0,0.35)]" fill="none">
          <rect x="6" y="28" width="42" height="9" rx="2.5" fill="#238636" stroke="#3FB950" strokeWidth="1.1" />
          <path d="M12 31 H44" stroke="#E2E8F0" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="10" y="18" width="35" height="9" rx="2.5" fill="#4338CA" stroke="#8B95FF" strokeWidth="1.1" />
          <path d="M15 21 H41" stroke="#E2E8F0" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="14" y="9" width="27" height="8" rx="2" fill="#B45309" stroke="#F59E0B" strokeWidth="1.1" />
        </svg>
      </div>

      {/* Subtle twinkling rune sparkles */}
      <svg viewBox="0 0 24 24" className="absolute top-1/2 -left-4 w-3.5 h-3.5 text-[#E3B341]/75 miko-sparkle-twinkle">
        <path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill="currentColor" />
      </svg>
      <svg viewBox="0 0 24 24" className="absolute top-1/3 -right-3 w-3 h-3 text-[#3FB950]/75 miko-sparkle-twinkle" style={{ animationDelay: '1.1s' }}>
        <path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill="currentColor" />
      </svg>
    </div>
  );
}
