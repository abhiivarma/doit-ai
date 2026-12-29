'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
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
  BookOpen,
  Map,
  Award,
  Settings,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import type { StudyEnvironmentId } from '@/lib/contracts/entities';

interface CommandAction {
  id: string;
  label: string;
  category: string;
  icon: React.ReactNode;
  run: () => void;
}

function CommandPaletteModal({
  setCommandOpen,
  setStudyEnvironment,
}: {
  setCommandOpen: (open: boolean) => void;
  setStudyEnvironment: (env: StudyEnvironmentId) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const router = useRouter();
  const listboxId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const actions = useMemo<CommandAction[]>(() => {
    const go = (href: string) => {
      setCommandOpen(false);
      router.push(href);
    };
    const switchEnv = (env: StudyEnvironmentId) => {
      setStudyEnvironment(env).catch(() => undefined);
      setCommandOpen(false);
    };

    return [
      {
        id: 'start-study',
        label: 'Start next study session (Active Course)',
        category: 'Focus',
        icon: <Play className="w-4 h-4 text-[#F7F8F8]" />,
        run: () => go('/study/next'),
      },
      {
        id: 'today-plan',
        label: "Open Dashboard & Today's study plan",
        category: 'Plan',
        icon: <Calendar className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/today'),
      },
      {
        id: 'courses-plan',
        label: 'Open Courses & Syllabus Plan Builder',
        category: 'Plan',
        icon: <BookOpen className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/plan'),
      },
      {
        id: 'roadmap-view',
        label: 'Open Learning Roadmap & Boss Battles',
        category: 'Progress',
        icon: <Map className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/roadmap'),
      },
      {
        id: 'upload-material',
        label: 'Upload textbook, PDF, or study notes',
        category: 'Materials',
        icon: <Upload className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/library'),
      },
      {
        id: 'ask-miko',
        label: 'Ask MIKO AI Tutor & Whiteboard',
        category: 'Tutor',
        icon: <MessageSquare className="w-4 h-4 text-[#5E6AD2]" />,
        run: () => go('/tutor'),
      },
      {
        id: 'open-timetable',
        label: 'Open AI Timetable & Calendar',
        category: 'Schedule',
        icon: <Calendar className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/calendar'),
      },
      {
        id: 'start-revision',
        label: 'Start Flashcard & Spaced Revision',
        category: 'Recall',
        icon: <RotateCcw className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/challenges'),
      },
      {
        id: 'create-room',
        label: 'Create or Join Private Study Room',
        category: 'Multiplayer',
        icon: <Users className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/rooms'),
      },
      {
        id: 'view-progress',
        label: 'View Study Analytics & Activity Heatmap',
        category: 'Analytics',
        icon: <BarChart3 className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/progress'),
      },
      {
        id: 'open-rewards',
        label: 'Open MIKO Armory & Rewards',
        category: 'Rewards',
        icon: <Award className="w-4 h-4 text-[#E3B341]" />,
        run: () => go('/rewards'),
      },
      {
        id: 'open-settings',
        label: 'Open Settings, Languages & Privacy',
        category: 'Settings',
        icon: <Settings className="w-4 h-4 text-[#8A8F98]" />,
        run: () => go('/settings'),
      },
      {
        id: 'env-bedroom',
        label: 'Switch Study Environment: Cozy Midnight Bedroom',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#5E6AD2]" />,
        run: () => switchEnv('midnight-bedroom'),
      },
      {
        id: 'env-rainy',
        label: 'Switch Study Environment: Rainy Evening Desk',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#8A8F98]" />,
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
        id: 'env-library',
        label: 'Switch Study Environment: Modern Library Hall',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#27A644]" />,
        run: () => switchEnv('modern-library'),
      },
      {
        id: 'env-cabin',
        label: 'Switch Study Environment: Mountain Cabin',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#8A8F98]" />,
        run: () => switchEnv('mountain-cabin'),
      },
      {
        id: 'env-lab',
        label: 'Switch Study Environment: Futuristic Lab',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#5E6AD2]" />,
        run: () => switchEnv('futuristic-lab'),
      },
      {
        id: 'env-space',
        label: 'Switch Study Environment: Orbital Study Pod',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#8A8F98]" />,
        run: () => switchEnv('space-station'),
      },
      {
        id: 'env-minimal',
        label: 'Switch Study Environment: Minimal Distraction-Free',
        category: 'Environment',
        icon: <Sparkles className="w-4 h-4 text-[#8A8F98]" />,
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

  const safeActiveIndex =
    filtered.length > 0 ? Math.max(0, Math.min(activeIndex, filtered.length - 1)) : 0;

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => {
      if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, []);

  useEffect(() => {
    const activeEl = optionRefs.current[safeActiveIndex];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [safeActiveIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCommandOpen(false);
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled])'
          )
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey) {
            if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
              e.preventDefault();
              last.focus();
            }
          } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (
        e.key === 'Enter' &&
        document.activeElement === inputRef.current &&
        filtered[safeActiveIndex]
      ) {
        e.preventDefault();
        filtered[safeActiveIndex].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered, safeActiveIndex, setCommandOpen]);

  const activeOptionId = filtered[safeActiveIndex]
    ? `${listboxId}-opt-${filtered[safeActiveIndex].id}`
    : undefined;

  return (
    <div
      data-lenis-prevent
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={() => setCommandOpen(false)}
    >
      <div
        ref={panelRef}
        data-lenis-prevent
        className="w-full max-w-xl rounded-[14px] bg-[#0F1011] border border-[#23252A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#23252A] focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#5E6AD2]">
          <Search aria-hidden="true" className="w-4 h-4 text-[#8A8F98] shrink-0" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded={true}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-label="Search commands"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to study session, upload material, ask MIKO, change environment..."
            className="flex-1 bg-transparent text-sm text-[#F7F8F8] placeholder:text-[#8594AA] focus:outline-none"
          />
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => setCommandOpen(false)}
            aria-label="Close palette"
            className="text-[#8A8F98] hover:text-[#F7F8F8] p-1.5 rounded-[6px]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div id={listboxId} role="listbox" className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-[#8A8F98] py-8 text-center">No matching quick action found.</p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                id={`${listboxId}-opt-${item.id}`}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                role="option"
                aria-selected={idx === safeActiveIndex}
                type="button"
                onClick={item.run}
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] text-left text-sm transition ${
                  idx === safeActiveIndex
                    ? 'bg-[#18191B] text-[#F7F8F8] border border-[#23252A]'
                    : 'text-[#8A8F98] hover:bg-[#141516] hover:text-[#F7F8F8] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </div>
                <span className="text-[11px] text-[#8A8F98] shrink-0">{item.category}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function CommandPalette() {
  const { commandOpen, setCommandOpen, setStudyEnvironment } = useApp();
  if (!commandOpen) return null;
  return (
    <CommandPaletteModal
      setCommandOpen={setCommandOpen}
      setStudyEnvironment={setStudyEnvironment}
    />
  );
}
