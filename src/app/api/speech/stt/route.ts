import { budgetGuard } from '@/lib/server/budget';
import { validateServerBufferSignature } from '@/lib/server/files';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { callSarvamStt, callSarvamTransliterate } from '@/lib/server/sarvam';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB cap for speech & extracted video audio clips

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 20)) {
    return apiFailure('RATE_LIMITED', 'Speech rate limit reached', requestId, 429, true);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiFailure('INVALID_INPUT', 'Expected multipart/form-data with audio file', requestId, 400);
  }

  const audio = formData.get('file');
  const languageHint = String(formData.get('language') ?? 'en-IN');

  if (!(audio instanceof Blob)) {
    return apiFailure('INVALID_INPUT', 'Missing audio clip', requestId, 400);
  }
  if (audio.size === 0 || audio.size > MAX_AUDIO_BYTES) {
    return apiFailure('INVALID_INPUT', 'Audio clip must be between 1 byte and 4 MB', requestId, 400);
  }

  const buf = Buffer.from(await audio.arrayBuffer());
  const sig = validateServerBufferSignature(buf, audio.type || 'audio/webm');
  if (!sig.valid) {
    return apiFailure('INVALID_INPUT', sig.reason ?? 'Invalid audio format', requestId, 400);
  }

  const snap = budgetGuard.getSnapshot();
  if (!snap.aiEnabled || !snap.hasKey) {
    return apiFailure(
      'NO_CREDITS',
      'Live Sarvam speech recognition requires AI_ENABLED=true and a server SARVAM_API_KEY. Use the editable transcript box or browser mic in Practice Demo.',
      requestId,
      503,
      false
    );
  }

  try {
    const langParam = languageHint === 'mixed-te-en' ? 'te-IN' : languageHint;
    const mode = languageHint === 'mixed-te-en' ? 'codemix' : 'transcribe';
    const res = await callSarvamStt({
      audioBlob: audio,
      filename: (audio as File).name || 'recording.webm',
      languageCode: langParam,
      mode,
      keyterms: ['half-life', 'first-order', 'ligand', 'rate constant', 'ln(2)/k'],
      requestId,
    });

    let romanizedTranscript: string | undefined;
    if (res.transcript && (languageHint === 'te-IN' || languageHint === 'mixed-te-en')) {
      try {
        romanizedTranscript = await callSarvamTransliterate({
          input: res.transcript,
          requestId: `${requestId}_tr`,
        });
      } catch {
        romanizedTranscript = toBasicRomanizedTelugu(res.transcript);
      }
    }

    return apiSuccess(
      {
        mode: 'live_sarvam' as const,
        transcript: res.transcript,
        languageCode: res.languageCode,
        romanizedTranscript,
      },
      requestId
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speech service unavailable';
    const isQuota = msg.includes('BUDGET_NO_CREDITS');
    return apiFailure(
      isQuota ? 'NO_CREDITS' : 'UPSTREAM_ERROR',
      isQuota
        ? 'Free Sarvam credit budget exhausted. Please type or edit your answer directly.'
        : 'Sarvam speech recognition unavailable right now. Please type or edit your answer directly.',
      requestId,
      isQuota ? 402 : 502,
      !isQuota
    );
  }
}
