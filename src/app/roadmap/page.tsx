'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Lock, Map, Swords } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { ChapterRoadmap } from '@/components/game/ChapterRoadmap';
import { useApp } from '@/components/providers/AppProvider';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, seedChemistryDemo } from '@/lib/local/db';
import type { Course, StudyTask } from '@/lib/contracts/entities';

export default function RoadmapPage() {
  const { pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await seedChemistryDemo();
        const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.orderBy('orderIndex').toArray()]);
        if (!active) return;
        setCourses(c);
        setTasks(t);
        const preferred = resolveActiveCourse(c);
        if (preferred) setSelectedCourseId(preferred.id);
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load chapter roadmap',
          description: err instanceof Error ? err.message : 'Local database read failed.',
          variant: 'warning',
        });
      } finally {
        if (active) setLoaded(true);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [pushToast]);

  const activeCourse = courses.find((c) => c.id === selectedCourseId) ?? resolveActiveCourse(courses);
  const visibleTasks = activeCourse
    ? tasks
        .filter((t) => t.courseId === activeCourse.id)
        .sort((a, b) => a.orderIndex - b.orderIndex)
    : [];
  const bossTask =
    visibleTasks.find((t) => t.isBossChallenge && t.status !== 'completed') ??
    visibleTasks.find((t) => t.isBossChallenge);
  const bossIndex = bossTask ? visibleTasks.findIndex((t) => t.id === bossTask.id) : -1;
  const bossLocked = Boolean(
    bossTask &&
      bossTask.status !== 'completed' &&
      bossIndex > 0 &&
      visibleTasks.slice(0, bossIndex).some((t) => t.status !== 'completed')
  );

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
              <Map className="w-3.5 h-3.5" />
              Interactive Mastery Path
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Chapter Learning Roadmap
            </h1>
            {activeCourse && (
              <p className="text-xs text-[#8A8F98] mt-0.5">{activeCourse.title}</p>
            )}
          </div>

          {courses.length > 1 && (
            <select
              aria-label="Select course roadmap"
              value={activeCourse?.id ?? ''}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSavedActiveCourseId(e.target.value);
              }}
              style={{ colorScheme: 'dark' }}
              className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] max-w-full"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </header>

        {loaded && visibleTasks.length === 0 ? (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 text-center space-y-3">
            <p className="text-sm text-[#8A8F98]">
              No roadmap tasks found for this course yet. Upload a syllabus or add study blocks to build your mastery path.
            </p>
            <div className="flex justify-center gap-2">
              <Link href="/plan">
                <Button variant="mint" size="sm">Create Course Plan</Button>
              </Link>
              <Link href="/onboarding">
                <Button variant="secondary" size="sm">Open Setup Wizard</Button>
              </Link>
            </div>
          </div>
        ) : (
          <ChapterRoadmap tasks={visibleTasks} />
        )}

        {bossTask && (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#E3B341]/45 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-game font-bold text-[#E3B341]">
                <Swords className="w-4 h-4" />
                CHAPTER BOSS BATTLE
              </div>
              <p className="text-sm font-semibold text-[#F7F8F8]">{bossTask.title}</p>
              <p className="text-xs text-[#8A8F98]">
                {bossLocked
                  ? 'Complete all prior chapter levels above to unlock the final synthesis verification challenge.'
                  : 'All prior chapter levels complete — challenge the final synthesis verification!'}
              </p>
            </div>
            {bossLocked ? (
              <Button variant="secondary" disabled>
                <Lock className="w-3.5 h-3.5" />
                Complete Prior Levels to Unlock
              </Button>
            ) : (
              <Link href={`/recall/${bossTask.id}`}>
                <Button variant="gold">Challenge Boss</Button>
              </Link>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
