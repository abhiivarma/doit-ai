'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Calendar, Clock, Play, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { buildDatedExamTimetable } from '@/features/learning/planner';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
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

const WEEKDAY_BY_UTC_DAY: Array<keyof WeekdayAvailability> = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

const EMPTY_SUBSCRIBE = () => () => {};

function formatLocalDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CalendarPage() {
  const { pushToast } = useApp();
  const todayIso = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => formatLocalDateIso(new Date()),
    () => ''
  );
  const mounted = todayIso !== '';
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [reviews, setReviews] = useState<ReviewScheduleItem[]>([]);
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('09:00');
  const [dailyStartTime, setDailyStartTime] = useState('18:00');
  const [dayDrafts, setDayDrafts] = useState<Partial<Record<keyof WeekdayAvailability, string>>>({});

  useEffect(() => {
    let active = true;
    const defaultExam = formatLocalDateIso(new Date(Date.now() + 6 * 86_400_000));

    async function init() {
      try {
        await seedChemistryDemo();
        const [c, t, r] = await Promise.all([
          db.courses.toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
          db.reviews.toArray(),
        ]);
        if (!active) return;
        setCourses(c);
        const primary = resolveActiveCourse(c);
        if (primary) {
          setSelectedCourseId(primary.id);
          if (primary.deadline) {
            const parsedDate = primary.deadline.slice(0, 10);
            setExamDate(/^\d{4}-\d{2}-\d{2}$/.test(parsedDate) ? parsedDate : defaultExam);
            setExamTime(primary.deadline.includes('T') ? primary.deadline.slice(11, 16) || '09:00' : '09:00');
          } else {
            setExamDate(defaultExam);
          }
        } else {
          setExamDate(defaultExam);
        }
        setTasks(t);
        setReviews(r.filter((item) => item.status === 'open'));
      } catch (err) {
        if (active) {
          setExamDate(defaultExam);
          pushToast({
            title: 'Could not load calendar workspace',
            description: err instanceof Error ? err.message : 'Local storage read failed.',
            variant: 'warning',
          });
        }
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [pushToast]);

  const course = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? resolveActiveCourse(courses),
    [courses, selectedCourseId]
  );

  const handleSelectCourse = (nextId: string) => {
    setSelectedCourseId(nextId);
    setSavedActiveCourseId(nextId);
    setDayDrafts({});
    const nextCourse = courses.find((c) => c.id === nextId);
    if (nextCourse?.deadline) {
      const parsedDate = nextCourse.deadline.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(parsedDate)) {
        setExamDate(parsedDate);
      }
      setExamTime(nextCourse.deadline.includes('T') ? nextCourse.deadline.slice(11, 16) || '09:00' : '09:00');
    } else {
      setExamDate(formatLocalDateIso(new Date(Date.now() + 6 * 86_400_000)));
      setExamTime('09:00');
    }
  };

  const updateDayMinutes = async (day: keyof WeekdayAvailability, rawValue: string) => {
    setDayDrafts((prev) => ({ ...prev, [day]: rawValue }));
    if (!course || rawValue.trim() === '') return;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;

    const clamped = Math.max(10, Math.min(600, Math.round(parsed)));
    const nextAvail = { ...course.availability, [day]: clamped };
    const updatedAt = new Date().toISOString();
    try {
      await db.courses.update(course.id, { availability: nextAvail, updatedAt });
      setCourses((prev) =>
        prev.map((c) => (c.id === course.id ? { ...c, availability: nextAvail, updatedAt } : c))
      );
    } catch (err) {
      pushToast({
        title: 'Could not save weekday budget',
        description: err instanceof Error ? err.message : 'Database update failed.',
        variant: 'warning',
      });
    }
  };

  const commitDayMinutesBlur = (day: keyof WeekdayAvailability) => {
    if (!course) return;
    const raw = dayDrafts[day];
    if (raw === undefined) return;
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setDayDrafts((prev) => {
        const copy = { ...prev };
        delete copy[day];
        return copy;
      });
      return;
    }
    const clamped = Math.max(10, Math.min(600, Math.round(parsed)));
    setDayDrafts((prev) => ({ ...prev, [day]: String(clamped) }));
  };

  const saveExamDeadline = async (nextDate: string, nextTime: string) => {
    setExamDate(nextDate);
    setExamTime(nextTime);
    if (!course || !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
    let safeTime = '09:00';
    if (/^\d{1,2}:\d{2}$/.test(nextTime)) {
      const [h, m] = nextTime.split(':');
      safeTime = `${h.padStart(2, '0')}:${m}`;
    }
    const nextDeadline = `${nextDate}T${safeTime}:00`;
    const updatedAt = new Date().toISOString();
    try {
      await db.courses.update(course.id, {
        deadline: nextDeadline,
        updatedAt,
      });
      setCourses((prev) =>
        prev.map((c) => (c.id === course.id ? { ...c, deadline: nextDeadline, updatedAt } : c))
      );
    } catch (err) {
      pushToast({
        title: 'Could not update exam deadline',
        description: err instanceof Error ? err.message : 'Database update failed.',
        variant: 'warning',
      });
    }
  };

  const scopedTasks = useMemo(
    () => (course ? tasks.filter((t) => t.courseId === course.id) : tasks),
    [course, tasks]
  );

  const scopedTaskIds = useMemo(() => new Set(scopedTasks.map((t) => t.id)), [scopedTasks]);

  const scopedReviews = useMemo(
    () => reviews.filter((r) => scopedTaskIds.has(r.taskId)),
    [reviews, scopedTaskIds]
  );

  const weeklyAverageMinutes = useMemo(() => {
    if (!course) return 60;
    const vals = Object.values(course.availability);
    if (vals.length === 0) return 60;
    return Math.max(20, Math.round(vals.reduce((a, b) => a + b, 0) / vals.length));
  }, [course]);

  const timetable = useMemo(() => {
    if (!mounted || !todayIso) return null;
    const activeIncomplete = scopedTasks.filter((t) => t.status !== 'completed' && t.status !== 'skipped');
    const list = activeIncomplete.length > 0 ? activeIncomplete : scopedTasks;
    const safeExamDate = /^\d{4}-\d{2}-\d{2}$/.test(examDate) ? examDate : todayIso;
    return buildDatedExamTimetable({
      courseTitle: course?.title ?? 'Study Plan',
      examDate: safeExamDate,
      examTime,
      dailyStudyMinutes: weeklyAverageMinutes,
      weekdayAvailability: course?.availability,
      preferredStartTime: dailyStartTime,
      startDate: todayIso,
      tasks: list.map((t) => ({
        id: t.id,
        title: t.title,
        chapterTitle: t.chapterTitle,
        objective: t.objective,
        plannedMinutes: t.plannedMinutes,
        status: t.status,
      })),
    });
  }, [course, dailyStartTime, examDate, examTime, mounted, scopedTasks, todayIso, weeklyAverageMinutes]);

  return (
    <AppShell>
      <div className="space-y-6 min-w-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
              <Calendar className="w-3.5 h-3.5" />
              AI Timetable &amp; Spaced Revision Queue
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Exam Date Timetable &amp; Weekly Time Budget
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-[#0F1011] border border-[#23252A] px-3.5 py-2.5 text-xs max-w-full">
            {courses.length > 1 && (
              <label className="inline-flex items-center gap-1.5 text-[#8A8F98]">
                Course:
                <select
                  aria-label="Select calendar course"
                  value={course?.id ?? ''}
                  onChange={(e) => handleSelectCourse(e.target.value)}
                  style={{ colorScheme: 'dark' }}
                  className="rounded bg-[#08090A] border border-[#23252A] px-2 py-1 text-[#F7F8F8] max-w-[180px]"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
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
          {!timetable ? (
            <div className="space-y-3 py-2">
              <div className="h-4 w-48 rounded bg-[#141516] animate-pulse" />
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="h-28 rounded-[10px] bg-[#141516] border border-[#23252A]" />
                <div className="h-28 rounded-[10px] bg-[#141516] border border-[#23252A]" />
                <div className="h-28 rounded-[10px] bg-[#141516] border border-[#23252A]" />
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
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
                {timetable.days.map((day) => {
                  const [y, m, d] = day.dateIso.split('-').map(Number);
                  const weekdayKey = WEEKDAY_BY_UTC_DAY[new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()];
                  const dayBudget = course?.availability[weekdayKey];

                  return (
                    <div
                      key={day.dateIso}
                      className={`rounded-[10px] border p-3.5 space-y-2.5 min-w-0 ${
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
                          {day.isRevisionDay
                            ? 'Revision Reserve'
                            : dayBudget !== undefined
                              ? `${day.totalMinutes}m / ${dayBudget}m`
                              : `${day.totalMinutes}m`}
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
                  );
                })}
              </div>
            </>
          )}
        </section>

        {course && (
          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
                Daily Study Availability (Minutes per Weekday)
              </h2>
              <span className="text-xs text-[#8A8F98] font-timer">
                Weekly average: {weeklyAverageMinutes}m/day
              </span>
            </div>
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
                    value={dayDrafts[d.key] ?? String(course.availability?.[d.key] ?? 60)}
                    onChange={(e) => updateDayMinutes(d.key, e.target.value)}
                    onBlur={() => commitDayMinutesBlur(d.key)}
                    className="w-full rounded-[6px] bg-[#08090A] border border-[#23252A] px-2 py-1.5 font-timer text-sm text-[#F7F8F8]"
                  />
                </label>
              ))}
            </div>
          </section>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3 min-w-0">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
              Planned Study Blocks {course ? `(${course.title})` : ''}
            </h2>
            {scopedTasks.length === 0 ? (
              <p className="text-xs text-[#8A8F98]">
                No study blocks planned for this course yet.
              </p>
            ) : (
              <div className="space-y-2">
                {scopedTasks.map((t) => (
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
            )}
          </section>

          <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3 min-w-0">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
              Adaptive Spaced Revision Queue (1d → 3d → 7d)
            </h2>
            {scopedReviews.length === 0 ? (
              <p className="text-xs text-[#8A8F98]">
                No spaced reviews scheduled for this course yet. Complete a recall verification check to populate your 1 / 3 / 7 day queue.
              </p>
            ) : (
              <div className="space-y-2">
                {scopedReviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#F7F8F8] truncate">{r.taskTitle}</p>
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
