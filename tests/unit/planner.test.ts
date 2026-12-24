import { describe, it, expect } from 'vitest';
import { buildDailyPlan, splitTaskAtBoundary } from '@/features/learning/planner';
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
});
