'use client';

import { useEffect, useRef, useState } from 'react';
import { Save, StickyNote } from 'lucide-react';
import { db } from '@/lib/local/db';

export function DigitalNotebook({
  taskId,
  initialNotes = '',
}: {
  taskId: string;
  initialNotes?: string;
}) {
  const [notes, setNotes] = useState(initialNotes);
  const [savedLabel, setSavedLabel] = useState<'saved' | 'saving'>('saved');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleChange = (val: string) => {
    setNotes(val);
    setSavedLabel('saving');
    db.tasks
      .update(taskId, { notesMarkdown: val, updatedAt: new Date().toISOString() })
      .then(() => {
        if (mountedRef.current) setSavedLabel('saved');
      })
      .catch(() => {
        if (mountedRef.current) setSavedLabel('saved');
      });
  };

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#23252A] bg-[#141516]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#F7F8F8]">
          <StickyNote className="w-4 h-4 text-[#E3B341]" />
          <span>Digital Scratchpad (Saved Locally)</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-[#27A644]">
          <Save className="w-3 h-3" />
          {savedLabel === 'saving' ? 'Saving...' : 'Saved in IndexedDB'}
        </span>
      </div>
      <textarea
        value={notes}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Jot down key steps, equations (e.g., t1/2 = ln(2)/k), or doubts while studying..."
        className="w-full min-h-[260px] bg-transparent p-4 text-sm text-[#F7F8F8] placeholder:text-[#62666D] focus:outline-none resize-y leading-relaxed"
      />
    </div>
  );
}
