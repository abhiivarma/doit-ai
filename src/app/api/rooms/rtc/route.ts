import { z } from 'zod';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { pollRtcSignals, postRtcSignal } from '@/lib/server/rtcStore';

const SdpSchema = z.object({
  type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
  sdp: z.string().max(65_536).optional(),
});

const IceCandidateSchema = z.object({
  candidate: z.string().max(4096),
  sdpMid: z.string().max(128).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});

const SignalSchema = z.object({
  sigId: z.string().max(80).optional(),
  type: z.enum(['HELLO', 'BYE', 'OFFER', 'ANSWER', 'ICE', 'MODERATE']),
  roomId: z.string().min(2).max(120),
  from: z.string().min(2).max(80),
  to: z.string().min(2).max(80).optional(),
  peerjsId: z.string().max(120).optional(),
  alias: z.string().max(80).optional(),
  hasVideo: z.boolean().optional(),
  hasAudio: z.boolean().optional(),
  isScreenSharing: z.boolean().optional(),
  targetKind: z.enum(['video', 'audio', 'both']).optional(),
  sdp: SdpSchema.optional(),
  candidate: IceCandidateSchema.optional(),
});

export async function GET(req: Request) {
  const requestId = getRequestId();
  if (!checkRateLimit(getActorKey(req), 2000)) {
    return apiFailure('RATE_LIMITED', 'Signaling poll rate limit exceeded', requestId, 429, true);
  }

  const { searchParams } = new URL(req.url);
  const roomId = searchParams.get('roomId')?.trim() ?? '';
  const peerId = searchParams.get('peerId')?.trim() ?? '';
  const sinceRaw = searchParams.get('since') ?? '0';
  const since = Math.max(0, Number.parseInt(sinceRaw, 10) || 0);

  if (!roomId || !peerId) {
    return apiFailure('INVALID_INPUT', 'roomId and peerId are required.', requestId, 400);
  }

  const payload = pollRtcSignals(roomId, peerId, since);
  return apiSuccess(payload, requestId);
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 1200)) {
    return apiFailure('RATE_LIMITED', 'Signaling post rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = SignalSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure(
      'INVALID_INPUT',
      parsed.error.issues[0]?.message ?? 'Invalid RTC signal payload',
      requestId,
      400
    );
  }

  const saved = postRtcSignal(parsed.data);
  return apiSuccess({ seq: saved.seq }, requestId);
}
