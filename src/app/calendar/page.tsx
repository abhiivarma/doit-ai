'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Calendar, Clock, Play, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { buildDatedExamTimetable } from '@/features/learning/planner';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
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
  const [examDate, setExamDate] = useState(() => new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10));
  const [examTime, setExamTime] = useState('09:00');
  const [dailyStartTime, setDailyStartTime] = useState('18:00');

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
      const primary = resolveActiveCourse(c);
      setCourse(primary);
      if (primary?.deadline) {
        const dl = primary.deadline;
        if (dl.includes('T')) {
          setExamDate(dl.slice(0, 10));
          setExamTime(dl.slice(11, 16) || '09:00');
        }
      }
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

  const saveExamDeadline = async (nextDate: string, nextTime: string) => {
    setExamDate(nextDate);
    setExamTime(nextTime);
    if (!course) return;
    await db.courses.update(course.id, {
      deadline: `${nextDate}T${nextTime || '09:00'}:00`,
      updatedAt: new Date().toISOString(),
    });
  };

  const timetable = useMemo(() => {
    const activeTasks = course ? tasks.filter((t) => t.courseId === course.id) : tasks;
    const list = activeTasks.length > 0 ? activeTasks : tasks;
    return buildDatedExamTimetable({
      courseTitle: course?.title ?? 'Study Plan',
      examDate,
      examTime,
      dailyStudyMinutes: course?.availability.mon ?? 60,
      preferredStartTime: dailyStartTime,
      tasks: list.map((t) => ({
        id: t.id,
        title: t.title,
        chapterTitle: t.chapterTitle,
        objective: t.objective,
        plannedMinutes: t.plannedMinutes,
        status: t.status,
      })),
    });
  }, [course, dailyStartTime, examDate, examTime, tasks]);

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
              <Calendar className="w-3.5 h-3.5" />
              AI Timetable &amp; Spaced Revision Queue
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Exam Date Timetable &amp; Weekly Time Budget
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-[#0F1011] border border-[#23252A] px-3.5 py-2.5 text-xs">
            <label className="inline-flex items-center gap-1.5 text-[#8A8F98]">
              Exam Date:
              <input
                type="date"
                value={examDate}
                onChange={(e) => saveExamDeadline(e.target.value, examTime)}
                className="rounded bg-[#08090A] border border-[#23252A] px-2 py-1 text-[#F7F8F8] font-timer"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[#8A8F98]">
              Exam Time:
              <input
                type="time"
                value={examTime}
                onChange={(e) => saveExamDeadline(examDate, e.target.value)}
                className="rounded bg-[#08090A] border border-[#23252A] px-2 py-1 text-[#F7F8F8] font-timer"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[#8A8F98]">
              Daily Start:
              <input
                type="time"
                value={dailyStartTime}
                onChange={(e) => setDailyStartTime(e.target.value)}
                className="rounded bg-[#08090A] border border-[#23252A] px-2 py-1 text-[#F7F8F8] font-timer"
              />
            </label>
          </div>
        </header>

        {/* Dated Auto-Scheduled Exam Timetable */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#27A644]">
                <Sparkles className="w-3.5 h-3.5" />
                {timetable.remainingLabel}
              </span>
              <h2 className="font-heading text-base font-semibold text-[#F7F8F8] mt-0.5">
                {timetable.courseTitle} — Day-by-Day Schedule ({timetable.studyDaysCount} study + {timetable.revisionReserveDays} revision reserve day(s))
              </h2>
            </div>
            <Link href="/rooms">
              <Button size="sm" variant="secondary">
                Share in Discord Study Room
              </Button>
            </Link>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {timetable.days.map((day) => (
              <div
                key={day.dateIso}
                className={`rounded-[10px] border p-3.5 space-y-2.5 ${
                  day.isRevisionDay
                    ? 'bg-[#141516] border-[#E3B341]/45'
                    : 'bg-[#141516]/75 border-[#23252A]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#F7F8F8]">
                    Day {day.dayNumber} • {day.dayLabel}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                      day.isRevisionDay
                        ? 'bg-[#E3B341]/15 text-[#E3B341]'
                        : 'bg-[#27A644]/20 text-[#27A644]'
                    }`}
                  >
                    {day.isRevisionDay ? 'Revision Reserve' : `${day.totalMinutes}m`}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {day.slots.map((slot) => (
                    <div
                      key={slot.slotId}
                      className="rounded-[7px] bg-[#0F1011] border border-[#18191A] px-2.5 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-timer text-[11px] text-[#D0D6E0]">
                          {slot.startTime}–{slot.endTime} ({slot.plannedMinutes}m)
                        </p>
                        <p className="text-[#F7F8F8] font-medium truncate">{slot.title}</p>
                      </div>
                      {slot.taskId && (
                        <Link href={`/study/${slot.taskId}`} className="shrink-0">
                          <Button size="sm" variant="mint">
                            <Play className="w-3 h-3" />
                            Go
                          </Button>
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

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
          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
              All Planned Study Blocks
            </h2>
            <div className="space-y-2">
              {tasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#F7F8F8] truncate">{t.title}</p>
                    <p className="text-[#8A8F98] inline-flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3 text-[#27A644]" />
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

          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
              Adaptive Spaced Revision Queue (1d → 3d → 7d)
            </h2>
            {reviews.length === 0 ? (
              <p className="text-xs text-[#8A8F98]">
                No spaced reviews scheduled yet. Complete a recall verification check to populate your 1 / 3 / 7 day queue.
              </p>
            ) : (
              <div className="space-y-2">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[#F7F8F8]">{r.taskTitle}</p>
                      <p className="text-[#D0D6E0] mt-0.5">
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
