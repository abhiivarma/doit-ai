'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Play } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { GlassSetupWizard } from '@/components/setup/GlassSetupWizard';
import { useApp } from '@/components/providers/AppProvider';
import { CHEMISTRY_COURSE_ID } from '@/fixtures/chemistry';
import { PYTHON_COURSE_ID } from '@/fixtures/python';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';

export default function OnboardingPage() {
  const router = useRouter();
  const { pushToast } = useApp();
  const [loadingCourse, setLoadingCourse] = useState<'chem' | 'py' | null>(null);

  const loadStarterCourse = async (kind: 'chem' | 'py') => {
    if (loadingCourse) return;
    setLoadingCourse(kind);
    try {
      if (kind === 'chem') {
        await seedChemistryDemo();
        setSavedActiveCourseId(CHEMISTRY_COURSE_ID);
      } else {
        await seedPythonTemplate();
        setSavedActiveCourseId(PYTHON_COURSE_ID);
      }
      router.push('/today');
    } catch (err) {
      pushToast({
        title: 'Could not load starter course',
        description: err instanceof Error ? err.message : 'Local workspace error.',
        variant: 'warning',
      });
    } finally {
      setLoadingCourse(null);
    }
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9AA5F6]">
              <Sparkles className="w-3.5 h-3.5" />
              Glassmorphic Guided Setup
            </span>
            <h1 className="font-heading text-balance text-2xl sm:text-3xl font-semibold text-[#F7F8F8] mt-1">
              Set Up Your Class, Chapters &amp; Exam Plan
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed mt-1">
              Upload your syllabus book or explain it aloud, tick the sorted lessons you want, and schedule exact timings around your exam date.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={loadingCourse !== null}
              onClick={() => void loadStarterCourse('chem')}
            >
              <Play aria-hidden="true" className="w-3.5 h-3.5" />
              {loadingCourse === 'chem' ? 'Loading...' : 'Start Chemistry'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={loadingCourse !== null}
              onClick={() => void loadStarterCourse('py')}
            >
              {loadingCourse === 'py' ? 'Loading...' : 'Start Python'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => router.push('/today')}
            >
              Skip setup →
            </Button>
          </div>
        </header>

        <GlassSetupWizard />
      </div>
    </AppShell>
  );
}
