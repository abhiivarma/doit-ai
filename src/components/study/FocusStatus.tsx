'use client';

import { Camera, CameraOff, Mic, MicOff, Wifi, WifiOff, Cpu } from 'lucide-react';
import type { AppMode, VisionObservationState } from '@/lib/contracts/entities';

const VISION_WORDS: Record<VisionObservationState, string> = {
  camera_off: 'Camera Off',
  calibrating: 'Calibrating',
  screen_likely: 'On Screen',
  book_likely: 'Book Study',
  possible_writing: 'Writing Notes',
  phone_visible: 'Phone Suspected',
  away: 'Away',
  uncertain: 'Uncertain',
};

export function FocusStatusBar({
  vision,
  micState,
  online,
  mode,
  mikoName = 'MIKO',
}: {
  vision: VisionObservationState;
  micState: 'off' | 'ready' | 'listening' | 'wake' | 'denied';
  online: boolean;
  mode: AppMode;
  mikoName?: string;
}) {
  const camOn = vision !== 'camera_off';
  const camAlert = vision === 'away' || vision === 'phone_visible';

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
          !camOn
            ? 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
            : camAlert
              ? 'bg-[#F85149]/12 border-[#F85149]/35 text-[#FF7B72]'
              : 'bg-[#238636]/18 border-[#3FB950]/40 text-[#3FB950]'
        }`}
      >
        {camOn ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
        <span>{VISION_WORDS[vision]}</span>
      </span>

      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
          micState === 'listening' || micState === 'wake'
            ? 'bg-[#238636]/18 border-[#3FB950]/40 text-[#3FB950]'
            : micState === 'denied'
              ? 'bg-[#F85149]/12 border-[#F85149]/35 text-[#FF7B72]'
              : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
        }`}
      >
        {micState === 'off' || micState === 'denied' ? (
          <MicOff className="w-3.5 h-3.5" />
        ) : (
          <Mic className="w-3.5 h-3.5" />
        )}
        <span>
          Mic:{' '}
          {micState === 'listening'
            ? 'Listening'
            : micState === 'wake'
              ? `Always-On ("Hey ${mikoName}")`
              : micState === 'ready'
                ? 'Ready'
                : micState === 'denied'
                  ? 'Disabled'
                  : 'Off'}
        </span>
      </span>

      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
          online
            ? 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
            : 'bg-[#D29922]/15 border-[#D29922]/40 text-[#F0B45C]'
        }`}
      >
        {online ? <Wifi className="w-3.5 h-3.5 text-[#3FB950]" /> : <WifiOff className="w-3.5 h-3.5" />}
        <span>{online ? 'Online' : 'Offline'}</span>
      </span>

      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
          mode === 'live_sarvam'
            ? 'bg-[#238636]/20 border-[#3FB950]/40 text-[#3FB950]'
            : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
        }`}
      >
        <Cpu className="w-3.5 h-3.5" />
        <span>{mode === 'live_sarvam' ? 'Live Sarvam' : 'Practice Demo'}</span>
      </span>
    </div>
  );
}
