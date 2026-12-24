import { describe, it, expect } from 'vitest';
import { calculateLevel, computeEligibleRewards } from '@/features/game/xp';
import { computeNextReviewDate } from '@/features/learning/reviews';

describe('Idempotent XP Rewards, Levels & Spaced Reviews', () => {
  it('grants 10 focus + 20 mastery once and prevents duplicate XP on retries/reloads', () => {
    const existingKeys = new Set<string>();
    const first = computeEligibleRewards({
      ownerId: 'guest-local',
      taskId: 'task-ck-02',
      verification: 'practice_demo',
      accuracyPercent: 100,
      isDueReview: false,
      existingKeys,
      dateKey: '2026-12-24',
    });
    expect(first.totalNewXp).toBe(30);

    // Retry with same reward keys already in ledger -> 0 duplicate XP
    first.entries.forEach((e) => existingKeys.add(e.rewardKey));
    const retry = computeEligibleRewards({
      ownerId: 'guest-local',
      taskId: 'task-ck-02',
      verification: 'practice_demo',
      accuracyPercent: 100,
      isDueReview: false,
      existingKeys,
      dateKey: '2026-12-24',
    });
    expect(retry.totalNewXp).toBe(0);
  });

  it('awards focus XP only (never mastery XP) for self-reported completion', () => {
    const selfReport = computeEligibleRewards({
      ownerId: 'guest-local',
      taskId: 'task-ck-03',
      verification: 'self_reported',
      accuracyPercent: 100,
      isDueReview: true,
      existingKeys: new Set(),
      dateKey: '2026-12-24',
    });
    expect(selfReport.totalNewXp).toBe(10);
  });

  it('unlocks level 3 at 200 XP and advances spaced review intervals 1 -> 3 -> 7 days', () => {
    expect(calculateLevel(200).level).toBe(3);

    const step3 = computeNextReviewDate({ currentStep: 1, accuracyPercent: 90, nowMs: 0 });
    expect(step3?.nextStep).toBe(3);

    const reset = computeNextReviewDate({ currentStep: 7, accuracyPercent: 45, nowMs: 0 });
    expect(reset?.nextStep).toBe(1);
  });
});
