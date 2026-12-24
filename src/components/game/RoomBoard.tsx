'use client';

import { Shield, CheckCircle2, Clock } from 'lucide-react';
import { rankRoomMembers } from '@/features/game/roomState';

export function RoomBoard({
  members,
}: {
  members: Array<{ id: string; alias: string; ready: boolean; verifiedXp: number; isSelf: boolean }>;
}) {
  const ranked = rankRoomMembers(members);

  return (
    <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] overflow-hidden">
      <div className="px-4 py-3 border-b border-[#30363D] bg-[#161B22] flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
          Room Participants &amp; Verified XP
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
          <Shield className="w-3.5 h-3.5" />
          Zero cameras or private docs shared
        </span>
      </div>
      <div className="divide-y divide-[#21262D]">
        {ranked.map((m) => (
          <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-3">
              <span className="font-timer font-bold text-[#8DD6FF] w-6">#{m.rank}</span>
              <div>
                <p className="font-medium text-[#F0F6FC]">
                  {m.alias} {m.isSelf && <span className="text-xs text-[#3FB950]">(You)</span>}
                </p>
                <p className="text-xs text-[#9198A1] inline-flex items-center gap-1">
                  {m.ready ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-[#3FB950]" />
                      Ready to focus
                    </>
                  ) : (
                    <>
                      <Clock className="w-3 h-3 text-[#F0B45C]" />
                      Preparing
                    </>
                  )}
                </p>
              </div>
            </div>
            <span className="font-timer font-semibold text-[#E3B341] tabular-nums">
              {m.verifiedXp} XP
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
