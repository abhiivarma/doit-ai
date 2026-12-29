import { z } from 'zod';
import { TeachRequestSchema, WhiteboardOpSchema } from '@/lib/contracts/api';
import {
  getStudyLanguageMeta,
  SARVAM_STUDY_LANGUAGES,
  toSarvamTtsLanguage,
  type StudyLanguage,
} from '@/lib/i18n/languages';
import { sanitizeUntrustedText } from '@/features/learning/rubric';
import { craftOrderedAiStyleQuestionsLocally } from '@/features/learning/questionSplit';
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
import {
  callSarvamChat,
  callSarvamTextLid,
  callSarvamTranslate,
  callSarvamTransliterate,
  extractJsonBlock,
} from '@/lib/server/sarvam';

function flattenToString(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    return val.map(flattenToString).filter(Boolean).join(' ');
  }
  if (val && typeof val === 'object') {
    return Object.values(val as Record<string, unknown>)
      .map(flattenToString)
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function cleanExcerptForTutor(text: string): string {
  return text
    .replace(/\[Page\s+\d+\]/gi, ' ')
    .replace(/\b\d+\/\d+\/\d+\b/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\bOR\s*\([a-z0-9]+\)/gi, ' ')
    .replace(/^(?:Chapter|Unit|Module|Lesson)\s*\d+\s*[:.—-]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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
  const cleanQuestion = sanitizeUntrustedText(question).trim();
  const cleanTopicTitle = sanitizeUntrustedText(topicTitle).trim();
  if (cleanQuestion.length < 2 || cleanTopicTitle.length < 1) {
    return apiFailure('INVALID_INPUT', 'Question and topic title must not be empty', requestId, 400);
  }

  const safeChunks = chunks
    .map((c) => ({
      sourceId: c.sourceId.trim(),
      page: c.page,
      excerpt: sanitizeUntrustedText(c.excerpt).trim(),
    }))
    .filter((c) => c.sourceId.length > 0 && c.excerpt.length >= 5);

  if (safeChunks.length === 0) {
    return apiFailure('INVALID_INPUT', 'At least one non-empty study excerpt is required', requestId, 400);
  }

  const safeHistory = (conversationHistory ?? [])
    .map((turn) => ({
      role: turn.role,
      text: sanitizeUntrustedText(turn.text).trim().slice(0, 320),
    }))
    .filter((turn) => turn.text.length > 0);

  let effectiveLanguage: StudyLanguage = language;
  const snap = budgetGuard.getSnapshot();
  if (snap.aiEnabled && snap.hasKey && snap.remainingInr > 0.05) {
    try {
      // Auto-detect Indian language script via Sarvam /text-lid when student writes Indic script while UI is en-IN
      if (effectiveLanguage === 'en-IN' && /[\u0900-\u0D7F]/.test(cleanQuestion)) {
        try {
          const lid = await callSarvamTextLid({
            input: cleanQuestion.slice(0, 300),
            requestId: `${requestId}_lid`,
          });
          if (
            lid.languageCode &&
            lid.scriptCode !== 'Latn' &&
            (SARVAM_STUDY_LANGUAGES as readonly string[]).includes(lid.languageCode)
          ) {
            effectiveLanguage = lid.languageCode as StudyLanguage;
          }
        } catch {
          // keep requested language if text-lid unavailable
        }
      }

      const langMeta = getStudyLanguageMeta(effectiveLanguage);
      const userPrompt = [
        `Topic: ${cleanTopicTitle}`,
        `Target Language: ${langMeta.label} (${langMeta.nativeLabel}, code: ${effectiveLanguage})`,
        `Instruction: Respond strictly in natural, formal ${langMeta.label} (${langMeta.nativeLabel})${effectiveLanguage === 'mixed-te-en' ? ' using natural Telugu-English code-mixing' : ''}. Return strict JSON matching the schema with a substantive non-empty "explanation".`,
        `Mode: ${callMode ? 'Live Voice Call (2-3 spoken sentences, no checkQuestion needed)' : 'Interactive Academic Tutor'}`,
        safeHistory.length > 0
          ? `Conversation History:\n${safeHistory.map((h) => `- ${h.role}: ${h.text}`).join('\n')}`
          : '',
        `Reference Excerpts:\n${safeChunks.map((c) => `[${c.sourceId} p.${c.page}] ${c.excerpt}`).join('\n')}`,
        `Student Question: ${cleanQuestion}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await callSarvamChat({
        systemPrompt: callMode ? VOICE_CALL_SYSTEM_PROMPT : TUTOR_SYSTEM_PROMPT,
        userPrompt,
        maxTokens: callMode ? 800 : 950,
        reasoningEffort: callMode ? 'none' : 'low',
        timeoutMs: 25_000,
        jsonObject: true,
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

      const rawTextFallback =
        !structured &&
        res.content.trim().length >= 15 &&
        !res.content.trim().startsWith('{') &&
        !res.content.trim().startsWith('```')
          ? res.content.trim()
          : '';

      let cleanExplanation =
        typeof structured?.explanation === 'string'
          ? structured.explanation.trim()
          : rawTextFallback;

      const targetTtsLang = toSarvamTtsLanguage(effectiveLanguage);
      if (
        cleanExplanation &&
        targetTtsLang !== 'en-IN' &&
        effectiveLanguage !== 'mixed-te-en' &&
        !/[\u0900-\u0D7F]/.test(cleanExplanation)
      ) {
        try {
          const translated = await callSarvamTranslate({
            input: cleanExplanation,
            sourceLanguageCode: 'en-IN',
            targetLanguageCode: targetTtsLang,
            mode: 'formal',
            requestId: `${requestId}_lang`,
          });
          if (translated.translatedText) {
            cleanExplanation = translated.translatedText;
          }
        } catch {
          // keep original explanation if translation fallback unavailable
        }
      }

      if (cleanExplanation) {
        const cleanWorked = structured ? flattenToString(structured.workedExample) : '';
        const cleanCheck = callMode
          ? typeof structured?.checkQuestion === 'string'
            ? structured.checkQuestion.trim()
            : ''
          : typeof structured?.checkQuestion === 'string' && structured.checkQuestion.trim()
            ? structured.checkQuestion.trim()
            : 'Kindly summarize this core principle in your own words.';
        const rawSteps = Array.isArray(structured?.whiteboardSteps) ? structured.whiteboardSteps : [];
        const rawOps = Array.isArray(structured?.whiteboardOps) ? structured.whiteboardOps : [];
        const coercedOps = (
          rawOps.length > 0
            ? rawOps
            : rawSteps.map((step, idx) => ({
                id: `wb-${idx + 1}`,
                type: idx === 0 ? 'text' : 'highlight',
                x: 36,
                y: 36 + idx * 54,
                content: flattenToString(step),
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
              content: flattenToString(obj.content ?? obj.text ?? '').slice(0, 600),
              color: typeof obj.color === 'string' ? obj.color.slice(0, 32) : undefined,
              stepIndex:
                typeof obj.stepIndex === 'number' && Number.isFinite(obj.stepIndex)
                  ? Math.max(0, Math.min(20, Math.round(obj.stepIndex)))
                  : idx,
            };
          })
          .filter((o) => o.content.length > 0);

        const validOps = z.array(WhiteboardOpSchema).safeParse(coercedOps);
        let finalOps = validOps.success ? validOps.data : [];
        if (finalOps.length === 0) {
          finalOps = [
            { id: 'wb-1', type: 'text', x: 36, y: 36, content: cleanTopicTitle.slice(0, 140), stepIndex: 0 },
            { id: 'wb-2', type: 'highlight', x: 36, y: 92, content: cleanExplanation.slice(0, 220), stepIndex: 1 },
            ...(cleanWorked
              ? [{ id: 'wb-3', type: 'shape' as const, x: 36, y: 158, content: cleanWorked.slice(0, 220), stepIndex: 2 }]
              : []),
          ];
        }

        const chunkById = new Map(safeChunks.map((c) => [c.sourceId, c]));
        const citations = (structured?.citations ?? [])
          .filter((c): c is Record<string, unknown> => {
            if (!c || typeof c !== 'object') return false;
            const rec = c as Record<string, unknown>;
            return typeof rec.sourceId === 'string' && chunkById.has(rec.sourceId);
          })
          .map((c) => {
            const sourceId = String(c.sourceId);
            const fallbackChunk = chunkById.get(sourceId)!;
            const page =
              typeof c.page === 'number' && Number.isFinite(c.page) && c.page >= 1
                ? Math.round(c.page)
                : fallbackChunk.page;
            const excerpt =
              typeof c.excerpt === 'string' && c.excerpt.trim().length > 0
                ? c.excerpt.trim().slice(0, 400)
                : fallbackChunk.excerpt;
            return { sourceId, page, excerpt };
          })
          .slice(0, 4);

        let romanizedCaption: string | undefined;
        if (romanizedCaptions && targetTtsLang !== 'en-IN') {
          try {
            romanizedCaption = await callSarvamTransliterate({
              input: cleanExplanation.slice(0, 950),
              sourceLanguageCode: targetTtsLang,
              requestId: `${requestId}_tr`,
            });
          } catch {
            if (targetTtsLang === 'te-IN') {
              romanizedCaption = toBasicRomanizedTelugu(cleanExplanation);
            }
          }
        }

        return apiSuccess(
          {
            mode: 'live_sarvam' as const,
            language: effectiveLanguage,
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

  // Deterministic grounded offline tutor response (strictly gated on fixture sourceId prefixes)
  const primary = safeChunks[0];
  const isChem = primary.sourceId.startsWith('CK');
  const isLigand = primary.sourceId.startsWith('CC');
  const isPython = primary.sourceId.startsWith('PY');

  const generatedPractice = craftOrderedAiStyleQuestionsLocally(
    safeChunks.map((c) => cleanExcerptForTutor(c.excerpt)).join('\n\n'),
    cleanTopicTitle,
    4
  );
  const firstCleanExcerpt = cleanExcerptForTutor(primary.excerpt).slice(0, 160);
  const leadQuestion = generatedPractice[0];
  const langMeta = getStudyLanguageMeta(effectiveLanguage);

  let explanation =
    effectiveLanguage !== 'en-IN' && effectiveLanguage !== 'mixed-te-en'
      ? `(${langMeta.nativeLabel} — Offline) In ${cleanTopicTitle}, the primary principle focuses on ${leadQuestion?.topic ?? cleanTopicTitle}. Kindly examine the structured steps below and verify your understanding.`
      : `In ${cleanTopicTitle}, the central principle builds around ${leadQuestion?.topic ?? (firstCleanExcerpt || cleanTopicTitle)}. Please examine the worked steps systematically and verify the concept with a brief recall check.`;
  let workedExample =
    leadQuestion?.hint ?? `Outline the core definition in ${cleanTopicTitle} and apply it to one representative example.`;
  let checkQuestion =
    leadQuestion?.question ?? `In your own words, what is the central principle of ${cleanTopicTitle}?`;
  let whiteboardOps: Array<z.infer<typeof WhiteboardOpSchema>> = [
    { id: 'wb-1', type: 'text', x: 40, y: 40, content: cleanTopicTitle, color: '#0F172A', stepIndex: 0 },
    {
      id: 'wb-2',
      type: 'highlight',
      x: 40,
      y: 95,
      content: (leadQuestion?.topic || firstCleanExcerpt || cleanTopicTitle).slice(0, 140),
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
      effectiveLanguage === 'te-IN'
        ? `మొదటి క్రమ క్షయం (First-order decay) లో రేటు గాఢతకు అనులోమానుపాతంలో ఉంటుంది: −d[A]/dt = k[A]. అందువల్ల అర్ధాయువు t½ = ln(2)/k ప్రారంభ గాఢత [A]₀ పై ఆధారపడదు [${primary.sourceId} p.${primary.page}].`
        : effectiveLanguage === 'mixed-te-en'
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
    const callExplanation = isChem
      ? 'Certainly. For first-order decay, the half-life remains constant at the natural logarithm of two divided by the rate constant k, regardless of initial concentration.'
      : isLigand
        ? 'Certainly. A ligand acts as an electron-pair donor binding to the central metal ion; monodentate ligands form one bond, whereas polydentate ligands form stable chelate rings.'
        : `Certainly. Focusing on ${cleanTopicTitle}, the essential principle connects the underlying mechanism directly to its observable outcome step by step. Kindly indicate which part you would like to examine next.`;

    return apiSuccess(
      {
        mode: 'practice_demo' as const,
        language: effectiveLanguage,
        explanation: callExplanation,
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
      language: effectiveLanguage,
      explanation,
      workedExample,
      checkQuestion,
      citations: safeChunks.slice(0, 2).map((c) => ({
        sourceId: c.sourceId,
        page: c.page,
        excerpt: c.excerpt,
      })),
      romanizedCaption:
        romanizedCaptions && (effectiveLanguage === 'te-IN' || effectiveLanguage === 'mixed-te-en')
          ? toBasicRomanizedTelugu(explanation)
          : undefined,
      whiteboardOps,
    },
    requestId
  );
}
