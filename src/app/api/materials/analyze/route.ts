import { z } from 'zod';
import { StudyLanguageSchema } from '@/lib/contracts/api';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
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

function cleanPaperArtifacts(text: string): string {
  return text
    .replace(/\[Page\s+\d+\]/gi, ' ')
    .replace(/\b\d+\/\d+\/\d+\b/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\bOR\s*\([a-z0-9]+\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ensures `[Page N]` blocks are sorted chronologically (Page 1 -> Page N) before analysis,
 * preserving any preamble text before the first `[Page N]` tag.
 */
function sortPagedTextAscending(text: string): string {
  const matches = [...text.matchAll(/\[Page\s+(\d+)\]/gi)];
  if (matches.length <= 1) return text;
  const firstIdx = matches[0].index ?? 0;
  const preamble = firstIdx > 0 ? text.slice(0, firstIdx).trim() : '';
  const sections = matches.map((m, i) => {
    const page = Number(m[1]) || i + 1;
    const start = m.index ?? 0;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    return { page, chunk: text.slice(start, end).trim() };
  });
  sections.sort((a, b) => a.page - b.page);
  const sortedBody = sections.map((s) => s.chunk).join('\n\n');
  return preamble ? `${preamble}\n\n${sortedBody}` : sortedBody;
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

  const safeTitle = sanitizeUntrustedText(parsed.data.title).trim();
  const trimmedText = sanitizeUntrustedText(parsed.data.text).trim();
  if (safeTitle.length < 1 || trimmedText.length < 5) {
    return apiFailure('INVALID_INPUT', 'Title and material text must not be empty', requestId, 400);
  }

  const safeText = sortPagedTextAscending(trimmedText).slice(0, 8000);
  const langMeta = getStudyLanguageMeta(parsed.data.language);
  const snap = budgetGuard.getSnapshot();

  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const userPrompt = [
        `Material Title: ${safeTitle}`,
        `Target Language: ${langMeta.label} (${langMeta.nativeLabel}, code: ${parsed.data.language})`,
        `Material Text:\n${safeText}`,
      ].join('\n\n');

      const res = await callSarvamChat({
        systemPrompt: ANALYZER_SYSTEM_PROMPT,
        userPrompt,
        maxTokens: 2400,
        reasoningEffort: 'low',
        jsonObject: true,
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
          question: cleanPaperArtifacts(String(q.question || '')).slice(0, 320),
          topic: cleanPaperArtifacts(String(q.topic || safeTitle)).slice(0, 80),
          hint: cleanPaperArtifacts(String(q.hint || 'Explain clearly using one example.')).slice(0, 200),
        }))
        .filter((q) => q.question.length >= 6)
        .slice(0, 12);

      const questions = sortQuestionsInOrder(rawQuestions);

      const tasks = (structured?.tasks ?? [])
        .map((t, idx) => ({
          title: cleanPaperArtifacts(String(t.title || `${safeTitle} • Topic ${idx + 1}`)).slice(0, 140),
          chapterTitle: cleanPaperArtifacts(String(t.chapterTitle || safeTitle)).slice(0, 80),
          objective: cleanPaperArtifacts(String(t.objective || 'Explain core ideas from this section')).slice(0, 260),
          completionEvidence: cleanPaperArtifacts(
            String(t.completionEvidence || 'Answer AI-generated ordered questions cleanly')
          ).slice(0, 160),
          plannedMinutes: Math.max(5, Math.min(45, Math.round(Number(t.plannedMinutes) || 15))),
        }))
        .slice(0, 12);

      if (questions.length > 0 || tasks.length > 0) {
        const finalQuestions =
          questions.length > 0 ? questions : craftOrderedAiStyleQuestionsLocally(safeText, safeTitle);
        const rawClassExplanation =
          typeof structured?.classExplanation === 'string' && structured.classExplanation.trim().length > 12
            ? cleanPaperArtifacts(structured.classExplanation)
            : '';
        const rawSummary =
          typeof structured?.summary === 'string' && structured.summary.trim()
            ? cleanPaperArtifacts(structured.summary)
            : '';
        const classExplanation =
          rawClassExplanation.length > 12
            ? rawClassExplanation
            : `Today we are covering ${safeTitle}. ${rawSummary} Let us step through ${finalQuestions[0]?.topic ?? safeTitle} first and check your understanding.`;
        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            summary: rawSummary || `Analyzed ${safeTitle} with Sarvam AI.`,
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
  const cleanedBody = cleanPaperArtifacts(safeText);
  const sentences = cleanedBody
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20)
    .slice(0, 6);

  const localTasks =
    orderedQuestions.length > 0
      ? orderedQuestions.slice(0, 6).map((q, idx) => ({
          title: `${safeTitle} • Q${idx + 1}: ${q.topic}`,
          chapterTitle: q.topic,
          objective: cleanPaperArtifacts(q.question),
          completionEvidence: cleanPaperArtifacts(q.hint),
          plannedMinutes: 15,
        }))
      : sentences.map((s, idx) => ({
          title: `${safeTitle} • Part ${idx + 1}`,
          chapterTitle: safeTitle,
          objective: `Understand and recall: ${s.slice(0, 120)}`,
          completionEvidence: 'Explain core idea in your own words',
          plannedMinutes: 15,
        }));

  const languagePrefix =
    parsed.data.language !== 'en-IN' ? `[${langMeta.nativeLabel} — Offline] ` : '';

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      summary: `${languagePrefix}Analyzed "${safeTitle}" and generated ${orderedQuestions.length} ordered practice question(s).`,
      classExplanation: `${languagePrefix}Let us walk through "${safeTitle}" together: ${sentences.slice(0, 2).join('. ') || cleanedBody.slice(0, 200)}. Focus on ${orderedQuestions[0]?.topic ?? safeTitle} first, then verify your recall with Question 1.`,
      separatedQuestions: orderedQuestions,
      tasks:
        localTasks.length > 0
          ? localTasks
          : [
              {
                title: `${safeTitle} • Core Concepts`,
                chapterTitle: safeTitle,
                objective: cleanedBody.slice(0, 180) || `Explain core ideas of ${safeTitle}`,
                completionEvidence: 'Complete short recall verification',
                plannedMinutes: 20,
              },
            ],
    },
    requestId
  );
}
