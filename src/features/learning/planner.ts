import type { ReviewScheduleItem, StudyTask, Topic } from '@/lib/contracts/entities';

export interface DailyPlanPackResult {
  todayTasks: StudyTask[];
  backlogTasks: StudyTask[];
  todayAvailableMinutes: number;
  plannedMinutesToday: number;
  overflowMinutes: number;
  capacityWarning: string | null;
  rationaleByTaskId: Record<string, string>;
}

/**
 * Orders incomplete tasks cleanly:
 * 1. User-locked tasks keep priority slots
 * 2. Overdue reviews first
 * 3. Earliest deadline
 * 4. Weakest topic confidence
 * 5. Shortest task / original order
 */
export function buildDailyPlan(
  tasks: StudyTask[],
  topics: Topic[],
  reviews: ReviewScheduleItem[],
  todayAvailableMinutes: number,
  nowIso: string = new Date().toISOString()
): DailyPlanPackResult {
  const topicConfidenceMap = new Map<string, number>(
    topics.map((t) => [t.id, t.confidence])
  );
  const dueReviewTopicSet = new Set<string>(
    reviews
      .filter((r) => r.status === 'open' && r.dueAt <= nowIso)
      .map((r) => r.topicId)
  );

  const incomplete = tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress');
  const rationaleByTaskId: Record<string, string> = {};

  const sorted = [...incomplete].sort((a, b) => {
    if (a.lockedByUser !== b.lockedByUser) return a.lockedByUser ? -1 : 1;

    const aDue = dueReviewTopicSet.has(a.topicId);
    const bDue = dueReviewTopicSet.has(b.topicId);
    if (aDue !== bDue) return aDue ? -1 : 1;

    if (a.dueAt && b.dueAt && a.dueAt !== b.dueAt) {
      return a.dueAt.localeCompare(b.dueAt);
    }
    if (a.dueAt && !b.dueAt) return -1;
    if (!a.dueAt && b.dueAt) return 1;

    const confA = topicConfidenceMap.get(a.topicId) ?? 3;
    const confB = topicConfidenceMap.get(b.topicId) ?? 3;
    if (confA !== confB) return confA - confB;

    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    return a.plannedMinutes - b.plannedMinutes;
  });

  const todayTasks: StudyTask[] = [];
  const backlogTasks: StudyTask[] = [];
  let usedMinutes = 0;

  for (const task of sorted) {
    const isDue = dueReviewTopicSet.has(task.topicId);
    const conf = topicConfidenceMap.get(task.topicId) ?? 3;
    if (task.lockedByUser) {
      rationaleByTaskId[task.id] = 'Locked in your schedule';
    } else if (isDue) {
      rationaleByTaskId[task.id] = 'Due spaced-repetition review';
    } else if (task.dueAt) {
      rationaleByTaskId[task.id] = `Upcoming deadline (${task.dueAt.slice(0, 10)})`;
    } else if (conf <= 2) {
      rationaleByTaskId[task.id] = 'Low-confidence topic prioritized early';
    } else {
      rationaleByTaskId[task.id] = 'Next sequential syllabus step';
    }

    if (usedMinutes + task.plannedMinutes <= todayAvailableMinutes || (todayTasks.length === 0 && task.lockedByUser)) {
      todayTasks.push(task);
      usedMinutes += task.plannedMinutes;
    } else {
      backlogTasks.push(task);
    }
  }

  const totalPendingMinutes = sorted.reduce((acc, t) => acc + t.plannedMinutes, 0);
  const overflowMinutes = Math.max(0, totalPendingMinutes - todayAvailableMinutes);
  const capacityWarning =
    overflowMinutes > 0
      ? `${totalPendingMinutes} minutes of pending tasks exceed today's ${todayAvailableMinutes}m budget — ${overflowMinutes} minutes do not fit today and are queued in tomorrow's backlog.`
      : null;

  return {
    todayTasks,
    backlogTasks,
    todayAvailableMinutes,
    plannedMinutesToday: usedMinutes,
    overflowMinutes,
    capacityWarning,
    rationaleByTaskId,
  };
}

/**
 * Splits an oversized task cleanly at question/sub-objective boundaries.
 */
export function splitTaskAtBoundary(
  task: StudyTask,
  splitMinutesFirst: number
): [StudyTask, StudyTask] {
  const firstMins = Math.max(5, Math.min(task.plannedMinutes - 5, splitMinutesFirst));
  const secondMins = Math.max(5, task.plannedMinutes - firstMins);
  const now = new Date().toISOString();

  const part1: StudyTask = {
    ...task,
    title: `${task.title} (Part 1)`,
    plannedMinutes: firstMins,
    updatedAt: now,
  };

  const part2: StudyTask = {
    ...task,
    id: `${task.id}-part2-${Date.now().toString(36)}`,
    title: `${task.title} (Part 2)`,
    plannedMinutes: secondMins,
    orderIndex: task.orderIndex + 0.5,
    status: 'pending',
    lockedByUser: false,
    updatedAt: now,
  };

  return [part1, part2];
}
