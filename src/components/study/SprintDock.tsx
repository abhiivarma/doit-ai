'use client';

import Link from 'next/link';
import {
  Play,
  Pause,
  Plus,
  SkipForward,
  CheckCircle2,
  RotateCcw,
  Flame,
  Trophy,
  Coffee,
  Target,
  ArrowRight,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Star,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  formatClock,
  type Day1SprintState,
} from '@/features/session/day1Sprint';
import type { BuddyReaction } from '@/features/session/studyBuddyMessages';

interface SprintDockProps {
  sprint: Day1SprintState;
  ownerLabel?: string | null;
  buddyReaction?: BuddyReaction | null;
  celebrationMinutes?: number | null;
  chimeMuted?: boolean;
  onToggleMute?: () => void;
  onStart: () => void;
  onPause: () => void;
  onStopQuit?: () => void;
  onBuddyPrimary?: () => void;
  onBuddySecondary?: () => void;
  onTakeFiveMinBreak?: () => void;
  onAddFive: () => void;
  onSkipBreak: () => void;
  onDone: () => void;
  onToggleAutoBreak: () => void;
  onMicroGoalChange: (value: string) => void;
  onStartNextBlock: () => void;
  onResetTimer: () => void;
}

export function SprintDock({
  sprint,
  ownerLabel = null,
  buddyReaction = null,
  celebrationMinutes = null,
  chimeMuted = false,
  onToggleMute,
  onStart,
  onPause,
  onStopQuit,
  onBuddyPrimary,
  onBuddySecondary,
  onTakeFiveMinBreak,
  onAddFive,
  onSkipBreak,
  onDone,
  onToggleAutoBreak,
  onMicroGoalChange,
  onStartNextBlock,
  onResetTimer,
}: SprintDockProps) {
  const {
    topic,
    microGoal,
    selectedFocusMinutes,
    autoBreakMinutes,
    phase,
    runState,
    secondsLeft,
    autoStartBreak,
    xp,
    streak,
  } = sprint;

  const totalPhaseSeconds =
    phase === 'break'
      ? Math.max(1, autoBreakMinutes * 60)
      : Math.max(1, selectedFocusMinutes * 60);
  const progressPct =
    phase === 'completed'
      ? 100
      : Math.max(0, Math.min(100, ((totalPhaseSeconds - secondsLeft) / totalPhaseSeconds) * 100));

  const phaseLabel =
    phase === 'focus' ? 'Focus Block' : phase === 'break' ? 'Auto Break' : 'Block Completed';

  const runStateLabel =
    runState === 'running' ? 'Running' : runState === 'paused' ? 'Paused' : 'Ready';

  const isCelebrating = celebrationMinutes !== null;

  return (
    <section
      id="study-dock"
      aria-label="Live Study Block Dock"
      className={`relative z-10 w-full rounded-[12px] bg-[#0F1011] border overflow-hidden transition-shadow ${
        isCelebrating
          ? 'border-[#3ECF8E]/70 animate-celebrate-border'
          : 'border-[#23252A]'
      }`}
    >
      {/* Thin top progress rail */}
      <div className="h-1 w-full bg-[#141516]">
        <div
          className={`h-full transition-all duration-300 ${
            phase === 'break'
              ? 'bg-[#5E6AD2]'
              : phase === 'completed'
                ? 'bg-[#E3B341]'
                : 'bg-[#27A644]'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Top Row: Phase / State / XP / Streak / Reset Timer */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                phase === 'focus'
                  ? 'bg-[#27A644]/12 text-[#27A644] border-[#27A644]/35'
                  : phase === 'break'
                    ? 'bg-[#5E6AD2]/15 text-[#D0D6E0] border-[#5E6AD2]/35'
                    : 'bg-[#E3B341]/12 text-[#E3B341] border-[#E3B341]/35'
              }`}
            >
              {phase === 'break' ? (
                <Coffee className="w-3.5 h-3.5" />
              ) : phase === 'completed' ? (
                <Sparkles className="w-3.5 h-3.5" />
              ) : (
                <Target className="w-3.5 h-3.5" />
              )}
              {phaseLabel}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#141516] border border-[#23252A] text-[#8A8F98]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  runState === 'running'
                    ? 'bg-[#27A644] animate-pulse'
                    : runState === 'paused'
                      ? 'bg-[#E3B341]'
                      : 'bg-[#62666D]'
                }`}
              />
              {runStateLabel}
            </span>

            <span className="text-xs text-[#8A8F98] truncate max-w-[260px] sm:max-w-[360px]">
              {topic.trim() || 'Untitled study sprint'}
            </span>

            {ownerLabel && (
              <span
                data-testid="sprint-owner-badge"
                title="This timer is private to your account/device and never shared with others."
                className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#141516] border border-[#23252A] text-[#8A8F98]"
              >
                {ownerLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span
              data-testid="sprint-xp"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-[#141516] border border-[#23252A] font-timer tabular-nums font-medium text-[#D0D6E0]"
            >
              <Trophy className="w-3.5 h-3.5 text-[#E3B341]" />
              {xp} XP
            </span>
            <span
              data-testid="sprint-streak"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] bg-[#141516] border border-[#23252A] font-timer tabular-nums font-medium text-[#D0D6E0]"
            >
              <Flame className="w-3.5 h-3.5 text-[#F0B45C]" />
              {streak} streak
            </span>
            {onToggleMute && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={chimeMuted ? 'Unmute celebration chime' : 'Mute celebration chime'}
                title={chimeMuted ? 'Unmute chime' : 'Mute chime'}
                className="inline-flex items-center justify-center p-1.5 rounded-[7px] text-[#8A8F98] hover:text-[#F7F8F8] bg-[#141516] hover:bg-[#191A1B] border border-[#23252A] transition cursor-pointer"
              >
                {chimeMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={onResetTimer}
              data-testid="reset-demo-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-[11px] font-medium text-[#8A8F98] hover:text-[#F7F8F8] bg-[#141516] hover:bg-[#191A1B] border border-[#23252A] transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Timer
            </button>
          </div>
        </div>

        {/* Main Row: Countdown + Micro-goal + Controls */}
        <div className="grid lg:grid-cols-[auto_1fr_auto] gap-4 items-center">
          {/* Countdown Clock */}
          <div className="flex items-baseline gap-3">
            <div
              data-testid="sprint-clock"
              className={`font-timer tabular-nums text-4xl sm:text-5xl font-semibold tracking-tight leading-none ${
                phase === 'break'
                  ? 'text-[#D0D6E0]'
                  : phase === 'completed'
                    ? 'text-[#E3B341]'
                    : 'text-[#F7F8F8]'
              }`}
            >
              {formatClock(secondsLeft)}
            </div>
            <div className="text-[11px] text-[#8A8F98] leading-snug">
              <div className="font-medium text-[#D0D6E0] tabular-nums">
                {selectedFocusMinutes}m focus + {autoBreakMinutes}m break
              </div>
              <label className="mt-1 inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoStartBreak}
                  onChange={onToggleAutoBreak}
                  className="accent-[#5E6AD2] rounded"
                />
                <span>Auto-start breaks</span>
              </label>
            </div>
          </div>

          {/* 1-Line Micro-goal Input */}
          <div className="min-w-0">
            <label htmlFor="dock-micro-goal" className="block text-[10px] uppercase tracking-wider text-[#8A8F98] mb-1">
              Micro-goal (1 line)
            </label>
            <input
              id="dock-micro-goal"
              type="text"
              value={microGoal}
              onChange={(e) => onMicroGoalChange(e.target.value)}
              placeholder="Write 1 tiny concrete win for this block..."
              className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] focus:border-[#5E6AD2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-2 text-xs sm:text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
            />
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {phase === 'completed' ? (
              <Button variant="mint" size="sm" onClick={onStartNextBlock} data-testid="dock-next-block-btn">
                <Play className="w-3.5 h-3.5 fill-current" />
                Next Block
              </Button>
            ) : runState === 'running' ? (
              <Button variant="secondary" size="sm" onClick={onPause} data-testid="dock-pause-btn">
                <Pause className="w-3.5 h-3.5" />
                Pause
              </Button>
            ) : (
              <Button variant="mint" size="sm" onClick={onStart} data-testid="dock-start-btn">
                <Play className="w-3.5 h-3.5 fill-current" />
                {runState === 'paused' ? 'Resume' : 'Start'}
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={onAddFive}
              disabled={phase === 'completed'}
              data-testid="dock-add5-btn"
            >
              <Plus className="w-3.5 h-3.5" />
              +5m
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={onSkipBreak}
              disabled={phase !== 'break'}
              data-testid="dock-skip-break-btn"
            >
              <SkipForward className="w-3.5 h-3.5" />
              Skip Break
            </Button>

            {onStopQuit && phase === 'focus' && (runState === 'running' || runState === 'paused') && (
              <Button
                variant="secondary"
                size="sm"
                onClick={onStopQuit}
                data-testid="dock-stop-quit-btn"
              >
                <Square className="w-3 h-3" />
                Stop / Quit
              </Button>
            )}

            <Button
              variant="violet"
              size="sm"
              onClick={onDone}
              disabled={phase === 'completed'}
              data-testid="dock-done-btn"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Done
            </Button>
          </div>
        </div>

        {/* Dynamic Study Buddy Early-Quit Reaction Card */}
        {buddyReaction && buddyReaction.tier !== 'completed' && (
          <div
            data-testid="buddy-quit-card"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-[10px] px-4 py-3 border ${
              buddyReaction.tier === 'almost_there'
                ? 'bg-[#1D1810] border-[#FACC15]/50'
                : buddyReaction.tier === 'too_early'
                  ? 'bg-[#1F151A] border-[#F472B6]/45'
                  : 'bg-[#141821] border-[#3B82F6]/45'
            }`}
          >
            <div className="space-y-0.5 max-w-2xl">
              <p className="text-xs sm:text-sm font-medium text-[#F7F8F8] leading-relaxed">
                {buddyReaction.message}
              </p>
              <p className="text-[10px] font-mono text-[#8A8F98] tabular-nums">
                {buddyReaction.elapsedMinutes}m / {buddyReaction.totalMinutes}m done ({Math.round(buddyReaction.progress * 100)}%)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="mint" size="sm" onClick={onBuddyPrimary} data-testid="buddy-primary-btn">
                {buddyReaction.primaryButtonLabel}
              </Button>
              <Button variant="secondary" size="sm" onClick={onBuddySecondary} data-testid="buddy-secondary-btn">
                {buddyReaction.secondaryButtonLabel}
              </Button>
            </div>
          </div>
        )}

        {/* Full Party Celebration Banner + Floating +XP Pill */}
        {celebrationMinutes !== null && (
          <div
            data-testid="celebration-banner"
            className="relative flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-[#132219] border border-[#3ECF8E]/65 px-4 py-3.5 animate-celebrate-border"
          >
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-heading text-sm sm:text-base font-bold text-[#F7F8F8]">
                  🎉 {celebrationMinutes}/{celebrationMinutes} COMPLETE!
                </span>
                <span
                  data-testid="floating-xp-pill"
                  className="animate-xp-float inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#262116] border border-[#FACC15]/70 text-[#FACC15] font-mono text-[11px] font-bold"
                >
                  <Star className="w-3 h-3 fill-[#FACC15] text-[#FACC15]" />
                  +{celebrationMinutes} Mastery XP
                </span>
              </div>
              {buddyReaction?.tier === 'completed' && (
                <p className="text-xs sm:text-sm text-[#DCE7E0] leading-relaxed">
                  {buddyReaction.message}
                </p>
              )}
              <div className="h-1.5 w-48 max-w-full rounded-full bg-[#1C2A22] overflow-hidden mt-1">
                <div className="h-full w-full rounded-full bg-gradient-to-r from-[#3ECF8E] via-[#FACC15] to-[#3B82F6]" />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="mint" size="sm" onClick={onStartNextBlock} data-testid="celebration-next-btn">
                Start another block
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={onTakeFiveMinBreak ?? onStart}
                data-testid="celebration-break-btn"
              >
                Take a 5m break
              </Button>
            </div>
          </div>
        )}

        {/* Completion Prompt */}
        {phase === 'completed' && (
          <div
            data-testid="dock-completed-prompt"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-[#141516] border border-[#E3B341]/35 px-4 py-3"
          >
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-semibold text-[#F7F8F8]">
                Break complete! Ready for the next step?
              </p>
              <p className="text-[11px] text-[#8A8F98]">
                Jump straight into another {selectedFocusMinutes}m block or verify what stuck with a quick recall check.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="mint" size="sm" onClick={onStartNextBlock}>
                Start {selectedFocusMinutes}m Focus
              </Button>
              <Link href="/today">
                <Button variant="secondary" size="sm">
                  Recall Check
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
