import { describe, it, expect } from 'vitest';
import { detectConversationalCheck, detectWakePhrase } from '@/features/miko/wakeWord';

describe('Wake-word & agreement detection', () => {
  it('matches "hey miko" and double call "hey hey miko"', () => {
    const res1 = detectWakePhrase('hey miko', 'MIKO');
    expect(res1.matched).toBe(true);
    expect(res1.trailingQuery).toBe('');

    const res2 = detectWakePhrase('Hey, hey miko', 'MIKO');
    expect(res2.matched).toBe(true);
  });

  it('recognizes phonetic variants and agreement checks', () => {
    const res = detectWakePhrase('hey meeko do you agree with me', 'MIKO');
    expect(res.matched).toBe(true);
    expect(res.isAgreementCheck).toBe(true);
  });

  it('matches custom companion names', () => {
    const res = detectWakePhrase('hey astra explain half life', 'Astra');
    expect(res.matched).toBe(true);
    expect(res.trailingQuery).toBe('explain half life');
    expect(res.isAgreementCheck).toBe(false);
  });

  it('ignores ordinary unrelated speech', () => {
    const res = detectWakePhrase('first order kinetics depends on concentration', 'MIKO');
    expect(res.matched).toBe(false);
  });

  it('responds naturally to conversational hearing checks like "Can you hear me?"', () => {
    const check = detectConversationalCheck('can you hear me', 'MIKO');
    expect(check.matched).toBe(true);
    expect(check.replyText.toLowerCase()).toContain('hearing you');
  });
});
