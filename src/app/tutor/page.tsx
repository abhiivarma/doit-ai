'use client';

import { useCallback, useEffect, useState } from 'react';
import { Sparkles, Send, BookOpen, Languages, Volume2, Mic } from 'lucide-react';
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
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import type { MaterialChunk, StudyTask, WhiteboardOp } from '@/lib/contracts/entities';

export default function TutorPage() {
  const { profile, capabilities } = useApp();
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('task-ck-02');
  const [question, setQuestion] = useState('Why does doubling initial concentration leave first-order half-life unchanged?');
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [handsFreeDiscuss, setHandsFreeDiscuss] = useState(false);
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
      onSpeakingState: setSpeaking,
    });
    async function load() {
      await seedChemistryDemo();
      const [t, c] = await Promise.all([db.tasks.orderBy('orderIndex').toArray(), db.chunks.toArray()]);
      setTasks(t);
      setChunks(c);
    }
    load();
    return () => speechQueue.stopAll();
  }, [profile?.preferences.muted, profile?.preferences.textOnlyMode, profile?.preferences.volume]);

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
          <SourceViewer chunks={chunks} activeSourceCode={activeCite} />
        </div>
      </div>
    </AppShell>
  );
}
