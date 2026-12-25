import type { MaterialChunk, StudyTask } from '@/lib/contracts/entities';
import { sortChunksInOrder } from '@/features/learning/chunk';

/**
 * Retrieves grounded source passages linked to a task or matching a learner query,
 * scoped to the active course first and returned in sequential source/page order.
 * Never invents citations — returns only verified chunks.
 */
export function retrieveGroundedChunks(
  allChunks: MaterialChunk[],
  task?: StudyTask | null,
  query?: string
): MaterialChunk[] {
  if (allChunks.length === 0) return [];

  const pool =
    task?.courseId && allChunks.some((c) => c.courseId === task.courseId)
      ? allChunks.filter((c) => c.courseId === task.courseId)
      : allChunks;

  const matched = new Map<string, MaterialChunk>();

  if (task?.sourceRefs?.length) {
    for (const chunk of pool) {
      if (task.sourceRefs.includes(chunk.id) || task.sourceRefs.includes(chunk.sourceCode)) {
        matched.set(chunk.id, chunk);
      }
    }
  }

  if (query && query.trim().length > 0) {
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2);

    const scored = pool
      .map((chunk) => {
        const hay = `${chunk.title} ${chunk.excerpt} ${chunk.sourceCode}`.toLowerCase();
        const score = tokens.reduce((acc, tok) => (hay.includes(tok) ? acc + 1 : acc), 0);
        return { chunk, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const item of scored.slice(0, 4)) {
      matched.set(item.chunk.id, item.chunk);
    }
  }

  if (matched.size > 0) {
    return sortChunksInOrder(Array.from(matched.values()));
  }

  const orderedPool = sortChunksInOrder(pool);
  return orderedPool.slice(0, 3);
}
