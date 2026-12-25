'use client';

import type { MikoAnimationState } from '@/lib/contracts/entities';
import { cn } from '@/lib/utils';

export interface StaticMikoProps {
  state: MikoAnimationState;
  visorColor?: string;
  visorStyle?: string;
  accessory?: string;
  shellTheme?: string;
  gazeX?: number;
  gazeY?: number;
  size?: number;
  reducedMotion?: boolean;
  className?: string;
}

export function StaticMiko({
  state,
  visorColor = '#3FB950',
  visorStyle = 'visor:mint-pulse',
  accessory = 'none',
  shellTheme = 'default',
  gazeX = 0,
  gazeY = 0,
  size = 138,
  reducedMotion = false,
  className,
}: StaticMikoProps) {
  const effectiveEyeColor =
    state === 'concerned'
      ? '#F0B45C'
      : state === 'celebrating' || state === 'victory_dance'
        ? '#E3B341'
        : visorStyle === 'visor:violet-prism'
          ? '#9AA5FF'
          : visorStyle === 'visor:solar-amber'
            ? '#E3B341'
            : visorStyle === 'visor:mint-pulse'
              ? '#3FB950'
              : visorColor;

  const isBlinking = state === 'blinking' || state === 'sleeping' || state === 'taking_a_break';
  const isHappy = state === 'smiling' || state === 'greeting' || state === 'celebrating' || state === 'victory_dance';
  const isReading = state === 'reading';
  const isWriting = state === 'writing';
  const isSpeaking = state === 'speaking';

  const headRotate =
    state === 'curious'
      ? -9
      : state === 'thinking'
        ? 7
        : state === 'looking_left'
          ? -7
          : state === 'looking_right'
            ? 7
            : isReading || state === 'looking_down'
              ? 5
              : 0;

  const pupilDx =
    state === 'looking_left'
      ? -4
      : state === 'looking_right'
        ? 4
        : Math.max(-4, Math.min(4, gazeX * 4));
  const pupilDy =
    state === 'looking_down' || isReading || isWriting
      ? 3
      : Math.max(-3, Math.min(3, -gazeY * 3));

  const shellLight = shellTheme === 'shell:pearl-obsidian' ? '#ECEFF4' : '#FFFFFF';
  const shellMid = shellTheme === 'shell:pearl-obsidian' ? '#CFD6E0' : '#E9EEF5';
  const trimAccent = shellTheme === 'shell:pearl-obsidian' ? '#30363D' : '#5E6AD2';

  return (
    <div
      className={cn(
        'relative inline-flex items-center justify-center select-none bg-transparent',
        !reducedMotion && state !== 'sleeping' && state !== 'taking_a_break' && 'animate-miko-float',
        className
      )}
      style={{ width: size, height: size }}
      aria-label={`MIKO companion state: ${state}`}
      role="img"
    >
      <svg viewBox="0 0 180 180" width={size} height={size} fill="none">
        <defs>
          <radialGradient id="miko-pearl" cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor={shellLight} />
            <stop offset="68%" stopColor={shellMid} />
            <stop offset="100%" stopColor="#94A3B8" />
          </radialGradient>
          <linearGradient id="miko-obsidian" x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0%" stopColor="#12141A" />
            <stop offset="100%" stopColor="#040507" />
          </linearGradient>
        </defs>

        {/* Soft luminous levitation halo ring under bot (zero solid box) */}
        <ellipse
          cx="90"
          cy="154"
          rx="26"
          ry="5.5"
          stroke={effectiveEyeColor}
          strokeOpacity="0.6"
          strokeWidth="2.5"
        />

        {accessory === 'acc:starlight-halo' && (
          <ellipse
            cx="90"
            cy="20"
            rx="30"
            ry="7"
            stroke="#E3B341"
            strokeWidth="3"
            strokeDasharray="6 4"
          />
        )}

        <g transform={`translate(90 88) rotate(${headRotate}) translate(-90 -88)`}>
          {/* Sculpted hover pod torso */}
          <path
            d="M58 106C58 98 122 98 122 106C122 132 106 146 90 146C74 146 58 132 58 106Z"
            fill="url(#miko-pearl)"
          />
          <rect x="81" y="116" width="18" height="4.5" rx="2.25" fill={effectiveEyeColor} />

          {/* Neck recess */}
          <rect x="74" y="100" width="32" height="5" rx="2.5" fill="#18191D" />

          {/* Cute floating mitt hands */}
          <ellipse cx="44" cy={state === 'greeting' ? 76 : 114} rx="8.5" ry="12" transform={state === 'greeting' ? 'rotate(-20 44 76)' : 'rotate(14 44 114)'} fill="url(#miko-pearl)" />
          <ellipse cx="136" cy={isHappy ? 86 : 114} rx="8.5" ry="12" transform={isHappy ? 'rotate(24 136 86)' : 'rotate(-14 136 114)'} fill="url(#miko-pearl)" />

          {/* Headphones band accessory */}
          {accessory === 'acc:study-headphones' && (
            <path d="M38 76C38 40 142 40 142 76" stroke="#58A6FF" strokeWidth="5.5" strokeLinecap="round" />
          )}

          {/* Crest mini antenna */}
          <line x1="90" y1="30" x2="90" y2="39" stroke="#2A2C32" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="90" cy="27" r="4.5" fill={effectiveEyeColor} />

          {/* Smooth organic ceramic head dome */}
          <rect x="42" y="38" width="96" height="66" rx="33" fill="url(#miko-pearl)" />

          {/* Acoustic side ear discs */}
          <rect x="35" y="62" width="8" height="20" rx="4" fill="#1E2028" />
          <rect x="37" y="65" width="3" height="14" rx="1.5" fill={trimAccent} />
          <rect x="137" y="62" width="8" height="20" rx="4" fill="#1E2028" />
          <rect x="140" y="65" width="3" height="14" rx="1.5" fill={trimAccent} />

          {/* Glossy recessed obsidian face shield */}
          <rect x="52" y="48" width="76" height="45" rx="22" fill="url(#miko-obsidian)" />
          <path d="M64 53H108" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="2.2" strokeLinecap="round" />

          {/* Luminous OLED Eyes + glint dots */}
          <g transform={`translate(${pupilDx} ${pupilDy})`}>
            {isBlinking ? (
              <>
                <path d="M67 70H79" stroke={effectiveEyeColor} strokeWidth="3.5" strokeLinecap="round" />
                <path d="M101 70H113" stroke={effectiveEyeColor} strokeWidth="3.5" strokeLinecap="round" />
              </>
            ) : isHappy ? (
              <>
                <path d="M66 72C69 65 77 65 80 72" stroke={effectiveEyeColor} strokeWidth="4" strokeLinecap="round" />
                <path d="M100 72C103 65 111 65 114 72" stroke={effectiveEyeColor} strokeWidth="4" strokeLinecap="round" />
                <circle cx="62" cy="78" r="3" fill="#FF7B72" fillOpacity="0.45" />
                <circle cx="118" cy="78" r="3" fill="#FF7B72" fillOpacity="0.45" />
              </>
            ) : (
              <>
                <rect x="67" y="63" width="11" height="15" rx="5.5" fill={effectiveEyeColor} />
                <circle cx="74" cy="67" r="2.2" fill="#FFFFFF" />
                <rect x="102" y="63" width="11" height="15" rx="5.5" fill={effectiveEyeColor} />
                <circle cx="109" cy="67" r="2.2" fill="#FFFFFF" />
                <circle cx="62" cy="78" r="3" fill="#FF7B72" fillOpacity="0.32" />
                <circle cx="118" cy="78" r="3" fill="#FF7B72" fillOpacity="0.32" />
              </>
            )}
          </g>

          {/* Speaking wave / warm expression mouth */}
          {isSpeaking ? (
            <g fill={effectiveEyeColor}>
              <rect x="82" y="81" width="3.5" height="6" rx="1.75" />
              <rect x="88" y="79" width="3.5" height="10" rx="1.75" />
              <rect x="94" y="81" width="3.5" height="6" rx="1.75" />
            </g>
          ) : (
            <path d="M84 83C87 86 93 86 96 83" stroke={effectiveEyeColor} strokeWidth="2.2" strokeLinecap="round" />
          )}
        </g>
      </svg>
    </div>
  );
}
