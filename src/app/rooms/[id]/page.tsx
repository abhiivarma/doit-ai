'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Copy,
  Check,
  CheckCircle2,
  Link2,
  Hash,
  MessageSquare,
  CalendarClock,
  Upload,
  Send,
  Sparkles,
  Loader2,
  Headphones,
  Calendar,
  Bot,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { RoomBoard } from '@/components/game/RoomBoard';
import { RoomVideoStage } from '@/components/game/RoomVideoStage';
import { useApp } from '@/components/providers/AppProvider';
import { formatDurationClock } from '@/features/session/clock';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import { chunkExtractedPages } from '@/features/learning/chunk';
import { buildDatedExamTimetable } from '@/features/learning/planner';
import type { SeparatedQuestionItem } from '@/features/learning/questionSplit';
import { detectConversationalCheck } from '@/features/miko/wakeWord';
import { buildFallbackRoomFromQuery, buildRoomInviteLink } from '@/features/rooms/inviteLink';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
import { sfx } from '@/features/miko/sfx';
import { speechQueue } from '@/features/miko/speechQueue';
import { db, GUEST_OWNER_ID, type LocalRoomRecord, type RoomChatMessage } from '@/lib/local/db';
import type { PeerSyncPacket } from '@/lib/p2p/peerRoom';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { createId } from '@/lib/utils';
import type { Topic, StudyTask } from '@/lib/contracts/entities';

type RoomChannel = 'lounge' | 'syllabus-timetable' | 'exam-schedule';

function formatLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function RoomDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const roomId = decodeURIComponent(params.id || '');
  const { capabilities, profile, pushToast, updatePreferences } = useApp();

  const [room, setRoom] = useState<LocalRoomRecord | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [channel, setChannel] = useState<RoomChannel>('lounge');
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [myPeerJsId, setMyPeerJsId] = useState<string | null>(null);
  const [hostPeerHint, setHostPeerHint] = useState<string | null>(null);
  const peerBroadcastRef = useRef<((packet: PeerSyncPacket) => void) | null>(null);
  const supaRoomChannelRef = useRef<{
    send: (msg: { type: 'broadcast'; event: string; payload: unknown }) => Promise<unknown>;
  } | null>(null);

  // Discord Lounge Chat & Live In-Room AI Co-Study Companion
  const [chatInput, setChatInput] = useState('');
  const [askingMiko, setAskingMiko] = useState(false);
  const [mikoRoomVoice, setMikoRoomVoice] = useState(true);
  const [mikoSpeaking, setMikoSpeaking] = useState(false);
  const [mikoLastLine, setMikoLastLine] = useState<string | null>(null);
  const milestonesSentRef = useRef<Set<string>>(new Set());
  const askingMikoRef = useRef(false);
  const pendingUtteranceRef = useRef<string | null>(null);
  const quizIndexRef = useRef(0);
  const teachAbortRef = useRef<AbortController | null>(null);
  const roomRef = useRef<LocalRoomRecord | null>(null);
  const selfMemberIdRef = useRef<string>('');
  const lastTimerSyncAtRef = useRef<string>('');
  const timerAnchorRef = useRef<{ running: boolean; baseSeconds: number; updatedAtMs: number }>({
    running: false,
    baseSeconds: 25 * 60,
    updatedAtMs: 0,
  });
  const autoJoinedDirectRef = useRef(false);
  const profileRef = useRef(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // In-Room Syllabus Upload & Exam Date/Time Timetable Generator (initialized client-side to avoid SSR #418 date drift)
  const [syllabusTitle, setSyllabusTitle] = useState('');
  const [syllabusRaw, setSyllabusRaw] = useState('');
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('09:00');
  const [dailyStartTime, setDailyStartTime] = useState('18:00');
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [extracting, setExtracting] = useState(false);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const [buildingTimetable, setBuildingTimetable] = useState(false);

  const computeAnchoredSeconds = useCallback(() => {
    const anchor = timerAnchorRef.current;
    if (!anchor.running || anchor.updatedAtMs <= 0) {
      return anchor.baseSeconds;
    }
    const elapsed = Math.max(0, Math.floor((Date.now() - anchor.updatedAtMs) / 1000));
    return Math.max(0, anchor.baseSeconds - elapsed);
  }, []);

  // Ensure joined peers clicking "Start Studying" (/study/[slot.taskId]) have the room's course, chunks & exact taskIds in local Dexie
  const materializeRoomCourseLocally = useCallback(async (incoming: LocalRoomRecord) => {
    if (!incoming.timetable || !incoming.courseId) return;
    const taskSlots = incoming.timetable.days.flatMap((day) =>
      day.slots
        .filter((s) => Boolean(s.taskId))
        .map((s) => ({ ...s, dateIso: day.dateIso }))
    );
    if (taskSlots.length === 0) return;

    const firstTaskId = taskSlots[0].taskId!;
    const existingTask = await db.tasks.get(firstTaskId).catch(() => undefined);
    if (existingTask) return;

    const ownerId = profileRef.current?.id ?? GUEST_OWNER_ID;
    const now = new Date().toISOString();
    const cleanTitle = incoming.syllabusTitle || incoming.timetable.courseTitle || incoming.title;
    const sourceCode = `RM-${incoming.inviteCode || incoming.id.slice(0, 6).toUpperCase()}`;
    const rawContent =
      incoming.syllabusRaw?.trim() ||
      `${cleanTitle}: ${taskSlots.map((s) => `${s.title} - ${s.objective}`).join('. ')}`;

    const existingCourse = await db.courses.get(incoming.courseId).catch(() => undefined);
    if (!existingCourse) {
      await db.courses
        .put({
          id: incoming.courseId,
          ownerId,
          title: cleanTitle,
          goal: cleanTitle,
          category: 'custom',
          deadline: `${incoming.timetable.examDate}T${incoming.timetable.examTime || '09:00'}:00`,
          availability: {
            mon: incoming.dailyStudyMinutes ?? 60,
            tue: incoming.dailyStudyMinutes ?? 60,
            wed: incoming.dailyStudyMinutes ?? 60,
            thu: incoming.dailyStudyMinutes ?? 60,
            fri: incoming.dailyStudyMinutes ?? 60,
            sat: Math.min(480, (incoming.dailyStudyMinutes ?? 60) + 30),
            sun: Math.min(480, (incoming.dailyStudyMinutes ?? 60) + 30),
          },
          isDemoFixture: false,
          createdAt: now,
          updatedAt: now,
        })
        .catch(() => undefined);
    }

    const existingChunks = await db.chunks.where('courseId').equals(incoming.courseId).toArray().catch(() => []);
    let chunkIds = existingChunks.map((c) => c.id);
    if (existingChunks.length === 0) {
      const matId = createId('mat');
      await db.materials
        .put({
          id: matId,
          ownerId,
          courseId: incoming.courseId,
          sourceCode,
          filename: `${cleanTitle}_room_syllabus.txt`,
          mimeType: 'text/plain',
          extractionState: 'manual',
          pageCount: 1,
          createdAt: now,
        })
        .catch(() => undefined);
      const chunks = chunkExtractedPages({
        ownerId,
        materialId: matId,
        courseId: incoming.courseId,
        sourceCode,
        pages: [{ page: 1, text: rawContent }],
      });
      await db.chunks.bulkPut(chunks).catch(() => undefined);
      chunkIds = chunks.map((c) => c.id);
    }

    const topicsToPut: Topic[] = [];
    const tasksToPut: StudyTask[] = [];
    taskSlots.forEach((slot, idx) => {
      if (!slot.taskId) return;
      const topicId = `topic-rm-${slot.taskId}`;
      topicsToPut.push({
        id: topicId,
        ownerId,
        courseId: incoming.courseId!,
        parentId: null,
        chapterTitle: cleanTitle,
        title: slot.title,
        confidence: 3,
        orderIndex: idx + 1,
        createdAt: now,
      });
      tasksToPut.push({
        id: slot.taskId,
        ownerId,
        courseId: incoming.courseId!,
        topicId,
        chapterTitle: cleanTitle,
        questionGroup: `Room Block ${idx + 1}`,
        title: slot.title,
        objective: slot.objective,
        completionEvidence: 'Complete recall check in Study Room',
        marks: null,
        plannedMinutes: slot.plannedMinutes,
        orderIndex: idx + 1,
        dueAt: `${slot.dateIso}T${slot.startTime}:00`,
        status: 'pending',
        lockedByUser: false,
        sourceRefs: chunkIds.slice(0, 3),
        createdAt: now,
        updatedAt: now,
      });
    });

    if (topicsToPut.length > 0) await db.topics.bulkPut(topicsToPut).catch(() => undefined);
    if (tasksToPut.length > 0) await db.tasks.bulkPut(tasksToPut).catch(() => undefined);
  }, []);

  useEffect(() => {
    autoJoinedDirectRef.current = false;
    lastTimerSyncAtRef.current = '';
    milestonesSentRef.current.clear();
    quizIndexRef.current = 0;

    let active = true;
    const defaultExamDate = formatLocalYmd(new Date(Date.now() + 5 * 86_400_000));
    const urlHostPeer =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('hostPeer')?.trim() || null
        : null;
    queueMicrotask(() => {
      if (!active) return;
      setExamDate((prev) => prev || defaultExamDate);
      if (urlHostPeer) setHostPeerHint(urlHostPeer);
    });

    const resolveSelfMemberId = (): string => {
      if (typeof window === 'undefined') return '';
      try {
        const tabRoomRaw = window.sessionStorage.getItem(`doit-ai:room-self:${roomId}`);
        if (tabRoomRaw) {
          const parsed = JSON.parse(tabRoomRaw) as { memberId?: string };
          if (parsed.memberId) return parsed.memberId;
        }
        const localRoomRaw = window.localStorage.getItem(`doit-ai:room-self:${roomId}`);
        if (localRoomRaw) {
          const parsed = JSON.parse(localRoomRaw) as { memberId?: string };
          if (parsed.memberId) return parsed.memberId;
        }
        const existingTabId = window.sessionStorage.getItem('doit-ai:tab-member-id');
        if (existingTabId) return existingTabId;

        const created = createId('mbr');
        window.sessionStorage.setItem('doit-ai:tab-member-id', created);
        return created;
      } catch {
        return createId('mbr');
      }
    };

    selfMemberIdRef.current = resolveSelfMemberId();

    const applyLocalIdentity = (incoming: LocalRoomRecord): LocalRoomRecord => {
      const targetId = selfMemberIdRef.current;
      return {
        ...incoming,
        members: incoming.members.map((m) => ({
          ...m,
          isSelf: Boolean(targetId && m.id === targetId),
        })),
      };
    };

    const syncSharedTimerFromRoom = (incoming: LocalRoomRecord) => {
      if (incoming.timerUpdatedAt && incoming.timerUpdatedAt !== lastTimerSyncAtRef.current) {
        lastTimerSyncAtRef.current = incoming.timerUpdatedAt;
        const baseSecs = incoming.timerSecondsLeft ?? incoming.durationMinutes * 60;
        const updatedAtMs = new Date(incoming.timerUpdatedAt).getTime();
        if (incoming.timerRunning && Number.isFinite(updatedAtMs)) {
          const elapsed = Math.max(0, Math.floor((Date.now() - updatedAtMs) / 1000));
          const adjusted = Math.max(0, baseSecs - elapsed);
          timerAnchorRef.current = {
            running: adjusted > 0,
            baseSeconds: baseSecs,
            updatedAtMs,
          };
          setSecondsLeft(adjusted);
          setRunning(adjusted > 0);
        } else {
          timerAnchorRef.current = {
            running: false,
            baseSeconds: baseSecs,
            updatedAtMs: Date.now(),
          };
          setSecondsLeft(baseSecs);
          setRunning(false);
        }
      }
    };

    const hydrateRoomState = (rawRoom: LocalRoomRecord) => {
      const r = applyLocalIdentity(rawRoom);
      setRoom(r);
      setLoadingRoom(false);
      roomRef.current = r;
      if (r.timerUpdatedAt) {
        syncSharedTimerFromRoom(r);
      } else {
        const initSecs = r.durationMinutes * 60;
        timerAnchorRef.current = { running: false, baseSeconds: initSecs, updatedAtMs: 0 };
        setSecondsLeft((prev) => (prev === 25 * 60 ? initSecs : prev));
      }
      if (r.syllabusTitle) setSyllabusTitle(r.syllabusTitle);
      if (r.syllabusRaw) setSyllabusRaw(r.syllabusRaw);
      if (r.examDate) setExamDate(r.examDate);
      if (r.examTime) setExamTime(r.examTime);
      if (r.preferredStartTime) setDailyStartTime(r.preferredStartTime);
      if (r.dailyStudyMinutes) setDailyMinutes(r.dailyStudyMinutes);
      void materializeRoomCourseLocally(r);
    };

    const fetchAndMaybeAutoJoinRemote = async (localFallback?: LocalRoomRecord) => {
      const seedFromFallbackOrQuery = async () => {
        if (localFallback) {
          await fetch('/api/rooms/shared', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'create', room: localFallback }),
          }).catch(() => undefined);
          return;
        }
        const search = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        if (search) {
          const storedProfile =
            profileRef.current ??
            (await db.profiles.get(GUEST_OWNER_ID).catch(() => undefined)) ??
            (await db.profiles.toArray().catch(() => []))[0];
          const queryAlias = storedProfile?.displayName?.trim() || 'Guest';
          const fallbackFromLink = buildFallbackRoomFromQuery(
            roomId,
            search,
            selfMemberIdRef.current,
            queryAlias
          );
          if (fallbackFromLink) {
            await db.rooms.put(fallbackFromLink).catch(() => undefined);
            await fetch('/api/rooms/shared', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'create', room: fallbackFromLink }),
            }).catch(() => undefined);
            if (active) hydrateRoomState(fallbackFromLink);
            return;
          }
        }
        if (active) setLoadingRoom(false);
      };

      try {
        const res = await fetch(`/api/rooms/shared?id=${encodeURIComponent(roomId)}`);
        if (!active) return;
        if (res.status === 404) {
          await seedFromFallbackOrQuery();
          return;
        }
        const json = (await res.json()) as { ok: boolean; data?: { room: LocalRoomRecord } };
        if (!active) return;
        if (json.ok && json.data?.room) {
          const remoteRoom = json.data.room;
          const alreadyIn = remoteRoom.members.some((m) => m.id === selfMemberIdRef.current);
          if (!alreadyIn && !autoJoinedDirectRef.current) {
            autoJoinedDirectRef.current = true;
            let resolvedAlias = profileRef.current?.displayName?.trim() || '';
            if (!resolvedAlias) {
              const storedProfile =
                (await db.profiles.get(GUEST_OWNER_ID).catch(() => undefined)) ??
                (await db.profiles.toArray().catch(() => []))[0];
              resolvedAlias = storedProfile?.displayName?.trim() || 'Guest';
            }
            const joinRes = await fetch('/api/rooms/shared', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'join',
                inviteCode: remoteRoom.inviteCode,
                alias: resolvedAlias,
                memberId: selfMemberIdRef.current,
              }),
            });
            const joinJson = (await joinRes.json()) as { ok: boolean; data?: { room: LocalRoomRecord } };
            if (active && joinJson.ok && joinJson.data?.room) {
              const normalized = applyLocalIdentity(joinJson.data.room);
              const selfM = normalized.members.find((m) => m.isSelf);
              const selfPayload = JSON.stringify({
                memberId: selfMemberIdRef.current,
                alias: selfM?.alias || resolvedAlias,
              });
              try {
                window.sessionStorage.setItem(`doit-ai:room-self:${roomId}`, selfPayload);
                window.localStorage.setItem(`doit-ai:room-self:${roomId}`, selfPayload);
              } catch {
                // ignore
              }
              await db.rooms.put(normalized);
              hydrateRoomState(normalized);
              return;
            }
          }
          const normalized = applyLocalIdentity(remoteRoom);
          await db.rooms.put(normalized);
          hydrateRoomState(normalized);
        } else {
          await seedFromFallbackOrQuery();
        }
      } catch {
        await seedFromFallbackOrQuery();
      }
    };

    db.rooms
      .get(roomId)
      .then((r) => {
        if (!active) return;
        if (r) {
          hydrateRoomState(r);
          void fetchAndMaybeAutoJoinRemote(r);
          return;
        }
        void fetchAndMaybeAutoJoinRemote();
      })
      .catch(() => {
        if (active) setLoadingRoom(false);
      });

    let pollId: ReturnType<typeof setInterval> | null = null;
    pollId = setInterval(() => {
      fetch(`/api/rooms/shared?id=${encodeURIComponent(roomId)}`)
        .then(async (res) => {
          if (res.status === 404) {
            if (pollId) {
              clearInterval(pollId);
              pollId = null;
            }
            return;
          }
          if (!res.ok) return;
          const json = (await res.json()) as { ok: boolean; data?: { room: LocalRoomRecord } };
          if (!active || !json.ok || !json.data?.room) return;
          const incoming = applyLocalIdentity(json.data.room);
          syncSharedTimerFromRoom(incoming);
          const cur = roomRef.current;
          const incomingLastMsgId = incoming.messages?.[incoming.messages.length - 1]?.id ?? '';
          const curLastMsgId = cur?.messages?.[cur.messages.length - 1]?.id ?? '';
          const incomingMembersSig = JSON.stringify(incoming.members.map((m) => [m.id, m.status, m.ready, m.alias, m.isSelf]));
          const curMembersSig = JSON.stringify(cur?.members.map((m) => [m.id, m.status, m.ready, m.alias, m.isSelf]) ?? []);
          if (
            !cur ||
            incomingLastMsgId !== curLastMsgId ||
            (incoming.messages?.length ?? 0) !== (cur.messages?.length ?? 0) ||
            incomingMembersSig !== curMembersSig ||
            incoming.syllabusTitle !== cur.syllabusTitle ||
            incoming.timetable?.generatedAt !== cur.timetable?.generatedAt ||
            incoming.examDate !== cur.examDate ||
            incoming.examTime !== cur.examTime ||
            (incoming.separatedQuestions?.length ?? 0) !== (cur.separatedQuestions?.length ?? 0) ||
            incoming.timerUpdatedAt !== cur.timerUpdatedAt
          ) {
            await db.rooms.put(incoming);
            setRoom(incoming);
            roomRef.current = incoming;
            void materializeRoomCourseLocally(incoming);
          }
        })
        .catch(() => undefined);
    }, 1800);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('doit-ai-rooms');
      bc.onmessage = (ev) => {
        const msg = ev.data as {
          type?: string;
          roomId?: string;
          running?: boolean;
          secondsLeft?: number;
          room?: LocalRoomRecord;
        };
        if (msg.room && msg.room.id === roomId) {
          const normalized = applyLocalIdentity(msg.room);
          syncSharedTimerFromRoom(normalized);
          setRoom(normalized);
          roomRef.current = normalized;
          void materializeRoomCourseLocally(normalized);
          if (msg.type === 'ROOM_CHAT') {
            sfx.play('chat');
          }
        }
        if (msg.type === 'TIMER_SYNC' && msg.roomId === roomId) {
          if (typeof msg.secondsLeft === 'number') {
            timerAnchorRef.current = {
              running: Boolean(msg.running),
              baseSeconds: msg.secondsLeft,
              updatedAtMs: Date.now(),
            };
            setSecondsLeft(msg.secondsLeft);
          }
          if (typeof msg.running === 'boolean') setRunning(msg.running);
        }
      };
    } catch {
      bc = null;
    }

    // Supabase Realtime room sync + invite-code registry listener (cross-instance Vercel sync)
    const supa = createSupabaseBrowserClient();
    const roomSyncChannel = supa
      ? supa.channel(`doit-ai-room-sync:${roomId}`, { config: { broadcast: { self: false } } })
      : null;
    const registryChannel = supa
      ? supa.channel('doit-ai-room-registry', { config: { broadcast: { self: false } } })
      : null;

    if (roomSyncChannel) {
      supaRoomChannelRef.current = roomSyncChannel;
      roomSyncChannel
        .on('broadcast', { event: 'room-sync' }, (ev) => {
          const payload = ev?.payload as { room?: LocalRoomRecord; eventType?: string } | undefined;
          if (!active || !payload?.room || payload.room.id !== roomId) return;
          const normalized = applyLocalIdentity(payload.room);
          syncSharedTimerFromRoom(normalized);
          setRoom((prev) => {
            if (!prev) return normalized;
            // Merge messages & members by ID so concurrent updates never drop items
            const msgMap = new Map<string, RoomChatMessage>();
            for (const m of prev.messages ?? []) msgMap.set(m.id, m);
            for (const m of normalized.messages ?? []) msgMap.set(m.id, m);
            const memberMap = new Map(prev.members.map((m) => [m.id, m]));
            for (const m of normalized.members) memberMap.set(m.id, m);
            const merged: LocalRoomRecord = {
              ...prev,
              ...normalized,
              members: Array.from(memberMap.values()).map((m) => ({
                ...m,
                isSelf: m.id === selfMemberIdRef.current,
              })),
              messages: Array.from(msgMap.values())
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
                .slice(-80),
            };
            roomRef.current = merged;
            void db.rooms.put(merged).catch(() => undefined);
            void materializeRoomCourseLocally(merged);
            return merged;
          });
          if (payload.eventType === 'ROOM_CHAT') {
            sfx.play('chat');
          }
        })
        .subscribe();
    }

    if (registryChannel) {
      registryChannel
        .on('broadcast', { event: 'find-code' }, (ev) => {
          const payload = ev?.payload as { code?: string; replyId?: string } | undefined;
          const cur = roomRef.current;
          if (
            !active ||
            !cur ||
            !payload?.code ||
            !payload?.replyId ||
            cur.inviteCode.trim().toUpperCase() !== payload.code.trim().toUpperCase()
          ) {
            return;
          }
          void registryChannel.send({
            type: 'broadcast',
            event: 'room-reply',
            payload: { replyId: payload.replyId, room: cur },
          });
        })
        .subscribe();
    }

    return () => {
      active = false;
      if (pollId) clearInterval(pollId);
      bc?.close();
      supaRoomChannelRef.current = null;
      if (supa && roomSyncChannel) {
        void supa.removeChannel(roomSyncChannel).catch(() => undefined);
      }
      if (supa && registryChannel) {
        void supa.removeChannel(registryChannel).catch(() => undefined);
      }
    };
  }, [materializeRoomCourseLocally, roomId]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    speechQueue.configure({
      muted: !mikoRoomVoice || (profile?.preferences.muted ?? false),
      volume: profile?.preferences.volume ?? 0.85,
      textOnly: profile?.preferences.textOnlyMode ?? false,
      voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
      voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
      onSpeakingState: setMikoSpeaking,
      onCaption: (cap) => setMikoLastLine(cap),
    });
  }, [
    mikoRoomVoice,
    profile?.preferences.muted,
    profile?.preferences.textOnlyMode,
    profile?.preferences.volume,
    profile?.preferences.voiceIdEn,
    profile?.preferences.voiceIdTe,
  ]);

  // Clean up speech/fetch on room unmount and restore global speechQueue mute state
  useEffect(() => {
    return () => {
      teachAbortRef.current?.abort();
      speechQueue.stopAll();
      const prefs = profileRef.current?.preferences;
      if (prefs) {
        speechQueue.configure({
          muted: prefs.muted,
          volume: prefs.volume,
          textOnly: prefs.textOnlyMode,
          voiceIdEn: prefs.voiceIdEn,
          voiceIdTe: prefs.voiceIdTe,
        });
      }
    };
  }, []);

  // Drift-free wall-clock countdown (reconciles across background tabs & visibility changes)
  useEffect(() => {
    if (!running) return;
    const syncTick = () => {
      const next = computeAnchoredSeconds();
      setSecondsLeft((prev) => {
        if (prev > 0 && next === 0) {
          sfx.play('complete');
        }
        return next;
      });
    };
    const id = setInterval(syncTick, 500);
    const onVis = () => {
      if (!document.hidden) syncTick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [computeAnchoredSeconds, running]);

  const broadcastRoom = useCallback((updated: LocalRoomRecord, eventType: 'ROOM_UPDATED' | 'ROOM_CHAT' = 'ROOM_UPDATED') => {
    try {
      const bc = new BroadcastChannel('doit-ai-rooms');
      bc.postMessage({ type: eventType, room: updated });
      bc.close();
    } catch {
      // ignore if BroadcastChannel unavailable
    }
    if (eventType === 'ROOM_CHAT') {
      const lastMsg = updated.messages?.[updated.messages.length - 1];
      if (lastMsg) {
        peerBroadcastRef.current?.({
          kind: 'CHAT_MSG',
          roomId: updated.id,
          message: lastMsg,
        });
      }
    } else {
      peerBroadcastRef.current?.({
        kind: 'ROOM_STATE',
        roomId: updated.id,
        room: updated,
      });
    }
    if (supaRoomChannelRef.current) {
      void supaRoomChannelRef.current
        .send({
          type: 'broadcast',
          event: 'room-sync',
          payload: { room: updated, eventType },
        })
        .catch(() => undefined);
    }
    void fetch('/api/rooms/shared', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync', room: updated }),
    }).catch(() => undefined);
  }, []);

  const handlePeerDataReady = useCallback((fn: (packet: PeerSyncPacket) => void) => {
    peerBroadcastRef.current = fn;
  }, []);

  const handlePeerConnected = useCallback(() => {
    const cur = roomRef.current;
    if (!cur) return;
    peerBroadcastRef.current?.({
      kind: 'ROOM_STATE',
      roomId: cur.id,
      room: cur,
    });
    if (timerAnchorRef.current.updatedAtMs > 0) {
      const myName =
        cur.members.find((m) => m.isSelf)?.alias ||
        profileRef.current?.displayName ||
        cur.hostAlias ||
        'Scholar';
      peerBroadcastRef.current?.({
        kind: 'TIMER_SYNC',
        roomId: cur.id,
        running: timerAnchorRef.current.running,
        secondsLeft: computeAnchoredSeconds(),
        updatedAtMs: Date.now(),
        senderAlias: myName,
      });
    }
  }, [computeAnchoredSeconds]);

  const handlePeerRoomState = useCallback(
    (incomingRoom: LocalRoomRecord) => {
      const cur = roomRef.current;
      if (!cur || incomingRoom.id !== cur.id) return;
      const msgMap = new Map<string, RoomChatMessage>();
      for (const m of cur.messages ?? []) msgMap.set(m.id, m);
      for (const m of incomingRoom.messages ?? []) msgMap.set(m.id, m);

      const memberMap = new Map(cur.members.map((m) => [m.id, m]));
      for (const m of incomingRoom.members) memberMap.set(m.id, m);

      const keepCurTimetable = Boolean(
        cur.timetable?.generatedAt &&
          (!incomingRoom.timetable?.generatedAt ||
            incomingRoom.timetable.generatedAt < cur.timetable.generatedAt)
      );

      const merged: LocalRoomRecord = {
        ...cur,
        ...incomingRoom,
        ...(keepCurTimetable
          ? {
              courseId: cur.courseId,
              syllabusTitle: cur.syllabusTitle,
              syllabusRaw: cur.syllabusRaw,
              examDate: cur.examDate,
              examTime: cur.examTime,
              preferredStartTime: cur.preferredStartTime,
              dailyStudyMinutes: cur.dailyStudyMinutes,
              timetable: cur.timetable,
              separatedQuestions: cur.separatedQuestions,
            }
          : {}),
        members: Array.from(memberMap.values()).map((m) => ({
          ...m,
          isSelf: m.id === selfMemberIdRef.current,
        })),
        messages: Array.from(msgMap.values())
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(-80),
      };

      roomRef.current = merged;
      setRoom(merged);
      void db.rooms.put(merged).catch(() => undefined);
      void materializeRoomCourseLocally(merged);
    },
    [materializeRoomCourseLocally]
  );

  const handlePeerTimerSync = useCallback(
    (sync: { running: boolean; secondsLeft: number; updatedAtMs: number; senderAlias: string }) => {
      const anchor = timerAnchorRef.current;
      if (sync.updatedAtMs < anchor.updatedAtMs) return;
      const elapsed = sync.running ? Math.max(0, Math.floor((Date.now() - sync.updatedAtMs) / 1000)) : 0;
      const adjusted = Math.max(0, sync.secondsLeft - elapsed);
      timerAnchorRef.current = {
        running: sync.running && adjusted > 0,
        baseSeconds: sync.secondsLeft,
        updatedAtMs: sync.updatedAtMs,
      };
      lastTimerSyncAtRef.current = new Date(sync.updatedAtMs).toISOString();
      setSecondsLeft(adjusted);
      setRunning(sync.running && adjusted > 0);
      const cur = roomRef.current;
      if (cur) {
        const updated: LocalRoomRecord = {
          ...cur,
          timerRunning: sync.running && adjusted > 0,
          timerSecondsLeft: sync.secondsLeft,
          timerUpdatedAt: lastTimerSyncAtRef.current,
        };
        roomRef.current = updated;
        setRoom(updated);
        void db.rooms.put(updated).catch(() => undefined);
      }
    },
    []
  );

  const handlePeerChatMessage = useCallback((incomingMsg: RoomChatMessage) => {
    const cur = roomRef.current;
    if (!cur || !incomingMsg?.id) return;
    if ((cur.messages ?? []).some((m) => m.id === incomingMsg.id)) return;
    const normalized: RoomChatMessage = { ...incomingMsg, isSelf: false };
    const updated: LocalRoomRecord = {
      ...cur,
      messages: [...(cur.messages ?? []), normalized].slice(-80),
    };
    roomRef.current = updated;
    setRoom(updated);
    sfx.play('chat');
    void db.rooms.put(updated).catch(() => undefined);
  }, []);

  // MIKO talks in between sprint milestones (host/leader-gated & deterministic IDs to prevent N-browser duplicates)
  useEffect(() => {
    const activeRoom = roomRef.current;
    if (!running || !activeRoom) return;
    const totalSecs = activeRoom.durationMinutes * 60;
    const halfSecs = Math.floor(totalSecs / 2);
    const isLeader = activeRoom.members[0]?.isSelf ?? true;

    const postCheckIn = async (key: string, deterministicId: string, text: string, ended: boolean) => {
      if (milestonesSentRef.current.has(key)) return;
      milestonesSentRef.current.add(key);
      const latest = roomRef.current;
      if (!latest) return;

      let updated: LocalRoomRecord = latest;
      if (isLeader && !(latest.messages ?? []).some((m) => m.id === deterministicId)) {
        const msg: RoomChatMessage = {
          id: deterministicId,
          senderAlias: `${profile?.preferences.mikoName ?? 'MIKO'} Bot`,
          content: text,
          channel: 'lounge',
          kind: 'miko',
          createdAt: new Date().toISOString(),
        };
        updated = {
          ...latest,
          messages: [...(latest.messages ?? []), msg].slice(-80),
          ...(ended
            ? {
                timerRunning: false,
                timerSecondsLeft: 0,
                timerUpdatedAt: new Date().toISOString(),
              }
            : {}),
        };
        await db.rooms.put(updated);
        setRoom(updated);
        roomRef.current = updated;
        sfx.play('chat');
        broadcastRoom(updated, 'ROOM_CHAT');
      }

      if (mikoRoomVoice) {
        speechQueue.speak({
          id: `room-checkin-${deterministicId}`,
          priority: 4,
          text,
          language: profile?.language ?? 'en-IN',
        });
      }
    };

    if (halfSecs > 0 && secondsLeft === halfSecs) {
      void postCheckIn(
        `half-${activeRoom.id}-${totalSecs}`,
        `msg-half-${activeRoom.id}-${totalSecs}`,
        `Halfway through this ${activeRoom.durationMinutes}m sprint! Stay locked in — ask me any question right here in #study-lounge if you get stuck.`,
        false
      );
    } else if (secondsLeft === 0) {
      timerAnchorRef.current = { running: false, baseSeconds: 0, updatedAtMs: Date.now() };
      void postCheckIn(
        `done-${activeRoom.id}-${Math.floor(Date.now() / 15000)}`,
        `msg-done-${activeRoom.id}-${Math.floor(Date.now() / 15000)}`,
        `Time! Amazing sprint team — drop a question for a quick recap, take a 5-minute breather, or verify a topic from #exam-schedule!`,
        true
      );
      queueMicrotask(() => setRunning(false));
    }
  }, [broadcastRoom, mikoRoomVoice, profile?.language, profile?.preferences.mikoName, running, secondsLeft]);

  const syncTimerAcrossBrowsers = async (
    nextRunning: boolean,
    nextSeconds: number,
    memberStatus: 'studying' | 'ready' | 'idle',
    activeTopic?: string,
    announceText?: string
  ) => {
    const cur = roomRef.current ?? room;
    if (!cur) return;
    const nowIso = new Date().toISOString();
    lastTimerSyncAtRef.current = nowIso;
    timerAnchorRef.current = {
      running: nextRunning,
      baseSeconds: nextSeconds,
      updatedAtMs: Date.now(),
    };

    const nextMembers = cur.members.map((m) =>
      m.isSelf ? { ...m, status: memberStatus, ready: memberStatus !== 'idle', activeTopic: activeTopic ?? m.activeTopic } : m
    );
    const nextMessages = announceText
      ? [
          ...(cur.messages ?? []),
          {
            id: createId('msg'),
            senderAlias: 'MIKO Room Bot',
            content: announceText,
            channel: 'lounge' as const,
            kind: 'system' as const,
            createdAt: nowIso,
          },
        ].slice(-80)
      : cur.messages;

    const updated: LocalRoomRecord = {
      ...cur,
      members: nextMembers,
      messages: nextMessages,
      timerRunning: nextRunning,
      timerSecondsLeft: nextSeconds,
      timerUpdatedAt: nowIso,
    };

    try {
      const bc = new BroadcastChannel('doit-ai-rooms');
      bc.postMessage({ type: 'TIMER_SYNC', roomId, running: nextRunning, secondsLeft: nextSeconds });
      bc.close();
    } catch {
      // ignore
    }

    const myName =
      cur.members.find((m) => m.isSelf)?.alias || profile?.displayName || cur.hostAlias || 'Scholar';
    peerBroadcastRef.current?.({
      kind: 'TIMER_SYNC',
      roomId,
      running: nextRunning,
      secondsLeft: nextSeconds,
      updatedAtMs: Date.now(),
      senderAlias: myName,
    });

    await db.rooms.put(updated);
    setRoom(updated);
    roomRef.current = updated;
    broadcastRoom(updated, announceText ? 'ROOM_CHAT' : 'ROOM_UPDATED');
  };

  const selfAlias =
    room?.members.find((m) => m.isSelf)?.alias || profile?.displayName || room?.hostAlias || 'Scholar';

  const shouldAutoAnswerInChat = (text: string) => {
    const clean = text.trim();
    if (!clean) return false;
    if (detectConversationalCheck(clean, profile?.preferences.mikoName ?? 'MIKO', profile?.language ?? 'en-IN').matched) {
      return true;
    }
    const agent = (profile?.preferences.mikoName ?? 'MIKO').toLowerCase();
    const lower = clean.toLowerCase();
    if (clean.includes('?') || lower.includes(agent) || lower.includes('@miko') || lower.includes('miko')) {
      return true;
    }
    return /^(what|why|how|when|where|which|who|can you|could you|would you|will you|are you|did you|do you|tell me|teach me|give me|explain|define|solve|derive|analyze|quiz|compare|summarize|help me)\b/i.test(
      clean
    );
  };

  const handleQuizUs = async () => {
    const currentRoom = roomRef.current ?? room;
    if (!currentRoom) return;
    speechQueue.unlockAudio();
    const mikoName = profile?.preferences.mikoName ?? 'MIKO';
    const targetLang = profile?.language ?? 'en-IN';
    const speakSpeaker =
      targetLang === 'en-IN'
        ? (profile?.preferences.voiceIdEn ?? 'priya')
        : targetLang === 'te-IN' || targetLang === 'mixed-te-en'
          ? (profile?.preferences.voiceIdTe ?? 'kavya')
          : getStudyLanguageMeta(targetLang).defaultSpeaker;

    // 1. Cycle through separatedQuestions if the room has analyzed questions
    if (currentRoom.separatedQuestions && currentRoom.separatedQuestions.length > 0) {
      const idx = quizIndexRef.current % currentRoom.separatedQuestions.length;
      quizIndexRef.current += 1;
      const q = currentRoom.separatedQuestions[idx];
      const msg: RoomChatMessage = {
        id: createId('msg'),
        senderAlias: `${mikoName} Quiz`,
        content: `Question ${idx + 1}/${currentRoom.separatedQuestions.length} (${q.topic}): ${q.question}`,
        channel: 'lounge',
        kind: 'miko',
        createdAt: new Date().toISOString(),
      };
      const updated: LocalRoomRecord = {
        ...currentRoom,
        messages: [...(currentRoom.messages ?? []), msg].slice(-80),
      };
      await db.rooms.put(updated);
      setRoom(updated);
      roomRef.current = updated;
      sfx.play('chat');
      broadcastRoom(updated, 'ROOM_CHAT');
      if (mikoRoomVoice) {
        speechQueue.speak({
          id: `room-quiz-${Date.now()}`,
          priority: 2,
          speaker: speakSpeaker,
          text: `Question ${idx + 1}: ${q.question}`,
          language: targetLang,
        });
      }
      return;
    }

    // 2. Otherwise check if this room has syllabus chunks and call /api/quiz scoped strictly to them
    const roomChunks: Array<{ sourceId: string; page: number; excerpt: string }> = [];
    if (currentRoom.syllabusRaw && currentRoom.syllabusRaw.trim().length >= 10) {
      roomChunks.push({
        sourceId: `RM-${currentRoom.inviteCode || currentRoom.id.slice(0, 6)}`,
        page: 1,
        excerpt: currentRoom.syllabusRaw.slice(0, 2200),
      });
    }
    if (currentRoom.courseId) {
      const stored = await db.chunks.where('courseId').equals(currentRoom.courseId).toArray();
      stored.slice(0, 3).forEach((c) => {
        roomChunks.push({ sourceId: c.sourceCode, page: c.page, excerpt: c.excerpt });
      });
    }

    if (roomChunks.length === 0) {
      const msg: RoomChatMessage = {
        id: createId('msg'),
        senderAlias: `${mikoName} Co-Host`,
        content: 'Upload or paste your study syllabus in #syllabus-timetable first so I can quiz your group strictly on your own material!',
        channel: 'lounge',
        kind: 'miko',
        createdAt: new Date().toISOString(),
      };
      const updated: LocalRoomRecord = {
        ...currentRoom,
        messages: [...(currentRoom.messages ?? []), msg].slice(-80),
      };
      await db.rooms.put(updated);
      setRoom(updated);
      roomRef.current = updated;
      sfx.play('chat');
      broadcastRoom(updated, 'ROOM_CHAT');
      if (mikoRoomVoice) {
        speechQueue.speak({
          id: `room-quiz-empty-${Date.now()}`,
          priority: 2,
          speaker: speakSpeaker,
          text: msg.content,
          language: targetLang,
        });
      }
      return;
    }

    setAskingMiko(true);
    try {
      const res = await fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: `room-quiz-${currentRoom.id}`,
          objective: currentRoom.syllabusTitle || currentRoom.title || 'Room Syllabus Review',
          questionType: 'oral_viva',
          language: targetLang,
          chunks: roomChunks.slice(0, 4),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { question?: { prompt?: string; promptTe?: string } };
      };
      const latest = roomRef.current ?? currentRoom;
      const promptText =
        json.ok && json.data?.question?.prompt
          ? json.data.question.prompt
          : `Explain one key concept from ${currentRoom.syllabusTitle || currentRoom.title} in your own words.`;
      const msg: RoomChatMessage = {
        id: createId('msg'),
        senderAlias: `${mikoName} Quiz`,
        content: promptText,
        channel: 'lounge',
        kind: 'miko',
        createdAt: new Date().toISOString(),
      };
      const updated: LocalRoomRecord = {
        ...latest,
        messages: [...(latest.messages ?? []), msg].slice(-80),
      };
      await db.rooms.put(updated);
      setRoom(updated);
      roomRef.current = updated;
      sfx.play('chat');
      broadcastRoom(updated, 'ROOM_CHAT');
      if (mikoRoomVoice) {
        speechQueue.speak({
          id: `room-quiz-${Date.now()}`,
          priority: 2,
          speaker: speakSpeaker,
          text: promptText,
          language: targetLang,
        });
      }
    } finally {
      setAskingMiko(false);
    }
  };

  const askMikoInRoom = async (questionText: string, baseRoom?: LocalRoomRecord) => {
    const cleanQuestion = questionText.replace(/^\(Voice\)\s*/i, '').trim();
    const currentRoom = baseRoom ?? roomRef.current ?? room;
    if (!currentRoom || !cleanQuestion) return;

    if (askingMikoRef.current) {
      pendingUtteranceRef.current = cleanQuestion;
      return;
    }
    askingMikoRef.current = true;
    setAskingMiko(true);
    speechQueue.unlockAudio();

    try {
      const mikoName = profile?.preferences.mikoName ?? 'MIKO';
      const targetLang = profile?.language ?? 'en-IN';
      const speakSpeaker =
        targetLang === 'en-IN'
          ? (profile?.preferences.voiceIdEn ?? 'priya')
          : targetLang === 'te-IN' || targetLang === 'mixed-te-en'
            ? (profile?.preferences.voiceIdTe ?? 'kavya')
            : getStudyLanguageMeta(targetLang).defaultSpeaker;
      const latest = roomRef.current ?? currentRoom;

      // 1. Immediate natural reply for voice/presence checks like "Can you hear me?"
      const hearing = detectConversationalCheck(cleanQuestion, mikoName, targetLang);
      if (hearing.matched) {
        const replyMsg: RoomChatMessage = {
          id: createId('msg'),
          senderAlias: `${mikoName} Co-Host`,
          content: hearing.replyText,
          channel: 'lounge',
          kind: 'miko',
          createdAt: new Date().toISOString(),
        };
        const updated: LocalRoomRecord = {
          ...latest,
          messages: [...(latest.messages ?? []), replyMsg].slice(-80),
        };
        await db.rooms.put(updated);
        setRoom(updated);
        roomRef.current = updated;
        sfx.play('chat');
        broadcastRoom(updated, 'ROOM_CHAT');
        if (mikoRoomVoice) {
          speechQueue.speak({
            id: `room-hear-${Date.now()}`,
            priority: 2,
            speaker: speakSpeaker,
            text: hearing.replyText,
            language: targetLang,
          });
        }
        return;
      }

      const topicTitle = latest.syllabusTitle || latest.title || 'Study Discussion';
      const roomChunks: Array<{ sourceId: string; page: number; excerpt: string }> = [];
      if (latest.syllabusRaw && latest.syllabusRaw.trim().length >= 10) {
        roomChunks.push({
          sourceId: `RM-${latest.inviteCode || latest.id.slice(0, 6)}`,
          page: 1,
          excerpt: latest.syllabusRaw.slice(0, 2200),
        });
      }

      // Only pull course chunks explicitly created inside THIS room (never unrelated PDFs from other subjects)
      if (latest.courseId) {
        const stored = await db.chunks.where('courseId').equals(latest.courseId).toArray();
        stored.slice(0, 3).forEach((c) => {
          roomChunks.push({ sourceId: c.sourceCode, page: c.page, excerpt: c.excerpt });
        });
      }

      if (roomChunks.length === 0) {
        roomChunks.push({
          sourceId: `RM-${latest.inviteCode || latest.id.slice(0, 6)}`,
          page: 1,
          excerpt: `${topicTitle}: Group study sprint focused on core concepts, step-by-step derivations, and checking understanding with one analyzed question at a time.`,
        });
      }

      const recentThread = (latest.messages ?? [])
        .filter((m) => m.kind !== 'system')
        .slice(-3)
        .map((m) => `${m.senderAlias}: ${m.content.replace(/^\(Voice\)\s*/i, '').slice(0, 90)}`)
        .join(' | ');
      const promptWithContext = recentThread
        ? `Recent chat: [${recentThread.slice(0, 240)}] — Current spoken/asked message: ${cleanQuestion}`.slice(0, 580)
        : cleanQuestion.slice(0, 580);

      teachAbortRef.current?.abort();
      const ctrl = new AbortController();
      teachAbortRef.current = ctrl;

      const res = await fetch('/api/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: promptWithContext,
          topicTitle: topicTitle.slice(0, 180),
          language: targetLang,
          romanizedCaptions: profile?.preferences.romanizedTeluguCaptions ?? true,
          chunks: roomChunks.slice(0, 4),
        }),
        signal: ctrl.signal,
      });

      if (!res.ok) return;
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          mode?: string;
          language?: string;
          explanation: string;
          workedExample?: string;
          checkQuestion?: string;
          citations?: Array<{ sourceId: string; page: number }>;
          romanizedCaption?: string;
        };
      };

      const postReplyRoom = roomRef.current ?? latest;
      if (json.ok && json.data) {
        const replyMsg: RoomChatMessage = {
          id: createId('msg'),
          senderAlias: `${mikoName} (${json.data.mode === 'live_sarvam' ? 'Sarvam AI' : 'Tutor'})`,
          content: json.data.explanation,
          workedExample: json.data.workedExample,
          checkQuestion: json.data.checkQuestion,
          citations: json.data.citations?.map((c) => ({ sourceId: c.sourceId, page: c.page })),
          channel: 'lounge',
          kind: 'miko',
          createdAt: new Date().toISOString(),
        };
        const updated: LocalRoomRecord = {
          ...postReplyRoom,
          messages: [...(postReplyRoom.messages ?? []), replyMsg].slice(-80),
        };
        await db.rooms.put(updated);
        setRoom(updated);
        roomRef.current = updated;
        sfx.play('chat');
        broadcastRoom(updated, 'ROOM_CHAT');

        if (mikoRoomVoice) {
          const spokenReply = json.data.checkQuestion
            ? `${json.data.explanation} ${json.data.checkQuestion}`
            : json.data.explanation;
          speechQueue.speak({
            id: `room-teach-${Date.now()}`,
            priority: 2,
            speaker: speakSpeaker,
            text: spokenReply,
            romanizedCaption: json.data.romanizedCaption,
            language: (json.data.language as typeof targetLang) ?? targetLang,
          });
        }
      }
    } catch {
      // ignore aborted/transient fetch failures
    } finally {
      askingMikoRef.current = false;
      setAskingMiko(false);
      const nextQueued = pendingUtteranceRef.current;
      pendingUtteranceRef.current = null;
      if (nextQueued && nextQueued.trim() && roomRef.current) {
        void askMikoInRoom(nextQueued, roomRef.current);
      }
    }
  };

  const handleDiscussionUtterance = async (utterance: string) => {
    const clean = utterance.trim();
    if (!clean || !roomRef.current) return;
    await sendMessage(`(Voice) ${clean}`, 'chat', true);
  };

  const sendMessage = async (
    text: string,
    kind: RoomChatMessage['kind'] = 'chat',
    forceAskMiko = false
  ): Promise<LocalRoomRecord | null> => {
    const latest = roomRef.current ?? room;
    if (!latest || !text.trim()) return null;
    const myAlias =
      latest.members.find((m) => m.isSelf)?.alias || profile?.displayName || latest.hostAlias || 'Scholar';
    const msg: RoomChatMessage = {
      id: createId('msg'),
      senderAlias: kind === 'system' ? 'MIKO Room Bot' : myAlias,
      content: text.trim(),
      channel: 'lounge',
      kind,
      createdAt: new Date().toISOString(),
      isSelf: kind !== 'system',
    };
    const updated: LocalRoomRecord = {
      ...latest,
      messages: [...(latest.messages ?? []), msg].slice(-80),
    };
    await db.rooms.put(updated);
    setRoom(updated);
    roomRef.current = updated;
    sfx.play('chat');
    broadcastRoom(updated, 'ROOM_CHAT');

    if (kind === 'chat' && (forceAskMiko || shouldAutoAnswerInChat(text))) {
      await askMikoInRoom(text, updated);
    }
    return updated;
  };

  const handleSendChat = async (e: React.FormEvent, forceAskMiko = false) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput;
    setChatInput('');
    await sendMessage(text, 'chat', forceAskMiko);
  };

  const toggleReady = async () => {
    const latest = roomRef.current ?? room;
    if (!latest) return;
    sfx.play('click');
    const nextMembers = latest.members.map((m) =>
      m.isSelf
        ? {
            ...m,
            ready: !m.ready,
            status: (!m.ready ? 'ready' : 'idle') as 'ready' | 'idle',
          }
        : m
    );
    const updated = { ...latest, members: nextMembers };
    await db.rooms.put(updated);
    setRoom(updated);
    roomRef.current = updated;
    broadcastRoom(updated);
  };

  const updateMemberStatus = async (status: 'studying' | 'ready' | 'idle', activeTopic?: string) => {
    const latest = roomRef.current ?? room;
    if (!latest) return;
    sfx.play('click');
    const nextMembers = latest.members.map((m) =>
      m.isSelf ? { ...m, status, ready: status !== 'idle', activeTopic: activeTopic ?? m.activeTopic } : m
    );
    const updated = { ...latest, members: nextMembers };
    await db.rooms.put(updated);
    setRoom(updated);
    roomRef.current = updated;
    broadcastRoom(updated);
  };

  const copyCode = () => {
    const latest = roomRef.current ?? room;
    if (!latest) return;
    sfx.play('click');
    navigator.clipboard?.writeText(latest.inviteCode || latest.id).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const copyShareLink = () => {
    const latest = roomRef.current ?? room;
    if (!latest || typeof window === 'undefined') return;
    sfx.play('click');
    const url = new URL(buildRoomInviteLink(latest, window.location.origin));
    if (myPeerJsId) url.searchParams.set('hostPeer', myPeerJsId);
    navigator.clipboard?.writeText(url.toString()).catch(() => undefined);
    setCopiedLink(true);
    pushToast({ title: 'Shareable PeerJS room link copied!', variant: 'success' });
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const generateRoomScheduleFromText = async (
    rawContentInput: string,
    titleInput?: string,
    sourceLabel?: string
  ) => {
    const latestRoom = roomRef.current ?? room;
    if (!latestRoom) return;
    const cleanTitle = (titleInput ?? syllabusTitle).trim() || `${latestRoom.title} Exam Plan`;
    const rawContent =
      rawContentInput.trim() ||
      `${cleanTitle}: Module 1 Core Concepts & Formulas. Module 2 Solved Problems & Applications. Module 3 Past Questions & Rapid Review.`;
    const resolvedExamDate = examDate || formatLocalYmd(new Date(Date.now() + 5 * 86_400_000));

    setBuildingTimetable(true);
    try {
      const ownerId = profile?.id ?? GUEST_OWNER_ID;

      // Remove previous orphaned room course/materials/chunks/topics/tasks when regenerating
      if (latestRoom.courseId) {
        const oldId = latestRoom.courseId;
        await Promise.all([
          db.courses.delete(oldId).catch(() => undefined),
          db.materials.where('courseId').equals(oldId).delete().catch(() => undefined),
          db.chunks.where('courseId').equals(oldId).delete().catch(() => undefined),
          db.topics.where('courseId').equals(oldId).delete().catch(() => undefined),
          db.tasks.where('courseId').equals(oldId).delete().catch(() => undefined),
        ]);
      }

      const courseId = createId('course');
      const matId = createId('mat');
      const sourceCode = `RM-${latestRoom.inviteCode || latestRoom.id.slice(0, 6).toUpperCase()}`;
      const now = new Date().toISOString();

      const chunks = chunkExtractedPages({
        ownerId,
        materialId: matId,
        courseId,
        sourceCode,
        pages: [{ page: 1, text: rawContent }],
      });

      let separatedQuestions: SeparatedQuestionItem[] = [];
      let plannedTasks: Array<{
        title: string;
        chapterTitle: string;
        objective: string;
        completionEvidence: string;
        plannedMinutes: number;
      }> = [];

      const analyzeRes = await fetch('/api/materials/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle,
          text: rawContent,
          language: profile?.language ?? 'en-IN',
        }),
      });
      if (analyzeRes.ok) {
        const analyzeJson = (await analyzeRes.json()) as {
          ok: boolean;
          data?: {
            mode?: string;
            summary?: string;
            separatedQuestions?: SeparatedQuestionItem[];
            tasks?: typeof plannedTasks;
          };
        };
        if (analyzeJson.ok && analyzeJson.data) {
          separatedQuestions = analyzeJson.data.separatedQuestions ?? [];
          plannedTasks = analyzeJson.data.tasks ?? [];
        }
      }

      if (plannedTasks.length === 0) {
        const planRes = await fetch('/api/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goal: cleanTitle,
            examDate: `${resolvedExamDate}T${examTime || '09:00'}:00`,
            language: profile?.language ?? 'en-IN',
            dailyMinutes,
            chunks: chunks.slice(0, 8).map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              title: c.title,
              excerpt: c.excerpt,
            })),
          }),
        });
        if (planRes.ok) {
          const planJson = (await planRes.json()) as {
            ok: boolean;
            data?: { tasks: typeof plannedTasks };
          };
          plannedTasks = planJson.data?.tasks ?? [];
        }
      }

      if (plannedTasks.length === 0) {
        plannedTasks = [
          {
            title: `${cleanTitle} • Core Mastery`,
            chapterTitle: cleanTitle,
            objective: 'Master core definitions and worked examples from uploaded material.',
            completionEvidence: 'Complete recall check in Study Room',
            plannedMinutes: 25,
          },
        ];
      }

      await db.courses.put({
        id: courseId,
        ownerId,
        title: cleanTitle,
        goal: cleanTitle,
        category: 'custom',
        deadline: `${resolvedExamDate}T${examTime || '09:00'}:00`,
        availability: {
          mon: dailyMinutes,
          tue: dailyMinutes,
          wed: dailyMinutes,
          thu: dailyMinutes,
          fri: dailyMinutes,
          sat: Math.min(480, dailyMinutes + 30),
          sun: Math.min(480, dailyMinutes + 30),
        },
        isDemoFixture: false,
        createdAt: now,
        updatedAt: now,
      });

      await db.materials.put({
        id: matId,
        ownerId,
        courseId,
        sourceCode,
        filename: sourceLabel || `${cleanTitle}_room_syllabus.txt`,
        mimeType: 'text/plain',
        extractionState: 'manual',
        pageCount: 1,
        createdAt: now,
      });
      await db.chunks.bulkPut(chunks);

      const topicsToPut: Topic[] = [];
      const tasksToPut: StudyTask[] = [];
      plannedTasks.forEach((pt, idx) => {
        const topicId = createId('topic');
        topicsToPut.push({
          id: topicId,
          ownerId,
          courseId,
          parentId: null,
          chapterTitle: pt.chapterTitle,
          title: pt.title,
          confidence: 3,
          orderIndex: idx + 1,
          createdAt: now,
        });
        tasksToPut.push({
          id: createId('task'),
          ownerId,
          courseId,
          topicId,
          chapterTitle: pt.chapterTitle,
          questionGroup: `Room Block ${idx + 1}`,
          title: pt.title,
          objective: pt.objective,
          completionEvidence: pt.completionEvidence,
          marks: null,
          plannedMinutes: pt.plannedMinutes,
          orderIndex: idx + 1,
          dueAt: null,
          status: 'pending',
          lockedByUser: false,
          sourceRefs: chunks.slice(0, 2).map((c) => c.id),
          createdAt: now,
          updatedAt: now,
        });
      });

      const timetable = buildDatedExamTimetable({
        courseTitle: cleanTitle,
        examDate: resolvedExamDate,
        examTime,
        dailyStudyMinutes: dailyMinutes,
        preferredStartTime: dailyStartTime,
        tasks: tasksToPut.map((t) => ({
          id: t.id,
          title: t.title,
          chapterTitle: t.chapterTitle,
          objective: t.objective,
          plannedMinutes: t.plannedMinutes,
          status: t.status,
        })),
      });

      const slotDueByTaskId = new Map<string, string>();
      timetable.days.forEach((day) => {
        day.slots.forEach((slot) => {
          if (slot.taskId) {
            slotDueByTaskId.set(slot.taskId, `${day.dateIso}T${slot.startTime}:00`);
          }
        });
      });
      tasksToPut.forEach((t) => {
        t.dueAt = slotDueByTaskId.get(t.id) ?? `${resolvedExamDate}T${examTime}:00`;
      });

      await db.topics.bulkPut(topicsToPut);
      await db.tasks.bulkPut(tasksToPut);

      const qNotice =
        separatedQuestions.length > 0
          ? ` Separated ${separatedQuestions.length} individual question(s) — first question: "${separatedQuestions[0].question}"`
          : '';

      const sysMsg: RoomChatMessage = {
        id: createId('msg'),
        senderAlias: 'MIKO Analyzer & Timetable',
        content: `Analyzed "${cleanTitle}" (${tasksToPut.length} topics across ${timetable.totalDays} day(s) until ${resolvedExamDate} at ${examTime}).${qNotice}`,
        channel: 'lounge',
        kind: 'timetable',
        createdAt: now,
      };

      const freshRoom = roomRef.current ?? latestRoom;
      const updated: LocalRoomRecord = {
        ...freshRoom,
        syllabusTitle: cleanTitle,
        syllabusRaw: rawContent,
        examDate: resolvedExamDate,
        examTime,
        preferredStartTime: dailyStartTime,
        dailyStudyMinutes: dailyMinutes,
        courseId,
        timetable,
        separatedQuestions,
        messages: [...(freshRoom.messages ?? []), sysMsg].slice(-80),
      };

      await db.rooms.put(updated);
      setRoom(updated);
      roomRef.current = updated;
      setChannel('exam-schedule');
      sfx.play('timetable');
      broadcastRoom(updated, 'ROOM_UPDATED');

      if (mikoRoomVoice) {
        const spokenLine =
          separatedQuestions.length > 0
            ? `I analyzed your upload, separated ${separatedQuestions.length} questions, and built your exam timetable. Here is Question 1: ${separatedQuestions[0].question}`
            : `Your exam timetable for ${cleanTitle} is ready until ${resolvedExamDate}!`;
        speechQueue.speak({
          id: `room-auto-${Date.now()}`,
          priority: 2,
          text: spokenLine,
          language: profile?.language ?? 'en-IN',
        });
      }

      pushToast({
        title: 'Analyzed & Scheduled Automatically!',
        description: `${separatedQuestions.length} question(s) separated • ${timetable.remainingLabel}`,
        variant: 'success',
      });
    } finally {
      setBuildingTimetable(false);
    }
  };

  const handleSyllabusFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const derivedTitle = syllabusTitle.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (!syllabusTitle.trim()) {
      setSyllabusTitle(derivedTitle);
    }

    setExtracting(true);
    setExtractNote('Reading uploaded document via Sarvam Document Reader...');
    try {
      const readRes = await readDocumentWithSarvamOrLocal(file, {
        preferSarvamReader: true,
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
        language: profile?.language ?? 'en-IN',
      });
      if (readRes.ok && readRes.pages.length > 0) {
        const joined = readRes.pages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');
        setSyllabusRaw(joined);
        setExtractNote(
          `${readRes.usedSarvamDocAi ? 'Sarvam Document Reader parsed' : 'Extracted'} ${readRes.pages.length} page(s). Building timetable & ordered questions...`
        );
        await generateRoomScheduleFromText(joined, derivedTitle, file.name);
        return;
      }
      setExtractNote(readRes.note ?? 'Could not parse document automatically.');
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const handleBuildRoomTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    await generateRoomScheduleFromText(syllabusRaw, syllabusTitle);
  };

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/rooms" className="inline-flex items-center gap-1.5 text-xs text-[#D0D6E0] hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Study Rooms
          </Link>
          <span className="text-[11px] font-medium text-[#27A644] uppercase tracking-wider">
            Live Synchronized Sprint
          </span>
        </div>

        {loadingRoom && !room ? (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 flex items-center gap-3 text-sm text-[#D0D6E0]">
            <Loader2 className="w-4 h-4 animate-spin text-[#27A644]" />
            Loading Study Room...
          </div>
        ) : !room ? (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 space-y-3">
            <h1 className="font-heading text-lg font-semibold text-[#F7F8F8]">
              Room not found or expired on this server
            </h1>
            <p className="text-sm text-[#8A8F98]">
              Enter your friend&apos;s 6-character invite code in Study Rooms (make sure you both open the same URL, e.g.{' '}
              <code>http://localhost:3000</code> or the shared network/Vercel URL) or create a new room below.
            </p>
            <Link href="/rooms">
              <Button variant="mint">Back to Room Lobby</Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {/* LIVE VIDEO STAGE: PEERJS P2P VIDEO/AUDIO + SCREEN SHARE + AI CO-HOST */}
            <RoomVideoStage
              roomId={room.id}
              selfAlias={selfAlias}
              isHost={Boolean(
                room.members.find((m) => m.isSelf)?.alias.toLowerCase() === room.hostAlias.toLowerCase() ||
                  room.members[0]?.isSelf
              )}
              hostPeerHint={hostPeerHint}
              onPeerOpen={setMyPeerJsId}
              onPeerDataReady={handlePeerDataReady}
              onPeerConnected={handlePeerConnected}
              onPeerTimerSync={handlePeerTimerSync}
              onPeerChatMessage={handlePeerChatMessage}
              onPeerRoomState={handlePeerRoomState}
              onLeaveRoom={() => router.push('/rooms')}
              onModerationNotice={(msg) =>
                pushToast({ title: msg, variant: 'warning' })
              }
              mikoName={profile?.preferences.mikoName ?? 'MIKO'}
              language={profile?.language ?? 'en-IN'}
              mikoSpeaking={mikoSpeaking}
              mikoThinking={askingMiko}
              mikoLastLine={mikoLastLine}
              selectedVoice={profile?.preferences.voiceIdEn ?? 'priya'}
              onSelectVoice={(voiceId) => {
                speechQueue.unlockAudio();
                void updatePreferences(
                  voiceId === 'kavya'
                    ? { voiceIdEn: voiceId, voiceIdTe: 'kavya' }
                    : { voiceIdEn: voiceId }
                );
                if (mikoRoomVoice) {
                  const voiceName = voiceId === 'simran' ? 'Simran' : voiceId;
                  speechQueue.speak({
                    id: `voice-preview-${Date.now()}`,
                    priority: 2,
                    speaker: voiceId,
                    text: `Hi! I am now speaking with Sarvam's ${voiceName} voice. Go ahead and ask me anything!`,
                    language: voiceId === 'kavya' ? 'te-IN' : (profile?.language ?? 'en-IN'),
                  });
                }
              }}
              members={room.members}
              onDiscussionUtterance={handleDiscussionUtterance}
              onAskMikoTrigger={(prompt) => {
                speechQueue.unlockAudio();
                if (prompt === '__QUIZ_US__') {
                  void handleQuizUs();
                } else {
                  void askMikoInRoom(prompt, room);
                }
              }}
            />

            <div className="grid lg:grid-cols-[250px_1fr_240px] gap-4 items-start">
              {/* LEFT DISCORD CHANNEL & SPRINT RAIL */}
              <aside className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3.5 space-y-4">
                <div className="space-y-1.5 pb-3 border-b border-[#23252A]">
                  <h1 className="font-heading text-base font-semibold text-[#F7F8F8] truncate">
                    {room.title}
                  </h1>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#8A8F98]">
                    <span>Code:</span>
                    <div className="flex items-center gap-1.5">
                      <code className="font-mono font-bold px-1.5 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#D0D6E0]">
                        {room.inviteCode || 'ACTIVE'}
                      </code>
                      {room.inviteCode && (
                        <button
                          type="button"
                          onClick={copyCode}
                          aria-label="Copy room invite code"
                          className="text-[#8A8F98] hover:text-[#F7F8F8]"
                        >
                          {copied ? <Check className="w-3.5 h-3.5 text-[#27A644]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={copyShareLink}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[7px] bg-[#141516] hover:bg-[#18191A] border border-[#23252A] text-[11px] font-medium text-[#D0D6E0] transition"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5 text-[#27A644]" /> : <Link2 className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Room Link Copied!' : 'Copy Shareable Link'}
                  </button>
                </div>

                {/* Channels */}
                <div className="space-y-1">
                  <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#62666D]">
                    Study Channels
                  </p>
                  {[
                    { id: 'lounge', label: 'study-lounge', icon: Hash },
                    { id: 'syllabus-timetable', label: 'syllabus-timetable', icon: Upload },
                    { id: 'exam-schedule', label: 'exam-schedule', icon: Calendar },
                  ].map((c) => {
                    const Icon = c.icon;
                    const active = channel === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          sfx.play('tab');
                          setChannel(c.id as RoomChannel);
                        }}
                        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-[7px] text-xs font-medium transition ${
                          active
                            ? 'bg-[#141516] text-[#F7F8F8] border border-[#23252A]'
                            : 'text-[#8A8F98] hover:bg-[#141516] hover:text-[#F7F8F8]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-[#D0D6E0] shrink-0" />
                        <span className="truncate">{c.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Voice / Sprint Connected Box (Discord Voice-Channel Style) */}
                <div className="rounded-[10px] bg-[#0F1011] border border-[#23252A] p-3 space-y-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#27A644]">
                      <Headphones className="w-3.5 h-3.5" />
                      Focus Sprint Audio
                    </span>
                    <span className="font-timer font-bold text-sm text-[#F7F8F8] tabular-nums inline-flex items-center gap-1">
                      <Timer className="w-3.5 h-3.5 text-[#27A644]" />
                      {formatDurationClock(secondsLeft)}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Button
                      size="sm"
                      variant={running ? 'secondary' : 'mint'}
                      onClick={() => {
                        speechQueue.unlockAudio();
                        const next = !running;
                        const currentSecs = running ? computeAnchoredSeconds() : secondsLeft;
                        const nextSecs = next && currentSecs === 0 ? room.durationMinutes * 60 : currentSecs;
                        sfx.play(next ? 'start' : 'pause');
                        setSecondsLeft(nextSecs);
                        setRunning(next);
                        void syncTimerAcrossBrowsers(
                          next,
                          nextSecs,
                          next ? 'studying' : 'ready',
                          room.syllabusTitle,
                          next
                            ? `${selfAlias} started a ${room.durationMinutes}m synced sprint! MIKO will check in halfway — drop questions with ? or @MIKO anytime.`
                            : undefined
                        );
                      }}
                      className="w-full"
                    >
                      {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {running ? 'Pause Sprint' : 'Start Synced Sprint'}
                    </Button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button size="sm" variant="secondary" onClick={toggleReady} className="w-full">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#27A644]" />
                        Ready
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          sfx.play('click');
                          const fullSecs = room.durationMinutes * 60;
                          setRunning(false);
                          setSecondsLeft(fullSecs);
                          void syncTimerAcrossBrowsers(false, fullSecs, 'ready', room.syllabusTitle);
                        }}
                        className="w-full"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset
                      </Button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        speechQueue.unlockAudio();
                        setMikoRoomVoice((v) => !v);
                      }}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[7px] border text-[11px] font-medium transition ${
                        mikoRoomVoice
                          ? 'bg-[#27A644]/15 border-[#27A644]/45 text-[#27A644]'
                          : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
                      }`}
                    >
                      {mikoRoomVoice ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      {mikoRoomVoice ? 'MIKO Room Voice: On' : 'MIKO Room Voice: Off'}
                    </button>
                  </div>
                </div>
              </aside>

              {/* CENTER DISCORD CHANNEL WORKSPACE */}
              <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] min-w-0 flex flex-col">
                {/* Channel Header Bar */}
                <div className="px-4 py-3 border-b border-[#23252A] bg-[#141516] flex flex-wrap items-center justify-between gap-2 rounded-t-[12px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Hash className="w-4 h-4 text-[#D0D6E0] shrink-0" />
                    <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] truncate">
                      {channel === 'lounge'
                        ? 'study-lounge'
                        : channel === 'syllabus-timetable'
                          ? 'syllabus-timetable'
                          : 'exam-schedule'}
                    </h2>
                  </div>
                  {room.timetable && (
                    <span className="text-[11px] font-timer text-[#27A644] inline-flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5" />
                      {room.timetable.remainingLabel}
                    </span>
                  )}
                </div>

                {/* CHANNEL 1: #study-lounge (Discord Live Chat + Quick Actions) */}
                {channel === 'lounge' && (
                  <div className="p-4 flex flex-col gap-4">
                    <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                      {(room.messages ?? []).map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-[9px] px-3.5 py-2.5 text-xs space-y-1.5 border ${
                            m.kind === 'miko'
                              ? 'bg-[#1F6FEB]/12 border-[#5E6AD2]/40 text-[#F7F8F8]'
                              : m.kind === 'timetable'
                                ? 'bg-[#27A644]/15 border-[#27A644]/45 text-[#F7F8F8]'
                                : m.kind === 'system'
                                  ? 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
                                  : 'bg-[#08090A]/80 border-[#23252A] text-[#F7F8F8]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#D0D6E0] inline-flex items-center gap-1.5">
                              {m.kind === 'miko' && <Bot className="w-3.5 h-3.5 text-[#27A644]" />}
                              {m.senderAlias}
                            </span>
                            <span className="text-[10px] text-[#62666D] font-timer">
                              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
                          {m.workedExample && (
                            <div className="rounded-[7px] bg-[#0F1011] border border-[#23252A] p-2.5 text-[11px] text-[#27A644]">
                              <strong>Example:</strong> <span className="text-[#D0D6E0]">{m.workedExample}</span>
                            </div>
                          )}
                          {m.checkQuestion && (
                            <p className="text-[11px] text-[#D0D6E0]">
                              <strong>MIKO Check:</strong> {m.checkQuestion}
                            </p>
                          )}
                          {m.citations && m.citations.length > 0 && (
                            <p className="text-[10px] text-[#8A8F98]">
                              Sources: {m.citations.map((c) => `[${c.sourceId} p.${c.page}]`).join(', ')}
                            </p>
                          )}
                          {m.kind === 'timetable' && (
                            <button
                              type="button"
                              onClick={() => {
                                sfx.play('tab');
                                setChannel('exam-schedule');
                              }}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#27A644] hover:underline"
                            >
                              View Shared Exam Timetable →
                            </button>
                          )}
                        </div>
                      ))}
                      {askingMiko && (
                        <div className="rounded-[9px] px-3.5 py-2 text-xs bg-[#141516] border border-[#23252A] text-[#D0D6E0] inline-flex items-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {profile?.preferences.mikoName ?? 'MIKO'} is typing an answer...
                        </div>
                      )}
                    </div>

                    {/* Quick classroom actions + Discord input bar */}
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Explain this topic in class step by step!',
                        'Ask our class a direct question now!',
                        'Starting a focused block now!',
                        'Finished 1 topic — moving to recall check',
                      ].map((quick) => (
                        <button
                          key={quick}
                          type="button"
                          onClick={() => sendMessage(quick, 'chat')}
                          className="px-2.5 py-1 rounded-full bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] text-[11px] text-[#8A8F98] hover:text-[#F7F8F8] transition"
                        >
                          {quick}
                        </button>
                      ))}
                    </div>

                    <form onSubmit={(e) => handleSendChat(e, false)} className="flex flex-wrap gap-2">
                      <input
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Message #study-lounge or ask a question (? / @MIKO)..."
                        className="flex-1 min-w-[200px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
                      />
                      <Button type="submit" variant="mint" size="sm" disabled={askingMiko}>
                        <Send className="w-3.5 h-3.5" />
                        Send
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={askingMiko}
                        onClick={(e) => {
                          const q = chatInput.trim() || `Quiz our group quickly on ${room.syllabusTitle || room.title}`;
                          setChatInput('');
                          void sendMessage(q, 'chat', true);
                          e.preventDefault();
                        }}
                      >
                        <Bot className="w-3.5 h-3.5 text-[#D0D6E0]" />
                        Ask MIKO
                      </Button>
                    </form>
                  </div>
                )}

                {/* CHANNEL 2: #syllabus-timetable (Upload + Exam Date/Time -> Auto Schedule) */}
                {channel === 'syllabus-timetable' && (
                  <form onSubmit={handleBuildRoomTimetable} className="p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#27A644]">
                          <Sparkles className="w-3.5 h-3.5" />
                          Upload Syllabus &amp; Generate Exam Timetable
                        </span>
                        <p className="text-xs text-[#8A8F98]">
                          Pick your Exam Date &amp; Time — MIKO distributes topics evenly and reserves final days for revision.
                        </p>
                      </div>

                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] text-xs font-medium text-[#D0D6E0] cursor-pointer">
                        {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        Upload Video / PDF / Image (Auto-Submit)
                        <input
                          type="file"
                          accept="video/*,audio/*,image/*,.pdf,.docx,.zip,.tif,.tiff,.txt,.md"
                          className="hidden"
                          onChange={handleSyllabusFileUpload}
                        />
                      </label>
                    </div>

                    {extractNote && <p className="text-xs text-[#27A644]">{extractNote}</p>}

                    <div className="grid sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-medium text-[#F7F8F8]">
                        Subject / Exam Title
                        <input
                          value={syllabusTitle}
                          onChange={(e) => setSyllabusTitle(e.target.value)}
                          placeholder="e.g., Organic Chemistry End-Sem Exam"
                          className="mt-1 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#F7F8F8]">
                        Daily Study Budget (minutes/day)
                        <input
                          type="number"
                          min={20}
                          max={480}
                          value={dailyMinutes}
                          onChange={(e) => setDailyMinutes(Number(e.target.value))}
                          className="mt-1 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#F7F8F8]">
                        Exam Date
                        <input
                          type="date"
                          value={examDate}
                          onChange={(e) => setExamDate(e.target.value)}
                          className="mt-1 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block text-xs font-medium text-[#F7F8F8]">
                          Exam Time
                          <input
                            type="time"
                            value={examTime}
                            onChange={(e) => setExamTime(e.target.value)}
                            className="mt-1 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-2.5 py-2 text-sm text-[#F7F8F8] font-timer"
                          />
                        </label>
                        <label className="block text-xs font-medium text-[#F7F8F8]">
                          Study Start Time
                          <input
                            type="time"
                            value={dailyStartTime}
                            onChange={(e) => setDailyStartTime(e.target.value)}
                            className="mt-1 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-2.5 py-2 text-sm text-[#F7F8F8] font-timer"
                          />
                        </label>
                      </div>
                    </div>

                    <textarea
                      value={syllabusRaw}
                      onChange={(e) => setSyllabusRaw(e.target.value)}
                      rows={5}
                      placeholder="Paste syllabus chapters/topics here or upload a file above..."
                      className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
                    />

                    <div className="flex justify-end">
                      <Button type="submit" variant="mint" disabled={buildingTimetable || extracting}>
                        {buildingTimetable ? 'Generating Room Timetable...' : 'Generate & Share Exam Timetable'}
                      </Button>
                    </div>
                  </form>
                )}

                {/* CHANNEL 3: #exam-schedule (Dated Timetable Overview + Start Topic Links) */}
                {channel === 'exam-schedule' && (
                  <div className="p-4 space-y-4">
                    {!room.timetable ? (
                      <div className="rounded-[10px] bg-[#141516] border border-[#23252A] p-6 text-center space-y-3">
                        <MessageSquare className="w-6 h-6 text-[#D0D6E0] mx-auto" />
                        <p className="text-sm font-medium text-[#F7F8F8]">No room timetable generated yet</p>
                        <p className="text-xs text-[#8A8F98]">
                          Upload your syllabus and enter an Exam Date &amp; Time in <strong className="text-[#D0D6E0]">#syllabus-timetable</strong>.
                        </p>
                        <Button
                          size="sm"
                          variant="mint"
                          onClick={() => {
                            sfx.play('tab');
                            setChannel('syllabus-timetable');
                          }}
                        >
                          Go to #syllabus-timetable
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-heading text-base font-semibold text-[#F7F8F8]">
                              {room.timetable.courseTitle}
                            </h3>
                            <p className="text-xs text-[#8A8F98]">
                              {room.timetable.studyDaysCount} study day(s) + {room.timetable.revisionReserveDays} revision reserve day(s) • Daily slot from {room.timetable.preferredStartTime}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setChannel('syllabus-timetable')}
                          >
                            Edit Syllabus / Date
                          </Button>
                        </div>

                        {room.separatedQuestions && room.separatedQuestions.length > 0 && (
                          <div className="rounded-[10px] bg-[#141516] border border-[#5E6AD2]/35 p-3.5 space-y-2.5">
                            <p className="text-xs font-semibold text-[#D0D6E0]">
                              AI-Generated Ordered Questions ({room.separatedQuestions.length})
                            </p>
                            <div className="space-y-2">
                              {room.separatedQuestions.map((sq, idx) => (
                                <div
                                  key={sq.id}
                                  className="rounded-[8px] bg-[#0F1011] border border-[#23252A] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <span className="text-[10px] font-semibold uppercase text-[#27A644]">
                                      Q{sq.order ?? idx + 1} • {sq.topic}
                                    </span>
                                    <p className="text-[#F7F8F8] mt-0.5">{sq.question}</p>
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setChannel('lounge');
                                      void sendMessage(`Analyze Q${idx + 1}: ${sq.question}`, 'chat', true);
                                    }}
                                  >
                                    Ask MIKO
                                  </Button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="space-y-3">
                          {room.timetable.days.map((day) => (
                            <div
                              key={day.dateIso}
                              className={`rounded-[10px] border p-3.5 space-y-2 ${
                                day.isRevisionDay
                                  ? 'bg-[#141516] border-[#E3B341]/50'
                                  : 'bg-[#08090A]/80 border-[#23252A]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[#F7F8F8]">
                                  Day {day.dayNumber} • {day.dayLabel} ({day.dateIso})
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                    day.isRevisionDay
                                      ? 'bg-[#E3B341]/15 text-[#E3B341]'
                                      : 'bg-[#27A644]/20 text-[#27A644]'
                                  }`}
                                >
                                  {day.isRevisionDay ? 'Revision & Backlog Reserve' : `${day.totalMinutes}m planned`}
                                </span>
                              </div>

                              <div className="space-y-1.5">
                                {day.slots.map((slot) => (
                                  <div
                                    key={slot.slotId}
                                    className="rounded-[8px] bg-[#141516] border border-[#23252A] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-timer text-[11px] text-[#D0D6E0]">
                                        {slot.startTime}–{slot.endTime} ({slot.plannedMinutes} min)
                                      </p>
                                      <p className="font-medium text-[#F7F8F8]">{slot.title}</p>
                                      <p className="text-[11px] text-[#8A8F98]">{slot.objective}</p>
                                    </div>
                                    {slot.taskId && (
                                      <Link href={`/study/${slot.taskId}`}>
                                        <Button size="sm" variant="mint">
                                          <Play className="w-3 h-3" />
                                          Start Studying
                                        </Button>
                                      </Link>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>

              {/* RIGHT DISCORD MEMBERS PRESENCE SIDEBAR */}
              <aside className="space-y-3">
                <RoomBoard members={room.members} />
                <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#62666D]">
                    My Live Presence
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['studying', 'ready', 'idle'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateMemberStatus(st, room.syllabusTitle)}
                        className={`px-2 py-1.5 rounded-[7px] text-[11px] font-medium capitalize border transition ${
                          room.members.find((m) => m.isSelf)?.status === st
                            ? 'bg-[#141516] border-[#27A644]/50 text-[#27A644]'
                            : 'bg-[#08090A] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
