import { budgetGuard } from '@/lib/server/budget';
import { SARVAM_STUDY_LANGUAGES } from '@/lib/i18n/languages';
import { apiSuccess, getRequestId } from '@/lib/server/limits';
import { isSupabaseServerConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const requestId = getRequestId();
  const snap = budgetGuard.getSnapshot();

  return apiSuccess(
    {
      aiEnabled: snap.aiEnabled,
      liveSarvamReady: snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.01,
      cloudOcrEnabled: process.env.ENABLE_CLOUD_OCR === 'true' && snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.01,
      roomsEnabled: process.env.ENABLE_ROOMS === 'true',
      supabaseConfigured: isSupabaseServerConfigured(),
      mode: snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.01 ? 'live_sarvam' : 'practice_demo',
      budget: {
        limitInr: snap.limitInr,
        remainingInr: snap.remainingInr,
      },
      supportedLanguages: [...SARVAM_STUDY_LANGUAGES],
      sarvamProducts: [
        'sarvam-105b',
        'saaras:v4',
        'bulbul:v3',
        'doc-ai:v1',
        'mayura:v1',
        'transliterate',
        'text-lid',
      ],
    },
    requestId
  );
}
