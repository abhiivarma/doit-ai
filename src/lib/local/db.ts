import Dexie, { type Table } from 'dexie';
import type {
  AttemptRecord,
  Course,
  InventoryItem,
  LearnerPreferences,
  LearnerProfile,
  MaterialChunk,
  OutboxEntry,
  ReviewScheduleItem,
  RewardLedgerEntry,
  SessionEventRecord,
  StudyMaterial,
  StudySessionRecord,
  StudyTask,
  Topic,
  VerificationMode,
} from '@/lib/contracts/entities';
import type { DatedExamTimetable } from '@/features/learning/planner';
import type { SeparatedQuestionItem } from '@/features/learning/questionSplit';
import {
  CHEMISTRY_CHUNKS,
  CHEMISTRY_COURSE_ID,
  CHEMISTRY_COURSE_TEMPLATE,
  CHEMISTRY_MATERIALS,
  CHEMISTRY_TASKS,
  CHEMISTRY_TOPICS,
} from '@/fixtures/chemistry';
import {
  PYTHON_CHUNKS,
  PYTHON_COURSE_ID,
  PYTHON_COURSE_TEMPLATE,
  PYTHON_MATERIALS,
  PYTHON_TASKS,
  PYTHON_TOPICS,
} from '@/fixtures/python';
import {
  calculateLevel,
  computeEligibleRewards,
  computeStreakUpdate,
} from '@/features/game/xp';
import { buildReviewItem } from '@/features/learning/reviews';
import { createId } from '@/lib/utils';

export const GUEST_OWNER_ID = 'guest-local';

export const DEFAULT_PREFERENCES: LearnerPreferences = {
  mikoName: 'MIKO',
  mikoColor: '#4ADEB0',
  mikoVisorStyle: 'visor:mint-pulse',
  mikoAccessory: 'none',
  shellTheme: 'default',
  coachingTone: 'gentle',
  studyEnvironment: 'midnight-bedroom',
  voiceIdEn: 'priya',
  voiceIdTe: 'kavya',
  romanizedTeluguCaptions: true,
  muted: false,
  volume: 0.85,
  textOnlyMode: false,
  lowPowerMode: false,
  reducedMotion: false,
  strictFullscreen: false,
  demoPresenceThresholds: false,
  autoResumeOnReturn: true,
  cameraEnabled: false,
  micEnabled: false,
};

export interface RoomChatMessage {
  id: string;
  senderAlias: string;
  content: string;
  channel: 'lounge' | 'syllabus-timetable' | 'doubts';
  kind?: 'chat' | 'system' | 'timetable' | 'miko';
  workedExample?: string;
  checkQuestion?: string;
  citations?: Array<{ sourceId: string; page: number }>;
  createdAt: string;
  isSelf?: boolean;
}

export interface LocalRoomRecord {
  id: string;
  title: string;
  inviteCode: string;
  hostAlias: string;
  durationMinutes: number;
  startAt: string | null;
  expiresAt: string;
  members: Array<{
    id: string;
    alias: string;
    ready: boolean;
    verifiedXp: number;
    isSelf: boolean;
    status?: 'studying' | 'ready' | 'idle' | 'away';
    activeTopic?: string;
  }>;
  messages?: RoomChatMessage[];
  examDate?: string;
  examTime?: string;
  preferredStartTime?: string;
  dailyStudyMinutes?: number;
  syllabusTitle?: string;
  syllabusRaw?: string;
  courseId?: string;
  timetable?: DatedExamTimetable | null;
  separatedQuestions?: SeparatedQuestionItem[];
  timerRunning?: boolean;
  timerSecondsLeft?: number;
  timerUpdatedAt?: string;
  createdAt: string;
}

