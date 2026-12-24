'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, Play } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { db, seedChemistryDemo } from '@/lib/local/db';
import type { Course, ReviewScheduleItem, StudyTask, WeekdayAvailability } from '@/lib/contracts/entities';

const DAYS: Array<{ key: keyof WeekdayAvailability; label: string }> = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
];

export default function CalendarPage() {
  const [course, setCourse] = useState<Course | null>(null);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [reviews, setReviews] = useState<ReviewScheduleItem[]>([]);

  useEffect(() => {
    let active = true;
    async function init() {
      await seedChemistryDemo();
      const [c, t, r] = await Promise.all([
        db.courses.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
        db.reviews.toArray(),
      ]);
      if (!active) return;
      setCourse(c[0] ?? null);
      setTasks(t);
      setReviews(r.filter((item) => item.status === 'open'));
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  const updateDayMinutes = async (day: keyof WeekdayAvailability, mins: number) => {
    if (!course) return;
    const nextAvail = { ...course.availability, [day]: Math.max(10, Math.min(600, mins)) };
    await db.courses.update(course.id, { availability: nextAvail, updatedAt: new Date().toISOString() });
    setCourse({ ...course, availability: nextAvail });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <header>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8DD6FF]">
            <Calendar className="w-3.5 h-3.5" />
            AI Timetable &amp; Spaced Revision Queue
          </span>
          <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
            Weekly Time Budget &amp; Schedule
          </h1>
        </header>

        {course && (
          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
              Daily Study Availability (Minutes per Weekday)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {DAYS.map((d) => (
                <label
                  key={d.key}
                  className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex flex-col gap-1.5 text-xs"
                >
                  <span className="font-semibold text-[#8A8F98]">{d.label}</span>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    value={course.availability[d.key]}
                    onChange={(e) => updateDayMinutes(d.key, Number(e.target.value))}
                    className="w-full rounded-[6px] bg-[#08090A] border border-[#23252A] px-2 py-1.5 font-timer text-sm text-[#F7F8F8]"
                  />
                </label>
              ))}
            </div>
          </section>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <section className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-3">
            <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
              Upcoming Time Blocks
            </h2>
            <div className="space-y-2">
              {tasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-[8px] bg-[#161B22] border border-[#30363D] p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#F0F6FC] truncate">{t.title}</p>
                    <p className="text-[#9198A1] inline-flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3 text-[#3FB950]" />
                      {t.plannedMinutes} min • {t.status}
                    </p>
                  </div>
                  <Link href={`/study/${t.id}`}>
                    <Button size="sm" variant="secondary">
                      <Play className="w-3 h-3" />
                      Open
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-3">
            <h2 className="font-heading text-sm font-semibold text-[#F0F6FC]">
              Adaptive Spaced Revision Queue (1d → 3d → 7d)
            </h2>
            {reviews.length === 0 ? (
              <p className="text-xs text-[#9198A1]">
                No spaced reviews scheduled yet. Complete a recall verification check to populate your 1 / 3 / 7 day queue.
              </p>
            ) : (
              <div className="space-y-2">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-[8px] bg-[#161B22] border border-[#30363D] p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[#F0F6FC]">{r.taskTitle}</p>
                      <p className="text-[#8DD6FF] mt-0.5">
                        +{r.intervalStep}d review • Due {new Date(r.dueAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Link href={`/recall/${r.taskId}`}>
                      <Button size="sm" variant="mint">
                        Verify (+5 XP)
                      </Button>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
