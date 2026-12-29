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
const TARGET_IMAGE_COMPRESS_THRESHOLD = 2.8 * 1024 * 1024;
const EXTRACT_REQUEST_TIMEOUT_MS = 44_000;

/**
 * Normalizes non-standard web images (WEBP/BMP/GIF) to PNG and downscales oversized camera photos
 * (>2.8 MB) on an offscreen canvas so mobile/DSLR syllabus images upload cleanly within the 8 MB
 * Sarvam Document AI limit without losing text legibility.
 */
async function prepareImageForOcr(file: File): Promise<File> {
  if (typeof window === 'undefined') {
    return file;
  }
  const lower = file.name.toLowerCase();
  const isTiff = file.type === 'image/tiff' || /\.(tiff?)$/i.test(lower);
  if (isTiff) {
    return file;
  }

  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower);
  if (!isImage) {
    return file;
  }

  const needsFormatNormalize =
    file.type === 'image/webp' ||
    file.type === 'image/bmp' ||
    file.type === 'image/gif' ||
    /\.(webp|bmp|gif)$/i.test(lower);

  if (!needsFormatNormalize && file.size <= TARGET_IMAGE_COMPRESS_THRESHOLD) {
    return file;
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode error'));
      el.src = bitmapUrl;
    });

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

    const preferPng = needsFormatNormalize && file.size <= TARGET_IMAGE_COMPRESS_THRESHOLD;
    const targetMime = preferPng ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), targetMime, preferPng ? undefined : 0.88)
    );
    if (!blob) return file;
    if (!needsFormatNormalize && blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'syllabus';
    const ext = targetMime === 'image/png' ? 'png' : 'jpg';
    return new File([blob], `${baseName}.${ext}`, { type: targetMime });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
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
  const preparedLower = preparedFile.name.toLowerCase();
  const isImageByExt = /\.(png|jpe?g|webp|tiff?|bmp|gif)$/i.test(preparedLower);
  const isDocx =
    preparedLower.endsWith('.docx') ||
    preparedFile.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isPdf = preparedLower.endsWith('.pdf') || preparedFile.type === 'application/pdf';
  const requiresDocAiOnly =
    preparedFile.type.startsWith('image/') ||
    isImageByExt ||
    isDocx ||
    preparedLower.endsWith('.zip');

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
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), EXTRACT_REQUEST_TIMEOUT_MS);

      try {
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('confirmCloudOcr', 'true');
        fd.append('language', toSarvamTtsLanguage(opts.language));

        const res = await fetch('/api/materials/extract', {
          method: 'POST',
          body: fd,
          signal: controller.signal,
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          if ((res.status >= 500 || res.status === 429) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 850));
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

        if ((res.status >= 500 || res.status === 429 || json.error?.retryable) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 850));
          continue;
        }

        return {
          ok: false,
          errorNote: json.error?.message ?? 'Sarvam Document Reader could not read text from this file.',
        };
      } catch (err) {
        const timedOut = err instanceof Error && err.name === 'AbortError';
        if (attempt === 0 && !timedOut) {
          await new Promise((r) => setTimeout(r, 850));
          continue;
        }
        return {
          ok: false,
          errorNote: timedOut
            ? 'Sarvam Document Reader timed out on this file. Please retry upload or paste key points below.'
            : 'Could not reach Document Reader server (connection interrupted or server restarting). Retry upload or paste key points below.',
        };
      } finally {
        clearTimeout(timeoutId);
      }
    }
    return {
      ok: false,
      errorNote: 'Sarvam Document Reader could not complete right now. Please retry or paste text.',
    };
  };

  let triedSarvam = false;
  if (shouldCallSarvamFirst) {
    triedSarvam = true;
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
        note: serverRes.errorNote ?? 'Sarvam Document Reader could not read text from this file.',
      };
    }
  } else if (requiresDocAiOnly && preparedFile.size > MAX_OCR_UPLOAD_BYTES) {
    return {
      ok: false,
      pages: [],
      extractionState: 'unreadable',
      usedSarvamDocAi: false,
      sourcePrefix: 'DOC',
      note: 'File is larger than 8 MB even after optimization. Please crop closer or resize below 8 MB.',
    };
  }

  // Fallback / local digital PDF.js extraction
  const localRes = await extractMaterialLocally(preparedFile);
  const localTotalChars = localRes.pages.reduce((sum, p) => sum + p.text.trim().length, 0);
  const localLooksScanned =
    localRes.ok &&
    localRes.pages.length > 0 &&
    localRes.pages.every((p) => p.uncertain) &&
    localTotalChars < 80;

  if (localRes.ok && localRes.pages.length > 0 && !localLooksScanned) {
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

  // If local PDF had scanned image pages (or tiny watermark text), try Sarvam Document Reader!
  if (canSendToServer && isPdf && !triedSarvam) {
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
    if (localRes.ok && localRes.pages.length > 0) {
      return {
        ok: true,
        pages: localRes.pages
          .map((p) => ({ page: p.page, text: p.text, uncertain: p.uncertain }))
          .sort((a, b) => a.page - b.page),
        extractionState: localRes.extractionState,
        usedSarvamDocAi: false,
        sourcePrefix: 'SRC',
        note: localRes.reason ?? `Extracted ${localRes.pages.length} page(s) locally.`,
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

  if (localRes.ok && localRes.pages.length > 0) {
    return {
      ok: true,
      pages: localRes.pages
        .map((p) => ({ page: p.page, text: p.text, uncertain: p.uncertain }))
        .sort((a, b) => a.page - b.page),
      extractionState: localRes.extractionState,
      usedSarvamDocAi: false,
      sourcePrefix: 'SRC',
      note: localRes.reason ?? `Extracted ${localRes.pages.length} page(s) locally.`,
    };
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
