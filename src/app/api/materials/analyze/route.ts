import { z } from 'zod';
import { StudyLanguageSchema } from '@/lib/contracts/api';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import {
  craftOrderedAiStyleQuestionsLocally,
  sortQuestionsInOrder,
  type SeparatedQuestionItem,
} from '@/features/learning/questionSplit';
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
  language: StudyLanguageSchema.default('en-IN'),
});

/**
 * Ensures `[Page N]` blocks are sorted chronologically (Page 1 -> Page N) before analysis.
 */
function sortPagedTextAscending(text: string): string {
  const matches = [...text.matchAll(/\[Page\s+(\d+)\]/gi)];
  if (matches.length <= 1) return text;
  const sections = matches.map((m, i) => {
    const page = Number(m[1]) || i + 1;
    const start = m.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    return { page, chunk: text.slice(start, end).trim() };
  });
  sections.sort((a, b) => a.page - b.page);
  return sections.map((s) => s.chunk).join('\n\n');
}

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
  const safeText = sortPagedTextAscending(sanitizeUntrustedText(parsed.data.text)).slice(0, 8000);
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
        maxTokens: 2400,
        requestId,
      });

      const structured = extractJsonBlock<{
        summary?: string;
        classExplanation?: string;
        separatedQuestions?: Array<Partial<SeparatedQuestionItem>>;
        tasks?: Array<{
          title?: string;
          chapterTitle?: string;
          objective?: string;
          completionEvidence?: string;
          plannedMinutes?: number;
        }>;
      }>(res.content);

      const rawQuestions: SeparatedQuestionItem[] = (structured?.separatedQuestions ?? [])
        .map((q, idx) => ({
          id: String(q.id || `q-${idx + 1}`),
          order: typeof q.order === 'number' ? q.order : idx + 1,
          page: typeof q.page === 'number' ? q.page : 1,
          difficulty:
            q.difficulty === 'foundation' || q.difficulty === 'understanding' || q.difficulty === 'application'
              ? q.difficulty
              : undefined,
          generated: true,
          question: String(q.question || '').trim().slice(0, 320),
          topic: String(q.topic || safeTitle).trim().slice(0, 80),
          hint: String(q.hint || 'Explain clearly using one example.').trim().slice(0, 200),
        }))
        .filter((q) => q.question.length >= 6)
        .slice(0, 12);

      const questions = sortQuestionsInOrder(rawQuestions);

      const tasks = (structured?.tasks ?? [])
        .map((t, idx) => ({
          title: String(t.title || `${safeTitle} • Topic ${idx + 1}`).slice(0, 140),
          chapterTitle: String(t.chapterTitle || safeTitle).slice(0, 80),
          objective: String(t.objective || 'Explain core ideas from this section').slice(0, 260),
          completionEvidence: String(t.completionEvidence || 'Answer AI-generated ordered questions cleanly').slice(0, 160),
          plannedMinutes: Math.max(5, Math.min(45, Math.round(Number(t.plannedMinutes) || 15))),
        }))
        .slice(0, 12);

      if (questions.length > 0 || tasks.length > 0) {
        const finalQuestions =
          questions.length > 0 ? questions : craftOrderedAiStyleQuestionsLocally(safeText, safeTitle);
        const classExplanation =
          typeof structured?.classExplanation === 'string' && structured.classExplanation.trim().length > 12
            ? structured.classExplanation.trim()
            : `Today we are covering ${safeTitle}. ${String(structured?.summary || '')} Let us step through ${finalQuestions[0]?.topic ?? safeTitle} first and check your understanding.`;
        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            summary: String(structured?.summary || `Analyzed ${safeTitle} with Sarvam AI.`),
            classExplanation,
            separatedQuestions: finalQuestions,
            tasks:
              tasks.length > 0
                ? tasks
                : [
                    {
                      title: `${safeTitle} • Guided Practice`,
                      chapterTitle: safeTitle,
                      objective: `Master the ordered concepts from ${safeTitle}`,
                      completionEvidence: 'Complete AI-crafted practice questions',
                      plannedMinutes: 20,
                    },
                  ],
          },
          requestId
        );
      }
    } catch {
      // Fallback cleanly to deterministic ordered question synthesis
    }
  }

  const orderedQuestions = craftOrderedAiStyleQuestionsLocally(safeText, safeTitle);
  const sentences = safeText
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20)
    .slice(0, 6);

  const localTasks =
    orderedQuestions.length > 0
      ? orderedQuestions.slice(0, 6).map((q, idx) => ({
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
      summary: `Analyzed "${safeTitle}" and generated ${orderedQuestions.length} ordered practice question(s).`,
      classExplanation: `Let's walk through "${safeTitle}" in class: ${sentences.slice(0, 2).join('. ') || safeText.slice(0, 240)}. Focus on ${orderedQuestions[0]?.topic ?? safeTitle} first, then verify yourself with Question 1.`,
      separatedQuestions: orderedQuestions,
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
