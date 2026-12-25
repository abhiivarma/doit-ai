import { describe, expect, it } from 'vitest';
import { pollRtcSignals, postRtcSignal } from '@/lib/server/rtcStore';
import { joinSharedRoomByCode, upsertSharedRoom } from '@/lib/server/roomStore';
import type { LocalRoomRecord } from '@/lib/local/db';

describe('rtcStore & roomStore cross-browser sync', () => {
  it('routes HELLO/OFFER/ANSWER/ICE across peers and lists active peers', () => {
    const roomId = `room-rtc-${Date.now()}`;
    postRtcSignal({
      type: 'HELLO',
      roomId,
      from: 'peer-host',
      alias: 'Abhi',
      hasVideo: true,
      hasAudio: true,
    });
    postRtcSignal({
      type: 'HELLO',
      roomId,
      from: 'peer-guest',
      alias: 'Kiran',
      hasVideo: false,
      hasAudio: true,
    });

    const initialHostPoll = pollRtcSignals(roomId, 'peer-host', 0);
    expect(initialHostPoll.peers.map((p) => p.peerId)).toEqual(['peer-guest']);

    postRtcSignal({
      type: 'OFFER',
      roomId,
      from: 'peer-host',
      to: 'peer-guest',
      alias: 'Abhi',
      hasVideo: true,
      hasAudio: true,
      sdp: { type: 'offer', sdp: 'v=0' },
    });

    const guestDelta = pollRtcSignals(roomId, 'peer-guest', initialHostPoll.latestSeq - 1);
    expect(guestDelta.events.some((e) => e.type === 'OFFER' && e.from === 'peer-host')).toBe(true);
    expect(guestDelta.peers.some((p) => p.peerId === 'peer-host' && p.hasVideo)).toBe(true);
  });

  it('keeps distinct per-browser memberIds and merges concurrent room syncs safely', () => {
    const now = new Date().toISOString();
    const room: LocalRoomRecord = {
      id: `room-id-${Date.now()}`,
      title: 'Test Cross-Browser Room',
      inviteCode: 'TST999',
      hostAlias: 'StudyBuddy',
      durationMinutes: 25,
      startAt: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      members: [
        {
          id: 'mbr-chrome-normal',
          alias: 'StudyBuddy',
          ready: true,
          verifiedXp: 10,
          isSelf: true,
          status: 'ready',
        },
      ],
      messages: [],
      createdAt: now,
    };

    upsertSharedRoom(room);
    const joined = joinSharedRoomByCode('TST999', 'StudyBuddy', 'mbr-chrome-incognito');
    expect(joined).not.toBeNull();
    expect(joined?.members).toHaveLength(2);
    expect(joined?.members[0].id).toBe('mbr-chrome-normal');
    expect(joined?.members[1].id).toBe('mbr-chrome-incognito');
    expect(joined?.members[1].alias).toBe('StudyBuddy #2');

    // Simulate concurrent timer sync from host without overwriting member 2
    const synced = upsertSharedRoom({
      ...room,
      timerRunning: true,
      timerSecondsLeft: 1490,
      timerUpdatedAt: new Date().toISOString(),
    });
    expect(synced.members).toHaveLength(2);
    expect(synced.timerRunning).toBe(true);
  });
});
