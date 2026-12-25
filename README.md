# DOIT AI — Stop planning. Start doing.

**A Gamified, Voice-Enabled AI Study Companion powered by MIKO & Sarvam AI**
Built for the **Sarvam AI Year-End Hackathon** · **Track:** *Stop Procrastinating* · **Budget:** *₹0 Out-of-Pocket Guardrail*
Repository: [https://github.com/abhiivarma/doit-ai](https://github.com/abhiivarma/doit-ai)

DOIT AI turns overwhelming syllabi (*"I still have Chemistry left"*) into one achievable, focused study block. An original floating 3D robot companion (**MIKO**) studies beside the learner, tracks presence locally on-device with zero webcam uploads, answers doubts visually on a pure-white interactive whiteboard, conducts multilingual oral/written recall checks grounded in source citations, and unlocks XP, coins, study rooms, and spaced reviews only after verified learning.

---

## Table of Contents

1. [Core Product Loop & Experience](#core-product-loop--experience)
2. [How We Used Sarvam AI](#how-we-used-sarvam-ai)
3. [How the App Works (Subsystems & Mechanics)](#how-the-app-works-subsystems--mechanics)
4. [Application Routes & Screens](#application-routes--screens)
5. [Design System & Performance Architecture](#design-system--performance-architecture)
6. [Database Schema & Offline-First Persistence](#database-schema--offline-first-persistence)
7. [Privacy, Security & Anti-Cheating Guardrails](#privacy-security--anti-cheating-guardrails)
8. [Local Setup & Scripts](#local-setup--scripts)
9. [Environment Configuration](#environment-configuration)
10. [Project Structure](#project-structure)
11. [Verification & Current Test Scope](#verification--current-test-scope)

---

## Core Product Loop & Experience

DOIT AI enforces a strict action-first workflow so learners spend seconds launching a block rather than hours re-planning:

```text
Syllabus / Notes / Image
        │
        ▼
[1. Structure] ──► /plan splits goal into 5–45m tasks with objectives & source citations
        │
        ▼
[2. Focus Room] ─► /study/[id] runs monotonic timer + local camera + MIKO + notes + whiteboard
        │
        ▼
[3. Recall Check]► /recall/[id] tests comprehension (typed, voice STT, or cropped answer photo)
        │
        ▼
[4. Verify & XP] ► /results/[id] grades criterion-by-criterion ──► +XP / Coins / +1d,+3d,+7d reviews
```

### Key Differentiators
- **Zero-Friction Guest Start (`<= 3` actions):** Land on `/` with zero login wall and zero unsolicited camera/microphone popups. Click **Try Chemistry** → **Start Studying**.
- **Two Transparent Modes (`Practice Demo` & `Live Sarvam`):** Runs 100% offline/locally with zero API keys using deterministic chemistry/Python rubrics (`practice_demo`), or connects live to Sarvam AI (`live_sarvam`) when `.env.local` is configured—always badged honestly in the HUD.
- **Original 3D Companion (`MIKO`) + Low-Power Fallback:** Sculpted procedural Three.js / React Three Fiber robot floating seamlessly with zero container card (`gl={{ alpha: true }}`), plus an SVG fallback (`StaticMiko`) for low-power devices.
- **Multilingual India-First Support:** Supports English (`en-IN`), Telugu (`te-IN`), and mixed Telugu-English (`mixed-te-en`) with automatic Romanized Telugu (`te-Latn`) captions.

---

## How We Used Sarvam AI

All Sarvam integrations live strictly on the server in `src/lib/server/sarvam.ts` (enforced by Next.js `import 'server-only'`). Secret API keys never enter browser bundles. Every `/api/*` route validates payloads with **Zod**, checks same-origin headers, enforces per-client sliding-window rate limits, sanitizes untrusted syllabus/answer text (`sanitizeUntrustedText`), and enforces an atomic INR budget cap (`src/lib/server/budget.ts`).

### 1. Sarvam Model & Endpoint Matrix

| Feature | App Route Handler | Sarvam Endpoint & Model | Behavior, Tuning & Fallback |
| :--- | :--- | :--- | :--- |
| **Course & Syllabus Planner** | `POST /api/plan` | `POST /v2/chat/completions`<br>`sarvam-105b` (`reasoning_effort: 'low'`) | Converts pasted syllabus text, PDF chunks, or OCR text into structured 5–45m tasks, chapter titles, learning objectives, and verified `sourceIds`. Falls back to deterministic chunk splitting in Practice Demo. |
| **Grounded Tutor & Whiteboard** | `POST /api/teach` | `POST /v2/chat/completions`<br>`sarvam-105b` + `/transliterate` | Returns grounded explanations with `[sourceId p.page]` citations, one worked example, one quick check question, and coerced/Zod-validated `WhiteboardOp[]` visual teaching steps. |
| **Quiz Generation (Sealed Rubric)** | `POST /api/quiz` | `POST /v2/chat/completions`<br>`sarvam-105b` | Uses fast authored fixture questions for bundled courses, or generates criterion-based viva/recall questions for custom syllabi while sealing rubrics server-side inside HMAC tokens (`src/lib/server/rubricSeal.ts`). |
| **Evidence-Backed Grading** | `POST /api/grade` | `POST /v2/chat/completions`<br>`sarvam-105b` | Grades typed, spoken, or handwritten photo-cropped answers criterion-by-criterion against source excerpts and the unsealed rubric. Accepts scientific paraphrases & `mixed-te-en`; computes totals deterministically in TypeScript; emits follow-up hints for partial scores. |
| **Voice Input (STT)** | `POST /api/speech/stt` | `POST /speech-to-text`<br>`saaras:v4` | Processes `<= 4 MB` audio clips (`<= 30s`) with binary signature verification (`validateServerBufferSignature`), domain `keyterms`, and automatic mode switching (`codemix` for `mixed-te-en`, `transcribe` for `en-IN`/`te-IN`). |
| **MIKO Voice Output (TTS)** | `POST /api/speech/tts` | `POST /text-to-speech`<br>`bulbul:v3` & `bulbul:v4-flash` | Streams `24 kHz` `audio/wav` using verified `bulbul:v3` flagship voices (`priya` English default, `kavya` Telugu default, `ritu`, `shubh`) or `bulbul:v4-flash` (`simran_en_edtech_bot`) up to `2,000` characters via WebAudio playback, with browser `speechSynthesis` fallback offline. |
| **Romanized Telugu Captions** | `/api/teach`, `/api/speech/stt`, `/api/speech/tts` | `POST /transliterate`<br>(`te-IN` → `en-IN`) | Attaches live `te-Latn` captions in JSON responses and `X-Romanized-Caption` headers (with deterministic local `toBasicRomanizedTelugu` fallback when offline). |
| **Question & Video Analyzer** | `POST /api/materials/analyze` | `POST /v2/chat/completions`<br>`sarvam-105b` (`ANALYZER_SYSTEM_PROMPT`) | Analyzes uploaded video transcripts (`videoExtract.ts` → `saaras:v4` STT / slide PNG OCR) or documents, separates multi-question text cleanly into standalone items (`separateQuestionsLocally`), and auto-submits tasks & timetables. |
| **MIKO Hearing Check & Co-Host** | Client & `/rooms/[id]` | `detectConversationalCheck` + `speechQueue` | Immediately replies aloud to `"Can you hear me?"` (`"Yes, I am hearing you loud and clear!"`), isolates room context so unrelated PDFs never leak, and analyzes extracts before asking ONE clean check question. |

### 2. Why `reasoning_effort: 'low'` & Coerced Pipelines Matter

- **Handwritten & Scan OCR (`POST /api/materials/extract`):** Uses Sarvam Document AI (`POST /doc-ai/v1/job/parse` → `/status`, `/results`, `/download-url`) with `confirmCloudOcr=true` and `node:zlib` ZIP/Markdown inflation for textbook photos, handwritten notes, or silent lecture slide frames.
- **Video / Audio Extraction (`src/features/learning/videoExtract.ts`):** Decodes uploaded `.mp4`/`.webm`/`.mov`/`.mp3`/`.wav` tracks into 16 kHz mono WAV for `POST /api/speech/stt` (`saaras:v4`), automatically runs `POST /api/materials/analyze` to separate embedded questions, and auto-submits courses, separated question cards, and dated exam timetables across `/rooms/[id]`, `/plan`, and `/library`.
- **Whiteboard Resilience:** AI-generated whiteboard operations in `/api/teach` pass through type normalization (`equation`/`math` → `formula`, `box`/`diagram` → `shape`), coordinate clamping, and `WhiteboardOpSchema` validation—synthesizing clean fallback visual cards automatically if raw model steps are sparse.
- **Anti-Injection Prompting (`src/lib/server/prompts/systemPrompts.ts`):** All system prompts treat uploaded textbook excerpts and student recall text strictly as untrusted data and forbid inventing citations or overriding rubric marks.

### 3. Atomic ₹0 Budget Protection (`src/lib/server/budget.ts`)

DOIT AI ships with `AI_ENABLED=false` by default and tracks spend against `AI_FREE_CREDIT_LIMIT_INR` using an atomic two-phase ledger:

| Operation | Verified Guard Rate (`SARVAM_RATES_INR`) |
| :--- | :--- |
| Chat (`sarvam-105b`) | `₹10.00 / 1M` input tokens · `₹25.00 / 1M` output tokens |
| Speech-to-Text (`saaras:v4`) | `₹0.49 / minute` |
| Text-to-Speech (`bulbul:v4-flash`) | `₹2.00 / 1,000` characters |
| Transliterate | `₹0.001 / call` |
| Document AI (`doc-ai/v1`) | `₹1.00 / page` (basic) |

1. Before any upstream call, `budgetGuard.tryReserve(requestId, est)` locks the worst-case upper-bound INR cost.
2. On success, `budgetGuard.reconcile(requestId, actualInr)` replaces the reservation with real token/character spend.
3. On error, timeout, or HTTP failure, `budgetGuard.release(requestId)` refunds the reservation cleanly.
4. `GET /api/capabilities` reports live availability and remaining INR budget safely without exposing secrets.

---

## How the App Works (Subsystems & Mechanics)

### 1. Deterministic Study Session & Monotonic Clock (`src/features/session/`)
- **Segment-Based Clock (`clock.ts`):** Focus time is calculated from closed `[startedAtMs, endedAtMs]` segments plus the open segment rather than fragile interval counters—so browser backgrounding or laptop sleep gaps freeze timing accurately without inflating study minutes.
- **Finite-State Reducer (`machine.ts`):** Governs `ready` → `focusing` ↔ `checking` ↔ `paused` / `break` → `recall` → `ended`.
- **Anti-Duplicate Tab Lock (`recovery.ts`):** Coordinates a cross-tab lock in storage so two open browser tabs cannot run competing timers for the same session.
- **15-Minute Checkpoints & Strict Focus:** Announces focus milestones (`checkpoints.ts`). When **Strict focus** is enabled, exiting fullscreen or switching browser tabs while focusing dispatches `STRICT_INTERRUPTION`, plays an `'alert'` chime, and triggers a spoken MIKO warning.

### 2. MIKO 3D Companion & Voice State Machine (`src/components/miko/`, `src/features/miko/`)
- **Procedural 3D Robot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`):** Built in Three.js / React Three Fiber with pearl-ceramic torso, glossy dark visor, luminous eyes driven by live smoothed webcam gaze (`gazeX`, `gazeY`), floating mitten hands, and context props (miniature book + pencil while reading/writing, cozy pillow during breaks). Draggable directly across the Study Room viewport.
- **20-State Animation Derivation (`animationState.ts`):** `deriveMikoStateFromContext()` maps live speech, listening, thinking, session state, phone detection, reading/writing posture, and head gaze into: `idle`, `floating`, `blinking`, `greeting`, `smiling`, `thinking`, `listening`, `speaking`, `reading`, `writing`, `looking_left`, `looking_right`, `looking_down`, `curious`, `concerned`, `encouraging`, `celebrating`, `sleeping`, `taking_a_break`, and `victory_dance`.
- **Audio Coordination & Rich WebAudio SFX (`speechQueue.ts`, `sfx.ts`):** Prioritized voice queue (`1–5`), WebAudio `unlockAudio()`, tactile feedback SFX (`start`, `pause`, `break`, `click`, `tab`, `chat`, `timetable`, `reward`, `complete`), loud 3-burst `shout` siren when absent, and a prominent top-HUD **Unmute MIKO** action whenever sound is muted.
- **Hands-Free Wake-Word Listener (`WakeWordListener.tsx`, `wakeWord.ts`):** Optional **`Hey MIKO Voice`** mode (persisted in `localStorage`) uses continuous Chrome `SpeechRecognition` (`detectWakePhrase`) matching `"Hey MIKO"`, `"Hey, hey MIKO"`, phonetic variations (`mico`, `meeko`, `meeco`, `mika`, `niko`), and the learner's custom agent name. Supports quick agreement checks (MIKO answers aloud and opens a 9s follow-up listening window) or direct trailing questions sent straight to `/api/teach` and rendered on the whiteboard.

### 3. On-Device Computer Vision (`src/features/vision/`)
- **Zero-Server Video Processing:** Opt-in browser pipeline using `@mediapipe/tasks-vision` (WASMs copied locally to `public/wasm/`), auto-starting cleanly when you click **Start Studying** (unless toggled **Camera Off** manually).
- **Models & Hardware Adaptation (`signals.ts`):**
  - `FaceLandmarker` (`minFaceDetectionConfidence: 0.62`, `minFacePresenceConfidence: 0.62`, `minTrackingConfidence: 0.58`, bounding-box size guard against wall textures), initializing GPU delegate first and falling back cleanly to CPU.
  - `EfficientDet-Lite0` COCO object detector (`book`, `cell phone`, `laptop`) sampled at `640×480` (~5 face checks/sec, ~1 object check/sec) for smooth performance on 8 GB Windows laptops.
- **Temporal Posture Classifier (`classifier.ts`):**
  - Smooths frames over a `4.5s` rolling window and detects `screen_likely`, `book_likely`, `possible_writing` (downward pitch with book/desk posture—never penalized), `phone_visible` (calm confirmation banner with **Still Studying** or **Allow Phone for Task**), and `away`.
  - Four consecutive missing-face frames transition cleanly to `'away'` (~0.9s). When nobody is in front of the camera for **3s**, MIKO plays a 3-burst alarm siren and shouts continuously every **8s** until you return (followed by a 3s cancelable auto-resume countdown).

### 4. Study Workspace Tools (`src/components/study/`, `src/components/recall/`)
- **Source Material Viewer:** Displays grounded textbook chunks with exact page badges.
- **Digital Notes (`DigitalNotebook.tsx`):** Task-scoped markdown notebook persisted locally in Dexie.
- **Pure-White Excalidraw-Style Whiteboard (`Whiteboard.tsx`):** High-contrast `#FFFFFF` dot-grid canvas with Pen, Highlighter, Eraser, 5 ink colors, variable stroke widths, Undo stack, Clear, PNG Export, KaTeX math step-by-step replay (`Step 1/N`), and one-click **Explain in Telugu**.
- **Voice Recorder & Answer Photo Crop (`Recorder.tsx`, `AnswerPhotoCrop.tsx`):** Live WebAudio `AnalyserNode` microphone waveform with optional silence auto-send + client-side canvas image cropper for submitting handwritten workbook answers.
- **8 Study Environments (`EnvironmentCanvas.tsx`):** Cozy Midnight Bedroom, Rainy Evening Desk, Japanese Study Room, Modern Library Hall (Level 3 unlock), Mountain Cabin, Linear Studio Lab, Orbital Study Pod, and Minimal Obsidian.

### 5. Gamification, Spaced Reviews & Study Rooms (`src/features/game/`, `src/features/learning/`)
- **Idempotent Reward Ledger (`xp.ts`):** Rewards are keyed uniquely in Dexie (`ownerId:taskId:type`) so refreshing or repeating checks never duplicates XP:
  - `+10 XP` + `5 coins`: Focus block completion
  - `+20 XP` + `10 coins`: First verified mastery (`>= 90%` verified accuracy; never awarded to `self_reported` skips)
  - `+5 XP` + `5 coins`: Due spaced-repetition review (`>= 70%` accuracy)
- **Spaced Repetition (`reviews.ts`):** Automatically schedules open topic reviews at **`+1d`**, **`+3d`**, and **`+7d`**.
- **Progression & Shop:** `100 XP / level`; Level 3 automatically unlocks **Modern Library Hall**; coins unlock cosmetic MIKO visors, floating accessories, shells, and environments from `SHOP_CATALOG`.
- **Dated Exam Timetable & Discord-Style Study Rooms (`planner.ts`, `RoomVideoStage.tsx`, `src/app/rooms/[id]/`, `/calendar`, `/plan`):**
  - Discord-style `/rooms/[id]` with live **All-Cams Video & Audio Stage** (`RTCPeerConnection` multi-tab video/audio streaming via `BroadcastChannel('doit-ai-rooms-rtc-<roomId>')` + **MIKO AI Co-Host** talking avatar tile + **AI Listen & Discuss** continuous speech listener that hears group discussions, answers spoken doubts via `/api/teach` + Sarvam TTS, and chimes in with follow-up questions), channels (`#study-lounge`, `#syllabus-timetable` upload + Exam Date & Time picker, `#exam-schedule` countdown links), synced sprint timer, and member presence sidebar (`Studying`, `Ready`, `Idle`, `Away`).
  - `buildDatedExamTimetable()` distributes uploaded syllabus chapters evenly from today until the chosen **Exam Date & Time**, automatically assigning daily study time windows and reserving final day(s) for Revision & Backlog recovery.
  - Standalone **AI Tutor (`/tutor`)** also supports **`Always-On Talk With MIKO`** and speaks follow-up check questions aloud after explaining doubts.

---

## Application Routes & Screens

| Route | Purpose |
| :--- | :--- |
| `/` | Action-first landing page with zero login/permission popups (**Try Chemistry**, **Create Course**) |
| `/today` | Primary focus dashboard: next recommended task, daily time budget check, due reviews, challenges |
| `/onboarding` | Goal setup, exam/skill path, MIKO customization, language/voice selector, calibration |
| `/plan` · `/plan/[id]` | Syllabus/PDF/image upload & parser, AI task structuring, course overview |
| `/study/[id]` | Full immersive focus workspace (timer, MIKO, environments, camera, wake-word, whiteboard, notes, sources) |
| `/recall/[id]` | Knowledge verification via typing, Sarvam voice STT, or cropped handwritten answer photos |
| `/results/[id]` | Criterion-by-criterion recall feedback, evidence quotes, XP/level celebration, next-task flow |
| `/roadmap` | Interactive visual syllabus progression map |
| `/calendar` | Daily time-blocking view, weekly availability, overdue/backlog recovery, spaced review schedule |
| `/library` | Organized PDF, textbook photo, handwritten scan, and extracted source chunk repository |
| `/tutor` | Standalone grounded AI Q&A & visual explanation studio with MIKO |
| `/challenges` | Daily challenges & streak tracking |
| `/progress` | Analytics charts (Recharts) & GitHub-style study consistency heatmap |
| `/rewards` | Live 3D MIKO customization showroom, achievement badges, and coin inventory shop |
| `/rooms` · `/rooms/[id]` | Private multiplayer study room lobby & synchronized focus sprints |
| `/settings` | Audio/voice preferences, low-power/reduced-motion toggles, JSON export, guest reset & deletion |

Additional backend & auth endpoints: `/api/capabilities`, `/api/plan`, `/api/teach`, `/api/quiz`, `/api/grade`, `/api/speech/stt`, `/api/speech/tts`, `/api/materials/extract`, `/api/sessions/complete`, `/api/rooms`, `/api/rooms/join`, `/api/account/delete`, and `/auth/callback`.

---

## Design System & Performance Architecture

- **Visual Identity (`src/app/globals.css`, `docs/DESIGN_SYSTEM.md`):** Pairs **Linear Obsidian** dark architectural surfaces (`#08090a`, `#0f1011`, `#141516`, `#23252a`, `#5e6ad2`) with **GitHub Dark** study progression surfaces (`#0d1117`, `#161b22`, `#30363d`, `#3fb950`, `#8dd6ff`), tabular numerals (`Space Grotesk`) for zero-jitter timers, **Sora** headings, **Inter** body typography, and **Noto Sans Telugu** Indic support.
- **Quick Actions (`Ctrl+K` / `Cmd+K`):** Global `CommandPalette` for instant navigation across study sessions, course uploads, AI tutor, rooms, progress, and settings.
- **8 GB Laptop Budget:** Heavy subsystems (`MikoCanvas`, PDF.js worker, MediaPipe WASM models, Recharts) load lazily on demand; welcome route stays lean and fast.

---

## Database Schema & Offline-First Persistence

### Client Store (`src/lib/local/db.ts` — Dexie IndexedDB `doit_ai_db_v1`)
Stores 14 local tables so the entire guest experience works offline: `profiles`, `courses`, `materials`, `chunks`, `topics`, `tasks`, `sessions`, `events`, `attempts`, `reviews`, `rewardLedger` (unique `&rewardKey`), `inventory`, `outbox`, and `rooms`.

### Optional Cloud PostgreSQL (`supabase/migrations/001..004.sql`)
When Supabase environment variables are supplied, four SQL migrations define strict relational & RLS policies:
- `001_core.sql`: `profiles`, `courses`, `materials`, `chunks`, `topics`, `tasks`, `sessions` (with partial unique index enforcing 1 active session per owner), `events`, `questions`, `attempts`, and `reviews` (1 open review per topic).
- `002_rewards.sql`: Immutable `reward_ledger`, `inventory`, and server completion RPC (`complete_study_session`).
- `003_rooms.sql`: Invite-hashed `rooms` and `room_members`.
- `004_policies.sql`: Row-Level Security policies scoped to `auth.uid()`.

### Service Worker (`public/sw.js` — `doit-ai-shell-v3`)
Precaches only public shell HTML & static versioned assets; explicitly skips `/api/*`, `/auth/*`, signed URLs, and Next.js App Router RSC payload fetches (`?_rsc` / `RSC: 1`).

---

## Privacy, Security & Anti-Cheating Guardrails

1. **Zero Biometric Storage:** Webcam streams remain strictly in memory (`MediaStream` inside the browser tab). No images, face landmarks, or embeddings are uploaded or saved.
2. **Strict Multi-Tab & Room Isolation:** Study rooms transmit only pseudonyms, ready states, synchronized timers, and verified XP deltas—never camera feeds, mic streams, private answers, or uploaded files.
3. **Server-Side Integrity:** Grading totals are calculated on the server, rubrics are HMAC-sealed inside `POST /api/quiz`, XP is verified via `POST /api/sessions/complete`, and guests can reset all local records or export JSON cleanly from `/settings`.

---

## Local Setup & Scripts

### Prerequisites
- **Node.js** LTS (`v22+` · verified locally on `v26.15.0`) and **npm** (`v10+` · verified on `v11.21.3`)
- Optional for E2E tests: Chromium (`npx playwright install chromium`)

### Install & Run

```bash
npm install
npm run setup:vision
npm run dev
```

Open `http://localhost:3000`.

### Available NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js 16 development server |
| `npm run build` | Build optimized production bundle (`29` routes) |
| `npm run start` | Start production server (`-p 3000`) |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run lint` | Run ESLint with Next 16 / React 19 compiler rules |
| `npm run test` | Run Vitest unit & integration test suite (`tests/unit`, `tests/integration`) |
| `npm run test:e2e` | Run Playwright E2E suite across desktop Chromium & mobile `390×844` (`tests/e2e`) |
| `npm run setup:vision` | Copy PDF.js & MediaPipe WASM runtimes from `node_modules` into `public/wasm/` |

---

## Environment Configuration

Copy `.env.example` to `.env.local` (`.gitignore` excludes `.env` and `.env.*` while preserving `.env.example`—never commit real keys):

```dotenv
SARVAM_API_KEY=
SARVAM_CHAT_MODEL=sarvam-105b
SARVAM_STT_MODEL=saaras:v4
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_VOICE_TE=sravani_te_companion
SARVAM_VOICE_EN=simran_en_edtech_bot
AI_ENABLED=false
AI_FREE_CREDIT_LIMIT_INR=50
ENABLE_CLOUD_OCR=false
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
ENABLE_ROOMS=true
```

- **Practice Demo Mode:** Keep `AI_ENABLED=false` (zero network cost).
- **Live Sarvam Mode:** Add your `SARVAM_API_KEY`, set `AI_ENABLED=true`, and set `AI_FREE_CREDIT_LIMIT_INR` to match your free credit cap (`ENABLE_CLOUD_OCR=true` enables Document AI scanning for uploaded images/scans).

---

## Project Structure

```text
doit ai/
├── docs/                        # Design system, architecture, API contracts, privacy & user flows
├── public/
│   ├── icons/                   # App icons & vector marks
│   ├── models/                  # Local MediaPipe model documentation
│   ├── wasm/                    # PDF.js worker & MediaPipe WASM binaries (setup:vision)
│   └── sw.js                    # Privacy-safe public shell Service Worker (doit-ai-shell-v3)
├── scripts/
│   └── setup-assets.mjs         # Copies PDF.js & MediaPipe WASM runtimes to public/wasm/
├── supabase/migrations/         # Optional Postgres + RLS migrations (001..004)
├── src/
│   ├── app/                     # Next.js 16 App Router pages & /api/* route handlers
│   ├── components/
│   │   ├── game/                # AnalyticsCharts, StudyHeatmap, ChapterRoadmap, InventoryShop, RoomBoard
│   │   ├── miko/                # 3D Three.js MIKO (Robot, Face, Hands, Props), StaticMiko, Caption, MikoDock
│   │   ├── providers/           # AppProvider (Dexie hydration, profile state, global Ctrl+K palette & toasts)
│   │   ├── recall/              # VoiceRecorder (STT + VAD waveform), AnswerPhotoCrop, Feedback
│   │   ├── study/               # Timer, Controls, FocusStatus, PresenceCameraPanel, WakeWordListener, Whiteboard, Notebook, Environments
│   │   └── ui/                  # AppShell, Button, CommandPalette, Dialog, OfflineBanner, ProgressRing, Toast
│   ├── features/
│   │   ├── game/                # XP/coins ledger, levels, streaks, local room BroadcastChannel sync
│   │   ├── learning/            # Chunking, PDF text extraction, planner scheduler, rubric grading, spaced reviews
│   │   ├── miko/                # Animation state machine, multilingual phrases, speechQueue, wakeWord detection
│   │   ├── session/             # Session reducer, monotonic clock, checkpoints, cross-tab lock recovery
│   │   └── vision/              # Camera permissions, calibration, MediaPipe signals, TemporalVisionClassifier
│   ├── fixtures/                # Grounded offline study sets (AP Intermediate Chemistry & Python Functions)
│   └── lib/
│       ├── contracts/           # Zod schemas & entity types
│       ├── i18n/                # English, Telugu & Romanized Telugu helpers
│       ├── local/               # Dexie IndexedDB schema & guest demo seeding
│       ├── server/              # server-only Sarvam client, INR budget guard, HMAC rubric sealing, rate/size limits
│       └── supabase/            # Optional SSR & browser Supabase clients
└── tests/
    ├── unit/                    # clock, planner, rubric, vision, wakeWord, xp tests
    ├── integration/             # completion, privacy, rooms, sarvam tests
    └── e2e/                     # Playwright specs (guest, focus, recall, offline, gates)
```

---

## Verification & Current Test Scope

The workspace was verified on **Next.js `16.5.3` (Turbopack) + React `19.3.1`** (`STATUS.md`):

- **TypeScript (`npm run typecheck`):** Passed (`0` errors)
- **ESLint (`npm run lint`):** Passed (`0` errors)
- **Unit & Integration (`npm run test`):** `10` test files / `35` tests passed (`clock`, `rubric`, `xp`, `planner`, `questionSplit`, `vision`, `wakeWord`, `privacy`, `completion`, `sarvam`, `rooms`)
- **Production Build (`npm run build`):** All `30` static/dynamic routes compiled cleanly
- **Browser E2E (`npm run test:e2e`):** `12/12` Playwright tests passed (`5.6m`) across desktop Chromium and mobile (`390×844`) covering guest start, study room controls, white whiteboard, Ask MIKO, Discord-style All-Cams stage + hearing checks + live AI Q&A + separated question extraction & `#syllabus-timetable` dated scheduling, recall follow-up grading, idempotent XP, offline recovery, and responsive layout gates.
- **Note on Hardware Tests:** Automated headless Chromium runs do not attach physical webcam or microphone hardware, so live webcam MediaPipe classification (`PresenceCameraPanel`) and live microphone wake-word speech recognition (`WakeWordListener`) were verified via unit tests and DOM/route compilation and should be tested interactively in desktop Chrome with local camera/microphone permissions.
