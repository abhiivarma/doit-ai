'use client';

import { useEffect, useRef, useState } from 'react';
import { Phone, PhoneOff, Mic, MicOff, Volume2, Hand } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SARVAM_ROOM_VOICES } from '@/components/game/RoomVideoStage';
import { speechQueue } from '@/features/miko/speechQueue';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { sfx } from '@/features/miko/sfx';

interface SpeechRecEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const DEFAULT_BARS = [16, 26, 40, 28, 48, 36, 56, 36, 48, 28, 40, 26, 16];

export function MikoVoiceCallPanel({
  mikoName = 'MIKO',
  language = 'en-IN',
  selectedVoice = 'priya',
  callActive,
  mutedMic,
  mikoSpeaking,
  mikoThinking,
  lastHeardLine,
  lastMikoLine,
  onToggleCall,
  onToggleMicMute,
  onInterrupt,
  onSelectVoice,
  onSpokenTurn,
}: {
  mikoName?: string;
  language?: string;
  selectedVoice?: string;
  callActive: boolean;
  mutedMic: boolean;
  mikoSpeaking: boolean;
  mikoThinking: boolean;
  lastHeardLine: string | null;
  lastMikoLine: string | null;
  onToggleCall: (next: boolean) => void;
  onToggleMicMute: () => void;
  onInterrupt: () => void;
  onSelectVoice: (voiceId: string) => void;
  onSpokenTurn: (utterance: string) => void;
}) {
  const [callSeconds, setCallSeconds] = useState(0);
  const [bars, setBars] = useState<number[]>(DEFAULT_BARS);
  const [interimHeard, setInterimHeard] = useState<string | null>(null);
  const [callNote, setCallNote] = useState<string>(
    'Start a live voice call to talk naturally back-and-forth with MIKO without typing or pressing send.'
  );

  const onSpokenTurnRef = useRef(onSpokenTurn);
  const onToggleCallRef = useRef(onToggleCall);
  const mikoSpeakingRef = useRef(mikoSpeaking);
  const wasMikoSpeakingRef = useRef(mikoSpeaking);
  const mutedMicRef = useRef(mutedMic);
  const echoCooldownUntilRef = useRef(0);
  const lastCommittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    onSpokenTurnRef.current = onSpokenTurn;
    onToggleCallRef.current = onToggleCall;
    mikoSpeakingRef.current = mikoSpeaking;
    mutedMicRef.current = mutedMic;
  }, [onSpokenTurn, onToggleCall, mikoSpeaking, mutedMic]);

  useEffect(() => {
    if (wasMikoSpeakingRef.current && !mikoSpeaking) {
      echoCooldownUntilRef.current = Date.now() + 1100;
    }
    wasMikoSpeakingRef.current = mikoSpeaking;
  }, [mikoSpeaking]);

  useEffect(() => {
    if (!callActive || mutedMic || mikoSpeaking || mikoThinking) {
      queueMicrotask(() => setInterimHeard(null));
    }
  }, [callActive, mutedMic, mikoSpeaking, mikoThinking]);

  // Call duration timer
  useEffect(() => {
    if (!callActive) {
      queueMicrotask(() => setCallSeconds(0));
      return;
    }
    const id = setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [callActive]);

  // Live microphone audio meter kept open for the duration of the call (preserves browser AEC)
  useEffect(() => {
    if (!callActive) {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let ctx: AudioContext | null = null;
    let rafId = 0;
    let lastBarAt = 0;

    async function startMeter() {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => undefined);
        }
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 32;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = (now: number) => {
          if (cancelled) return;
          if (now - lastBarAt >= 75) {
            lastBarAt = now;
            analyser.getByteFrequencyData(data);
            if (mikoSpeakingRef.current) {
              const t = Date.now() / 160;
              setBars(DEFAULT_BARS.map((base, idx) => Math.round(base + Math.sin(t + idx * 0.7) * 28 + 14)));
            } else if (mutedMicRef.current) {
              setBars(DEFAULT_BARS.map(() => 10));
            } else {
              const avg = data.slice(0, 12).reduce((acc, v) => acc + v, 0) / 12;
              const scaled = Math.min(88, Math.max(12, Math.round((avg / 140) * 90)));
              setBars(DEFAULT_BARS.map((b, i) => Math.max(12, Math.min(92, Math.round((scaled + b * 0.35) * (0.7 + ((i % 4) * 0.12)))))));
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        // Keep clean static waveform without crashing if mic stream is blocked or headless
      }
    }

    void startMeter();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (ctx) ctx.close().catch(() => undefined);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    };
  }, [callActive]);

  // Continuous live conversation SpeechRecognition loop (auto-commits on final OR pause)
  useEffect(() => {
    if (!callActive || mutedMic || mikoSpeaking || mikoThinking) {
      return;
    }

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecLike }).webkitSpeechRecognition;

    if (!SpeechCtor) {
      queueMicrotask(() => {
        setCallNote('Live call speech recognition requires Chrome or Edge — you can still click Ask by Voice below.');
      });
      return;
    }

    let cancelled = false;
    let rec: SpeechRecLike | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingInterimText = '';
    let errorRetries = 0;

    const emitTurn = (raw: string) => {
      const clean = raw.trim();
      pendingInterimText = '';
      setInterimHeard(null);
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      if (!clean || clean.length < 3) return;
      const now = Date.now();
      if (now < echoCooldownUntilRef.current || speechQueue.isSpeakingOrCoolingDown(1100)) return;
      if (
        lastCommittedRef.current.text.toLowerCase() === clean.toLowerCase() &&
        now - lastCommittedRef.current.at < 2000
      ) {
        return;
      }
      lastCommittedRef.current = { text: clean, at: now };
      onSpokenTurnRef.current(clean);
    };

    const startRec = () => {
      if (cancelled) return;
      try {
        rec = new SpeechCtor();
        rec.lang = toSpeechRecognitionLang(language);
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          errorRetries = 0;
          if (cancelled || speechQueue.isSpeakingOrCoolingDown(1100) || Date.now() < echoCooldownUntilRef.current) return;
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const text = res[0]?.transcript?.trim() ?? '';
            if (!text) continue;
            setInterimHeard(text);
            pendingInterimText = text;

            if (silenceTimer) clearTimeout(silenceTimer);

            if (res.isFinal) {
              emitTurn(text);
            } else if (text.split(/\s+/).filter(Boolean).length >= 2) {
              // Fast turn detection after 1.15s pause so voice call flows naturally without waiting
              silenceTimer = setTimeout(() => {
                if (!cancelled && pendingInterimText) {
                  emitTurn(pendingInterimText);
                }
              }, 1150);
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            cancelled = true;
            setCallNote('Microphone access blocked — allow Chrome microphone permission to talk live on the call.');
            onToggleCallRef.current(false);
            return;
          }
          if (ev.error === 'audio-capture' || ev.error === 'network' || ev.error === 'aborted') {
            errorRetries += 1;
            if (errorRetries >= 3) {
              cancelled = true;
              setCallNote('Microphone capture or speech service unavailable — check mic connection or type below.');
            }
          }
        };

        rec.onend = () => {
          if (!cancelled) {
            restartTimer = setTimeout(startRec, 260);
          }
        };

        rec.start();
        setCallNote('Call live — just talk naturally like a normal phone call.');
      } catch {
        setCallNote('Could not initialize speech call stream in this browser.');
      }
    };

    startRec();

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (silenceTimer) clearTimeout(silenceTimer);
      if (rec) {
        try {
          rec.onend = null;
          rec.onerror = null;
          rec.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [callActive, language, mikoSpeaking, mikoThinking, mutedMic]);

  const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
  const secs = String(callSeconds % 60).padStart(2, '0');

  const statusText = !callActive
    ? 'Call Idle'
    : mikoSpeaking
      ? `${mikoName} Speaking`
      : mikoThinking
        ? `${mikoName} Thinking...`
        : mutedMic
          ? 'Mic Muted'
          : 'Listening Live';

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${
              callActive
                ? 'bg-[#27A644]/15 border-[#27A644]/40 text-[#27A644]'
                : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
            }`}
          >
            <Phone className={`w-4 h-4 ${callActive ? 'animate-pulse' : ''}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-[#F7F8F8]">
                {callActive ? `Live Voice Call with ${mikoName}` : `Direct Voice Call with ${mikoName}`}
              </span>
              {callActive && (
                <span className="font-timer text-[11px] px-2 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[#27A644] tabular-nums">
                  {mins}:{secs}
                </span>
              )}
              <span className="text-[11px] text-[#8A8F98]">• {statusText}</span>
            </div>
            <p className="text-xs text-[#8A8F98] truncate mt-0.5">{callNote}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8A8F98]">
            <Volume2 className="w-3.5 h-3.5 text-[#D0D6E0]" />
            <select
              aria-label="Select Sarvam call voice"
              value={selectedVoice}
              onChange={(e) => {
                speechQueue.unlockAudio();
                sfx.play('click');
                onSelectVoice(e.target.value);
              }}
              className="rounded-[7px] bg-[#141516] border border-[#23252A] px-2 py-1.5 text-[11px] text-[#F7F8F8] hover:border-[#34343A]"
            >
              {SARVAM_ROOM_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          {!callActive ? (
            <Button
              variant="mint"
              size="sm"
              onClick={() => {
                speechQueue.unlockAudio();
                sfx.play('start');
                setCallSeconds(0);
                onToggleCall(true);
              }}
            >
              <Phone className="w-3.5 h-3.5" />
              Start Voice Call
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  sfx.play('click');
                  onToggleMicMute();
                }}
              >
                {mutedMic ? <MicOff className="w-3.5 h-3.5 text-[#F85149]" /> : <Mic className="w-3.5 h-3.5 text-[#27A644]" />}
                {mutedMic ? 'Unmute Mic' : 'Mute Mic'}
              </Button>

              {(mikoSpeaking || mikoThinking) && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    speechQueue.unlockAudio();
                    sfx.play('click');
                    onInterrupt();
                  }}
                >
                  <Hand className="w-3.5 h-3.5" />
                  Interrupt
                </Button>
              )}

              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  sfx.play('pause');
                  onToggleCall(false);
                }}
              >
                <PhoneOff className="w-3.5 h-3.5" />
                End Call
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Live Audio Waveform + Natural Spoken Captions */}
      {(callActive || lastHeardLine || lastMikoLine) && (
        <div className="rounded-[9px] bg-[#141516] border border-[#23252A] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-end gap-1 h-7 shrink-0" aria-hidden>
            {bars.map((h, i) => (
              <span
                key={i}
                className="w-1 rounded-full transition-all duration-100"
                style={{
                  height: `${callActive ? Math.max(20, h) : 22}%`,
                  backgroundColor: mikoSpeaking
                    ? '#5E6AD2'
                    : callActive && !mutedMic
                      ? '#27A644'
                      : '#34343A',
                }}
              />
            ))}
          </div>

          <div className="flex-1 min-w-0 space-y-0.5 text-xs">
            {(interimHeard || lastHeardLine) && (
              <p className="text-[#8A8F98] truncate">
                <span className="font-medium text-[#D0D6E0]">You:</span>{' '}
                {interimHeard ? <span className="italic">{interimHeard}...</span> : lastHeardLine}
              </p>
            )}
            {lastMikoLine && (
              <p className="text-[#F7F8F8] truncate">
                <span className="font-medium text-[#5E6AD2]">{mikoName}:</span> {lastMikoLine}
              </p>
            )}
            {!interimHeard && !lastHeardLine && !lastMikoLine && callActive && (
              <p className="text-[#8A8F98]">Go ahead — say what you are studying or ask anything aloud.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
