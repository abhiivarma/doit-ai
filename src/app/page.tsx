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
  ChevronDown,
  SlidersHorizontal,
  Menu,
  Upload,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { useSmoothScroll } from '@/components/providers/SmoothScrollProvider';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { CHEMISTRY_COURSE_ID } from '@/fixtures/chemistry';
import { PYTHON_COURSE_ID } from '@/fixtures/python';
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
import { MikoStudyOrbit } from '@/components/miko/MikoStudyOrbit';
import { SprintDock } from '@/components/study/SprintDock';
import { NormalFocusTimer } from '@/components/study/NormalFocusTimer';
import { ConfettiCelebration } from '@/components/study/ConfettiCelebration';
import {
  getStudyBuddyReaction,
  type BuddyReaction,
} from '@/features/session/studyBuddyMessages';
import {
  clearSprintState,
  clampFocusMinutes,
  FOCUS_DURATION_PRESETS,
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
    line: "Pick one block and lock in, bro. I'll watch the clock and hype you up till 00:00! 🔥",
    badge: 'Focus Ready',
  },
  {
    id: 'voice',
    label: 'Live Voice',
    state: 'listening',
    line: 'Stuck? Just talk aloud — say "Hey MIKO" and I got you in Telugu or English.',
    badge: 'Saaras v4 + Bulbul v3',
  },
  {
    id: 'room',
    label: 'Discord Cams',
    state: 'speaking',
    line: 'Grab your squad, open cams, and crush the syllabus together before exams.',
    badge: 'WebRTC + Synced Sprints',
  },
  {
    id: 'reward',
    label: 'Mastery XP',
    state: 'celebrating',
    line: 'Explain it back with real page citations to earn XP, streaks, and party mode! 🎉',
    badge: 'Verified +XP Flow',
  },
];

const SARVAM_ENDPOINTS = [
  {
    name: 'sarvam-105b',
    role: 'Plan, Teach, Quiz, Analyze & Citation Grading',
    route: '/api/plan, /api/teach, /api/quiz, /api/grade, /api/materials/analyze',
  },
  {
    name: 'saaras:v4',
    role: 'Telugu / English / Codemix Speech-to-Text',
    route: '/api/speech/stt',
  },
  {
    name: 'bulbul:v3 / v4-flash',
    role: '24 kHz Expressive AI Voice TTS',
    route: '/api/speech/tts',
  },
  {
    name: 'doc-ai:v1',
    role: 'Explicit-Consent Syllabus OCR & ZIP Parser',
    route: '/api/materials/extract',
  },
  {
    name: 'mayura:v1',
    role: '12-Language & Tenglish Study Translation',
    route: '/api/translate, /api/teach',
  },
  {
    name: 'transliterate',
    role: 'Romanized Indic Phonetic Captions',
    route: '/api/teach, /api/translate, /api/speech/*',
  },
  {
    name: 'text-lid',
    role: 'Automatic Indian Script Language Detection',
    route: '/api/translate, /api/teach',
  },
] as const;

