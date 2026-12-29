'use client';

import React, { useEffect, useRef } from 'react';

interface ConfettiCelebrationProps {
  active: boolean;
  onComplete?: () => void;
}

const CONFETTI_COLORS = ['#3ECF8E', '#3B82F6', '#5865F2', '#FACC15', '#FFFFFF'];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: 'rect' | 'star';
  life: number;
  maxLife: number;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? radius : radius * 0.36;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function ConfettiCelebration({ active, onComplete }: ConfettiCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const t = window.setTimeout(() => onCompleteRef.current?.(), 3500);
      return () => window.clearTimeout(t);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: Particle[] = [];
    const spawnBurst = (originX: number, dirSign: 1 | -1, count: number) => {
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * (0.18 + Math.random() * 0.28));
        const speed = 440 + Math.random() * 440;
        particles.push({
          x: originX,
          y: height - 18,
          vx: Math.cos(angle) * speed * dirSign,
          vy: -Math.sin(angle) * speed - Math.random() * 140,
          size: 5 + Math.random() * 5,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 11,
          shape: i % 3 === 0 ? 'star' : 'rect',
          life: 0,
          maxLife: 2.8 + Math.random() * 1.1,
        });
      }
    };

    // Initial twin corner poppers + second wave
    spawnBurst(24, 1, 55);
    spawnBurst(width - 24, -1, 55);
    const waveTimer = window.setTimeout(() => {
      spawnBurst(36, 1, 30);
      spawnBurst(width - 36, -1, 30);
    }, 520);

    let rafId = 0;
    let last = performance.now();
    const gravity = 580;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      ctx.clearRect(0, 0, width, height);

      let aliveCount = 0;
      for (const p of particles) {
        p.life += dt;
        if (p.life >= p.maxLife) continue;
        aliveCount += 1;

        p.vy += gravity * dt;
        p.vx *= 1 - dt * 0.35;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;

        const alpha = p.life > p.maxLife - 0.7 ? Math.max(0, (p.maxLife - p.life) / 0.7) : 1;
        ctx.globalAlpha = alpha;

        if (p.shape === 'star') {
          drawFourPointStar(ctx, p.x, p.y, p.size * 0.9, p.rotation, p.color);
        } else {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;

      if (aliveCount > 0) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        onCompleteRef.current?.();
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.clearTimeout(waveTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="confetti-canvas"
      className="fixed inset-0 z-50 pointer-events-none"
    />
  );
}
