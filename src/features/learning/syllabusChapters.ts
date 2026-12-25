export interface ParsedSyllabusChapter {
  id: string;
  orderNumber: number;
  label: string;
  title: string;
  summary: string;
  estimatedMinutes: number;
  page?: number;
  defaultSelected: boolean;
}

export interface ExamScheduleItem {
  chapterId: string;
  chapterLabel: string;
  title: string;
  minutes: number;
  timingLabel: string;
}

export interface ExamScheduleDay {
  dayIndex: number;
  dateIso: string;
  dateLabel: string;
  isRevisionDay: boolean;
  totalMinutes: number;
  items: ExamScheduleItem[];
}

export interface ExamStudyPlanResult {
  daysUntilExam: number;
  studyDaysCount: number;
  revisionDaysCount: number;
  totalSelectedMinutes: number;
  dailyBudgetMinutes: number;
  recommendedDailyMinutes: number;
  paceNote: string;
  days: ExamScheduleDay[];
}

export const CLASS_LEVEL_OPTIONS = [
  'Class 9',
  'Class 10 Board',
  'Class 11 / Inter 1st Year',
  'Class 12 / Inter 2nd Year',
  'B.Tech / Undergraduate',
  'JEE / NEET / Competitive',
] as const;

const ROMAN_MAP: Record<string, number> = {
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
  xi: 11,
  xii: 12,
  xiii: 13,
  xiv: 14,
  xv: 15,
  xvi: 16,
  xvii: 17,
  xviii: 18,
  xix: 19,
  xx: 20,
};

const WORD_NUM_MAP: Record<string, number> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  five: 5,
  fifth: 5,
  six: 6,
  sixth: 6,
  seven: 7,
  seventh: 7,
  eight: 8,
  eighth: 8,
  nine: 9,
  ninth: 9,
  ten: 10,
  tenth: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

function parseOrderToken(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/[.:)\]-]+$/g, '');
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number(clean);
    return n > 0 && n <= 200 ? n : null;
  }
  if (clean in ROMAN_MAP) return ROMAN_MAP[clean];
  if (clean in WORD_NUM_MAP) return WORD_NUM_MAP[clean];
  return null;
}

export function getSampleSyllabusForClass(classLevel: string): string {
  const lower = classLevel.toLowerCase();
  if (lower.includes('10')) {
    return [
      'Chapter 3: Metals and Non-Metals — reactivity series, ionic bonding, corrosion',
      'Chapter 1: Chemical Reactions and Equations — balancing equations, redox reactions',
      'Chapter 2: Acids, Bases and Salts — pH scale, indicators, Plaster of Paris',
      'Chapter 4: Carbon and its Compounds — homologous series, ethanol, ethanoic acid',
      'Chapter 5: Life Processes — nutrition, respiration, human transport and excretion',
    ].join('\n');
  }
  if (lower.includes('b.tech') || lower.includes('undergraduate')) {
    return [
      'Module 2: Trees and Balanced BSTs — traversals, AVL rotations, height analysis',
      'Module 1: Asymptotic Complexity and Linear Structures — Big-O, stacks, queues',
      'Module 3: Graph Algorithms — BFS, DFS, Dijkstra shortest path, minimum spanning tree',
      'Module 4: Dynamic Programming — memoization, tabulation, knapsack and LCS',
    ].join('\n');
  }
  return [
    'Chapter 3: Electrochemistry — Nernst equation, conductance, galvanic cells',
    'Chapter 1: Solutions — Raoult law, molarity, colligative properties, osmotic pressure',
    'Chapter 2: Chemical Kinetics — rate law, order, integrated first-order half-life',
    'Chapter 4: Coordination Compounds — Werner theory, ligands, IUPAC naming, CFT',
    'Chapter 5: Biomolecules — carbohydrates, proteins, nucleic acids and enzymes',
  ].join('\n');
}

