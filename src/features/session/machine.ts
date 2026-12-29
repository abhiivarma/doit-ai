import type {
  ElapsedSegment,
  MikoAnimationState,
  SessionLifecycleState,
  SessionMode,
  VisionObservationState,
} from '@/lib/contracts/entities';
import type { SessionAction } from '@/lib/contracts/events';
import { closeOpenSegments, computeActiveSeconds, ensureOpenSegment } from './clock';

export interface SessionMachineState {
  sessionId: string;
  ownerId: string;
  taskId: string;
  mode: SessionMode;
  state: SessionLifecycleState;
  plannedSeconds: number;
  activeSeconds: number;
  segments: ElapsedSegment[];
  revision: number;
  lastTickAtMs: number | null;
  announcedCheckpoints: number[];
  strictFullscreenActive: boolean;
  fullscreenRefused: boolean;
  lastInterruptionAtMs: number | null;
  interruptionCount: number;
  confirmedInterruptions: number;
  pauseReason:
    | 'manual'
    | 'absence'
    | 'strict_exit'
    | 'sleep_gap'
    | 'reload_recovery'
    | null;
  requiresExplicitResume: boolean;
  cancelableAutoResumeReady: boolean;
  sleepGapSeconds: number | null;
  timerExpiredPromptOpen: boolean;
  extendedOnceAfterExpiry: boolean;
  visionObservation: VisionObservationState;
  checkingReason: 'away' | 'uncertain' | null;
  phoneSuspected: boolean;
  phoneWhitelistedForTask: boolean;
  alertCooldownUntilMs: number;
  phoneCooldownUntilMs: number;
  breakPlannedSeconds: number;
  breakRemainingSeconds: number;
  breakEndedPromptOpen: boolean;
  mikoState: MikoAnimationState;
  bannerMessage: string | null;
  startedAtMs: number | null;
  endedAtMs: number | null;
}

export const INITIAL_SESSION_MACHINE_STATE: SessionMachineState = {
  sessionId: '',
  ownerId: 'guest',
  taskId: '',
  mode: 'planned',
  state: 'ready',
  plannedSeconds: 15 * 60,
  activeSeconds: 0,
  segments: [],
  revision: 0,
  lastTickAtMs: null,
  announcedCheckpoints: [],
  strictFullscreenActive: false,
  fullscreenRefused: false,
  lastInterruptionAtMs: null,
  interruptionCount: 0,
  confirmedInterruptions: 0,
  pauseReason: null,
  requiresExplicitResume: false,
  cancelableAutoResumeReady: false,
  sleepGapSeconds: null,
  timerExpiredPromptOpen: false,
  extendedOnceAfterExpiry: false,
  visionObservation: 'camera_off',
  checkingReason: null,
  phoneSuspected: false,
  phoneWhitelistedForTask: false,
  alertCooldownUntilMs: 0,
  phoneCooldownUntilMs: 0,
  breakPlannedSeconds: 5 * 60,
  breakRemainingSeconds: 0,
  breakEndedPromptOpen: false,
  mikoState: 'greeting',
  bannerMessage: null,
  startedAtMs: null,
  endedAtMs: null,
};

const STRICT_DEDUP_WINDOW_MS = 1500;
const ALERT_COOLDOWN_MS = 60_000;
const SLEEP_GAP_THRESHOLD_MS = 60_000;

