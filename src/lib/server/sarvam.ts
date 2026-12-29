import 'server-only';
import { budgetGuard, SARVAM_RATES_INR } from './budget';
import { getStudyLanguageMeta, type SarvamTtsLanguageCode } from '@/lib/i18n/languages';

const SARVAM_BASE = 'https://api.sarvam.ai';

function getSarvamApiKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) {
    throw new Error('SARVAM_NO_KEY');
  }
  return key;
}

/**
 * Wraps fetch against api.sarvam.ai with short transient retry on Node HTTP/2 resets (ECONNRESET)
 * and 502/503/504 gateway blips, allocating a fresh AbortSignal timeout and RequestInit per attempt.
 */
export async function fetchSarvamWithRetry(
  url: string,
  init: RequestInit | (() => RequestInit),
  attempts = 3,
  perAttemptTimeoutMs?: number
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const reqInit = typeof init === 'function' ? init() : { ...init };
      if (perAttemptTimeoutMs && perAttemptTimeoutMs > 0) {
        reqInit.signal = AbortSignal.timeout(perAttemptTimeoutMs);
      }
      const res = await fetch(url, reqInit);
      if (res.status < 500 || res.status === 500 || i === attempts - 1) {
        return res;
      }
      await new Promise((r) => setTimeout(r, 220 * (i + 1)));
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 220 * (i + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('SARVAM_NETWORK_ERROR');
}

export interface SarvamChatResult {
  content: string;
  usageTokens: { input: number; output: number };
}

async function runSingleChatAttempt(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  reasoningEffort: 'none' | 'low' | 'medium' | 'high';
  timeoutMs: number;
  jsonObject?: boolean;
  requestId: string;
}): Promise<{
  content: string;
  reasoningContent: string;
  finishReason: string | null;
  usageTokens: { input: number; output: number };
}> {
  const est = budgetGuard.estimateUpperBoundInr('chat', {
    inputChars: params.systemPrompt.length + params.userPrompt.length,
    maxOutputTokens: params.maxTokens,
  });

  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const model = process.env.SARVAM_CHAT_MODEL?.trim() || 'sarvam-105b';
  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };
  const settleReconcile = (actualInr: number) => {
    if (!settled) {
      settled = true;
      budgetGuard.reconcile(params.requestId, actualInr);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const res = await fetchSarvamWithRetry(
      `${SARVAM_BASE}/v2/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          model,
          reasoning_effort: params.reasoningEffort,
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
          max_tokens: params.maxTokens,
          temperature: params.temperature,
          ...(params.jsonObject ? { response_format: { type: 'json_object' } } : {}),
        }),
      },
      2,
      params.timeoutMs
    );

    if (!res.ok) {
      settleRelease();
      throw new Error(`SARVAM_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null; reasoning_content?: string | null };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const inTok =
      json.usage?.prompt_tokens ?? Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 4);
    const outTok = json.usage?.completion_tokens ?? 250;
    const actualInr =
      (inTok / 1_000_000) * SARVAM_RATES_INR.chatInputPer1M +
      (outTok / 1_000_000) * SARVAM_RATES_INR.chatOutputPer1M;

    settleReconcile(actualInr);

    const choice = json.choices?.[0];
    return {
      content: choice?.message?.content?.trim() ?? '',
      reasoningContent: choice?.message?.reasoning_content?.trim() ?? '',
      finishReason: choice?.finish_reason ?? null,
      usageTokens: { input: inTok, output: outTok },
    };
  } catch (err) {
    settleRelease();
    throw err;
  }
}

