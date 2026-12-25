'use client';

import type { StudyMaterial } from '@/lib/contracts/entities';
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

/**
 * Reads uploaded PDF, DOCX, ZIP, image, video/audio, or plain-text files using
 * Sarvam Document AI (`/doc-ai/v1/job/parse`) when enabled, or local browser extraction.
 */
export async function readDocumentWithSarvamOrLocal(
  file: File,
  opts: {
    preferSarvamReader: boolean;
    cloudOcrEnabled: boolean;
    liveSarvamReady: boolean;
    language?: 'en-IN' | 'te-IN' | 'mixed-te-en';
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

  const canCallDocAi = opts.cloudOcrEnabled && opts.liveSarvamReady && file.size > 0 && file.size <= 8 * 1024 * 1024;
  const requiresDocAiOnly =
    file.type.startsWith('image/') ||
    lower.endsWith('.docx') ||
    lower.endsWith('.zip') ||
    lower.endsWith('.tif') ||
    lower.endsWith('.tiff');

  if ((opts.preferSarvamReader || requiresDocAiOnly) && canCallDocAi) {
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('confirmCloudOcr', 'true');
      fd.append('language', opts.language === 'te-IN' ? 'te-IN' : 'en-IN');

      const res = await fetch('/api/materials/extract', { method: 'POST', body: fd });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { pages: Array<{ page: number; text: string; uncertain?: boolean }> };
        error?: { message: string };
      };
      if (json.ok && json.data?.pages && json.data.pages.length > 0) {
        const sortedPages = [...json.data.pages].sort((a, b) => a.page - b.page);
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
          note: json.error?.message ?? 'Sarvam Document Reader could not parse this file.',
        };
      }
    } catch {
      if (requiresDocAiOnly) {
        return {
          ok: false,
          pages: [],
          extractionState: 'unreadable',
          usedSarvamDocAi: false,
          sourcePrefix: 'DOC',
          note: 'Sarvam Document Reader request failed.',
        };
      }
    }
  }

  // Fallback / local digital PDF.js extraction
  const localRes = await extractMaterialLocally(file);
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

  return {
    ok: false,
    pages: [],
    extractionState: 'unreadable',
    usedSarvamDocAi: false,
    sourcePrefix: 'DOC',
    note: localRes.reason ?? 'Could not extract readable text from this document.',
  };
}
