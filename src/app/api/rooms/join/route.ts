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
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  if (process.env.ENABLE_ROOMS !== 'true' && !isSupabaseServerConfigured()) {
    return apiFailure('UNAUTHORIZED', 'Cloud rooms are currently disabled.', requestId, 503);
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
  const dbClient = createSupabaseAdminClient() ?? supabase;

  await Promise.resolve(
    dbClient
      .from('profiles')
      .upsert(
        { id: user.id, display_name: parsed.data.alias },
        { onConflict: 'id', ignoreDuplicates: true }
      )
  ).catch(() => undefined);

  const digest = crypto.createHash('sha256').update(cleanCode).digest('hex');

  // Use admin client to bypass pre-join rooms_member_select RLS cleanly so friends can join by invite code
  const { data: room } = await dbClient
    .from('rooms')
    .select('id, host_id, title, expires_at, start_at, duration_minutes, created_at')
    .eq('invite_digest', digest)
    .gt('expires_at', new Date().toISOString())
    .single();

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

  await dbClient.from('room_members').upsert(
    {
      room_id: room.id,
      user_id: user.id,
      alias: parsed.data.alias,
      ready: true,
    },
    { onConflict: 'room_id,user_id' }
  );

  const { data: members } = await dbClient
    .from('room_members')
    .select('user_id, alias, ready, verified_xp')
    .eq('room_id', room.id);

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
      isSelf: m.user_id === user.id,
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
