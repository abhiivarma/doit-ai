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

const RoomMemberSchema = z.object({
  id: z.string().min(1).max(120),
  alias: z.string().min(1).max(80),
  ready: z.boolean(),
  verifiedXp: z.number().min(0).max(1_000_000),
  isSelf: z.boolean(),
  status: z.enum(['studying', 'ready', 'idle', 'away']).optional(),
  activeTopic: z.string().max(240).optional(),
});

const RoomChatMessageSchema = z.object({
  id: z.string().min(1).max(120),
  senderAlias: z.string().min(1).max(80),
  content: z.string().min(1).max(4000),
  channel: z.enum(['lounge', 'syllabus-timetable', 'doubts']),
  kind: z.enum(['chat', 'miko', 'system', 'timetable']).optional(),
  workedExample: z.string().max(4000).optional(),
  checkQuestion: z.string().max(1500).optional(),
  citations: z
    .array(z.object({ sourceId: z.string().max(80), page: z.number().int().min(1).max(2000) }))
    .max(20)
    .optional(),
  createdAt: z.string().max(64),
  isSelf: z.boolean().optional(),
});

const ScheduleSlotSchema = z.object({
  slotId: z.string().max(120),
  taskId: z.string().max(120).optional(),
  title: z.string().max(240),
  chapterTitle: z.string().max(240).optional(),
  objective: z.string().max(600),
  plannedMinutes: z.number().int().min(1).max(600),
  startTime: z.string().max(20),
  endTime: z.string().max(20),
  kind: z.enum(['study', 'revision', 'backlog']).optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'skipped']).optional(),
});

const ScheduleDaySchema = z.object({
  dayNumber: z.number().int().min(1).max(366),
  dateIso: z.string().max(32),
  dayLabel: z.string().max(64),
  isRevisionDay: z.boolean(),
  totalMinutes: z.number().int().min(0).max(1440),
  slots: z.array(ScheduleSlotSchema).max(60),
});

const TimetableSchema = z.object({
  courseTitle: z.string().max(200),
  examDate: z.string().max(32),
  examTime: z.string().max(20),
  preferredStartTime: z.string().max(20),
  dailyStudyMinutes: z.number().int().min(1).max(720),
  totalDays: z.number().int().min(1).max(366),
  studyDaysCount: z.number().int().min(0).max(366),
  revisionReserveDays: z.number().int().min(0).max(60),
  totalPlannedMinutes: z.number().int().min(0).max(100_000).optional(),
  remainingLabel: z.string().max(120),
  generatedAt: z.string().max(64),
  days: z.array(ScheduleDaySchema).max(366),
});

const SeparatedQuestionSchema = z.object({
  id: z.string().max(120),
  order: z.number().int().min(0).max(1000).optional(),
  topic: z.string().max(200),
  question: z.string().max(2000),
  hint: z.string().max(1000).optional(),
  generated: z.boolean().optional(),
  marks: z.number().nullable().optional(),
  page: z.number().int().min(1).max(2000).optional(),
  sourceExcerpt: z.string().max(4000).optional(),
  difficulty: z.enum(['foundation', 'understanding', 'application']).optional(),
});

const RoomPayloadSchema = z.object({
  id: z.string().min(2).max(120),
  title: z.string().min(1).max(160),
  inviteCode: z.string().max(20),
  hostAlias: z.string().min(1).max(80),
  durationMinutes: z.number().int().min(5).max(180),
  startAt: z.string().nullable(),
  expiresAt: z.string(),
  members: z.array(RoomMemberSchema).max(40),
  messages: z.array(RoomChatMessageSchema).max(120).optional(),
  courseId: z.string().max(120).optional(),
  syllabusTitle: z.string().max(200).optional(),
  syllabusRaw: z.string().max(50_000).optional(),
  examDate: z.string().max(32).optional(),
  examTime: z.string().max(20).optional(),
  preferredStartTime: z.string().max(20).optional(),
  dailyStudyMinutes: z.number().int().min(5).max(720).optional(),
  timetable: TimetableSchema.nullable().optional(),
  separatedQuestions: z.array(SeparatedQuestionSchema).max(100).optional(),
  timerRunning: z.boolean().optional(),
  timerSecondsLeft: z.number().int().min(0).max(86400).optional(),
  timerUpdatedAt: z.string().max(64).optional(),
  createdAt: z.string().max(64),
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
  if (!checkRateLimit(getActorKey(req), 180)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }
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
