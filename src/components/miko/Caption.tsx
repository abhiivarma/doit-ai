'use client';

import type { ReactNode } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

export function MikoCaption({
  mikoName = 'MIKO',
  caption,
  romanizedCaption,
  muted,
  onToggleMute,
  actionSlot,
}: {
  mikoName?: string;
  caption: string | null;
  romanizedCaption?: string | null;
  muted?: boolean;
  onToggleMute?: () => void;
  actionSlot?: ReactNode;
}) {
  if (!caption) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[10px] bg-[#0F1011]/95 border border-[#23252A] px-3.5 py-2.5 text-xs text-[#F7F8F8] shadow-xl max-w-[270px]"
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-semibold text-[#8DD6FF] uppercase tracking-wider text-[10px]">
          {mikoName}
        </span>
        {onToggleMute && (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute MIKO' : 'Mute MIKO'}
            className="text-[#8A8F98] hover:text-[#F7F8F8] p-0.5 rounded"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      <p className="leading-relaxed text-[#F7F8F8]">{caption}</p>
      {romanizedCaption && (
        <p className="mt-1 text-[11px] text-[#8A8F98] italic">{romanizedCaption}</p>
      )}
      {actionSlot && <div className="mt-2">{actionSlot}</div>}
    </div>
  );
}
