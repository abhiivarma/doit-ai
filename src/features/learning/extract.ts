export interface LocalExtractionResult {
  ok: boolean;
  pages: Array<{ page: number; text: string; uncertain: boolean }>;
  extractionState: 'local_text' | 'local_pdf' | 'unreadable';
  isImage?: boolean;
  reason?: string;
}

const MAX_FILE_BYTES = 12 * 1024 * 1024; // 12 MB safe limit for 8GB laptop
const MAX_PDF_PAGES = 40;

/**
 * Validates file signatures (magic bytes) to disallow disguised executables or corrupt inputs.
 */
export async function validateUploadSignature(file: File): Promise<{
  valid: boolean;
  kind: 'pdf' | 'png' | 'jpeg' | 'webp' | 'text' | 'invalid';
  reason?: string;
}> {
  if (file.size === 0) {
    return { valid: false, kind: 'invalid', reason: 'The selected file is empty (0 bytes).' };
  }
  if (file.size > MAX_FILE_BYTES) {
    return {
      valid: false,
      kind: 'invalid',
      reason: `File exceeds the 12 MB limit (${Math.round(file.size / (1024 * 1024))} MB). Split or paste relevant pages instead.`,
    };
  }

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());

  // Executable signatures rejected immediately (MZ / ELF / Mach-O)
  if ((head[0] === 0x4d && head[1] === 0x5a) || (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46)) {
    return { valid: false, kind: 'invalid', reason: 'Executable files are not permitted.' };
  }

  // %PDF-
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d) {
    return { valid: true, kind: 'pdf' };
  }

  // PNG: 89 50 4E 47
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    return { valid: true, kind: 'png' };
  }

  // JPEG: FF D8 FF
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { valid: true, kind: 'jpeg' };
  }

  // WEBP: RIFF....WEBP
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
  ) {
    return { valid: true, kind: 'webp' };
  }

  if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt') || file.name.toLowerCase().endsWith('.md')) {
    return { valid: true, kind: 'text' };
  }

  return {
    valid: false,
    kind: 'invalid',
    reason: 'Unsupported or corrupted file header. Please upload a valid PDF, JPEG, PNG, WEBP, or TXT/MD file, or paste text directly.',
  };
}

/**
 * Extracts text locally using browser PDF.js (lazy loaded only when a PDF is uploaded)
 * so standard digital textbooks cost ₹0 and never leave the laptop unless scanned.
 */
export async function extractMaterialLocally(file: File): Promise<LocalExtractionResult> {
  const sig = await validateUploadSignature(file);
  if (!sig.valid) {
    return {
      ok: false,
      pages: [],
      extractionState: 'unreadable',
      reason: sig.reason,
    };
  }

  if (sig.kind === 'text') {
    const raw = await file.text();
    const cleaned = raw.trim();
    if (!cleaned) {
      return { ok: false, pages: [], extractionState: 'unreadable', reason: 'Text file had no readable content.' };
    }
    return {
      ok: true,
      pages: [{ page: 1, text: cleaned, uncertain: false }],
      extractionState: 'local_text',
    };
  }

  if (sig.kind === 'png' || sig.kind === 'jpeg' || sig.kind === 'webp') {
    return {
      ok: false,
      pages: [],
      extractionState: 'unreadable',
      isImage: true,
      reason:
        'Image ready for Sarvam Document AI extraction or manual notes annotation.',
    };
  }

  // Digital PDF extraction via pdfjs-dist (lazy imported!)
  try {
    const pdfjs = await import('pdfjs-dist');
    if (typeof window !== 'undefined' && pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = '/wasm/pdf.worker.min.mjs';
    }
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: buffer, useWorkerFetch: false });
    const doc = await loadingTask.promise;
    const totalPages = Math.min(doc.numPages, MAX_PDF_PAGES);
    const pages: Array<{ page: number; text: string; uncertain: boolean }> = [];

    for (let i = 1; i <= totalPages; i += 1) {
      const page = await doc.getPage(i);
      const textContent = await page.getTextContent();
      const positioned = textContent.items
        .map((item, idx) => {
          const obj = item as { str?: unknown; transform?: unknown };
          const str = typeof obj.str === 'string' ? obj.str : '';
          const tf = Array.isArray(obj.transform) ? obj.transform : null;
          const x = tf && typeof tf[4] === 'number' ? tf[4] : idx;
          const y = tf && typeof tf[5] === 'number' ? tf[5] : 0;
          return { str, x, y, idx, hasCoords: Boolean(tf && tf.length >= 6) };
        })
        .filter((item) => item.str.trim().length > 0);

      // Sort items top-to-bottom (higher PDF y = higher on page), then left-to-right so numbered questions stay sequential
      const hasCoords = positioned.length > 0 && positioned.every((p) => p.hasCoords);
      if (hasCoords) {
        positioned.sort((a, b) => {
          const lineA = Math.round(a.y / 6);
          const lineB = Math.round(b.y / 6);
          if (lineA !== lineB) return lineB - lineA;
          return a.x - b.x;
        });
      }

      let joined = '';
      if (hasCoords && positioned.length > 0) {
        const lines: string[] = [];
        let currentLineBucket = Math.round(positioned[0].y / 6);
        let currentLineTokens: string[] = [];
        for (const item of positioned) {
          const bucket = Math.round(item.y / 6);
          if (bucket !== currentLineBucket) {
            const lineStr = currentLineTokens.join(' ').replace(/\s+/g, ' ').trim();
            if (lineStr) lines.push(lineStr);
            currentLineBucket = bucket;
            currentLineTokens = [item.str];
          } else {
            currentLineTokens.push(item.str);
          }
        }
        const tailStr = currentLineTokens.join(' ').replace(/\s+/g, ' ').trim();
        if (tailStr) lines.push(tailStr);
        joined = lines.join('\n').trim();
      } else {
        joined = positioned
          .map((item) => item.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
      }
      pages.push({
        page: i,
        text: joined,
        uncertain: joined.length < 25,
      });
    }

    const nonEmpty = pages.filter((p) => p.text.length > 0).sort((a, b) => a.page - b.page);
    if (nonEmpty.length === 0) {
      return {
        ok: false,
        pages: [],
        extractionState: 'unreadable',
        reason:
          'No selectable text found in this PDF (it looks like a scanned image PDF). Paste key notes manually, or opt in to Cloud OCR if configured.',
      };
    }

    return {
      ok: true,
      pages: nonEmpty,
      extractionState: 'local_pdf',
      reason:
        doc.numPages > MAX_PDF_PAGES
          ? `Extracted first ${MAX_PDF_PAGES} of ${doc.numPages} pages to stay fast on local memory.`
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      pages: [],
      extractionState: 'unreadable',
      reason:
        err instanceof Error
          ? `Could not parse PDF locally (${err.message}). Try pasting the chapter text directly.`
          : 'Broken or encrypted PDF could not be parsed locally. Try pasting the text directly.',
    };
  }
}
