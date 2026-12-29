'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('DOIT AI boundary caught error:', error.message);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-[14px] bg-[#0F1011] border border-[#23252A] p-6 space-y-4">
        <div className="flex items-center gap-3 text-[#F0B45C]">
          <AlertTriangle aria-hidden="true" className="w-5 h-5 shrink-0" />
          <h1 className="font-heading text-lg font-semibold text-[#F7F8F8]">
            Something paused unexpectedly
          </h1>
        </div>
        <p className="text-sm text-[#8A8F98] leading-relaxed">
          Your local study progress, timer segments, and recall drafts remain safely saved in your browser.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-[8px] bg-[#F7F8F8] text-[#08090A] border border-white/80 font-medium px-4 min-h-[40px] text-sm hover:bg-[#FFFFFF] transition cursor-pointer"
          >
            <RotateCcw aria-hidden="true" className="w-4 h-4" />
            Recover view
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-[8px] bg-[#141516] border border-[#23252A] text-[#F7F8F8] font-medium px-4 min-h-[40px] text-sm hover:bg-[#191A1B] transition"
          >
            <Home aria-hidden="true" className="w-4 h-4" />
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
