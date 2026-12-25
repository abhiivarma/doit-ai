import { describe, it, expect } from 'vitest';
import {
  getMikoFullscreenReturnPrompt,
  getMikoStrictExitPrompt,
} from '@/features/miko/phrases';
import { detectRequestedLanguageSwitch } from '@/lib/i18n/languages';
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

  it('produces urgent fullscreen-exit shout, formal thank-you return dialogue, and detects language switches', () => {
    const shout = getMikoStrictExitPrompt({
      displayName: 'Abhi',
      language: 'en-IN',
      coachingTone: 'energetic',
    });
    expect(shout.text).toContain('Come on, come on!');

    const retEn = getMikoFullscreenReturnPrompt({
      displayName: 'Abhi',
      language: 'en-IN',
      coachingTone: 'gentle',
    });
    expect(retEn.text).toMatch(/Thank you for your return to fullscreen focus, Abhi/i);

    const retTe = getMikoFullscreenReturnPrompt({
      displayName: 'Abhi',
      language: 'te-IN',
      coachingTone: 'gentle',
    });
    expect(retTe.text).toContain('ధన్యవాదాలు');
    expect(detectRequestedLanguageSwitch('can you talk in Telugu')).toBe('te-IN');
    expect(detectRequestedLanguageSwitch('Please explain in Hindi')).toBe('hi-IN');
  });
});
