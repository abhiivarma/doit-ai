'use client';

import type { LocalRoomRecord } from '@/lib/local/db';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';

export const ROOM_REGISTRY_CHANNEL = 'doit-ai-room-registry';
export const ROOM_SYNC_CHANNEL_PREFIX = 'doit-ai-room-sync:';

export function buildRoomInviteLink(
  room: Pick<LocalRoomRecord, 'id' | 'inviteCode' | 'title' | 'hostAlias' | 'durationMinutes'>,
  originOverride?: string
): string {
  const origin =
    originOverride ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://doit-ai.vercel.app');
  const params = new URLSearchParams({
    code: room.inviteCode.trim().toUpperCase(),
    title: room.title.trim() || 'Study Sprint',
    host: room.hostAlias.trim() || 'Host',
    dur: String(room.durationMinutes || 25),
  });
  return `${origin}/rooms/${encodeURIComponent(room.id)}?${params.toString()}`;
}

export function parseInviteInput(raw: string): {
  code: string;
  directPath: string | null;
} {
  const trimmed = raw.trim();
  // Support pasting full invite URL (with or without protocol/query params)
  const urlMatch = trimmed.match(/(\/rooms\/[a-zA-Z0-9_-]+(?:\?[^\s]*)?)/);
  if (urlMatch && urlMatch[1]) {
    return { code: '', directPath: urlMatch[1] };
  }
  if (/^room-[a-zA-Z0-9_-]+$/i.test(trimmed)) {
    return { code: '', directPath: `/rooms/${encodeURIComponent(trimmed)}` };
  }
  const cleaned = trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return { code: cleaned, directPath: null };
}

export function buildFallbackRoomFromQuery(
  roomId: string,
  search: URLSearchParams,
  selfMemberId: string,
  selfAlias: string
): LocalRoomRecord | null {
  const rawCode = search.get('code')?.trim().toUpperCase();
  if (!rawCode || rawCode.length < 4) return null;

  const title = search.get('title')?.trim() || 'Study Sprint Room';
  const hostAlias = search.get('host')?.trim() || 'Host';
  const durRaw = Number.parseInt(search.get('dur') ?? '25', 10);
  const durationMinutes = Number.isFinite(durRaw) ? Math.min(180, Math.max(5, durRaw)) : 25;
  const nowIso = new Date().toISOString();

  const members: LocalRoomRecord['members'] = [];
  if (hostAlias.toLowerCase() !== selfAlias.toLowerCase()) {
    members.push({
      id: `host-${rawCode.toLowerCase()}`,
      alias: hostAlias,
      ready: true,
      verifiedXp: 0,
      isSelf: false,
      status: 'ready',
    });
  }
  members.push({
    id: selfMemberId,
    alias: selfAlias,
    ready: true,
    verifiedXp: 0,
    isSelf: true,
    status: 'ready',
  });

  return {
    id: roomId,
    title,
    inviteCode: rawCode,
    hostAlias,
    durationMinutes,
    startAt: null,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    members,
    messages: [
      {
        id: `msg-link-${Date.now()}`,
        senderAlias: 'MIKO Room Bot',
        content: `${selfAlias} joined ${title} via invite link!`,
        channel: 'lounge',
        kind: 'system',
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
  };
}

/**
 * Queries open host tabs across Vercel serverless instances via Supabase Realtime Broadcast
 * so typing just a 6-character code works even if the API route hits a cold serverless instance.
 */
export async function findRoomByCodeViaRealtime(
  code: string,
  timeoutMs = 2200
): Promise<LocalRoomRecord | null> {
  const supa = createSupabaseBrowserClient();
  if (!supa) return null;

  const cleanCode = code.trim().toUpperCase();
  const replyId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<LocalRoomRecord | null>((resolve) => {
    let settled = false;
    const channel = supa.channel(ROOM_REGISTRY_CHANNEL, {
      config: { broadcast: { self: false } },
    });

    const finish = (room: LocalRoomRecord | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        void supa.removeChannel(channel);
      } catch {
        // ignore
      }
      resolve(room);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    channel
      .on('broadcast', { event: 'room-reply' }, (ev) => {
        const payload = ev?.payload as { replyId?: string; room?: LocalRoomRecord } | undefined;
        if (payload?.replyId === replyId && payload.room) {
          finish(payload.room);
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.send({
            type: 'broadcast',
            event: 'find-code',
            payload: { code: cleanCode, replyId },
          });
        }
      });
  });
}
