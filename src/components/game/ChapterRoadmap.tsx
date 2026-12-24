'use client';

import Link from 'next/link';
import { Lock, CheckCircle2, Play, Swords } from 'lucide-react';
import type { StudyTask } from '@/lib/contracts/entities';
import { ProgressRing } from '@/components/ui/ProgressRing';

export function ChapterRoadmap({ tasks }: { tasks: StudyTask[] }) {
  const sorted = [...tasks].sort((a, b) => a.orderIndex - b.orderIndex);

  return (
    <div className="space-y-4">
      {sorted.map((task, idx) => {
        const done = task.status === 'completed';
        const prevDone = idx === 0 || sorted[idx - 1].status === 'completed';
        const locked = Boolean(task.isBossChallenge && !prevDone && !done);
        const accuracy = task.lastRecallAccuracy ?? (done ? 100 : 0);

        return (
          <div key={task.id} className="relative flex items-center gap-4">
            {idx < sorted.length - 1 && (
              <div
                aria-hidden="true"
                className={`absolute left-7 top-16 w-0.5 h-8 ${
                  done ? 'bg-[#3FB950]' : 'bg-[#30363D]'
                }`}
              />
            )}

            <div className="shrink-0">
              {locked ? (
                <div className="w-14 h-14 rounded-full bg-[#161B22] border border-[#30363D] flex items-center justify-center text-[#62666D]">
                  <Lock className="w-5 h-5" />
                </div>
              ) : (
                <ProgressRing
                  value={accuracy}
                  size={56}
                  color={done ? '#3FB950' : task.isBossChallenge ? '#E3B341' : '#58A6FF'}
                  trackColor="#30363D"
                  label={done ? '✓' : `${idx + 1}`}
                />
              )}
            </div>

            <div
              className={`flex-1 rounded-[12px] border p-4 transition ${
                task.isBossChallenge
                  ? 'bg-[#161B22] border-[#E3B341]/45'
                  : done
                    ? 'bg-[#0D1117] border-[#3FB950]/45'
                    : 'bg-[#0D1117] border-[#30363D] hover:border-[#8B949E]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8DD6FF]">
                      {task.chapterTitle}
                    </span>
                    {task.isBossChallenge && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-game font-bold px-2 py-0.5 rounded-full bg-[#E3B341]/15 text-[#E3B341] border border-[#E3B341]/35">
                        <Swords className="w-3 h-3" />
                        BOSS CHALLENGE
                      </span>
                    )}
                    {done && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mastered
                      </span>
                    )}
                  </div>
                  <h3 className="font-heading text-sm font-semibold text-[#F0F6FC] truncate">
                    {task.title}
                  </h3>
                  <p className="text-xs text-[#9198A1]">
                    {task.plannedMinutes} min • {task.completionEvidence}
                  </p>
                </div>

                {!locked && (
                  <Link
                    href={`/study/${task.id}`}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] text-xs font-medium min-h-[36px] transition ${
                      done
                        ? 'bg-[#21262D] text-[#F0F6FC] border border-[#30363D] hover:bg-[#30363D]'
                        : 'bg-[#238636] text-[#FFFFFF] border border-[#3FB950]/45 hover:bg-[#2EA043]'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    {done ? 'Review' : 'Start Level'}
                  </Link>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
