'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Clock, Coffee } from 'lucide-react';
import { getOrCreateDeviceId } from '@/features/session/day1Sprint';
import { sfx } from '@/features/miko/sfx';

type TimerPhase = 'focus' | 'break' | 'completed';
type TimerRunState = 'idle' | 'running' | 'paused';

interface StoredTimer {
  focusMinutes: number;
  phase: TimerPhase;
  runState: TimerRunState;
  secondsLeft: number;
  endsAtMs: number | null;
}

const STORAGE_PREFIX = 'doit-ai:normal-focus-timer:v1';
const QUICK_PRESETS = [15, 25, 30, 50] as const;

/**
 * Exact 25:5 (5:1) ratio scaled for unlimited minutes:
 * e.g. 15m -> 3m, 25m -> 5m, 30m -> 6m, 50m -> 10m, 100m -> 20m, 250m -> 50m.
 */
export function getProportionalBreakMinutes(focusMinutes: number): number {
  const safe = Number.isFinite(focusMinutes) && focusMinutes >= 1 ? Math.round(focusMinutes) : 25;
  return Math.max(1, Math.round(safe / 5));
}

export function formatFlexibleClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getTimerStorageKey(ownerId?: string | null): string {
  if (ownerId && ownerId.trim().length > 0) {
    const clean = ownerId.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_').slice(0, 96);
    return `${STORAGE_PREFIX}:user:${clean}`;
  }
  return `${STORAGE_PREFIX}:device:${getOrCreateDeviceId()}`;
}

function getDefaultTimer(focusMinutes = 25): StoredTimer {
  return {
    focusMinutes,
    phase: 'focus',
    runState: 'idle',
    secondsLeft: focusMinutes * 60,
    endsAtMs: null,
  };
}

function reconcileTimer(state: StoredTimer, nowMs: number): StoredTimer {
  if (state.runState !== 'running' || typeof state.endsAtMs !== 'number' || !Number.isFinite(state.endsAtMs)) {
    return state;
  }
  const remainingMs = state.endsAtMs - nowMs;
  if (remainingMs > 0) {
    const nextSecs = Math.max(1, Math.ceil(remainingMs / 1000));
    return nextSecs === state.secondsLeft ? state : { ...state, secondsLeft: nextSecs };
  }
  if (state.phase === 'focus') {
    const breakSecs = getProportionalBreakMinutes(state.focusMinutes) * 60;
    const breakEnd = state.endsAtMs + breakSecs * 1000;
    const breakLeft = breakEnd - nowMs;
    if (breakLeft <= 0) {
      return { ...state, phase: 'completed', runState: 'idle', secondsLeft: 0, endsAtMs: null };
    }
    return {
      ...state,
      phase: 'break',
      runState: 'running',
      secondsLeft: Math.max(1, Math.ceil(breakLeft / 1000)),
      endsAtMs: breakEnd,
    };
  }
  return { ...state, phase: 'completed', runState: 'idle', secondsLeft: 0, endsAtMs: null };
}

function loadTimer(key: string): StoredTimer {
  if (typeof window === 'undefined') return getDefaultTimer(25);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return getDefaultTimer(25);
    const p = JSON.parse(raw) as Partial<StoredTimer>;
    const focusMinutes =
      typeof p.focusMinutes === 'number' && Number.isFinite(p.focusMinutes) && p.focusMinutes >= 1
        ? Math.round(p.focusMinutes)
        : 25;
    const phase: TimerPhase = p.phase === 'break' || p.phase === 'completed' ? p.phase : 'focus';
    const runState: TimerRunState = p.runState === 'running' || p.runState === 'paused' ? p.runState : 'idle';
    const secondsLeft =
      typeof p.secondsLeft === 'number' && Number.isFinite(p.secondsLeft) && p.secondsLeft >= 0
        ? Math.floor(p.secondsLeft)
        : focusMinutes * 60;
    const endsAtMs =
      runState === 'running' && typeof p.endsAtMs === 'number' && Number.isFinite(p.endsAtMs)
        ? p.endsAtMs
        : null;
    return reconcileTimer({ focusMinutes, phase, runState, secondsLeft, endsAtMs }, Date.now());
  } catch {
    return getDefaultTimer(25);
  }
}

