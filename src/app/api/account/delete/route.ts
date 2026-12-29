import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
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
  if (!checkRateLimit(getActorKey(req), 10)) {
    return apiFailure('RATE_LIMITED', 'Too many account deletion requests', requestId, 429, true);
  }

  if (!isSupabaseServerConfigured()) {
    return apiSuccess({ deletedLocalOnly: true }, requestId);
  }

  const supabase = await createSupabaseServerClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  if (!supabase || !user) {
    return apiFailure('UNAUTHORIZED', 'No authenticated cloud session to delete.', requestId, 401);
  }

  // Cascade deletes all courses, materials, chunks, topics, tasks, sessions, attempts, reviews, rewards
  const admin = createSupabaseAdminClient();
  const dbClient = admin ?? supabase;
  const { error } = await dbClient.from('profiles').delete().eq('id', user.id);
  let authAccountDeleted = false;

  if (admin) {
    const authDel = await admin.auth.admin.deleteUser(user.id);
    if (error || authDel.error) {
      return apiFailure('UPSTREAM_ERROR', 'Cloud profile deletion failed.', requestId, 500, true);
    }
    authAccountDeleted = true;
  } else if (error) {
    return apiFailure('UPSTREAM_ERROR', 'Cloud profile deletion failed.', requestId, 500, true);
  }

  await supabase.auth.signOut();
  return apiSuccess({ deleted: true, authAccountDeleted, userId: user.id }, requestId);
}
