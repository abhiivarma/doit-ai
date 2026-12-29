'use client';

import dynamic from 'next/dynamic';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MikoAnimationState } from '@/lib/contracts/entities';
import { sfx } from '@/features/miko/sfx';
import { StaticMiko } from './StaticMiko';
import type { MikoLiveRef } from './Face';

export type MikoInteractionState =
  | 'idle'
  | 'tracking'
  | 'dragging'
  | 'listening'
  | 'excited'
  | 'startled';

export interface InteractiveMikoProps {
  state: MikoAnimationState;
  visorColor?: string;
  visorStyle?: string;
  accessory?: string;
  shellTheme?: string;
  lowPowerMode?: boolean;
  reducedMotion?: boolean;
  partyMode?: boolean;
  size?: number;
  className?: string;
  onInteractionChange?: (meta: {
    interaction: MikoInteractionState;
    line: string | null;
  }) => void;
}

const POKE_LINES = [
  "Hehe, hey! Ready to tackle the next lesson?",
  "Boop! Let's crush one focused block!",
  "Ooh, tickles! Pick a topic and I'll cheer you on.",
];

const SHAKE_LINES = [
  "Whoa, easy there! Back to the syllabus.",
  "Dizzyyy! Slow down before I drop my notes!",
];

const SLEEPY_TIMEOUT_MS = 9000;

