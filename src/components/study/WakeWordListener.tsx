'use client';

import { useEffect, useRef, useState } from 'react';
import { speechQueue } from '@/features/miko/speechQueue';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { detectConversationalCheck, detectWakePhrase } from '@/features/miko/wakeWord';

interface SpeechRecEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function useWakeWordListener({
  enabled,
  suspended,
  directListen = false,
  mikoName,
  language,
  onWake,
  onUnsupported,
}: {
  enabled: boolean;
  suspended: boolean;
  /** When true (Automated Hands-Free Mic), natural spoken questions trigger automatically without requiring the wake word. */
  directListen?: boolean;
  mikoName: string;
  language: string;
  onWake: (payload: { trailingQuery: string; isAgreementCheck: boolean; rawHeard: string }) => void;
  onUnsupported?: (msg: string) => void;
}) {
  const [status, setStatus] = useState<'off' | 'listening' | 'awaiting_question' | 'unsupported'>('off');
  const [lastHeard, setLastHeard] = useState<string | null>(null);

  const onWakeRef = useRef(onWake);
  const onUnsupportedRef = useRef(onUnsupported);
  const mikoNameRef = useRef(mikoName);
  const directListenRef = useRef(directListen);
  const cooldownUntilRef = useRef(0);
  const awaitingQuestionUntilRef = useRef(0);
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  useEffect(() => {
    onWakeRef.current = onWake;
    onUnsupportedRef.current = onUnsupported;
    mikoNameRef.current = mikoName;
    directListenRef.current = directListen;
  }, [onWake, onUnsupported, mikoName, directListen]);

  // Reset the 9s awaiting-question window once MIKO finishes speaking the acknowledgment
  useEffect(() => {
    return speechQueue.subscribeSpeaking((speaking) => {
      if (!speaking && awaitingQuestionUntilRef.current > 0) {
        awaitingQuestionUntilRef.current = Date.now() + 9000;
      }
    });
  }, []);

  useEffect(() => {
    if (!enabled || suspended) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      let inactiveCleaned = false;
      queueMicrotask(() => {
        if (!inactiveCleaned) setStatus('off');
      });
      return () => {
        inactiveCleaned = true;
      };
    }

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecInstance }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecInstance }).webkitSpeechRecognition;

    if (!SpeechCtor) {
      queueMicrotask(() => {
        setStatus('unsupported');
        onUnsupportedRef.current?.('Continuous wake-word recognition requires Chrome or Edge.');
      });
      return;
    }

    let cancelled = false;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingDirectText = '';
    let errorRetries = 0;

    const emitDirectQuery = (raw: string) => {
      const clean = raw.trim();
      pendingDirectText = '';
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      if (!clean) return;
      const now = Date.now();
      if (now < cooldownUntilRef.current || speechQueue.isSpeakingOrCoolingDown(1200)) return;
      const wake = detectWakePhrase(clean, mikoNameRef.current);
      const queryText = wake.matched && wake.trailingQuery ? wake.trailingQuery : clean;
      if (queryText.split(/\s+/).filter(Boolean).length < 2 && !wake.matched) return;
      cooldownUntilRef.current = now + 2600;
      awaitingQuestionUntilRef.current = 0;
      setStatus('listening');
      onWakeRef.current({
        trailingQuery: queryText,
        isAgreementCheck: wake.matched ? wake.isAgreementCheck : false,
        rawHeard: clean,
      });
    };

    const startRec = () => {
      if (cancelled) return;
      try {
        const rec = new SpeechCtor();
        rec.lang = toSpeechRecognitionLang(language);
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          errorRetries = 0;
          const echoMs = directListenRef.current ? 1200 : 950;
          if (cancelled || speechQueue.isSpeakingOrCoolingDown(echoMs)) return;
          const now = Date.now();
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const transcript = res[0]?.transcript?.trim() ?? '';
            if (!transcript) continue;
            setLastHeard(transcript);

            // Automated Hands-Free mode: respond naturally to any spoken utterance after brief pause or final
            if (directListenRef.current) {
              if (now < cooldownUntilRef.current) continue;
              pendingDirectText = transcript;
              if (silenceTimer) clearTimeout(silenceTimer);
              if (res.isFinal) {
                emitDirectQuery(transcript);
                return;
              }
              if (transcript.split(/\s+/).filter(Boolean).length >= 2) {
                silenceTimer = setTimeout(() => {
                  if (!cancelled && pendingDirectText) {
                    emitDirectQuery(pendingDirectText);
                  }
                }, 1250);
              }
              continue;
            }

            // If MIKO was just woken cleanly and user finished speaking a follow-up question
            if (now < awaitingQuestionUntilRef.current && res.isFinal) {
              const wake = detectWakePhrase(transcript, mikoNameRef.current);
              const queryText = wake.matched ? wake.trailingQuery || transcript : transcript;
              if (queryText.split(/\s+/).filter(Boolean).length >= 2) {
                awaitingQuestionUntilRef.current = 0;
                cooldownUntilRef.current = now + 2200;
                setStatus('listening');
                onWakeRef.current({
                  trailingQuery: queryText,
                  isAgreementCheck: false,
                  rawHeard: transcript,
                });
                return;
              }
            }

            if (now < cooldownUntilRef.current) continue;

            const hearingCheck = detectConversationalCheck(transcript, mikoNameRef.current);
            if (hearingCheck.matched && res.isFinal) {
              cooldownUntilRef.current = now + 2600;
              awaitingQuestionUntilRef.current = now + 9000;
              setStatus('awaiting_question');
              onWakeRef.current({
                trailingQuery: transcript,
                isAgreementCheck: false,
                rawHeard: transcript,
              });
              return;
            }

            const wake = detectWakePhrase(transcript, mikoNameRef.current);
            if (wake.matched) {
              const wordCount = wake.trailingQuery.split(/\s+/).filter(Boolean).length;
              if (wordCount >= 2 && !res.isFinal) continue;

              cooldownUntilRef.current = now + 2600;
              if (wordCount < 2) {
                awaitingQuestionUntilRef.current = now + 9000;
                setStatus('awaiting_question');
              } else {
                awaitingQuestionUntilRef.current = 0;
                setStatus('listening');
              }
              onWakeRef.current({
                trailingQuery: wake.trailingQuery,
                isAgreementCheck: wake.isAgreementCheck,
                rawHeard: transcript,
              });
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            cancelled = true;
            setStatus('unsupported');
            onUnsupportedRef.current?.('Microphone permission denied — click Lock icon to allow mic.');
            return;
          }
          if (ev.error === 'audio-capture' || ev.error === 'network' || ev.error === 'aborted') {
            errorRetries += 1;
            if (errorRetries >= 3) {
              cancelled = true;
              setStatus('unsupported');
              onUnsupportedRef.current?.('Voice listener paused: microphone or speech service unavailable.');
            }
          }
        };

        rec.onend = () => {
          if (!cancelled) {
            restartTimer = setTimeout(startRec, 320);
          }
        };

        recognitionRef.current = rec;
        rec.start();
        setStatus('listening');
      } catch {
        setStatus('unsupported');
      }
    };

    startRec();

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (silenceTimer) clearTimeout(silenceTimer);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [enabled, language, suspended]);

  return { status, lastHeard };
}
