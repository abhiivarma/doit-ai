# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-24 · **Environment:** Node `v26.15.0`, npm `11.21.3`, Next.js `16.5.3` (App Router + Turbopack), Windows

> Reporting accuracy rule: Only behavior and checks directly run and verified in this workspace are listed as verified below. Blocked or simulated hardware/cloud dependencies are noted explicitly.

## Verified Checks (After Final Code Edit)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm.cmd run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (0 errors) |
| ESLint | `npm.cmd run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (0 errors) |
| Unit & Integration | `npm.cmd run test` (`vitest run`) | 10 test files / 32 tests (`clock`, `rubric`, `xp`, `privacy`, `planner`, `wakeWord`, `vision`, `completion`, `sarvam`, `rooms`) | **Passed** (10/10 files, 32/32 tests) |
| Production Build | `npm.cmd run build` (`next build`) | 29 routes compiled cleanly with `.env.local` | **Passed** (29 routes) |
| Browser E2E | `npm.cmd run test:e2e` (`playwright test` on port `3100`) | 12 specs (`focus`, `gates` route sweep + interactive flows, `guest`, `offline`, `recall`) on Desktop Chromium & Mobile `390×844` | **Passed** (12/12 passed in 5.4m, 0 failed) |
| Secret Hygiene | PowerShell scan across `src/`, `docs/`, `tests/` | Zero raw API keys in source/docs; `SARVAM_API_KEY` stored only in gitignored `.env.local` | **Passed** (0 leaks) |

## Milestones & Implemented Systems

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Aesthetic | **Verified (UI + E2E + Visual Inspection)** | Linear Obsidian (`#08090A`, `#0F1011`, `#141516`, `#23252A`) chrome + GitHub Dark (`#0D1117`, `#161B22`, `#30363D`, `#3FB950`, `#58A6FF`) study plan & 12-week heatmap across all 29 routes. |
| 3D MIKO Companion | **Verified (UI + E2E + Visual Inspection)** | Sculpted pearl-ceramic Three.js/R3F bot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`) with transparent canvas (`gl={{ alpha: true }}`) and zero container background box in `MikoDock.tsx`, plus upgraded SVG fallback `StaticMiko.tsx`. |
| White Excalidraw Whiteboard | **Verified (UI + E2E)** | Pure white (`#FFFFFF`) dot-grid canvas (`Whiteboard.tsx`) with Pen, Highlighter Marker, Eraser, 5 ink colors, width picker, Undo, Clear, PNG Export, and KaTeX step-by-step replay (`Step 1/N`). |
| Study Room, Camera, Wake-Word & Timer | **Verified (Classifier/Wake-Word Unit + E2E; Physical Camera/Mic unverified headless)** | Monotonic clock (`clock.ts`), cross-tab lock, fullscreen/visibility `STRICT_INTERRUPTION` + verbal `'alert'` callouts, tightened `FaceLandmarker` + 4-missing-frame `'away'` transition with repeating spoken away alerts, continuous Web Speech wake-word listener (`WakeWordListener.tsx` / `wakeWord.ts` for `"Hey MIKO"` / custom name & agreement replies), clickable top-HUD `Unmute MIKO` safeguard, and persistent `PresenceCameraPanel`. Live hardware webcam inference and physical microphone wake-word speech capture were code-verified and unit-tested, while real camera/mic hardware devices were not attached in headless Chromium. |
| Live Sarvam AI & Voice Q&A | **Verified (Direct API probes + Live `/api/teach` E2E; Physical Mic hardware capture unverified headless)** | Live Sarvam endpoints tested directly via `node`: `POST /v2/chat/completions` (`sarvam-105b` with `reasoning_effort: 'low'` -> HTTP 200), `POST /speech-to-text` (`saaras:v4` -> HTTP 200), `POST /text-to-speech` (`bulbul:v4-flash` English `simran_en_edtech_bot` & `bulbul:v3` Telugu/English -> HTTP 200), `POST /transliterate` (HTTP 200), and `POST /doc-ai/v1/job/parse` (HTTP 201 job submission). Fixed `SARVAM_VOICE_TE` from rejected `ananya_te_customer` to verified `sravani_te_companion`. Implemented WebAudio real `AnalyserNode` waveform + auto-send silence VAD + browser `SpeechRecognition` fallback in `Recorder.tsx`, plus WebAudio `unlockAudio()` & chimes in `speechQueue.ts`. Real physical microphone speech capture in a live user environment could not be executed in headless Playwright without audio hardware. |
| Image/PDF Syllabus -> Course Creator | **Verified (PDF/Text + UI Plan E2E; Live Document AI PNG OCR tested cleanly on server endpoint)** | Direct syllabus/notes image upload (`.png`, `.jpg`, `.jpeg`, `.webp`, `.pdf`, `.txt`, `.md`) in `/plan`, `/onboarding`, and `/library` with live thumbnail preview, Sarvam Document AI (`/api/materials/extract`) ZIP/Markdown extraction + editable prompt review, and `/api/plan` course structuring. |
| Study Rooms (Multiplayer / Multi-Tab) | **Verified (Local Multi-Tab E2E)** | `/rooms` and `/rooms/[id]` support instant room creation (6-char invite codes), joining by code, shared focus timer (`Start Synced Sprint` / `Pause Sprint`), and participant XP leaderboard synced across browser tabs via `BroadcastChannel('doit-ai-rooms')` cleanly without fabricating participants. |
| Rewards Armory & Recall | **Verified (UI + E2E + Visual Inspection)** | Interactive live 3D MIKO showcase (`/rewards`) with live expression switcher (`Smile`, `Wave`, `Read`, `Celebrate`), achievement progress meters, collectible SVG artwork thumbnails (`InventoryShop.tsx`), and idempotent XP/Coins (`recall.spec.ts`). |

