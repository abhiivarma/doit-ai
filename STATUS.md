# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-25 · **Environment:** Node `v26.15.0`, npm `11.21.3`, Next.js `16.5.3` (App Router + Turbopack), Windows

> Reporting accuracy rule: Only behavior and checks directly run and verified in this workspace are listed as verified below. Blocked or simulated hardware/cloud dependencies are noted explicitly.

## Verified Checks (After Final Code Edit)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm.cmd run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (0 errors) |
| ESLint | `npm.cmd run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (0 errors, 0 warnings) |
| Unit & Integration | `npm.cmd run test` (`vitest run`) | 14 test files / 54 tests (`clock`, `day1Sprint`, `rubric`, `xp`, `privacy`, `planner`, `syllabusChapters` + OCR markdown tables + advisory prose filter, `speechQueue` abort-safety, `wakeWord` + formal fullscreen return & language switch, `vision` + monotonic absence clock fix, `completion`, `sarvam` + `docAiZip`, `rooms`, `roomsSync`) | **Passed** (14/14 files, 54/54 tests) |
| Production Build | `npm.cmd run build` (`next build`) | 32 routes compiled cleanly with `.env.local` (including `/api/materials/analyze`, `/api/materials/extract`, `/api/rooms/rtc`, and `/api/rooms/shared`) | **Passed** (32 routes) |
| Browser E2E | `npm.cmd run test:e2e` (`playwright test` on port `3100`) | 18 specs (`focus`, `gates`, `guest`, `offline`, `recall`, `rooms-cross-browser` 6-char code join + per-browser `(You)` identity + synced sprint timer, `setup-wizard` PNG OCR + no Chemistry/Welcome leak) on Desktop Chromium & Mobile `390×844` | **Passed** (18/18 passed in 2.5m, 0 failed) |
| Live Sarvam Voice Call & Doc AI | Playwright `/tutor` Live Voice Call & `/library` PDF Doc AI checks (`http://localhost:3000`) | Verified **Start Voice Call** -> `POST /api/speech/tts` (`HTTP 200 audio/wav`), conversational `POST /api/teach` (`callMode: true`, `mode: "live_sarvam"`), `POST /api/materials/extract` (`mode: "live_sarvam"`), and `CALL_ERRORS: []` | **Passed** |
| Secret Hygiene | PowerShell scan across `src/`, `docs/`, `tests/`, `supabase/` | Zero raw API/Supabase keys in source/docs/migrations; keys stored only in gitignored `.env.local` | **Passed** (0 leaks) |

## Milestones & Implemented Systems

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Aesthetic | **Verified (UI + E2E + Visual Inspection)** | Linear Glassmorphism (`#05070C` atmospheric base, frosted `bg-[#101218]/65 backdrop-blur-2xl border-white/[0.12]` cards, `#F7F8F8` crisp foreground, `#5E6AD2` primary brand accent, `#27A644` status/tick fill) across landing 5-step `GlassSetupWizard` (`/` & `/onboarding`), Lenis smooth scroll, Day 1 `SprintDock`, and pure white `#FFFFFF` whiteboard canvas. |
| 3D MIKO Companion | **Verified (UI + E2E + Visual Inspection)** | Sculpted pearl-ceramic Three.js/R3F bot (`Robot.tsx`, `Face.tsx`, `Hands.tsx`, `Props.tsx`) with transparent canvas (`gl={{ alpha: true }}`) and zero container background box in `MikoDock.tsx`, plus upgraded SVG fallback `StaticMiko.tsx`. |
| White Excalidraw Whiteboard | **Verified (UI + E2E)** | Pure white (`#FFFFFF`) dot-grid canvas (`Whiteboard.tsx`) with Pen, Highlighter Marker, Eraser, 5 ink colors, width picker, Undo, Clear, PNG Export, and KaTeX step-by-step replay (`Step 1/N`). |
| Study Room, SFX, Camera & Hands-Free Mic | **Verified (Planner/Vision/Wake-Word/Fullscreen Unit + E2E; Physical Camera/Mic unverified headless)** | Monotonic clock (`clock.ts`), cross-tab lock, auto-fullscreen on Start Studying + pulsing RED ALERT banner & repeating `"Come on, come on!"` shout (`sfx.play('shout')` + spoken voice) on fullscreen exit, immediate `speechQueue.interrupt()` speech cut-off + formal welcome-back dialogue (`"Thank you for your return to fullscreen focus..."`) & session auto-resume on restoring fullscreen, automated hands-free always-on mic (`directListen`) + automatic spoken language switching (`"talk in Telugu"`), inline syllabus & AI practice questions inside Source tab, and 3s away shout loop. Hardware webcam/mic streams were not attached in headless Chromium. |
| Live Sarvam AI & Voice Q&A | **Verified (Live `/api/teach` `callMode`, `/api/speech/tts`, `/api/materials/analyze` + Playwright Voice Call UI; Physical Mic hardware capture unverified headless)** | Dedicated 1-on-1 **Live Voice Call** (`MikoVoiceCallPanel.tsx`) on `/tutor` lets students talk naturally back-and-forth without sending text messages (`callMode: true` + `VOICE_CALL_SYSTEM_PROMPT` + multi-turn `conversationHistory` + WebAudio `AnalyserNode` live bars + `Mute Mic` / `Interrupt` / `End Call` + Sarvam voice selector). `POST /api/speech/tts` streams `24 kHz` WAV using `bulbul:v3` flagship voices (`priya` / `kavya` / `ritu` / `shubh`) or `bulbul:v4-flash` (`simran_en_edtech_bot`) via WebAudio `AudioContext.decodeAudioData`. Live browser microphone speech capture requires desktop Chrome mic permissions and was not attached in headless Chromium. |
| Video, Image & PDF Auto-Analyzer | **Verified (Live `/doc-ai/v1` + `/api/materials/analyze` `live_sarvam` + Unit + E2E)** | Dedicated **Sarvam Document Reader** (`docReader.ts` -> `/api/materials/extract` -> `docAiZip.ts` Central Directory streaming ZIP parser + `files.ts` PDF/DOCX/TIFF/PNG/JPEG/WEBP/ZIP signatures), **Video / Audio** (`videoExtract.ts`), and local PDF.js across `/library`, `/tutor`, `/rooms/[id]`, and `/plan`. Automatically analyzes documents in ascending page order via `/api/materials/analyze` (`sarvam-105b`) to **Explain Topic in Class** (spoken class lecture + Whiteboard) or **Ask Direct Questions** (`Q1–QN` without verbatim paper copying). |
| Study Rooms (Cross-Browser WebRTC Stage + Synced Timer + AI Co-Host) | **Verified (Cloud + Guest Unified Sync, Server RTC Signaling, Shared Timer, Distinct `(You)` Identity, Multi-Tab & AI Stage; Physical WebRTC Camera/Mic streams require live browser permissions)** | Cross-browser `/api/rooms/rtc` HTTP WebRTC signaling (`rtcStore.ts`) + same-browser `BroadcastChannel` (`RoomVideoStage.tsx`) with bidirectional `recvonly`/`sendrecv` transceivers, polite-peer glare rollback, ICE buffering, and cam/mic renegotiation; unified Supabase `public.rooms`/`room_members` (`createSupabaseAdminClient()` bypasses pre-join RLS + `GET /api/rooms` account room listing) + shared server room registry (`/api/rooms/shared` + `roomStore.ts`) so both signed-in friend accounts and Guest/Incognito users join cleanly by 6-char code or direct room link without `"Room not found"`, with synced sprint timer, **MIKO AI Co-Host**, `#study-lounge`, `#syllabus-timetable`, and `#exam-schedule`. Physical webcam/mic streaming was not attached in headless Chromium. |
| Rewards Armory & Recall | **Verified (UI + E2E + Visual Inspection)** | Interactive live 3D MIKO showcase (`/rewards`) with live expression switcher (`Smile`, `Wave`, `Read`, `Celebrate`), achievement progress meters, collectible SVG artwork thumbnails (`InventoryShop.tsx`), and idempotent XP/Coins (`recall.spec.ts`). |

