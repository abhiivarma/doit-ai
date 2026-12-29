import type { LearnerProfile, RewardLedgerEntry, StudySessionRecord } from '@/lib/contracts/entities';

export interface ActivityDayCell {
  dateKey: string;
  focusMinutes: number;
  verifiedMasteries: number;
  completedTasks: number;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export function buildStudyHeatmap(params: {
  sessions: StudySessionRecord[];
  rewards: RewardLedgerEntry[];
  daysBack?: number;
  now?: Date;
}): ActivityDayCell[] {
  const days = params.daysBack ?? 84; // 12-week crisp heatmap grid
  const anchor = params.now ?? new Date();
  const cells: ActivityDayCell[] = [];

  const focusSecondsMap = new Map<string, number>();
  for (const s of params.sessions) {
    const day = (s.endedAt ?? s.startedAt).slice(0, 10);
    focusSecondsMap.set(day, (focusSecondsMap.get(day) ?? 0) + Math.max(0, s.activeSeconds));
  }

  const masteryMap = new Map<string, number>();
  const taskMap = new Map<string, number>();
  for (const r of params.rewards) {
    const day = r.createdAt.slice(0, 10);
    if (r.rewardKey.endsWith(':mastery')) {
      masteryMap.set(day, (masteryMap.get(day) ?? 0) + 1);
    }
    if (r.rewardKey.endsWith(':focus')) {
      taskMap.set(day, (taskMap.get(day) ?? 0) + 1);
    }
  }

  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(anchor.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    const mins = Math.round((focusSecondsMap.get(key) ?? 0) / 60);
    const verified = masteryMap.get(key) ?? 0;
    const tasks = taskMap.get(key) ?? 0;
    let intensity: 0 | 1 | 2 | 3 | 4 = 0;
    if (mins > 0 || tasks > 0) intensity = 1;
    if (mins >= 25 || verified >= 1) intensity = 2;
    if (mins >= 50 || verified >= 2) intensity = 3;
    if (mins >= 90 || verified >= 3) intensity = 4;

    cells.push({
      dateKey: key,
      focusMinutes: mins,
      verifiedMasteries: verified,
      completedTasks: tasks,
      intensity,
    });
  }

  return cells;
}

export function getDailyChallengeProgress(params: {
  profile: LearnerProfile | null;
  rewards: RewardLedgerEntry[];
  sessions: StudySessionRecord[];
  todayDateKey?: string;
}): Array<{
  id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  coinReward: number;
  completed: boolean;
}> {
  const today = params.todayDateKey ?? new Date().toISOString().slice(0, 10);
  const todayFocusSeconds = params.sessions
    .filter((s) => (s.endedAt ?? s.startedAt).startsWith(today))
    .reduce((acc, s) => acc + Math.max(0, s.activeSeconds), 0);
  const todayFocusMins = Math.round(todayFocusSeconds / 60);

  const todayMasteries = params.rewards.filter(
    (r) => r.createdAt.startsWith(today) && r.rewardKey.endsWith(':mastery')
  ).length;

  const todayReviews = params.rewards.filter(
    (r) => r.createdAt.startsWith(today) && r.rewardKey.includes(':review:')
  ).length;

  return [
    {
      id: 'chal-focus-15',
      title: 'Steady Start: 15m verified focus',
      target: 15,
      current: Math.min(15, todayFocusMins),
      unit: 'min',
      coinReward: 15,
      completed: todayFocusMins >= 15,
    },
    {
      id: 'chal-recall-1',
      title: 'Prove Recall: Master 1 topic',
      target: 1,
      current: Math.min(1, todayMasteries),
      unit: 'topic',
      coinReward: 20,
      completed: todayMasteries >= 1,
    },
    {
      id: 'chal-review-1',
      title: 'Memory Lock: Complete 1 due review',
      target: 1,
      current: Math.min(1, todayReviews),
      unit: 'review',
      coinReward: 15,
      completed: todayReviews >= 1,
    },
  ];
}
