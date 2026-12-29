# DOIT AI — UI & Application Architecture

## 1. Shell & Responsive Topology (`src/components/ui/AppShell.tsx`)

DOIT AI uses a **dual-mode workspace shell** pairing Linear Obsidian desktop navigation discipline with distraction-free fullscreen study focus.

### Landing Entry (`/`)
- Displays the hero interactive MIKO showcase (`InteractiveMiko`), Day 1 quick-start `SprintDock`, and the 5-step frosted glass `GlassSetupWizard` (`bg-[#101218]/65 backdrop-blur-2xl border-white/[0.12]`) with zero login wall and zero unsolicited camera/microphone popups.

### Desktop Shell (`>= 768px`, tuned for `1366×768`+)
- **Left Navigation Rail (`236px` sticky):**
  - DOIT AI mark + `Live Sarvam` / `Practice Demo` capability badge
  - `12` primary routes (`NAV_ITEMS`): `Dashboard (/today)`, `Study Room (/study/next)`, `My Courses (/plan)`, `Learning Roadmap (/roadmap)`, `Materials (/library)`, `AI Tutor (/tutor)`, `Calendar (/calendar)`, `Challenges (/challenges)`, `Study Rooms (/rooms)`, `Analytics (/progress)`, `Rewards (/rewards)`, `Settings (/settings)`
  - Bottom Level & XP summary card linking to `/rewards`
- **Top Context Bar (`56px` height):**
  - Current date (`en-IN` formatted client-side via `useSyncExternalStore`)
  - Quick Command Palette trigger (`Ctrl+K` / `Cmd+K`) opening `CommandPalette` (`20` actions across all sections & environments)
  - Live indicators: Streak (`#E3B341`), Total XP (`#5E6AD2`), Study Coins, Profile / Guest badge linking to `/settings`
- **Main Content Canvas:** Max width `1240px` centered inside the remaining viewport (`#main-content` skip-link target).

### Mobile Shell (`< 768px`, tuned for `390×844`)
- Single-column layout (`overflow-x: clip`) with sticky top header (`min-w-0` responsive pills and slide-out accessible navigation drawer covering all `12` routes).
- Fixed bottom navigation bar (`z-30`) with `5` primary tabs (`Dashboard`, `Study`, `Roadmap`, `Materials`, `Progress`) and `>= 44px` touch targets.

### Fullscreen Study Mode (`/study/[id]`)
- Uses `AppShell fullscreen={true}`, hiding the left sidebar and top nav chrome during focus blocks.
- Three-zone layout:
  1. **Top HUD Bar:** Task title (`max-w-full sm:max-w-md` responsive), Study Room language selector, tabular Focus Timer (`Space Grotesk`), checkpoint indicator, Mode badge (`Practice Demo` / `Live Sarvam`), and `Unmute MIKO` / Camera / Mic / Fullscreen status pills.
  2. **Center Workspace:** Split/tabbed stage showing `EnvironmentCanvas` backdrop + `SourceViewer` / `DigitalNotebook` / pure `#FFFFFF` `Whiteboard` (kept mounted across tab switches so notes and ink strokes persist) / `PresenceCameraPanel`.
  3. **Draggable MIKO Dock & Bottom Dock:** Floating 3D MIKO (or `StaticMiko` fallback) inside viewport-clamped `MikoDock`, plus `Controls` (`Pause/Resume`, `Take Break`, `Ask MIKO`, `Finish Topic`, `Exit`).

---

## 2. Route & Screen Consolidation Map (`18` Page Routes)

