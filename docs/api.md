# DOIT AI — API Contracts & Sarvam Integration

All API routes under `/api/*` validate inputs/outputs with **Zod** and return a uniform envelope:
- Success: `{ "ok": true, "data": ..., "requestId": "..." }`
- Error: `{ "ok": false, "error": { "code": "...", "message": "...", "retryable": boolean }, "requestId": "..." }`

Error codes: `INVALID_INPUT`, `NO_SOURCE`, `NO_CREDITS`, `RATE_LIMITED`, `UPSTREAM_TIMEOUT`, `UNAUTHORIZED`, `UPSTREAM_ERROR`.

## Route Summary
- `GET /api/capabilities`: Safe capability flags (`aiEnabled`, `liveSarvamReady`, `cloudOcrEnabled`, `roomsEnabled`, `supabaseConfigured`, remaining free INR budget estimate). Never leaks secrets.
- `POST /api/materials/extract`: Approved cloud OCR fallback via Sarvam Document AI (`/doc-ai/v1`) when `ENABLE_CLOUD_OCR=true` and user explicitly consents.
- `POST /api/plan`: Structures pasted/extracted chunks into objectives, prerequisites, time estimates, and source citations (`sarvam-105b` live or deterministic local parser in Practice Demo).
- `POST /api/teach`: Grounded explanation + 1 worked example + 1 check question + validated JSON whiteboard ops (`sarvam-105b` live or local fixture tutor). Supports English, Telugu (`te-IN`), and Romanized Telugu captions (`te-Latn`).
- `POST /api/quiz`: Generates 1–3 targeted questions with source citations while retaining the grading rubric server-side inside an HMAC-sealed token or server map (never exposed in live mode).
- `POST /api/grade`: Evaluates learner answers criterion-by-criterion against source passages and server-held rubric, computing totals in TypeScript and returning validated quotes, missing concepts, and follow-up prompts.
- `POST /api/speech/stt`: Accepts <= 30s audio clip + language hint (`en-IN`, `te-IN`, `unknown`) via `saaras:v4` (`codemix` / `transcribe` / `translit`) and returns an editable transcript.
- `POST /api/speech/tts`: Bounded short utterance (<= 600 chars for coaching, <= 2500 chars max) via `bulbul:v4-flash` returning WAV audio stream + optional Romanized Telugu caption.
- `POST /api/sessions/complete`: Idempotent session completion check and optional cloud XP/completion persistence.
- `POST /api/rooms` & `POST /api/rooms/join`: Private invite-code rooms and sanitized pseudonym sync when `ENABLE_ROOMS=true`.
- `POST /api/account/delete`: Authenticated deletion of user records when Supabase auth is enabled.
