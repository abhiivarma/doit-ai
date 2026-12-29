import type { StudyLanguage } from '@/lib/i18n/languages';
export type { StudyLanguage };
export type ResponseFormat = 'voice' | 'text' | 'mixed';
export type CoachingTone = 'gentle' | 'energetic';
export type AppMode = 'practice_demo' | 'live_sarvam';
export type StudyEnvironmentId =
  | 'midnight-bedroom'
  | 'rainy-desk'
  | 'japanese-room'
  | 'modern-library'
  | 'mountain-cabin'
  | 'futuristic-lab'
  | 'space-station'
  | 'minimal-dark';

export type MikoAnimationState =
  | 'idle'
  | 'floating'
  | 'blinking'
  | 'greeting'
  | 'smiling'
  | 'thinking'
  | 'listening'
  | 'speaking'
  | 'reading'
  | 'writing'
  | 'looking_left'
  | 'looking_right'
  | 'looking_down'
  | 'curious'
  | 'concerned'
  | 'encouraging'
  | 'celebrating'
  | 'sleeping'
  | 'taking_a_break'
  | 'victory_dance';

export type VisionObservationState =
  | 'camera_off'
  | 'calibrating'
  | 'screen_likely'
  | 'book_likely'
  | 'possible_writing'
  | 'phone_visible'
  | 'away'
  | 'uncertain';

export interface WeekdayAvailability {
  mon: number;
  tue: number;
  wed: number;
  thu: number;
  fri: number;
  sat: number;
  sun: number;
}

export interface LearnerPreferences {
  mikoName: string;
  mikoColor: string;
  mikoVisorStyle: string;
  mikoAccessory: string;
  shellTheme?: string;
  classLevel?: string;
  coachingTone: CoachingTone;
  studyEnvironment: StudyEnvironmentId;
  voiceIdEn: string;
  voiceIdTe: string;
  romanizedTeluguCaptions: boolean;
  muted: boolean;
  volume: number;
  textOnlyMode: boolean;
  lowPowerMode: boolean;
  reducedMotion: boolean;
  strictFullscreen: boolean;
  demoPresenceThresholds: boolean;
  autoResumeOnReturn: boolean;
  cameraEnabled: boolean;
  micEnabled: boolean;
}

