'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';

const EMPTY_SUBSCRIBE = () => () => {};
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Home,
  PlayCircle,
  BookOpen,
  Map,
  FolderOpen,
  Sparkles,
  Calendar,
  Swords,
  Users,
  BarChart3,
  Award,
  Settings,
  Flame,
  Coins,
  Search,
  Menu,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProvider';
import { calculateLevel } from '@/features/game/xp';
import { OfflineBanner } from './OfflineBanner';
import { CommandPalette } from './CommandPalette';
import { ToastViewport } from './Toast';

const NAV_ITEMS = [
  { href: '/today', label: 'Dashboard', icon: Home },
  { href: '/study/next', label: 'Study Room', icon: PlayCircle },
  { href: '/plan', label: 'My Courses', icon: BookOpen },
  { href: '/roadmap', label: 'Learning Roadmap', icon: Map },
  { href: '/library', label: 'Materials', icon: FolderOpen },
  { href: '/tutor', label: 'AI Tutor', icon: Sparkles },
  { href: '/calendar', label: 'Calendar', icon: Calendar },
  { href: '/challenges', label: 'Challenges', icon: Swords },
  { href: '/rooms', label: 'Study Rooms', icon: Users },
  { href: '/progress', label: 'Analytics', icon: BarChart3 },
  { href: '/rewards', label: 'Rewards', icon: Award },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  children,
  fullscreen = false,
}: {
  children: React.ReactNode;
  fullscreen?: boolean;
}) {
  const pathname = usePathname();
  const { profile, capabilities, setCommandOpen } = useApp();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = drawerPanelRef.current;
    if (panel) {
      const first = panel.querySelector<HTMLElement>('button, a[href]');
      first?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileDrawerOpen(false);
        return;
      }
      if (e.key === 'Tab' && panel) {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey) {
            if (document.activeElement === first || !panel.contains(document.activeElement)) {
              e.preventDefault();
              last.focus();
            }
          } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
        prevFocus.focus();
      }
    };
  }, [mobileDrawerOpen]);
  const todayLabel = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    () => ''
  );

  const xp = profile?.totalXp ?? 0;
  const levelInfo = calculateLevel(xp);
  const streak = profile?.streakDays ?? 0;
  const coins = profile?.coins ?? 0;

  if (fullscreen) {
    return (
      <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-3.5 focus:py-2 focus:rounded-[8px] focus:bg-[#4F5BC0] focus:text-[#FFFFFF] focus:text-xs focus:font-medium focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#9AA5F6]"
        >
          Skip to main content
        </a>
        <OfflineBanner />
        <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col focus:outline-none">{children}</main>
        <CommandPalette />
        <ToastViewport />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] flex flex-col md:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-3.5 focus:py-2 focus:rounded-[8px] focus:bg-[#4F5BC0] focus:text-[#FFFFFF] focus:text-xs focus:font-medium focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#9AA5F6]"
      >
        Skip to main content
      </a>
      {/* Desktop Left Navigation Rail — Linear Obsidian + Hairlines */}
      <aside className="hidden md:flex md:w-[236px] md:shrink-0 flex-col bg-[#0F1011] border-r border-[#23252A] sticky top-0 h-screen">
        <div className="h-14 px-4 flex items-center justify-between border-b border-[#23252A]">
          <Link href="/today" className="flex items-center gap-2.5">
            <Image src="/icons/doit-mark.svg" alt="DOIT AI" width={26} height={26} className="w-6.5 h-6.5 rounded-[7px]" />
            <div>
              <span className="font-heading font-semibold text-sm tracking-tight text-[#F7F8F8] block leading-none">
                DOIT AI
              </span>
              <span className="text-[10px] text-[#8A8F98] font-medium">with MIKO</span>
            </div>
          </Link>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${
              capabilities.liveSarvamReady
                ? 'bg-[#27A644]/12 text-[#27A644] border-[#27A644]/35'
                : 'bg-[#141516] text-[#8A8F98] border-[#23252A]'
            }`}
          >
            {capabilities.liveSarvamReady ? 'Live Sarvam' : 'Local Mode'}
          </span>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/'
                ? pathname === '/'
                : pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 py-2 rounded-[8px] text-[13px] font-medium transition min-h-[36px] ${
                  isActive
                    ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                    : 'text-[#8A8F98] hover:text-[#F7F8F8] hover:bg-[#141516] border border-transparent'
                }`}
              >
                <Icon aria-hidden="true" className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F7F8F8]' : 'text-[#8594AA]'}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Bottom Level & Profile Card */}
        <div className="p-3 border-t border-[#23252A] bg-[#0F1011]">
          <Link
            href="/rewards"
            prefetch={false}
            className="block rounded-[8px] bg-[#141516] border border-[#23252A] p-3 hover:bg-[#18191A] hover:border-[#34343A] transition"
          >
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-game font-semibold text-[#F7F8F8]">LVL {levelInfo.level}</span>
              <span className="font-timer text-[#8A8F98] tabular-nums">
                {levelInfo.currentLevelXp}/100 XP
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#08090A] overflow-hidden border border-[#23252A]/80">
              <div
                className="h-full bg-[#5E6AD2] rounded-full transition-all duration-300"
                style={{ width: `${levelInfo.progressPercent}%` }}
              />
            </div>
            <p className="text-[11px] text-[#8A8F98] mt-2 truncate">
              {profile?.displayName ? profile.displayName : 'Local Guest'} • {profile?.preferences?.mikoName ?? 'MIKO'}
            </p>
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        <OfflineBanner />

        {/* Top Context Navigation */}
        <header className="h-14 sticky top-0 z-20 bg-[#08090A]/90 backdrop-blur-md border-b border-[#23252A] px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileDrawerOpen}
              className="md:hidden rounded-[8px] p-2 bg-[#141516] border border-[#23252A] min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
            >
              <Menu aria-hidden="true" className="w-4 h-4" />
            </button>
            {todayLabel && (
              <span className="text-xs font-medium text-[#8A8F98] hidden sm:inline truncate">{todayLabel}</span>
            )}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open quick actions"
              className="inline-flex items-center gap-2 rounded-[8px] bg-[#0F1011] border border-[#23252A] px-2.5 sm:px-3 py-1.5 text-xs text-[#8A8F98] hover:text-[#F7F8F8] hover:border-[#34343A] transition min-h-[34px] shrink-0"
            >
              <Search aria-hidden="true" className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick actions</span>
              <kbd className="hidden sm:inline font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#08090A] border border-[#23252A] text-[#8A8F98]">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 md:gap-2.5 shrink-0 min-w-0">
            <Link
              href="/progress"
              prefetch={false}
              title="Daily study streak"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-[7px] bg-[#141516] border border-[#23252A] hover:border-[#34343A] text-xs font-timer font-medium text-[#D0D6E0] whitespace-nowrap shrink-0"
            >
              <Flame aria-hidden="true" className="w-3.5 h-3.5 text-[#E3B341]" />
              {streak}d
            </Link>
            <Link
              href="/rewards"
              prefetch={false}
              title="Total Experience Points"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-[7px] bg-[#141516] border border-[#23252A] hover:border-[#34343A] text-xs font-timer font-medium text-[#D0D6E0] whitespace-nowrap shrink-0"
            >
              <Sparkles aria-hidden="true" className="w-3.5 h-3.5 text-[#5E6AD2]" />
              {xp} XP
            </Link>
            <Link
              href="/rewards"
              prefetch={false}
              title="Study Coins"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-[#141516] border border-[#23252A] hover:border-[#34343A] text-xs font-timer font-medium text-[#D0D6E0] whitespace-nowrap shrink-0"
            >
              <Coins aria-hidden="true" className="w-3.5 h-3.5 text-[#8A8F98]" />
              {coins}
            </Link>
            <Link
              href="/settings"
              prefetch={false}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 rounded-[7px] bg-[#0F1011] border border-[#23252A] text-xs font-medium text-[#F7F8F8] hover:bg-[#141516] min-h-[32px] whitespace-nowrap shrink-0 max-w-[104px] sm:max-w-[168px]"
            >
              <span className="w-2 h-2 rounded-full bg-[#27A644] shrink-0" />
              <span className="truncate">{profile?.displayName || 'Guest'}</span>
            </Link>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-[1240px] mx-auto px-4 md:px-6 py-6 focus:outline-none">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0F1011]/95 backdrop-blur-md border-t border-[#23252A] px-2 py-1.5 flex items-center justify-around"
      >
        {[
          { href: '/today', label: 'Dashboard', icon: Zap },
          { href: '/study/next', label: 'Study', icon: PlayCircle },
          { href: '/rooms', label: 'Rooms', icon: Users },
          { href: '/library', label: 'Materials', icon: FolderOpen },
          { href: '/progress', label: 'Progress', icon: BarChart3 },
        ].map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center min-w-[56px] min-h-[44px] rounded-[8px] text-[11px] font-medium ${
                active ? 'text-[#F7F8F8]' : 'text-[#8A8F98]'
              }`}
            >
              <Icon aria-hidden="true" className="w-4 h-4 mb-0.5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div
          data-lenis-prevent
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="fixed inset-0 z-50 bg-black/70 md:hidden flex"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            ref={drawerPanelRef}
            data-lenis-prevent
            className="w-72 bg-[#0F1011] border-r border-[#23252A] h-full p-4 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <span className="font-heading font-semibold text-[#F7F8F8]">DOIT AI Navigation</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-[#8A8F98] hover:text-[#F7F8F8] rounded-[6px]"
              >
                <X aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>
            <div data-lenis-prevent className="flex-1 overflow-y-auto space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-[8px] text-sm min-h-[42px] ${
                      isActive
                        ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                        : 'text-[#F7F8F8] hover:bg-[#141516] border border-transparent'
                    }`}
                  >
                    <Icon aria-hidden="true" className="w-4 h-4 text-[#D0D6E0]" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <CommandPalette />
      <ToastViewport />
    </div>
  );
}
