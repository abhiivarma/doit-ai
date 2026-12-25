'use client';

import type { StudyLanguage, StudyMaterial } from '@/lib/contracts/entities';
import { toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { extractMaterialLocally } from '@/features/learning/extract';
import { extractTranscriptFromMediaFile } from '@/features/learning/videoExtract';

export interface DocumentReadResult {
  ok: boolean;
  pages: Array<{ page: number; text: string; uncertain?: boolean }>;
  extractionState: StudyMaterial['extractionState'];
  usedSarvamDocAi: boolean;
  sourcePrefix: string;
  note?: string;
}

const MAX_OCR_UPLOAD_BYTES = 7.5 * 1024 * 1024;
const TARGET_IMAGE_COMPRESS_THRESHOLD = 3 * 1024 * 1024;

/**
 * Downscales oversized camera photos (>3 MB) on an offscreen canvas so mobile/DSLR syllabus
 * images always upload smoothly within the 8 MB Sarvam Document AI limit without losing text legibility.
 */
async function prepareImageForOcr(file: File): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }
  if (file.size <= TARGET_IMAGE_COMPRESS_THRESHOLD) {
    return file;
  }

  try {
    const bitmapUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode error'));
      el.src = bitmapUrl;
    });
    URL.revokeObjectURL(bitmapUrl);

    const maxDim = 2200;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
    );
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'syllabus';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/**
 * Reads uploaded PDF, DOCX, ZIP, image, video/audio, or plain-text files using
 * Sarvam Document AI (`/doc-ai/v1/job/parse`) when server OCR is active, or local browser extraction.
 */
