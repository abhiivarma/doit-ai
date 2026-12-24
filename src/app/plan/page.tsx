'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, Plus, ArrowRight, CheckCircle2, ImagePlus, Loader2, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/components/providers/AppProvider';
import { db, GUEST_OWNER_ID, seedChemistryDemo, seedPythonTemplate } from '@/lib/local/db';
import { extractMaterialLocally } from '@/features/learning/extract';
import { chunkExtractedPages } from '@/features/learning/chunk';
import { createId } from '@/lib/utils';
import type { Course, StudyTask, Topic } from '@/lib/contracts/entities';

export default function CoursesIndexPage() {
  const router = useRouter();
  const { capabilities, profile, pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);

  // Direct Image/Syllabus -> Course Plan Creator
  const [courseTitle, setCourseTitle] = useState('');
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [syllabusText, setSyllabusText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [extractNote, setExtractNote] = useState<string | null>(null);

  const load = async () => {
    await seedChemistryDemo();
    const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.toArray()]);
    setCourses(c);
    setTasks(t);
  };

  useEffect(() => {
    let active = true;
    async function init() {
      await seedChemistryDemo();
      const [c, t] = await Promise.all([db.courses.toArray(), db.tasks.toArray()]);
      if (!active) return;
      setCourses(c);
      setTasks(t);
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  const addPythonCourse = async () => {
    await seedPythonTemplate();
    await load();
  };

  const handleSyllabusUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFileName(file.name);
    if (!courseTitle.trim()) {
      setCourseTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setImagePreviewUrl(typeof reader.result === 'string' ? reader.result : null);
      reader.readAsDataURL(file);
    } else {
      setImagePreviewUrl(null);
    }

    setExtracting(true);
    setExtractNote('Reading file locally...');
    try {
      const localRes = await extractMaterialLocally(file);
      if (localRes.ok && localRes.pages.length > 0) {
        const joined = localRes.pages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');
        setSyllabusText(joined);
        setExtractNote(`Extracted ${localRes.pages.length} page(s) locally. Review & click Create Course Plan.`);
        return;
      }

      if (localRes.isImage || file.type === 'application/pdf') {
        if (capabilities.cloudOcrEnabled && capabilities.liveSarvamReady) {
          setExtractNote('Scanning image with Sarvam Document AI...');
          const fd = new FormData();
          fd.append('file', file);
          fd.append('confirmCloudOcr', 'true');
          const ocrRes = await fetch('/api/materials/extract', { method: 'POST', body: fd });
          const ocrJson = (await ocrRes.json()) as {
            ok: boolean;
            data?: { pages: Array<{ page: number; text: string }> };
            error?: { message: string };
          };
          if (ocrJson.ok && ocrJson.data?.pages?.length) {
            const joined = ocrJson.data.pages.map((p) => p.text).join('\n\n');
            setSyllabusText(joined);
            setExtractNote(`Extracted ${ocrJson.data.pages.length} page(s) via Sarvam Vision OCR!`);
            return;
          }
          setExtractNote(ocrJson.error?.message ?? 'Type or paste key chapter headings from your image below.');
        } else {
          setExtractNote('Image preview attached! Paste key chapter headings from the image below to build your plan.');
        }
      } else {
        setExtractNote(localRes.reason ?? 'Could not parse file automatically — paste headings below.');
      }
    } finally {
      setExtracting(false);
    }
  };

  const handleCreateCourseFromUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = courseTitle.trim() || 'Uploaded Course Plan';
    const rawContent =
      syllabusText.trim() ||
      `${cleanTitle}: Chapter 1 Core Foundations. Chapter 2 Key Formulas & Applications. Chapter 3 Problem Practice & Mastery.`;

    setBuilding(true);
    try {
      const courseId = createId('course');
      const matId = createId('mat');
      const sourceCode = `CRS-${String(courses.length + 1).padStart(2, '0')}`;
      const now = new Date().toISOString();

      const chunks = chunkExtractedPages({
        ownerId: GUEST_OWNER_ID,
        materialId: matId,
        courseId,
        sourceCode,
        pages: [{ page: 1, text: rawContent }],
      });

      const planRes = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: cleanTitle,
          examDate: null,
          language: profile?.language ?? 'en-IN',
          dailyMinutes,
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
          }>;
        };
      };

      const plannedTasks = planJson.data?.tasks ?? [
        {
          title: `${cleanTitle} • Overview & Core Concepts`,
          chapterTitle: cleanTitle,
          objective: 'Understand core concepts from uploaded material.',
          completionEvidence: 'Explain concepts accurately in recall check',
          plannedMinutes: 20,
        },
      ];

      await db.courses.put({
        id: courseId,
        ownerId: GUEST_OWNER_ID,
        title: cleanTitle,
        goal: cleanTitle,
        category: 'custom',
        deadline: null,
        availability: {
          mon: dailyMinutes,
          tue: dailyMinutes,
          wed: dailyMinutes,
          thu: dailyMinutes,
          fri: dailyMinutes,
          sat: Math.min(480, dailyMinutes + 30),
          sun: Math.min(480, dailyMinutes + 30),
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
        filename: uploadedFileName ?? `${cleanTitle}_syllabus.txt`,
        mimeType: imagePreviewUrl ? 'image/png' : 'text/plain',
        extractionState: imagePreviewUrl ? 'cloud_ocr' : 'manual',
        pageCount: 1,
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
          dueAt: null,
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
        title: `Course "${cleanTitle}" created!`,
        description: `${tasksToPut.length} study blocks structured and saved.`,
        variant: 'success',
      });
      router.push(`/plan/${courseId}`);
    } finally {
      setBuilding(false);
    }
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
              Add Python Skill Sample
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
          className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3FB950]">
                <Sparkles className="w-3.5 h-3.5" />
                Direct Method • Image / PDF / Notes to Course
              </span>
              <h2 className="font-heading text-base font-semibold text-[#F0F6FC] mt-0.5">
                Upload your syllabus image or study sheet to create a structured course
              </h2>
            </div>

            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#161B22] border border-[#30363D] hover:border-[#8DD6FF] text-xs font-medium text-[#8DD6FF] cursor-pointer transition">
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
              Upload Image / PDF / TXT
              <input
                type="file"
                accept="image/*,.pdf,.txt,.md"
                className="hidden"
                onChange={handleSyllabusUpload}
              />
            </label>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-[#F0F6FC]">
              Course Title
              <input
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g., Physics Optics / Organic Chemistry / React Hooks"
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
              />
            </label>
            <label className="block text-xs font-medium text-[#F0F6FC]">
              Daily Study Budget (minutes)
              <input
                type="number"
                min={15}
                max={480}
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Number(e.target.value))}
                className="mt-1.5 w-full rounded-[8px] bg-[#08090A] border border-[#30363D] px-3 py-2 text-sm text-[#F0F6FC] font-timer"
              />
            </label>
          </div>

          {extractNote && (
            <p className="text-xs text-[#3FB950]">{extractNote}</p>
          )}

          <div className={imagePreviewUrl ? 'grid md:grid-cols-[240px_1fr] gap-4 items-start' : ''}>
            {imagePreviewUrl && (
              <div className="rounded-[8px] bg-[#08090A] border border-[#30363D] p-2 space-y-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreviewUrl}
                  alt="Uploaded course syllabus"
                  className="w-full h-40 object-contain rounded"
                />
                <p className="text-[11px] text-[#9198A1] truncate">{uploadedFileName}</p>
              </div>
            )}

            <textarea
              value={syllabusText}
              onChange={(e) => setSyllabusText(e.target.value)}
              rows={4}
              placeholder="Extracted image text appears here automatically (or type/paste topics, chapters, and subtopics directly)..."
              className="w-full rounded-[8px] bg-[#08090A] border border-[#30363D] p-3 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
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
                className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 flex flex-col justify-between gap-4 hover:border-[#8B949E]/50 transition"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8DD6FF]">
                      <BookOpen className="w-3.5 h-3.5" />
                      {course.category.toUpperCase()}
                    </span>
                    {course.isDemoFixture && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#161B22] border border-[#30363D] text-[#9198A1]">
                        Editable Demo
                      </span>
                    )}
                  </div>
                  <h2 className="font-heading text-lg font-semibold text-[#F0F6FC]">{course.title}</h2>
                  <p className="text-xs text-[#9198A1] leading-relaxed">{course.goal}</p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#21262D]">
                  <div className="flex items-center justify-between text-xs text-[#9198A1]">
                    <span className="inline-flex items-center gap-1 text-[#3FB950]">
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
