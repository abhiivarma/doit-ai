export interface RoomMemberView {
  id: string;
  alias: string;
  ready: boolean;
  verifiedXp: number;
  rank: number;
  isSelf: boolean;
  status?: 'studying' | 'ready' | 'idle' | 'away';
  activeTopic?: string;
}

/**
 * Ranks room members strictly by verified XP, tying equal scores at equal rank.
 * Never ranks unverified offline submissions or shares private answers/media.
 */
export function rankRoomMembers(
  members: Array<{
    id: string;
    alias: string;
    ready: boolean;
    verifiedXp: number;
    isSelf: boolean;
    status?: 'studying' | 'ready' | 'idle' | 'away';
    activeTopic?: string;
  }>
): RoomMemberView[] {
  const sorted = [...members].sort((a, b) => b.verifiedXp - a.verifiedXp);
  let lastXp = -1;
  let currentRank = 0;

  return sorted.map((m, idx) => {
    if (m.verifiedXp !== lastXp) {
      currentRank = idx + 1;
      lastXp = m.verifiedXp;
    }
    return {
      ...m,
      rank: currentRank,
    };
  });
}
