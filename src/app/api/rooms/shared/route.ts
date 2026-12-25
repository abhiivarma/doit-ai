import { z } from 'zod';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import {
  hydrateSharedRoomFromSupabaseByCode,
  hydrateSharedRoomFromSupabaseById,
  upsertSharedRoom,
} from '@/lib/server/roomStore';
import type { LocalRoomRecord } from '@/lib/local/db';

const RoomPayloadSchema = z.object({
  id: z.string().min(2).max(120),
  title: z.string().min(1).max(160),
  inviteCode: z.string().min(4).max(20),
  hostAlias: z.string().min(1).max(60),
  durationMinutes: z.number().int().min(5).max(180),
  startAt: z.string().nullable(),
  expiresAt: z.string(),
  members: z.array(z.any()).max(40),
  messages: z.array(z.any()).max(120).optional(),
  courseId: z.string().optional(),
  syllabusTitle: z.string().optional(),
  syllabusRaw: z.string().optional(),
  examDate: z.string().optional(),
  examTime: z.string().optional(),
  preferredStartTime: z.string().optional(),
  dailyStudyMinutes: z.number().optional(),
  scheduleDays: z.array(z.any()).optional(),
  timetable: z.any().optional(),
  separatedQuestions: z.array(z.any()).optional(),
  timerRunning: z.boolean().optional(),
  timerSecondsLeft: z.number().int().min(0).max(86400).optional(),
  timerUpdatedAt: z.string().optional(),
  createdAt: z.string(),
});

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    room: RoomPayloadSchema,
  }),
  z.object({
    action: z.literal('sync'),
    room: RoomPayloadSchema,
  }),
  z.object({
    action: z.literal('join'),
    inviteCode: z.string().min(4).max(20),
    alias: z.string().min(1).max(60).default('Scholar'),
    memberId: z.string().min(2).max(80).optional(),
  }),
]);

export async function GET(req: Request) {
  const requestId = getRequestId();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();
  const code = searchParams.get('code')?.trim();

  if (id) {
    const room = await hydrateSharedRoomFromSupabaseById(id);
    if (!room) return apiFailure('INVALID_INPUT', 'Room not found.', requestId, 404);
    return apiSuccess({ room }, requestId);
  }
  if (code) {
    const room = await hydrateSharedRoomFromSupabaseByCode(code, 'Guest', undefined, false);
    if (!room) return apiFailure('INVALID_INPUT', 'Room code not found or expired.', requestId, 404);
    return apiSuccess({ room }, requestId);
  }
  return apiFailure('INVALID_INPUT', 'Specify room id or invite code.', requestId, 400);
}

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 60)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid room payload', requestId, 400);
  }

  if (parsed.data.action === 'join') {
    const joined = await hydrateSharedRoomFromSupabaseByCode(
      parsed.data.inviteCode,
      parsed.data.alias,
      parsed.data.memberId,
      true
    );
    if (!joined) {
      return apiFailure(
        'INVALID_INPUT',
        `Invite code "${parsed.data.inviteCode.trim().toUpperCase()}" was not found or has expired.`,
        requestId,
        404
      );
    }
    return apiSuccess({ room: joined }, requestId);
  }

  const saved = upsertSharedRoom(parsed.data.room as LocalRoomRecord);
  return apiSuccess({ room: saved }, requestId, parsed.data.action === 'create' ? 201 : 200);
}
