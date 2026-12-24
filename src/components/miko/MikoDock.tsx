'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, MessageSquare, Mic } from 'lucide-react';
import type { MikoAnimationState } from '@/lib/contracts/entities';
import { MIKO_STATE_LABELS } from '@/features/miko/phrases';
import { StaticMiko } from './StaticMiko';
import { MikoCaption } from './Caption';

const LazyMikoCanvas = dynamic(() => import('./MikoCanvas').then((m) => m.MikoCanvas), {
  ssr: false,
  loading: () => <StaticMiko state="idle" size={132} />,
});

export interface MikoDockProps {
  mikoName?: string;
  state: MikoAnimationState;
  caption: string | null;
  romanizedCaption?: string | null;
  visorColor?: string;
  visorStyle?: string;
  accessory?: string;
  shellTheme?: string;
  gazeX?: number;
  gazeY?: number;
  lowPowerMode?: boolean;
  reducedMotion?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  onAskMiko?: () => void;
  onVoiceAsk?: () => void;
  draggable?: boolean;
  centered?: boolean;
  size?: number;
}

export function MikoDock({
  mikoName = 'MIKO',
  state,
  caption,
  romanizedCaption,
  visorColor,
  visorStyle,
  accessory,
  shellTheme,
  gazeX = 0,
  gazeY = 0,
  lowPowerMode = false,
  reducedMotion = false,
  muted = false,
  onToggleMute,
  onAskMiko,
  onVoiceAsk,
  draggable = true,
  centered = false,
  size = 138,
}: MikoDockProps) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartRef = useRef<{ px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!draggable || centered) return;
    if ((e.target as HTMLElement).closest('button')) return;
    setDragging(true);
    dragStartRef.current = {
      px: e.clientX,
      py: e.clientY,
      ox: offset.x,
      oy: offset.y,
      moved: false,
    };
  };

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.px;
      const dy = e.clientY - dragStartRef.current.py;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragStartRef.current.moved = true;
      }
      const nextX = Math.max(-window.innerWidth + 160, Math.min(20, dragStartRef.current.ox + dx));
      const nextY = Math.max(-window.innerHeight + 200, Math.min(20, dragStartRef.current.oy + dy));
      setOffset({ x: nextX, y: nextY });
    };
    const handleUp = () => {
      setDragging(false);
      dragStartRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragging]);

  const resetPosition = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  if (centered) {
    return (
      <div className="flex flex-col items-center gap-2 bg-transparent">
        <LazyMikoCanvas
          state={state}
          visorColor={visorColor}
          visorStyle={visorStyle}
          accessory={accessory}
          shellTheme={shellTheme}
          gazeX={gazeX}
          gazeY={gazeY}
          lowPowerMode={lowPowerMode}
          reducedMotion={reducedMotion}
          size={size}
        />
        {caption && (
          <MikoCaption
            mikoName={mikoName}
            caption={caption}
            romanizedCaption={romanizedCaption}
            muted={muted}
            onToggleMute={onToggleMute}
          />
        )}
      </div>
    );
  }

  // Zero-background floating bot: only MIKO renders cleanly over the environment,
  // with subtle translucent hover/action pills appearing outside without boxing MIKO.
  return (
    <div
      onPointerDown={onPointerDown}
      style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
      className={`fixed bottom-28 right-2 sm:bottom-20 sm:right-4 z-30 flex flex-col items-end gap-1.5 group bg-transparent scale-[0.76] sm:scale-100 origin-bottom-right ${
        draggable ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      <MikoCaption
        mikoName={mikoName}
        caption={caption}
        romanizedCaption={romanizedCaption}
        muted={muted}
        onToggleMute={onToggleMute}
      />

      <div className="relative flex flex-col items-center bg-transparent">
        <LazyMikoCanvas
          state={state}
          visorColor={visorColor}
          visorStyle={visorStyle}
          accessory={accessory}
          shellTheme={shellTheme}
          gazeX={gazeX}
          gazeY={gazeY}
          lowPowerMode={lowPowerMode}
          reducedMotion={reducedMotion}
          size={size}
        />

        {/* Ultra-minimal hover action bar — completely hidden at rest so ONLY the bot is visible */}
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex items-center gap-1 -mt-2">
          <span className="text-[10px] text-[#D0D6E0] px-2 py-0.5 rounded-full bg-[#08090A]/80 border border-[#23252A]">
            {MIKO_STATE_LABELS[state]}
          </span>
          {(offset.x !== 0 || offset.y !== 0) && (
            <button
              type="button"
              onClick={resetPosition}
              className="inline-flex items-center gap-1 text-[10px] text-[#8DD6FF] px-2 py-0.5 rounded-full bg-[#08090A]/80 border border-[#23252A] hover:border-[#34343A]"
              title="Reset corner position"
            >
              <RotateCcw className="w-2.5 h-2.5" />
            </button>
          )}
          {onVoiceAsk && (
            <button
              type="button"
              onClick={onVoiceAsk}
              title="Voice Ask MIKO (Auto-mic & speak)"
              className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#238636] text-white border border-[#3FB950]/50 hover:bg-[#2EA043]"
            >
              <Mic className="w-2.5 h-2.5" />
              Speak
            </button>
          )}
          {onAskMiko && (
            <button
              type="button"
              onClick={onAskMiko}
              className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#141516]/90 text-[#F7F8F8] border border-[#23252A] hover:border-[#34343A]"
            >
              <MessageSquare className="w-2.5 h-2.5" />
              Ask
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
