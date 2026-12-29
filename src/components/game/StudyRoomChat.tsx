'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Send,
  Loader2,
  ArrowDown,
  Wifi,
  WifiOff,
  AlertTriangle,
  MessageSquare,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { RoomChatMessage } from '@/lib/local/db';
import { sfx } from '@/features/miko/sfx';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { createId } from '@/lib/utils';

export interface StudyRoomChatProps {
  roomId: string;
  selfMemberId: string;
  selfAlias: string;
  mikoName?: string;
  roomTitle: string;
  syllabusTitle?: string;
  baseMessages: RoomChatMessage[];
  askingMiko: boolean;
  isVisible: boolean;
  onSendMessage: (text: string, forceAskMiko?: boolean) => Promise<RoomChatMessage | null | void>;
  onOpenTimetable?: () => void;
  onUnreadChange?: (count: number) => void;
}

interface RealtimeChatPayload {
  type: 'message' | 'typing' | 'presence' | 'leave';
  roomId: string;
  memberId?: string;
  alias?: string;
  typing?: boolean;
  message?: RoomChatMessage & { senderId?: string };
}

function mergeAndSortMessages(
  lists: Array<Array<RoomChatMessage & { senderId?: string }>>
): Array<RoomChatMessage & { senderId?: string }> {
  const byId = new Map<string, RoomChatMessage & { senderId?: string }>();
  for (const list of lists) {
    for (const msg of list) {
      if (!msg?.id) continue;
      byId.set(msg.id, msg);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => {
      const cmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      if (cmp !== 0) return cmp;
      return a.id.localeCompare(b.id);
    })
    .slice(-200);
}

const QUICK_PROMPTS = [
  'Explain this topic in class step by step!',
  'Ask our class a direct question now!',
  'Starting a focused block now!',
  'Finished 1 topic — moving to recall check',
] as const;

export function StudyRoomChat({
  roomId,
  selfMemberId,
  selfAlias,
  mikoName = 'MIKO',
  roomTitle,
  syllabusTitle,
  baseMessages,
  askingMiko,
  isVisible,
  onSendMessage,
  onOpenTimetable,
  onUnreadChange,
}: StudyRoomChatProps) {
  const [serverMessages, setServerMessages] = useState<Array<RoomChatMessage & { senderId?: string }>>([]);
  const [onlineMap, setOnlineMap] = useState<Record<string, { alias: string; typing: boolean; updatedAt: number }>>({});
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [connectionState, setConnectionState] = useState<'live' | 'reconnecting' | 'offline'>('reconnecting');
  const [unreadCount, setUnreadCount] = useState(0);
  const [atBottom, setAtBottom] = useState(true);

  const listRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<boolean>(false);
  const atBottomRef = useRef(true);
  const isVisibleRef = useRef(isVisible);
  const channelRef = useRef<{ send: (msg: { type: 'broadcast'; event: string; payload: RealtimeChatPayload }) => Promise<unknown> } | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    isVisibleRef.current = isVisible;
    if (isVisible && atBottomRef.current) {
      queueMicrotask(() => setUnreadCount(0));
    }
  }, [isVisible]);

  useEffect(() => {
    onUnreadChange?.(unreadCount);
  }, [unreadCount, onUnreadChange]);

  const messages = useMemo(
    () =>
      mergeAndSortMessages([baseMessages, serverMessages]).filter(
        (m) => m.visibility !== 'private'
      ),
    [baseMessages, serverMessages]
  );

  // Register newly seen IDs and bump unread count when scrolled up or tab hidden
  const registerIncomingMessages = useCallback(
    (incoming: Array<RoomChatMessage & { senderId?: string }>, initialLoad = false) => {
      let newFromOthers = 0;
      for (const m of incoming) {
        if (!seenIdsRef.current.has(m.id)) {
          seenIdsRef.current.add(m.id);
          const isMine =
            m.senderId
              ? m.senderId === selfMemberId
              : m.kind === 'chat' && m.senderAlias === selfAlias;
          if (!initialLoad && !isMine) {
            newFromOthers += 1;
          }
        }
      }
      if (newFromOthers > 0 && (!isVisibleRef.current || !atBottomRef.current)) {
        setUnreadCount((c) => c + newFromOthers);
      }
    },
    [selfAlias, selfMemberId]
  );

  const scrollToLatest = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    atBottomRef.current = true;
    setAtBottom(true);
    setUnreadCount(0);
  }, []);

  // Auto-scroll when user is already near bottom and new messages arrive
  useEffect(() => {
    if (atBottomRef.current && isVisible) {
      scrollToLatest(false);
    }
  }, [messages.length, askingMiko, isVisible, scrollToLatest]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 64;
    atBottomRef.current = nearBottom;
    setAtBottom(nearBottom);
    if (nearBottom) {
      setUnreadCount(0);
    }
  };

  const broadcastEvent = useCallback((payload: RealtimeChatPayload) => {
    try {
      bcRef.current?.postMessage(payload);
    } catch {
      // ignore BroadcastChannel error
    }
    try {
      if (channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'chat',
          payload,
        });
      }
    } catch {
      // ignore Realtime error
    }
  }, []);

  const sendTyping = useCallback(
    (typing: boolean) => {
      if (!selfMemberId || lastTypingSentRef.current === typing) return;
      lastTypingSentRef.current = typing;
      broadcastEvent({
        type: 'typing',
        roomId,
        memberId: selfMemberId,
        alias: selfAlias,
        typing,
      });
      void fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'typing',
          memberId: selfMemberId,
          alias: selfAlias,
          typing,
        }),
      }).catch(() => undefined);
    },
    [broadcastEvent, roomId, selfAlias, selfMemberId]
  );

  // Room-scoped history + presence polling + BroadcastChannel + Supabase Realtime with reconnect
  useEffect(() => {
    if (!roomId) return;
    let active = true;
    let initialized = false;

    const handleRealtime = (payload: RealtimeChatPayload) => {
      if (!active || !payload || payload.roomId !== roomId) return;
      if (payload.type === 'message' && payload.message) {
        if (payload.message.visibility === 'private') return;
        registerIncomingMessages([payload.message], false);
        setServerMessages((prev) => mergeAndSortMessages([prev, [payload.message!]]));
        if (payload.message.senderId !== selfMemberId) {
          sfx.play('chat');
        }
      } else if ((payload.type === 'typing' || payload.type === 'presence') && payload.memberId) {
        setOnlineMap((prev) => ({
          ...prev,
          [payload.memberId!]: {
            alias: payload.alias || prev[payload.memberId!]?.alias || 'Scholar',
            typing: Boolean(payload.typing),
            updatedAt: Date.now(),
          },
        }));
      } else if (payload.type === 'leave' && payload.memberId) {
        setOnlineMap((prev) => {
          const next = { ...prev };
          delete next[payload.memberId!];
          return next;
        });
      }
    };

    const loadChatHistory = async () => {
      try {
        const qs = new URLSearchParams();
        if (selfMemberId) qs.set('memberId', selfMemberId);
        if (selfAlias) qs.set('alias', selfAlias);
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat?${qs.toString()}`);
        if (!res.ok) {
          if (active) setConnectionState('reconnecting');
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            messages: Array<RoomChatMessage & { senderId?: string }>;
            onlineMembers: Array<{ memberId: string; alias: string; typing: boolean; updatedAt: number }>;
          };
        };
        if (!active || !json.ok || !json.data) return;

        registerIncomingMessages(json.data.messages, !initialized);
        initialized = true;
        setServerMessages((prev) => mergeAndSortMessages([prev, json.data!.messages]));

        const nextOnline: Record<string, { alias: string; typing: boolean; updatedAt: number }> = {};
        for (const p of json.data.onlineMembers) {
          nextOnline[p.memberId] = {
            alias: p.alias,
            typing: p.typing,
            updatedAt: p.updatedAt,
          };
        }
        setOnlineMap((prev) => ({ ...prev, ...nextOnline }));
        setConnectionState((cur) => (cur === 'offline' ? 'live' : cur));
      } catch {
        if (active) setConnectionState('offline');
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`doit-ai-chat-${roomId}`);
      bcRef.current = bc;
      bc.onmessage = (ev) => handleRealtime(ev.data as RealtimeChatPayload);
    } catch {
      bc = null;
    }

    const supa = createSupabaseBrowserClient();
    const channel = supa
      ? supa.channel(`doit-ai-chat:${roomId}`, {
          config: { broadcast: { self: false } },
        })
      : null;

    if (channel) {
      channelRef.current = channel;
      channel
        .on('broadcast', { event: 'chat' }, (ev) => {
          if (ev?.payload) handleRealtime(ev.payload as RealtimeChatPayload);
        })
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            setConnectionState('live');
            broadcastEvent({
              type: 'presence',
              roomId,
              memberId: selfMemberId,
              alias: selfAlias,
              typing: false,
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setConnectionState('reconnecting');
          } else if (status === 'CLOSED') {
            setConnectionState('offline');
          }
        });
    } else {
      queueMicrotask(() => setConnectionState('live'));
    }

    void loadChatHistory();
    const pollTimer = setInterval(() => void loadChatHistory(), 3500);
    const pruneTimer = setInterval(() => {
      const now = Date.now();
      setOnlineMap((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [id, entry] of Object.entries(prev)) {
          if (now - entry.updatedAt <= 25_000) {
            next[id] = entry.typing && now - entry.updatedAt > 4_500 ? { ...entry, typing: false } : entry;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 3000);

    const onOnline = () => {
      setConnectionState('reconnecting');
      void loadChatHistory();
    };
    const onOffline = () => setConnectionState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      clearInterval(pollTimer);
      clearInterval(pruneTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (selfMemberId) {
        broadcastEvent({ type: 'leave', roomId, memberId: selfMemberId, alias: selfAlias });
        void fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'leave', memberId: selfMemberId, alias: selfAlias }),
          keepalive: true,
        }).catch(() => undefined);
      }
      try {
        bc?.close();
      } catch {
        // ignore
      }
      bcRef.current = null;
      channelRef.current = null;
      if (supa && channel) {
        try {
          void supa.removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, selfMemberId]);

  const submitChat = async (text: string, forceAskMiko = false) => {
    const clean = text.trim();
    if (!clean || sending) return;
    setChatError(null);
    setSending(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    sendTyping(false);

    try {
      const created = await onSendMessage(clean, forceAskMiko);
      // Reuse the exact same message ID created by the parent so baseMessages & serverMessages deduplicate into ONE message!
      const msgPayload: RoomChatMessage & { senderId: string } = {
        id: created?.id ?? createId('chat'),
        senderId: selfMemberId || 'local',
        senderAlias: created?.senderAlias ?? selfAlias,
        content: created?.content ?? clean.slice(0, 1500),
        channel: created?.channel ?? 'lounge',
        kind: created?.kind ?? 'chat',
        createdAt: created?.createdAt ?? new Date().toISOString(),
        isSelf: true,
      };
      // Persist to the dedicated room-scoped chat store for chronological reload
      void fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'message',
          id: msgPayload.id,
          senderId: msgPayload.senderId,
          senderAlias: msgPayload.senderAlias,
          content: msgPayload.content,
          channel: msgPayload.channel,
          kind: msgPayload.kind,
          createdAt: msgPayload.createdAt,
        }),
      })
        .then(async (res) => {
          if (!res.ok) {
            const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
            if (res.status === 429) {
              setChatError(errJson?.error?.message ?? 'Slow down — too many messages sent.');
            }
          }
        })
        .catch(() => {
          setConnectionState('offline');
        });
      setServerMessages((prev) => mergeAndSortMessages([prev, [msgPayload]]));
      seenIdsRef.current.add(msgPayload.id);
      broadcastEvent({ type: 'message', roomId, message: msgPayload });
      scrollToLatest(true);
    } catch {
      setChatError('Could not send message. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const handleInputChange = (value: string) => {
    setChatInput(value);
    if (chatError) setChatError(null);
    if (value.trim()) {
      sendTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => sendTyping(false), 2600);
    } else {
      sendTyping(false);
    }
  };

  const typingNames = useMemo(
    () =>
      Object.entries(onlineMap)
        .filter(([id, entry]) => id !== selfMemberId && entry.typing)
        .map(([, entry]) => entry.alias),
    [onlineMap, selfMemberId]
  );

  const onlineCount = Math.max(1, Object.keys(onlineMap).length);

  return (
    <div className="p-4 flex flex-col gap-3">
      {/* Compact Realtime Presence & Connection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pb-2 border-b border-[#23252A]">
        <span className="inline-flex items-center gap-1.5 text-[#D0D6E0]">
          <span className="w-2 h-2 rounded-full bg-[#27A644] animate-pulse" />
          <span className="font-medium">{onlineCount} online in chat</span>
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono ${
            connectionState === 'live'
              ? 'bg-[#27A644]/10 border-[#27A644]/40 text-[#3FB950]'
              : connectionState === 'reconnecting'
                ? 'bg-[#E3B341]/10 border-[#E3B341]/40 text-[#E3B341]'
                : 'bg-[#FF7B72]/10 border-[#FF7B72]/40 text-[#FF7B72]'
          }`}
        >
          {connectionState === 'offline' ? (
            <WifiOff className="w-3 h-3" />
          ) : (
            <Wifi className="w-3 h-3" />
          )}
          {connectionState === 'live'
            ? 'Live Sync'
            : connectionState === 'reconnecting'
              ? 'Reconnecting…'
              : 'Offline'}
        </span>
      </div>

      {/* Offline / Error Banner */}
      {(chatError || connectionState === 'offline') && (
        <div
          role="alert"
          className="rounded-[8px] bg-[#FF7B72]/10 border border-[#FF7B72]/35 px-3 py-2 text-xs text-[#FFB4AE] flex items-center gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-[#FF7B72] shrink-0" />
          <span>
            {chatError || 'You appear offline — messages will sync once reconnected.'}
          </span>
        </div>
      )}

      {/* Chronological Scrollable Message Feed */}
      <div className="relative">
        <div
          ref={listRef}
          onScroll={handleScroll}
          className="space-y-2.5 max-h-[380px] min-h-[160px] overflow-y-auto pr-1"
        >
          {messages.length === 0 ? (
            <div className="h-[150px] flex flex-col items-center justify-center text-center text-xs text-[#8A8F98] gap-1.5">
              <MessageSquare className="w-5 h-5 text-[#62666D]" />
              <p className="font-medium text-[#D0D6E0]">No messages in this room yet</p>
              <p>Say hi to your study buddies or ask {mikoName} a question below!</p>
            </div>
          ) : (
            messages.map((m) => {
              const isOwn =
                m.senderId
                  ? m.senderId === selfMemberId
                  : m.kind === 'chat' && m.senderAlias === selfAlias;
              return (
                <div
                  key={m.id}
                  className={`rounded-[9px] px-3.5 py-2.5 text-xs space-y-1.5 border ${
                    m.kind === 'miko'
                      ? 'bg-[#1F6FEB]/12 border-[#5E6AD2]/40 text-[#F7F8F8]'
                      : m.kind === 'timetable'
                        ? 'bg-[#27A644]/15 border-[#27A644]/45 text-[#F7F8F8]'
                        : m.kind === 'system'
                          ? 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
                          : isOwn
                            ? 'bg-[#27A644]/10 border-[#27A644]/35 text-[#F7F8F8]'
                            : 'bg-[#08090A]/80 border-[#23252A] text-[#F7F8F8]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#D0D6E0] inline-flex items-center gap-1.5">
                      {m.kind === 'miko' && <Bot className="w-3.5 h-3.5 text-[#27A644]" />}
                      <span>{m.senderAlias}</span>
                      {isOwn && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-[#27A644]/20 text-[#3FB950] font-normal">
                          You
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-[#62666D] font-timer">
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="leading-relaxed whitespace-pre-wrap break-words">{m.content}</p>
                  {m.workedExample && (
                    <div className="rounded-[7px] bg-[#0F1011] border border-[#23252A] p-2.5 text-[11px] text-[#27A644]">
                      <strong>Example:</strong> <span className="text-[#D0D6E0]">{m.workedExample}</span>
                    </div>
                  )}
                  {m.checkQuestion && (
                    <p className="text-[11px] text-[#D0D6E0]">
                      <strong>{mikoName} Check:</strong> {m.checkQuestion}
                    </p>
                  )}
                  {m.citations && m.citations.length > 0 && (
                    <p className="text-[10px] text-[#8A8F98]">
                      Sources: {m.citations.map((c) => `[${c.sourceId} p.${c.page}]`).join(', ')}
                    </p>
                  )}
                  {m.kind === 'timetable' && onOpenTimetable && (
                    <button
                      type="button"
                      onClick={() => {
                        sfx.play('tab');
                        onOpenTimetable();
                      }}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#27A644] hover:underline cursor-pointer"
                    >
                      View Shared Exam Timetable →
                    </button>
                  )}
                </div>
              );
            })
          )}
          {askingMiko && (
            <div className="rounded-[9px] px-3.5 py-2 text-xs bg-[#141516] border border-[#23252A] text-[#D0D6E0] inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {mikoName} is typing an answer...
            </div>
          )}
        </div>

        {/* Floating "Jump to latest" button when scrolled up */}
        {!atBottom && (
          <button
            type="button"
            onClick={() => scrollToLatest(true)}
            className="absolute bottom-2 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#141516]/95 hover:bg-[#1E2025] border border-[#5E6AD2]/60 text-[11px] font-medium text-[#F7F8F8] shadow-lg cursor-pointer transition"
          >
            <ArrowDown className="w-3.5 h-3.5 text-[#3FB950]" />
            Jump to latest{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </button>
        )}
      </div>

      {/* Live Typing Indicator */}
      {typingNames.length > 0 && (
        <p className="text-[11px] text-[#3FB950] italic px-1">
          {typingNames.length === 1
            ? `${typingNames[0]} is typing…`
            : `${typingNames.slice(0, 2).join(', ')} are typing…`}
        </p>
      )}

      {/* Quick classroom actions + input bar */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((quick) => (
          <button
            key={quick}
            type="button"
            onClick={() => void submitChat(quick, false)}
            className="px-2.5 py-1 rounded-full bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] text-[11px] text-[#8A8F98] hover:text-[#F7F8F8] transition cursor-pointer"
          >
            {quick}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const text = chatInput;
          setChatInput('');
          void submitChat(text, false);
        }}
        className="flex flex-wrap gap-2"
      >
        <input
          value={chatInput}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder="Message #study-lounge or ask a question (? / @MIKO)..."
          maxLength={1500}
          className="flex-1 min-w-[200px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
        />
        <Button type="submit" variant="mint" size="sm" disabled={askingMiko || sending || !chatInput.trim()}>
          <Send className="w-3.5 h-3.5" />
          Send
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={askingMiko || sending}
          onClick={(e) => {
            e.preventDefault();
            const q = chatInput.trim() || `Quiz our group quickly on ${syllabusTitle || roomTitle}`;
            setChatInput('');
            void submitChat(q, true);
          }}
        >
          <Bot className="w-3.5 h-3.5 text-[#D0D6E0]" />
          Ask {mikoName}
        </Button>
      </form>
    </div>
  );
}
