'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Send, BookOpen, HelpCircle, CheckSquare } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { MikoDock } from '@/components/miko/MikoDock';
import { VoiceRecorder, type VoiceState } from '@/components/recall/Recorder';
import { AnswerPhotoCrop } from '@/components/recall/AnswerPhotoCrop';
import { useApp } from '@/components/providers/AppProvider';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { createId } from '@/lib/utils';
import type {
  MaterialChunk,
  RecallFeedback,
  StudyTask,
  VerificationMode,
} from '@/lib/contracts/entities';

interface LoadedQuestion {
  questionId: string;
  prompt: string;
  promptTe?: string;
  promptTeLatin?: string;
  options?: string[];
  sealedRubricToken?: string;
  mode: 'live_sarvam' | 'practice_demo';
}

export default function RecallRoomPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { profile, capabilities, pushToast } = useApp();

  const taskIdParam = decodeURIComponent(params.id || 'task-ck-02');
  const sessionIdParam = searchParams.get('session') || createId('sess');

  const [task, setTask] = useState<StudyTask | null>(null);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [question, setQuestion] = useState<LoadedQuestion | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [romanizedPreview, setRomanizedPreview] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [assistedMode, setAssistedMode] = useState(false);
  const [assistedHint, setAssistedHint] = useState<string | null>(null);
  const [showTeluguPrompt, setShowTeluguPrompt] = useState(false);
  const [attachedPhotoNote, setAttachedPhotoNote] = useState(false);

  useEffect(() => {
    async function init() {
      await seedChemistryDemo();
      const [allCourses, allTasks] = await Promise.all([
        db.courses.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
      ]);
      let t = taskIdParam !== 'next' ? allTasks.find((x) => x.id === taskIdParam) : undefined;
      if (!t) {
        const preferred = resolveActiveCourse(allCourses);
        const scoped = preferred ? allTasks.filter((x) => x.courseId === preferred.id) : allTasks;
        t = scoped.find((x) => x.status !== 'completed') ?? scoped[0] ?? allTasks[0];
      }
      if (!t) return;
      setTask(t);

      const allChunks = await db.chunks.toArray();
      const grounded = retrieveGroundedChunks(allChunks, t);
      setChunks(grounded);

      const res = await fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: t.id,
          objective: t.objective,
          questionType: t.id === 'task-ck-02' ? 'oral_viva' : 'short_written',
          language: profile?.language ?? 'en-IN',
          chunks: grounded.map((c) => ({
            sourceId: c.sourceCode,
            page: c.page,
            excerpt: c.excerpt,
          })),
        }),
      });
      const json = (await res.json()) as { ok: boolean; data?: LoadedQuestion };
      if (json.ok && json.data) {
        setQuestion(json.data);
      }
    }
    init();
  }, [profile?.language, taskIdParam]);

  const handleSubmit = async (selfReported = false) => {
    if (!task || !question) return;
    if (!selfReported && !answerText.trim()) {
      pushToast({ title: 'Enter or speak an answer first', variant: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      const attemptId = createId('att');
      let feedback: RecallFeedback;
      let verification: VerificationMode = 'practice_demo';

      if (selfReported) {
        verification = 'self_reported';
        feedback = {
          questionId: question.questionId,
          criteria: [],
          totalEarned: 0,
          totalMax: 2,
          accuracyPercent: 0,
          whatWasRight: ['Marked manually by learner (Self-reported)'],
          missingIdea: 'No verified recall attempt submitted — focus XP only awarded.',
          followUp: null,
          correctionExercise: null,
          citedExcerpts: chunks.slice(0, 1).map((c) => ({
            sourceId: c.sourceCode,
            page: c.page,
            excerpt: c.excerpt,
          })),
          status: 'needs_review',
          recommendedAction: 'quick_review',
        };
      } else {
        const res = await fetch('/api/grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: question.questionId,
            taskId: task.id,
            answer: answerText.trim(),
            attemptKey: attemptId,
            assisted: assistedMode,
            language: profile?.language ?? 'en-IN',
            sealedRubricToken: question.sealedRubricToken,
            chunks: chunks.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { mode: 'live_sarvam' | 'practice_demo'; feedback: RecallFeedback };
          error?: { message: string };
        };
        if (!json.ok || !json.data) {
          pushToast({
            title: 'Grading error',
            description: json.error?.message ?? 'Could not grade response. Draft preserved safely.',
            variant: 'warning',
          });
          return;
        }
        feedback = json.data.feedback;
        verification = assistedMode ? 'assisted' : json.data.mode;
      }

      await db.attempts.put({
        id: attemptId,
        ownerId: profile?.id ?? GUEST_OWNER_ID,
        sessionId: sessionIdParam,
        taskId: task.id,
        questionId: question.questionId,
        answerText: selfReported ? '[Self-reported completion]' : answerText.trim(),
        points: feedback.totalEarned,
        maxPoints: feedback.totalMax,
        feedback,
        verification,
        hadAnswerPhoto: attachedPhotoNote,
        createdAt: new Date().toISOString(),
      });

      router.push(`/results/${attemptId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLearnInstead = () => {
    setAssistedMode(true);
    setAssistedHint(chunks[0]?.excerpt ?? 'Review the derivation or key definition first, then re-state it in your own words.');
  };

  return (
    <AppShell fullscreen>
      <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] max-w-4xl mx-auto w-full px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[#27A644]">
              Knowledge Verification • Focus Timer Stopped
            </span>
            <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8] mt-1">
              {task?.title ?? 'Recall Check'}
            </h1>
          </div>
          <span className="text-xs px-3 py-1 rounded-full bg-[#0F1011] border border-[#23252A] text-[#8A8F98]">
            {capabilities.liveSarvamReady ? 'Live Sarvam Grader' : 'Practice Demo Grader'}
          </span>
        </div>

        {/* Centered Zero-Box MIKO */}
        <div className="flex justify-center py-2">
          <MikoDock
            centered
            mikoName={profile?.preferences.mikoName ?? 'MIKO'}
            state={voiceState === 'listening' ? 'listening' : submitting ? 'thinking' : 'encouraging'}
            caption={
              voiceState === 'listening'
                ? 'Listening closely...'
                : 'Explain in your own words — Telugu, English, or mixed!'
            }
            visorColor={profile?.preferences.mikoColor}
            visorStyle={profile?.preferences.mikoVisorStyle}
            accessory={profile?.preferences.mikoAccessory}
            shellTheme={profile?.preferences.shellTheme}
            lowPowerMode={profile?.preferences.lowPowerMode}
            reducedMotion={profile?.preferences.reducedMotion}
            size={145}
          />
        </div>

        {/* Question Card */}
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#D0D6E0]">
              Question {question?.questionId ?? ''}
            </span>
            {question?.promptTe && (
              <button
                type="button"
                onClick={() => setShowTeluguPrompt((p) => !p)}
                className="text-xs text-[#27A644] hover:underline"
              >
                {showTeluguPrompt ? 'Show English' : 'Show in Telugu (తెలుగు)'}
              </button>
            )}
          </div>

          <p className="text-base sm:text-lg font-medium text-[#F7F8F8] whitespace-pre-wrap leading-relaxed">
            {showTeluguPrompt && question?.promptTe ? question.promptTe : question?.prompt ?? 'Loading question...'}
          </p>
          {showTeluguPrompt && question?.promptTeLatin && (
            <p className="text-xs text-[#8A8F98] italic">{question.promptTeLatin}</p>
          )}

          {assistedHint && (
            <div className="rounded-[8px] bg-[#141516] border border-[#5E6AD2]/40 p-4 text-xs space-y-1">
              <p className="font-semibold text-[#D0D6E0]">Assisted Learning Note (Recorded Separately):</p>
              <p className="text-[#F7F8F8] leading-relaxed">{assistedHint}</p>
            </div>
          )}
        </div>

        {/* Voice Recorder */}
        <VoiceRecorder
          language={profile?.language ?? 'en-IN'}
          liveSarvamReady={capabilities.liveSarvamReady}
          onStateChange={setVoiceState}
          onTranscript={(text, rom) => {
            setAnswerText((prev) => (prev ? `${prev} ${text}` : text));
            if (rom) setRomanizedPreview(rom);
          }}
        />

        {/* Editable Transcript / Written Recall Box */}
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#F7F8F8]">
              Transcript / Written Recall Editor
            </span>
            <span className="text-[#8A8F98]">Draft stays safe even if offline</span>
          </div>
          <textarea
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
            rows={4}
            data-testid="recall-answer-input"
            placeholder="Type or edit your answer here (e.g., It stays the same because t½ = ln(2)/k is independent of [A]₀)..."
            className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3.5 text-sm text-[#F7F8F8] placeholder:text-[#62666D]"
          />
          {romanizedPreview && (
            <p className="text-xs text-[#8A8F98] italic">Romanized Telugu caption: {romanizedPreview}</p>
          )}
        </div>

        {/* Optional Answer Photo */}
        <AnswerPhotoCrop
          onConfirmDescription={(note) => {
            setAttachedPhotoNote(true);
            setAnswerText((prev) => (prev ? `${prev}\n${note}` : note));
          }}
        />

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={handleLearnInstead}>
              <BookOpen className="w-4 h-4" />
              Learn instead (Assisted)
            </Button>
            <Button variant="ghost" onClick={() => handleSubmit(true)} disabled={submitting}>
              <CheckSquare className="w-4 h-4" />
              Mark Self-Reported
            </Button>
          </div>

          <Button
            variant="mint"
            size="lg"
            onClick={() => handleSubmit(false)}
            disabled={submitting}
            data-testid="submit-recall-btn"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Evaluating...' : 'Submit Recall'}
          </Button>
        </div>

        <p className="text-xs text-[#8A8F98] flex items-center gap-1.5">
          <HelpCircle className="w-3.5 h-3.5 text-[#27A644]" />
          Accents, speaking speed, and webcam eye position are never scored. Only concept understanding is checked.
        </p>
      </div>
    </AppShell>
  );
}
