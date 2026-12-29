'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Upload,
  FileText,
  Trash2,
  Search,
  AlertTriangle,
  Plus,
  ListOrdered,
  Sparkles,
  Volume2,
  Loader2,
  BookOpen,
  Languages,
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { SourceViewer } from '@/components/study/SourceViewer';
import { useApp } from '@/components/providers/AppProvider';
import { CHEMISTRY_COURSE_ID } from '@/fixtures/chemistry';
import { resolveActiveCourse, setSavedActiveCourseId } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import { STUDY_LANGUAGE_OPTIONS, toSarvamTtsLanguage } from '@/lib/i18n/languages';
import {
  craftOrderedAiStyleQuestionsLocally,
  sortQuestionsInOrder,
  type SeparatedQuestionItem,
} from '@/features/learning/questionSplit';
import { chunkExtractedPages, sortChunksInOrder } from '@/features/learning/chunk';
import { speechQueue } from '@/features/miko/speechQueue';
import { sfx } from '@/features/miko/sfx';
import { createId } from '@/lib/utils';
import type { Course, MaterialChunk, StudyLanguage, StudyMaterial } from '@/lib/contracts/entities';

function nextSourceCode(materials: StudyMaterial[], prefix: string): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  const maxNum = materials.reduce((max, m) => {
    const match = m.sourceCode.match(re);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export default function LibraryPage() {
  const { capabilities, profile, pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('active');
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [orderedAiQuestions, setOrderedAiQuestions] = useState<SeparatedQuestionItem[]>([]);
  const [classExplanation, setClassExplanation] = useState<string | null>(null);
  const [translateTargetLang, setTranslateTargetLang] = useState<StudyLanguage>('hi-IN');
  const [translatingBrief, setTranslatingBrief] = useState(false);
  const [translatedBrief, setTranslatedBrief] = useState<{
    mode?: 'live_sarvam' | 'practice_demo';
    languageLabel: string;
    translatedText: string;
    romanizedCaption?: string;
    detectedSourceLanguage?: string | null;
  } | null>(null);
  const [activeDocTitle, setActiveDocTitle] = useState<string | null>(null);
  const [useSarvamReader, setUseSarvamReader] = useState(true);
  const [classActionMode, setClassActionMode] = useState<'ask_questions' | 'explain_class'>('ask_questions');
  const [processingUpload, setProcessingUpload] = useState(false);
  const [processingCloudOcr, setProcessingCloudOcr] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSourceCode, setSelectedSourceCode] = useState<string | undefined>(undefined);
  const [manualTitle, setManualTitle] = useState('');
  const [manualText, setManualText] = useState('');
  const [uploadAlert, setUploadAlert] = useState<string | null>(null);
  const [pendingCloudOcrFile, setPendingCloudOcrFile] = useState<File | null>(null);

  useEffect(() => {
    speechQueue.configure({
      muted: profile?.preferences.muted ?? false,
      volume: profile?.preferences.volume ?? 0.85,
      textOnly: profile?.preferences.textOnlyMode ?? false,
      voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
      voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
    });
  }, [
    profile?.preferences.muted,
    profile?.preferences.textOnlyMode,
    profile?.preferences.volume,
    profile?.preferences.voiceIdEn,
    profile?.preferences.voiceIdTe,
  ]);

  useEffect(() => {
    return () => {
      speechQueue.stopAll();
    };
  }, []);

  const load = useCallback(async () => {
    try {
      await seedChemistryDemo();
      const [c, m, ch] = await Promise.all([
        db.courses.toArray(),
        db.materials.toArray(),
        db.chunks.toArray(),
      ]);
      setCourses(c);
      setMaterials(m);
      setChunks(sortChunksInOrder(ch));
    } catch (err) {
      pushToast({
        title: 'Could not load study materials',
        description: err instanceof Error ? err.message : 'IndexedDB read failed.',
        variant: 'warning',
      });
    }
  }, [pushToast]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        await seedChemistryDemo();
        const [c, m, ch] = await Promise.all([
          db.courses.toArray(),
          db.materials.toArray(),
          db.chunks.toArray(),
        ]);
        if (!active) return;
        setCourses(c);
        setMaterials(m);
        setChunks(sortChunksInOrder(ch));
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not initialize materials',
          description: err instanceof Error ? err.message : 'IndexedDB error.',
          variant: 'warning',
        });
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [pushToast]);

  const activeCourse = useMemo(() => {
    if (selectedCourseId === 'all') return null;
    if (selectedCourseId !== 'active') {
      return courses.find((c) => c.id === selectedCourseId) ?? resolveActiveCourse(courses);
    }
    return resolveActiveCourse(courses);
  }, [courses, selectedCourseId]);

  const scopedMaterials = useMemo(() => {
    if (!activeCourse) return materials;
    return materials.filter((m) => m.courseId === activeCourse.id);
  }, [activeCourse, materials]);

  const scopedChunks = useMemo(() => {
    if (!activeCourse) return chunks;
    return chunks.filter((c) => c.courseId === activeCourse.id);
  }, [activeCourse, chunks]);

  const saveAnalyzedMaterial = async (opts: {
    file: File;
    pages: Array<{ page: number; text: string }>;
    extractionState: StudyMaterial['extractionState'];
    sourcePrefix: string;
    usedSarvamDocAi?: boolean;
  }) => {
    const courseId = activeCourse?.id ?? resolveActiveCourse(courses)?.id ?? courses[0]?.id ?? CHEMISTRY_COURSE_ID;
    const matId = createId('mat');
    const sourceCode = nextSourceCode(materials, opts.sourcePrefix);
    const docTitle = opts.file.name.replace(/\.[^.]+$/, '');
    const sortedPages = [...opts.pages].sort((a, b) => a.page - b.page);
    const rawText = sortedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');

    let generatedQuestions: SeparatedQuestionItem[] = [];
    let explanation: string | null = null;
    try {
      const analyzeRes = await fetch('/api/materials/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: docTitle,
          text: rawText.slice(0, 8000) || opts.file.name,
          language: profile?.language ?? 'en-IN',
        }),
      });
      const ct = analyzeRes.headers.get('content-type') || '';
      if (analyzeRes.ok && ct.includes('application/json')) {
        const analyzeJson = (await analyzeRes.json()) as {
          ok: boolean;
          data?: { classExplanation?: string; separatedQuestions?: SeparatedQuestionItem[] };
        };
        if (analyzeJson.ok && analyzeJson.data) {
          explanation = analyzeJson.data.classExplanation ?? null;
          if (analyzeJson.data.separatedQuestions) {
            generatedQuestions = sortQuestionsInOrder(analyzeJson.data.separatedQuestions);
          }
        }
      }
    } catch {
      // fallback locally below
    }

    if (generatedQuestions.length === 0) {
      generatedQuestions = craftOrderedAiStyleQuestionsLocally(rawText, docTitle, 6);
    }

    setClassExplanation(explanation);
    setTranslatedBrief(null);
    setActiveDocTitle(docTitle);
    setOrderedAiQuestions(generatedQuestions);

    const newChunks = sortChunksInOrder(
      chunkExtractedPages({
        ownerId: GUEST_OWNER_ID,
        materialId: matId,
        courseId,
        sourceCode,
        pages: sortedPages,
      })
    );

    await db.transaction('rw', [db.materials, db.chunks], async () => {
      await db.materials.put({
        id: matId,
        ownerId: GUEST_OWNER_ID,
        courseId,
        sourceCode,
        filename: opts.file.name,
        mimeType: opts.file.type || 'application/octet-stream',
        extractionState: opts.extractionState,
        pageCount: sortedPages.length,
        createdAt: new Date().toISOString(),
      });
      if (newChunks.length > 0) {
        await db.chunks.bulkPut(newChunks);
      }
    });

    setSelectedSourceCode(sourceCode);
    sfx.play('complete');

    const targetLang = profile?.language ?? 'en-IN';
    if (classActionMode === 'explain_class' && explanation) {
      speechQueue.speak({
        id: `lib-class-${Date.now()}`,
        priority: 2,
        text: explanation,
        language: targetLang,
      });
    } else if (generatedQuestions.length > 0) {
      speechQueue.speak({
        id: `lib-q-${Date.now()}`,
        priority: 2,
        text: `I finished reading ${docTitle}. Question 1: ${generatedQuestions[0].question}`,
        language: targetLang,
      });
    }

    pushToast({
      title: `${opts.usedSarvamDocAi ? 'Sarvam Document Reader:' : 'Added'} ${opts.file.name} (${sourceCode})`,
      description:
        generatedQuestions.length > 0
          ? `${sortedPages.length} page(s) sorted + ${generatedQuestions.length} ordered AI question(s) & class explanation ready!`
          : `${newChunks.length} sorted page chunk(s) saved automatically.`,
      variant: 'success',
    });
    await load();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || processingUpload) return;
    speechQueue.stopAll();
    speechQueue.unlockAudio();
    sfx.play('click');
    setUploadAlert(null);
    setPendingCloudOcrFile(null);
    setProcessingUpload(true);

    try {
      const readRes = await readDocumentWithSarvamOrLocal(file, {
        preferSarvamReader: useSarvamReader,
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
        language: profile?.language ?? 'en-IN',
      });

      if (!readRes.ok || readRes.pages.length === 0) {
        setUploadAlert(readRes.note ?? 'Could not parse document.');
        if (file.type.startsWith('image/') || file.type === 'application/pdf') {
          setPendingCloudOcrFile(file);
        }
        return;
      }

      await saveAnalyzedMaterial({
        file,
        pages: readRes.pages,
        extractionState: readRes.extractionState,
        sourcePrefix: readRes.sourcePrefix,
        usedSarvamDocAi: readRes.usedSarvamDocAi,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document upload failed.';
      setUploadAlert(msg);
      pushToast({ title: 'Upload failed', description: msg, variant: 'warning' });
    } finally {
      setProcessingUpload(false);
    }
  };

  const handleConfirmedCloudOcr = async () => {
    if (!pendingCloudOcrFile || processingCloudOcr) return;
    setProcessingCloudOcr(true);
    try {
      const fd = new FormData();
      fd.append('file', pendingCloudOcrFile);
      fd.append('confirmCloudOcr', 'true');
      fd.append('language', toSarvamTtsLanguage(profile?.language));
      const res = await fetch('/api/materials/extract', { method: 'POST', body: fd });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        setUploadAlert(`Cloud OCR failed (HTTP ${res.status}). Paste key definitions below.`);
        return;
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: { pages: Array<{ page: number; text: string }> };
        error?: { message: string };
      };
      if (!json.ok || !json.data) {
        setUploadAlert(json.error?.message ?? 'Cloud OCR unavailable.');
        return;
      }

      await saveAnalyzedMaterial({
        file: pendingCloudOcrFile,
        pages: json.data.pages,
        extractionState: 'cloud_ocr',
        sourcePrefix: 'OCR',
        usedSarvamDocAi: true,
      });
      setPendingCloudOcrFile(null);
      setUploadAlert(null);
    } catch (err) {
      setUploadAlert(err instanceof Error ? err.message : 'Cloud OCR request failed.');
    } finally {
      setProcessingCloudOcr(false);
    }
  };

  const handlePasteAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    try {
      const courseId = activeCourse?.id ?? resolveActiveCourse(courses)?.id ?? courses[0]?.id ?? CHEMISTRY_COURSE_ID;
      const matId = createId('mat');
      const sourceCode = nextSourceCode(materials, 'NOTE');
      const newChunks = chunkExtractedPages({
        ownerId: GUEST_OWNER_ID,
        materialId: matId,
        courseId,
        sourceCode,
        pages: [{ page: 1, text: manualText.trim() }],
      });
      await db.transaction('rw', [db.materials, db.chunks], async () => {
        await db.materials.put({
          id: matId,
          ownerId: GUEST_OWNER_ID,
          courseId,
          sourceCode,
          filename: manualTitle.trim() || `${sourceCode}_Pasted_Notes.txt`,
          mimeType: 'text/plain',
          extractionState: 'manual',
          pageCount: 1,
          createdAt: new Date().toISOString(),
        });
        if (newChunks.length > 0) {
          await db.chunks.bulkPut(newChunks);
        }
      });
      setManualTitle('');
      setManualText('');
      setSelectedSourceCode(sourceCode);
      pushToast({ title: `Saved ${sourceCode}`, variant: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Could not save note',
        description: err instanceof Error ? err.message : 'IndexedDB write failed.',
        variant: 'warning',
      });
    }
  };

  const handleDeleteMaterial = async (mat: StudyMaterial) => {
    try {
      await db.transaction('rw', [db.materials, db.chunks], async () => {
        await db.chunks.where('materialId').equals(mat.id).delete();
        await db.materials.delete(mat.id);
      });
      if (selectedSourceCode === mat.sourceCode) {
        setSelectedSourceCode(undefined);
      }
      const docBase = mat.filename.replace(/\.[^.]+$/, '');
      if (activeDocTitle === docBase) {
        setActiveDocTitle(null);
        setClassExplanation(null);
        setTranslatedBrief(null);
        setOrderedAiQuestions([]);
      }
      pushToast({ title: `Deleted ${mat.filename} and its derived excerpts`, variant: 'info' });
      await load();
    } catch (err) {
      pushToast({
        title: 'Could not delete material',
        description: err instanceof Error ? err.message : 'IndexedDB delete failed.',
        variant: 'warning',
      });
    }
  };

  const runTranslateText = async (sourceText: string) => {
    const clean = sourceText.trim().slice(0, 1200);
    if (!clean || translatingBrief) return;
    speechQueue.unlockAudio();
    setTranslatingBrief(true);
    try {
      const trRes = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          sourceLanguage: 'auto',
          targetLanguage: translateTargetLang,
          includeRomanizedCaption: true,
        }),
      });
      const ct = trRes.headers.get('content-type') || '';
      if (!trRes.ok || !ct.includes('application/json')) {
        pushToast({
          title: 'Translation unavailable',
          description: `Server returned HTTP ${trRes.status}.`,
          variant: 'warning',
        });
        return;
      }
      const trJson = (await trRes.json()) as {
        ok: boolean;
        data?: {
          mode?: 'live_sarvam' | 'practice_demo';
          translatedText: string;
          languageLabel: string;
          romanizedCaption?: string;
          detectedSourceLanguage?: string | null;
        };
        error?: { message?: string };
      };
      if (!trJson.ok || !trJson.data) {
        pushToast({
          title: 'Translation failed',
          description: trJson.error?.message ?? 'Could not translate text.',
          variant: 'warning',
        });
        return;
      }

      setTranslatedBrief(trJson.data);
      const isPracticeFallback = trJson.data.mode === 'practice_demo';
      if (isPracticeFallback) {
        pushToast({
          title: 'Practice Demo translation preview',
          description: 'Live Sarvam Mayura translation requires a live Sarvam API key; keeping original English audio.',
          variant: 'info',
        });
      } else {
        speechQueue.speak({
          id: `lib-tr-${Date.now()}`,
          priority: 2,
          text: trJson.data.translatedText,
          romanizedCaption: trJson.data.romanizedCaption,
          language: translateTargetLang,
        });
      }
    } catch (err) {
      pushToast({
        title: 'Translation error',
        description: err instanceof Error ? err.message : 'Network error.',
        variant: 'warning',
      });
    } finally {
      setTranslatingBrief(false);
    }
  };

  const filteredChunks = scopedChunks.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.excerpt.toLowerCase().includes(q) ||
      c.sourceCode.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q)
    );
  });

  const activePassageForTranslate =
    classExplanation ??
    (selectedSourceCode
      ? filteredChunks.find((c) => c.sourceCode === selectedSourceCode)?.excerpt
      : filteredChunks[0]?.excerpt) ??
    null;

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">
              Study Materials &amp; Sarvam Document Reader
            </h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              Upload documents via Sarvam Document AI (`/doc-ai/v1`) or local reader — AI analyzes pages in order to explain in class or ask direct questions.
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
              <span className="px-2.5 py-0.5 rounded-full bg-[#141516] border border-[#23252A] text-[#D0D6E0]">
                Scope: {activeCourse ? activeCourse.title : 'All Courses'}
              </span>
              {courses.length > 0 && (
                <select
                  aria-label="Filter materials by course"
                  value={activeCourse ? activeCourse.id : 'all'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedCourseId(val);
                    setSelectedSourceCode(undefined);
                    if (val !== 'all') setSavedActiveCourseId(val);
                  }}
                  style={{ colorScheme: 'dark' }}
                  className="rounded-[7px] bg-[#0F1011] border border-[#23252A] px-2.5 py-1 text-xs text-[#F7F8F8] max-w-[240px]"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                  <option value="all">All Library Courses</option>
                </select>
              )}
            </div>
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#F7F8F8] text-[#08090A] border border-white/80 text-sm font-medium cursor-pointer hover:bg-[#FFFFFF]">
            {processingUpload ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {processingUpload ? 'Reading with Sarvam...' : 'Upload Document (PDF / DOCX / Image / Media)'}
            <input
              type="file"
              accept="video/*,audio/*,image/*,.pdf,.docx,.zip,.tif,.tiff,.txt,.md"
              className="hidden"
              onChange={handleUpload}
            />
          </label>
        </header>

        {/* Sarvam Document Reader Options & Class Mode Selector */}
        <div className="rounded-[10px] bg-[#0F1011] border border-[#23252A] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-[#D0D6E0] cursor-pointer">
              <input
                type="checkbox"
                checked={useSarvamReader}
                onChange={(e) => setUseSarvamReader(e.target.checked)}
                className="accent-[#5E6AD2] w-3.5 h-3.5"
              />
              <span>Use Sarvam Document Reader (`/doc-ai/v1/job/parse`)</span>
            </label>
            <span className="text-[#8594AA]">•</span>
            <span className="text-[#8A8F98]">Supports PDF, DOCX, PNG, JPG, WEBP, TIFF, ZIP, TXT</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[#8A8F98]">After upload:</span>
            <div className="inline-flex rounded-[7px] bg-[#141516] border border-[#23252A] p-0.5">
              <button
                type="button"
                onClick={() => setClassActionMode('ask_questions')}
                className={`px-2.5 py-1 rounded-[5px] font-medium transition ${
                  classActionMode === 'ask_questions'
                    ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                    : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
                }`}
              >
                Ask Direct Questions
              </button>
              <button
                type="button"
                onClick={() => setClassActionMode('explain_class')}
                className={`px-2.5 py-1 rounded-[5px] font-medium transition ${
                  classActionMode === 'explain_class'
                    ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                    : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
                }`}
              >
                Explain Topic in Class
              </button>
            </div>
          </div>
        </div>

        {uploadAlert && (
          <div className="rounded-[10px] bg-[#D29922]/12 border border-[#D29922]/40 p-4 space-y-2 text-xs text-[#F0B45C]">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{uploadAlert}</span>
            </div>
            {pendingCloudOcrFile && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {capabilities.cloudOcrEnabled ? (
                  <Button
                    size="sm"
                    variant="violet"
                    disabled={processingCloudOcr}
                    onClick={handleConfirmedCloudOcr}
                  >
                    {processingCloudOcr ? 'Running Cloud OCR...' : 'Confirm Cloud OCR (Sarvam Document AI)'}
                  </Button>
                ) : (
                  <span className="text-[#8A8F98]">
                    Cloud OCR is disabled under ₹0 mode — paste or type key definitions below.
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid lg:grid-cols-[0.9fr_1.3fr] gap-6 items-start">
          <div className="space-y-4 min-w-0">
            <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A8F98] absolute left-3 top-3" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search excerpts or source IDs (CK-01)..."
                  className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] pl-9 pr-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
                />
              </div>

              <div className="space-y-2 min-h-[160px]">
                {scopedMaterials.length === 0 ? (
                  <p className="text-xs text-[#8A8F98] py-2">
                    No materials uploaded for this course yet. Upload a document or paste notes below.
                  </p>
                ) : (
                  scopedMaterials.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSourceCode(m.sourceCode)}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-xs font-semibold text-[#D0D6E0]">{m.sourceCode}</p>
                        <p className="text-sm font-medium text-[#F7F8F8] truncate">{m.filename}</p>
                        <p className="text-[11px] text-[#8A8F98]">
                          {m.pageCount} page(s) • {m.extractionState}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMaterial(m)}
                        aria-label={`Delete ${m.filename}`}
                        className="p-2 text-[#8A8F98] hover:text-[#F85149]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={handlePasteAdd}
              className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3"
            >
              <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D0D6E0]" />
                Manual Note / Passage Entry
              </h2>
              <input
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Note title (optional)"
                className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
              <textarea
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                rows={4}
                placeholder="Paste textbook paragraphs, formulas, or handwritten transcription..."
                className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3 text-xs text-[#F7F8F8] placeholder:text-[#8594AA]"
              />
              <Button type="submit" size="sm" variant="violet" className="w-full">
                <Plus className="w-3.5 h-3.5" />
                Save Passage to Library
              </Button>
            </form>
          </div>

          <div className="space-y-4 min-w-0">
            {(classExplanation || orderedAiQuestions.length > 0 || activePassageForTranslate) && (
              <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#5E6AD2]" />
                      Sarvam AI Document Class Brief {activeDocTitle ? `• ${activeDocTitle}` : ''}
                    </h2>
                    <p className="text-xs text-[#8A8F98] mt-0.5">
                      Translate excerpts across 10 Indian languages or ask direct conceptual questions in order.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {classExplanation && (
                      <Button
                        size="sm"
                        variant="violet"
                        onClick={() => {
                          speechQueue.unlockAudio();
                          speechQueue.speak({
                            id: `lib-explain-${Date.now()}`,
                            priority: 2,
                            text: classExplanation,
                            language: profile?.language ?? 'en-IN',
                          });
                        }}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Explain Topic in Class
                      </Button>
                    )}
                    {orderedAiQuestions.length > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          speechQueue.unlockAudio();
                          speechQueue.speak({
                            id: `lib-ask-${Date.now()}`,
                            priority: 2,
                            text: `Question 1: ${orderedAiQuestions[0].question}`,
                            language: profile?.language ?? 'en-IN',
                          });
                        }}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Ask Question 1 Aloud
                      </Button>
                    )}
                    <Link href="/tutor">
                      <Button size="sm" variant="mint">
                        Open in AI Tutor &amp; Whiteboard
                      </Button>
                    </Link>
                  </div>
                </div>

                {activePassageForTranslate && (
                  <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3.5 space-y-2.5 text-sm text-[#D0D6E0] leading-relaxed">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#27A644]">
                        {classExplanation ? 'Class Explanation' : 'Selected Excerpt Translation'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <select
                          aria-label="Translate class brief language"
                          value={translateTargetLang}
                          onChange={(e) => setTranslateTargetLang(e.target.value as StudyLanguage)}
                          style={{ colorScheme: 'dark' }}
                          className="rounded-[6px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
                        >
                          {STUDY_LANGUAGE_OPTIONS.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.label} ({l.nativeLabel})
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={translatingBrief}
                          onClick={() => void runTranslateText(activePassageForTranslate)}
                        >
                          <Languages className="w-3.5 h-3.5" />
                          {translatingBrief ? 'Translating...' : 'Translate & Hear'}
                        </Button>
                      </div>
                    </div>
                    {classExplanation && <p>{classExplanation}</p>}
                    {translatedBrief && (
                      <div className="rounded-[7px] bg-[#08090A] border border-[#5E6AD2]/35 p-3 space-y-1 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[#9AA5F6]">
                          <span className="font-semibold">
                            {translatedBrief.mode === 'practice_demo'
                              ? `Practice Demo Preview • ${translatedBrief.languageLabel}`
                              : `Sarvam Mayura v1 • ${translatedBrief.languageLabel}`}
                          </span>
                          {translatedBrief.detectedSourceLanguage && (
                            <span>Detected via /text-lid: {translatedBrief.detectedSourceLanguage}</span>
                          )}
                        </div>
                        <p className="text-sm text-[#F7F8F8]">{translatedBrief.translatedText}</p>
                        {translatedBrief.romanizedCaption && (
                          <p className="text-[#8A8F98] italic">Romanized: {translatedBrief.romanizedCaption}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {orderedAiQuestions.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-heading text-xs font-semibold uppercase tracking-[0.04em] text-[#8A8F98] flex items-center gap-1.5">
                      <ListOrdered className="w-3.5 h-3.5 text-[#27A644]" />
                      Direct Ordered Questions (Q1–Q{orderedAiQuestions.length})
                    </h3>
                    <div className="space-y-2">
                      {orderedAiQuestions.map((q, idx) => (
                        <div key={q.id} className="rounded-[8px] bg-[#141516] border border-[#23252A] p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-[#27A644]">
                              Q{q.order ?? idx + 1} • {q.topic}
                            </span>
                            <p className="text-[#F7F8F8] mt-0.5">{q.question}</p>
                          </div>
                          <Link href={`/tutor?q=${encodeURIComponent(q.question)}`}>
                            <Button size="sm" variant="secondary">Ask MIKO</Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <SourceViewer chunks={filteredChunks} activeSourceCode={selectedSourceCode} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
