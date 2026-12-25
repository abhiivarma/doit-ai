export interface SeparatedQuestionItem {
  id: string;
  question: string;
  topic: string;
  hint: string;
}

/**
 * Splits raw textbook/question-paper/transcript text into clean, standalone analyzed questions.
 */
export function separateQuestionsLocally(
  rawText: string,
  fallbackTopic = 'Study Review'
): SeparatedQuestionItem[] {
  const normalized = rawText
    .replace(/\r/g, '\n')
    .replace(/\s+(?=(?:\([ivxlcdm]+\)|\(\d+\)|Q\.?\s*\d+[.):]?|\d+\.\s+[A-Z]))/gi, '\n')
    .trim();

  if (!normalized) return [];

  const candidates = normalized
    .split(/\n+|(?<=\?)\s+(?=[A-Z(])/)
    .map((line) =>
      line
        .replace(/^\s*(?:Q\.?\s*\d+[\).:\s-]*|\(\s*[ivxlcdm0-9]+\s*\)\s*|\d+\s*[\).]\s*)/i, '')
        .replace(/^\[\s*\]\s*/, '')
        .trim()
    )
    .filter((line) => line.length >= 12);

  const unique: string[] = [];
  const seen = new Set<string>();

  for (const cand of candidates) {
    const looksLikeQuestion =
      cand.includes('?') ||
      /^(what|why|how|when|where|which|who|explain|define|derive|state|mention|compare|describe|calculate|find|prove|write|fill in|distinguish|justify|list)\b/i.test(
        cand
      );
    if (!looksLikeQuestion) continue;
    const key = cand.toLowerCase().slice(0, 80);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(cand.slice(0, 320));
    }
    if (unique.length >= 12) break;
  }

  return unique.map((q, idx) => {
    const words = q
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 4 && !/^(what|which|where|explain|mention|describe|between|following|above)$/i.test(w));
    const inferredTopic = words.slice(0, 2).join(' ') || fallbackTopic;
    return {
      id: `q-${idx + 1}`,
      question: q.endsWith('?') || q.endsWith('.') ? q : `${q}?`,
      topic: inferredTopic.charAt(0).toUpperCase() + inferredTopic.slice(1),
      hint: `Focus on the key concept behind ${inferredTopic.toLowerCase()} and verify with one specific example.`,
    };
  });
}
