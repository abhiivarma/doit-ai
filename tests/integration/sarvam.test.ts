import { describe, it, expect, beforeEach } from 'vitest';
import { budgetGuard } from '@/lib/server/budget';
import { sealQuestionRubric, unsealQuestionRubric } from '@/lib/server/rubricSeal';
import { CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { GET as getCapabilities } from '@/app/api/capabilities/route';
import { POST as postGrade } from '@/app/api/grade/route';
import { POST as postQuiz } from '@/app/api/quiz/route';

describe('Sarvam Budget Guard, Sealed Rubrics & API Contracts', () => {
  beforeEach(() => {
    budgetGuard.resetForTests();
    delete process.env.SARVAM_API_KEY;
    process.env.AI_ENABLED = 'false';
    process.env.AI_FREE_CREDIT_LIMIT_INR = '0';
  });

  it('enforces ₹0 budget guard and denies upstream reservations when disabled or out of credits', () => {
    const est = budgetGuard.estimateUpperBoundInr('chat', { inputChars: 1200, maxOutputTokens: 500 });
    expect(est).toBeGreaterThan(0);

    const denied = budgetGuard.tryReserve('r1', est);
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('AI_DISABLED');
  });

  it('seals and unseals question rubrics securely without exposing criteria to clients', async () => {
    const q = CHEMISTRY_QUESTIONS['task-ck-02'];
    const token = sealQuestionRubric(q);
    expect(token).not.toContain('ln(2)/k');

    const unsealed = unsealQuestionRubric(token);
    expect(unsealed?.id).toBe(q.id);
    expect(unsealed?.rubric).toHaveLength(2);

    // Tampered signature must fail
    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(unsealQuestionRubric(tampered)).toBeNull();
  });

  it('exposes safe capability flags without secrets and supports Practice Demo quiz/grade', async () => {
    const capRes = await getCapabilities();
    const capJson = (await capRes.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(capJson.ok).toBe(true);
    expect(JSON.stringify(capJson)).not.toContain('SARVAM_API_KEY');
    expect(capJson.data.mode).toBe('practice_demo');

    const quizRes = await postQuiz(
      new Request('http://localhost:3000/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: 'task-ck-02',
          objective: 'Derive half-life',
          chunks: [{ sourceId: 'CK-01', page: 1, excerpt: 'At half the initial concentration, t½ = ln(2)/k.' }],
        }),
      })
    );
    const quizJson = (await quizRes.json()) as {
      ok: boolean;
      data: { questionId: string; sealedRubricToken: string };
    };
    expect(quizJson.ok).toBe(true);

    const gradeRes = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: quizJson.data.questionId,
          taskId: 'task-ck-02',
          answer: 'It stays the same',
          attemptKey: 'att-1',
          sealedRubricToken: quizJson.data.sealedRubricToken,
        }),
      })
    );
    const gradeJson = (await gradeRes.json()) as {
      ok: boolean;
      data: { feedback: { totalEarned: number; totalMax: number; followUp: string } };
    };
    expect(gradeJson.ok).toBe(true);
    expect(gradeJson.data.feedback.totalEarned).toBe(1);
    expect(gradeJson.data.feedback.totalMax).toBe(2);
    expect(gradeJson.data.feedback.followUp).toBe('Which equation explains that?');
  });
});
