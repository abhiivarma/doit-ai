export interface SeparatedQuestionItem {
  id: string;
  order?: number;
  page?: number;
  difficulty?: 'foundation' | 'understanding' | 'application';
  generated?: boolean;
  question: string;
  topic: string;
  hint: string;
}

const ROMAN_VALUES: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
};

function parseOrderKey(line: string, pageHint: number, fallbackIdx: number): [number, number, number] {
  const qMatch = line.match(/\bQ\.?\s*(\d+)/i) ?? line.match(/^\s*(\d+)\s*[\).]/);
  const mainNum = qMatch ? Number(qMatch[1]) : 999;

  const subRoman = line.match(/\(\s*([ivx]{1,4})\s*\)/i);
  const subNumMatch = line.match(/\(\s*(\d+)\s*\)/);
  const subAlpha = line.match(/\(\s*([a-h])\s*\)/i);
  const subNum = subRoman
    ? (ROMAN_VALUES[subRoman[1].toLowerCase()] ?? 50)
    : subNumMatch
      ? Number(subNumMatch[1])
      : subAlpha
        ? subAlpha[1].toLowerCase().charCodeAt(0) - 96
        : 0;

  return [pageHint, mainNum * 100 + subNum, fallbackIdx];
}

export function sortQuestionsInOrder<T extends SeparatedQuestionItem>(items: T[]): T[] {
  return [...items]
    .sort((a, b) => {
      const pageA =
        typeof a.page === 'number' && Number.isFinite(a.page) ? a.page : Number.MAX_SAFE_INTEGER;
      const pageB =
        typeof b.page === 'number' && Number.isFinite(b.page) ? b.page : Number.MAX_SAFE_INTEGER;
      if (pageA !== pageB) return pageA - pageB;

      const ordA =
        typeof a.order === 'number' && Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
      const ordB =
        typeof b.order === 'number' && Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
      if (ordA !== ordB) return ordA - ordB;

      return 0;
    })
    .map((item, idx) => ({
      ...item,
      id: `q-${idx + 1}`,
      order: idx + 1,
    }));
}

/**
 * Strips CBSE/board exam formatting codes like `2/2/3 16 [ ] (ii)`, marks digits, and `OR (b)`.
 */
function stripPaperNoise(text: string): string {
  return text
    .replace(/\b\d+\/\d+\/\d+\b/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\bOR\s*\([a-z0-9]+\)/gi, ' ')
    .replace(/\(\s*[ivxlcdm0-9a-h]+\s*\)/gi, ' ')
    .replace(/\bQ\.?\s*\d+[\).:\s-]*/gi, ' ')
    .replace(/\s+\d+\s*(?=$|[.!?\n])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits raw textbook/question-paper/transcript text into clean, standalone analyzed questions,
 * sorted automatically by page and question sequence.
 */
export function separateQuestionsLocally(
  rawText: string,
  fallbackTopic = 'Study Review'
): SeparatedQuestionItem[] {
  const normalized = rawText
    .replace(/\r/g, '\n')
    .replace(/\s+(?=(?:\[Page\s+\d+\]|\([ivxlcdm]+\)|\(\d+\)|Q\.?\s*\d+[.):]?|\d+\.\s+[A-Z]))/gi, '\n')
    .trim();

  if (!normalized) return [];

  let currentPage = 1;
  const parsed: Array<{ text: string; key: [number, number, number] }> = [];

  const rawLines = normalized.split(/\n+|(?<=\?)\s+(?=[A-Z(])/);
  rawLines.forEach((rawLine, idx) => {
    const pageTag = rawLine.match(/\[Page\s+(\d+)\]/i);
    if (pageTag) {
      currentPage = Number(pageTag[1]) || currentPage;
    }

    const orderKey = parseOrderKey(rawLine, currentPage, idx);
    const cleaned = stripPaperNoise(
      rawLine
        .replace(/\[Page\s+\d+\]/gi, ' ')
        .replace(/^\s*(?:\d+\/\d+\/\d+\s*\d*\s*)?/, '')
        .replace(/^\s*(?:Q\.?\s*\d+[\).:\s-]*|\(\s*[ivxlcdm0-9]+\s*\)\s*|\d+\s*[\).]\s*)/i, '')
        .replace(/^\[\s*\]\s*/, '')
        .replace(/\s+\d+\s*$/, '')
    );

    if (cleaned.length < 12) return;
    const looksLikeQuestion =
      cleaned.includes('?') ||
      /^(what|why|how|when|where|which|who|explain|define|derive|state|mention|compare|describe|calculate|find|prove|write|fill in|distinguish|justify|list)\b/i.test(
        cleaned
      );
    if (looksLikeQuestion) {
      parsed.push({ text: cleaned.slice(0, 320), key: orderKey });
    }
  });

  parsed.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);

  const seen = new Set<string>();
  const ordered: Array<{ q: string; page: number }> = [];
  for (const entry of parsed) {
    const key = entry.text.toLowerCase().slice(0, 80);
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push({ q: entry.text, page: entry.key[0] });
    }
    if (ordered.length >= 12) break;
  }

  return ordered.map(({ q, page }, idx) => {
    const words = q
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3 && !/^(what|which|where|explain|mention|describe|between|following|above)$/i.test(w));
    const inferredTopic = words.slice(0, 2).join(' ') || fallbackTopic;
    return {
      id: `q-${idx + 1}`,
      order: idx + 1,
      page,
      question: q.endsWith('?') || q.endsWith('.') ? q : `${q}?`,
      topic: inferredTopic.charAt(0).toUpperCase() + inferredTopic.slice(1),
      hint: `Focus on the key concept behind ${inferredTopic.toLowerCase()} and verify with one specific example.`,
    };
  });
}

