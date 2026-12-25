'use client';

import { useState } from 'react';
import { ImagePlus, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export function AnswerPhotoCrop({
  onConfirmDescription,
}: {
  onConfirmDescription: (caption: string) => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [zoomCrop, setZoomCrop] = useState(100);
  const [transcriptionNote, setTranscriptionNote] = useState('');

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  };

  const clearPhoto = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setTranscriptionNote('');
  };

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-[#F7F8F8]">
          <ImagePlus className="w-4 h-4 text-[#D0D6E0]" />
          <span>Optional Handwritten Answer Photo (Explicit Crop &amp; Confirm)</span>
        </div>
        {!previewUrl && (
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#141516] border border-[#23252A] text-xs font-medium text-[#F7F8F8] hover:border-[#34343A] cursor-pointer">
            Upload Image
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} />
          </label>
        )}
      </div>

      {previewUrl && (
        <div className="space-y-3">
          <div className="relative h-44 rounded-[10px] overflow-hidden border border-dashed border-[#27A644]/50 bg-[#08090A] flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt="Written answer preview"
              style={{ transform: `scale(${zoomCrop / 100})` }}
              className="max-h-full max-w-full object-contain transition-transform"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-[#8A8F98]">
            <span>Crop zoom:</span>
            <input
              type="range"
              min={80}
              max={160}
              value={zoomCrop}
              onChange={(e) => setZoomCrop(Number(e.target.value))}
              className="flex-1 accent-[#27A644]"
            />
            <span className="font-timer tabular-nums">{zoomCrop}%</span>
          </div>
          <input
            value={transcriptionNote}
            onChange={(e) => setTranscriptionNote(e.target.value)}
            placeholder="Summarize or confirm key equation from your handwritten note (e.g., t1/2 = ln(2)/k)..."
            className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] placeholder:text-[#62666D]"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="mint"
              onClick={() => {
                onConfirmDescription(transcriptionNote.trim() || 'Attached handwritten answer image');
                clearPhoto();
              }}
            >
              <Check className="w-3.5 h-3.5" />
              Confirm &amp; Attach to Answer
            </Button>
            <Button size="sm" variant="ghost" onClick={clearPhoto}>
              <X className="w-3.5 h-3.5" />
              Discard Photo
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
