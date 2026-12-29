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

function getOrCreateMemberId(fallbackProfileId?: string): string {
  if (typeof window === 'undefined') {
    return fallbackProfileId && fallbackProfileId !== 'guest-local' ? fallbackProfileId : 'member-local';
  }
  const tabKey = 'doit-ai:tab-member-id';
  try {
    const existingTab = window.sessionStorage.getItem(tabKey);
    if (existingTab) return existingTab;
    const next = createId('mbr');
    window.sessionStorage.setItem(tabKey, next);
    return next;
  } catch {
    // Fallback to localStorage only if sessionStorage is unavailable
    const key = 'doit-ai:browser-member-id';
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const next =
      fallbackProfileId && fallbackProfileId !== 'guest-local' ? fallbackProfileId : createId('mbr');
    window.localStorage.setItem(key, next);
    return next;
  }
}

function saveRoomSelfIdentity(roomId: string, memberId: string, alias: string): void {
  const payload = JSON.stringify({ memberId, alias });
  try {
    window.sessionStorage.setItem(`doit-ai:room-self:${roomId}`, payload);
  } catch {
    // ignore
  }
  try {
    window.localStorage.setItem(`doit-ai:room-self:${roomId}`, payload);
  } catch {
    // ignore
  }
}

function parseInviteInput(raw: string): { code: string; directRoomId: string | null } {
  const trimmed = raw.trim();
  const roomUrlMatch = trimmed.match(/\/rooms\/([a-zA-Z0-9_-]+)/);
  if (roomUrlMatch && roomUrlMatch[1]) {
    return { code: '', directRoomId: roomUrlMatch[1] };
  }
  if (/^room-[a-zA-Z0-9_-]+$/i.test(trimmed)) {
    return { code: '', directRoomId: trimmed };
  }
  const cleaned = trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return { code: cleaned, directRoomId: null };
}

