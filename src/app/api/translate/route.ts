import { TranslateRequestSchema } from '@/lib/contracts/api';
import {
  getStudyLanguageMeta,
  SARVAM_STUDY_LANGUAGES,
  toSarvamTtsLanguage,
} from '@/lib/i18n/languages';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import {
  callSarvamChat,
  callSarvamTextLid,
  callSarvamTranslate,
  callSarvamTransliterate,
} from '@/lib/server/sarvam';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 35)) {
    return apiFailure('RATE_LIMITED', 'Translation rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = TranslateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid translate input', requestId, 400);
  }

  const cleanText = sanitizeUntrustedText(parsed.data.text).trim();
  if (!cleanText) {
    return apiFailure('INVALID_INPUT', 'Text to translate cannot be empty', requestId, 400);
  }

  const targetMeta = getStudyLanguageMeta(parsed.data.targetLanguage);
  const targetCode = toSarvamTtsLanguage(parsed.data.targetLanguage);
  const estNeeded = budgetGuard.estimateUpperBoundInr('translate', { inputChars: cleanText.length }) + 0.002;
  const snap = budgetGuard.getSnapshot();

  if (snap.aiEnabled && snap.hasKey && snap.remainingInr >= estNeeded) {
    try {
      let detectedSourceLanguage: string | null = null;
      let detectedScript: string | null = null;
      let sourceCode: string =
        parsed.data.sourceLanguage === 'auto'
          ? 'auto'
          : parsed.data.sourceLanguage === 'mixed-te-en'
            ? /[\u0C00-\u0C7F]/.test(cleanText)
              ? 'te-IN'
              : 'auto'
            : toSarvamTtsLanguage(parsed.data.sourceLanguage);

      if (parsed.data.sourceLanguage === 'auto') {
        try {
          const lid = await callSarvamTextLid({
            input: cleanText.slice(0, 400),
            requestId: `${requestId}_lid`,
          });
          detectedSourceLanguage = lid.languageCode;
          detectedScript = lid.scriptCode;
          // Keep 'auto' when script is Latin (e.g. Romanized Tenglish detected as te-IN/Latn)
          if (
            lid.languageCode &&
            lid.scriptCode !== 'Latn' &&
            (SARVAM_STUDY_LANGUAGES as readonly string[]).includes(lid.languageCode)
          ) {
            sourceCode = lid.languageCode;
          }
        } catch {
          // mayura:v1 supports auto cleanly even if text-lid skipped
        }
      }

      let translatedText = cleanText;
      const wantsMixedTeEn = parsed.data.targetLanguage === 'mixed-te-en';
      if (!wantsMixedTeEn && sourceCode === targetCode && targetCode !== 'en-IN' && !/[\u0900-\u0D7F]/.test(cleanText)) {
        sourceCode = 'auto';
      }

      if (sourceCode === targetCode && wantsMixedTeEn) {
        // mayura:v1 rejects same-language (te-IN -> te-IN); rewrite cleanly into Tenglish via chat or English pivot
        try {
          const chatRes = await callSarvamChat({
            systemPrompt:
              'Rewrite the provided Telugu academic text into natural Telugu-English code-mixed (Tenglish) phrasing, preserving all scientific accuracy. Return ONLY the rewritten text without quotes or commentary.',
            userPrompt: cleanText,
            maxTokens: 600,
            reasoningEffort: 'none',
            timeoutMs: 12_000,
            requestId: `${requestId}_mix`,
          });
          translatedText = chatRes.content.trim() || cleanText;
        } catch {
          const enPivot = await callSarvamTranslate({
            input: cleanText,
            sourceLanguageCode: 'te-IN',
            targetLanguageCode: 'en-IN',
            mode: 'formal',
            requestId: `${requestId}_p1`,
          });
          const mixedRes = await callSarvamTranslate({
            input: enPivot.translatedText,
            sourceLanguageCode: 'en-IN',
            targetLanguageCode: 'te-IN',
            mode: 'code-mixed',
            requestId: `${requestId}_p2`,
          });
          translatedText = mixedRes.translatedText;
        }
      } else if (sourceCode !== targetCode || wantsMixedTeEn) {
        const res = await callSarvamTranslate({
          input: cleanText,
          sourceLanguageCode: sourceCode,
          targetLanguageCode: targetCode,
          mode: wantsMixedTeEn ? 'code-mixed' : 'formal',
          requestId,
        });
        translatedText = res.translatedText;
      }

      let romanizedCaption: string | undefined;
      if (parsed.data.includeRomanizedCaption && targetCode !== 'en-IN' && translatedText) {
        try {
          romanizedCaption = await callSarvamTransliterate({
            input: translatedText.slice(0, 950),
            sourceLanguageCode: targetCode,
            requestId: `${requestId}_tr`,
          });
        } catch {
          if (targetCode === 'te-IN') {
            romanizedCaption = toBasicRomanizedTelugu(translatedText);
          }
        }
      }

      return apiSuccess(
        {
          mode: 'live_sarvam' as const,
          translatedText,
          targetLanguage: targetCode,
          languageLabel: `${targetMeta.label} (${targetMeta.nativeLabel})`,
          detectedSourceLanguage,
          detectedScript,
          romanizedCaption,
        },
        requestId
      );
    } catch {
      // Fall through cleanly to offline fallback
    }
  }

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      translatedText: cleanText,
      targetLanguage: targetCode,
      languageLabel: `${targetMeta.label} (${targetMeta.nativeLabel})`,
      detectedSourceLanguage: null,
      detectedScript: null,
      romanizedCaption: targetCode === 'te-IN' ? toBasicRomanizedTelugu(cleanText) : undefined,
    },
    requestId
  );
}
