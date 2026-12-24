import { GradeRequestSchema } from '@/lib/contracts/api';
import type { CriterionEvaluation, MaterialChunk, StudyQuestion } from '@/lib/contracts/entities';
import { CHEMISTRY_CHUNKS, CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { PYTHON_CHUNKS, PYTHON_QUESTIONS } from '@/fixtures/python';
import {
  evaluatePracticeDemoAnswer,
  normalizeRecallEvaluation,
  sanitizeUntrustedText,
} from '@/features/learning/rubric';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { GRADER_SYSTEM_PROMPT } from '@/lib/server/prompts/systemPrompts';
import { unsealQuestionRubric } from '@/lib/server/rubricSeal';
import { callSarvamChat, extractJsonBlock } from '@/lib/server/sarvam';

function findFixtureQuestion(questionId: string, taskId: string): StudyQuestion | undefined {
  const all = [...Object.values(CHEMISTRY_QUESTIONS), ...Object.values(PYTHON_QUESTIONS)];
  return all.find((q) => q.id === questionId) ?? CHEMISTRY_QUESTIONS[taskId] ?? PYTHON_QUESTIONS[taskId];
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 40)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = GradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid grade request', requestId, 400);
  }

  const { questionId, taskId, answer, language, sealedRubricToken, chunks: reqChunks } = parsed.data;
  const safeAnswer = sanitizeUntrustedText(answer);

  const fixtureQ = findFixtureQuestion(questionId, taskId);
  const unsealed = sealedRubricToken ? unsealQuestionRubric(sealedRubricToken) : null;

  const question: StudyQuestion | null =
    unsealed
      ? {
          id: unsealed.id,
          taskId: unsealed.taskId,
          kind: fixtureQ?.kind ?? 'oral_viva',
          prompt: fixtureQ?.prompt ?? 'Answer the question using your study material.',
          rubric: unsealed.rubric,
          followUpHint: unsealed.followUpHint ?? fixtureQ?.followUpHint,
          sampleAnswer: fixtureQ?.sampleAnswer ?? '',
          sourceReferences: unsealed.sourceReferences,
        }
      : fixtureQ ?? null;

  if (!question) {
    return apiFailure('NO_SOURCE', 'Question rubric unavailable or expired. Reload question.', requestId, 404);
  }

  const fallbackChunks: MaterialChunk[] = [
    ...CHEMISTRY_CHUNKS,
    ...PYTHON_CHUNKS,
  ].map((c) => ({ ...c, ownerId: 'fixture', createdAt: '' }));

  const suppliedChunks: MaterialChunk[] =
    reqChunks && reqChunks.length > 0
      ? reqChunks.map((c, i) => ({
          id: `req-${i}`,
          ownerId: 'req',
          materialId: 'req',
          courseId: 'req',
          sourceCode: c.sourceId,
          page: c.page,
          title: c.sourceId,
          excerpt: sanitizeUntrustedText(c.excerpt),
          createdAt: '',
        }))
      : fallbackChunks.filter((c) => question.sourceReferences.includes(c.sourceCode));

  const effectiveChunks = suppliedChunks.length > 0 ? suppliedChunks : fallbackChunks.slice(0, 1);

  const demoCheck = fixtureQ
    ? evaluatePracticeDemoAnswer({ question, answerText: safeAnswer, chunks: effectiveChunks })
    : null;
  if (fixtureQ && demoCheck && demoCheck.totalEarned > 0) {
    return apiSuccess(
      {
        mode: 'practice_demo' as const,
        feedback: demoCheck,
      },
      requestId
    );
  }

  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const res = await callSarvamChat({
        systemPrompt: GRADER_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({
          questionId: question.id,
          rubric: question.rubric,
          answer: safeAnswer,
          language,
          chunks: effectiveChunks.map((c) => ({ sourceId: c.sourceCode, page: c.page, excerpt: c.excerpt })),
        }),
        maxTokens: 1400,
        requestId,
      });

      const graded = extractJsonBlock<{
        criteria?: CriterionEvaluation[];
        followUp?: string | null;
      }>(res.content);

      if (graded?.criteria && Array.isArray(graded.criteria) && graded.criteria.length > 0) {
        const validIds = new Set(question.rubric.map((r) => r.id));
        const normalizedCriteria = graded.criteria
          .filter((c) => validIds.has(c.id))
          .map((c) => {
            const spec = question.rubric.find((r) => r.id === c.id)!;
            return {
              id: c.id,
              earned: Math.max(0, Math.min(spec.maxPoints, Number(c.earned) || 0)),
              max: spec.maxPoints,
              answerEvidence: c.answerEvidence ? String(c.answerEvidence).slice(0, 300) : null,
              sourceId: effectiveChunks[0].sourceCode,
            };
          });

        if (normalizedCriteria.length > 0) {
          const feedback = normalizeRecallEvaluation({
            question,
            criteria: normalizedCriteria,
            chunks: effectiveChunks,
            rawAnswer: safeAnswer,
          });
          if (graded.followUp && feedback.status === 'needs_follow_up') {
            feedback.followUp = String(graded.followUp).slice(0, 240);
          }

          return apiSuccess(
            {
              mode: 'live_sarvam' as const,
              feedback,
            },
            requestId
          );
        }
      }
    } catch {
      // Fallback cleanly to deterministic Practice Demo evaluation
    }
  }

  const demoFeedback = evaluatePracticeDemoAnswer({
    question,
    answerText: safeAnswer,
    chunks: effectiveChunks,
  });

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      feedback: demoFeedback,
    },
    requestId
  );
}
