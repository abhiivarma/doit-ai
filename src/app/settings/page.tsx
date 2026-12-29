'use client';

import { useEffect, useState } from 'react';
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
import { CHEMISTRY_COURSE_ID } from '@/fixtures/chemistry';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import {
  exportAllLocalData,
  resetAllLocalData,
  seedChemistryDemo,
} from '@/lib/local/db';
import { STUDY_LANGUAGE_OPTIONS } from '@/lib/i18n/languages';
import { getMikoGreeting } from '@/features/miko/phrases';
import { speechQueue } from '@/features/miko/speechQueue';
import { clearSprintState } from '@/features/session/day1Sprint';
import type { CoachingTone, StudyLanguage } from '@/lib/contracts/entities';

export default function SettingsPage() {
  const { profile, loading, capabilities, updateProfile, updatePreferences, refreshProfile, pushToast } =
    useApp();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [testedLangPreview, setTestedLangPreview] = useState<{ label: string; text: string; romanized?: string } | null>(null);

  useEffect(() => {
    return () => {
      speechQueue.stopAll();
    };
  }, []);

  const handleExport = async () => {
    try {
      const data = await exportAllLocalData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `doit-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ title: 'Exported study records JSON', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not export local records.',
        variant: 'warning',
      });
    }
  };

  const handleResetLocal = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      speechQueue.stopAll();
      await resetAllLocalData();
      clearSprintState();
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem('doit_always_on_voice');
          const keysToRemove: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (k && (k.startsWith('doit-ai:room-') || k === 'doit-ai:active-course')) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => window.localStorage.removeItem(k));
        } catch {
          // ignore storage restriction
        }
      }
      await seedChemistryDemo();
      setSavedActiveCourseId(CHEMISTRY_COURSE_ID);
      await refreshProfile();
      setTestedLangPreview(null);
      setConfirmReset(false);
      pushToast({
        title: 'Local guest workspace reset',
        description: 'Fresh Chemistry starter course restored with clean progress.',
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Could not reset local workspace.',
        variant: 'warning',
      });
    } finally {
      setResetting(false);
    }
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
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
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
                style={{ colorScheme: 'dark' }}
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
              Show Romanized phonetic captions alongside Indian regional scripts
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

        {/* Presence Check Timing */}
        <section
          aria-label="Presence Check Timing"
          className="rounded-[12px] bg-[#0F1011] border border-[#D29922]/40 p-5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#8A8F98]">
                Presence Check Timing
              </span>
              <h2 className="font-heading text-sm font-semibold text-[#F0B45C] flex items-center gap-2 mt-0.5">
                <Clock className="w-4 h-4" />
                Accelerated Presence Checks
              </h2>
            </div>
            <input
              type="checkbox"
              aria-label="Enable accelerated presence checks"
              disabled={loading}
              checked={profile?.preferences.demoPresenceThresholds ?? false}
              onChange={(e) => updatePreferences({ demoPresenceThresholds: e.target.checked })}
              className="accent-[#E3B341] w-4 h-4 cursor-pointer disabled:opacity-50"
            />
          </div>
          <p className="text-xs text-[#8A8F98]">
            Shortens webcam absence checks to 2s/2s/8s (default 3s/3s/30s). Never alters elapsed time, camera input, or XP.
          </p>
        </section>

        {/* System Status & Cost Guard + 7 Sarvam APIs + 10 Indian Languages Matrix */}
        <section className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#27A644]" />
              Sarvam AI Stack (7 Integrated APIs) &amp; ₹0 Budget Guard
            </h2>
            <span className="text-[#8A8F98]">
              Active Mode:{' '}
              <strong className="text-[#F7F8F8]">
                {capabilities.liveSarvamReady ? 'Live Sarvam' : 'Offline Local Mode'}
              </strong>{' '}
              • ₹{capabilities.remainingInr} remaining
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              'Sarvam 105B Chat (/v2/chat/completions)',
              'Saaras v4 STT (/speech-to-text)',
              'Bulbul v3 TTS (/text-to-speech)',
              'Document AI (/doc-ai/v1/job/parse)',
              'Mayura v1 Translate (/translate)',
              'Transliterate (/transliterate)',
              'Language ID (/text-lid)',
            ].map((prod) => (
              <span
                key={prod}
                className="px-2.5 py-1 rounded-full bg-[#141516] border border-[#23252A] text-[11px] text-[#D0D6E0]"
              >
                {prod}
              </span>
            ))}
          </div>

          <div className="pt-2 border-t border-[#23252A] space-y-2">
            <p className="font-medium text-[#D0D6E0]">
              10 Indian Regional Languages + English &amp; Tenglish (Click any language to switch &amp; preview Sarvam voice):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {STUDY_LANGUAGE_OPTIONS.map((langOpt) => {
                const active = profile?.language === langOpt.id;
                return (
                  <button
                    key={langOpt.id}
                    type="button"
                    onClick={() => {
                      speechQueue.unlockAudio();
                      void updateProfile({ language: langOpt.id });
                      const greeting = getMikoGreeting({
                        displayName: profile?.displayName,
                        language: langOpt.id,
                        coachingTone: profile?.preferences.coachingTone ?? 'gentle',
                      });
                      setTestedLangPreview({
                        label: `${langOpt.label} (${langOpt.nativeLabel})`,
                        text: greeting.text,
                        romanized: greeting.romanizedCaption,
                      });
                      if (profile?.preferences.muted || profile?.preferences.textOnlyMode) {
                        pushToast({
                          title: `Switched to ${langOpt.label}`,
                          description: profile.preferences.muted
                            ? 'Speech audio is currently muted above — caption preview updated.'
                            : 'Text-only mode is active — caption preview updated.',
                          variant: 'info',
                        });
                        return;
                      }
                      speechQueue.configure({
                        muted: profile?.preferences.muted ?? false,
                        volume: profile?.preferences.volume ?? 0.85,
                        textOnly: profile?.preferences.textOnlyMode ?? false,
                        voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
                        voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
                      });
                      speechQueue.speak({
                        id: `lang-test-${langOpt.id}-${Date.now()}`,
                        priority: 2,
                        speaker: langOpt.defaultSpeaker,
                        text: greeting.text,
                        romanizedCaption: greeting.romanizedCaption,
                        language: langOpt.id,
                      });
                    }}
                    className={`px-2.5 py-1 rounded-[7px] border text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[#5E6AD2]/25 border-[#5E6AD2] text-[#F7F8F8]'
                        : 'bg-[#141516] border-[#23252A] text-[#D0D6E0] hover:border-[#34343A]'
                    }`}
                  >
                    {langOpt.label} · {langOpt.nativeLabel}
                  </button>
                );
              })}
            </div>
            {testedLangPreview && (
              <div className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-3 space-y-1">
                <p className="text-[11px] font-semibold text-[#9AA5F6]">{testedLangPreview.label}</p>
                <p className="text-sm text-[#F7F8F8]">{testedLangPreview.text}</p>
                {testedLangPreview.romanized && (
                  <p className="text-xs text-[#8A8F98] italic">Romanized: {testedLangPreview.romanized}</p>
                )}
              </div>
            )}
          </div>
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
                <Button variant="danger" disabled={resetting} onClick={handleResetLocal}>
                  {resetting ? 'Resetting...' : 'Confirm Reset Workspace'}
                </Button>
                <Button variant="ghost" disabled={resetting} onClick={() => setConfirmReset(false)}>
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