export default function RoomsLobbyPage() {
  const router = useRouter();
  const { capabilities, profile, pushToast } = useApp();
  const [rooms, setRooms] = useState<LocalRoomRecord[]>([]);
  const [title, setTitle] = useState('Evening Focus Sprint');
  const [aliasOverride, setAliasOverride] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const alias = aliasOverride ?? (profile?.displayName?.trim() || 'StudyBuddy');
  const cloudRoomsReady = capabilities.roomsEnabled && capabilities.supabaseConfigured;

  useEffect(() => {
    let active = true;
    async function loadRooms() {
      const localList = await db.rooms.toArray().catch(() => [] as LocalRoomRecord[]);
      const byId = new Map<string, LocalRoomRecord>(localList.map((r) => [r.id, r]));

      if (cloudRoomsReady) {
        try {
          const supa = createSupabaseBrowserClient();
          const cloudUser = supa ? (await supa.auth.getUser().catch(() => null))?.data.user : null;
          if (cloudUser) {
            const res = await fetch('/api/rooms');
            if (res.ok) {
              const json = (await res.json()) as { ok: boolean; data?: { rooms: LocalRoomRecord[] } };
              if (json.ok && Array.isArray(json.data?.rooms)) {
                for (const cloudRoom of json.data.rooms) {
                  const existing = byId.get(cloudRoom.id);
                  const bogusFallback = cloudRoom.id.replace(/-/g, '').slice(0, 6).toUpperCase();
                  const safeCloudCode =
                    cloudRoom.inviteCode && cloudRoom.inviteCode !== bogusFallback
                      ? cloudRoom.inviteCode
                      : '';
                  const resolvedInviteCode = safeCloudCode || existing?.inviteCode || '';
                  const merged: LocalRoomRecord = {
                    ...(existing ?? {}),
                    ...cloudRoom,
                    inviteCode: resolvedInviteCode,
                  };
                  byId.set(merged.id, merged);
                  await db.rooms.put(merged).catch(() => undefined);
                }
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
    if (creatingRoom) return;
    setCreatingRoom(true);
    const roomTitle = title.trim() || 'Evening Focus Sprint';
    const userAlias = alias.trim() || 'Scholar';

    if (roomTitle.length < 2) {
      pushToast({ title: 'Room title must be at least 2 characters', variant: 'warning' });
      setCreatingRoom(false);
      return;
    }
    if (userAlias.length < 2) {
      pushToast({ title: 'Your alias must be at least 2 characters', variant: 'warning' });
      setCreatingRoom(false);
      return;
    }

    try {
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
          if (!res.ok || !json.ok || !json.data) {
            pushToast({
              title: 'Could not create cloud room',
              description: json.error?.message ?? 'Please check your room details or connection.',
              variant: 'warning',
            });
            return;
          }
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
          const normalizedObj: LocalRoomRecord = {
            ...roomObj,
            members: roomObj.members.map((m) => ({ ...m, isSelf: m.id === cloudUser.id })),
          };
          saveRoomSelfIdentity(normalizedObj.id, cloudUser.id, userAlias);
          await db.rooms.put(normalizedObj);
          pushToast({ title: `Cloud room created! Code: ${json.data.inviteCode}`, variant: 'success' });
          router.push(`/rooms/${json.data.room.id}`);
          return;
        }
      }

      // Real working local + multi-tab BroadcastChannel + cross-browser shared study room
      const code = generateCode();
      const roomId = createId('room');
      const nowIso = new Date().toISOString();
      const selfMemberId = getOrCreateMemberId(profile?.id);
      saveRoomSelfIdentity(roomId, selfMemberId, userAlias);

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
      let sharedSynced = false;
      try {
        const res = await fetch('/api/rooms/shared', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create', room: record }),
        });
        sharedSynced = res.ok;
      } catch {
        sharedSynced = false;
      }

      try {
        const bc = new BroadcastChannel('doit-ai-rooms');
        bc.postMessage({ type: 'ROOM_UPDATED', room: record });
        bc.close();
      } catch {
        // ignore if BroadcastChannel unavailable
      }

      pushToast({
        title: `Study room ready! Invite code: ${code}`,
        description: sharedSynced
          ? 'Share this code with friends so they can join right away.'
          : 'Created locally — could not reach room sync server yet.',
        variant: sharedSynced ? 'success' : 'warning',
      });
      router.push(`/rooms/${roomId}`);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joiningRoom) return;
    setJoinError(null);

    const { code, directRoomId } = parseInviteInput(inviteCodeInput);
    if (directRoomId) {
      router.push(`/rooms/${encodeURIComponent(directRoomId)}`);
      return;
    }

    if (!code || code.length < 4) {
      const msg = 'Enter a valid 6-character room code (or paste the invite link).';
      setJoinError(msg);
      pushToast({ title: msg, variant: 'warning' });
      return;
    }

    const userAlias = alias.trim() || 'Scholar';
    if (userAlias.length < 2) {
      const msg = 'Your alias must be at least 2 characters.';
      setJoinError(msg);
      pushToast({ title: msg, variant: 'warning' });
      return;
    }

    setJoiningRoom(true);

    try {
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
            saveRoomSelfIdentity(json.data.room.id, selfId, userAlias);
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
          if (res.status !== 404) {
            const msg = json.error?.message ?? 'Check invite code or try again.';
            setJoinError(msg);
            pushToast({ title: 'Could not join cloud room', description: msg, variant: 'warning' });
            return;
          }
        }
      }

      const selfMemberId = getOrCreateMemberId(profile?.id);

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
          error?: { message?: string };
        };
        if (sharedRes.ok && sharedJson.ok && sharedJson.data?.room) {
          const joinedSelf = sharedJson.data.room.members.find((m) => m.id === selfMemberId);
          saveRoomSelfIdentity(
            sharedJson.data.room.id,
            selfMemberId,
            joinedSelf?.alias || userAlias
          );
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

      // Case-insensitive IndexedDB fallback (and sync back to server so other devices can join too)
      const allLocal = await db.rooms.toArray().catch(() => [] as LocalRoomRecord[]);
      const found = allLocal.find((r) => r.inviteCode.trim().toUpperCase() === code);
      if (!found) {
        const msg = `Room code "${code}" was not found or expired.`;
        setJoinError(`${msg} Double-check the 6-character code or ask your friend to share an active room.`);
        pushToast({
          title: msg,
          description: 'Check the 6-character code or ask the host to share an active room.',
          variant: 'warning',
        });
        return;
      }

      const existingSelf = found.members.find((m) => m.id === selfMemberId);
      let finalRoom = found;
      if (!existingSelf) {
        const duplicateAlias = found.members.some(
          (m) => m.id !== selfMemberId && m.alias.toLowerCase() === userAlias.toLowerCase()
        );
        const resolvedAlias = duplicateAlias
          ? `${userAlias} #${found.members.length + 1}`
          : userAlias;
        finalRoom = {
          ...found,
          members: [
            ...found.members.map((m) => ({ ...m, isSelf: false })),
            {
              id: selfMemberId,
              alias: resolvedAlias,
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
              content: `${resolvedAlias} joined the study room!`,
              channel: 'lounge' as const,
              kind: 'system' as const,
              createdAt: new Date().toISOString(),
            },
          ].slice(-80),
        };
        saveRoomSelfIdentity(finalRoom.id, selfMemberId, resolvedAlias);
        await db.rooms.put(finalRoom);
        void fetch('/api/rooms/shared', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync', room: finalRoom }),
        }).catch(() => undefined);
        try {
          const bc = new BroadcastChannel('doit-ai-rooms');
          bc.postMessage({ type: 'ROOM_UPDATED', room: finalRoom });
          bc.close();
        } catch {
          // ignore if BroadcastChannel unavailable
        }
      } else {
        const normalizedSelf: LocalRoomRecord = {
          ...finalRoom,
          members: finalRoom.members.map((m) => ({ ...m, isSelf: m.id === selfMemberId })),
        };
        saveRoomSelfIdentity(finalRoom.id, selfMemberId, existingSelf.alias);
        await db.rooms.put(normalizedSelf);
      }
      router.push(`/rooms/${finalRoom.id}`);
    } finally {
      setJoiningRoom(false);
    }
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

            <Button type="submit" variant="mint" className="w-full min-h-[44px]" disabled={creatingRoom}>
              {creatingRoom ? 'Creating Room...' : 'Create & Enter Room'}
            </Button>
          </form>

          <form
            onSubmit={handleJoinRoom}
            className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F7F8F8]">
                <LogIn className="w-4 h-4 text-[#D0D6E0]" />
                Join by Invite Code or Room ID
              </div>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                6-Character Invite Code, Room ID, or Shareable Link
                <input
                  value={inviteCodeInput}
                  onChange={(e) => {
                    setInviteCodeInput(e.target.value);
                    if (joinError) setJoinError(null);
                  }}
                  placeholder="e.g., A4B9C2 or room-..."
                  maxLength={240}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="mt-1.5 w-full min-h-[44px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-base sm:text-sm font-mono uppercase tracking-widest text-[#F7F8F8]"
                />
              </label>

              {joinError && (
                <p role="alert" className="text-xs text-[#FF7B72] rounded-[8px] bg-[#FF7B72]/10 border border-[#FF7B72]/30 px-3 py-2">
                  {joinError}
                </p>
              )}

              <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-start gap-2.5 text-xs text-[#8A8F98]">
                <Shield className="w-4 h-4 text-[#27A644] shrink-0 mt-0.5" />
                <span>
                  Rooms sync by 6-character code across different browsers, incognito windows, and local sessions via the server room store cleanly.
                </span>
              </div>
            </div>

            <Button type="submit" variant="secondary" className="w-full min-h-[44px]" disabled={joiningRoom}>
              {joiningRoom ? 'Joining Room...' : 'Join Room'}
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
                      {r.inviteCode ? `Code: ${r.inviteCode} • ` : ''}{r.durationMinutes}m sprint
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
