'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Send, BookOpen, Languages, Volume2, Mic, ListOrdered, Upload, Loader2 } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { Whiteboard } from '@/components/study/Whiteboard';
import { SourceViewer } from '@/components/study/SourceViewer';
import { MikoVoiceCallPanel } from '@/components/study/MikoVoiceCallPanel';
import { VoiceRecorder, type VoiceState } from '@/components/recall/Recorder';
import { useWakeWordListener } from '@/components/study/WakeWordListener';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { speechQueue } from '@/features/miko/speechQueue';
import {
  detectRequestedLanguageSwitch,
  getStudyLanguageMeta,
  STUDY_LANGUAGE_OPTIONS,
} from '@/lib/i18n/languages';
import { detectConversationalCheck } from '@/features/miko/wakeWord';
import { useApp } from '@/components/providers/AppProvider';
import { CHEMISTRY_COURSE_ID } from '@/fixtures/chemistry';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { chunkExtractedPages, sortChunksInOrder } from '@/features/learning/chunk';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import {
  craftOrderedAiStyleQuestionsLocally,
  sortQuestionsInOrder,
  type SeparatedQuestionItem,
} from '@/features/learning/questionSplit';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { createId } from '@/lib/utils';
import type { Course, MaterialChunk, StudyLanguage, StudyTask, WhiteboardOp } from '@/lib/contracts/entities';

function formatTutorModeLabel(mode: string): string {
  switch (mode) {
    case 'live_sarvam':
      return 'Live Sarvam AI';
    case 'live_sarvam_doc_class':
      return 'Sarvam Document Class';
    case 'live_voice_check':
      return 'Voice Check';
    case 'practice_demo':
      return 'Offline Mode';
    default:
      return mode.replace(/_/g, ' ');
  }
}

