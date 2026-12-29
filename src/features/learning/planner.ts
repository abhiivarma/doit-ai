import type {
  ReviewScheduleItem,
  StudyTask,
  Topic,
  WeekdayAvailability,
} from '@/lib/contracts/entities';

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
 * 2. When emergencyMode is enabled, shortest high-yield incomplete blocks first
 * 3. Overdue reviews first
 * 4. Earliest deadline
 * 5. Weakest topic confidence
 * 6. Shortest task / original order
 */
export function buildDailyPlan(
  tasks: StudyTask[],
  topics: Topic[],
  reviews: ReviewScheduleItem[],
  todayAvailableMinutes: number,
  nowIso: string = new Date().toISOString(),
  options?: { emergencyMode?: boolean }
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
  const emergencyMode = Boolean(options?.emergencyMode);

  const sorted = [...incomplete].sort((a, b) => {
    if (a.lockedByUser !== b.lockedByUser) return a.lockedByUser ? -1 : 1;

    if (emergencyMode && a.plannedMinutes !== b.plannedMinutes) {
      return a.plannedMinutes - b.plannedMinutes;
    }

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
    } else if (emergencyMode) {
      rationaleByTaskId[task.id] = 'Emergency sprint: quick high-yield win';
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

export interface DatedTimetableTaskInput {
  id?: string;
  title: string;
  chapterTitle: string;
  objective: string;
  plannedMinutes: number;
  status?: 'pending' | 'in_progress' | 'completed' | 'skipped';
}

export interface DatedTimetableSlot {
  slotId: string;
  taskId?: string;
  title: string;
  chapterTitle: string;
  objective: string;
  startTime: string;
  endTime: string;
  plannedMinutes: number;
  kind: 'study' | 'revision' | 'backlog';
  status: 'pending' | 'in_progress' | 'completed' | 'skipped';
}

export interface DatedTimetableDay {
  dayNumber: number;
  dateIso: string; // YYYY-MM-DD
  dayLabel: string; // e.g., "Fri, Dec 25"
  isRevisionDay: boolean;
  totalMinutes: number;
  slots: DatedTimetableSlot[];
}

export interface DatedExamTimetable {
  courseTitle: string;
  examDate: string;
  examTime: string;
  preferredStartTime: string;
  dailyStudyMinutes: number;
  totalDays: number;
  studyDaysCount: number;
  revisionReserveDays: number;
  totalPlannedMinutes: number;
  remainingLabel: string;
  generatedAt: string;
  days: DatedTimetableDay[];
}

function formatLocalIsoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDay(iso: string): Date {
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : formatLocalIsoDay(new Date());
  const [y, m, d] = clean.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatIsoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const WEEKDAY_KEY_BY_UTC_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function parseHhMmToMin(hhmm: string | undefined, fallbackMin = 18 * 60): number {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return fallbackMin;
  const [h, m] = hhmm.split(':').map(Number);
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

function formatMinToHhMm(totalMin: number): string {
  const clamped = ((totalMin % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Evenly distributes uploaded syllabus tasks across every day from startDate until examDate/examTime,
 * automatically reserving final day(s) for revision & backlog recovery.
 */
export function buildDatedExamTimetable(input: {
  courseTitle: string;
  examDate: string;
  examTime: string;
  dailyStudyMinutes: number;
  weekdayAvailability?: Partial<WeekdayAvailability>;
  preferredStartTime?: string;
  startDate?: string;
  tasks: DatedTimetableTaskInput[];
}): DatedExamTimetable {
  const startDay = parseIsoDay(input.startDate ?? formatLocalIsoDay(new Date()));
  const rawExamDay = parseIsoDay(input.examDate);
  const examDay = rawExamDay.getTime() < startDay.getTime() ? startDay : rawExamDay;
  const examDateIso = formatIsoDay(examDay);
  const examTime = /^\d{1,2}:\d{2}$/.test(input.examTime) ? input.examTime : '09:00';
  const dailyBudget = Math.max(20, Math.min(480, Math.round(input.dailyStudyMinutes || 60)));

  const diffDays = Math.round((examDay.getTime() - startDay.getTime()) / (24 * 60 * 60 * 1000));
  const totalDays = Math.max(1, Math.min(60, diffDays + 1));

  // Reserve final day(s) for revision & backlog cleanly when horizon allows
  const revisionReserveDays = totalDays >= 7 ? 2 : totalDays >= 3 ? 1 : 0;
  const studyDaysCount = Math.max(1, totalDays - revisionReserveDays);

  let defaultStartMin = parseHhMmToMin(input.preferredStartTime, 18 * 60);
  const examMin = parseHhMmToMin(examTime, 9 * 60);
  if (totalDays === 1 && defaultStartMin >= examMin) {
    defaultStartMin = Math.max(6 * 60, examMin - Math.min(180, dailyBudget));
  }

  const tasks =
    input.tasks.length > 0
      ? input.tasks
      : [
          {
            title: `${input.courseTitle || 'Course'} • Core Concepts`,
            chapterTitle: input.courseTitle || 'Course',
            objective: 'Study core concepts and complete a recall verification check.',
            plannedMinutes: 25,
            status: 'pending' as const,
          },
        ];

  const dayBudgets: number[] = Array.from({ length: totalDays }, (_, dIdx) => {
    const dateObj = new Date(startDay.getTime() + dIdx * 24 * 60 * 60 * 1000);
    const wdKey = WEEKDAY_KEY_BY_UTC_DAY[dateObj.getUTCDay()];
    const raw = input.weekdayAvailability?.[wdKey];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.max(20, Math.min(480, Math.round(raw)));
    }
    return dailyBudget;
  });

  // Capacity-aware spread across studyDaysCount days
  const dayBuckets: DatedTimetableTaskInput[][] = Array.from({ length: studyDaysCount }, () => []);
  const studyTotalCap = dayBudgets
    .slice(0, studyDaysCount)
    .reduce((sum, b) => sum + b, 0);
  const bucketMinutes = new Array<number>(studyDaysCount).fill(0);

  if (studyTotalCap > 0) {
    let dayCursor = 0;
    tasks.forEach((task, idx) => {
      const mins = Math.max(5, Math.min(90, task.plannedMinutes || 20));
      const idealIdx = Math.min(
        studyDaysCount - 1,
        Math.floor((idx * studyDaysCount) / tasks.length)
      );
      let chosen = Math.max(dayCursor, idealIdx);
      while (
        chosen < studyDaysCount - 1 &&
        bucketMinutes[chosen] > 0 &&
        bucketMinutes[chosen] + mins > dayBudgets[chosen]
      ) {
        chosen += 1;
      }
      dayBuckets[chosen].push(task);
      bucketMinutes[chosen] += mins;
      dayCursor = chosen;
    });
  }

  const chaptersSummary = Array.from(new Set(tasks.map((t) => t.chapterTitle))).slice(0, 3).join(', ');
  const days: DatedTimetableDay[] = [];

  for (let dIdx = 0; dIdx < totalDays; dIdx += 1) {
    const dateObj = new Date(startDay.getTime() + dIdx * 24 * 60 * 60 * 1000);
    const dateIso = formatIsoDay(dateObj);
    const dayLabel = dateObj.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const isRevisionDay = dIdx >= studyDaysCount;
    const dayBudget = dayBudgets[dIdx] ?? dailyBudget;
    const slots: DatedTimetableSlot[] = [];
    const isLastDay = dIdx === totalDays - 1;
    let cursorMin = defaultStartMin;

    if (!isRevisionDay) {
      if (isLastDay && cursorMin + 30 > examMin) {
        cursorMin = Math.max(6 * 60, examMin - Math.min(180, dayBudget));
      }
      const bucket = dayBuckets[dIdx] ?? [];
      if (bucket.length === 0) {
        const startTime = formatMinToHhMm(cursorMin);
        const endTime = formatMinToHhMm(cursorMin + 20);
        slots.push({
          slotId: `slot-d${dIdx + 1}-rev`,
          title: 'Light Spaced Review & Flashcards',
          chapterTitle: chaptersSummary || input.courseTitle,
          objective: 'Re-test earlier concepts before taking on the next chapter.',
          startTime,
          endTime,
          plannedMinutes: 20,
          kind: 'revision',
          status: 'pending',
        });
      } else {
        bucket.forEach((task, sIdx) => {
          const mins = Math.max(5, Math.min(90, task.plannedMinutes || 20));
          const startTime = formatMinToHhMm(cursorMin);
          const endTime = formatMinToHhMm(cursorMin + mins);
          slots.push({
            slotId: `slot-d${dIdx + 1}-${sIdx + 1}`,
            taskId: task.id,
            title: task.title,
            chapterTitle: task.chapterTitle,
            objective: task.objective,
            startTime,
            endTime,
            plannedMinutes: mins,
            kind: 'study',
            status: task.status ?? 'pending',
          });
          cursorMin += mins + 5; // 5m breather between study blocks
        });
      }
    } else {
      let revMins = Math.min(40, Math.max(20, Math.round(dayBudget * 0.5)));
      let backMins = Math.max(15, dayBudget - revMins);
      if (isLastDay) {
        const availableMorning = Math.max(35, examMin - 6 * 60);
        if (cursorMin + revMins + 5 + backMins > examMin) {
          const totalWindow = Math.min(revMins + 5 + backMins, availableMorning);
          revMins = Math.max(15, Math.floor((totalWindow - 5) * 0.5));
          backMins = Math.max(15, totalWindow - 5 - revMins);
          cursorMin = Math.max(6 * 60, examMin - (revMins + 5 + backMins));
        }
      }
      slots.push({
        slotId: `slot-d${dIdx + 1}-revision`,
        title: `Full Revision • ${chaptersSummary || input.courseTitle}`,
        chapterTitle: 'Final Revision Reserve',
        objective: 'Active recall across weak/partial topics and formula sheet verification.',
        startTime: formatMinToHhMm(cursorMin),
        endTime: formatMinToHhMm(cursorMin + revMins),
        plannedMinutes: revMins,
        kind: 'revision',
        status: 'pending',
      });
      cursorMin += revMins + 5;
      slots.push({
        slotId: `slot-d${dIdx + 1}-backlog`,
        title: `Backlog Recovery & Exam Warm-Up (Target ${examTime})`,
        chapterTitle: 'Exam Readiness Reserve',
        objective: 'Finish any deferred sub-blocks and do a timed mock recall before exam time.',
        startTime: formatMinToHhMm(cursorMin),
        endTime: formatMinToHhMm(cursorMin + backMins),
        plannedMinutes: backMins,
        kind: 'backlog',
        status: 'pending',
      });
    }

    const totalMinutes = slots.reduce((sum, s) => sum + s.plannedMinutes, 0);
    days.push({
      dayNumber: dIdx + 1,
      dateIso,
      dayLabel,
      isRevisionDay,
      totalMinutes,
      slots,
    });
  }

  const totalPlannedMinutes = days.reduce((sum, d) => sum + d.totalMinutes, 0);
  const remainingLabel =
    diffDays <= 0
      ? `Exam day (${examDateIso}) at ${examTime}`
      : `${diffDays} day${diffDays === 1 ? '' : 's'} until exam (${examDateIso} at ${examTime})`;

  return {
    courseTitle: input.courseTitle,
    examDate: examDateIso,
    examTime,
    preferredStartTime: formatMinToHhMm(defaultStartMin),
    dailyStudyMinutes: dailyBudget,
    totalDays,
    studyDaysCount,
    revisionReserveDays,
    totalPlannedMinutes,
    remainingLabel,
    generatedAt: new Date().toISOString(),
    days,
  };
}