function splitSpokenInlineChapters(text: string): string[] {
  // Support spoken/continuous transcripts like "chapter 1 thermodynamics chapter 2 equilibrium..."
  const normalized = text.replace(/\r\n/g, '\n').trim();
  const inlineMatches = normalized.match(/\b(?:chapter|unit|lesson|module|ch)\s+(?:\d+|[ivx]+)\b/gi);
  if (inlineMatches && inlineMatches.length >= 2 && normalized.split('\n').length <= 2) {
    return normalized
      .split(/(?=\b(?:chapter|unit|lesson|module|ch)\s+(?:\d+|[ivx]+)\b)/gi)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function normalizeOcrSyllabusLine(rawLine: string): string {
  // Ignore markdown table separator bars like | --- | --- |
  if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(rawLine)) return '';
  let line = rawLine.replace(/^\[Page\s+\d+\]\s*/i, '').replace(/^#+\s*/, '').trim();
  // Convert markdown table rows "| 1 | Thermodynamics | Heat, enthalpy | 10 |" -> "1. Thermodynamics — Heat, enthalpy"
  if (line.includes('|')) {
    const cells = line
      .split('|')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    if (cells.length === 0) return '';
    // Filter out header rows like | S.No | Chapter | Marks |
    const joinedHeader = cells.join(' ').toLowerCase();
    if (/^(?:s\.?\s*no\.?|sl\.?\s*no\.?|unit|chapter|module|sno)\b.*\b(?:name|title|topic|syllabus|marks|hours|periods)\b/.test(joinedHeader)) {
      return '';
    }
    if (cells.length >= 2 && /^(?:\d+|[ivx]+)$/i.test(cells[0])) {
      const contentCells = cells.slice(1).filter((c) => !/^\d{1,3}$/.test(c));
      line = `${cells[0]}. ${contentCells.join(' — ')}`;
    } else {
      line = cells.filter((c) => !/^\d{1,3}$/.test(c)).join(' — ');
    }
  }
  // Ignore standalone generic OCR document labels without topic substance
  if (
    /^(?:syllabus|table of contents|contents|index|course curriculum|curriculum|class\s*\d+|page\s*\d+|subject|subjects?)$/i.test(
      line
    )
  ) {
    return '';
  }
  return line.trim();
}

/**
 * Extracts all chapters/lessons from uploaded book text or spoken syllabus notes,
 * strictly sorting them into ascending textbook/lesson order (Chapter 1 -> 2 -> 3 -> ...).
 */
export function parseAndSortChapters(rawText: string, fallbackLabel = 'Core Syllabus'): ParsedSyllabusChapter[] {
  const rawLines = splitSpokenInlineChapters(rawText);
  if (rawLines.length === 0) {
    return [
      {
        id: 'chap-1',
        orderNumber: 1,
        label: 'Chapter 1',
        title: `${fallbackLabel}: Core Concepts`,
        summary: 'Primary definitions, principles, and practice questions.',
        estimatedMinutes: 30,
        page: 1,
        defaultSelected: true,
      },
    ];
  }

  let currentPage = 1;
  const buckets = new Map<
    number,
    { orderNumber: number; unitWord: string; title: string; details: string[]; page: number }
  >();
  const unnumbered: Array<{ title: string; details: string[]; page: number }> = [];

  for (const line of rawLines) {
    const pageTag = line.match(/^\[Page\s+(\d+)\]/i);
    if (pageTag) {
      currentPage = Math.max(1, Number(pageTag[1]));
    }

    const cleanLine = normalizeOcrSyllabusLine(line);
    if (!cleanLine || cleanLine.length < 3) continue;

    // Match explicit headings: "Chapter 2: Kinematics - equations" or "Unit IV. Bonding" or "1) Sets"
    const explicitMatch = cleanLine.match(
      /^(Chapter|Ch\.?|Unit|Lesson|Module|Part|Topic|Section)\s*[-:.]?\s*(\d+|[ivx]+|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth)\b[\s:—\-.)]*(.+)$/i
    );
    const numberedMatch = !explicitMatch
      ? cleanLine.match(/^(\d{1,2})\s*[.)\-:]\s+(.+)$/)
      : null;

    if (explicitMatch) {
      const unitWord = /unit/i.test(explicitMatch[1])
        ? 'Unit'
        : /lesson/i.test(explicitMatch[1])
          ? 'Lesson'
          : /module/i.test(explicitMatch[1])
            ? 'Module'
            : /topic/i.test(explicitMatch[1])
              ? 'Topic'
              : 'Chapter';
      const ord = parseOrderToken(explicitMatch[2]);
      const restText = explicitMatch[3].trim();
      const [rawTitle, ...detailParts] = restText.split(/\s+[—–-]\s+|\s*:\s+/);
      const title = (rawTitle || restText).trim().slice(0, 96);
      const detail = detailParts.join(' — ').trim();

      if (ord !== null && title.length >= 2) {
        const existing = buckets.get(ord);
        if (!existing) {
          buckets.set(ord, {
            orderNumber: ord,
            unitWord,
            title,
            details: detail ? [detail] : [],
            page: currentPage,
          });
        } else {
          if (detail) existing.details.push(detail);
          else if (title.toLowerCase() !== existing.title.toLowerCase()) existing.details.push(title);
        }
        continue;
      }
    }

    if (numberedMatch) {
      const ord = Number(numberedMatch[1]);
      const restText = numberedMatch[2].trim();
      const [rawTitle, ...detailParts] = restText.split(/\s+[—–-]\s+|\s*:\s+/);
      const title = (rawTitle || restText).trim().slice(0, 96);
      const detail = detailParts.join(' — ').trim();
      if (ord > 0 && ord <= 60 && title.length >= 2) {
        const existing = buckets.get(ord);
        if (!existing) {
          buckets.set(ord, {
            orderNumber: ord,
            unitWord: 'Chapter',
            title,
            details: detail ? [detail] : [],
            page: currentPage,
          });
        } else if (detail) {
          existing.details.push(detail);
        }
        continue;
      }
    }

    // Sub-bullet under previous chapter or standalone unnumbered topic
    const bulletClean = cleanLine.replace(/^[-•*]\s*/, '').trim();
    const isAdvisoryProse =
      /\b(?:model paper|exam pattern|students should|follow the prescribed|they can also use|identify areas requiring|evaluating their understanding|verify the applicable)\b/i.test(
        bulletClean
      );
    if (isAdvisoryProse && buckets.size > 0) {
      continue;
    }
    if (buckets.size > 0 && bulletClean.length > 0 && bulletClean.length <= 160) {
      const keys = Array.from(buckets.keys());
      const latest = buckets.get(keys[keys.length - 1]);
      if (latest && latest.details.length < 3) {
        latest.details.push(bulletClean);
        continue;
      }
    }

    const parts = bulletClean
      .split(/[;]/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    for (const part of parts) {
      const [t, ...rest] = part.split(/\s+[—–-]\s+|\s*:\s+/);
      unnumbered.push({
        title: (t || part).trim().slice(0, 96),
        details: rest.length > 0 ? [rest.join(' — ').trim()] : [],
        page: currentPage,
      });
    }
  }

  // Combine strictly sorted numbered chapters first, then any remaining unnumbered items sequentially
  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.orderNumber - b.orderNumber);
  const result: ParsedSyllabusChapter[] = sortedBuckets.map((b) => {
    const summaryText =
      b.details.join(' • ').trim() || `Core concepts, worked examples, and recall checks for ${b.title}.`;
    const estMins = Math.min(60, Math.max(20, 25 + b.details.length * 10));
    return {
      id: `chap-${b.orderNumber}`,
      orderNumber: b.orderNumber,
      label: `${b.unitWord} ${b.orderNumber}`,
      title: b.title,
      summary: summaryText.slice(0, 180),
      estimatedMinutes: estMins,
      page: b.page,
      defaultSelected: true,
    };
  });

  if (result.length === 0) {
    return unnumbered.slice(0, 24).map((u, idx) => ({
      id: `chap-${idx + 1}`,
      orderNumber: idx + 1,
      label: `Chapter ${idx + 1}`,
      title: u.title,
      summary:
        u.details.join(' • ').trim() || `Key ideas, worked steps, and self-test for ${u.title}.`,
      estimatedMinutes: 30,
      page: u.page,
      defaultSelected: true,
    }));
  }

  // Append unnumbered extra topics after numbered chapters only if numbered list is short
  const baseCount = result[result.length - 1].orderNumber;
  if (unnumbered.length > 0 && result.length <= 2) {
    unnumbered.slice(0, 12).forEach((u, idx) => {
      const ord = baseCount + idx + 1;
      result.push({
        id: `chap-${ord}`,
        orderNumber: ord,
        label: `Chapter ${ord}`,
        title: u.title,
        summary: u.details.join(' • ').trim() || `Practice concepts for ${u.title}.`,
        estimatedMinutes: 25,
        page: u.page,
        defaultSelected: true,
      });
    });
  }

  return result;
}

