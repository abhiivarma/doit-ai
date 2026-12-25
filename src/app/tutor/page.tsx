'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Send, BookOpen, Languages, Volume2, Mic, ListOrdered, Upload, Loader2 } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { Whiteboard } from '@/components/study/Whiteboard';
import { SourceViewer } from '@/components/study/SourceViewer';
import { MikoVoiceCallPanel } from '@/components/study/MikoVoiceCallPanel';
import { VoiceRecorder } from '@/components/recall/Recorder';
import { useWakeWordListener } from '@/components/study/WakeWordListener';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { speechQueue } from '@/features/miko/speechQueue';
import { STUDY_LANGUAGE_OPTIONS } from '@/lib/i18n/languages';
import { detectConversationalCheck } from '@/features/miko/wakeWord';
import { useApp } from '@/components/providers/AppProvider';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { chunkExtractedPages, sortChunksInOrder } from '@/features/learning/chunk';
import { readDocumentWithSarvamOrLocal } from '@/features/learning/docReader';
import { sortQuestionsInOrder, type SeparatedQuestionItem } from '@/features/learning/questionSplit';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { createId } from '@/lib/utils';
import type { MaterialChunk, StudyLanguage, StudyTask, WhiteboardOp } from '@/lib/contracts/entities';

