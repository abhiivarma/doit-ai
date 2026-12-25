import { describe, it, expect } from 'vitest';
import { buildDailyPlan, buildDatedExamTimetable, splitTaskAtBoundary } from '@/features/learning/planner';
import { separateQuestionsLocally } from '@/features/learning/questionSplit';
import { CHEMISTRY_TASKS, CHEMISTRY_TOPICS } from '@/fixtures/chemistry';
import type { ReviewScheduleItem, StudyTask, Topic } from '@/lib/contracts/entities';

describe('Capacity Planner & Task Splitting', () => {
  it('flags overflow honestly when tasks exceed daily available minutes', () => {
    const tasks: StudyTask[] = CHEMISTRY_TASKS.map((t) => ({
      ...t,
      ownerId: 'g',
      createdAt: '',
      updatedAt: '',
    }));
    const topics: Topic[] = CHEMISTRY_TOPICS.map((t) => ({
      ...t,
      ownerId: 'g',
      createdAt: '',
    }));

    // Total chemistry demo = 75 min; give 50 min budget -> 25 min overflow
    const plan = buildDailyPlan(tasks, topics, [], 50);
    expect(plan.plannedMinutesToday).toBeLessThanOrEqual(50);
    expect(plan.overflowMinutes).toBe(25);
    expect(plan.capacityWarning).toContain('25 minutes do not fit today');
  });

  it('prioritizes due spaced reviews ahead of regular tasks', () => {
    const tasks: StudyTask[] = CHEMISTRY_TASKS.map((t) => ({
      ...t,
      ownerId: 'g',
      createdAt: '',
      updatedAt: '',
    }));
    const topics: Topic[] = CHEMISTRY_TOPICS.map((t) => ({
      ...t,
      ownerId: 'g',
      createdAt: '',
    }));
    const dueReview: ReviewScheduleItem = {
      id: 'rev1',
      ownerId: 'g',
      topicId: 'topic-ck-units',
      taskId: 'task-ck-03',
      taskTitle: 'Units',
      dueAt: '2025-01-01T00:00:00.000Z',
      intervalStep: 1,
      status: 'open',
      createdAt: '2025-01-01T00:00:00.000Z',
    };

    const plan = buildDailyPlan(tasks, topics, [dueReview], 90, '2026-12-24T00:00:00.000Z');
    expect(plan.todayTasks[0].id).toBe('task-ck-03');
    expect(plan.rationaleByTaskId['task-ck-03']).toContain('Due spaced-repetition review');
  });

  it('splits oversized tasks cleanly without losing total duration', () => {
    const task: StudyTask = {
      ...CHEMISTRY_TASKS[0],
      ownerId: 'g',
      createdAt: '',
      updatedAt: '',
    };
    const [p1, p2] = splitTaskAtBoundary(task, 15);
    expect(p1.plannedMinutes + p2.plannedMinutes).toBe(task.plannedMinutes);
    expect(p1.title).toContain('Part 1');
    expect(p2.title).toContain('Part 2');
  });

  it('builds a dated exam timetable evenly and reserves final revision days', () => {
    const tasks = CHEMISTRY_TASKS.map((t) => ({
      id: t.id,
      title: t.title,
      chapterTitle: t.chapterTitle,
      objective: t.objective,
      plannedMinutes: t.plannedMinutes,
    }));
    const schedule = buildDatedExamTimetable({
      courseTitle: 'AP Chemistry End-Term',
      startDate: '2026-12-25',
      examDate: '2026-12-29',
      examTime: '09:30',
      dailyStudyMinutes: 60,
      preferredStartTime: '18:00',
      tasks,
    });

    // 5 days total (Dec 25..29) -> 1 final revision reserve day + 4 study days
    expect(schedule.totalDays).toBe(5);
    expect(schedule.revisionReserveDays).toBe(1);
    expect(schedule.studyDaysCount).toBe(4);
    expect(schedule.days[4].isRevisionDay).toBe(true);
    expect(schedule.days[0].slots[0].startTime).toBe('18:00');
    expect(schedule.remainingLabel).toContain('2026-12-29 at 09:30');
  });

  it('separates multi-question extracts into clean standalone questions', () => {
    const items = separateQuestionsLocally(
      '(ii) What confusion will a newcomer face while distinguishing between a hyena and a crocodile? (iii) Mention any two characteristics of a chameleon.',
      'Animal Poems'
    );
    expect(items.length).toBe(2);
    expect(items[0].question).toContain('hyena');
    expect(items[1].question).toContain('chameleon');
  });
});
