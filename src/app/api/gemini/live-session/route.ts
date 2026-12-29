import { z } from 'zod';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';

const DEFAULT_LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';
const DEFAULT_TRANSLATE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';

const ALLOWED_VOICES = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede'] as const;

const LiveSessionRequestSchema = z.object({
  mode: z.enum(['study_partner', 'translate']).default('study_partner'),
  sourceLang: z.string().min(2).max(40).default('English'),
  targetLang: z.string().min(2).max(40).default('Telugu'),
  voiceName: z.enum(ALLOWED_VOICES).default('Kore'),
  roomTopic: z.string().max(160).optional(),
  speakTranslation: z.boolean().default(true),
  resumeHandle: z.string().max(512).optional(),
});

function buildSystemInstruction(input: z.infer<typeof LiveSessionRequestSchema>): string {
  if (input.mode === 'translate') {
    return [
      `You are a real-time live interpreter inside a student study room.`,
      `Listen carefully to speech in ${input.sourceLang} and immediately translate it accurately into natural, conversational ${input.targetLang}.`,
      `Output ONLY the translated meaning — no extra commentary, no greetings, and no explanations unless the speaker explicitly asks for one.`,
      `Keep technical, math, and science terms accurate.`,
    ].join(' ');
  }

  const topicLine = input.roomTopic?.trim()
    ? `Current study room topic: "${input.roomTopic.trim()}".`
    : 'Help students understand whatever topic they ask about.';

  return [
    `You are MIKO, a friendly, concise, low-latency AI study partner inside a live group study room.`,
    topicLine,
    `Keep spoken answers crisp (1–3 sentences unless asked for a deeper walkthrough) so students can bounce back and forth naturally.`,
    `Match the student's language (${input.sourceLang} or ${input.targetLang}) when they switch.`,
    `If asked to quiz the room, ask one sharp, encouraging question and wait for the student's reply.`,
  ].join(' ');
}

function getGeminiApiKey(): string | null {
  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  return key.length > 0 ? key : null;
}

export async function GET() {
  const requestId = getRequestId();
  const configured = Boolean(getGeminiApiKey());
  return apiSuccess(
    {
      configured,
      liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL,
      translateModel: process.env.GEMINI_LIVE_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL,
      envHint: 'Set GEMINI_API_KEY (or GOOGLE_API_KEY) on the server to enable Gemini Live API.',
    },
    requestId
  );
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch.', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 25)) {
    return apiFailure('RATE_LIMITED', 'Too many Live session requests. Wait a moment and retry.', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body.', requestId, 400);
  }

  const parsed = LiveSessionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure(
      'INVALID_INPUT',
      parsed.error.issues[0]?.message ?? 'Invalid Live session parameters.',
      requestId,
      400
    );
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return apiSuccess(
      {
        configured: false,
        mode: parsed.data.mode,
        model:
          parsed.data.mode === 'translate'
            ? process.env.GEMINI_LIVE_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL
            : process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL,
        message:
          'GEMINI_API_KEY is not configured on the server yet. Add GEMINI_API_KEY to .env.local (or Vercel env vars) to enable bidirectional Gemini Live audio & live translation.',
        fallbackAvailable: true,
      },
      requestId
    );
  }

  const model =
    parsed.data.mode === 'translate'
      ? process.env.GEMINI_LIVE_TRANSLATE_MODEL?.trim() || DEFAULT_TRANSLATE_MODEL
      : process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL;

  const systemInstruction = buildSystemInstruction(parsed.data);
  const expireTime = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();

  // Request a short-lived ephemeral auth token server-side so the raw GEMINI_API_KEY NEVER leaves the server!
  try {
    const tokenRes = await fetch(
      'https://generativelanguage.googleapis.com/v1alpha/auth_tokens',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          uses: 1,
          expireTime,
          newSessionExpireTime,
          bidiGenerateContentSetup: {
            model: `models/${model}`,
            generationConfig: {
              responseModalities:
                parsed.data.mode === 'translate' && !parsed.data.speakTranslation
                  ? ['TEXT']
                  : ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: parsed.data.voiceName,
                  },
                },
              },
            },
            systemInstruction: {
              parts: [{ text: systemInstruction }],
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            ...(parsed.data.resumeHandle
              ? { sessionResumption: { handle: parsed.data.resumeHandle } }
              : { sessionResumption: {} }),
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => '');
      const statusHint =
        tokenRes.status === 401 || tokenRes.status === 403
          ? 'Verify your GEMINI_API_KEY is valid and has Gemini Live / ephemeral token access enabled in Google AI Studio.'
          : tokenRes.status === 404
            ? `Model "${model}" may not be enabled on this project. Override GEMINI_LIVE_MODEL in env vars after checking Google AI Studio.`
            : `Google AI Studio returned HTTP ${tokenRes.status}. Check quota/billing or model availability.`;
      return apiFailure(
        'UPSTREAM_ERROR',
        `${statusHint}${errText ? ` (${errText.slice(0, 180)})` : ''}`,
        requestId,
        tokenRes.status >= 400 && tokenRes.status < 500 ? tokenRes.status : 502,
        tokenRes.status >= 500
      );
    }

    const tokenJson = (await tokenRes.json()) as { name?: string };
    if (!tokenJson.name) {
      return apiFailure(
        'UPSTREAM_ERROR',
        'Google AI Studio did not return an ephemeral Live token.',
        requestId,
        502,
        true
      );
    }

    const wsUrl =
      `wss://generativelanguage.googleapis.com/ws/` +
      `google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained` +
      `?access_token=${encodeURIComponent(tokenJson.name)}`;

    return apiSuccess(
      {
        configured: true,
        wsUrl,
        model: `models/${model}`,
        mode: parsed.data.mode,
        voiceName: parsed.data.voiceName,
        systemInstruction,
        responseModalities:
          parsed.data.mode === 'translate' && !parsed.data.speakTranslation
            ? ['TEXT']
            : ['AUDIO'],
        expireTime,
      },
      requestId
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return apiFailure(
      'UPSTREAM_ERROR',
      `Failed to initialize Gemini Live session: ${message}`,
      requestId,
      502,
      true
    );
  }
}
