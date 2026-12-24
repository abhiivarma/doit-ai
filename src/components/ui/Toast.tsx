'use client';

import { X, Sparkles, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';

export function ToastViewport() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-4 md:left-auto md:right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.variant === 'xp' ? (
            <Sparkles className="w-4 h-4 text-[#FBBF24]" />
          ) : t.variant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
          ) : t.variant === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#FFD084]" />
          ) : (
            <Info className="w-4 h-4 text-[#4ADEB0]" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto rounded-[12px] bg-[#141516] border border-[#23252A] px-4 py-3 shadow-xl flex items-start gap-3"
          >
            <div className="mt-0.5 shrink-0">{icon}</div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[#F8FAFC]">{t.title}</p>
              {t.description && <p className="text-xs text-[#94A3B8] mt-0.5">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="text-[#94A3B8] hover:text-[#F8FAFC] p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
