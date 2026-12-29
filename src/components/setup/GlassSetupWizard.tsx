'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckSquare,
  Clock,
  GraduationCap,
  Loader2,
  Mic,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { VoiceRecorder } from '@/components/recall/Recorder';
import { useApp } from '@/components/providers/AppProvider';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID } from '@/lib/local/db';
import { STUDY_LANGUAGE_OPTIONS } from '@/lib/i18n/languages';
import { chunkExtractedPages, sortChunksInOrder } from '@/features/learning/chunk';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import {
  buildExamStudySchedule,
  CLASS_LEVEL_OPTIONS,
  getSampleSyllabusForClass,
  parseAndSortChapters,
  type ParsedSyllabusChapter,
} from '@/features/learning/syllabusChapters';
import { sfx } from '@/features/miko/sfx';
import { createId } from '@/lib/utils';
import type {
  MikoAnimationState,
  StudyLanguage,
  StudyMaterial,
  StudyTask,
  Topic,
} from '@/lib/contracts/entities';

export type WizardStep = 1 | 2 | 3 | 4 | 5;

const STEP_LABELS: Array<{ step: WizardStep; label: string; mikoState: MikoAnimationState; badge: string; tip: string }> = [
  {
    step: 1,
    label: 'Class',
    mikoState: 'greeting',
    badge: 'Step 1 • Class & Goal',
    tip: '"Tell me which class or exam you are studying for — I will tailor the pacing around you."',
  },
  {
    step: 2,
    label: 'Camera & Mic',
    mikoState: 'curious',
    badge: 'Step 2 • Local Permissions',
    tip: '"Camera & mic stay 100% on-device — zero video is ever recorded or shared."',
  },
  {
    step: 3,
    label: 'Syllabus',
    mikoState: 'reading',
    badge: 'Step 3 • Upload or Explain',
    tip: '"Upload your book PDF/photo or explain your chapters aloud — I will sort every lesson in order."',
  },
  {
    step: 4,
    label: 'Chapters',
    mikoState: 'thinking',
    badge: 'Step 4 • Tick Chapters',
    tip: '"Click the boxes next to the lessons you need right now to build your exact focus queue."',
  },
  {
    step: 5,
    label: 'Exam Date',
    mikoState: 'celebrating',
    badge: 'Step 5 • Exam Timing Plan',
    tip: '"Pick your exam date and daily hours — I already balanced study days + revision buffer!"',
  },
];

