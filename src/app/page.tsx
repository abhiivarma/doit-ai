'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Play,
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
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { sfx } from '@/features/miko/sfx';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ScrollReveal } from '@/components/ui/ScrollReveal';
import { GlassSetupWizard } from '@/components/setup/GlassSetupWizard';
import {
  InteractiveMiko,
  type MikoInteractionState,
} from '@/components/miko/InteractiveMiko';
import { SprintDock } from '@/components/study/SprintDock';
import { ConfettiCelebration } from '@/components/study/ConfettiCelebration';
import {
  getStudyBuddyReaction,
  type BuddyReaction,
} from '@/features/session/studyBuddyMessages';
import {
  clearSprintState,
  clampFocusMinutes,
  FOCUS_DURATION_PRESETS,
  formatClock,
  getAutoBreakMinutes,
  getDefaultSprintState,
  getShortDeviceLabel,
  getSprintStorageKey,
  loadSprintState,
  MAX_FOCUS_MINUTES,
  MIN_FOCUS_MINUTES,
  reconcileSprintClock,
  saveSprintState,
  SPRINT_TOPIC_PRESETS,
  type Day1SprintState,
} from '@/features/session/day1Sprint';
import { createSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/browser';
import type { MikoAnimationState } from '@/lib/contracts/entities';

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
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  const [cloudUserEmail, setCloudUserEmail] = useState<string | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [deviceShortId, setDeviceShortId] = useState<string | null>(null);
  const [startingChem, setStartingChem] = useState(false);
  const [heroModeIdx, setHeroModeIdx] = useState(0);
  const [wizardMeta, setWizardMeta] = useState<{
    step: number;
    mikoState: MikoAnimationState;
    badge: string;
    tip: string;
  } | null>(null);
  const [mikoInteraction, setMikoInteraction] = useState<{
    interaction: MikoInteractionState;
    line: string | null;
  }>({ interaction: 'idle', line: null });
  const [navError, setNavError] = useState<string | null>(null);

  // Day 1 Sprint Launcher & Live Dock (SSR-safe localStorage persistence)
  const [sprint, setSprint] = useState<Day1SprintState>(getDefaultSprintState);
  const [sprintHydrated, setSprintHydrated] = useState(false);
  const [customMinutesInput, setCustomMinutesInput] = useState('25');
  const [buddyReaction, setBuddyReaction] = useState<BuddyReaction | null>(null);
  const [confettiActive, setConfettiActive] = useState(false);
  const [partyMode, setPartyMode] = useState(false);
  const [celebrationMinutes, setCelebrationMinutes] = useState<number | null>(null);
  const [chimeMuted, setChimeMuted] = useState(false);
  const loadedStorageKeyRef = useRef<string | null>(null);
  const partyTimeoutRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<Day1SprintState['phase']>('focus');
  const prevXpRef = useRef<number>(0);
  const wasHydratedRef = useRef(false);
  const skipBreakToastRef = useRef(false);

  // Resolve an individual owner ID: Supabase account ID -> non-guest profile ID -> null (device-isolated ID)
  const sprintOwnerId =
    cloudUserId ??
    cloudUserEmail ??
    (profile && !profile.isGuest ? profile.id : null);

  const ownerLabel = cloudUserEmail
    ? `Your timer • ${cloudUserEmail.split('@')[0]}`
    : profile && !profile.isGuest
      ? `Your timer • ${profile.displayName}`
      : deviceShortId
        ? `Personal timer • Device #${deviceShortId}`
        : null;

  // Load this specific user's/device's isolated timer whenever auth/profile changes
  useEffect(() => {
    if (!authResolved) return;
    const storageKey = getSprintStorageKey(sprintOwnerId);
    const loaded = loadSprintState(sprintOwnerId);
    const shortId = getShortDeviceLabel();
    queueMicrotask(() => {
      loadedStorageKeyRef.current = storageKey;
      wasHydratedRef.current = false;
      prevPhaseRef.current = loaded.phase;
      prevXpRef.current = loaded.xp;
      setDeviceShortId(shortId);
      setSprint(loaded);
      setCustomMinutesInput(String(loaded.selectedFocusMinutes));
      setBuddyReaction(null);
      setCelebrationMinutes(null);
      setConfettiActive(false);
      setPartyMode(false);
      setSprintHydrated(true);
    });
  }, [authResolved, sprintOwnerId]);

  // Persist strictly to THIS owner's isolated key — never bleed across account switches
  useEffect(() => {
    if (!sprintHydrated || !authResolved) return;
    const currentKey = getSprintStorageKey(sprintOwnerId);
    if (loadedStorageKeyRef.current !== currentKey) return;
    saveSprintState(sprint, sprintOwnerId);
  }, [sprint, sprintHydrated, authResolved, sprintOwnerId]);

  useEffect(() => {
    if (!sprintHydrated) return;
    if (!wasHydratedRef.current) {
      wasHydratedRef.current = true;
      prevPhaseRef.current = sprint.phase;
      prevXpRef.current = sprint.xp;
      return;
    }

    const prevPhase = prevPhaseRef.current;
    const xpDelta = Math.max(0, sprint.xp - prevXpRef.current);
    prevPhaseRef.current = sprint.phase;
    prevXpRef.current = sprint.xp;

    if (prevPhase === 'focus' && sprint.phase === 'break') {
      const totalMins = sprint.selectedFocusMinutes;
      const doneReaction = getStudyBuddyReaction(totalMins * 60, totalMins * 60);
      if (!chimeMuted) {
        sfx.play('reward');
      }
      queueMicrotask(() => {
        setBuddyReaction(doneReaction);
        setCelebrationMinutes(totalMins);
        setConfettiActive(true);
        setPartyMode(true);
      });
      if (partyTimeoutRef.current) window.clearTimeout(partyTimeoutRef.current);
      partyTimeoutRef.current = window.setTimeout(() => {
        setPartyMode(false);
      }, 5200);
      pushToast({
        title: xpDelta > 0 ? `🎉 ${totalMins}/${totalMins} complete! +${xpDelta} Mastery XP` : 'Focus complete!',
        description: doneReaction.message,
        variant: 'xp',
      });
    } else if (prevPhase === 'break' && sprint.phase === 'completed') {
      if (skipBreakToastRef.current) {
        skipBreakToastRef.current = false;
      } else {
        sfx.play('complete');
        pushToast({
          title: 'Break finished!',
          description: 'Start your next focus block or run a quick recall check.',
          variant: 'success',
        });
      }
    }
  }, [sprintHydrated, sprint.phase, sprint.xp, sprint.autoStartBreak, sprint.autoBreakMinutes, sprint.selectedFocusMinutes, chimeMuted, pushToast]);

  useEffect(() => {
    if (!sprintHydrated || sprint.runState !== 'running') return;

    const timer = window.setInterval(() => {
      setSprint((prev) => {
        if (prev.runState !== 'running') return prev;
        if (typeof prev.endsAtMs === 'number') {
          return reconcileSprintClock(prev, Date.now());
        }
        if (prev.secondsLeft > 1) {
          return { ...prev, secondsLeft: prev.secondsLeft - 1 };
        }

        // Phase hit 00:00 -> automatic pure state transition
        if (prev.phase === 'focus') {
          const earnedXp = prev.awardedCurrentBlock ? 0 : prev.selectedFocusMinutes;
          const nextStreak = prev.awardedCurrentBlock ? prev.streak : prev.streak + 1;
          const breakSecs = prev.autoBreakMinutes * 60;
          return {
            ...prev,
            phase: 'break',
            runState: prev.autoStartBreak ? 'running' : 'paused',
            secondsLeft: breakSecs,
            endsAtMs: prev.autoStartBreak ? Date.now() + breakSecs * 1000 : null,
            xp: prev.xp + earnedXp,
            streak: nextStreak,
            awardedCurrentBlock: true,
          };
        }

        if (prev.phase === 'break') {
          return {
            ...prev,
            phase: 'completed',
            runState: 'idle',
            secondsLeft: 0,
            endsAtMs: null,
          };
        }

        return prev;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [sprintHydrated, sprint.runState]);

  useEffect(() => {
    if (!isSupabaseBrowserConfigured()) {
      queueMicrotask(() => setAuthResolved(true));
      return;
    }
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      queueMicrotask(() => setAuthResolved(true));
      return;
    }

    supabase.auth
      .getUser()
      .then(({ data }) => {
        setCloudUserId(data.user?.id ?? null);
        setCloudUserEmail(data.user?.email ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        setAuthResolved(true);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setCloudUserId(session?.user?.id ?? null);
      setCloudUserEmail(session?.user?.email ?? null);
      setAuthResolved(true);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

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
    const now = Date.now();
    setBuddyReaction(null);
    setCelebrationMinutes(null);
    setConfettiActive(false);
    setPartyMode(false);
    setSprint((prev) => {
      if (prev.phase === 'completed' || (prev.phase === 'focus' && prev.runState === 'idle')) {
        const secs = prev.selectedFocusMinutes * 60;
        return {
          ...prev,
          phase: 'focus',
          runState: 'running',
          secondsLeft: secs,
          endsAtMs: now + secs * 1000,
          awardedCurrentBlock: false,
        };
      }
      return {
        ...prev,
        runState: 'running',
        endsAtMs: now + prev.secondsLeft * 1000,
      };
    });
    scrollTo('#study-dock', { offset: -76 });
  };

  const handleDockStart = () => {
    sfx.unlock();
    sfx.play('start');
    const now = Date.now();
    setBuddyReaction(null);
    setCelebrationMinutes(null);
    setConfettiActive(false);
    setPartyMode(false);
    setSprint((prev) => {
      if (prev.phase === 'completed') {
        const secs = prev.selectedFocusMinutes * 60;
        return {
          ...prev,
          phase: 'focus',
          runState: 'running',
          secondsLeft: secs,
          endsAtMs: now + secs * 1000,
          awardedCurrentBlock: false,
        };
      }
      return {
        ...prev,
        runState: 'running',
        endsAtMs: now + prev.secondsLeft * 1000,
      };
    });
  };

  const handleDockStopQuit = () => {
    sfx.unlock();
    sfx.play('pause');
    const totalSeconds = Math.max(60, sprint.selectedFocusMinutes * 60);
    const elapsedSeconds = Math.max(0, totalSeconds - sprint.secondsLeft);
    const reaction = getStudyBuddyReaction(totalSeconds, elapsedSeconds);
    setBuddyReaction(reaction);
    setSprint((prev) =>
      prev.runState === 'running' ? { ...prev, runState: 'paused', endsAtMs: null } : prev
    );
  };

  const handleBuddyPrimary = () => {
    sfx.unlock();
    sfx.play('start');
    const now = Date.now();
    setBuddyReaction(null);
    setSprint((prev) => ({
      ...prev,
      phase: 'focus',
      runState: 'running',
      endsAtMs: now + prev.secondsLeft * 1000,
    }));
  };

  const handleBuddySecondary = () => {
    sfx.unlock();
    sfx.play('click');
    setBuddyReaction(null);
    setSprint((prev) => ({
      ...prev,
      phase: 'focus',
      runState: 'idle',
      secondsLeft: prev.selectedFocusMinutes * 60,
      endsAtMs: null,
      awardedCurrentBlock: false,
    }));
  };

  const handleTakeFiveMinBreak = () => {
    sfx.unlock();
    sfx.play('break');
    setConfettiActive(false);
    setPartyMode(false);
    setCelebrationMinutes(null);
    setBuddyReaction(null);
    setSprint((prev) => ({
      ...prev,
      phase: 'break',
      runState: 'running',
      secondsLeft: 5 * 60,
      endsAtMs: Date.now() + 5 * 60 * 1000,
    }));
  };

  const handleDockPause = () => {
    sfx.unlock();
    sfx.play('pause');
    setSprint((prev) =>
      prev.runState === 'running' ? { ...prev, runState: 'paused', endsAtMs: null } : prev
    );
  };

  const handleDockAddFive = () => {
    sfx.unlock();
    sfx.play('click');
    setSprint((prev) => {
      if (prev.phase === 'completed') return prev;
      const nextSeconds = prev.secondsLeft + 5 * 60;
      return {
        ...prev,
        secondsLeft: nextSeconds,
        endsAtMs: prev.runState === 'running' ? Date.now() + nextSeconds * 1000 : null,
      };
    });
  };

  const handleDockSkipBreak = () => {
    sfx.unlock();
    sfx.play('click');
    skipBreakToastRef.current = true;
    setSprint((prev) => {
      if (prev.phase !== 'break') return prev;
      return {
        ...prev,
        phase: 'completed',
        runState: 'idle',
        secondsLeft: 0,
        endsAtMs: null,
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
    setSprint((prev) => {
      if (prev.phase === 'completed') return prev;
      if (prev.phase === 'focus') {
        const earnedXp = prev.awardedCurrentBlock ? 0 : prev.selectedFocusMinutes;
        const nextStreak = prev.awardedCurrentBlock ? prev.streak : prev.streak + 1;
        const breakSecs = prev.autoBreakMinutes * 60;
        return {
          ...prev,
          phase: 'break',
          runState: prev.autoStartBreak ? 'running' : 'paused',
          secondsLeft: breakSecs,
          endsAtMs: prev.autoStartBreak ? Date.now() + breakSecs * 1000 : null,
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
        endsAtMs: null,
      };
    });
  };

  const handleStartNextBlock = () => {
    sfx.unlock();
    sfx.play('start');
    setConfettiActive(false);
    setPartyMode(false);
    setCelebrationMinutes(null);
    setBuddyReaction(null);
    setSprint((prev) => {
      const secs = prev.selectedFocusMinutes * 60;
      return {
        ...prev,
        phase: 'focus',
        runState: 'running',
        secondsLeft: secs,
        endsAtMs: Date.now() + secs * 1000,
        awardedCurrentBlock: false,
      };
    });
  };

  const handleResetDemo = () => {
    sfx.unlock();
    sfx.play('click');
    setConfettiActive(false);
    setPartyMode(false);
    setCelebrationMinutes(null);
    setBuddyReaction(null);
    clearSprintState(sprintOwnerId);
    const fresh = getDefaultSprintState();
    setSprint(fresh);
    setCustomMinutesInput(String(fresh.selectedFocusMinutes));
    pushToast({
      title: 'Personal timer reset',
      description: 'Your own timer, topic, micro-goal, XP, and streak were restored to defaults.',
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
      setSavedActiveCourseId('course-ap-chem-demo');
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
      setSavedActiveCourseId('course-python-demo');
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
    <div className="relative min-h-screen bg-[#05070C] text-[#F7F8F8] flex flex-col overflow-x-hidden">
      <ConfettiCelebration active={confettiActive} onComplete={() => setConfettiActive(false)} />
      {/* Liquid Glassmorphic Atmospheric Floor */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 60% 45% at 18% 12%, rgba(94,106,210,0.22), transparent 65%), radial-gradient(ellipse 50% 40% at 84% 18%, rgba(39,166,68,0.12), transparent 65%), radial-gradient(ellipse 55% 45% at 50% 95%, rgba(99,102,241,0.10), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.025) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 100% 100%, 64px 64px, 64px 64px',
        }}
      />

      {/* Frosted Glass Top Navigation */}
      <header className="sticky top-0 z-30 w-full backdrop-blur-2xl bg-[#070910]/65 border-b border-white/[0.09]">
        <div className="w-full max-w-6xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <Image src="/icons/doit-mark.svg" alt="DOIT AI" width={26} height={26} className="w-6.5 h-6.5 rounded-[7px]" />
            <div className="flex items-baseline gap-2.5">
              <span className="font-heading font-semibold text-sm tracking-tight text-[#F7F8F8]">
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
                className="px-2.5 py-1.5 rounded-[6px] hover:bg-[#141516] hover:text-[#F7F8F8] transition"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/rooms"
              className="inline-flex lg:hidden items-center gap-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-[7px] border bg-[#141516] hover:bg-[#191A1B] text-[#F7F8F8] border-[#23252A] min-h-[34px]"
            >
              <Users className="w-3.5 h-3.5 text-[#5E6AD2]" />
              Rooms
            </Link>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border bg-[#141516] text-[#D0D6E0] border-[#23252A]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  capabilities.liveSarvamReady ? 'bg-[#27A644]' : 'bg-[#8A8F98]'
                }`}
              />
              {capabilities.liveSarvamReady ? 'Live Sarvam Ready' : 'Practice Demo Mode'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => setAuthDialogOpen(true)}>
              <UserCheck className="w-3.5 h-3.5" />
              {cloudUserEmail
                ? cloudUserEmail.split('@')[0]
                : profile?.isGuest === false
                  ? profile.displayName
                  : 'Guest / Sign in'}
            </Button>
          </div>
        </div>
      </header>

      {/* Glassmorphic Flagship Hero Stage */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-14 sm:pt-8 sm:pb-16 flex flex-col justify-between gap-8">
        <section className="grid lg:grid-cols-[1.24fr_0.76fr] gap-8 lg:gap-10 items-start">
          {/* Left Hero Copy & 5-Step Glassmorphic Guided Setup Wizard */}
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#E2E8F0]">
              <Sparkles className="w-3.5 h-3.5 text-[#9AA5F6]" />
              <span>Stop planning, start doing • Guided Class, Syllabus &amp; Exam Setup</span>
            </div>

            <div className="space-y-2 hero-parallax-subtle">
              <h1 className="font-heading text-3xl sm:text-5xl lg:text-[48px] font-semibold tracking-[-0.035em] text-[#F7F8F8] leading-[1.06]">
                What will you <span className="text-[#94A3B8]">finish today?</span>
              </h1>
              <p className="text-sm sm:text-base text-[#94A3B8] max-w-xl leading-relaxed">
                Answer 5 quick steps below — upload or speak your syllabus, tick your lessons in order, set your exam date, and start studying immediately.
              </p>
            </div>

            <GlassSetupWizard onStepMetaChange={setWizardMeta} />

            {/* Subtle Quick-Launch Bypass Links */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#94A3B8] pt-1">
              {navError && (
                <p className="w-full text-xs text-[#FF7B72]">
                  {navError} — <Link href="/today" className="underline text-[#D0D6E0]">Open /today directly</Link>
                </p>
              )}

              <button
                type="button"
                onClick={handleTryChemistry}
                disabled={startingChem}
                data-testid="try-chemistry-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#27A644]/15 border border-[#27A644]/40 text-[#3FB950] hover:bg-[#27A644]/25 font-medium transition cursor-pointer disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {startingChem ? 'Opening...' : 'Try Chemistry'}
              </button>

              <button
                type="button"
                onClick={handleTryPython}
                className="inline-flex items-center gap-1.5 text-[#CBD5E1] hover:text-[#F7F8F8] font-medium transition cursor-pointer"
              >
                Try Python demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <Link
                href="/tutor"
                className="inline-flex items-center gap-1.5 text-[#94A3B8] hover:text-[#F7F8F8] transition"
              >
                Voice Call with MIKO
              </Link>

              <Link
                href="/rooms"
                className="inline-flex items-center gap-1.5 text-[#94A3B8] hover:text-[#F7F8F8] transition"
              >
                <Users className="w-3.5 h-3.5" />
                Study Rooms
              </Link>

              {resumableTaskId && (
                <Link
                  href={`/study/${resumableTaskId}`}
                  className="inline-flex items-center gap-1 text-[#3FB950] hover:text-white transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                </Link>
              )}
            </div>
          </div>

          {/* Right Stage: Floating 3D MIKO + Frosted Glass Telemetry Frame */}
          <div className="relative flex flex-col items-center justify-center miko-scroll-anchor lg:pt-4 space-y-3">
            <div
              aria-hidden
              className="pointer-events-none absolute top-6 w-56 h-56 rounded-full blur-3xl opacity-25"
              style={{
                background:
                  (wizardMeta?.mikoState ?? activeHeroMode.state) === 'celebrating' || sprint.phase === 'completed'
                    ? 'radial-gradient(circle, rgba(39,166,68,0.45), transparent 72%)'
                    : 'radial-gradient(circle, rgba(94,106,210,0.5), transparent 72%)',
              }}
            />

            <div className="relative z-10 flex flex-col items-center bg-transparent">
              <InteractiveMiko
                state={
                  partyMode || sprint.phase === 'completed'
                    ? 'celebrating'
                    : buddyReaction?.mood === 'playful'
                      ? 'smiling'
                      : buddyReaction?.mood === 'determined'
                        ? 'concerned'
                        : (wizardMeta?.mikoState ?? activeHeroMode.state)
                }
                visorColor={profile?.preferences.mikoColor ?? '#5E6AD2'}
                visorStyle={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
                accessory={profile?.preferences.mikoAccessory ?? 'none'}
                shellTheme={profile?.preferences.shellTheme}
                lowPowerMode={profile?.preferences.lowPowerMode ?? false}
                reducedMotion={profile?.preferences.reducedMotion ?? false}
                partyMode={partyMode}
                size={236}
                onInteractionChange={setMikoInteraction}
              />
            </div>

            <div
              className={`relative z-10 w-full max-w-md rounded-[16px] bg-[#101218]/65 backdrop-blur-2xl border shadow-[0_16px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] p-4 space-y-3 transition-colors ${
                partyMode
                  ? 'border-[#3ECF8E]/70 animate-celebrate-border'
                  : 'border-white/[0.12]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] border-b border-white/[0.08] pb-2.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F7F8F8]">
                  <Cpu className="w-3.5 h-3.5 text-[#9AA5F6]" />
                  {profile?.preferences.mikoName ?? 'MIKO'} • {wizardMeta ? 'Setup Guide' : activeHeroMode.label}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-medium text-[#E2E8F0] capitalize">
                  {partyMode
                    ? 'Party Mode!'
                    : buddyReaction
                      ? buddyReaction.mood
                      : mikoInteraction.interaction !== 'idle' && mikoInteraction.interaction !== 'tracking'
                        ? mikoInteraction.interaction
                        : (wizardMeta?.badge ?? activeHeroMode.badge)}
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[#E2E8F0] leading-relaxed">
                {buddyReaction?.message ?? mikoInteraction.line ?? wizardMeta?.tip ?? activeHeroMode.line}
              </p>

              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="rounded-[8px] bg-white/[0.04] border border-white/[0.08] px-2.5 py-1.5">
                  <span className="block text-[#94A3B8] text-[10px]">Live Clock</span>
                  <span className="font-timer tabular-nums font-semibold text-[#F7F8F8]">
                    {formatClock(sprint.secondsLeft)}
                  </span>
                </div>
                <div className="rounded-[8px] bg-white/[0.04] border border-white/[0.08] px-2.5 py-1.5">
                  <span className="block text-[#94A3B8] text-[10px]">Break Pair</span>
                  <span className="font-timer tabular-nums font-medium text-[#F7F8F8]">
                    +{sprint.autoBreakMinutes}m
                  </span>
                </div>
                <div className="rounded-[8px] bg-white/[0.04] border border-white/[0.08] px-2.5 py-1.5">
                  <span className="block text-[#94A3B8] text-[10px]">Session XP</span>
                  <span className="font-timer tabular-nums font-semibold text-[#F7F8F8]">
                    {sprint.xp} XP
                  </span>
                </div>
              </div>
            </div>

            {/* Interactive MIKO Mode Switcher */}
            <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 rounded-[10px] bg-white/[0.04] backdrop-blur-xl border border-white/[0.1]">
              {HERO_MODES.map((m, idx) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    sfx.unlock();
                    sfx.play('click');
                    setWizardMeta(null);
                    setHeroModeIdx(idx);
                  }}
                  className={`px-2.5 py-1 rounded-[7px] text-[11px] font-medium transition cursor-pointer ${
                    !wizardMeta && heroModeIdx === idx
                      ? 'bg-white/[0.12] text-[#F7F8F8] border border-white/[0.15]'
                      : 'text-[#94A3B8] hover:text-[#F7F8F8] border border-transparent'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Glassmorphic Quick Sprint Launcher & Live Dock */}
        <ScrollReveal>
          <div className="space-y-4">
            <div
              data-testid="sprint-launcher"
              className="rounded-[16px] bg-[#101218]/60 backdrop-blur-2xl border border-white/[0.11] p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <label htmlFor="sprint-topic-input" className="block text-xs font-medium text-[#CBD5E1]">
                    Quick Focus Block (No setup wait — launch a single sprint right now)
                  </label>
                  <input
                    id="sprint-topic-input"
                    type="text"
                    value={sprint.topic}
                    onChange={(e) => setSprint((prev) => ({ ...prev, topic: e.target.value }))}
                    placeholder="e.g., Chemistry: Mole Concept or paste a quick note..."
                    className="w-full rounded-[9px] bg-black/45 border border-white/[0.12] focus:border-[#5E6AD2] focus:outline-none px-3.5 py-2 text-sm text-[#F7F8F8] placeholder:text-[#64748B]"
                  />
                </div>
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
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
                            ? 'bg-white/[0.12] text-[#F7F8F8] border-white/[0.22]'
                            : 'bg-white/[0.04] text-[#94A3B8] border-white/[0.08] hover:text-[#F7F8F8]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    data-testid="paired-break-readout"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.1] text-[11px] font-timer tabular-nums text-[#CBD5E1]"
                  >
                    <Clock className="w-3 h-3 text-[#9AA5F6]" />
                    {sprint.selectedFocusMinutes}m + {sprint.autoBreakMinutes}m break
                  </span>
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
                        className={`px-2.5 py-1 rounded-[7px] text-xs font-timer tabular-nums font-medium border transition cursor-pointer ${
                          selected
                            ? 'bg-[#5E6AD2]/30 text-[#F7F8F8] border-[#5E6AD2]'
                            : 'bg-white/[0.04] text-[#94A3B8] border-white/[0.08] hover:text-[#F7F8F8]'
                        }`}
                      >
                        {mins}m
                      </button>
                    );
                  })}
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
                    className="w-14 rounded-[7px] bg-black/45 border border-white/[0.12] focus:border-[#5E6AD2] focus:outline-none px-1.5 py-1 text-xs font-timer tabular-nums text-[#F7F8F8] text-center"
                  />
                </div>
              </div>
            </div>

            <SprintDock
              sprint={sprint}
              ownerLabel={ownerLabel}
              buddyReaction={buddyReaction}
              celebrationMinutes={celebrationMinutes}
              chimeMuted={chimeMuted}
              onToggleMute={() => setChimeMuted((prev) => !prev)}
              onStart={handleDockStart}
              onPause={handleDockPause}
              onStopQuit={handleDockStopQuit}
              onBuddyPrimary={handleBuddyPrimary}
              onBuddySecondary={handleBuddySecondary}
              onTakeFiveMinBreak={handleTakeFiveMinBreak}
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
          </div>
        </ScrollReveal>

        {/* Bottom 4-Module Interactive Bento Strip — Frosted Glass Surfaces */}
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <ScrollReveal delay={0} className="h-full">
            <Link
              href="/plan"
              className="group block h-full rounded-[14px] bg-[#101218]/60 backdrop-blur-xl border border-white/[0.11] hover:bg-white/[0.06] hover:border-white/[0.2] p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#94A3B8] group-hover:text-[#F7F8F8] transition">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#F7F8F8] transition" />
              </div>
              <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
                1. Video &amp; Syllabus → Timetable
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Upload lectures, images, or PDFs via Sarvam Document Reader for ordered AI questions &amp; exam timetables.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={60} className="h-full">
            <Link
              href="/tutor"
              className="group block h-full rounded-[14px] bg-[#101218]/60 backdrop-blur-xl border border-white/[0.11] hover:bg-white/[0.06] hover:border-white/[0.2] p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#94A3B8] group-hover:text-[#F7F8F8] transition">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#F7F8F8] transition" />
              </div>
              <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
                2. Direct Voice Call &amp; Whiteboard
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Talk live on a continuous voice call with MIKO, get spoken class explanations, and sketch on white KaTeX paper.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={120} className="h-full">
            <Link
              href="/rooms"
              className="group block h-full rounded-[14px] bg-[#101218]/60 backdrop-blur-xl border border-white/[0.11] hover:bg-white/[0.06] hover:border-white/[0.2] p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#94A3B8] group-hover:text-[#F7F8F8] transition">
                  <Video className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#F7F8F8] transition" />
              </div>
              <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
                3. Discord Cams &amp; AI Co-Host
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Live peer video/audio stage, synced sprints, shared exam schedule, and MIKO talking naturally in Sarvam voices.
              </p>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={180} className="h-full">
            <Link
              href="/rewards"
              className="group block h-full rounded-[14px] bg-[#101218]/60 backdrop-blur-xl border border-white/[0.11] hover:bg-white/[0.06] hover:border-white/[0.2] p-4 space-y-2.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-[8px] bg-white/[0.05] border border-white/[0.1] flex items-center justify-center text-[#94A3B8] group-hover:text-[#F7F8F8] transition">
                  <Trophy className="w-4 h-4" />
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-[#F7F8F8] transition" />
              </div>
              <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
                4. Verified Recall &amp; Armory
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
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
            {cloudUserEmail ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  Connected via Supabase Auth as <strong className="text-[#F7F8F8]">{cloudUserEmail}</strong>.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const supabase = createSupabaseBrowserClient();
                    await supabase?.auth.signOut();
                    setCloudUserId(null);
                    setCloudUserEmail(null);
                    setAuthStatus('Signed out cleanly. Your personal device timer remains isolated.');
                  }}
                >
                  Sign Out
                </Button>
              </div>
            ) : (
              'Your guest workspace stores courses, timers, notes, XP, and rewards privately in browser IndexedDB. Sign in below to connect Supabase Auth.'
            )}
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
            {authStatus && <p className="text-xs text-[#27A644]">{authStatus}</p>}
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
