'use client';

import { useMemo, useState } from 'react';
import { BookOpen, ZoomIn, ZoomOut, FileText } from 'lucide-react';
import { sortChunksInOrder } from '@/features/learning/chunk';
import type { MaterialChunk } from '@/lib/contracts/entities';

export function SourceViewer({
  chunks,
  activeSourceCode,
}: {
  chunks: MaterialChunk[];
  activeSourceCode?: string;
}) {
  const [zoom, setZoom] = useState(100);
  const [selection, setSelection] = useState<{
    forActiveCode: string | undefined;
    chunkId: string;
  } | null>(null);

  const orderedChunks = useMemo(() => sortChunksInOrder(chunks), [chunks]);

  if (orderedChunks.length === 0) {
    return (
      <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-6 text-center text-sm text-[#9198A1]">
        <FileText className="w-6 h-6 mx-auto mb-2 text-[#62666D]" />
        <p>No source material linked yet. Upload an image, PDF, or notes in Materials or My Courses to view passages here.</p>
      </div>
    );
  }

  const manualMatch =
    selection && selection.forActiveCode === activeSourceCode
      ? orderedChunks.find((c) => c.id === selection.chunkId)
      : undefined;

  const current =
    manualMatch ??
    (activeSourceCode ? orderedChunks.find((c) => c.sourceCode === activeSourceCode) : undefined) ??
    orderedChunks[0];

  return (
    <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] overflow-hidden flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#30363D] bg-[#161B22]">
        <div className="flex items-center gap-2 overflow-x-auto">
          <BookOpen className="w-4 h-4 text-[#8DD6FF] shrink-0" />
          {orderedChunks.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelection({ forActiveCode: activeSourceCode, chunkId: c.id })}
              className={`px-2.5 py-1 rounded-[7px] text-xs font-medium whitespace-nowrap transition ${
                c.id === current.id
                  ? 'bg-[#21262D] text-[#F0F6FC] border border-[#30363D]'
                  : 'bg-transparent text-[#8A8F98] hover:text-[#F0F6FC]'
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
            className="p-1.5 rounded-[7px] bg-[#0D1117] border border-[#30363D] text-[#8A8F98] hover:text-[#F0F6FC]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-timer text-xs text-[#9198A1] w-11 text-center tabular-nums">{zoom}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(150, z + 15))}
            aria-label="Zoom in source"
            className="p-1.5 rounded-[7px] bg-[#0D1117] border border-[#30363D] text-[#8A8F98] hover:text-[#F0F6FC]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-5 overflow-auto max-h-[380px]">
        <div style={{ fontSize: `${(15 * zoom) / 100}px` }} className="space-y-3 leading-relaxed text-[#F0F6FC]">
          <div className="flex items-center justify-between text-xs text-[#8DD6FF] font-semibold">
            <span>{current.title}</span>
            <span className="px-2 py-0.5 rounded bg-[#161B22] border border-[#30363D] text-[#3FB950]">
              Source {current.sourceCode} • Page {current.page}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[#D0D6E0]">{current.excerpt}</p>
        </div>
      </div>
    </div>
  );
}