export interface LearnerProfile {
  id: string;
  displayName: string;
  isGuest: boolean;
  language: StudyLanguage;
  responseFormat: ResponseFormat;
  timezone: string;
  streakDays: number;
  lastStudyDate: string | null;
  totalXp: number;
  coins: number;
  friendshipPoints: number;
  preferences: LearnerPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface Course {
  id: string;
  ownerId: string;
  title: string;
  goal: string;
  category: 'exam' | 'skill' | 'custom';
  deadline: string | null;
  availability: WeekdayAvailability;
  isDemoFixture: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudyMaterial {
  id: string;
  ownerId: string;
  courseId: string;
  sourceCode: string; // e.g. 'CK-01', 'CC-01', 'PY-01'
  filename: string;
  mimeType: string;
  extractionState: 'local_text' | 'local_pdf' | 'cloud_ocr' | 'manual' | 'unreadable';
  pageCount: number;
  createdAt: string;
}

export interface MaterialChunk {
  id: string;
  ownerId: string;
  materialId: string;
  courseId: string;
  sourceCode: string;
  page: number;
  title: string;
  excerpt: string;
  createdAt: string;
}

export interface Topic {
  id: string;
  ownerId: string;
  courseId: string;
  parentId: string | null;
  chapterTitle: string;
  title: string;
  confidence: 1 | 2 | 3 | 4 | 5;
  orderIndex: number;
  isBossUnlocked?: boolean;
  createdAt: string;
}

export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'skipped';

export interface StudyTask {
  id: string;
  ownerId: string;
  courseId: string;
  topicId: string;
  chapterTitle: string;
  questionGroup: string;
  title: string;
  objective: string;
  completionEvidence: string;
  marks: number | null;
  plannedMinutes: number;
  orderIndex: number;
  dueAt: string | null;
  status: TaskStatus;
  skipReason?: string;
  lockedByUser: boolean;
  isBossChallenge?: boolean;
  sourceRefs: string[]; // chunk IDs or source codes
  notesMarkdown?: string;
  lastRecallAccuracy?: number;
  lastVerificationMode?: VerificationMode;
  createdAt: string;
  updatedAt: string;
}

export type SessionMode = 'planned' | 'pomodoro' | 'countdown' | 'stopwatch';
export type SessionLifecycleState =
  | 'ready'
  | 'focusing'
  | 'checking'
  | 'paused'
  | 'break'
  | 'recall'
  | 'feedback'
  | 'ended';

export interface ElapsedSegment {
  startedAtMs: number;
  endedAtMs: number | null;
}

export interface StudySessionRecord {
  id: string;
  ownerId: string;
  taskId: string;
  mode: SessionMode;
  plannedSeconds: number;
  activeSeconds: number;
  state: SessionLifecycleState;
  revision: number;
  segments: ElapsedSegment[];
  announcedCheckpoints: number[];
  phoneWhitelistedForTask: boolean;
  interruptionCount: number;
  confirmedInterruptions: number;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
}

export interface SessionEventRecord {
  id: string;
  ownerId: string;
  sessionId: string;
  eventType: string;
  eventTime: string;
  eventKey: string;
  label?: string;
}

export type QuestionKind = 'oral_viva' | 'short_written' | 'mcq' | 'code_predict' | 'flashcard';

export interface RubricCriterion {
  id: string;
  description: string;
  keywords: string[];
  maxPoints: number;
  sourceId: string;
}

export interface StudyQuestion {
  id: string;
  taskId: string;
  kind: QuestionKind;
  prompt: string;
  promptTe?: string;
  promptTeLatin?: string;
  options?: string[];
  correctOptionIndex?: number;
  rubric: RubricCriterion[];
  followUpHint?: string;
  sampleAnswer: string;
  sourceReferences: string[];
}

export type VerificationMode = 'live_sarvam' | 'practice_demo' | 'assisted' | 'self_reported';

export interface CriterionEvaluation {
  id: string;
  earned: number;
  max: number;
  answerEvidence: string | null;
  sourceId: string;
}

export interface RecallFeedback {
  questionId: string;
  criteria: CriterionEvaluation[];
  totalEarned: number;
  totalMax: number;
  accuracyPercent: number;
  whatWasRight: string[];
  missingIdea: string | null;
  followUp: string | null;
  correctionExercise: string | null;
  citedExcerpts: Array<{ sourceId: string; page: number; excerpt: string }>;
  status: 'mastered' | 'needs_follow_up' | 'needs_review' | 'needs_practice' | 'needs_reteach';
  recommendedAction: 'advance' | 'quick_review' | 'practice' | 'reteach';
}

export interface AttemptRecord {
  id: string;
  ownerId: string;
  sessionId: string;
  taskId: string;
  questionId: string;
  answerText: string;
  points: number;
  maxPoints: number;
  feedback: RecallFeedback;
  verification: VerificationMode;
  hadAnswerPhoto?: boolean;
  sealedRubricToken?: string;
  createdAt: string;
}

export interface ReviewScheduleItem {
  id: string;
  ownerId: string;
  topicId: string;
  taskId: string;
  taskTitle: string;
  dueAt: string;
  intervalStep: 1 | 3 | 7;
  status: 'open' | 'completed';
  createdAt: string;
}

export interface RewardLedgerEntry {
  id: string;
  ownerId: string;
  rewardKey: string; // unique per learner, task, type, date
  deltaXp: number;
  deltaCoins: number;
  reason: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  ownerId: string;
  itemKey: string;
  unlockedAt: string;
}

export interface OutboxEntry {
  id: string;
  ownerId: string;
  kind: 'session_complete' | 'attempt_sync' | 'review_update';
  payload: Record<string, unknown>;
  status: 'pending' | 'synced' | 'failed';
  createdAt: string;
  lastError?: string;
}

export interface WhiteboardOp {
  id: string;
  type: 'text' | 'formula' | 'highlight' | 'shape' | 'arrow';
  x: number;
  y: number;
  width?: number;
  height?: number;
  content: string;
  color?: string;
  stepIndex: number;
}