/**
 * Generates fresh, original conceptual practice questions strictly in document/page order
 * WITHOUT copying question-paper wording verbatim — works even when notes contain zero questions.
 */
export function craftOrderedAiStyleQuestionsLocally(
  rawText: string,
  fallbackTopic = 'Study Mastery',
  maxCount = 6
): SeparatedQuestionItem[] {
  const cleanedText = rawText.replace(/\r/g, '\n').trim();
  if (!cleanedText) return [];

  // Split by explicit [Page N] headers if present, otherwise by lines/sentences in sequential order
  const sections: Array<{ page: number; body: string }> = [];
  const pageMatches = [...cleanedText.matchAll(/\[Page\s+(\d+)\]/gi)];
  if (pageMatches.length > 0) {
    pageMatches.forEach((m, i) => {
      const pageNum = Number(m[1]) || i + 1;
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < pageMatches.length ? (pageMatches[i + 1].index ?? cleanedText.length) : cleanedText.length;
      const body = stripPaperNoise(cleanedText.slice(start, end));
      if (body.length >= 20) sections.push({ page: pageNum, body });
    });
    sections.sort((a, b) => a.page - b.page);
  } else {
    const blocks = cleanedText
      .split(/\n+|(?<=[.!?])\s+/)
      .map(stripPaperNoise)
      .filter((s) => s.length >= 20);
    blocks.forEach((b, i) => sections.push({ page: Math.floor(i / 2) + 1, body: b }));
  }

  const results: SeparatedQuestionItem[] = [];
  const usedTopics = new Set<string>();
  const templates: Array<{
    diff: SeparatedQuestionItem['difficulty'];
    make: (topic: string, page: number) => string;
  }> = [
    {
      diff: 'foundation',
      make: (topic, page) =>
        `In your own words, what is the core idea of ${topic} covered around page ${page}?`,
    },
    {
      diff: 'understanding',
      make: (topic) =>
        `Explain why ${topic} behaves the way it does, and illustrate it with one clear example.`,
    },
    {
      diff: 'application',
      make: (topic) =>
        `How would you apply the key principle of ${topic} to solve a fresh practice problem step by step?`,
    },
  ];

  for (const sec of sections) {
    const keywords = sec.body
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter(
        (w) =>
          w.length >= 3 &&
          !/^(will|would|could|should|with|from|this|that|their|there|they|what|which|where|when|whose|whom|explain|mention|describe|between|following|above|question|extract|complete|appropriate|option|given|brackets|basis|lines|page|study|chapter|answer|confusion|newcomer|distinguishing|characteristics|characteristic|reading|measures|measure)$/i.test(
            w
          )
      );
    const topicPhrase = keywords.slice(0, 3).join(' ') || fallbackTopic;
    const topicKey = topicPhrase.toLowerCase();
    if (usedTopics.has(topicKey)) continue;
    usedTopics.add(topicKey);

    const idx = results.length;
    const tpl = templates[idx % templates.length];
    results.push({
      id: `q-${idx + 1}`,
      order: idx + 1,
      page: sec.page,
      difficulty: tpl.diff,
      generated: true,
      topic: topicPhrase.charAt(0).toUpperCase() + topicPhrase.slice(1),
      question: tpl.make(topicPhrase, sec.page),
      hint: `Connect the key definition and one concrete example from ${topicPhrase}.`,
    });

    if (results.length >= maxCount) break;
  }

  if (results.length === 0) {
    return [
      {
        id: 'q-1',
        order: 1,
        page: 1,
        difficulty: 'foundation',
        generated: true,
        topic: fallbackTopic,
        question: `Summarize the core principle in ${fallbackTopic} and walk through one simple example.`,
        hint: 'State the main definition first, then explain how it works.',
      },
    ];
  }

  return sortQuestionsInOrder(results);
}
