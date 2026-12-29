import { beforeEach, describe, expect, it } from 'vitest';
import {
  __resetRoomChatForTest,
  appendRoomMessage,
  getRoomChatHistory,
  removeRoomPresence,
  sanitizeChatText,
  updateRoomPresence,
} from '@/lib/server/roomChatStore';

const ROOM_A = 'room-chat-test-a';
const ROOM_B = 'room-chat-test-b';

describe('roomChatStore (room isolation, ordering, dedup, presence)', () => {
  beforeEach(() => {
    __resetRoomChatForTest(ROOM_A);
    __resetRoomChatForTest(ROOM_B);
  });

  it('isolates messages strictly per studyRoomId', () => {
    appendRoomMessage({
      id: 'm1',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Hello Room A',
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    appendRoomMessage({
      id: 'm2',
      roomId: ROOM_B,
      senderId: 'u2',
      senderAlias: 'Sam',
      content: 'Hello Room B',
      createdAt: '2026-12-29T10:00:01.000Z',
    });

    const histA = getRoomChatHistory(ROOM_A);
    const histB = getRoomChatHistory(ROOM_B);

    expect(histA.messages).toHaveLength(1);
    expect(histA.messages[0].content).toBe('Hello Room A');
    expect(histB.messages).toHaveLength(1);
    expect(histB.messages[0].content).toBe('Hello Room B');
  });

  it('returns messages in chronological order even when inserted out of order', () => {
    appendRoomMessage({
      id: 'late',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Second message',
      createdAt: '2026-12-29T10:05:00.000Z',
    });
    appendRoomMessage({
      id: 'early',
      roomId: ROOM_A,
      senderId: 'u2',
      senderAlias: 'Sam',
      content: 'First message',
      createdAt: '2026-12-29T10:01:00.000Z',
    });

    const { messages } = getRoomChatHistory(ROOM_A);
    expect(messages.map((m) => m.id)).toEqual(['early', 'late']);
  });

  it('deduplicates duplicate message IDs safely', () => {
    const first = appendRoomMessage({
      id: 'dup-1',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Original',
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    const second = appendRoomMessage({
      id: 'dup-1',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Duplicate attempt',
      createdAt: '2026-12-29T10:00:05.000Z',
    });

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(getRoomChatHistory(ROOM_A).messages).toHaveLength(1);
    expect(getRoomChatHistory(ROOM_A).messages[0].content).toBe('Original');
  });

  it('sanitizes control characters and clamps message length', () => {
    const cleaned = sanitizeChatText('  Hello\u0000\u0007 world!  ', 1500);
    expect(cleaned).toBe('Hello world!');

    const longText = sanitizeChatText('a'.repeat(2000), 1500);
    expect(longText).toHaveLength(1500);
  });

  it('tracks online presence, typing indicators, and clean leave', () => {
    updateRoomPresence(ROOM_A, 'u1', 'Alex', true);
    updateRoomPresence(ROOM_A, 'u2', 'Sam', false);

    const viewForSam = getRoomChatHistory(ROOM_A, { viewerMemberId: 'u2', viewerAlias: 'Sam' });
    expect(viewForSam.onlineMembers).toHaveLength(2);
    expect(viewForSam.typingMembers.map((p) => p.alias)).toEqual(['Alex']);

    const viewForAlex = getRoomChatHistory(ROOM_A, { viewerMemberId: 'u1', viewerAlias: 'Alex' });
    expect(viewForAlex.typingMembers).toHaveLength(0);

    removeRoomPresence(ROOM_A, 'u1');
    expect(getRoomChatHistory(ROOM_A).onlineMembers).toHaveLength(1);
  });

  it('strictly restricts private messages to sender and selected recipients', () => {
    appendRoomMessage({
      id: 'pub-1',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Everyone sees this',
      visibility: 'public',
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    appendRoomMessage({
      id: 'priv-1',
      roomId: ROOM_A,
      senderId: 'u1',
      senderAlias: 'Alex',
      content: 'Secret note for Sam only',
      visibility: 'private',
      recipientIds: ['u2'],
      recipientAliases: ['Sam'],
      createdAt: '2026-12-29T10:01:00.000Z',
    });

    const forAlex = getRoomChatHistory(ROOM_A, { viewerMemberId: 'u1', viewerAlias: 'Alex' });
    const forSam = getRoomChatHistory(ROOM_A, { viewerMemberId: 'u2', viewerAlias: 'Sam' });
    const forCharlie = getRoomChatHistory(ROOM_A, { viewerMemberId: 'u3', viewerAlias: 'Charlie' });

    expect(forAlex.messages.map((m) => m.id)).toEqual(['pub-1', 'priv-1']);
    expect(forSam.messages.map((m) => m.id)).toEqual(['pub-1', 'priv-1']);
    expect(forCharlie.messages.map((m) => m.id)).toEqual(['pub-1']);
  });
});
