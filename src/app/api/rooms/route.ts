import crypto from 'node:crypto';
import { RoomCreateRequestSchema } from '@/lib/contracts/api';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { getSupabaseRoomsForUser, upsertSharedRoom } from '@/lib/server/roomStore';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';
import type { LocalRoomRecord } from '@/lib/local/db';

export async function GET(req: Request) {
  const requestId = getRequestId();
  if (!checkRateLimit(getActorKey(req), 40)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }
  const supabase = await createSupabaseServerClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  if (!supabase || !user) {
    return apiFailure('UNAUTHORIZED', 'Sign in required for cloud room listing.', requestId, 401);
  }
  const rooms = await getSupabaseRoomsForUser(user.id, supabase);
  return apiSuccess({ rooms }, requestId);
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 20)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  if (process.env.ENABLE_ROOMS !== 'true') {
    return apiFailure(
      'UPSTREAM_ERROR',
      'Cloud rooms are currently disabled (ENABLE_ROOMS=false). Local room preview remains usable in Solo mode.',
      requestId,
      503
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = RoomCreateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid room payload', requestId, 400);
  }

  const inviteCode = crypto.randomBytes(3).toString('hex').toUpperCase();
  const inviteDigest = crypto.createHash('sha256').update(inviteCode).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const supabase = await createSupabaseServerClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  if (!supabase || !user) {
    return apiFailure('UNAUTHORIZED', 'Sign in required for cloud multiplayer rooms.', requestId, 401);
  }

  const dbClient = createSupabaseAdminClient() ?? supabase;

  const { error: profileErr } = await dbClient
    .from('profiles')
    .upsert(
      { id: user.id, display_name: parsed.data.alias },
      { onConflict: 'id', ignoreDuplicates: true }
    );
  if (profileErr) {
    console.warn('[api/rooms] profile upsert warning:', profileErr.message);
  }

  const { data: room, error } = await dbClient
    .from('rooms')
    .insert({
      host_id: user.id,
      title: parsed.data.title,
      invite_digest: inviteDigest,
      expires_at: expiresAt,
      duration_minutes: parsed.data.durationMinutes,
    })
    .select('id, title, expires_at, duration_minutes, created_at')
    .single();

  if (error || !room) {
    return apiFailure('UPSTREAM_ERROR', 'Failed to create cloud room.', requestId, 500, true);
  }

  const { error: memberErr } = await dbClient.from('room_members').upsert(
    {
      room_id: room.id,
      user_id: user.id,
      alias: parsed.data.alias,
      ready: true,
      verified_xp: 0,
    },
    { onConflict: 'room_id,user_id' }
  );

  if (memberErr) {
    return apiFailure('UPSTREAM_ERROR', 'Room created but failed to register host membership.', requestId, 500, true);
  }

  const nowIso = room.created_at || new Date().toISOString();
  const localRoom = upsertSharedRoom({
    id: room.id,
    title: room.title,
    inviteCode,
    hostAlias: parsed.data.alias,
    durationMinutes: room.duration_minutes,
    startAt: null,
    expiresAt: room.expires_at,
    members: [
      {
        id: user.id,
        alias: parsed.data.alias,
        ready: true,
        verifiedXp: 0,
        isSelf: false,
        status: 'ready',
      },
    ],
    messages: [
      {
        id: `msg-init-${room.id.slice(0, 8)}`,
        senderAlias: 'MIKO Room Bot',
        content: `Welcome to ${room.title}! Upload your syllabus with an Exam Date & Time in #syllabus-timetable to auto-generate a shared countdown timetable, or start a synced sprint.`,
        channel: 'lounge',
        kind: 'system',
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
  } satisfies LocalRoomRecord);

  return apiSuccess({ room, inviteCode, localRoom }, requestId, 201);
}