## Live vs. Local Mode Matrix

| Feature | Practice Demo (Offline / Zero Keys) | Live Sarvam (`.env.local` configured) | Current Workspace Status |
| :--- | :--- | :--- | :--- |
| Goal & Syllabus Structuring (`/api/plan`) | Deterministic chunk splitter | `sarvam-105b` JSON structuring | **Active (`live_sarvam`, ₹50 guard)** |
| Doubt Tutor & Whiteboard (`/api/teach`) | Grounded fixture explanations + KaTeX steps | `sarvam-105b` + `/transliterate` + coerced `WhiteboardOp` fallback | **Active & E2E Tested (`focus.spec.ts`)** |
| Quiz & Grading (`/api/quiz`, `/api/grade`) | Authored Chemistry/Python rubrics | `sarvam-105b` for custom courses & paraphrases; fast deterministic fixture check | **Active & E2E Tested (`recall.spec.ts`)** |
| Speech Recognition & Voice TTS (`/api/speech/*`) | Browser `SpeechRecognition` + `speechSynthesis` fallback | `saaras:v4` STT + `bulbul:v4-flash` (`sravani_te_companion` / `simran_en_edtech_bot`) | **Configured; Endpoints verified HTTP 200** |
| Syllabus Image / Scan OCR (`/api/materials/extract`) | Image preview + manual editable notes | Sarvam Document AI (`/doc-ai/v1/job/parse`) | **Configured (`ENABLE_CLOUD_OCR=true`)** |
| Cloud Cross-Device Sync & Rooms | Local IndexedDB + Multi-Tab `BroadcastChannel` | Supabase Auth, Postgres RLS & Realtime | **Local Multi-Tab Active** (Supabase URL/keys unset) |

## Live Local Server Status

- Production server (`npm.cmd run start -- -p 3000`, `task-853`) is running on `http://localhost:3000` with `.env.local` loaded.
- Direct Playwright verification against `http://localhost:3000/` -> **Try Chemistry** -> `http://localhost:3000/today` -> **Start Studying** -> `http://localhost:3000/study/task-cc-04` succeeded with `ERRORS: []` and `HTTP_ERRORS: []`.
- If a pre-existing browser tab still holds an older cached Service Worker (`doit-ai-shell-v1` / `v2`), perform one hard refresh (`Ctrl+Shift+R`) so `doit-ai-shell-v3` activates cleanly.
