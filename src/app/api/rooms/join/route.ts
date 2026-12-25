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
import { createSupabaseServerClient, isSupabaseServerConfigured } from '@/lib/supabase/server';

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

  await Promise.resolve(
    supabase
      .from('profiles')
      .upsert(
        { id: user.id, display_name: parsed.data.alias },
        { onConflict: 'id', ignoreDuplicates: true }
      )
  ).catch(() => undefined);

  const digest = crypto
    .createHash('sha256')
    .update(parsed.data.inviteCode.trim().toUpperCase())
    .digest('hex');

  const { data: room } = await supabase
    .from('rooms')
    .select('id, title, expires_at, start_at, duration_minutes')
    .eq('invite_digest', digest)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (!room) {
    return apiFailure('INVALID_INPUT', 'Invite code invalid or expired.', requestId, 404);
  }

  await supabase.from('room_members').upsert({
    room_id: room.id,
    user_id: user.id,
    alias: parsed.data.alias,
    ready: false,
  });

  return apiSuccess({ room }, requestId);
}