export async function callSarvamChat(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  timeoutMs?: number;
  jsonObject?: boolean;
  requestId: string;
}): Promise<SarvamChatResult> {
  // sarvam-105b is a flagship 105B reasoning model; keep generous token headroom for deep reasoning + formal academic output
  const maxTokens = Math.max(4096, Math.min(6400, (params.maxTokens ?? 1600) + 3000));
  const initialEffort = params.reasoningEffort ?? 'medium';
  const timeoutMs = params.timeoutMs ?? 28_000;
  const temperature = params.temperature ?? 0.3;

  const first = await runSingleChatAttempt({
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    maxTokens,
    temperature,
    reasoningEffort: initialEffort,
    timeoutMs,
    jsonObject: params.jsonObject,
    requestId: params.requestId,
  });

  if (first.content) {
    return { content: first.content, usageTokens: first.usageTokens };
  }

  // If sarvam-105b spent max_tokens on reasoning_content and left content empty, retry once with reasoning_effort: 'none'
  if (initialEffort !== 'none' && (first.reasoningContent || first.finishReason === 'length')) {
    const second = await runSingleChatAttempt({
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxTokens,
      temperature,
      reasoningEffort: 'none',
      timeoutMs,
      jsonObject: params.jsonObject,
      requestId: `${params.requestId}_r0`,
    });
    if (second.content) {
      return {
        content: second.content,
        usageTokens: {
          input: first.usageTokens.input + second.usageTokens.input,
          output: first.usageTokens.output + second.usageTokens.output,
        },
      };
    }
  }

  throw new Error('SARVAM_EMPTY_RESPONSE');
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

  const model = process.env.SARVAM_STT_MODEL?.trim() || 'saaras:v4';
  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const res = await fetchSarvamWithRetry(
      `${SARVAM_BASE}/speech-to-text`,
      () => {
        const retryForm = new FormData();
        retryForm.append('file', params.audioBlob, params.filename);
        retryForm.append('model', model);
        retryForm.append('mode', params.mode ?? 'codemix');
        retryForm.append('language_code', params.languageCode || 'unknown');
        if (params.keyterms && params.keyterms.length > 0) {
          retryForm.append('keyterms', JSON.stringify(params.keyterms.slice(0, 50)));
        }
        return {
          method: 'POST',
          headers: {
            'api-subscription-key': apiKey,
          },
          body: retryForm,
        };
      },
      2,
      18_000
    );

    if (!res.ok) {
      settleRelease();
      throw new Error(`SARVAM_STT_HTTP_${res.status}`);
    }

    const json = (await res.json()) as {
      transcript?: string;
      language_code?: string | null;
    };

    settled = true;
    budgetGuard.reconcile(params.requestId, est * 0.5);
    return {
      transcript: json.transcript ?? '',
      languageCode: json.language_code ?? null,
    };
  } catch (err) {
    settleRelease();
    throw err;
  }
}

// Verified live Bulbul v3 speaker IDs (excludes v2 speakers such as anushka/abhilash/manisha/vidya/arya/karun/hitesh)
const BULBUL_V3_SPEAKERS = new Set([
  'aditya',
  'ritu',
  'ashutosh',
  'priya',
  'neha',
  'rahul',
  'pooja',
  'rohan',
  'simran',
  'kavya',
  'amit',
  'dev',
  'ishita',
  'shreya',
  'ratan',
  'varun',
  'manan',
  'sumit',
  'roopa',
  'kabir',
  'aayan',
  'shubh',
  'advait',
  'anand',
  'tanya',
  'tarun',
  'sunny',
  'mani',
  'gokul',
  'vijay',
  'shruti',
  'suhani',
  'mohit',
  'kavitha',
  'rehan',
  'soham',
  'rupali',
]);

function isBulbulV4Persona(speaker: string): boolean {
  return /^[a-z0-9]+_[a-z]{2}_/i.test(speaker) || speaker.includes('_');
}

