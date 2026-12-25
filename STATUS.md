# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-25 · **Environment:** Node `v26.15.0`, npm `11.21.3`, Next.js `16.5.3` (App Router + Turbopack), Windows

> Reporting accuracy rule: Only behavior and checks directly run and verified in this workspace are listed as verified below. Blocked or simulated hardware/cloud dependencies are noted explicitly.

## Verified Checks (After Final Code Edit)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm.cmd run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (0 errors) |
| ESLint | `npm.cmd run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (0 errors, 0 warnings) |
| Unit & Integration | `npm.cmd run test` (`vitest run`) | 11 test files / 43 tests (`clock`, `day1Sprint`, `rubric`, `xp`, `privacy`, `planner` + chunk sorting & AI ordered question synthesis, `wakeWord` + hearing check, `vision`, `completion`, `sarvam` + `docAiZip`, `callMode` voice call, `rooms`) | **Passed** (11/11 files, 43/43 tests) |
| Production Build | `npm.cmd run build` (`next build`) | 30 routes compiled cleanly with `.env.local` (including `/api/materials/analyze` & `/api/materials/extract`) | **Passed** (30 routes) |
| Browser E2E | `npm.cmd run test:e2e` (`playwright test` on port `3100`) | 12 specs (`focus`, `gates` route sweep + Discord cams/audio/hearing check/MIKO Q&A/AI ordered questions/timetable, `guest` landing hero, `offline`, `recall`) on Desktop Chromium & Mobile `390×844` | **Passed** (12/12 passed in 2.2m, 0 failed) |
| Live Sarvam Voice Call & Doc AI | Playwright `/tutor` Live Voice Call & `/library` PDF Doc AI checks (`http://localhost:3000`) | Verified **Start Voice Call** -> `POST /api/speech/tts` (`HTTP 200 audio/wav`), conversational `POST /api/teach` (`callMode: true`, `mode: "live_sarvam"`), `POST /api/materials/extract` (`mode: "live_sarvam"`), and `CALL_ERRORS: []` | **Passed** |
| Secret Hygiene | PowerShell scan across `src/`, `docs/`, `tests/` | Zero raw API keys in source/docs; `SARVAM_API_KEY` stored only in gitignored `.env.local` | **Passed** (0 leaks) |

## Milestones & Implemented Systems

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Aesthetic | **Verified (UI + E2E + Visual Inspection)** | Pure Linear Design System (`#010102` / `#08090A` near-black canvas, 4-step `#0F1011` -> `#141516` -> `#18191A` -> `#191A1B` surface ladder, `#23252A` / `#34343A` hairlines, `#F7F8F8` inverse CTAs, signature `#5E6AD2` primary brand accent, `#27A644` semantic status dot) unified across all 29 routes + Lenis smooth scroll (`SmoothScrollProvider`, `ScrollProgressBar`, `ScrollReveal`) + Day 1 Sprint Launcher & `SprintDock` + `StudyHeatmap` emerald contribution graph + pure white `#FFFFFF` whiteboard canvas. |
| 3D MIKO Companion | **Verified (UI + E2E + Visual Inspection)** | Sculpted pearl-ceramic Three.js/R3F bot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`) with transparent canvas (`gl={{ alpha: true }}`) and zero container background box in `MikoDock.tsx`, plus upgraded SVG fallback `StaticMiko.tsx`. |
| White Excalidraw Whiteboard | **Verified (UI + E2E)** | Pure white (`#FFFFFF`) dot-grid canvas (`Whiteboard.tsx`) with Pen, Highlighter Marker, Eraser, 5 ink colors, width picker, Undo, Clear, PNG Export, and KaTeX step-by-step replay (`Step 1/N`). |
| Study Room, SFX, Camera & Wake-Word | **Verified (Planner/Vision/Wake-Word Unit + E2E; Physical Camera/Mic unverified headless)** | Monotonic clock (`clock.ts`), cross-tab lock, fullscreen/visibility `STRICT_INTERRUPTION`, WebAudio SFX synthesizer (`sfx.ts`: start, pause, break, click, tab, chat, timetable, reward/complete fanfare, and 3-burst `shout` siren), auto-start local camera on **Start Studying** (unless turned off) with 3s away trigger & continuous 8s repeating spoken shout + siren loop, continuous `"Hey MIKO"` wake-word listener (`WakeWordListener.tsx`), and clickable top-HUD `Unmute MIKO`. Hardware webcam/mic streams were not attached in headless Chromium. |
| Live Sarvam AI & Voice Q&A | **Verified (Live `/api/teach` `callMode`, `/api/speech/tts`, `/api/materials/analyze` + Playwright Voice Call UI; Physical Mic hardware capture unverified headless)** | Dedicated 1-on-1 **Live Voice Call** (`MikoVoiceCallPanel.tsx`) on `/tutor` lets students talk naturally back-and-forth without sending text messages (`callMode: true` + `VOICE_CALL_SYSTEM_PROMPT` + multi-turn `conversationHistory` + WebAudio `AnalyserNode` live bars + `Mute Mic` / `Interrupt` / `End Call` + Sarvam voice selector). `POST /api/speech/tts` streams `24 kHz` WAV using `bulbul:v3` flagship voices (`priya` / `kavya` / `ritu` / `shubh`) or `bulbul:v4-flash` (`simran_en_edtech_bot`) via WebAudio `AudioContext.decodeAudioData`. Live browser microphone speech capture requires desktop Chrome mic permissions and was not attached in headless Chromium. |
| Video, Image & PDF Auto-Analyzer | **Verified (Live `/doc-ai/v1` + `/api/materials/analyze` `live_sarvam` + Unit + E2E)** | Dedicated **Sarvam Document Reader** (`docReader.ts` -> `/api/materials/extract` -> `docAiZip.ts` Central Directory streaming ZIP parser + `files.ts` PDF/DOCX/TIFF/PNG/JPEG/WEBP/ZIP signatures), **Video / Audio** (`videoExtract.ts`), and local PDF.js across `/library`, `/tutor`, `/rooms/[id]`, and `/plan`. Automatically analyzes documents in ascending page order via `/api/materials/analyze` (`sarvam-105b`) to **Explain Topic in Class** (spoken class lecture + Whiteboard) or **Ask Direct Questions** (`Q1–QN` without verbatim paper copying). |
| Study Rooms (Discord-Style Video/Audio Stage + AI Co-Host + Timetable) | **Verified (Local Multi-Tab, Live AI E2E & Stage UI; WebRTC physical cam/mic capture unverified headless)** | Discord-inspired `/rooms/[id]` featuring `RoomVideoStage.tsx` ("all cams" video grid + live `RTCPeerConnection` multi-tab audio/video signaling via `BroadcastChannel('doit-ai-rooms-rtc-<roomId>')` + **MIKO AI Co-Host** talking tile + continuous `SpeechRecognition` discussion listener with 650ms echo cooldown & immediate spoken reply to any final utterance >=2 words + in-stage Sarvam voice dropdown), `#study-lounge` live chat & proactive AI check-ins/Q&A via `/api/teach`, `#syllabus-timetable` dated scheduling (`buildDatedExamTimetable`), `#exam-schedule` start links, and member status rail. Standalone `/tutor` and `/study/[id]` also configure `priya` / `kavya` preferences cleanly. Real physical webcam/mic peer streams require desktop Chrome permissions. |
| Rewards Armory & Recall | **Verified (UI + E2E + Visual Inspection)** | Interactive live 3D MIKO showcase (`/rewards`) with live expression switcher (`Smile`, `Wave`, `Read`, `Celebrate`), achievement progress meters, collectible SVG artwork thumbnails (`InventoryShop.tsx`), and idempotent XP/Coins (`recall.spec.ts`). |

