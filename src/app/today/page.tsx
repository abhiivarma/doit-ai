'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Play,
  ArrowUp,
  ArrowDown,
  Scissors,
  SkipForward,
  Undo2,
  AlertTriangle,
  Clock,
  Sparkles,
  CheckCircle2,
  Flame,
  CalendarClock,
  Swords,
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { useApp } from '@/components/providers/AppProvider';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, seedChemistryDemo } from '@/lib/local/db';
import { buildDailyPlan, splitTaskAtBoundary } from '@/features/learning/planner';
import { getDailyChallengeProgress } from '@/features/game/streaks';
import type {
  Course,
  ReviewScheduleItem,
  RewardLedgerEntry,
  StudySessionRecord,
  StudyTask,
  Topic,
} from '@/lib/contracts/entities';

const LazyMikoCanvas = dynamic(() => import('@/components/miko/MikoCanvas').then((m) => m.MikoCanvas), {
  ssr: false,
  loading: () => <StaticMiko state="encouraging" size={136} />,
});

export default function TodayPage() {
  const { profile, pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [reviews, setReviews] = useState<ReviewScheduleItem[]>([]);
  const [rewards, setRewards] = useState<RewardLedgerEntry[]>([]);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [lastSkipped, setLastSkipped] = useState<StudyTask | null>(null);
  const [emergencyMode, setEmergencyMode] = useState(false);

  const loadWorkspace = useCallback(async () => {
    await seedChemistryDemo();
    const [c, top, t, rev, rew, sess] = await Promise.all([
      db.courses.toArray(),
      db.topics.toArray(),
      db.tasks.orderBy('orderIndex').toArray(),
      db.reviews.toArray(),
      db.rewardLedger.toArray(),
      db.sessions.toArray(),
    ]);
    setCourses(c);
    const preferred = resolveActiveCourse(c);
    setSelectedCourseId(preferred?.id ?? null);
    setTopics(top);
    setTasks(t);
    setReviews(rev);
    setRewards(rew);
    setSessions(sess);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      await seedChemistryDemo();
      const [c, top, t, rev, rew, sess] = await Promise.all([
        db.courses.toArray(),
        db.topics.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
        db.reviews.toArray(),
        db.rewardLedger.toArray(),
        db.sessions.toArray(),
      ]);
      if (!active) return;
      setCourses(c);
      const preferred = resolveActiveCourse(c);
      setSelectedCourseId(preferred?.id ?? null);
      setTopics(top);
      setTasks(t);
      setReviews(rev);
      setRewards(rew);
      setSessions(sess);
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  const activeCourse =
    courses.find((c) => c.id === selectedCourseId) ??
    resolveActiveCourse(courses);
  const scopedTopics = useMemo(
    () => (activeCourse ? topics.filter((t) => t.courseId === activeCourse.id) : topics),
    [activeCourse, topics]
  );
  const scopedTasks = useMemo(() => {
    if (!activeCourse) return tasks;
    const byCourse = tasks.filter((t) => t.courseId === activeCourse.id);
    return byCourse.length > 0 ? byCourse : tasks;
  }, [activeCourse, tasks]);

  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const dayKey = weekdayKeys[new Date().getDay()];
  const todayBudget = activeCourse?.availability?.[dayKey] ?? 60;

  const packed = useMemo(() => {
    const candidateTasks = emergencyMode
      ? [...scopedTasks].sort((a, b) => a.plannedMinutes - b.plannedMinutes)
      : scopedTasks;
    return buildDailyPlan(candidateTasks, scopedTopics, reviews, todayBudget);
  }, [emergencyMode, reviews, scopedTasks, todayBudget, scopedTopics]);

  const nextTask = packed.todayTasks[0] ?? packed.backlogTasks[0] ?? null;
  const completedCount = scopedTasks.filter((t) => t.status === 'completed').length;
  const completionPct = scopedTasks.length > 0 ? Math.round((completedCount / scopedTasks.length) * 100) : 0;
  const dueReviews = reviews.filter((r) => r.status === 'open');
  const challenges = getDailyChallengeProgress({ profile, rewards, sessions });

  const moveTask = async (task: StudyTask, direction: -1 | 1) => {
    const list = [...packed.todayTasks, ...packed.backlogTasks];
    const idx = list.findIndex((t) => t.id === task.id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
    const other = list[swapIdx];
    await db.transaction('rw', db.tasks, async () => {
      await db.tasks.update(task.id, { orderIndex: other.orderIndex, lockedByUser: true });
      await db.tasks.update(other.id, { orderIndex: task.orderIndex });
    });
    await loadWorkspace();
  };

  const handleSplit = async (task: StudyTask) => {
    if (task.plannedMinutes < 15) {
      pushToast({ title: 'Task already compact', description: 'Minimum split block size is 15 minutes.', variant: 'info' });
      return;
    }
    const [p1, p2] = splitTaskAtBoundary(task, Math.floor(task.plannedMinutes / 2));
    await db.transaction('rw', db.tasks, async () => {
      await db.tasks.put(p1);
      await db.tasks.put(p2);
    });
    pushToast({ title: 'Task split at sub-objective boundary', variant: 'success' });
    await loadWorkspace();
  };

  const handleSkip = async (task: StudyTask) => {
    const reason = window.prompt('Optional reason for skipping today (keeps topic visible in backlog):', 'Reschedule to tomorrow');
    if (reason === null) return;
    await db.tasks.update(task.id, {
      status: 'skipped',
      skipReason: reason || 'Deferred by learner',
      updatedAt: new Date().toISOString(),
    });
    setLastSkipped(task);
    pushToast({ title: 'Moved to skipped backlog', description: 'Never silently deleted — undo anytime.', variant: 'warning' });
    await loadWorkspace();
  };

  const handleUndoSkip = async () => {
    if (!lastSkipped) return;
    await db.tasks.update(lastSkipped.id, { status: 'pending', skipReason: undefined });
    setLastSkipped(null);
    await loadWorkspace();
  };

  const skippedTasks = scopedTasks.filter((t) => t.status === 'skipped');

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Primary Linear Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#F7F8F8]">
              {profile?.displayName ? `Ready, ${profile.displayName}?` : "Today's Study Focus"}
            </h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              {activeCourse?.title ?? 'AP Intermediate Chemistry practice'} • Available today:{' '}
              <span className="font-timer text-[#F7F8F8] font-medium">{todayBudget} min</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {courses.length > 1 && (
              <select
                aria-label="Active study course"
                value={activeCourse?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedCourseId(nextId);
                  setSavedActiveCourseId(nextId);
                }}
                className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-2.5 py-2 text-xs text-[#F7F8F8] max-w-[220px]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setEmergencyMode((m) => !m)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border text-xs font-medium min-h-[38px] transition ${
                emergencyMode
                  ? 'bg-[#D29922]/12 border-[#D29922]/40 text-[#F0B45C]'
                  : 'bg-[#0F1011] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8] hover:border-[#34343A]'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              {emergencyMode ? 'Emergency Exam Sprint: ON' : 'Emergency Prep Mode'}
            </button>

            <Link href={activeCourse ? `/plan/${activeCourse.id}` : '/plan'}>
              <Button variant="secondary" size="sm">
                Edit Course Plan
              </Button>
            </Link>
          </div>
        </div>

        {/* Capacity Warning Banner */}
        {packed.capacityWarning && (
          <div className="rounded-[8px] bg-[#D29922]/8 border border-[#D29922]/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#F0B45C]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{packed.capacityWarning}</span>
            </div>
            <Link href="/calendar" className="underline font-semibold text-[#F7F8F8]">
              Adjust daily minutes
            </Link>
          </div>
        )}

        {/* Undo Skip Banner */}
        {lastSkipped && (
          <div className="rounded-[8px] bg-[#141516] border border-[#23252A] px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="text-[#8A8F98]">
              Skipped <strong className="text-[#F7F8F8]">{lastSkipped.title}</strong>
            </span>
            <button
              type="button"
              onClick={handleUndoSkip}
              className="inline-flex items-center gap-1 text-[#F7F8F8] font-medium hover:underline"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo Skip
            </button>
          </div>
        )}

        <div className="grid lg:grid-cols-[1.45fr_0.9fr] gap-6 items-start">
          {/* Primary Column: Dominant Next Action + Linear Issue-List Study Queue */}
          <div className="space-y-5 min-w-0">
            {nextTask ? (
              <section
                aria-label="Primary next study task"
                className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 sm:p-6 space-y-5 overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#141516] text-[#F7F8F8] border border-[#23252A]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#27A644]" />
                        Recommended Next
                      </span>
                      <span className="text-xs text-[#8A8F98] font-medium">
                        {packed.rationaleByTaskId[nextTask.id] ?? 'Next sequential step'}
                      </span>
                    </div>
                    <h2 className="font-heading text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#F7F8F8]">
                      {nextTask.title}
                    </h2>
                    <p className="text-sm text-[#8A8F98] leading-relaxed">{nextTask.objective}</p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#8A8F98]">
                      <span className="inline-flex items-center gap-1 font-timer text-[#D0D6E0]">
                        <Clock className="w-3.5 h-3.5 text-[#8A8F98]" />
                        {nextTask.plannedMinutes} min
                      </span>
                      <span>•</span>
                      <span>Evidence: {nextTask.completionEvidence}</span>
                    </div>
                  </div>

                  {/* Pure Transparent Floating 3D MIKO — Zero Container Box */}
                  <div className="hidden sm:flex items-center justify-center shrink-0 bg-transparent">
                    <LazyMikoCanvas
                      state="encouraging"
                      visorColor={profile?.preferences.mikoColor}
                      visorStyle={profile?.preferences.mikoVisorStyle}
                      accessory={profile?.preferences.mikoAccessory}
                      lowPowerMode={profile?.preferences.lowPowerMode}
                      reducedMotion={profile?.preferences.reducedMotion}
                      size={136}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Link href={`/study/${nextTask.id}`} data-testid="start-studying-btn">
                    <Button variant="mint" size="lg">
                      <Play className="w-4 h-4 fill-current" />
                      Start Studying ({nextTask.plannedMinutes}m)
                    </Button>
                  </Link>
                  <Link href={`/recall/${nextTask.id}`}>
                    <Button variant="secondary" size="lg">
                      Jump Straight to Recall Check
                    </Button>
                  </Link>
                </div>
              </section>
            ) : (
              <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 text-center space-y-3">
                <CheckCircle2 className="w-8 h-8 text-[#27A644] mx-auto" />
                <h2 className="font-heading text-xl font-semibold text-[#F7F8F8]">
                  All Planned Tasks Completed!
                </h2>
                <p className="text-sm text-[#8A8F98]">
                  Great consistency. Practice a due spaced review, upload a new course image/syllabus, or visit Rewards.
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <Link href="/plan">
                    <Button variant="mint">Upload / Add New Course</Button>
                  </Link>
                  <Link href="/progress">
                    <Button variant="secondary">View Progress Report</Button>
                  </Link>
                </div>
              </section>
            )}

            {/* Linear-Styled Study Queue */}
            <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] overflow-hidden">
              <div className="px-4 py-3 bg-[#141516] border-b border-[#23252A] flex items-center justify-between">
                <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
                  Today&apos;s Path ({packed.plannedMinutesToday}/{todayBudget}m allocated)
                </h2>
                <Link href="/roadmap" className="text-xs text-[#8A8F98] hover:text-[#F7F8F8] font-medium transition">
                  Full roadmap →
                </Link>
              </div>

              <div className="divide-y divide-[#23252A]">
                {tasks.map((task) => {
                  const isDone = task.status === 'completed';
                  const isSkipped = task.status === 'skipped';
                  return (
                    <div
                      key={task.id}
                      className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 transition hover:bg-[#141516] ${
                        isDone ? 'opacity-80' : isSkipped ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isDone ? 'bg-[#27A644]' : isSkipped ? 'bg-[#62666D]' : 'bg-[#5E6AD2]'
                            }`}
                          />
                          <span className="font-timer text-xs font-medium text-[#8A8F98]">
                            {task.plannedMinutes}m
                          </span>
                          <p className="text-sm font-medium text-[#F7F8F8] truncate">{task.title}</p>
                          {task.isBossChallenge && (
                            <Swords className="w-3.5 h-3.5 text-[#E3B341] shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-[#8A8F98] truncate pl-4.5">
                          {isDone
                            ? `Verified (${task.lastRecallAccuracy ?? 100}% • ${task.lastVerificationMode ?? 'demo'})`
                            : isSkipped
                              ? `Skipped: ${task.skipReason}`
                              : task.completionEvidence}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 w-full sm:w-auto shrink-0">
                        {!isDone && !isSkipped && (
                          <>
                            <button
                              type="button"
                              onClick={() => moveTask(task, -1)}
                              aria-label="Move task earlier"
                              className="p-1.5 rounded-[6px] bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8] hover:border-[#34343A]"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveTask(task, 1)}
                              aria-label="Move task later"
                              className="p-1.5 rounded-[6px] bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8] hover:border-[#34343A]"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSplit(task)}
                              title="Split oversized task"
                              className="p-1.5 rounded-[6px] bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8] hover:border-[#34343A]"
                            >
                              <Scissors className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSkip(task)}
                              title="Skip with reason"
                              className="p-1.5 rounded-[6px] bg-[#141516] border border-[#23252A] text-[#8A8F98] hover:text-[#F0B45C] hover:border-[#34343A]"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <Link
                          href={`/study/${task.id}`}
                          className={`px-3 py-1.5 rounded-[6px] text-xs font-medium border transition ${
                            isDone
                              ? 'bg-[#141516] text-[#D0D6E0] border-[#23252A] hover:bg-[#18191A]'
                              : 'bg-[#F7F8F8] text-[#08090A] border-white/80 hover:bg-[#FFFFFF]'
                          }`}
                        >
                          {isDone ? 'Review' : 'Start'}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {skippedTasks.length > 0 && (
                <div className="px-4 py-2.5 bg-[#141516] border-t border-[#23252A] text-xs text-[#8A8F98] flex items-center justify-between">
                  <span>{skippedTasks.length} topic(s) in Backlog Recovery</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await Promise.all(
                        skippedTasks.map((t) => db.tasks.update(t.id, { status: 'pending', skipReason: undefined }))
                      );
                      await loadWorkspace();
                    }}
                    className="text-[#F7F8F8] font-medium hover:underline"
                  >
                    Restore all to active plan
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Secondary Column: Course Progress, Due Reviews, Challenges */}
          <div className="space-y-4 min-w-0">
            <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#8A8F98]">
                  Course Completion
                </p>
                <p className="font-heading text-lg font-semibold text-[#F7F8F8] mt-1">
                  {completedCount} of {scopedTasks.length} tasks
                </p>
                <p className="text-xs text-[#8A8F98] mt-0.5">
                  Time spent and verified recall tracked separately
                </p>
              </div>
              <ProgressRing value={completionPct} size={62} color="#27A644" trackColor="#23252A" />
            </div>

            <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-sm font-medium text-[#F7F8F8] flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#8A8F98]" />
                  Upcoming Spaced Reviews
                </h2>
                <span className="font-timer text-xs text-[#8A8F98]">{dueReviews.length} open</span>
              </div>
              {dueReviews.length === 0 ? (
                <p className="text-xs text-[#8A8F98]">
                  Complete a recall check to automatically schedule 1d / 3d / 7d retention reviews.
                </p>
              ) : (
                <div className="space-y-2">
                  {dueReviews.slice(0, 4).map((r) => (
                    <Link
                      key={r.id}
                      href={`/recall/${r.taskId}`}
                      className="block rounded-[8px] bg-[#141516] border border-[#23252A] p-3 hover:border-[#34343A] transition"
                    >
                      <p className="text-xs font-medium text-[#F7F8F8] truncate">{r.taskTitle}</p>
                      <p className="text-[11px] text-[#8A8F98] mt-0.5">
                        Step +{r.intervalStep}d • Due {new Date(r.dueAt).toLocaleDateString()}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-heading text-sm font-medium text-[#F7F8F8] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#5E6AD2]" />
                  Daily Challenges
                </h2>
                <Link href="/challenges" className="text-xs text-[#8A8F98] hover:text-[#F7F8F8]">
                  All challenges
                </Link>
              </div>
              <div className="space-y-2.5">
                {challenges.map((ch) => (
                  <div key={ch.id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className={ch.completed ? 'text-[#27A644] font-medium' : 'text-[#D0D6E0]'}>
                        {ch.title}
                      </span>
                      <span className="font-timer text-[#8A8F98]">+{ch.coinReward} coins</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#141516] border border-[#23252A]/80 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((ch.current / ch.target) * 100))}%`,
                          backgroundColor: ch.completed ? '#27A644' : '#5E6AD2',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
