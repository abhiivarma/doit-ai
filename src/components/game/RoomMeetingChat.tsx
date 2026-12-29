'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  Lock,
  MessageSquare,
  Send,
  AlertTriangle,
  Users,
  Check,
} from 'lucide-react';
import type { RoomChatMessage } from '@/lib/local/db';
import { sfx } from '@/features/miko/sfx';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { createId } from '@/lib/utils';

export interface MeetingChatMember {
  id: string;
  alias: string;
  isSelf: boolean;
}

export interface RoomMeetingChatProps {
  roomId: string;
  selfMemberId: string;
  selfAlias: string;
  members: MeetingChatMember[];
}

type StoredMsg = RoomChatMessage & { senderId?: string };

interface RealtimeChatPayload {
  type: 'message' | 'typing' | 'presence' | 'leave';
  roomId: string;
  memberId?: string;
  alias?: string;
  typing?: boolean;
  message?: StoredMsg;
}

function isVisibleToViewer(msg: StoredMsg, viewerId: string): boolean {
  if (msg.visibility !== 'private') return true;
  if (!viewerId) return false;
  if (msg.senderId === viewerId) return true;
  return Boolean(msg.recipientIds?.includes(viewerId));
}

function mergeSorted(lists: StoredMsg[][]): StoredMsg[] {
  const byId = new Map<string, StoredMsg>();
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
    .slice(-150);
}

