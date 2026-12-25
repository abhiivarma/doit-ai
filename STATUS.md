# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-24 · **Environment:** Node `v26.15.0`, npm `11.21.3`, Next.js `16.5.3` (App Router + Turbopack), Windows

> Reporting accuracy rule: Only behavior and checks directly run and verified in this workspace are listed as verified below. Blocked or simulated hardware/cloud dependencies are noted explicitly.

## Verified Checks (After Final Code Edit)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm.cmd run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (0 errors) |
| ESLint | `npm.cmd run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (0 errors) |
| Unit & Integration | `npm.cmd run test` (`vitest run`) | 10 test files / 35 tests (`clock`, `rubric`, `xp`, `privacy`, `planner` + question separation, `wakeWord` + hearing check, `vision`, `completion`, `sarvam`, `rooms`) | **Passed** (10/10 files, 35/35 tests) |
| Production Build | `npm.cmd run build` (`next build`) | 30 routes compiled cleanly with `.env.local` (including `/api/materials/analyze`) | **Passed** (30 routes) |
| Browser E2E | `npm.cmd run test:e2e` (`playwright test` on port `3100`) | 12 specs (`focus`, `gates` route sweep + Discord cams/audio/hearing check/MIKO Q&A/question separation/timetable, `guest`, `offline`, `recall`) on Desktop Chromium & Mobile `390×844` | **Passed** (12/12 passed in 5.6m, 0 failed) |
| Secret Hygiene | PowerShell scan across `src/`, `docs/`, `tests/` | Zero raw API keys in source/docs; `SARVAM_API_KEY` stored only in gitignored `.env.local` | **Passed** (0 leaks) |

## Milestones & Implemented Systems

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Aesthetic | **Verified (UI + E2E + Visual Inspection)** | Linear Obsidian (`#08090A`, `#0F1011`, `#141516`, `#23252A`) chrome + GitHub Dark (`#0D1117`, `#161B22`, `#30363D`, `#3FB950`, `#58A6FF`) study plan & 12-week heatmap across all 29 routes. |
| 3D MIKO Companion | **Verified (UI + E2E + Visual Inspection)** | Sculpted pearl-ceramic Three.js/R3F bot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`) with transparent canvas (`gl={{ alpha: true }}`) and zero container background box in `MikoDock.tsx`, plus upgraded SVG fallback `StaticMiko.tsx`. |
| White Excalidraw Whiteboard | **Verified (UI + E2E)** | Pure white (`#FFFFFF`) dot-grid canvas (`Whiteboard.tsx`) with Pen, Highlighter Marker, Eraser, 5 ink colors, width picker, Undo, Clear, PNG Export, and KaTeX step-by-step replay (`Step 1/N`). |
| Study Room, SFX, Camera & Wake-Word | **Verified (Planner/Vision/Wake-Word Unit + E2E; Physical Camera/Mic unverified headless)** | Monotonic clock (`clock.ts`), cross-tab lock, fullscreen/visibility `STRICT_INTERRUPTION`, WebAudio SFX synthesizer (`sfx.ts`: start, pause, break, click, tab, chat, timetable, reward/complete fanfare, and 3-burst `shout` siren), auto-start local camera on **Start Studying** (unless turned off) with 3s away trigger & continuous 8s repeating spoken shout + siren loop, continuous `"Hey MIKO"` wake-word listener (`WakeWordListener.tsx`), and clickable top-HUD `Unmute MIKO`. Hardware webcam/mic streams were not attached in headless Chromium. |
| Live Sarvam AI & Voice Q&A | **Verified (Live `/api/teach` + `/api/materials/analyze` `live_sarvam` + API probes; Physical Mic hardware capture unverified headless)** | Live Sarvam endpoints verified: `POST /api/teach` (`mode: "live_sarvam"` with streamlined `TUTOR_SYSTEM_PROMPT` & `3200–4500` token headroom analyzing raw chunks instead of pasting verbatim) and `POST /api/materials/analyze` (`mode: "live_sarvam"` separating uploaded video/PDF questions cleanly). `detectConversationalCheck` answers `"Can you hear me?"` immediately aloud (`"Yes, I am hearing you loud and clear!"`). Direct `node` probes verified `saaras:v4`, `bulbul:v4-flash` / `bulbul:v3`, `/transliterate`, and `/doc-ai/v1/job/parse`. |
| Video, Image & PDF Auto-Analyzer | **Verified (API `live_sarvam` + Unit + E2E; Physical media/codec browser decoding varies by codec)** | Uploading a **Video / Audio** (`videoExtract.ts` WebAudio `16 kHz` mono WAV -> `saaras:v4` STT or frame PNG -> Document AI OCR), **PDF**, or **Image** across `/rooms/[id]`, `/plan`, and `/library` automatically runs `/api/materials/analyze` (`sarvam-105b` + `separateQuestionsLocally`), separates standalone questions, builds study tasks + dated Exam Timetables, and submits cleanly. |
| Study Rooms (Discord-Style Video/Audio Stage + AI Co-Host + Timetable) | **Verified (Local Multi-Tab & Live AI E2E + Unit; WebRTC cam/mic stream capture unverified headless)** | Discord-inspired `/rooms/[id]` featuring `RoomVideoStage.tsx` ("all cams" video grid + live `RTCPeerConnection` multi-tab audio/video signaling via `BroadcastChannel('doit-ai-rooms-rtc-<roomId>')` + **MIKO AI Co-Host** talking tile + continuous discussion listener), `#study-lounge` live chat & proactive AI check-ins/Q&A via `/api/teach`, `#syllabus-timetable` dated scheduling (`buildDatedExamTimetable`), `#exam-schedule` start links, and member status rail. Standalone `/tutor` also upgraded with **Always-On Talk With MIKO** + spoken check questions. Real physical webcam/mic peer streams require desktop Chrome permissions. |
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

- Production server (`npm.cmd run start -- -p 3000`, `task-1361`) is running on `http://localhost:3000` with `.env.local` loaded.
- Direct Playwright verification against `http://localhost:3000/` -> **Try Chemistry** -> `http://localhost:3000/today` -> **Start Studying** -> `http://localhost:3000/study/task-cc-04` succeeded with `ERRORS: []` and `HTTP_ERRORS: []`.
- If a pre-existing browser tab still holds an older cached Service Worker (`doit-ai-shell-v1` / `v2`), perform one hard refresh (`Ctrl+Shift+R`) so `doit-ai-shell-v3` activates cleanly.
