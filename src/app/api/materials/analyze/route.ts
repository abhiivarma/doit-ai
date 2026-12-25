import { z } from 'zod';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import { separateQuestionsLocally, type SeparatedQuestionItem } from '@/features/learning/questionSplit';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { ANALYZER_SYSTEM_PROMPT } from '@/lib/server/prompts/systemPrompts';
import { callSarvamChat, extractJsonBlock } from '@/lib/server/sarvam';

const AnalyzeMaterialSchema = z.object({
  title: z.string().min(1).max(200),
  text: z.string().min(5).max(15000),
  language: z.enum(['en-IN', 'te-IN', 'mixed-te-en']).default('en-IN'),
});

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = AnalyzeMaterialSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid material analysis input', requestId, 400);
  }

  const safeTitle = sanitizeUntrustedText(parsed.data.title);
  const safeText = sanitizeUntrustedText(parsed.data.text).slice(0, 8000);
  const snap = budgetGuard.getSnapshot();

  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const res = await callSarvamChat({
        systemPrompt: ANALYZER_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({
          title: safeTitle,
          language: parsed.data.language,
          materialText: safeText,
        }),
        maxTokens: 1600,
        requestId,
      });

      const structured = extractJsonBlock<{
        summary?: string;
        separatedQuestions?: Array<Partial<SeparatedQuestionItem>>;
        tasks?: Array<{
          title?: string;
          chapterTitle?: string;
          objective?: string;
          completionEvidence?: string;
          plannedMinutes?: number;
        }>;
      }>(res.content);

      const questions: SeparatedQuestionItem[] = (structured?.separatedQuestions ?? [])
        .map((q, idx) => ({
          id: String(q.id || `q-${idx + 1}`),
          question: String(q.question || '').trim().slice(0, 320),
          topic: String(q.topic || safeTitle).trim().slice(0, 80),
          hint: String(q.hint || 'Explain clearly using one example.').trim().slice(0, 200),
        }))
        .filter((q) => q.question.length >= 6)
        .slice(0, 12);

      const tasks = (structured?.tasks ?? [])
        .map((t, idx) => ({
          title: String(t.title || `${safeTitle} • Topic ${idx + 1}`).slice(0, 140),
          chapterTitle: String(t.chapterTitle || safeTitle).slice(0, 80),
          objective: String(t.objective || 'Explain core ideas from this section').slice(0, 260),
          completionEvidence: String(t.completionEvidence || 'Answer separated questions cleanly').slice(0, 160),
          plannedMinutes: Math.max(5, Math.min(45, Math.round(Number(t.plannedMinutes) || 15))),
        }))
        .slice(0, 12);

      if (questions.length > 0 || tasks.length > 0) {
        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            summary: String(structured?.summary || `Analyzed ${safeTitle} with Sarvam AI.`),
            separatedQuestions:
              questions.length > 0 ? questions : separateQuestionsLocally(safeText, safeTitle),
            tasks:
              tasks.length > 0
                ? tasks
                : [
                    {
                      title: `${safeTitle} • Guided Practice`,
                      chapterTitle: safeTitle,
                      objective: `Master the separated concepts from ${safeTitle}`,
                      completionEvidence: 'Complete separated practice questions',
                      plannedMinutes: 20,
                    },
                  ],
          },
          requestId
        );
      }
    } catch {
      // Fallback cleanly to deterministic analyzer
    }
  }

  const localQuestions = separateQuestionsLocally(safeText, safeTitle);
  const sentences = safeText
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20)
    .slice(0, 6);

  const localTasks =
    localQuestions.length > 0
      ? localQuestions.slice(0, 6).map((q, idx) => ({
          title: `${safeTitle} • Q${idx + 1}: ${q.topic}`,
          chapterTitle: q.topic,
          objective: q.question,
          completionEvidence: q.hint,
          plannedMinutes: 15,
        }))
      : sentences.map((s, idx) => ({
          title: `${safeTitle} • Part ${idx + 1}`,
          chapterTitle: safeTitle,
          objective: `Understand and recall: ${s.slice(0, 120)}`,
          completionEvidence: 'Explain core idea in your own words',
          plannedMinutes: 15,
        }));

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      summary: `Analyzed "${safeTitle}" and separated ${localQuestions.length} question(s) into structured study tasks.`,
      separatedQuestions: localQuestions,
      tasks:
        localTasks.length > 0
          ? localTasks
          : [
              {
                title: `${safeTitle} • Core Concepts`,
                chapterTitle: safeTitle,
                objective: safeText.slice(0, 180),
                completionEvidence: 'Complete short recall verification',
                plannedMinutes: 20,
              },
            ],
    },
    requestId
  );
}
