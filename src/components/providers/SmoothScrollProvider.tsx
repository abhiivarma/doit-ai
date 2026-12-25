'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import Lenis from 'lenis';
import { useApp } from '@/components/providers/AppProvider';

interface ScrollToOptions {
  offset?: number;
  immediate?: boolean;
}

interface SmoothScrollContextValue {
  scrollTo: (target: string | number | HTMLElement, options?: ScrollToOptions) => void;
}

const DEFAULT_HEADER_OFFSET = -72;

const SmoothScrollContext = createContext<SmoothScrollContextValue>({
  scrollTo: () => undefined,
});

function updateScrollCssVars(scrollY: number, limit: number) {
  const root = document.documentElement;
  const progress = limit > 0 ? Math.max(0, Math.min(1, scrollY / limit)) : 0;
  root.style.setProperty('--scroll-progress', progress.toFixed(4));
  root.style.setProperty('--scroll-y', String(Math.max(0, Math.min(600, Math.round(scrollY)))));
}

function shouldPreventLenis(node: HTMLElement): boolean {
  if (node.hasAttribute('data-lenis-prevent')) return true;
  if (node.tagName === 'TEXTAREA') return true;
  return node.closest('[data-lenis-prevent], [role="dialog"], textarea') !== null;
}

export function SmoothScrollProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useApp();
  const lenisRef = useRef<Lenis | null>(null);
  const userReducedMotion = profile?.preferences.reducedMotion ?? false;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId = 0;
    let activeLenis: Lenis | null = null;

    const onNativeScroll = () => {
      const limit = document.documentElement.scrollHeight - window.innerHeight;
      updateScrollCssVars(window.scrollY, limit);
    };

    const cleanupLenis = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (activeLenis) {
        activeLenis.destroy();
        activeLenis = null;
      }
      lenisRef.current = null;
    };

    const setup = () => {
      cleanupLenis();
      const prefersReduced = mediaQuery.matches || userReducedMotion;

      // Initialize progress CSS vars immediately
      onNativeScroll();

      if (prefersReduced) {
        window.addEventListener('scroll', onNativeScroll, { passive: true });
        return;
      }

      window.removeEventListener('scroll', onNativeScroll);

      const lenis = new Lenis({
        lerp: 0.11,
        smoothWheel: true,
        syncTouch: false,
        wheelMultiplier: 0.95,
        prevent: shouldPreventLenis,
      });

      activeLenis = lenis;
      lenisRef.current = lenis;

      lenis.on('scroll', ({ scroll, limit }) => {
        updateScrollCssVars(scroll, limit);
      });

      const raf = (time: number) => {
        lenis.raf(time);
        rafId = window.requestAnimationFrame(raf);
      };
      rafId = window.requestAnimationFrame(raf);
    };

    setup();

    const onAnchorClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const targetEl = event.target as HTMLElement | null;
      const anchor = targetEl?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      const dest = document.querySelector(href);
      if (!dest) return;

      event.preventDefault();
      if (lenisRef.current) {
        lenisRef.current.scrollTo(dest as HTMLElement, { offset: DEFAULT_HEADER_OFFSET });
      } else {
        const top = dest.getBoundingClientRect().top + window.scrollY + DEFAULT_HEADER_OFFSET;
        window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
      }
    };

    document.addEventListener('click', onAnchorClick);
    mediaQuery.addEventListener('change', setup);

    return () => {
      document.removeEventListener('click', onAnchorClick);
      mediaQuery.removeEventListener('change', setup);
      window.removeEventListener('scroll', onNativeScroll);
      cleanupLenis();
    };
  }, [userReducedMotion]);

  const scrollTo = useCallback(
    (target: string | number | HTMLElement, options?: ScrollToOptions) => {
      if (typeof window === 'undefined') return;
      const offset = options?.offset ?? DEFAULT_HEADER_OFFSET;
      const immediate = options?.immediate ?? false;

      if (lenisRef.current) {
        lenisRef.current.scrollTo(target, { offset, immediate });
        return;
      }

      if (typeof target === 'number') {
        window.scrollTo({ top: Math.max(0, target + offset), behavior: 'auto' });
        return;
      }

      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    },
    []
  );

  return (
    <SmoothScrollContext.Provider value={{ scrollTo }}>
      {children}
    </SmoothScrollContext.Provider>
  );
}

export function useSmoothScroll() {
  return useContext(SmoothScrollContext);
}
