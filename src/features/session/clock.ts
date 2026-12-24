import type { ElapsedSegment } from '@/lib/contracts/entities';

/**
 * Computes total active seconds solely from recorded monotonic/wall segments.
 * Never depends on setInterval tick counts.
 */
export function computeActiveSeconds(segments: ElapsedSegment[], nowMs: number): number {
  let totalMs = 0;
  for (const seg of segments) {
    const end = seg.endedAtMs ?? nowMs;
    if (end > seg.startedAtMs) {
      totalMs += end - seg.startedAtMs;
    }
  }
  return Math.max(0, Math.floor(totalMs / 1000));
}

/**
 * Closes any open segment at a safe boundary timestamp (used on pause, sleep gap, or reload recovery).
 */
export function closeOpenSegments(segments: ElapsedSegment[], endAtMs: number): ElapsedSegment[] {
  return segments.map((seg) => {
    if (seg.endedAtMs !== null) return seg;
    const safeEnd = Math.max(seg.startedAtMs, endAtMs);
    return { ...seg, endedAtMs: safeEnd };
  });
}

/**
 * Opens a fresh segment if none is currently open.
 */
export function ensureOpenSegment(segments: ElapsedSegment[], startAtMs: number): ElapsedSegment[] {
  const hasOpen = segments.some((seg) => seg.endedAtMs === null);
  if (hasOpen) return segments;
  return [...segments, { startedAtMs: startAtMs, endedAtMs: null }];
}

/**
 * Formats seconds cleanly as MM:SS or HH:MM:SS for tabular timer displays.
 */
export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}