export function sessionReducer(
  prev: SessionMachineState,
  action: SessionAction
): SessionMachineState {
  switch (action.type) {
    case 'INIT_SESSION': {
      return {
        ...INITIAL_SESSION_MACHINE_STATE,
        sessionId: action.payload.sessionId,
        ownerId: action.payload.ownerId,
        taskId: action.payload.taskId,
        mode: action.payload.mode,
        plannedSeconds: action.payload.plannedSeconds,
        breakPlannedSeconds: action.payload.mode === 'pomodoro' ? 5 * 60 : INITIAL_SESSION_MACHINE_STATE.breakPlannedSeconds,
        state: 'ready',
        revision: 1,
        startedAtMs: action.payload.nowMs,
        mikoState: 'greeting',
        bannerMessage: "Let's finish just this question.",
      };
    }

    case 'SWITCH_MODE': {
      const nextPlannedSeconds = Math.max(0, action.payload.plannedSeconds);
      const nextBreakSeconds =
        action.payload.mode === 'pomodoro' ? 5 * 60 : prev.breakPlannedSeconds;
      return {
        ...prev,
        mode: action.payload.mode,
        plannedSeconds: nextPlannedSeconds,
        breakPlannedSeconds: nextBreakSeconds,
        timerExpiredPromptOpen: false,
        extendedOnceAfterExpiry: false,
        lastTickAtMs: prev.state === 'focusing' || prev.state === 'break' ? action.payload.nowMs : prev.lastTickAtMs,
        revision: prev.revision + 1,
      };
    }

    case 'START_FOCUS': {
      const nowMs = action.payload.nowMs;
      const segments = ensureOpenSegment(prev.segments, nowMs);
      return {
        ...prev,
        state: 'focusing',
        segments,
        lastTickAtMs: nowMs,
        startedAtMs: prev.startedAtMs ?? nowMs,
        strictFullscreenActive: Boolean(action.payload.strictFullscreenActive),
        fullscreenRefused: Boolean(action.payload.fullscreenRefused),
        pauseReason: null,
        requiresExplicitResume: false,
        cancelableAutoResumeReady: false,
        timerExpiredPromptOpen: false,
        breakEndedPromptOpen: false,
        mikoState: 'reading',
        bannerMessage: action.payload.fullscreenRefused
          ? 'Fullscreen unavailable in this browser — continuing in normal focus mode.'
          : null,
        revision: prev.revision + 1,
      };
    }

    case 'TICK': {
      const nowMs = action.payload.nowMs;
      if (prev.state === 'break') {
        const elapsedBreak = prev.lastTickAtMs ? Math.max(0, Math.floor((nowMs - prev.lastTickAtMs) / 1000)) : 1;
        const nextRemaining = Math.max(0, prev.breakRemainingSeconds - elapsedBreak);
        const advancedTickAtMs =
          prev.lastTickAtMs !== null ? prev.lastTickAtMs + elapsedBreak * 1000 : nowMs;
        if (nextRemaining === 0) {
          if (prev.breakEndedPromptOpen && prev.breakRemainingSeconds === 0) {
            return prev;
          }
          return {
            ...prev,
            breakRemainingSeconds: 0,
            breakEndedPromptOpen: true,
            lastTickAtMs: nowMs,
            mikoState: 'encouraging',
            bannerMessage: 'Break complete. Ready for the next study block?',
            revision: prev.revision + 1,
          };
        }
        return {
          ...prev,
          breakRemainingSeconds: nextRemaining,
          lastTickAtMs: elapsedBreak > 0 ? advancedTickAtMs : prev.lastTickAtMs ?? nowMs,
        };
      }

      if (prev.state !== 'focusing' && prev.state !== 'checking') {
        return prev;
      }

      // Detect laptop sleep / unexpected clock jump (>60s since last heartbeat)
      if (prev.lastTickAtMs !== null && nowMs - prev.lastTickAtMs > SLEEP_GAP_THRESHOLD_MS) {
        const gapSec = Math.round((nowMs - prev.lastTickAtMs) / 1000);
        const closed = closeOpenSegments(prev.segments, prev.lastTickAtMs);
        const activeSeconds = computeActiveSeconds(closed, prev.lastTickAtMs);
        return {
          ...prev,
          state: 'paused',
          segments: closed,
          activeSeconds,
          lastTickAtMs: nowMs,
          pauseReason: 'sleep_gap',
          requiresExplicitResume: true,
          sleepGapSeconds: gapSec,
          mikoState: 'curious',
          bannerMessage: `Session paused across a ${Math.round(gapSec / 60)}m inactivity/sleep gap. No unattended time was added.`,
          revision: prev.revision + 1,
        };
      }

      const activeSeconds = computeActiveSeconds(prev.segments, nowMs);
      const expired =
        prev.mode !== 'stopwatch' &&
        prev.plannedSeconds > 0 &&
        activeSeconds >= prev.plannedSeconds &&
        !prev.timerExpiredPromptOpen &&
        !prev.extendedOnceAfterExpiry;

      return {
        ...prev,
        activeSeconds,
        lastTickAtMs: nowMs,
        timerExpiredPromptOpen: expired ? true : prev.timerExpiredPromptOpen,
        mikoState: expired ? 'smiling' : prev.mikoState,
        bannerMessage: expired
          ? 'Planned focus time reached! Finish topic to verify recall, extend timer, or take a break.'
          : prev.bannerMessage,
      };
    }

    case 'VISION_SIGNAL': {
      const { nowMs, observation, absenceDurationSec, thresholdCueSec, thresholdPauseSec } = action.payload;
      if (prev.state !== 'focusing' && prev.state !== 'checking' && prev.state !== 'paused') {
        return { ...prev, visionObservation: observation };
      }

      // Reading/writing/down/sideways is valid study posture — never trigger away penalty
      const validStudyPostures: VisionObservationState[] = [
        'screen_likely',
        'book_likely',
        'possible_writing',
      ];

      if (prev.state === 'paused' && prev.pauseReason === 'absence') {
        if (validStudyPostures.includes(observation)) {
          return {
            ...prev,
            visionObservation: observation,
            cancelableAutoResumeReady: true,
            mikoState: 'greeting',
            bannerMessage: 'Welcome back. Resuming in 3s unless canceled...',
          };
        }
        if (observation === 'away' || observation === 'uncertain') {
          return {
            ...prev,
            visionObservation: observation,
            cancelableAutoResumeReady: false,
            mikoState: 'concerned',
            bannerMessage:
              observation === 'away'
                ? 'Ekkadiki vellav? Focus paused safely so no progress is lost.'
                : prev.bannerMessage,
          };
        }
        return { ...prev, visionObservation: observation };
      }

      if (prev.state === 'focusing' || prev.state === 'checking') {
        // Phone check (never instant penalty, respects whitelist & 1-minute cooldown)
        if (
          observation === 'phone_visible' &&
          !prev.phoneWhitelistedForTask &&
          nowMs >= prev.phoneCooldownUntilMs
        ) {
          return {
            ...prev,
            visionObservation: observation,
            phoneSuspected: true,
            mikoState: 'curious',
            bannerMessage: 'Using that for the lesson?',
            phoneCooldownUntilMs: nowMs + ALERT_COOLDOWN_MS,
          };
        }

        if (validStudyPostures.includes(observation)) {
          const phoneCleared = prev.phoneSuspected && nowMs >= prev.phoneCooldownUntilMs;
          const keepPhoneBanner = prev.phoneSuspected && !phoneCleared;
          return {
            ...prev,
            state: 'focusing',
            visionObservation: observation,
            checkingReason: null,
            phoneSuspected: keepPhoneBanner,
            mikoState: observation === 'possible_writing' ? 'writing' : 'reading',
            bannerMessage:
              keepPhoneBanner || prev.timerExpiredPromptOpen
                ? prev.bannerMessage
                : null,
          };
        }

        if (observation === 'away' && nowMs >= prev.alertCooldownUntilMs) {
          if (absenceDurationSec >= thresholdPauseSec) {
            const closed = closeOpenSegments(prev.segments, nowMs);
            return {
              ...prev,
              state: 'paused',
              segments: closed,
              activeSeconds: computeActiveSeconds(closed, nowMs),
              visionObservation: observation,
              checkingReason: null,
              pauseReason: 'absence',
              requiresExplicitResume: false,
              cancelableAutoResumeReady: false,
              interruptionCount: prev.interruptionCount + 1,
              mikoState: 'concerned',
              bannerMessage: 'Ekkadiki vellav? Focus paused safely so no progress is lost.',
              revision: prev.revision + 1,
            };
          }

          if (absenceDurationSec >= thresholdCueSec) {
            return {
              ...prev,
              state: 'checking',
              visionObservation: observation,
              checkingReason: 'away',
              mikoState: 'concerned',
              bannerMessage: 'Checking presence — step back in or click Still studying.',
            };
          }
        }
      }

      return { ...prev, visionObservation: observation };
    }

    case 'CONFIRM_STILL_STUDYING': {
      return {
        ...prev,
        state: prev.state === 'checking' || prev.pauseReason === 'absence' ? 'focusing' : prev.state,
        segments: ensureOpenSegment(prev.segments, action.payload.nowMs),
        lastTickAtMs: action.payload.nowMs,
        checkingReason: null,
        pauseReason: null,
        alertCooldownUntilMs: action.payload.nowMs + ALERT_COOLDOWN_MS,
        mikoState: 'encouraging',
        bannerMessage: null,
        revision: prev.revision + 1,
      };
    }

    case 'ALLOW_PHONE_FOR_TASK': {
      return {
        ...prev,
        phoneSuspected: false,
        phoneWhitelistedForTask: true,
        phoneCooldownUntilMs: action.payload.nowMs + ALERT_COOLDOWN_MS,
        mikoState: 'reading',
        bannerMessage: 'Phone allowed as study calculator/reference for this task.',
        revision: prev.revision + 1,
      };
    }

    case 'DISMISS_PHONE_ALERT': {
      return {
        ...prev,
        phoneSuspected: false,
        phoneCooldownUntilMs: action.payload.nowMs + ALERT_COOLDOWN_MS,
        mikoState: 'reading',
        bannerMessage: null,
      };
    }

    case 'STRICT_INTERRUPTION': {
      if (prev.state !== 'focusing' && prev.state !== 'checking') {
        return prev;
      }
      const nowMs = action.payload.nowMs;
      // Deduplicate simultaneous fullscreenchange + visibilitychange into ONE interruption
      const isDuplicate =
        prev.lastInterruptionAtMs !== null &&
        nowMs - prev.lastInterruptionAtMs <= STRICT_DEDUP_WINDOW_MS;

      const closed = closeOpenSegments(prev.segments, nowMs);
      return {
        ...prev,
        state: 'paused',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, nowMs),
        strictFullscreenActive: false,
        lastTickAtMs: nowMs,
        lastInterruptionAtMs: nowMs,
        interruptionCount: isDuplicate ? prev.interruptionCount : prev.interruptionCount + 1,
        pauseReason: 'strict_exit',
        requiresExplicitResume: true,
        cancelableAutoResumeReady: false,
        mikoState: 'concerned',
        bannerMessage: 'Focus paused on tab switch / fullscreen exit. Click Resume when ready.',
        revision: prev.revision + 1,
      };
    }

    case 'MANUAL_PAUSE': {
      if (prev.state !== 'focusing' && prev.state !== 'checking') {
        return prev;
      }
      const nowMs = action.payload.nowMs;
      const closed = closeOpenSegments(prev.segments, nowMs);
      return {
        ...prev,
        state: 'paused',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, nowMs),
        lastTickAtMs: nowMs,
        pauseReason: 'manual',
        requiresExplicitResume: true,
        cancelableAutoResumeReady: false,
        mikoState: 'idle',
        bannerMessage: action.payload.reason ?? 'Session paused manually.',
        revision: prev.revision + 1,
      };
    }

    case 'RESUME_FOCUS': {
      const nowMs = action.payload.nowMs;
      const segments = ensureOpenSegment(prev.segments, nowMs);
      return {
        ...prev,
        state: 'focusing',
        segments,
        lastTickAtMs: nowMs,
        pauseReason: null,
        requiresExplicitResume: false,
        cancelableAutoResumeReady: false,
        sleepGapSeconds: null,
        alertCooldownUntilMs: nowMs + 10_000,
        mikoState: 'reading',
        bannerMessage: null,
        revision: prev.revision + 1,
      };
    }

    case 'SLEEP_OR_GAP_DETECTED': {
      const nowMs = action.payload.nowMs;
      const safeEnd = Math.max(0, nowMs - action.payload.gapSeconds * 1000);
      const closed = closeOpenSegments(prev.segments, safeEnd);
      return {
        ...prev,
        state: 'paused',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, safeEnd),
        lastTickAtMs: nowMs,
        pauseReason: 'sleep_gap',
        requiresExplicitResume: true,
        sleepGapSeconds: action.payload.gapSeconds,
        mikoState: 'curious',
        bannerMessage: 'Welcome back after a gap. Elapsed time was frozen safely.',
        revision: prev.revision + 1,
      };
    }

    case 'EXTEND_TIMER': {
      const nowMs = action.payload.nowMs;
      return {
        ...prev,
        state: 'focusing',
        segments: ensureOpenSegment(prev.segments, nowMs),
        plannedSeconds: prev.plannedSeconds + action.payload.additionalSeconds,
        timerExpiredPromptOpen: false,
        extendedOnceAfterExpiry: false,
        lastTickAtMs: nowMs,
        mikoState: 'encouraging',
        bannerMessage: null,
        revision: prev.revision + 1,
      };
    }

    case 'START_BREAK': {
      const nowMs = action.payload.nowMs;
      const closed = closeOpenSegments(prev.segments, nowMs);
      return {
        ...prev,
        state: 'break',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, nowMs),
        lastTickAtMs: nowMs,
        breakPlannedSeconds: action.payload.breakSeconds,
        breakRemainingSeconds: action.payload.breakSeconds,
        breakEndedPromptOpen: false,
        timerExpiredPromptOpen: false,
        mikoState: 'taking_a_break',
        bannerMessage: 'Take a mindful breather. Camera supervision is off during breaks.',
        revision: prev.revision + 1,
      };
    }

    case 'END_BREAK': {
      const nowMs = action.payload.nowMs;
      if (action.payload.autoStartOptIn) {
        return {
          ...prev,
          state: 'focusing',
          segments: ensureOpenSegment(prev.segments, nowMs),
          lastTickAtMs: nowMs,
          breakRemainingSeconds: 0,
          breakEndedPromptOpen: false,
          mikoState: 'reading',
          bannerMessage: null,
          revision: prev.revision + 1,
        };
      }
      return {
        ...prev,
        state: 'paused',
        breakRemainingSeconds: 0,
        breakEndedPromptOpen: false,
        pauseReason: 'manual',
        requiresExplicitResume: true,
        mikoState: 'encouraging',
        bannerMessage: 'Break finished. Click Resume when ready to continue.',
        revision: prev.revision + 1,
      };
    }

    case 'FINISH_TOPIC': {
      const nowMs = action.payload.nowMs;
      const closed = closeOpenSegments(prev.segments, nowMs);
      return {
        ...prev,
        state: 'recall',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, nowMs),
        lastTickAtMs: nowMs,
        timerExpiredPromptOpen: false,
        phoneSuspected: false,
        visionObservation: 'camera_off',
        mikoState: 'listening',
        bannerMessage: null,
        revision: prev.revision + 1,
      };
    }

    case 'EVALUATE_ANSWER': {
      return {
        ...prev,
        state: 'feedback',
        mikoState: 'thinking',
        revision: prev.revision + 1,
      };
    }

    case 'RETRY_RECALL': {
      return {
        ...prev,
        state: 'recall',
        mikoState: 'encouraging',
        revision: prev.revision + 1,
      };
    }

    case 'ADVANCE_FROM_FEEDBACK':
    case 'END_SESSION': {
      const nowMs = action.payload.nowMs;
      const closed = closeOpenSegments(prev.segments, nowMs);
      return {
        ...prev,
        state: 'ended',
        segments: closed,
        activeSeconds: computeActiveSeconds(closed, nowMs),
        endedAtMs: nowMs,
        lastTickAtMs: nowMs,
        mikoState: action.type === 'ADVANCE_FROM_FEEDBACK' ? 'celebrating' : 'idle',
        revision: prev.revision + 1,
      };
    }

    case 'MARK_CHECKPOINT_ANNOUNCED': {
      if (prev.announcedCheckpoints.includes(action.payload.minuteMark)) return prev;
      return {
        ...prev,
        announcedCheckpoints: [...prev.announcedCheckpoints, action.payload.minuteMark],
      };
    }

    case 'HYDRATE_RECOVERED': {
      const recoveredSegs =
        action.payload.activeSeconds > 0 && prev.segments.length === 0
          ? [
              {
                startedAtMs: Math.max(0, action.payload.nowMs - action.payload.activeSeconds * 1000),
                endedAtMs: action.payload.nowMs,
              },
            ]
          : prev.segments;
      const nextCheckpoints =
        action.payload.activeSeconds >= 900 &&
        prev.plannedSeconds >= 1800 &&
        !prev.announcedCheckpoints.includes(15)
          ? [...prev.announcedCheckpoints, 15]
          : prev.announcedCheckpoints;
      return {
        ...prev,
        state: action.payload.state,
        segments: recoveredSegs,
        activeSeconds: action.payload.activeSeconds,
        announcedCheckpoints: nextCheckpoints,
        lastTickAtMs: action.payload.nowMs,
        requiresExplicitResume: action.payload.state === 'paused',
        pauseReason: action.payload.state === 'paused' ? 'reload_recovery' : prev.pauseReason,
      };
    }

    default:
      return prev;
  }
}
