'use client';

import { useMemo, useState } from 'react';
import { BookOpen, ZoomIn, ZoomOut, FileText } from 'lucide-react';
import { sortChunksInOrder } from '@/features/learning/chunk';
import type { MaterialChunk } from '@/lib/contracts/entities';

export function SourceViewer({
  chunks,
  activeSourceCode,
  activePage,
  activeSelectionKey,
}: {
  chunks: MaterialChunk[];
  activeSourceCode?: string;
  activePage?: number;
  activeSelectionKey?: string | number;
}) {
  const [zoom, setZoom] = useState(100);
  const activeTarget = `${activeSourceCode ?? ''}:${activePage ?? ''}:${activeSelectionKey ?? ''}`;
  const [selection, setSelection] = useState<{
    forActiveTarget: string;
    chunkId: string;
  } | null>(null);

  const orderedChunks = useMemo(() => sortChunksInOrder(chunks), [chunks]);

  if (orderedChunks.length === 0) {
    return (
      <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 min-h-[260px] flex flex-col items-center justify-center text-center text-sm text-[#8A8F98]">
        <FileText className="w-6 h-6 mx-auto mb-2 text-[#62666D]" />
        <p>No source material linked yet. Upload an image, PDF, or notes in Materials or My Courses to view passages here.</p>
      </div>
    );
  }

  const manualMatch =
    selection && selection.forActiveTarget === activeTarget
      ? orderedChunks.find((c) => c.id === selection.chunkId)
      : undefined;

  const activeMatch = activeSourceCode
    ? (activePage !== undefined
        ? orderedChunks.find((c) => c.sourceCode === activeSourceCode && c.page === activePage)
        : undefined) ?? orderedChunks.find((c) => c.sourceCode === activeSourceCode)
    : activePage !== undefined
      ? orderedChunks.find((c) => c.page === activePage)
      : undefined;

  const current = manualMatch ?? activeMatch ?? orderedChunks[0];

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] overflow-hidden flex flex-col min-h-[260px]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#23252A] bg-[#141516]">
        <div className="flex items-center gap-2 overflow-x-auto">
          <BookOpen className="w-4 h-4 text-[#D0D6E0] shrink-0" />
          {orderedChunks.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelection({ forActiveTarget: activeTarget, chunkId: c.id })}
              className={`px-2.5 py-1 rounded-[7px] text-xs font-medium whitespace-nowrap transition ${
                c.id === current.id
                  ? 'bg-[#18191A] text-[#F7F8F8] border border-[#23252A]'
                  : 'bg-transparent text-[#8A8F98] hover:text-[#F7F8F8]'
              }`}
            >
              {c.sourceCode} • p.{c.page}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(85, z - 15))}
            aria-label="Zoom out source"
            className="p-1.5 rounded-[7px] bg-[#0F1011] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-timer text-xs text-[#8A8F98] w-11 text-center tabular-nums">{zoom}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(150, z + 15))}
            aria-label="Zoom in source"
            className="p-1.5 rounded-[7px] bg-[#0F1011] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-5 overflow-auto max-h-[380px]">
        <div style={{ fontSize: `${(15 * zoom) / 100}px` }} className="space-y-3 leading-relaxed text-[#F7F8F8]">
          <div className="flex items-center justify-between text-xs text-[#D0D6E0] font-semibold">
            <span>{current.title}</span>
            <span className="px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#27A644]">
              Source {current.sourceCode} • Page {current.page}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[#D0D6E0]">{current.excerpt}</p>
        </div>
      </div>
    </div>
  );
}