export async function readDocumentWithSarvamOrLocal(
  file: File,
  opts: {
    preferSarvamReader: boolean;
    cloudOcrEnabled: boolean;
    liveSarvamReady: boolean;
    language?: StudyLanguage;
  }
): Promise<DocumentReadResult> {
  const lower = file.name.toLowerCase();

  if (file.type.startsWith('video/') || file.type.startsWith('audio/')) {
    const mediaRes = await extractTranscriptFromMediaFile(file, {
      language: opts.language ?? 'en-IN',
      cloudOcrEnabled: opts.cloudOcrEnabled,
      liveSarvamReady: opts.liveSarvamReady,
    });
    return {
      ok: mediaRes.ok && mediaRes.text.trim().length > 0,
      pages: mediaRes.ok && mediaRes.text.trim() ? [{ page: 1, text: mediaRes.text }] : [],
      extractionState: 'cloud_ocr',
      usedSarvamDocAi: false,
      sourcePrefix: 'VID',
      note: mediaRes.note,
    };
  }

  if (file.type === 'text/plain' || lower.endsWith('.txt') || lower.endsWith('.md')) {
    const txt = (await file.text()).trim();
    return {
      ok: txt.length > 0,
      pages: txt ? [{ page: 1, text: txt }] : [],
      extractionState: 'local_text',
      usedSarvamDocAi: false,
      sourcePrefix: 'DOC',
      note: txt ? 'Loaded text document cleanly.' : 'Document had no readable text.',
    };
  }

  const preparedFile = await prepareImageForOcr(file);
  const isImageByExt = /\.(png|jpe?g|webp|tiff?|bmp)$/i.test(lower);
  const requiresDocAiOnly =
    preparedFile.type.startsWith('image/') ||
    isImageByExt ||
    lower.endsWith('.docx') ||
    lower.endsWith('.zip');

  // Always call server /api/materials/extract for images & OCR documents regardless of initial client
  // capabilities hydration state — server reads .env.local directly and responds cleanly.
  const canSendToServer = preparedFile.size > 0 && preparedFile.size <= MAX_OCR_UPLOAD_BYTES;
  const shouldCallSarvamFirst =
    canSendToServer &&
    (requiresDocAiOnly || (opts.preferSarvamReader && opts.cloudOcrEnabled && opts.liveSarvamReady));

  const callExtractApiWithRetry = async (): Promise<{
    ok: boolean;
    pages?: Array<{ page: number; text: string; uncertain?: boolean }>;
    errorNote?: string;
  }> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('confirmCloudOcr', 'true');
        fd.append('language', toSarvamTtsLanguage(opts.language));

        const res = await fetch('/api/materials/extract', { method: 'POST', body: fd });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          if (res.status >= 500 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          return {
            ok: false,
            errorNote: `Document Reader server returned HTTP ${res.status}. Wait a moment and retry, or paste key points below.`,
          };
        }

        const json = (await res.json()) as {
          ok: boolean;
          data?: { pages: Array<{ page: number; text: string; uncertain?: boolean }> };
          error?: { message: string; retryable?: boolean };
        };

        if (json.ok && json.data?.pages && json.data.pages.length > 0) {
          return { ok: true, pages: json.data.pages };
        }

        if ((res.status >= 500 || json.error?.retryable) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }

        return {
          ok: false,
          errorNote: json.error?.message ?? 'Sarvam Document Reader could not read text from this file.',
        };
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        return {
          ok: false,
          errorNote:
            'Could not reach Document Reader server (connection interrupted or server restarting). Retry upload or paste key points below.',
        };
      }
    }
    return {
      ok: false,
      errorNote: 'Sarvam Document Reader could not complete right now. Please retry or paste text.',
    };
  };

  if (shouldCallSarvamFirst) {
    const serverRes = await callExtractApiWithRetry();
    if (serverRes.ok && serverRes.pages && serverRes.pages.length > 0) {
      const sortedPages = [...serverRes.pages].sort((a, b) => a.page - b.page);
      return {
        ok: true,
        pages: sortedPages,
        extractionState: 'cloud_ocr',
        usedSarvamDocAi: true,
        sourcePrefix: 'DOC',
        note: `Read ${sortedPages.length} page(s) using Sarvam Document Reader.`,
      };
    }
    if (requiresDocAiOnly) {
      return {
        ok: false,
        pages: [],
        extractionState: 'unreadable',
        usedSarvamDocAi: false,
        sourcePrefix: 'DOC',
        note: serverRes.errorNote ?? 'Sarvam Document Reader could not read text from this image.',
      };
    }
  } else if (requiresDocAiOnly && preparedFile.size > MAX_OCR_UPLOAD_BYTES) {
    return {
      ok: false,
      pages: [],
      extractionState: 'unreadable',
      usedSarvamDocAi: false,
      sourcePrefix: 'DOC',
      note: 'Image is larger than 8 MB even after optimization. Please crop closer or resize below 8 MB.',
    };
  }

  // Fallback / local digital PDF.js extraction
  const localRes = await extractMaterialLocally(preparedFile);
  if (localRes.ok && localRes.pages.length > 0) {
    return {
      ok: true,
      pages: localRes.pages
        .map((p) => ({ page: p.page, text: p.text, uncertain: p.uncertain }))
        .sort((a, b) => a.page - b.page),
      extractionState: localRes.extractionState,
      usedSarvamDocAi: false,
      sourcePrefix: 'SRC',
      note: localRes.reason ?? `Extracted ${localRes.pages.length} digital page(s) locally.`,
    };
  }

  // If local PDF had scanned image pages (unreadable text), retry Sarvam Document Reader directly!
  if (canSendToServer && lower.endsWith('.pdf')) {
    const serverRes = await callExtractApiWithRetry();
    if (serverRes.ok && serverRes.pages && serverRes.pages.length > 0) {
      const sortedPages = [...serverRes.pages].sort((a, b) => a.page - b.page);
      return {
        ok: true,
        pages: sortedPages,
        extractionState: 'cloud_ocr',
        usedSarvamDocAi: true,
        sourcePrefix: 'DOC',
        note: `Scanned PDF parsed (${sortedPages.length} page(s)) via Sarvam Document Reader.`,
      };
    }
    if (serverRes.errorNote) {
      return {
        ok: false,
        pages: [],
        extractionState: 'unreadable',
        usedSarvamDocAi: false,
        sourcePrefix: 'DOC',
        note: serverRes.errorNote,
      };
    }
  }

  return {
    ok: false,
    pages: [],
    extractionState: 'unreadable',
    usedSarvamDocAi: false,
    sourcePrefix: 'DOC',
    note: localRes.reason ?? 'Could not extract readable text from this document.',
  };
}
