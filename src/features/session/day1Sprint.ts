export type SprintPhase = 'focus' | 'break' | 'completed';
export type SprintRunState = 'idle' | 'running' | 'paused';

export interface Day1SprintState {
  topic: string;
  microGoal: string;
  selectedFocusMinutes: number;
  autoBreakMinutes: number;
  phase: SprintPhase;
  runState: SprintRunState;
  secondsLeft: number;
  autoStartBreak: boolean;
  xp: number;
  streak: number;
  /** Guards against double-awarding XP for the same focus block completion. */
  awardedCurrentBlock: boolean;
}

export const SPRINT_STORAGE_KEY = 'doit-ai:day1-sprint:v1';

export const SPRINT_TOPIC_PRESETS = [
  'Chemistry: Mole Concept',
  'CS: TCP vs UDP',
  'Math: Limits',
] as const;

export const FOCUS_DURATION_PRESETS = [20, 25, 30, 40, 50] as const;
export const MIN_FOCUS_MINUTES = 5;
export const MAX_FOCUS_MINUTES = 120;

const BREAK_PRESET_MAP: Record<number, number> = {
  20: 5,
  25: 5,
  30: 6,
  40: 8,
  50: 10,
};

export function clampFocusMinutes(value: number): number {
  if (!Number.isFinite(value)) return 25;
  return Math.max(MIN_FOCUS_MINUTES, Math.min(MAX_FOCUS_MINUTES, Math.round(value)));
}

export function getAutoBreakMinutes(focusMinutes: number): number {
  const n = clampFocusMinutes(focusMinutes);
  if (n in BREAK_PRESET_MAP) {
    return BREAK_PRESET_MAP[n];
  }
  return Math.max(3, Math.min(20, Math.round(n * 0.2)));
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getDefaultSprintState(): Day1SprintState {
  const selectedFocusMinutes = 25;
  return {
    topic: SPRINT_TOPIC_PRESETS[0],
    microGoal: 'Read 1 concept and write 2 bullet takeaways',
    selectedFocusMinutes,
    autoBreakMinutes: getAutoBreakMinutes(selectedFocusMinutes),
    phase: 'focus',
    runState: 'idle',
    secondsLeft: selectedFocusMinutes * 60,
    autoStartBreak: true,
    xp: 0,
    streak: 0,
    awardedCurrentBlock: false,
  };
}

function isValidPhase(value: unknown): value is SprintPhase {
  return value === 'focus' || value === 'break' || value === 'completed';
}

function isValidRunState(value: unknown): value is SprintRunState {
  return value === 'idle' || value === 'running' || value === 'paused';
}

export function loadSprintState(): Day1SprintState {
  const defaults = getDefaultSprintState();
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(SPRINT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Day1SprintState>;

    const selectedFocusMinutes =
      typeof parsed.selectedFocusMinutes === 'number'
        ? clampFocusMinutes(parsed.selectedFocusMinutes)
        : defaults.selectedFocusMinutes;
    const autoBreakMinutes = getAutoBreakMinutes(selectedFocusMinutes);
    const phase = isValidPhase(parsed.phase) ? parsed.phase : defaults.phase;
    const runState = isValidRunState(parsed.runState) ? parsed.runState : defaults.runState;
    const maxSeconds =
      phase === 'break' ? autoBreakMinutes * 60 : selectedFocusMinutes * 60;
    const secondsLeft =
      typeof parsed.secondsLeft === 'number' && Number.isFinite(parsed.secondsLeft)
        ? Math.max(0, Math.min(Math.max(maxSeconds, 120 * 60), Math.floor(parsed.secondsLeft)))
        : phase === 'completed'
          ? 0
          : maxSeconds;

    return {
      topic: typeof parsed.topic === 'string' ? parsed.topic : defaults.topic,
      microGoal: typeof parsed.microGoal === 'string' ? parsed.microGoal : defaults.microGoal,
      selectedFocusMinutes,
      autoBreakMinutes,
      phase,
      runState: phase === 'completed' ? 'idle' : runState,
      secondsLeft,
      autoStartBreak:
        typeof parsed.autoStartBreak === 'boolean'
          ? parsed.autoStartBreak
          : defaults.autoStartBreak,
      xp:
        typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) && parsed.xp >= 0
          ? Math.floor(parsed.xp)
          : 0,
      streak:
        typeof parsed.streak === 'number' && Number.isFinite(parsed.streak) && parsed.streak >= 0
          ? Math.floor(parsed.streak)
          : 0,
      awardedCurrentBlock:
        typeof parsed.awardedCurrentBlock === 'boolean' ? parsed.awardedCurrentBlock : false,
    };
  } catch {
    return defaults;
  }
}

export function saveSprintState(state: Day1SprintState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPRINT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy mode errors cleanly
  }
}

export function clearSprintState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SPRINT_STORAGE_KEY);
  } catch {
    // Ignore storage errors cleanly
  }
}
