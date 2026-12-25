'use client';

import { Shield, CheckCircle2, Clock, Sparkles, AlertCircle } from 'lucide-react';
import { rankRoomMembers } from '@/features/game/roomState';

export function RoomBoard({
  members,
}: {
  members: Array<{
    id: string;
    alias: string;
    ready: boolean;
    verifiedXp: number;
    isSelf: boolean;
    status?: 'studying' | 'ready' | 'idle' | 'away';
    activeTopic?: string;
  }>;
}) {
  const ranked = rankRoomMembers(members);

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[#23252A] bg-[#141516] flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#F7F8F8]">
          Members ({ranked.length})
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] text-[#27A644]">
          <Shield className="w-3 h-3" />
          Private
        </span>
      </div>
      <div className="divide-y divide-[#18191A]">
        {ranked.map((m) => {
          const st = m.status ?? (m.ready ? 'ready' : 'idle');
          return (
            <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  <div className="w-7 h-7 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center font-heading font-semibold text-[#D0D6E0]">
                    {m.alias.slice(0, 1).toUpperCase()}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0F1011] ${
                      st === 'studying'
                        ? 'bg-[#27A644]'
                        : st === 'ready'
                          ? 'bg-[#5E6AD2]'
                          : st === 'away'
                            ? 'bg-[#F85149]'
                            : 'bg-[#E3B341]'
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <p className="font-medium text-[#F7F8F8] truncate">
                    #{m.rank} {m.alias}{' '}
                    {m.isSelf && <span className="text-[10px] text-[#27A644]">(You)</span>}
                  </p>
                  <p className="text-[11px] text-[#8A8F98] inline-flex items-center gap-1 truncate max-w-[140px]">
                    {st === 'studying' ? (
                      <>
                        <Sparkles className="w-3 h-3 text-[#27A644] shrink-0" />
                        <span className="truncate">{m.activeTopic || 'Studying live'}</span>
                      </>
                    ) : st === 'ready' ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-[#5E6AD2] shrink-0" />
                        Ready
                      </>
                    ) : st === 'away' ? (
                      <>
                        <AlertCircle className="w-3 h-3 text-[#F85149] shrink-0" />
                        Away
                      </>
                    ) : (
                      <>
                        <Clock className="w-3 h-3 text-[#E3B341] shrink-0" />
                        Idle
                      </>
                    )}
                  </p>
                </div>
              </div>
              <span className="font-timer font-semibold text-[#E3B341] tabular-nums shrink-0">
                {m.verifiedXp} XP
              </span>
            </div>
          );
        })}
      </div>
      <div className="px-3.5 py-2 bg-[#08090A]/60 border-t border-[#18191A] text-[10px] text-[#8A8F98]">
        Opt-in cam/audio stage only • private quiz answers never shared.
      </div>
    </div>
  );
}
