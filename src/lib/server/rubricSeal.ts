import 'server-only';
import crypto from 'node:crypto';
import type { QuestionKind, StudyQuestion } from '@/lib/contracts/entities';

const SEAL_AAD = Buffer.from('doit-ai:rubric:v2', 'utf8');

const globalForSeal = globalThis as unknown as { __doitAiRubricSealSecret?: string };

function getSealKey(): Buffer {
  const envSecret = process.env.RUBRIC_SEAL_SECRET?.trim();
  const secret =
    envSecret && envSecret.length > 0
      ? envSecret
      : (globalForSeal.__doitAiRubricSealSecret ??= crypto.randomBytes(32).toString('hex'));
  return crypto.createHash('sha256').update(`doit-ai-rubric-seal:${secret}`).digest();
}

export interface UnsealedQuestionRubric {
  id: string;
  taskId: string;
  kind?: QuestionKind;
  prompt?: string;
  options?: string[];
  correctOptionIndex?: number;
  rubric: StudyQuestion['rubric'];
  followUpHint?: string;
  sampleAnswer?: string;
  sourceReferences: string[];
}

export function sealQuestionRubric(question: StudyQuestion): string {
  const key = getSealKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(SEAL_AAD);

  const plaintext = Buffer.from(
    JSON.stringify({
      id: question.id,
      taskId: question.taskId,
      kind: question.kind,
      prompt: question.prompt,
      options: question.options,
      correctOptionIndex: question.correctOptionIndex,
      rubric: question.rubric,
      followUpHint: question.followUpHint,
      sampleAnswer: question.sampleAnswer,
      sourceReferences: question.sourceReferences,
      exp: Date.now() + 2 * 60 * 60 * 1000, // 2h expiry
    }),
    'utf8'
  );

  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `v2.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function unsealQuestionRubric(token: string): UnsealedQuestionRubric | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v2') return null;
    const [, ivB64, tagB64, ctB64] = parts;
    if (!ivB64 || !tagB64 || !ctB64) return null;

    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(ctB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', getSealKey(), iv);
    decipher.setAAD(SEAL_AAD);
    decipher.setAuthTag(tag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const decoded = JSON.parse(plaintext) as UnsealedQuestionRubric & { exp?: unknown };

    if (typeof decoded.exp !== 'number' || !Number.isFinite(decoded.exp) || Date.now() > decoded.exp) {
      return null;
    }
    if (
      typeof decoded.id !== 'string' ||
      typeof decoded.taskId !== 'string' ||
      !Array.isArray(decoded.rubric) ||
      !Array.isArray(decoded.sourceReferences)
    ) {
      return null;
    }

    return {
      id: decoded.id,
      taskId: decoded.taskId,
      kind: decoded.kind,
      prompt: decoded.prompt,
      options: decoded.options,
      correctOptionIndex: decoded.correctOptionIndex,
      rubric: decoded.rubric,
      followUpHint: decoded.followUpHint,
      sampleAnswer: decoded.sampleAnswer,
      sourceReferences: decoded.sourceReferences,
    };
  } catch {
    return null;
  }
}
