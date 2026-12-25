'use client';

export function ScrollProgressBar() {
  return (
    <div
      aria-hidden
      className="fixed top-0 left-0 right-0 z-50 h-[2px] pointer-events-none origin-left"
      style={{
        transform: 'scaleX(var(--scroll-progress, 0))',
        willChange: 'transform',
        background: 'linear-gradient(90deg, #3FB950 0%, #8DD6FF 65%, #5E6AD2 100%)',
      }}
    />
  );
}
