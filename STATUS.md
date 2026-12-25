# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-25 · **Environment:** Node `v26.15.0`, npm `11.21.3`, Next.js `16.5.3` (App Router + Turbopack), Windows

> Reporting accuracy rule: Only behavior and checks directly run and verified in this workspace are listed as verified below. Blocked or simulated hardware/cloud dependencies are noted explicitly.

## Verified Checks (After Final Code Edit)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm.cmd run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (0 errors) |
| ESLint | `npm.cmd run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (0 errors, 0 warnings) |
| Unit & Integration | `npm.cmd run test` (`vitest run`) | 10 test files / 37 tests (`clock`, `rubric`, `xp`, `privacy`, `planner` + chunk sorting & AI ordered question synthesis, `wakeWord` + hearing check, `vision`, `completion`, `sarvam`, `rooms`) | **Passed** (10/10 files, 37/37 tests) |
| Production Build | `npm.cmd run build` (`next build`) | 30 routes compiled cleanly with `.env.local` (including `/api/materials/analyze`) | **Passed** (30 routes) |
| Browser E2E | `npm.cmd run test:e2e` (`playwright test` on port `3100`) | 12 specs (`focus`, `gates` route sweep + Discord cams/audio/hearing check/MIKO Q&A/AI ordered questions/timetable, `guest` landing hero, `offline`, `recall`) on Desktop Chromium & Mobile `390×844` | **Passed** (12/12 passed in 2.0m, 0 failed) |
| Live Sarvam TTS, Analyze & Tutor UI | Node probes + Playwright `/rooms/[id]` & `/tutor` checks on `http://localhost:3000` | Verified all 5 dropdown voices (`priya` 76c & 837c, `simran_en_edtech_bot`, `kavya`, `ritu`, `shubh` -> HTTP 200 `audio/wav` RIFF), `POST /api/materials/analyze` (`mode: "live_sarvam"` synthesizing sequential Q1–Q3 from both noisy exam papers and zero-question notes), `/tutor` sorted course source tabs + Q1–Q4 grid, and `/rooms/[id]` voice + `Quiz Us` (`CONSOLE_ERRORS: []`) | **Passed** |
| Secret Hygiene | PowerShell scan across `src/`, `docs/`, `tests/` | Zero raw API keys in source/docs; `SARVAM_API_KEY` stored only in gitignored `.env.local` | **Passed** (0 leaks) |

## Milestones & Implemented Systems

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Aesthetic | **Verified (UI + E2E + Visual Inspection)** | Linear Obsidian (`#08090A`, `#0F1011`, `#141516`, `#23252A`) chrome + GitHub Dark (`#0D1117`, `#161B22`, `#30363D`, `#3FB950`, `#58A6FF`) study plan & 12-week heatmap across all 29 routes. |
| 3D MIKO Companion | **Verified (UI + E2E + Visual Inspection)** | Sculpted pearl-ceramic Three.js/R3F bot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`) with transparent canvas (`gl={{ alpha: true }}`) and zero container background box in `MikoDock.tsx`, plus upgraded SVG fallback `StaticMiko.tsx`. |
| White Excalidraw Whiteboard | **Verified (UI + E2E)** | Pure white (`#FFFFFF`) dot-grid canvas (`Whiteboard.tsx`) with Pen, Highlighter Marker, Eraser, 5 ink colors, width picker, Undo, Clear, PNG Export, and KaTeX step-by-step replay (`Step 1/N`). |
| Study Room, SFX, Camera & Wake-Word | **Verified (Planner/Vision/Wake-Word Unit + E2E; Physical Camera/Mic unverified headless)** | Monotonic clock (`clock.ts`), cross-tab lock, fullscreen/visibility `STRICT_INTERRUPTION`, WebAudio SFX synthesizer (`sfx.ts`: start, pause, break, click, tab, chat, timetable, reward/complete fanfare, and 3-burst `shout` siren), auto-start local camera on **Start Studying** (unless turned off) with 3s away trigger & continuous 8s repeating spoken shout + siren loop, continuous `"Hey MIKO"` wake-word listener (`WakeWordListener.tsx`), and clickable top-HUD `Unmute MIKO`. Hardware webcam/mic streams were not attached in headless Chromium. |
| Live Sarvam AI & Voice Q&A | **Verified (Live `/api/teach`, `/api/speech/tts`, `/api/materials/analyze` `live_sarvam` + Playwright Stage UI; Physical Mic hardware capture unverified headless)** | Live Sarvam endpoints verified: `POST /api/teach` (`mode: "live_sarvam"` with natural spoken-word `TUTOR_SYSTEM_PROMPT` & recent-chat thread awareness) and `POST /api/materials/analyze` (`mode: "live_sarvam"` separating uploaded video/PDF questions cleanly). `POST /api/speech/tts` upgraded to `24 kHz` WAV streaming with `bulbul:v3` flagship voices (`priya` English default, `kavya` Telugu default, `ritu`, `shubh`) plus `bulbul:v4-flash` (`simran_en_edtech_bot`) up to `2000` chars (`TtsRequestSchema`). WebAudio `AudioContext.decodeAudioData` playback unlocked synchronously on stage clicks prevents Chrome autoplay blocks. `detectConversationalCheck` answers `"Can you hear me?"` immediately aloud (`"Yes, I am hearing you loud and clear!"`). Live browser microphone hardware speech capture was not attached in headless Chromium. |
| Video, Image & PDF Auto-Analyzer | **Verified (API `live_sarvam` + Unit + E2E; Physical media/codec browser decoding varies by codec)** | Uploading a **Video / Audio** (`videoExtract.ts` WebAudio `16 kHz` mono WAV -> `saaras:v4` STT or frame PNG -> Document AI OCR), **PDF** (`extract.ts` reading-order coordinate sort), or **Image** across `/rooms/[id]`, `/plan`, and `/library` automatically runs `/api/materials/analyze` (`sarvam-105b` with `3600–5400` token headroom), ignores raw question-paper codes (`2/2/3`, `[ ]`, `(ii)`), synthesizes fresh ordered practice questions (`sortQuestionsInOrder` `Q1..QN` even from zero-question notes), sorts chunks via `sortChunksInOrder`, and scopes `SourceViewer` cleanly by course on `/tutor` & `/study/[id]`. |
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

- Production server (`npm.cmd run start -- -p 3000`, `task-1717`) is running on `http://localhost:3000` with `.env.local` loaded from the latest production build.
- Direct Playwright verification against `http://localhost:3000/` -> **Try Chemistry** -> `http://localhost:3000/today` -> **Start Studying** -> `http://localhost:3000/study/task-cc-04` and `/rooms` -> `/rooms/[id]` (`Select Sarvam voice` + `Quiz Us`) succeeded with `CONSOLE_ERRORS: []`.
- If a pre-existing browser tab still holds an older cached Service Worker (`doit-ai-shell-v1` / `v2`), perform one hard refresh (`Ctrl+Shift+R`) so `doit-ai-shell-v3` activates cleanly.
