'use client';

import { useEffect, useRef, useState } from 'react';
import { speechQueue } from '@/features/miko/speechQueue';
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
  mikoName,
  language,
  onWake,
  onUnsupported,
}: {
  enabled: boolean;
  suspended: boolean;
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
  const cooldownUntilRef = useRef(0);
  const awaitingQuestionUntilRef = useRef(0);
  const recognitionRef = useRef<SpeechRecInstance | null>(null);

  useEffect(() => {
    onWakeRef.current = onWake;
    onUnsupportedRef.current = onUnsupported;
    mikoNameRef.current = mikoName;
  }, [onWake, onUnsupported, mikoName]);

  useEffect(() => {
    if (!enabled || suspended) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      queueMicrotask(() => setStatus(enabled ? 'listening' : 'off'));
      return;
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

    const startRec = () => {
      if (cancelled) return;
      try {
        const rec = new SpeechCtor();
        rec.lang = language === 'te-IN' ? 'te-IN' : 'en-IN';
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          if (cancelled || speechQueue.isSpeakingOrCoolingDown()) return;
          const now = Date.now();
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const transcript = res[0]?.transcript?.trim() ?? '';
            if (!transcript) continue;
            setLastHeard(transcript);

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
              // On trailing commands wait for final chunk so partial speech isn't cut short;
              // for greeting / call-out trigger cleanly right away or on final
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
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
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
