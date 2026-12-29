import { describe, it, expect } from 'vitest';
import { computeActiveSeconds, closeOpenSegments, ensureOpenSegment, formatDurationClock } from '@/features/session/clock';
import { evaluateCheckpoint } from '@/features/session/checkpoints';
import { INITIAL_SESSION_MACHINE_STATE, sessionReducer } from '@/features/session/machine';

describe('Monotonic Clock & Checkpoints', () => {
  it('computes active seconds from closed and open segments accurately', () => {
    const segs = [
      { startedAtMs: 10_000, endedAtMs: 70_000 }, // 60s
      { startedAtMs: 100_000, endedAtMs: null }, // 30s at 130_000
    ];
    expect(computeActiveSeconds(segs, 130_000)).toBe(90);
    expect(formatDurationClock(90)).toBe('01:30');
  });

  it('freezes active time across sleep/clock gaps without awarding unattended seconds', () => {
    let state = sessionReducer(INITIAL_SESSION_MACHINE_STATE, {
      type: 'INIT_SESSION',
      payload: { sessionId: 's1', ownerId: 'g', taskId: 't1', mode: 'planned', plannedSeconds: 1800, nowMs: 1000 },
    });
    state = sessionReducer(state, { type: 'START_FOCUS', payload: { nowMs: 1000 } });
    state = sessionReducer(state, { type: 'TICK', payload: { nowMs: 21_000 } }); // 20s active
    expect(state.activeSeconds).toBe(20);

    // Simulate 5 minute laptop sleep jump -> >60s threshold
    state = sessionReducer(state, { type: 'TICK', payload: { nowMs: 321_000 } });
    expect(state.state).toBe('paused');
    expect(state.pauseReason).toBe('sleep_gap');
    expect(state.activeSeconds).toBe(20); // did NOT award sleep time
  });

  it('announces 15-minute active checkpoint once with exact remaining time and personalized name', () => {
    const chk = evaluateCheckpoint({
      state: 'focusing',
      activeSeconds: 900, // 15m
      plannedSeconds: 1800, // 30m
      announcedCheckpoints: [],
      displayName: 'Abhi',
    });
    expect(chk).not.toBeNull();
    expect(chk?.minuteMark).toBe(15);
    expect(chk?.message).toBe('Abhi, 15 minutes done. Only 15 left!');

    // Never repeats after resume
    const repeat = evaluateCheckpoint({
      state: 'focusing',
      activeSeconds: 910,
      plannedSeconds: 1800,
      announcedCheckpoints: [15],
      displayName: 'Abhi',
    });
    expect(repeat).toBeNull();

    // Never speaks during viva recall
    const duringViva = evaluateCheckpoint({
      state: 'recall',
      activeSeconds: 900,
      plannedSeconds: 1800,
      announcedCheckpoints: [],
    });
    expect(duringViva).toBeNull();
  });

  it('deduplicates simultaneous fullscreen exit and visibilitychange into a single interruption', () => {
    let state = sessionReducer(INITIAL_SESSION_MACHINE_STATE, {
      type: 'INIT_SESSION',
      payload: { sessionId: 's1', ownerId: 'g', taskId: 't1', mode: 'planned', plannedSeconds: 900, nowMs: 0 },
    });
    state = sessionReducer(state, { type: 'START_FOCUS', payload: { nowMs: 1000, strictFullscreenActive: true } });
    state = sessionReducer(state, { type: 'STRICT_INTERRUPTION', payload: { nowMs: 5000, source: 'fullscreen' } });
    state = sessionReducer(state, { type: 'STRICT_INTERRUPTION', payload: { nowMs: 5100, source: 'visibility' } });

    expect(state.state).toBe('paused');
    expect(state.interruptionCount).toBe(1);
    expect(state.requiresExplicitResume).toBe(true);
  });

  it('closes and reopens segments cleanly', () => {
    const closed = closeOpenSegments([{ startedAtMs: 0, endedAtMs: null }], 5000);
    expect(closed[0].endedAtMs).toBe(5000);
    const reopened = ensureOpenSegment(closed, 8000);
    expect(reopened).toHaveLength(2);
  });

  it('switches timer mode cleanly without discarding active elapsed study time', () => {
    let state = sessionReducer(INITIAL_SESSION_MACHINE_STATE, {
      type: 'INIT_SESSION',
      payload: { sessionId: 's1', ownerId: 'g', taskId: 't1', mode: 'planned', plannedSeconds: 1200, nowMs: 1000 },
    });
    state = sessionReducer(state, { type: 'SWITCH_MODE', payload: { mode: 'pomodoro', plannedSeconds: 1500, nowMs: 2000 } });
    expect(state.state).toBe('ready');
    expect(state.mode).toBe('pomodoro');
    expect(state.plannedSeconds).toBe(1500);
    expect(state.breakPlannedSeconds).toBe(300);

    state = sessionReducer(state, { type: 'START_FOCUS', payload: { nowMs: 3000 } });
    state = sessionReducer(state, { type: 'TICK', payload: { nowMs: 33_000 } });
    expect(state.activeSeconds).toBe(30);

    state = sessionReducer(state, { type: 'SWITCH_MODE', payload: { mode: 'stopwatch', plannedSeconds: 0, nowMs: 34_000 } });
    expect(state.state).toBe('focusing');
    expect(state.mode).toBe('stopwatch');
    expect(state.plannedSeconds).toBe(0);
    expect(state.activeSeconds).toBe(30);
    expect(state.segments).toHaveLength(1);
    expect(state.timerExpiredPromptOpen).toBe(false);
  });
});
