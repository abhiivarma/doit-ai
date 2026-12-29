import { z } from 'zod';
import { SARVAM_STUDY_LANGUAGES } from '@/lib/i18n/languages';

export const StudyLanguageSchema = z.enum(SARVAM_STUDY_LANGUAGES);

export const ApiErrorCodeSchema = z.enum([
  'INVALID_INPUT',
  'NO_SOURCE',
  'NO_CREDITS',
  'RATE_LIMITED',
  'UPSTREAM_TIMEOUT',
  'UNAUTHORIZED',
  'UPSTREAM_ERROR',
]);

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  requestId: string;
}

export interface ApiFailure {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    retryable: boolean;
  };
  requestId: string;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;

export const WhiteboardOpSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(['text', 'formula', 'highlight', 'shape', 'arrow']),
  x: z.number().min(0).max(2000),
  y: z.number().min(0).max(2000),
  width: z.number().min(10).max(1600).optional(),
  height: z.number().min(10).max(1600).optional(),
  content: z.string().min(1).max(600),
  color: z.string().max(32).optional(),
  stepIndex: z.number().int().min(0).max(20),
});

export const PlanRequestSchema = z.object({
  goal: z.string().min(2).max(240),
  examDate: z.string().nullable().optional(),
  language: StudyLanguageSchema.default('en-IN'),
  dailyMinutes: z.number().int().min(10).max(720).default(60),
  chunks: z
    .array(
      z.object({
        sourceId: z.string().min(1).max(64),
        page: z.number().int().min(1).max(500).default(1),
        title: z.string().min(1).max(160).optional(),
        excerpt: z.string().min(5).max(3000),
      })
    )
    .min(1)
    .max(20),
});

export const TeachRequestSchema = z.object({
  question: z.string().min(2).max(600),
  topicTitle: z.string().min(1).max(200),
  language: StudyLanguageSchema.default('en-IN'),
  romanizedCaptions: z.boolean().default(true),
  callMode: z.boolean().default(false),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(['learner', 'miko']),
        text: z.string().min(1).max(400),
      })
    )
    .max(8)
    .optional(),
  chunks: z
    .array(
      z.object({
        sourceId: z.string().min(1).max(64),
        page: z.number().int().min(1).default(1),
        excerpt: z.string().min(5).max(3000),
      })
    )
    .min(1)
    .max(8),
});

export const QuizRequestSchema = z.object({
  taskId: z.string().min(1).max(120),
  objective: z.string().min(2).max(400),
  questionType: z.enum(['oral_viva', 'short_written', 'mcq', 'code_predict', 'flashcard']).default('oral_viva'),
  language: StudyLanguageSchema.default('en-IN'),
  chunks: z
    .array(
      z.object({
        sourceId: z.string().min(1).max(64),
        page: z.number().int().min(1).default(1),
        excerpt: z.string().min(5).max(3000),
      })
    )
    .min(1)
    .max(8),
});

export const GradeRequestSchema = z.object({
  questionId: z.string().min(1).max(120),
  taskId: z.string().min(1).max(120),
  answer: z.string().min(1).max(3000),
  attemptKey: z.string().min(1).max(120),
  assisted: z.boolean().optional().default(false),
  language: StudyLanguageSchema.default('en-IN'),
  sealedRubricToken: z.string().optional(),
  chunks: z
    .array(
      z.object({
        sourceId: z.string().min(1).max(64),
        page: z.number().int().min(1).default(1),
        excerpt: z.string().min(5).max(3000),
      })
    )
    .max(8)
    .optional(),
});

export const TtsRequestSchema = z.object({
  text: z.string().min(1).max(2000),
  language: StudyLanguageSchema.default('en-IN'),
  speaker: z.string().max(80).optional(),
  pace: z.number().min(0.6).max(1.6).default(1.0),
  includeRomanizedCaption: z.boolean().default(true),
});

export const TranslateRequestSchema = z.object({
  text: z.string().min(1).max(1200),
  sourceLanguage: z.union([StudyLanguageSchema, z.literal('auto')]).default('auto'),
  targetLanguage: StudyLanguageSchema,
  includeRomanizedCaption: z.boolean().default(true),
});

export const SessionCompleteRequestSchema = z.object({
  sessionId: z.string().min(1).max(120),
  taskId: z.string().min(1).max(120),
  attemptIds: z.array(z.string()).max(20),
  idempotencyKey: z.string().min(6).max(160),
  activeSeconds: z.number().int().min(0).max(86400),
  verification: z.enum(['live_sarvam', 'practice_demo', 'assisted', 'self_reported']),
  accuracyPercent: z.number().min(0).max(100),
});

export const RoomCreateRequestSchema = z.object({
  title: z.string().min(2).max(100),
  alias: z.string().min(2).max(40),
  durationMinutes: z.number().int().min(5).max(120).default(25),
});

export const RoomJoinRequestSchema = z.object({
  inviteCode: z.string().min(4).max(20),
  alias: z.string().min(2).max(40),
});
