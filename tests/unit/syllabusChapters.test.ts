import { describe, expect, it } from 'vitest';
import {
  buildExamStudySchedule,
  parseAndSortChapters,
} from '@/features/learning/syllabusChapters';

describe('Syllabus Chapter Sorting & Exam Date Timing Planner', () => {
  it('sorts uploaded book lessons strictly in ascending Chapter order even when pasted out of order', () => {
    const raw = `
Chapter 4: Coordination Compounds — ligands and Werner theory
Unit 2: Chemical Kinetics — rate law and half-life
Chapter 1: Solutions — Raoult law and molarity
Chapter 3: Electrochemistry — Nernst equation
    `.trim();

    const parsed = parseAndSortChapters(raw, 'Class 12 Chemistry');
    expect(parsed.map((c) => c.orderNumber)).toEqual([1, 2, 3, 4]);
    expect(parsed[0].title).toContain('Solutions');
    expect(parsed[1].title).toContain('Chemical Kinetics');
    expect(parsed[2].title).toContain('Electrochemistry');
    expect(parsed[3].title).toContain('Coordination Compounds');
  });

  it('parses spoken continuous syllabus transcripts into ordered selectable chapters', () => {
    const spoken = 'chapter 2 equilibrium constants chapter 1 thermodynamics first law chapter 3 redox reactions';
    const parsed = parseAndSortChapters(spoken);
    expect(parsed.map((c) => c.orderNumber)).toEqual([1, 2, 3]);
    expect(parsed.every((c) => c.defaultSelected)).toBe(true);
  });

  it('builds a timed schedule for ONLY ticked chapters with revision buffer before the exam date', () => {
    const chapters = parseAndSortChapters(`
Chapter 1: Sets — operations and Venn diagrams
Chapter 2: Relations — functions and domain
Chapter 3: Trigonometry — identities and equations
    `);
    // User only ticks Chapter 1 and Chapter 3
    const selectedOnly = chapters.filter((c) => c.orderNumber === 1 || c.orderNumber === 3);

    const fixedNow = new Date(2026, 11, 25, 10, 0, 0).getTime(); // Dec 25, 2026
    const plan = buildExamStudySchedule({
      selectedChapters: selectedOnly,
      examDateIso: '2026-12-30', // 5 days later -> 4 study days + 1 revision day
      dailyMinutes: 60,
      nowMs: fixedNow,
    });

    expect(plan.daysUntilExam).toBe(5);
    expect(plan.revisionDaysCount).toBe(1);
    const scheduledTitles = plan.days.flatMap((d) => d.items.map((i) => i.title));
    expect(scheduledTitles.some((t) => t.includes('Sets'))).toBe(true);
    expect(scheduledTitles.some((t) => t.includes('Trigonometry'))).toBe(true);
    expect(scheduledTitles.some((t) => t.includes('Relations'))).toBe(false);
    expect(plan.days.some((d) => d.isRevisionDay)).toBe(true);
    expect(plan.days[0].items[0].timingLabel).toMatch(/PM|AM/);
  });

  it('parses OCR markdown tables and skips document header noise without dropping real topics', () => {
    const ocrMarkdown = `
## Physics Syllabus
| S.No | Chapter Name | Key Topics | Marks |
| --- | --- | --- | --- |
| 2 | Current Electricity | Ohm law and Kirchhoff rules | 8 |
| 1 | Electrostatics | Coulomb law and Gauss theorem | 8 |
| 3 | Magnetic Effects | Biot-Savart law and Lorentz force | 8 |
    `.trim();

    const parsed = parseAndSortChapters(ocrMarkdown, 'Physics');
    expect(parsed.map((c) => c.orderNumber)).toEqual([1, 2, 3]);
    expect(parsed[0].title).toContain('Electrostatics');
    expect(parsed[1].title).toContain('Current Electricity');
    expect(parsed[2].title).toContain('Magnetic Effects');
    expect(parsed.some((c) => /solutions|chemical kinetics|chapter name/i.test(c.title))).toBe(false);
  });

  it('ignores advisory exam-pattern footer prose after numbered chapters in OCR screenshots', () => {
    const screenshotOcr = `
According to the AP Inter 2nd year Maths syllabus, students should follow the prescribed Mathematics II syllabus.
1. Relations and Functions
2. Matrices
13. Probability
They can also use the AP Inter 2nd Year Maths Model Paper 2026-27 after completing the relevant chapters.
AP Inter 2nd Year Maths Exam Pattern 2026-27
    `.trim();

    const parsed = parseAndSortChapters(screenshotOcr, 'AP Inter 2nd Year Maths');
    expect(parsed.map((c) => c.orderNumber)).toEqual([1, 2, 13]);
    expect(parsed[2].title).toBe('Probability');
    expect(parsed[2].summary).not.toContain('Exam Pattern');
  });
});
