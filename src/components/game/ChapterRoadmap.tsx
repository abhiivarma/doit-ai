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
        const allPriorDone = idx === 0 || sorted.slice(0, idx).every((t) => t.status === 'completed');
        const locked = Boolean(task.isBossChallenge && !allPriorDone && !done);
        const accuracy = task.lastRecallAccuracy ?? (done && task.lastVerificationMode ? 100 : 0);

        return (
          <div key={task.id} className="relative flex items-center gap-4">
            {idx < sorted.length - 1 && (
              <div
                aria-hidden="true"
                className={`absolute left-7 top-16 w-0.5 h-8 ${
                  done ? 'bg-[#27A644]' : 'bg-[#23252A]'
                }`}
              />
            )}

            <div className="shrink-0">
              {locked ? (
                <div className="w-14 h-14 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-[#62666D]">
                  <Lock className="w-5 h-5" />
                </div>
              ) : (
                <ProgressRing
                  value={accuracy}
                  size={56}
                  color={done ? '#27A644' : task.isBossChallenge ? '#E3B341' : '#5E6AD2'}
                  trackColor="#23252A"
                  label={done ? '✓' : `${idx + 1}`}
                />
              )}
            </div>

            <div
              className={`flex-1 min-w-0 rounded-[12px] border p-4 transition ${
                task.isBossChallenge
                  ? 'bg-[#141516] border-[#E3B341]/45'
                  : done
                    ? 'bg-[#0F1011] border-[#27A644]/45'
                    : 'bg-[#0F1011] border-[#23252A] hover:border-[#8B949E]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D0D6E0]">
                      {task.chapterTitle}
                    </span>
                    {task.isBossChallenge && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-game font-bold px-2 py-0.5 rounded-full bg-[#E3B341]/15 text-[#E3B341] border border-[#E3B341]/35">
                        <Swords className="w-3 h-3" />
                        BOSS CHALLENGE
                      </span>
                    )}
                    {done && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#27A644] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mastered
                      </span>
                    )}
                  </div>
                  <h3 className="font-heading text-sm font-semibold text-[#F7F8F8] truncate">
                    {task.title}
                  </h3>
                  <p className="text-xs text-[#8A8F98]">
                    {task.plannedMinutes} min • {task.completionEvidence}
                  </p>
                  {locked && (
                    <p className="text-[11px] text-[#E3B341] inline-flex items-center gap-1 pt-0.5">
                      <Lock className="w-3 h-3" />
                      Complete all prior chapter levels to unlock
                    </p>
                  )}
                </div>

                {!locked && (
                  <Link
                    href={`/study/${task.id}`}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] text-xs font-medium min-h-[36px] transition ${
                      done
                        ? 'bg-[#18191A] text-[#F7F8F8] border border-[#23252A] hover:bg-[#23252A]'
                        : 'bg-[#F7F8F8] text-[#08090A] border border-white/80 hover:bg-[#FFFFFF]'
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
