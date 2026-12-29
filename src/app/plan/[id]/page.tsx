'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Plus, Play, Lock, Unlock, Trash2, Check, ArrowLeft } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { createId } from '@/lib/utils';
import type { Course, StudyTask, Topic } from '@/lib/contracts/entities';

interface TaskDraft {
  title: string;
  plannedMinutes: string;
  marks: string;
}

export default function PlanDetailPage() {
  const params = useParams<{ id: string }>();
  const rawCourseId = params?.id || '';
  let courseId = rawCourseId;
  try {
    courseId = decodeURIComponent(rawCourseId);
  } catch {
    courseId = rawCourseId;
  }
  const { pushToast } = useApp();

  const [course, setCourse] = useState<Course | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TaskDraft>>({});
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMins, setNewTaskMins] = useState('15');

  const syncDraftsFromTasks = (loadedTasks: StudyTask[]) => {
    const next: Record<string, TaskDraft> = {};
    for (const t of loadedTasks) {
      next[t.id] = {
        title: t.title,
        plannedMinutes: String(t.plannedMinutes),
        marks: t.marks !== null && t.marks !== undefined ? String(t.marks) : '',
      };
    }
    setDrafts(next);
  };

  const load = useCallback(async () => {
    try {
      await seedChemistryDemo();
      const c = await db.courses.get(courseId);
      if (!c) {
        setCourse(null);
        setNotFound(true);
        return;
      }
      setNotFound(false);
      setCourse(c);
      const [top, t] = await Promise.all([
        db.topics.where('courseId').equals(c.id).sortBy('orderIndex'),
        db.tasks.where('courseId').equals(c.id).sortBy('orderIndex'),
      ]);
      setTopics(top);
      setTasks(t);
      syncDraftsFromTasks(t);
    } catch (err) {
      pushToast({
        title: 'Could not load course breakdown',
        description: err instanceof Error ? err.message : 'IndexedDB read failed.',
        variant: 'warning',
      });
    } finally {
      setLoading(false);
    }
  }, [courseId, pushToast]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        await seedChemistryDemo();
        const c = await db.courses.get(courseId);
        if (!active) return;
        if (!c) {
          setCourse(null);
          setNotFound(true);
          setLoading(false);
          return;
        }
        const [top, t] = await Promise.all([
          db.topics.where('courseId').equals(c.id).sortBy('orderIndex'),
          db.tasks.where('courseId').equals(c.id).sortBy('orderIndex'),
        ]);
        if (!active) return;
        setNotFound(false);
        setCourse(c);
        setTopics(top);
        setTasks(t);
        syncDraftsFromTasks(t);
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load course breakdown',
          description: err instanceof Error ? err.message : 'IndexedDB read failed.',
          variant: 'warning',
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [courseId, pushToast]);

  const updateTaskField = async (taskId: string, patch: Partial<StudyTask>) => {
    const nowIso = new Date().toISOString();
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, ...patch, updatedAt: nowIso } : t))
    );
    try {
      await db.tasks.update(taskId, { ...patch, updatedAt: nowIso });
    } catch (err) {
      pushToast({
        title: 'Failed to save task change',
        description: err instanceof Error ? err.message : 'IndexedDB write failed.',
        variant: 'warning',
      });
      await load();
    }
  };

  const commitDraftField = async (task: StudyTask, field: keyof TaskDraft) => {
    const draft = drafts[task.id];
    if (!draft) return;

    if (field === 'title') {
      const clean = draft.title.trim();
      if (!clean) {
        setDrafts((prev) => ({
          ...prev,
          [task.id]: { ...draft, title: task.title },
        }));
        return;
      }
      if (clean !== task.title) {
        await updateTaskField(task.id, { title: clean });
      }
      return;
    }

    if (field === 'plannedMinutes') {
      const parsed = Number(draft.plannedMinutes);
      const clamped = Number.isFinite(parsed)
        ? Math.max(5, Math.min(180, Math.round(parsed)))
        : task.plannedMinutes;
      setDrafts((prev) => ({
        ...prev,
        [task.id]: { ...draft, plannedMinutes: String(clamped) },
      }));
      if (clamped !== task.plannedMinutes) {
        await updateTaskField(task.id, { plannedMinutes: clamped });
      }
      return;
    }

    if (field === 'marks') {
      const raw = draft.marks.trim();
      const parsed = raw === '' ? null : Math.max(0, Math.min(100, Math.round(Number(raw) || 0)));
      setDrafts((prev) => ({
        ...prev,
        [task.id]: { ...draft, marks: parsed === null ? '' : String(parsed) },
      }));
      if (parsed !== (task.marks ?? null)) {
        await updateTaskField(task.id, { marks: parsed });
      }
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !newTaskTitle.trim()) return;
    try {
      const now = new Date().toISOString();
      const topicId = topics[0]?.id ?? createId('topic');
      const maxOrder = tasks.reduce((m, t) => Math.max(m, t.orderIndex), 0);
      const mins = Math.max(5, Math.min(120, Math.round(Number(newTaskMins) || 15)));

      await db.transaction('rw', [db.topics, db.tasks], async () => {
        if (topics.length === 0) {
          await db.topics.put({
            id: topicId,
            ownerId: GUEST_OWNER_ID,
            courseId: course.id,
            parentId: null,
            chapterTitle: course.title,
            title: newTaskTitle.trim(),
            confidence: 3,
            orderIndex: 1,
            createdAt: now,
          });
        }

        await db.tasks.put({
          id: createId('task'),
          ownerId: GUEST_OWNER_ID,
          courseId: course.id,
          topicId,
          chapterTitle: topics[0]?.chapterTitle ?? course.title,
          questionGroup: 'Custom Block',
          title: newTaskTitle.trim(),
          objective: `Explain and verify understanding of ${newTaskTitle.trim()}`,
          completionEvidence: 'Short recall explanation',
          marks: null,
          plannedMinutes: mins,
          orderIndex: maxOrder + 1,
          dueAt: course.deadline,
          status: 'pending',
          lockedByUser: false,
          sourceRefs: [],
          createdAt: now,
          updatedAt: now,
        });
      });
      setNewTaskTitle('');
      setNewTaskMins('15');
      pushToast({ title: 'Task added to course plan', variant: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Could not add task',
        description: err instanceof Error ? err.message : 'IndexedDB write failed.',
        variant: 'warning',
      });
    }
  };

  if (!loading && notFound) {
    return (
      <AppShell>
        <div className="max-w-xl mx-auto py-12 text-center space-y-4">
          <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">Course not found</h1>
          <p className="text-sm text-[#8A8F98]">
            This course ID does not exist in your local workspace. Select an existing course or upload a new syllabus.
          </p>
          <div className="flex justify-center gap-3">
            <Link href="/plan">
              <Button variant="mint">
                <ArrowLeft className="w-4 h-4" />
                Back to My Courses
              </Button>
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/plan" className="inline-flex items-center gap-1 text-xs text-[#8A8F98] hover:text-[#F7F8F8] mb-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              All Courses
            </Link>
            <span className="block text-xs font-semibold text-[#D0D6E0] uppercase tracking-wider">
              Course → Chapter → Question Group → Task
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              {course?.title ?? 'Course Breakdown'}
            </h1>
            <p className="text-xs text-[#8A8F98] mt-1">
              Edit task names, estimated minutes, marks, locks, or completion status cleanly.
            </p>
          </div>
          <Link
            href="/today"
            onClick={() => {
              if (course) setSavedActiveCourseId(course.id);
            }}
          >
            <Button variant="mint">Open Today&apos;s Focus</Button>
          </Link>
        </header>

        <div className="space-y-3">
          {tasks.map((task) => {
            const draft = drafts[task.id] ?? {
              title: task.title,
              plannedMinutes: String(task.plannedMinutes),
              marks: task.marks !== null && task.marks !== undefined ? String(task.marks) : '',
            };
            return (
              <div
                key={task.id}
                className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A8F98]">
                  <span>
                    {task.chapterTitle} → <strong className="text-[#D0D6E0]">{task.questionGroup}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateTaskField(task.id, { lockedByUser: !task.lockedByUser })}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border ${
                        task.lockedByUser
                          ? 'border-[#27A644]/45 text-[#27A644] bg-[#27A644]/15'
                          : 'border-[#23252A] text-[#8A8F98]'
                      }`}
                    >
                      {task.lockedByUser ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {task.lockedByUser ? 'Locked' : 'Flexible'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateTaskField(task.id, {
                          status: task.status === 'completed' ? 'pending' : 'completed',
                        })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border ${
                        task.status === 'completed'
                          ? 'border-[#27A644]/45 text-[#27A644] bg-[#27A644]/15'
                          : 'border-[#23252A] text-[#8A8F98]'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                      {task.status === 'completed' ? 'Done' : 'Mark Done'}
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-[1fr_100px_100px_auto] gap-3 items-center">
                  <input
                    value={draft.title}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [task.id]: { ...draft, title: e.target.value },
                      }))
                    }
                    onBlur={() => void commitDraftField(task, 'title')}
                    aria-label="Task title"
                    className="rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-[#8A8F98]">
                    Min:
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={draft.plannedMinutes}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [task.id]: { ...draft, plannedMinutes: e.target.value },
                        }))
                      }
                      onBlur={() => void commitDraftField(task, 'plannedMinutes')}
                      className="w-16 rounded-[6px] bg-[#08090A] border border-[#23252A] px-2 py-1.5 text-xs text-[#F7F8F8] font-timer"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-[#8A8F98]">
                    Marks:
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={draft.marks}
                      placeholder="—"
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [task.id]: { ...draft, marks: e.target.value },
                        }))
                      }
                      onBlur={() => void commitDraftField(task, 'marks')}
                      className="w-16 rounded-[6px] bg-[#08090A] border border-[#23252A] px-2 py-1.5 text-xs text-[#F7F8F8] font-timer placeholder:text-[#8594AA]"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <Link href={`/study/${task.id}`}>
                      <Button size="sm" variant="mint">
                        <Play className="w-3.5 h-3.5" />
                        Study
                      </Button>
                    </Link>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await db.tasks.delete(task.id);
                          await load();
                        } catch (err) {
                          pushToast({
                            title: 'Could not delete task',
                            description: err instanceof Error ? err.message : 'Database error.',
                            variant: 'warning',
                          });
                        }
                      }}
                      aria-label="Delete task"
                      className="p-2 rounded-[6px] text-[#8A8F98] hover:text-[#F85149]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleAddTask}
          className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 flex flex-wrap items-center gap-3"
        >
          <input
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Add new task or question group..."
            className="flex-1 min-w-[200px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
          />
          <input
            type="number"
            min={5}
            max={120}
            aria-label="New task minutes"
            value={newTaskMins}
            onChange={(e) => setNewTaskMins(e.target.value)}
            onBlur={() => {
              const clamped = Math.max(5, Math.min(120, Math.round(Number(newTaskMins) || 15)));
              setNewTaskMins(String(clamped));
            }}
            className="w-20 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
          />
          <Button type="submit" variant="violet">
            <Plus className="w-4 h-4" />
            Add Block
          </Button>
        </form>
      </div>
    </AppShell>
  );
}
