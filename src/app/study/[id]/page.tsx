'use client';

import React, { Component, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Sparkles,
  BookOpen,
  PenTool,
  StickyNote,
  Camera,
  Mic,
  VolumeX,
  AlertTriangle,
  SlidersHorizontal,
  ShieldAlert,
  Smartphone,
  RotateCcw,
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { EnvironmentCanvas, ENVIRONMENT_METADATA } from '@/components/study/EnvironmentCanvas';
import { StudyTimerDisplay } from '@/components/study/Timer';
import { FocusStatusBar } from '@/components/study/FocusStatus';
import { SourceViewer } from '@/components/study/SourceViewer';
import { Whiteboard } from '@/components/study/Whiteboard';
import { DigitalNotebook } from '@/components/study/DigitalNotebook';
import { PresenceCameraPanel } from '@/components/study/PresenceCameraPanel';
import { StudyBottomControls } from '@/components/study/Controls';
import { useWakeWordListener } from '@/components/study/WakeWordListener';
import { MikoDock } from '@/components/miko/MikoDock';
import { useApp } from '@/components/providers/AppProvider';
import { resolveActiveCourse } from '@/lib/local/activeCourse';
import { db, GUEST_OWNER_ID, seedChemistryDemo } from '@/lib/local/db';
import { CHEMISTRY_CHUNKS, CHEMISTRY_TASKS } from '@/fixtures/chemistry';
import {
  INITIAL_SESSION_MACHINE_STATE,
  sessionReducer,
} from '@/features/session/machine';
import { evaluateCheckpoint } from '@/features/session/checkpoints';
import {
  acquireCrossTabLock,
  createTabId,
  releaseCrossTabLock,
  renewCrossTabLock,
} from '@/features/session/recovery';
import { deriveMikoStateFromContext } from '@/features/miko/animationState';
import {
  getMikoAwayPrompt,
  getMikoFullscreenReturnPrompt,
  getMikoGreeting,
  getMikoStrictExitPrompt,
  getMikoWakeAckPrompt,
} from '@/features/miko/phrases';
import { detectRequestedLanguageSwitch, STUDY_LANGUAGE_OPTIONS } from '@/lib/i18n/languages';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';
import { detectConversationalCheck } from '@/features/miko/wakeWord';
import { speechQueue } from '@/features/miko/speechQueue';
import { sfx } from '@/features/miko/sfx';
import { retrieveGroundedChunks } from '@/features/learning/retrieve';
import { craftOrderedAiStyleQuestionsLocally } from '@/features/learning/questionSplit';
import { createId } from '@/lib/utils';
import type {
  MaterialChunk,
  SessionMode,
  StudyEnvironmentId,
  StudyLanguage,
  StudySessionRecord,
  StudyTask,
  VisionObservationState,
  WhiteboardOp,
} from '@/lib/contracts/entities';

const currentEpochMs = () => Date.now();
const CROSS_TAB_LOCK_KEY = 'doit_ai_active_session_lock_v1';

class StudyWorkspaceErrorBoundary extends Component<
  { children: React.ReactNode; onReset?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-5 text-sm space-y-3">
          <div className="flex items-center gap-2 text-[#F0B45C] font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Panel recovered safely</span>
          </div>
          <p className="text-xs text-[#8A8F98]">
            Your study timer and notes remain safely saved. Click below to restore this panel.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              this.setState({ hasError: false });
              this.props.onReset?.();
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore Panel
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function buildLocalTeachFallback(params: {
  task: StudyTask;
  chunks: MaterialChunk[];
  targetLang: StudyLanguage;
  questionText: string;
}): {
  explanation: string;
  workedExample: string;
  checkQuestion: string;
  citations: Array<{ sourceId: string; page: number; excerpt: string }>;
  romanizedCaption?: string;
  whiteboardOps: WhiteboardOp[];
} {
  const { task, chunks, targetLang, questionText } = params;
  const primary = chunks[0];
  const hay = `${task.title} ${task.chapterTitle} ${task.objective} ${primary?.title ?? ''} ${primary?.excerpt ?? ''} ${questionText}`.toLowerCase();
  const isChemKinetics =
    Boolean(primary?.sourceCode.startsWith('CK')) ||
    hay.includes('kinetics') ||
    hay.includes('first-order') ||
    hay.includes('half-life');
  const isLigand =
    Boolean(primary?.sourceCode.startsWith('CC')) ||
    hay.includes('ligand') ||
    hay.includes('coordination');
  const isPython =
    Boolean(primary?.sourceCode.startsWith('PY')) ||
    hay.includes('python') ||
    hay.includes('default argument');

  const citations = chunks.slice(0, 2).map((c) => ({
    sourceId: c.sourceCode,
    page: c.page,
    excerpt: c.excerpt,
  }));
  const citeSuffix = primary ? ` [${primary.sourceCode} p.${primary.page}]` : '';

  if (isChemKinetics) {
    const explanation =
      targetLang === 'te-IN'
        ? `మొదటి క్రమ క్షయం (First-order decay) లో రేటు గాఢతకు అనులోమానుపాతంలో ఉంటుంది: −d[A]/dt = k[A]. అందువల్ల అర్ధాయువు t½ = ln(2)/k ప్రారంభ గాఢత [A]₀ పై ఆధారపడదు${citeSuffix}.`
        : targetLang === 'mixed-te-en'
          ? `First-order decay lo rate [A] ki directly proportional: −d[A]/dt = k[A]. Integrate cheste ln([A]₀/[A]ₜ) = kt vastundi, and half-life t½ = ln(2)/k kabatti [A]₀ meeda depend avvadu${citeSuffix}.`
          : `For first-order decay, rate is directly proportional to [A]: −d[A]/dt = k[A]. Integrating gives ln([A]₀/[A]ₜ) = kt, so at [A]ₜ = [A]₀/2 the [A]₀ cancels out, leaving t½ = ln(2)/k${citeSuffix}.`;
    const workedExample =
      targetLang === 'te-IN'
        ? 'ఉదాహరణ: k = 0.0693 s⁻¹ అయితే, t½ = 0.693 / 0.0693 = 10 s — [A]₀ ను 1 M నుండి 2 M కు పెంచినా t½ 10 s గానే ఉంటుంది.'
        : 'If k = 0.0693 s⁻¹, then t½ = 0.693 / 0.0693 = 10 s — even if you double [A]₀ from 1 M to 2 M, t½ stays 10 s.';
    const checkQuestion =
      targetLang === 'te-IN'
        ? '[A]₀ రెట్టింపు చేసినా మొదటి క్రమ అర్ధాయువు ఎందుకు మారదో ఏ సమీకరణం చూపిస్తుంది?'
        : 'Which equation shows why doubling [A]₀ leaves first-order half-life unchanged?';

    return {
      explanation,
      workedExample,
      checkQuestion,
      citations,
      romanizedCaption:
        targetLang === 'te-IN' || targetLang === 'mixed-te-en'
          ? toBasicRomanizedTelugu(explanation)
          : undefined,
      whiteboardOps: [
        {
          id: 'wb-ck-1',
          type: 'text',
          x: 36,
          y: 36,
          content:
            targetLang === 'te-IN'
              ? '1. మొదటి క్రమ రేటు నియమం (Differential Rate Law)'
              : '1. Differential Rate Law',
          color: '#0F172A',
          stepIndex: 0,
        },
        {
          id: 'wb-ck-2',
          type: 'formula',
          x: 36,
          y: 74,
          content: '-\\frac{d[A]}{dt} = k[A]',
          color: '#27A644',
          stepIndex: 0,
        },
        {
          id: 'wb-ck-3',
          type: 'formula',
          x: 36,
          y: 145,
          content: '\\ln\\left(\\frac{[A]_0}{[A]_t}\\right) = kt',
          color: '#0F172A',
          stepIndex: 1,
        },
        {
          id: 'wb-ck-4',
          type: 'highlight',
          x: 36,
          y: 220,
          content:
            targetLang === 'te-IN'
              ? '[A]ₜ = [A]₀ / 2 వద్ద ⇒ t½ = ln(2) / k (ప్రారంభ గాఢత [A]₀ పై ఆధారపడదు)'
              : 'Set [A]ₜ = [A]₀ / 2 ⇒ t½ = ln(2) / k (independent of [A]₀)',
          color: '#FBBF24',
          stepIndex: 2,
        },
      ],
    };
  }

  if (isLigand) {
    const explanation =
      targetLang === 'te-IN'
        ? `లిగాండ్ (Ligand) తన ఎలక్ట్రాన్ జతను కేంద్ర లోహ అయాన్‌కు దానం చేసి కోఆర్డినేట్ బంధాన్ని ఏర్పరుస్తుంది. దాత అణువుల సంఖ్య ఆధారంగా మోనోడెంటేట్ (NH₃, Cl⁻), బైడెంటేట్ (en), పాలీడెంటేట్ (EDTA⁴⁻) గా వర్గీకరిస్తారు${citeSuffix}.`
        : `A ligand donates one or more electron pairs to a central metal atom or ion via coordinate covalent bonds: monodentate (NH₃, Cl⁻), bidentate (en, C₂O₄²⁻), and polydentate (EDTA⁴⁻)${citeSuffix}.`;
    return {
      explanation,
      workedExample: 'In [Co(NH₃)₆]³⁺, each NH₃ donates 1 lone pair from N (monodentate), giving coordination number 6.',
      checkQuestion: 'Why is ethylenediamine (en) classified as a bidentate ligand rather than monodentate?',
      citations,
      romanizedCaption: targetLang === 'te-IN' ? toBasicRomanizedTelugu(explanation) : undefined,
      whiteboardOps: [
        { id: 'wb-lg-1', type: 'shape', x: 40, y: 40, content: 'Ligand (Electron-Pair Donor) ──▶ Central Metal Ion', stepIndex: 0 },
        { id: 'wb-lg-2', type: 'text', x: 40, y: 110, content: 'Monodentate (1 donor): NH₃, Cl⁻, H₂O', stepIndex: 1 },
        { id: 'wb-lg-3', type: 'highlight', x: 40, y: 165, content: 'Bidentate (2 donors): ethylenediamine (en), oxalate', stepIndex: 2 },
      ],
    };
  }

  if (isPython) {
    const explanation =
      targetLang === 'te-IN'
        ? `Python లో default arguments ఫంక్షన్ define అయినప్పుడే (def వద్ద) ఒకేసారి evaluate అవుతాయి, ప్రతి call కి కాదు. అందువల్ల mutable list [] అన్ని calls మధ్య share అవుతుంది${citeSuffix}.`
        : `Python evaluates default arguments once at function definition time (def), NOT per call. A mutable default list [] stays shared across calls${citeSuffix}.`;
    return {
      explanation,
      workedExample: 'Use `def add(val, items=None): items = [] if items is None else items` to avoid shared state.',
      checkQuestion: 'What changes if we replace `items=[]` with `items=None` and initialize inside the function?',
      citations,
      romanizedCaption: targetLang === 'te-IN' ? toBasicRomanizedTelugu(explanation) : undefined,
      whiteboardOps: [
        { id: 'wb-py-1', type: 'text', x: 40, y: 40, content: 'def append_item(val, items=[]):  # evaluated ONCE at def', stepIndex: 0 },
        { id: 'wb-py-2', type: 'highlight', x: 40, y: 100, content: 'Call 1 ("a") -> ["a"]   |   Call 2 ("b") -> ["a", "b"]', stepIndex: 1 },
      ],
    };
  }

  const cleanSnippet = (primary?.excerpt || task.objective || task.title)
    .replace(/\[Page\s+\d+\]/gi, '')
    .trim()
    .slice(0, 180);
  const explanation =
    targetLang === 'te-IN'
      ? `${task.title}: ${cleanSnippet}. ఈ ప్రధాన నియమాన్ని దశలవారీగా ఉదాహరణతో అర్థం చేసుకుని, చివరగా ఒక చిన్న ప్రశ్నతో సరిచూద్దాం${citeSuffix}.`
      : `In ${task.title}, focus on the core rule: ${cleanSnippet}. Walk through one example step by step, then verify with a short recall check${citeSuffix}.`;

  return {
    explanation,
    workedExample: `Apply the core rule of ${task.chapterTitle || task.title} to one concrete step-by-step example.`,
    checkQuestion: `In your own words, what is the main principle of ${task.title}?`,
    citations,
    romanizedCaption: targetLang === 'te-IN' ? toBasicRomanizedTelugu(explanation) : undefined,
    whiteboardOps: [
      { id: 'wb-gen-1', type: 'text', x: 36, y: 36, content: task.title.slice(0, 140), stepIndex: 0 },
      { id: 'wb-gen-2', type: 'highlight', x: 36, y: 96, content: cleanSnippet || task.title, stepIndex: 1 },
      {
        id: 'wb-gen-3',
        type: 'shape',
        x: 36,
        y: 162,
        content: `Check: Summarize ${task.chapterTitle || task.title} in your own words`,
        stepIndex: 2,
      },
    ],
  };
}

function safeDecodeRouteId(raw: string | undefined): string {
  const val = raw || 'task-ck-02';
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

export default function StudyRoomPage() {
  const params = useParams<{ id: string }>();
  const taskIdParam = safeDecodeRouteId(params?.id);
  const router = useRouter();
  const { profile, online, capabilities, pushToast, setStudyEnvironment, updatePreferences, updateProfile } = useApp();

  const [task, setTask] = useState<StudyTask | null>(null);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [sessionState, dispatch] = useReducer(sessionReducer, INITIAL_SESSION_MACHINE_STATE);

  const [activeTab, setActiveTab] = useState<'source' | 'notes' | 'whiteboard' | 'camera'>('source');
  const selectedMode: SessionMode = sessionState.mode;
  const [customMinutes, setCustomMinutes] = useState(15);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [mikoCaption, setMikoCaption] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenExitAlert, setFullscreenExitAlert] = useState(false);
  const [tabLockConflict, setTabLockConflict] = useState(false);
  const [alwaysOnVoice, setAlwaysOnVoice] = useState(true);
  const [mikoSpeaking, setMikoSpeaking] = useState(false);
  const [askDialogOpen, setAskDialogOpen] = useState(false);
  const [doubtQuery, setDoubtQuery] = useState('');
  const [activeSourceCite, setActiveSourceCite] = useState<{
    code: string;
    page?: number;
    key: number;
  } | null>(null);
  const [tutorAnswer, setTutorAnswer] = useState<{
    explanation: string;
    workedExample: string;
    checkQuestion: string;
    citations: Array<{ sourceId: string; page: number; excerpt: string }>;
  } | null>(null);
  const [whiteboardOps, setWhiteboardOps] = useState<WhiteboardOp[]>([]);
  const [askingTutor, setAskingTutor] = useState(false);
  const [autoResumeTickState, setAutoResumeTickState] = useState<{ revision: number; tick: number } | null>(null);
  const autoResumeCountdown = sessionState.cancelableAutoResumeReady
    ? autoResumeTickState && autoResumeTickState.revision === sessionState.revision
      ? autoResumeTickState.tick
      : 3
    : null;

  const citeSeqRef = useRef<number>(0);
  const nextCiteKey = () => ++citeSeqRef.current;

  const mountedRef = useRef<boolean>(true);
  const tabIdRef = useRef<string>(createTabId());
  const tabLockHolderRef = useRef<string | null>(null);
  const tabLockConflictRef = useRef<boolean>(false);
  const sessionStateRef = useRef(sessionState);
  const sessionIdRef = useRef<string>(createId('sess'));
  const askAbortRef = useRef<AbortController | null>(null);
  const askRequestSeqRef = useRef<number>(0);
  const lastAwayAlertAtRef = useRef<number>(0);
  const awayShoutActiveRef = useRef<boolean>(false);
  const cameraUserOffRef = useRef<boolean>(false);
  const enteredFullscreenRef = useRef<boolean>(false);
  const fullscreenExitAlertRef = useRef<boolean>(false);
  const lastWelcomeBackAtRef = useRef<number>(0);

  const speakSafely = useCallback((item: Parameters<typeof speechQueue.speak>[0]) => {
    void speechQueue.speak(item).catch(() => undefined);
  }, []);

  const clearFullscreenAlert = useCallback(() => {
    fullscreenExitAlertRef.current = false;
    setFullscreenExitAlert(false);
  }, []);

  useEffect(() => {
    sessionStateRef.current = sessionState;
  }, [sessionState]);

  useEffect(() => {
    tabLockConflictRef.current = tabLockConflict;
  }, [tabLockConflict]);

  const demoThresholds = profile?.preferences.demoPresenceThresholds ?? false;
  const thresholdCueSec = demoThresholds ? 2 : 3;
  const thresholdVoiceSec = demoThresholds ? 2 : 3;
  const thresholdPauseSec = demoThresholds ? 8 : 30;

  // Load task, source chunks, and initialize session reducer
  useEffect(() => {
    mountedRef.current = true;
    let mounted = true;
    async function load() {
      let foundTask: StudyTask | undefined;
      let grounded: MaterialChunk[] = [];
      let existingSess: StudySessionRecord | undefined;

      try {
        await seedChemistryDemo();
        const [allCourses, allTasks, allChunks] = await Promise.all([
          db.courses.toArray(),
          db.tasks.orderBy('orderIndex').toArray(),
          db.chunks.toArray(),
        ]);
        foundTask = taskIdParam !== 'next' ? allTasks.find((t) => t.id === taskIdParam) : undefined;
        if (!foundTask) {
          const preferredCourse = resolveActiveCourse(allCourses);
          const courseTasks = preferredCourse
            ? allTasks.filter((t) => t.courseId === preferredCourse.id)
            : allTasks;
          foundTask =
            courseTasks.find((t) => t.status !== 'completed') ??
            courseTasks[0] ??
            allTasks.find((t) => t.status !== 'completed') ??
            allTasks[0];
        }
        if (foundTask) {
          grounded = retrieveGroundedChunks(allChunks, foundTask);
          existingSess = await db.sessions
            .where('taskId')
            .equals(foundTask.id)
            .filter((s) => s.state !== 'ended')
            .first();
        }
      } catch {
        // Fallback safely if IndexedDB is unavailable in restricted frames
      }

      if (!foundTask) {
        const nowIso = new Date().toISOString();
        const fallbackTpl = CHEMISTRY_TASKS[1] ?? CHEMISTRY_TASKS[0];
        foundTask = {
          ...fallbackTpl,
          ownerId: GUEST_OWNER_ID,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        grounded = CHEMISTRY_CHUNKS.map((c) => ({
          ...c,
          ownerId: GUEST_OWNER_ID,
          createdAt: nowIso,
        }));
      }

      if (!mounted) return;
      setTask(foundTask);
      setChunks(grounded);

      const plannedMin = foundTask.plannedMinutes || 15;
      const recoveredCustomMinutes =
        existingSess?.mode === 'countdown' && existingSess.plannedSeconds >= 60
          ? Math.round(existingSess.plannedSeconds / 60)
          : plannedMin;
      setCustomMinutes(recoveredCustomMinutes);

      const nowMs = Date.now();
      const sid = existingSess?.id ?? sessionIdRef.current;
      sessionIdRef.current = sid;

      const lock = acquireCrossTabLock(sid, tabIdRef.current, nowMs);
      tabLockHolderRef.current = lock.holderTabId;
      if (!lock.acquired) {
        setTabLockConflict(true);
      }

      dispatch({
        type: 'INIT_SESSION',
        payload: {
          sessionId: sid,
          ownerId: profile?.id ?? GUEST_OWNER_ID,
          taskId: foundTask.id,
          mode: existingSess?.mode ?? 'planned',
          plannedSeconds: existingSess?.plannedSeconds ?? plannedMin * 60,
          nowMs,
        },
      });

      if (existingSess && existingSess.activeSeconds > 0) {
        // Reload recovery: pause safely without inventing unattended elapsed time
        dispatch({
          type: 'HYDRATE_RECOVERED',
          payload: {
            state: 'paused',
            activeSeconds: existingSess.activeSeconds,
            nowMs,
          },
        });
      }

      const greeting = getMikoGreeting({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'gentle',
      });
      setMikoCaption(
        greeting.romanizedCaption ? `${greeting.text} (${greeting.romanizedCaption})` : greeting.text
      );
    }
    void load();

    const currentTabId = tabIdRef.current;
    const onPageHide = () => {
      releaseCrossTabLock(currentTabId);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== CROSS_TAB_LOCK_KEY || !ev.newValue) return;
      try {
        const payload = JSON.parse(ev.newValue) as { tabId?: string; expiresAtMs?: number };
        if (
          payload.tabId &&
          payload.tabId !== currentTabId &&
          typeof payload.expiresAtMs === 'number' &&
          payload.expiresAtMs > Date.now()
        ) {
          tabLockHolderRef.current = payload.tabId;
          setTabLockConflict(true);
          dispatch({
            type: 'MANUAL_PAUSE',
            payload: { nowMs: Date.now(), reason: 'Session opened in another browser tab.' },
          });
        }
      } catch {
        // ignore malformed lock
      }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('storage', onStorage);

    return () => {
      mounted = false;
      mountedRef.current = false;
      askAbortRef.current?.abort();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('storage', onStorage);
      releaseCrossTabLock(currentTabId);
      speechQueue.stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskIdParam]);

  // Configure MIKO speech coordinator
  useEffect(() => {
    speechQueue.configure({
      muted: profile?.preferences.muted ?? false,
      volume: profile?.preferences.volume ?? 0.85,
      textOnly: profile?.preferences.textOnlyMode ?? false,
      voiceIdEn: profile?.preferences.voiceIdEn ?? 'priya',
      voiceIdTe: profile?.preferences.voiceIdTe ?? 'kavya',
      onCaption: (cap) => {
        if (mountedRef.current) setMikoCaption(cap);
      },
      onSpeakingState: (spk) => {
        if (mountedRef.current) setMikoSpeaking(spk);
      },
    });
  }, [
    profile?.preferences.muted,
    profile?.preferences.volume,
    profile?.preferences.textOnlyMode,
    profile?.preferences.voiceIdEn,
    profile?.preferences.voiceIdTe,
  ]);

  // Periodic monotonic clock tick + cross-tab lock renewal + checkpoint evaluation
  useEffect(() => {
    const id = setInterval(() => {
      const nowMs = Date.now();
      dispatch({ type: 'TICK', payload: { nowMs } });
      if (sessionState.sessionId && !tabLockConflictRef.current) {
        renewCrossTabLock(sessionState.sessionId, tabIdRef.current, nowMs);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sessionState.sessionId]);

  const activePersistBucket = Math.floor(sessionState.activeSeconds / 5);

  // Persist session snapshots on key transitions and every 5 seconds active
  useEffect(() => {
    if (!sessionState.sessionId || !sessionState.taskId || tabLockConflict) return;
    db.sessions
      .put({
        id: sessionState.sessionId,
        ownerId: sessionState.ownerId,
        taskId: sessionState.taskId,
        mode: sessionState.mode,
        plannedSeconds: sessionState.plannedSeconds,
        activeSeconds: sessionState.activeSeconds,
        state: sessionState.state,
        revision: sessionState.revision,
        segments: sessionState.segments,
        announcedCheckpoints: sessionState.announcedCheckpoints,
        phoneWhitelistedForTask: sessionState.phoneWhitelistedForTask,
        interruptionCount: sessionState.interruptionCount,
        confirmedInterruptions: sessionState.confirmedInterruptions,
        startedAt: new Date(sessionState.startedAtMs ?? Date.now()).toISOString(),
        endedAt: sessionState.endedAtMs ? new Date(sessionState.endedAtMs).toISOString() : null,
        updatedAt: new Date().toISOString(),
      })
      .catch(() => undefined);
  }, [
    sessionState.sessionId,
    sessionState.taskId,
    sessionState.state,
    sessionState.revision,
    activePersistBucket,
    tabLockConflict,
    sessionState.activeSeconds,
    sessionState.mode,
    sessionState.plannedSeconds,
    sessionState.segments,
    sessionState.announcedCheckpoints,
    sessionState.phoneWhitelistedForTask,
    sessionState.interruptionCount,
    sessionState.confirmedInterruptions,
    sessionState.ownerId,
    sessionState.startedAtMs,
    sessionState.endedAtMs,
  ]);

  // 15-minute active checkpoint announcements
  useEffect(() => {
    const checkpoint = evaluateCheckpoint({
      state: sessionState.state,
      activeSeconds: sessionState.activeSeconds,
      plannedSeconds: sessionState.plannedSeconds,
      announcedCheckpoints: sessionState.announcedCheckpoints,
      displayName: profile?.displayName,
      allowHalfwayShortCue: true,
    });
    if (checkpoint) {
      dispatch({ type: 'MARK_CHECKPOINT_ANNOUNCED', payload: { minuteMark: checkpoint.minuteMark } });
      pushToast({ title: 'Study Checkpoint', description: checkpoint.message, variant: 'info' });
      speakSafely({
        id: `chk-${checkpoint.minuteMark}`,
        priority: 4,
        text: checkpoint.message,
        language: profile?.language ?? 'en-IN',
      });
    }
  }, [
    sessionState.activeSeconds,
    sessionState.announcedCheckpoints,
    sessionState.plannedSeconds,
    sessionState.state,
    profile?.displayName,
    profile?.language,
    pushToast,
    speakSafely,
  ]);

  const handleFullscreenRestored = useCallback(() => {
    enteredFullscreenRef.current = true;
    const wasAlerting = fullscreenExitAlertRef.current;
    clearFullscreenAlert();

    if (wasAlerting) {
      const now = Date.now();
      // Immediately halt any ongoing exit warning audio or pending TTS request
      speechQueue.interrupt();
      dispatch({ type: 'RESUME_FOCUS', payload: { nowMs: now } });

      if (now - lastWelcomeBackAtRef.current > 1500) {
        lastWelcomeBackAtRef.current = now;
        const returnLine = getMikoFullscreenReturnPrompt({
          displayName: profile?.displayName,
          language: profile?.language ?? 'en-IN',
          coachingTone: profile?.preferences.coachingTone ?? 'gentle',
        });
        speakSafely({
          id: `fs-return-${now}`,
          priority: 1,
          text: returnLine.text,
          romanizedCaption: returnLine.romanizedCaption,
          language: profile?.language ?? 'en-IN',
        });
      }
    }
  }, [clearFullscreenAlert, profile?.displayName, profile?.language, profile?.preferences, speakSafely]);

  // Strict mode fullscreen + visibilitychange deduplication + repeating red shout loop
  useEffect(() => {
    const triggerStrictVoiceShout = () => {
      fullscreenExitAlertRef.current = true;
      setFullscreenExitAlert(true);
      const alertLine = getMikoStrictExitPrompt({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'energetic',
      });
      // speechQueue.speak with priority 3 automatically plays the alert siren once when unmuted
      speakSafely({
        id: `strict-${Date.now()}`,
        priority: 3,
        text: alertLine.text,
        romanizedCaption: alertLine.romanizedCaption,
        language: profile?.language ?? 'en-IN',
      });
      pushToast({
        title: 'COME ON, COME ON! Return to Fullscreen!',
        description: alertLine.text,
        variant: 'warning',
      });
    };

    const onFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (fs) {
        handleFullscreenRestored();
        return;
      }
      const wasEntered = enteredFullscreenRef.current;
      enteredFullscreenRef.current = false;
      const curState = sessionStateRef.current.state;
      if (
        wasEntered &&
        (curState === 'focusing' || curState === 'checking')
      ) {
        dispatch({
          type: 'STRICT_INTERRUPTION',
          payload: { nowMs: Date.now(), source: 'fullscreen' },
        });
        triggerStrictVoiceShout();
      }
    };

    const onVisibilityChange = () => {
      const curState = sessionStateRef.current.state;
      if (
        document.visibilityState === 'hidden' &&
        (profile?.preferences.strictFullscreen || enteredFullscreenRef.current) &&
        (curState === 'focusing' || curState === 'checking')
      ) {
        dispatch({
          type: 'STRICT_INTERRUPTION',
          payload: { nowMs: Date.now(), source: 'visibility' },
        });
        triggerStrictVoiceShout();
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    handleFullscreenRestored,
    profile?.displayName,
    profile?.language,
    profile?.preferences.coachingTone,
    profile?.preferences.strictFullscreen,
    pushToast,
    speakSafely,
  ]);

  // Continuous 7s "Come on, come on!" voice + siren repeat while red fullscreen-exit alert is active
  useEffect(() => {
    if (!fullscreenExitAlert || sessionState.state === 'break' || sessionState.state === 'ended' || sessionState.pauseReason === 'manual') {
      return;
    }
    const id = setInterval(() => {
      const alertLine = getMikoStrictExitPrompt({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'energetic',
      });
      speakSafely({
        id: `strict-rep-${Date.now()}`,
        priority: 3,
        text: alertLine.text,
        romanizedCaption: alertLine.romanizedCaption,
        language: profile?.language ?? 'en-IN',
      });
    }, 7_000);
    return () => clearInterval(id);
  }, [
    fullscreenExitAlert,
    profile?.displayName,
    profile?.language,
    profile?.preferences.coachingTone,
    sessionState.pauseReason,
    sessionState.state,
    speakSafely,
  ]);

  // 3-second cancelable auto-resume countdown when presence returns after absence
  useEffect(() => {
    if (!sessionState.cancelableAutoResumeReady) {
      queueMicrotask(() => {
        if (mountedRef.current) setAutoResumeTickState(null);
      });
      return;
    }
    const activeRevision = sessionState.revision;
    let remaining = 3;
    const id = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(id);
        setAutoResumeTickState(null);
        dispatch({ type: 'RESUME_FOCUS', payload: { nowMs: Date.now() } });
      } else {
        setAutoResumeTickState({ revision: activeRevision, tick: remaining });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sessionState.cancelableAutoResumeReady, sessionState.revision]);

  const handleVisionSignal = useCallback(
    (sig: {
      observation: VisionObservationState;
      absenceDurationSec: number;
      gazeX: number;
      gazeY: number;
    }) => {
      setGaze({ x: sig.gazeX, y: sig.gazeY });
      dispatch({
        type: 'VISION_SIGNAL',
        payload: {
          nowMs: Date.now(),
          observation: sig.observation,
          absenceDurationSec: sig.absenceDurationSec,
          thresholdCueSec,
          thresholdPauseSec,
        },
      });

      const cur = sessionStateRef.current;
      const inPresenceMonitoredPhase =
        cur.state === 'focusing' ||
        cur.state === 'checking' ||
        (cur.state === 'paused' && cur.pauseReason === 'absence');

      if (
        sig.observation === 'away' &&
        sig.absenceDurationSec >= thresholdVoiceSec &&
        inPresenceMonitoredPhase &&
        !fullscreenExitAlertRef.current
      ) {
        const now = Date.now();
        if (now < cur.alertCooldownUntilMs) return;
        // Shout at 3s absence and continuously repeat every 8s while nobody is in front of camera
        if (now - lastAwayAlertAtRef.current >= 8_000) {
          lastAwayAlertAtRef.current = now;
          awayShoutActiveRef.current = true;
          const prompt = getMikoAwayPrompt({
            displayName: profile?.displayName,
            language: profile?.language ?? 'en-IN',
            coachingTone: profile?.preferences.coachingTone ?? 'energetic',
          });
          speakSafely({
            id: `away-${now}`,
            priority: 3,
            text: prompt.text,
            romanizedCaption: prompt.romanizedCaption,
            language: profile?.language ?? 'en-IN',
          });
          if (profile?.preferences.muted) {
            pushToast({
              title: 'Nobody at screen — Audio Muted!',
              description: 'Click Unmute MIKO in the top bar so you can hear away alerts.',
              variant: 'warning',
            });
          } else {
            pushToast({
              title: 'Come on! Nobody detected at desk',
              description: prompt.text,
              variant: 'warning',
            });
          }
        }
      } else if (sig.observation !== 'away') {
        lastAwayAlertAtRef.current = 0;
        if (awayShoutActiveRef.current && sig.observation !== 'camera_off') {
          awayShoutActiveRef.current = false;
          speechQueue.interrupt();
          const returnLine = getMikoFullscreenReturnPrompt({
            displayName: profile?.displayName,
            language: profile?.language ?? 'en-IN',
            coachingTone: profile?.preferences.coachingTone ?? 'gentle',
            context: 'desk',
          });
          speakSafely({
            id: `desk-return-${Date.now()}`,
            priority: 2,
            text: returnLine.text,
            romanizedCaption: returnLine.romanizedCaption,
            language: profile?.language ?? 'en-IN',
          });
        } else if (sig.observation === 'camera_off' && awayShoutActiveRef.current) {
          awayShoutActiveRef.current = false;
          speechQueue.interrupt();
        }
      }
    },
    [
      profile,
      pushToast,
      speakSafely,
      thresholdCueSec,
      thresholdPauseSec,
      thresholdVoiceSec,
    ]
  );

  const handleToggleFullscreen = async () => {
    speechQueue.unlockAudio();
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        if (document.fullscreenElement) {
          handleFullscreenRestored();
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      if (fullscreenExitAlertRef.current) {
        clearFullscreenAlert();
        speechQueue.interrupt();
        dispatch({ type: 'RESUME_FOCUS', payload: { nowMs: Date.now() } });
      }
      pushToast({
        title: 'Fullscreen unavailable here',
        description: 'Continuing cleanly in normal browser mode.',
        variant: 'info',
      });
    }
  };

  // Restore saved Always-On Automated Voice preference (defaults ON unless explicitly turned off)
  useEffect(() => {
    try {
      if (window.localStorage.getItem('doit_always_on_voice') === '0') {
        queueMicrotask(() => setAlwaysOnVoice(false));
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const profileLanguage = profile?.language ?? 'en-IN';
  const profileMuted = profile?.preferences.muted ?? false;
  const romanizedTeluguCaptions = profile?.preferences.romanizedTeluguCaptions ?? true;

  const handleToggleAutoMic = useCallback(
    (announceWhenEnabled = false) => {
      speechQueue.unlockAudio();
      const next = !alwaysOnVoice;
      setAlwaysOnVoice(next);
      try {
        window.localStorage.setItem('doit_always_on_voice', next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next && announceWhenEnabled) {
        if (profileMuted) {
          void updatePreferences({ muted: false }).catch(() => undefined);
        }
        speechQueue.playTone('listening');
        speakSafely({
          id: `wake-enable-${Date.now()}`,
          priority: 3,
          text: 'Automated hands-free mic is active! Just speak aloud anytime and I will answer automatically.',
          language: profileLanguage,
        });
      }
    },
    [alwaysOnVoice, profileLanguage, profileMuted, speakSafely, updatePreferences]
  );

  const handleStartOrResume = async () => {
    if (tabLockConflict) {
      pushToast({
        title: 'Session active in another tab',
        description: 'Click "Use this tab" above before starting or resuming here.',
        variant: 'warning',
      });
      return;
    }
    speechQueue.unlockAudio();
    sfx.play('start');
    if (!cameraUserOffRef.current) {
      setCameraEnabled(true);
    }
    let fsRefused = false;
    let fsActive = Boolean(document.fullscreenElement);
    if (!fsActive) {
      try {
        await document.documentElement.requestFullscreen();
        fsActive = Boolean(document.fullscreenElement);
        if (fsActive) {
          handleFullscreenRestored();
          setIsFullscreen(true);
        }
      } catch {
        fsRefused = true;
        clearFullscreenAlert();
        speechQueue.interrupt();
      }
    } else {
      handleFullscreenRestored();
    }

    if (sessionState.state === 'ready') {
      dispatch({
        type: 'START_FOCUS',
        payload: { nowMs: Date.now(), strictFullscreenActive: fsActive, fullscreenRefused: fsRefused },
      });
      const greet = getMikoGreeting({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'gentle',
      });
      speakSafely({
        id: 'start-msg',
        priority: 4,
        text: greet.text,
        romanizedCaption: greet.romanizedCaption,
        language: profile?.language ?? 'en-IN',
      });
    } else {
      dispatch({ type: 'RESUME_FOCUS', payload: { nowMs: Date.now() } });
    }
  };

  const handleFinishTopic = () => {
    sfx.play('complete');
    setCameraEnabled(false);
    clearFullscreenAlert();
    awayShoutActiveRef.current = false;
    speechQueue.stopAll();
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
    dispatch({ type: 'FINISH_TOPIC', payload: { nowMs: Date.now() } });
    router.push(`/recall/${task?.id ?? taskIdParam}?session=${sessionState.sessionId}`);
  };

  const handleAskMikoSubmit = useCallback(
    async (langOverride?: StudyLanguage, spokenQuestion?: string) => {
      if (!task) return;
      speechQueue.unlockAudio();
      const queryText = (spokenQuestion ?? doubtQuery).trim() || `Explain ${task.title} clearly with a worked example`;
      if (spokenQuestion) setDoubtQuery(spokenQuestion);
      const requestedLang = detectRequestedLanguageSwitch(queryText);
      const targetLang = langOverride ?? requestedLang ?? profileLanguage;
      if (requestedLang && requestedLang !== profileLanguage) {
        void updateProfile({ language: requestedLang }).catch(() => undefined);
      }

      askAbortRef.current?.abort();
      const controller = new AbortController();
      askAbortRef.current = controller;
      const reqSeq = ++askRequestSeqRef.current;

      const fallback = buildLocalTeachFallback({
        task,
        chunks,
        targetLang,
        questionText: queryText,
      });

      const applyTeachResult = (data: typeof fallback) => {
        if (!mountedRef.current || reqSeq !== askRequestSeqRef.current) return;
        const resolvedOps = data.whiteboardOps.length > 0 ? data.whiteboardOps : fallback.whiteboardOps;
        setTutorAnswer({
          explanation: data.explanation,
          workedExample: data.workedExample,
          checkQuestion: data.checkQuestion,
          citations: data.citations,
        });
        setWhiteboardOps(resolvedOps);
        speakSafely({
          id: `teach-${Date.now()}`,
          priority: 2,
          text: data.explanation,
          romanizedCaption: data.romanizedCaption,
          language: targetLang,
        });
      };

      // Fast deterministic local path when offline or task has no source chunks (API requires >=1 chunk)
      if (!online || chunks.length === 0) {
        applyTeachResult(fallback);
        return;
      }

      setAskingTutor(true);
      const timeoutId = setTimeout(() => {
        controller.abort();
      }, 9_500);

      try {
        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            question: queryText,
            topicTitle: task.title,
            language: targetLang,
            romanizedCaptions: romanizedTeluguCaptions,
            chunks: chunks.slice(0, 4).map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
        if (!res.ok) {
          applyTeachResult(fallback);
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            explanation: string;
            workedExample: string;
            checkQuestion: string;
            citations: Array<{ sourceId: string; page: number; excerpt: string }>;
            romanizedCaption?: string;
            whiteboardOps?: WhiteboardOp[];
          };
        };
        if (json.ok && json.data && json.data.explanation?.trim()) {
          applyTeachResult({
            explanation: json.data.explanation,
            workedExample: json.data.workedExample ?? '',
            checkQuestion: json.data.checkQuestion ?? '',
            citations: json.data.citations ?? fallback.citations,
            romanizedCaption: json.data.romanizedCaption,
            whiteboardOps:
              json.data.whiteboardOps && json.data.whiteboardOps.length > 0
                ? json.data.whiteboardOps
                : fallback.whiteboardOps,
          });
        } else {
          applyTeachResult(fallback);
        }
      } catch {
        // Fallback cleanly if network is offline, aborted on slow server (>9.5s), or fails
        applyTeachResult(fallback);
      } finally {
        clearTimeout(timeoutId);
        if (askAbortRef.current === controller) {
          askAbortRef.current = null;
        }
        if (mountedRef.current && reqSeq === askRequestSeqRef.current) {
          setAskingTutor(false);
        }
      }
    },
    [
      chunks,
      doubtQuery,
      online,
      profileLanguage,
      romanizedTeluguCaptions,
      speakSafely,
      task,
      updateProfile,
    ]
  );

  const { status: wakeStatus, lastHeard } = useWakeWordListener({
    enabled: alwaysOnVoice && sessionState.state !== 'break' && sessionState.state !== 'ended',
    directListen: true,
    suspended: mikoSpeaking || askingTutor || askDialogOpen || fullscreenExitAlert,
    mikoName: profile?.preferences.mikoName ?? 'MIKO',
    language: profile?.language ?? 'en-IN',
    onWake: ({ trailingQuery, isAgreementCheck }) => {
      speechQueue.unlockAudio();
      if (!profile?.preferences.muted) {
        speechQueue.playTone('listening');
      }

      if (trailingQuery && !isAgreementCheck) {
        const hearing = detectConversationalCheck(trailingQuery, profile?.preferences.mikoName ?? 'MIKO');
        if (hearing.matched) {
          speakSafely({
            id: `hear-${Date.now()}`,
            priority: 2,
            text: hearing.replyText,
            language: profile?.language ?? 'en-IN',
          });
          return;
        }
        void handleAskMikoSubmit(undefined, trailingQuery);
        return;
      }

      const ack = getMikoWakeAckPrompt({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'energetic',
        agreed: isAgreementCheck,
      });
      speakSafely({
        id: `wake-${Date.now()}`,
        priority: 2,
        text: ack.text,
        language: profile?.language ?? 'en-IN',
      });
    },
    onUnsupported: () => {
      setAlwaysOnVoice(false);
    },
  });

  const generatedLessonQuestions = React.useMemo(() => {
    const joined = chunks.map((c) => c.excerpt).join('\n\n') || task?.objective || '';
    return craftOrderedAiStyleQuestionsLocally(joined, task?.title ?? 'Lesson', 4);
  }, [chunks, task?.objective, task?.title]);

  const mikoPose = deriveMikoStateFromContext({
    sessionState: sessionState.state,
    vision: sessionState.visionObservation,
    isListening: wakeStatus === 'awaiting_question',
    isSpeaking: mikoSpeaking,
    isThinking: askingTutor,
    phoneSuspected: sessionState.phoneSuspected,
    gazeX: gaze.x,
    gazeY: gaze.y,
  });

  const handleModeSwitch = useCallback(
    (m: SessionMode) => {
      sfx.play('tab');
      const plannedMin = task?.plannedMinutes || 15;
      const secs =
        m === 'pomodoro'
          ? 25 * 60
          : m === 'stopwatch'
            ? 0
            : m === 'countdown'
              ? customMinutes * 60
              : plannedMin * 60;
      const nowMs = currentEpochMs();
      if (!sessionState.sessionId) {
        dispatch({
          type: 'INIT_SESSION',
          payload: {
            sessionId: createId('sess'),
            ownerId: profile?.id ?? GUEST_OWNER_ID,
            taskId: task?.id ?? taskIdParam,
            mode: m,
            plannedSeconds: secs,
            nowMs,
          },
        });
        return;
      }
      dispatch({
        type: 'SWITCH_MODE',
        payload: {
          mode: m,
          plannedSeconds: secs,
          nowMs,
        },
      });
    },
    [customMinutes, profile?.id, sessionState.sessionId, task?.id, task?.plannedMinutes, taskIdParam]
  );

  return (
    <AppShell fullscreen>
      <EnvironmentCanvas
        environment={profile?.preferences.studyEnvironment ?? 'midnight-bedroom'}
        lowPowerMode={profile?.preferences.lowPowerMode ?? false}
        reducedMotion={profile?.preferences.reducedMotion ?? false}
        isBreak={sessionState.state === 'break'}
      />

      <div className="relative z-10 flex-1 flex flex-col">
        {/* Top HUD */}
        <header className="w-full max-w-6xl mx-auto px-4 pt-4 pb-3 flex flex-wrap items-center justify-between gap-4 border-b border-[#23252A] bg-[#08090A]/80 backdrop-blur-md">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8A8F98]">
              <span className="font-semibold text-[#D0D6E0]">{task?.chapterTitle ?? 'Study Session'}</span>
              <span>•</span>
              <span className="truncate max-w-full sm:max-w-md text-[#F7F8F8] font-medium">{task?.title ?? 'Loading task...'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FocusStatusBar
                vision={sessionState.visionObservation}
                micState={
                  wakeStatus === 'awaiting_question' || alwaysOnVoice
                    ? 'listening'
                    : profile?.preferences.micEnabled
                      ? 'ready'
                      : 'off'
                }
                online={online}
                mode={capabilities.mode}
                mikoName={profile?.preferences.mikoName ?? 'MIKO'}
              />
              {profile?.preferences.muted && (
                <button
                  type="button"
                  onClick={() => {
                    speechQueue.unlockAudio();
                    void updatePreferences({ muted: false }).catch(() => undefined);
                    speechQueue.playTone('listening');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F85149]/15 border border-[#F85149]/45 text-[11px] font-semibold text-[#FF7B72] hover:bg-[#F85149]/25 transition"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  Audio Muted — Click to Unmute {profile?.preferences.mikoName ?? 'MIKO'}
                </button>
              )}
              {alwaysOnVoice && lastHeard && (
                <span className="text-[11px] text-[#D0D6E0]/90 truncate max-w-[240px]">
                  Heard: &ldquo;{lastHeard}&rdquo;
                </span>
              )}
            </div>
          </div>

          <StudyTimerDisplay
            mode={sessionState.mode}
            state={sessionState.state}
            plannedSeconds={sessionState.plannedSeconds}
            activeSeconds={sessionState.activeSeconds}
            breakRemainingSeconds={sessionState.breakRemainingSeconds}
          />
        </header>

        {/* Main Immersive Workspace */}
        <div
          className={`flex-1 w-full max-w-6xl mx-auto px-4 pt-4 pb-32 sm:pb-8 space-y-4 transition ${
            fullscreenExitAlert ? 'ring-2 ring-[#FF4D4F] rounded-[14px]' : ''
          }`}
        >
          {/* Fullscreen Exit RED ALERT Banner */}
          {fullscreenExitAlert && (
            <div
              role="alert"
              className="rounded-[12px] bg-[#FF4D4F]/18 border-2 border-[#FF4D4F] shadow-[0_0_40px_rgba(255,77,79,0.4)] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 animate-pulse"
            >
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-[#FF7B72] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  FULLSCREEN EXITED — COME ON, COME ON! RETURN TO FOCUS NOW!
                </p>
                <p className="text-xs text-[#F7F8F8]">
                  You left fullscreen during your study block. Click Return to Fullscreen or Pause your session.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="danger" onClick={handleToggleFullscreen}>
                  Return to Fullscreen Now
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    clearFullscreenAlert();
                    awayShoutActiveRef.current = false;
                    speechQueue.interrupt();
                    dispatch({ type: 'MANUAL_PAUSE', payload: { nowMs: Date.now() } });
                  }}
                >
                  Pause Study
                </Button>
              </div>
            </div>
          )}

          {/* Cross-Tab Lock / Session Alerts */}
          {tabLockConflict && (
            <div className="rounded-[12px] bg-[#FB7185]/12 border border-[#FB7185]/40 px-4 py-2.5 text-xs text-[#FB7185] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Another browser tab holds an active focus lock. Take over here only if that tab closed.
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (tabLockHolderRef.current) {
                    releaseCrossTabLock(tabLockHolderRef.current);
                  }
                  const lock = acquireCrossTabLock(sessionState.sessionId, tabIdRef.current, Date.now());
                  tabLockHolderRef.current = lock.holderTabId;
                  if (lock.acquired) {
                    setTabLockConflict(false);
                  }
                }}
              >
                Use this tab
              </Button>
            </div>
          )}

          {(sessionState.bannerMessage || sessionState.phoneSuspected) && (
            <div className="rounded-[10px] bg-[#141516]/95 border border-[#D29922]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-[#F0B45C] flex items-center gap-2">
                {sessionState.phoneSuspected ? (
                  <Smartphone className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                {sessionState.bannerMessage ?? 'Phone visible — using it for study?'}
              </span>
              <div className="flex flex-wrap gap-2">
                {sessionState.phoneSuspected && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => dispatch({ type: 'ALLOW_PHONE_FOR_TASK', payload: { nowMs: Date.now() } })}
                    >
                      Using for study
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => dispatch({ type: 'DISMISS_PHONE_ALERT', payload: { nowMs: Date.now() } })}
                    >
                      Dismiss
                    </Button>
                  </>
                )}
                {sessionState.state === 'checking' && (
                  <Button
                    size="sm"
                    variant="mint"
                    onClick={() => dispatch({ type: 'CONFIRM_STILL_STUDYING', payload: { nowMs: Date.now() } })}
                  >
                    Still studying
                  </Button>
                )}
                {sessionState.cancelableAutoResumeReady && autoResumeCountdown !== null && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setAutoResumeTickState(null);
                      dispatch({ type: 'MANUAL_PAUSE', payload: { nowMs: Date.now(), reason: 'Auto-resume canceled by learner' } });
                    }}
                  >
                    Stay paused ({autoResumeCountdown}s)
                  </Button>
                )}
                {sessionState.timerExpiredPromptOpen && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => dispatch({ type: 'EXTEND_TIMER', payload: { additionalSeconds: 5 * 60, nowMs: Date.now() } })}
                    >
                      Extend +5m
                    </Button>
                    <Button size="sm" variant="mint" onClick={handleFinishTopic}>
                      Finish Topic
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Mode & Environment Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-[#0F1011]/90 border border-[#23252A] px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Study timer mode">
              {(['planned', 'pomodoro', 'countdown', 'stopwatch'] as SessionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={selectedMode === m}
                  onClick={() => handleModeSwitch(m)}
                  className={`cursor-pointer px-3 py-1.5 rounded-[7px] border text-xs font-medium capitalize transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5E6AD2] ${
                    selectedMode === m
                      ? 'bg-[#18191A] text-[#F7F8F8] border-[#34343A] shadow-xs'
                      : 'border-transparent bg-transparent text-[#8A8F98] hover:text-[#F7F8F8] hover:bg-[#18191A]/50'
                  }`}
                >
                  {m}
                </button>
              ))}
              {selectedMode === 'countdown' && (
                <select
                  aria-label="Countdown minutes"
                  value={customMinutes}
                  onChange={(e) => {
                    const mins = Number(e.target.value);
                    setCustomMinutes(mins);
                    sfx.play('tab');
                    const nowMs = currentEpochMs();
                    if (!sessionState.sessionId) {
                      dispatch({
                        type: 'INIT_SESSION',
                        payload: {
                          sessionId: createId('sess'),
                          ownerId: profile?.id ?? GUEST_OWNER_ID,
                          taskId: task?.id ?? taskIdParam,
                          mode: 'countdown',
                          plannedSeconds: mins * 60,
                          nowMs,
                        },
                      });
                      return;
                    }
                    dispatch({
                      type: 'SWITCH_MODE',
                      payload: {
                        mode: 'countdown',
                        plannedSeconds: mins * 60,
                        nowMs,
                      },
                    });
                  }}
                  className="cursor-pointer rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5E6AD2]"
                >
                  {Array.from(new Set([5, 10, 15, 20, 25, 30, 45, 60, customMinutes]))
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  speechQueue.unlockAudio();
                  sfx.play('click');
                  setCameraEnabled((prev) => {
                    const next = !prev;
                    cameraUserOffRef.current = !next;
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border text-xs font-medium transition ${
                  cameraEnabled
                    ? 'bg-[#27A644]/20 border-[#27A644]/45 text-[#27A644]'
                    : 'bg-[#141516] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraEnabled ? 'Camera On' : 'Turn Camera On'}
              </button>

              <button
                type="button"
                onClick={() => handleToggleAutoMic(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border text-xs font-medium transition ${
                  alwaysOnVoice
                    ? 'bg-[#1F6FEB]/20 border-[#5E6AD2]/50 text-[#D0D6E0]'
                    : 'bg-[#141516] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                {alwaysOnVoice
                  ? 'Automated Mic: On'
                  : 'Automated Mic: Off'}
              </button>

              <select
                aria-label="Study room language"
                value={profileLanguage}
                onChange={(e) => {
                  speechQueue.unlockAudio();
                  const nextLang = e.target.value as StudyLanguage;
                  void updateProfile({ language: nextLang }).catch(() => undefined);
                }}
                style={{ colorScheme: 'dark' }}
                className="max-w-full rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
              >
                {STUDY_LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label} ({l.nativeLabel})
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98] max-w-full">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#D0D6E0] shrink-0" />
                <select
                  value={profile?.preferences.studyEnvironment ?? 'midnight-bedroom'}
                  onChange={(e) => void setStudyEnvironment(e.target.value as StudyEnvironmentId).catch(() => undefined)}
                  aria-label="Select study environment"
                  className="max-w-full rounded-[7px] bg-[#08090A] border border-[#23252A] px-2.5 py-1 text-xs text-[#F7F8F8]"
                >
                  {Object.entries(ENVIRONMENT_METADATA).map(([id, meta]) => (
                    <option key={id} value={id}>
                      {meta.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98] cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile?.preferences.strictFullscreen ?? false}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    speechQueue.unlockAudio();
                    void updatePreferences({ strictFullscreen: checked }).catch(() => undefined);
                    if (checked) {
                      speechQueue.playTone('listening');
                      speakSafely({
                        id: `strict-on-${Date.now()}`,
                        priority: 3,
                        text: 'Strict focus is active! I will call you out if you exit fullscreen or leave your desk.',
                        language: profile?.language ?? 'en-IN',
                      });
                    }
                  }}
                  className="accent-[#27A644]"
                />
                Strict focus
              </label>
            </div>
          </div>

          {/* Center Panel Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'source', label: 'Source Material', icon: BookOpen },
              { id: 'notes', label: 'Digital Notes', icon: StickyNote },
              { id: 'whiteboard', label: 'AI Whiteboard', icon: PenTool },
              { id: 'camera', label: 'Local Presence Camera', icon: Camera },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    sfx.play('tab');
                    setActiveTab(tab.id as typeof activeTab);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] text-xs font-medium min-h-[38px] border transition ${
                    activeTab === tab.id
                      ? 'bg-[#141516] border-[#23252A] text-[#F7F8F8]'
                      : 'bg-[#0F1011] border-[#23252A] text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#D0D6E0]" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'source' && (
            <div className="space-y-4">
              <StudyWorkspaceErrorBoundary>
                <SourceViewer
                  chunks={chunks}
                  activeSourceCode={activeSourceCite?.code}
                  activePage={activeSourceCite?.page}
                  activeSelectionKey={activeSourceCite?.key}
                />
              </StudyWorkspaceErrorBoundary>

              {/* Auto-Synthesized Lesson Syllabus & Conceptual Questions */}
              <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#9AA5F6] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Lesson Syllabus &amp; Practice Questions (Auto-Generated)
                    </h2>
                    <p className="text-xs text-[#8A8F98] mt-0.5">
                      Speak any question aloud (hands-free Automated Mic is listening) or tap a question below for a spoken explanation.
                    </p>
                  </div>
                </div>

                {generatedLessonQuestions.length > 0 && (
                  <div className="grid sm:grid-cols-2 gap-2">
                    {generatedLessonQuestions.map((gq, idx) => (
                      <button
                        key={gq.id}
                        type="button"
                        onClick={() => void handleAskMikoSubmit(undefined, gq.question)}
                        className="text-left rounded-[9px] bg-[#141516] border border-[#23252A] hover:border-[#5E6AD2]/60 p-3 space-y-1 transition cursor-pointer"
                      >
                        <span className="text-[11px] font-semibold text-[#9AA5F6]">
                          Q{idx + 1} • {gq.topic}
                        </span>
                        <p className="text-xs text-[#F7F8F8] leading-snug">{gq.question}</p>
                      </button>
                    ))}
                  </div>
                )}

                {tutorAnswer && (
                  <div className="rounded-[10px] bg-[#141516] border border-[#27A644]/35 p-3.5 space-y-2 text-xs">
                    <p className="text-[#F7F8F8] leading-relaxed">{tutorAnswer.explanation}</p>
                    {tutorAnswer.workedExample && (
                      <p className="text-[#D0D6E0]">
                        <strong className="text-[#27A644]">Example:</strong> {tutorAnswer.workedExample}
                      </p>
                    )}
                    <p className="text-[#94A3B8]">
                      <strong>Check:</strong> {tutorAnswer.checkQuestion}
                    </p>
                    {tutorAnswer.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {tutorAnswer.citations.map((c, idx) => (
                          <button
                            key={`${c.sourceId}-${c.page}-${idx}`}
                            type="button"
                            onClick={() =>
                              setActiveSourceCite({ code: c.sourceId, page: c.page, key: nextCiteKey() })
                            }
                            className="px-2 py-0.5 rounded bg-[#08090A] border border-[#23252A] text-[11px] text-[#27A644] hover:border-[#27A644]/50"
                          >
                            [{c.sourceId} p.{c.page}]
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAskMikoSubmit();
                  }}
                  className="flex flex-col sm:flex-row gap-2 pt-1"
                >
                  <input
                    value={doubtQuery}
                    onChange={(e) => setDoubtQuery(e.target.value)}
                    placeholder="Or type any quick doubt here..."
                    className="flex-1 min-w-0 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-1.5 text-xs text-[#F7F8F8] placeholder:text-[#8594AA]"
                  />
                  <Button type="submit" size="sm" variant="secondary" disabled={askingTutor}>
                    <Sparkles className="w-3.5 h-3.5" />
                    {askingTutor ? 'Explaining...' : 'Explain'}
                  </Button>
                </form>
              </div>
            </div>
          )}
          {task && (
            <div className={activeTab === 'notes' ? 'block' : 'hidden'}>
              <StudyWorkspaceErrorBoundary>
                <DigitalNotebook key={task.id} taskId={task.id} initialNotes={task.notesMarkdown ?? ''} />
              </StudyWorkspaceErrorBoundary>
            </div>
          )}
          <div className={activeTab === 'whiteboard' ? 'block' : 'hidden'}>
            <StudyWorkspaceErrorBoundary>
              <Whiteboard
                key={task?.id ?? 'whiteboard'}
                ops={whiteboardOps}
                explaining={askingTutor}
                onAskTelugu={() => void handleAskMikoSubmit('te-IN')}
              />
            </StudyWorkspaceErrorBoundary>
          </div>
          {/* Keep PresenceCameraPanel mounted across ALL tabs so camera stays live continuously */}
          <PresenceCameraPanel
            enabled={cameraEnabled}
            isBreak={sessionState.state === 'break'}
            compact={activeTab !== 'camera'}
            onToggleCamera={setCameraEnabled}
            onSignal={handleVisionSignal}
            phoneSuspected={sessionState.phoneSuspected}
            onStillStudying={() =>
              dispatch({ type: 'CONFIRM_STILL_STUDYING', payload: { nowMs: Date.now() } })
            }
            onAllowPhone={() =>
              dispatch({ type: 'ALLOW_PHONE_FOR_TASK', payload: { nowMs: Date.now() } })
            }
          />
        </div>

        {/* Draggable Zero-Box Floating MIKO Anchor */}
        <MikoDock
          mikoName={profile?.preferences.mikoName ?? 'MIKO'}
          state={mikoPose}
          caption={mikoCaption}
          visorColor={profile?.preferences.mikoColor}
          visorStyle={profile?.preferences.mikoVisorStyle}
          accessory={profile?.preferences.mikoAccessory}
          shellTheme={profile?.preferences.shellTheme}
          gazeX={gaze.x}
          gazeY={gaze.y}
          lowPowerMode={profile?.preferences.lowPowerMode}
          reducedMotion={profile?.preferences.reducedMotion}
          muted={profile?.preferences.muted}
          onToggleMute={() => void updatePreferences({ muted: !(profile?.preferences.muted ?? false) }).catch(() => undefined)}
          onAskMiko={() => setAskDialogOpen(true)}
        />

        {/* Bottom Docked Study Controls */}
        <StudyBottomControls
          state={sessionState.state}
          isFullscreen={isFullscreen}
          autoMicEnabled={alwaysOnVoice}
          onToggleAutoMic={() => handleToggleAutoMic(false)}
          onStartOrResume={handleStartOrResume}
          onPause={() => {
            sfx.play('pause');
            clearFullscreenAlert();
            awayShoutActiveRef.current = false;
            speechQueue.interrupt();
            dispatch({ type: 'MANUAL_PAUSE', payload: { nowMs: Date.now() } });
          }}
          onBreak={() => {
            sfx.play('break');
            clearFullscreenAlert();
            awayShoutActiveRef.current = false;
            speechQueue.interrupt();
            dispatch({
              type: 'START_BREAK',
              payload: { nowMs: Date.now(), breakSeconds: 5 * 60 },
            });
          }}
          onEndBreak={() => {
            sfx.play('start');
            dispatch({
              type: 'END_BREAK',
              payload: { nowMs: Date.now(), autoStartOptIn: true },
            });
          }}
          onFinishTopic={handleFinishTopic}
          onToggleFullscreen={handleToggleFullscreen}
          onExit={() => {
            clearFullscreenAlert();
            awayShoutActiveRef.current = false;
            speechQueue.stopAll();
            setCameraEnabled(false);
            if (typeof document !== 'undefined' && document.fullscreenElement) {
              document.exitFullscreen().catch(() => undefined);
            }
            dispatch({ type: 'END_SESSION', payload: { nowMs: Date.now() } });
            router.push('/today');
          }}
        />
      </div>

      {/* Ask MIKO Modal (accessible from any Study Room tab via floating MIKO dock) */}
      <Dialog
        open={askDialogOpen}
        onClose={() => setAskDialogOpen(false)}
        title={`Ask ${profile?.preferences.mikoName ?? 'MIKO'} (Grounded Voice & Whiteboard)`}
        description="Ask a question from any tab — MIKO explains clearly, renders visual steps on the AI Whiteboard, and speaks aloud."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskMikoSubmit();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={doubtQuery}
              onChange={(e) => setDoubtQuery(e.target.value)}
              placeholder="Ask a doubt from your study material..."
              className="flex-1 min-w-0 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-2 text-sm text-[#F7F8F8] placeholder:text-[#8594AA]"
            />
            <Button type="submit" variant="mint" disabled={askingTutor}>
              <Sparkles className="w-4 h-4" />
              {askingTutor ? 'Thinking...' : 'Explain'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleAskMikoSubmit('te-IN')}
              disabled={askingTutor}
            >
              Telugu
            </Button>
          </form>

          {tutorAnswer && (
            <div className="rounded-[10px] bg-[#141516] border border-[#23252A] p-4 space-y-3 text-sm">
              <p className="text-[#F7F8F8] leading-relaxed">{tutorAnswer.explanation}</p>
              {tutorAnswer.workedExample && (
                <div className="rounded-[8px] bg-[#0F1011] border border-[#23252A] p-3 text-xs text-[#27A644]">
                  <strong>Worked Example:</strong> <span className="text-[#D0D6E0]">{tutorAnswer.workedExample}</span>
                </div>
              )}
              <p className="text-xs text-[#D0D6E0]">
                <strong>Quick Check:</strong> {tutorAnswer.checkQuestion}
              </p>
              {tutorAnswer.citations.length > 0 && (
                <div className="pt-2 border-t border-[#23252A] flex flex-wrap items-center gap-1.5 text-[11px] text-[#8A8F98]">
                  <span>Cited:</span>
                  {tutorAnswer.citations.map((c, idx) => (
                    <button
                      key={`${c.sourceId}-${c.page}-${idx}`}
                      type="button"
                      onClick={() => {
                        setActiveSourceCite({ code: c.sourceId, page: c.page, key: nextCiteKey() });
                        setAskDialogOpen(false);
                        setActiveTab('source');
                      }}
                      className="px-2 py-0.5 rounded bg-[#08090A] border border-[#23252A] text-[#27A644] hover:border-[#27A644]/50"
                    >
                      [{c.sourceId} p.{c.page}]
                    </button>
                  ))}
                </div>
              )}
              <Button
                size="sm"
                variant="mint"
                onClick={() => {
                  setAskDialogOpen(false);
                  setActiveTab('whiteboard');
                }}
              >
                Open Visual Steps on AI Whiteboard
              </Button>
            </div>
          )}
        </div>
      </Dialog>
    </AppShell>
  );
}