function formatDayLabel(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatTimingWindow(startOffsetMin: number, durationMin: number): string {
  const fmt = (totalMins: number) => {
    const mins = ((totalMins % (24 * 60)) + 24 * 60) % (24 * 60);
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  };
  // Default study window starts at 6:00 PM (18:00)
  const base = 18 * 60 + startOffsetMin;
  return `${fmt(base)} – ${fmt(base + durationMin)}`;
}

/**
 * Schedules ONLY the ticked/selected chapters strictly in order before the chosen exam date,
 * preserving final revision buffer days and calculating daily pacing & timing slots.
 */
export function buildExamStudySchedule(params: {
  selectedChapters: ParsedSyllabusChapter[];
  examDateIso: string;
  dailyMinutes: number;
  nowMs?: number;
}): ExamStudyPlanResult {
  const sortedChapters = [...params.selectedChapters].sort((a, b) => a.orderNumber - b.orderNumber);
  const dailyBudgetMinutes = Math.max(20, Math.min(360, Math.round(params.dailyMinutes || 60)));
  const now = params.nowMs ? new Date(params.nowMs) : new Date();
  const startMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  let daysUntilExam = 7;
  if (params.examDateIso) {
    const [yy, mm, dd] = params.examDateIso.split('-').map(Number);
    if (yy && mm && dd) {
      const targetMidnight = new Date(yy, mm - 1, dd).getTime();
      const diffDays = Math.ceil((targetMidnight - startMidnight) / 86_400_000);
      daysUntilExam = Math.max(1, Math.min(180, diffDays));
    }
  }

  const totalSelectedMinutes = sortedChapters.reduce((sum, c) => sum + c.estimatedMinutes, 0);
  const revisionDaysCount =
    daysUntilExam >= 10 ? 2 : daysUntilExam >= 4 ? 1 : 0;
  const studyDaysCount = Math.max(1, daysUntilExam - revisionDaysCount);
  const recommendedDailyMinutes = Math.max(
    dailyBudgetMinutes,
    Math.ceil(totalSelectedMinutes / studyDaysCount)
  );

  // Build study days cleanly around adjusted pacing so every chapter finishes before revision days
  const targetPerDay = Math.max(dailyBudgetMinutes, Math.ceil(totalSelectedMinutes / studyDaysCount));
  const days: ExamScheduleDay[] = [];
  for (let i = 0; i < daysUntilExam; i += 1) {
    const dayDate = new Date(startMidnight + i * 86_400_000);
    const yyyy = dayDate.getFullYear();
    const mm = String(dayDate.getMonth() + 1).padStart(2, '0');
    const dd = String(dayDate.getDate()).padStart(2, '0');
    const isRevision = i >= studyDaysCount;
    days.push({
      dayIndex: i + 1,
      dateIso: `${yyyy}-${mm}-${dd}`,
      dateLabel: formatDayLabel(dayDate),
      isRevisionDay: isRevision,
      totalMinutes: 0,
      items: [],
    });
  }

  let dayCursor = 0;
  let offsetInDay = 0;

  for (const ch of sortedChapters) {
    if (
      days[dayCursor].totalMinutes > 0 &&
      days[dayCursor].totalMinutes + ch.estimatedMinutes > targetPerDay + 10 &&
      dayCursor < studyDaysCount - 1
    ) {
      dayCursor += 1;
      offsetInDay = 0;
    }

    const day = days[dayCursor];
    day.items.push({
      chapterId: ch.id,
      chapterLabel: ch.label,
      title: ch.title,
      minutes: ch.estimatedMinutes,
      timingLabel: formatTimingWindow(offsetInDay, ch.estimatedMinutes),
    });
    day.totalMinutes += ch.estimatedMinutes;
    offsetInDay += ch.estimatedMinutes + 5;
  }

  // Populate revision days cleanly so exam eve feels calm and structured
  const coveredList = sortedChapters.map((c) => c.label).slice(0, 4).join(', ');
  for (let i = studyDaysCount; i < days.length; i += 1) {
    const day = days[i];
    const revMins = Math.min(dailyBudgetMinutes, 45);
    day.items.push({
      chapterId: `rev-${i + 1}`,
      chapterLabel: 'Revision',
      title:
        i === days.length - 1
          ? `Final Mock Recall & Formula Sweep (${coveredList || 'All Selected Chapters'})`
          : `Active Recall Review (${coveredList || 'Selected Chapters'})`,
      minutes: revMins,
      timingLabel: formatTimingWindow(0, revMins),
    });
    day.totalMinutes = revMins;
  }

  const paceNote =
    recommendedDailyMinutes > dailyBudgetMinutes
      ? `${sortedChapters.length} chapter(s) across ${studyDaysCount} study day(s) need ~${recommendedDailyMinutes}m/day (plus ${revisionDaysCount} revision day(s)) to finish comfortably before exam day.`
      : `Balanced pace: ${sortedChapters.length} chapter(s) fit cleanly inside ${dailyBudgetMinutes}m/day across ${studyDaysCount} study day(s)${revisionDaysCount > 0 ? ` with ${revisionDaysCount} revision buffer day(s)` : ''}.`;

  return {
    daysUntilExam,
    studyDaysCount,
    revisionDaysCount,
    totalSelectedMinutes,
    dailyBudgetMinutes,
    recommendedDailyMinutes,
    paceNote,
    days: days.filter((d) => d.items.length > 0),
  };
}
