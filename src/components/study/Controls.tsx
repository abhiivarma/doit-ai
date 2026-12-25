'use client';

import { Play, Pause, Coffee, CheckCircle2, LogOut, Maximize2, Minimize2, Mic, MicOff } from 'lucide-react';
import type { SessionLifecycleState } from '@/lib/contracts/entities';
import { Button } from '@/components/ui/Button';

export function StudyBottomControls({
  state,
  isFullscreen,
  autoMicEnabled,
  onToggleAutoMic,
  onStartOrResume,
  onPause,
  onBreak,
  onEndBreak,
  onFinishTopic,
  onToggleFullscreen,
  onExit,
}: {
  state: SessionLifecycleState;
  isFullscreen: boolean;
  autoMicEnabled: boolean;
  onToggleAutoMic: () => void;
  onStartOrResume: () => void;
  onPause: () => void;
  onBreak: () => void;
  onEndBreak: () => void;
  onFinishTopic: () => void;
  onToggleFullscreen: () => void;
  onExit: () => void;
}) {
  const isRunning = state === 'focusing' || state === 'checking';
  const isBreak = state === 'break';

  return (
    <div className="sticky bottom-0 z-20 w-full bg-[#0F1011]/95 backdrop-blur-md border-t border-[#23252A] px-3 py-2.5">
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isBreak ? (
            <Button variant="mint" onClick={onEndBreak}>
              <Play className="w-4 h-4" />
              End Break &amp; Resume
            </Button>
          ) : isRunning ? (
            <Button variant="secondary" onClick={onPause}>
              <Pause className="w-4 h-4" />
              Pause
            </Button>
          ) : (
            <Button variant="mint" onClick={onStartOrResume}>
              <Play className="w-4 h-4" />
              {state === 'ready' ? 'Start Studying' : 'Resume'}
            </Button>
          )}

          {!isBreak && (
            <Button variant="secondary" onClick={onBreak}>
              <Coffee className="w-4 h-4" />
              Break
            </Button>
          )}

          <Button
            variant={autoMicEnabled ? 'violet' : 'secondary'}
            onClick={onToggleAutoMic}
            title="Automated Hands-Free Mic — ask anything aloud without touching buttons"
          >
            {autoMicEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {autoMicEnabled ? 'Auto Mic: Always On' : 'Auto Mic: Off'}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Normal View' : 'Fullscreen'}</span>
          </Button>

          <Button variant="mint" onClick={onFinishTopic}>
            <CheckCircle2 className="w-4 h-4" />
            Finish Topic
          </Button>

          <Button variant="ghost" onClick={onExit}>
            <LogOut className="w-4 h-4" />
            Exit
          </Button>
        </div>
      </div>
    </div>
  );
}
