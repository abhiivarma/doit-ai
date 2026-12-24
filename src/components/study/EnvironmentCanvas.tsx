'use client';

import type { StudyEnvironmentId } from '@/lib/contracts/entities';

export const ENVIRONMENT_METADATA: Record<
  StudyEnvironmentId,
  { name: string; subtitle: string; gradient: string; accent: string; hasRain?: boolean; hasStars?: boolean }
> = {
  'midnight-bedroom': {
    name: 'Cozy Midnight Bedroom',
    subtitle: 'Warm amber desk lamp & moonlit study window',
    gradient: 'radial-gradient(circle at 82% 16%, rgba(227,179,65,0.08), transparent 40%), linear-gradient(180deg, #08090A 0%, #0D1014 100%)',
    accent: '#E3B341',
    hasStars: true,
  },
  'rainy-desk': {
    name: 'Rainy Evening Desk',
    subtitle: 'Soft midnight drizzle outside a calm study pane',
    gradient: 'radial-gradient(circle at 25% 20%, rgba(88,166,255,0.08), transparent 44%), linear-gradient(180deg, #08090A 0%, #0C1117 100%)',
    accent: '#58A6FF',
    hasRain: true,
  },
  'japanese-room': {
    name: 'Japanese Study Room',
    subtitle: 'Soft shoji lantern warmth & quiet night stillness',
    gradient: 'radial-gradient(circle at 20% 28%, rgba(210,153,34,0.08), transparent 42%), linear-gradient(180deg, #090A0B 0%, #111214 100%)',
    accent: '#F0B45C',
  },
  'modern-library': {
    name: 'Modern Library Hall',
    subtitle: 'Level 3 unlock — quiet reading lamps & tall oak arches',
    gradient: 'radial-gradient(circle at 50% 15%, rgba(63,185,80,0.07), transparent 46%), linear-gradient(180deg, #08090A 0%, #0D1117 100%)',
    accent: '#3FB950',
  },
  'mountain-cabin': {
    name: 'Mountain Cabin',
    subtitle: 'Alpine twilight pine ridge & warm desk glow',
    gradient: 'radial-gradient(circle at 75% 25%, rgba(63,185,80,0.07), transparent 44%), linear-gradient(180deg, #070A0D 0%, #0D1418 100%)',
    accent: '#3FB950',
    hasStars: true,
  },
  'futuristic-lab': {
    name: 'Linear Studio Lab',
    subtitle: 'Monochrome precision grid & subtle cobalt horizon',
    gradient: 'radial-gradient(circle at 30% 25%, rgba(94,106,210,0.1), transparent 45%), linear-gradient(180deg, #07080A 0%, #0E1016 100%)',
    accent: '#5E6AD2',
  },
  'space-station': {
    name: 'Orbital Study Pod',
    subtitle: 'Starfield cupola with calm Earth horizon curve',
    gradient: 'radial-gradient(circle at 50% 88%, rgba(88,166,255,0.09), transparent 52%), linear-gradient(180deg, #050608 0%, #0A0E14 100%)',
    accent: '#58A6FF',
    hasStars: true,
  },
  'minimal-dark': {
    name: 'Minimal Obsidian (Linear)',
    subtitle: 'Pure low-glare obsidian canvas with zero visual motion',
    gradient: 'linear-gradient(180deg, #08090A 0%, #08090A 100%)',
    accent: '#8A8F98',
  },
};

export function EnvironmentCanvas({
  environment = 'midnight-bedroom',
  lowPowerMode = false,
  reducedMotion = false,
  isBreak = false,
}: {
  environment?: StudyEnvironmentId;
  lowPowerMode?: boolean;
  reducedMotion?: boolean;
  isBreak?: boolean;
}) {
  const meta = ENVIRONMENT_METADATA[environment] ?? ENVIRONMENT_METADATA['midnight-bedroom'];
  const animateAmbient = !lowPowerMode && !reducedMotion && environment !== 'minimal-dark';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-0 transition-opacity duration-500"
      style={{ background: meta.gradient }}
    >
      {environment !== 'minimal-dark' && (
        <svg
          className="absolute inset-0 w-full h-full opacity-20"
          preserveAspectRatio="xMidYMid slice"
          viewBox="0 0 1440 900"
          fill="none"
        >
          {meta.hasStars && (
            <g fill="#F7F8F8" fillOpacity="0.4">
              <circle cx="160" cy="110" r="1.5" />
              <circle cx="320" cy="80" r="1.1" />
              <circle cx="510" cy="140" r="1.6" />
              <circle cx="890" cy="95" r="1.3" />
              <circle cx="1140" cy="160" r="1.8" />
              <circle cx="1280" cy="70" r="1.3" />
            </g>
          )}
          <rect
            x="940"
            y="84"
            width="360"
            height="460"
            rx="18"
            stroke={meta.accent}
            strokeOpacity="0.18"
            strokeWidth="1.5"
          />
          <line x1="1120" y1="84" x2="1120" y2="544" stroke={meta.accent} strokeOpacity="0.12" strokeWidth="1" />
          <line x1="940" y1="314" x2="1300" y2="314" stroke={meta.accent} strokeOpacity="0.12" strokeWidth="1" />
          <path d="M0 780H1440" stroke="#23252A" strokeWidth="1.5" />
          <rect x="0" y="780" width="1440" height="120" fill="#08090A" fillOpacity="0.55" />
        </svg>
      )}

      {meta.hasRain && animateAmbient && (
        <div className="absolute inset-0 overflow-hidden opacity-35">
          {Array.from({ length: 14 }).map((_, i) => (
            <span
              key={i}
              className="animate-rain absolute top-0 w-[1px] h-10 bg-gradient-to-b from-transparent to-[#58A6FF]"
              style={{
                left: `${7 + i * 6.8}%`,
                animationDelay: `${(i * 0.19) % 1.4}s`,
                animationDuration: `${1.1 + (i % 4) * 0.2}s`,
              }}
            />
          ))}
        </div>
      )}

      {isBreak && <div className="absolute inset-0 bg-[#5E6AD2]/8 backdrop-blur-[1px]" />}
    </div>
  );
}
