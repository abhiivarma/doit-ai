import type {
  CriterionEvaluation,
  MaterialChunk,
  RecallFeedback,
  StudyQuestion,
} from '@/lib/contracts/entities';

/**
 * Strips prompt-injection attempts from user answers or reference texts before evaluation.
 */
export function sanitizeUntrustedText(text: string): string {
  return text
    .replace(/ignore (all )?(previous|prior|system) instructions?/gi, '[filtered]')
    .replace(/award full marks|give 100%|override rubric/gi, '[filtered]')
    .trim();
}

/**
 * Computes normalized totals and progression decision in deterministic TypeScript.
 */
export function normalizeRecallEvaluation(params: {
  question: StudyQuestion;
  criteria: CriterionEvaluation[];
  chunks: MaterialChunk[];
  rawAnswer: string;
  forceNeedsFollowUp?: boolean;
}): RecallFeedback {
  const validChunkMap = new Map<string, MaterialChunk>();
  for (const c of params.chunks) {
    validChunkMap.set(c.sourceCode, c);
    validChunkMap.set(c.id, c);
  }

  let totalEarned = 0;
  let totalMax = 0;
  const whatWasRight: string[] = [];
  let missingIdea: string | null = null;
  const citedExcerpts: Array<{ sourceId: string; page: number; excerpt: string }> = [];
  const seenCitations = new Set<string>();

  for (const item of params.criteria) {
    const rubricSpec = params.question.rubric.find((r) => r.id === item.id);
    const maxPts = rubricSpec?.maxPoints ?? item.max;
    const clampedEarned = Math.max(0, Math.min(maxPts, item.earned));

    totalEarned += clampedEarned;
    totalMax += maxPts;

    if (clampedEarned > 0) {
      whatWasRight.push(
        rubricSpec?.description ?? `Earned ${clampedEarned}/${maxPts} on ${item.id}`
      );
    } else if (!missingIdea) {
      missingIdea = rubricSpec?.description ?? `Missing concept: ${item.id}`;
    }

    const chunk = validChunkMap.get(item.sourceId) ?? params.chunks[0];
    if (chunk && !seenCitations.has(`${chunk.sourceCode}:${chunk.page}`)) {
      seenCitations.add(`${chunk.sourceCode}:${chunk.page}`);
      citedExcerpts.push({
        sourceId: chunk.sourceCode,
        page: chunk.page,
        excerpt: chunk.excerpt,
      });
    }
  }

  const accuracyPercent = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;

  let status: RecallFeedback['status'] = 'needs_reteach';
  let recommendedAction: RecallFeedback['recommendedAction'] = 'reteach';

  if (params.forceNeedsFollowUp || (totalEarned > 0 && totalEarned < totalMax && params.question.followUpHint)) {
    status = 'needs_follow_up';
    recommendedAction = 'quick_review';
  } else if (accuracyPercent >= 90) {
    status = 'mastered';
    recommendedAction = 'advance';
  } else if (accuracyPercent >= 70) {
    status = 'needs_review';
    recommendedAction = 'quick_review';
  } else if (accuracyPercent >= 50) {
    status = 'needs_practice';
    recommendedAction = 'practice';
  } else {
    status = 'needs_reteach';
    recommendedAction = 'reteach';
  }

  return {
    questionId: params.question.id,
    criteria: params.criteria,
    totalEarned,
    totalMax,
    accuracyPercent,
    whatWasRight,
    missingIdea,
    followUp: status === 'needs_follow_up' ? (params.question.followUpHint ?? null) : null,
    correctionExercise:
      accuracyPercent < 90
        ? `Review ${citedExcerpts[0]?.sourceId ?? 'the passage'} and restate the missing relationship in one crisp sentence.`
        : null,
    citedExcerpts,
    status,
    recommendedAction,
  };
}

/**
 * Deterministic local Practice Demo evaluator supporting MCQ, Half-Life multi-turn viva,
 * Chemistry derivation/units/ligands, and Python code prediction.
 */
export function evaluatePracticeDemoAnswer(params: {
  question: StudyQuestion;
  answerText: string;
  chunks: MaterialChunk[];
}): RecallFeedback {
  const cleaned = sanitizeUntrustedText(params.answerText).toLowerCase();

  if (
    params.question.kind === 'mcq' &&
    typeof params.question.correctOptionIndex === 'number' &&
    params.question.options
  ) {
    const expectedText = (params.question.options[params.question.correctOptionIndex] ?? '')
      .trim()
      .toLowerCase();
    const trimmedAnswer = cleaned.trim();
    const optionLetters = ['a', 'b', 'c', 'd'];
    const expectedLetter = optionLetters[params.question.correctOptionIndex];
    const isCorrect =
      trimmedAnswer === String(params.question.correctOptionIndex) ||
      (Boolean(expectedLetter) && trimmedAnswer === expectedLetter) ||
      (Boolean(expectedText) && trimmedAnswer === expectedText);

    const criteria: CriterionEvaluation[] = params.question.rubric.map((r) => ({
      id: r.id,
      earned: isCorrect ? r.maxPoints : 0,
      max: r.maxPoints,
      answerEvidence: isCorrect ? params.answerText.trim() : null,
      sourceId: r.sourceId,
    }));

    return normalizeRecallEvaluation({
      question: params.question,
      criteria,
      chunks: params.chunks,
      rawAnswer: params.answerText,
    });
  }

  const criteria: CriterionEvaluation[] = params.question.rubric.map((r) => {
    const matchedKeyword = r.keywords.find((kw) => cleaned.includes(kw.toLowerCase()));
    // Additional formula regex checks for Chemistry half-life / kinetics & Python lists
    let regexMatched = false;
    if (r.id === 'reason' && /ln\s*\(?\s*2\s*\)?\s*\/\s*k|0\.693\s*\/\s*k|independent of \[?a\]?0/i.test(cleaned)) {
      regexMatched = true;
    }
    if (r.id === 'integration' && /ln\s*\(\s*\[?a\]?0?\s*\/\s*\[?a\]?t?\s*\)\s*=\s*k\s*t/i.test(cleaned)) {
      regexMatched = true;
    }
    if (r.id === 'value' && /\[\s*['"]a['"]\s*,\s*['"]b['"]\s*\]/.test(cleaned)) {
      regexMatched = true;
    }

    const earned = matchedKeyword || regexMatched ? r.maxPoints : 0;
    return {
      id: r.id,
      earned,
      max: r.maxPoints,
      answerEvidence: earned > 0 ? params.answerText.trim() : null,
      sourceId: r.sourceId,
    };
  });

  const earnedCount = criteria.reduce((s, c) => s + c.earned, 0);
  const maxCount = criteria.reduce((s, c) => s + c.max, 0);
  const forceNeedsFollowUp =
    params.question.id === 'CK-01-Q1' && earnedCount > 0 && earnedCount < maxCount;

  return normalizeRecallEvaluation({
    question: params.question,
    criteria,
    chunks: params.chunks,
    rawAnswer: params.answerText,
    forceNeedsFollowUp,
  });
}
