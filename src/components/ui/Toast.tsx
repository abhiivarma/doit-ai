'use client';

import { X, Sparkles, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';

export function ToastViewport() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 inset-x-4 md:inset-x-auto md:right-6 z-50 flex flex-col gap-2 md:w-full md:max-w-sm pointer-events-none"
    >
      {toasts.map((t) => {
        const icon =
          t.variant === 'xp' ? (
            <Sparkles aria-hidden="true" className="w-4 h-4 text-[#E3B341]" />
          ) : t.variant === 'success' ? (
            <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-[#27A644]" />
          ) : t.variant === 'warning' ? (
            <AlertTriangle aria-hidden="true" className="w-4 h-4 text-[#D29922]" />
          ) : (
            <Info aria-hidden="true" className="w-4 h-4 text-[#5E6AD2]" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto rounded-[12px] bg-[#141516] border border-[#23252A] px-4 py-3 shadow-xl flex items-start gap-3"
          >
            <div className="mt-0.5 shrink-0">{icon}</div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[#F7F8F8]">{t.title}</p>
              {t.description && <p className="text-xs text-[#8A8F98] mt-0.5">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="text-[#8A8F98] hover:text-[#F7F8F8] min-w-[32px] min-h-[32px] flex items-center justify-center rounded-[6px] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
