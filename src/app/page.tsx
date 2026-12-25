'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Play,
  SlidersHorizontal,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  UserCheck,
  Users,
  CalendarClock,
  Trophy,
  Video,
  Cpu,
  Clock,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { useSmoothScroll } from '@/components/providers/SmoothScrollProvider';
import { db, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { sfx } from '@/features/miko/sfx';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ScrollReveal } from '@/components/ui/ScrollReveal';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { SprintDock } from '@/components/study/SprintDock';
import {
  clearSprintState,
  clampFocusMinutes,
  FOCUS_DURATION_PRESETS,
  formatClock,
  getAutoBreakMinutes,
  getDefaultSprintState,
  loadSprintState,
  MAX_FOCUS_MINUTES,
  MIN_FOCUS_MINUTES,
  saveSprintState,
  SPRINT_TOPIC_PRESETS,
  type Day1SprintState,
} from '@/features/session/day1Sprint';
import { createSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/browser';
import type { MikoAnimationState } from '@/lib/contracts/entities';

const LazyMikoCanvas = dynamic(() => import('@/components/miko/MikoCanvas').then((m) => m.MikoCanvas), {
  ssr: false,
  loading: () => <StaticMiko state="greeting" size={240} />,
});

const HERO_MODES: Array<{
  id: string;
  label: string;
  state: MikoAnimationState;
  line: string;
  badge: string;
}> = [
  {
    id: 'focus',
    label: 'Co-Study',
    state: 'greeting',
    line: '"Pick one achievable focus block. I will watch the clock and pair your break automatically."',
    badge: 'Focus Engine Ready',
  },
  {
    id: 'voice',
    label: 'Live Voice',
    state: 'listening',
    line: '"Ask me aloud anytime — say Hey MIKO or Can you hear me? and I answer right back."',
    badge: 'Saaras v4 + Bulbul v4 Flash',
  },
  {
    id: 'room',
    label: 'Discord Cams',
    state: 'speaking',
    line: '"Hop into a shared video room, drop your syllabus, and let us prep together before exam day."',
    badge: 'Multi-Tab WebRTC + Chat',
  },
  {
    id: 'reward',
    label: 'Mastery XP',
    state: 'celebrating',
    line: '"Prove recall with real citations to earn XP, coins, spaced reviews, and custom visors!"',
    badge: 'Verified +30 XP Flow',
  },
];

export default function WelcomePage() {
  const router = useRouter();
  const { profile, capabilities, pushToast } = useApp();
  const { scrollTo } = useSmoothScroll();
  const [resumableTaskId, setResumableTaskId] = useState<string | null>(null);
  const [resumableTitle, setResumableTitle] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [startingChem, setStartingChem] = useState(false);
  const [heroModeIdx, setHeroModeIdx] = useState(0);
  const [navError, setNavError] = useState<string | null>(null);

  // Day 1 Sprint Launcher & Live Dock (SSR-safe localStorage persistence)
  const [sprint, setSprint] = useState<Day1SprintState>(getDefaultSprintState);
  const [sprintHydrated, setSprintHydrated] = useState(false);
  const [customMinutesInput, setCustomMinutesInput] = useState('25');

  useEffect(() => {
    const loaded = loadSprintState();
    queueMicrotask(() => {
      setSprint(loaded);
      setCustomMinutesInput(String(loaded.selectedFocusMinutes));
      setSprintHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!sprintHydrated) return;
    saveSprintState(sprint);
  }, [sprint, sprintHydrated]);

  useEffect(() => {
    if (!sprintHydrated || sprint.runState !== 'running') return;

    const timer = window.setInterval(() => {
      setSprint((prev) => {
        if (prev.runState !== 'running') return prev;
        if (prev.secondsLeft > 1) {
          return { ...prev, secondsLeft: prev.secondsLeft - 1 };
        }

        // Phase hit 00:00 -> automatic transition
        if (prev.phase === 'focus') {
          const earnedXp = prev.awardedCurrentBlock ? 0 : 20;
          const nextStreak = prev.awardedCurrentBlock ? prev.streak : prev.streak + 1;
          sfx.play('break');
          pushToast({
            title: `Focus complete! +${earnedXp} XP`,
            description: prev.autoStartBreak
              ? `Starting ${prev.autoBreakMinutes}m break automatically.`
              : `${prev.autoBreakMinutes}m break is ready when you are.`,
            variant: 'xp',
          });
          return {
            ...prev,
            phase: 'break',
            runState: prev.autoStartBreak ? 'running' : 'paused',
            secondsLeft: prev.autoBreakMinutes * 60,
            xp: prev.xp + earnedXp,
            streak: nextStreak,
            awardedCurrentBlock: true,
          };
        }

        if (prev.phase === 'break') {
          sfx.play('complete');
          pushToast({
            title: 'Break finished!',
            description: 'Start your next focus block or run a quick recall check.',
            variant: 'success',
          });
          return {
            ...prev,
            phase: 'completed',
            runState: 'idle',
            secondsLeft: 0,
          };
        }

        return prev;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [sprintHydrated, sprint.runState, pushToast]);

  useEffect(() => {
    async function checkResumable() {
      const activeSessions = await db.sessions
        .where('state')
        .anyOf(['ready', 'focusing', 'checking', 'paused', 'break', 'recall'])
        .toArray();
      if (activeSessions.length > 0) {
        const latest = activeSessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        const task = await db.tasks.get(latest.taskId);
        if (task) {
          setResumableTaskId(task.id);
          setResumableTitle(task.title);
          return;
        }
      }
      const inProgTasks = await db.tasks.where('status').equals('in_progress').toArray();
      if (inProgTasks.length > 0) {
        setResumableTaskId(inProgTasks[0].id);
        setResumableTitle(inProgTasks[0].title);
      }
    }
    checkResumable().catch(() => undefined);
  }, []);

  const applyFocusDuration = (rawMinutes: number) => {
    const minutes = clampFocusMinutes(rawMinutes);
    const autoBreak = getAutoBreakMinutes(minutes);
    setCustomMinutesInput(String(minutes));
    setSprint((prev) => ({
      ...prev,
      selectedFocusMinutes: minutes,
      autoBreakMinutes: autoBreak,
      secondsLeft:
        prev.phase === 'focus' && prev.runState === 'idle'
          ? minutes * 60
          : prev.secondsLeft,
    }));
  };

  const handleStartFromHero = () => {
    sfx.unlock();
    sfx.play('start');
    setSprint((prev) => {
      if (prev.phase === 'completed' || (prev.phase === 'focus' && prev.runState === 'idle')) {
        return {
          ...prev,
          phase: 'focus',
          runState: 'running',
          secondsLeft: prev.selectedFocusMinutes * 60,
          awardedCurrentBlock: false,
        };
      }
      return { ...prev, runState: 'running' };
    });
    scrollTo('#study-dock', { offset: -76 });
  };

  const handleDockStart = () => {
    sfx.unlock();
    sfx.play('start');
    setSprint((prev) => {
      if (prev.phase === 'completed') {
        return {
          ...prev,
          phase: 'focus',
          runState: 'running',
          secondsLeft: prev.selectedFocusMinutes * 60,
          awardedCurrentBlock: false,
        };
      }
      return { ...prev, runState: 'running' };
    });
  };

  const handleDockPause = () => {
    sfx.unlock();
    sfx.play('pause');
    setSprint((prev) => (prev.runState === 'running' ? { ...prev, runState: 'paused' } : prev));
  };

  const handleDockAddFive = () => {
    sfx.unlock();
    sfx.play('click');
    setSprint((prev) => {
      if (prev.phase === 'completed') return prev;
      return { ...prev, secondsLeft: prev.secondsLeft + 5 * 60 };
    });
  };

  const handleDockSkipBreak = () => {
    sfx.unlock();
    sfx.play('click');
    setSprint((prev) => {
      if (prev.phase !== 'break') return prev;
      return {
        ...prev,
        phase: 'completed',
        runState: 'idle',
        secondsLeft: 0,
      };
    });
    pushToast({
      title: 'Break skipped',
      description: 'Ready for your next focus block or recall check.',
      variant: 'info',
    });
  };

  const handleDockDone = () => {
    sfx.unlock();
    sfx.play('complete');
    setSprint((prev) => {
      if (prev.phase === 'completed') return prev;
      if (prev.phase === 'focus') {
        const earnedXp = prev.awardedCurrentBlock ? 0 : 20;
        const nextStreak = prev.awardedCurrentBlock ? prev.streak : prev.streak + 1;
        pushToast({
          title: earnedXp > 0 ? `Focus block done! +${earnedXp} XP` : 'Focus block done!',
          description: prev.autoStartBreak
            ? `Starting ${prev.autoBreakMinutes}m break automatically.`
            : `${prev.autoBreakMinutes}m break ready.`,
          variant: 'xp',
        });
        return {
          ...prev,
          phase: 'break',
          runState: prev.autoStartBreak ? 'running' : 'paused',
          secondsLeft: prev.autoBreakMinutes * 60,
          xp: prev.xp + earnedXp,
          streak: nextStreak,
          awardedCurrentBlock: true,
        };
      }
      return {
        ...prev,
        phase: 'completed',
        runState: 'idle',
        secondsLeft: 0,
      };
    });
  };

  const handleStartNextBlock = () => {
    sfx.unlock();
    sfx.play('start');
    setSprint((prev) => ({
      ...prev,
      phase: 'focus',
      runState: 'running',
      secondsLeft: prev.selectedFocusMinutes * 60,
      awardedCurrentBlock: false,
    }));
  };

  const handleResetDemo = () => {
    sfx.unlock();
    sfx.play('click');
    clearSprintState();
    const fresh = getDefaultSprintState();
    setSprint(fresh);
    setCustomMinutesInput(String(fresh.selectedFocusMinutes));
    pushToast({
      title: 'Demo reset',
      description: 'Timer, topic, micro-goal, XP, and streak restored to defaults.',
      variant: 'info',
    });
  };

  const handleTryChemistry = async () => {
    sfx.unlock();
    sfx.play('start');
    setNavError(null);
    setStartingChem(true);
    try {
      await seedChemistryDemo().catch((err) => {
        console.error('Demo seed warning:', err);
      });
      router.push('/today');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open Today workspace';
      setNavError(msg);
      pushToast({ title: 'Navigation issue', description: msg, variant: 'warning' });
    } finally {
      setStartingChem(false);
    }
  };

  const handleTryPython = async () => {
    sfx.unlock();
    sfx.play('click');
    setNavError(null);
    try {
      await seedPythonTemplate().catch(() => undefined);
      pushToast({
        title: 'Python Functions template added',
        description: 'Predict return values & test your explanation safely.',
        variant: 'success',
      });
      router.push('/today');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open Python template';
      setNavError(msg);
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseBrowserConfigured()) {
      setAuthStatus('Cloud sign-in is disabled (no Supabase config). Guest mode works 100% locally!');
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithOtp({
      email: emailInput.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setAuthStatus(
      error
        ? error.message
        : 'Check your email for the magic login link! Your local progress stays safe.'
    );
  };

  const activeHeroMode = HERO_MODES[heroModeIdx];

  return (
    <div className="relative min-h-screen bg-[#08090A] text-[#F7F8F8] flex flex-col overflow-x-hidden">
      {/* Architectural Linear Grid + Horizon Ambient Light (Zero Blobs) */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 75% 48% at 50% -6%, rgba(63,185,80,0.09), transparent 70%), radial-gradient(ellipse 45% 40% at 82% 24%, rgba(141,214,255,0.07), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 64px 64px, 64px 64px',
        }}
      />

      {/* Sticky Top Glass Navigation Bar */}
      <header className="sticky top-0 z-30 w-full backdrop-blur-xl bg-[#08090A]/80 border-b border-white/[0.07]">
        <div className="w-full max-w-6xl mx-auto px-4 md:px-6 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <Image src="/icons/doit-mark.svg" alt="DOIT AI" width={28} height={28} className="w-7 h-7 rounded-[7px]" />
            <div className="flex items-baseline gap-2.5">
              <span className="font-heading font-semibold text-[15px] tracking-tight text-[#F7F8F8]">
                DOIT AI
              </span>
              <span className="text-[11px] text-[#8A8F98] hidden sm:inline">
                Stop planning, start doing.
              </span>
            </div>
          </div>

          <nav className="hidden lg:flex items-center gap-1 text-xs text-[#8A8F98]">
            {[
              { href: '/today', label: 'Focus Hub' },
              { href: '/plan', label: 'Syllabus → Plan' },
              { href: '/rooms', label: 'Discord Study Rooms' },
              { href: '/tutor', label: 'AI Tutor' },
              { href: '/calendar', label: 'Exam Timetable' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="px-2.5 py-1.5 rounded-[7px] hover:bg-white/[0.05] hover:text-[#F7F8F8] transition"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${
                capabilities.liveSarvamReady
                  ? 'bg-[#238636]/18 text-[#3FB950] border-[#3FB950]/40'
                  : 'bg-[#0F1011] text-[#8A8F98] border-[#23252A]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  capabilities.liveSarvamReady ? 'bg-[#3FB950] animate-pulse' : 'bg-[#8A8F98]'
                }`}
              />
              {capabilities.liveSarvamReady ? 'Live Sarvam Ready' : 'Practice Demo Mode'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => setAuthDialogOpen(true)}>
              <UserCheck className="w-3.5 h-3.5" />
              {profile?.isGuest === false ? profile.displayName : 'Guest / Sign in'}
            </Button>
          </div>
        </div>
      </header>

      {/* Borderless Flagship Hero Stage */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-8 pb-14 sm:pt-10 sm:pb-16 flex flex-col justify-between gap-8">
        <section className="grid lg:grid-cols-[1.18fr_0.82fr] gap-8 lg:gap-10 items-center">
          {/* Left Hero Copy & Single Sprint Launcher */}
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141516]/90 border border-[#23252A] text-[11px] font-medium text-[#8DD6FF]">
              <Sparkles className="w-3.5 h-3.5 text-[#3FB950]" />
              <span>Stop planning, start doing • Auto-paired breaks</span>
            </div>

            <div className="space-y-3 hero-parallax-subtle">
              <h1 className="font-heading text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-[-0.035em] text-[#F7F8F8] leading-[1.04]">
                What will you <span className="text-[#3FB950]">finish today?</span>
              </h1>
              <p className="text-base sm:text-[17px] text-[#94A3B8] max-w-xl leading-relaxed">
                Pick one topic, choose your study block, and start immediately. MIKO pairs your break automatically and saves your progress locally.
              </p>
            </div>

            {/* Single Hero Sprint Launcher */}
            <div
              data-testid="sprint-launcher"
              className="rounded-[14px] bg-[#0D1117]/95 border border-[#30363D] p-4 sm:p-5 space-y-4 shadow-2xl"
            >
              {/* Topic / note input */}
              <div className="space-y-2">
                <label htmlFor="sprint-topic-input" className="block text-[11px] font-medium text-[#9198A1]">
                  What are you studying right now?
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="sprint-topic-input"
                    type="text"
                    value={sprint.topic}
                    onChange={(e) => setSprint((prev) => ({ ...prev, topic: e.target.value }))}
                    placeholder="e.g., Chemistry: Mole Concept or paste a quick note..."
                    className="flex-1 rounded-[8px] bg-[#08090A] border border-[#23252A] focus:border-[#3FB950]/60 focus:outline-none px-3.5 py-2.5 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
                  />
                  <Button
                    variant="mint"
                    size="md"
                    onClick={handleStartFromHero}
                    data-testid="launch-sprint-btn"
                    className="shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {sprint.runState === 'running' ? 'Focus Running' : 'Start Block'}
                  </Button>
                </div>

                {/* Preset Topic Chips */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {SPRINT_TOPIC_PRESETS.map((preset) => {
                    const active = sprint.topic === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          sfx.unlock();
                          sfx.play('click');
                          setSprint((prev) => ({ ...prev, topic: preset }));
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                          active
                            ? 'bg-[#238636]/20 text-[#3FB950] border-[#3FB950]/50'
                            : 'bg-[#141516] text-[#9198A1] border-[#23252A] hover:text-[#F7F8F8] hover:border-[#30363D]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Duration Selector + Paired Break Readout */}
              <div className="space-y-2 border-t border-[#21262D] pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9198A1]">
                    <Clock className="w-3.5 h-3.5 text-[#8DD6FF]" />
                    Study block duration
                  </span>
                  <span
                    data-testid="paired-break-readout"
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#161B22] border border-[#30363D] text-[11px] font-semibold font-timer tabular-nums text-[#8DD6FF]"
                  >
                    {sprint.selectedFocusMinutes}m focus + {sprint.autoBreakMinutes}m break
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {FOCUS_DURATION_PRESETS.map((mins) => {
                    const selected = sprint.selectedFocusMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          sfx.unlock();
                          sfx.play('click');
                          applyFocusDuration(mins);
                        }}
                        className={`px-3 py-1.5 rounded-[8px] text-xs font-timer tabular-nums font-semibold border transition cursor-pointer ${
                          selected
                            ? 'bg-[#161B22] text-[#3FB950] border-[#3FB950]/60'
                            : 'bg-[#08090A] text-[#9198A1] border-[#23252A] hover:text-[#F7F8F8] hover:border-[#30363D]'
                        }`}
                      >
                        {mins}m
                      </button>
                    );
                  })}

                  <label className="inline-flex items-center gap-1.5 pl-1 text-xs text-[#8A8F98]">
                    <span>Custom</span>
                    <input
                      type="number"
                      aria-label="Custom focus minutes"
                      min={MIN_FOCUS_MINUTES}
                      max={MAX_FOCUS_MINUTES}
                      value={customMinutesInput}
                      onChange={(e) => {
                        setCustomMinutesInput(e.target.value);
                        const num = Number(e.target.value);
                        if (Number.isFinite(num) && num >= MIN_FOCUS_MINUTES && num <= MAX_FOCUS_MINUTES) {
                          const clamped = clampFocusMinutes(num);
                          const autoBreak = getAutoBreakMinutes(clamped);
                          setSprint((prev) => ({
                            ...prev,
                            selectedFocusMinutes: clamped,
                            autoBreakMinutes: autoBreak,
                            secondsLeft:
                              prev.phase === 'focus' && prev.runState === 'idle'
                                ? clamped * 60
                                : prev.secondsLeft,
                          }));
                        }
                      }}
                      onBlur={() => applyFocusDuration(Number(customMinutesInput))}
                      className="w-16 rounded-[8px] bg-[#08090A] border border-[#23252A] focus:border-[#3FB950]/60 focus:outline-none px-2 py-1 text-xs font-timer tabular-nums text-[#F7F8F8] text-center"
                    />
                    <span className="text-[11px] text-[#62666D]">m (5–120)</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Subtle Secondary Links (Execution First, Plan Demoted) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#8A8F98]">
              {navError && (
                <p className="w-full text-xs text-[#FF7B72]">
                  {navError} — <Link href="/today" className="underline text-[#8DD6FF]">Open /today directly</Link>
                </p>
              )}

              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1.5 text-[#9AA5FF] hover:text-[#C4CCFF] underline underline-offset-4 decoration-[#5E6AD2]/60 font-medium transition"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Create my plan
              </Link>

              <span className="text-[#23252A]">•</span>

              <button
                type="button"
                onClick={handleTryChemistry}
                disabled={startingChem}
                data-testid="try-chemistry-btn"
                className="inline-flex items-center gap-1.5 text-[#3FB950] hover:text-[#56D364] font-medium transition cursor-pointer disabled:opacity-60"
              >
                {startingChem ? 'Opening...' : 'Try Chemistry'}
              </button>

              <span className="text-[#23252A]">•</span>

              <button
                type="button"
                onClick={handleTryPython}
                className="inline-flex items-center gap-1.5 text-[#8DD6FF] hover:text-[#B8E6FF] font-medium transition cursor-pointer"
              >
                Try Python demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <span className="text-[#23252A]">•</span>

              <Link
                href="/rooms"
                className="inline-flex items-center gap-1.5 text-[#9198A1] hover:text-[#F7F8F8] transition"
              >
                <Users className="w-3.5 h-3.5" />
                Study Rooms
              </Link>

              {resumableTaskId && (
                <>
                  <span className="text-[#23252A]">•</span>
                  <Link
                    href={`/study/${resumableTaskId}`}
                    className="inline-flex items-center gap-1 text-[#3FB950] hover:text-[#56D364] transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                  </Link>
                </>
              )}
            </div>

            {/* Interactive MIKO Mode Switcher (Direct Preview on Landing) */}
            <div className="pt-1">
              <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1.5 p-1 rounded-[10px] bg-[#0F1011] border border-[#23252A]">
                {HERO_MODES.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      sfx.unlock();
                      sfx.play('click');
                      setHeroModeIdx(idx);
                    }}
                    className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition cursor-pointer ${
                      heroModeIdx === idx
                        ? 'bg-[#161B22] text-[#F7F8F8] border border-[#30363D]'
                        : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Stage: Floating 3D MIKO + Crisp Live Workspace Telemetry */}
          <div className="relative flex flex-col items-center justify-center miko-scroll-anchor">
            <div
              aria-hidden
              className="pointer-events-none absolute top-4 w-64 h-64 rounded-full blur-3xl opacity-30"
              style={{
                background:
                  activeHeroMode.state === 'celebrating' || sprint.phase === 'completed'
                    ? 'radial-gradient(circle, rgba(227,179,65,0.45), transparent 70%)'
                    : 'radial-gradient(circle, rgba(63,185,80,0.42), transparent 70%)',
              }}
            />

            <div className="relative z-10 flex flex-col items-center bg-transparent">
              <LazyMikoCanvas
                state={sprint.phase === 'completed' ? 'celebrating' : activeHeroMode.state}
                visorColor={profile?.preferences.mikoColor ?? '#3FB950'}
                visorStyle={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
                accessory={profile?.preferences.mikoAccessory ?? 'none'}
                shellTheme={profile?.preferences.shellTheme}
                lowPowerMode={profile?.preferences.lowPowerMode ?? false}
                reducedMotion={profile?.preferences.reducedMotion ?? false}
                size={238}
              />
            </div>

            <div className="relative z-10 w-full max-w-md rounded-[12px] bg-[#0D1117]/95 border border-[#30363D] p-4 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between gap-2 text-[11px] border-b border-[#21262D] pb-2.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#8DD6FF]">
                  <Cpu className="w-3.5 h-3.5 text-[#3FB950]" />
                  {profile?.preferences.mikoName ?? 'MIKO'} • {activeHeroMode.label}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#161B22] border border-[#30363D] text-[10px] font-medium text-[#3FB950]">
                  {activeHeroMode.badge}
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[#E6EDF3] leading-relaxed">
                {activeHeroMode.line}
              </p>

              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="rounded-[7px] bg-[#161B22] border border-[#21262D] px-2.5 py-1.5">
                  <span className="block text-[#8A8F98] text-[10px]">Live Clock</span>
                  <span className="font-timer tabular-nums font-semibold text-[#F7F8F8]">
                    {formatClock(sprint.secondsLeft)}
                  </span>
                </div>
                <div className="rounded-[7px] bg-[#161B22] border border-[#21262D] px-2.5 py-1.5">
                  <span className="block text-[#8A8F98] text-[10px]">Break Pair</span>
                  <span className="font-timer tabular-nums font-medium text-[#8DD6FF]">
                    +{sprint.autoBreakMinutes}m
                  </span>
                </div>
                <div className="rounded-[7px] bg-[#161B22] border border-[#21262D] px-2.5 py-1.5">
                  <span className="block text-[#8A8F98] text-[10px]">Session XP</span>
                  <span className="font-timer tabular-nums font-semibold text-[#E3B341]">
                    {sprint.xp} XP
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Study Block Dock */}
        <ScrollReveal>
          <SprintDock
            sprint={sprint}
            onStart={handleDockStart}
            onPause={handleDockPause}
            onAddFive={handleDockAddFive}
            onSkipBreak={handleDockSkipBreak}
            onDone={handleDockDone}
            onToggleAutoBreak={() =>
              setSprint((prev) => ({ ...prev, autoStartBreak: !prev.autoStartBreak }))
            }
            onMicroGoalChange={(value) => setSprint((prev) => ({ ...prev, microGoal: value }))}
            onStartNextBlock={handleStartNextBlock}
            onResetDemo={handleResetDemo}
          />
        </ScrollReveal>

        {/* Bottom 4-Module Interactive Bento Strip */}
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <ScrollReveal delay={0} className="h-full">
            <Link
              href="/plan"
              className="group block h-full rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#3FB950]/55 p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-[#238636]/15 border border-[#3FB950]/30 flex items-center justify-center text-[#3FB950]">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#3FB950] transition" />
              </div>
              <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
                1. Video &amp; Syllabus → Timetable
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                Upload lectures, images, or PDFs to separate questions automatically and generate a dated exam countdown plan.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={60} className="h-full">
            <Link
              href="/study/task-ck-02"
              className="group block h-full rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#8DD6FF]/55 p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-[#58A6FF]/15 border border-[#58A6FF]/30 flex items-center justify-center text-[#8DD6FF]">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#8DD6FF] transition" />
              </div>
              <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
                2. Presence &amp; Voice Focus
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                On-device MediaPipe book vs. away detection, 3s/8s away shout alerts, SFX chimes, and white KaTeX whiteboard.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={120} className="h-full">
            <Link
              href="/rooms"
              className="group block h-full rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#5E6AD2]/65 p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-[#5E6AD2]/20 border border-[#5E6AD2]/40 flex items-center justify-center text-[#9AA5FF]">
                  <Video className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#9AA5FF] transition" />
              </div>
              <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
                3. Discord Cams &amp; AI Co-Host
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                Live peer video/audio stage, synced sprints, shared exam schedule, and MIKO listening &amp; quizzing live.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={180} className="h-full">
            <Link
              href="/rewards"
              className="group block h-full rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#E3B341]/55 p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-[#E3B341]/15 border border-[#E3B341]/30 flex items-center justify-center text-[#E3B341]">
                  <Trophy className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#E3B341] transition" />
              </div>
              <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
                4. Verified Recall &amp; Armory
              </h2>
              <p className="text-xs text-[#9198A1] leading-relaxed">
                Oral &amp; typed checks graded against exact page citations, +1d/+3d/+7d reviews, coins, and custom MIKO skins.
              </p>
            </Link>
          </ScrollReveal>
        </section>
      </main>

      <Dialog
        open={authDialogOpen}
        onClose={() => setAuthDialogOpen(false)}
        title="Guest Mode & Optional Cloud Sync"
        description="Start immediately as a local guest, or sign in when cloud sync is configured."
      >
        <div className="space-y-4">
          <div className="rounded-[10px] bg-[#141516] border border-[#23252A] p-3.5 text-xs text-[#8A8F98] leading-relaxed">
            Your guest workspace stores courses, timers, notes, XP, and rewards privately in browser IndexedDB. No account is required for the full demonstration.
          </div>

          <form onSubmit={handleMagicLink} className="space-y-3">
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Optional Email Magic Link
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="student@example.com"
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
              />
            </label>
            {authStatus && <p className="text-xs text-[#3FB950]">{authStatus}</p>}
            <div className="flex flex-wrap gap-2 justify-end">
              <Button type="button" variant="secondary" onClick={() => setAuthDialogOpen(false)}>
                Continue as Guest
              </Button>
              <Button type="submit" variant="violet">
                Send Magic Link
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </div>
  );
}
