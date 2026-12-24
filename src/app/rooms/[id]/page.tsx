'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Timer, Play, Pause, Copy, Check, CheckCircle2 } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { RoomBoard } from '@/components/game/RoomBoard';
import { formatDurationClock } from '@/features/session/clock';
import { db, type LocalRoomRecord } from '@/lib/local/db';

export default function RoomDetailPage() {
  const params = useParams<{ id: string }>();
  const roomId = decodeURIComponent(params.id || '');
  const [room, setRoom] = useState<LocalRoomRecord | null>(null);
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    db.rooms
      .get(roomId)
      .then((r) => {
        if (r) {
          setRoom(r);
          setSecondsLeft(r.durationMinutes * 60);
        }
      })
      .catch(() => undefined);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('doit-ai-rooms');
      bc.onmessage = (ev) => {
        const msg = ev.data as { type?: string; roomId?: string; running?: boolean; secondsLeft?: number; room?: LocalRoomRecord };
        if (msg.room && msg.room.id === roomId) {
          setRoom(msg.room);
        }
        if (msg.type === 'TIMER_SYNC' && msg.roomId === roomId) {
          if (typeof msg.running === 'boolean') setRunning(msg.running);
          if (typeof msg.secondsLeft === 'number') setSecondsLeft(msg.secondsLeft);
        }
      };
    } catch {
      bc = null;
    }

    return () => {
      bc?.close();
    };
  }, [roomId]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  const broadcastTimer = (nextRunning: boolean, nextSeconds: number) => {
    try {
      const bc = new BroadcastChannel('doit-ai-rooms');
      bc.postMessage({ type: 'TIMER_SYNC', roomId, running: nextRunning, secondsLeft: nextSeconds });
      bc.close();
    } catch {
      // ignore
    }
  };

  const toggleReady = async () => {
    if (!room) return;
    const nextMembers = room.members.map((m) => (m.isSelf ? { ...m, ready: !m.ready } : m));
    const updated = { ...room, members: nextMembers };
    await db.rooms.put(updated);
    setRoom(updated);
    try {
      const bc = new BroadcastChannel('doit-ai-rooms');
      bc.postMessage({ type: 'ROOM_UPDATED', room: updated });
      bc.close();
    } catch {
      // ignore
    }
  };

  const copyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.inviteCode).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <Link href="/rooms" className="inline-flex items-center gap-1.5 text-xs text-[#8DD6FF] hover:underline">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Study Rooms
        </Link>

        {!room ? (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 space-y-3">
            <h1 className="font-heading text-lg font-semibold text-[#F7F8F8]">
              Room not found on this browser
            </h1>
            <p className="text-sm text-[#8A8F98]">
              We never fabricate multiplayer participants. Create a new room or continue solo focus anytime from Today.
            </p>
            <Link href="/rooms">
              <Button variant="mint">Back to Room Lobby</Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-[14px] bg-[#0F1011] border border-[#23252A] p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#3FB950] uppercase tracking-wider">
                  Live Synchronized Sprint
                </span>
                <h1 className="font-heading text-xl font-semibold text-[#F7F8F8]">{room.title}</h1>
                <div className="flex items-center gap-2 text-xs text-[#8A8F98]">
                  <span>Invite Code:</span>
                  <code className="font-mono font-bold px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#8DD6FF]">
                    {room.inviteCode}
                  </code>
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex items-center gap-1 text-xs text-[#8A8F98] hover:text-[#F7F8F8]"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#3FB950]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-end gap-2">
                <div className="inline-flex items-center gap-2 font-timer text-3xl font-bold text-[#F7F8F8] tabular-nums">
                  <Timer className="w-5 h-5 text-[#3FB950]" />
                  {formatDurationClock(secondsLeft)}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant={running ? 'secondary' : 'mint'}
                    onClick={() => {
                      const next = !running;
                      setRunning(next);
                      broadcastTimer(next, secondsLeft);
                    }}
                  >
                    {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {running ? 'Pause Sprint' : 'Start Synced Sprint'}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={toggleReady}>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#3FB950]" />
                    Toggle Ready
                  </Button>
                </div>
              </div>
            </div>

            <RoomBoard members={room.members} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
