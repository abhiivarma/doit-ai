'use client';

import { useEffect, useState } from 'react';
import { Clock, CheckCircle2, Target, AlertTriangle, BarChart3 } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { StudyHeatmap } from '@/components/game/StudyHeatmap';
import { AnalyticsCharts, type TopicAccuracyDatum } from '@/components/game/AnalyticsCharts';
import { buildStudyHeatmap } from '@/features/game/streaks';
import { db, seedChemistryDemo } from '@/lib/local/db';
import type {
  AttemptRecord,
  RewardLedgerEntry,
  StudySessionRecord,
  StudyTask,
} from '@/lib/contracts/entities';

export default function ProgressPage() {
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [rewards, setRewards] = useState<RewardLedgerEntry[]>([]);

  useEffect(() => {
    async function load() {
      await seedChemistryDemo();
      const [t, s, a, r] = await Promise.all([
        db.tasks.toArray(),
        db.sessions.toArray(),
        db.attempts.toArray(),
        db.rewardLedger.toArray(),
      ]);
      setTasks(t);
      setSessions(s);
      setAttempts(a);
      setRewards(r);
    }
    load();
  }, []);

  const totalFocusMinutes = Math.round(
    sessions.reduce((sum, s) => sum + s.activeSeconds, 0) / 60
  );
  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const verifiedAttempts = attempts.filter((a) => a.verification !== 'self_reported');
  const avgRecall =
    verifiedAttempts.length > 0
      ? Math.round(
          verifiedAttempts.reduce((sum, a) => sum + a.feedback.accuracyPercent, 0) /
            verifiedAttempts.length
        )
      : 0;
  const interruptions = sessions.reduce((sum, s) => sum + s.interruptionCount, 0);

  const heatmapCells = buildStudyHeatmap({ sessions, rewards });

  const chartData: TopicAccuracyDatum[] = tasks.map((t) => {
    const taskMins = Math.round(
      sessions
        .filter((s) => s.taskId === t.id)
        .reduce((sum, s) => sum + s.activeSeconds, 0) / 60
    );
    return {
      name: t.chapterTitle.slice(0, 14),
      accuracy: t.lastRecallAccuracy ?? 0,
      minutes: taskMins,
    };
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <header>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3FB950]">
            <BarChart3 className="w-3.5 h-3.5" />
            Honest Learning Telemetry
          </span>
          <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
            Study Analytics &amp; Daily Report
          </h1>
          <p className="text-sm text-[#8A8F98] mt-1">
            Time spent, tasks attempted, and verified recall accuracy are always reported separately.
          </p>
        </header>

        {/* Four Distinct KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <Clock className="w-3.5 h-3.5 text-[#3FB950]" />
              Focus Minutes
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {totalFocusMinutes}m
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3FB950]" />
              Tasks Completed
            </span>
            <p className="font-timer text-2xl font-bold text-[#F7F8F8] tabular-nums">
              {completedTasks}/{tasks.length}
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <Target className="w-3.5 h-3.5 text-[#8DD6FF]" />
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
