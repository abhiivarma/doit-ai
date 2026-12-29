'use client';

import { useState } from 'react';
import { Trophy, Copy, Check, X, Sparkles, Clock, MessageSquare, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { LocalRoomRecord } from '@/lib/local/db';

export interface RoomRecapCardProps {
  room: LocalRoomRecord;
  elapsedSeconds: number;
  onClose: () => void;
}

export function RoomRecapCard({ room, elapsedSeconds, onClose }: RoomRecapCardProps) {
  const [copied, setCopied] = useState(false);

  const elapsedMins = Math.max(1, Math.round(elapsedSeconds / 60));
  const messages = room.messages ?? [];
  const totalChats = messages.filter((m) => m.kind === 'chat').length;
  const mikoAnswers = messages.filter((m) => m.kind === 'miko').length;
  const sortedMembers = [...room.members].sort((a, b) => (b.verifiedXp ?? 0) - (a.verifiedXp ?? 0));
  const topicLabel = room.syllabusTitle || room.title;

  const [nextReviewDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    })
  );

  const shareText = [
    `DOIT AI Study Sprint Recap — ${room.title}`,
    `Topic: ${topicLabel}`,
    `Focused: ${elapsedMins} min (${room.durationMinutes}m block)`,
    `Members (${room.members.length}): ${sortedMembers.map((m) => `${m.alias} (${m.verifiedXp ?? 0} XP)`).join(', ')}`,
    `Messages: ${totalChats} • MIKO answers: ${mikoAnswers}`,
    `Next Recall Check: ${nextReviewDate} (+1d / +3d / +7d)`,
    `Room Code: ${room.inviteCode}`,
  ].join('\n');

  const handleCopy = () => {
    navigator.clipboard?.writeText(shareText).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      data-testid="room-recap-card"
      role="dialog"
      aria-label="Study Sprint Recap"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-[16px] bg-[#0F1011] border border-[#3FB950]/45 shadow-[0_24px_80px_rgba(0,0,0,0.65)] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-[#3FB950] px-2 py-0.5 rounded-full bg-[#3FB950]/12 border border-[#3FB950]/35">
              <Sparkles className="w-3 h-3" />
              SPRINT RECAP
            </span>
            <h2 className="font-heading text-lg font-semibold text-[#F7F8F8]">
              {room.title}
            </h2>
            <p className="text-xs text-[#8A8F98] truncate">{topicLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recap"
            className="p-1.5 rounded-[8px] text-[#8A8F98] hover:text-white hover:bg-[#1E2025] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-2.5">
            <Clock className="w-4 h-4 text-[#3FB950] mx-auto mb-1" />
            <p className="font-timer font-bold text-sm text-[#F7F8F8]">{elapsedMins}m</p>
            <p className="text-[10px] text-[#8A8F98]">Focused</p>
          </div>
          <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-2.5">
            <MessageSquare className="w-4 h-4 text-[#9AA5F6] mx-auto mb-1" />
            <p className="font-timer font-bold text-sm text-[#F7F8F8]">{totalChats}</p>
            <p className="text-[10px] text-[#8A8F98]">Chats</p>
          </div>
          <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-2.5">
            <Sparkles className="w-4 h-4 text-[#E3B341] mx-auto mb-1" />
            <p className="font-timer font-bold text-sm text-[#F7F8F8]">{mikoAnswers}</p>
            <p className="text-[10px] text-[#8A8F98]">MIKO Q&amp;A</p>
          </div>
        </div>

        <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-3 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#62666D] inline-flex items-center gap-1.5">
            <Trophy className="w-3 h-3 text-[#E3B341]" />
            Room Leaderboard ({room.members.length})
          </p>
          <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
            {sortedMembers.map((m, idx) => (
              <div key={m.id} className="flex items-center justify-between text-xs">
                <span className="text-[#D0D6E0]">
                  <span className="text-[#62666D] font-mono mr-1.5">#{idx + 1}</span>
                  {m.alias}
                  {m.isSelf && <span className="ml-1.5 text-[10px] text-[#3FB950]">(You)</span>}
                </span>
                <span className="font-mono text-[#E3B341]">{m.verifiedXp ?? 0} XP</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[9px] bg-[#5865F2]/10 border border-[#5865F2]/30 px-3 py-2 flex items-center gap-2 text-[11px] text-[#B4BCFA]">
          <CalendarClock className="w-3.5 h-3.5 shrink-0" />
          <span>Next spaced recall review: <strong>{nextReviewDate}</strong> (+1d / +3d / +7d)</span>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button variant="mint" size="sm" onClick={handleCopy} className="flex-1">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Recap Copied!' : 'Copy Shareable Recap'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
