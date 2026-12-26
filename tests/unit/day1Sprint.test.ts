import { describe, expect, it } from 'vitest';
import {
  clampFocusMinutes,
  formatClock,
  getAutoBreakMinutes,
  getDefaultSprintState,
  getSprintStorageKey,
  reconcileSprintClock,
  SPRINT_STORAGE_KEY,
  SPRINT_TOPIC_PRESETS,
} from '@/features/session/day1Sprint';

describe('Day 1 Sprint Scheduler', () => {
  it('maps exact preset focus durations to automatic break lengths', () => {
    expect(getAutoBreakMinutes(20)).toBe(5);
    expect(getAutoBreakMinutes(25)).toBe(5);
    expect(getAutoBreakMinutes(30)).toBe(6);
    expect(getAutoBreakMinutes(40)).toBe(8);
    expect(getAutoBreakMinutes(50)).toBe(10);
  });

  it('clamps custom focus minutes to 5-120 and computes fallback breaks safely', () => {
    expect(clampFocusMinutes(1)).toBe(5);
    expect(clampFocusMinutes(200)).toBe(120);
    expect(clampFocusMinutes(NaN)).toBe(25);
    expect(clampFocusMinutes(45)).toBe(45);

    // Non-preset formula: Math.max(3, Math.min(20, Math.round(N * 0.2)))
    expect(getAutoBreakMinutes(5)).toBe(3); // 1 rounded -> min 3
    expect(getAutoBreakMinutes(15)).toBe(3); // 3
    expect(getAutoBreakMinutes(45)).toBe(9); // 9
    expect(getAutoBreakMinutes(120)).toBe(20); // 24 -> max 20
  });

  it('formats countdown clocks with zero-padded MM:SS', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(5)).toBe('00:05');
    expect(formatClock(25 * 60)).toBe('25:00');
    expect(formatClock(-10)).toBe('00:00');
  });

  it('provides expected topic presets and safe default state', () => {
    expect(SPRINT_TOPIC_PRESETS).toEqual([
      'Chemistry: Mole Concept',
      'CS: TCP vs UDP',
      'Math: Limits',
    ]);
    const def = getDefaultSprintState();
    expect(def.selectedFocusMinutes).toBe(25);
    expect(def.autoBreakMinutes).toBe(5);
    expect(def.phase).toBe('focus');
    expect(def.runState).toBe('idle');
    expect(def.secondsLeft).toBe(25 * 60);
    expect(def.endsAtMs).toBeNull();
    expect(def.xp).toBe(0);
    expect(def.streak).toBe(0);
  });

  it('isolates sprint storage keys per account and per device (never universal)', () => {
    const aliceKey = getSprintStorageKey('user-alice-123');
    const bobKey = getSprintStorageKey('user-bob-456');
    const guestKey = getSprintStorageKey(null);

    expect(aliceKey).not.toBe(SPRINT_STORAGE_KEY);
    expect(bobKey).not.toBe(SPRINT_STORAGE_KEY);
    expect(guestKey).not.toBe(SPRINT_STORAGE_KEY);
    expect(aliceKey).not.toBe(bobKey);
    expect(aliceKey).not.toBe(guestKey);
    expect(aliceKey).toContain(':user:user-alice-123');
    expect(bobKey).toContain(':user:user-bob-456');
    expect(guestKey).toContain(':device:');
  });

  it('reconciles each user running timer accurately against wall-clock endsAtMs', () => {
    const now = 1_700_000_000_000;
    const base = {
      ...getDefaultSprintState(),
      selectedFocusMinutes: 25,
      autoBreakMinutes: 5,
      phase: 'focus' as const,
      runState: 'running' as const,
      secondsLeft: 25 * 60,
      endsAtMs: now + 100 * 1000,
    };

    // 40s elapsed -> 60s remaining
    const mid = reconcileSprintClock(base, now + 40_000);
    expect(mid.phase).toBe('focus');
    expect(mid.secondsLeft).toBe(60);

    // Past focus end into break
    const inBreak = reconcileSprintClock(base, now + 120_000);
    expect(inBreak.phase).toBe('break');
    expect(inBreak.runState).toBe('running');
    expect(inBreak.xp).toBe(25);
    expect(inBreak.streak).toBe(1);
    expect(inBreak.secondsLeft).toBe(280);

    // Past break end -> completed
    const done = reconcileSprintClock(base, now + 100_000 + 5 * 60_000 + 5_000);
    expect(done.phase).toBe('completed');
    expect(done.runState).toBe('idle');
    expect(done.secondsLeft).toBe(0);
    expect(done.endsAtMs).toBeNull();
  });
});
