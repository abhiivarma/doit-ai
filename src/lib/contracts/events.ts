import type { SessionLifecycleState, SessionMode, VisionObservationState } from './entities';

export type SessionAction =
  | {
      type: 'INIT_SESSION';
      payload: {
        sessionId: string;
        ownerId: string;
        taskId: string;
        mode: SessionMode;
        plannedSeconds: number;
        nowMs: number;
      };
    }
  | {
      type: 'SWITCH_MODE';
      payload: {
        mode: SessionMode;
        plannedSeconds: number;
        nowMs: number;
      };
    }
  | {
      type: 'START_FOCUS';
      payload: { nowMs: number; strictFullscreenActive?: boolean; fullscreenRefused?: boolean };
    }
  | {
      type: 'TICK';
      payload: { nowMs: number };
    }
  | {
      type: 'VISION_SIGNAL';
      payload: {
        nowMs: number;
        observation: VisionObservationState;
        absenceDurationSec: number;
        thresholdCueSec: number;
        thresholdPauseSec: number;
      };
    }
  | {
      type: 'CONFIRM_STILL_STUDYING';
      payload: { nowMs: number };
    }
  | {
      type: 'ALLOW_PHONE_FOR_TASK';
      payload: { nowMs: number };
    }
  | {
      type: 'DISMISS_PHONE_ALERT';
      payload: { nowMs: number };
    }
  | {
      type: 'STRICT_INTERRUPTION';
      payload: { nowMs: number; source: 'visibility' | 'fullscreen' };
    }
  | {
      type: 'MANUAL_PAUSE';
      payload: { nowMs: number; reason?: string };
    }
  | {
      type: 'RESUME_FOCUS';
      payload: { nowMs: number };
    }
  | {
      type: 'SLEEP_OR_GAP_DETECTED';
      payload: { nowMs: number; gapSeconds: number };
    }
  | {
      type: 'START_BREAK';
      payload: { nowMs: number; breakSeconds: number };
    }
  | {
      type: 'EXTEND_TIMER';
      payload: { additionalSeconds: number; nowMs: number };
    }
  | {
      type: 'END_BREAK';
      payload: { nowMs: number; autoStartOptIn?: boolean };
    }
  | {
      type: 'FINISH_TOPIC';
      payload: { nowMs: number };
    }
  | {
      type: 'EVALUATE_ANSWER';
      payload: { nowMs: number };
    }
  | {
      type: 'RETRY_RECALL';
      payload: { nowMs: number };
    }
  | {
      type: 'ADVANCE_FROM_FEEDBACK';
      payload: { nowMs: number };
    }
  | {
      type: 'END_SESSION';
      payload: { nowMs: number };
    }
  | {
      type: 'MARK_CHECKPOINT_ANNOUNCED';
      payload: { minuteMark: number };
    }
  | {
      type: 'HYDRATE_RECOVERED';
      payload: {
        state: SessionLifecycleState;
        activeSeconds: number;
        nowMs: number;
      };
    };

export interface CrossTabLockPayload {
  tabId: string;
  sessionId: string;
  expiresAtMs: number;
}
