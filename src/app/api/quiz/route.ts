import { QuizRequestSchema } from '@/lib/contracts/api';
import type { StudyQuestion } from '@/lib/contracts/entities';
import { CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { PYTHON_QUESTIONS } from '@/fixtures/python';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { EXAMINER_SYSTEM_PROMPT } from '@/lib/server/prompts/systemPrompts';
import { sealQuestionRubric } from '@/lib/server/rubricSeal';
import { callSarvamChat, extractJsonBlock } from '@/lib/server/sarvam';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 30)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = QuizRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid quiz input', requestId, 400);
  }

  const { taskId, objective, questionType, language, chunks } = parsed.data;
  const safeChunks = chunks.map((c) => ({
    sourceId: c.sourceId,
    page: c.page,
    excerpt: sanitizeUntrustedText(c.excerpt),
  }));

  // Authored local fixture lookup FIRST (fast, exact authored viva/rubrics)
  const fixtureQ = CHEMISTRY_QUESTIONS[taskId] ?? PYTHON_QUESTIONS[taskId];
  if (fixtureQ) {
    const sealedRubricToken = sealQuestionRubric(fixtureQ);
    return apiSuccess(
      {
        mode: 'practice_demo' as const,
        questionId: fixtureQ.id,
        taskId: fixtureQ.taskId,
        kind: fixtureQ.kind,
        prompt: fixtureQ.prompt,
        promptTe: fixtureQ.promptTe,
        promptTeLatin: fixtureQ.promptTeLatin,
        options: fixtureQ.options,
        sourceReferences: fixtureQ.sourceReferences,
        sealedRubricToken,
      },
      requestId
    );
  }

  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const res = await callSarvamChat({
        systemPrompt: EXAMINER_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({ taskId, objective, questionType, language, chunks: safeChunks }),
        maxTokens: 1400,
        requestId,
      });

      const generated = extractJsonBlock<Partial<StudyQuestion>>(res.content);
      if (generated?.prompt && Array.isArray(generated.rubric) && generated.rubric.length > 0) {
        const question: StudyQuestion = {
          id: `LIVE-${Date.now().toString(36)}`,
          taskId,
          kind: questionType,
          prompt: generated.prompt,
          promptTe: generated.promptTe,
          promptTeLatin: generated.promptTeLatin,
          rubric: generated.rubric.slice(0, 4).map((r, i) => ({
            id: String(r.id || `c${i + 1}`),
            description: String(r.description || 'Core concept explained'),
            keywords: Array.isArray(r.keywords) ? r.keywords.map(String) : [],
            maxPoints: Math.max(1, Math.min(4, Math.round(Number(r.maxPoints) || 1))),
            sourceId: safeChunks[0].sourceId,
          })),
          followUpHint: generated.followUpHint,
          sampleAnswer: String(generated.sampleAnswer || ''),
          sourceReferences: safeChunks.map((c) => c.sourceId),
        };

        const sealedRubricToken = sealQuestionRubric(question);
        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            questionId: question.id,
            taskId,
            kind: question.kind,
            prompt: question.prompt,
            promptTe: question.promptTe,
            promptTeLatin: question.promptTeLatin,
            sourceReferences: question.sourceReferences,
            sealedRubricToken,
          },
          requestId
        );
      }
    } catch {
      // Fall back cleanly to chunk question
    }
  }

  const chunk = safeChunks[0];
  const cleanConcept = objective
    .replace(/\b\d+\/\d+\/\d+\b/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\b(?:Q\.?\s*\d+|\([ivxlcdm0-9]+\))\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fallbackQuestion: StudyQuestion = {
    id: `LOC-${taskId}`,
    taskId,
    kind: questionType,
    prompt: `In your own words, explain the core principle behind "${cleanConcept}" and illustrate it with one concrete example.`,
    rubric: [
      {
        id: 'core-concept',
        description: `Explains core idea of ${objective}`,
        keywords: objective
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length > 4)
          .slice(0, 6),
        maxPoints: 1,
        sourceId: chunk.sourceId,
      },
    ],
    followUpHint: `Include specific terminology from ${chunk.sourceId} (p.${chunk.page}).`,
    sampleAnswer: chunk.excerpt,
    sourceReferences: [chunk.sourceId],
  };

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      questionId: fallbackQuestion.id,
      taskId,
      kind: fallbackQuestion.kind,
      prompt: fallbackQuestion.prompt,
      sourceReferences: fallbackQuestion.sourceReferences,
      sealedRubricToken: sealQuestionRubric(fallbackQuestion),
    },
    requestId
  );
}
