import type { ReviewScheduleItem } from '@/lib/contracts/entities';
import { createId } from '@/lib/utils';

export function computeNextReviewDate(params: {
  currentStep: 0 | 1 | 3 | 7;
  accuracyPercent: number;
  nowMs?: number;
  examDeadlineIso?: string | null;
}): { nextStep: 1 | 3 | 7; dueAtIso: string } | null {
  const nowMs = params.nowMs ?? Date.now();

  // Initial mastery starts at +1d; advances 1 -> 3 -> 7 on >= 70%; resets to 1 on miss (< 70%)
  let nextStep: 1 | 3 | 7 = 1;
  if (params.accuracyPercent >= 70) {
    if (params.currentStep === 0) nextStep = 1;
    else if (params.currentStep === 1) nextStep = 3;
    else if (params.currentStep === 3) nextStep = 7;
    else nextStep = 7;
  }

  const candidateMs = nowMs + nextStep * 24 * 60 * 60 * 1000;
  if (params.examDeadlineIso) {
    const deadlineMs = Date.parse(params.examDeadlineIso);
    if (Number.isFinite(deadlineMs) && candidateMs > deadlineMs) {
      // Schedule 1 day before deadline if still in the future, else 2h pre-exam review if > 1h remains
      const beforeDeadline = deadlineMs - 24 * 60 * 60 * 1000;
      if (beforeDeadline > nowMs) {
        return { nextStep: 1, dueAtIso: new Date(beforeDeadline).toISOString() };
      }
      if (deadlineMs > nowMs + 60 * 60 * 1000) {
        const preExamMs = Math.max(nowMs + 60 * 60 * 1000, deadlineMs - 2 * 60 * 60 * 1000);
        return { nextStep: 1, dueAtIso: new Date(preExamMs).toISOString() };
      }
      return null;
    }
  }

  return { nextStep, dueAtIso: new Date(candidateMs).toISOString() };
}

export function buildReviewItem(params: {
  ownerId: string;
  topicId: string;
  taskId: string;
  taskTitle: string;
  previousStep?: 0 | 1 | 3 | 7;
  accuracyPercent: number;
  examDeadlineIso?: string | null;
  nowMs?: number;
}): ReviewScheduleItem | null {
  const next = computeNextReviewDate({
    currentStep: params.previousStep ?? 0,
    accuracyPercent: params.accuracyPercent,
    nowMs: params.nowMs,
    examDeadlineIso: params.examDeadlineIso,
  });
  if (!next) return null;

  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  return {
    id: createId('rev'),
    ownerId: params.ownerId,
    topicId: params.topicId,
    taskId: params.taskId,
    taskTitle: params.taskTitle,
    dueAt: next.dueAtIso,
    intervalStep: params.accuracyPercent < 70 ? 1 : next.nextStep,
    status: 'open',
    createdAt: nowIso,
  };
}
