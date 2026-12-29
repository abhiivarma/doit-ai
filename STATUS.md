# DOIT AI — Live Status & Capability Matrix

**Last Updated:** 2026-12-29 · **Environment:** Windows, Next.js `16.5.3` (App Router + Turbopack), React `19.3.1`

> Reporting accuracy rule: Only checks directly executed and verified sequentially after the final application code edit are listed as verified below. Hardware webcam/mic capture and live Supabase SQL execution caveats are noted explicitly.

## Verified Checks (Final Release Pass by `@qa-release-dev`)

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm run typecheck` (`tsc --noEmit`) | Entire `src/` & `tests/` strict check | **Passed** (exit `0`) |
| ESLint | `npm run lint` (`eslint`) | React 19 / Next 16 compiler rules | **Passed** (exit `0`) |
| Unit & Integration | `npm run test` (`vitest run`) | 16 test files (`planner` 7, `speechQueue` 1, `syllabusChapters` 5, `privacy` 3, `roomsSync` 3, `completion` 1, `clock` 6, `wakeWord` 6, `vision` 6, `day1Sprint` 6, `xp` 3, `studyBuddyMessages` 5, `rooms` 2, `rubric` 3, `normalFocusTimer` 2, `sarvam` 8) | **Passed** (`16/16` files, `67/67` tests in `1.70s`) |
| Production Build | `npm run build` (`next build`) | Next.js `16.5.3` Turbopack production build | **Passed** (`34/34` static pages generated in `455ms`; compiled `2.8s`) |
| Browser E2E | `npm run test:e2e` (`playwright test` on `127.0.0.1:3100`) | 7 Playwright specs (`focus`, `gates`, `guest`, `offline`, `recall`, `rooms-cross-browser`, `setup-wizard` text + PNG OCR) across Desktop `[chromium]` (`9/9`) & Mobile `[mobile-chromium]` `390×844` (`9/9`) | **Passed** (`18/18` passed in `2.0m`) |
| Live Production Crawl & APIs | `npm run start -- -p 3000 -H 127.0.0.1` + Playwright crawl | 16 routes across Desktop (`1280×720`) & Mobile (`390×844`) + `GET /api/capabilities`, `POST /api/translate`, `POST /api/plan`, `POST /api/teach`, `POST /api/quiz`, `POST /api/grade` | **Passed** (`32/32` HTTP `200`, `0` console/page/network errors, `0` horizontal overflow, `0` visible demo labels; `/api/capabilities`, `/api/translate`, `/api/plan`, `/api/teach`, `/api/grade` `200` `live_sarvam`; `/api/quiz` `200`) |

## Implemented Systems (Verified Post-Fix State)

| System | Status | Details |
| :--- | :--- | :--- |
| Design System & Accessibility | **Verified (Build + E2E + Live Crawl)** | Linear Obsidian palette (`#08090A`, `#0F1011`, `#141516`, `#23252A`, `#4F5BC0`/`#5E6AD2`, `#27A644`) + frosted glass setup (`GlassSetupWizard`), WCAG AA contrast (`#8594AA` placeholders, `#4F5BC0` violet CTAs), `overflow-x: clip`, `.reduced-motion` transition neutralization, `Dialog` / `CommandPalette` focus traps + ARIA semantics, and `Toast` mobile `390×844` responsiveness. |
| 3D MIKO & Voice Pipeline | **Verified (Unit + Build + E2E; Physical Mic unattached headless)** | Sculpted Three.js/R3F bot (`gl={{ alpha: true }}`) + `StaticMiko` SVG fallback (`useId()` gradients), 20 synchronized states (`animationState.ts`), viewport-clamped `MikoDock` (`touch-none`), `speechQueue.ts` WebAudio `ctx.resume()` timeout + watchdog + 12-language `speechSynthesis` fallback, `sfx.stopAll()`, `MikoVoiceCallPanel`, and multilingual `WakeWordListener`. |
| White Whiteboard & Study Room | **Verified (Unit + E2E `focus.spec.ts`; Physical Webcam unattached headless)** | Pure `#FFFFFF` dot-grid `Whiteboard.tsx` (Pen, Highlighter, Eraser, 5 swatches, Undo, Clear, PNG Export, hardened `SafeKatex` `trust: false`, `Step 1/N`, `Explain in Telugu`), `SourceViewer` multi-page citation jumps, persistent mounted tabs, strict fullscreen return handling, cross-tab lock recovery, and `3s/3s/30s` (`2s/2s/8s` demo) presence checks. |
| All 7 Sarvam AI APIs & 12 Languages | **Verified (Unit/Integration + Live APIs + `setup-wizard.spec.ts`)** | `sarvam-105b` (LaTeX-safe JSON scanner + `reasoning_effort` retry + natural-language `userPrompt`), `saaras:v4` (`<= 8 MB` audio magic-byte validation + `'unknown'` auto-LID), `bulbul:v3` (`37` verified speakers + `bulbul:v4-flash` persona routing, `0.95` formal pace), `doc-ai:v1` (`<= 8 MB`, bounded ZIP inflation), `mayura:v1` (`<= 950`-char chunking), `transliterate`, and `text-lid` (`Latn` script guard) across `en-IN`, 10 Indian regional languages, and `mixed-te-en`. |
| Security, Privacy & Offline SW | **Verified (Unit/Integration + `offline.spec.ts`)** | `aes-256-gcm` sealed rubrics (`RUBRIC_SEAL_SECRET`), `verifySameOrigin` (`Sec-Fetch-Site: cross-site`), `Retry-After: 60` rate limits, `budgetGuard`, `public/sw.js` (`doit-ai-shell-v7`) RSC/prefetch/`no-store` bypass, Dexie outbox `/api/sessions/complete` reconciliation, and `001..006.sql` Supabase migrations (`006_fix_room_rls_and_grants.sql`). |
| Study Rooms, Gamification & Planning | **Verified (Unit/Integration + E2E `rooms-cross-browser` & `recall`)** | Cross-browser `/api/rooms/rtc` WebRTC + PeerJS All-Cams + `/api/rooms/ice` TURN/STUN relay + Supabase Realtime room sync, MIKO AI Co-Host, distinct `(You)` identity, wall-clock synced timer, peer syllabus hydration, course-scoped `/today`/`/library`/`/roadmap`/`/progress`/`/calendar`, sequential Boss Battle gating, transactional daily quest & Armory unlocks, and `+1d -> +3d -> +7d` spaced reviews. |

