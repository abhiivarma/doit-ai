'use client';

import { useState } from 'react';
import {
  AudioLines,
  Languages,
  Mic,
  MicOff,
  PhoneOff,
  Square,
  Volume2,
  AlertTriangle,
  Sparkles,
  Radio,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useGeminiLive, type GeminiLiveMode } from '@/features/miko/useGeminiLive';

const LANGUAGES = [
  'English',
  'Telugu',
  'Hindi',
  'Tamil',
  'Kannada',
  'Malayalam',
  'Spanish',
  'French',
  'Japanese',
] as const;

export function GeminiLivePanel({
  roomTopic,
  selfAlias,
  mikoName = 'MIKO',
}: {
  roomTopic?: string;
  selfAlias: string;
  mikoName?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<GeminiLiveMode>('study_partner');
  const [sourceLang, setSourceLang] = useState<string>('English');
  const [targetLang, setTargetLang] = useState<string>('Telugu');
  const [speakTranslation, setSpeakTranslation] = useState(true);
  const [pttOnly, setPttOnly] = useState(true);
  const [pttActive, setPttActive] = useState(false);

  const live = useGeminiLive({
    mode,
    sourceLang,
    targetLang,
    roomTopic,
    speakTranslation,
    pttOnly: mode === 'study_partner' && pttOnly,
    pttActive,
  });

  const isConnected = live.status === 'connected';

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] overflow-hidden">
      {/* Compact Header Toggle */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#141516] transition cursor-pointer"
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#F7F8F8]">
          <AudioLines className="w-3.5 h-3.5 text-[#5E6AD2]" />
          Gemini Live AI &amp; Live Translation
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#94A3B8]">
            16kHz ↔ 24kHz
          </span>
        </span>
        <span className="inline-flex items-center gap-2 text-[11px] font-mono">
          {isConnected && (
            <span className="text-[#3FB950] inline-flex items-center gap-1">
              <Radio className="w-3 h-3 animate-pulse" />
              Live{live.latencyMs ? ` • ${live.latencyMs}ms` : ''}
            </span>
          )}
          <span className="text-[#8A8F98]">{expanded ? 'Hide' : 'Open'}</span>
        </span>
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-[#23252A] space-y-3">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-[8px] bg-[#08090A] border border-[#23252A] p-0.5">
              <button
                type="button"
                onClick={() => {
                  if (isConnected) live.disconnect();
                  setMode('study_partner');
                }}
                className={`px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                  mode === 'study_partner'
                    ? 'bg-[#5E6AD2]/25 text-[#F7F8F8]'
                    : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Live AI Partner
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isConnected) live.disconnect();
                  setMode('translate');
                }}
                className={`px-2.5 py-1 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                  mode === 'translate'
                    ? 'bg-[#27A644]/25 text-[#F7F8F8]'
                    : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                }`}
              >
                <Languages className="w-3 h-3" />
                Live Translation
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isConnected ? (
                <Button
                  size="sm"
                  variant="mint"
                  disabled={live.status === 'connecting'}
                  onClick={() => void live.connect()}
                >
                  <AudioLines className="w-3.5 h-3.5" />
                  {live.status === 'connecting' ? 'Connecting…' : 'Start Live Session'}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant={live.muted ? 'secondary' : 'mint'}
                    onClick={live.toggleMute}
                  >
                    {live.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    {live.muted ? 'Unmute' : 'Mute'}
                  </Button>
                  {live.isAiSpeaking && (
                    <Button size="sm" variant="secondary" onClick={live.interrupt}>
                      <Square className="w-3 h-3" />
                      Interrupt
                    </Button>
                  )}
                  <Button size="sm" variant="danger" onClick={live.disconnect}>
                    <PhoneOff className="w-3.5 h-3.5" />
                    End
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Mode-Specific Controls */}
          {mode === 'study_partner' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pttOnly}
                  onChange={(e) => setPttOnly(e.target.checked)}
                  className="accent-[#3FB950]"
                />
                <span>Study Room PTT / Summon {mikoName} (prevents accidental triggers during peer chat)</span>
              </label>
              {isConnected && pttOnly && (
                <button
                  type="button"
                  onPointerDown={() => setPttActive(true)}
                  onPointerUp={() => setPttActive(false)}
                  onPointerLeave={() => setPttActive(false)}
                  onPointerCancel={() => setPttActive(false)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer select-none ${
                    pttActive
                      ? 'bg-[#3FB950] text-[#08090A] border-[#3FB950]'
                      : 'bg-[#141516] text-[#D0D6E0] border-[#23252A] hover:border-[#3FB950]'
                  }`}
                >
                  {pttActive ? `${selfAlias} speaking to ${mikoName}…` : `Hold to talk to ${mikoName}`}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#D0D6E0]">
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[#8A8F98]">From</span>
                <select
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  className="rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </label>
              <span className="text-[#62666D]">→</span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[#8A8F98]">To</span>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#94A3B8] cursor-pointer ml-auto">
                <input
                  type="checkbox"
                  checked={speakTranslation}
                  onChange={(e) => setSpeakTranslation(e.target.checked)}
                  className="accent-[#3FB950]"
                />
                <Volume2 className="w-3.5 h-3.5" />
                Speak translation aloud
              </label>
            </div>
          )}

          {/* Setup / Unconfigured Banner */}
          {live.status === 'unconfigured' && live.setupMessage && (
            <div className="rounded-[8px] bg-[#E3B341]/10 border border-[#E3B341]/40 px-3 py-2 text-xs text-[#FDE68A] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#E3B341] shrink-0 mt-0.5" />
              <span>{live.setupMessage}</span>
            </div>
          )}

          {/* Error Banner */}
          {live.errorMessage && (
            <div
              role="alert"
              className="rounded-[8px] bg-[#FF7B72]/10 border border-[#FF7B72]/40 px-3 py-2 text-xs text-[#FFB4AE] flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-[#FF7B72] shrink-0 mt-0.5" />
              <span>{live.errorMessage}</span>
            </div>
          )}

          {/* Room Speaker Indicator */}
          {isConnected && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
              <span className={live.isUserSpeaking ? 'text-[#3FB950] font-medium' : ''}>
                {live.isUserSpeaking ? `🎤 ${selfAlias} speaking to ${mikoName}` : `Mic ready (${selfAlias})`}
              </span>
              <span>•</span>
              <span className={live.isAiSpeaking ? 'text-[#9AA5F6] font-medium' : ''}>
                {live.isAiSpeaking ? `🔊 ${mikoName} speaking (click Interrupt to barge in)` : `${mikoName} idle`}
              </span>
            </div>
          )}

          {/* Rolling Live Transcript */}
          <div className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-2.5 max-h-[160px] overflow-y-auto space-y-1.5 text-xs">
            {live.transcripts.length === 0 ? (
              <p className="text-[#62666D]">
                {mode === 'translate'
                  ? `Streaming ${sourceLang} → ${targetLang} transcripts will appear here.`
                  : `Live conversation transcripts with ${mikoName} will appear here.`}
              </p>
            ) : (
              live.transcripts.map((t) => (
                <p
                  key={t.id}
                  className={
                    t.role === 'system'
                      ? 'text-[10px] text-[#62666D] font-mono'
                      : t.role === 'user'
                        ? 'text-[#E2E8F0]'
                        : 'text-[#3FB950]'
                  }
                >
                  {t.role !== 'system' && (
                    <strong className="mr-1.5">
                      {t.role === 'user' ? selfAlias : mikoName}:
                    </strong>
                  )}
                  {t.text}
                </p>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
