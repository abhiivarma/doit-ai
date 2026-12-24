'use client';

import type { ActivityDayCell } from '@/features/game/streaks';

// Authentic GitHub Dark Contribution Graph Palette
export function StudyHeatmap({ cells }: { cells: ActivityDayCell[] }) {
  const weeks: ActivityDayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  const colors = ['#161B22', '#0E4429', '#006D32', '#26A641', '#39D353'];

  return (
    <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-heading text-sm font-semibold text-[#F0F6FC]">
            Study Consistency Heatmap (12 Weeks)
          </h3>
          <p className="text-xs text-[#9198A1]">
            Verified learning, completed tasks, and focus minutes tracked separately
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[#9198A1]">
          <span>Less</span>
          {colors.map((c) => (
            <span key={c} className="w-3 h-3 rounded-[2px] border border-[#30363D]/70" style={{ backgroundColor: c }} />
          ))}
          <span>More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1.5">
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1.5">
              {week.map((cell) => (
                <div
                  key={cell.dateKey}
                  title={`${cell.dateKey}: ${cell.focusMinutes}m focus • ${cell.verifiedMasteries} verified recall • ${cell.completedTasks} tasks`}
                  className="w-3.5 h-3.5 rounded-[2px] border border-[#30363D]/50 transition hover:scale-125"
                  style={{ backgroundColor: colors[cell.intensity] }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
