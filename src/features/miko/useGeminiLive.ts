'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  arrayBufferToBase64,
  base64ToInt16Pcm,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16PcmToFloat32,
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
} from './geminiLiveUtils';
import { formatMediaError } from '@/components/game/roomAvUtils';

export type GeminiLiveMode = 'study_partner' | 'translate';
export type GeminiLiveStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unconfigured'
  | 'error';

export interface GeminiTranscriptItem {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
}

export interface UseGeminiLiveOptions {
  mode: GeminiLiveMode;
  sourceLang: string;
  targetLang: string;
  voiceName?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Aoede';
  roomTopic?: string;
  speakTranslation?: boolean;
  /** When true, microphone audio is only streamed while PTT / Summon is held active. */
  pttOnly?: boolean;
  pttActive?: boolean;
}

export function useGeminiLive(options: UseGeminiLiveOptions) {
  const [status, setStatus] = useState<GeminiLiveStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<GeminiTranscriptItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef<number>(0);
  const resumeHandleRef = useRef<string | null>(null);
  const lastSendAtRef = useRef<number>(0);
  const manualDisconnectRef = useRef<boolean>(false);

  const mutedRef = useRef(muted);
  const pttOnlyRef = useRef(Boolean(options.pttOnly));
  const pttActiveRef = useRef(Boolean(options.pttActive));

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    pttOnlyRef.current = Boolean(options.pttOnly);
    pttActiveRef.current = Boolean(options.pttActive);
  }, [options.pttOnly, options.pttActive]);

  const appendTranscript = useCallback((role: GeminiTranscriptItem['role'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && role !== 'system' && Date.now() - Number(last.id.split('-')[1] || 0) < 3500) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text} ${clean}`.replace(/\s+/g, ' ').trim(),
        };
        return updated;
      }
      return [
        ...prev.slice(-49),
        {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          text: clean,
          timestamp: new Date().toISOString(),
        },
      ];
    });
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already ended
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextPlayTimeRef.current = 0;
    }
    setIsAiSpeaking(false);
  }, []);

  const teardownAudio = useCallback(() => {
    stopPlaybackQueue();
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceNodeRef.current = null;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      micStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    setIsUserSpeaking(false);
  }, [stopPlaybackQueue]);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    teardownAudio();
    setStatus((cur) => (cur === 'unconfigured' ? 'unconfigured' : 'idle'));
  }, [teardownAudio]);

  const playPcm24k = useCallback((base64Data: string) => {
    const outCtx = outputCtxRef.current;
    if (!outCtx || outCtx.state === 'closed') return;
    if (outCtx.state === 'suspended') {
      void outCtx.resume().catch(() => undefined);
    }

    const int16 = base64ToInt16Pcm(base64Data);
    if (int16.length === 0) return;
    const float32 = int16PcmToFloat32(int16);
    const buffer = outCtx.createBuffer(1, float32.length, LIVE_OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(float32);

    const src = outCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startAt = Math.max(now, nextPlayTimeRef.current);
    nextPlayTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(src);
    setIsAiSpeaking(true);

    if (lastSendAtRef.current > 0) {
      setLatencyMs(Math.max(10, Math.round(performance.now() - lastSendAtRef.current)));
      lastSendAtRef.current = 0;
    }

    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0) {
        setIsAiSpeaking(false);
      }
    };
    src.start(startAt);
  }, []);

  const connect = useCallback(async () => {
    disconnect();
    manualDisconnectRef.current = false;
    setErrorMessage(null);
    setSetupMessage(null);
    setStatus('connecting');

    // 1. Request short-lived ephemeral token from our server (raw GEMINI_API_KEY never leaves server!)
    let sessionData: {
      configured?: boolean;
      wsUrl?: string;
      model?: string;
      message?: string;
      responseModalities?: string[];
    };
    try {
      const res = await fetch('/api/gemini/live-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: options.mode,
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
          voiceName: options.voiceName ?? 'Kore',
          roomTopic: options.roomTopic,
          speakTranslation: options.speakTranslation ?? true,
          ...(resumeHandleRef.current ? { resumeHandle: resumeHandleRef.current } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: typeof sessionData;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setStatus('error');
        setErrorMessage(json.error?.message ?? 'Could not initialize Gemini Live session.');
        return;
      }
      sessionData = json.data;
    } catch {
      setStatus('error');
      setErrorMessage('Network error contacting /api/gemini/live-session.');
      return;
    }

    if (!sessionData.configured || !sessionData.wsUrl) {
      setStatus('unconfigured');
      setSetupMessage(
        sessionData.message ??
          'GEMINI_API_KEY is not set on the server yet. Add it to .env.local or Vercel environment variables.'
      );
      return;
    }

    // 2. Capture microphone audio (must be triggered by explicit user click)
    let stream: MediaStream;
    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setStatus('error');
        setErrorMessage(formatMediaError(new Error('Insecure'), 'mic'));
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: { ideal: LIVE_INPUT_SAMPLE_RATE },
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      setStatus('error');
      setErrorMessage(formatMediaError(err, 'mic'));
      return;
    }

    micStreamRef.current = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      teardownAudio();
      setStatus('error');
      setErrorMessage('Web Audio API is unavailable in this browser.');
      return;
    }

    const inCtx = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
    const outCtx = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
    inputCtxRef.current = inCtx;
    outputCtxRef.current = outCtx;
    await inCtx.resume().catch(() => undefined);
    await outCtx.resume().catch(() => undefined);
    nextPlayTimeRef.current = outCtx.currentTime;

    // 3. Open constrained WebSocket using ephemeral token
    const ws = new WebSocket(sessionData.wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('connected');
      appendTranscript(
        'system',
        options.mode === 'translate'
          ? `Live Translation active (${options.sourceLang} → ${options.targetLang}).`
          : 'Live AI Study Partner connected (16 kHz in / 24 kHz out).'
      );

      // Start streaming 16kHz Int16 PCM microphone chunks
      const source = inCtx.createMediaStreamSource(stream);
      const processor = inCtx.createScriptProcessor(4096, 1, 1);
      sourceNodeRef.current = source;
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const shouldSend = !mutedRef.current && (!pttOnlyRef.current || pttActiveRef.current);
        if (!shouldSend) {
          setIsUserSpeaking(false);
          return;
        }
        const raw = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < raw.length; i += 1) sumSq += raw[i] * raw[i];
        const rms = Math.sqrt(sumSq / raw.length);
        setIsUserSpeaking(rms > 0.025);

        const resampled = downsampleFloat32(raw, inCtx.sampleRate, LIVE_INPUT_SAMPLE_RATE);
        const pcm16 = float32ToInt16Pcm(resampled);
        const base64 = arrayBufferToBase64(pcm16.buffer);

        if (rms > 0.03) {
          lastSendAtRef.current = performance.now();
        }
        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: `audio/pcm;rate=${LIVE_INPUT_SAMPLE_RATE}`,
                data: base64,
              },
            },
          })
        );
      };

      source.connect(processor);
      processor.connect(inCtx.destination);
    };

    ws.onmessage = async (ev) => {
      try {
        const text = ev.data instanceof Blob ? await ev.data.text() : String(ev.data);
        const msg = JSON.parse(text) as {
          sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
          serverContent?: {
            interrupted?: boolean;
            turnComplete?: boolean;
            inputTranscription?: { text?: string };
            outputTranscription?: { text?: string };
            modelTurn?: {
              parts?: Array<{
                text?: string;
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          };
        };

        if (msg.sessionResumptionUpdate?.newHandle) {
          resumeHandleRef.current = msg.sessionResumptionUpdate.newHandle;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          stopPlaybackQueue();
        }
        if (sc.inputTranscription?.text) {
          appendTranscript('user', sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text) {
          appendTranscript('assistant', sc.outputTranscription.text);
        }
        if (sc.modelTurn?.parts) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData?.data && part.inlineData.mimeType?.includes('audio/pcm')) {
              playPcm24k(part.inlineData.data);
            } else if (part.text) {
              appendTranscript('assistant', part.text);
            }
          }
        }
      } catch {
        // ignore malformed frame gracefully
      }
    };

    ws.onerror = () => {
      setErrorMessage('Gemini Live WebSocket error. Check API key tier, model ID, and network connection.');
    };

    ws.onclose = () => {
      wsRef.current = null;
      teardownAudio();
      if (!manualDisconnectRef.current) {
        setStatus('error');
        setErrorMessage('Live session disconnected. Click Connect to resume.');
      }
    };
  }, [
    appendTranscript,
    disconnect,
    options.mode,
    options.roomTopic,
    options.sourceLang,
    options.speakTranslation,
    options.targetLang,
    options.voiceName,
    playPcm24k,
    stopPlaybackQueue,
    teardownAudio,
  ]);

  const interrupt = useCallback(() => {
    stopPlaybackQueue();
  }, [stopPlaybackQueue]);

  const sendTextPrompt = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      lastSendAtRef.current = performance.now();
      appendTranscript('user', clean);
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: clean }] }],
            turnComplete: true,
          },
        })
      );
    },
    [appendTranscript]
  );

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    status,
    muted,
    isAiSpeaking,
    isUserSpeaking,
    latencyMs,
    errorMessage,
    setupMessage,
    transcripts,
    connect,
    disconnect,
    toggleMute: () => setMuted((m) => !m),
    interrupt,
    sendTextPrompt,
    clearTranscripts: () => setTranscripts([]),
  };
}
