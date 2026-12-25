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
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { db, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { sfx } from '@/features/miko/sfx';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { StaticMiko } from '@/components/miko/StaticMiko';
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
    line: '"Pick one achievable 20-minute block. I will watch the clock and help when you get stuck."',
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
  const [resumableTaskId, setResumableTaskId] = useState<string | null>(null);
  const [resumableTitle, setResumableTitle] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [startingChem, setStartingChem] = useState(false);
  const [heroModeIdx, setHeroModeIdx] = useState(0);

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

  const [navError, setNavError] = useState<string | null>(null);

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
                Stop planning. Start doing.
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
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-8 pb-14 sm:pt-12 sm:pb-16 flex flex-col justify-between gap-10">
        <section className="grid lg:grid-cols-[1.18fr_0.82fr] gap-8 lg:gap-10 items-center">
          {/* Left Hero Copy & Action Spine */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141516]/90 border border-[#23252A] text-[11px] font-medium text-[#8DD6FF]">
              <Sparkles className="w-3.5 h-3.5 text-[#3FB950]" />
              <span>Sarvam 105B • Multilingual Voice • Zero-Upload Presence</span>
            </div>

            <div className="space-y-3.5">
              <h1 className="font-heading text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-[-0.035em] text-[#F7F8F8] leading-[1.04]">
                What will you <span className="text-[#3FB950]">finish today?</span>
              </h1>
              <p className="text-base sm:text-[17px] text-[#94A3B8] max-w-xl leading-relaxed">
                Turn an overwhelming syllabus like <span className="text-[#F7F8F8] font-medium">&ldquo;I still have Chemistry left&rdquo;</span> into one crisp daily block. Study alongside MIKO with live voice answers, Discord study cams, and exam timetables.
              </p>
            </div>

            {/* Primary CTA Cluster */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="mint"
                size="lg"
                onClick={handleTryChemistry}
                disabled={startingChem}
                data-testid="try-chemistry-btn"
              >
                <Play className="w-4 h-4 fill-current" />
                {startingChem ? 'Opening...' : 'Try Chemistry'}
              </Button>

              <Link href="/onboarding">
                <Button variant="violet" size="lg">
                  <SlidersHorizontal className="w-4 h-4" />
                  Create my plan
                </Button>
              </Link>

              <Link href="/rooms">
                <Button variant="secondary" size="lg">
                  <Users className="w-4 h-4 text-[#8DD6FF]" />
                  Discord Study Room
                </Button>
              </Link>

              {resumableTaskId && (
                <Link href={`/study/${resumableTaskId}`}>
                  <Button variant="secondary" size="lg">
                    <RotateCcw className="w-4 h-4 text-[#3FB950]" />
                    Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                  </Button>
                </Link>
              )}
            </div>

            {/* Micro Trust & Quick Switch Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#8A8F98]">
              {navError && (
                <p className="w-full text-xs text-[#FF7B72]">
                  {navError} — <Link href="/today" className="underline text-[#8DD6FF]">Open /today directly</Link>
                </p>
              )}
              <button
                type="button"
                onClick={handleTryPython}
                className="inline-flex items-center gap-1.5 text-[#8DD6FF] hover:text-[#B8E6FF] font-medium transition"
              >
                Try Python skill demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-[#23252A]">•</span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#3FB950]" />
                No login wall
              </span>
              <span className="text-[#23252A]">•</span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#8DD6FF]" />
                Camera &amp; mic stay opt-in
              </span>
            </div>

            {/* Interactive MIKO Mode Switcher (Direct Preview on Landing) */}
            <div className="pt-2">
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
                    className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition ${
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
          <div className="relative flex flex-col items-center justify-center">
            {/* Soft studio halo strictly behind floating 3D robot */}
            <div
              aria-hidden
              className="pointer-events-none absolute top-4 w-64 h-64 rounded-full blur-3xl opacity-30"
              style={{
                background:
                  activeHeroMode.state === 'celebrating'
                    ? 'radial-gradient(circle, rgba(227,179,65,0.45), transparent 70%)'
                    : 'radial-gradient(circle, rgba(63,185,80,0.42), transparent 70%)',
              }}
            />

            <div className="relative z-10 flex flex-col items-center bg-transparent">
              <LazyMikoCanvas
                state={activeHeroMode.state}
                visorColor={profile?.preferences.mikoColor ?? '#3FB950'}
                visorStyle={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
                accessory={profile?.preferences.mikoAccessory ?? 'none'}
                shellTheme={profile?.preferences.shellTheme}
                lowPowerMode={profile?.preferences.lowPowerMode ?? false}
                reducedMotion={profile?.preferences.reducedMotion ?? false}
                size={238}
              />
            </div>

            {/* Clean Architectural Speech & Telemetry Frame */}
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
                  <span className="block text-[#8A8F98] text-[10px]">Study Block</span>
                  <span className="font-timer font-semibold text-[#F7F8F8]">20:00</span>
                </div>
                <div className="rounded-[7px] bg-[#161B22] border border-[#21262D] px-2.5 py-1.5">
                  <span className="block text-[#8A8F98] text-[10px]">Languages</span>
                  <span className="font-medium text-[#8DD6FF]">EN + TE</span>
                </div>
                <div className="rounded-[7px] bg-[#161B22] border border-[#21262D] px-2.5 py-1.5">
                  <span className="block text-[#8A8F98] text-[10px]">Mastery XP</span>
                  <span className="font-timer font-semibold text-[#E3B341]">+30 XP</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom 4-Module Interactive Bento Strip */}
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Link
            href="/plan"
            className="group rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#3FB950]/55 p-4 space-y-2.5 transition"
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

          <Link
            href="/study/task-ck-02"
            className="group rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#8DD6FF]/55 p-4 space-y-2.5 transition"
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

          <Link
            href="/rooms"
            className="group rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#5E6AD2]/65 p-4 space-y-2.5 transition"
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

          <Link
            href="/rewards"
            className="group rounded-[12px] bg-[#0D1117] border border-[#30363D] hover:border-[#E3B341]/55 p-4 space-y-2.5 transition"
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
