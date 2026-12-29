'use client';

import React, { createContext, useCallback, useContext, useEffect } from 'react';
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

function resolveTargetElement(target: string): Element | null {
  if (target.startsWith('#')) {
    const byId = document.getElementById(target.slice(1));
    if (byId) return byId;
  }
  try {
    return document.querySelector(target);
  } catch {
    return null;
  }
}

export function SmoothScrollProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useApp();
  const userReducedMotion = profile?.preferences.reducedMotion ?? false;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const onAnchorClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      const targetEl = event.target as HTMLElement | null;
      const anchor = targetEl?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      const dest = resolveTargetElement(href);
      if (!dest) return;

      event.preventDefault();
      const top = dest.getBoundingClientRect().top + window.scrollY + DEFAULT_HEADER_OFFSET;
      const behavior = mediaQuery.matches || userReducedMotion ? 'auto' : 'smooth';
      window.scrollTo({ top: Math.max(0, top), behavior });
    };

    document.addEventListener('click', onAnchorClick);
    return () => {
      document.removeEventListener('click', onAnchorClick);
    };
  }, [userReducedMotion]);

  const scrollTo = useCallback(
    (target: string | number | HTMLElement, options?: ScrollToOptions) => {
      if (typeof window === 'undefined') return;
      const offset = options?.offset ?? DEFAULT_HEADER_OFFSET;
      const immediate = options?.immediate ?? false;
      const prefersReduced =
        userReducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const behavior = immediate || prefersReduced ? 'auto' : 'smooth';

      if (typeof target === 'number') {
        window.scrollTo({ top: Math.max(0, target + offset), behavior });
        return;
      }

      const el = typeof target === 'string' ? resolveTargetElement(target) : target;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior });
    },
    [userReducedMotion]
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
