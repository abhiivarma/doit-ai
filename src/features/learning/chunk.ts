import type { MaterialChunk } from '@/lib/contracts/entities';
import { createId } from '@/lib/utils';

export function chunkExtractedPages(params: {
  ownerId: string;
  materialId: string;
  courseId: string;
  sourceCode: string;
  pages: Array<{ page: number; text: string }>;
  maxCharsPerChunk?: number;
}): MaterialChunk[] {
  const maxChars = params.maxCharsPerChunk ?? 1200;
  const now = new Date().toISOString();
  const chunks: MaterialChunk[] = [];

  for (const p of params.pages) {
    const clean = p.text.replace(/\r\n/g, '\n').trim();
    if (!clean) continue;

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

    const paragraphs = clean.split(/\n{2,}/);
    let buffer = '';
    let part = 1;
    for (const para of paragraphs) {
      if ((buffer + '\n\n' + para).length > maxChars && buffer.length > 0) {
        chunks.push({
          id: createId('chunk'),
          ownerId: params.ownerId,
          materialId: params.materialId,
          courseId: params.courseId,
          sourceCode: params.sourceCode,
          page: p.page,
          title: `Page ${p.page} (Part ${part})`,
          excerpt: buffer.trim(),
          createdAt: now,
        });
        buffer = para;
        part += 1;
      } else {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      }
    }
    if (buffer.trim()) {
      chunks.push({
        id: createId('chunk'),
        ownerId: params.ownerId,
        materialId: params.materialId,
        courseId: params.courseId,
        sourceCode: params.sourceCode,
        page: p.page,
        title: part > 1 ? `Page ${p.page} (Part ${part})` : `Page ${p.page}`,
        excerpt: buffer.trim(),
        createdAt: now,
      });
    }
  }

  return chunks;
}
