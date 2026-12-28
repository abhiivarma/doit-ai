import { describe, expect, it } from 'vitest';
import {
  formatFlexibleClock,
  getProportionalBreakMinutes,
} from '@/components/study/NormalFocusTimer';

describe('Normal Focus Timer (25:5 unlimited ratio)', () => {
  it('applies exact 5:1 break ratio across small, standard, and unlimited durations', () => {
    expect(getProportionalBreakMinutes(1)).toBe(1);
    expect(getProportionalBreakMinutes(15)).toBe(3);
    expect(getProportionalBreakMinutes(25)).toBe(5);
    expect(getProportionalBreakMinutes(30)).toBe(6);
    expect(getProportionalBreakMinutes(50)).toBe(10);
    expect(getProportionalBreakMinutes(100)).toBe(20);
    expect(getProportionalBreakMinutes(250)).toBe(50);
    expect(getProportionalBreakMinutes(500)).toBe(100);
  });

  it('formats MM:SS below 1 hour and HH:MM:SS for 60m+ unlimited timers', () => {
    expect(formatFlexibleClock(0)).toBe('00:00');
    expect(formatFlexibleClock(25 * 60)).toBe('25:00');
    expect(formatFlexibleClock(60 * 60)).toBe('01:00:00');
    expect(formatFlexibleClock(125 * 60 + 5)).toBe('02:05:05');
  });
});
