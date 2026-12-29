'use client';

import { useEffect, useState } from 'react';
import { Clock, CheckCircle2, Target, AlertTriangle, BarChart3 } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { StudyHeatmap } from '@/components/game/StudyHeatmap';
import { AnalyticsCharts, type TopicAccuracyDatum } from '@/components/game/AnalyticsCharts';
import { buildStudyHeatmap } from '@/features/game/streaks';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, seedChemistryDemo } from '@/lib/local/db';
import type {
  AttemptRecord,
  Course,
  RewardLedgerEntry,
  StudySessionRecord,
  StudyTask,
} from '@/lib/contracts/entities';

export default function ProgressPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [rewards, setRewards] = useState<RewardLedgerEntry[]>([]);
  const [heatmapAnchor, setHeatmapAnchor] = useState<Date | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      await seedChemistryDemo();
      const [c, t, s, a, r] = await Promise.all([
        db.courses.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
        db.sessions.toArray(),
        db.attempts.toArray(),
        db.rewardLedger.toArray(),
      ]);
      if (!active) return;
      setCourses(c);
      const preferred = resolveActiveCourse(c);
      if (preferred) setSelectedCourseId(preferred.id);
      setTasks(t);
      setSessions(s);
      setAttempts(a);
      setRewards(r);
      setHeatmapAnchor(new Date());
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const activeCourse = courses.find((c) => c.id === selectedCourseId) ?? resolveActiveCourse(courses);
  const scopedTasks = activeCourse ? tasks.filter((t) => t.courseId === activeCourse.id) : tasks;
  const scopedTaskIds = new Set(scopedTasks.map((t) => t.id));
  const scopedSessions = sessions.filter((s) => scopedTaskIds.has(s.taskId));
  const scopedAttempts = attempts.filter((a) => scopedTaskIds.has(a.taskId));
  const scopedRewards = activeCourse
    ? rewards.filter((r) => scopedTasks.some((t) => r.rewardKey.includes(`:${t.id}:`)))
    : rewards;

  const totalFocusMinutes = Math.round(
    scopedSessions.reduce((sum, s) => sum + s.activeSeconds, 0) / 60
  );
  const completedTasks = scopedTasks.filter((t) => t.status === 'completed').length;
  const verifiedAttempts = scopedAttempts.filter(
    (a) => a.verification === 'live_sarvam' || a.verification === 'practice_demo'
  );
  const avgRecall =
    verifiedAttempts.length > 0
      ? Math.round(
          verifiedAttempts.reduce((sum, a) => sum + a.feedback.accuracyPercent, 0) /
            verifiedAttempts.length
        )
      : 0;
  const interruptions = scopedSessions.reduce((sum, s) => sum + s.interruptionCount, 0);

  const heatmapCells = heatmapAnchor
    ? buildStudyHeatmap({ sessions: scopedSessions, rewards: scopedRewards, now: heatmapAnchor })
    : [];

  const chartData: TopicAccuracyDatum[] = scopedTasks.map((t, idx) => {
    const taskMins = Math.round(
      scopedSessions
        .filter((s) => s.taskId === t.id)
        .reduce((sum, s) => sum + s.activeSeconds, 0) / 60
    );
    return {
      name: `${idx + 1}. ${t.chapterTitle.slice(0, 11)}`,
      accuracy: t.lastRecallAccuracy ?? 0,
      minutes: taskMins,
    };
  });

  return (
    <AppShell>
      <div className="space-y-6 min-w-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#27A644]">
              <BarChart3 className="w-3.5 h-3.5" />
              Honest Learning Telemetry
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Study Analytics &amp; Daily Report
            </h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              Time spent, tasks attempted, and verified recall accuracy are always reported separately.
            </p>
          </div>

          {courses.length > 1 && (
            <select
              aria-label="Select analytics course"
              value={activeCourse?.id ?? ''}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSavedActiveCourseId(e.target.value);
              }}
              style={{ colorScheme: 'dark' }}
              className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] max-w-full"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </header>

        {/* Four Distinct KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <Clock className="w-3.5 h-3.5 text-[#27A644]" />
              Focus Minutes
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {totalFocusMinutes}m
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#27A644]" />
              Tasks Completed
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {completedTasks}/{scopedTasks.length}
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <Target className="w-3.5 h-3.5 text-[#D0D6E0]" />
              Verified Recall Avg
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {verifiedAttempts.length > 0 ? `${avgRecall}%` : '—'}
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <AlertTriangle className="w-3.5 h-3.5 text-[#F0B45C]" />
              Focus Interruptions
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {interruptions}
            </p>
          </div>
        </div>

        <StudyHeatmap cells={heatmapCells} />
        <AnalyticsCharts data={chartData} />
      </div>
    </AppShell>
  );
}
