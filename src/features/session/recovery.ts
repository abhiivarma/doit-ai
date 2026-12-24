import type { CrossTabLockPayload } from '@/lib/contracts/events';

const LOCK_KEY = 'doit_ai_active_session_lock_v1';
const LOCK_TTL_MS = 10_000;

export function createTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function acquireCrossTabLock(
  sessionId: string,
  tabId: string,
  nowMs: number = Date.now()
): { acquired: boolean; holderTabId: string | null } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { acquired: true, holderTabId: tabId };
  }

  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (raw) {
      const existing = JSON.parse(raw) as CrossTabLockPayload;
      if (
        existing.expiresAtMs > nowMs &&
        existing.tabId !== tabId
      ) {
        return { acquired: false, holderTabId: existing.tabId };
      }
    }

    const next: CrossTabLockPayload = {
      tabId,
      sessionId,
      expiresAtMs: nowMs + LOCK_TTL_MS,
    };
    window.localStorage.setItem(LOCK_KEY, JSON.stringify(next));
    return { acquired: true, holderTabId: tabId };
  } catch {
    return { acquired: true, holderTabId: tabId };
  }
}

export function renewCrossTabLock(sessionId: string, tabId: string, nowMs: number = Date.now()): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (raw) {
      const existing = JSON.parse(raw) as CrossTabLockPayload;
      if (existing.tabId !== tabId && existing.expiresAtMs > nowMs) return;
    }
    const next: CrossTabLockPayload = {
      tabId,
      sessionId,
      expiresAtMs: nowMs + LOCK_TTL_MS,
    };
    window.localStorage.setItem(LOCK_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private browsing modes
  }
}

export function releaseCrossTabLock(tabId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    if (!raw) return;
    const existing = JSON.parse(raw) as CrossTabLockPayload;
    if (existing.tabId === tabId) {
      window.localStorage.removeItem(LOCK_KEY);
    }
  } catch {
    // Ignore
  }
}