## Live vs. Local Mode Matrix

| Feature | Offline Local Mode (Zero Keys / Fallback) | Live Sarvam (`.env.local` configured) |
| :--- | :--- | :--- |
| Goal & Syllabus Structuring (`/api/plan`) | Deterministic chunk splitter | `sarvam-105b` JSON structuring (`HTTP 200` `live_sarvam` verified) |
| Doubt Tutor & Whiteboard (`/api/teach`) | Grounded fixture explanations + KaTeX steps (isolated by `CK-`/`CC-`/`PY-`) | `sarvam-105b` + `/text-lid` + `/transliterate` + coerced `WhiteboardOp` (`HTTP 200` `live_sarvam` verified) |
| Translation (`/api/translate`) | Transparent `practice_demo` indicator (no fake translation claims) | `mayura:v1` across 10 regional languages + `mixed-te-en` + `/text-lid` + `/transliterate` (`HTTP 200` `live_sarvam` verified) |
| Quiz & Grading (`/api/quiz`, `/api/grade`) | Authored Chemistry/Python + Unicode local rubrics (AES-256-GCM sealed) | `sarvam-105b` full-criterion grading + custom question generation (`recall.spec.ts` verified) |
| Speech Recognition & Voice TTS (`/api/speech/*`) | Browser `SpeechRecognition` + 12-language `speechSynthesis` fallback | `saaras:v4` STT + `bulbul:v3` / `bulbul:v4-flash` `24 kHz` WAV |
| Document & Video OCR (`/api/materials/extract`, `analyze`) | Local PDF.js + manual paste + deterministic ordered `Q1–QN` | Sarvam Document AI (`/doc-ai/v1`) + `saaras:v4` video audio + `sarvam-105b` analysis (`setup-wizard.spec.ts` PNG OCR verified) |
| Cloud Sync & Rooms | Local Dexie IndexedDB + `/api/rooms/shared` + `/api/rooms/rtc` | Supabase Auth (`/auth/callback`), `001..006.sql` RLS/RPCs, and `POST /api/account/delete` |

## Setup & Hardware Notes

- **Supabase SQL & Auth Allowlist:** When using Supabase Cloud Auth & Postgres, run `supabase/migrations/001_core.sql` through `006_fix_room_rls_and_grants.sql` in the Supabase SQL Editor and add `<origin>/auth/callback` to Supabase **Authentication → URL Configuration**.
- **Service Worker Cache:** `public/sw.js` runs `doit-ai-shell-v7`. If an older browser tab still holds an earlier Service Worker (`v1`..`v6`), perform one hard refresh (`Ctrl+Shift+R`).
- **Physical Hardware:** Headless Chromium E2E runs do not attach physical webcam or microphone streams; verify physical webcam MediaPipe posture checks (`PresenceCameraPanel`) and live microphone capture (`WakeWordListener` / `MikoVoiceCallPanel` / `RoomVideoStage`) interactively in desktop Chrome.
