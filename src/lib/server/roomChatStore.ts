import 'server-only';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RoomChatMessage } from '@/lib/local/db';

const CHAT_STORE_FILE = path.join(os.tmpdir(), 'doit-ai-room-chat-v1.json');
const MAX_MESSAGES_PER_ROOM = 200;
const TYPING_TTL_MS = 4_500;
const PRESENCE_TTL_MS = 25_000;

export interface ChatPresenceEntry {
  memberId: string;
  alias: string;
  typing: boolean;
  updatedAt: number;
}

export interface StoredRoomChatMessage extends RoomChatMessage {
  roomId: string;
  senderId: string;
}

interface RoomChatBucket {
  messages: StoredRoomChatMessage[];
  presence: Record<string, ChatPresenceEntry>;
  lastActivityAt: number;
}

interface ChatStoreState {
  byRoom: Record<string, RoomChatBucket>;
  lastMtimeMs: number;
}

/**
 * Strips non-printable control characters (keeps newlines/tabs for multi-line messages)
 * and clamps text cleanly so rendered output is always safe plain text.
 */
export function sanitizeChatText(raw: string, maxLength = 1500): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeAlias(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 60);
  return cleaned || 'Scholar';
}

function readDisk(): { byRoom: Record<string, RoomChatBucket>; mtimeMs: number } {
  try {
    if (fs.existsSync(CHAT_STORE_FILE)) {
      const stat = fs.statSync(CHAT_STORE_FILE);
      const raw = JSON.parse(fs.readFileSync(CHAT_STORE_FILE, 'utf8')) as {
        byRoom?: Record<string, RoomChatBucket>;
      };
      if (raw && typeof raw.byRoom === 'object' && raw.byRoom) {
        return { byRoom: raw.byRoom, mtimeMs: stat.mtimeMs };
      }
    }
  } catch {
    // ignore corrupt temp store
  }
  return { byRoom: {}, mtimeMs: 0 };
}

function getChatStore(): ChatStoreState {
  const g = globalThis as unknown as { __doitRoomChatStore?: ChatStoreState };
  if (!g.__doitRoomChatStore) {
    const loaded = readDisk();
    g.__doitRoomChatStore = { byRoom: loaded.byRoom, lastMtimeMs: loaded.mtimeMs };
  } else {
    try {
      if (fs.existsSync(CHAT_STORE_FILE)) {
        const stat = fs.statSync(CHAT_STORE_FILE);
        if (stat.mtimeMs > (g.__doitRoomChatStore.lastMtimeMs ?? 0)) {
          const loaded = readDisk();
          for (const [roomId, bucket] of Object.entries(loaded.byRoom)) {
            const existing = g.__doitRoomChatStore.byRoom[roomId];
            if (!existing) {
              g.__doitRoomChatStore.byRoom[roomId] = bucket;
            } else {
              const map = new Map<string, StoredRoomChatMessage>();
              for (const m of existing.messages) map.set(m.id, m);
              for (const m of bucket.messages) map.set(m.id, m);
              existing.messages = sortMessages(Array.from(map.values())).slice(-MAX_MESSAGES_PER_ROOM);
              existing.presence = { ...existing.presence, ...bucket.presence };
            }
          }
          g.__doitRoomChatStore.lastMtimeMs = loaded.mtimeMs;
        }
      }
    } catch {
      // ignore stat errors
    }
  }
  return g.__doitRoomChatStore;
}

function persistChatStore(state: ChatStoreState): void {
  try {
    fs.writeFileSync(CHAT_STORE_FILE, JSON.stringify({ byRoom: state.byRoom }), 'utf8');
    state.lastMtimeMs = fs.statSync(CHAT_STORE_FILE).mtimeMs;
  } catch {
    // ignore read-only FS errors
  }
}

function sortMessages(list: StoredRoomChatMessage[]): StoredRoomChatMessage[] {
  return [...list].sort((a, b) => {
    const cmp = a.createdAt.localeCompare(b.createdAt);
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id);
  });
}

function getOrCreateBucket(roomId: string): RoomChatBucket {
  const store = getChatStore();
  if (!store.byRoom[roomId]) {
    store.byRoom[roomId] = {
      messages: [],
      presence: {},
      lastActivityAt: Date.now(),
    };
  }
  return store.byRoom[roomId];
}

function prunePresence(bucket: RoomChatBucket, now: number): void {
  for (const [id, entry] of Object.entries(bucket.presence)) {
    if (now - entry.updatedAt > PRESENCE_TTL_MS) {
      delete bucket.presence[id];
    } else if (entry.typing && now - entry.updatedAt > TYPING_TTL_MS) {
      entry.typing = false;
    }
  }
}