const LazyMikoCanvas = dynamic(
  () => import('./MikoCanvas').then((m) => m.MikoCanvas),
  {
    ssr: false,
    loading: () => <StaticMiko state="greeting" size={236} />,
  }
);

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function InteractiveMiko({
  state,
  visorColor = '#3FB950',
  visorStyle = 'visor:mint-pulse',
  accessory = 'none',
  shellTheme = 'default',
  lowPowerMode = false,
  reducedMotion = false,
  partyMode = false,
  size = 236,
  className = '',
  onInteractionChange,
}: InteractiveMikoProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<MikoLiveRef>({
    gazeX: 0,
    gazeY: 0,
    dragVx: 0,
    dragVy: 0,
    dizzy: 0,
    startled: 0,
    sleepy: 0,
    poke: 0,
  });

  const [interaction, setInteraction] = useState<MikoInteractionState>('idle');
  const [overrideState, setOverrideState] = useState<MikoAnimationState | null>(null);
  const [bubbleLine, setBubbleLine] = useState<string | null>(null);
  const [soundwaveActive, setSoundwaveActive] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);

  useEffect(() => {
    if (lowPowerMode || reducedMotion || canvasReady) return;
    const timer = window.setTimeout(() => {
      setCanvasReady(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [lowPowerMode, reducedMotion, canvasReady]);

  const interactionRef = useRef<MikoInteractionState>('idle');
  const overrideTimeoutRef = useRef<number | null>(null);
  const bubbleTimeoutRef = useRef<number | null>(null);
  const soundwaveTimeoutRef = useRef<number | null>(null);
  const pokeCountRef = useRef(0);
  const shakeCooldownRef = useRef(0);

  // Physics state kept completely outside React renders
  const physicsRef = useRef({
    // Drag offset + elastic snap-back spring
    dragX: 0,
    dragY: 0,
    dragVx: 0,
    dragVy: 0,
    dragging: false,
    pointerStartX: 0,
    pointerStartY: 0,
    originDragX: 0,
    originDragY: 0,
    movedDist: 0,

    // Cursor gaze target & smoothed gaze
    targetGazeX: 0,
    targetGazeY: 0,
    gazeX: 0,
    gazeY: 0,

    // Squash & stretch spring
    scaleX: 1,
    scaleY: 1,
    scaleVx: 0,
    scaleVy: 0,

    // Body tilt + UI lean
    leanX: 0,
    leanY: 0,
    targetLeanX: 0,
    targetLeanY: 0,

    // Shake detector
    lastCursorX: 0,
    lastCursorY: 0,
    lastCursorTime: 0,
    shakeEnergy: 0,

    // Sleepy idle timer (populated on mount inside useEffect)
    lastActivityTime: 0,

    // Reaction decay timers
    pokeTimer: 0,
    dizzyTimer: 0,
    startledTimer: 0,

    // Clock for gentle breathing
    t: 0,
  });

  const emitInteraction = useCallback(
    (next: MikoInteractionState, line: string | null = null) => {
      if (interactionRef.current !== next || line !== null) {
        interactionRef.current = next;
        setInteraction(next);
        onInteractionChange?.({ interaction: next, line });
      }
    },
    [onInteractionChange]
  );

  const showBubble = useCallback((text: string, durationMs = 2800) => {
    setBubbleLine(text);
    if (bubbleTimeoutRef.current) window.clearTimeout(bubbleTimeoutRef.current);
    bubbleTimeoutRef.current = window.setTimeout(() => {
      setBubbleLine(null);
    }, durationMs);
  }, []);

  const triggerTemporaryExpression = useCallback(
    (nextMiko: MikoAnimationState, nextInteraction: MikoInteractionState, line: string, durationMs = 2400) => {
      setOverrideState(nextMiko);
      emitInteraction(nextInteraction, line);
      showBubble(line, durationMs);
      if (overrideTimeoutRef.current) window.clearTimeout(overrideTimeoutRef.current);
      overrideTimeoutRef.current = window.setTimeout(() => {
        setOverrideState(null);
        emitInteraction('idle', null);
      }, durationMs);
    },
    [emitInteraction, showBubble]
  );

  const pulseSoundwave = useCallback(
    (line?: string) => {
      setSoundwaveActive(true);
      emitInteraction('listening', line ?? null);
      if (line) showBubble(line, 2400);
      if (soundwaveTimeoutRef.current) window.clearTimeout(soundwaveTimeoutRef.current);
      soundwaveTimeoutRef.current = window.setTimeout(() => {
        setSoundwaveActive(false);
        if (interactionRef.current === 'listening') {
          emitInteraction('idle', null);
        }
      }, 2600);
    },
    [emitInteraction, showBubble]
  );

  // Focus/hover/voice UI-aware listeners + global cursor tracking + shake detection
  useEffect(() => {
    const p = physicsRef.current;
    p.lastActivityTime = Date.now();

    const aimTowardElement = (el: Element | null) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || !el) return;
      const target = el.getBoundingClientRect();
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const tx = target.left + target.width / 2;
      const ty = target.top + target.height / 2;
      p.targetGazeX = clamp((tx - cx) / 380, -1, 1);
      p.targetGazeY = clamp((cy - ty) / 300, -1, 1);
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      p.lastActivityTime = Date.now();

      const box = containerRef.current?.getBoundingClientRect();
      if (box) {
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        p.targetGazeX = clamp(dx / 420, -1, 1);
        p.targetGazeY = clamp(-dy / 320, -1, 1);

        // Mouse-shake velocity detection near MIKO
        const dist = Math.hypot(dx, dy);
        if (!reducedMotion && !p.dragging && dist < 270 && p.lastCursorTime > 0) {
          const dtMs = Math.max(8, now - p.lastCursorTime);
          const speed = Math.hypot(e.clientX - p.lastCursorX, e.clientY - p.lastCursorY) / dtMs;
          if (speed > 2.2) {
            p.shakeEnergy = Math.min(1.6, p.shakeEnergy + speed * 0.14);
          }
          if (p.shakeEnergy > 1.15 && now > shakeCooldownRef.current) {
            shakeCooldownRef.current = now + 3800;
            p.shakeEnergy = 0;
            p.dizzyTimer = 1.6;
            p.startledTimer = 1.4;
            p.scaleX = 1.14;
            p.scaleY = 0.88;
            sfx.play('pause');
            const line = SHAKE_LINES[Math.floor(Math.random() * SHAKE_LINES.length)];
            triggerTemporaryExpression('concerned', 'startled', line, 2800);
          }
        }
      }

      p.lastCursorX = e.clientX;
      p.lastCursorY = e.clientY;
      p.lastCursorTime = now;

      if (!p.dragging && interactionRef.current === 'idle') {
        emitInteraction('tracking', null);
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      p.lastActivityTime = Date.now();
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        aimTowardElement(target);
        emitInteraction('tracking', null);
      }
    };

    const onInput = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      p.lastActivityTime = Date.now();
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        aimTowardElement(target);
      }
    };

    const onChange = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      p.lastActivityTime = Date.now();
      // Detect Sarvam Voice Language selector changes cleanly
      if (target.tagName === 'SELECT') {
        const label = target.closest('label')?.textContent?.toLowerCase() ?? '';
        const aria = target.getAttribute('aria-label')?.toLowerCase() ?? '';
        if (label.includes('voice') || label.includes('language') || aria.includes('language')) {
          pulseSoundwave('Voice tuned! Ready to listen.');
        }
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button, a');
      if (!btn) return;
      const text = btn.textContent?.toLowerCase() ?? '';
      if (text.includes('next step')) {
        aimTowardElement(btn);
        p.targetLeanX = clamp(p.targetGazeX * 14, -14, 14);
        p.targetLeanY = clamp(-p.targetGazeY * 6, -6, 6);
        emitInteraction('excited', null);
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button, a');
      if (!btn) return;
      const text = btn.textContent?.toLowerCase() ?? '';
      if (text.includes('next step')) {
        p.targetLeanX = 0;
        p.targetLeanY = 0;
        if (interactionRef.current === 'excited') {
          emitInteraction('tracking', null);
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerout', onPointerOut);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('input', onInput);
      document.removeEventListener('change', onChange);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
    };
  }, [emitInteraction, pulseSoundwave, reducedMotion, triggerTemporaryExpression]);

  // 60fps requestAnimationFrame physics & GPU transform loop (zero React re-renders!)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const p = physicsRef.current;
      p.t += dt;

      // Decay shake energy & expression timers
      p.shakeEnergy = Math.max(0, p.shakeEnergy - dt * 0.9);
      p.pokeTimer = Math.max(0, p.pokeTimer - dt * 1.4);
      p.dizzyTimer = Math.max(0, p.dizzyTimer - dt * 0.9);
      p.startledTimer = Math.max(0, p.startledTimer - dt * 1.0);

      // Sleepy idle detection (~9s without activity)
      if (p.lastActivityTime === 0) {
        p.lastActivityTime = Date.now();
      }
      const idleMs = Date.now() - p.lastActivityTime;
      const shouldSleep = !p.dragging && idleMs > SLEEPY_TIMEOUT_MS && state !== 'speaking' && state !== 'listening';
      liveRef.current.sleepy += ((shouldSleep ? 1 : 0) - liveRef.current.sleepy) * Math.min(1, dt * 3);

      // Smooth cursor gaze lerp
      const gazeLerp = Math.min(1, dt * (shouldSleep ? 2.5 : 8.5));
      const targetGx = shouldSleep ? 0 : p.targetGazeX;
      const targetGy = shouldSleep ? -0.35 : p.targetGazeY;
      p.gazeX += (targetGx - p.gazeX) * gazeLerp;
      p.gazeY += (targetGy - p.gazeY) * gazeLerp;

      // Drag elastic snap-back spring
      if (!p.dragging) {
        const stiffness = 210;
        const damping = 15;
        p.dragVx += (-p.dragX * stiffness - p.dragVx * damping) * dt;
        p.dragVy += (-p.dragY * stiffness - p.dragVy * damping) * dt;
        p.dragX += p.dragVx * dt;
        p.dragY += p.dragVy * dt;
      }

      // Squash & stretch damped spring
      const sqStiffness = 260;
      const sqDamping = 14;
      p.scaleVx += ((1 - p.scaleX) * sqStiffness - p.scaleVx * sqDamping) * dt;
      p.scaleVy += ((1 - p.scaleY) * sqStiffness - p.scaleVy * sqDamping) * dt;
      p.scaleX += p.scaleVx * dt;
      p.scaleY += p.scaleVy * dt;

      // Lean lerp toward Next step button
      p.leanX += (p.targetLeanX - p.leanX) * Math.min(1, dt * 9);
      p.leanY += (p.targetLeanY - p.leanY) * Math.min(1, dt * 9);

      // Push live values into shared ref consumed by 3D Robot / Face / Hands
      liveRef.current.gazeX = p.gazeX;
      liveRef.current.gazeY = p.gazeY;
      liveRef.current.dragVx = p.dragVx;
      liveRef.current.dragVy = p.dragVy;
      liveRef.current.dizzy = Math.min(1, p.dizzyTimer);
      liveRef.current.startled = Math.min(1, p.startledTimer);
      liveRef.current.poke = Math.min(1, p.pokeTimer);

      // Apply GPU-only transforms directly to DOM stage (zero layout shift!)
      if (stageRef.current) {
        if (reducedMotion) {
          stageRef.current.style.transform = `translate3d(${p.dragX.toFixed(2)}px, ${p.dragY.toFixed(2)}px, 0)`;
        } else {
          const idleBob = Math.sin(p.t * 2.15) * (shouldSleep ? 2 : 5.5);
          const shakeX = p.dizzyTimer > 0 ? Math.sin(p.t * 42) * 5 * Math.min(1, p.dizzyTimer) : 0;
          const tx = p.dragX + p.leanX + shakeX;
          const ty = p.dragY + p.leanY + idleBob;
          const rotY = p.gazeX * 11;
          const rotX = -p.gazeY * 7;
          const rotZ = p.dragVx * 0.04 + (p.dizzyTimer > 0 ? Math.sin(p.t * 24) * 6 * Math.min(1, p.dizzyTimer) : 0);

          stageRef.current.style.transform = `perspective(900px) translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg) scale3d(${p.scaleX.toFixed(3)}, ${p.scaleY.toFixed(3)}, 1)`;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion, state]);

  useEffect(() => {
    const overrideRef = overrideTimeoutRef;
    const bubbleRef = bubbleTimeoutRef;
    const soundRef = soundwaveTimeoutRef;
    return () => {
      if (overrideRef.current) window.clearTimeout(overrideRef.current);
      if (bubbleRef.current) window.clearTimeout(bubbleRef.current);
      if (soundRef.current) window.clearTimeout(soundRef.current);
    };
  }, []);

  // Pointer drag + poke handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    p.lastActivityTime = Date.now();
    p.dragging = true;
    p.pointerStartX = e.clientX;
    p.pointerStartY = e.clientY;
    p.originDragX = p.dragX;
    p.originDragY = p.dragY;
    p.movedDist = 0;
    p.dragVx = 0;
    p.dragVy = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
    emitInteraction('dragging', null);
  };

  const handlePointerMoveLocal = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    if (!p.dragging) return;
    p.lastActivityTime = Date.now();
    const dx = e.clientX - p.pointerStartX;
    const dy = e.clientY - p.pointerStartY;
    p.movedDist = Math.hypot(dx, dy);
    const nextX = clamp(p.originDragX + dx, -56, 56);
    const nextY = clamp(p.originDragY + dy, -38, 38);
    p.dragVx = (nextX - p.dragX) * 28;
    p.dragVy = (nextY - p.dragY) * 28;
    p.dragX = nextX;
    p.dragY = nextY;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    if (!p.dragging) return;
    p.dragging = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (p.movedDist < 6) {
      // Crisp poke / click reaction!
      pokeCountRef.current += 1;
      p.scaleX = 1.18;
      p.scaleY = 0.82;
      p.pokeTimer = 1.0;
      sfx.unlock();
      sfx.play('click');
      const line = POKE_LINES[pokeCountRef.current % POKE_LINES.length];
      triggerTemporaryExpression(
        pokeCountRef.current % 3 === 0 ? 'celebrating' : 'greeting',
        'excited',
        line,
        2600
      );
    } else {
      emitInteraction('tracking', null);
    }
  };

  const isSoundwaveShown = soundwaveActive || state === 'listening' || state === 'speaking';
  const effectiveState: MikoAnimationState = overrideState ?? state;

  return (
    <div
      ref={containerRef}
      style={{ width: size, height: size }}
      className={`relative flex items-center justify-center select-none touch-none ${className}`}
      data-miko-interaction={interaction}
    >
      {/* Subtle voice / language soundwave pulse ring */}
      {isSoundwaveShown && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-4 rounded-full border border-[#8DD6FF]/50 animate-ping"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-2 rounded-full border border-[#3FB950]/35 animate-pulse"
          />
        </>
      )}

      {/* Contextual playful speech bubble (positioned without shifting layout) */}
      {bubbleLine && (
        <div
          role="status"
          aria-live="polite"
          data-testid="miko-reaction-bubble"
          className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap max-w-[260px] truncate rounded-full bg-[#101218]/92 backdrop-blur-xl border border-white/[0.16] px-3 py-1 text-[11px] font-medium text-[#F7F8F8] shadow-xl"
        >
          {bubbleLine}
        </div>
      )}

      {/* Party mode orbiting twinkling stars + cute party hat */}
      {partyMode && (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-1 z-20 animate-star-orbit"
          >
            <svg viewBox="0 0 24 24" className="absolute -top-1 left-1/2 -translate-x-1/2 w-4 h-4 text-[#FACC15]">
              <path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill="currentColor" />
            </svg>
            <svg viewBox="0 0 24 24" className="absolute bottom-2 left-3 w-3.5 h-3.5 text-[#3ECF8E]">
              <path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill="currentColor" />
            </svg>
            <svg viewBox="0 0 24 24" className="absolute bottom-3 right-2 w-3.5 h-3.5 text-[#5865F2]">
              <path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill="currentColor" />
            </svg>
          </div>
          <svg
            aria-hidden
            data-testid="miko-party-hat"
            viewBox="0 0 64 56"
            className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 -rotate-12 w-12 h-11 z-30 drop-shadow-lg"
          >
            <path d="M32 6 L54 48 Q32 54 10 48 Z" fill="#5865F2" stroke="#FACC15" strokeWidth="2.5" />
            <path d="M21 28 L43 22" stroke="#3ECF8E" strokeWidth="4" strokeLinecap="round" />
            <path d="M16 40 L48 34" stroke="#FACC15" strokeWidth="4" strokeLinecap="round" />
            <circle cx="32" cy="6" r="5" fill="#FACC15" />
          </svg>
        </>
      )}

      {/* Draggable / tiltable / squash-and-stretch physics stage */}
      <div
        ref={stageRef}
        onPointerEnter={() => {
          if (!lowPowerMode && !reducedMotion && !canvasReady) setCanvasReady(true);
        }}
        onPointerDown={(e) => {
          if (!lowPowerMode && !reducedMotion && !canvasReady) setCanvasReady(true);
          handlePointerDown(e);
        }}
        onPointerMove={handlePointerMoveLocal}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ willChange: 'transform', transformOrigin: '50% 62%' }}
        className={`relative z-10 cursor-grab active:cursor-grabbing bg-transparent ${partyMode && !reducedMotion ? 'animate-miko-party' : ''}`}
        title="Poke or drag MIKO!"
      >
        {canvasReady && !lowPowerMode && !reducedMotion ? (
          <LazyMikoCanvas
            state={effectiveState}
            visorColor={visorColor}
            visorStyle={visorStyle}
            accessory={accessory}
            shellTheme={shellTheme}
            liveRef={liveRef}
            lowPowerMode={lowPowerMode}
            reducedMotion={reducedMotion}
            size={size}
          />
        ) : (
          <StaticMiko
            state={effectiveState}
            visorColor={visorColor}
            visorStyle={visorStyle}
            accessory={accessory}
            shellTheme={shellTheme}
            reducedMotion={reducedMotion}
            size={size}
          />
        )}
      </div>
    </div>
  );
}
