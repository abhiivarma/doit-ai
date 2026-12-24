import 'server-only';
import crypto from 'node:crypto';
import type { StudyQuestion } from '@/lib/contracts/entities';

// Ephemeral fallback secret per server boot if no explicit server secret env var is set
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSealSecret(): string {
  return process.env.RUBRIC_SEAL_SECRET || process.env.SARVAM_API_KEY || EPHEMERAL_SECRET;
}

export function sealQuestionRubric(question: StudyQuestion): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: question.id,
      taskId: question.taskId,
      rubric: question.rubric,
      followUpHint: question.followUpHint,
      sourceReferences: question.sourceReferences,
      exp: Date.now() + 2 * 60 * 60 * 1000, // 2h expiry
    }),
    'utf8'
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSealSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function unsealQuestionRubric(token: string): {
  id: string;
  taskId: string;
  rubric: StudyQuestion['rubric'];
  followUpHint?: string;
  sourceReferences: string[];
} | null {
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', getSealSecret())
      .update(payload)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      id: string;
      taskId: string;
      rubric: StudyQuestion['rubric'];
      followUpHint?: string;
      sourceReferences: string[];
      exp: number;
    };

    if (Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}
