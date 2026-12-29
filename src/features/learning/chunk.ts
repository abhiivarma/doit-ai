import type { MaterialChunk } from '@/lib/contracts/entities';
import { createId } from '@/lib/utils';

/**
 * Sorts material chunks naturally by sourceCode (e.g. SRC-01 before SRC-03),
 * then ascending page number (p.1, p.2, ..., p.17), then part title.
 */
export function sortChunksInOrder<
  T extends Pick<MaterialChunk, 'sourceCode' | 'page' | 'title'>
>(chunks: T[]): T[] {
  return [...chunks].sort((a, b) => {
    const srcCmp = a.sourceCode.localeCompare(b.sourceCode, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (srcCmp !== 0) return srcCmp;
    if (a.page !== b.page) return a.page - b.page;
    return (a.title || '').localeCompare(b.title || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

function splitOversizedSegment(text: string, maxChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const segments: string[] = [];
  // Try line breaks first, then sentences, then whitespace words
  const units = trimmed.includes('\n')
    ? trimmed.split(/\n+/)
    : trimmed.split(/(?<=[.!?।])\s+/);

  const pieces = units.length > 1 ? units : trimmed.split(/\s+/);
  let buf = '';

  const flushBuf = () => {
    const clean = buf.trim();
    if (clean.length > 0) segments.push(clean);
    buf = '';
  };

  for (const piece of pieces) {
    const cleanPiece = piece.trim();
    if (!cleanPiece) continue;

    if (cleanPiece.length > maxChars) {
      flushBuf();
      // Recursively break down long line/sentence by sentences or words/chars
      if (cleanPiece.includes(' ')) {
        const words = cleanPiece.split(/\s+/);
        let wordBuf = '';
        for (const w of words) {
          if (w.length > maxChars) {
            if (wordBuf.trim()) {
              segments.push(wordBuf.trim());
              wordBuf = '';
            }
            for (let i = 0; i < w.length; i += maxChars) {
              segments.push(w.slice(i, i + maxChars));
            }
            continue;
          }
          if ((wordBuf ? `${wordBuf} ${w}` : w).length > maxChars && wordBuf) {
            segments.push(wordBuf.trim());
            wordBuf = w;
          } else {
            wordBuf = wordBuf ? `${wordBuf} ${w}` : w;
          }
        }
        if (wordBuf.trim()) segments.push(wordBuf.trim());
      } else {
        for (let i = 0; i < cleanPiece.length; i += maxChars) {
          segments.push(cleanPiece.slice(i, i + maxChars));
        }
      }
      continue;
    }

    const candidate = buf ? `${buf}\n${cleanPiece}` : cleanPiece;
    if (candidate.length > maxChars && buf.length > 0) {
      flushBuf();
      buf = cleanPiece;
    } else {
      buf = candidate;
    }
  }

  flushBuf();
  return segments;
}

export function chunkExtractedPages(params: {
  ownerId: string;
  materialId: string;
  courseId: string;
  sourceCode: string;
  pages: Array<{ page: number; text: string }>;
  maxCharsPerChunk?: number;
}): MaterialChunk[] {
  const maxChars = Math.min(2800, Math.max(80, params.maxCharsPerChunk ?? 1200));
  const now = new Date().toISOString();
  const chunks: MaterialChunk[] = [];
  const sortedPages = [...params.pages].sort((a, b) => a.page - b.page);

  for (const p of sortedPages) {
    const clean = p.text.replace(/\r\n/g, '\n').trim();
    if (!clean || clean.length < 5) continue;

    if (clean.length <= maxChars) {
      const firstLine = clean.split('\n')[0]?.slice(0, 72) || `Page ${p.page}`;
      chunks.push({
        id: createId('chunk'),
        ownerId: params.ownerId,
        materialId: params.materialId,
        courseId: params.courseId,
        sourceCode: params.sourceCode,
        page: p.page,
        title: firstLine,
        excerpt: clean,
        createdAt: now,
      });
      continue;
    }

    const paragraphs = clean.split(/\n{2,}/).flatMap((para) => splitOversizedSegment(para, maxChars));
    let buffer = '';
    let part = 1;
    for (const para of paragraphs) {
      const candidate = buffer ? `${buffer}\n\n${para}` : para;
      if (candidate.length > maxChars && buffer.length > 0) {
        const excerpt = buffer.trim();
        if (excerpt.length >= 5) {
          chunks.push({
            id: createId('chunk'),
            ownerId: params.ownerId,
            materialId: params.materialId,
            courseId: params.courseId,
            sourceCode: params.sourceCode,
            page: p.page,
            title: `Page ${p.page} (Part ${part})`,
            excerpt,
            createdAt: now,
          });
          part += 1;
        }
        buffer = para;
      } else {
        buffer = candidate;
      }
    }
    const finalExcerpt = buffer.trim();
    if (finalExcerpt.length >= 5) {
      chunks.push({
        id: createId('chunk'),
        ownerId: params.ownerId,
        materialId: params.materialId,
        courseId: params.courseId,
        sourceCode: params.sourceCode,
        page: p.page,
        title: part > 1 ? `Page ${p.page} (Part ${part})` : `Page ${p.page}`,
        excerpt: finalExcerpt,
        createdAt: now,
      });
    } else if (finalExcerpt.length > 0 && chunks.length > 0 && chunks[chunks.length - 1].page === p.page) {
      const prev = chunks[chunks.length - 1];
      if (prev.excerpt.length + finalExcerpt.length + 1 <= maxChars) {
        prev.excerpt = `${prev.excerpt} ${finalExcerpt}`;
      }
    }
  }

  return chunks;
}
