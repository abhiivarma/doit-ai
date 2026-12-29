'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Send, BookOpen, HelpCircle, CheckSquare, Lock, Languages } from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { MikoDock } from '@/components/miko/MikoDock';
import { VoiceRecorder, type VoiceState } from '@/components/recall/Recorder';
import { AnswerPhotoCrop } from '@/components/recall/AnswerPhotoCrop';
import { useApp } from '@/components/providers/AppProvider';
import { getStudyLanguageMeta } from '@/lib/i18n/languages';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { createId } from '@/lib/utils';
import type {
  MaterialChunk,
  QuestionKind,
  RecallFeedback,
  StudyTask,
  VerificationMode,
} from '@/lib/contracts/entities';

interface LoadedQuestion {
  questionId: string;
  kind?: QuestionKind;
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
  const [sessionId] = useState(() => searchParams.get('session') || createId('sess'));

  const [task, setTask] = useState<StudyTask | null>(null);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [question, setQuestion] = useState<LoadedQuestion | null>(null);
  const [questionType, setQuestionType] = useState<'oral_viva' | 'short_written' | 'mcq' | 'code_predict'>(() =>
    taskIdParam === 'task-ck-02' ? 'oral_viva' : taskIdParam === 'task-py-01' ? 'code_predict' : 'short_written'
  );
  const [loadingQuestion, setLoadingQuestion] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bossLocked, setBossLocked] = useState(false);

  const [answerText, setAnswerText] = useState('');
  const [romanizedPreview, setRomanizedPreview] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [assistedMode, setAssistedMode] = useState(false);
  const [assistedHint, setAssistedHint] = useState<string | null>(null);
  const [showTeluguPrompt, setShowTeluguPrompt] = useState(false);
  const [translatedPrompt, setTranslatedPrompt] = useState<{
    label: string;
    text: string;
    romanized?: string;
  } | null>(null);
  const [translatingPrompt, setTranslatingPrompt] = useState(false);
  const [attachedPhotoNote, setAttachedPhotoNote] = useState(false);

  const activeProfileLang = profile?.language ?? 'en-IN';

  useEffect(() => {
    let active = true;
    async function init() {
      setLoadingQuestion(true);
      setLoadError(null);
      setBossLocked(false);
      setTranslatedPrompt(null);
      setShowTeluguPrompt(false);
      setAssistedMode(false);
      setAssistedHint(null);
      try {
        await seedChemistryDemo();
        const [allCourses, allTasks] = await Promise.all([
          db.courses.toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
        ]);
        if (!active) return;

        let t = taskIdParam !== 'next' ? allTasks.find((x) => x.id === taskIdParam) : undefined;
        if (!t) {
          const preferred = resolveActiveCourse(allCourses);
          const scoped = preferred ? allTasks.filter((x) => x.courseId === preferred.id) : allTasks;
          t = scoped.find((x) => x.status !== 'completed') ?? scoped[0] ?? allTasks[0];
        }
        if (!t) {
          setLoadError('No study tasks found. Create a course or upload study materials first.');
          return;
        }
        setTask(t);

        const courseTasks = allTasks
          .filter((x) => x.courseId === t.courseId)
          .sort((a, b) => a.orderIndex - b.orderIndex);
        const taskIdx = courseTasks.findIndex((x) => x.id === t.id);
        if (
          t.isBossChallenge &&
          t.status !== 'completed' &&
          taskIdx > 0 &&
          courseTasks.slice(0, taskIdx).some((prior) => prior.status !== 'completed')
        ) {
          setBossLocked(true);
          return;
        }

        const allChunks = await db.chunks.toArray();
        if (!active) return;
        const grounded = retrieveGroundedChunks(allChunks, t);
        setChunks(grounded);

        if (grounded.length === 0) {
          setLoadError('No study materials are linked to this course yet. Upload a PDF, image, or note in Materials first.');
          return;
        }

        const effectiveType =
          t.id === 'task-py-01' || t.questionGroup.toLowerCase().includes('code')
            ? 'code_predict'
            : questionType;

        const res = await fetch('/api/quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            taskId: t.id,
            objective: t.objective || t.title,
            questionType: effectiveType,
            language: activeProfileLang,
            chunks: grounded.map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          setLoadError(`Could not generate recall question (HTTP ${res.status}).`);
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: LoadedQuestion;
          error?: { message?: string };
        };
        if (!active) return;
        if (json.ok && json.data) {
          setQuestion(json.data);
        } else {
          setLoadError(json.error?.message ?? 'Could not prepare recall question.');
        }
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load recall check.');
      } finally {
        if (active) setLoadingQuestion(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [activeProfileLang, questionType, taskIdParam]);

  const handleSubmit = async (selfReported = false) => {
    if (!task || !question || submitting) return;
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
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          pushToast({
            title: 'Grading error',
            description: `Could not reach grader (HTTP ${res.status}). Draft preserved safely.`,
            variant: 'warning',
          });
          return;
        }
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
        sessionId,
        taskId: task.id,
        questionId: question.questionId,
        answerText: selfReported ? '[Self-reported completion]' : answerText.trim(),
        points: feedback.totalEarned,
        maxPoints: feedback.totalMax,
        feedback,
        verification,
        hadAnswerPhoto: attachedPhotoNote,
        sealedRubricToken: question.sealedRubricToken,
        createdAt: new Date().toISOString(),
      });

      router.push(`/results/${attemptId}`);
    } catch (err) {
      pushToast({
        title: 'Submission failed',
        description: err instanceof Error ? err.message : 'Your draft is preserved safely.',
        variant: 'warning',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTranslatePrompt = async () => {
    if (!question?.prompt || translatingPrompt) return;
    if (translatedPrompt) {
      setTranslatedPrompt(null);
      return;
    }
    const targetLang = profile?.language ?? 'te-IN';
    setTranslatingPrompt(true);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: question.prompt.slice(0, 1200),
          sourceLanguage: 'auto',
          targetLanguage: targetLang,
          includeRomanizedCaption: true,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            mode?: 'live_sarvam' | 'practice_demo';
            translatedText: string;
            languageLabel: string;
            romanizedCaption?: string;
          };
        };
        if (json.ok && json.data) {
          setTranslatedPrompt({
            label: json.data.languageLabel,
            text: json.data.translatedText,
            romanized: json.data.romanizedCaption,
          });
          if (json.data.mode === 'practice_demo') {
            pushToast({
              title: 'Offline Translation',
              description: 'Live Sarvam translation requires an active API key.',
              variant: 'info',
            });
          }
        } else {
          pushToast({ title: 'Could not translate prompt right now', variant: 'warning' });
        }
      } else {
        pushToast({ title: 'Could not translate prompt right now', variant: 'warning' });
      }
    } catch {
      pushToast({ title: 'Could not translate prompt right now', variant: 'warning' });
    } finally {
      setTranslatingPrompt(false);
    }
  };

  const handleLearnInstead = () => {
    setAssistedMode(true);
    setAssistedHint(chunks[0]?.excerpt ?? 'Review the derivation or key definition first, then re-state it in your own words.');
  };

  if (bossLocked && task) {
    return (
      <AppShell fullscreen>
        <div className="min-h-screen bg-[#08090A] text-[#F7F8F8] max-w-2xl mx-auto w-full px-4 py-16 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#E3B341]/15 border border-[#E3B341]/40 flex items-center justify-center text-[#E3B341]">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-heading text-2xl font-semibold text-[#F7F8F8]">
            Boss Battle Locked
          </h1>
          <p className="text-sm text-[#8A8F98] max-w-md">
            Complete all preceding topics in this course before challenging <strong className="text-[#F7F8F8]">{task.title}</strong>.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/roadmap">
              <Button variant="gold">View Learning Roadmap</Button>
            </Link>
            <Link href="/today">
              <Button variant="secondary">Back to Today</Button>
            </Link>
          </div>
        </div>
      </AppShell>
    );
  }

  const showRegionalTranslateToggle =
    !question?.promptTe && activeProfileLang !== 'en-IN';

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
          <div className="flex flex-wrap items-center gap-2">
            {task && task.id !== 'task-py-01' && !task.questionGroup.toLowerCase().includes('code') && (
              <div className="inline-flex rounded-[8px] bg-[#0F1011] border border-[#23252A] p-0.5 text-xs">
                {(
                  [
                    ['oral_viva', 'Oral Viva'],
                    ['short_written', 'Written'],
                    ['mcq', 'MCQ'],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      setQuestionType(kind);
                      setAnswerText('');
                    }}
                    className={`px-2.5 py-1 rounded-[6px] font-medium transition ${
                      questionType === kind
                        ? 'bg-[#18191A] text-[#F7F8F8] border border-[#34343A]'
                        : 'text-[#8A8F98] hover:text-[#F7F8F8] border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <span className="text-xs px-3 py-1 rounded-full bg-[#0F1011] border border-[#23252A] text-[#8A8F98]">
              {capabilities.liveSarvamReady ? 'Live Sarvam Grader' : 'Offline Grader'}
            </span>
          </div>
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

        {loadError && (
          <div className="rounded-[12px] bg-[#0F1011] border border-[#D29922]/40 p-5 space-y-3 text-sm">
            <p className="text-[#F0B45C] font-medium">{loadError}</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/library">
                <Button size="sm" variant="mint">Upload Study Materials</Button>
              </Link>
              <Link href="/today">
                <Button size="sm" variant="secondary">Back to Today</Button>
              </Link>
            </div>
          </div>
        )}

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
            {showRegionalTranslateToggle && (
              <button
                type="button"
                onClick={handleTranslatePrompt}
                disabled={translatingPrompt}
                className="inline-flex items-center gap-1 text-xs text-[#9AA5F6] hover:underline"
              >
                <Languages className="w-3.5 h-3.5" />
                {translatingPrompt
                  ? 'Translating...'
                  : translatedPrompt
                    ? 'Show Original'
                    : `Show in ${getStudyLanguageMeta(activeProfileLang).label}`}
              </button>
            )}
          </div>

          <p className="text-base sm:text-lg font-medium text-[#F7F8F8] whitespace-pre-wrap leading-relaxed">
            {translatedPrompt
              ? translatedPrompt.text
              : showTeluguPrompt && question?.promptTe
                ? question.promptTe
                : question?.prompt ?? (loadingQuestion ? 'Loading question...' : 'Question unavailable')}
          </p>
          {translatedPrompt?.romanized && (
            <p className="text-xs text-[#8A8F98] italic">{translatedPrompt.romanized}</p>
          )}
          {showTeluguPrompt && question?.promptTeLatin && !translatedPrompt && (
            <p className="text-xs text-[#8A8F98] italic">{question.promptTeLatin}</p>
          )}

          {question?.options && question.options.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2.5 pt-2">
              {question.options.map((opt, idx) => {
                const selected = answerText.trim() === opt || answerText.trim() === String(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setAnswerText(opt)}
                    className={`rounded-[8px] border px-3.5 py-2.5 text-left text-sm transition ${
                      selected
                        ? 'bg-[#27A644]/15 border-[#27A644] text-[#F7F8F8]'
                        : 'bg-[#141516] border-[#23252A] text-[#D0D6E0] hover:border-[#34343A]'
                    }`}
                  >
                    <span className="font-semibold text-[#8A8F98] mr-2">
                      {String.fromCharCode(65 + idx)}.
                    </span>
                    {opt}
                  </button>
                );
              })}
            </div>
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
          language={activeProfileLang}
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
            className="w-full rounded-[8px] bg-[#08090A] border border-[#23252A] p-3.5 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
          />
          {romanizedPreview && (
            <p className="text-xs text-[#8A8F98] italic">Romanized caption: {romanizedPreview}</p>
          )}
        </div>

        {/* Optional Answer Photo */}
        <AnswerPhotoCrop
          cloudOcrEnabled={capabilities.cloudOcrEnabled}
          language={activeProfileLang}
          onConfirmDescription={(note) => {
            setAttachedPhotoNote(true);
            setAnswerText((prev) => (prev ? `${prev}\n${note}` : note));
          }}
        />

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={handleLearnInstead} disabled={!question || submitting}>
              <BookOpen className="w-4 h-4" />
              Learn instead (Assisted)
            </Button>
            <Button variant="ghost" onClick={() => handleSubmit(true)} disabled={!question || submitting}>
              <CheckSquare className="w-4 h-4" />
              Mark Self-Reported
            </Button>
          </div>

          <Button
            variant="mint"
            size="lg"
            onClick={() => handleSubmit(false)}
            disabled={!question || submitting || loadingQuestion}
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
