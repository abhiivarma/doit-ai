import { describe, it, expect } from 'vitest';
import { rankRoomMembers } from '@/features/game/roomState';
import { POST as postRoomCreate } from '@/app/api/rooms/route';

describe('Private Study Rooms & Tie-Safe Ranking', () => {
  it('ranks tied verified XP members equally', () => {
    const ranked = rankRoomMembers([
      { id: '1', alias: 'Abhi', ready: true, verifiedXp: 30, isSelf: true },
      { id: '2', alias: 'Riya', ready: true, verifiedXp: 30, isSelf: false },
      { id: '3', alias: 'Kiran', ready: false, verifiedXp: 10, isSelf: false },
    ]);
    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].rank).toBe(1);
    expect(ranked[2].rank).toBe(3);
  });

  it('denies cloud room creation cleanly when ENABLE_ROOMS is false', async () => {
    process.env.ENABLE_ROOMS = 'false';
    const res = await postRoomCreate(
      new Request('http://localhost:3000/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Chem Room', alias: 'Abhi', durationMinutes: 25 }),
      })
    );
    expect(res.status).toBe(503);
  });
});
