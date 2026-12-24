'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Play,
  Upload,
  MessageSquare,
  Calendar,
  RotateCcw,
  Users,
  BarChart3,
  Sparkles,
  Search,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import type { StudyEnvironmentId } from '@/lib/contracts/entities';

interface CommandAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const { commandOpen, setCommandOpen, setStudyEnvironment } = useApp();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const router = useRouter();

  const actions = useMemo<CommandAction[]>(() => {
    const go = (href: string) => {
      setCommandOpen(false);
      router.push(href);
    };
    const switchEnv = (env: StudyEnvironmentId) => {
      setStudyEnvironment(env);
      setCommandOpen(false);
    };

    return [
      {
        id: 'start-study',
        label: 'Start study session (Half-life demo or Next task)',
        category: 'Focus',
        shortcut: 'S',
        icon: <Play className="w-4 h-4 text-[#4ADEB0]" />,
        run: () => go('/study/task-ck-02'),
      },
      {
        id: 'today-plan',
        label: "Open Today's study plan & tasks",
        category: 'Plan',
        shortcut: 'T',
        icon: <Calendar className="w-4 h-4 text-[#8B5CF6]" />,
        run: () => go('/today'),
      },
      {
        id: 'upload-material',
        label: 'Upload textbook, PDF, or study notes',
        category: 'Materials',
        shortcut: 'U',
        icon: <Upload className="w-4 h-4 text-[#B4A1FF]" />,
        run: () => go('/library'),
      },
      {
        id: 'ask-miko',
        label: 'Ask MIKO AI Tutor & Whiteboard',
        category: 'Tutor',
        shortcut: 'A',
        icon: <MessageSquare className="w-4 h-4 text-[#4ADEB0]" />,
        run: () => go('/tutor'),
      },
      {
        id: 'open-timetable',
        label: 'Open AI Timetable & Calendar',
        category: 'Schedule',
        icon: <Calendar className="w-4 h-4 text-[#FBBF24]" />,
        run: () => go('/calendar'),
      },
      {
        id: 'start-revision',
        label: 'Start Flashcard & Spaced Revision',
        category: 'Recall',
        icon: <RotateCcw className="w-4 h-4 text-[#4ADEB0]" />,
        run: () => go('/challenges'),
      },
      {
        id: 'create-room',
        label: 'Create or Join Private Study Room',
        category: 'Multiplayer',
        icon: <Users className="w-4 h-4 text-[#6366F1]" />,
        run: () => go('/rooms'),
      },
      {
        id: 'view-progress',
        label: 'View Study Analytics & Activity Heatmap',
        category: 'Analytics',
        icon: <BarChart3 className="w-4 h-4 text-[#B4A1FF]" />,
        run: () => go('/progress'),
      },
      {
        id: 'env-bedroom',
        label: 'Switch Study Environment: Cozy Midnight Bedroom',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#8B5CF6]" />,
        run: () => switchEnv('midnight-bedroom'),
      },
      {
        id: 'env-rainy',
        label: 'Switch Study Environment: Rainy Evening Desk',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#4ADEB0]" />,
        run: () => switchEnv('rainy-desk'),
      },
      {
        id: 'env-japanese',
        label: 'Switch Study Environment: Japanese Study Room',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#FBBF24]" />,
        run: () => switchEnv('japanese-room'),
      },
      {
        id: 'env-minimal',
        label: 'Switch Study Environment: Minimal Distraction-Free',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#94A3B8]" />,
        run: () => switchEnv('minimal-dark'),
      },
    ];
  }, [router, setCommandOpen, setStudyEnvironment]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    if (!commandOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCommandOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, commandOpen, filtered, setCommandOpen]);

  if (!commandOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-[14px] bg-[#0F1011] border border-[#23252A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#23252A]">
          <Search className="w-4 h-4 text-[#8A8F98] shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to study session, upload material, ask MIKO, change environment..."
            className="flex-1 bg-transparent text-sm text-[#F7F8F8] placeholder:text-[#62666D] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandOpen(false)}
            aria-label="Close palette"
            className="text-[#8A8F98] hover:text-[#F7F8F8] p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#8A8F98] py-8 text-center">No matching quick action found.</p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] text-left text-sm transition ${
                  idx === activeIndex
                    ? 'bg-[#18191B] text-[#F7F8F8] border border-[#30363D]'
                    : 'text-[#8A8F98] hover:bg-[#141516] hover:text-[#F7F8F8] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-[#62666D]">{item.category}</span>
                  {item.shortcut && (
                    <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#08090A] border border-[#23252A] text-[#8A8F98]">
                      {item.shortcut}
                    </kbd>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