export function appendRoomMessage(input: {
  id: string;
  roomId: string;
  senderId: string;
  senderAlias: string;
  content: string;
  channel?: RoomChatMessage['channel'];
  kind?: RoomChatMessage['kind'];
  visibility?: 'public' | 'private';
  recipientIds?: string[];
  recipientAliases?: string[];
  workedExample?: string;
  checkQuestion?: string;
  citations?: Array<{ sourceId: string; page: number }>;
  createdAt?: string;
}): { message: StoredRoomChatMessage; duplicate: boolean } {
  const store = getChatStore();
  const bucket = getOrCreateBucket(input.roomId);
  const now = Date.now();
  bucket.lastActivityAt = now;

  const existing = bucket.messages.find((m) => m.id === input.id);
  if (existing) {
    return { message: existing, duplicate: true };
  }

  const cleanContent = sanitizeChatText(input.content, 1500);
  const isPrivate = input.visibility === 'private';
  const cleanRecipientIds = isPrivate
    ? Array.from(new Set((input.recipientIds ?? []).map((id) => id.trim().slice(0, 80)).filter(Boolean))).slice(0, 20)
    : undefined;
  const cleanRecipientAliases = isPrivate
    ? (input.recipientAliases ?? []).map((a) => sanitizeAlias(a)).slice(0, 20)
    : undefined;

  const message: StoredRoomChatMessage = {
    id: input.id.trim().slice(0, 100),
    roomId: input.roomId,
    senderId: input.senderId.trim().slice(0, 80),
    senderAlias: sanitizeAlias(input.senderAlias),
    content: cleanContent,
    channel: input.channel ?? 'lounge',
    kind: input.kind ?? 'chat',
    visibility: isPrivate ? 'private' : 'public',
    ...(cleanRecipientIds && cleanRecipientIds.length > 0 ? { recipientIds: cleanRecipientIds } : {}),
    ...(cleanRecipientAliases && cleanRecipientAliases.length > 0 ? { recipientAliases: cleanRecipientAliases } : {}),
    ...(input.workedExample ? { workedExample: sanitizeChatText(input.workedExample, 1500) } : {}),
    ...(input.checkQuestion ? { checkQuestion: sanitizeChatText(input.checkQuestion, 500) } : {}),
    ...(input.citations ? { citations: input.citations.slice(0, 10) } : {}),
    createdAt: input.createdAt ?? new Date(now).toISOString(),
  };

  bucket.messages = sortMessages([...bucket.messages, message]).slice(-MAX_MESSAGES_PER_ROOM);
  if (message.senderId && message.kind === 'chat') {
    bucket.presence[message.senderId] = {
      memberId: message.senderId,
      alias: message.senderAlias,
      typing: false,
      updatedAt: now,
    };
  }

  persistChatStore(store);
  return { message, duplicate: false };
}

export function updateRoomPresence(
  roomId: string,
  memberId: string,
  alias: string,
  typing: boolean
): ChatPresenceEntry[] {
  const store = getChatStore();
  const bucket = getOrCreateBucket(roomId);
  const now = Date.now();
  bucket.lastActivityAt = now;
  bucket.presence[memberId] = {
    memberId: memberId.trim().slice(0, 80),
    alias: sanitizeAlias(alias),
    typing,
    updatedAt: now,
  };
  prunePresence(bucket, now);
  persistChatStore(store);
  return Object.values(bucket.presence);
}

export function removeRoomPresence(roomId: string, memberId: string): void {
  const store = getChatStore();
  const bucket = store.byRoom[roomId];
  if (!bucket) return;
  delete bucket.presence[memberId];
  persistChatStore(store);
}

export function getRoomChatHistory(
  roomId: string,
  options?: { since?: string; viewerMemberId?: string; viewerAlias?: string }
): {
  messages: StoredRoomChatMessage[];
  onlineMembers: ChatPresenceEntry[];
  typingMembers: ChatPresenceEntry[];
} {
  const bucket = getOrCreateBucket(roomId);
  const now = Date.now();
  if (options?.viewerMemberId) {
    const existing = bucket.presence[options.viewerMemberId];
    bucket.presence[options.viewerMemberId] = {
      memberId: options.viewerMemberId.trim().slice(0, 80),
      alias: sanitizeAlias(options.viewerAlias ?? existing?.alias ?? 'Scholar'),
      typing: existing?.typing ?? false,
      updatedAt: now,
    };
  }
  prunePresence(bucket, now);

  const sinceIso = options?.since?.trim();
  const viewerId = options?.viewerMemberId?.trim() ?? '';
  const visible = bucket.messages.filter((m) => {
    if (m.visibility !== 'private') return true;
    if (!viewerId) return false;
    return m.senderId === viewerId || Boolean(m.recipientIds?.includes(viewerId));
  });
  const messages = sinceIso
    ? visible.filter((m) => m.createdAt > sinceIso)
    : visible;

  const onlineMembers = Object.values(bucket.presence);
  const typingMembers = onlineMembers.filter(
    (p) => p.typing && p.memberId !== options?.viewerMemberId
  );

  return {
    messages: sortMessages(messages),
    onlineMembers,
    typingMembers,
  };
}

/** Test-only helper to clear a single room's chat bucket cleanly. */
export function __resetRoomChatForTest(roomId: string): void {
  const store = getChatStore();
  delete store.byRoom[roomId];
  persistChatStore(store);
}
