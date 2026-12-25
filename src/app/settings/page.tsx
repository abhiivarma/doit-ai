'use client';

import { useState } from 'react';
import {
  Settings as SettingsIcon,
  ShieldCheck,
  Download,
  Trash2,
  Volume2,
  Cpu,
  Clock,
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import {
  exportAllLocalData,
  resetAllLocalData,
  seedChemistryDemo,
} from '@/lib/local/db';
import { STUDY_LANGUAGE_OPTIONS } from '@/lib/i18n/languages';
import type { CoachingTone, StudyLanguage } from '@/lib/contracts/entities';

export default function SettingsPage() {
  const { profile, capabilities, updateProfile, updatePreferences, refreshProfile, pushToast } =
    useApp();
  const [confirmReset, setConfirmReset] = useState(false);

  const handleExport = async () => {
    const data = await exportAllLocalData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `doit-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: 'Exported study records JSON', variant: 'success' });
  };

  const handleResetLocal = async () => {
    await resetAllLocalData();
    await seedChemistryDemo();
    await refreshProfile();
    setConfirmReset(false);
    pushToast({
      title: 'Local guest workspace reset',
      description: 'Fresh Chemistry sample restored with clean progress.',
      variant: 'info',
    });
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <header>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
            <SettingsIcon className="w-3.5 h-3.5" />
            Preferences, Accessibility &amp; Data Control
          </span>
          <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
            Settings &amp; Privacy Controls
          </h1>
        </header>

        {/* Language, Voice & Coaching */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[#D0D6E0]" />
            Language, Voice &amp; Companion Behavior
          </h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Display Name (for 15m checkpoint cues)
              <input
                value={profile?.displayName ?? ''}
                onChange={(e) => updateProfile({ displayName: e.target.value })}
                placeholder="Optional name (e.g. Abhi)"
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
              />
            </label>

            <label className="block text-xs font-medium text-[#F7F8F8]">
              Study Language
              <select
                value={profile?.language ?? 'en-IN'}
                onChange={(e) => updateProfile({ language: e.target.value as StudyLanguage })}
                style={{ colorScheme: 'dark' }}
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
              >
                {STUDY_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.nativeLabel})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-[#F7F8F8]">
              Coaching Tone
              <select
                value={profile?.preferences.coachingTone ?? 'gentle'}
                onChange={(e) =>
                  updatePreferences({ coachingTone: e.target.value as CoachingTone })
                }
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
              >
                <option value="gentle">Gentle &amp; Calm</option>
                <option value="energetic">Energetic Coach</option>
              </select>
            </label>

            <label className="block text-xs font-medium text-[#F7F8F8]">
              MIKO Name
              <input
                value={profile?.preferences.mikoName ?? 'MIKO'}
                onChange={(e) => updatePreferences({ mikoName: e.target.value || 'MIKO' })}
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 pt-2 text-xs text-[#F7F8F8]">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={profile?.preferences.romanizedTeluguCaptions ?? true}
                onChange={(e) => updatePreferences({ romanizedTeluguCaptions: e.target.checked })}
                className="accent-[#27A644]"
              />
              Show Romanized Telugu captions alongside Telugu script
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={profile?.preferences.muted ?? false}
                onChange={(e) => updatePreferences({ muted: e.target.checked })}
                className="accent-[#27A644]"
              />
              Mute MIKO speech audio
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={profile?.preferences.textOnlyMode ?? false}
                onChange={(e) => updatePreferences({ textOnlyMode: e.target.checked })}
                className="accent-[#27A644]"
              />
              Text-only mode (silent captions only)
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={profile?.preferences.lowPowerMode ?? false}
                onChange={(e) => updatePreferences({ lowPowerMode: e.target.checked })}
                className="accent-[#27A644]"
              />
              Low-Power Mode (uses lightweight SVG MIKO for 8GB RAM laptops)
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={profile?.preferences.reducedMotion ?? false}
                onChange={(e) => updatePreferences({ reducedMotion: e.target.checked })}
                className="accent-[#27A644]"
              />
              Reduced Motion
            </label>
          </div>
        </section>

        {/* Judge Demo Thresholds */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#D29922]/40 p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-semibold text-[#F0B45C] flex items-center gap-2">
              <Clock className="w-4 h-4" />
              Accelerated Presence Demo Setting (Simulation Thresholds Only)
            </h2>
            <input
              type="checkbox"
              aria-label="Enable accelerated demo presence thresholds"
              checked={profile?.preferences.demoPresenceThresholds ?? false}
              onChange={(e) => updatePreferences({ demoPresenceThresholds: e.target.checked })}
              className="accent-[#E3B341] w-4 h-4 cursor-pointer"
            />
          </div>
          <p className="text-xs text-[#8A8F98]">
            When enabled for the 90-second live demonstration, absence thresholds shorten from standard (5s cue / 15s prompt / 30s pause) to (2s / 5s / 8s). Never alters elapsed time, camera input, or XP.
          </p>
        </section>

        {/* System Status & Cost Guard */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-2 text-xs">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#27A644]" />
            Sarvam Integration &amp; ₹0 Budget Guard
          </h2>
          <p className="text-[#8A8F98]">
            Active Mode:{' '}
            <strong className="text-[#F7F8F8]">
              {capabilities.liveSarvamReady ? 'Live Sarvam' : 'Practice Demo (Local Deterministic)'}
            </strong>{' '}
            • Configured Budget Cap: ₹{capabilities.remainingInr} remaining
          </p>
        </section>

        {/* Privacy, Export & Reset */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
          <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#27A644]" />
            Data Ownership, Export &amp; Deletion
          </h2>
          <p className="text-xs text-[#8A8F98]">
            DOIT AI stores your guest records exclusively in browser IndexedDB. No webcam video or face templates are ever recorded.
          </p>

          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={handleExport}>
              <Download className="w-4 h-4" />
              Export My Records (JSON)
            </Button>

            {!confirmReset ? (
              <Button variant="danger" onClick={() => setConfirmReset(true)}>
                <Trash2 className="w-4 h-4" />
                Reset Local Guest Data
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Button variant="danger" onClick={handleResetLocal}>
                  Confirm Wipe &amp; Reseed Demo
                </Button>
                <Button variant="ghost" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
