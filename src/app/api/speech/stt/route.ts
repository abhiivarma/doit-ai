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
import { toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB cap for speech & extracted video audio clips

function inferAudioMime(declaredMime: string, filename: string): string {
  const cleanMime = declaredMime.trim().toLowerCase();
  if (cleanMime && cleanMime !== 'application/octet-stream') {
    return cleanMime;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return cleanMime || 'audio/webm';
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 20)) {
    return apiFailure('RATE_LIMITED', 'Speech rate limit reached', requestId, 429, true);
  }

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 128 * 1024) {
      return apiFailure('INVALID_INPUT', 'Audio clip must be between 1 byte and 8 MB', requestId, 400);
    }
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiFailure('INVALID_INPUT', 'Expected multipart/form-data with audio file', requestId, 400);
  }

  const audio = formData.get('file');
  const languageHint = String(formData.get('language') ?? 'en-IN').trim();

  if (!(audio instanceof Blob)) {
    return apiFailure('INVALID_INPUT', 'Missing audio clip', requestId, 400);
  }
  if (audio.size === 0 || audio.size > MAX_AUDIO_BYTES) {
    return apiFailure('INVALID_INPUT', 'Audio clip must be between 1 byte and 8 MB', requestId, 400);
  }

  const filename = (audio as File).name || 'recording.webm';
  const inferredMime = inferAudioMime(audio.type || '', filename);
  const buf = Buffer.from(await audio.arrayBuffer());
  const sig = validateServerBufferSignature(buf, inferredMime, filename);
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
    const isAuto = !languageHint || languageHint === 'unknown' || languageHint === 'auto';
    const langParam = isAuto ? 'unknown' : toSarvamTtsLanguage(languageHint);
    const mode = languageHint === 'mixed-te-en' ? 'codemix' : 'transcribe';
    const res = await callSarvamStt({
      audioBlob: audio,
      filename,
      languageCode: langParam,
      mode,
      requestId,
    });

    const detectedLang =
      res.languageCode && res.languageCode !== 'unknown'
        ? res.languageCode
        : !isAuto
          ? langParam
          : null;

    let romanizedTranscript: string | undefined;
    if (res.transcript.trim() && detectedLang && detectedLang !== 'en-IN') {
      try {
        romanizedTranscript = await callSarvamTransliterate({
          input: res.transcript.slice(0, 950),
          sourceLanguageCode: detectedLang,
          requestId: `${requestId}_tr`,
        });
      } catch {
        if (detectedLang === 'te-IN') {
          romanizedTranscript = toBasicRomanizedTelugu(res.transcript);
        }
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
