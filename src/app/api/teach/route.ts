import { z } from 'zod';
import { TeachRequestSchema, WhiteboardOpSchema } from '@/lib/contracts/api';
import { getStudyLanguageMeta, toSarvamTtsLanguage } from '@/lib/i18n/languages';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import { craftOrderedAiStyleQuestionsLocally, separateQuestionsLocally } from '@/features/learning/questionSplit';
import { toBasicRomanizedTelugu } from '@/lib/i18n/teLatin';
import { budgetGuard } from '@/lib/server/budget';
import {
  apiFailure,
  apiSuccess,
  checkRateLimit,
  getActorKey,
  getRequestId,
  verifySameOrigin,
} from '@/lib/server/limits';
import { TUTOR_SYSTEM_PROMPT, VOICE_CALL_SYSTEM_PROMPT } from '@/lib/server/prompts/systemPrompts';
import { callSarvamChat, callSarvamTransliterate, extractJsonBlock } from '@/lib/server/sarvam';

export async function POST(req: Request) {
  const requestId = getRequestId();
  if (!verifySameOrigin(req)) {
    return apiFailure('UNAUTHORIZED', 'Origin mismatch', requestId, 403);
  }
  if (!checkRateLimit(getActorKey(req), 30)) {
    return apiFailure('RATE_LIMITED', 'Rate limit exceeded', requestId, 429, true);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiFailure('INVALID_INPUT', 'Malformed JSON body', requestId, 400);
  }

  const parsed = TeachRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure('INVALID_INPUT', parsed.error.issues[0]?.message ?? 'Invalid teach input', requestId, 400);
  }

  const { question, topicTitle, language, romanizedCaptions, callMode, conversationHistory, chunks } = parsed.data;
  const safeChunks = chunks.map((c) => ({
    sourceId: c.sourceId,
    page: c.page,
    excerpt: sanitizeUntrustedText(c.excerpt),
  }));
  const safeHistory = (conversationHistory ?? []).map((turn) => ({
    role: turn.role,
    text: sanitizeUntrustedText(turn.text).slice(0, 320),
  }));

  const langMeta = getStudyLanguageMeta(language);
  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      const res = await callSarvamChat({
        systemPrompt: callMode ? VOICE_CALL_SYSTEM_PROMPT : TUTOR_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({
          question: sanitizeUntrustedText(question),
          topicTitle,
          language,
          targetLanguageInstruction: `Respond strictly in natural conversational ${langMeta.label} (${langMeta.nativeLabel}) unless code-mixing is requested.`,
          ...(safeHistory.length > 0 ? { conversationHistory: safeHistory } : {}),
          chunks: safeChunks,
        }),
        maxTokens: callMode ? 800 : 950,
        reasoningEffort: callMode ? 'low' : 'medium',
        timeoutMs: 25_000,
        requestId,
      });

      const structured = extractJsonBlock<{
        explanation?: unknown;
        workedExample?: unknown;
        checkQuestion?: unknown;
        citations?: unknown[];
        whiteboardSteps?: unknown[];
        whiteboardOps?: unknown[];
      }>(res.content);

      const cleanExplanation =
        typeof structured?.explanation === 'string'
          ? structured.explanation.trim()
          : '';

      if (structured && cleanExplanation) {
        const cleanWorked =
          typeof structured.workedExample === 'string'
            ? structured.workedExample.trim()
            : structured.workedExample && typeof structured.workedExample === 'object'
              ? Object.values(structured.workedExample as Record<string, unknown>)
                  .map((v) => String(v))
                  .join(' ')
              : '';
        const cleanCheck =
          callMode
            ? typeof structured.checkQuestion === 'string'
              ? structured.checkQuestion.trim()
              : ''
            : typeof structured.checkQuestion === 'string' && structured.checkQuestion.trim()
              ? structured.checkQuestion.trim()
              : 'Try summarizing this concept in your own words.';
        const rawSteps = Array.isArray(structured.whiteboardSteps) ? structured.whiteboardSteps : [];
        const rawOps = Array.isArray(structured.whiteboardOps) ? structured.whiteboardOps : [];
        const coercedOps = (rawOps.length > 0
          ? rawOps
          : rawSteps.map((step, idx) => ({
              id: `wb-${idx + 1}`,
              type: idx === 0 ? 'text' : 'highlight',
              x: 36,
              y: 36 + idx * 54,
              content: String(step),
              stepIndex: idx,
            }))
        )
          .map((raw, idx) => {
          const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
          const rawType = String(obj.type ?? 'text').toLowerCase();
          const type =
            rawType === 'formula' || rawType === 'equation' || rawType === 'math'
              ? 'formula'
              : rawType === 'highlight'
                ? 'highlight'
                : rawType === 'shape' || rawType === 'box' || rawType === 'diagram'
                  ? 'shape'
                  : rawType === 'arrow'
                    ? 'arrow'
                    : 'text';
          return {
            id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `wb-${idx + 1}`,
            type,
            x: typeof obj.x === 'number' && obj.x >= 0 ? Math.min(2000, obj.x) : 36,
            y: typeof obj.y === 'number' && obj.y >= 0 ? Math.min(2000, obj.y) : 36 + idx * 54,
            content: String(obj.content ?? obj.text ?? '').trim().slice(0, 600),
            color: typeof obj.color === 'string' ? obj.color.slice(0, 32) : undefined,
            stepIndex:
              typeof obj.stepIndex === 'number' && Number.isFinite(obj.stepIndex)
                ? Math.max(0, Math.min(20, Math.round(obj.stepIndex)))
                : idx,
          };
        }).filter((o) => o.content.length > 0);

        const validOps = z.array(WhiteboardOpSchema).safeParse(coercedOps);
        let finalOps = validOps.success ? validOps.data : [];
        if (finalOps.length === 0) {
          finalOps = [
            { id: 'wb-1', type: 'text', x: 36, y: 36, content: topicTitle.slice(0, 140), stepIndex: 0 },
            { id: 'wb-2', type: 'highlight', x: 36, y: 92, content: cleanExplanation.slice(0, 220), stepIndex: 1 },
            ...(cleanWorked
              ? [{ id: 'wb-3', type: 'shape' as const, x: 36, y: 158, content: cleanWorked.slice(0, 220), stepIndex: 2 }]
              : []),
          ];
        }

        const validSourceIds = new Set(safeChunks.map((c) => c.sourceId));
        const citations = (structured.citations ?? [])
          .filter(
            (c): c is { sourceId: string; page: number; excerpt: string } =>
              Boolean(c && typeof c === 'object' && 'sourceId' in c && validSourceIds.has(String((c as { sourceId: string }).sourceId)))
          )
          .slice(0, 4);

        let romanizedCaption: string | undefined;
        if (romanizedCaptions && (language === 'te-IN' || language === 'mixed-te-en')) {
          try {
            romanizedCaption = await callSarvamTransliterate({
              input: cleanExplanation.slice(0, 500),
              sourceLanguageCode: toSarvamTtsLanguage(language),
              requestId: `${requestId}_tr`,
            });
          } catch {
            romanizedCaption = toBasicRomanizedTelugu(cleanExplanation);
          }
        }

        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            explanation: cleanExplanation,
            workedExample: cleanWorked,
            checkQuestion: cleanCheck,
            citations:
              citations.length > 0
                ? citations
                : safeChunks.slice(0, 1).map((c) => ({
                    sourceId: c.sourceId,
                    page: c.page,
                    excerpt: c.excerpt,
                  })),
            romanizedCaption,
            whiteboardOps: finalOps,
          },
          requestId
        );
      }
    } catch {
      // Fallback cleanly to grounded local explanation
    }
  }

  // Deterministic grounded Practice Demo tutor response (analyzing raw extracts cleanly rather than dumping raw paper dumps)
  const primary = safeChunks[0];
  const isChem = primary.sourceId.startsWith('CK') || topicTitle.toLowerCase().includes('kinetics') || topicTitle.toLowerCase().includes('half');
  const isLigand = primary.sourceId.startsWith('CC') || topicTitle.toLowerCase().includes('ligand');
  const isPython = primary.sourceId.startsWith('PY') || topicTitle.toLowerCase().includes('python');

  const separated = separateQuestionsLocally(primary.excerpt, topicTitle);
  const generatedPractice = craftOrderedAiStyleQuestionsLocally(
    safeChunks.map((c) => c.excerpt).join('\n\n'),
    topicTitle,
    4
  );
  const firstCleanExcerpt = primary.excerpt
    .replace(/\[Page\s+\d+\]/gi, '')
    .replace(/^(?:Chapter|Unit|Module|Lesson)\s*\d+\s*[:.—-]*/i, '')
    .trim()
    .slice(0, 200);
  const leadQuestion = separated[0] ?? generatedPractice[0];

  let explanation =
    firstCleanExcerpt.length >= 12
      ? `In ${topicTitle}, the core focus covers ${firstCleanExcerpt}. Work through a concrete example step by step, then verify the rule with a quick check question.`
      : `Let's study ${topicTitle} step by step with one concrete example and a short recall check.`;
  let workedExample =
    leadQuestion?.hint ?? `Write down the main definition and solve one boundary example from ${topicTitle}.`;
  let checkQuestion =
    leadQuestion?.question ?? `In your own words, what is the core idea of ${topicTitle}?`;
  let whiteboardOps: Array<z.infer<typeof WhiteboardOpSchema>> = [
    { id: 'wb-1', type: 'text', x: 40, y: 40, content: topicTitle, color: '#0F172A', stepIndex: 0 },
    {
      id: 'wb-2',
      type: 'highlight',
      x: 40,
      y: 95,
      content: (firstCleanExcerpt || topicTitle).slice(0, 140),
      color: '#5E6AD2',
      stepIndex: 1,
    },
    ...(leadQuestion
      ? [
          {
            id: 'wb-3',
            type: 'shape' as const,
            x: 40,
            y: 162,
            content: leadQuestion.question.slice(0, 160),
            color: '#27A644',
            stepIndex: 2,
          },
        ]
      : []),
  ];

  if (isChem) {
    explanation =
      language === 'te-IN'
        ? `మొదటి క్రమ క్షయం (First-order decay) లో రేటు గాఢతకు అనులోమానుపాతంలో ఉంటుంది: −d[A]/dt = k[A]. అందువల్ల అర్ధాయువు t½ = ln(2)/k ప్రారంభ గాఢత [A]₀ పై ఆధారపడదు [${primary.sourceId} p.${primary.page}].`
        : language === 'mixed-te-en'
          ? `First-order decay lo rate [A] ki directly proportional: −d[A]/dt = k[A]. Integrate cheste ln([A]₀/[A]ₜ) = kt vastundi, and half-life t½ = ln(2)/k kabatti [A]₀ meeda depend avvadu [${primary.sourceId} p.${primary.page}].`
          : `For first-order decay, rate is directly proportional to [A]: −d[A]/dt = k[A]. Integrating gives ln([A]₀/[A]ₜ) = kt, so at [A]ₜ = [A]₀/2 the [A]₀ cancels out, leaving t½ = ln(2)/k [${primary.sourceId} p.${primary.page}].`;
    workedExample = 'If k = 0.0693 s⁻¹, then t½ = 0.693 / 0.0693 = 10 s — even if you double [A]₀ from 1 M to 2 M, t½ stays 10 s.';
    checkQuestion = 'Which equation shows why doubling [A]₀ leaves first-order half-life unchanged?';
    whiteboardOps = [
      { id: 'wb-1', type: 'text', x: 36, y: 36, content: '1. Differential Rate Law', color: '#8A8F98', stepIndex: 0 },
      { id: 'wb-2', type: 'formula', x: 36, y: 74, content: '-\\frac{d[A]}{dt} = k[A]', color: '#27A644', stepIndex: 0 },
      { id: 'wb-3', type: 'arrow', x: 180, y: 125, content: 'Integrate [A]₀ → [A]ₜ', color: '#5E6AD2', stepIndex: 1 },
      { id: 'wb-4', type: 'formula', x: 36, y: 165, content: '\\ln\\left(\\frac{[A]_0}{[A]_t}\\right) = kt', color: '#F7F8F8', stepIndex: 1 },
      { id: 'wb-5', type: 'highlight', x: 36, y: 230, content: 'Set [A]ₜ = [A]₀ / 2  ⇒  t½ = ln(2) / k (independent of [A]₀)', color: '#FBBF24', stepIndex: 2 },
    ];
  } else if (isLigand) {
    explanation = `A ligand donates one or more electron pairs to a central metal atom or ion via coordinate covalent bonds. Classify them by donor atom count: monodentate (1 donor: NH₃, Cl⁻), bidentate (2 donors: en, C₂O₄²⁻), polydentate (multiple: EDTA⁴⁻) [${primary.sourceId} p.${primary.page}].`;
    workedExample = 'In [Co(NH₃)₆]³⁺, each NH₃ donates 1 lone pair from N (monodentate), giving coordination number 6.';
    checkQuestion = 'Why is ethylenediamine (en) classified as a bidentate ligand rather than monodentate?';
    whiteboardOps = [
      { id: 'wb-1', type: 'shape', x: 40, y: 40, content: 'Ligand (Electron-Pair Donor) ──▶ Central Metal Ion', color: '#27A644', stepIndex: 0 },
      { id: 'wb-2', type: 'text', x: 40, y: 110, content: 'Monodentate (1 donor): NH₃, Cl⁻, H₂O', color: '#F7F8F8', stepIndex: 1 },
      { id: 'wb-3', type: 'text', x: 40, y: 155, content: 'Bidentate (2 donors): ethylenediamine (en), oxalate', color: '#B4A1FF', stepIndex: 2 },
    ];
  } else if (isPython) {
    explanation = `Python evaluates default arguments once at function definition time (def), NOT per call. A mutable default list [] stays shared across calls [${primary.sourceId} p.${primary.page}].`;
    workedExample = 'Use `def add(val, items=None): items = [] if items is None else items` to avoid shared state.';
    checkQuestion = 'What changes if we replace `items=[]` with `items=None` and initialize inside the function?';
    whiteboardOps = [
      { id: 'wb-1', type: 'text', x: 40, y: 40, content: 'def append_item(val, items=[]):  # evaluated ONCE at def', color: '#FBBF24', stepIndex: 0 },
      { id: 'wb-2', type: 'highlight', x: 40, y: 100, content: 'Call 1 ("a") -> ["a"]   |   Call 2 ("b") -> ["a", "b"]', color: '#27A644', stepIndex: 1 },
    ];
  }

  if (callMode) {
    return apiSuccess(
      {
        mode: 'practice_demo' as const,
        explanation: isChem
          ? 'Yeah, for first-order decay, the half-life stays constant at natural log of 2 divided by k, no matter how much reactant you start with.'
          : isLigand
            ? 'Think of a ligand as an electron-pair donor latching onto the central metal ion — monodentate forms one bond, while polydentate ligands form stable rings.'
            : `Got it — focusing on ${topicTitle}, the main takeaway is how the core mechanism drives the outcome step by step. What part would you like me to break down first?`,
        workedExample: '',
        checkQuestion: '',
        citations: safeChunks.slice(0, 1).map((c) => ({
          sourceId: c.sourceId,
          page: c.page,
          excerpt: c.excerpt,
        })),
        romanizedCaption: undefined,
        whiteboardOps: isChem || isLigand ? whiteboardOps : [],
      },
      requestId
    );
  }

  return apiSuccess(
    {
      mode: 'practice_demo' as const,
      explanation,
      workedExample,
      checkQuestion,
      citations: safeChunks.slice(0, 2).map((c) => ({
        sourceId: c.sourceId,
        page: c.page,
        excerpt: c.excerpt,
      })),
      romanizedCaption:
        romanizedCaptions && (language === 'te-IN' || language === 'mixed-te-en')
          ? toBasicRomanizedTelugu(explanation)
          : undefined,
      whiteboardOps,
    },
    requestId
  );
}
