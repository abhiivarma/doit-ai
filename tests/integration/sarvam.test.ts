import zlib from 'node:zlib';
import { describe, it, expect, beforeEach } from 'vitest';
import { budgetGuard } from '@/lib/server/budget';
import { extractSarvamPagesFromZip } from '@/lib/server/docAiZip';
import { validateServerBufferSignature } from '@/lib/server/files';
import { apiFailure, verifySameOrigin } from '@/lib/server/limits';
import { sealQuestionRubric, unsealQuestionRubric } from '@/lib/server/rubricSeal';
import { extractJsonBlock } from '@/lib/server/sarvam';
import { CHEMISTRY_QUESTIONS } from '@/fixtures/chemistry';
import { GET as getCapabilities } from '@/app/api/capabilities/route';
import { POST as postGrade } from '@/app/api/grade/route';
import { POST as postQuiz } from '@/app/api/quiz/route';
import { POST as postStt } from '@/app/api/speech/stt/route';
import { POST as postTeach } from '@/app/api/teach/route';
import { POST as postTranslate } from '@/app/api/translate/route';
import { getMikoGreeting } from '@/features/miko/phrases';
import { SARVAM_STUDY_LANGUAGES } from '@/lib/i18n/languages';

describe('Sarvam Budget Guard, Sealed Rubrics & API Contracts', () => {
  beforeEach(() => {
    budgetGuard.resetForTests();
    delete process.env.SARVAM_API_KEY;
    process.env.AI_ENABLED = 'false';
    process.env.AI_FREE_CREDIT_LIMIT_INR = '0';
  });

  it('enforces ₹0 budget guard, prevents reservation leaks, and denies upstream reservations when disabled or out of credits', () => {
    const est = budgetGuard.estimateUpperBoundInr('chat', { inputChars: 1200, maxOutputTokens: 500 });
    expect(est).toBeGreaterThan(0);

    const denied = budgetGuard.tryReserve('r1', est);
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('AI_DISABLED');

    process.env.AI_ENABLED = 'true';
    process.env.SARVAM_API_KEY = 'test-key-123456';
    process.env.AI_FREE_CREDIT_LIMIT_INR = '10';
    expect(budgetGuard.tryReserve('dup', 2).allowed).toBe(true);
    expect(budgetGuard.tryReserve('dup', 3).allowed).toBe(true);
    expect(budgetGuard.getSnapshot().reservedInr).toBe(3);
    budgetGuard.release('dup');
    budgetGuard.release('dup');
    expect(budgetGuard.getSnapshot().reservedInr).toBe(0);
  });

  it('seals and unseals question rubrics with AES-256-GCM encryption and rejects tampered tokens', async () => {
    const q = CHEMISTRY_QUESTIONS['task-ck-02'];
    const token = sealQuestionRubric(q);
    expect(token.startsWith('v2.')).toBe(true);
    expect(token).not.toContain('ln(2)/k');
    for (const part of token.split('.').slice(1)) {
      const decodedPart = Buffer.from(part, 'base64url').toString('utf8');
      expect(decodedPart).not.toContain('ln(2)/k');
      expect(decodedPart).not.toContain(q.id);
    }

    const unsealed = unsealQuestionRubric(token);
    expect(unsealed?.id).toBe(q.id);
    expect(unsealed?.kind).toBe(q.kind);
    expect(unsealed?.rubric).toHaveLength(2);

    // Tampered ciphertext/tag must fail
    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(unsealQuestionRubric(tampered)).toBeNull();

    // /api/grade must reject tampered or mismatched tokens instead of falling back to fixtureQ
    const badTokenRes = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: q.id,
          taskId: q.taskId,
          answer: 'It stays the same',
          attemptKey: 'att-tamper',
          sealedRubricToken: tampered,
        }),
      })
    );
    expect(badTokenRes.status).toBe(403);

    const mismatchTokenRes = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: 'OTHER-Q',
          taskId: q.taskId,
          answer: 'It stays the same',
          attemptKey: 'att-mismatch',
          sealedRubricToken: token,
        }),
      })
    );
    expect(mismatchTokenRes.status).toBe(403);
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

    // Even when live Sarvam AI is enabled, authored CK-01-Q1 partial hit preserves 1/2 + exact follow-up
    process.env.AI_ENABLED = 'true';
    process.env.SARVAM_API_KEY = 'test-key-123456';
    process.env.AI_FREE_CREDIT_LIMIT_INR = '10';
    const liveFixtureGradeRes = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: quizJson.data.questionId,
          taskId: 'task-ck-02',
          answer: 'It stays the same',
          attemptKey: 'att-1-live',
          sealedRubricToken: quizJson.data.sealedRubricToken,
        }),
      })
    );
    const liveFixtureGradeJson = (await liveFixtureGradeRes.json()) as {
      ok: boolean;
      data: { feedback: { totalEarned: number; totalMax: number; followUp: string } };
    };
    expect(liveFixtureGradeJson.ok).toBe(true);
    expect(liveFixtureGradeJson.data.feedback.totalEarned).toBe(1);
    expect(liveFixtureGradeJson.data.feedback.totalMax).toBe(2);
    expect(liveFixtureGradeJson.data.feedback.followUp).toBe('Which equation explains that?');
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

  it('exposes all 7 Sarvam AI products and validates all 10 Indian languages across translate & phrases', async () => {
    const capRes = await getCapabilities();
    const capJson = (await capRes.json()) as {
      ok: boolean;
      data: { sarvamProducts: string[]; supportedLanguages: string[] };
    };
    expect(capJson.ok).toBe(true);
    expect(capJson.data.sarvamProducts).toEqual(
      expect.arrayContaining([
        'sarvam-105b',
        'saaras:v4',
        'bulbul:v3',
        'doc-ai:v1',
        'mayura:v1',
        'transliterate',
        'text-lid',
      ])
    );

    const tenIndianLangs = ['hi-IN', 'te-IN', 'ta-IN', 'kn-IN', 'ml-IN', 'bn-IN', 'gu-IN', 'mr-IN', 'pa-IN', 'od-IN'] as const;
    for (const lang of tenIndianLangs) {
      expect(SARVAM_STUDY_LANGUAGES).toContain(lang);
      const phrase = getMikoGreeting({ language: lang, coachingTone: 'gentle', displayName: 'Abhi' });
      expect(phrase.text.length).toBeGreaterThan(10);
      expect(phrase.romanizedCaption?.length ?? 0).toBeGreaterThan(10);
    }

    const trRes = await postTranslate(
      new Request('http://localhost:3000/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'First-order half-life is constant.',
          sourceLanguage: 'auto',
          targetLanguage: 'hi-IN',
          includeRomanizedCaption: true,
        }),
      })
    );
    const trJson = (await trRes.json()) as { ok: boolean; data: { targetLanguage: string; translatedText: string } };
    expect(trJson.ok).toBe(true);
    expect(trJson.data.targetLanguage).toBe('hi-IN');
    expect(trJson.data.translatedText).toContain('half-life');
  });

  it('extracts LaTeX-bearing JSON safely without corrupting \\frac/\\theta/\\ln and strips fences/brackets', () => {
    const raw =
      '[Page 1] Output:\n```json\n{"explanation":"Use \\frac{1}{2} and \\theta with \\ln(2)/k and \\beta \\rightarrow \\nabla.", "whiteboardOps":[{"id":"wb-1","type":"formula","content":"t_{1/2}=\\frac{\\ln(2)}{k}","stepIndex":0,}],}\n```\nDone.';
    const parsed = extractJsonBlock<{
      explanation: string;
      whiteboardOps: Array<{ content: string }>;
    }>(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.explanation).toContain('\\frac{1}{2}');
    expect(parsed?.explanation).toContain('\\theta');
    expect(parsed?.explanation).toContain('\\ln(2)/k');
    expect(parsed?.explanation).toContain('\\beta');
    expect(parsed?.explanation).toContain('\\rightarrow');
    expect(parsed?.explanation).toContain('\\nabla');
    expect(parsed?.whiteboardOps[0]?.content).toBe('t_{1/2}=\\frac{\\ln(2)}{k}');
  });

  it('isolates non-Chemistry topics from "half" fixture leaks, rejects empty trim inputs, and enforces security/rate headers', async () => {
    // Topic containing "half" with non-CK sourceId must NOT leak Chemical Kinetics
    const teachRes = await postTeach(
      new Request('http://localhost:3000/api/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'Explain how the diode conducts during the positive cycle.',
          topicTitle: 'Half-Wave Rectifier',
          language: 'en-IN',
          chunks: [
            {
              sourceId: 'PHY-01',
              page: 1,
              excerpt: 'A half-wave rectifier allows current during only one half-cycle of AC input.',
            },
          ],
        }),
      })
    );
    const teachJson = (await teachRes.json()) as {
      ok: boolean;
      data: { explanation: string; workedExample: string };
    };
    expect(teachJson.ok).toBe(true);
    expect(teachJson.data.explanation).not.toContain('ln(2)/k');
    expect(teachJson.data.explanation).not.toContain('First-order decay');

    // Whitespace-only translate must return 400
    const emptyTr = await postTranslate(
      new Request('http://localhost:3000/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '   \n\t  ', targetLanguage: 'hi-IN' }),
      })
    );
    expect(emptyTr.status).toBe(400);

    // Custom question grading without chunks must return 400 NO_SOURCE (no Chemistry fallback)
    const customQuizRes = await postQuiz(
      new Request('http://localhost:3000/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: 'custom-phy-01',
          objective: 'పవర్ డయోడ్ సూత్రాన్ని వివరించండి',
          language: 'te-IN',
          chunks: [{ sourceId: 'PHY-01', page: 1, excerpt: 'డయోడ్ ఒక దిశలో మాత్రమే కరెంట్ ప్రవహించనిస్తుంది.' }],
        }),
      })
    );
    const customQuizJson = (await customQuizRes.json()) as {
      ok: boolean;
      data: { questionId: string; sealedRubricToken: string };
    };
    expect(customQuizJson.ok).toBe(true);

    const noChunksGrade = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: customQuizJson.data.questionId,
          taskId: 'custom-phy-01',
          answer: 'డయోడ్ ఒక దిశలో ప్రవహిస్తుంది',
          attemptKey: 'att-custom',
          sealedRubricToken: customQuizJson.data.sealedRubricToken,
        }),
      })
    );
    expect(noChunksGrade.status).toBe(400);

    // Indic keyword rubric in Practice Demo must still score > 0 when chunks are supplied
    const indicGrade = await postGrade(
      new Request('http://localhost:3000/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionId: customQuizJson.data.questionId,
          taskId: 'custom-phy-01',
          answer: 'పవర్ డయోడ్ ఒక దిశలో కరెంట్ ప్రవహిస్తుంది',
          attemptKey: 'att-indic',
          sealedRubricToken: customQuizJson.data.sealedRubricToken,
          chunks: [{ sourceId: 'PHY-01', page: 1, excerpt: 'డయోడ్ ఒక దిశలో మాత్రమే కరెంట్ ప్రవహించనిస్తుంది.' }],
        }),
      })
    );
    const indicJson = (await indicGrade.json()) as {
      ok: boolean;
      data: { feedback: { totalEarned: number; totalMax: number } };
    };
    expect(indicJson.ok).toBe(true);
    expect(indicJson.data.feedback.totalEarned).toBeGreaterThan(0);

    // STT empty blob error references 8 MB limit
    const sttForm = new FormData();
    sttForm.append('file', new Blob([], { type: 'audio/wav' }), 'empty.wav');
    const sttRes = await postStt(
      new Request('http://localhost:3000/api/speech/stt', { method: 'POST', body: sttForm })
    );
    const sttJson = (await sttRes.json()) as { ok: boolean; error: { message: string } };
    expect(sttRes.status).toBe(400);
    expect(sttJson.error.message).toContain('8 MB');

    // Sec-Fetch-Site: cross-site without Origin must be rejected; 429 must include Retry-After: 60
    expect(
      verifySameOrigin(
        new Request('http://localhost:3000/api/plan', {
          method: 'POST',
          headers: { 'sec-fetch-site': 'cross-site' },
        })
      )
    ).toBe(false);
    const rateRes = apiFailure('RATE_LIMITED', 'Slow down', 'req_1', 429, true);
    expect(rateRes.headers.get('Retry-After')).toBe('60');
  });
});
