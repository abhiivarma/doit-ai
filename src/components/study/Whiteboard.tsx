'use client';

import React, { useMemo, useRef, useState } from 'react';
import 'katex/dist/katex.min.css';
import katex from 'katex';
import {
  Pen,
  Highlighter,
  Eraser,
  RotateCcw,
  StepForward,
  StepBack,
  Languages,
  Trash2,
  Undo2,
  Download,
  Loader2,
} from 'lucide-react';
import type { WhiteboardOp } from '@/lib/contracts/entities';

function SafeKatex({ latex }: { latex: string }) {
  let html: string | null = null;
  try {
    html = katex.renderToString(latex, {
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      maxSize: 500,
      maxExpand: 100,
    });
  } catch {
    html = null;
  }
  return html !== null ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <span>{latex}</span>;
}

const INK_SWATCHES = [
  { hex: '#0F172A', label: 'Ink Black' },
  { hex: '#2563EB', label: 'Cobalt Blue' },
  { hex: '#059669', label: 'Emerald Green' },
  { hex: '#DC2626', label: 'Crimson Red' },
  { hex: '#D97706', label: 'Amber Gold' },
];

export function Whiteboard({
  ops = [],
  onAskTelugu,
  explaining = false,
}: {
  ops?: WhiteboardOp[];
  onAskTelugu?: () => void;
  explaining?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<ImageData[]>([]);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [tool, setTool] = useState<'pen' | 'highlighter' | 'eraser'>('pen');
  const [penColor, setPenColor] = useState('#0F172A');
  const [strokeSize, setStrokeSize] = useState<number>(3);
  const [drawing, setDrawing] = useState(false);

  const sortedSteps = useMemo(
    () => Array.from(new Set(ops.map((o) => o.stepIndex))).sort((a, b) => a - b),
    [ops]
  );
  const totalSteps = sortedSteps.length;
  const opsSignature = useMemo(
    () => ops.map((o) => `${o.id}:${o.stepIndex}:${o.type}:${o.content}`).join('|'),
    [ops]
  );
  const [stepSelection, setStepSelection] = useState<{
    signature: string;
    cursor: number;
  } | null>(null);

  const activeCursor =
    totalSteps === 0
      ? 0
      : stepSelection && stepSelection.signature === opsSignature
        ? Math.max(0, Math.min(totalSteps - 1, stepSelection.cursor))
        : totalSteps - 1;

  const pushSnapshot = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || canvas.width <= 0 || canvas.height <= 0) return;
    try {
      historyRef.current = [...historyRef.current.slice(-14), ctx.getImageData(0, 0, canvas.width, canvas.height)];
    } catch {
      // ignore canvas read errors
    }
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || historyRef.current.length === 0) return;
    const prev = historyRef.current.pop();
    if (prev) ctx.putImageData(prev, 0, 0);
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pushSnapshot();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    lastPointRef.current = { x, y };
    if (tool === 'eraser') {
      ctx.clearRect(x - 14, y - 14, 28, 28);
    }
    setDrawing(true);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const prev = lastPointRef.current ?? { x, y };

    if (tool === 'eraser') {
      ctx.clearRect(x - 14, y - 14, 28, 28);
    } else if (tool === 'highlighter') {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = penColor === '#0F172A' ? '#FBBF24' : penColor;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.strokeStyle = penColor;
      ctx.lineWidth = strokeSize;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    lastPointRef.current = { x, y };
  };

  const endDraw = () => {
    lastPointRef.current = null;
    setDrawing(false);
  };

  const clearSketch = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushSnapshot();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `doit-whiteboard-${Date.now()}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  };

  const activeStepValue = totalSteps > 0 ? sortedSteps[activeCursor] : -1;
  const shownOps = totalSteps > 0 ? ops.filter((o) => o.stepIndex <= activeStepValue) : [];

  return (
    <div className="rounded-[12px] bg-[#FFFFFF] border border-[#CBD5E1] overflow-hidden shadow-lg text-[#0F172A]">
      {/* Crisp Excalidraw-inspired light paper toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-xs font-medium transition ${
              tool === 'pen' ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <Pen className="w-3.5 h-3.5" />
            Pen
          </button>
          <button
            type="button"
            onClick={() => setTool('highlighter')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-xs font-medium transition ${
              tool === 'highlighter' ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" />
            Marker
          </button>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] text-xs font-medium transition ${
              tool === 'eraser' ? 'bg-[#0F172A] text-white' : 'bg-white border border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
            Eraser
          </button>

          <div className="flex items-center gap-1 px-1.5 border-l border-[#E2E8F0]">
            {INK_SWATCHES.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => {
                  if (tool === 'eraser') setTool('pen');
                  setPenColor(c.hex);
                }}
                aria-label={c.label}
                title={c.label}
                className={`w-5 h-5 rounded-full border-2 transition ${
                  penColor === c.hex && tool !== 'eraser' ? 'border-[#0F172A] scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <select
            aria-label="Pen width"
            value={strokeSize}
            onChange={(e) => setStrokeSize(Number(e.target.value))}
            className="rounded-[6px] bg-white border border-[#CBD5E1] px-1.5 py-1 text-[11px] text-[#334155]"
          >
            <option value={2}>Thin</option>
            <option value={3}>Medium</option>
            <option value={6}>Bold</option>
          </select>

          <button
            type="button"
            onClick={handleUndo}
            className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
            title="Undo stroke"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={clearSketch}
            className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#DC2626]"
            title="Clear canvas"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
            title="Save sketch PNG"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {totalSteps > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setStepSelection({
                    signature: opsSignature,
                    cursor: Math.max(0, activeCursor - 1),
                  })
                }
                className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
                title="Step back"
              >
                <StepBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setStepSelection({
                    signature: opsSignature,
                    cursor: 0,
                  })
                }
                className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
                title="Replay steps"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setStepSelection({
                    signature: opsSignature,
                    cursor: Math.min(totalSteps - 1, activeCursor + 1),
                  })
                }
                className="p-1.5 rounded-[7px] bg-white border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
                title="Next step"
              >
                <StepForward className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-timer text-[#475569] px-1">
                Step {activeCursor + 1}/{totalSteps}
              </span>
            </>
          )}
          {onAskTelugu && (
            <button
              type="button"
              disabled={explaining}
              onClick={() => {
                setStepSelection(null);
                onAskTelugu();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[7px] bg-[#0F172A] text-xs text-white font-medium hover:bg-[#1E293B] disabled:opacity-60"
            >
              {explaining ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Languages className="w-3.5 h-3.5" />
              )}
              Explain in Telugu
            </button>
          )}
        </div>
      </div>

      {/* Pure White Excalidraw Dot-Grid Stage + Interactive Ink Canvas */}
      <div className="relative h-[340px] w-full overflow-auto bg-[#FFFFFF] bg-[radial-gradient(#CBD5E1_1px,transparent_1px)] [background-size:20px_20px]">
        <div className="relative p-4 space-y-2.5 pointer-events-none">
          {shownOps.length === 0 ? (
            <p className="text-xs text-[#64748B]">
              White paper canvas ready — draw freely with your pen/mouse or ask MIKO for step-by-step diagrams &amp; formulas.
            </p>
          ) : (
            shownOps.map((op) => (
              <div
                key={op.id}
                className={`rounded-[8px] px-3.5 py-2.5 max-w-xl border shadow-xs ${
                  op.type === 'highlight'
                    ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#78350F]'
                    : op.type === 'shape'
                      ? 'bg-[#ECFDF5] border-[#10B981] text-[#064E3B]'
                      : 'bg-[#FFFFFF]/95 border-[#CBD5E1] text-[#0F172A]'
                }`}
              >
                {op.type === 'formula' ? (
                  <div className="text-base text-[#0F172A] overflow-x-auto max-w-full">
                    <SafeKatex latex={op.content} />
                  </div>
                ) : (
                  <p className="text-sm font-medium break-words">{op.content}</p>
                )}
              </div>
            ))
          )}
        </div>

        <canvas
          ref={canvasRef}
          width={920}
          height={340}
          onPointerDown={startDraw}
          onPointerMove={moveDraw}
          onPointerUp={endDraw}
          onPointerLeave={endDraw}
          className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
        />
      </div>
    </div>
  );
}
