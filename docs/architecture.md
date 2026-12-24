# DOIT AI — Technical Architecture

## Runtime Separation
1. **Presentation (`src/app`, `src/components`)**: Next.js 16 App Router pages and React 19 UI components styled via Tailwind CSS v4 tokens. Heavy subsystems (`MikoCanvas`, PDF.js viewer, MediaPipe vision worker, Recharts) are dynamically imported on route demand so the welcome route stays instantaneous on 8GB RAM laptops.
2. **Pure Domain & State (`src/features`)**:
   - `session/`: Deterministic finite-state reducer (`machine.ts`), monotonic clock segment math (`clock.ts`), 15-minute active checkpoint scheduler (`checkpoints.ts`), cross-tab lock & crash recovery (`recovery.ts`).
   - `vision/`: Opt-in browser webcam capture, 4-step calibration, temporal rolling-window classifier (`book_likely`, `screen_likely`, `possible_writing`, `phone_visible`, `away`, `uncertain`, `camera_off`) running MediaPipe locally.
   - `learning/`: Local PDF.js extraction, chunking with page citations, capacity-aware task scheduler, deterministic practice rubric verifier, spaced repetition (`1/3/7d`).
   - `game/`: Idempotent XP ledger (`10` focus, `20` mastery, `5` review), levels (`100 XP/level`), daily streak calculation, virtual coins & unlockables.
3. **Persistence (`src/lib/local`, `src/lib/supabase`)**:
   - Dexie IndexedDB offline-first store with migrations, outbox queue, and clean reset/export/delete.
   - Optional Supabase PostgreSQL + RLS migrations (`supabase/migrations/001..004.sql`) when credentials are supplied.
4. **Server AI Adapter (`src/lib/server`)**:
   - Strictly server-only module (`import 'server-only'`) interfacing with Sarvam AI REST APIs (`v2/chat/completions`, `/speech-to-text`, `/text-to-speech`, `/transliterate`, `/doc-ai/v1`).
   - Zod request & response validation, ₹0 credit reservation/reconciliation guard, rate/size limits, and non-blocking Practice Demo fallback.
