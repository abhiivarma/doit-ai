'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Upload, Clock, Languages, CheckCircle2, AlertTriangle } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { db, GUEST_OWNER_ID, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { extractMaterialLocally } from '@/features/learning/extract';
import { chunkExtractedPages } from '@/features/learning/chunk';
import { createId } from '@/lib/utils';
import type { StudyLanguage, ResponseFormat, StudyTask, Topic } from '@/lib/contracts/entities';

const GOAL_PRESETS = [
  { id: 'chem', title: 'AP Intermediate Chemistry practice', category: 'exam' as const, note: 'Chemical Kinetics & Coordination Compounds' },
  { id: 'python', title: 'Python Functions & Scope practice', category: 'skill' as const, note: 'Non-executed return prediction & code reasoning' },
  { id: 'custom', title: 'Custom Exam or Professional Skill', category: 'custom' as const, note: 'Paste your syllabus or upload a PDF' },
];

export default function OnboardingPage() {
  const router = useRouter();
  const { profile, updateProfile, updatePreferences, pushToast } = useApp();

  const [preset, setPreset] = useState<'chem' | 'python' | 'custom'>('custom');
  const [goalTitle, setGoalTitle] = useState('');
  const [examDate, setExamDate] = useState('');
  const [weekdayMins, setWeekdayMins] = useState(60);
  const [weekendMins, setWeekendMins] = useState(90);
  const [language, setLanguage] = useState<StudyLanguage>(profile?.language ?? 'en-IN');
  const [responseFormat, setResponseFormat] = useState<ResponseFormat>(profile?.responseFormat ?? 'mixed');
  const [confidence, setConfidence] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [mikoName, setMikoName] = useState(profile?.preferences.mikoName ?? 'MIKO');
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [pastedNotes, setPastedNotes] = useState('');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [extractedPages, setExtractedPages] = useState<Array<{ page: number; text: string }>>([]);
  const [saving, setSaving] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadStatus('Reading file locally...');
    const res = await extractMaterialLocally(file);
    if (res.ok) {
      setExtractedPages(res.pages.map((p) => ({ page: p.page, text: p.text })));
      setPastedNotes(res.pages.map((p) => p.text).join('\n\n'));
      setUploadStatus(`Extracted ${res.pages.length} page(s) locally at ₹0 cost.`);
      return;
    }
    if (res.isImage || file.type === 'application/pdf') {
      setUploadStatus('Extracting text from image via Sarvam Document AI...');
      const fd = new FormData();
      fd.append('file', file);
      fd.append('confirmCloudOcr', 'true');
      try {
        const ocrRes = await fetch('/api/materials/extract', { method: 'POST', body: fd });
        const ocrJson = (await ocrRes.json()) as {
          ok: boolean;
          data?: { pages: Array<{ page: number; text: string }> };
          error?: { message: string };
        };
        if (ocrJson.ok && ocrJson.data?.pages?.length) {
          setExtractedPages(ocrJson.data.pages);
          setPastedNotes(ocrJson.data.pages.map((p) => p.text).join('\n\n'));
          setUploadStatus(`Extracted ${ocrJson.data.pages.length} page(s) via Sarvam Document AI.`);
          return;
        }
        setUploadStatus(ocrJson.error?.message ?? 'Image attached — paste key syllabus points below.');
      } catch {
        setUploadStatus('Offline image attached — paste key syllabus points below.');
      }
      return;
    }
    setUploadStatus(res.reason ?? 'Could not extract file — please paste text below.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({
        displayName: displayName.trim(),
        language,
        responseFormat,
      });
      await updatePreferences({ mikoName: mikoName.trim() || 'MIKO' });

      if (preset === 'chem') {
        await seedChemistryDemo();
        router.push('/today');
        return;
      }
      if (preset === 'python') {
        await seedPythonTemplate();
        router.push('/today');
        return;
      }

      const cleanTitle = goalTitle.trim() || 'Focused Study Goal';
      const courseId = createId('course');
      const now = new Date().toISOString();

      const sourcePages =
        extractedPages.length > 0
          ? extractedPages
          : [
              {
                page: 1,
                text:
                  pastedNotes.trim() ||
                  `${cleanTitle}: Core principles, definitions, worked example, and self-check synthesis.`,
              },
            ];

      const matId = createId('mat');
      const sourceCode = 'SRC-01';
      const chunks = chunkExtractedPages({
        ownerId: GUEST_OWNER_ID,
        materialId: matId,
        courseId,
        sourceCode,
        pages: sourcePages,
      });

      // Ask /api/plan (respects Live Sarvam vs Practice Demo automatically)
      const planRes = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: cleanTitle,
          examDate: examDate || null,
          language,
          dailyMinutes: weekdayMins,
          chunks: chunks.slice(0, 6).map((c) => ({
            sourceId: c.sourceCode,
            page: c.page,
            title: c.title,
            excerpt: c.excerpt,
          })),
        }),
      });
      const planJson = (await planRes.json()) as {
        ok: boolean;
        data?: {
          tasks: Array<{
            title: string;
            chapterTitle: string;
            objective: string;
            completionEvidence: string;
            plannedMinutes: number;
            sourceIds: string[];
          }>;
        };
      };

      const plannedTasks = planJson.data?.tasks ?? [
        {
          title: `${cleanTitle} • Core Concept`,
          chapterTitle: cleanTitle,
          objective: 'Understand and explain the primary concept with evidence.',
          completionEvidence: 'Short recall explanation',
          plannedMinutes: 20,
          sourceIds: [sourceCode],
        },
      ];

      await db.courses.put({
        id: courseId,
        ownerId: GUEST_OWNER_ID,
        title: cleanTitle,
        goal: cleanTitle,
        category: 'custom',
        deadline: examDate ? new Date(`${examDate}T23:59:00`).toISOString() : null,
        availability: {
          mon: weekdayMins,
          tue: weekdayMins,
          wed: weekdayMins,
          thu: weekdayMins,
          fri: weekdayMins,
          sat: weekendMins,
          sun: weekendMins,
        },
        isDemoFixture: false,
        createdAt: now,
        updatedAt: now,
      });

      await db.materials.put({
        id: matId,
        ownerId: GUEST_OWNER_ID,
        courseId,
        sourceCode,
        filename: `${cleanTitle.slice(0, 32)}_notes.txt`,
        mimeType: 'text/plain',
        extractionState: extractedPages.length > 0 ? 'local_pdf' : 'manual',
        pageCount: sourcePages.length,
        createdAt: now,
      });

      await db.chunks.bulkPut(chunks);

      const topicsToPut: Topic[] = [];
      const tasksToPut: StudyTask[] = [];
      plannedTasks.forEach((pt, idx) => {
        const topicId = createId('topic');
        topicsToPut.push({
          id: topicId,
          ownerId: GUEST_OWNER_ID,
          courseId,
          parentId: null,
          chapterTitle: pt.chapterTitle,
          title: pt.title,
          confidence,
          orderIndex: idx + 1,
          createdAt: now,
        });
        tasksToPut.push({
          id: createId('task'),
          ownerId: GUEST_OWNER_ID,
          courseId,
          topicId,
          chapterTitle: pt.chapterTitle,
          questionGroup: `Block ${idx + 1}`,
          title: pt.title,
          objective: pt.objective,
          completionEvidence: pt.completionEvidence,
          marks: null,
          plannedMinutes: pt.plannedMinutes,
          orderIndex: idx + 1,
          dueAt: examDate ? new Date(`${examDate}T23:59:00`).toISOString() : null,
          status: 'pending',
          lockedByUser: false,
          sourceRefs: chunks.slice(0, 2).map((c) => c.id),
          createdAt: now,
          updatedAt: now,
        });
      });

      await db.topics.bulkPut(topicsToPut);
      await db.tasks.bulkPut(tasksToPut);

      pushToast({
        title: 'Study plan ready',
        description: `${tasksToPut.length} achievable blocks generated for ${cleanTitle}.`,
        variant: 'success',
      });
      router.push(`/plan/${courseId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4ADEB0]">
            <Sparkles className="w-3.5 h-3.5" />
            Goal &amp; Capacity Setup
          </span>
          <h1 className="font-heading text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            Build your achievable study plan
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Choose a starter course or supply your own goal, schedule capacity, language, and source notes.
          </p>
        </header>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Preset Picker */}
          <div className="grid sm:grid-cols-3 gap-3">
            {GOAL_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id as 'chem' | 'python' | 'custom')}
                className={`rounded-[12px] p-4 text-left border transition ${
                  preset === p.id
                    ? 'bg-[#161B22] border-[#3FB950] text-[#F0F6FC]'
                    : 'bg-[#0F1011] border-[#23252A] text-[#8A8F98] hover:border-[#34343A]'
                }`}
              >
                <p className="font-heading text-sm font-semibold text-[#F7F8F8]">{p.title}</p>
                <p className="text-xs mt-1 text-[#8A8F98]">{p.note}</p>
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block text-xs font-medium text-[#F0F6FC]">
                  Exam or Skill Goal
                  <input
                    required
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    placeholder="e.g., Organic Mechanisms, SQL Joins, Physics Optics"
                    className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
                  />
                </label>
                <label className="block text-xs font-medium text-[#F0F6FC]">
                  Optional Target / Exam Date
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC]"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F0F6FC]">
                    Paste Syllabus / Chapter Notes or Upload Image / PDF
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#161B22] border border-[#30363D] text-xs text-[#8DD6FF] cursor-pointer hover:border-[#8DD6FF]">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Image / PDF / TXT
                    <input
                      type="file"
                      accept="image/*,.pdf,.txt,.md"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </label>
                </div>
                {uploadStatus && (
                  <p className="text-xs text-[#3FB950] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {uploadStatus}
                  </p>
                )}
                <textarea
                  value={pastedNotes}
                  onChange={(e) => setPastedNotes(e.target.value)}
                  rows={4}
                  placeholder="Paste key syllabus points, formulas, or questions you want broken into daily blocks..."
                  className="w-full rounded-[8px] bg-[#08090A] border border-[#30363D] p-3 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
                />
              </div>
            </div>
          )}

          {/* Schedule, Language & MIKO Preferences */}
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
            <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#3FB950]" />
              Daily Availability &amp; Companion Preferences
            </h2>

            <div className="grid sm:grid-cols-3 gap-4">
              <label className="block text-xs font-medium text-[#F7F8F8]">
                Your Name (Optional)
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Abhi"
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
                />
              </label>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Weekday Focus Minutes
                <input
                  type="number"
                  min={15}
                  max={480}
                  value={weekdayMins}
                  onChange={(e) => setWeekdayMins(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
                />
              </label>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Weekend Focus Minutes
                <input
                  type="number"
                  min={15}
                  max={600}
                  value={weekendMins}
                  onChange={(e) => setWeekendMins(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
                />
              </label>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <label className="block text-xs font-medium text-[#F7F8F8]">
                <span className="inline-flex items-center gap-1">
                  <Languages className="w-3.5 h-3.5 text-[#8DD6FF]" />
                  Study Language
                </span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as StudyLanguage)}
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
                >
                  <option value="en-IN">English (India)</option>
                  <option value="te-IN">Telugu (తెలుగు + Romanized)</option>
                  <option value="mixed-te-en">Mixed Telugu-English</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Preferred Recall Format
                <select
                  value={responseFormat}
                  onChange={(e) => setResponseFormat(e.target.value as ResponseFormat)}
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
                >
                  <option value="mixed">Voice + Text</option>
                  <option value="voice">Voice First (Viva)</option>
                  <option value="text">Typed Recall First</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-[#F7F8F8]">
                Rename Companion
                <input
                  value={mikoName}
                  onChange={(e) => setMikoName(e.target.value)}
                  maxLength={20}
                  className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8]"
                />
              </label>
            </div>

            <div>
              <span className="text-xs font-medium text-[#F7F8F8]">
                Starting Confidence (1 = Needs help, 5 = Confident): {confidence}/5
              </span>
              <input
                type="range"
                min={1}
                max={5}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                className="w-full mt-2 accent-[#3FB950]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <Button type="submit" variant="mint" size="lg" disabled={saving}>
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Structuring Plan...' : 'Build & Open Study Plan'}
            </Button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