export function NormalFocusTimer({ ownerId }: { ownerId?: string | null }) {
  const [timer, setTimer] = useState<StoredTimer>(() => getDefaultTimer(25));
  const [inputVal, setInputVal] = useState('25');
  const [hydrated, setHydrated] = useState(false);
  const loadedKeyRef = useRef<string | null>(null);
  const prevPhaseRef = useRef<TimerPhase>('focus');

  useEffect(() => {
    let cancelled = false;
    const key = getTimerStorageKey(ownerId);
    const loaded = loadTimer(key);
    queueMicrotask(() => {
      if (cancelled) return;
      loadedKeyRef.current = key;
      prevPhaseRef.current = loaded.phase;
      setTimer(loaded);
      setInputVal(String(loaded.focusMinutes));
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  useEffect(() => {
    if (!hydrated) return;
    const key = getTimerStorageKey(ownerId);
    if (loadedKeyRef.current !== key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(timer));
    } catch {
      // Ignore storage quota errors
    }
  }, [timer, hydrated, ownerId]);

  useEffect(() => {
    if (!hydrated) return;
    if (prevPhaseRef.current === 'focus' && timer.phase === 'break') {
      sfx.play('break');
    } else if (prevPhaseRef.current === 'break' && timer.phase === 'completed') {
      sfx.play('complete');
    }
    prevPhaseRef.current = timer.phase;
  }, [timer.phase, hydrated]);

  useEffect(() => {
    if (!hydrated || timer.runState !== 'running') return;
    const id = window.setInterval(() => {
      setTimer((prev) => reconcileTimer(prev, Date.now()));
    }, 1000);
    return () => window.clearInterval(id);
  }, [hydrated, timer.runState]);

  const breakMinutes = getProportionalBreakMinutes(timer.focusMinutes);

  const applyMinutes = (raw: number) => {
    if (!Number.isFinite(raw) || raw < 1) return;
    const mins = Math.round(raw);
    setInputVal(String(mins));
    setTimer((prev) => ({
      ...prev,
      focusMinutes: mins,
      phase: prev.runState === 'idle' ? 'focus' : prev.phase,
      secondsLeft: prev.runState === 'idle' ? mins * 60 : prev.secondsLeft,
      endsAtMs: prev.runState === 'idle' ? null : prev.endsAtMs,
    }));
  };

  const handleToggleRun = () => {
    sfx.unlock();
    const now = Date.now();
    if (timer.runState === 'running') {
      sfx.play('pause');
      setTimer((prev) => {
        const synced = reconcileTimer(prev, now);
        if (synced.runState !== 'running') return synced;
        return { ...synced, runState: 'paused', endsAtMs: null };
      });
      return;
    }
    sfx.play('start');
    setTimer((prev) => {
      if (prev.phase === 'completed' || prev.secondsLeft <= 0) {
        const secs = prev.focusMinutes * 60;
        return { ...prev, phase: 'focus', runState: 'running', secondsLeft: secs, endsAtMs: now + secs * 1000 };
      }
      return { ...prev, runState: 'running', endsAtMs: now + prev.secondsLeft * 1000 };
    });
  };

  const handleReset = () => {
    sfx.unlock();
    sfx.play('click');
    setTimer((prev) => getDefaultTimer(prev.focusMinutes));
  };

  return (
    <div
      data-testid="normal-focus-timer"
      className="relative z-20 w-full max-w-sm rounded-[12px] bg-[#101218]/80 backdrop-blur-xl border border-white/[0.12] px-3.5 py-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.35)] space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F7F8F8]">
          {timer.phase === 'break' ? (
            <Coffee className="w-3.5 h-3.5 text-[#8DD6FF]" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-[#3FB950]" />
          )}
          Normal Focus Timer
        </span>
        <span
          data-testid="normal-timer-ratio"
          className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full bg-[#3FB950]/12 border border-[#3FB950]/35 text-[#3FB950]"
          title="5 min break for every 25 min focus (5:1 ratio, unlimited duration)"
        >
          {timer.phase === 'break'
            ? 'Break running'
            : timer.phase === 'completed'
              ? 'Done!'
              : `+${breakMinutes}m break (25:5)`}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span
          data-testid="normal-timer-clock"
          className={`font-timer tabular-nums text-2xl font-semibold tracking-tight leading-none ${
            timer.phase === 'break'
              ? 'text-[#8DD6FF]'
              : timer.phase === 'completed'
                ? 'text-[#E3B341]'
                : 'text-[#F7F8F8]'
          }`}
        >
          {formatFlexibleClock(timer.secondsLeft)}
        </span>

        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            step={1}
            aria-label="Normal Focus Timer minutes (unlimited)"
            data-testid="normal-timer-input"
            value={inputVal}
            onChange={(e) => {
              setInputVal(e.target.value);
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed) && parsed >= 1) {
                applyMinutes(parsed);
              }
            }}
            onBlur={() => {
              const parsed = Number(inputVal);
              if (!Number.isFinite(parsed) || parsed < 1) {
                setInputVal(String(timer.focusMinutes));
              } else {
                applyMinutes(parsed);
              }
            }}
            className="w-16 rounded-[7px] bg-[#08090A] border border-white/[0.14] focus:border-[#3FB950] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3FB950] px-2 py-1 text-xs font-mono tabular-nums text-[#F7F8F8] text-center"
          />
          <span className="text-[10px] font-mono text-[#8A8F98]">m</span>

          <button
            type="button"
            onClick={handleToggleRun}
            data-testid="normal-timer-toggle"
            aria-label={timer.runState === 'running' ? 'Pause Normal Focus Timer' : 'Start Normal Focus Timer'}
            className="inline-flex items-center justify-center w-8 h-7 rounded-[7px] bg-[#238636] hover:bg-[#2EA043] border border-[#3FB950]/70 text-white transition cursor-pointer"
          >
            {timer.runState === 'running' ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={handleReset}
            data-testid="normal-timer-reset"
            aria-label="Reset Normal Focus Timer"
            className="inline-flex items-center justify-center w-7 h-7 rounded-[7px] bg-[#141516] hover:bg-[#191A1B] border border-white/[0.12] text-[#94A3B8] hover:text-[#F7F8F8] transition cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 pt-0.5">
        {QUICK_PRESETS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              sfx.unlock();
              sfx.play('click');
              setInputVal(String(m));
              setTimer(getDefaultTimer(m));
            }}
            className={`px-2 py-0.5 rounded-[5px] font-mono tabular-nums text-[10px] border transition cursor-pointer ${
              timer.focusMinutes === m
                ? 'bg-[#3FB950]/20 border-[#3FB950]/60 text-[#3FB950]'
                : 'bg-white/[0.04] border-white/[0.08] text-[#94A3B8] hover:text-[#F7F8F8]'
            }`}
          >
            {m}m → +{getProportionalBreakMinutes(m)}m
          </button>
        ))}
      </div>
    </div>
  );
}
