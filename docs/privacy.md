# DOIT AI — Privacy, Permissions, Security & Cost Guardrails

1. **Zero Automatic Surveillance:** The landing page (`/`) never triggers camera or microphone prompts. Webcam (`PresenceCameraPanel`, `RoomVideoStage`) and microphone (`Recorder`, `WakeWordListener`, `MikoVoiceCallPanel`, `RoomVideoStage`) permissions are strictly opt-in actions triggered when the learner enables them or starts a camera-assisted study session.
2. **100% On-Device Focus Vision:** `FaceLandmarker` and `ObjectDetector` (`@mediapipe/tasks-vision`) run strictly in-browser (`public/wasm/` + local-first `/models/*` probe with online CDN fallback). No webcam frames, face landmarks, embeddings, or continuous presence videos are ever stored or sent to Sarvam AI or Supabase.
3. **Explicit Upload & Cloud OCR Controls:**
   - Written-answer photo inspection (`AnswerPhotoCrop`) performs local canvas cropping first and sends a cropped PNG to `/api/materials/extract` only when `cloudOcrEnabled` is active and the user explicitly clicks **Extract Text (Cloud OCR)**.
   - In `/library`, scanned/unreadable PDFs and images trigger an explicit **Extract with Cloud OCR** confirmation gate (`pendingCloudOcrFile`) when local PDF.js extraction finds no digital text; image/DOCX/ZIP syllabus uploads in `docReader.ts` pass `confirmCloudOcr=true` to `/api/materials/extract` only when `ENABLE_CLOUD_OCR=true` and `AI_ENABLED=true` are enabled on the server.
   - All server uploads validate binary magic bytes (`src/lib/server/files.ts`: PDF, PNG, JPEG, WEBP, TIFF, DOCX, ZIP, WAV, WebM, OGG, FLAC, MP3, MP4/M4A, AAC; PE/ELF/Mach-O executables and HTML/script payloads rejected), enforce an `8 MB` limit, and parse Document AI ZIP archives with decompression caps (`4 MB`/entry, `8 MB` cumulative in `src/lib/server/docAiZip.ts`).
4. **Study Room Isolation & Opt-In WebRTC Stage:**
   - Background `PresenceCameraPanel` focus checks, personal recall answers, and unrelated course PDFs/Chemistry fixtures are never shared into study rooms (`RoomBoard` / `RoomVideoStage`).
   - Inside `/rooms/[id]`, live peer camera/mic tiles on the `RoomVideoStage` are off by default until a participant explicitly toggles Cam or Mic on.
5. **Server Security, Sealed Rubrics & Origin Checks:**
   - Quiz rubrics are encrypted server-side with **AES-256-GCM** (`src/lib/server/rubricSeal.ts`, `v2.<iv>.<tag>.<ct>`) using `RUBRIC_SEAL_SECRET` (or an ephemeral `globalThis` secret—never reusing `SARVAM_API_KEY`). Tampered, expired, or mismatched tokens are rejected with `403 UNAUTHORIZED`.
   - State-changing `/api/*` routes enforce `verifySameOrigin` (rejecting `Sec-Fetch-Site: cross-site` even without `Origin`, and matching `Origin` against `x-forwarded-host` / `host`), per-actor rate limits with `Retry-After: 60` headers, and safe KaTeX rendering (`trust: false`, `maxSize: 500`, `maxExpand: 100`).
6. **₹0 Cost Guarantee (`src/lib/server/budget.ts`):**
   - `.env.example` ships with `AI_ENABLED=false`, `ENABLE_CLOUD_OCR=false`, and `AI_FREE_CREDIT_LIMIT_INR=50`. With `AI_ENABLED=false`, zero Sarvam API calls occur (`Practice Demo` local fallback remains active).
   - When `AI_ENABLED=true`, `budgetGuard` reserves worst-case INR spend across all 7 Sarvam APIs (`sarvam-105b`, `saaras:v4`, `bulbul:v3` / `bulbul:v4-flash`, `doc-ai:v1`, `mayura:v1`, `transliterate`, `text-lid`) before calling upstream and reconciles or refunds atomically.
7. **Privacy-Safe Service Worker (`public/sw.js` — `doit-ai-shell-v5`):** Caches only public shell HTML and static `/_next/static/`, `/icons/`, `/wasm/`, `/models/` assets. Explicitly bypasses `/api/*`, `/auth/*`, signed query params (`?token`, `?sig`), Next.js RSC/prefetch/action requests, and `no-store`/`private` responses.
8. **Guest Control & Cloud Account Deletion:** Guests can reset all local IndexedDB + `localStorage` data or export JSON cleanly from `/settings`. Signed-in cloud users can delete their profile and `auth.users` account via `POST /api/account/delete` (cascading all cloud tables).

---

## Supabase Security Setup Checklist (Required When Cloud Auth/DB Is Enabled)

- **Run Migrations `001` through `006` in Order:** Projects initialized from `001..005` **must** execute [`supabase/migrations/006_fix_room_rls_and_grants.sql`](../supabase/migrations/006_fix_room_rls_and_grants.sql) in the Supabase SQL Editor. Migration `006` resolves `42P17` RLS recursion in `room_members`, fixes `42501` schema grants, enforces `auth.uid()` checks + XP/coin bounds inside `complete_study_session`, prevents arbitrary user-ID probing in `is_room_member`/`is_room_host`, adds `join_room_by_digest`, revokes `anon`/`authenticated` privileges on `public.usage`, and limits `authenticated` access on `public.reward_ledger` to `SELECT` only.
- **Configure Auth Redirect Allowlist:** Add `<your-origin>/auth/callback` (e.g., `http://localhost:3000/auth/callback` and your Vercel production URL) under Supabase **Authentication → URL Configuration**. `/auth/callback` blocks `//` and `/\` open redirects.
