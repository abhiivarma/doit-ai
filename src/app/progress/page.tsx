'use client';

import { useEffect, useState } from 'react';
import { Clock, CheckCircle2, Target, AlertTriangle, BarChart3, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { StudyHeatmap } from '@/components/game/StudyHeatmap';
import { AnalyticsCharts, type TopicAccuracyDatum } from '@/components/game/AnalyticsCharts';
import { useApp } from '@/components/providers/AppProvider';
import { buildStudyHeatmap } from '@/features/game/streaks';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import type {
  AttemptRecord,
  Course,
  RewardLedgerEntry,
  StudySessionRecord,
  StudyTask,
  VerificationMode,
} from '@/lib/contracts/entities';

function formatVerificationLabel(mode?: VerificationMode): string {
  switch (mode) {
    case 'live_sarvam':
      return 'AI Verified (Sarvam)';
    case 'practice_demo':
      return 'Local Rubric Verified';
    case 'assisted':
      return 'Hint-Assisted';
    case 'self_reported':
      return 'Self-Reported';
    default:
      return 'Pending Check';
  }
}

export default function ProgressPage() {
  const { profile, pushToast } = useApp();
  const ownerId = profile?.id || GUEST_OWNER_ID;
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
      try {
        await seedChemistryDemo();
        const [c, t, s, a, r] = await Promise.all([
          db.courses.toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
          db.sessions.where('ownerId').equals(ownerId).toArray(),
          db.attempts.where('ownerId').equals(ownerId).toArray(),
          db.rewardLedger.where('ownerId').equals(ownerId).toArray(),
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
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load study analytics',
          description: err instanceof Error ? err.message : 'IndexedDB read error.',
          variant: 'warning',
        });
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [ownerId, pushToast]);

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
    const verifiedTaskAttempts = scopedAttempts
      .filter(
        (a) =>
          a.taskId === t.id &&
          (a.verification === 'live_sarvam' || a.verification === 'practice_demo')
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const latestVerifiedAccuracy =
      verifiedTaskAttempts.length > 0
        ? verifiedTaskAttempts[verifiedTaskAttempts.length - 1].feedback.accuracyPercent
        : undefined;
    const taskVerifiedAccuracy =
      t.lastVerificationMode === 'live_sarvam' || t.lastVerificationMode === 'practice_demo'
        ? t.lastRecallAccuracy
        : undefined;
    return {
      name: `${idx + 1}. ${t.chapterTitle.slice(0, 11)}`,
      accuracy: taskVerifiedAccuracy ?? latestVerifiedAccuracy ?? 0,
      minutes: taskMins,
    };
  });

  const verificationCounts = {
    aiVerified: scopedAttempts.filter((a) => a.verification === 'live_sarvam').length,
    localVerified: scopedAttempts.filter((a) => a.verification === 'practice_demo').length,
    assisted: scopedAttempts.filter((a) => a.verification === 'assisted').length,
    selfReported: scopedAttempts.filter((a) => a.verification === 'self_reported').length,
  };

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

        {/* Verification Integrity Summary */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#27A644]" />
              Verification Breakdown
            </h2>
            <span className="text-xs text-[#8A8F98]">
              {scopedAttempts.length} recorded check{scopedAttempts.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3">
              <span className="text-[#8A8F98] block">{formatVerificationLabel('live_sarvam')}</span>
              <span className="font-timer text-lg font-semibold text-[#27A644] tabular-nums">
                {verificationCounts.aiVerified}
              </span>
            </div>
            <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3">
              <span className="text-[#8A8F98] block">{formatVerificationLabel('practice_demo')}</span>
              <span className="font-timer text-lg font-semibold text-[#9AA5F6] tabular-nums">
                {verificationCounts.localVerified}
              </span>
            </div>
            <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3">
              <span className="text-[#8A8F98] block">{formatVerificationLabel('assisted')}</span>
              <span className="font-timer text-lg font-semibold text-[#D0D6E0] tabular-nums">
                {verificationCounts.assisted}
              </span>
            </div>
            <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3">
              <span className="text-[#8A8F98] block">{formatVerificationLabel('self_reported')}</span>
              <span className="font-timer text-lg font-semibold text-[#F0B45C] tabular-nums">
                {verificationCounts.selfReported}
              </span>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
