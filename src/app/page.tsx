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
    <div className="relative min-h-screen bg-[#010102] text-[#F7F8F8] flex flex-col overflow-x-hidden">
      {/* Linear Precision Grid Floor */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 65% 40% at 50% 0%, rgba(94,106,210,0.08), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.02) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 64px 64px, 64px 64px',
        }}
      />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 w-full backdrop-blur-md bg-[#010102]/85 border-b border-[#23252A]">
        <div className="w-full max-w-6xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <Image src="/icons/doit-mark.svg" alt="DOIT AI" width={26} height={26} className="w-6.5 h-6.5 rounded-[7px]" />
            <div className="flex items-baseline gap-2.5">
              <span className="font-heading font-semibold text-sm tracking-tight text-[#F7F8F8]">
                DOIT AI
              </span>
              <span className="text-[11px] text-[#62666D] hidden sm:inline">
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
                className="px-2.5 py-1.5 rounded-[6px] hover:bg-[#141516] hover:text-[#F7F8F8] transition"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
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
              {profile?.isGuest === false ? profile.displayName : 'Guest / Sign in'}
            </Button>
          </div>
        </div>
      </header>

      {/* Borderless Linear Hero Stage */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-10 pb-14 sm:pt-14 sm:pb-16 flex flex-col justify-between gap-12">
        <section className="grid lg:grid-cols-[1.18fr_0.82fr] gap-8 lg:gap-12 items-center">
          {/* Left Hero Copy & Action Spine */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0F1011] border border-[#23252A] text-[11px] font-medium text-[#D0D6E0]">
              <Sparkles className="w-3.5 h-3.5 text-[#5E6AD2]" />
              <span>Sarvam 105B • Multilingual Voice • Zero-Upload Presence</span>
            </div>

            <div className="space-y-4">
              <h1 className="font-heading text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-[-0.035em] text-[#F7F8F8] leading-[1.04]">
                What will you <span className="text-[#8A8F98]">finish today?</span>
              </h1>
              <p className="text-base sm:text-[17px] text-[#8A8F98] max-w-xl leading-relaxed">
                Turn an overwhelming syllabus like <span className="text-[#F7F8F8] font-medium">&ldquo;I still have Chemistry left&rdquo;</span> into one crisp daily block. Study alongside MIKO with live voice answers, Discord study cams, and exam timetables.
              </p>
            </div>

            {/* Primary CTA Cluster — Monochrome Inverse + Signature Linear #5E6AD2 */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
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
                  <Users className="w-4 h-4 text-[#8A8F98]" />
                  Discord Study Room
                </Button>
              </Link>

              {resumableTaskId && (
                <Link href={`/study/${resumableTaskId}`}>
                  <Button variant="secondary" size="lg">
                    <RotateCcw className="w-4 h-4 text-[#27A644]" />
                    Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                  </Button>
                </Link>
              )}
            </div>

            {/* Micro Trust & Quick Switch Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#8A8F98]">
              {navError && (
                <p className="w-full text-xs text-[#FF7B72]">
                  {navError} — <Link href="/today" className="underline text-[#D0D6E0]">Open /today directly</Link>
                </p>
              )}
              <button
                type="button"
                onClick={handleTryPython}
                className="inline-flex items-center gap-1.5 text-[#D0D6E0] hover:text-[#F7F8F8] font-medium transition"
              >
                Try Python skill demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-[#23252A]">•</span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#27A644]" />
                No login wall
              </span>
              <span className="text-[#23252A]">•</span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#8A8F98]" />
                Camera &amp; mic stay opt-in
              </span>
            </div>

            {/* Interactive MIKO Mode Switcher (Direct Preview on Landing) */}
            <div className="pt-1">
              <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 rounded-[8px] bg-[#0F1011] border border-[#23252A]">
                {HERO_MODES.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      sfx.unlock();
                      sfx.play('click');
                      setHeroModeIdx(idx);
                    }}
                    className={`px-3 py-1.5 rounded-[6px] text-xs font-medium transition ${
                      heroModeIdx === idx
                        ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                        : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Stage: Floating 3D MIKO + Crisp Linear Telemetry Frame */}
          <div className="relative flex flex-col items-center justify-center">
            <div
              aria-hidden
              className="pointer-events-none absolute top-6 w-56 h-56 rounded-full blur-3xl opacity-20"
              style={{
                background: 'radial-gradient(circle, rgba(94,106,210,0.45), transparent 72%)',
              }}
            />

            <div className="relative z-10 flex flex-col items-center bg-transparent">
              <LazyMikoCanvas
                state={activeHeroMode.state}
                visorColor={profile?.preferences.mikoColor ?? '#5E6AD2'}
                visorStyle={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
                accessory={profile?.preferences.mikoAccessory ?? 'none'}
                shellTheme={profile?.preferences.shellTheme}
                lowPowerMode={profile?.preferences.lowPowerMode ?? false}
                reducedMotion={profile?.preferences.reducedMotion ?? false}
                size={236}
              />
            </div>

            {/* Linear Surface-1 Product UI Panel */}
            <div className="relative z-10 w-full max-w-md rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-[11px] border-b border-[#23252A] pb-2.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F7F8F8]">
                  <Cpu className="w-3.5 h-3.5 text-[#5E6AD2]" />
                  {profile?.preferences.mikoName ?? 'MIKO'} • {activeHeroMode.label}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[10px] font-medium text-[#D0D6E0]">
                  {activeHeroMode.badge}
                </span>
              </div>

              <p className="text-xs sm:text-[13px] text-[#D0D6E0] leading-relaxed">
                {activeHeroMode.line}
              </p>

              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="rounded-[6px] bg-[#141516] border border-[#23252A] px-2.5 py-1.5">
                  <span className="block text-[#62666D] text-[10px]">Study Block</span>
                  <span className="font-timer font-semibold text-[#F7F8F8]">20:00</span>
                </div>
                <div className="rounded-[6px] bg-[#141516] border border-[#23252A] px-2.5 py-1.5">
                  <span className="block text-[#62666D] text-[10px]">Languages</span>
                  <span className="font-medium text-[#F7F8F8]">EN + TE</span>
                </div>
                <div className="rounded-[6px] bg-[#141516] border border-[#23252A] px-2.5 py-1.5">
                  <span className="block text-[#62666D] text-[10px]">Mastery XP</span>
                  <span className="font-timer font-semibold text-[#F7F8F8]">+30 XP</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom 4-Module Interactive Bento Strip — Strict Linear Surface-1 Cards */}
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            href="/plan"
            className="group rounded-[12px] bg-[#0F1011] border border-[#23252A] hover:bg-[#141516] hover:border-[#34343A] p-4 space-y-2.5 transition"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-[6px] bg-[#141516] border border-[#23252A] flex items-center justify-center text-[#8A8F98] group-hover:text-[#F7F8F8] group-hover:border-[#34343A] transition">
                <CalendarClock className="w-4 h-4" />
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#F7F8F8] transition" />
            </div>
            <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
              1. Video &amp; Syllabus → Timetable
            </h2>
            <p className="text-xs text-[#8A8F98] leading-relaxed">
              Upload lectures, images, or PDFs to synthesize ordered AI questions and a dated exam countdown plan.
            </p>
          </Link>

          <Link
            href="/study/task-ck-02"
            className="group rounded-[12px] bg-[#0F1011] border border-[#23252A] hover:bg-[#141516] hover:border-[#34343A] p-4 space-y-2.5 transition"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-[6px] bg-[#141516] border border-[#23252A] flex items-center justify-center text-[#8A8F98] group-hover:text-[#F7F8F8] group-hover:border-[#34343A] transition">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#F7F8F8] transition" />
            </div>
            <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
              2. Presence &amp; Voice Focus
            </h2>
            <p className="text-xs text-[#8A8F98] leading-relaxed">
              On-device MediaPipe book vs. away detection, 3s/8s away alerts, SFX chimes, and white KaTeX whiteboard.
            </p>
          </Link>

          <Link
            href="/rooms"
            className="group rounded-[12px] bg-[#0F1011] border border-[#23252A] hover:bg-[#141516] hover:border-[#34343A] p-4 space-y-2.5 transition"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-[6px] bg-[#141516] border border-[#23252A] flex items-center justify-center text-[#8A8F98] group-hover:text-[#F7F8F8] group-hover:border-[#34343A] transition">
                <Video className="w-4 h-4" />
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#F7F8F8] transition" />
            </div>
            <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
              3. Discord Cams &amp; AI Co-Host
            </h2>
            <p className="text-xs text-[#8A8F98] leading-relaxed">
              Live peer video/audio stage, synced sprints, shared exam schedule, and MIKO talking naturally in Sarvam voices.
            </p>
          </Link>

          <Link
            href="/rewards"
            className="group rounded-[12px] bg-[#0F1011] border border-[#23252A] hover:bg-[#141516] hover:border-[#34343A] p-4 space-y-2.5 transition"
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-[6px] bg-[#141516] border border-[#23252A] flex items-center justify-center text-[#8A8F98] group-hover:text-[#F7F8F8] group-hover:border-[#34343A] transition">
                <Trophy className="w-4 h-4" />
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#62666D] group-hover:text-[#F7F8F8] transition" />
            </div>
            <h2 className="font-heading text-sm font-medium text-[#F7F8F8]">
              4. Verified Recall &amp; Armory
            </h2>
            <p className="text-xs text-[#8A8F98] leading-relaxed">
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
