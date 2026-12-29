'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Swords, RotateCw, ArrowLeft, ArrowRight, Sparkles, Check, Lock } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { CHEMISTRY_COURSE_ID, CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { PYTHON_COURSE_ID, PYTHON_QUESTIONS } from '@/fixtures/python';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import {
  claimCompletedDailyChallenges,
  db,
  GUEST_OWNER_ID,
  seedChemistryDemo,
} from '@/lib/local/db';
import { craftOrderedAiStyleQuestionsLocally } from '@/features/learning/questionSplit';
import { getDailyChallengeProgress } from '@/features/game/streaks';
import { buildRewardKey } from '@/features/game/xp';
import { useApp } from '@/components/providers/AppProvider';
import type { Course, MaterialChunk, RewardLedgerEntry, StudySessionRecord, StudyTask } from '@/lib/contracts/entities';

const EMPTY_SUBSCRIBE = () => () => {};

interface FlashcardItem {
  id: string;
  taskId: string;
  prompt: string;
  answer: string;
  tag: string;
}

export default function ChallengesPage() {
  const { profile, refreshProfile, pushToast } = useApp();
  const [flipped, setFlipped] = useState(false);
  const [cardIdx, setCardIdx] = useState(0);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [rewards, setRewards] = useState<RewardLedgerEntry[]>([]);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [allTasks, setAllTasks] = useState<StudyTask[]>([]);
  const [allChunks, setAllChunks] = useState<MaterialChunk[]>([]);
  const [claimingCoins, setClaimingCoins] = useState(false);

  const todayDateKey = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => new Date().toISOString().slice(0, 10),
    () => ''
  );

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await seedChemistryDemo();
        const ownerId = profile?.id || GUEST_OWNER_ID;
        const claimed = await claimCompletedDailyChallenges(ownerId);
        if (!active) return;
        if (claimed.coinsAwarded > 0) {
          await refreshProfile();
          pushToast({
            title: `Claimed +${claimed.coinsAwarded} Daily Challenge coin(s)!`,
            description: claimed.claimedTitles.join(', '),
            variant: 'xp',
          });
        }
        const [c, r, s, t, ch] = await Promise.all([
          db.courses.toArray(),
          db.rewardLedger.where('ownerId').equals(ownerId).toArray(),
          db.sessions.where('ownerId').equals(ownerId).toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
          db.chunks.toArray(),
        ]);
        if (!active) return;
        setCourses(c);
        setRewards(r);
        setSessions(s);
        setAllTasks(t);
        setAllChunks(ch);
        const preferred = resolveActiveCourse(c);
        if (preferred) setSelectedCourseId(preferred.id);
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load challenges',
          description: err instanceof Error ? err.message : 'IndexedDB read error.',
          variant: 'warning',
        });
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [profile?.id, pushToast, refreshProfile]);

  const activeCourse =
    courses.find((c) => c.id === selectedCourseId) ??
    resolveActiveCourse(courses);

  const cards = useMemo<FlashcardItem[]>(() => {
    if (activeCourse?.id === CHEMISTRY_COURSE_ID) {
      return Object.values(CHEMISTRY_QUESTIONS).map((q) => ({
        id: q.id,
        taskId: q.taskId,
        prompt: q.prompt,
        answer: q.sampleAnswer,
        tag: q.sourceReferences.join(', '),
      }));
    }
    if (activeCourse?.id === PYTHON_COURSE_ID) {
      return Object.values(PYTHON_QUESTIONS).map((q) => ({
        id: q.id,
        taskId: q.taskId,
        prompt: q.prompt,
        answer: q.sampleAnswer,
        tag: q.sourceReferences.join(', '),
      }));
    }

    const scopedTasks = activeCourse
      ? allTasks.filter((t) => t.courseId === activeCourse.id)
      : allTasks;
    const scopedChunks = activeCourse
      ? allChunks.filter((c) => c.courseId === activeCourse.id)
      : allChunks;

    const list: FlashcardItem[] = [];
    scopedTasks.forEach((t, idx) => {
      const matchingChunk =
        scopedChunks.find(
          (c) => t.sourceRefs.includes(c.id) || t.sourceRefs.includes(c.sourceCode)
        ) ?? (scopedChunks.length > 0 ? scopedChunks[idx % scopedChunks.length] : undefined);
      const generated = craftOrderedAiStyleQuestionsLocally(
        matchingChunk?.excerpt || `${t.title}. ${t.objective}`,
        t.title,
        2
      );
      if (generated.length > 0) {
        generated.forEach((gq, gIdx) => {
          list.push({
            id: `FC-${t.id}-${gIdx}`,
            taskId: t.id,
            prompt: gq.question,
            answer: `${gq.hint}\n\nConcept Summary: ${matchingChunk?.excerpt ?? t.objective}`,
            tag: `${t.chapterTitle} • ${gq.topic}`,
          });
        });
      } else {
        list.push({
          id: `FC-${t.id}`,
          taskId: t.id,
          prompt: `Explain the core principles of ${t.title} with one example.`,
          answer: t.objective || t.completionEvidence,
          tag: t.chapterTitle,
        });
      }
    });

    if (list.length > 0) return list;
    return [
      {
        id: 'FC-EMPTY',
        taskId: 'next',
        prompt: 'Upload a syllabus or create a course plan to generate course-specific flashcards.',
        answer: 'Open Dashboard or My Courses to upload your chapters or PDF.',
        tag: activeCourse?.title || 'Study Deck',
      },
    ];
  }, [activeCourse, allChunks, allTasks]);

  const safeIdx = cardIdx % cards.length;
  const currentCard = cards[safeIdx];
  const recalledInDeckCount = cards.filter((c) => masteredIds.has(c.id)).length;
  const scopedTasksForCourse = activeCourse
    ? allTasks.filter((t) => t.courseId === activeCourse.id)
    : allTasks;
  const bossTask =
    scopedTasksForCourse.find((t) => t.isBossChallenge && t.status !== 'completed') ??
    scopedTasksForCourse.find((t) => t.isBossChallenge) ??
    scopedTasksForCourse[scopedTasksForCourse.length - 1] ??
    null;
  const bossIndex = bossTask ? scopedTasksForCourse.findIndex((t) => t.id === bossTask.id) : -1;
  const priorBossTasks = bossIndex > 0 ? scopedTasksForCourse.slice(0, bossIndex) : [];
  const bossLocked = Boolean(
    bossTask &&
      bossTask.status !== 'completed' &&
      priorBossTasks.some((t) => t.status !== 'completed')
  );

  const ownerId = profile?.id || GUEST_OWNER_ID;
  const effectiveDateKey = todayDateKey || '1970-01-01';
  const challenges = getDailyChallengeProgress({
    profile,
    rewards,
    sessions,
    todayDateKey: effectiveDateKey,
  });
  const claimedKeySet = useMemo(() => new Set(rewards.map((r) => r.rewardKey)), [rewards]);
  const hasUnclaimedCompleted = challenges.some(
    (c) => c.completed && !claimedKeySet.has(buildRewardKey(ownerId, c.id, 'challenge', effectiveDateKey))
  );

  const handleClaimChallenges = async () => {
    if (claimingCoins) return;
    setClaimingCoins(true);
    try {
      const res = await claimCompletedDailyChallenges(ownerId, effectiveDateKey);
      const updatedRewards = await db.rewardLedger.where('ownerId').equals(ownerId).toArray();
      setRewards(updatedRewards);
      await refreshProfile();
      if (res.coinsAwarded > 0) {
        pushToast({
          title: `Claimed +${res.coinsAwarded} coins!`,
          description: res.claimedTitles.join(', '),
          variant: 'xp',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Could not claim quest coins',
        description: err instanceof Error ? err.message : 'Claim failed.',
        variant: 'warning',
      });
    } finally {
      setClaimingCoins(false);
    }
  };

  const markGotIt = () => {
    setMasteredIds((prev) => {
      const next = new Set(prev);
      next.add(currentCard.id);
      return next;
    });
    setFlipped(false);
    setCardIdx((i) => (i + 1) % cards.length);
    pushToast({ title: 'Flashcard marked recalled!', variant: 'success' });
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E3B341]">
              <Sparkles className="w-3.5 h-3.5" />
              Flashcards, Daily Quests &amp; Boss Battles
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Challenges &amp; Flashcard Revision
            </h1>
            {activeCourse && (
              <p className="text-xs text-[#8A8F98] mt-0.5">
                Active Deck: <strong className="text-[#D0D6E0]">{activeCourse.title}</strong>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {courses.length > 1 && (
              <select
                aria-label="Flashcard course selector"
                value={activeCourse?.id ?? ''}
                onChange={(e) => {
                  setSelectedCourseId(e.target.value);
                  setSavedActiveCourseId(e.target.value);
                  setCardIdx(0);
                  setFlipped(false);
                }}
                style={{ colorScheme: 'dark' }}
                className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-2.5 py-1.5 text-xs text-[#F7F8F8] max-w-[220px]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            )}
            <span className="text-xs px-3 py-1 rounded-full bg-[#141516] border border-[#23252A] text-[#27A644] font-timer">
              {recalledInDeckCount}/{cards.length} recalled this round
            </span>
          </div>
        </header>

        {/* Daily Quests */}
        <div className="space-y-3">
          {hasUnclaimedCompleted && (
            <div className="flex justify-end">
              <Button size="sm" variant="gold" disabled={claimingCoins} onClick={handleClaimChallenges}>
                {claimingCoins ? 'Claiming...' : 'Claim Completed Daily Quest Coins'}
              </Button>
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-4">
            {challenges.map((c) => {
              const claimed = claimedKeySet.has(buildRewardKey(ownerId, c.id, 'challenge', effectiveDateKey));
              return (
                <div
                  key={c.id}
                  className={`rounded-[12px] border p-4 space-y-2 ${
                    c.completed
                      ? 'bg-[#0F1011] border-[#27A644]/45'
                      : 'bg-[#0F1011] border-[#23252A]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-timer font-semibold text-[#E3B341]">
                      +{c.coinReward} coins {claimed ? '• Claimed' : ''}
                    </span>
                    <span className={c.completed ? 'text-[#27A644]' : 'text-[#8A8F98]'}>
                      {c.current}/{c.target} {c.unit}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[#F7F8F8]">{c.title}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Interactive Flashcard Deck */}
        <section className="rounded-[14px] bg-[#0F1011] border border-[#23252A] p-6 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#8A8F98]">
            <span>
              Flashcard {safeIdx + 1} of {cards.length} • {currentCard.tag || currentCard.id}
            </span>
            <span>Tap card to flip</span>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="w-full min-h-[200px] rounded-[12px] bg-[#0F1011] border border-[#23252A] hover:border-[#D0D6E0]/50 p-6 text-left flex flex-col justify-between transition cursor-pointer"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D0D6E0]">
              {flipped ? 'Verified Concept & Hints' : 'Recall Prompt'}
            </span>
            <p className="text-base sm:text-lg font-medium text-[#F7F8F8] whitespace-pre-wrap my-3">
              {flipped ? currentCard.answer : currentCard.prompt}
            </p>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
              <RotateCw className="w-3.5 h-3.5" />
              Click to {flipped ? 'see prompt' : 'reveal answer'}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setFlipped(false);
                setCardIdx((i) => (i - 1 + cards.length) % cards.length);
              }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Previous
            </Button>

            <div className="flex items-center gap-2">
              {currentCard.id !== 'FC-EMPTY' ? (
                <>
                  <Button variant="secondary" size="sm" onClick={markGotIt}>
                    <Check className="w-3.5 h-3.5 text-[#27A644]" />
                    Got It
                  </Button>
                  <Link href={`/recall/${currentCard.taskId}`}>
                    <Button variant="mint" size="sm">
                      Take Oral/Written Check
                    </Button>
                  </Link>
                </>
              ) : (
                <Link href="/plan">
                  <Button variant="mint" size="sm">
                    Create Course Plan
                  </Button>
                </Link>
              )}
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setFlipped(false);
                setCardIdx((i) => (i + 1) % cards.length);
              }}
            >
              Next
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </section>

        {/* Course-Scoped Chapter Boss Battle Card */}
        {bossTask && (
          <section className="rounded-[14px] bg-[#0F1011] border border-[#E3B341]/45 p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 font-game text-xs font-bold text-[#E3B341]">
                <Swords className="w-4 h-4" />
                CHAPTER BOSS BATTLE
              </span>
              <h2 className="font-heading text-lg font-semibold text-[#F7F8F8]">
                {bossTask.title}
              </h2>
              <p className="text-xs text-[#8A8F98]">
                {bossLocked
                  ? 'Locked until all earlier chapters in this course are completed.'
                  : 'Prove concept mastery without hints to earn verified XP and advance your roadmap.'}
              </p>
            </div>
            {bossLocked ? (
              <Link href="/roadmap">
                <Button variant="secondary">
                  <Lock className="w-3.5 h-3.5" />
                  Unlock on Roadmap
                </Button>
              </Link>
            ) : (
              <Link href={`/recall/${bossTask.id}`}>
                <Button variant="gold">
                  {bossTask.status === 'completed' ? 'Review Boss Recall' : 'Enter Boss Recall'}
                </Button>
              </Link>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
