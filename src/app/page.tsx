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
  BookOpen,
  Mic,
  ArrowRight,
  UserCheck,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { db, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { createSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/browser';

const LazyMikoCanvas = dynamic(() => import('@/components/miko/MikoCanvas').then((m) => m.MikoCanvas), {
  ssr: false,
  loading: () => <StaticMiko state="greeting" size={200} />,
});

export default function WelcomePage() {
  const router = useRouter();
  const { profile, capabilities, pushToast } = useApp();
  const [resumableTaskId, setResumableTaskId] = useState<string | null>(null);
  const [resumableTitle, setResumableTitle] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);
  const [startingChem, setStartingChem] = useState(false);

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

  return (
    <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] flex flex-col">
      {/* Minimal Linear Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between border-b border-[#23252A]/60">
        <div className="flex items-center gap-3">
          <Image src="/icons/doit-mark.svg" alt="DOIT AI" width={30} height={30} className="w-7.5 h-7.5 rounded-[8px]" />
          <div>
            <span className="font-heading font-semibold text-base tracking-tight text-[#F7F8F8]">
              DOIT AI
            </span>
            <span className="ml-2 text-xs text-[#8A8F98] hidden sm:inline">
              Stop planning. Start doing.
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`text-[11px] font-medium px-2.5 py-1 rounded-full border ${
              capabilities.liveSarvamReady
                ? 'bg-[#238636]/20 text-[#3FB950] border-[#3FB950]/40'
                : 'bg-[#0F1011] text-[#8A8F98] border-[#23252A]'
            }`}
          >
            {capabilities.liveSarvamReady ? 'Live Sarvam Ready' : 'Practice Demo Mode'}
          </span>
          <Button variant="secondary" size="sm" onClick={() => setAuthDialogOpen(true)}>
            <UserCheck className="w-3.5 h-3.5" />
            {profile?.isGuest === false ? profile.displayName : 'Guest / Sign in'}
          </Button>
        </div>
      </header>

      {/* Interactive Hero */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 py-8 md:py-14 flex flex-col justify-center gap-10">
        <section className="rounded-[16px] bg-[#0F1011] border border-[#23252A] p-6 sm:p-10 grid lg:grid-cols-[1.25fr_0.9fr] gap-8 items-center">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141516] border border-[#23252A] text-xs font-medium text-[#8DD6FF]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Study Companion • Telugu &amp; English • Zero Surveillance</span>
            </div>

            <h1 className="font-heading text-3xl sm:text-5xl font-semibold tracking-tight text-[#F7F8F8] leading-[1.08]">
              What will you finish today?
            </h1>

            <p className="text-base sm:text-lg text-[#8A8F98] max-w-xl leading-relaxed">
              Turn an overwhelming syllabus like <span className="text-[#F7F8F8] font-medium">&ldquo;I still have Chemistry left&rdquo;</span> into one focused study block, stay present with MIKO beside your desk, and prove what you learned.
            </p>

            {/* Primary & Secondary Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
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

              {resumableTaskId && (
                <Link href={`/study/${resumableTaskId}`}>
                  <Button variant="secondary" size="lg">
                    <RotateCcw className="w-4 h-4 text-[#3FB950]" />
                    Resume{resumableTitle ? `: ${resumableTitle.split('•')[1]?.trim() || 'Session'}` : ''}
                  </Button>
                </Link>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-[#8A8F98]">
              {navError && (
                <p className="w-full text-xs text-[#FF7B72]">
                  {navError} — <Link href="/today" className="underline text-[#8DD6FF]">Open /today directly</Link>
                </p>
              )}
              <button
                type="button"
                onClick={handleTryPython}
                className="inline-flex items-center gap-1.5 text-[#8DD6FF] hover:underline font-medium"
              >
                Try Python skill demo
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <span>•</span>
              <span>No login required</span>
              <span>•</span>
              <span>Local camera &amp; mic only when clicked</span>
            </div>
          </div>

          {/* Transparent Floating MIKO Stage — Zero Box Behind Bot */}
          <div className="flex flex-col items-center justify-center text-center gap-2 bg-transparent">
            <LazyMikoCanvas
              state="greeting"
              visorColor={profile?.preferences.mikoColor ?? '#3FB950'}
              visorStyle={profile?.preferences.mikoVisorStyle ?? 'visor:mint-pulse'}
              accessory={profile?.preferences.mikoAccessory ?? 'none'}
              shellTheme={profile?.preferences.shellTheme}
              lowPowerMode={profile?.preferences.lowPowerMode ?? false}
              reducedMotion={profile?.preferences.reducedMotion ?? false}
              size={210}
            />
            <p className="text-xs text-[#8A8F98] max-w-xs">
              <span className="font-semibold text-[#8DD6FF]">{profile?.preferences.mikoName ?? 'MIKO'}:</span>{' '}
              &ldquo;Let&apos;s finish just this one block together. No pressure.&rdquo;
            </p>
          </div>
        </section>

        {/* Three Honest Core Pillars */}
        <section className="grid md:grid-cols-3 gap-4">
          <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#238636]/15 border border-[#3FB950]/30 flex items-center justify-center text-[#3FB950]">
              <BookOpen className="w-4 h-4" />
            </div>
            <h2 className="font-heading text-base font-semibold text-[#F0F6FC]">
              1. One Clear Next Block
            </h2>
            <p className="text-sm text-[#9198A1] leading-relaxed">
              Upload syllabus images/PDFs or edit your course hierarchy directly, packed to your daily minute budget.
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#58A6FF]/15 border border-[#58A6FF]/30 flex items-center justify-center text-[#8DD6FF]">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h2 className="font-heading text-base font-semibold text-[#F0F6FC]">
              2. Supportive Focus Presence
            </h2>
            <p className="text-sm text-[#9198A1] leading-relaxed">
              Optional on-device MediaPipe checks distinguish reading a physical notebook from leaving your desk—zero video uploaded.
            </p>
          </div>

          <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-2">
            <div className="w-8 h-8 rounded-[8px] bg-[#E3B341]/15 border border-[#E3B341]/30 flex items-center justify-center text-[#E3B341]">
              <Mic className="w-4 h-4" />
            </div>
            <h2 className="font-heading text-base font-semibold text-[#F0F6FC]">
              3. Voice Q&amp;A, Recall &amp; XP
            </h2>
            <p className="text-sm text-[#9198A1] leading-relaxed">
              Ask doubts by voice with auto-send, sketch on a pure white whiteboard, verify recall with quoted citations, and unlock rewards.
            </p>
          </div>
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
