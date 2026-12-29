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
  appendRoomMessage,
  getRoomChatHistory,
  removeRoomPresence,
  updateRoomPresence,
} from '@/lib/server/roomChatStore';
import { getSharedRoomById } from '@/lib/server/roomStore';

const CitationSchema = z.object({
  sourceId: z.string().min(1).max(80),
  page: z.number().int().min(0).max(9999),
});

const ChatPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('message'),
    id: z.string().min(2).max(100),
    senderId: z.string().min(2).max(80),
    senderAlias: z.string().min(1).max(60),
    content: z.string().min(1).max(1500),
    channel: z.enum(['lounge', 'syllabus-timetable', 'doubts']).optional(),
    kind: z.enum(['chat', 'system', 'timetable', 'miko']).optional(),
    visibility: z.enum(['public', 'private']).optional(),
    recipientIds: z.array(z.string().min(1).max(80)).max(20).optional(),
    recipientAliases: z.array(z.string().min(1).max(60)).max(20).optional(),
    workedExample: z.string().max(1500).optional(),
    checkQuestion: z.string().max(500).optional(),
    citations: z.array(CitationSchema).max(10).optional(),
    createdAt: z.string().max(64).optional(),
  }),
  z.object({
    action: z.literal('typing'),
    memberId: z.string().min(2).max(80),
    alias: z.string().min(1).max(60),
    typing: z.boolean(),
  }),
  z.object({
    action: z.literal('leave'),
    memberId: z.string().min(2).max(80),
    alias: z.string().min(1).max(60).optional(),
    announce: z.boolean().optional(),
  }),
]);

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = getRequestId();
  if (!checkRateLimit(getActorKey(req), 240)) {
    return apiFailure('RATE_LIMITED', 'Chat poll rate limit exceeded.', requestId, 429, true);
  }

  const { id } = await context.params;
  const roomId = decodeURIComponent(id || '').trim();
  if (!roomId || roomId.length < 2 || roomId.length > 120) {
    return apiFailure('INVALID_INPUT', 'Invalid study room ID.', requestId, 400);
  }

  const { searchParams } = new URL(req.url);
  const since = searchParams.get('since') ?? undefined;
  const memberId = searchParams.get('memberId') ?? undefined;
  const alias = searchParams.get('alias') ?? undefined;

  const data = getRoomChatHistory(roomId, {
    since,
    viewerMemberId: memberId,
    viewerAlias: alias,
  });

  return apiSuccess(data, requestId);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch.', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 90)) {
    return apiFailure('RATE_LIMITED', 'Too many chat requests — slow down a bit.', requestId, 429, true);
  }

  const { id } = await context.params;
  const roomId = decodeURIComponent(id || '').trim();
  if (!roomId || roomId.length < 2 || roomId.length > 120) {
    return apiFailure('INVALID_INPUT', 'Invalid study room ID.', requestId, 400);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body.', requestId, 400);
  }

  const parsed = ChatPostSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure(
      'INVALID_INPUT',
      parsed.error.issues[0]?.message ?? 'Invalid chat payload.',
      requestId,
      400
    );
  }

  // Enforce room membership check when the room exists in this server's room registry
  const knownRoom = getSharedRoomById(roomId);
  const actorId =
    parsed.data.action === 'message' ? parsed.data.senderId : parsed.data.memberId;

  if (knownRoom && parsed.data.action === 'message' && parsed.data.kind !== 'system' && parsed.data.kind !== 'miko') {
    const isMember = knownRoom.members.some((m) => m.id === actorId);
    if (!isMember) {
      return apiFailure(
        'UNAUTHORIZED',
        'Join this study room before sending messages.',
        requestId,
        403
      );
    }
  }

  if (parsed.data.action === 'typing') {
    const onlineMembers = updateRoomPresence(
      roomId,
      parsed.data.memberId,
      parsed.data.alias,
      parsed.data.typing
    );
    return apiSuccess({ onlineMembers }, requestId);
  }

  if (parsed.data.action === 'leave') {
    removeRoomPresence(roomId, parsed.data.memberId);
    if (parsed.data.announce && parsed.data.alias) {
      const { message } = appendRoomMessage({
        id: `sys-leave-${roomId}-${parsed.data.memberId}-${Date.now()}`,
        roomId,
        senderId: 'system',
        senderAlias: 'MIKO Room Bot',
        content: `${parsed.data.alias} left the study room.`,
        channel: 'lounge',
        kind: 'system',
      });
      return apiSuccess({ left: true, message }, requestId);
    }
    return apiSuccess({ left: true }, requestId);
  }

  if (!parsed.data.content.trim()) {
    return apiFailure('INVALID_INPUT', 'Message cannot be empty.', requestId, 400);
  }

  if (
    parsed.data.visibility === 'private' &&
    (!parsed.data.recipientIds || parsed.data.recipientIds.length === 0)
  ) {
    return apiFailure(
      'INVALID_INPUT',
      'Select at least one member for a private message.',
      requestId,
      400
    );
  }

  const { message, duplicate } = appendRoomMessage({
    ...parsed.data,
    roomId,
  });

  return apiSuccess({ message, duplicate }, requestId, duplicate ? 200 : 201);
}
