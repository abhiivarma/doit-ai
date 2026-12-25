'use client';

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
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
} from 'lucide-react';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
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
import { detectRequestedLanguageSwitch } from '@/lib/i18n/languages';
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
  StudyTask,
  VisionObservationState,
  WhiteboardOp,
} from '@/lib/contracts/entities';

const currentEpochMs = () => Date.now();

export default function StudyRoomPage() {
  const params = useParams<{ id: string }>();
  const taskIdParam = decodeURIComponent(params.id || 'task-ck-02');
  const router = useRouter();
  const { profile, online, capabilities, pushToast, setStudyEnvironment, updatePreferences, updateProfile } = useApp();

  const [task, setTask] = useState<StudyTask | null>(null);
  const [chunks, setChunks] = useState<MaterialChunk[]>([]);
  const [sessionState, dispatch] = useReducer(sessionReducer, INITIAL_SESSION_MACHINE_STATE);

  const [activeTab, setActiveTab] = useState<'source' | 'notes' | 'whiteboard' | 'camera'>('source');
  const [selectedMode, setSelectedMode] = useState<SessionMode>('planned');
  const [customMinutes, setCustomMinutes] = useState(15);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [mikoCaption, setMikoCaption] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenExitAlert, setFullscreenExitAlert] = useState(false);
  const [tabLockConflict, setTabLockConflict] = useState(false);
  const [alwaysOnVoice, setAlwaysOnVoice] = useState(true);
  const [mikoSpeaking, setMikoSpeaking] = useState(false);
  const [doubtQuery, setDoubtQuery] = useState('');
  const [tutorAnswer, setTutorAnswer] = useState<{
    explanation: string;
    workedExample: string;
    checkQuestion: string;
    citations: Array<{ sourceId: string; page: number; excerpt: string }>;
  } | null>(null);
  const [whiteboardOps, setWhiteboardOps] = useState<WhiteboardOp[]>([]);
  const [askingTutor, setAskingTutor] = useState(false);
  const [autoResumeTick, setAutoResumeTick] = useState<number>(3);
  const autoResumeCountdown = sessionState.cancelableAutoResumeReady ? autoResumeTick : null;

  const tabIdRef = useRef<string>(createTabId());
  const sessionIdRef = useRef<string>(createId('sess'));
  const lastAwayAlertAtRef = useRef<number>(0);
  const awayShoutActiveRef = useRef<boolean>(false);
  const cameraUserOffRef = useRef<boolean>(false);
  const enteredFullscreenRef = useRef<boolean>(false);
  const fullscreenExitAlertRef = useRef<boolean>(false);
  const lastWelcomeBackAtRef = useRef<number>(0);

  const demoThresholds = profile?.preferences.demoPresenceThresholds ?? false;
  const thresholdCueSec = demoThresholds ? 2 : 3;
  const thresholdVoiceSec = demoThresholds ? 2 : 3;
  const thresholdPauseSec = demoThresholds ? 8 : 30;

  // Load task, source chunks, and initialize session reducer
  useEffect(() => {
    let mounted = true;
    async function load() {
      await seedChemistryDemo();
      const [allCourses, allTasks, allChunks] = await Promise.all([
        db.courses.toArray(),
        db.tasks.orderBy('orderIndex').toArray(),
        db.chunks.toArray(),
      ]);
      let foundTask = taskIdParam !== 'next' ? allTasks.find((t) => t.id === taskIdParam) : undefined;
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
      if (!foundTask || !mounted) return;
      setTask(foundTask);

      const grounded = retrieveGroundedChunks(allChunks, foundTask);
      setChunks(grounded);

      const plannedMin = foundTask.plannedMinutes || 15;
      setCustomMinutes(plannedMin);

      // Check for crash/reload recovery on an existing unfinished session for this task
      const existingSess = await db.sessions
        .where('taskId')
        .equals(foundTask.id)
        .filter((s) => s.state !== 'ended')
        .first();

      const nowMs = Date.now();
      const sid = existingSess?.id ?? sessionIdRef.current;
      sessionIdRef.current = sid;

      const lock = acquireCrossTabLock(sid, tabIdRef.current, nowMs);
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
      setMikoCaption(greeting.text);
    }
    load();

    const currentTabId = tabIdRef.current;
    return () => {
      mounted = false;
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
      onCaption: (cap) => setMikoCaption(cap),
      onSpeakingState: (spk) => setMikoSpeaking(spk),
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
      renewCrossTabLock(sessionState.sessionId, tabIdRef.current, nowMs);
    }, 1000);
    return () => clearInterval(id);
  }, [sessionState.sessionId]);

  // Persist session snapshots on key transitions and every 5 seconds active
  useEffect(() => {
    if (!sessionState.sessionId || !sessionState.taskId) return;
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
      speechQueue.speak({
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
  ]);

  const handleFullscreenRestored = useCallback(() => {
    enteredFullscreenRef.current = true;
    const wasAlerting = fullscreenExitAlertRef.current;
    fullscreenExitAlertRef.current = false;
    setFullscreenExitAlert(false);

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
        speechQueue.speak({
          id: `fs-return-${now}`,
          priority: 1,
          text: returnLine.text,
          romanizedCaption: returnLine.romanizedCaption,
          language: profile?.language ?? 'en-IN',
        });
      }
    }
  }, [profile?.displayName, profile?.language, profile?.preferences]);

  // Strict mode fullscreen + visibilitychange deduplication + repeating red shout loop
  useEffect(() => {
    const triggerStrictVoiceShout = () => {
      fullscreenExitAlertRef.current = true;
      setFullscreenExitAlert(true);
      speechQueue.playTone('alert');
      const alertLine = getMikoStrictExitPrompt({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'energetic',
      });
      speechQueue.speak({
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
      if (
        enteredFullscreenRef.current &&
        (sessionState.state === 'focusing' || sessionState.state === 'checking')
      ) {
        enteredFullscreenRef.current = false;
        dispatch({
          type: 'STRICT_INTERRUPTION',
          payload: { nowMs: Date.now(), source: 'fullscreen' },
        });
        triggerStrictVoiceShout();
      }
    };

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'hidden' &&
        (profile?.preferences.strictFullscreen || enteredFullscreenRef.current) &&
        (sessionState.state === 'focusing' || sessionState.state === 'checking')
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
    profile?.preferences.mikoName,
    profile?.preferences.strictFullscreen,
    pushToast,
    sessionState.state,
  ]);

  // Continuous 7s "Come on, come on!" voice + siren repeat while red fullscreen-exit alert is active
  useEffect(() => {
    if (!fullscreenExitAlert || sessionState.state === 'break' || sessionState.state === 'ended' || sessionState.pauseReason === 'manual') {
      return;
    }
    const id = setInterval(() => {
      sfx.play('shout');
      const alertLine = getMikoStrictExitPrompt({
        displayName: profile?.displayName,
        language: profile?.language ?? 'en-IN',
        coachingTone: profile?.preferences.coachingTone ?? 'energetic',
      });
      speechQueue.speak({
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
  ]);

  // 3-second cancelable auto-resume countdown when presence returns after absence
  useEffect(() => {
    if (!sessionState.cancelableAutoResumeReady) {
      return;
    }
    let remaining = 3;
    const id = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(id);
        dispatch({ type: 'RESUME_FOCUS', payload: { nowMs: Date.now() } });
      } else {
        setAutoResumeTick(remaining);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sessionState.cancelableAutoResumeReady]);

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

      if (
        sig.observation === 'away' &&
        sig.absenceDurationSec >= thresholdVoiceSec &&
        sessionState.state !== 'break' &&
        sessionState.state !== 'ended' &&
        sessionState.pauseReason !== 'manual'
      ) {
        const now = Date.now();
        // Shout at 3s absence and continuously repeat every 8s while nobody is in front of camera
        if (now - lastAwayAlertAtRef.current >= 8_000) {
          lastAwayAlertAtRef.current = now;
          awayShoutActiveRef.current = true;
          sfx.play('shout');
          const prompt = getMikoAwayPrompt({
            displayName: profile?.displayName,
            language: profile?.language ?? 'en-IN',
            coachingTone: profile?.preferences.coachingTone ?? 'energetic',
          });
          speechQueue.speak({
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
          speechQueue.speak({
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
      sessionState.pauseReason,
      sessionState.state,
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

  const handleStartOrResume = async () => {
    speechQueue.unlockAudio();
    sfx.play('start');
    setFullscreenExitAlert(false);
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
          enteredFullscreenRef.current = true;
          setIsFullscreen(true);
        }
      } catch {
        fsRefused = true;
      }
    } else {
      enteredFullscreenRef.current = true;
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
      speechQueue.speak({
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
    dispatch({ type: 'FINISH_TOPIC', payload: { nowMs: Date.now() } });
    router.push(`/recall/${task?.id ?? taskIdParam}?session=${sessionState.sessionId}`);
  };

  const handleAskMikoSubmit = useCallback(
    async (langOverride?: 'te-IN', spokenQuestion?: string) => {
      if (!task) return;
      speechQueue.unlockAudio();
      const queryText = (spokenQuestion ?? doubtQuery).trim() || `Explain ${task.title} clearly with a worked example`;
      if (spokenQuestion) setDoubtQuery(spokenQuestion);
      const requestedLang = detectRequestedLanguageSwitch(queryText);
      const targetLang = langOverride ?? requestedLang ?? profile?.language ?? 'en-IN';
      if (requestedLang && requestedLang !== profile?.language) {
        void updateProfile({ language: requestedLang });
      }
      setAskingTutor(true);
      try {
        const res = await fetch('/api/teach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: queryText,
            topicTitle: task.title,
            language: targetLang,
            romanizedCaptions: profile?.preferences.romanizedTeluguCaptions ?? true,
            chunks: chunks.slice(0, 4).map((c) => ({
              sourceId: c.sourceCode,
              page: c.page,
              excerpt: c.excerpt,
            })),
          }),
        });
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
        if (json.ok && json.data) {
          setTutorAnswer(json.data);
          if (json.data.whiteboardOps && json.data.whiteboardOps.length > 0) {
            setWhiteboardOps(json.data.whiteboardOps);
          }
          speechQueue.speak({
            id: `teach-${Date.now()}`,
            priority: 2,
            text: json.data.explanation,
            romanizedCaption: json.data.romanizedCaption,
            language: targetLang,
          });
        }
      } finally {
        setAskingTutor(false);
      }
    },
    [chunks, doubtQuery, profile?.language, profile?.preferences.romanizedTeluguCaptions, task, updateProfile]
  );

  const { status: wakeStatus, lastHeard } = useWakeWordListener({
    enabled: alwaysOnVoice && sessionState.state !== 'break' && sessionState.state !== 'ended',
    directListen: true,
    suspended: mikoSpeaking || askingTutor,
    mikoName: profile?.preferences.mikoName ?? 'MIKO',
    language: profile?.language ?? 'en-IN',
    onWake: ({ trailingQuery, isAgreementCheck }) => {
      speechQueue.unlockAudio();
      if (profile?.preferences.muted) {
        updatePreferences({ muted: false });
      }
      speechQueue.playTone('listening');

      if (trailingQuery && !isAgreementCheck) {
        const hearing = detectConversationalCheck(trailingQuery, profile?.preferences.mikoName ?? 'MIKO');
        if (hearing.matched) {
          speechQueue.speak({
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
      speechQueue.speak({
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
    isListening: alwaysOnVoice || wakeStatus === 'awaiting_question' || wakeStatus === 'listening',
    isSpeaking: mikoSpeaking,
    isThinking: askingTutor,
    phoneSuspected: sessionState.phoneSuspected,
    gazeX: gaze.x,
    gazeY: gaze.y,
  });

  const handleModeSwitch = useCallback(
    (m: SessionMode) => {
      setSelectedMode(m);
      const secs =
        m === 'pomodoro'
          ? 25 * 60
          : m === 'stopwatch'
            ? 0
            : customMinutes * 60;
      dispatch({
        type: 'INIT_SESSION',
        payload: {
          sessionId: sessionState.sessionId || createId('sess'),
          ownerId: profile?.id ?? GUEST_OWNER_ID,
          taskId: task?.id ?? taskIdParam,
          mode: m,
          plannedSeconds: secs,
          nowMs: currentEpochMs(),
        },
      });
    },
    [customMinutes, profile?.id, sessionState.sessionId, task?.id, taskIdParam]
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
              <span className="truncate max-w-md text-[#F7F8F8] font-medium">{task?.title ?? 'Loading task...'}</span>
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
                    updatePreferences({ muted: false });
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
                    fullscreenExitAlertRef.current = false;
                    setFullscreenExitAlert(false);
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
                  acquireCrossTabLock(sessionState.sessionId, tabIdRef.current, Date.now());
                  setTabLockConflict(false);
                }}
              >
                Use this tab
              </Button>
            </div>
          )}

          {sessionState.bannerMessage && (
            <div className="rounded-[10px] bg-[#141516]/95 border border-[#D29922]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-[#F0B45C] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {sessionState.bannerMessage}
              </span>
              <div className="flex flex-wrap gap-2">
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
            <div className="flex flex-wrap items-center gap-1.5">
              {(['planned', 'pomodoro', 'countdown', 'stopwatch'] as SessionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleModeSwitch(m)}
                  className={`px-3 py-1.5 rounded-[7px] text-xs font-medium capitalize transition ${
                    selectedMode === m
                      ? 'bg-[#18191A] text-[#F7F8F8] border border-[#23252A]'
                      : 'bg-transparent text-[#8A8F98] hover:text-[#F7F8F8]'
                  }`}
                >
                  {m}
                </button>
              ))}
              {selectedMode === 'countdown' && (
                <select
                  value={customMinutes}
                  onChange={(e) => {
                    const mins = Number(e.target.value);
                    setCustomMinutes(mins);
                    dispatch({
                      type: 'INIT_SESSION',
                      payload: {
                        sessionId: sessionState.sessionId,
                        ownerId: profile?.id ?? GUEST_OWNER_ID,
                        taskId: task?.id ?? taskIdParam,
                        mode: 'countdown',
                        plannedSeconds: mins * 60,
                        nowMs: Date.now(),
                      },
                    });
                  }}
                  className="rounded-[7px] bg-[#08090A] border border-[#23252A] px-2 py-1 text-xs text-[#F7F8F8]"
                >
                  {[5, 10, 15, 25, 30, 45].map((m) => (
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
                onClick={() => {
                  speechQueue.unlockAudio();
                  if (profile?.preferences.muted) {
                    updatePreferences({ muted: false });
                  }
                  const next = !alwaysOnVoice;
                  setAlwaysOnVoice(next);
                  try {
                    window.localStorage.setItem('doit_always_on_voice', next ? '1' : '0');
                  } catch {
                    // ignore
                  }
                  if (next) {
                    speechQueue.playTone('listening');
                    speechQueue.speak({
                      id: `wake-enable-${Date.now()}`,
                      priority: 3,
                      text: `Automated hands-free mic is active! Just speak aloud anytime and I will answer automatically.`,
                      language: profile?.language ?? 'en-IN',
                    });
                  }
                }}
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

              <label className="inline-flex items-center gap-1.5 text-xs text-[#8A8F98]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#D0D6E0]" />
                <select
                  value={profile?.preferences.studyEnvironment ?? 'midnight-bedroom'}
                  onChange={(e) => setStudyEnvironment(e.target.value as StudyEnvironmentId)}
                  aria-label="Select study environment"
                  className="rounded-[7px] bg-[#08090A] border border-[#23252A] px-2.5 py-1 text-xs text-[#F7F8F8]"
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
                    updatePreferences({ strictFullscreen: checked });
                    if (checked) {
                      speechQueue.playTone('listening');
                      speechQueue.speak({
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
              <SourceViewer chunks={chunks} />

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
                        onClick={() => handleAskMikoSubmit(undefined, gq.question)}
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
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    value={doubtQuery}
                    onChange={(e) => setDoubtQuery(e.target.value)}
                    placeholder="Or type any quick doubt here..."
                    className="flex-1 rounded-[8px] bg-[#08090A] border border-[#23252A] px-3 py-1.5 text-xs text-[#F7F8F8] placeholder:text-[#62666D]"
                  />
                  <Button size="sm" variant="secondary" onClick={() => handleAskMikoSubmit()} disabled={askingTutor}>
                    <Sparkles className="w-3.5 h-3.5" />
                    {askingTutor ? 'Explaining...' : 'Explain'}
                  </Button>
                </div>
              </div>
            </div>
          )}
          {activeTab === 'notes' && task && (
            <DigitalNotebook key={task.id} taskId={task.id} initialNotes={task.notesMarkdown ?? ''} />
          )}
          {activeTab === 'whiteboard' && (
            <Whiteboard
              key={whiteboardOps.map((o) => o.id).join(',')}
              ops={whiteboardOps}
              onAskTelugu={() => handleAskMikoSubmit('te-IN')}
            />
          )}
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
          gazeX={gaze.x}
          gazeY={gaze.y}
          lowPowerMode={profile?.preferences.lowPowerMode}
          reducedMotion={profile?.preferences.reducedMotion}
          muted={profile?.preferences.muted}
          onToggleMute={() => updatePreferences({ muted: !(profile?.preferences.muted ?? false) })}
        />

        {/* Bottom Docked Study Controls */}
        <StudyBottomControls
          state={sessionState.state}
          isFullscreen={isFullscreen}
          autoMicEnabled={alwaysOnVoice}
          onToggleAutoMic={() => {
            speechQueue.unlockAudio();
            const next = !alwaysOnVoice;
            setAlwaysOnVoice(next);
            try {
              window.localStorage.setItem('doit_always_on_voice', next ? '1' : '0');
            } catch {
              // ignore
            }
          }}
          onStartOrResume={handleStartOrResume}
          onPause={() => {
            sfx.play('pause');
            setFullscreenExitAlert(false);
            dispatch({ type: 'MANUAL_PAUSE', payload: { nowMs: Date.now() } });
          }}
          onBreak={() => {
            sfx.play('break');
            setFullscreenExitAlert(false);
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
            setFullscreenExitAlert(false);
            setCameraEnabled(false);
            dispatch({ type: 'END_SESSION', payload: { nowMs: Date.now() } });
            router.push('/today');
          }}
        />
      </div>
    </AppShell>
  );
}
