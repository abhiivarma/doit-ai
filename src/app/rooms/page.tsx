'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Users, Shield, Plus, LogIn, Radio, ArrowRight, Link2, Check } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { db, type LocalRoomRecord } from '@/lib/local/db';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { createId } from '@/lib/utils';
import {
  buildRoomInviteLink,
  findRoomByCodeViaRealtime,
  parseInviteInput,
} from '@/features/rooms/inviteLink';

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
  const [copiedRoomId, setCopiedRoomId] = useState<string | null>(null);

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
    if (creatingRoom) return;
    setCreatingRoom(true);
    const roomTitle = title.trim() || 'Evening Focus Sprint';
    const userAlias = alias.trim() || 'Scholar';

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
            saveRoomSelfIdentity(roomObj.id, cloudUser.id, userAlias);
            await db.rooms.put(roomObj);
            const inviteQuery = new URLSearchParams({
              code: roomObj.inviteCode,
              title: roomObj.title,
              host: roomObj.hostAlias,
              dur: String(roomObj.durationMinutes),
            }).toString();
            pushToast({ title: `Cloud room created! Code: ${json.data.inviteCode}`, description: 'Share the Invite Link or code so friends join instantly.', variant: 'success' });
            router.push(`/rooms/${json.data.room.id}?${inviteQuery}`);
            return;
          }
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

      const inviteQuery = new URLSearchParams({
        code,
        title: roomTitle,
        host: userAlias,
        dur: String(durationMinutes),
      }).toString();
      pushToast({
        title: `Study room ready! Invite code: ${code}`,
        description: sharedSynced
          ? 'Share the Invite Link (in the room or URL bar) for instant 1-click joining.'
          : 'Created locally — share the Invite Link so friends can still join directly.',
        variant: sharedSynced ? 'success' : 'warning',
      });
      router.push(`/rooms/${roomId}?${inviteQuery}`);
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joiningRoom) return;
    setJoinError(null);

    const { code, directPath } = parseInviteInput(inviteCodeInput);
    if (directPath) {
      router.push(directPath);
      return;
    }

    if (!code || code.length < 4) {
      const msg = 'Enter a valid 6-character room code (or paste the invite link).';
      setJoinError(msg);
      pushToast({ title: msg, variant: 'warning' });
      return;
    }

    setJoiningRoom(true);
    const userAlias = alias.trim() || 'Scholar';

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
        // fall through to Realtime registry & IndexedDB checks
      }

      // Cross-instance Vercel fix: query open host tabs via Supabase Realtime Broadcast!
      const realtimeFound = await findRoomByCodeViaRealtime(code, 2400);
      if (realtimeFound) {
        const alreadyIn = realtimeFound.members.some((m) => m.id === selfMemberId);
        const duplicateAlias = realtimeFound.members.some(
          (m) => m.alias.toLowerCase() === userAlias.toLowerCase() && m.id !== selfMemberId
        );
        const resolvedAlias = duplicateAlias
          ? `${userAlias} #${realtimeFound.members.length + 1}`
          : userAlias;
        const joinedRoom: LocalRoomRecord = alreadyIn
          ? {
              ...realtimeFound,
              members: realtimeFound.members.map((m) => ({
                ...m,
                isSelf: m.id === selfMemberId,
              })),
            }
          : {
              ...realtimeFound,
              members: [
                ...realtimeFound.members.map((m) => ({ ...m, isSelf: false })),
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
                ...(realtimeFound.messages ?? []),
                {
                  id: createId('msg'),
                  senderAlias: 'MIKO Room Bot',
                  content: `${resolvedAlias} joined the study room via invite code ${realtimeFound.inviteCode}!`,
                  channel: 'lounge' as const,
                  kind: 'system' as const,
                  createdAt: new Date().toISOString(),
                },
              ].slice(-80),
            };
        saveRoomSelfIdentity(joinedRoom.id, selfMemberId, resolvedAlias);
        await db.rooms.put(joinedRoom);
        void fetch('/api/rooms/shared', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync', room: joinedRoom }),
        }).catch(() => undefined);
        try {
          const bc = new BroadcastChannel('doit-ai-rooms');
          bc.postMessage({ type: 'ROOM_UPDATED', room: joinedRoom });
          bc.close();
        } catch {
          // ignore
        }
        router.push(`/rooms/${joinedRoom.id}`);
        return;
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
          (m) => m.alias.toLowerCase() === userAlias.toLowerCase()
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
              channel: 'lounge',
              kind: 'system',
              createdAt: new Date().toISOString(),
            },
          ],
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
        saveRoomSelfIdentity(finalRoom.id, selfMemberId, existingSelf.alias);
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
                Join by Invite Code
              </div>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Invite Code or Shareable Link
                <input
                  value={inviteCodeInput}
                  onChange={(e) => {
                    setInviteCodeInput(e.target.value);
                    if (joinError) setJoinError(null);
                  }}
                  placeholder="Paste link or code (e.g., A4B9C2)"
                  maxLength={320}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="mt-1.5 w-full min-h-[44px] rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-base sm:text-sm font-mono tracking-wide text-[#F7F8F8]"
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
                  Click a friend&apos;s Zoom-style invite link to join instantly, or enter their 6-character code while their room tab is open.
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
              {rooms.map((r) => {
                const inviteHref = `/rooms/${encodeURIComponent(r.id)}?code=${encodeURIComponent(r.inviteCode)}&title=${encodeURIComponent(r.title)}&host=${encodeURIComponent(r.hostAlias)}&dur=${r.durationMinutes}`;
                return (
                  <div
                    key={r.id}
                    className="rounded-[8px] bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] p-3.5 flex items-center justify-between gap-2 transition"
                  >
                    <Link href={inviteHref} className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#F7F8F8] truncate">{r.title}</p>
                      <p className="text-xs text-[#8A8F98] font-mono">
                        Code: {r.inviteCode} • {r.durationMinutes}m sprint
                      </p>
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const link = buildRoomInviteLink(r);
                          navigator.clipboard?.writeText(link).catch(() => undefined);
                          setCopiedRoomId(r.id);
                          pushToast({ title: 'Invite link copied!', description: 'Share it with friends to join in 1 click.', variant: 'success' });
                          setTimeout(() => setCopiedRoomId((prev) => (prev === r.id ? null : prev)), 1800);
                        }}
                        title="Copy shareable invite link"
                        className="px-2 py-1 rounded-[6px] bg-[#0F1011] hover:bg-[#1E2025] border border-[#23252A] text-[11px] text-[#D0D6E0] inline-flex items-center gap-1 cursor-pointer transition"
                      >
                        {copiedRoomId === r.id ? (
                          <Check className="w-3.5 h-3.5 text-[#27A644]" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">{copiedRoomId === r.id ? 'Copied' : 'Link'}</span>
                      </button>
                      <Link href={inviteHref} aria-label={`Open ${r.title}`} className="p-1 text-[#D0D6E0] hover:text-white">
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
