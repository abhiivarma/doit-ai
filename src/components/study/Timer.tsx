'use client';

import type { SessionLifecycleState, SessionMode } from '@/lib/contracts/entities';
import { formatDurationClock } from '@/features/session/clock';

export function StudyTimerDisplay({
  mode,
  state,
  plannedSeconds,
  activeSeconds,
  breakRemainingSeconds,
}: {
  mode: SessionMode;
  state: SessionLifecycleState;
  plannedSeconds: number;
  activeSeconds: number;
  breakRemainingSeconds: number;
}) {
  const isBreak = state === 'break';
  const displaySeconds = isBreak
    ? breakRemainingSeconds
    : mode === 'stopwatch'
      ? activeSeconds
      : Math.max(0, plannedSeconds - activeSeconds);

  const progress =
    isBreak || mode === 'stopwatch' || plannedSeconds <= 0
      ? 100
      : Math.min(100, Math.round((activeSeconds / plannedSeconds) * 100));

  const stateBadge =
    state === 'focusing'
      ? { label: 'Focusing', color: 'text-[#27A644] bg-[#27A644]/18 border-[#27A644]/40' }
      : state === 'checking'
        ? { label: 'Checking presence', color: 'text-[#F0B45C] bg-[#D29922]/15 border-[#D29922]/35' }
        : state === 'paused'
          ? { label: 'Paused', color: 'text-[#FF7B72] bg-[#F85149]/12 border-[#F85149]/35' }
          : state === 'break'
            ? { label: 'On break', color: 'text-[#D0D6E0] bg-[#5E6AD2]/15 border-[#5E6AD2]/35' }
            : { label: 'Ready', color: 'text-[#8A8F98] bg-[#141516] border-[#23252A]' };

  return (
    <div className="flex items-center gap-4">
      <div className="flex flex-col">
        <div className="flex items-center gap-2 mb-1">
          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${stateBadge.color}`}>
            {stateBadge.label}
          </span>
          <span className="text-[11px] text-[#8A8F98] uppercase tracking-wider font-medium">
            {isBreak ? 'Break' : mode}
          </span>
        </div>
        <div className="font-timer text-4xl sm:text-5xl font-bold tracking-tight text-[#F7F8F8] tabular-nums leading-none">
          {formatDurationClock(displaySeconds)}
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs text-[#8A8F98] font-timer tabular-nums">
          <span>Active: {formatDurationClock(activeSeconds)}</span>
          {mode !== 'stopwatch' && !isBreak && (
            <>
              <span>•</span>
              <span>Goal: {Math.round(plannedSeconds / 60)}m ({progress}%)</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
