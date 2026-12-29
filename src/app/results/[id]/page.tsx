'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Trophy, CalendarCheck, ArrowRight, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { FeedbackPanel } from '@/components/recall/Feedback';
import { SourceViewer } from '@/components/study/SourceViewer';
import { useApp } from '@/components/providers/AppProvider';
import { completeStudyTaskAtomically, db } from '@/lib/local/db';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { sfx } from '@/features/miko/sfx';
import type { AttemptRecord, MaterialChunk, StudyTask } from '@/lib/contracts/entities';

export default function ResultsPage() {
  const params = useParams<{ id: string }>();
  const attemptId = decodeURIComponent(params.id || '');
  const router = useRouter();
  const { profile, refreshProfile, pushToast } = useApp();

  const [attempt, setAttempt] = useState<AttemptRecord | null>(null);
  const [loadingAttempt, setLoadingAttempt] = useState(true);
  const [task, setTask] = useState<StudyTask | null>(null);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [showSource, setShowSource] = useState(false);
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [submittingFollowUp, setSubmittingFollowUp] = useState(false);
  const [completionResult, setCompletionResult] = useState<{
    xpAwarded: number;
    coinsAwarded: number;
    newLevel: number;
    unlockedLibrary: boolean;
    nextTask: StudyTask | null;
    reviewDueAt: string | null;
  } | null>(null);
  const [advancing, setAdvancing] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const att = await db.attempts.get(attemptId);
        if (!active) return;
        if (!att) {
          setAttempt(null);
          return;
        }
        setAttempt(att);
        const t = await db.tasks.get(att.taskId);
        if (!active) return;
        if (t) {
          setTask(t);
          const allChunks = await db.chunks.toArray();
          if (!active) return;
          setChunks(retrieveGroundedChunks(allChunks, t));
        }
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load results',
          description: err instanceof Error ? err.message : 'IndexedDB read error.',
          variant: 'warning',
        });
      } finally {
        if (active) setLoadingAttempt(false);
      }
    }
    queueMicrotask(() => {
      if (active) setLoadingAttempt(true);
      void load();
    });
    return () => {
      active = false;
    };
  }, [attemptId, pushToast]);

  const xpPreview =
    attempt?.verification === 'self_reported' || attempt?.verification === 'assisted'
      ? 10
      : (attempt?.feedback.accuracyPercent ?? 0) >= 90
        ? 30
        : 10;

  const handleFollowUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attempt || !task || !followUpAnswer.trim() || submittingFollowUp) return;
    setSubmittingFollowUp(true);
    try {
      const combinedAnswer = `${attempt.answerText} ${followUpAnswer.trim()}`;
      const res = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: attempt.questionId,
          taskId: task.id,
          answer: combinedAnswer,
          attemptKey: `${attempt.id}-followup`,
          assisted: attempt.verification === 'assisted',
          language: profile?.language ?? 'en-IN',
          sealedRubricToken: attempt.sealedRubricToken,
          chunks: chunks.map((c) => ({ sourceId: c.sourceCode, page: c.page, excerpt: c.excerpt })),
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        pushToast({
          title: 'Follow-up grading failed',
          description: `Server returned HTTP ${res.status}.`,
          variant: 'warning',
        });
        return;
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: { mode: 'live_sarvam' | 'practice_demo'; feedback: AttemptRecord['feedback'] };
        error?: { message?: string };
      };
      if (!json.ok || !json.data) {
        pushToast({
          title: 'Follow-up error',
          description: json.error?.message ?? 'Could not grade follow-up response.',
          variant: 'warning',
        });
        return;
      }

      const nextVerification =
        attempt.verification === 'assisted' ? 'assisted' : json.data.mode;
      const updated: AttemptRecord = {
        ...attempt,
        answerText: combinedAnswer,
        points: json.data.feedback.totalEarned,
        maxPoints: json.data.feedback.totalMax,
        feedback: json.data.feedback,
        verification: nextVerification,
      };
      await db.attempts.put(updated);
      setAttempt(updated);
      setFollowUpAnswer('');
      sfx.play(updated.feedback.accuracyPercent >= 90 ? 'reward' : 'chat');
      pushToast({
        title: `Updated score: ${updated.points}/${updated.maxPoints}`,
        variant: updated.feedback.accuracyPercent >= 90 ? 'success' : 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Follow-up failed',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'warning',
      });
    } finally {
      setSubmittingFollowUp(false);
    }
  };

  const handleContinue = async () => {
    if (!attempt || !task || advancing) return;
    setAdvancing(true);
    try {
      const sess = await db.sessions.get(attempt.sessionId);
      const res = await completeStudyTaskAtomically({
        ownerId: attempt.ownerId,
        sessionId: attempt.sessionId,
        taskId: task.id,
        attemptIds: [attempt.id],
        activeSeconds: sess?.activeSeconds ?? task.plannedMinutes * 60,
        verification: attempt.verification,
        accuracyPercent: attempt.feedback.accuracyPercent,
        markCompleted:
          attempt.feedback.accuracyPercent >= 70 || attempt.verification === 'self_reported',
      });

      const isVerifiedMastery =
        (attempt.verification === 'live_sarvam' || attempt.verification === 'practice_demo') &&
        attempt.feedback.accuracyPercent >= 90;

      // Notify optional server completion endpoint idempotently
      fetch('/api/sessions/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: attempt.sessionId,
          taskId: task.id,
          attemptIds: [attempt.id],
          idempotencyKey: `${attempt.ownerId}:${task.id}:${isVerifiedMastery ? 'mastery' : 'focus'}`,
          activeSeconds: sess?.activeSeconds ?? 0,
          verification: attempt.verification,
          accuracyPercent: attempt.feedback.accuracyPercent,
        }),
      }).catch(() => undefined);

      await refreshProfile();
      setCompletionResult({
        xpAwarded: res.xpAwarded,
        coinsAwarded: res.coinsAwarded,
        newLevel: res.newLevel,
        unlockedLibrary: res.unlockedLibrary,
        nextTask: res.nextTask,
        reviewDueAt: res.scheduledReview?.dueAt ?? null,
      });

      if (res.xpAwarded > 0) {
        sfx.play('reward');
        pushToast({
          title: `+${res.xpAwarded} XP Earned!`,
          description: res.unlockedLibrary ? 'Unlocked Level 3 Environment: Modern Library!' : 'Progress saved cleanly.',
          variant: 'xp',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Could not save session completion',
        description: err instanceof Error ? err.message : 'Local persistence error.',
        variant: 'warning',
      });
    } finally {
      setAdvancing(false);
    }
  };

  if (!attempt) {
    return (
      <AppShell>
        <div className="max-w-2xl mx-auto py-12 text-center space-y-4">
          <p className="text-sm text-[#8A8F98]">
            {loadingAttempt ? 'Loading recall evaluation...' : 'Recall attempt not found in local workspace.'}
          </p>
          <Link href="/today">
            <Button variant="secondary">Return to Today</Button>
          </Link>
        </div>
      </AppShell>
    );
  }

  const primaryCitation = attempt.feedback.citedExcerpts[0];

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#27A644]">
            Verification Results
          </span>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold text-[#F7F8F8] mt-1">
            {task?.title ?? 'Study Outcome'}
          </h1>
        </header>

        <FeedbackPanel
          feedback={attempt.feedback}
          verification={attempt.verification}
          xpPreview={xpPreview}
          onRetry={() => router.push(`/recall/${attempt.taskId}?session=${attempt.sessionId}`)}
          onReviewSource={() => setShowSource((s) => !s)}
          onContinue={handleContinue}
        />

        {/* Quick inline Follow-up box when needs_follow_up */}
        {attempt.feedback.status === 'needs_follow_up' && (
          <form
            onSubmit={handleFollowUpSubmit}
            className="rounded-[12px] bg-[#0F1011] border border-[#5E6AD2]/45 p-5 space-y-3"
          >
            <label className="block text-sm font-medium text-[#F7F8F8]">
              Answer MIKO&apos;s follow-up right here to boost your score:
              <input
                value={followUpAnswer}
                onChange={(e) => setFollowUpAnswer(e.target.value)}
                data-testid="followup-input"
                placeholder="e.g., Because t½ = ln(2)/k, which has no [A]₀ term."
                className="mt-2 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3.5 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
            <Button
              type="submit"
              variant="mint"
              disabled={submittingFollowUp}
              data-testid="followup-submit-btn"
            >
              {submittingFollowUp ? 'Grading...' : 'Submit Follow-Up'}
            </Button>
          </form>
        )}

        {showSource && (
          <SourceViewer
            chunks={chunks}
            activeSourceCode={primaryCitation?.sourceId}
            activePage={primaryCitation?.page}
          />
        )}

        {/* Completion Celebration & Next Task Handoff */}
        {completionResult && (
          <section className="rounded-[14px] bg-[#0F1011] border border-[#27A644]/50 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-[10px] bg-[#E3B341]/15 border border-[#E3B341]/40 flex items-center justify-center text-[#E3B341]">
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-heading text-lg font-semibold text-[#F7F8F8]">
                    Session Persisted • Level {completionResult.newLevel}
                  </h2>
                  <p className="text-xs text-[#8A8F98]">
                    Awarded +{completionResult.xpAwarded} XP and +{completionResult.coinsAwarded} Coins (idempotent — duplicate reloads never double-count).
                  </p>
                </div>
              </div>
              {completionResult.unlockedLibrary && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-[#27A644]/20 text-[#27A644] border border-[#27A644]/40">
                  <Sparkles className="w-3.5 h-3.5" />
                  Unlocked Modern Library!
                </span>
              )}
            </div>

            {completionResult.reviewDueAt && (
              <p className="text-xs text-[#D0D6E0] flex items-center gap-1.5">
                <CalendarCheck className="w-4 h-4" />
                Next spaced review scheduled for{' '}
                {new Date(completionResult.reviewDueAt).toLocaleDateString()}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#18191A]">
              {completionResult.nextTask ? (
                <>
                  <div className="text-sm">
                    <span className="text-[#8A8F98]">Next automatic task: </span>
                    <strong className="text-[#F7F8F8]">{completionResult.nextTask.title}</strong>
                  </div>
                  <Link href={`/study/${completionResult.nextTask.id}`}>
                    <Button variant="mint" size="lg" data-testid="next-task-btn">
                      Start Next Task
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  </Link>
                </>
              ) : (
                <Link href="/today">
                  <Button variant="mint" size="lg">
                    Back to Today Dashboard
                  </Button>
                </Link>
              )}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
