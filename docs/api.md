# DOIT AI — API Contracts & Sarvam AI Integration

All API routes under `/api/*` validate inputs/outputs with **Zod** and return a uniform JSON envelope (except `/api/speech/tts`, which streams binary `audio/wav` on HTTP 200):

- **Success:** `{ "ok": true, "data": ..., "requestId": "..." }`
- **Error:** `{ "ok": false, "error": { "code": "...", "message": "...", "retryable": boolean }, "requestId": "..." }`

**Error codes:** `INVALID_INPUT`, `NO_SOURCE`, `NO_CREDITS`, `RATE_LIMITED`, `UPSTREAM_TIMEOUT`, `UNAUTHORIZED`, `UPSTREAM_ERROR`.

---

## Security, Origin, Rate Limiting & Budget Guard

- **Same-Origin Enforcement (`src/lib/server/limits.ts`):** State-changing endpoints call `verifySameOrigin(req)`, rejecting `Sec-Fetch-Site: cross-site` requests even when `Origin` is omitted and comparing `Origin` against `x-forwarded-host` / `host`.
- **Rate Limiting:** Fixed-window per-client throttling keyed from trusted proxy headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, `x-real-ip`, `x-forwarded-for`) with expired-bucket pruning and `Retry-After: 60` headers on `429 RATE_LIMITED` responses.
- **Atomic ₹0 Budget Guard (`src/lib/server/budget.ts`):** `globalThis`-anchored `budgetGuard` reserves worst-case INR spend (`tryReserve`), reconciles actual usage on completion (`reconcile`), or refunds on upstream failure (`release`) against `AI_FREE_CREDIT_LIMIT_INR` (`AI_ENABLED=false` disables upstream spend by default).
- **Supported Study Languages (12 total — `src/lib/i18n/languages.ts`):** `en-IN`, 10 Indian regional languages (`hi-IN`, `te-IN`, `ta-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `mr-IN`, `pa-IN`, `od-IN`), and `mixed-te-en`.

---

## Route Reference (16 `/api/*` Routes + Auth Callback)

### Capabilities & Health
- **`GET /api/capabilities`**: Returns safe capability flags (`aiEnabled`, `liveSarvamReady`, `cloudOcrEnabled`, `roomsEnabled`, `supabaseConfigured`, `mode`, remaining INR budget, `supportedLanguages`, and the 7 `sarvamProducts`: `sarvam-105b`, `saaras:v4`, `bulbul:v3`, `doc-ai:v1`, `mayura:v1`, `transliterate`, `text-lid`). Never exposes secrets.

### Sarvam AI Core Endpoints
- **`POST /api/plan`** (`sarvam-105b`, `PLANNER_SYSTEM_PROMPT`): Structures pasted or extracted source chunks (1–20 chunks, max `3,000` chars each) into 5–45m tasks with chapter titles, objectives, completion evidence, and verified `sourceIds`. Falls back deterministically to chunk-based tasks in Practice Demo mode.
- **`POST /api/teach`** (`sarvam-105b` + `/text-lid` + `/transliterate` + `/translate` fallback): Answers learner questions grounded strictly in supplied chunks (`1–8` chunks) with validated `[sourceId p.page]` citations, a worked example, a quick check question, and Zod-validated `WhiteboardOp[]` steps (with LaTeX-safe JSON extraction and type coercion). Supports `callMode: true` (`VOICE_CALL_SYSTEM_PROMPT` with `conversationHistory` up to 8 turns), auto-detects Indic script (`[\u0900-\u0D7F]`) via `/text-lid`, returns resolved `language` & optional `romanizedCaption`, and isolates fixture fallbacks strictly by `CK-`/`CC-`/`PY-` `sourceId` prefixes.
- **`POST /api/translate`** (`mayura:v1` + `/text-lid` + `/transliterate`): Translates study briefs and explanations (up to `1,200` chars, chunked cleanly at `<= 950` chars per Sarvam call) into any of the 12 supported languages. Uses `/text-lid` (`Latn` script guard preserves `'auto'` for Romanized Indic text), handles `te-IN -> mixed-te-en` code-mixing, and attaches optional `romanizedCaption` via `/transliterate`. Returns `mode: "practice_demo"` transparently when AI is disabled/exhausted.
- **`POST /api/quiz`** (`sarvam-105b`, `EXAMINER_SYSTEM_PROMPT`): Returns authored fixture rubrics for bundled Chemistry/Python tasks or synthesizes criterion-based questions (`oral_viva`, `short_written`, `mcq` with 4 options, `code_predict`, `flashcard`) for custom syllabi. Seals the question rubric server-side using **AES-256-GCM** (`src/lib/server/rubricSeal.ts`, `v2.<iv>.<tag>.<ct>`) keyed by `RUBRIC_SEAL_SECRET` (or an ephemeral `globalThis` secret).
- **`POST /api/grade`** (`sarvam-105b`, `GRADER_SYSTEM_PROMPT`): Unseals and verifies `sealedRubricToken` (rejecting tampered, expired, or mismatched `questionId`/`taskId` tokens with `403 UNAUTHORIZED`), requires source chunks (`400 NO_SOURCE` for custom questions without passages), scores every rubric criterion (never shrinking `totalMax` to a subset), calculates totals deterministically in TypeScript, quotes student evidence, and generates targeted follow-ups for partial scores.
- **`POST /api/speech/stt`** (`saaras:v4` + `/transliterate`): Accepts `multipart/form-data` audio clips `<= 8 MB` (up to ~30s REST clip; `videoExtract.ts` extracts `28s` 16 kHz mono WAV from `<= 40 MB` media files). Validates binary audio signatures (`WAV`, `WebM`, `OGG`, `FLAC`, `MP3`, `MP4/M4A`, `ADTS AAC`), supports `'unknown'`/`'auto'` or any of the 12 study languages (`codemix` for `mixed-te-en`, `transcribe` otherwise), and attaches `romanizedTranscript` for non-English outputs.
- **`POST /api/speech/tts`** (`bulbul:v3` / `bulbul:v4-flash` + `/transliterate`): Accepts up to `2,000` characters (`text`), `language`, optional `speaker`, `pace` (`0.6–1.6`, server default `0.95`), and `includeRomanizedCaption`. Routes `37` verified `bulbul:v3` speakers (`priya`, `kavya`, `ritu`, `shubh`, `simran`, etc.) and `_`-delimited `bulbul:v4-flash` personas cleanly, returning `24 kHz` `audio/wav` (`Cache-Control: no-store`) with URL-encoded `X-Romanized-Caption` headers when non-English.
- **`POST /api/materials/extract`** (`doc-ai:v1`): Accepts `multipart/form-data` (`file <= 8 MB`, `confirmCloudOcr=true`, `language`) for `PDF`, `DOCX`, `ZIP`, `PNG`, `JPEG`, `WEBP`, and `TIFF` after server binary magic-byte validation (`validateServerBufferSignature`). Submits `/doc-ai/v1/job/parse`, polls `/status`, parses `/download-url` (`https:` verified) via bounded Central Directory ZIP inflation (`docAiZip.ts`: `4 MB`/entry, `8 MB` cumulative cap) or `/results` JSON, and returns page-ordered text.
- **`POST /api/materials/analyze`** (`sarvam-105b`, `ANALYZER_SYSTEM_PROMPT`): Sorts `[Page N]` material ascending while preserving any preamble, strips raw exam-paper noise (`2/2/3`, `[ ]`, `OR (b)`), generates a classroom-ready `classExplanation`, `3–6` ordered conceptual questions (`foundation` / `understanding` / `application`), and `1–5` structured study tasks.

### Persistence, Multiplayer Study Rooms & Account Auth
- **`POST /api/sessions/complete`**: Validates session completion payloads and computes verified XP (`10` focus + `20` first mastery at `>= 90%`) and coins (`5` focus, `15` mastery) strictly server-side. Calls hardened `complete_study_session` RPC for UUID Supabase sessions (never falling back on unauthorized UUID failures) and idempotently records `reward_ledger` entries for local Dexie sessions when admin credentials exist.
- **`GET /api/rooms` & `POST /api/rooms`**: Lists the signed-in user's cloud rooms or creates a 24h SHA-256 invite-hashed room when `ENABLE_ROOMS=true` (returning `503` when disabled), persisting membership and mirroring into `roomStore.ts`.
- **`POST /api/rooms/join`**: Joins an active room by invite code using admin lookup or the `join_room_by_digest` Postgres RPC (`006_fix_room_rls_and_grants.sql`), falling back to cross-browser shared guest rooms on `404`.
- **`GET /api/rooms/shared` & `POST /api/rooms/shared`**: Cross-browser/incognito shared room registry (`create`, `sync`, `join`) with strict Zod schemas (`members`, `messages`, `timetable`, `separatedQuestions`, wall-clock `timerRunning`/`timerSecondsLeft`/`timerUpdatedAt` monotonic guard) and rate-limited polling.
- **`GET /api/rooms/rtc` & `POST /api/rooms/rtc`**: Cross-browser WebRTC signaling relay (`HELLO`, `BYE`, `OFFER`, `ANSWER`, `ICE`) supporting polite-peer negotiation, pending targeted signal replay on `since=0`, and rate limits (`2000` GET / `1200` POST per minute).
- **`POST /api/account/delete`**: Rate-limited (`10/min`) authenticated deletion that cascades `public.profiles` and deletes the `auth.users` record when `SUPABASE_SECRET_KEY` is configured (`authAccountDeleted` boolean), then signs out.
- **`GET /auth/callback`**: Exchanges Supabase PKCE `code` (or `token_hash` `verifyOtp`), ensures a `profiles` row exists, blocks open redirects (`//`, `/\`), respects `x-forwarded-host`, and forwards auth errors safely to `/today?auth_error=...`.
