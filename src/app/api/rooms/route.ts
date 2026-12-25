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
import { createSupabaseServerClient, isSupabaseServerConfigured } from '@/lib/supabase/server';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 20)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  if (process.env.ENABLE_ROOMS !== 'true' && !isSupabaseServerConfigured()) {
    return apiFailure(
      'UNAUTHORIZED',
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

  await Promise.resolve(
    supabase
      .from('profiles')
      .upsert(
        { id: user.id, display_name: parsed.data.alias },
        { onConflict: 'id', ignoreDuplicates: true }
      )
  ).catch(() => undefined);

  const { data: room, error } = await supabase
    .from('rooms')
    .insert({
      host_id: user.id,
      title: parsed.data.title,
      invite_digest: inviteDigest,
      expires_at: expiresAt,
      duration_minutes: parsed.data.durationMinutes,
    })
    .select('id, title, expires_at, duration_minutes')
    .single();

  if (error || !room) {
    return apiFailure('UPSTREAM_ERROR', 'Failed to create cloud room.', requestId, 500, true);
  }

  await supabase.from('room_members').insert({
    room_id: room.id,
    user_id: user.id,
    alias: parsed.data.alias,
    ready: true,
    verified_xp: 0,
  });

  return apiSuccess({ room, inviteCode }, requestId, 201);
}