export default function WelcomePage() {
  const router = useRouter();
  const { profile, capabilities, pushToast } = useApp();
  const { scrollTo } = useSmoothScroll();
  const [resumableTaskId, setResumableTaskId] = useState<string | null>(null);
  const [resumableTitle, setResumableTitle] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [sarvamModalOpen, setSarvamModalOpen] = useState(false);
  const [extrasDrawerOpen, setExtrasDrawerOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [extrasExpanded, setExtrasExpanded] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  const [authIsError, setAuthIsError] = useState(false);
  const [authSending, setAuthSending] = useState(false);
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

  useEffect(() => {
    return () => {
      if (partyTimeoutRef.current) {
        window.clearTimeout(partyTimeoutRef.current);
      }
    };
  }, []);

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

    const tick = () => {
      const nowMs = Date.now();
      setSprint((prev) => {
        if (prev.runState !== 'running') return prev;
        if (typeof prev.endsAtMs === 'number') {
          return reconcileSprintClock(prev, nowMs);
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
            endsAtMs: prev.autoStartBreak ? nowMs + breakSecs * 1000 : null,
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
    };

    const timer = window.setInterval(tick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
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
        prev.phase === 'focus' && prev.runState !== 'running'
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
      if (prev.runState === 'running') {
        return prev;
      }
      if (
        prev.phase === 'completed' ||
        (prev.phase === 'focus' && prev.runState === 'idle') ||
        (prev.phase === 'break' && prev.runState === 'paused')
      ) {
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
    const nowMs = Date.now();
    setSprint((prev) => {
      if (prev.runState !== 'running') return prev;
      const synced =
        typeof prev.endsAtMs === 'number'
          ? Math.max(0, Math.ceil((prev.endsAtMs - nowMs) / 1000))
          : prev.secondsLeft;
      return { ...prev, runState: 'paused', secondsLeft: synced, endsAtMs: null };
    });
  };

  const handleDockAddFive = () => {
    sfx.unlock();
    sfx.play('click');
    const nowMs = Date.now();
    setSprint((prev) => {
      if (prev.phase === 'completed') return prev;
      const nextSeconds = prev.secondsLeft + 5 * 60;
      return {
        ...prev,
        secondsLeft: nextSeconds,
        endsAtMs:
          prev.runState === 'running'
            ? (prev.endsAtMs ?? nowMs + prev.secondsLeft * 1000) + 5 * 60 * 1000
            : null,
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
    const nowMs = Date.now();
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
          endsAtMs: prev.autoStartBreak ? nowMs + breakSecs * 1000 : null,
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
    const nowMs = Date.now();
    setSprint((prev) => {
      const secs = prev.selectedFocusMinutes * 60;
      return {
        ...prev,
        phase: 'focus',
        runState: 'running',
        secondsLeft: secs,
        endsAtMs: nowMs + secs * 1000,
        awardedCurrentBlock: false,
      };
    });
  };

  const handleResetTimer = () => {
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
      await seedChemistryDemo();
      setSavedActiveCourseId(CHEMISTRY_COURSE_ID);
      const tasks = await db.tasks.where('courseId').equals(CHEMISTRY_COURSE_ID).toArray().catch(() => []);
      const firstReady =
        tasks.find((t) => t.status === 'in_progress') ??
        tasks.find((t) => t.status === 'pending') ??
        tasks[0];
      if (firstReady?.id) {
        router.push(`/study/${firstReady.id}`);
      } else {
        router.push('/today');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open Study Room';
      setNavError(msg);
      pushToast({ title: 'Could not load Chemistry course', description: msg, variant: 'warning' });
    } finally {
      setStartingChem(false);
    }
  };

  const handleTryPython = async () => {
    sfx.unlock();
    sfx.play('click');
    setNavError(null);
    try {
      await seedPythonTemplate();
      setSavedActiveCourseId(PYTHON_COURSE_ID);
      pushToast({
        title: 'Python Functions track added',
        description: 'Predict return values & test your explanation safely.',
        variant: 'success',
      });
      router.push('/today');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open Python track';
      setNavError(msg);
      pushToast({ title: 'Could not load Python track', description: msg, variant: 'warning' });
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSending) return;
    setAuthStatus(null);
    setAuthIsError(false);

    if (!isSupabaseBrowserConfigured()) {
      setAuthStatus('Cloud sign-in is disabled (no Supabase config). Guest mode works 100% locally!');
      return;
    }

    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthIsError(true);
      setAuthStatus('Please enter a valid email address first.');
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setAuthIsError(true);
      setAuthStatus('Cloud sign-in client is unavailable.');
      return;
    }

    setAuthSending(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) {
        setAuthIsError(true);
        setAuthStatus(error.message);
      } else {
        setAuthIsError(false);
        setAuthStatus('Check your email for the magic login link! Your local progress stays safe.');
      }
    } catch (err) {
      setAuthIsError(true);
      setAuthStatus(err instanceof Error ? err.message : 'Could not send magic link right now.');
    } finally {
      setAuthSending(false);
    }
  };

  const activeHeroMode = HERO_MODES[heroModeIdx];

  return (
    <div className="relative min-h-screen bg-[#05070C] text-[#F7F8F8] flex flex-col overflow-x-hidden">
      <ConfettiCelebration active={confettiActive} onComplete={() => setConfettiActive(false)} />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-3.5 focus:py-2 focus:rounded-[8px] focus:bg-[#4F5BC0] focus:text-[#FFFFFF] focus:text-xs focus:font-medium focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#9AA5F6]"
      >
        Skip to main content
      </a>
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

      {/* Minimal Hackathon-Ready Top Navigation */}
      <header className="sticky top-0 z-30 w-full backdrop-blur-2xl bg-[#070910]/70 border-b border-white/[0.09]">
        <div className="w-full max-w-6xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-3">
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSarvamModalOpen(true)}
              data-testid="sarvam-proof-badge"
              className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium px-2.5 py-1 rounded-full border bg-[#141516] hover:bg-[#191A1B] text-[#D0D6E0] border-[#23252A] hover:border-[#3FB950]/50 transition cursor-pointer min-h-[32px]"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  capabilities.liveSarvamReady ? 'bg-[#3FB950]' : 'bg-[#E3B341]'
                }`}
              />
              <span className="hidden sm:inline">Sarvam AI · 7 APIs</span>
              <span className="sm:hidden">Sarvam</span>
              <span className="text-[#3FB950] font-semibold">₹1000</span>
            </button>

            <button
              type="button"
              onClick={() => setExtrasDrawerOpen(true)}
              data-testid="rooms-extras-btn"
              className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-[7px] border bg-[#141516] hover:bg-[#191A1B] text-[#F7F8F8] border-[#23252A] transition cursor-pointer min-h-[32px]"
            >
              <Menu className="w-3.5 h-3.5 text-[#9AA5F6]" />
              <span className="hidden sm:inline">Rooms &amp; Extras</span>
              <span className="sm:hidden">Menu</span>
            </button>

            <Button variant="secondary" size="sm" onClick={() => setAuthDialogOpen(true)} aria-label="Account and cloud sync">
              <UserCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {cloudUserEmail
                  ? cloudUserEmail.split('@')[0]
                  : profile?.isGuest === false
                    ? profile.displayName
                    : 'Guest / Sign in'}
              </span>
            </Button>
          </div>
        </div>
      </header>

      {/* Focused First-Fold Hackathon Hero */}
      <main id="main-content" className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-8 pb-16 sm:pt-12 sm:pb-20 flex flex-col gap-10">
        <section className="grid lg:grid-cols-[1.15fr_0.85fr] gap-8 lg:gap-12 items-center min-h-[calc(100vh-140px)] sm:min-h-[540px]">
          {/* Left Column: Razor-Sharp Pitch + ONE Primary CTA */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] backdrop-blur-md border border-white/[0.12] text-[11px] font-medium text-[#E2E8F0]">
              <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-[#3FB950]" />
              <span>Stop Procrastinating • Built on Sarvam AI</span>
            </div>

            <div className="space-y-3">
              <h1 className="font-heading text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-[-0.035em] text-[#F7F8F8] leading-[1.04]">
                Stop planning.
                <br />
                <span className="text-[#3FB950]">Start doing.</span>
              </h1>
              <p className="text-base sm:text-lg text-[#94A3B8] max-w-lg leading-relaxed">
                Jump straight into one focused Chemistry block with 3D MIKO watching your clock, answering doubts in Telugu/English, and verifying real recall.
              </p>
            </div>

            {/* ONE Primary CTA -> Launches directly into /study/[id] (sessionReducer + IndexedDB) */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="mint"
                size="lg"
                onClick={handleTryChemistry}
                disabled={startingChem}
                data-testid="try-chemistry-btn"
              >
                <Play className="w-4 h-4 fill-current" />
                {startingChem ? 'Launching Study Room...' : 'Start Chemistry'}
              </Button>

              <Link
                href="/plan"
                prefetch={false}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.12] text-sm font-medium text-[#E2E8F0] transition"
              >
                <Upload className="w-4 h-4 text-[#9AA5F6]" />
                Upload Syllabus
              </Link>

              <Link
                href="/rooms"
                prefetch={false}
                data-testid="hero-study-room-btn"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#5865F2]/20 hover:bg-[#5865F2]/30 border border-[#5865F2]/60 hover:border-[#8B95FF] text-sm font-semibold text-[#F7F8F8] shadow-[0_0_18px_rgba(88,101,242,0.22)] transition"
              >
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#3FB950] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#3FB950]" />
                </span>
                <Users className="w-4 h-4 text-[#B4BCFA]" />
                <span>Study Room</span>
              </Link>
            </div>

            {navError && (
              <p className="text-xs text-[#FF7B72]">
                {navError} — <Link href="/today" className="underline text-[#D0D6E0]">Open /today directly</Link>
              </p>
            )}

            {/* Big, Highlighted Setup Wizard Toggle Card */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={() => setWizardOpen((prev) => !prev)}
                data-testid="toggle-wizard-btn"
                className="group w-full max-w-lg text-left rounded-[14px] p-3.5 sm:p-4 bg-gradient-to-r from-[#5E6AD2]/18 via-[#141722] to-[#3FB950]/12 hover:from-[#5E6AD2]/26 hover:to-[#3FB950]/20 border border-[#5E6AD2]/50 hover:border-[#8B95FF] shadow-[0_0_24px_rgba(94,106,210,0.18)] transition flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[#5E6AD2]/25 border border-[#8B95FF]/45 flex items-center justify-center text-[#E0E7FF]">
                    <SlidersHorizontal className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-heading text-sm sm:text-[15px] font-semibold text-[#F7F8F8]">
                        {wizardOpen ? 'Hide Setup Wizard' : 'More options / Setup Wizard'}
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#3FB950]/18 border border-[#3FB950]/40 text-[#3FB950]">
                        5 Steps
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-[#9AA5B8] truncate">
                      Pick class, upload/speak syllabus, tick chapters &amp; set exam date
                    </p>
                  </div>
                </div>
                <span className="shrink-0 w-8 h-8 rounded-full bg-white/[0.06] border border-white/[0.12] flex items-center justify-center text-[#E2E8F0] group-hover:bg-white/[0.12] transition">
                  <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${wizardOpen ? 'rotate-180' : ''}`} />
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#94A3B8]">
                {resumableTaskId && (
                  <>
                    <Link
                      href={`/study/${resumableTaskId}`}
                      className="inline-flex items-center gap-1 text-[#3FB950] hover:text-white transition font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                    </Link>
                    <span className="text-[#23252A]">•</span>
                  </>
                )}
                <span className="text-[#8A8F98]">No login wall • On-device camera</span>
              </div>
            </div>

            {/* Collapsible 5-Step Setup Wizard (Preserved 100% intact) */}
            {wizardOpen && (
              <div className="pt-2">
                <GlassSetupWizard onStepMetaChange={setWizardMeta} />
              </div>
            )}
          </div>

          {/* Right Column: Prominent 3D MIKO + Compact Buddy Card */}
          <div className="relative flex flex-col items-center justify-center space-y-3">
            <div
              aria-hidden
              className="pointer-events-none absolute top-4 w-60 h-60 rounded-full blur-3xl opacity-25"
              style={{
                background:
                  (wizardMeta?.mikoState ?? activeHeroMode.state) === 'celebrating' || partyMode
                    ? 'radial-gradient(circle, rgba(39,166,68,0.45), transparent 72%)'
                    : 'radial-gradient(circle, rgba(94,106,210,0.5), transparent 72%)',
              }}
            />

            <NormalFocusTimer ownerId={sprintOwnerId} />

            <div className="relative z-10 flex items-center justify-center w-[280px] h-[270px] sm:w-[320px] sm:h-[280px] bg-transparent">
              <MikoStudyOrbit />
              <div className="relative z-10">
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
                  size={256}
                  onInteractionChange={setMikoInteraction}
                />
              </div>
            </div>

            <div
              className={`relative z-10 w-full max-w-sm rounded-[14px] bg-[#101218]/65 backdrop-blur-2xl border shadow-[0_16px_48px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] p-3.5 space-y-2 transition-colors ${
                partyMode
                  ? 'border-[#3ECF8E]/70 animate-celebrate-border'
                  : 'border-white/[0.12]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F7F8F8]">
                  <Cpu className="w-3.5 h-3.5 text-[#3FB950]" />
                  {profile?.preferences.mikoName ?? 'MIKO'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-medium text-[#E2E8F0] capitalize">
                  {partyMode
                    ? 'Party Mode!'
                    : buddyReaction
                      ? buddyReaction.mood
                      : mikoInteraction.interaction !== 'idle' && mikoInteraction.interaction !== 'tracking'
                        ? mikoInteraction.interaction
                        : (wizardMeta?.badge ?? 'Ready • Poke or Drag Me')}
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[#E2E8F0] leading-relaxed">
                {buddyReaction?.message ?? mikoInteraction.line ?? wizardMeta?.tip ?? "Click Start Chemistry and let's lock in bro — I'll watch the clock and quiz you after! 🔥"}
              </p>
            </div>
          </div>
        </section>

        {/* Collapsed Toggle for Rooms, Quick Sprint Dock & Extra Modules */}
        <section className="space-y-4 pt-2 border-t border-white/[0.07]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setExtrasExpanded((prev) => !prev)}
              data-testid="toggle-extras-btn"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-[#0F1011] hover:bg-[#141516] border border-[#23252A] text-xs font-medium text-[#D0D6E0] transition cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[#9AA5F6]" />
              {extrasExpanded ? 'Hide Rooms & Extras' : 'Rooms, Quick Timer & Extras'}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${extrasExpanded ? 'rotate-180' : ''}`} />
            </button>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#8A8F98]">
              <button
                type="button"
                onClick={handleTryPython}
                className="hover:text-[#F7F8F8] transition cursor-pointer"
              >
                Start Python →
              </button>
              <Link href="/rooms" prefetch={false} className="hover:text-[#F7F8F8] transition">
                Study Rooms
              </Link>
              <Link href="/tutor" prefetch={false} className="hover:text-[#F7F8F8] transition">
                AI Voice Tutor
              </Link>
            </div>
          </div>

          {extrasExpanded && (
            <div className="space-y-6 pt-2">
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

              {/* Glassmorphic Quick Sprint Launcher & Live Dock (preserved intact) */}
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
                    className="w-full rounded-[9px] bg-black/45 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] focus-visible:ring-offset-1 focus-visible:ring-offset-[#05070C] px-3.5 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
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
                  {sprint.runState === 'running'
                    ? sprint.phase === 'break'
                      ? 'Break Running'
                      : 'Focus Running'
                    : 'Start Block'}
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
                        applyFocusDuration(num);
                      }
                    }}
                    onBlur={() => applyFocusDuration(Number(customMinutesInput))}
                    className="w-14 rounded-[7px] bg-black/45 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-1.5 py-1 text-xs font-timer tabular-nums text-[#F7F8F8] text-center"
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
              onResetTimer={handleResetTimer}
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
                  <CalendarClock aria-hidden="true" className="w-4 h-4" />
                </div>
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#8594AA] group-hover:text-[#F7F8F8] transition" />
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
                  <ShieldCheck aria-hidden="true" className="w-4 h-4" />
                </div>
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#8594AA] group-hover:text-[#F7F8F8] transition" />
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
                  <Video aria-hidden="true" className="w-4 h-4" />
                </div>
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#8594AA] group-hover:text-[#F7F8F8] transition" />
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
                  <Trophy aria-hidden="true" className="w-4 h-4" />
                </div>
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#8594AA] group-hover:text-[#F7F8F8] transition" />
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
            </div>
          )}
        </section>
      </main>

      {/* Sarvam AI Proof Badge Modal */}
      <Dialog
        open={sarvamModalOpen}
        onClose={() => setSarvamModalOpen(false)}
        title="Sarvam AI Stack & ₹1000 Budget Guardrail"
        description="7 live Sarvam endpoints wired server-side with automatic Offline Local fallback."
      >
        <div className="space-y-3">
          <div className="rounded-[10px] bg-[#141516] border border-[#23252A] p-3 flex items-center justify-between text-xs">
            <span className="text-[#8A8F98]">Current Mode</span>
            <span className="font-mono font-semibold text-[#3FB950]">
              {capabilities.liveSarvamReady ? 'Live Sarvam' : 'Offline Local'} · Budget Guard ₹1000 (Remaining: ₹{Number.isFinite(capabilities.remainingInr) ? Number(capabilities.remainingInr.toFixed(2)) : 0})
            </span>
          </div>

          <div className="space-y-2">
            {SARVAM_ENDPOINTS.map((ep) => (
              <div
                key={ep.name}
                className="rounded-[9px] bg-[#0F1011] border border-[#23252A] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-[#F7F8F8]">{ep.name}</span>
                  <p className="text-[11px] text-[#8A8F98]">{ep.role}</p>
                </div>
                <span className="font-mono text-[10px] text-[#9AA5F6]">{ep.route}</span>
              </div>
            ))}
          </div>
        </div>
      </Dialog>

      {/* Rooms & Extras Slide-In / Modal Drawer */}
      <Dialog
        open={extrasDrawerOpen}
        onClose={() => setExtrasDrawerOpen(false)}
        title="Rooms & Extras"
        description="All routes and study tools are one click away."
      >
        <div className="grid sm:grid-cols-2 gap-2.5">
          {[
            { href: '/today', label: 'Focus Hub (Dashboard)', desc: 'Courses, tasks & daily plan' },
            { href: '/rooms', label: 'Discord Study Rooms', desc: 'Create or join by 6-char code' },
            { href: '/tutor', label: 'AI Voice Call Tutor', desc: '24kHz Telugu & English voice call' },
            { href: '/plan', label: 'Syllabus → Timetable', desc: 'PDF/image OCR & exam countdown' },
            { href: '/calendar', label: 'Exam Timetable', desc: 'Dated revision schedule' },
            { href: '/rewards', label: 'Recall & Rewards Armory', desc: 'XP, coins & MIKO visors' },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              onClick={() => setExtrasDrawerOpen(false)}
              className="rounded-[10px] bg-[#141516] hover:bg-[#191A1B] border border-[#23252A] hover:border-[#34343A] p-3 transition"
            >
              <p className="text-xs font-semibold text-[#F7F8F8]">{item.label}</p>
              <p className="text-[11px] text-[#8A8F98] mt-0.5">{item.desc}</p>
            </Link>
          ))}
        </div>
      </Dialog>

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
                    try {
                      const supabase = createSupabaseBrowserClient();
                      const { error } = (await supabase?.auth.signOut()) ?? {};
                      if (error) {
                        setAuthIsError(true);
                        setAuthStatus(error.message);
                        return;
                      }
                      setCloudUserId(null);
                      setCloudUserEmail(null);
                      setAuthIsError(false);
                      setAuthStatus('Signed out cleanly. Your personal device timer remains isolated.');
                    } catch (err) {
                      setAuthIsError(true);
                      setAuthStatus(err instanceof Error ? err.message : 'Sign-out failed.');
                    }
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
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
            {authStatus && (
              <p className={`text-xs ${authIsError ? 'text-[#FF7B72]' : 'text-[#27A644]'}`}>
                {authStatus}
              </p>
            )}
            <div className="flex flex-wrap gap-2 justify-end">
              <Button type="button" variant="secondary" onClick={() => setAuthDialogOpen(false)}>
                Continue as Guest
              </Button>
              <Button type="submit" variant="violet" disabled={authSending}>
                {authSending ? 'Sending...' : 'Send Magic Link'}
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </div>
  );
}
