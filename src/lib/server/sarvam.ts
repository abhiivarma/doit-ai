import 'server-only';
import { budgetGuard, SARVAM_RATES_INR } from './budget';
import { getStudyLanguageMeta, type SarvamTtsLanguageCode } from '@/lib/i18n/languages';

const SARVAM_BASE = 'https://api.sarvam.ai';

export interface SarvamChatResult {
  content: string;
  usageTokens: { input: number; output: number };
}

export async function callSarvamChat(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  timeoutMs?: number;
  requestId: string;
}): Promise<SarvamChatResult> {
  // sarvam-105b is a flagship 105B reasoning model; keep generous token headroom for deep reasoning + formal academic output
  const maxTokens = Math.max(4096, Math.min(6400, (params.maxTokens ?? 1600) + 3000));
  const est = budgetGuard.estimateUpperBoundInr('chat', {
    inputChars: params.systemPrompt.length + params.userPrompt.length,
    maxOutputTokens: maxTokens,
  });

  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const apiKey = process.env.SARVAM_API_KEY!;
  const model = process.env.SARVAM_CHAT_MODEL || 'sarvam-105b';

  try {
    const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        model,
        reasoning_effort: params.reasoningEffort ?? 'medium',
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: params.temperature ?? 0.3,
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 28_000),
    });

    if (!res.ok) {
      budgetGuard.release(params.requestId);
      throw new Error(`SARVAM_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const inTok = json.usage?.prompt_tokens ?? Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 4);
    const outTok = json.usage?.completion_tokens ?? 250;
    const actualInr =
      (inTok / 1_000_000) * SARVAM_RATES_INR.chatInputPer1M +
      (outTok / 1_000_000) * SARVAM_RATES_INR.chatOutputPer1M;

    budgetGuard.reconcile(params.requestId, actualInr);

    const content = json.choices?.[0]?.message?.content?.trim() ?? '';
    if (!content) throw new Error('SARVAM_EMPTY_RESPONSE');

    return { content, usageTokens: { input: inTok, output: outTok } };
  } catch (err) {
    budgetGuard.release(params.requestId);
    throw err;
  }
}

export async function callSarvamStt(params: {
  audioBlob: Blob;
  filename: string;
  languageCode: string;
  mode?: 'transcribe' | 'translate' | 'verbatim' | 'translit' | 'codemix';
  keyterms?: string[];
  requestId: string;
}): Promise<{ transcript: string; languageCode: string | null }> {
  const est = budgetGuard.estimateUpperBoundInr('stt', { audioSeconds: 30 });
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const apiKey = process.env.SARVAM_API_KEY!;
  const model = process.env.SARVAM_STT_MODEL || 'saaras:v4';

  const form = new FormData();
  form.append('file', params.audioBlob, params.filename);
  form.append('model', model);
  form.append('mode', params.mode ?? 'codemix');
  form.append('language_code', params.languageCode || 'unknown');
  if (params.keyterms && params.keyterms.length > 0) {
    form.append('keyterms', JSON.stringify(params.keyterms.slice(0, 50)));
  }

  try {
    const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
      },
      body: form,
      signal: AbortSignal.timeout(16_000),
    });

    if (!res.ok) {
      budgetGuard.release(params.requestId);
      throw new Error(`SARVAM_STT_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      transcript?: string;
      language_code?: string | null;
    };

    budgetGuard.reconcile(params.requestId, est * 0.5);
    return {
      transcript: json.transcript ?? '',
      languageCode: json.language_code ?? null,
    };
  } catch (err) {
    budgetGuard.release(params.requestId);
    throw err;
  }
}

const BULBUL_V3_SPEAKERS = new Set([
  'priya',
  'simran',
  'ritu',
  'kavya',
  'shruti',
  'shubh',
  'neha',
  'amit',
  'rohan',
  'anushka',
  'abhilash',
  'manisha',
  'vidya',
  'arya',
  'karun',
  'hitesh',
]);

export async function callSarvamTts(params: {
  text: string;
  languageCode: SarvamTtsLanguageCode;
  speaker?: string;
  pace?: number;
  requestId: string;
}): Promise<{ audioBuffer: Buffer }> {
  const est = budgetGuard.estimateUpperBoundInr('tts', { inputChars: params.text.length });
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const apiKey = process.env.SARVAM_API_KEY!;
  const configuredModel = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
  const langMeta = getStudyLanguageMeta(params.languageCode);
  const defaultSpeaker =
    params.languageCode === 'te-IN'
      ? process.env.SARVAM_VOICE_TE || 'kavya'
      : langMeta.defaultSpeaker;

  const requestedSpeaker = (params.speaker || defaultSpeaker).trim();
  const resolvedModel = BULBUL_V3_SPEAKERS.has(requestedSpeaker.toLowerCase())
    ? 'bulbul:v3'
    : configuredModel;

  const attemptTts = async (ttsModel: string, ttsSpeaker: string) => {
    return fetch(`${SARVAM_BASE}/text-to-speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        text: params.text.slice(0, 2400),
        target_language_code: params.languageCode,
        language_code: params.languageCode,
        model: ttsModel,
        speaker: ttsSpeaker,
        pace: params.pace ?? 0.95,
        temperature: 0.55,
        speech_sample_rate: 24000,
        enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(16_000),
    });
  };

  try {
    let res = await attemptTts(resolvedModel, requestedSpeaker);
    if (!res.ok) {
      // Automatic fallback to verified flagship Bulbul v3 voices
      const fallbackSpeaker = langMeta.defaultSpeaker || 'priya';
      res = await attemptTts('bulbul:v3', fallbackSpeaker);
    }

    if (!res.ok) {
      budgetGuard.release(params.requestId);
      throw new Error(`SARVAM_TTS_HTTP_${res.status}`);
    }

    const json = (await res.json()) as { audios?: string[] };
    const b64 = json.audios?.[0];
    if (!b64) {
      budgetGuard.release(params.requestId);
      throw new Error('SARVAM_TTS_EMPTY_AUDIO');
    }

    budgetGuard.reconcile(params.requestId, est);
    return { audioBuffer: Buffer.from(b64, 'base64') };
  } catch (err) {
    budgetGuard.release(params.requestId);
    throw err;
  }
}

export async function callSarvamTransliterate(params: {
  input: string;
  sourceLanguageCode?: string;
  targetLanguageCode?: string;
  requestId: string;
}): Promise<string> {
  const est = budgetGuard.estimateUpperBoundInr('transliterate', {});
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  try {
    const res = await fetch(`${SARVAM_BASE}/transliterate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': process.env.SARVAM_API_KEY!,
      },
      body: JSON.stringify({
        input: params.input.slice(0, 1000),
        source_language_code: params.sourceLanguageCode ?? 'te-IN',
        target_language_code: params.targetLanguageCode ?? 'en-IN',
      }),
      signal: AbortSignal.timeout(5_000),
    });

    if (!res.ok) {
      budgetGuard.release(params.requestId);
      throw new Error(`SARVAM_TRANSLIT_HTTP_${res.status}`);
    }

    const json = (await res.json()) as { transliterated_text?: string };
    budgetGuard.reconcile(params.requestId, est);
    return json.transliterated_text ?? params.input;
  } catch (err) {
    budgetGuard.release(params.requestId);
    throw err;
  }
}

export function extractJsonBlock<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const match = raw.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      return null;
    }
  }
}
