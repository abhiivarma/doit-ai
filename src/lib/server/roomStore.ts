import 'server-only';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalRoomRecord } from '@/lib/local/db';
import { createSupabaseAdminClient } from '@/lib/supabase/server';

const STORE_FILE = path.join(os.tmpdir(), 'doit-ai-shared-rooms-v1.json');

interface RoomStoreState {
  byId: Record<string, LocalRoomRecord>;
  lastMtimeMs: number;
}

function readDiskStore(): { byId: Record<string, LocalRoomRecord>; mtimeMs: number } {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const stat = fs.statSync(STORE_FILE);
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as { byId?: Record<string, LocalRoomRecord> };
      if (raw && typeof raw.byId === 'object' && raw.byId) {
        return { byId: raw.byId, mtimeMs: stat.mtimeMs };
      }
    }
  } catch {
    // ignore corrupt/unreadable temp file
  }
  return { byId: {}, mtimeMs: 0 };
}

function getGlobalStore(): RoomStoreState {
  const g = globalThis as unknown as { __doitSharedRoomStore?: RoomStoreState };
  if (!g.__doitSharedRoomStore) {
    const loaded = readDiskStore();
    g.__doitSharedRoomStore = { byId: loaded.byId, lastMtimeMs: loaded.mtimeMs };
  } else {
    // Sync from disk if another route worker or restart updated the file
    try {
      if (fs.existsSync(STORE_FILE)) {
        const stat = fs.statSync(STORE_FILE);
        if (stat.mtimeMs > (g.__doitSharedRoomStore.lastMtimeMs ?? 0)) {
          const loaded = readDiskStore();
          g.__doitSharedRoomStore.byId = {
            ...g.__doitSharedRoomStore.byId,
            ...loaded.byId,
          };
          g.__doitSharedRoomStore.lastMtimeMs = loaded.mtimeMs;
        }
      }
    } catch {
      // ignore stat errors
    }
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
    fs.writeFileSync(STORE_FILE, JSON.stringify({ byId: state.byId }), 'utf8');
    state.lastMtimeMs = fs.statSync(STORE_FILE).mtimeMs;
  } catch {
    // Ignore disk write failure on read-only platforms cleanly
  }
}

