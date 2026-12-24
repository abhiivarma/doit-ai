'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Map, Swords } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { ChapterRoadmap } from '@/components/game/ChapterRoadmap';
import { db, seedChemistryDemo } from '@/lib/local/db';
import type { Course, StudyTask } from '@/lib/contracts/entities';

export default function RoadmapPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');

  useEffect(() => {
    async function load() {
      await seedChemistryDemo();
      const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.orderBy('orderIndex').toArray()]);
      setCourses(c);
      setTasks(t);
      if (c[0]) setSelectedCourseId(c[0].id);
    }
    load();
  }, []);

  const visibleTasks = tasks.filter((t) => !selectedCourseId || t.courseId === selectedCourseId);
  const bossTask = visibleTasks.find((t) => t.isBossChallenge);

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8DD6FF]">
              <Map className="w-3.5 h-3.5" />
              Interactive Mastery Path
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Chapter Learning Roadmap
            </h1>
          </div>

          {courses.length > 1 && (
            <select
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </header>

        <ChapterRoadmap tasks={visibleTasks} />

        {bossTask && (
          <div className="rounded-[12px] bg-[#0D1117] border border-[#E3B341]/45 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-game font-bold text-[#E3B341]">
                <Swords className="w-4 h-4" />
                CHAPTER BOSS BATTLE
              </div>
              <p className="text-sm font-semibold text-[#F0F6FC]">{bossTask.title}</p>
              <p className="text-xs text-[#9198A1]">
                Complete prior chapter levels to unlock the final synthesis verification challenge.
              </p>
            </div>
            <Link href={`/recall/${bossTask.id}`}>
              <Button variant="gold">Challenge Boss</Button>
            </Link>
          </div>
        )}
      </div>
    </AppShell>
  );
}
