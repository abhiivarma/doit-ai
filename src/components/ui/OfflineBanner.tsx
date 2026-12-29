'use client';

import { WifiOff, RefreshCw } from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';

export function OfflineBanner() {
  const { online, pendingOutboxCount, syncOutbox } = useApp();

  if (online && pendingOutboxCount === 0) return null;

  return (
    <div
      role="status"
      className="w-full bg-[#141516] border-b border-[#D29922]/40 px-4 py-2 text-xs text-[#F0B45C] flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2">
        <WifiOff aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
        {!online ? (
          <span>
            Offline mode active — timer, local notes, Practice Demo recall, and IndexedDB progress keep working safely.
          </span>
        ) : (
          <span>
            Connection restored — {pendingOutboxCount} saved offline item{pendingOutboxCount > 1 ? 's' : ''} ready to reconcile.
          </span>
        )}
      </div>
      {online && pendingOutboxCount > 0 && (
        <button
          type="button"
          onClick={syncOutbox}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[8px] bg-[#D29922]/20 border border-[#D29922]/40 text-[#FCD38D] hover:bg-[#D29922]/30 font-medium"
        >
          <RefreshCw aria-hidden="true" className="w-3 h-3" />
          Reconcile now
        </button>
      )}
    </div>
  );
}