export async function callSarvamTts(params: {
  text: string;
  languageCode: SarvamTtsLanguageCode;
  speaker?: string;
  pace?: number;
  requestId: string;
}): Promise<{ audioBuffer: Buffer }> {
  const cleanText = params.text.trim();
  if (!cleanText) {
    throw new Error('SARVAM_TTS_EMPTY_INPUT');
  }

  const est = budgetGuard.estimateUpperBoundInr('tts', { inputChars: cleanText.length });
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const configuredModel = process.env.SARVAM_TTS_MODEL?.trim() || 'bulbul:v3';
  const langMeta = getStudyLanguageMeta(params.languageCode);
  const defaultSpeaker =
    params.languageCode === 'te-IN'
      ? process.env.SARVAM_VOICE_TE?.trim() || langMeta.defaultSpeaker
      : params.languageCode === 'en-IN'
        ? process.env.SARVAM_VOICE_EN?.trim() || langMeta.defaultSpeaker
        : langMeta.defaultSpeaker;

  const requestedSpeaker = (params.speaker || defaultSpeaker).trim();
  const lowerSpeaker = requestedSpeaker.toLowerCase();
  const resolvedModel = isBulbulV4Persona(requestedSpeaker)
    ? 'bulbul:v4-flash'
    : BULBUL_V3_SPEAKERS.has(lowerSpeaker)
      ? 'bulbul:v3'
      : configuredModel;
  const resolvedSpeaker =
    resolvedModel === 'bulbul:v3' && !BULBUL_V3_SPEAKERS.has(lowerSpeaker)
      ? langMeta.defaultSpeaker
      : requestedSpeaker;

  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const attemptTts = async (ttsModel: string, ttsSpeaker: string) => {
      return fetchSarvamWithRetry(
        `${SARVAM_BASE}/text-to-speech`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': apiKey,
          },
          body: JSON.stringify({
            text: cleanText.slice(0, 2400),
            language_code: params.languageCode,
            model: ttsModel,
            speaker: ttsSpeaker,
            pace: params.pace ?? 0.95,
            temperature: 0.55,
            speech_sample_rate: 24000,
            enable_preprocessing: true,
          }),
        },
        2,
        12_000
      );
    };
    let res = await attemptTts(resolvedModel, resolvedSpeaker);
    if (!res.ok && (res.status === 400 || res.status === 404 || res.status === 422)) {
      // Automatic fallback to verified flagship Bulbul v3 voices
      const candidateFallback = langMeta.defaultSpeaker || 'priya';
      const fallbackSpeaker = BULBUL_V3_SPEAKERS.has(candidateFallback.toLowerCase())
        ? candidateFallback
        : 'priya';
      if (resolvedModel !== 'bulbul:v3' || resolvedSpeaker.toLowerCase() !== fallbackSpeaker.toLowerCase()) {
        res = await attemptTts('bulbul:v3', fallbackSpeaker);
      }
    }

    if (!res.ok) {
      settleRelease();
      throw new Error(`SARVAM_TTS_HTTP_${res.status}`);
    }

    const json = (await res.json()) as { audios?: string[] };
    const b64 = json.audios?.[0];
    if (!b64) {
      settleRelease();
      throw new Error('SARVAM_TTS_EMPTY_AUDIO');
    }

    settled = true;
    budgetGuard.reconcile(params.requestId, est);
    return { audioBuffer: Buffer.from(b64, 'base64') };
  } catch (err) {
    settleRelease();
    throw err;
  }
}