export function RoomMeetingChat({
  roomId,
  selfMemberId,
  selfAlias,
  members,
}: RoomMeetingChatProps) {
  const [tab, setTab] = useState<'public' | 'private'>('public');
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<StoredMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadPublic, setUnreadPublic] = useState(0);
  const [unreadPrivate, setUnreadPrivate] = useState(0);
  const [connected, setConnected] = useState(true);

  const listRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const tabRef = useRef<'public' | 'private'>(tab);
  const channelRef = useRef<{
    send: (msg: { type: 'broadcast'; event: string; payload: RealtimeChatPayload }) => Promise<unknown>;
  } | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    tabRef.current = tab;
    if (tab === 'public') {
      queueMicrotask(() => setUnreadPublic(0));
    } else {
      queueMicrotask(() => setUnreadPrivate(0));
    }
  }, [tab]);

  const otherMembers = useMemo(
    () => members.filter((m) => !m.isSelf && m.id !== selfMemberId),
    [members, selfMemberId]
  );

  // Keep selected recipients valid as members join/leave
  const activeRecipientIds = useMemo(
    () => selectedRecipientIds.filter((id) => otherMembers.some((m) => m.id === id)),
    [otherMembers, selectedRecipientIds]
  );

  const toggleRecipient = (id: string) => {
    setSelectedRecipientIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    if (error) setError(null);
  };

  const trackIncoming = useCallback(
    (incoming: StoredMsg[], initialLoad: boolean) => {
      let pubNew = 0;
      let privNew = 0;
      for (const m of incoming) {
        if (!isVisibleToViewer(m, selfMemberId)) continue;
        if (seenIdsRef.current.has(m.id)) continue;
        seenIdsRef.current.add(m.id);
        if (initialLoad || m.senderId === selfMemberId) continue;
        if (m.visibility === 'private') privNew += 1;
        else if (m.kind === 'chat') pubNew += 1;
      }
      if (pubNew > 0 && tabRef.current !== 'public') {
        setUnreadPublic((c) => c + pubNew);
      }
      if (privNew > 0 && tabRef.current !== 'private') {
        setUnreadPrivate((c) => c + privNew);
      }
    },
    [selfMemberId]
  );

  const scrollToBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  // Load room-scoped chat history + subscribe to BroadcastChannel & Supabase Realtime
  useEffect(() => {
    if (!roomId) return;
    let active = true;
    let initialized = false;

    const handlePayload = (payload: RealtimeChatPayload) => {
      if (!active || !payload || payload.roomId !== roomId) return;
      if (payload.type === 'message' && payload.message) {
        const msg = payload.message;
        if (!isVisibleToViewer(msg, selfMemberId)) return;
        trackIncoming([msg], false);
        setMessages((prev) => mergeSorted([prev, [msg]]));
        if (msg.senderId && msg.senderId !== selfMemberId) {
          sfx.play('chat');
        }
      }
    };

    const loadHistory = async () => {
      try {
        const qs = new URLSearchParams();
        if (selfMemberId) qs.set('memberId', selfMemberId);
        if (selfAlias) qs.set('alias', selfAlias);
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat?${qs.toString()}`);
        if (!res.ok) {
          if (active) setConnected(false);
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: { messages: StoredMsg[] };
        };
        if (!active || !json.ok || !json.data) return;
        const allowed = json.data.messages.filter((m) => isVisibleToViewer(m, selfMemberId));
        trackIncoming(allowed, !initialized);
        initialized = true;
        setMessages((prev) => mergeSorted([prev, allowed]));
        setConnected(true);
      } catch {
        if (active) setConnected(false);
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`doit-ai-chat-${roomId}`);
      bcRef.current = bc;
      bc.onmessage = (ev) => handlePayload(ev.data as RealtimeChatPayload);
    } catch {
      bc = null;
    }

    const supa = createSupabaseBrowserClient();
    const channel = supa
      ? supa.channel(`doit-ai-meeting-chat:${roomId}`, {
          config: { broadcast: { self: false } },
        })
      : null;

    if (channel) {
      channelRef.current = channel;
      channel
        .on('broadcast', { event: 'chat' }, (ev) => {
          if (ev?.payload) handlePayload(ev.payload as RealtimeChatPayload);
        })
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') setConnected(true);
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setConnected(false);
          }
        });
    }

    void loadHistory();
    const poll = setInterval(() => void loadHistory(), 3000);

    return () => {
      active = false;
      clearInterval(poll);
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
  }, [roomId, selfAlias, selfMemberId, trackIncoming]);

  const visibleMessages = useMemo(
    () =>
      messages.filter((m) => {
        if (tab === 'private') return m.visibility === 'private' && isVisibleToViewer(m, selfMemberId);
        return m.visibility !== 'private' && m.kind !== 'timetable';
      }),
    [messages, selfMemberId, tab]
  );

  useEffect(() => {
    scrollToBottom();
  }, [visibleMessages.length, tab, scrollToBottom]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || sending) return;

    if (tab === 'private' && activeRecipientIds.length === 0) {
      setError('Select at least one person above to send a private message.');
      return;
    }

    setError(null);
    setSending(true);
    setInput('');

    const recipientAliases = activeRecipientIds
      .map((id) => otherMembers.find((m) => m.id === id)?.alias)
      .filter((a): a is string => Boolean(a));

    const msg: StoredMsg = {
      id: createId('mchat'),
      senderId: selfMemberId || 'local',
      senderAlias: selfAlias,
      content: clean.slice(0, 1500),
      channel: 'lounge',
      kind: 'chat',
      visibility: tab,
      ...(tab === 'private'
        ? { recipientIds: activeRecipientIds, recipientAliases }
        : {}),
      createdAt: new Date().toISOString(),
      isSelf: true,
    };

    seenIdsRef.current.add(msg.id);
    setMessages((prev) => mergeSorted([prev, [msg]]));

    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'message',
          id: msg.id,
          senderId: msg.senderId,
          senderAlias: msg.senderAlias,
          content: msg.content,
          channel: msg.channel,
          kind: msg.kind,
          visibility: msg.visibility,
          ...(tab === 'private'
            ? { recipientIds: activeRecipientIds, recipientAliases }
            : {}),
          createdAt: msg.createdAt,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(errJson?.error?.message ?? 'Could not deliver message.');
      } else {
        setConnected(true);
        const payload: RealtimeChatPayload = {
          type: 'message',
          roomId,
          message: msg,
        };
        try {
          bcRef.current?.postMessage(payload);
        } catch {
          // ignore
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
          // ignore
        }
      }
      sfx.play('click');
    } catch {
      setConnected(false);
      setError('Offline — message saved locally until reconnected.');
    } finally {
      setSending(false);
    }
  };

  const formatRecipientLine = (m: StoredMsg): string => {
    const isMine = m.senderId === selfMemberId;
    if (isMine) {
      const names = m.recipientAliases?.length ? m.recipientAliases.join(', ') : 'Selected';
      return `You → ${names}`;
    }
    if (m.recipientIds && m.recipientIds.length > 1) {
      return `${m.senderAlias} → You + ${m.recipientIds.length - 1}`;
    }
    return `${m.senderAlias} → You`;
  };

  return (
    <div
      data-testid="room-meeting-chat"
      className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3 flex flex-col gap-2.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#D0D6E0]">
          <MessageSquare className="w-3.5 h-3.5 text-[#3FB950]" />
          Meeting Chat
        </span>
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-mono ${
            connected ? 'text-[#3FB950]' : 'text-[#E3B341]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              connected ? 'bg-[#3FB950]' : 'bg-[#E3B341]'
            }`}
          />
          {connected ? 'Live' : 'Syncing'}
        </span>
      </div>

      {/* Public / Private Mode Switcher */}
      <div className="grid grid-cols-2 gap-1 rounded-[8px] bg-[#08090A] border border-[#23252A] p-0.5">
        <button
          type="button"
          onClick={() => {
            setTab('public');
            setError(null);
          }}
          data-testid="meeting-chat-public-tab"
          className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[6px] text-[11px] font-medium transition cursor-pointer ${
            tab === 'public'
              ? 'bg-[#27A644]/20 text-[#3FB950] border border-[#27A644]/40'
              : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
          }`}
        >
          <Globe className="w-3 h-3" />
          Public
          {unreadPublic > 0 && (
            <span className="px-1 rounded-full bg-[#3FB950] text-[#08090A] text-[9px] font-bold">
              {unreadPublic}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setTab('private');
            setError(null);
          }}
          data-testid="meeting-chat-private-tab"
          className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-[6px] text-[11px] font-medium transition cursor-pointer ${
            tab === 'private'
              ? 'bg-[#5865F2]/25 text-[#B4BCFA] border border-[#5865F2]/50'
              : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
          }`}
        >
          <Lock className="w-3 h-3" />
          Private
          {unreadPrivate > 0 && (
            <span className="px-1 rounded-full bg-[#5865F2] text-white text-[9px] font-bold">
              {unreadPrivate}
            </span>
          )}
        </button>
      </div>

      {/* Private Recipient Picker (Zoom-style) */}
      {tab === 'private' && (
        <div className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-2 space-y-1.5">
          <p className="text-[10px] text-[#8A8F98] inline-flex items-center gap-1">
            <Users className="w-3 h-3 text-[#9AA5F6]" />
            Only selected people see these messages:
          </p>
          {otherMembers.length === 0 ? (
            <p className="text-[10px] text-[#62666D] italic">
              Waiting for friends to join — share the room link or code to start a private chat.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {otherMembers.map((m) => {
                const selected = activeRecipientIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleRecipient(m.id)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition cursor-pointer ${
                      selected
                        ? 'bg-[#5865F2]/25 border-[#8B95FF] text-[#E0E7FF]'
                        : 'bg-[#141516] border-[#23252A] text-[#94A3B8] hover:border-[#62666D]'
                    }`}
                  >
                    {selected && <Check className="w-2.5 h-2.5" />}
                    {m.alias}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Message List */}
      <div
        ref={listRef}
        className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-2 space-y-1.5 min-h-[150px] max-h-[240px] overflow-y-auto"
      >
        {visibleMessages.length === 0 ? (
          <div className="h-[130px] flex flex-col items-center justify-center text-center px-2 gap-1">
            {tab === 'private' ? (
              <>
                <Lock className="w-4 h-4 text-[#9AA5F6]" />
                <p className="text-[11px] font-medium text-[#D0D6E0]">Private Chat</p>
                <p className="text-[10px] text-[#62666D]">
                  Select member(s) above and send a private text only they can see.
                </p>
              </>
            ) : (
              <>
                <Globe className="w-4 h-4 text-[#3FB950]" />
                <p className="text-[11px] font-medium text-[#D0D6E0]">Public Room Chat</p>
                <p className="text-[10px] text-[#62666D]">
                  Messages here are visible to everyone in the study room.
                </p>
              </>
            )}
          </div>
        ) : (
          visibleMessages.map((m) => {
            const isMine = m.senderId === selfMemberId;
            const isPrivate = m.visibility === 'private';
            return (
              <div
                key={m.id}
                className={`rounded-[7px] px-2.5 py-1.5 text-[11px] space-y-0.5 border ${
                  isPrivate
                    ? 'bg-[#5865F2]/12 border-[#5865F2]/35 text-[#F7F8F8]'
                    : isMine
                      ? 'bg-[#27A644]/10 border-[#27A644]/30 text-[#F7F8F8]'
                      : 'bg-[#141516] border-[#23252A] text-[#F7F8F8]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                  <span className="font-semibold text-[#D0D6E0] truncate inline-flex items-center gap-1">
                    {isPrivate && <Lock className="w-2.5 h-2.5 text-[#9AA5F6] shrink-0" />}
                    {isPrivate ? formatRecipientLine(m) : isMine ? 'You' : m.senderAlias}
                  </span>
                  <span className="text-[9px] text-[#62666D] font-timer shrink-0">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-[11px] leading-snug whitespace-pre-wrap break-words text-[#E2E8F0]">
                  {m.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Inline Error */}
      {error && (
        <p
          role="alert"
          className="text-[10px] text-[#FFB4AE] bg-[#FF7B72]/10 border border-[#FF7B72]/35 rounded-[6px] px-2 py-1 flex items-center gap-1"
        >
          <AlertTriangle className="w-3 h-3 shrink-0 text-[#FF7B72]" />
          {error}
        </p>
      )}

      {/* Composer */}
      <form onSubmit={handleSend} className="flex items-center gap-1.5">
        <input
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (error) setError(null);
          }}
          placeholder={
            tab === 'private'
              ? activeRecipientIds.length > 0
                ? `Private to ${activeRecipientIds.length} selected…`
                : 'Pick a member above…'
              : 'Message everyone…'
          }
          maxLength={1500}
          className="flex-1 min-w-0 rounded-[7px] bg-[#08090A] border border-[#23252A] px-2.5 py-1.5 text-xs text-[#F7F8F8] placeholder:text-[#62666D] focus:outline-none focus:border-[#3FB950]/50"
        />
        <button
          type="submit"
          disabled={sending || !input.trim() || (tab === 'private' && activeRecipientIds.length === 0)}
          aria-label={tab === 'private' ? 'Send private message' : 'Send public message'}
          data-testid="meeting-chat-send-btn"
          className={`shrink-0 p-1.5 rounded-[7px] border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            tab === 'private'
              ? 'bg-[#5865F2] hover:bg-[#4752C4] border-[#5865F2] text-white'
              : 'bg-[#27A644] hover:bg-[#2EA043] border-[#27A644] text-[#08090A]'
          }`}
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