class DoitLocalDatabase extends Dexie {
  profiles!: Table<LearnerProfile, string>;
  courses!: Table<Course, string>;
  materials!: Table<StudyMaterial, string>;
  chunks!: Table<MaterialChunk, string>;
  topics!: Table<Topic, string>;
  tasks!: Table<StudyTask, string>;
  sessions!: Table<StudySessionRecord, string>;
  events!: Table<SessionEventRecord, string>;
  attempts!: Table<AttemptRecord, string>;
  reviews!: Table<ReviewScheduleItem, string>;
  rewardLedger!: Table<RewardLedgerEntry, string>;
  inventory!: Table<InventoryItem, string>;
  outbox!: Table<OutboxEntry, string>;
  rooms!: Table<LocalRoomRecord, string>;

  constructor() {
    super('doit_ai_db_v1');
    this.version(1).stores({
      profiles: 'id',
      courses: 'id, ownerId',
      materials: 'id, ownerId, courseId, sourceCode',
      chunks: 'id, ownerId, materialId, courseId, sourceCode',
      topics: 'id, ownerId, courseId, orderIndex',
      tasks: 'id, ownerId, courseId, topicId, status, orderIndex',
      sessions: 'id, ownerId, taskId, state, updatedAt',
      events: 'id, ownerId, sessionId, eventKey',
      attempts: 'id, ownerId, sessionId, taskId, questionId, createdAt',
      reviews: 'id, ownerId, topicId, taskId, status, dueAt',
      rewardLedger: 'id, ownerId, &rewardKey, createdAt',
      inventory: 'id, ownerId, itemKey',
      outbox: 'id, ownerId, status, createdAt',
      rooms: 'id, inviteCode',
    });
  }
}

export const db = new DoitLocalDatabase();

