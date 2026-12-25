'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles, Send, BookOpen, Languages, Volume2, Mic, ListOrdered } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { Whiteboard } from '@/components/study/Whiteboard';
import { SourceViewer } from '@/components/study/SourceViewer';
import { VoiceRecorder } from '@/components/recall/Recorder';
import { useWakeWordListener } from '@/components/study/WakeWordListener';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { speechQueue } from '@/features/miko/speechQueue';
import { detectConversationalCheck } from '@/features/miko/wakeWord';
import { useApp } from '@/components/providers/AppProvider';
import { db, seedChemistryDemo } from '@/lib/local/db';
import { sortChunksInOrder } from '@/features/learning/chunk';
import { sortQuestionsInOrder, type SeparatedQuestionItem } from '@/features/learning/questionSplit';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import type { MaterialChunk, StudyTask, WhiteboardOp } from '@/lib/contracts/entities';

export default function TutorPage() {
  const { profile, capabilities } = useApp();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('task-ck-02');
  const [showAllSources, setShowAllSources] = useState(false);
  const [question, setQuestion] = useState('Why does doubling initial concentration leave first-order half-life unchanged?');
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [handsFreeDiscuss, setHandsFreeDiscuss] = useState(false);
  const [generatingQuestions, setGeneratingQuestions] = useState(false);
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
      const [t, c] = await Promise.all([db.tasks.orderBy('orderIndex').toArray(), db.chunks.toArray()]);
      setTasks(t);
      setChunks(sortChunksInOrder(c));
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
        data?: { separatedQuestions?: SeparatedQuestionItem[] };
      };
      if (json.ok && json.data?.separatedQuestions) {
        setOrderedQuestions(sortQuestionsInOrder(json.data.separatedQuestions));
      }
    } finally {
      setGeneratingQuestions(false);
    }
  }, [chunks, profile?.language, selectedTask, viewerChunks]);

  const askTutor = useCallback(
    async (lang?: 'en-IN' | 'te-IN' | 'mixed-te-en', customQuestion?: string) => {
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
        const relevant = retrieveGroundedChunks(chunks, task, q);
        const chosenLang = lang ?? profile?.language ?? 'en-IN';

        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            topicTitle: task?.title ?? 'Chemistry Concepts',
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

  const { status: wakeStatus, lastHeard } = useWakeWordListener({
    enabled: handsFreeDiscuss,
    suspended: speaking || loading,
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
              state={speaking ? 'speaking' : loading ? 'thinking' : handsFreeDiscuss || wakeStatus === 'awaiting_question' ? 'listening' : 'idle'}
              size={64}
            />
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8DD6FF]">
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
                  ? 'bg-[#238636]/20 border-[#3FB950]/45 text-[#3FB950]'
                  : 'bg-[#0F1011] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {handsFreeDiscuss ? 'AI Discussion Voice: On' : 'Always-On Talk With MIKO'}
            </button>
            {handsFreeDiscuss && lastHeard && (
              <span className="text-[11px] text-[#8DD6FF] truncate max-w-[180px]">
                &ldquo;{lastHeard}&rdquo;
              </span>
            )}
            {speaking && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#238636]/20 border border-[#3FB950]/40 text-xs text-[#3FB950]">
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

        {/* Auto-Send Voice Recorder + Prompt Composer */}
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
          <VoiceRecorder
            language={profile?.language ?? 'en-IN'}
            liveSarvamReady={capabilities.liveSarvamReady}
            autoSendOnSilence
            label="Ask by Voice (Auto-Send & Speak)"
            onTranscript={(text) => askTutor(undefined, text)}
          />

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
        </div>

        {/* Readable Explanation + Source Citations */}
        {response && (
          <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A8F98]">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#F0F6FC]">MIKO Explanation ({response.mode})</span>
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
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#161B22] border border-[#30363D] text-[#8DD6FF] hover:border-[#8DD6FF]"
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
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#238636]/15 border border-[#3FB950]/35 text-[#3FB950] font-medium hover:brightness-110"
                  >
                    <BookOpen className="w-3 h-3" />
                    [{c.sourceId} p.{c.page}]
                  </button>
                ))}
              </div>
            </div>

            <p className="text-base text-[#F0F6FC] leading-relaxed max-w-3xl">{response.explanation}</p>
            {response.romanizedCaption && (
              <p className="text-xs text-[#9198A1] italic">Romanized Telugu: {response.romanizedCaption}</p>
            )}

            {response.workedExample && (
              <div className="rounded-[8px] bg-[#161B22] border border-[#30363D] p-4 text-sm text-[#3FB950]">
                <strong>Worked Example:</strong> <span className="text-[#F0F6FC]">{response.workedExample}</span>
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
                    !showAllSources ? 'bg-[#21262D] text-[#F0F6FC]' : 'text-[#8A8F98] hover:text-[#F0F6FC]'
                  }`}
                >
                  Current Course ({viewerChunks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllSources(true)}
                  className={`px-2.5 py-1 rounded-[6px] font-medium transition ${
                    showAllSources ? 'bg-[#21262D] text-[#F0F6FC]' : 'text-[#8A8F98] hover:text-[#F0F6FC]'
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
          <div className="rounded-[12px] bg-[#0D1117] border border-[#30363D] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-sm font-semibold text-[#F0F6FC] flex items-center gap-2">
                  <ListOrdered className="w-4 h-4 text-[#3FB950]" />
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
                  className="rounded-[9px] bg-[#161B22] border border-[#30363D] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#3FB950]">
                        Q{oq.order ?? idx + 1} • {oq.topic}
                      </span>
                      {oq.page && <span className="text-[#8A8F98]">Page {oq.page}</span>}
                    </div>
                    <p className="text-sm text-[#F0F6FC] mt-1">{oq.question}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#9198A1] truncate">{oq.hint}</span>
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
