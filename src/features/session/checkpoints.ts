import type { SessionLifecycleState } from '@/lib/contracts/entities';

export interface CheckpointAnnouncement {
  minuteMark: number;
  message: string;
}

export interface CheckpointInput {
  state: SessionLifecycleState;
  activeSeconds: number;
  plannedSeconds: number;
  announcedCheckpoints: number[];
  displayName?: string;
  allowHalfwayShortCue?: boolean;
}

/**
 * Computes at most one new checkpoint announcement every 15 active minutes (or optional halfway cue for <15m tasks).
 * Guarantees:
 * - Never speaks during viva ('recall' or 'feedback') or break/paused.
 * - Never repeats an already-announced minute mark.
 * - Never produces negative remaining minutes.
 */
export function evaluateCheckpoint(input: CheckpointInput): CheckpointAnnouncement | null {
  if (input.state !== 'focusing' && input.state !== 'checking') {
    return null;
  }

  const activeMinutes = Math.floor(input.activeSeconds / 60);
  const plannedMinutes = Math.max(0, Math.round(input.plannedSeconds / 60));
  const cleanName = input.displayName?.trim();
  const prefix = cleanName ? `${cleanName}, ` : '';

  // 15-minute intervals for sessions >= 15 minutes
  if (plannedMinutes >= 15 || input.plannedSeconds === 0) {
    const milestone = Math.floor(activeMinutes / 15) * 15;
    if (milestone >= 15 && !input.announcedCheckpoints.includes(milestone)) {
      if (input.plannedSeconds === 0) {
        return {
          minuteMark: milestone,
          message: `${prefix}${milestone} minutes of focused study completed!`,
        };
      }
      const remainingMinutes = Math.max(0, plannedMinutes - milestone);
      if (remainingMinutes === 0) {
        return {
          minuteMark: milestone,
          message: `${prefix}${milestone} minutes done. You reached your planned block!`,
        };
      }
      return {
        minuteMark: milestone,
        message: `${prefix}${milestone} minutes done. Only ${remainingMinutes} left!`,
      };
    }
  }

  // Optional halfway cue for shorter sessions (< 15 minutes)
  if (
    input.allowHalfwayShortCue &&
    input.plannedSeconds > 120 &&
    input.plannedSeconds < 15 * 60
  ) {
    const halfSeconds = Math.floor(input.plannedSeconds / 2);
    const halfMarkKey = -halfSeconds; // negative sentinel avoids colliding with 15m multiples
    if (input.activeSeconds >= halfSeconds && !input.announcedCheckpoints.includes(halfMarkKey)) {
      const doneMin = Math.max(1, Math.round(halfSeconds / 60));
      const remMin = Math.max(1, Math.round((input.plannedSeconds - halfSeconds) / 60));
      return {
        minuteMark: halfMarkKey,
        message: `${prefix}Halfway there — ${doneMin} min done, ${remMin} min left!`,
      };
    }
  }

  return null;
}
