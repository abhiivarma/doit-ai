'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Check, X, ScanText, Loader2 } from 'lucide-react';
import { toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { Button } from '@/components/ui/Button';

const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function renderCroppedBlob(imageUrl: string, zoomPercent: number): Promise<Blob | null> {
  if (typeof window === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = imageUrl;
    });
    const zoom = Math.max(0.8, Math.min(1.6, zoomPercent / 100));
    const srcW = img.naturalWidth || img.width || 800;
    const srcH = img.naturalHeight || img.height || 600;
    const cropFactor = zoom > 1 ? 1 / zoom : 1;
    const cropW = Math.max(1, Math.round(srcW * cropFactor));
    const cropH = Math.max(1, Math.round(srcH * cropFactor));
    const sx = Math.max(0, Math.round((srcW - cropW) / 2));
    const sy = Math.max(0, Math.round((srcH - cropH) / 2));

    const maxOut = 1600;
    const scale = Math.min(1, maxOut / Math.max(cropW, cropH));
    const outW = Math.max(1, Math.round(cropW * scale));
    const outH = Math.max(1, Math.round(cropH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );
  } catch {
    return null;
  }
}

export function AnswerPhotoCrop({
  onConfirmDescription,
  cloudOcrEnabled = false,
  language = 'en-IN',
}: {
  onConfirmDescription: (caption: string) => void;
  cloudOcrEnabled?: boolean;
  language?: string;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [zoomCrop, setZoomCrop] = useState(100);
  const [transcriptionNote, setTranscriptionNote] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [scanningOcr, setScanningOcr] = useState(false);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);

    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      setPhotoError('Unsupported image format. Please choose a JPEG, PNG, or WEBP photo.');
      return;
    }
    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Image must be between 1 byte and 12 MB.');
      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setZoomCrop(100);
  };

  const clearPhoto = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setTranscriptionNote('');
    setPhotoError(null);
    setZoomCrop(100);
  };

  const handleRunCloudOcr = async () => {
    if (!previewUrl || scanningOcr) return;
    setPhotoError(null);
    setScanningOcr(true);
    try {
      const croppedBlob = await renderCroppedBlob(previewUrl, zoomCrop);
      if (!croppedBlob) {
        setPhotoError('Could not prepare cropped image.');
        return;
      }
      const fd = new FormData();
      fd.append('file', new File([croppedBlob], 'handwritten-crop.png', { type: 'image/png' }));
      fd.append('confirmCloudOcr', 'true');
      fd.append('language', toSarvamTtsLanguage(language));
      const res = await fetch('/api/materials/extract', { method: 'POST', body: fd });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        setPhotoError(`Cloud OCR request failed (HTTP ${res.status}). Type your summary manually.`);
        return;
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: { pages?: Array<{ page: number; text: string }> };
        error?: { message?: string };
      };
      if (!json.ok || !json.data?.pages?.length) {
        setPhotoError(json.error?.message ?? 'Could not read handwriting from cropped image.');
        return;
      }
      const extracted = json.data.pages
        .map((p) => p.text.trim())
        .filter(Boolean)
        .join(' ')
        .trim();
      if (!extracted) {
        setPhotoError('No readable text detected in crop. Type key steps below.');
        return;
      }
      setTranscriptionNote((prev) => (prev.trim() ? `${prev.trim()} ${extracted}` : extracted));
    } catch {
      setPhotoError('Cloud OCR unavailable right now. Summarize your note below.');
    } finally {
      setScanningOcr(false);
    }
  };

  const handleConfirm = async () => {
    if (!previewUrl) return;
    const croppedBlob = await renderCroppedBlob(previewUrl, zoomCrop);
    const cropLabel = croppedBlob
      ? `Attached cropped handwritten answer image (${zoomCrop}% crop)`
      : 'Attached handwritten answer image';
    onConfirmDescription(transcriptionNote.trim() || cropLabel);
    clearPhoto();
  };

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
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

      {photoError && (
        <p role="alert" className="text-xs text-[#FF7B72]">
          {photoError}
        </p>
      )}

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
            <label htmlFor="answer-crop-zoom">Crop zoom:</label>
            <input
              id="answer-crop-zoom"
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
            className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] placeholder:text-[#8594AA]"
          />
          <div className="flex flex-wrap gap-2">
            {cloudOcrEnabled && (
              <Button
                size="sm"
                variant="secondary"
                disabled={scanningOcr}
                onClick={handleRunCloudOcr}
              >
                {scanningOcr ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ScanText className="w-3.5 h-3.5" />
                )}
                {scanningOcr ? 'Reading Crop...' : 'Extract Text (Cloud OCR)'}
              </Button>
            )}
            <Button size="sm" variant="mint" disabled={scanningOcr} onClick={handleConfirm}>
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
