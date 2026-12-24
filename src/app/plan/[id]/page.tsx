'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Plus, Play, Lock, Unlock, Trash2, Check } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { createId } from '@/lib/utils';
import type { Course, StudyTask, Topic } from '@/lib/contracts/entities';

export default function PlanDetailPage() {
  const params = useParams<{ id: string }>();
  const courseId = decodeURIComponent(params.id || '');
  const { pushToast } = useApp();

  const [course, setCourse] = useState<Course | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMins, setNewTaskMins] = useState(15);

  const load = useCallback(async () => {
    await seedChemistryDemo();
    const c = (await db.courses.get(courseId)) ?? (await db.courses.toArray())[0];
    if (!c) return;
    setCourse(c);
    const [top, t] = await Promise.all([
      db.topics.where('courseId').equals(c.id).sortBy('orderIndex'),
      db.tasks.where('courseId').equals(c.id).sortBy('orderIndex'),
    ]);
    setTopics(top);
    setTasks(t);
  }, [courseId]);

  useEffect(() => {
    let active = true;
    async function init() {
      await seedChemistryDemo();
      const c = (await db.courses.get(courseId)) ?? (await db.courses.toArray())[0];
      if (!c || !active) return;
      const [top, t] = await Promise.all([
        db.topics.where('courseId').equals(c.id).sortBy('orderIndex'),
        db.tasks.where('courseId').equals(c.id).sortBy('orderIndex'),
      ]);
      if (!active) return;
      setCourse(c);
      setTopics(top);
      setTasks(t);
    }
    init();
    return () => {
      active = false;
    };
  }, [courseId]);

  const updateTaskField = async (taskId: string, patch: Partial<StudyTask>) => {
    await db.tasks.update(taskId, { ...patch, updatedAt: new Date().toISOString() });
    await load();
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !newTaskTitle.trim()) return;
    const now = new Date().toISOString();
    const topicId = topics[0]?.id ?? createId('topic');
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
      plannedMinutes: Math.max(5, Math.min(120, newTaskMins)),
      orderIndex: tasks.length + 1,
      dueAt: course.deadline,
      status: 'pending',
      lockedByUser: false,
      sourceRefs: [],
      createdAt: now,
      updatedAt: now,
    });
    setNewTaskTitle('');
    pushToast({ title: 'Task added to course plan', variant: 'success' });
    await load();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-semibold text-[#8DD6FF] uppercase tracking-wider">
              Course → Chapter → Question Group → Task
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              {course?.title ?? 'Course Breakdown'}
            </h1>
            <p className="text-xs text-[#8A8F98] mt-1">
              Edit task names, estimated minutes, marks, locks, or completion status cleanly.
            </p>
          </div>
          <Link href="/today">
            <Button variant="mint">Open Today&apos;s Focus</Button>
          </Link>
        </header>

        <div className="space-y-3">
          {tasks.map((task) => (
            <div
              key={task.id}
              className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9198A1]">
                <span>
                  {task.chapterTitle} → <strong className="text-[#8DD6FF]">{task.questionGroup}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateTaskField(task.id, { lockedByUser: !task.lockedByUser })}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border ${
                      task.lockedByUser
                        ? 'border-[#3FB950]/45 text-[#3FB950] bg-[#238636]/15'
                        : 'border-[#30363D] text-[#8A8F98]'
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
                        ? 'border-[#3FB950]/45 text-[#3FB950] bg-[#238636]/15'
                        : 'border-[#30363D] text-[#8A8F98]'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                    {task.status === 'completed' ? 'Done' : 'Mark Done'}
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-[1fr_100px_100px_auto] gap-3 items-center">
                <input
                  value={task.title}
                  onChange={(e) => updateTaskField(task.id, { title: e.target.value })}
                  aria-label="Task title"
                  className="rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC]"
                />
                <label className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                  Min:
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={task.plannedMinutes}
                    onChange={(e) =>
                      updateTaskField(task.id, {
                        plannedMinutes: Math.max(5, Number(e.target.value) || 15),
                      })
                    }
                    className="w-16 rounded-[6px] bg-[#08090A] border border-[#30363D] px-2 py-1.5 text-xs text-[#F0F6FC] font-timer"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs text-[#9198A1]">
                  Marks:
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={task.marks ?? ''}
                    placeholder="—"
                    onChange={(e) =>
                      updateTaskField(task.id, {
                        marks: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-16 rounded-[6px] bg-[#08090A] border border-[#30363D] px-2 py-1.5 text-xs text-[#F0F6FC] font-timer"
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
                      await db.tasks.delete(task.id);
                      await load();
                    }}
                    aria-label="Delete task"
                    className="p-2 rounded-[6px] text-[#8A8F98] hover:text-[#F85149]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleAddTask}
          className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-4 flex flex-wrap items-center gap-3"
        >
          <input
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Add new task or question group..."
            className="flex-1 min-w-[200px] rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
          />
          <input
            type="number"
            min={5}
            max={120}
            value={newTaskMins}
            onChange={(e) => setNewTaskMins(Number(e.target.value))}
            className="w-20 rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC] font-timer"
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