export default function TutorPage() {
  const { profile, capabilities, pushToast, updateProfile, updatePreferences } = useApp();
  const [courses, setCourses] = useState<Course[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('task-ck-02');
  const [showAllSources, setShowAllSources] = useState(false);
  const [question, setQuestion] = useState('Why does doubling initial concentration leave first-order half-life unchanged?');
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [recorderVoiceState, setRecorderVoiceState] = useState<VoiceState>('idle');
  const [handsFreeDiscuss, setHandsFreeDiscuss] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const callActiveRef = useRef(false);
  const [mutedMic, setMutedMic] = useState(false);
  const [callThinking, setCallThinking] = useState(false);
  const [lastHeardLine, setLastHeardLine] = useState<string | null>(null);
  const [lastMikoLine, setLastMikoLine] = useState<string | null>(null);
  const callHistoryRef = useRef<Array<{ role: 'learner' | 'miko'; text: string }>>([]);
  const teachAbortRef = useRef<AbortController | null>(null);
  const callAbortRef = useRef<AbortController | null>(null);
  const pendingQueryRef = useRef<string | null>(null);

  const [generatingQuestions, setGeneratingQuestions] = useState(false);
  const [readingDocument, setReadingDocument] = useState(false);
  const [docClassMode, setDocClassMode] = useState<'explain_class' | 'ask_questions'>('explain_class');
  const [classLecture, setClassLecture] = useState<string | null>(null);
  const [orderedQuestions, setOrderedQuestions] = useState<SeparatedQuestionItem[]>([]);
  const [translateTargetLang, setTranslateTargetLang] = useState<StudyLanguage>('hi-IN');
  const [translatingReply, setTranslatingReply] = useState(false);
  const [translatedResult, setTranslatedResult] = useState<{
    mode?: 'live_sarvam' | 'practice_demo';
    languageLabel: string;
    translatedText: string;
    romanizedCaption?: string;
    detectedSourceLanguage?: string | null;
  } | null>(null);
  const [response, setResponse] = useState<{
    mode: string;
    language?: StudyLanguage;
    explanation: string;
    workedExample: string;
    checkQuestion: string;
    romanizedCaption?: string;
    citations: Array<{ sourceId: string; page: number; excerpt: string }>;
    whiteboardOps: WhiteboardOp[];
  } | null>(null);
  const [activeCite, setActiveCite] = useState<{
    sourceId: string;
    page?: number;
    seq: number;
  } | null>(null);

  // 1. Speech queue configuration only (never reloads tasks or stops voice switch previews)
  useEffect(() => {
    speechQueue.configure({
      muted: profile?.preferences.muted ?? false,
      volume: profile?.preferences.volume ?? 0.85,
      textOnly: profile?.preferences.textOnlyMode ?? false,
      voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
      voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
      onSpeakingState: setSpeaking,
    });
  }, [
    profile?.preferences.muted,
    profile?.preferences.textOnlyMode,
    profile?.preferences.volume,
    profile?.preferences.voiceIdEn,
    profile?.preferences.voiceIdTe,
  ]);

  // 2. Mount-only workspace load + optional ?q= handoff from /library
  useEffect(() => {
    let active = true;
    const urlParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const initialQ = urlParams?.get('q')?.trim() || '';
    if (initialQ) {
      pendingQueryRef.current = initialQ;
      queueMicrotask(() => {
        if (active) setQuestion(initialQ);
      });
    }

    async function load() {
      try {
        await seedChemistryDemo();
        const [allCourses, t, c] = await Promise.all([
          db.courses.toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
          db.chunks.toArray(),
        ]);
        if (!active) return;
        setCourses(allCourses);
        setTasks(t);
        setChunks(sortChunksInOrder(c));
        const activeCourse = resolveActiveCourse(allCourses);
        if (activeCourse) {
          const firstForActive = t.find((task) => task.courseId === activeCourse.id);
          if (firstForActive) {
            setSelectedTaskId(firstForActive.id);
          }
        }
      } catch (err) {
        if (!active) return;
        pushToast({
          title: 'Could not load tutor workspace',
          description: err instanceof Error ? err.message : 'IndexedDB read error.',
          variant: 'warning',
        });
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [pushToast]);

  // 3. Unmount-only speech & network abort cleanup
  useEffect(() => {
    return () => {
      callActiveRef.current = false;
      teachAbortRef.current?.abort();
      callAbortRef.current?.abort();
      speechQueue.stopAll();
    };
  }, []);

  const profileLanguage = profile?.language ?? 'en-IN';
  const profileMikoName = profile?.preferences.mikoName ?? 'MIKO';
  const profileRomanizedCaptions = profile?.preferences.romanizedTeluguCaptions ?? true;
  const profileVoiceEn = profile?.preferences.voiceIdEn ?? 'priya';
  const profileVoiceTe = profile?.preferences.voiceIdTe ?? 'kavya';

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  const viewerChunks = useMemo(() => {
    if (showAllSources || !selectedTask?.courseId) {
      return sortChunksInOrder(chunks);
    }
    const scoped = chunks.filter((c) => c.courseId === selectedTask.courseId);
    return sortChunksInOrder(scoped.length > 0 ? scoped : chunks);
  }, [chunks, selectedTask, showAllSources]);

  const resolveSpeakerForLang = useCallback(
    (lang: StudyLanguage) => {
      if (lang === 'en-IN') return profileVoiceEn;
      if (lang === 'te-IN' || lang === 'mixed-te-en') {
        return profileVoiceTe;
      }
      return getStudyLanguageMeta(lang).defaultSpeaker;
    },
    [profileVoiceEn, profileVoiceTe]
  );

  const generateSortedQuestions = useCallback(async () => {
    const sourceList = viewerChunks.length > 0 ? viewerChunks : chunks;
    if (sourceList.length === 0) {
      pushToast({
        title: 'No study excerpts available',
        description: 'Upload a document or paste notes first to generate sorted practice questions.',
        variant: 'info',
      });
      return;
    }
    setGeneratingQuestions(true);
    try {
      const joined = sourceList
        .slice(0, 8)
        .map((c) => `[Page ${c.page}] ${c.title}: ${c.excerpt}`)
        .join('\n\n')
        .slice(0, 7500);
      const res = await fetch('/api/materials/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: selectedTask?.chapterTitle || selectedTask?.title || 'Study Practice',
          text: joined,
          language: profileLanguage,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        throw new Error(`Analyze returned HTTP ${res.status}`);
      }
      const json = (await res.json()) as {
        ok: boolean;
        data?: { classExplanation?: string; separatedQuestions?: SeparatedQuestionItem[] };
        error?: { message?: string };
      };
      if (!json.ok || !json.data) {
        throw new Error(json.error?.message ?? 'Could not analyze excerpts.');
      }
      if (json.data.classExplanation) setClassLecture(json.data.classExplanation);
      if (json.data.separatedQuestions) {
        setOrderedQuestions(sortQuestionsInOrder(json.data.separatedQuestions));
      }
    } catch {
      const joined = sourceList
        .slice(0, 8)
        .map((c) => `[Page ${c.page}] ${c.title}: ${c.excerpt}`)
        .join('\n\n');
      const localQs = craftOrderedAiStyleQuestionsLocally(
        joined,
        selectedTask?.chapterTitle || selectedTask?.title || 'Study Practice',
        6
      );
      setOrderedQuestions(localQs);
      pushToast({
        title: 'Generated local ordered practice questions',
        description: 'Live analyzer unavailable — built fresh local concept questions in page order.',
        variant: 'info',
      });
    } finally {
      setGeneratingQuestions(false);
    }
  }, [chunks, profileLanguage, pushToast, selectedTask, viewerChunks]);

  const askTutor = useCallback(
    async (lang?: StudyLanguage, customQuestion?: string, overrideChunks?: MaterialChunk[]) => {
      speechQueue.unlockAudio();
      const q = (customQuestion ?? question).trim();
      if (!q) return;
      if (customQuestion) setQuestion(customQuestion);

      const switchedLang = !lang ? detectRequestedLanguageSwitch(q) : null;
      const chosenLang: StudyLanguage = lang ?? switchedLang ?? profileLanguage;
      if (switchedLang && switchedLang !== profileLanguage) {
        void updateProfile({ language: switchedLang });
      }

      const hearing = detectConversationalCheck(q, profileMikoName);
      if (hearing.matched) {
        setResponse({
          mode: 'live_voice_check',
          language: chosenLang,
          explanation: hearing.replyText,
          workedExample: '',
          checkQuestion: 'Ask any topic doubt aloud or type a question below!',
          citations: [],
          whiteboardOps: [],
        });
        speechQueue.speak({
          id: `tutor-hear-${Date.now()}`,
          priority: 2,
          speaker: resolveSpeakerForLang(chosenLang),
          text: hearing.replyText,
          language: chosenLang,
        });
        return;
      }

      const task = tasks.find((t) => t.id === selectedTaskId);
      const pool = overrideChunks ?? chunks;
      const relevant = overrideChunks
        ? sortChunksInOrder(overrideChunks).slice(0, 4)
        : retrieveGroundedChunks(pool, task, q);

      if (relevant.length === 0) {
        pushToast({
          title: 'Upload study notes first',
          description: 'No source chunks found for this course yet. Upload a PDF/image or paste notes above.',
          variant: 'warning',
        });
        return;
      }

      teachAbortRef.current?.abort();
      const controller = new AbortController();
      teachAbortRef.current = controller;

      setLoading(true);
      setTranslatedResult(null);
      try {
        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question: q,
            topicTitle: task?.title ?? 'Class Document Topic',
            language: chosenLang,
            romanizedCaptions: profileRomanizedCaptions,
            chunks: relevant.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          pushToast({
            title: 'Tutor unavailable',
            description: `Could not reach explanation service (HTTP ${res.status}).`,
            variant: 'warning',
          });
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: NonNullable<typeof response>;
          error?: { message?: string };
        };
        if (controller.signal.aborted) return;
        if (!json.ok || !json.data) {
          pushToast({
            title: 'Explanation error',
            description: json.error?.message ?? 'Could not explain this question.',
            variant: 'warning',
          });
          return;
        }
        const effectiveLang = (json.data.language ?? chosenLang) as StudyLanguage;
        setResponse({ ...json.data, language: effectiveLang });
        // MIKO talks aloud automatically with Sarvam Bulbul voice and asks the follow-up check question!
        const spokenReply = json.data.checkQuestion
          ? `${json.data.explanation} Quick question for you: ${json.data.checkQuestion}`
          : json.data.explanation;
        speechQueue.speak({
          id: `tutor-${Date.now()}`,
          priority: 2,
          speaker: resolveSpeakerForLang(effectiveLang),
          text: spokenReply,
          romanizedCaption: json.data.romanizedCaption,
          language: effectiveLang,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        pushToast({
          title: 'Tutor request failed',
          description: err instanceof Error ? err.message : 'Network error.',
          variant: 'warning',
        });
      } finally {
        if (teachAbortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [
      chunks,
      profileLanguage,
      profileMikoName,
      profileRomanizedCaptions,
      pushToast,
      question,
      resolveSpeakerForLang,
      selectedTaskId,
      tasks,
      updateProfile,
    ]
  );

  // Trigger ?q= handoff once chunks have loaded
  useEffect(() => {
    const queued = pendingQueryRef.current;
    if (!queued || chunks.length === 0) return;
    pendingQueryRef.current = null;
    void askTutor(undefined, queued);
  }, [askTutor, chunks.length]);

  const handleVoiceCallTurn = useCallback(
    async (spokenText: string) => {
      const clean = spokenText.trim();
      if (!clean || !callActiveRef.current) return;
      speechQueue.unlockAudio();
      setLastHeardLine(clean);

      const switched = detectRequestedLanguageSwitch(clean);
      const targetLang: StudyLanguage = switched ?? profileLanguage;
      if (switched && switched !== profileLanguage) {
        void updateProfile({ language: switched });
      }
      const activeSpeaker = resolveSpeakerForLang(targetLang);

      const hearing = detectConversationalCheck(clean, profileMikoName);
      if (hearing.matched) {
        setLastMikoLine(hearing.replyText);
        callHistoryRef.current = [
          ...callHistoryRef.current,
          { role: 'learner' as const, text: clean },
          { role: 'miko' as const, text: hearing.replyText },
        ].slice(-8);
        speechQueue.speak({
          id: `call-hear-${Date.now()}`,
          priority: 2,
          speaker: activeSpeaker,
          text: hearing.replyText,
          language: targetLang,
        });
        return;
      }

      const task = tasks.find((t) => t.id === selectedTaskId);
      const relevant = retrieveGroundedChunks(chunks, task, clean);
      if (relevant.length === 0) {
        pushToast({
          title: 'No course sources found',
          description: 'Upload notes or select a course with sources to talk through them.',
          variant: 'info',
        });
        return;
      }

      callAbortRef.current?.abort();
      const controller = new AbortController();
      callAbortRef.current = controller;

      setCallThinking(true);
      try {
        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question: clean.slice(0, 580),
            topicTitle: task?.title ?? 'Voice Study Call',
            language: targetLang,
            romanizedCaptions: profileRomanizedCaptions,
            callMode: true,
            conversationHistory: callHistoryRef.current.slice(-6),
            chunks: relevant.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          pushToast({
            title: 'Voice call response unavailable',
            description: `Tutor service returned HTTP ${res.status}.`,
            variant: 'warning',
          });
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: NonNullable<typeof response>;
        };
        if (controller.signal.aborted || !callActiveRef.current) return;
        if (json.ok && json.data) {
          const reply = json.data.explanation;
          const resolvedLang = (json.data.language ?? targetLang) as StudyLanguage;
          const resolvedSpeaker = resolveSpeakerForLang(resolvedLang);
          setLastMikoLine(reply);
          callHistoryRef.current = [
            ...callHistoryRef.current,
            { role: 'learner' as const, text: clean.slice(0, 320) },
            { role: 'miko' as const, text: reply.slice(0, 320) },
          ].slice(-8);

          if (json.data.whiteboardOps && json.data.whiteboardOps.length > 0) {
            setResponse((prev) => ({
              mode: json.data!.mode,
              language: resolvedLang,
              explanation: reply,
              workedExample: json.data!.workedExample || prev?.workedExample || '',
              checkQuestion: json.data!.checkQuestion || '',
              romanizedCaption: json.data!.romanizedCaption,
              citations: json.data!.citations,
              whiteboardOps: json.data!.whiteboardOps,
            }));
          }

          speechQueue.speak({
            id: `call-reply-${Date.now()}`,
            priority: 2,
            speaker: resolvedSpeaker,
            text: reply,
            romanizedCaption: json.data.romanizedCaption,
            language: resolvedLang,
          });
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        pushToast({
          title: 'Voice call response failed',
          description: err instanceof Error ? err.message : 'Network error.',
          variant: 'warning',
        });
      } finally {
        if (callAbortRef.current === controller) {
          setCallThinking(false);
        }
      }
    },
    [
      chunks,
      profileLanguage,
      profileMikoName,
      profileRomanizedCaptions,
      pushToast,
      resolveSpeakerForLang,
      selectedTaskId,
      tasks,
      updateProfile,
    ]
  );

  const handleTutorDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readingDocument) return;
    speechQueue.stopAll();
    speechQueue.unlockAudio();
    setReadingDocument(true);
    try {
      const readRes = await readDocumentWithSarvamOrLocal(file, {
        preferSarvamReader: true,
        cloudOcrEnabled: capabilities.cloudOcrEnabled,
        liveSarvamReady: capabilities.liveSarvamReady,
        language: profile?.language ?? 'en-IN',
      });
      if (!readRes.ok || readRes.pages.length === 0) {
        pushToast({ title: 'Could not read document', description: readRes.note, variant: 'warning' });
        return;
      }

      const activeCourse = resolveActiveCourse(courses);
      const courseId = selectedTask?.courseId ?? activeCourse?.id ?? CHEMISTRY_COURSE_ID;
      const matId = createId('mat');
      const existingMats = await db.materials.toArray();
      const escaped = readRes.sourcePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`^${escaped}-(\\d+)$`, 'i');
      const maxNum = existingMats.reduce((max, m) => {
        const match = m.sourceCode.match(re);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      const sourceCode = `${readRes.sourcePrefix}-${String(maxNum + 1).padStart(2, '0')}`;
      const docTitle = file.name.replace(/\.[^.]+$/, '');
      const sortedPages = [...readRes.pages].sort((a, b) => a.page - b.page);
      const docChunks = sortChunksInOrder(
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
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          extractionState: readRes.extractionState,
          pageCount: sortedPages.length,
          createdAt: new Date().toISOString(),
        });
        if (docChunks.length > 0) {
          await db.chunks.bulkPut(docChunks);
        }
      });

      const allSorted = sortChunksInOrder(await db.chunks.toArray());
      setChunks(allSorted);
      setActiveCite({ sourceId: sourceCode, page: sortedPages[0]?.page ?? 1, seq: Date.now() });
      setShowAllSources(false);

      const rawText = sortedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 8000);
      let qs: SeparatedQuestionItem[] = [];
      let classExpl: string | undefined;
      try {
        const analyzeRes = await fetch('/api/materials/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: docTitle,
            text: rawText,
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
            qs = analyzeJson.data.separatedQuestions
              ? sortQuestionsInOrder(analyzeJson.data.separatedQuestions)
              : [];
            classExpl = analyzeJson.data.classExplanation;
          }
        }
      } catch {
        // fallback below
      }
      if (qs.length === 0) {
        qs = craftOrderedAiStyleQuestionsLocally(rawText, docTitle, 6);
      }
      if (qs.length > 0) setOrderedQuestions(qs);
      if (classExpl) setClassLecture(classExpl);

      pushToast({
        title: `${readRes.usedSarvamDocAi ? 'Sarvam Document Reader:' : 'Document loaded:'} ${file.name}`,
        description: docClassMode === 'explain_class' ? 'Explaining topic in class & on whiteboard...' : `Asking Q1 of ${qs.length} direct questions!`,
        variant: 'success',
      });

      const activeLang = profile?.language ?? 'en-IN';
      if (docClassMode === 'explain_class') {
        const cleanLecture = classExpl?.trim();
        if (cleanLecture) {
          setResponse({
            mode: 'live_sarvam_doc_class',
            language: activeLang,
            explanation: cleanLecture,
            workedExample: qs[0]?.question ? `Example Focus: ${qs[0].question}` : '',
            checkQuestion: qs[0]?.question ?? 'Try summarizing this lesson in your own words.',
            citations: docChunks.slice(0, 3).map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
            whiteboardOps: [
              { id: 'wb-doc-1', type: 'text', x: 36, y: 36, content: docTitle, stepIndex: 0 },
              { id: 'wb-doc-2', type: 'highlight', x: 36, y: 92, content: cleanLecture.slice(0, 220), stepIndex: 1 },
              ...(qs[0]?.question
                ? [{ id: 'wb-doc-3', type: 'shape' as const, x: 36, y: 158, content: qs[0].question.slice(0, 200), stepIndex: 2 }]
                : []),
            ],
          });
          speechQueue.speak({
            id: `tutor-doc-class-${Date.now()}`,
            priority: 2,
            speaker: resolveSpeakerForLang(activeLang),
            text: cleanLecture,
            language: activeLang,
          });
        } else {
          await askTutor(undefined, `Explain the core topic from "${docTitle}" clearly for class with a worked example.`, docChunks);
        }
      } else if (qs.length > 0) {
        speechQueue.speak({
          id: `tutor-doc-q1-${Date.now()}`,
          priority: 2,
          speaker: resolveSpeakerForLang(activeLang),
          text: `Here is your first direct question from ${docTitle}: ${qs[0].question}`,
          language: activeLang,
        });
      }
    } catch (err) {
      pushToast({
        title: 'Document upload failed',
        description: err instanceof Error ? err.message : 'Could not process document.',
        variant: 'warning',
      });
    } finally {
      setReadingDocument(false);
    }
  };

  const recorderActive =
    recorderVoiceState === 'listening' || recorderVoiceState === 'processing';

  const { status: wakeStatus, lastHeard } = useWakeWordListener({
    enabled: handsFreeDiscuss && !callActive && !recorderActive,
    suspended: speaking || loading || callActive || recorderActive,
    mikoName: profile?.preferences.mikoName ?? 'MIKO',
    language: profile?.language ?? 'en-IN',
    onWake: ({ trailingQuery, rawHeard }) => {
      speechQueue.unlockAudio();
      const q = trailingQuery || rawHeard;
      if (q && q.split(/\s+/).filter(Boolean).length >= 2) {
        void askTutor(undefined, q);
      } else {
        const lang = profile?.language ?? 'en-IN';
        speechQueue.speak({
          id: `tutor-ack-${Date.now()}`,
          priority: 2,
          speaker: resolveSpeakerForLang(lang),
          text: `Yes ${profile?.displayName || ''}, I'm listening! Ask your question and we will talk through it together.`,
          language: lang,
        });
      }
    },
    onUnsupported: () => setHandsFreeDiscuss(false),
  });

  const activeProfileLang = profile?.language ?? 'en-IN';
  const activeVoiceId = resolveSpeakerForLang(activeProfileLang);

  return (
    <AppShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <StaticMiko
              state={speaking ? 'speaking' : loading || callThinking ? 'thinking' : callActive || handsFreeDiscuss || wakeStatus === 'awaiting_question' ? 'listening' : 'idle'}
              size={64}
            />
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0D6E0]">
                <Sparkles className="w-3.5 h-3.5" />
                Grounded Voice Explanations + Interactive Discussion + Interactive Whiteboard
              </span>
              <h1 className="font-heading text-2xl font-bold text-[#F7F8F8] mt-1">
                MIKO AI Tutor &amp; Teaching Whiteboard
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                speechQueue.unlockAudio();
                setHandsFreeDiscuss((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border text-xs font-medium transition ${
                handsFreeDiscuss
                  ? 'bg-[#27A644]/20 border-[#27A644]/45 text-[#27A644]'
                  : 'bg-[#0F1011] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {handsFreeDiscuss ? 'AI Discussion Voice: On' : 'Always-On Talk With MIKO'}
            </button>
            <select
              aria-label="Tutor Sarvam language"
              value={activeProfileLang}
              onChange={(e) => {
                speechQueue.unlockAudio();
                const nextLang = e.target.value as StudyLanguage;
                void updateProfile({ language: nextLang });
              }}
              style={{ colorScheme: 'dark' }}
              className="rounded-[8px] bg-[#0F1011] border border-[#23252A] px-2.5 py-1.5 text-xs text-[#F7F8F8]"
            >
              {STUDY_LANGUAGE_OPTIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label} ({l.nativeLabel})
                </option>
              ))}
            </select>
            {handsFreeDiscuss && lastHeard && (
              <span className="text-[11px] text-[#D0D6E0] truncate max-w-[180px]">
                &ldquo;{lastHeard}&rdquo;
              </span>
            )}
            {speaking && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#27A644]/20 border border-[#27A644]/40 text-xs text-[#27A644]">
                <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                MIKO Speaking
              </span>
            )}
            <select
              aria-label="Tutor study task"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              style={{ colorScheme: 'dark' }}
              className="w-full sm:w-auto max-w-full rounded-[8px] bg-[#0F1011] border border-[#23252A] px-3 py-2 text-xs text-[#F7F8F8]"
            >
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        </header>

        {/* Live Direct Voice Call Mode (Talk naturally back-and-forth without sending text messages) */}
        <MikoVoiceCallPanel
          mikoName={profile?.preferences.mikoName ?? 'MIKO'}
          language={activeProfileLang}
          selectedVoice={activeVoiceId}
          callActive={callActive}
          mutedMic={mutedMic}
          mikoSpeaking={speaking}
          mikoThinking={callThinking}
          lastHeardLine={lastHeardLine}
          lastMikoLine={lastMikoLine}
          onToggleCall={(next) => {
            callActiveRef.current = next;
            setCallActive(next);
            setMutedMic(false);
            if (next) {
              setHandsFreeDiscuss(false);
              callHistoryRef.current = [];
              const greet = `Hey! I'm on the call with you now. Whatever you're studying or stuck on, just talk to me naturally.`;
              setLastMikoLine(greet);
              speechQueue.speak({
                id: `call-start-${Date.now()}`,
                priority: 2,
                speaker: activeVoiceId,
                text: greet,
                language: activeProfileLang,
              });
            } else {
              callAbortRef.current?.abort();
              setCallThinking(false);
              speechQueue.stopAll();
            }
          }}
          onToggleMicMute={() => setMutedMic((m) => !m)}
          onInterrupt={() => {
            callAbortRef.current?.abort();
            setCallThinking(false);
            speechQueue.stopAll();
          }}
          onSelectVoice={(voiceId) => {
            speechQueue.unlockAudio();
            void updatePreferences(
              voiceId === 'kavya' ? { voiceIdEn: voiceId, voiceIdTe: 'kavya' } : { voiceIdEn: voiceId }
            );
            const label = voiceId === 'simran_en_edtech_bot' ? 'Simran' : voiceId;
            speechQueue.speak({
              id: `call-voice-${Date.now()}`,
              priority: 2,
              speaker: voiceId,
              text: `Switched to Sarvam's ${label} voice. Keep going whenever you're ready!`,
              language: voiceId === 'kavya' ? 'te-IN' : activeProfileLang,
            });
          }}
          onSpokenTurn={handleVoiceCallTurn}
        />

        {/* Auto-Send Voice Recorder (when not in Live Call) + Prompt Composer & Document Reader */}
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
          {!callActive && (
            <VoiceRecorder
              language={activeProfileLang}
              liveSarvamReady={capabilities.liveSarvamReady}
              autoSendOnSilence
              label="Ask by Voice (Auto-Send & Speak)"
              onStateChange={setRecorderVoiceState}
              onTranscript={(text) => askTutor(undefined, text)}
            />
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askTutor();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a doubt grounded in your study notes..."
              className="flex-1 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3.5 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
            />
            <Button type="submit" variant="mint" disabled={loading}>
              <Send className="w-4 h-4" />
              {loading ? 'Explaining...' : 'Explain & Speak'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => askTutor('te-IN')} disabled={loading}>
              <Languages className="w-4 h-4" />
              Explain in Telugu
            </Button>
          </form>

          {/* Direct Document Upload with Sarvam Document Reader */}
          <div className="pt-2 border-t border-[#23252A] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[#8A8F98]">Document Action:</span>
              <div className="inline-flex rounded-[7px] bg-[#141516] border border-[#23252A] p-0.5">
                <button
                  type="button"
                  onClick={() => setDocClassMode('explain_class')}
                  className={`px-2.5 py-1 rounded-[5px] font-medium transition ${
                    docClassMode === 'explain_class' ? 'bg-[#18191A] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  Explain in Class
                </button>
                <button
                  type="button"
                  onClick={() => setDocClassMode('ask_questions')}
                  className={`px-2.5 py-1 rounded-[5px] font-medium transition ${
                    docClassMode === 'ask_questions' ? 'bg-[#18191A] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  Ask Direct Questions
                </button>
              </div>
              {classLecture && (
                <button
                  type="button"
                  onClick={() => {
                    speechQueue.unlockAudio();
                    speechQueue.speak({
                      id: `class-lec-${Date.now()}`,
                      priority: 2,
                      speaker: activeVoiceId,
                      text: classLecture,
                      language: activeProfileLang,
                    });
                  }}
                  className="text-[#D0D6E0] hover:text-[#F7F8F8] inline-flex items-center gap-1 underline"
                >
                  <Volume2 className="w-3 h-3" />
                  Replay Class Brief
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] bg-[#141516] border border-[#23252A] hover:border-[#34343A] text-xs font-medium text-[#F7F8F8] cursor-pointer">
              {readingDocument ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-[#5E6AD2]" />}
              {readingDocument ? 'Sarvam Reading Document...' : 'Upload Doc (Sarvam Document Reader)'}
              <input
                type="file"
                accept=".pdf,.docx,.zip,.tif,.tiff,image/*,.txt,.md,video/*,audio/*"
                className="hidden"
                onChange={handleTutorDocUpload}
              />
            </label>
          </div>
        </div>

        {/* Readable Explanation + Source Citations */}
        {response && (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A8F98]">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#F7F8F8]">
                  MIKO Explanation ({formatTutorModeLabel(response.mode)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    speechQueue.unlockAudio();
                    const replyLang = response.language ?? activeProfileLang;
                    speechQueue.speak({
                      id: `replay-${Date.now()}`,
                      priority: 2,
                      speaker: resolveSpeakerForLang(replyLang),
                      text: response.explanation,
                      romanizedCaption: response.romanizedCaption,
                      language: replyLang,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#141516] border border-[#23252A] text-[#D0D6E0] hover:border-[#D0D6E0]"
                >
                  <Volume2 className="w-3 h-3" />
                  Replay Voice
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {response.citations.map((c, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveCite({ sourceId: c.sourceId, page: c.page, seq: Date.now() + idx })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#27A644]/15 border border-[#27A644]/35 text-[#27A644] font-medium hover:brightness-110"
                  >
                    <BookOpen className="w-3 h-3" />
                    [{c.sourceId} p.{c.page}]
                  </button>
                ))}
              </div>
            </div>

            <p className="text-base text-[#F7F8F8] leading-relaxed max-w-3xl">{response.explanation}</p>
            {response.romanizedCaption && (
              <p className="text-xs text-[#8A8F98] italic">Romanized Phonetics: {response.romanizedCaption}</p>
            )}

            {/* Instant Sarvam Translate (/translate) + Text-LID (/text-lid) + Transliterate Across All 10 Indian Languages */}
            <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Languages className="w-3.5 h-3.5 text-[#5E6AD2]" />
                <span className="font-medium text-[#D0D6E0]">Translate &amp; Speak (Sarvam Mayura v1 + Bulbul v3):</span>
                <select
                  aria-label="Translate explanation target language"
                  value={translateTargetLang}
                  onChange={(e) => setTranslateTargetLang(e.target.value as StudyLanguage)}
                  style={{ colorScheme: 'dark' }}
                  className="rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
                >
                  {STUDY_LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label} ({l.nativeLabel})
                    </option>
                  ))}
                </select>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={translatingReply}
                onClick={async () => {
                  speechQueue.unlockAudio();
                  setTranslatingReply(true);
                  try {
                    const trRes = await fetch('/api/translate', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        text: response.explanation.slice(0, 1200),
                        sourceLanguage: 'auto',
                        targetLanguage: translateTargetLang,
                        includeRomanizedCaption: true,
                      }),
                    });
                    const ct = trRes.headers.get('content-type') || '';
                    if (!trRes.ok || !ct.includes('application/json')) {
                      pushToast({
                        title: 'Translation failed',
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
                        title: 'Translation unavailable',
                        description: trJson.error?.message ?? 'Could not translate explanation.',
                        variant: 'warning',
                      });
                      return;
                    }

                    setTranslatedResult(trJson.data);
                    if (trJson.data.mode === 'practice_demo') {
                      pushToast({
                        title: 'Offline Translation',
                        description: 'Live Sarvam Mayura translation requires an active API key; keeping English audio.',
                        variant: 'info',
                      });
                    } else {
                      speechQueue.speak({
                        id: `tutor-tr-${Date.now()}`,
                        priority: 2,
                        speaker: resolveSpeakerForLang(translateTargetLang),
                        text: trJson.data.translatedText,
                        romanizedCaption: trJson.data.romanizedCaption,
                        language: translateTargetLang,
                      });
                    }
                  } catch (err) {
                    pushToast({
                      title: 'Translation failed',
                      description: err instanceof Error ? err.message : 'Network error.',
                      variant: 'warning',
                    });
                  } finally {
                    setTranslatingReply(false);
                  }
                }}
              >
                <Volume2 className="w-3.5 h-3.5" />
                {translatingReply
                  ? 'Translating...'
                  : `Translate & Speak (${getStudyLanguageMeta(translateTargetLang).label})`}
              </Button>
            </div>

            {translatedResult && (
              <div className="rounded-[8px] bg-[#08090A] border border-[#5E6AD2]/35 p-3.5 space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA5F6]">
                  <span>
                    {translatedResult.mode === 'practice_demo'
                      ? `Offline Preview • ${translatedResult.languageLabel}`
                      : `Sarvam Mayura v1 • ${translatedResult.languageLabel}`}
                  </span>
                  {translatedResult.detectedSourceLanguage && (
                    <span>Detected source via /text-lid: {translatedResult.detectedSourceLanguage}</span>
                  )}
                </div>
                <p className="text-[#F7F8F8] leading-relaxed">{translatedResult.translatedText}</p>
                {translatedResult.romanizedCaption && (
                  <p className="text-xs text-[#8A8F98] italic">
                    Romanized Phonetics: {translatedResult.romanizedCaption}
                  </p>
                )}
              </div>
            )}

            {response.workedExample && (
              <div className="rounded-[8px] bg-[#141516] border border-[#23252A] p-4 text-sm text-[#27A644]">
                <strong>Worked Example:</strong> <span className="text-[#F7F8F8]">{response.workedExample}</span>
              </div>
            )}

            <div className="rounded-[8px] bg-[#08090A] border border-[#23252A] p-4 text-sm">
              <strong className="text-[#E3B341]">Quick Self-Check:</strong>{' '}
              <span className="text-[#F7F8F8]">{response.checkQuestion}</span>
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <Whiteboard
            ops={response?.whiteboardOps ?? []}
            explaining={loading}
            onAskTelugu={() => askTutor('te-IN')}
          />
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="inline-flex rounded-[8px] bg-[#0F1011] border border-[#23252A] p-0.5">
                <button
                  type="button"
                  onClick={() => setShowAllSources(false)}
                  className={`px-2.5 py-1 rounded-[6px] font-medium transition ${
                    !showAllSources ? 'bg-[#18191A] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  Current Course ({viewerChunks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllSources(true)}
                  className={`px-2.5 py-1 rounded-[6px] font-medium transition ${
                    showAllSources ? 'bg-[#18191A] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  All Library ({chunks.length})
                </button>
              </div>
              <Button
                size="sm"
                variant="violet"
                onClick={generateSortedQuestions}
                disabled={generatingQuestions}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                {generatingQuestions ? 'Generating AI Questions...' : 'Generate Sorted AI Questions'}
              </Button>
            </div>
            <SourceViewer
              chunks={viewerChunks}
              activeSourceCode={activeCite?.sourceId}
              activePage={activeCite?.page}
              activeSelectionKey={activeCite?.seq}
            />
          </div>
        </div>

        {/* Automatically Sorted AI-Generated Practice Questions (Never Copied Verbatim) */}
        {orderedQuestions.length > 0 && (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-sm font-semibold text-[#F7F8F8] flex items-center gap-2">
                  <ListOrdered className="w-4 h-4 text-[#27A644]" />
                  AI-Generated Practice Questions (Automatically Sorted Q1–Q{orderedQuestions.length})
                </h2>
                <p className="text-xs text-[#8A8F98] mt-0.5">
                  Fresh original questions synthesized in sequential concept order by Sarvam AI — click any question to ask MIKO aloud.
                </p>
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              {orderedQuestions.map((oq, idx) => (
                <div
                  key={oq.id}
                  className="rounded-[9px] bg-[#141516] border border-[#23252A] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#27A644]">
                        Q{oq.order ?? idx + 1} • {oq.topic}
                      </span>
                      {oq.page && <span className="text-[#8A8F98]">Page {oq.page}</span>}
                    </div>
                    <p className="text-sm text-[#F7F8F8] mt-1">{oq.question}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#8A8F98] truncate">{oq.hint}</span>
                    <Button
                      size="sm"
                      variant="mint"
                      className="shrink-0 whitespace-nowrap"
                      onClick={() => askTutor(undefined, oq.question)}
                    >
                      Ask MIKO
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