export default function TutorPage() {
  const { profile, capabilities, pushToast, updateProfile, updatePreferences } = useApp();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('task-ck-02');
  const [showAllSources, setShowAllSources] = useState(false);
  const [question, setQuestion] = useState('Why does doubling initial concentration leave first-order half-life unchanged?');
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [handsFreeDiscuss, setHandsFreeDiscuss] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [mutedMic, setMutedMic] = useState(false);
  const [callThinking, setCallThinking] = useState(false);
  const [lastHeardLine, setLastHeardLine] = useState<string | null>(null);
  const [lastMikoLine, setLastMikoLine] = useState<string | null>(null);
  const callHistoryRef = useRef<Array<{ role: 'learner' | 'miko'; text: string }>>([]);
  const [generatingQuestions, setGeneratingQuestions] = useState(false);
  const [readingDocument, setReadingDocument] = useState(false);
  const [docClassMode, setDocClassMode] = useState<'explain_class' | 'ask_questions'>('explain_class');
  const [classLecture, setClassLecture] = useState<string | null>(null);
  const [orderedQuestions, setOrderedQuestions] = useState<SeparatedQuestionItem[]>([]);
  const [response, setResponse] = useState<{
    mode: string;
    explanation: string;
    workedExample: string;
    checkQuestion: string;
    romanizedCaption?: string;
    citations: Array<{ sourceId: string; page: number; excerpt: string }>;
    whiteboardOps: WhiteboardOp[];
  } | null>(null);
  const [activeCite, setActiveCite] = useState<string | undefined>(undefined);

  useEffect(() => {
    speechQueue.configure({
      muted: profile?.preferences.muted ?? false,
      volume: profile?.preferences.volume ?? 0.85,
      textOnly: profile?.preferences.textOnlyMode ?? false,
      voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
      voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
      onSpeakingState: setSpeaking,
    });
    async function load() {
      await seedChemistryDemo();
      const [allCourses, t, c] = await Promise.all([
        db.courses.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
        db.chunks.toArray(),
      ]);
      setTasks(t);
      setChunks(sortChunksInOrder(c));
      const active = resolveActiveCourse(allCourses);
      if (active) {
        const firstForActive = t.find((task) => task.courseId === active.id);
        if (firstForActive) {
          setSelectedTaskId(firstForActive.id);
        }
      }
    }
    load();
    return () => speechQueue.stopAll();
  }, [
    profile?.preferences.muted,
    profile?.preferences.textOnlyMode,
    profile?.preferences.volume,
    profile?.preferences.voiceIdEn,
    profile?.preferences.voiceIdTe,
  ]);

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

  const generateSortedQuestions = useCallback(async () => {
    const sourceList = viewerChunks.length > 0 ? viewerChunks : chunks;
    if (sourceList.length === 0) return;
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
          language: profile?.language ?? 'en-IN',
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { classExplanation?: string; separatedQuestions?: SeparatedQuestionItem[] };
      };
      if (json.ok && json.data) {
        if (json.data.classExplanation) setClassLecture(json.data.classExplanation);
        if (json.data.separatedQuestions) {
          setOrderedQuestions(sortQuestionsInOrder(json.data.separatedQuestions));
        }
      }
    } finally {
      setGeneratingQuestions(false);
    }
  }, [chunks, profile?.language, selectedTask, viewerChunks]);

  const askTutor = useCallback(
    async (lang?: StudyLanguage, customQuestion?: string, overrideChunks?: MaterialChunk[]) => {
      speechQueue.unlockAudio();
      const q = (customQuestion ?? question).trim();
      if (!q) return;
      if (customQuestion) setQuestion(customQuestion);

      const hearing = detectConversationalCheck(q, profile?.preferences.mikoName ?? 'MIKO');
      if (hearing.matched) {
        setResponse({
          mode: 'live_voice_check',
          explanation: hearing.replyText,
          workedExample: '',
          checkQuestion: 'Ask any topic doubt aloud or type a question below!',
          citations: [],
          whiteboardOps: [],
        });
        speechQueue.speak({
          id: `tutor-hear-${Date.now()}`,
          priority: 2,
          text: hearing.replyText,
          language: lang ?? profile?.language ?? 'en-IN',
        });
        return;
      }

      setLoading(true);
      try {
        const task = tasks.find((t) => t.id === selectedTaskId);
        const pool = overrideChunks ?? chunks;
        const relevant = overrideChunks ? sortChunksInOrder(overrideChunks).slice(0, 4) : retrieveGroundedChunks(pool, task, q);
        const chosenLang = lang ?? profile?.language ?? 'en-IN';

        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            topicTitle: task?.title ?? 'Class Document Topic',
            language: chosenLang,
            romanizedCaptions: profile?.preferences.romanizedTeluguCaptions ?? true,
            chunks: relevant.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: NonNullable<typeof response>;
        };
        if (json.ok && json.data) {
          setResponse(json.data);
          // MIKO talks aloud automatically with Sarvam Bulbul voice and asks the follow-up check question!
          const spokenReply = json.data.checkQuestion
            ? `${json.data.explanation} Quick question for you: ${json.data.checkQuestion}`
            : json.data.explanation;
          speechQueue.speak({
            id: `tutor-${Date.now()}`,
            priority: 2,
            text: spokenReply,
            romanizedCaption: json.data.romanizedCaption,
            language: chosenLang,
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [chunks, profile?.language, profile?.preferences.mikoName, profile?.preferences.romanizedTeluguCaptions, question, selectedTaskId, tasks]
  );

  const handleVoiceCallTurn = useCallback(
    async (spokenText: string) => {
      const clean = spokenText.trim();
      if (!clean) return;
      speechQueue.unlockAudio();
      setLastHeardLine(clean);

      const mikoName = profile?.preferences.mikoName ?? 'MIKO';
      const targetLang = profile?.language ?? 'en-IN';
      const preferredVoice = profile?.preferences.voiceIdEn ?? 'priya';
      const activeSpeaker = targetLang === 'te-IN' ? (profile?.preferences.voiceIdTe ?? 'kavya') : preferredVoice;

      const hearing = detectConversationalCheck(clean, mikoName);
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
          language: targetLang === 'en-IN' && activeSpeaker === 'kavya' ? 'te-IN' : targetLang,
        });
        return;
      }

      setCallThinking(true);
      try {
        const task = tasks.find((t) => t.id === selectedTaskId);
        const relevant = retrieveGroundedChunks(chunks, task, clean);

        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: clean.slice(0, 580),
            topicTitle: task?.title ?? 'Voice Study Call',
            language: targetLang,
            romanizedCaptions: profile?.preferences.romanizedTeluguCaptions ?? true,
            callMode: true,
            conversationHistory: callHistoryRef.current.slice(-6),
            chunks: relevant.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: NonNullable<typeof response>;
        };
        if (json.ok && json.data) {
          const reply = json.data.explanation;
          setLastMikoLine(reply);
          callHistoryRef.current = [
            ...callHistoryRef.current,
            { role: 'learner' as const, text: clean.slice(0, 320) },
            { role: 'miko' as const, text: reply.slice(0, 320) },
          ].slice(-8);

          if (json.data.whiteboardOps && json.data.whiteboardOps.length > 0) {
            setResponse((prev) => ({
              mode: json.data!.mode,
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
            speaker: activeSpeaker,
            text: reply,
            romanizedCaption: json.data.romanizedCaption,
            language: targetLang === 'en-IN' && activeSpeaker === 'kavya' ? 'te-IN' : targetLang,
          });
        }
      } finally {
        setCallThinking(false);
      }
    },
    [
      chunks,
      profile?.language,
      profile?.preferences.mikoName,
      profile?.preferences.romanizedTeluguCaptions,
      profile?.preferences.voiceIdEn,
      profile?.preferences.voiceIdTe,
      selectedTaskId,
      tasks,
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

      const courseId = selectedTask?.courseId ?? 'course-ap-chem-demo';
      const matId = createId('mat');
      const existingCount = await db.materials.count();
      const sourceCode = `${readRes.sourcePrefix}-${String(existingCount + 1).padStart(2, '0')}`;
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
        await db.chunks.bulkPut(docChunks);
      });

      const allSorted = sortChunksInOrder(await db.chunks.toArray());
      setChunks(allSorted);
      setActiveCite(sourceCode);
      setShowAllSources(false);

      const rawText = sortedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 8000);
      const analyzeRes = await fetch('/api/materials/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: docTitle,
          text: rawText,
          language: profile?.language ?? 'en-IN',
        }),
      });
      const analyzeJson = (await analyzeRes.json()) as {
        ok: boolean;
        data?: { classExplanation?: string; separatedQuestions?: SeparatedQuestionItem[] };
      };
      const qs = analyzeJson.data?.separatedQuestions ? sortQuestionsInOrder(analyzeJson.data.separatedQuestions) : [];
      if (qs.length > 0) setOrderedQuestions(qs);
      if (analyzeJson.data?.classExplanation) setClassLecture(analyzeJson.data.classExplanation);

      pushToast({
        title: `${readRes.usedSarvamDocAi ? 'Sarvam Document Reader:' : 'Document loaded:'} ${file.name}`,
        description: docClassMode === 'explain_class' ? 'Explaining topic in class & on whiteboard...' : `Asking Q1 of ${qs.length} direct questions!`,
        variant: 'success',
      });

      if (docClassMode === 'explain_class') {
        const cleanLecture = analyzeJson.data?.classExplanation?.trim();
        if (cleanLecture) {
          setResponse({
            mode: 'live_sarvam_doc_class',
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
            text: cleanLecture,
            language: profile?.language ?? 'en-IN',
          });
        } else {
          await askTutor(undefined, `Explain the core topic from "${docTitle}" clearly for class with a worked example.`, docChunks);
        }
      } else if (qs.length > 0) {
        speechQueue.speak({
          id: `tutor-doc-q1-${Date.now()}`,
          priority: 2,
          text: `Here is your first direct question from ${docTitle}: ${qs[0].question}`,
          language: profile?.language ?? 'en-IN',
        });
      }
    } finally {
      setReadingDocument(false);
    }
  };

  const { status: wakeStatus, lastHeard } = useWakeWordListener({
    enabled: handsFreeDiscuss && !callActive,
    suspended: speaking || loading || callActive,
    mikoName: profile?.preferences.mikoName ?? 'MIKO',
    language: profile?.language ?? 'en-IN',
    onWake: ({ trailingQuery, rawHeard }) => {
      speechQueue.unlockAudio();
      const q = trailingQuery || rawHeard;
      if (q && q.split(/\s+/).filter(Boolean).length >= 2) {
        void askTutor(undefined, q);
      } else {
        speechQueue.speak({
          id: `tutor-ack-${Date.now()}`,
          priority: 2,
          text: `Yes ${profile?.displayName || ''}, I'm listening! Ask your question and we will talk through it together.`,
          language: profile?.language ?? 'en-IN',
        });
      }
    },
    onUnsupported: () => setHandsFreeDiscuss(false),
  });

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
                Grounded Voice Explanations + Interactive Discussion + White Whiteboard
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
              value={profile?.language ?? 'en-IN'}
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
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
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
          language={profile?.language ?? 'en-IN'}
          selectedVoice={profile?.preferences.voiceIdEn ?? 'priya'}
          callActive={callActive}
          mutedMic={mutedMic}
          mikoSpeaking={speaking}
          mikoThinking={callThinking}
          lastHeardLine={lastHeardLine}
          lastMikoLine={lastMikoLine}
          onToggleCall={(next) => {
            setCallActive(next);
            setMutedMic(false);
            if (next) {
              setHandsFreeDiscuss(false);
              callHistoryRef.current = [];
              const targetLang = profile?.language ?? 'en-IN';
              const preferredVoice = profile?.preferences.voiceIdEn ?? 'priya';
              const greet = `Hey! I'm on the call with you now. Whatever you're studying or stuck on, just talk to me naturally.`;
              setLastMikoLine(greet);
              speechQueue.speak({
                id: `call-start-${Date.now()}`,
                priority: 2,
                speaker: targetLang === 'te-IN' ? (profile?.preferences.voiceIdTe ?? 'kavya') : preferredVoice,
                text: greet,
                language: targetLang === 'en-IN' && preferredVoice === 'kavya' ? 'te-IN' : targetLang,
              });
            } else {
              speechQueue.stopAll();
            }
          }}
          onToggleMicMute={() => setMutedMic((m) => !m)}
          onInterrupt={() => {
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
              language: voiceId === 'kavya' ? 'te-IN' : (profile?.language ?? 'en-IN'),
            });
          }}
          onSpokenTurn={handleVoiceCallTurn}
        />

        {/* Auto-Send Voice Recorder (when not in Live Call) + Prompt Composer & Document Reader */}
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
          {!callActive && (
            <VoiceRecorder
              language={profile?.language ?? 'en-IN'}
              liveSarvamReady={capabilities.liveSarvamReady}
              autoSendOnSilence
              label="Ask by Voice (Auto-Send & Speak)"
              onTranscript={(text) => askTutor(undefined, text)}
            />
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a doubt grounded in your study notes..."
              className="flex-1 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3.5 py-2 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
            />
            <Button variant="mint" onClick={() => askTutor()} disabled={loading}>
              <Send className="w-4 h-4" />
              {loading ? 'Explaining...' : 'Explain & Speak'}
            </Button>
            <Button variant="secondary" onClick={() => askTutor('te-IN')} disabled={loading}>
              <Languages className="w-4 h-4" />
              Explain in Telugu
            </Button>
          </div>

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
                  onClick={() =>
                    speechQueue.speak({
                      id: `class-lec-${Date.now()}`,
                      priority: 2,
                      text: classLecture,
                      language: profile?.language ?? 'en-IN',
                    })
                  }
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
                <span className="font-semibold text-[#F7F8F8]">MIKO Explanation ({response.mode})</span>
                <button
                  type="button"
                  onClick={() =>
                    speechQueue.speak({
                      id: `replay-${Date.now()}`,
                      priority: 2,
                      text: response.explanation,
                      language: profile?.language ?? 'en-IN',
                    })
                  }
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
                    onClick={() => setActiveCite(c.sourceId)}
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
              <p className="text-xs text-[#8A8F98] italic">Romanized Telugu: {response.romanizedCaption}</p>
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
          <Whiteboard ops={response?.whiteboardOps ?? []} onAskTelugu={() => askTutor('te-IN')} />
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
            <SourceViewer chunks={viewerChunks} activeSourceCode={activeCite} />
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
