'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AppMode, LearnerPreferences, LearnerProfile, StudyEnvironmentId } from '@/lib/contracts/entities';
import { db, ensureGuestProfile, seedChemistryDemo } from '@/lib/local/db';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'info' | 'success' | 'warning' | 'xp';
}

export interface CapabilitiesState {
  aiEnabled: boolean;
  liveSarvamReady: boolean;
  cloudOcrEnabled: boolean;
  roomsEnabled: boolean;
  supabaseConfigured: boolean;
  mode: AppMode;
  remainingInr: number;
}

interface AppContextValue {
  profile: LearnerProfile | null;
  loading: boolean;
  online: boolean;
  pendingOutboxCount: number;
  capabilities: CapabilitiesState;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  refreshProfile: () => Promise<void>;
  updatePreferences: (patch: Partial<LearnerPreferences>) => Promise<void>;
  updateProfile: (patch: Partial<LearnerProfile>) => Promise<void>;
  setStudyEnvironment: (env: StudyEnvironmentId) => Promise<void>;
  syncOutbox: () => Promise<void>;
}

const DEFAULT_CAPABILITIES: CapabilitiesState = {
  aiEnabled: false,
  liveSarvamReady: false,
  cloudOcrEnabled: false,
  roomsEnabled: false,
  supabaseConfigured: false,
  mode: 'practice_demo',
  remainingInr: 0,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const profileRef = useRef<LearnerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [capabilities, setCapabilities] = useState<CapabilitiesState>(DEFAULT_CAPABILITIES);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const p = await ensureGuestProfile();
      profileRef.current = p;
      setProfile(p);
      const count = await db.outbox.where('status').equals('pending').count();
      setPendingOutboxCount(count);
    } catch {
      // ignore IndexedDB init errors in restricted frames
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/capabilities', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { ok: boolean; data?: CapabilitiesState & { budget?: { remainingInr?: number } } };
      if (json.ok && json.data) {
        setCapabilities({
          aiEnabled: json.data.aiEnabled,
          liveSarvamReady: json.data.liveSarvamReady,
          cloudOcrEnabled: json.data.cloudOcrEnabled,
          roomsEnabled: json.data.roomsEnabled,
          supabaseConfigured: json.data.supabaseConfigured,
          mode: json.data.mode,
          remainingInr: json.data.budget?.remainingInr ?? 0,
        });
      }
    } catch {
      // Keep practice_demo fallback cleanly offline
    }
  }, []);

  const syncOutbox = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const pending = await db.outbox.where('status').equals('pending').toArray();
      if (pending.length === 0) {
        setPendingOutboxCount(0);
        return;
      }

      let syncedCount = 0;
      for (const item of pending) {
        if (item.kind === 'session_complete') {
          const payload = item.payload as {
            sessionId?: string;
            taskId?: string;
            attemptIds?: string[];
            idempotencyKey?: string;
            activeSeconds?: number;
            verification?: string;
            accuracyPercent?: number;
          };
          if (
            typeof payload.sessionId === 'string' &&
            typeof payload.taskId === 'string' &&
            typeof payload.idempotencyKey === 'string'
          ) {
            const res = await fetch('/api/sessions/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sessionId: payload.sessionId,
                taskId: payload.taskId,
                attemptIds: Array.isArray(payload.attemptIds) ? payload.attemptIds : [],
                idempotencyKey: payload.idempotencyKey,
                activeSeconds:
                  typeof payload.activeSeconds === 'number' && Number.isFinite(payload.activeSeconds)
                    ? Math.max(0, Math.round(payload.activeSeconds))
                    : 0,
                verification: payload.verification ?? 'practice_demo',
                accuracyPercent:
                  typeof payload.accuracyPercent === 'number' && Number.isFinite(payload.accuracyPercent)
                    ? Math.max(0, Math.min(100, payload.accuracyPercent))
                    : 0,
              }),
            });
            if (!res.ok) {
              await db.outbox.update(item.id, {
                lastError: `Server returned HTTP ${res.status}`,
              });
              continue;
            }
          }
        }
        await db.outbox.update(item.id, { status: 'synced', lastError: undefined });
        syncedCount += 1;
      }

      const remainingCount = await db.outbox.where('status').equals('pending').count();
      setPendingOutboxCount(remainingCount);
      if (syncedCount > 0) {
        pushToast({
          title: 'Offline progress reconciled',
          description: `${syncedCount} saved local item${syncedCount > 1 ? 's' : ''} verified safely.`,
          variant: 'success',
        });
      }
    } catch {
      // keep pending safely
    }
  }, [pushToast]);

  useEffect(() => {
    seedChemistryDemo().then(refreshProfile).catch(() => setLoading(false));
    Promise.resolve().then(() => {
      fetchCapabilities();
    });

    if (typeof window !== 'undefined') {
      queueMicrotask(() => setOnline(navigator.onLine));
      const onOnline = () => {
        setOnline(true);
        fetchCapabilities();
        syncOutbox();
      };
      const onOffline = () => setOnline(false);

      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      if ('serviceWorker' in navigator) {
        if (process.env.NODE_ENV === 'production') {
          navigator.serviceWorker.register('/sw.js').catch(() => undefined);
        } else {
          // Never cache dev chunks; unregister stale SWs and clear shell caches in development.
          navigator.serviceWorker
            .getRegistrations()
            .then((registrations) => {
              registrations.forEach((registration) => {
                registration.unregister().catch(() => undefined);
              });
            })
            .catch(() => undefined);
          if ('caches' in window) {
            caches
              .keys()
              .then((keys) => {
                keys
                  .filter((key) => key.startsWith('doit-ai-shell-'))
                  .forEach((key) => {
                    caches.delete(key).catch(() => undefined);
                  });
              })
              .catch(() => undefined);
          }
        }
      }

      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
  }, [fetchCapabilities, refreshProfile, syncOutbox]);

  // Global Cmd+K / Ctrl+K command palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Apply reduced-motion class when preference enabled
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (profile?.preferences.reducedMotion) {
      document.documentElement.classList.add('reduced-motion');
    } else {
      document.documentElement.classList.remove('reduced-motion');
    }
  }, [profile?.preferences.reducedMotion]);

  const updateProfile = useCallback(
    async (patch: Partial<LearnerProfile>) => {
      const current = profileRef.current ?? profile ?? (await ensureGuestProfile());
      const updated: LearnerProfile = {
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      profileRef.current = updated;
      setProfile(updated);
      await db.profiles.put(updated);
    },
    [profile]
  );

  const updatePreferences = useCallback(
    async (patch: Partial<LearnerPreferences>) => {
      const current = profileRef.current ?? profile ?? (await ensureGuestProfile());
      const updated: LearnerProfile = {
        ...current,
        preferences: {
          ...current.preferences,
          ...patch,
        },
        updatedAt: new Date().toISOString(),
      };
      profileRef.current = updated;
      setProfile(updated);
      await db.profiles.put(updated);
    },
    [profile]
  );

  const setStudyEnvironment = useCallback(
    async (env: StudyEnvironmentId) => {
      await updatePreferences({ studyEnvironment: env });
      pushToast({ title: 'Study environment updated', description: `Switched to ${env.replace('-', ' ')}`, variant: 'info' });
    },
    [pushToast, updatePreferences]
  );

  return (
    <AppContext.Provider
      value={{
        profile,
        loading,
        online,
        pendingOutboxCount,
        capabilities,
        commandOpen,
        setCommandOpen,
        toasts,
        pushToast,
        dismissToast,
        refreshProfile,
        updatePreferences,
        updateProfile,
        setStudyEnvironment,
        syncOutbox,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
