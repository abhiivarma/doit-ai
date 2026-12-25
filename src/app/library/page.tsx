'use client';

import { useCallback, useEffect, useState } from 'react';
import { Upload, FileText, Trash2, Search, AlertTriangle, Plus, ListOrdered } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { SourceViewer } from '@/components/study/SourceViewer';
import { useApp } from '@/components/providers/AppProvider';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { extractMaterialLocally } from '@/features/learning/extract';
import { extractTranscriptFromMediaFile } from '@/features/learning/videoExtract';
import { sortQuestionsInOrder, type SeparatedQuestionItem } from '@/features/learning/questionSplit';
import { chunkExtractedPages, sortChunksInOrder } from '@/features/learning/chunk';
import { createId } from '@/lib/utils';
import type { Course, MaterialChunk, StudyMaterial } from '@/lib/contracts/entities';

export default function LibraryPage() {
  const { capabilities, pushToast } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [orderedAiQuestions, setOrderedAiQuestions] = useState<SeparatedQuestionItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSourceCode, setSelectedSourceCode] = useState<string | undefined>(undefined);
  const [manualTitle, setManualTitle] = useState('');
  const [manualText, setManualText] = useState('');
  const [uploadAlert, setUploadAlert] = useState<string | null>(null);
  const [pendingCloudOcrFile, setPendingCloudOcrFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    await seedChemistryDemo();
    const [c, m, ch] = await Promise.all([
      db.courses.toArray(),
      db.materials.toArray(),
      db.chunks.toArray(),
    ]);
    setCourses(c);
    setMaterials(m);
    setChunks(sortChunksInOrder(ch));
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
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
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  const saveAnalyzedMaterial = async (opts: {
    file: File;
    pages: Array<{ page: number; text: string }>;
    extractionState: StudyMaterial['extractionState'];
    sourcePrefix: string;
  }) => {
    const courseId = courses[0]?.id ?? 'course-ap-chem-demo';
    const matId = createId('mat');
    const sourceCode = `${opts.sourcePrefix}-${String(materials.length + 1).padStart(2, '0')}`;
    const sortedPages = [...opts.pages].sort((a, b) => a.page - b.page);
    const rawText = sortedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n');

    let generatedQuestions: SeparatedQuestionItem[] = [];
    try {
      const analyzeRes = await fetch('/api/materials/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: opts.file.name.replace(/\.[^.]+$/, ''),
          text: rawText.slice(0, 8000) || opts.file.name,
          language: 'en-IN',
        }),
      });
      const analyzeJson = (await analyzeRes.json()) as {
        ok: boolean;
        data?: { separatedQuestions?: SeparatedQuestionItem[] };
      };
      if (analyzeJson.ok && analyzeJson.data?.separatedQuestions) {
        generatedQuestions = sortQuestionsInOrder(analyzeJson.data.separatedQuestions);
        setOrderedAiQuestions(generatedQuestions);
      }
    } catch {
      // ignore optional question synthesis failure
    }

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
      await db.chunks.bulkPut(newChunks);
    });

    pushToast({
      title: `Added ${opts.file.name} (${sourceCode})`,
      description:
        generatedQuestions.length > 0
          ? `Generated ${generatedQuestions.length} ordered AI question(s) + ${newChunks.length} sorted chunk(s)!`
          : `${newChunks.length} sorted page chunk(s) saved automatically.`,
      variant: 'success',
    });
    await load();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadAlert(null);
    setPendingCloudOcrFile(null);

    if (file.type.startsWith('video/') || file.type.startsWith('audio/')) {
      setUploadAlert('Decoding video/audio & analyzing questions with Sarvam AI...');
      const mediaRes = await extractTranscriptFromMediaFile(file, {
        language: 'en-IN',
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
      });
      if (mediaRes.ok && mediaRes.text.trim()) {
        setUploadAlert(null);
        await saveAnalyzedMaterial({
          file,
          pages: [{ page: 1, text: mediaRes.text }],
          extractionState: 'cloud_ocr',
          sourcePrefix: 'VID',
        });
        return;
      }
      setUploadAlert(mediaRes.note);
      return;
    }

    const res = await extractMaterialLocally(file);
    if (!res.ok) {
      setUploadAlert(res.reason ?? 'Could not parse file locally.');
      if (file.type.startsWith('image/') || file.type === 'application/pdf') {
        setPendingCloudOcrFile(file);
      }
      return;
    }

    await saveAnalyzedMaterial({
      file,
      pages: res.pages.map((p) => ({ page: p.page, text: p.text })),
      extractionState: res.extractionState,
      sourcePrefix: 'SRC',
    });
  };

  const handleConfirmedCloudOcr = async () => {
    if (!pendingCloudOcrFile) return;
    const fd = new FormData();
    fd.append('file', pendingCloudOcrFile);
    fd.append('confirmCloudOcr', 'true');
    const res = await fetch('/api/materials/extract', { method: 'POST', body: fd });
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
    });
    setPendingCloudOcrFile(null);
    setUploadAlert(null);
  };

  const handlePasteAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    const courseId = courses[0]?.id ?? 'course-ap-chem-demo';
    const matId = createId('mat');
    const sourceCode = `NOTE-${String(materials.length + 1).padStart(2, '0')}`;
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
      await db.chunks.bulkPut(newChunks);
    });
    setManualTitle('');
    setManualText('');
    pushToast({ title: `Saved ${sourceCode}`, variant: 'success' });
    await load();
  };

  const handleDeleteMaterial = async (mat: StudyMaterial) => {
    await db.transaction('rw', [db.materials, db.chunks], async () => {
      await db.chunks.where('materialId').equals(mat.id).delete();
      await db.materials.delete(mat.id);
    });
    pushToast({ title: `Deleted ${mat.filename} and its derived excerpts`, variant: 'info' });
    await load();
  };

  const filteredChunks = chunks.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.excerpt.toLowerCase().includes(q) ||
      c.sourceCode.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">
              Study Material Library
            </h1>
            <p className="text-sm text-[#8A8F98] mt-1">
              Local-first PDF.js extraction &amp; Sarvam Vision image OCR. Deleting a document deletes all derived chunks.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#238636] text-white border border-[#3FB950]/45 text-sm font-medium cursor-pointer hover:bg-[#2EA043]">
            <Upload className="w-4 h-4" />
            Upload Video / Image / PDF / TXT
            <input
              type="file"
              accept="video/*,audio/*,image/*,.pdf,.txt,.md"
              className="hidden"
              onChange={handleUpload}
            />
          </label>
        </header>

        {uploadAlert && (
          <div className="rounded-[10px] bg-[#D29922]/12 border border-[#D29922]/40 p-4 space-y-2 text-xs text-[#F0B45C]">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{uploadAlert}</span>
            </div>
            {pendingCloudOcrFile && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {capabilities.cloudOcrEnabled ? (
                  <Button size="sm" variant="violet" onClick={handleConfirmedCloudOcr}>
                    Confirm Cloud OCR (Sarvam Document AI)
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
            <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A8F98] absolute left-3 top-3" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search excerpts or source IDs (CK-01)..."
                  className="w-full rounded-[8px] bg-[#08090A] border border-[#30363D] pl-9 pr-3 py-2 text-sm text-[#F0F6FC] placeholder:text-[#62666D]"
                />
              </div>

              <div className="space-y-2">
                {materials.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-[8px] bg-[#161B22] border border-[#30363D] p-3 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSourceCode(m.sourceCode)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-semibold text-[#8DD6FF]">{m.sourceCode}</p>
                      <p className="text-sm font-medium text-[#F0F6FC] truncate">{m.filename}</p>
                      <p className="text-[11px] text-[#9198A1]">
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
                ))}
              </div>
            </div>

            <form
              onSubmit={handlePasteAdd}
              className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3"
            >
              <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#8DD6FF]" />
                Manual Note / Passage Entry
              </h2>
              <input
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Note title (optional)"
                className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8] placeholder:text-[#62666D]"
              />
              <textarea
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                rows={4}
                placeholder="Paste textbook paragraphs, formulas, or handwritten transcription..."
                className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3 text-xs text-[#F7F8F8] placeholder:text-[#62666D]"
              />
              <Button type="submit" size="sm" variant="violet" className="w-full">
                <Plus className="w-3.5 h-3.5" />
                Save Passage to Library
              </Button>
            </form>
          </div>

          <div className="space-y-4 min-w-0">
            <SourceViewer chunks={filteredChunks} activeSourceCode={selectedSourceCode} />
            {orderedAiQuestions.length > 0 && (
              <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-4 space-y-2.5">
                <h2 className="font-heading text-sm font-semibold text-[#F0F6FC] flex items-center gap-2">
                  <ListOrdered className="w-4 h-4 text-[#3FB950]" />
                  AI-Generated Ordered Questions (Q1–Q{orderedAiQuestions.length})
                </h2>
                <div className="space-y-2">
                  {orderedAiQuestions.map((q, idx) => (
                    <div key={q.id} className="rounded-[8px] bg-[#161B22] border border-[#30363D] p-2.5 text-xs">
                      <span className="font-semibold text-[#3FB950]">
                        Q{q.order ?? idx + 1} • {q.topic}
                      </span>
                      <p className="text-[#F0F6FC] mt-0.5">{q.question}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
