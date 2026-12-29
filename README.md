# DOIT AI — Stop planning. Start doing.
Built by Abhinav Naidupalli & Bandaru Dhanush
**A Gamified, Voice-Enabled AI Study Companion powered by MIKO & Sarvam AI**
Built for the **Sarvam AI Year-End Hackathon** · **Track:** *Stop Procrastinating* · **Budget:** *₹0 Out-of-Pocket Guardrail*
Repository: [https://github.com/abhiivarma/doit-ai](https://github.com/abhiivarma/doit-ai)

DOIT AI turns overwhelming syllabi (*"I still have Chemistry left"*) into one achievable, focused study block. An original floating 3D robot companion (**MIKO**) studies beside the learner, tracks presence locally on-device with zero webcam uploads, answers doubts visually on a pure-white interactive whiteboard, conducts multilingual oral/written/MCQ recall checks grounded in source citations, and unlocks XP, coins, study rooms, and spaced reviews only after verified learning.

---

## Table of Contents

1. [Core Product Loop & Experience](#core-product-loop--experience)
2. [How We Used Sarvam AI (All 7 APIs)](#how-we-used-sarvam-ai-all-7-apis)
3. [How the App Works (Subsystems & Mechanics)](#how-the-app-works-subsystems--mechanics)
4. [Application Routes & Endpoints](#application-routes--endpoints)
5. [Design System & Performance Architecture](#design-system--performance-architecture)
6. [Database Schema & Offline-First Persistence](#database-schema--offline-first-persistence)
7. [Privacy, Security & Anti-Cheating Guardrails](#privacy-security--anti-cheating-guardrails)
8. [Local Setup & Deployment](#local-setup--deployment)
9. [Environment Configuration](#environment-configuration)
10. [Project Structure](#project-structure)
11. [Verification Status](#verification-status)

---

## Core Product Loop & Experience

DOIT AI enforces an action-first workflow so learners spend seconds launching a block rather than hours re-planning:

```text
Syllabus / Notes / Image / Video
        │
        ▼
[1. Structure] ──► / & /plan structure goals into 5–45m tasks with objectives & sourceIds
        │
        ▼
[2. Focus Room] ─► /study/[id] runs monotonic timer + local camera + MIKO + notes + whiteboard
        │
        ▼
[3. Recall Check]► /recall/[id] tests comprehension (oral STT, written, MCQ, code, or cropped photo)
        │
        ▼
[4. Verify & XP] ► /results/[id] grades every criterion ──► +XP / Coins / +1d,+3d,+7d reviews
```

### Key Differentiators
- **Zero-Friction Guest Start (`<= 2` actions):** Land on `/` with zero login wall and zero unsolicited camera/microphone popups. Click **Start Chemistry** → **Start Studying** to enter the Study Room immediately, or configure a custom plan via the collapsible 5-step frosted glass `GlassSetupWizard` and Day 1 `SprintDock`.
- **Two Transparent Modes (`Offline Local` & `Live Sarvam`):** Works offline/locally with zero API keys using deterministic chemistry/Python rubrics (internal mode key `practice_demo`), or connects live to Sarvam AI (`live_sarvam`) when `.env.local` is configured—always badged honestly in the HUD.
- **Original 3D Companion (`MIKO`) + Low-Power Fallback:** Sculpted procedural Three.js / React Three Fiber robot floating seamlessly with transparent alpha canvas (`gl={{ alpha: true }}`), plus an SVG fallback (`StaticMiko`) for low-power devices.
- **Multilingual India-First Support (10 Regional Indian Languages + English + Tenglish):** Supports Hindi (`hi-IN`), Telugu (`te-IN`), Tamil (`ta-IN`), Kannada (`kn-IN`), Malayalam (`ml-IN`), Bengali (`bn-IN`), Gujarati (`gu-IN`), Marathi (`mr-IN`), Punjabi (`pa-IN`), Odia (`od-IN`), English (`en-IN`), and mixed Telugu-English (`mixed-te-en`) with automatic Romanized phonetic captions and native Sarvam voices across all 10 regional languages.

---

## How We Used Sarvam AI (All 7 APIs)

All Sarvam integrations live strictly on the server in [`src/lib/server/sarvam.ts`](src/lib/server/sarvam.ts) (enforced by Next.js `import 'server-only'`). Secret API keys never enter browser bundles. Every `/api/*` route validates payloads with **Zod**, enforces `verifySameOrigin` (`Sec-Fetch-Site: cross-site` + `Origin` vs `x-forwarded-host`/`host`), applies rate limiting (`Retry-After: 60` on `429`), sanitizes untrusted text (`sanitizeUntrustedText`), and enforces an atomic INR budget cap (`src/lib/server/budget.ts`).

### 1. Sarvam Model & Endpoint Matrix

| # | Sarvam Product & Endpoint | App Route Handler(s) | Behavior, Tuning & Fallback |
| :--- | :--- | :--- | :--- |
| 1 | **`sarvam-105b`**<br>`POST /v2/chat/completions` | `/api/plan`, `/api/teach`, `/api/quiz`, `/api/grade`, `/api/materials/analyze` | Course/syllabus planning (`5–45m` tasks), grounded tutoring (`callMode` `'low'` / tutor `'medium'` with automatic single `'none'` retry if reasoning consumes tokens), custom quiz synthesis, full-criterion grading, and ascending page-ordered material analysis (`classExplanation` + `Q1–QN`). Includes a LaTeX-safe JSON extractor (`extractJsonBlock`) and strict `CK-`/`CC-`/`PY-` fixture isolation. |
| 2 | **`saaras:v4`**<br>`POST /speech-to-text` | `/api/speech/stt` | Processes `<= 8 MB` audio clips (`<= 30s` REST; `videoExtract.ts` extracts `28s` 16 kHz mono WAV from `<= 40 MB` media files) with binary audio magic-byte validation (`WAV`, `WebM`, `OGG`, `FLAC`, `MP3`, `MP4/M4A`, `ADTS AAC`), `'unknown'`/`'auto'` language detection, and `codemix` / `transcribe` mode switching. |
| 3 | **`bulbul:v3`** (+ `bulbul:v4-flash` personas)<br>`POST /text-to-speech` | `/api/speech/tts` | Streams `24 kHz` `audio/wav` (`Cache-Control: no-store`) up to `2,000` characters (`0.95` default formal pace) across `37` verified `bulbul:v3` speakers (`priya`, `kavya`, `ritu`, `shubh`, `simran`, etc.) and `_`-delimited `bulbul:v4-flash` personas, with browser `speechSynthesis` fallback offline across all 12 study languages. |
| 4 | **`doc-ai:v1`**<br>`POST /doc-ai/v1/job/parse` → `/status`, `/download-url`, `/results` | `/api/materials/extract` | Parses uploaded `PDF`, `DOCX`, `ZIP`, `PNG`, `JPEG`, `WEBP`, and `TIFF` files (`<= 8 MB`) after binary signature validation, inflating ZIP archives via bounded Central Directory parsing (`docAiZip.ts`: `4 MB`/entry, `8 MB` cumulative cap) or JSON `/results`. |
| 5 | **`mayura:v1`**<br>`POST /translate` | `/api/translate`, `/api/teach` fallback | Translates study briefs and tutor explanations (`<= 1,200` chars, sentence/word-chunked at `<= 950` chars) across all 10 regional Indian languages, English, and `mixed-te-en` (`formal` / `code-mixed`), transparently reporting `mode: "practice_demo"` when offline/disabled. |
| 6 | **`transliterate`**<br>`POST /transliterate` | `/api/teach`, `/api/translate`, `/api/speech/stt`, `/api/speech/tts` | Generates Romanized `Latn` phonetic captions (`<= 950` chars/call) in JSON payloads and `X-Romanized-Caption` headers across all 10 Indian regional scripts (with local `teLatin` fallback). |
| 7 | **`text-lid`**<br>`POST /text-lid` | `/api/translate`, `/api/teach` | Auto-detects Indian regional scripts (`[\u0900-\u0D7F]` in `/api/teach` and `sourceLanguage: 'auto'` in `/api/translate` with a `Latn` guard so Romanized Indic text stays `'auto'`), routing replies and TTS voices automatically. |

### 2. Atomic ₹0 Budget Protection (`src/lib/server/budget.ts`)

DOIT AI ships with `AI_ENABLED=false` by default and tracks spend against `AI_FREE_CREDIT_LIMIT_INR` using a `globalThis`-anchored two-phase ledger:

| Operation | Verified Guard Rate (`budget.ts`) |
| :--- | :--- |
| Chat (`sarvam-105b`) | `₹10.00 / 1M` input tokens · `₹25.00 / 1M` output tokens |
| Speech-to-Text (`saaras:v4`) | `₹0.49 / minute` |
| Text-to-Speech (`bulbul:v3` / `bulbul:v4-flash`) | `₹2.00 / 1,000` characters |
| Translate (`mayura:v1`) | `₹0.50 / 1,000` characters |
| Transliterate (`transliterate`) | `₹0.001 / call` |
| Language ID (`text-lid`) | `₹0.0005 / call` |
| Document AI (`doc-ai:v1`) | `₹1.00 / page` (basic) |

1. `budgetGuard.tryReserve(requestId, est)` reserves the worst-case upper-bound INR cost before any upstream request.
2. `budgetGuard.reconcile(requestId, actualInr)` replaces the reservation with real token/character spend on success.
3. `budgetGuard.release(requestId)` refunds the reservation cleanly on failure, timeout, or non-OK response.
4. `GET /api/capabilities` exposes live capability flags, remaining INR budget, all 12 `supportedLanguages`, and all 7 `sarvamProducts` without exposing secrets.

---

## How the App Works (Subsystems & Mechanics)

### 1. Deterministic Study Session & Monotonic Clock (`src/features/session/`)
- **Segment-Based Clock (`clock.ts`):** Focus elapsed seconds are derived from closed `[startedAtMs, endedAtMs]` segments plus the open segment, so tab backgrounding or laptop sleep never inflates study time.
- **Finite-State Reducer (`machine.ts`):** Governs `ready` → `focusing` ↔ `checking` ↔ `paused` / `break` → `recall` → `ended`, restoring closed segments and checkpoints cleanly on reload recovery (`HYDRATE_RECOVERED`).
- **Cross-Tab Lock (`recovery.ts`):** Prevents competing browser tabs from running duplicate timers for the same session.
- **Strict Focus & Checkpoints (`checkpoints.ts`):** Announces 15-minute (and optional short-block halfway) milestones. Exiting fullscreen or hiding the tab during active study triggers `STRICT_INTERRUPTION` with repeating voice reminders, cutting off warnings cleanly (`speechQueue.interrupt()`) when fullscreen is restored.

### 2. MIKO 3D Companion & Voice Pipeline (`src/components/miko/`, `src/features/miko/`)
- **Procedural 3D Robot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`):** Three.js / R3F robot with smoothed gaze eyes, floating hands, and `visible`-toggled context props (book, pencil, break pillow, mastery sparkles) inside viewport-clamped `MikoDock.tsx`.
- **20-State Animation Machine (`animationState.ts`):** Maps live speech, listening, thinking, session state, phone detection, reading/writing posture, and head gaze into 20 synchronized 3D & SVG states (`idle`, `floating`, `blinking`, `greeting`, `smiling`, `thinking`, `listening`, `speaking`, `reading`, `writing`, `looking_left`, `looking_right`, `looking_down`, `curious`, `concerned`, `encouraging`, `celebrating`, `sleeping`, `taking_a_break`, `victory_dance`).
- **Voice Queue, Live Call & Wake-Word (`speechQueue.ts`, `MikoVoiceCallPanel.tsx`, `WakeWordListener.tsx`, `wakeWord.ts`):** Prioritized WebAudio playback (`AudioContext` resume timeout + duration watchdog + `HTMLAudioElement`/`speechSynthesis` fallback across all 12 languages), dedicated 1-on-1 Live Voice Call on `/tutor`, and hands-free `Hey MIKO` wake-word recognition supporting Latin & Indic scripts plus spoken language switching (`"talk in Telugu"` / `"Speak in Hindi"`).

### 3. On-Device Computer Vision (`src/features/vision/`)
- **Zero-Server Video Processing:** Opt-in browser pipeline using `@mediapipe/tasks-vision` (local WASM in `public/wasm/`, probing local `/models/*` assets first with online CDN fallback), using GPU delegate with CPU fallback (and CPU directly in `lowPowerMode`).
- **Temporal Posture Classifier (`classifier.ts`):** Distinguishes `screen_likely`, `book_likely`, `possible_writing` (never penalized), `phone_visible` (calm confirmation banner with **Using for study** / **Dismiss**), and `away` (4 consecutive misses). Standard absence thresholds trigger a visual/voice cue at `3s` (repeating every `8s`) and pause cleanly at `30s` (or `2s / 2s / 8s` in the `/settings` Demo Threshold toggle), followed by a 3s cancelable resume countdown on return.

### 4. Study Workspace, Recall & Gamification (`src/components/study/`, `src/components/recall/`, `src/features/game/`)
- **Whiteboard, Notes & Sources:** Pure `#FFFFFF` dot-grid `Whiteboard.tsx` (Pen, Highlighter, Eraser, 5 ink colors, stroke width, Undo, Clear, PNG export, hardened `SafeKatex` `trust: false`, step replay `Step 1/N`, and **Explain in Telugu**), `DigitalNotebook.tsx`, and page-jumpable `SourceViewer.tsx`.
- **Voice Recorder & Photo Crop (`Recorder.tsx`, `AnswerPhotoCrop.tsx`):** Live `AnalyserNode` microphone capture (`saaras:v4`) plus canvas-cropped handwritten answer upload with optional explicit **Extract Text (Cloud OCR)**.
- **Idempotent XP, Reviews & Discord Study Rooms:**
  - Rewards keyed uniquely in Dexie (`ownerId:taskId:type`): `+10 XP` + `5 coins` (focus block), `+20 XP` + `10 coins` (first verified mastery `>= 90%`, never for `self_reported`), `+5 XP` + `5 coins` (due spaced review `>= 70%`), plus transactional daily quests & shop unlocks (`100 XP / level`; Level 3 unlocks `Modern Library Hall`).
  - Spaced repetition schedules `+1d -> +3d -> +7d` (`reviews.ts`), bounded cleanly by `examDeadline`.
  - Dated timetables (`buildDatedExamTimetable` in `planner.ts`) pack chapters across `Mon–Sun` availability up to the Exam Date & Time, reserving final pre-exam revision time.
  - Discord-style `/rooms/[id]` (`RoomVideoStage.tsx`, `RoomBoard.tsx`) supports guest & cloud 6-char invite codes, distinct `(You)` identity, multi-tab & cross-browser WebRTC All-Cams (`/api/rooms/rtc`), MIKO AI Co-Host (`AI Listen & Discuss` + room-isolated `Quiz Us`), wall-clock synced focus timer, and shared `#syllabus-timetable` / `#exam-schedule` task hydration.

---

## Application Routes & Endpoints

### Page Routes (`18` App Router Pages)

| Route | Purpose |
| :--- | :--- |
| `/` | Landing screen: interactive MIKO showcase, Day 1 `SprintDock`, collapsible 5-step `GlassSetupWizard`, `Start Chemistry` / `Upload Syllabus` / `Study Room` CTAs, optional Supabase Magic-Link Sign-In modal |
| `/today` | Active-course dashboard: capacity-packed Today queue vs Backlog recovery, Emergency Exam Prep Mode, due spaced reviews |
| `/onboarding` | Goal setup, exam/skill templates, MIKO customization, 12-language voice selector, calibration |
| `/plan` · `/plan/[id]` | Syllabus/PDF/image/paste builder, AI task structuring, course & chapter hierarchy editor |
| `/study/[id]` | Immersive fullscreen Study Room (timer, MIKO, environments, local camera, wake-word, white Whiteboard, notes, sources) |
| `/recall/[id]` | Knowledge verification via Oral (`saaras:v4`), Written, 4-option MCQ, Code Predict, or cropped answer photos |
| `/results/[id]` | Criterion-by-criterion recall feedback, evidence quotes, follow-up grading loop, XP/level celebration, next-task flow |
| `/roadmap` | Sequential chapter progression map with prior-task Boss Battle gating |
| `/calendar` | Daily time-blocking view, `Mon–Sun` weekly availability, exam countdown allocation, spaced review schedule |
| `/library` | Course-scoped PDF, image, DOCX, ZIP, video/audio repository, Sarvam Document Reader, `Translate & Hear`, ordered `Q1–QN` drill |
| `/tutor` | Standalone grounded AI Q&A studio, 1-on-1 **Live Voice Call**, 10-language `Translate & Speak`, pure `#FFFFFF` Whiteboard |
| `/challenges` | Claimable Daily Quests, Flashcard Revision, and gated Chapter Boss Battles |
| `/progress` | Course-scoped Recharts analytics & GitHub-style study consistency heatmap |
| `/rewards` | Live 3D MIKO Armory showcase, achievement meters, and transactional coin inventory shop |
| `/rooms` · `/rooms/[id]` | Private multiplayer lobby & Discord-style room (WebRTC All-Cams, MIKO Co-Host, synced timer, `#syllabus-timetable`) |
| `/settings` | 12-language voice switcher & preview strip, coaching tone, low-power / reduced-motion toggles, JSON export, local reset, cloud account deletion |

### API & Auth Endpoints (`17` `/api/*` + `/auth/callback`)

`/api/capabilities`, `/api/plan`, `/api/teach`, `/api/translate`, `/api/quiz`, `/api/grade`, `/api/speech/stt`, `/api/speech/tts`, `/api/materials/extract`, `/api/materials/analyze`, `/api/sessions/complete`, `/api/rooms`, `/api/rooms/ice`, `/api/rooms/join`, `/api/rooms/rtc`, `/api/rooms/shared`, `/api/account/delete`, and `/auth/callback`. See [`docs/api.md`](docs/api.md) for contracts.

---

## Design System & Performance Architecture

- **Visual Identity (`src/app/globals.css`, `docs/DESIGN_SYSTEM.md`, `design-system/doit-ai/MASTER.md`):** Linear Obsidian surface ladder (`#08090A`, `#0F1011`, `#141516`, `#18191A`, `#191A1B`, hairline `#23252A`, accessible `#4F5BC0`/`#5E6AD2` brand accent, `#27A644` active/success, `#E3B341` XP gold, `#8594AA` WCAG AA placeholders), frosted glass setup cards, pure `#FFFFFF` whiteboard paper, `overflow-x: clip`, and `.reduced-motion` + `prefers-reduced-motion` support.
- **Typography:** `Sora`, `Inter`, `Space Grotesk` (`tabular-nums`), `Oxanium`, `Noto Sans Telugu`, and `JetBrains Mono`.
- **Quick Actions (`Ctrl+K` / `Cmd+K`):** Accessible `CommandPalette` (`20` commands across all `12` navigation sections and `8` study environments).

---

## Database Schema & Offline-First Persistence

### Client Store (`src/lib/local/db.ts` — Dexie IndexedDB `doit_ai_db_v1`)
14 local tables power offline guest use: `profiles`, `courses`, `materials`, `chunks`, `topics`, `tasks`, `sessions`, `events`, `attempts`, `reviews`, `rewardLedger` (unique `&rewardKey`), `inventory`, `outbox` (syncing via `/api/sessions/complete`), and `rooms`.

### Optional Cloud PostgreSQL (`supabase/migrations/001..006.sql`)
- `001_core.sql`: `profiles`, `courses`, `materials`, `chunks`, `topics`, `tasks`, `sessions` (1 active session/owner partial index), `events`, `questions`, `attempts`, `reviews` (1 open review/topic).
- `002_rewards.sql`: Immutable `reward_ledger`, `inventory`, `usage`, and hardened `complete_study_session` RPC (`set search_path = public`, `auth.uid()` verification, XP/coin bounds).
- `003_rooms.sql`: Invite-hashed `rooms` and `room_members`.
- `004_policies.sql`: Idempotent Row-Level Security policies scoped to `auth.uid()`.
- `005_grants_and_room_insert.sql` & `006_fix_room_rls_and_grants.sql`: Fixes Postgres `42P17` RLS recursion and `42501` permissions via hardened `is_room_member`/`is_room_host`, adds `join_room_by_digest` RPC for non-admin invite joins, revokes `anon`/`authenticated` access to `usage`, restricts `reward_ledger` to `SELECT` for `authenticated`, and installs the `on_auth_user_created` profile trigger.

### Service Worker (`public/sw.js` — `doit-ai-shell-v7`)
Caches public shell routes and static `/_next/static/`, `/icons/`, `/wasm/`, `/models/` assets; explicitly bypasses `/api/*`, `/auth/*`, signed query params, Next.js RSC/prefetch/action requests, and `no-store`/`private` navigation responses.

---

## Privacy, Security & Anti-Cheating Guardrails

1. **Zero Biometric Storage:** Webcam streams stay strictly in browser memory (`MediaStream`); no images, landmarks, or presence video are saved or transmitted.
2. **AES-256-GCM Sealed Rubrics (`src/lib/server/rubricSeal.ts`):** Quiz rubrics and model answers are encrypted server-side (`v2.<iv>.<tag>.<ct>`) using `RUBRIC_SEAL_SECRET` (or an ephemeral `globalThis` secret, never reusing `SARVAM_API_KEY`); tampered or mismatched tokens are rejected with `403`.
3. **Origin, File & XSS Hardening:** `verifySameOrigin` blocks `Sec-Fetch-Site: cross-site`, `validateServerBufferSignature` verifies binary file/audio magic bytes, `docAiZip.ts` bounds ZIP inflation, and `SafeKatex` enforces `trust: false`, `maxSize: 500`, and `maxExpand: 100`.
4. **Guest & Account Controls:** One-click local reset (`IndexedDB` + `localStorage`) and JSON export in `/settings`, plus authenticated cloud profile + `auth.users` deletion via `POST /api/account/delete`.

---

## Local Setup & Deployment

### Prerequisites
- **Node.js** LTS (`v22+`) and **npm** (`v10+`)
- Optional for E2E tests: Chromium (`npx playwright install chromium`)

### Install & Run Locally

```bash
git clone https://github.com/abhiivarma/doit-ai.git
cd doit-ai
npm install
npm run setup:vision
cp .env.example .env.local   # Configure SARVAM_API_KEY, RUBRIC_SEAL_SECRET & optional Supabase keys
npm run dev
```

Open `http://localhost:3000`.

### Production Build & Cloud Setup (Vercel + Supabase)

1. Deploy the Next.js App Router project to Vercel and copy variables from `.env.example` into Project Settings (keep `SARVAM_API_KEY`, `RUBRIC_SEAL_SECRET`, and `SUPABASE_SECRET_KEY` server-only).
2. **Supabase SQL Setup:** Run `supabase/migrations/001_core.sql` through `006_fix_room_rls_and_grants.sql` in order inside the **Supabase SQL Editor**. Projects created from earlier migrations **must** run [`supabase/migrations/006_fix_room_rls_and_grants.sql`](supabase/migrations/006_fix_room_rls_and_grants.sql) to fix `42P17`/`42501` errors, enforce `complete_study_session` `auth.uid()` checks, and restrict `usage`/`reward_ledger` privileges.
3. **Auth Redirect Allowlist:** Add `<your-live-url>/auth/callback` (and `http://localhost:3000/auth/callback` for local testing) under Supabase **Authentication → URL Configuration**.

### Available NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js 16 development server |
| `npm run build` | Build optimized production bundle |
| `npm run start` | Start production server |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run lint` | Run ESLint with Next 16 / React 19 compiler rules |
| `npm run test` | Run Vitest unit & integration test suite (`tests/unit`, `tests/integration`) |
| `npm run test:e2e` | Run Playwright E2E suite across desktop Chromium & mobile `390×844` (`tests/e2e`) |
| `npm run setup:vision` | Copy PDF.js & MediaPipe WASM runtimes from `node_modules` into `public/wasm/` |

---

## Environment Configuration

Copy `.env.example` to `.env.local` (`.gitignore` excludes `.env` and `.env.*` while preserving `.env.example`—never commit real secrets):

```dotenv
SARVAM_API_KEY=
SARVAM_CHAT_MODEL=sarvam-105b
SARVAM_STT_MODEL=saaras:v4
SARVAM_TTS_MODEL=bulbul:v3
SARVAM_VOICE_TE=kavya
SARVAM_VOICE_EN=priya
RUBRIC_SEAL_SECRET=
AI_ENABLED=false
AI_FREE_CREDIT_LIMIT_INR=50
ENABLE_CLOUD_OCR=false
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
ENABLE_ROOMS=true
```

- **Offline Local Mode:** Keep `AI_ENABLED=false` (zero network cost).
- **Live Sarvam Mode:** Add `SARVAM_API_KEY`, set `RUBRIC_SEAL_SECRET` (32+ random chars for multi-worker consistency), set `AI_ENABLED=true`, and set `AI_FREE_CREDIT_LIMIT_INR` to your credit cap (`ENABLE_CLOUD_OCR=true` enables Document AI scanning).

---

## Project Structure

```text
doit ai/
├── design-system/doit-ai/       # Reconciled design-system master & onboarding specifications
├── docs/                        # API, architecture, component inventory, design system, privacy & user flows
├── public/
│   ├── icons/                   # App icons & vector marks
│   ├── models/                  # Optional local MediaPipe model path docs
│   ├── wasm/                    # PDF.js worker & MediaPipe WASM runtimes (setup:vision)
│   └── sw.js                    # Privacy-safe public shell Service Worker (doit-ai-shell-v7)
├── scripts/
│   └── setup-assets.mjs         # Copies PDF.js & MediaPipe WASM runtimes into public/wasm/
├── supabase/migrations/         # Optional Postgres + RLS migrations (001..006.sql)
├── src/
│   ├── app/                     # 18 App Router pages, /auth/callback, and 17 /api/* route handlers
│   ├── components/
│   │   ├── game/                # AnalyticsCharts, StudyHeatmap, ChapterRoadmap, InventoryShop, RoomBoard, RoomVideoStage
│   │   ├── miko/                # 3D Three.js MIKO (Robot, Face, Hands, Props), InteractiveMiko, StaticMiko, Caption, MikoDock
│   │   ├── providers/           # AppProvider (Dexie hydration, outbox sync, CommandPalette & toasts), SmoothScrollProvider
│   │   ├── recall/              # Recorder (saaras:v4 STT + VAD), AnswerPhotoCrop (canvas crop + Cloud OCR), Feedback
│   │   ├── setup/               # GlassSetupWizard (5-step frosted setup & syllabus ingestion)
│   │   ├── study/               # Timer, Controls, FocusStatus, PresenceCameraPanel, WakeWordListener, MikoVoiceCallPanel, Whiteboard, DigitalNotebook, SourceViewer, SprintDock, EnvironmentCanvas
│   │   └── ui/                  # AppShell, Button, CommandPalette, Dialog, OfflineBanner, ProgressRing, ScrollProgressBar, ScrollReveal, Toast
│   ├── features/
│   │   ├── game/                # XP/coins ledger, levels, daily challenges/streaks, room state helpers
│   │   ├── learning/            # Chunking, PDF extraction, docReader, videoExtract, questionSplit, planner, retrieve, rubric, reviews
│   │   ├── miko/                # 20-state animation mapper, 12-language phrases, speechQueue, sfx, wakeWord
│   │   ├── session/             # Session reducer, monotonic clock, checkpoints, cross-tab lock recovery, day1Sprint
│   │   └── vision/              # Camera capture, calibration, MediaPipe signals, TemporalVisionClassifier
│   ├── fixtures/                # Grounded offline courses (AP Intermediate Chemistry & Python Functions)
│   └── lib/
│       ├── contracts/           # Zod schemas, entities, session events
│       ├── i18n/                # 12 study languages (en-IN, 10 Indian regional languages, mixed-te-en) & transliteration helpers
│       ├── local/               # Dexie IndexedDB schema, active course persistence & guest demo seeding
│       ├── server/              # server-only Sarvam client, docAiZip, files, budget, rubricSeal, limits, prompts, roomStore, rtcStore
│       └── supabase/            # Optional SSR, admin & browser Supabase clients
└── tests/
    ├── unit/                    # 11 unit test files (clock, day1Sprint, normalFocusTimer, planner, rubric, speechQueue, studyBuddyMessages, syllabusChapters, vision, wakeWord, xp)
    ├── integration/             # 5 integration test files (completion, privacy, rooms, roomsSync, sarvam)
    └── e2e/                     # 7 Playwright E2E spec files (focus, gates, guest, offline, recall, rooms-cross-browser, setup-wizard)
```

---

## Verification & Current Test Scope

Verified on **Next.js `16.5.3` (Turbopack) + React `19.3.1`** after final edits (see [`STATUS.md`](STATUS.md) for full details):

- **TypeScript (`npm run typecheck`):** Passed (`tsc --noEmit`, exit `0`)
- **ESLint (`npm run lint`):** Passed (`eslint`, exit `0`)
- **Unit & Integration (`npm run test`):** Passed (**`16/16` test files, `67/67` tests passed** in `1.70s` across `clock`, `day1Sprint`, `normalFocusTimer`, `planner`, `rubric`, `speechQueue`, `studyBuddyMessages`, `syllabusChapters`, `vision`, `wakeWord`, `xp`, `completion`, `privacy`, `rooms`, `roomsSync`, and `sarvam`)
- **Production Build (`npm run build`):** Passed (**`34/34` static pages** generated in `455ms`; compiled in `2.8s`)
- **Browser E2E (`npm run test:e2e`):** Passed (**`18/18` Playwright tests** in `2.0m` across desktop `[chromium]` `9/9` and mobile `[mobile-chromium]` `390×844` `9/9` covering `focus`, `gates`, `guest`, `offline`, `recall`, `rooms-cross-browser`, and `setup-wizard` text + PNG OCR)
- **Live Server & API Crawl (`npm run start -- -p 3000 -H 127.0.0.1`):** Passed across `16` routes on desktop (`1280×720`) and mobile (`390×844`) (`32/32` HTTP `200`, `0` console/page/network errors, `0` horizontal overflow, `0` visible demo labels) plus live `HTTP 200` checks on `/api/capabilities` (`live_sarvam`, 7 products), `/api/translate` (`live_sarvam`), `/api/plan` (`live_sarvam`), `/api/teach` (`live_sarvam`), `/api/quiz`, and `/api/grade` (`live_sarvam`).
- **Hardware Caveat:** Automated headless Chromium runs do not attach physical webcam or microphone devices, so live camera MediaPipe tracking and live microphone speech capture should be verified interactively in desktop Chrome with local permissions enabled.
