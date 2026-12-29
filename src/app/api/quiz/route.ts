import { QuizRequestSchema } from '@/lib/contracts/api';
import type { StudyQuestion } from '@/lib/contracts/entities';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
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

function extractKeywordsUnicode(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3)
    .slice(0, 6);
}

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
  const cleanTaskId = taskId.trim();
  const cleanObjective = sanitizeUntrustedText(objective).trim();
  if (!cleanTaskId || cleanObjective.length < 2) {
    return apiFailure('INVALID_INPUT', 'Task ID and objective must not be empty', requestId, 400);
  }

  const safeChunks = chunks
    .map((c) => ({
      sourceId: c.sourceId.trim(),
      page: c.page,
      excerpt: sanitizeUntrustedText(c.excerpt).trim(),
    }))
    .filter((c) => c.sourceId.length > 0 && c.excerpt.length >= 5);

  if (safeChunks.length === 0) {
    return apiFailure('INVALID_INPUT', 'At least one non-empty source excerpt is required', requestId, 400);
  }

  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const langMeta = getStudyLanguageMeta(language);
      const userPrompt = [
        `Task ID: ${cleanTaskId}`,
        `Question Type: ${questionType}`,
        `Target Language: ${langMeta.label} (${langMeta.nativeLabel}, code: ${language})`,
        `Learning Objective: ${cleanObjective}`,
        `Source Excerpts:\n${safeChunks.map((c) => `[${c.sourceId} p.${c.page}] ${c.excerpt}`).join('\n')}`,
      ].join('\n\n');

      const res = await callSarvamChat({
        systemPrompt: EXAMINER_SYSTEM_PROMPT,
        userPrompt,
        maxTokens: 1400,
        reasoningEffort: 'low',
        jsonObject: true,
        requestId,
      });

      const generated = extractJsonBlock<Partial<StudyQuestion>>(res.content);
      const generatedPrompt = typeof generated?.prompt === 'string' ? generated.prompt.trim() : '';
      if (generatedPrompt.length > 0 && Array.isArray(generated?.rubric) && generated.rubric.length > 0) {
        const validSourceIds = new Set(safeChunks.map((c) => c.sourceId));
        const isTelugu = language === 'te-IN' || language === 'mixed-te-en';

        let mcqOptions: string[] | undefined;
        let correctOptionIndex: number | undefined;
        if (questionType === 'mcq' && Array.isArray(generated.options)) {
          const cleanedOpts = generated.options
            .map((o) => {
              if (typeof o === 'string') return o.trim();
              if (o && typeof o === 'object') {
                const rec = o as Record<string, unknown>;
                return String(rec.text ?? rec.label ?? rec.value ?? '').trim();
              }
              return String(o).trim();
            })
            .filter((o) => o.length > 0)
            .slice(0, 6);
          if (cleanedOpts.length >= 2) {
            mcqOptions = cleanedOpts;
            const rawIdx = Number(generated.correctOptionIndex);
            correctOptionIndex =
              Number.isFinite(rawIdx) && rawIdx >= 0 && rawIdx < cleanedOpts.length
                ? Math.round(rawIdx)
                : 0;
          }
        }

        const rawPromptTe =
          isTelugu &&
          typeof generated.promptTe === 'string' &&
          generated.promptTe.trim() &&
          !/[\u0900-\u097F]/.test(generated.promptTe)
            ? generated.promptTe.trim()
            : undefined;
        const rawPromptTeLatin =
          isTelugu &&
          typeof generated.promptTeLatin === 'string' &&
          generated.promptTeLatin.trim() &&
          !/[\u0900-\u097F]/.test(generated.promptTeLatin)
            ? generated.promptTeLatin.trim()
            : undefined;

        const question: StudyQuestion = {
          id: `LIVE-${Date.now().toString(36)}`,
          taskId: cleanTaskId,
          kind: questionType,
          prompt: generatedPrompt,
          promptTe: rawPromptTe,
          promptTeLatin: rawPromptTeLatin,
          options: mcqOptions,
          correctOptionIndex,
          rubric: generated.rubric.slice(0, 4).map((r, i) => ({
            id: String(r.id || `c${i + 1}`),
            description: String(r.description || 'Core concept explained').trim(),
            keywords: Array.isArray(r.keywords) ? r.keywords.map(String) : [],
            maxPoints: Math.max(1, Math.min(4, Math.round(Number(r.maxPoints) || 1))),
            sourceId:
              typeof r.sourceId === 'string' && validSourceIds.has(r.sourceId)
                ? r.sourceId
                : safeChunks[0].sourceId,
          })),
          followUpHint:
            typeof generated.followUpHint === 'string' && generated.followUpHint.trim()
              ? generated.followUpHint.trim()
              : undefined,
          sampleAnswer: typeof generated.sampleAnswer === 'string' ? generated.sampleAnswer.trim() : '',
          sourceReferences: [...new Set(safeChunks.map((c) => c.sourceId))],
        };

        const sealedRubricToken = sealQuestionRubric(question);
        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            questionId: question.id,
            taskId: cleanTaskId,
            kind: question.kind,
            prompt: question.prompt,
            promptTe: question.promptTe,
            promptTeLatin: question.promptTeLatin,
            options: question.options,
            sourceReferences: question.sourceReferences,
            sealedRubricToken,
          },
          requestId
        );
      }
    } catch {
      // Fall back cleanly to offline authored or chunk-grounded question
    }
  }

  // Offline / fallback: use authored rubric for starter tasks, or synthesize a chunk-grounded prompt
  const fixtureQ = CHEMISTRY_QUESTIONS[cleanTaskId] ?? PYTHON_QUESTIONS[cleanTaskId];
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

  const chunk = safeChunks[0];
  const cleanConcept = cleanObjective
    .replace(/\b\d+\/\d+\/\d+\b/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\b(?:Q\.?\s*\d+|\([ivxlcdm0-9]+\))\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const conceptKeywords = extractKeywordsUnicode(cleanConcept);
  const fallbackKeywords =
    conceptKeywords.length > 0 ? conceptKeywords : extractKeywordsUnicode(chunk.excerpt);

  const fallbackQuestion: StudyQuestion = {
    id: `LOC-${cleanTaskId}`,
    taskId: cleanTaskId,
    kind: questionType,
    prompt: `In your own words, explain the core principle behind "${cleanConcept || cleanObjective}" and illustrate it with one concrete example.`,
    rubric: [
      {
        id: 'core-concept',
        description: `Explains core idea of ${cleanConcept || cleanObjective}`,
        keywords: fallbackKeywords,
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
      taskId: cleanTaskId,
      kind: fallbackQuestion.kind,
      prompt: fallbackQuestion.prompt,
      sourceReferences: fallbackQuestion.sourceReferences,
      sealedRubricToken: sealQuestionRubric(fallbackQuestion),
    },
    requestId
  );
}
