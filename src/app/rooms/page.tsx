'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Users, Shield, Plus, LogIn, Radio, ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { db, type LocalRoomRecord } from '@/lib/local/db';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { createId } from '@/lib/utils';

function getOrCreateBrowserMemberId(fallbackProfileId?: string): string {
  if (typeof window === 'undefined') {
    return fallbackProfileId && fallbackProfileId !== 'guest-local' ? fallbackProfileId : 'member-local';
  }
  const key = 'doit-ai:browser-member-id';
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const next =
    fallbackProfileId && fallbackProfileId !== 'guest-local' ? fallbackProfileId : createId('mbr');
  window.localStorage.setItem(key, next);
  return next;
}

export default function RoomsLobbyPage() {
  const router = useRouter();
  const { capabilities, profile, pushToast } = useApp();
  const [rooms, setRooms] = useState<LocalRoomRecord[]>([]);
  const [title, setTitle] = useState('Evening Focus Sprint');
  const [aliasOverride, setAliasOverride] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [inviteCodeInput, setInviteCodeInput] = useState('');

  const alias = aliasOverride ?? (profile?.displayName?.trim() || 'StudyBuddy');
  const cloudRoomsReady = capabilities.roomsEnabled && capabilities.supabaseConfigured;

  useEffect(() => {
    let active = true;
    async function loadRooms() {
      const localList = await db.rooms.toArray().catch(() => [] as LocalRoomRecord[]);
      const byId = new Map<string, LocalRoomRecord>(localList.map((r) => [r.id, r]));

      if (cloudRoomsReady) {
        try {
          const res = await fetch('/api/rooms');
          if (res.ok) {
            const json = (await res.json()) as { ok: boolean; data?: { rooms: LocalRoomRecord[] } };
            if (json.ok && Array.isArray(json.data?.rooms)) {
              for (const cloudRoom of json.data.rooms) {
                const existing = byId.get(cloudRoom.id);
                const merged: LocalRoomRecord = {
                  ...(existing ?? {}),
                  ...cloudRoom,
                };
                byId.set(merged.id, merged);
                await db.rooms.put(merged).catch(() => undefined);
              }
            }
          }
        } catch {
          // keep local rooms cleanly if offline/guest
        }
      }

      if (active) {
        const sorted = Array.from(byId.values()).sort((a, b) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
        setRooms(sorted);
      }
    }
    void loadRooms();
    return () => {
      active = false;
    };
  }, [cloudRoomsReady]);

  const generateCode = () =>
    Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, 'X');

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const roomTitle = title.trim() || 'Evening Focus Sprint';
    const userAlias = alias.trim() || 'Scholar';

    if (cloudRoomsReady) {
      const supa = createSupabaseBrowserClient();
      const cloudUser = supa ? (await supa.auth.getUser().catch(() => null))?.data.user : null;
      if (cloudUser) {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: roomTitle, alias: userAlias, durationMinutes }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { room: { id: string }; inviteCode: string; localRoom?: LocalRoomRecord };
          error?: { message: string };
        };
        if (json.ok && json.data) {
          const roomObj: LocalRoomRecord = json.data.localRoom ?? {
            id: json.data.room.id,
            title: roomTitle,
            inviteCode: json.data.inviteCode,
            hostAlias: userAlias,
            durationMinutes,
            startAt: null,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            members: [
              {
                id: cloudUser.id,
                alias: userAlias,
                ready: true,
                verifiedXp: profile?.totalXp ?? 0,
                isSelf: true,
                status: 'ready',
              },
            ],
            createdAt: new Date().toISOString(),
          };
          try {
            window.localStorage.setItem(
              `doit-ai:room-self:${roomObj.id}`,
              JSON.stringify({ memberId: cloudUser.id, alias: userAlias })
            );
          } catch {
            // ignore storage errors
          }
          await db.rooms.put(roomObj);
          pushToast({ title: `Cloud room created! Code: ${json.data.inviteCode}`, variant: 'success' });
          router.push(`/rooms/${json.data.room.id}`);
          return;
        }
      }
    }

    // Real working local + multi-tab BroadcastChannel + cross-browser shared study room
    const code = generateCode();
    const roomId = createId('room');
    const nowIso = new Date().toISOString();
    const selfMemberId = getOrCreateBrowserMemberId(profile?.id);
    try {
      window.localStorage.setItem(
        `doit-ai:room-self:${roomId}`,
        JSON.stringify({ memberId: selfMemberId, alias: userAlias })
      );
    } catch {
      // ignore storage errors
    }

    const record: LocalRoomRecord = {
      id: roomId,
      title: roomTitle,
      inviteCode: code,
      hostAlias: userAlias,
      durationMinutes,
      startAt: null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      members: [
        {
          id: selfMemberId,
          alias: userAlias,
          ready: true,
          verifiedXp: profile?.totalXp ?? 0,
          isSelf: true,
          status: 'ready',
        },
      ],
      messages: [
        {
          id: createId('msg'),
          senderAlias: 'MIKO Room Bot',
          content: `Welcome to ${roomTitle}! Upload your syllabus with an Exam Date & Time in #syllabus-timetable to auto-generate a shared countdown timetable, or start a synced sprint.`,
          channel: 'lounge',
          kind: 'system',
          createdAt: nowIso,
        },
      ],
      createdAt: nowIso,
    };

    await db.rooms.put(record);
    // Register on shared server room registry so ANY browser/incognito/device can join by invite code!
    await fetch('/api/rooms/shared', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', room: record }),
    }).catch(() => undefined);

    try {
      const bc = new BroadcastChannel('doit-ai-rooms');
      bc.postMessage({ type: 'ROOM_UPDATED', room: record });
      bc.close();
    } catch {
      // ignore if BroadcastChannel unavailable
    }

    pushToast({ title: `Study room ready! Invite code: ${code}`, variant: 'success' });
    router.push(`/rooms/${roomId}`);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = inviteCodeInput.trim().toUpperCase();
    if (!code) {
      pushToast({ title: 'Enter a 6-character room code first', variant: 'warning' });
      return;
    }

    const userAlias = alias.trim() || 'Scholar';

    if (cloudRoomsReady) {
      const supa = createSupabaseBrowserClient();
      const cloudUser = supa ? (await supa.auth.getUser().catch(() => null))?.data.user : null;
      if (cloudUser) {
        const res = await fetch('/api/rooms/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inviteCode: code, alias: userAlias }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { room: { id: string }; localRoom?: LocalRoomRecord; memberId?: string };
          error?: { message: string };
        };
        if (json.ok && json.data) {
          const selfId = json.data.memberId ?? cloudUser.id;
          try {
            window.localStorage.setItem(
              `doit-ai:room-self:${json.data.room.id}`,
              JSON.stringify({ memberId: selfId, alias: userAlias })
            );
          } catch {
            // ignore storage errors
          }
          if (json.data.localRoom) {
            const normalized: LocalRoomRecord = {
              ...json.data.localRoom,
              members: json.data.localRoom.members.map((m) => ({
                ...m,
                isSelf: m.id === selfId,
              })),
            };
            await db.rooms.put(normalized);
          }
          router.push(`/rooms/${json.data.room.id}`);
          return;
        }
      }
    }

    const selfMemberId = getOrCreateBrowserMemberId(profile?.id);

    // Look up across browsers/incognito/devices via shared server room store first
    try {
      const sharedRes = await fetch('/api/rooms/shared', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          inviteCode: code,
          alias: userAlias,
          memberId: selfMemberId,
        }),
      });
      const sharedJson = (await sharedRes.json()) as {
        ok: boolean;
        data?: { room: LocalRoomRecord };
      };
      if (sharedJson.ok && sharedJson.data?.room) {
        const joinedSelf = sharedJson.data.room.members.find((m) => m.id === selfMemberId);
        try {
          window.localStorage.setItem(
            `doit-ai:room-self:${sharedJson.data.room.id}`,
            JSON.stringify({
              memberId: selfMemberId,
              alias: joinedSelf?.alias || userAlias,
            })
          );
        } catch {
          // ignore
        }
        const syncedRoom: LocalRoomRecord = {
          ...sharedJson.data.room,
          members: sharedJson.data.room.members.map((m) => ({
            ...m,
            isSelf: m.id === selfMemberId,
          })),
        };
        await db.rooms.put(syncedRoom);
        try {
          const bc = new BroadcastChannel('doit-ai-rooms');
          bc.postMessage({ type: 'ROOM_UPDATED', room: syncedRoom });
          bc.close();
        } catch {
          // ignore
        }
        router.push(`/rooms/${syncedRoom.id}`);
        return;
      }
    } catch {
      // fall through to browser IndexedDB check
    }

    const found = await db.rooms.where('inviteCode').equals(code).first();
    if (!found) {
      pushToast({
        title: `Room code "${code}" not found`,
        description: 'Check the 6-character code or ask the host to share an active room.',
        variant: 'warning',
      });
      return;
    }
    const exists = found.members.some((m) => m.alias.toLowerCase() === userAlias.toLowerCase());
    if (!exists) {
      const joinedRoom: LocalRoomRecord = {
        ...found,
        members: [
          ...found.members.map((m) => ({ ...m, isSelf: false })),
          {
            id: createId('member'),
            alias: userAlias,
            ready: true,
            verifiedXp: profile?.totalXp ?? 0,
            isSelf: true,
            status: 'ready',
          },
        ],
        messages: [
          ...(found.messages ?? []),
          {
            id: createId('msg'),
            senderAlias: 'MIKO Room Bot',
            content: `${userAlias} joined the study room!`,
            channel: 'lounge',
            kind: 'system',
            createdAt: new Date().toISOString(),
          },
        ],
      };
      await db.rooms.put(joinedRoom);
      try {
        const bc = new BroadcastChannel('doit-ai-rooms');
        bc.postMessage({ type: 'ROOM_UPDATED', room: joinedRoom });
        bc.close();
      } catch {
        // ignore if BroadcastChannel unavailable
      }
    }
    router.push(`/rooms/${found.id}`);
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
              <Users className="w-3.5 h-3.5" />
              Synchronized Focus Accountability (Discord-Inspired)
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              Private Study Rooms
            </h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              Invite-code rooms only. No public directory, no camera feeds, and no private notes shared.
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#141516] border border-[#23252A] text-xs text-[#27A644]">
            <Radio className="w-3.5 h-3.5" />
            {cloudRoomsReady ? 'Cross-Browser & Supabase Ready' : 'Cross-Browser Room Sync Active'}
          </span>
        </header>

        <div className="grid md:grid-cols-2 gap-6">
          <form
            onSubmit={handleCreateRoom}
            className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F7F8F8]">
              <Plus className="w-4 h-4 text-[#27A644]" />
              Create Private Study Sprint Room
            </div>

            <label className="block text-xs font-medium text-[#F7F8F8]">
              Room Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Evening Chemistry Sprint"
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs font-medium text-[#F7F8F8]">
                Your Alias
                <input
                  value={alias}
                  onChange={(e) => setAliasOverride(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-base sm:text-sm text-[#F7F8F8]"
                />
              </label>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Sprint Duration
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="mt-1.5 w-full min-h-[44px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-base sm:text-sm text-[#F7F8F8]"
                >
                  {[15, 25, 45, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <Button type="submit" variant="mint" className="w-full min-h-[44px]">
              Create &amp; Enter Room
            </Button>
          </form>

          <form
            onSubmit={handleJoinRoom}
            className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F7F8F8]">
                <LogIn className="w-4 h-4 text-[#D0D6E0]" />
                Join by Invite Code
              </div>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                6-Character Invite Code
                <input
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g., A4B9C2"
                  maxLength={8}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="mt-1.5 w-full min-h-[44px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-base sm:text-sm font-mono uppercase tracking-widest text-[#F7F8F8]"
                />
              </label>

              <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-start gap-2.5 text-xs text-[#8A8F98]">
                <Shield className="w-4 h-4 text-[#27A644] shrink-0 mt-0.5" />
                <span>
                  Rooms sync by 6-character code across different browsers, incognito windows, and local sessions via the server room store cleanly.
                </span>
              </div>
            </div>

            <Button type="submit" variant="secondary" className="w-full min-h-[44px]">
              Join Room
            </Button>
          </form>
        </div>

        {/* Saved / Recent & Cloud Rooms */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8]">
            Your Active Study Rooms ({rooms.length})
          </h2>
          {rooms.length === 0 ? (
            <p className="text-xs text-[#8A8F98]">
              No active rooms joined on this account yet — create a private study room above, enter a friend&apos;s 6-character code, or open an invite room link directly.
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {rooms.map((r) => (
                <Link
                  key={r.id}
                  href={`/rooms/${r.id}`}
                  className="rounded-[8px] bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] p-3.5 flex items-center justify-between transition"
                >
                  <div>
                    <p className="text-sm font-medium text-[#F7F8F8]">{r.title}</p>
                    <p className="text-xs text-[#8A8F98] font-mono">
                      Code: {r.inviteCode} • {r.durationMinutes}m sprint
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#D0D6E0]" />
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