| Route | Covered Experiences |
| :--- | :--- |
| `/` | Interactive Welcome Hero, Day 1 `SprintDock`, 5-step `GlassSetupWizard`, Guest sample starters (`Try Chemistry`, `Try Python`), Optional Supabase Magic-Link Sign-In Modal |
| `/onboarding` | Goal setup, exam/skill selection, MIKO customization, 12-language voice selector, calibration |
| `/today` | Course-scoped Dashboard, Today's capacity-packed plan vs Backlog recovery, Emergency Exam Prep Mode, due spaced reviews |
| `/plan` & `/plan/[id]` | Syllabus/PDF/image/paste builder, AI task structuring, course & chapter hierarchy editor with draft-safe input editing |
| `/roadmap` | Sequential Duolingo-style Chapter Roadmap (`Course -> Chapter -> Topic -> Boss Battle` with strict prior-task Boss gating) |
| `/library` | Course-scoped PDF/image/DOCX/ZIP/video/audio repository, Sarvam Document Reader & local PDF.js extraction, `Translate & Hear` brief, ordered AI practice questions (`Q1–QN`) |
| `/tutor` | Grounded AI Q&A studio (`Ask MIKO`), 1-on-1 **Live Voice Call** (`MikoVoiceCallPanel`), `Translate & Speak` (10 Indian languages), pure `#FFFFFF` AI Whiteboard, clickable citations |
| `/calendar` | Daily time-blocking timetable (`Mon–Sun` weekday budget support), exam countdown allocation, overdue/backlog recovery, spaced review schedule |
| `/study/[id]` | Immersive Study Room, auto-fullscreen & strict focus recovery, Pomodoro/Stopwatch/Custom timer, local MediaPipe vision, always-on wake-word, white Whiteboard, Digital Notes, Source Viewer |
| `/recall/[id]` | Knowledge verification via Oral (`saaras:v4`), Written, MCQ (4 options), Code Predict, or Cropped Handwritten Photo (`AnswerPhotoCrop` + optional Cloud OCR) |
| `/results/[id]` | Criterion-by-criterion recall feedback, quoted evidence, source citations, follow-up verification loop, atomic XP/level/coin celebration, Next Task flow |
| `/progress` | Course-scoped analytics charts (Recharts) & GitHub-style study activity heatmap |
| `/challenges` | Daily Quests (transactional coin claiming via `rewardLedger`), Flashcard Revision, and gated Chapter Boss Battles |
| `/rewards` | Live 3D MIKO Armory (`/rewards`), achievement progress (`:mastery` verified), and transactional coin inventory shop |
| `/rooms` & `/rooms/[id]` | Private multiplayer lobby (6-char invite code, guest + cloud sync) & Discord-style Study Room (WebRTC All-Cams stage, MIKO AI Co-Host, synced timer, `#study-lounge`, `#syllabus-timetable`, `#exam-schedule`) |
| `/settings` | 12-language voice switcher & preview strip, MIKO rename, coaching tone, low-power / reduced-motion toggles, demo presence threshold toggle, JSON export, full local reset, cloud account deletion |

---

## 3. State & Data Boundaries

1. **Session Reducer (`src/features/session/machine.ts`):** Pure reducer managing `ready | focusing | checking | paused | break | recall | feedback | ended`, closed elapsed segments (`clock.ts`), 15-minute/halfway checkpoints (`checkpoints.ts`), and cross-tab lock recovery (`recovery.ts`).
2. **Local Persistence (`src/lib/local/db.ts`):** Dexie IndexedDB (`doit_ai_db_v1`, 14 tables) with transactional `completeStudyTaskAtomically`, idempotent `&rewardKey` ledger, and `/api/sessions/complete` outbox reconciliation.
3. **Server AI Adapter (`src/lib/server/sarvam.ts`):** Strictly server-only (`import 'server-only'`) integration across all 7 Sarvam AI APIs with Zod validation, INR budget guard, AES-256-GCM rubric sealing, and Practice Demo fallback.
4. **Local Computer Vision (`src/features/vision/`):** In-browser `@mediapipe/tasks-vision` (`FaceLandmarker` + `EfficientDet-Lite0` probing local `/models/*` before CDN fallback) running a throttled `setTimeout` loop with zero frame uploads.
