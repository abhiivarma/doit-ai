import 'server-only';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalRoomRecord } from '@/lib/local/db';

const STORE_FILE = path.join(os.tmpdir(), 'doit-ai-shared-rooms-v1.json');

interface RoomStoreState {
  byId: Record<string, LocalRoomRecord>;
}

function getGlobalStore(): RoomStoreState {
  const g = globalThis as unknown as { __doitSharedRoomStore?: RoomStoreState };
  if (!g.__doitSharedRoomStore) {
    let loaded: Record<string, LocalRoomRecord> = {};
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as RoomStoreState;
        if (raw && typeof raw.byId === 'object' && raw.byId) {
          loaded = raw.byId;
        }
      }
    } catch {
      loaded = {};
    }
    g.__doitSharedRoomStore = { byId: loaded };
  }
  return g.__doitSharedRoomStore;
}

function persistStore(state: RoomStoreState): void {
  try {
    // Prune expired rooms cleanly before persisting
    const now = Date.now();
    for (const [id, room] of Object.entries(state.byId)) {
      if (room.expiresAt && new Date(room.expiresAt).getTime() < now) {
        delete state.byId[id];
      }
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore disk write failure on read-only platforms cleanly
  }
}

export function upsertSharedRoom(room: LocalRoomRecord): LocalRoomRecord {
  const store = getGlobalStore();
  const existing = store.byId[room.id];

  // Union members by id so concurrent timer/chat syncs never accidentally drop a newly joined browser
  const mergedMembersMap = new Map<string, LocalRoomRecord['members'][number]>();
  for (const m of existing?.members ?? []) {
    mergedMembersMap.set(m.id, m);
  }
  for (const m of room.members ?? []) {
    mergedMembersMap.set(m.id, m);
  }

  // Union messages by id so concurrent chat/timetable messages never get lost
  const mergedMsgMap = new Map<string, NonNullable<LocalRoomRecord['messages']>[number]>();
  for (const msg of existing?.messages ?? []) {
    mergedMsgMap.set(msg.id, msg);
  }
  for (const msg of room.messages ?? []) {
    mergedMsgMap.set(msg.id, msg);
  }
  const mergedMessages = Array.from(mergedMsgMap.values())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-80);

  const normalized: LocalRoomRecord = {
    ...(existing ?? {}),
    ...room,
    inviteCode: room.inviteCode.trim().toUpperCase(),
    members: Array.from(mergedMembersMap.values()),
    messages: mergedMessages,
  };
  store.byId[normalized.id] = normalized;
  persistStore(store);
  return normalized;
}

export function getSharedRoomById(id: string): LocalRoomRecord | null {
  const store = getGlobalStore();
  return store.byId[id] ?? null;
}

export function findSharedRoomByCode(code: string): LocalRoomRecord | null {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return null;
  const store = getGlobalStore();
  const now = Date.now();
  for (const room of Object.values(store.byId)) {
    if (room.inviteCode.trim().toUpperCase() === cleanCode) {
      if (!room.expiresAt || new Date(room.expiresAt).getTime() > now) {
        return room;
      }
    }
  }
  return null;
}

export function joinSharedRoomByCode(code: string, alias: string, memberId?: string): LocalRoomRecord | null {
  const existing = findSharedRoomByCode(code);
  if (!existing) return null;

  const cleanAlias = alias.trim() || 'Scholar';
  const cleanMemberId = memberId?.trim() || `member-${Math.random().toString(36).slice(2, 9)}`;

  // Match strictly by unique per-browser memberId so Normal Chrome & Incognito never collide as the same user
  const existingById = memberId
    ? existing.members.find((m) => m.id === cleanMemberId)
    : existing.members.find((m) => m.alias.toLowerCase() === cleanAlias.toLowerCase());

  if (existingById) {
    return existing;
  }

  const duplicateAlias = existing.members.some(
    (m) => m.alias.toLowerCase() === cleanAlias.toLowerCase()
  );
  const resolvedAlias = duplicateAlias
    ? `${cleanAlias} #${existing.members.length + 1}`
    : cleanAlias;

  const updated: LocalRoomRecord = {
    ...existing,
    members: [
      ...existing.members.map((m) => ({ ...m, isSelf: false })),
      {
        id: cleanMemberId,
        alias: resolvedAlias,
        ready: true,
        verifiedXp: 0,
        isSelf: true,
        status: 'ready',
      },
    ],
    messages: [
      ...(existing.messages ?? []),
      {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderAlias: 'MIKO Room Bot',
        content: `${resolvedAlias} joined the study room via invite code ${existing.inviteCode}!`,
        channel: 'lounge' as const,
        kind: 'system' as const,
        createdAt: new Date().toISOString(),
      },
    ].slice(-80),
  };

  return upsertSharedRoom(updated);
}
