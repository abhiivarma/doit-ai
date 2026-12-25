'use client';

import { useRouter } from 'next/navigation';
import { Sparkles, Play } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { GlassSetupWizard } from '@/components/setup/GlassSetupWizard';
import { seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';

export default function OnboardingPage() {
  const router = useRouter();

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9AA5F6]">
              <Sparkles className="w-3.5 h-3.5" />
              Glassmorphic Guided Setup
            </span>
            <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-[#F7F8F8] mt-1">
              Set Up Your Class, Chapters &amp; Exam Plan
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8] mt-1">
              Upload your syllabus book or explain it aloud, tick the sorted lessons you want, and schedule exact timings around your exam date.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await seedChemistryDemo();
                router.push('/today');
              }}
            >
              <Play className="w-3.5 h-3.5" />
              Load Chemistry Sample
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await seedPythonTemplate();
                router.push('/today');
              }}
            >
              Load Python Sample
            </Button>
          </div>
        </header>

        <GlassSetupWizard />
      </div>
    </AppShell>
  );
}