## Live vs. Local Mode Matrix

| Feature | Practice Demo (Offline / Zero Keys) | Live Sarvam (`.env.local` configured) | Current Workspace Status |
| :--- | :--- | :--- | :--- |
| Goal & Syllabus Structuring (`/api/plan`) | Deterministic chunk splitter | `sarvam-105b` JSON structuring | **Active (`live_sarvam`, ₹50 guard)** |
| Doubt Tutor & Whiteboard (`/api/teach`) | Grounded fixture explanations + KaTeX steps | `sarvam-105b` + `/transliterate` + coerced `WhiteboardOp` fallback | **Active & E2E Tested (`focus.spec.ts`)** |
| Quiz & Grading (`/api/quiz`, `/api/grade`) | Authored Chemistry/Python rubrics | `sarvam-105b` for custom courses & paraphrases; fast deterministic fixture check | **Active & E2E Tested (`recall.spec.ts`)** |
| Speech Recognition & Voice TTS (`/api/speech/*`) | Browser `SpeechRecognition` + `speechSynthesis` fallback | `saaras:v4` STT + `bulbul:v3` / `bulbul:v4-flash` (`priya` / `simran_en_edtech_bot` / `kavya` / `ritu` / `shubh`) @ `24 kHz` | **Active (`live_sarvam`, 6/6 voices HTTP 200)** |
| Syllabus Image / Scan OCR (`/api/materials/extract`) | Image preview + manual editable notes | Sarvam Document AI (`/doc-ai/v1/job/parse`) | **Configured (`ENABLE_CLOUD_OCR=true`)** |
| Cloud Cross-Device Sync & Rooms | Local IndexedDB + Multi-Tab `BroadcastChannel` | Supabase Auth, Postgres RLS & Realtime | **Local Multi-Tab Active** (Supabase URL/keys unset) |

## Live Local Server Status

- Production server (`npm.cmd run start -- -p 3000`, `task-2087`) is running on `http://localhost:3000` with `.env.local` loaded from the latest merged production build.
- Direct Playwright verification against `http://localhost:3000/` -> **Try Chemistry** -> `http://localhost:3000/today` -> **Start Studying** -> `http://localhost:3000/study/task-cc-04` and `/rooms` -> `/rooms/[id]` (`Select Sarvam voice` + `Quiz Us`) succeeded with `CONSOLE_ERRORS: []`.
- If a pre-existing browser tab still holds an older cached Service Worker (`doit-ai-shell-v1` / `v2`), perform one hard refresh (`Ctrl+Shift+R`) so `doit-ai-shell-v3` activates cleanly.
