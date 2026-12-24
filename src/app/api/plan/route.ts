import { PlanRequestSchema } from '@/lib/contracts/api';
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
import { PLANNER_SYSTEM_PROMPT } from '@/lib/server/prompts/systemPrompts';
import { callSarvamChat, extractJsonBlock } from '@/lib/server/sarvam';

interface PlannedTaskOut {
  title: string;
  chapterTitle: string;
  objective: string;
  completionEvidence: string;
  plannedMinutes: number;
  sourceIds: string[];
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'Too many planning requests. Please wait a minute.', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = PlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid plan input', requestId, 400);
  }

  const { goal, dailyMinutes, language, chunks } = parsed.data;
  const safeChunks = chunks.map((c) => ({
    sourceId: c.sourceId,
    page: c.page,
    excerpt: sanitizeUntrustedText(c.excerpt),
  }));

  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const userPrompt = JSON.stringify({ goal, dailyMinutes, language, chunks: safeChunks });
      const res = await callSarvamChat({
        systemPrompt: PLANNER_SYSTEM_PROMPT,
        userPrompt,
        maxTokens: 750,
        requestId,
      });

      const structured = extractJsonBlock<{ tasks?: PlannedTaskOut[] }>(res.content);
      if (structured?.tasks && Array.isArray(structured.tasks) && structured.tasks.length > 0) {
        const validIds = new Set(safeChunks.map((c) => c.sourceId));
        const sanitizedTasks = structured.tasks.slice(0, 12).map((t, idx) => ({
          title: String(t.title || `Study Task ${idx + 1}`).slice(0, 140),
          chapterTitle: String(t.chapterTitle || goal).slice(0, 80),
          objective: String(t.objective || 'Explain key concepts from the passage').slice(0, 260),
          completionEvidence: String(t.completionEvidence || 'Complete short recall check').slice(0, 160),
          plannedMinutes: Math.max(5, Math.min(45, Math.round(Number(t.plannedMinutes) || 15))),
          sourceIds: Array.isArray(t.sourceIds)
            ? t.sourceIds.filter((id) => validIds.has(id))
            : [safeChunks[0].sourceId],
        }));

        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            tasks: sanitizedTasks,
            totalMinutes: sanitizedTasks.reduce((s, t) => s + t.plannedMinutes, 0),
          },
          requestId
        );
      }
    } catch {
      // Fall through cleanly to deterministic local structuring with explicit mode indicator
    }
  }

  // Deterministic local chunk-based structuring (Practice Demo / Zero-credit mode)
  const localTasks: PlannedTaskOut[] = safeChunks.slice(0, 8).map((c, idx) => {
    const firstSentence = c.excerpt.split(/[.!?]\s/)[0]?.slice(0, 90) || `Topic ${idx + 1}`;
    const estMins = Math.max(10, Math.min(30, Math.round(c.excerpt.length / 25)));
    return {
      title: `${chunks[idx]?.title || `Section ${idx + 1}`} • ${c.sourceId}`,
      chapterTitle: chunks[idx]?.title || goal,
      objective: `Study and recall: ${firstSentence}`,
      completionEvidence: `Recall core concept and cite [${c.sourceId} p.${c.page}]`,
      plannedMinutes: estMins,
      sourceIds: [c.sourceId],
    };
  });

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      tasks: localTasks,
      totalMinutes: localTasks.reduce((s, t) => s + t.plannedMinutes, 0),
    },
    requestId
  );
}
