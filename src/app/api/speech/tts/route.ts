import { NextResponse } from 'next/server';
import { TtsRequestSchema } from '@/lib/contracts/api';
import { toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { callSarvamTransliterate, callSarvamTts } from '@/lib/server/sarvam';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'TTS rate limit reached', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = TtsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid TTS input', requestId, 400);
  }

  const { text, language, speaker, pace, includeRomanizedCaption } = parsed.data;
  const cleanText = text.trim();
  if (!cleanText) {
    return apiFailure('INVALID_INPUT', 'Text for speech cannot be empty', requestId, 400);
  }

  const snap = budgetGuard.getSnapshot();
  if (!snap.aiEnabled || !snap.hasKey) {
    return apiFailure('NO_CREDITS', 'Live Sarvam TTS not enabled (Practice Demo mode).', requestId, 503, false);
  }

  const targetLang = toSarvamTtsLanguage(language);
  const explicitPace =
    body && typeof body === 'object' && 'pace' in body && (body as Record<string, unknown>).pace !== undefined
      ? pace
      : undefined;

  try {
    const { audioBuffer } = await callSarvamTts({
      text: cleanText,
      languageCode: targetLang,
      speaker,
      pace: explicitPace,
      requestId,
    });

    let romanizedCaption = '';
    if (includeRomanizedCaption && targetLang !== 'en-IN') {
      try {
        romanizedCaption = await callSarvamTransliterate({
          input: cleanText.slice(0, 950),
          sourceLanguageCode: targetLang,
          requestId: `${requestId}_tr`,
        });
      } catch {
        if (targetLang === 'te-IN') {
          romanizedCaption = toBasicRomanizedTelugu(cleanText);
        }
      }
    }

    return new NextResponse(new Uint8Array(audioBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
        ...(romanizedCaption ? { 'X-Romanized-Caption': encodeURIComponent(romanizedCaption) } : {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'TTS upstream error';
    const isQuota = msg.includes('BUDGET_NO_CREDITS');
    return apiFailure(
      isQuota ? 'NO_CREDITS' : 'UPSTREAM_ERROR',
      isQuota ? 'Free Sarvam budget limit reached.' : 'Sarvam voice playback unavailable.',
      requestId,
      isQuota ? 402 : 502,
      !isQuota
    );
  }
}