export function upsertSharedRoom(room: LocalRoomRecord): LocalRoomRecord {
  const store = getGlobalStore();
  const existing = store.byId[room.id];

  // Union members by id so concurrent timer/chat syncs never drop a newly joined browser,
  // and NEVER persist client-sent isSelf=true on the shared server store.
  const mergedMembersMap = new Map<string, LocalRoomRecord['members'][number]>();
  for (const m of existing?.members ?? []) {
    mergedMembersMap.set(m.id, { ...m, isSelf: false });
  }
  for (const m of room.members ?? []) {
    mergedMembersMap.set(m.id, { ...m, isSelf: false });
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

  // Guard timer fields so a stale chat/status sync never overwrites a newer timer state
  const keepExistingTimer = Boolean(
    existing?.timerUpdatedAt &&
      (!room.timerUpdatedAt || room.timerUpdatedAt < existing.timerUpdatedAt)
  );

  // Guard timetable fields against stale overwrites
  const keepExistingTimetable = Boolean(
    existing?.timetable?.generatedAt &&
      (!room.timetable?.generatedAt || room.timetable.generatedAt < existing.timetable.generatedAt)
  );

  const resolvedInviteCode =
    room.inviteCode.trim().toUpperCase() || existing?.inviteCode?.trim().toUpperCase() || '';

  const normalized: LocalRoomRecord = {
    ...(existing ?? {}),
    ...room,
    inviteCode: resolvedInviteCode,
    members: Array.from(mergedMembersMap.values()),
    messages: mergedMessages,
    ...(keepExistingTimer
      ? {
          timerRunning: existing?.timerRunning,
          timerSecondsLeft: existing?.timerSecondsLeft,
          timerUpdatedAt: existing?.timerUpdatedAt,
        }
      : {}),
    ...(keepExistingTimetable
      ? {
          courseId: existing?.courseId,
          syllabusTitle: existing?.syllabusTitle,
          syllabusRaw: existing?.syllabusRaw,
          examDate: existing?.examDate,
          examTime: existing?.examTime,
          preferredStartTime: existing?.preferredStartTime,
          dailyStudyMinutes: existing?.dailyStudyMinutes,
          timetable: existing?.timetable,
          separatedQuestions: existing?.separatedQuestions,
        }
      : {}),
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
  let newestMatch: LocalRoomRecord | null = null;
  for (const room of Object.values(store.byId)) {
    if (room.inviteCode.trim().toUpperCase() === cleanCode) {
      if (!room.expiresAt || new Date(room.expiresAt).getTime() > now) {
        if (!newestMatch || (room.createdAt || '').localeCompare(newestMatch.createdAt || '') >= 0) {
          newestMatch = room;
        }
      }
    }
  }
  return newestMatch;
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
        isSelf: false,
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

interface SupabaseRoomRow {
  id: string;
  host_id: string;
  title: string;
  expires_at: string;
  start_at: string | null;
  duration_minutes: number;
  created_at: string;
}

interface SupabaseRoomMemberRow {
  room_id: string;
  user_id: string;
  alias: string;
  ready: boolean;
  verified_xp: number;
}

function buildLocalRoomFromSupabase(
  row: SupabaseRoomRow,
  memberRows: SupabaseRoomMemberRow[],
  inviteCodeOverride?: string
): LocalRoomRecord {
  const cached = getSharedRoomById(row.id);
  // Never fabricate a bogus invite code from row.id (it fails SHA-256 invite_digest checks)
  const resolvedCode = inviteCodeOverride?.trim().toUpperCase() || cached?.inviteCode || '';

  const members: LocalRoomRecord['members'] = memberRows.map((m) => {
    const cachedMember = cached?.members.find((cm) => cm.id === m.user_id);
    return {
      id: m.user_id,
      alias: m.alias || cachedMember?.alias || 'Scholar',
      ready: Boolean(m.ready ?? cachedMember?.ready ?? true),
      verifiedXp: Number(m.verified_xp ?? cachedMember?.verifiedXp ?? 0),
      isSelf: false,
      status: cachedMember?.status ?? (m.ready ? 'ready' : 'idle'),
      activeTopic: cachedMember?.activeTopic,
    };
  });

  const hostAlias =
    members.find((m) => m.id === row.host_id)?.alias ||
    cached?.hostAlias ||
    'Host';

  const record: LocalRoomRecord = {
    ...(cached ?? {}),
    id: row.id,
    title: row.title,
    inviteCode: resolvedCode,
    hostAlias,
    durationMinutes: row.duration_minutes || cached?.durationMinutes || 25,
    startAt: row.start_at ?? cached?.startAt ?? null,
    expiresAt: row.expires_at,
    members: members.length > 0 ? members : cached?.members ?? [],
    messages:
      cached?.messages && cached.messages.length > 0
        ? cached.messages
        : [
            {
              id: `msg-init-${row.id.slice(0, 8)}`,
              senderAlias: 'MIKO Room Bot',
              content: `Welcome to ${row.title}! Upload your syllabus with an Exam Date & Time in #syllabus-timetable to auto-generate a shared countdown timetable, or start a synced sprint.`,
              channel: 'lounge',
              kind: 'system',
              createdAt: row.created_at || new Date().toISOString(),
            },
          ],
    createdAt: row.created_at || cached?.createdAt || new Date().toISOString(),
  };

  return upsertSharedRoom(record);
}

export async function hydrateSharedRoomFromSupabaseById(id: string): Promise<LocalRoomRecord | null> {
  const local = getSharedRoomById(id);
  if (local) return local;

  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const { data: row } = await admin
    .from('rooms')
    .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
    .eq('id', id)
    .gt('expires_at', new Date().toISOString())
    .single();
  if (!row) return null;

  const { data: memberRows } = await admin
    .from('room_members')
    .select('room_id, user_id, alias, ready, verified_xp')
    .eq('room_id', row.id);

  return buildLocalRoomFromSupabase(
    row as SupabaseRoomRow,
    (memberRows ?? []) as SupabaseRoomMemberRow[]
  );
}

export async function hydrateSharedRoomFromSupabaseByCode(
  code: string,
  alias: string,
  memberId?: string,
  joinIfMissing = false
): Promise<LocalRoomRecord | null> {
  const existingLocal = findSharedRoomByCode(code);
  if (existingLocal) {
    return joinIfMissing ? joinSharedRoomByCode(code, alias, memberId) : existingLocal;
  }

  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return null;
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  const digest = crypto.createHash('sha256').update(cleanCode).digest('hex');
  const { data: row } = await admin
    .from('rooms')
    .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
    .eq('invite_digest', digest)
    .gt('expires_at', new Date().toISOString())
    .single();
  if (!row) return null;

  const { data: memberRows } = await admin
    .from('room_members')
    .select('room_id, user_id, alias, ready, verified_xp')
    .eq('room_id', row.id);

  buildLocalRoomFromSupabase(
    row as SupabaseRoomRow,
    (memberRows ?? []) as SupabaseRoomMemberRow[],
    cleanCode
  );
  return joinIfMissing ? joinSharedRoomByCode(cleanCode, alias, memberId) : findSharedRoomByCode(cleanCode);
}

export async function getSupabaseRoomsForUser(
  userId: string,
  userClient?: SupabaseClient | null
): Promise<LocalRoomRecord[]> {
  const resultsById = new Map<string, LocalRoomRecord>();
  const store = getGlobalStore();
  const nowMs = Date.now();

  for (const room of Object.values(store.byId)) {
    const unexpired = !room.expiresAt || new Date(room.expiresAt).getTime() > nowMs;
    if (unexpired && room.members.some((m) => m.id === userId)) {
      resultsById.set(room.id, room);
    }
  }

  const dbClient = createSupabaseAdminClient() ?? userClient ?? null;
  if (dbClient) {
    const nowIso = new Date().toISOString();
    const [{ data: hostedRows }, { data: membershipRows }] = await Promise.all([
      dbClient
        .from('rooms')
        .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
        .eq('host_id', userId)
        .gt('expires_at', nowIso),
      dbClient.from('room_members').select('room_id').eq('user_id', userId),
    ]);

    const memberIds = ((membershipRows ?? []) as Array<{ room_id: string }>).map((r) => r.room_id);
    const hostedIds = new Set(((hostedRows ?? []) as SupabaseRoomRow[]).map((r) => r.id));
    const missingIds = memberIds.filter((id) => !hostedIds.has(id));

    let extraRows: SupabaseRoomRow[] = [];
    if (missingIds.length > 0) {
      const { data } = await dbClient
        .from('rooms')
        .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
        .in('id', missingIds)
        .gt('expires_at', nowIso);
      extraRows = (data ?? []) as SupabaseRoomRow[];
    }

    const allRows = [...((hostedRows ?? []) as SupabaseRoomRow[]), ...extraRows];
    if (allRows.length > 0) {
      const { data: allMembers } = await dbClient
        .from('room_members')
        .select('room_id, user_id, alias, ready, verified_xp')
        .in(
          'room_id',
          allRows.map((r) => r.id)
        );
      const membersByRoom = new Map<string, SupabaseRoomMemberRow[]>();
      for (const m of (allMembers ?? []) as SupabaseRoomMemberRow[]) {
        const list = membersByRoom.get(m.room_id) ?? [];
        list.push(m);
        membersByRoom.set(m.room_id, list);
      }
      for (const row of allRows) {
        const hydrated = buildLocalRoomFromSupabase(row, membersByRoom.get(row.id) ?? []);
        resultsById.set(hydrated.id, hydrated);
      }
    }
  }

  return Array.from(resultsById.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
