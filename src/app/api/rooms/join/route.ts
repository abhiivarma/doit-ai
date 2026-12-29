import crypto from 'node:crypto';
import { RoomJoinRequestSchema } from '@/lib/contracts/api';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { findSharedRoomByCode, joinSharedRoomByCode, upsertSharedRoom } from '@/lib/server/roomStore';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';

interface JoinedRoomRow {
  id: string;
  host_id: string;
  title: string;
  expires_at: string;
  start_at: string | null;
  duration_minutes: number;
  created_at: string;
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  if (process.env.ENABLE_ROOMS !== 'true') {
    return apiFailure('UPSTREAM_ERROR', 'Cloud rooms are currently disabled.', requestId, 503);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = RoomJoinRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid join code', requestId, 400);
  }

  const supabase = await createSupabaseServerClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  if (!supabase || !user) {
    return apiFailure('UNAUTHORIZED', 'Sign in required to join cloud rooms.', requestId, 401);
  }

  const cleanCode = parsed.data.inviteCode.trim().toUpperCase();
  const admin = createSupabaseAdminClient();
  const dbClient = admin ?? supabase;

  const { error: profileErr } = await dbClient
    .from('profiles')
    .upsert(
      { id: user.id, display_name: parsed.data.alias },
      { onConflict: 'id', ignoreDuplicates: true }
    );
  if (profileErr) {
    console.warn('[api/rooms/join] profile upsert warning:', profileErr.message);
  }

  const digest = crypto.createHash('sha256').update(cleanCode).digest('hex');

  let room: JoinedRoomRow | null = null;
  if (admin) {
    // Admin client bypasses pre-join rooms_member_select RLS cleanly so friends can join by invite code
    const { data, error: roomErr } = await admin
      .from('rooms')
      .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
      .eq('invite_digest', digest)
      .gt('expires_at', new Date().toISOString())
      .single();

    if (roomErr && roomErr.code !== 'PGRST116') {
      return apiFailure('UPSTREAM_ERROR', 'Database error looking up room invite.', requestId, 500, true);
    }
    room = (data as JoinedRoomRow | null) ?? null;

    if (room) {
      const { error: upsertMemberErr } = await admin.from('room_members').upsert(
        {
          room_id: room.id,
          user_id: user.id,
          alias: parsed.data.alias,
          ready: true,
        },
        { onConflict: 'room_id,user_id' }
      );
      if (upsertMemberErr) {
        return apiFailure('UPSTREAM_ERROR', 'Failed to add member to cloud room.', requestId, 500, true);
      }
    }
  } else {
    // Non-admin fallback: use SECURITY DEFINER RPC join_room_by_digest
    const { data: rpcRows, error: rpcErr } = await supabase.rpc('join_room_by_digest', {
      p_invite_digest: digest,
      p_alias: parsed.data.alias,
    });
    if (rpcErr) {
      return apiFailure('UPSTREAM_ERROR', 'Failed to join cloud room via invite code.', requestId, 500, true);
    }
    const first = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    room = (first as JoinedRoomRow | undefined) ?? null;
  }

  if (!room) {
    // Fallback cleanly to cross-browser shared room store if host created the room in Guest mode
    const sharedJoined = joinSharedRoomByCode(cleanCode, parsed.data.alias, user.id);
    if (!sharedJoined) {
      return apiFailure('INVALID_INPUT', 'Invite code invalid or expired.', requestId, 404);
    }
    return apiSuccess(
      {
        room: {
          id: sharedJoined.id,
          title: sharedJoined.title,
          expires_at: sharedJoined.expiresAt,
          start_at: sharedJoined.startAt,
          duration_minutes: sharedJoined.durationMinutes,
        },
        localRoom: sharedJoined,
        memberId: user.id,
      },
      requestId
    );
  }

  const { data: members, error: membersErr } = await dbClient
    .from('room_members')
    .select('user_id, alias, ready, verified_xp')
    .eq('room_id', room.id);

  if (membersErr) {
    return apiFailure('UPSTREAM_ERROR', 'Failed to load room members.', requestId, 500, true);
  }

  const existingCached = findSharedRoomByCode(cleanCode);
  const localRoom = upsertSharedRoom({
    ...(existingCached ?? {}),
    id: room.id,
    title: room.title,
    inviteCode: cleanCode,
    hostAlias:
      existingCached?.hostAlias ||
      (members ?? []).find((m) => m.user_id === room.host_id)?.alias ||
      'Host',
    durationMinutes: room.duration_minutes,
    startAt: room.start_at,
    expiresAt: room.expires_at,
    members: (members ?? []).map((m) => ({
      id: m.user_id,
      alias: m.alias,
      ready: Boolean(m.ready),
      verifiedXp: Number(m.verified_xp ?? 0),
      isSelf: false,
      status: 'ready' as const,
    })),
    messages:
      existingCached?.messages ?? [
        {
          id: `msg-join-${Date.now()}`,
          senderAlias: 'MIKO Room Bot',
          content: `${parsed.data.alias} joined ${room.title}!`,
          channel: 'lounge',
          kind: 'system',
          createdAt: new Date().toISOString(),
        },
      ],
    createdAt: room.created_at || new Date().toISOString(),
  });

  return apiSuccess({ room, localRoom, memberId: user.id }, requestId);
}