function getFutureDateIso(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalIsoTimestamp(dateIso: string, hhmmss: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const parsed = new Date(`${dateIso}T${hhmmss}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function deriveSubjectFromSyllabus(fileName: string, extractedText: string): string {
  const cleanedFileName = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const isGenericCaptureName =
    /^(?:screenshot|screen\s*shot|img|image|photo|whatsapp\s*image|dsc|pxl|cam|scan|untitled)(?:[\s\d_-]*)$/i.test(
      cleanedFileName
    ) || /^screenshot\s+\d{4}/i.test(cleanedFileName);

  if (!isGenericCaptureName && cleanedFileName.length >= 2) {
    return cleanedFileName.slice(0, 64);
  }

  const syllabusMatch = extractedText.match(/\b([A-Za-z0-9][A-Za-z0-9\s&.-]{2,48}?)\s+syllabus\b/i);
  if (syllabusMatch?.[1]) {
    const cleaned = syllabusMatch[1]
      .replace(/^according to (?:the\s+)?/i, '')
      .replace(/^for\s+/i, '')
      .trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 64);
  }

  const firstHeading = extractedText
    .split('\n')
    .map((line) => line.replace(/^\[Page\s+\d+\]\s*/i, '').replace(/^#+\s*/, '').trim())
    .find(
      (line) =>
        line.length >= 3 &&
        line.length <= 64 &&
        !/^(?:chapter|unit|lesson|module|part|topic|section|\d+[.)])\b/i.test(line) &&
        !/^(?:syllabus|table of contents|contents|index|page\s+\d+)$/i.test(line)
    );
  return firstHeading ? firstHeading.slice(0, 64) : '';
}

export function GlassSetupWizard({
  onStepMetaChange,
}: {
  onStepMetaChange?: (meta: (typeof STEP_LABELS)[number]) => void;
}) {
  const router = useRouter();
  const { profile, capabilities, updateProfile, updatePreferences, pushToast } = useApp();

  const [step, setStep] = useState<WizardStep>(1);
  const [classLevel, setClassLevel] = useState<string>('Class 12 / Inter 2nd Year');
  const [learnerName, setLearnerName] = useState<string>(profile?.displayName ?? '');
  const [subjectTitle, setSubjectTitle] = useState<string>('');
  const [language, setLanguage] = useState<StudyLanguage>(profile?.language ?? 'en-IN');

  // Step 2: Camera & Mic permissions
  const [camPerm, setCamPerm] = useState<'idle' | 'granted' | 'denied' | 'skipped'>('idle');
  const [micPerm, setMicPerm] = useState<'idle' | 'granted' | 'denied' | 'skipped'>('idle');
  const [permBusy, setPermBusy] = useState(false);

  // Step 3: Syllabus upload / explain
  const [syllabusText, setSyllabusText] = useState<string>('');
  const [extractedPages, setExtractedPages] = useState<Array<{ page: number; text: string }>>([]);
  const [uploadExtractionState, setUploadExtractionState] =
    useState<StudyMaterial['extractionState']>('manual');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [extractBusy, setExtractBusy] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const uploadSeqRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);
  const autoDerivedSubjectRef = useRef<string>('');

  // Step 4: Sorted chapters with checkbox tick state
  const [chapters, setChapters] = useState<ParsedSyllabusChapter[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  // Step 5: Exam date & daily timing
  const [examDate, setExamDate] = useState<string>(() => getFutureDateIso(14));
  const [dailyMinutes, setDailyMinutes] = useState<number>(60);
  const [savingPlan, setSavingPlan] = useState(false);

  const replaceImagePreviewUrl = (nextUrl: string | null) => {
    if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = nextUrl;
    setImagePreviewUrl(nextUrl);
  };

  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const goToStep = (next: WizardStep) => {
    sfx.unlock();
    sfx.play('click');
    setStep(next);
    const meta = STEP_LABELS[next - 1];
    if (meta) onStepMetaChange?.(meta);
  };

  const requestHardwarePermissions = async (wantCam: boolean, wantMic: boolean) => {
    sfx.unlock();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      if (wantCam) setCamPerm('denied');
      if (wantMic) setMicPerm('denied');
      pushToast({
        title: 'Browser camera/mic API unavailable here',
        description: 'You can continue smoothly — all timers, syllabus tools, and text/voice modes stay unlocked.',
        variant: 'info',
      });
      return;
    }

    setPermBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: wantCam ? { width: { ideal: 640 }, height: { ideal: 480 } } : false,
        audio: wantMic ? { echoCancellation: true, noiseSuppression: true } : false,
      });
      stream.getTracks().forEach((t) => t.stop());
      if (wantCam) setCamPerm('granted');
      if (wantMic) setMicPerm('granted');
      sfx.play('complete');
      pushToast({
        title: wantCam && wantMic ? 'Camera & Mic allowed' : wantCam ? 'Camera allowed' : 'Microphone allowed',
        description: 'Local presence checks & Sarvam voice features are ready.',
        variant: 'success',
      });
    } catch {
      if (wantCam) setCamPerm('denied');
      if (wantMic) setMicPerm('denied');
      pushToast({
        title: 'Permission skipped or blocked',
        description: 'No problem — you can enable Camera/Mic anytime inside the Study Room.',
        variant: 'info',
      });
    } finally {
      setPermBusy(false);
    }
  };

  const handleSyllabusFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || extractBusy) return;

    const seq = ++uploadSeqRef.current;
    const effectiveClassLevel = classLevel.trim() || 'General Studies';

    sfx.unlock();
    sfx.play('click');
    setExtractBusy(true);
    setUploadError(null);
    setExtractedPages([]);
    setUploadExtractionState('manual');
    setUploadedFileName(file.name);
    setUploadStatus(`Reading ${file.name} with Sarvam Document Reader...`);

    const isImageFile =
      file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name);
    if (isImageFile) {
      replaceImagePreviewUrl(URL.createObjectURL(file));
    } else {
      replaceImagePreviewUrl(null);
    }

    try {
      const res = await readDocumentWithSarvamOrLocal(file, {
        preferSarvamReader: true,
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
        language,
      });

      if (uploadSeqRef.current !== seq) return;

      if (res.ok && res.pages.length > 0) {
        const sortedPages = [...res.pages].sort((a, b) => a.page - b.page);
        setExtractedPages(sortedPages.map((p) => ({ page: p.page, text: p.text })));
        setUploadExtractionState(res.extractionState);
        const joined = sortedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');
        setSyllabusText(joined);

        const derivedSubject = deriveSubjectFromSyllabus(file.name, joined);
        const canUpdateSubject =
          !subjectTitle.trim() || subjectTitle.trim() === autoDerivedSubjectRef.current;
        if (derivedSubject && canUpdateSubject) {
          autoDerivedSubjectRef.current = derivedSubject;
          setSubjectTitle(derivedSubject);
        }
        const nextSubject = canUpdateSubject && derivedSubject ? derivedSubject : subjectTitle.trim();

        const parsedPreview = parseAndSortChapters(joined, nextSubject || effectiveClassLevel);
        setChapters(parsedPreview);
        const initialChecked: Record<string, boolean> = {};
        parsedPreview.forEach((ch) => {
          initialChecked[ch.id] = ch.defaultSelected;
        });
        setSelectedIds(initialChecked);

        setUploadStatus(
          `${res.usedSarvamDocAi ? 'Sarvam Document Reader extracted' : 'Loaded'} ${sortedPages.length} page(s) from "${file.name}" (${parsedPreview.length} chapter/topic item(s) detected). Click "Sort Lessons & Select Chapters" below!`
        );
      } else {
        setUploadStatus(null);
        setUploadError(
          res.note ||
            `Could not read text from "${file.name}". Upload a sharper cropped photo, paste the text below, or explain it aloud.`
        );
      }
    } catch (err) {
      if (uploadSeqRef.current !== seq) return;
      setUploadStatus(null);
      setUploadError(
        err instanceof Error
          ? `Could not read "${file.name}": ${err.message}`
          : `Could not read "${file.name}". Please retry, paste text below, or explain it aloud.`
      );
    } finally {
      if (uploadSeqRef.current === seq) {
        setExtractBusy(false);
      }
    }
  };

  const handleSortAndProceedToChapters = () => {
    if (extractBusy) {
      pushToast({ title: 'Still reading your uploaded syllabus — one moment!', variant: 'info' });
      return;
    }
    const starterSyllabusLabel =
      classLevel.trim() && !classLevel.includes('Class 12')
        ? `Load ${classLevel.trim()} Syllabus`
        : 'Load Class 12 Syllabus';
    const rawInput = syllabusText.trim();
    if (!rawInput) {
      setUploadError(
        `Please upload a readable syllabus image/PDF, explain your chapters aloud, paste topics below, or click "${starterSyllabusLabel}".`
      );
      pushToast({ title: 'Syllabus needed first', description: 'Upload, speak, or paste your chapters to continue.', variant: 'warning' });
      return;
    }
    setUploadError(null);
    const effectiveClassLevel = classLevel.trim() || 'General Studies';
    const parsed = parseAndSortChapters(rawInput, subjectTitle.trim() || effectiveClassLevel);
    setChapters(parsed);
    const initialChecked: Record<string, boolean> = {};
    parsed.forEach((ch) => {
      initialChecked[ch.id] = ch.defaultSelected;
    });
    setSelectedIds(initialChecked);
    goToStep(4);
  };

  const selectedChapters = useMemo(
    () => chapters.filter((ch) => Boolean(selectedIds[ch.id])).sort((a, b) => a.orderNumber - b.orderNumber),
    [chapters, selectedIds]
  );

  const examPlan = useMemo(
    () =>
      buildExamStudySchedule({
        selectedChapters,
        examDateIso: examDate,
        dailyMinutes,
      }),
    [selectedChapters, examDate, dailyMinutes]
  );

  const handleFinishSetup = async () => {
    if (savingPlan) return;
    if (selectedChapters.length === 0) {
      pushToast({ title: 'Select at least 1 chapter box first', variant: 'warning' });
      return;
    }

    sfx.unlock();
    setSavingPlan(true);
    try {
      const effectiveClassLevel = classLevel.trim() || 'General Studies';
      const safeExamDateIso = toLocalIsoTimestamp(examDate, '23:59:00');
      const displayExamDate = safeExamDateIso ? examDate : getFutureDateIso(14);

      await updateProfile({
        ...(learnerName.trim() ? { displayName: learnerName.trim() } : {}),
        language,
      });
      await updatePreferences({
        classLevel: effectiveClassLevel,
        ...(camPerm === 'granted' || micPerm === 'granted'
          ? {
              cameraEnabled: camPerm === 'granted',
              micEnabled: micPerm === 'granted',
            }
          : {}),
      });

      const courseId = createId('course');
      const matId = createId('mat');
      const sourceCode = 'SYL-01';
      const now = new Date().toISOString();
      const courseTitle = subjectTitle.trim()
        ? `${effectiveClassLevel} • ${subjectTitle.trim()}`
        : `${effectiveClassLevel} Study Plan`;

      const pagesForDb =
        extractedPages.length > 0
          ? extractedPages
          : selectedChapters.map((c, idx) => ({
              page: c.page ?? idx + 1,
              text: `${c.label}: ${c.title}\n${c.summary}`,
            }));

      const chunks = sortChunksInOrder(
        chunkExtractedPages({
          ownerId: GUEST_OWNER_ID,
          materialId: matId,
          courseId,
          sourceCode,
          pages: pagesForDb,
        })
      );

      await db.courses.put({
        id: courseId,
        ownerId: GUEST_OWNER_ID,
        title: courseTitle,
        goal: `${courseTitle} (${selectedChapters.length} chapters before ${displayExamDate})`,
        category:
          effectiveClassLevel.toLowerCase().includes('jee') ||
          effectiveClassLevel.toLowerCase().includes('competitive')
            ? 'exam'
            : 'custom',
        deadline: safeExamDateIso,
        availability: {
          mon: dailyMinutes,
          tue: dailyMinutes,
          wed: dailyMinutes,
          thu: dailyMinutes,
          fri: dailyMinutes,
          sat: dailyMinutes,
          sun: dailyMinutes,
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
        filename: `${subjectTitle.trim() || effectiveClassLevel} Syllabus`,
        mimeType: 'text/plain',
        extractionState: extractedPages.length > 0 ? uploadExtractionState : 'manual',
        pageCount: pagesForDb.length,
        createdAt: now,
      });

      if (chunks.length > 0) {
        await db.chunks.bulkPut(chunks);
      }

      const topicRecords: Topic[] = selectedChapters.map((ch, idx) => ({
        id: createId('topic'),
        ownerId: GUEST_OWNER_ID,
        courseId,
        parentId: null,
        chapterTitle: ch.label,
        title: `${ch.label}: ${ch.title}`,
        confidence: 3,
        orderIndex: idx,
        isBossUnlocked: false,
        createdAt: now,
      }));
      await db.topics.bulkPut(topicRecords);

      // Build ordered StudyTasks mapped directly onto the exam-date timetable days
      const tasks: StudyTask[] = [];
      let orderCounter = 0;
      const topicByChapterId = new Map<string, Topic>();
      selectedChapters.forEach((ch, idx) => {
        topicByChapterId.set(ch.id, topicRecords[idx]);
      });

      for (const day of examPlan.days) {
        const localDueIso = toLocalIsoTimestamp(day.dateIso, '18:00:00') ?? now;
        for (const item of day.items) {
          const matchedTopic = topicByChapterId.get(item.chapterId) ?? topicRecords[0];
          const chMeta = selectedChapters.find((c) => c.id === item.chapterId);
          const matchingChunk = chunks.find((c) => c.page === (chMeta?.page ?? 1)) ?? chunks[0];
          tasks.push({
            id: createId('task'),
            ownerId: GUEST_OWNER_ID,
            courseId,
            topicId: matchedTopic.id,
            chapterTitle: day.isRevisionDay ? 'Exam Revision' : item.chapterLabel,
            questionGroup: day.isRevisionDay ? 'Revision & Mock Recall' : 'Chapter Study',
            title: `${item.chapterLabel} • ${item.title}`,
            objective: chMeta?.summary || `Master ${item.title} (${day.dateLabel} • ${item.timingLabel}).`,
            completionEvidence: `Scheduled ${day.dateLabel} (${item.timingLabel}) • Verified recall`,
            marks: null,
            plannedMinutes: item.minutes,
            orderIndex: orderCounter++,
            dueAt: localDueIso,
            status: 'pending',
            lockedByUser: true,
            isBossChallenge: day.isRevisionDay,
            sourceRefs: matchingChunk ? [matchingChunk.id] : [sourceCode],
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      await db.tasks.bulkPut(tasks);
      setSavedActiveCourseId(courseId);

      sfx.play('complete');
      pushToast({
        title: `Plan ready! ${selectedChapters.length} chapter(s) scheduled`,
        description: `${examPlan.daysUntilExam} days until exam (${displayExamDate}). Starting with ${selectedChapters[0].label}.`,
        variant: 'success',
      });
      router.push('/today');
    } catch (err) {
      pushToast({
        title: 'Could not save study plan',
        description: err instanceof Error ? err.message : 'Please retry building your plan.',
        variant: 'warning',
      });
    } finally {
      setSavingPlan(false);
    }
  };

  return (
    <div
      data-testid="glass-setup-wizard"
      className="relative overflow-hidden rounded-[18px] bg-[#101218]/65 backdrop-blur-2xl border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] p-4 sm:p-6 space-y-5"
    >
      {/* Subtle Internal Glass Specular Rim */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-16 w-64 h-64 rounded-full bg-[#5E6AD2]/15 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 -right-12 w-56 h-56 rounded-full bg-[#27A644]/10 blur-3xl"
      />

      {/* Frosted Step Bar */}
      <div className="relative z-10 flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-3.5">
        {STEP_LABELS.map((item) => {
          const active = step === item.step;
          const done = step > item.step;
          return (
            <button
              key={item.step}
              type="button"
              aria-current={active ? 'step' : undefined}
              onClick={() => {
                if (item.step < step || (item.step === 4 && chapters.length > 0)) {
                  goToStep(item.step);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition backdrop-blur-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] ${
                active
                  ? 'bg-[#5E6AD2]/25 text-[#F7F8F8] border-[#5E6AD2]/60 shadow-[0_0_20px_rgba(94,106,210,0.2)]'
                  : done
                    ? 'bg-[#27A644]/15 text-[#3FB950] border-[#27A644]/35 hover:bg-[#27A644]/25'
                    : 'bg-white/[0.03] text-[#8A8F98] border-white/[0.08]'
              }`}
            >
              <span className="font-timer tabular-nums">
                {done ? '✓' : `${item.step}.`}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => router.push('/today')}
          className="ml-auto text-[11px] font-medium text-[#94A3B8] hover:text-[#F7F8F8] px-2 py-1 rounded-[7px] border border-transparent hover:border-white/[0.1] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2]"
        >
          Skip to Today →
        </button>
      </div>

      {/* STEP 1: Which class are you studying? */}
      {step === 1 && (
        <div className="relative z-10 space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9AA5F6]">
              <GraduationCap className="w-3.5 h-3.5" />
              Step 1 of 5
            </span>
            <h2 className="font-heading text-balance text-xl sm:text-2xl font-semibold text-[#F7F8F8] mt-1">
              Which class are you studying?
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed mt-1">
              Choose your class or degree level and optional subject so DOIT AI adapts lesson depth &amp; timing.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {CLASS_LEVEL_OPTIONS.map((opt) => {
              const selected = classLevel === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    sfx.unlock();
                    sfx.play('click');
                    setClassLevel(opt);
                  }}
                  className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border transition backdrop-blur-md cursor-pointer ${
                    selected
                      ? 'bg-[#5E6AD2]/30 text-[#F7F8F8] border-[#5E6AD2] shadow-[0_0_20px_rgba(94,106,210,0.25)]'
                      : 'bg-white/[0.04] text-[#CBD5E1] border-white/[0.1] hover:bg-white/[0.08]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block space-y-1.5 text-xs text-[#CBD5E1]">
              <span>Class / Standard (Editable)</span>
              <input
                type="text"
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                placeholder="e.g., Class 12 CBSE or 2nd Year B.Tech"
                className="w-full rounded-[10px] bg-black/40 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
            <label className="block space-y-1.5 text-xs text-[#CBD5E1]">
              <span>Subject / Book (Optional)</span>
              <input
                type="text"
                value={subjectTitle}
                onChange={(e) => setSubjectTitle(e.target.value)}
                placeholder="e.g., Maths, Physics, Python"
                className="w-full rounded-[10px] bg-black/40 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
            <label className="block space-y-1.5 text-xs text-[#CBD5E1]">
              <span>Your Name (Optional)</span>
              <input
                type="text"
                value={learnerName}
                onChange={(e) => setLearnerName(e.target.value)}
                placeholder="Optional (e.g., Abhi)"
                className="w-full rounded-[10px] bg-black/40 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex flex-wrap items-center gap-2 text-xs text-[#CBD5E1] max-w-full">
              <span>Sarvam Voice Language:</span>
              <select
                aria-label="Study language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as StudyLanguage)}
                style={{ colorScheme: 'dark' }}
                className="max-w-full rounded-[9px] bg-black/45 border border-white/[0.15] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-2.5 py-1.5 text-xs text-[#F7F8F8]"
              >
                {STUDY_LANGUAGE_OPTIONS.map((langOpt) => (
                  <option key={langOpt.id} value={langOpt.id}>
                    {langOpt.label} — {langOpt.nativeLabel}
                  </option>
                ))}
              </select>
            </label>

            <Button
              type="button"
              variant="mint"
              data-testid="setup-step1-next"
              onClick={() => goToStep(2)}
            >
              Next step
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Allow your camera and mic */}
      {step === 2 && (
        <div className="relative z-10 space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9AA5F6]">
              <ShieldCheck className="w-3.5 h-3.5" />
              Step 2 of 5
            </span>
            <h2 className="font-heading text-balance text-xl sm:text-2xl font-semibold text-[#F7F8F8] mt-1">
              Allow your camera and mic
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed mt-1">
              Camera keeps focus checks 100% local on your laptop; Mic unlocks Sarvam live voice Q&amp;A &amp; syllabus explanation.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-[12px] bg-white/[0.04] backdrop-blur-md border border-white/[0.1] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-[#F7F8F8]">
                  <Camera className="w-4 h-4 text-[#5E6AD2]" />
                  Camera Presence
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full border ${
                    camPerm === 'granted'
                      ? 'bg-[#27A644]/20 text-[#3FB950] border-[#27A644]/40'
                      : camPerm === 'denied'
                        ? 'bg-[#D29922]/15 text-[#F0B45C] border-[#D29922]/40'
                        : 'bg-white/[0.05] text-[#94A3B8] border-white/[0.1]'
                  }`}
                >
                  {camPerm === 'granted' ? 'Allowed ✓' : camPerm === 'denied' ? 'Optional' : 'Not requested'}
                </span>
              </div>
              <p className="text-xs text-[#94A3B8]">
                Zero frames recorded or sent. Detects leaving desk &amp; physical book study locally.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={permBusy}
                onClick={() => requestHardwarePermissions(true, false)}
                className="w-full"
              >
                <Camera className="w-3.5 h-3.5" />
                {camPerm === 'granted' ? 'Camera Allowed ✓' : 'Allow Camera'}
              </Button>
            </div>

            <div className="rounded-[12px] bg-white/[0.04] backdrop-blur-md border border-white/[0.1] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-[#F7F8F8]">
                  <Mic className="w-4 h-4 text-[#27A644]" />
                  Sarvam Voice Mic
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full border ${
                    micPerm === 'granted'
                      ? 'bg-[#27A644]/20 text-[#3FB950] border-[#27A644]/40'
                      : micPerm === 'denied'
                        ? 'bg-[#D29922]/15 text-[#F0B45C] border-[#D29922]/40'
                        : 'bg-white/[0.05] text-[#94A3B8] border-white/[0.1]'
                  }`}
                >
                  {micPerm === 'granted' ? 'Allowed ✓' : micPerm === 'denied' ? 'Optional' : 'Not requested'}
                </span>
              </div>
              <p className="text-xs text-[#94A3B8]">
                Talk directly with MIKO, speak your syllabus aloud, and answer oral recall checks.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={permBusy}
                onClick={() => requestHardwarePermissions(false, true)}
                className="w-full"
              >
                <Mic className="w-3.5 h-3.5" />
                {micPerm === 'granted' ? 'Mic Allowed ✓' : 'Allow Mic'}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => goToStep(1)}>
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </Button>
              <Button
                type="button"
                variant="violet"
                size="sm"
                disabled={permBusy}
                onClick={() => requestHardwarePermissions(true, true)}
              >
                Allow Camera &amp; Mic Together
              </Button>
            </div>

            <Button
              type="button"
              variant="mint"
              data-testid="setup-step2-next"
              onClick={() => goToStep(3)}
            >
              Next: Upload or Explain Syllabus
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Upload your syllabus or explain your syllabus */}
      {step === 3 && (
        <div className="relative z-10 space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9AA5F6]">
              <BookOpen aria-hidden="true" className="w-3.5 h-3.5" />
              Step 3 of 5
            </span>
            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#5E6AD2]/15 text-[#CBD5E1] border border-[#5E6AD2]/35">
              Sarvam Document AI + Voice
            </span>
            <h2 className="font-heading text-balance text-xl sm:text-2xl font-semibold text-[#F7F8F8] mt-1">
              Upload your syllabus or explain your syllabus
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed mt-1">
              Upload a full book PDF/photo/DOCX, speak your chapters by voice, or paste lessons — we will sort all lessons automatically.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="cursor-pointer rounded-[12px] bg-white/[0.04] hover:bg-white/[0.07] border border-dashed border-white/[0.18] focus-within:ring-2 focus-within:ring-[#5E6AD2] p-3.5 flex items-center gap-3 transition">
              <div className="w-9 h-9 rounded-[9px] bg-[#5E6AD2]/20 border border-[#5E6AD2]/40 flex items-center justify-center shrink-0">
                {extractBusy ? (
                  <Loader2 className="w-4 h-4 text-[#9AA5F6] animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 text-[#9AA5F6]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#F7F8F8]">
                  {extractBusy ? 'Reading syllabus...' : 'Upload Book Syllabus (PDF / Image / DOCX)'}
                </p>
                <p className="text-[11px] text-[#94A3B8] truncate">
                  Sarvam Document Reader + local PDF extraction
                </p>
              </div>
              <input
                type="file"
                disabled={extractBusy}
                accept=".pdf,.txt,.md,.docx,.zip,.png,.jpg,.jpeg,.webp,.tif,.tiff"
                onChange={handleSyllabusFileUpload}
                className="sr-only"
              />
            </label>

            <div className="rounded-[12px] bg-white/[0.04] border border-white/[0.1] p-3 flex flex-col justify-center">
              <VoiceRecorder
                language={language}
                liveSarvamReady={capabilities.liveSarvamReady}
                autoSendOnSilence
                compact
                label="Explain Syllabus by Voice"
                onTranscript={(spoken) => {
                  setUploadError(null);
                  setExtractedPages([]);
                  setUploadExtractionState('manual');
                  setChapters([]);
                  setSyllabusText((prev) => (prev.trim() ? `${prev.trim()}\n${spoken}` : spoken));
                  setUploadStatus(`Heard syllabus speech: "${spoken.slice(0, 60)}..."`);
                }}
              />
            </div>
          </div>

          {imagePreviewUrl && (
            <div className="flex items-center gap-3 rounded-[10px] bg-white/[0.04] border border-white/[0.1] p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreviewUrl}
                alt={uploadedFileName || 'Uploaded syllabus preview'}
                className="w-16 h-16 rounded-[7px] object-cover border border-white/[0.15] shrink-0"
              />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-medium text-[#F7F8F8] truncate">{uploadedFileName || 'Uploaded syllabus image'}</p>
                <p className="text-[11px] text-[#94A3B8]">
                  {extractBusy
                    ? 'Extracting exact text with Sarvam Document Reader...'
                    : syllabusText.trim()
                      ? 'Extracted text loaded into the box below — inspect or click Next!'
                      : 'Waiting for readable syllabus text.'}
                </p>
              </div>
            </div>
          )}

          {uploadError && (
            <p
              role="alert"
              className="text-xs text-[#F0B45C] bg-[#D29922]/12 border border-[#D29922]/35 rounded-[8px] px-3 py-2"
            >
              {uploadError}
            </p>
          )}

          {uploadStatus && (
            <p className="text-xs text-[#3FB950] bg-[#27A644]/10 border border-[#27A644]/25 rounded-[8px] px-3 py-2">
              {uploadStatus}
            </p>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="wizard-syllabus-textarea" className="text-[#CBD5E1] font-medium">
                Book Chapters / Syllabus Content
              </label>
              <button
                type="button"
                onClick={() => {
                  sfx.play('click');
                  const effectiveClassLevel = classLevel.trim() || 'General Studies';
                  setUploadError(null);
                  setExtractedPages([]);
                  setUploadExtractionState('manual');
                  setChapters([]);
                  replaceImagePreviewUrl(null);
                  setUploadedFileName(null);
                  setSyllabusText(getSampleSyllabusForClass(effectiveClassLevel));
                  setUploadStatus(`Loaded ${effectiveClassLevel} syllabus chapters (intentionally unordered to preview auto-sorting!).`);
                }}
                className="text-[11px] text-[#9AA5F6] hover:text-white underline cursor-pointer"
              >
                {classLevel.trim() && !classLevel.includes('Class 12')
                  ? `Load ${classLevel.trim()} Syllabus`
                  : 'Load Class 12 Syllabus'}
              </button>
            </div>
            <textarea
              id="wizard-syllabus-textarea"
              rows={4}
              value={syllabusText}
              onChange={(e) => {
                setSyllabusText(e.target.value);
                setExtractedPages([]);
                setUploadExtractionState('manual');
                setChapters([]);
                if (e.target.value.trim()) setUploadError(null);
              }}
              placeholder="Upload your syllabus photo/PDF above, speak aloud, or paste chapters here (e.g., Chapter 1: ...)"
              className="w-full rounded-[10px] bg-black/45 border border-white/[0.12] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] p-3 text-xs text-[#F7F8F8] placeholder:text-[#8594AA]"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => goToStep(2)}>
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>

            <Button
              type="button"
              variant="mint"
              data-testid="setup-step3-next"
              onClick={handleSortAndProceedToChapters}
            >
              Sort Lessons &amp; Select Chapters
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 4: Sorted chapters with clickable tick boxes */}
      {step === 4 && (
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9AA5F6]">
                <CheckSquare aria-hidden="true" className="w-3.5 h-3.5" />
                Step 4 of 5 • Auto-Sorted in Book Order
              </span>
              <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#27A644]/15 text-[#7CE396] border border-[#27A644]/35">
                Sarvam Sorted Syllabus
              </span>
              <h2 className="font-heading text-balance text-xl sm:text-2xl font-semibold text-[#F7F8F8] mt-1">
                Tick the chapters you want to study
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed mt-0.5">
                Click any chapter box below to check/tick or uncheck it. Only ticked lessons go into your exam timetable.
              </p>
            </div>

            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  chapters.forEach((c) => {
                    next[c.id] = true;
                  });
                  setSelectedIds(next);
                }}
                className="px-2.5 py-1 rounded-[7px] bg-white/[0.06] border border-white/[0.12] text-[#F7F8F8] hover:bg-white/[0.1] cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds({})}
                className="px-2.5 py-1 rounded-[7px] bg-white/[0.04] border border-white/[0.08] text-[#94A3B8] hover:text-[#F7F8F8] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div
            data-lenis-prevent
            className="max-h-64 overflow-y-auto pr-1 space-y-2"
          >
            {chapters.map((ch) => {
              const checked = Boolean(selectedIds[ch.id]);
              return (
                <button
                  key={ch.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  data-testid={`chapter-box-${ch.orderNumber}`}
                  onClick={() => {
                    sfx.unlock();
                    sfx.play('click');
                    setSelectedIds((prev) => ({ ...prev, [ch.id]: !prev[ch.id] }));
                  }}
                  className={`w-full text-left rounded-[11px] px-3.5 py-2.5 border transition backdrop-blur-md flex items-start gap-3 cursor-pointer ${
                    checked
                      ? 'bg-[#5E6AD2]/15 border-[#5E6AD2]/55 shadow-[0_0_24px_rgba(94,106,210,0.14)]'
                      : 'bg-white/[0.03] border-white/[0.08] opacity-75 hover:opacity-100 hover:bg-white/[0.05]'
                  }`}
                >
                  {/* Tactile Tick Box */}
                  <span
                    aria-hidden
                    className={`mt-0.5 w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition ${
                      checked
                        ? 'bg-[#27A644] border-[#27A644] text-white shadow-[0_0_12px_rgba(39,166,68,0.45)]'
                        : 'bg-black/40 border-white/[0.25] text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-medium text-[#F7F8F8]">
                        <span className="text-[#9AA5F6] font-semibold mr-1.5">{ch.label}:</span>
                        {ch.title}
                      </span>
                      <span className="text-[11px] font-timer tabular-nums px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#CBD5E1]">
                        {ch.estimatedMinutes}m
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94A3B8] mt-0.5 line-clamp-1">{ch.summary}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
            <div className="flex items-center gap-3">
              <Button type="button" variant="ghost" size="sm" onClick={() => goToStep(3)}>
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </Button>
              <span className="text-xs text-[#CBD5E1]">
                Selected: <strong>{selectedChapters.length}</strong> of {chapters.length} lessons (
                {selectedChapters.reduce((sum, c) => sum + c.estimatedMinutes, 0)}m total)
              </span>
            </div>

            <Button
              type="button"
              variant="mint"
              disabled={selectedChapters.length === 0}
              data-testid="setup-step4-next"
              onClick={() => goToStep(5)}
            >
              Next: When is your exam?
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 5: When is your exam? + Dynamic Timing Plan */}
      {step === 5 && (
        <div className="relative z-10 space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#3FB950]">
              <Calendar className="w-3.5 h-3.5" />
              Step 5 of 5
            </span>
            <h2 className="font-heading text-balance text-xl sm:text-2xl font-semibold text-[#F7F8F8] mt-1">
              When is your exam?
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed mt-0.5">
              Based on your exam date and the {selectedChapters.length} chapter(s) you ticked, here is your timed daily plan.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-[12px] bg-white/[0.04] border border-white/[0.1] p-3.5 space-y-2">
              <label htmlFor="wizard-exam-date" className="block text-xs font-medium text-[#CBD5E1]">
                Exam Date
              </label>
              <input
                id="wizard-exam-date"
                type="date"
                min={getFutureDateIso(0)}
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                style={{ colorScheme: 'dark' }}
                className="w-full rounded-[8px] bg-black/50 border border-white/[0.15] focus:border-[#5E6AD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E6AD2] px-3 py-1.5 text-sm text-[#F7F8F8]"
              />
              <div className="flex flex-wrap gap-1.5">
                {[5, 10, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setExamDate(getFutureDateIso(d))}
                    className="px-2 py-0.5 rounded-[6px] bg-white/[0.05] border border-white/[0.1] text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    In {d}d
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[12px] bg-white/[0.04] border border-white/[0.1] p-3.5 space-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]">
                <Clock className="w-3.5 h-3.5 text-[#9AA5F6]" />
                Daily Study Timing Budget
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {[45, 60, 90, 120].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDailyMinutes(mins)}
                    className={`py-1.5 rounded-[8px] text-xs font-timer tabular-nums border transition cursor-pointer ${
                      dailyMinutes === mins
                        ? 'bg-[#5E6AD2]/30 text-white border-[#5E6AD2]'
                        : 'bg-white/[0.04] text-[#94A3B8] border-white/[0.1] hover:text-white'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Daily window starts 6:00 PM • Auto-pairs breaks &amp; recall
              </p>
            </div>
          </div>

          {/* Calculated Exam-Date Chapter Timing Schedule Preview */}
          <div className="rounded-[12px] bg-black/35 border border-white/[0.1] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#F7F8F8]">
                <Sparkles className="w-3.5 h-3.5 text-[#5E6AD2]" />
                {examPlan.daysUntilExam} Days to Exam • ~{examPlan.recommendedDailyMinutes}m/day
              </span>
              <span className="text-[11px] text-[#3FB950]">{examPlan.revisionDaysCount} Revision Day(s) Reserved</span>
            </div>
            <p className="text-[11px] text-[#94A3B8]">{examPlan.paceNote}</p>

            <div data-lenis-prevent className="max-h-40 overflow-y-auto pr-1 space-y-1.5">
              {examPlan.days.map((day) => (
                <div
                  key={day.dayIndex}
                  className={`rounded-[9px] px-3 py-2 border text-xs flex flex-col gap-1 ${
                    day.isRevisionDay
                      ? 'bg-[#27A644]/10 border-[#27A644]/30'
                      : 'bg-white/[0.03] border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between font-medium text-[#F7F8F8]">
                    <span>
                      Day {day.dayIndex} • {day.dateLabel}
                      {day.isRevisionDay && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-[#27A644]/20 text-[#3FB950]">
                          Revision Buffer
                        </span>
                      )}
                    </span>
                    <span className="font-timer tabular-nums text-[11px] text-[#CBD5E1]">
                      {day.totalMinutes}m
                    </span>
                  </div>
                  {day.items.map((item) => (
                    <div
                      key={item.chapterId}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#CBD5E1] pl-2 border-l border-white/[0.12]"
                    >
                      <span>
                        <strong className="text-[#9AA5F6]">{item.chapterLabel}:</strong> {item.title}
                      </span>
                      <span className="font-timer tabular-nums text-[#94A3B8]">
                        {item.timingLabel} ({item.minutes}m)
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => goToStep(4)}>
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Chapters
            </Button>

            <Button
              type="button"
              variant="mint"
              disabled={savingPlan || selectedChapters.length === 0}
              data-testid="setup-finish-btn"
              onClick={handleFinishSetup}
            >
              {savingPlan ? 'Building Plan...' : 'Build Study Plan & Start Day 1'}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