export async function callSarvamTransliterate(params: {
  input: string;
  sourceLanguageCode?: string;
  targetLanguageCode?: string;
  requestId: string;
}): Promise<string> {
  const cleanInput = params.input.trim();
  if (!cleanInput) {
    return params.input;
  }

  const est = budgetGuard.estimateUpperBoundInr('transliterate', {});
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const res = await fetchSarvamWithRetry(
      `${SARVAM_BASE}/transliterate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          input: cleanInput.slice(0, 950),
          source_language_code: params.sourceLanguageCode ?? 'te-IN',
          target_language_code: params.targetLanguageCode ?? 'en-IN',
        }),
      },
      3,
      7_000
    );

    if (!res.ok) {
      settleRelease();
      throw new Error(`SARVAM_TRANSLIT_HTTP_${res.status}`);
    }

    const json = (await res.json()) as { transliterated_text?: string };
    settled = true;
    budgetGuard.reconcile(params.requestId, est);
    return json.transliterated_text ?? cleanInput;
  } catch (err) {
    settleRelease();
    throw err;
  }
}

export async function callSarvamTextLid(params: {
  input: string;
  requestId: string;
}): Promise<{ languageCode: string | null; scriptCode: string | null }> {
  const cleanInput = params.input.trim();
  if (!cleanInput) {
    return { languageCode: null, scriptCode: null };
  }

  const est = budgetGuard.estimateUpperBoundInr('text_lid', { inputChars: cleanInput.length });
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const res = await fetchSarvamWithRetry(
      `${SARVAM_BASE}/text-lid`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          input: cleanInput.slice(0, 950),
        }),
      },
      3,
      7_000
    );

    if (!res.ok) {
      settleRelease();
      throw new Error(`SARVAM_LID_HTTP_${res.status}`);
    }

    const json = (await res.json()) as { language_code?: string | null; script_code?: string | null };
    settled = true;
    budgetGuard.reconcile(params.requestId, est);
    return {
      languageCode: json.language_code ?? null,
      scriptCode: json.script_code ?? null,
    };
  } catch (err) {
    settleRelease();
    throw err;
  }
}

function splitTranslateChunks(text: string, maxLen = 950): string[] {
  if (text.length <= maxLen) return [text];

  const sentences = text.split(/(?<=[.!?।॥\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  const pushPiece = (piece: string) => {
    if (piece.length <= maxLen) {
      chunks.push(piece);
      return;
    }
    const words = piece.split(/\s+/);
    let buf = '';
    for (const w of words) {
      if (w.length > maxLen) {
        if (buf) {
          chunks.push(buf);
          buf = '';
        }
        for (let i = 0; i < w.length; i += maxLen) {
          chunks.push(w.slice(i, i + maxLen));
        }
      } else if (!buf) {
        buf = w;
      } else if (buf.length + 1 + w.length <= maxLen) {
        buf += ` ${w}`;
      } else {
        chunks.push(buf);
        buf = w;
      }
    }
    if (buf) chunks.push(buf);
  };

  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (!current) {
      if (trimmed.length <= maxLen) {
        current = trimmed;
      } else {
        pushPiece(trimmed);
      }
    } else if (current.length + 1 + trimmed.length <= maxLen) {
      current += ` ${trimmed}`;
    } else {
      chunks.push(current);
      if (trimmed.length <= maxLen) {
        current = trimmed;
      } else {
        current = '';
        pushPiece(trimmed);
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function callSarvamTranslate(params: {
  input: string;
  sourceLanguageCode?: string;
  targetLanguageCode: SarvamTtsLanguageCode;
  mode?: 'formal' | 'modern-colloquial' | 'classic-colloquial' | 'code-mixed';
  requestId: string;
}): Promise<{ translatedText: string }> {
  const cleanInput = params.input.trim();
  if (!cleanInput) {
    return { translatedText: '' };
  }

  const est = budgetGuard.estimateUpperBoundInr('translate', { inputChars: cleanInput.length });
  const reservation = budgetGuard.tryReserve(params.requestId, est);
  if (!reservation.allowed) {
    throw new Error(`BUDGET_${reservation.reason}`);
  }

  const chunks = splitTranslateChunks(cleanInput, 950);
  let settled = false;
  const settleRelease = () => {
    if (!settled) {
      settled = true;
      budgetGuard.release(params.requestId);
    }
  };

  try {
    const apiKey = getSarvamApiKey();
    const translatedParts: string[] = [];
    for (const chunk of chunks) {
      const res = await fetchSarvamWithRetry(
        `${SARVAM_BASE}/translate`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-subscription-key': apiKey,
          },
          body: JSON.stringify({
            input: chunk,
            source_language_code: params.sourceLanguageCode || 'auto',
            target_language_code: params.targetLanguageCode,
            model: 'mayura:v1',
            mode: params.mode ?? 'formal',
          }),
        },
        3,
        12_000
      );

      if (!res.ok) {
        settleRelease();
        throw new Error(`SARVAM_TRANSLATE_HTTP_${res.status}`);
      }

      const json = (await res.json()) as { translated_text?: string };
      translatedParts.push((json.translated_text ?? chunk).trim());
    }

    settled = true;
    budgetGuard.reconcile(params.requestId, est);
    return { translatedText: translatedParts.join(' ').trim() };
  } catch (err) {
    settleRelease();
    throw err;
  }
}

function isLatexEscapeCollision(afterSlash: string): boolean {
  const ch = afterSlash[0];
  switch (ch) {
    case 'f':
      return /^f(?:rac|orall|box|lat|rown|[a-zA-Z]{2,})/.test(afterSlash);
    case 't':
      return /^t(?:heta|ext|imes|au|o(?![a-zA-Z])|anh?|riangle|ilde|op|herefore)/.test(afterSlash);
    case 'b':
      return /^b(?:eta|inom|ar|egin|ig|ullet|ot|oldsymbol|matrix|race)/.test(afterSlash);
    case 'r':
      return /^r(?:ight|ho|floor|ceil|angle|m(?![a-zA-Z]))/.test(afterSlash);
    case 'n':
      return /^n(?:abla|eq|e(?![a-zA-Z])|u(?![a-zA-Z])|ot(?![a-zA-Z])|ewline|atural|eg|i(?![a-zA-Z])|orm)/.test(
        afterSlash
      );
    default:
      return false;
  }
}

function repairJsonCandidate(candidate: string): string {
  let out = '';
  let inString = false;
  let i = 0;

  while (i < candidate.length) {
    const ch = candidate[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
        out += ch;
        i += 1;
        continue;
      }
      // Strip trailing commas before } or ]
      if (ch === ',') {
        let j = i + 1;
        while (j < candidate.length && /\s/.test(candidate[j])) j += 1;
        if (candidate[j] === '}' || candidate[j] === ']') {
          i += 1;
          continue;
        }
      }
      out += ch;
      i += 1;
      continue;
    }

    // Inside JSON string literal
    if (ch === '"') {
      inString = false;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '\n') {
      out += '\\n';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      i += 1;
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      i += 1;
      continue;
    }
    if (ch === '\\') {
      const next = candidate[i + 1];
      if (next === undefined) {
        out += '\\\\';
        i += 1;
        continue;
      }
      if (next === '"' || next === '\\' || next === '/') {
        out += '\\' + next;
        i += 2;
        continue;
      }
      if (next === 'u') {
        const hex = candidate.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 6;
        } else {
          out += '\\\\u';
          i += 2;
        }
        continue;
      }
      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        const tail = candidate.slice(i + 1, i + 16);
        if (isLatexEscapeCollision(tail)) {
          out += '\\\\' + next;
        } else {
          out += '\\' + next;
        }
        i += 2;
        continue;
      }
      // Invalid JSON escape (e.g. \ln, \Delta, \left, \cdot, \[, \]) -> escape backslash
      out += '\\\\' + next;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function findBalancedJsonSlices(text: string): string[] {
  const slices: string[] = [];
  let start = 0;

  while (start < text.length) {
    const openIdx = text.slice(start).search(/[\{\[]/);
    if (openIdx === -1) break;
    const absStart = start + openIdx;
    const stack: string[] = [text[absStart] === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;
    let endIdx = -1;

    for (let i = absStart + 1; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        stack.push('}');
      } else if (ch === '[') {
        stack.push(']');
      } else if (ch === '}' || ch === ']') {
        if (stack[stack.length - 1] === ch) {
          stack.pop();
          if (stack.length === 0) {
            endIdx = i;
            break;
          }
        }
      }
    }

    if (endIdx !== -1) {
      slices.push(text.slice(absStart, endIdx + 1));
      start = endIdx + 1;
    } else {
      start = absStart + 1;
    }
  }

  return slices;
}

function parseJsonWithLatexRepair<T>(candidate: string): T | null {
  const repaired = repairJsonCandidate(candidate);
  if (repaired !== candidate) {
    try {
      return JSON.parse(repaired) as T;
    } catch {
      // fall through
    }
  }
  try {
    return JSON.parse(candidate) as T;
  } catch {
    return null;
  }
}

export function extractJsonBlock<T>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip optional markdown code fences first
  const fenceMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)].map((m) => m[1].trim());
  const candidatesToTry = fenceMatches.length > 0 ? [...fenceMatches, trimmed] : [trimmed];

  for (const source of candidatesToTry) {
    const direct = parseJsonWithLatexRepair<T>(source);
    if (direct !== null) return direct;

    const slices = findBalancedJsonSlices(source);
    for (const slice of slices) {
      const parsed = parseJsonWithLatexRepair<T>(slice);
      if (parsed !== null) return parsed;
    }
  }

  return null;
}
