import { describe, expect, it } from 'vitest';
import { getQuitTier, getStudyBuddyReaction } from '@/features/session/studyBuddyMessages';

describe('MIKO Study Buddy Timer Messages', () => {
  it('classifies quit tiers accurately', () => {
    expect(getQuitTier(0.1)).toBe('too_early');
    expect(getQuitTier(0.24)).toBe('too_early');
    expect(getQuitTier(0.25)).toBe('middle');
    expect(getQuitTier(0.69)).toBe('middle');
    expect(getQuitTier(0.7)).toBe('almost_there');
    expect(getQuitTier(0.99)).toBe('almost_there');
    expect(getQuitTier(1)).toBe('completed');
  });

  it('returns playful roast message and exact buttons when quitting way too early (<25%)', () => {
    const r = getStudyBuddyReaction(25 * 60, 3 * 60, 0);
    expect(r.tier).toBe('too_early');
    expect(r.mood).toBe('playful');
    expect(r.message).toContain('3 minutes');
    expect(r.primaryButtonLabel).toBe('Okay fine, lock back in');
    expect(r.secondaryButtonLabel).toBe('I really gotta go');
  });

  it('returns casual supportive nudge in the middle (25-69%)', () => {
    const r = getStudyBuddyReaction(25 * 60, 12 * 60, 0);
    expect(r.tier).toBe('middle');
    expect(r.mood).toBe('supportive');
    expect(r.message).toBe(
      "Good start bro, that's 12m down. Take a deep breath—want to knock out the remaining 13m?"
    );
    expect(r.primaryButtonLabel).toBe('Keep going');
    expect(r.secondaryButtonLabel).toBe('End session');
  });

  it('returns hype push when almost there (70-99%)', () => {
    const r = getStudyBuddyReaction(25 * 60, 20 * 60, 0);
    expect(r.tier).toBe('almost_there');
    expect(r.mood).toBe('determined');
    expect(r.message).toContain('5 more minutes');
    expect(r.primaryButtonLabel).toBe("Let's finish it! (Resume)");
    expect(r.secondaryButtonLabel).toBe('Stop anyway');
  });

  it('returns proud completion message matching exact total minutes at 100%', () => {
    const r = getStudyBuddyReaction(50 * 60, 50 * 60, 1);
    expect(r.tier).toBe('completed');
    expect(r.mood).toBe('party');
    expect(r.message).toContain('50/50 complete');
    expect(r.primaryButtonLabel).toBe('Start another block');
    expect(r.secondaryButtonLabel).toBe('Take a 5m break');
  });
});
