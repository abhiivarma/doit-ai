import zlib from 'node:zlib';
import { describe, it, expect, beforeEach } from 'vitest';
import { budgetGuard } from '@/lib/server/budget';
import { extractSarvamPagesFromZip } from '@/lib/server/docAiZip';
import { validateServerBufferSignature } from '@/lib/server/files';
import { sealQuestionRubric, unsealQuestionRubric } from '@/lib/server/rubricSeal';
import { CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { GET as getCapabilities } from '@/app/api/capabilities/route';
import { POST as postGrade } from '@/app/api/grade/route';
import { POST as postQuiz } from '@/app/api/quiz/route';
import { POST as postTeach } from '@/app/api/teach/route';

describe('Sarvam Budget Guard, Sealed Rubrics & API Contracts', () => {
  beforeEach(() => {
    budgetGuard.resetForTests();
    delete process.env.SARVAM_API_KEY;
    process.env.AI_ENABLED = 'false';
    process.env.AI_FREE_CREDIT_LIMIT_INR = '0';
  });

  it('enforces ₹0 budget guard and denies upstream reservations when disabled or out of credits', () => {
    const est = budgetGuard.estimateUpperBoundInr('chat', { inputChars: 1200, maxOutputTokens: 500 });
    expect(est).toBeGreaterThan(0);

    const denied = budgetGuard.tryReserve('r1', est);
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('AI_DISABLED');
  });

  it('seals and unseals question rubrics securely without exposing criteria to clients', async () => {
    const q = CHEMISTRY_QUESTIONS['task-ck-02'];
    const token = sealQuestionRubric(q);
    expect(token).not.toContain('ln(2)/k');

    const unsealed = unsealQuestionRubric(token);
    expect(unsealed?.id).toBe(q.id);
    expect(unsealed?.rubric).toHaveLength(2);

    // Tampered signature must fail
    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(unsealQuestionRubric(tampered)).toBeNull();
  });

  it('exposes safe capability flags without secrets and supports Practice Demo quiz/grade', async () => {
    const capRes = await getCapabilities();
    const capJson = (await capRes.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(capJson.ok).toBe(true);
    expect(JSON.stringify(capJson)).not.toContain('SARVAM_API_KEY');
    expect(capJson.data.mode).toBe('practice_demo');

    const quizRes = await postQuiz(
      new Request('http://localhost:3000/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: 'task-ck-02',
          objective: 'Derive half-life',
          chunks: [{ sourceId: 'CK-01', page: 1, excerpt: 'At half the initial concentration, t½ = ln(2)/k.' }],
        }),
      })
    );
    const quizJson = (await quizRes.json()) as {
      ok: boolean;
      data: { questionId: string; sealedRubricToken: string };
    };
    expect(quizJson.ok).toBe(true);

    const gradeRes = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: quizJson.data.questionId,
          taskId: 'task-ck-02',
          answer: 'It stays the same',
          attemptKey: 'att-1',
          sealedRubricToken: quizJson.data.sealedRubricToken,
        }),
      })
    );
    const gradeJson = (await gradeRes.json()) as {
      ok: boolean;
      data: { feedback: { totalEarned: number; totalMax: number; followUp: string } };
    };
    expect(gradeJson.ok).toBe(true);
    expect(gradeJson.data.feedback.totalEarned).toBe(1);
    expect(gradeJson.data.feedback.totalMax).toBe(2);
    expect(gradeJson.data.feedback.followUp).toBe('Which equation explains that?');
  });

  it('extracts sorted Sarvam Doc AI pages from streaming data-descriptor ZIP archives and validates DOCX/TIFF signatures', () => {
    // Build a synthetic ZIP matching Sarvam's streaming ZIP flags=8 (compSize=0 in local header)
    const jsonPayload = Buffer.from(
      JSON.stringify({
        page_num: 1,
        blocks: [
          { reading_order: 2, text: 'Second paragraph in reading order.' },
          { reading_order: 1, text: 'First heading in reading order.' },
        ],
      }),
      'utf8'
    );
    const compData = zlib.deflateRawSync(jsonPayload);
    const entryName = Buffer.from('doc.pdf/metadata/page_001.json', 'utf8');

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0008, 6); // Streaming data descriptor flag
    localHdr.writeUInt16LE(8, 8); // Deflate
    localHdr.writeUInt32LE(0, 18); // compSize=0 in local header!
    localHdr.writeUInt16LE(entryName.length, 26);

    const cdHdr = Buffer.alloc(46);
    cdHdr.writeUInt32LE(0x02014b50, 0);
    cdHdr.writeUInt16LE(20, 4);
    cdHdr.writeUInt16LE(20, 6);
    cdHdr.writeUInt16LE(0x0008, 8);
    cdHdr.writeUInt16LE(8, 10);
    cdHdr.writeUInt32LE(compData.length, 20);
    cdHdr.writeUInt32LE(jsonPayload.length, 24);
    cdHdr.writeUInt16LE(entryName.length, 28);
    cdHdr.writeUInt32LE(0, 42); // localHeaderOffset

    const cdOffset = localHdr.length + entryName.length + compData.length;
    const cdSize = cdHdr.length + entryName.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const zipBuf = Buffer.concat([localHdr, entryName, compData, cdHdr, entryName, eocd]);
    const pages = extractSarvamPagesFromZip(zipBuf);
    expect(pages).toHaveLength(1);
    expect(pages[0].page).toBe(1);
    expect(pages[0].text).toBe('First heading in reading order.\nSecond paragraph in reading order.');

    // Validate DOCX & TIFF signatures
    const docxSig = validateServerBufferSignature(
      Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'notes.docx'
    );
    expect(docxSig).toEqual({ valid: true, kind: 'docx' });

    const tiffSig = validateServerBufferSignature(Buffer.from([0x49, 0x49, 0x2a, 0x00]), 'image/tiff', 'scan.tif');
    expect(tiffSig).toEqual({ valid: true, kind: 'tiff' });
  });

  it('handles direct conversational Voice Call turns without forcing check-question wrappers', async () => {
    const res = await postTeach(
      new Request('http://localhost:3000/api/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Yeah I get that part, keep going!',
          topicTitle: 'First-order half-life',
          language: 'en-IN',
          callMode: true,
          conversationHistory: [{ role: 'miko', text: 'First-order decay keeps half-life constant.' }],
          chunks: [{ sourceId: 'CK-01', page: 1, excerpt: 'Half-life t½ = ln(2)/k for first-order decay.' }],
        }),
      })
    );
    const json = (await res.json()) as {
      ok: boolean;
      data: { explanation: string; checkQuestion: string };
    };
    expect(json.ok).toBe(true);
    expect(json.data.explanation.length).toBeGreaterThan(10);
    expect(json.data.checkQuestion).toBe('');
  });
});
