import { PlanRequestSchema } from '@/lib/contracts/api';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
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
  const cleanGoal = sanitizeUntrustedText(goal).trim();
  if (cleanGoal.length < 2) {
    return apiFailure('INVALID_INPUT', 'Study goal must not be empty', requestId, 400);
  }

  const safeChunks = chunks
    .map((c) => ({
      sourceId: c.sourceId.trim(),
      page: c.page,
      title: c.title?.trim(),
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
        `Study Goal: ${cleanGoal}`,
        `Daily Study Minutes: ${dailyMinutes}`,
        `Target Language: ${langMeta.label} (${langMeta.nativeLabel}, code: ${language})`,
        `Source Excerpts:\n${safeChunks
          .map((c) => `[sourceId: ${c.sourceId}, page: ${c.page}${c.title ? `, title: ${c.title}` : ''}] ${c.excerpt}`)
          .join('\n')}`,
      ].join('\n\n');

      const res = await callSarvamChat({
        systemPrompt: PLANNER_SYSTEM_PROMPT,
        userPrompt,
        maxTokens: 750,
        reasoningEffort: 'low',
        jsonObject: true,
        requestId,
      });

      const structured = extractJsonBlock<{ tasks?: PlannedTaskOut[] } | PlannedTaskOut[]>(res.content);
      const taskList = Array.isArray(structured) ? structured : structured?.tasks;
      if (taskList && Array.isArray(taskList) && taskList.length > 0) {
        const validIds = new Set(safeChunks.map((c) => c.sourceId));
        const sanitizedTasks = taskList.slice(0, 12).map((t, idx) => {
          const matchedIds = Array.isArray(t.sourceIds)
            ? t.sourceIds.map(String).filter((id) => validIds.has(id))
            : [];
          return {
            title:
              (typeof t.title === 'string' && t.title.trim() ? t.title : `Study Task ${idx + 1}`)
                .trim()
                .slice(0, 140),
            chapterTitle:
              (typeof t.chapterTitle === 'string' && t.chapterTitle.trim() ? t.chapterTitle : cleanGoal)
                .trim()
                .slice(0, 80),
            objective:
              (typeof t.objective === 'string' && t.objective.trim()
                ? t.objective
                : 'Explain key concepts from the passage'
              )
                .trim()
                .slice(0, 260),
            completionEvidence:
              (typeof t.completionEvidence === 'string' && t.completionEvidence.trim()
                ? t.completionEvidence
                : 'Complete short recall check'
              )
                .trim()
                .slice(0, 160),
            plannedMinutes: Math.max(5, Math.min(45, Math.round(Number(t.plannedMinutes) || 15))),
            sourceIds: matchedIds.length > 0 ? matchedIds : [safeChunks[0].sourceId],
          };
        });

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

  // Deterministic local chunk-based structuring (Offline / Zero-credit mode)
  const localTasks: PlannedTaskOut[] = safeChunks.slice(0, 8).map((c, idx) => {
    const firstSentence = c.excerpt.split(/[.!?]\s/)[0]?.slice(0, 90) || `Topic ${idx + 1}`;
    const estMins = Math.max(10, Math.min(30, Math.round(c.excerpt.length / 25)));
    return {
      title: `${c.title || `Section ${idx + 1}`} • ${c.sourceId}`,
      chapterTitle: c.title || cleanGoal,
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