## Live vs. Local Mode Matrix

| Feature | Practice Demo (Offline / Zero Keys) | Live Sarvam (`.env.local` configured) | Current Workspace Status |
| :--- | :--- | :--- | :--- |
| Goal & Syllabus Structuring (`/api/plan`) | Deterministic chunk splitter | `sarvam-105b` JSON structuring (`medium` reasoning) | **Active (`live_sarvam`, high-headroom guard)** |
| Doubt Tutor & Whiteboard (`/api/teach`) | Grounded fixture explanations + KaTeX steps | `sarvam-105b` (`medium` reasoning) + formal tutor prompts + `/transliterate` + coerced `WhiteboardOp` fallback | **Active & E2E Tested (`focus.spec.ts`)** |
| Quiz & Grading (`/api/quiz`, `/api/grade`) | Authored Chemistry/Python rubrics | `sarvam-105b` for custom courses & paraphrases; fast deterministic fixture check | **Active & E2E Tested (`recall.spec.ts`)** |
| Speech Recognition & Voice TTS (`/api/speech/*`) | Browser `SpeechRecognition` + `speechSynthesis` fallback | `saaras:v4` STT + flagship `bulbul:v3` (`priya` / `kavya` / `ritu` / `shubh`) @ `24 kHz`, measured `0.95` formal pace | **Active (`live_sarvam`, `bulbul:v3` verified HTTP 200)** |
| Syllabus Image / Scan OCR (`/api/materials/extract`) | Image preview + manual editable notes | Sarvam Document AI (`/doc-ai/v1/job/parse`) | **Configured (`ENABLE_CLOUD_OCR=true`)** |
| Cloud Cross-Device Sync & Rooms | Local IndexedDB + Multi-Tab `BroadcastChannel` | Supabase Auth, Postgres RLS & Realtime | **Supabase Auth Ready** (`.env.local` configured; run `supabase/migrations/005_grants_and_room_insert.sql` in SQL Editor for Postgres grants) |

## Live Local Server Status

- Production server (`npm.cmd run start -- -p 3000`, `task-2765`) is running on `http://localhost:3000` with `.env.local` loaded from the latest production build.
- Direct Playwright verification against `http://localhost:3000/` -> **Try Chemistry** -> `http://localhost:3000/today` -> **Start Studying** -> `http://localhost:3000/study/task-cc-04` and `/rooms` -> `/rooms/[id]` (`Select Sarvam voice` + `Quiz Us`) succeeded with `CONSOLE_ERRORS: []`.
- If a pre-existing browser tab still holds an older cached Service Worker (`doit-ai-shell-v1` / `v2`), perform one hard refresh (`Ctrl+Shift+R`) so `doit-ai-shell-v3` activates cleanly.
