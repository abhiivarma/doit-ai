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
  /** Wall-clock epoch ms when the currently running phase hits 00:00 (null when idle/paused/completed). */
  endsAtMs: number | null;
  autoStartBreak: boolean;
  xp: number;
  streak: number;
  /** Guards against double-awarding XP for the same focus block completion. */
  awardedCurrentBlock: boolean;
}

export const SPRINT_STORAGE_KEY = 'doit-ai:day1-sprint:v1';
export const DEVICE_ID_STORAGE_KEY = 'doit-ai:device-id:v1';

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

function sanitizeScopeSegment(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_').slice(0, 96);
}

function generateDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Returns a persistent unique ID for this specific browser/device.
 * Never shared across separate systems or browser profiles.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const fresh = generateDeviceId();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateDeviceId();
  }
}

/**
 * Builds an isolated storage key for an individual account or device.
 * - Signed-in account: `doit-ai:day1-sprint:v1:user:<accountId>`
 * - Guest on a device: `doit-ai:day1-sprint:v1:device:<deviceId>`
 */
export function getSprintStorageKey(ownerId?: string | null): string {
  if (ownerId && ownerId.trim().length > 0) {
    return `${SPRINT_STORAGE_KEY}:user:${sanitizeScopeSegment(ownerId)}`;
  }
  return `${SPRINT_STORAGE_KEY}:device:${sanitizeScopeSegment(getOrCreateDeviceId())}`;
}

export function getShortDeviceLabel(deviceId?: string | null): string {
  const id = (deviceId && deviceId.trim()) || getOrCreateDeviceId();
  const clean = id.replace(/[^a-zA-Z0-9]/g, '');
  return clean.slice(-4).toUpperCase() || 'MINE';
}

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
    endsAtMs: null,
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

/**
 * Reconciles a running sprint against the current wall-clock time so every
 * individual user's timer stays accurate across reloads and tab switches.
 */
export function reconcileSprintClock(
  state: Day1SprintState,
  nowMs: number = Date.now()
): Day1SprintState {
  if (state.runState !== 'running' || typeof state.endsAtMs !== 'number') {
    return state;
  }

  const remainingMs = state.endsAtMs - nowMs;
  if (remainingMs > 0) {
    const nextSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
    return nextSeconds === state.secondsLeft ? state : { ...state, secondsLeft: nextSeconds };
  }

  // Phase completed while away/backgrounded
  if (state.phase === 'focus') {
    const earnedXp = state.awardedCurrentBlock ? 0 : state.selectedFocusMinutes;
    const nextStreak = state.awardedCurrentBlock ? state.streak : state.streak + 1;
    const breakSeconds = state.autoBreakMinutes * 60;
    const breakStartMs = state.endsAtMs;
    const breakEndsAtMs = breakStartMs + breakSeconds * 1000;

    if (state.autoStartBreak) {
      const breakLeftMs = breakEndsAtMs - nowMs;
      if (breakLeftMs <= 0) {
        return {
          ...state,
          phase: 'completed',
          runState: 'idle',
          secondsLeft: 0,
          endsAtMs: null,
          xp: state.xp + earnedXp,
          streak: nextStreak,
          awardedCurrentBlock: true,
        };
      }
      return {
        ...state,
        phase: 'break',
        runState: 'running',
        secondsLeft: Math.max(1, Math.ceil(breakLeftMs / 1000)),
        endsAtMs: breakEndsAtMs,
        xp: state.xp + earnedXp,
        streak: nextStreak,
        awardedCurrentBlock: true,
      };
    }

    return {
      ...state,
      phase: 'break',
      runState: 'paused',
      secondsLeft: breakSeconds,
      endsAtMs: null,
      xp: state.xp + earnedXp,
      streak: nextStreak,
      awardedCurrentBlock: true,
    };
  }

  return {
    ...state,
    phase: 'completed',
    runState: 'idle',
    secondsLeft: 0,
    endsAtMs: null,
  };
}

export function loadSprintState(ownerId?: string | null, nowMs: number = Date.now()): Day1SprintState {
  const defaults = getDefaultSprintState();
  if (typeof window === 'undefined') return defaults;

  try {
    const key = getSprintStorageKey(ownerId);
    const raw = window.localStorage.getItem(key);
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
    const endsAtMs =
      runState === 'running' &&
      typeof parsed.endsAtMs === 'number' &&
      Number.isFinite(parsed.endsAtMs)
        ? parsed.endsAtMs
        : null;

    const hydrated: Day1SprintState = {
      topic: typeof parsed.topic === 'string' ? parsed.topic : defaults.topic,
      microGoal: typeof parsed.microGoal === 'string' ? parsed.microGoal : defaults.microGoal,
      selectedFocusMinutes,
      autoBreakMinutes,
      phase,
      runState: phase === 'completed' ? 'idle' : runState,
      secondsLeft,
      endsAtMs: phase === 'completed' ? null : endsAtMs,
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

    return reconcileSprintClock(hydrated, nowMs);
  } catch {
    return defaults;
  }
}

export function saveSprintState(state: Day1SprintState, ownerId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getSprintStorageKey(ownerId);
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy mode errors cleanly
  }
}

export function clearSprintState(ownerId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getSprintStorageKey(ownerId);
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors cleanly
  }
}
