import { GradeRequestSchema } from '@/lib/contracts/api';
import type { CriterionEvaluation, MaterialChunk, StudyQuestion } from '@/lib/contracts/entities';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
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
  const cleanQuestionId = questionId.trim();
  const cleanTaskId = taskId.trim();
  const safeAnswer = sanitizeUntrustedText(answer).trim();
  if (!cleanQuestionId || !cleanTaskId || !safeAnswer) {
    return apiFailure('INVALID_INPUT', 'Question ID, task ID, and answer must not be empty', requestId, 400);
  }

  const fixtureQ = findFixtureQuestion(cleanQuestionId, cleanTaskId);
  const trimmedToken = sealedRubricToken?.trim();
  let unsealed = null;

  if (trimmedToken) {
    unsealed = unsealQuestionRubric(trimmedToken);
    if (!unsealed) {
      return apiFailure(
        'UNAUTHORIZED',
        'Invalid or expired question rubric token. Please reload the question.',
        requestId,
        403
      );
    }
    if (unsealed.id !== cleanQuestionId || unsealed.taskId !== cleanTaskId) {
      return apiFailure('UNAUTHORIZED', 'Question rubric token mismatch.', requestId, 403);
    }
  }

  const question: StudyQuestion | null = unsealed
    ? {
        id: unsealed.id,
        taskId: unsealed.taskId,
        kind: unsealed.kind ?? fixtureQ?.kind ?? 'oral_viva',
        prompt: unsealed.prompt ?? fixtureQ?.prompt ?? 'Answer the question using your study material.',
        options: unsealed.options ?? fixtureQ?.options,
        correctOptionIndex: unsealed.correctOptionIndex ?? fixtureQ?.correctOptionIndex,
        rubric: unsealed.rubric,
        followUpHint: unsealed.followUpHint ?? fixtureQ?.followUpHint,
        sampleAnswer: unsealed.sampleAnswer ?? fixtureQ?.sampleAnswer ?? '',
        sourceReferences: unsealed.sourceReferences,
      }
    : fixtureQ ?? null;

  if (!question) {
    return apiFailure('NO_SOURCE', 'Question rubric unavailable or expired. Reload question.', requestId, 404);
  }

  const fallbackChunks: MaterialChunk[] = [...CHEMISTRY_CHUNKS, ...PYTHON_CHUNKS].map((c) => ({
    ...c,
    ownerId: 'fixture',
    createdAt: '',
  }));

  const suppliedChunks: MaterialChunk[] =
    reqChunks && reqChunks.length > 0
      ? reqChunks
          .map((c, i) => ({
            id: `req-${i}`,
            ownerId: 'req',
            materialId: 'req',
            courseId: 'req',
            sourceCode: c.sourceId.trim(),
            page: c.page,
            title: c.sourceId.trim(),
            excerpt: sanitizeUntrustedText(c.excerpt).trim(),
            createdAt: '',
          }))
          .filter((c) => c.sourceCode.length > 0 && c.excerpt.length >= 5)
      : fixtureQ
        ? fallbackChunks.filter((c) => question.sourceReferences.includes(c.sourceCode))
        : [];

  if (suppliedChunks.length === 0 && !fixtureQ) {
    return apiFailure('NO_SOURCE', 'Source excerpts are required to grade custom questions.', requestId, 400);
  }

  const effectiveChunks = suppliedChunks.length > 0 ? suppliedChunks : fallbackChunks.slice(0, 1);

  const snap = budgetGuard.getSnapshot();
  const liveReady = snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05;
  const demoCheck = fixtureQ
    ? evaluatePracticeDemoAnswer({
        question,
        answerText: safeAnswer,
        chunks: effectiveChunks,
      })
    : null;

  // Offline/zero-credit fallback only — when liveReady is true, ALWAYS grade via Sarvam sarvam-105b
  if (!liveReady) {
    const demoFeedback =
      demoCheck ??
      evaluatePracticeDemoAnswer({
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

  try {
    const langMeta = getStudyLanguageMeta(language);
    const userPrompt = [
      `Question ID: ${question.id}`,
      `Question Kind: ${question.kind}`,
      `Question Prompt: ${question.prompt}`,
      `Target Language: ${langMeta.label} (${langMeta.nativeLabel}, code: ${language})`,
      `Rubric Criteria:\n${question.rubric
        .map((r) => `- id: ${r.id} | maxPoints: ${r.maxPoints} | sourceId: ${r.sourceId} | description: ${r.description}`)
        .join('\n')}`,
      `Reference Excerpts:\n${effectiveChunks.map((c) => `[${c.sourceCode} p.${c.page}] ${c.excerpt}`).join('\n')}`,
      `Student Answer: ${safeAnswer}`,
    ].join('\n\n');

    const res = await callSarvamChat({
      systemPrompt: GRADER_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 1400,
      reasoningEffort: 'low',
      jsonObject: true,
      requestId,
    });

    const graded = extractJsonBlock<{
      criteria?: CriterionEvaluation[];
      followUp?: string | null;
    }>(res.content);

    if (graded?.criteria && Array.isArray(graded.criteria) && graded.criteria.length > 0) {
      const validIds = new Set(question.rubric.map((r) => r.id));
      const matchedCount = graded.criteria.filter((c) => validIds.has(String(c.id))).length;
      if (matchedCount > 0) {
        const byId = new Map(graded.criteria.map((c) => [String(c.id), c]));
        const demoById = new Map((demoCheck?.criteria ?? []).map((c) => [c.id, c]));
        const validChunkCodes = new Set(effectiveChunks.map((c) => c.sourceCode));

        // Map EVERY rubric criterion in question.rubric so omitted items cannot inflate totalMax to 100%
        const normalizedCriteria: CriterionEvaluation[] = question.rubric.map((spec) => {
          const hit = byId.get(spec.id);
          const demoHit = demoById.get(spec.id);
          const parsedEarned = hit ? Number(hit.earned) : NaN;
          const liveEarned = Number.isFinite(parsedEarned)
            ? Math.max(0, Math.min(spec.maxPoints, parsedEarned))
            : 0;
          const flooredEarned = demoHit ? Math.max(liveEarned, demoHit.earned) : liveEarned;
          const candidateSource = hit?.sourceId ? String(hit.sourceId) : '';
          const resolvedSourceId = validChunkCodes.has(candidateSource)
            ? candidateSource
            : validChunkCodes.has(spec.sourceId)
              ? spec.sourceId
              : effectiveChunks[0].sourceCode;
          return {
            id: spec.id,
            earned: flooredEarned,
            max: spec.maxPoints,
            answerEvidence: hit?.answerEvidence
              ? String(hit.answerEvidence).slice(0, 300)
              : demoHit?.answerEvidence ?? null,
            sourceId: resolvedSourceId,
          };
        });

        const feedback = normalizeRecallEvaluation({
          question,
          criteria: normalizedCriteria,
          chunks: effectiveChunks,
          rawAnswer: safeAnswer,
        });
        if (
          !question.followUpHint &&
          typeof graded.followUp === 'string' &&
          graded.followUp.trim() &&
          feedback.totalEarned > 0 &&
          feedback.totalEarned < feedback.totalMax
        ) {
          feedback.status = 'needs_follow_up';
          feedback.recommendedAction = 'quick_review';
          feedback.followUp = graded.followUp.trim().slice(0, 240);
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
    // Fallback cleanly to deterministic offline evaluation
  }

  const demoFeedback =
    demoCheck ??
    evaluatePracticeDemoAnswer({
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
