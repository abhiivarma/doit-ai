'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2, Loader2 } from 'lucide-react';
import type { StudyLanguage } from '@/lib/contracts/entities';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { speechQueue } from '@/features/miko/speechQueue';
import { Button } from '@/components/ui/Button';

export type VoiceState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted'
  | 'disabled'
  | 'unavailable';

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function VoiceRecorder({
  language,
  liveSarvamReady,
  autoSendOnSilence = false,
  autoStart = false,
  compact = false,
  label = 'Speak Answer',
  onTranscript,
  onStateChange,
}: {
  language: StudyLanguage;
  liveSarvamReady: boolean;
  autoSendOnSilence?: boolean;
  autoStart?: boolean;
  compact?: boolean;
  label?: string;
  onTranscript: (text: string, romanized?: string) => void;
  onStateChange?: (state: VoiceState) => void;
}) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [note, setNote] = useState<string>(
    autoSendOnSilence
      ? 'Click mic, ask aloud — auto-sends when you pause and MIKO replies by voice.'
      : 'Microphone ready. Audio is never recorded without pressing Speak.'
  );
  const [bars, setBars] = useState<number[]>([18, 22, 18, 26, 20, 24, 18]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const browserRecRef = useRef<SpeechRecLike | null>(null);
  const browserTranscriptRef = useRef<string>('');
  const onTranscriptRef = useRef(onTranscript);
  const onStateRef = useRef(onStateChange);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onStateRef.current = onStateChange;
  }, [onTranscript, onStateChange]);

  const updateState = useCallback((s: VoiceState) => {
    setVoiceState(s);
    onStateRef.current?.(s);
  }, []);

  const cleanupStreams = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (analyserCtxRef.current) {
      analyserCtxRef.current.close().catch(() => undefined);
      analyserCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (browserRecRef.current) {
      try {
        browserRecRef.current.stop();
      } catch {
        // ignore
      }
      browserRecRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupStreams();
      speechQueue.setUserRecording(false);
      updateState('idle');
    }
  }, [cleanupStreams, updateState]);

  const startRecording = useCallback(async () => {
    speechQueue.unlockAudio();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      updateState('unavailable');
      setNote('Microphone API unavailable here (requires localhost/HTTPS). Type your question instead.');
      return;
    }

    speechQueue.setUserRecording(true);
    browserTranscriptRef.current = '';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      streamRef.current = stream;
      chunksRef.current = [];

      // Parallel Web Speech fallback so offline Chrome or short speech also transcribes cleanly
      const WinSpeech =
        (window as unknown as { SpeechRecognition?: new () => SpeechRecLike }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecLike }).webkitSpeechRecognition;
      if (WinSpeech) {
        try {
          const rec = new WinSpeech();
          rec.lang = toSpeechRecognitionLang(language);
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (ev) => {
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i += 1) {
              parts.push(ev.results[i][0]?.transcript ?? '');
            }
            browserTranscriptRef.current = parts.join(' ').trim();
          };
          rec.onerror = () => undefined;
          rec.start();
          browserRecRef.current = rec;
        } catch {
          browserRecRef.current = null;
        }
      }

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = preferredTypes.find((m) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)
      );
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        cleanupStreams();
        speechQueue.setUserRecording(false);
        speechQueue.playTone('sent');

        const fallbackText = browserTranscriptRef.current.trim();
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });

        if (!liveSarvamReady) {
          if (fallbackText) {
            onTranscriptRef.current(fallbackText);
            updateState('idle');
            setNote('Captured via browser speech!');
          } else {
            updateState('idle');
            setNote('Practice Demo mode — type your response or set SARVAM_API_KEY for Sarvam Saaras STT.');
          }
          return;
        }

        if (blob.size < 400) {
          if (fallbackText) {
            onTranscriptRef.current(fallbackText);
          }
          updateState('idle');
          setNote(fallbackText ? 'Transcribed!' : 'No speech detected — tap Speak and ask aloud.');
          return;
        }

        updateState('processing');
        setNote('Listening finished — sending to Sarvam Saaras v4...');
        try {
          const fd = new FormData();
          fd.append('file', blob, 'speech.webm');
          fd.append('language', language);
          const res = await fetch('/api/speech/stt', { method: 'POST', body: fd });
          const json = (await res.json()) as {
            ok: boolean;
            data?: { transcript: string; romanizedTranscript?: string };
            error?: { message: string };
          };
          const transcript = json.data?.transcript?.trim() || fallbackText;
          if (json.ok && transcript) {
            onTranscriptRef.current(transcript, json.data?.romanizedTranscript);
            updateState('idle');
            setNote('Sent! MIKO is answering...');
          } else if (fallbackText) {
            onTranscriptRef.current(fallbackText);
            updateState('idle');
            setNote('Transcribed cleanly.');
          } else {
            updateState('idle');
            setNote(json.error?.message ?? 'Could not hear clearly — try speaking closer or type below.');
          }
        } catch {
          if (fallbackText) {
            onTranscriptRef.current(fallbackText);
            updateState('idle');
          } else {
            updateState('unavailable');
            setNote('Network unavailable for STT. Type below anytime.');
          }
        }
      };

      recorder.start(250);
      speechQueue.playTone('listening');
      updateState('listening');
      setNote(
        autoSendOnSilence
          ? 'Listening... ask your question (auto-sends when you finish).'
          : 'Listening... speak clearly, then tap Stop.'
      );

      // Real WebAudio AnalyserNode visualization + genuine Silence Auto-Send (VAD)
      try {
        const AudioCtx =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        analyserCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        let heardVoice = false;
        let lastVoiceAt = performance.now();
        const startedAt = lastVoiceAt;

        const loop = () => {
          if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
          analyser.getByteFrequencyData(dataArray);

          const nextBars = Array.from({ length: 7 }, (_, i) => {
            const val = dataArray[i * 2 + 1] ?? 0;
            return Math.max(16, Math.min(100, Math.round((val / 180) * 100)));
          });
          setBars(nextBars);

          const avg = nextBars.reduce((a, b) => a + b, 0) / nextBars.length;
          const now = performance.now();
          if (avg > 28) {
            heardVoice = true;
            lastVoiceAt = now;
          }

          if (autoSendOnSilence) {
            const silenceMs = now - lastVoiceAt;
            const totalMs = now - startedAt;
            if ((heardVoice && silenceMs > 1450) || totalMs > 18000) {
              stopRecording();
              return;
            }
          } else if (now - startedAt > 30000) {
            stopRecording();
            return;
          }

          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        // Basic mic capture continues even if AudioContext blocked
      }
    } catch {
      speechQueue.setUserRecording(false);
      cleanupStreams();
      updateState('disabled');
      setNote('Microphone blocked or no mic found — check browser site permissions or type below.');
    }
  }, [autoSendOnSilence, cleanupStreams, language, liveSarvamReady, stopRecording, updateState]);

  useEffect(() => {
    if (autoStart) {
      const id = setTimeout(() => {
        startRecording();
      }, 150);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [autoStart, startRecording]);

  useEffect(() => {
    return () => {
      cleanupStreams();
      speechQueue.setUserRecording(false);
    };
  }, [cleanupStreams]);

  const stateColor =
    voiceState === 'listening'
      ? '#27A644'
      : voiceState === 'processing'
        ? '#5E6AD2'
        : voiceState === 'disabled' || voiceState === 'unavailable'
          ? '#F85149'
          : '#62666D';

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        {voiceState === 'listening' ? (
          <Button variant="danger" size="sm" onClick={stopRecording}>
            <Square className="w-3.5 h-3.5" />
            Send Now
          </Button>
        ) : voiceState === 'processing' ? (
          <Button variant="secondary" size="sm" disabled>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Transcribing...
          </Button>
        ) : (
          <Button variant="violet" size="sm" onClick={startRecording} title={note}>
            <Mic className="w-3.5 h-3.5" />
            {label}
          </Button>
        )}
        {voiceState === 'listening' && (
          <div className="flex items-end gap-0.5 h-5 px-1.5 rounded bg-[#08090A] border border-[#23252A]">
            {bars.map((h, i) => (
              <span
                key={i}
                className="w-1 rounded-full transition-all duration-75"
                style={{ height: `${Math.max(18, h)}%`, backgroundColor: stateColor }}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-end gap-1 h-7 px-2 rounded-[7px] bg-[#08090A] border border-[#23252A]">
            {bars.map((h, i) => (
              <span
                key={i}
                className="w-1 rounded-full transition-all duration-75"
                style={{
                  height: voiceState === 'listening' ? `${Math.max(18, h)}%` : '28%',
                  backgroundColor: stateColor,
                }}
              />
            ))}
          </div>
          <div>
            <p className="text-xs font-semibold text-[#F7F8F8] uppercase tracking-wider">
              Voice State: <span style={{ color: stateColor }}>{voiceState}</span>
            </p>
            <p className="text-xs text-[#8A8F98]">{note}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {voiceState === 'listening' ? (
            <Button variant="danger" size="sm" onClick={stopRecording}>
              <Square className="w-3.5 h-3.5" />
              Stop &amp; Send
            </Button>
          ) : voiceState === 'processing' ? (
            <Button variant="secondary" size="sm" disabled>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Processing...
            </Button>
          ) : (
            <Button variant="violet" size="sm" onClick={startRecording}>
              <Mic className="w-3.5 h-3.5" />
              {label}
            </Button>
          )}
          {!liveSarvamReady && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#8A8F98] px-2 py-1 rounded bg-[#141516] border border-[#23252A]">
              <Volume2 className="w-3 h-3" />
              Browser Mic Fallback
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
