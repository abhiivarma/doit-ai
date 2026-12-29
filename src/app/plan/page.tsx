'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, Plus, ArrowRight, CheckCircle2, ImagePlus, Loader2, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import { chunkExtractedPages } from '@/features/learning/chunk';
import { buildDatedExamTimetable } from '@/features/learning/planner';
import {
  craftOrderedAiStyleQuestionsLocally,
  type SeparatedQuestionItem,
} from '@/features/learning/questionSplit';
import { parseAndSortChapters } from '@/features/learning/syllabusChapters';
import { sfx } from '@/features/miko/sfx';
import { createId } from '@/lib/utils';
import type { Course, StudyMaterial, StudyTask, Topic } from '@/lib/contracts/entities';

function localIsoPlusDays(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function CoursesIndexPage() {
  const router = useRouter();
  const { capabilities, profile, pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);

  // Direct Image/Syllabus -> Course Plan Creator
  const [courseTitle, setCourseTitle] = useState('');
  const [dailyMinutesInput, setDailyMinutesInput] = useState('60');
  const [examDate, setExamDate] = useState('');
  const [examTime, setExamTime] = useState('09:00');
  const [preferredStartTime, setPreferredStartTime] = useState('18:00');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [syllabusText, setSyllabusText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const [extractIsError, setExtractIsError] = useState(false);

  const load = async () => {
    try {
      await seedChemistryDemo();
      const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.toArray()]);
      setCourses([...c].sort((a, b) => Number(a.isDemoFixture) - Number(b.isDemoFixture) || b.createdAt.localeCompare(a.createdAt)));
      setTasks(t);
    } catch (err) {
      pushToast({
        title: 'Could not refresh courses',
        description: err instanceof Error ? err.message : 'Local database error.',
        variant: 'warning',
      });
    }
  };

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setExamDate((prev) => prev || localIsoPlusDays(6));
    });
    async function init() {
      try {
        await seedChemistryDemo();
        const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.toArray()]);
        if (!active) return;
        setCourses([...c].sort((a, b) => Number(a.isDemoFixture) - Number(b.isDemoFixture) || b.createdAt.localeCompare(a.createdAt)));
        setTasks(t);
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load courses',
          description: err instanceof Error ? err.message : 'IndexedDB read failed.',
          variant: 'warning',
        });
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [pushToast]);

  const addPythonCourse = async () => {
    try {
      await seedPythonTemplate();
      await load();
      pushToast({ title: 'Python Starter Course ready', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Could not add Python template',
        description: err instanceof Error ? err.message : 'Local database error.',
        variant: 'warning',
      });
    }
  };

  const submitStructuredCourse = async (opts: {
    cleanTitle: string;
    rawContent: string;
    pages?: Array<{ page: number; text: string }>;
    fileName?: string | null;
    mimeType?: string;
    extractionState?: StudyMaterial['extractionState'];
    isImageUpload?: boolean;
  }) => {
    const rawContent = opts.rawContent.trim();
    if (!rawContent) {
      setExtractIsError(true);
      setExtractNote('No syllabus text extracted yet — upload a clear syllabus image/PDF or paste headings below.');
      pushToast({ title: 'Syllabus text required', description: 'Paste or upload readable syllabus topics first.', variant: 'warning' });
      return;
    }
    const cleanTitle = opts.cleanTitle.trim() || 'Uploaded Course Plan';
    const clampedDailyMinutes = Math.max(
      15,
      Math.min(480, Math.round(Number(dailyMinutesInput) || 60))
    );
    const resolvedExamDate = examDate || localIsoPlusDays(6);

    setBuilding(true);
    setExtractIsError(false);
    try {
      const courseId = createId('course');
      const matId = createId('mat');
      const existingMats = await db.materials.toArray();
      const maxCrsNum = existingMats.reduce((max, m) => {
        const match = m.sourceCode.match(/^CRS-(\d+)$/i);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      const sourceCode = `CRS-${String(maxCrsNum + 1).padStart(2, '0')}`;
      const now = new Date().toISOString();

      const pagesToSave =
        opts.pages && opts.pages.length > 0
          ? [...opts.pages].sort((a, b) => a.page - b.page)
          : [{ page: 1, text: rawContent }];
      const chunks = chunkExtractedPages({
        ownerId: GUEST_OWNER_ID,
        materialId: matId,
        courseId,
        sourceCode,
        pages: pagesToSave,
      });

      let separatedQuestions: SeparatedQuestionItem[] = [];
      let plannedTasks: Array<{
        title: string;
        chapterTitle: string;
        objective: string;
        completionEvidence: string;
        plannedMinutes: number;
      }> = [];

      try {
        const analyzeRes = await fetch('/api/materials/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: cleanTitle,
            text: rawContent.slice(0, 8000),
            language: profile?.language ?? 'en-IN',
          }),
        });
        const ct = analyzeRes.headers.get('content-type') || '';
        if (analyzeRes.ok && ct.includes('application/json')) {
          const analyzeJson = (await analyzeRes.json()) as {
            ok: boolean;
            data?: {
              separatedQuestions?: SeparatedQuestionItem[];
              tasks?: typeof plannedTasks;
            };
          };
          if (analyzeJson.ok && analyzeJson.data) {
            separatedQuestions = analyzeJson.data.separatedQuestions ?? [];
            plannedTasks = analyzeJson.data.tasks ?? [];
          }
        }
      } catch {
        // Fall through cleanly to local chapter/plan builder
      }

      if (plannedTasks.length === 0 && chunks.length > 0) {
        try {
          const planRes = await fetch('/api/plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              goal: cleanTitle,
              examDate: resolvedExamDate ? `${resolvedExamDate}T${examTime || '09:00'}:00` : null,
              language: profile?.language ?? 'en-IN',
              dailyMinutes: clampedDailyMinutes,
              chunks: chunks.slice(0, 12).map((c) => ({
                sourceId: c.sourceCode,
                page: c.page,
                title: c.title,
                excerpt: c.excerpt,
              })),
            }),
          });
          const ct = planRes.headers.get('content-type') || '';
          if (planRes.ok && ct.includes('application/json')) {
            const planJson = (await planRes.json()) as {
              ok: boolean;
              data?: { tasks: typeof plannedTasks };
            };
            if (planJson.ok && planJson.data?.tasks) {
              plannedTasks = planJson.data.tasks;
            }
          }
        } catch {
          // Fall through cleanly to local chapter parsing
        }
      }

      if (separatedQuestions.length === 0) {
        separatedQuestions = craftOrderedAiStyleQuestionsLocally(rawContent, cleanTitle, 6);
      }

      if (plannedTasks.length === 0) {
        const localChapters = parseAndSortChapters(rawContent, cleanTitle);
        if (localChapters.length > 0) {
          plannedTasks = localChapters.map((ch) => ({
            title: `${ch.label}: ${ch.title}`,
            chapterTitle: ch.title,
            objective: ch.summary,
            completionEvidence: `Explain core ideas of ${ch.title} with one example`,
            plannedMinutes: ch.estimatedMinutes,
          }));
        } else {
          plannedTasks = [
            {
              title: `${cleanTitle} • Overview & Core Concepts`,
              chapterTitle: cleanTitle,
              objective: 'Understand core concepts from uploaded material.',
              completionEvidence: 'Explain concepts accurately in recall check',
              plannedMinutes: 20,
            },
          ];
        }
      }

      const examSchedule = buildDatedExamTimetable({
        courseTitle: cleanTitle,
        examDate: resolvedExamDate,
        examTime,
        dailyStudyMinutes: clampedDailyMinutes,
        preferredStartTime,
        tasks: plannedTasks,
      });

      const slotDueByIndex = new Map<number, string>();
      let flatIdx = 0;
      examSchedule.days.forEach((day) => {
        if (day.isRevisionDay) return;
        day.slots.forEach((slot) => {
          if (slot.kind === 'study') {
            slotDueByIndex.set(flatIdx, `${day.dateIso}T${slot.startTime}:00`);
            flatIdx += 1;
          }
        });
      });

      await db.transaction(
        'rw',
        [db.courses, db.materials, db.chunks, db.topics, db.tasks],
        async () => {
          await db.courses.put({
            id: courseId,
            ownerId: GUEST_OWNER_ID,
            title: cleanTitle,
            goal: cleanTitle,
            category: 'custom',
            deadline: resolvedExamDate ? `${resolvedExamDate}T${examTime || '09:00'}:00` : null,
            availability: {
              mon: clampedDailyMinutes,
              tue: clampedDailyMinutes,
              wed: clampedDailyMinutes,
              thu: clampedDailyMinutes,
              fri: clampedDailyMinutes,
              sat: Math.min(480, clampedDailyMinutes + 30),
              sun: Math.min(480, clampedDailyMinutes + 30),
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
            filename: opts.fileName ?? `${cleanTitle}_syllabus.txt`,
            mimeType: opts.mimeType || (opts.isImageUpload ? 'image/png' : 'text/plain'),
            extractionState: opts.extractionState ?? (opts.isImageUpload ? 'cloud_ocr' : 'manual'),
            pageCount: pagesToSave.length,
            createdAt: now,
          });

          if (chunks.length > 0) {
            await db.chunks.bulkPut(chunks);
          }

          const topicsToPut: Topic[] = [];
          const tasksToPut: StudyTask[] = [];
          plannedTasks.forEach((pt, idx) => {
            const topicId = createId('topic');
            const chunkRef = chunks[idx % Math.max(1, chunks.length)];
            const refs =
              chunks.length <= 6
                ? chunks.map((c) => c.id)
                : chunkRef
                  ? [chunkRef.id]
                  : [];

            topicsToPut.push({
              id: topicId,
              ownerId: GUEST_OWNER_ID,
              courseId,
              parentId: null,
              chapterTitle: pt.chapterTitle,
              title: pt.title,
              confidence: 3,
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
              dueAt: slotDueByIndex.get(idx) ?? null,
              status: 'pending',
              lockedByUser: false,
              sourceRefs: refs,
              createdAt: now,
              updatedAt: now,
            });
          });

          await db.topics.bulkPut(topicsToPut);
          await db.tasks.bulkPut(tasksToPut);
        }
      );

      setSavedActiveCourseId(courseId);
      sfx.play('timetable');
      pushToast({
        title: `Course "${cleanTitle}" created!`,
        description: `${plannedTasks.length} study block(s) & ${separatedQuestions.length} separated question(s) submitted automatically.`,
        variant: 'success',
      });
      router.push(`/plan/${courseId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create course plan.';
      setExtractIsError(true);
      setExtractNote(msg);
      pushToast({
        title: 'Course creation failed',
        description: msg,
        variant: 'warning',
      });
    } finally {
      setBuilding(false);
    }
  };

  const handleSyllabusUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadedFileName(file.name);
    const derivedTitle = courseTitle.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (!courseTitle.trim()) {
      setCourseTitle(derivedTitle);
    }

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setImagePreviewUrl(typeof reader.result === 'string' ? reader.result : null);
      reader.readAsDataURL(file);
    } else {
      setImagePreviewUrl(null);
    }

    setExtracting(true);
    setExtractIsError(false);
    setExtractNote(`Reading "${file.name}" with Sarvam Document Reader...`);
    try {
      const readRes = await readDocumentWithSarvamOrLocal(file, {
        preferSarvamReader: true,
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
        language: profile?.language ?? 'en-IN',
      });
      if (readRes.ok && readRes.pages.length > 0) {
        const joined = readRes.pages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');
        setSyllabusText(joined);
        setExtractNote(
          `${readRes.usedSarvamDocAi ? 'Sarvam Document Reader parsed' : 'Extracted'} ${readRes.pages.length} page(s) from "${file.name}". Analyzing & creating your course...`
        );
        await submitStructuredCourse({
          cleanTitle: derivedTitle,
          rawContent: joined,
          pages: readRes.pages.map((p) => ({ page: p.page, text: p.text })),
          fileName: file.name,
          mimeType: file.type || 'application/pdf',
          extractionState: readRes.extractionState,
          isImageUpload: file.type.startsWith('image/') || readRes.usedSarvamDocAi,
        });
        return;
      }
      setSyllabusText('');
      setExtractIsError(true);
      setExtractNote(readRes.note ?? 'Could not read image text — upload a clearer crop or paste topics below.');
    } catch (err) {
      setExtractIsError(true);
      const msg = err instanceof Error ? err.message : 'Document reader error.';
      setExtractNote(msg);
      pushToast({ title: 'Document upload failed', description: msg, variant: 'warning' });
    } finally {
      setExtracting(false);
    }
  };

  const handleCreateCourseFromUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitStructuredCourse({
      cleanTitle: courseTitle.trim() || 'Uploaded Course Plan',
      rawContent: syllabusText,
      fileName: uploadedFileName,
      extractionState: imagePreviewUrl ? 'cloud_ocr' : 'manual',
      isImageUpload: Boolean(imagePreviewUrl),
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">My Courses &amp; Goals</h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              Upload an image, PDF, or syllabus directly to generate structured chapters and focus tasks.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={addPythonCourse}>
              <Plus className="w-4 h-4" />
              Add Python Starter Course
            </Button>
            <Link href="/onboarding">
              <Button variant="secondary">
                Guided Wizard
              </Button>
            </Link>
          </div>
        </div>

        {/* Direct Image / Syllabus -> Course Creator Method (GitHub Dark aesthetic) */}
        <form
          onSubmit={handleCreateCourseFromUpload}
          className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#27A644]">
                <Sparkles className="w-3.5 h-3.5" />
                Direct Method • Image / PDF / Notes to Course
              </span>
              <h2 className="font-heading text-base font-semibold text-[#F7F8F8] mt-0.5">
                Upload your syllabus image or study sheet to create a structured course
              </h2>
            </div>

            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#141516] border border-[#23252A] hover:border-[#D0D6E0] text-xs font-medium text-[#D0D6E0] cursor-pointer transition">
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
              Upload Video / Image / PDF / TXT (Auto-Analyze)
              <input
                type="file"
                accept="video/*,audio/*,image/*,.pdf,.docx,.zip,.tif,.tiff,.txt,.md"
                className="hidden"
                onChange={handleSyllabusUpload}
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Course Title
              <input
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g., Physics Optics / Organic Chemistry / React Hooks"
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
            </label>
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Exam Target Date
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                style={{ colorScheme: 'dark' }}
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
              />
            </label>
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Exam Time &amp; Daily Slot
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={examTime}
                  onChange={(e) => setExamTime(e.target.value)}
                  title="Exam Start Time"
                  style={{ colorScheme: 'dark' }}
                  className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-2.5 py-2 text-sm text-[#F7F8F8] font-timer"
                />
                <input
                  type="time"
                  value={preferredStartTime}
                  onChange={(e) => setPreferredStartTime(e.target.value)}
                  title="Daily Study Start Time"
                  style={{ colorScheme: 'dark' }}
                  className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-2.5 py-2 text-sm text-[#F7F8F8] font-timer"
                />
              </div>
            </label>
            <label className="block text-xs font-medium text-[#F7F8F8]">
              Daily Study Budget (minutes)
              <input
                type="number"
                min={15}
                max={480}
                value={dailyMinutesInput}
                onChange={(e) => setDailyMinutesInput(e.target.value)}
                onBlur={() => {
                  const clamped = Math.max(15, Math.min(480, Math.round(Number(dailyMinutesInput) || 60)));
                  setDailyMinutesInput(String(clamped));
                }}
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] font-timer"
              />
            </label>
          </div>

          {extractNote && (
            <p className={`text-xs ${extractIsError ? 'text-[#FF7B72]' : 'text-[#27A644]'}`}>
              {extractNote}
            </p>
          )}

          <div className={imagePreviewUrl ? 'grid md:grid-cols-[240px_1fr] gap-4 items-start' : ''}>
            {imagePreviewUrl && (
              <div className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-2 space-y-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreviewUrl}
                  alt="Uploaded course syllabus"
                  className="w-full h-40 object-contain rounded"
                />
                <p className="text-[11px] text-[#8A8F98] truncate">{uploadedFileName}</p>
              </div>
            )}

            <textarea
              value={syllabusText}
              onChange={(e) => setSyllabusText(e.target.value)}
              rows={4}
              placeholder="Extracted image text appears here automatically (or type/paste topics, chapters, and subtopics directly)..."
              className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="mint" disabled={building || extracting}>
              {building ? 'Creating Structured Course...' : 'Create Course Plan'}
            </Button>
          </div>
        </form>

        <div className="grid md:grid-cols-2 gap-4">
          {courses.map((course) => {
            const cTasks = tasks.filter((t) => t.courseId === course.id);
            const done = cTasks.filter((t) => t.status === 'completed').length;
            const totalMins = cTasks.reduce((s, t) => s + t.plannedMinutes, 0);

            return (
              <div
                key={course.id}
                className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 flex flex-col justify-between gap-4 hover:border-[#8B949E]/50 transition"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
                      <BookOpen className="w-3.5 h-3.5" />
                      {course.category.toUpperCase()}
                    </span>
                    {course.isDemoFixture && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[#8A8F98]">
                        Starter Course
                      </span>
                    )}
                  </div>
                  <h2 className="font-heading text-lg font-semibold text-[#F7F8F8]">{course.title}</h2>
                  <p className="text-xs text-[#8A8F98] leading-relaxed">{course.goal}</p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#18191A]">
                  <div className="flex items-center justify-between text-xs text-[#8A8F98]">
                    <span className="inline-flex items-center gap-1 text-[#27A644]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {done}/{cTasks.length} completed
                    </span>
                    <span className="font-timer">{totalMins} min planned</span>
                  </div>
                  <Link href={`/plan/${course.id}`} className="block">
                    <Button variant="secondary" className="w-full justify-between">
                      Inspect &amp; Edit Hierarchy
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
