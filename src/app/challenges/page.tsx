'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Swords, RotateCw, ArrowLeft, ArrowRight, Sparkles, Check } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { PYTHON_QUESTIONS } from '@/fixtures/python';
import { db, seedChemistryDemo } from '@/lib/local/db';
import { getDailyChallengeProgress } from '@/features/game/streaks';
import { useApp } from '@/components/providers/AppProvider';
import type { RewardLedgerEntry, StudySessionRecord, StudyTask } from '@/lib/contracts/entities';

export default function ChallengesPage() {
  const { profile, pushToast } = useApp();
  const [flipped, setFlipped] = useState(false);
  const [cardIdx, setCardIdx] = useState(0);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());
  const [rewards, setRewards] = useState<RewardLedgerEntry[]>([]);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [customTasks, setCustomTasks] = useState<StudyTask[]>([]);

  const baseCards = [...Object.values(CHEMISTRY_QUESTIONS), ...Object.values(PYTHON_QUESTIONS)].map((q) => ({
    id: q.id,
    taskId: q.taskId,
    prompt: q.prompt,
    answer: q.sampleAnswer,
    tag: q.sourceReferences.join(', '),
  }));

  const dynamicCards = customTasks
    .filter((t) => !baseCards.some((b) => b.taskId === t.id))
    .map((t) => ({
      id: `CARD-${t.id}`,
      taskId: t.id,
      prompt: `${t.title}: ${t.objective}`,
      answer: `Target evidence: ${t.completionEvidence}`,
      tag: t.chapterTitle,
    }));

  const cards = [...baseCards, ...dynamicCards];
  const currentCard = cards[cardIdx % cards.length];

  useEffect(() => {
    async function load() {
      await seedChemistryDemo();
      const [r, s, t] = await Promise.all([
        db.rewardLedger.toArray(),
        db.sessions.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
      ]);
      setRewards(r);
      setSessions(s);
      setCustomTasks(t);
    }
    load();
  }, []);

  const challenges = getDailyChallengeProgress({ profile, rewards, sessions });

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
          </div>
          <span className="text-xs px-3 py-1 rounded-full bg-[#141516] border border-[#23252A] text-[#3FB950] font-timer">
            {masteredIds.size}/{cards.length} recalled this round
          </span>
        </header>

        {/* Daily Quests */}
        <div className="grid sm:grid-cols-3 gap-4">
          {challenges.map((c) => (
            <div
              key={c.id}
              className={`rounded-[12px] border p-4 space-y-2 ${
                c.completed
                  ? 'bg-[#0D1117] border-[#3FB950]/45'
                  : 'bg-[#0F1011] border-[#23252A]'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-timer font-semibold text-[#E3B341]">+{c.coinReward} coins</span>
                <span className={c.completed ? 'text-[#3FB950]' : 'text-[#8A8F98]'}>
                  {c.current}/{c.target} {c.unit}
                </span>
              </div>
              <p className="text-sm font-medium text-[#F7F8F8]">{c.title}</p>
            </div>
          ))}
        </div>

        {/* Interactive Flashcard Deck */}
        <section className="rounded-[14px] bg-[#0F1011] border border-[#23252A] p-6 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#8A8F98]">
            <span>
              Flashcard {cardIdx + 1} of {cards.length} • {currentCard.tag || currentCard.id}
            </span>
            <span>Tap card to flip</span>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="w-full min-h-[200px] rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#8DD6FF]/50 p-6 text-left flex flex-col justify-between transition"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8DD6FF]">
              {flipped ? 'Verified Answer & Source' : 'Recall Prompt'}
            </span>
            <p className="text-base sm:text-lg font-medium text-[#F0F6FC] whitespace-pre-wrap my-3">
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
              <Button variant="secondary" size="sm" onClick={markGotIt}>
                <Check className="w-3.5 h-3.5 text-[#3FB950]" />
                Got It
              </Button>
              <Link href={`/recall/${currentCard.taskId}`}>
                <Button variant="mint" size="sm">
                  Take Oral/Written Check
                </Button>
              </Link>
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

        {/* Boss Battle Card */}
        <section className="rounded-[14px] bg-[#0D1117] border border-[#E3B341]/45 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 font-game text-xs font-bold text-[#E3B341]">
              <Swords className="w-4 h-4" />
              CHAPTER BOSS BATTLE
            </span>
            <h2 className="font-heading text-lg font-semibold text-[#F0F6FC]">
              Coordination Compounds • Ligands &amp; Classification
            </h2>
            <p className="text-xs text-[#9198A1]">
              Prove concept mastery without hints to earn verified XP and advance your roadmap.
            </p>
          </div>
          <Link href="/recall/task-cc-04">
            <Button variant="gold">Enter Boss Recall</Button>
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
