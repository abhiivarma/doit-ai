import { describe, it, expect } from 'vitest';
import { TemporalVisionClassifier } from '@/features/vision/classifier';
import { estimatePoseFromLandmarks } from '@/features/vision/signals';
import { INITIAL_SESSION_MACHINE_STATE, sessionReducer } from '@/features/session/machine';

describe('Local Vision Classifier & Presence State Transitions', () => {
  it('treats downward reading / writing posture with book as valid study activity without pause', () => {
    const classifier = new TemporalVisionClassifier();
    classifier.reset(0);

    const decision = classifier.push({
      timestampMs: 1000,
      faceDetected: true,
      headPitchDeg: 18,
      headYawDeg: -12,
      detectedObjects: [{ label: 'book', score: 0.72 }],
      detectorHealthy: true,
    });

    expect(decision.observation).toBe('possible_writing');
    expect(decision.absenceDurationSec).toBe(0);
    expect(Math.abs(decision.clampedGazeX)).toBeLessThanOrEqual(1);
  });

  it('requires sustained absence threshold before pausing and supports return countdown', () => {
    let state = sessionReducer(INITIAL_SESSION_MACHINE_STATE, {
      type: 'INIT_SESSION',
      payload: { sessionId: 's1', ownerId: 'g', taskId: 't1', mode: 'planned', plannedSeconds: 900, nowMs: 0 },
    });
    state = sessionReducer(state, { type: 'START_FOCUS', payload: { nowMs: 1000 } });

    // Cue at 5s -> checking (keeps counting)
    state = sessionReducer(state, {
      type: 'VISION_SIGNAL',
      payload: { nowMs: 6000, observation: 'away', absenceDurationSec: 5, thresholdCueSec: 5, thresholdPauseSec: 30 },
    });
    expect(state.state).toBe('checking');

    // Pause at >= 30s
    state = sessionReducer(state, {
      type: 'VISION_SIGNAL',
      payload: { nowMs: 32_000, observation: 'away', absenceDurationSec: 31, thresholdCueSec: 5, thresholdPauseSec: 30 },
    });
    expect(state.state).toBe('paused');
    expect(state.pauseReason).toBe('absence');

    // Return triggers cancelable auto-resume ready
    state = sessionReducer(state, {
      type: 'VISION_SIGNAL',
      payload: { nowMs: 35_000, observation: 'screen_likely', absenceDurationSec: 0, thresholdCueSec: 5, thresholdPauseSec: 30 },
    });
    expect(state.cancelableAutoResumeReady).toBe(true);
  });

  it('does not hard-penalize phone detection and allows learner whitelist', () => {
    let state = sessionReducer(INITIAL_SESSION_MACHINE_STATE, {
      type: 'INIT_SESSION',
      payload: { sessionId: 's1', ownerId: 'g', taskId: 't1', mode: 'planned', plannedSeconds: 900, nowMs: 0 },
    });
    state = sessionReducer(state, { type: 'START_FOCUS', payload: { nowMs: 1000 } });

    state = sessionReducer(state, {
      type: 'VISION_SIGNAL',
      payload: { nowMs: 4000, observation: 'phone_visible', absenceDurationSec: 0, thresholdCueSec: 5, thresholdPauseSec: 30 },
    });
    expect(state.state).toBe('focusing'); // Never pauses automatically
    expect(state.phoneSuspected).toBe(true);

    state = sessionReducer(state, { type: 'ALLOW_PHONE_FOR_TASK', payload: { nowMs: 5000 } });
    expect(state.phoneWhitelistedForTask).toBe(true);
    expect(state.phoneSuspected).toBe(false);
  });

  it('switches immediately to away after 4 consecutive missing frames instead of waiting 4.5s', () => {
    const classifier = new TemporalVisionClassifier();
    classifier.reset(0);

    // 1. Learner present at 100ms
    const present = classifier.push({
      timestampMs: 100,
      faceDetected: true,
      headPitchDeg: 0,
      headYawDeg: 0,
      detectedObjects: [],
      detectorHealthy: true,
    });
    expect(present.observation).toBe('screen_likely');

    // 2. Walks away -> 4 missing ticks (~880ms total) -> triggers 'away'
    let decision = present;
    for (let i = 1; i <= 4; i += 1) {
      decision = classifier.push({
        timestampMs: 100 + i * 220,
        faceDetected: false,
        headPitchDeg: 0,
        headYawDeg: 0,
        detectedObjects: [],
        detectorHealthy: true,
      });
    }
    expect(decision.observation).toBe('away');
  });

  it('safely estimates bounded pose from sparse landmarks', () => {
    expect(estimatePoseFromLandmarks([])).toEqual({ pitchDeg: 0, yawDeg: 0 });
  });

  it('computes absenceDurationSec accurately even if reset used epoch ms while frames use performance.now', () => {
    const classifier = new TemporalVisionClassifier();
    classifier.reset(Date.now()); // Epoch ms mismatch simulation

    let decision = classifier.push({
      timestampMs: 1000,
      faceDetected: false,
      headPitchDeg: 0,
      headYawDeg: 0,
      detectedObjects: [],
      detectorHealthy: true,
    });
    for (let t = 1500; t <= 4500; t += 500) {
      decision = classifier.push({
        timestampMs: t,
        faceDetected: false,
        headPitchDeg: 0,
        headYawDeg: 0,
        detectedObjects: [],
        detectorHealthy: true,
      });
    }
    expect(decision.observation).toBe('away');
    expect(decision.absenceDurationSec).toBeGreaterThanOrEqual(3);
  });
});
