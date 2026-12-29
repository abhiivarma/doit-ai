import { SessionCompleteRequestSchema } from '@/lib/contracts/api';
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 40)) {
    return apiFailure('RATE_LIMITED', 'Too many completion requests', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = SessionCompleteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid completion payload', requestId, 400);
  }

  // Server verifies XP strictly from verified status — never trusts arbitrary client XP numbers
  const isVerifiedMastery =
    (parsed.data.verification === 'live_sarvam' || parsed.data.verification === 'practice_demo') &&
    parsed.data.accuracyPercent >= 90;
  const verifiedXp = 10 + (isVerifiedMastery ? 20 : 0);
  const verifiedCoins = isVerifiedMastery ? 15 : 5;

  if (isSupabaseServerConfigured()) {
    const supabase = await createSupabaseServerClient();
    const userRes = await supabase?.auth.getUser();
    const user = userRes?.data.user;
    if (supabase && user) {
      const admin = createSupabaseAdminClient();
      const dbClient = admin ?? supabase;

      if (UUID_PATTERN.test(parsed.data.sessionId)) {
        const { data, error } = await dbClient.rpc('complete_study_session', {
          p_owner_id: user.id,
          p_session_id: parsed.data.sessionId,
          p_reward_key: parsed.data.idempotencyKey,
          p_xp: verifiedXp,
          p_coins: verifiedCoins,
          p_reason: 'Verified study session completion',
        });
        if (!error) {
          return apiSuccess({ synced: true, rpcResult: data, verifiedXp }, requestId);
        }
        const isUnauthorized = error.message?.toLowerCase().includes('unauthorized');
        return apiFailure(
          isUnauthorized ? 'UNAUTHORIZED' : 'UPSTREAM_ERROR',
          isUnauthorized ? 'Unauthorized session completion.' : 'Failed to verify cloud session completion.',
          requestId,
          isUnauthorized ? 403 : 500,
          !isUnauthorized
        );
      }

      // Local Dexie (non-UUID) session ID: record reward ledger idempotently via admin client
      if (admin) {
        const fallbackName = user.email?.split('@')[0]?.trim() || 'Learner';
        await admin
          .from('profiles')
          .upsert(
            { id: user.id, display_name: fallbackName },
            { onConflict: 'id', ignoreDuplicates: true }
          );

        const { error: ledgerErr } = await admin.from('reward_ledger').upsert(
          {
            owner_id: user.id,
            reward_key: parsed.data.idempotencyKey,
            delta_xp: verifiedXp,
            delta_coins: verifiedCoins,
            reason: 'Verified study session completion',
          },
          { onConflict: 'owner_id,reward_key', ignoreDuplicates: true }
        );
        if (!ledgerErr) {
          return apiSuccess({ synced: true, verifiedXp, idempotencyKey: parsed.data.idempotencyKey }, requestId);
        }
      }
    }
  }

  return apiSuccess(
    {
      synced: false,
      localOnly: true,
      verifiedXp,
      idempotencyKey: parsed.data.idempotencyKey,
    },
    requestId
  );
}