export async function ensureGuestProfile(): Promise<LearnerProfile> {
  const existing = await db.profiles.get(GUEST_OWNER_ID);
  if (existing) {
    // Heal earlier bug where class level strings (e.g. "Class 12 / Inter 2nd Year") were stored in displayName
    if (/^(?:class\s*\d+|b\.tech|jee\s*\/\s*neet)/i.test(existing.displayName.trim())) {
      const healed: LearnerProfile = {
        ...existing,
        displayName: '',
        preferences: {
          ...existing.preferences,
          classLevel: existing.preferences.classLevel || existing.displayName.trim(),
        },
        updatedAt: new Date().toISOString(),
      };
      await db.profiles.put(healed);
      return healed;
    }
    return existing;
  }

  const now = new Date().toISOString();
  const profile: LearnerProfile = {
    id: GUEST_OWNER_ID,
    displayName: '',
    isGuest: true,
    language: 'en-IN',
    responseFormat: 'mixed',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    streakDays: 0,
    lastStudyDate: null,
    totalXp: 0,
    coins: 20, // modest welcome starter coins
    friendshipPoints: 10,
    preferences: { ...DEFAULT_PREFERENCES },
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction('rw', db.profiles, db.inventory, async () => {
    await db.profiles.put(profile);
    await db.inventory.bulkPut([
      { id: `${GUEST_OWNER_ID}:env:midnight-bedroom`, ownerId: GUEST_OWNER_ID, itemKey: 'env:midnight-bedroom', unlockedAt: now },
      { id: `${GUEST_OWNER_ID}:visor:mint-pulse`, ownerId: GUEST_OWNER_ID, itemKey: 'visor:mint-pulse', unlockedAt: now },
    ]);
  });

  return profile;
}

export async function seedChemistryDemo(): Promise<void> {
  await ensureGuestProfile();
  const existingCourse = await db.courses.get(CHEMISTRY_COURSE_ID);
  if (existingCourse) return;

  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.courses, db.materials, db.chunks, db.topics, db.tasks],
    async () => {
      await db.courses.put({
        ...CHEMISTRY_COURSE_TEMPLATE,
        ownerId: GUEST_OWNER_ID,
        createdAt: now,
        updatedAt: now,
      });
      await db.materials.bulkPut(
        CHEMISTRY_MATERIALS.map((m) => ({ ...m, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.chunks.bulkPut(
        CHEMISTRY_CHUNKS.map((c) => ({ ...c, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.topics.bulkPut(
        CHEMISTRY_TOPICS.map((t) => ({ ...t, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.tasks.bulkPut(
        CHEMISTRY_TASKS.map((t) => ({ ...t, ownerId: GUEST_OWNER_ID, createdAt: now, updatedAt: now }))
      );
    }
  );
}

export async function seedPythonTemplate(): Promise<void> {
  await ensureGuestProfile();
  const existingCourse = await db.courses.get(PYTHON_COURSE_ID);
  if (existingCourse) return;

  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.courses, db.materials, db.chunks, db.topics, db.tasks],
    async () => {
      await db.courses.put({
        ...PYTHON_COURSE_TEMPLATE,
        ownerId: GUEST_OWNER_ID,
        createdAt: now,
        updatedAt: now,
      });
      await db.materials.bulkPut(
        PYTHON_MATERIALS.map((m) => ({ ...m, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.chunks.bulkPut(
        PYTHON_CHUNKS.map((c) => ({ ...c, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.topics.bulkPut(
        PYTHON_TOPICS.map((t) => ({ ...t, ownerId: GUEST_OWNER_ID, createdAt: now }))
      );
      await db.tasks.bulkPut(
        PYTHON_TASKS.map((t) => ({ ...t, ownerId: GUEST_OWNER_ID, createdAt: now, updatedAt: now }))
      );
    }
  );
}

export interface CompleteTaskParams {
  ownerId: string;
  sessionId: string;
  taskId: string;
  activeSeconds: number;
  verification: VerificationMode;
  accuracyPercent: number;
  markCompleted: boolean;
}

export async function completeStudyTaskAtomically(params: CompleteTaskParams): Promise<{
  xpAwarded: number;
  coinsAwarded: number;
  newTotalXp: number;
  newLevel: number;
  unlockedLibrary: boolean;
  nextTask: StudyTask | null;
  scheduledReview: ReviewScheduleItem | null;
}> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const todayKey = nowIso.slice(0, 10);

  return db.transaction(
    'rw',
    [
      db.profiles,
      db.tasks,
      db.sessions,
      db.courses,
      db.reviews,
      db.rewardLedger,
      db.inventory,
      db.outbox,
    ],
    async () => {
      const profile = (await db.profiles.get(params.ownerId)) ?? (await ensureGuestProfile());
      const task = await db.tasks.get(params.taskId);
      if (!task) {
        throw new Error('Task not found in local workspace.');
      }

      const course = await db.courses.get(task.courseId);
      const existingLedger = await db.rewardLedger.where('ownerId').equals(params.ownerId).toArray();
      const existingKeys = new Set(existingLedger.map((r) => r.rewardKey));

      const openReviews = await db.reviews
        .where('topicId')
        .equals(task.topicId)
        .filter((r) => r.status === 'open')
        .toArray();
      const isDueReview = openReviews.some((r) => r.dueAt <= nowIso);

      const { entries, totalNewXp, totalNewCoins } = computeEligibleRewards({
        ownerId: params.ownerId,
        taskId: params.taskId,
        verification: params.verification,
        accuracyPercent: params.accuracyPercent,
        isDueReview,
        existingKeys,
        dateKey: todayKey,
      });

      for (const entry of entries) {
        await db.rewardLedger.put({
          id: createId('rew'),
          ...entry,
          createdAt: nowIso,
        });
      }

      // Close session cleanly
      const session = await db.sessions.get(params.sessionId);
      if (session) {
        await db.sessions.put({
          ...session,
          activeSeconds: Math.max(session.activeSeconds, params.activeSeconds),
          state: 'ended',
          endedAt: nowIso,
          updatedAt: nowIso,
        });
      }

      // Update task status cleanly
      await db.tasks.put({
        ...task,
        status: params.markCompleted ? 'completed' : 'in_progress',
        lastRecallAccuracy: params.accuracyPercent,
        lastVerificationMode: params.verification,
        updatedAt: nowIso,
      });

      // Update spaced repetition queue
      for (const r of openReviews) {
        await db.reviews.put({ ...r, status: 'completed' });
      }
      const prevStep = openReviews[0]?.intervalStep ?? 1;
      const scheduledReview =
        params.verification !== 'self_reported'
          ? buildReviewItem({
              ownerId: params.ownerId,
              topicId: task.topicId,
              taskId: task.id,
              taskTitle: task.title,
              previousStep: prevStep,
              accuracyPercent: params.accuracyPercent,
              examDeadlineIso: course?.deadline ?? null,
              nowMs,
            })
          : null;

      if (scheduledReview) {
        await db.reviews.put(scheduledReview);
      }

      // Update profile totals & level 3 library unlock
      const newTotalXp = profile.totalXp + totalNewXp;
      const newLevel = calculateLevel(newTotalXp).level;
      const newCoins = profile.coins + totalNewCoins;
      const newStreak = computeStreakUpdate(profile.lastStudyDate, profile.streakDays, todayKey);

      await db.profiles.put({
        ...profile,
        totalXp: newTotalXp,
        coins: newCoins,
        streakDays: newStreak,
        lastStudyDate: todayKey,
        friendshipPoints: profile.friendshipPoints + (params.markCompleted ? 5 : 2),
        updatedAt: nowIso,
      });

      let unlockedLibrary = false;
      if (newLevel >= 3) {
        const libKey = `${params.ownerId}:env:modern-library`;
        const existingLib = await db.inventory.get(libKey);
        if (!existingLib) {
          await db.inventory.put({
            id: libKey,
            ownerId: params.ownerId,
            itemKey: 'env:modern-library',
            unlockedAt: nowIso,
          });
          unlockedLibrary = true;
        }
      }

      // Queue background outbox entry if online sync needed later
      await db.outbox.put({
        id: createId('outbox'),
        ownerId: params.ownerId,
        kind: 'session_complete',
        payload: {
          sessionId: params.sessionId,
          taskId: params.taskId,
          xpAwarded: totalNewXp,
          verification: params.verification,
        },
        status: 'pending',
        createdAt: nowIso,
      });

      // Automatically determine next specific task in the course
      const allCourseTasks = await db.tasks
        .where('courseId')
        .equals(task.courseId)
        .sortBy('orderIndex');
      const nextTask =
        allCourseTasks.find(
          (t) => t.id !== task.id && (t.status === 'pending' || t.status === 'in_progress')
        ) ?? null;

      return {
        xpAwarded: totalNewXp,
        coinsAwarded: totalNewCoins,
        newTotalXp,
        newLevel,
        unlockedLibrary,
        nextTask,
        scheduledReview,
      };
    }
  );
}

export async function resetAllLocalData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.profiles,
      db.courses,
      db.materials,
      db.chunks,
      db.topics,
      db.tasks,
      db.sessions,
      db.events,
      db.attempts,
      db.reviews,
      db.rewardLedger,
      db.inventory,
      db.outbox,
      db.rooms,
    ],
    async () => {
      await Promise.all([
        db.profiles.clear(),
        db.courses.clear(),
        db.materials.clear(),
        db.chunks.clear(),
        db.topics.clear(),
        db.tasks.clear(),
        db.sessions.clear(),
        db.events.clear(),
        db.attempts.clear(),
        db.reviews.clear(),
        db.rewardLedger.clear(),
        db.inventory.clear(),
        db.outbox.clear(),
        db.rooms.clear(),
      ]);
    }
  );
}

export async function exportAllLocalData(): Promise<Record<string, unknown>> {
  const [profiles, courses, materials, topics, tasks, sessions, attempts, reviews, rewards, inventory] =
    await Promise.all([
      db.profiles.toArray(),
      db.courses.toArray(),
      db.materials.toArray(),
      db.topics.toArray(),
      db.tasks.toArray(),
      db.sessions.toArray(),
      db.attempts.toArray(),
      db.reviews.toArray(),
      db.rewardLedger.toArray(),
      db.inventory.toArray(),
    ]);

  return {
    exportedAt: new Date().toISOString(),
    app: 'DOIT AI',
    profiles,
    courses,
    materials,
    topics,
    tasks,
    sessions,
    attempts,
    reviews,
    rewards,
    inventory,
  };
}
