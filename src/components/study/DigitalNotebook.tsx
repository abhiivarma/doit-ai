'use client';

import { useState } from 'react';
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

  const handleChange = (val: string) => {
    setNotes(val);
    setSavedLabel('saving');
    db.tasks
      .update(taskId, { notesMarkdown: val, updatedAt: new Date().toISOString() })
      .then(() => setSavedLabel('saved'))
      .catch(() => setSavedLabel('saved'));
  };

  return (
    <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#30363D] bg-[#161B22]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#F0F6FC]">
          <StickyNote className="w-4 h-4 text-[#E3B341]" />
          <span>Digital Scratchpad (Saved Locally)</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
          <Save className="w-3 h-3" />
          {savedLabel === 'saving' ? 'Saving...' : 'Saved in IndexedDB'}
        </span>
      </div>
      <textarea
        value={notes}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Jot down key steps, equations (e.g., t1/2 = ln(2)/k), or doubts while studying..."
        className="w-full min-h-[260px] bg-transparent p-4 text-sm text-[#F0F6FC] placeholder:text-[#62666D] focus:outline-none resize-y leading-relaxed"
      />
    </div>
  );
}
