# DOIT AI — UI & Application Architecture

## 1. Shell & Responsive Topology

DOIT AI uses a **dual-mode workspace shell** inspired by Linear (desktop navigation discipline) and LifeAt / Spirit City (zero-clutter fullscreen study focus).

### Desktop Shell (`>= 1024px`, tuned for `1366×768`)
- **Left Navigation Rail (`240px`, collapsible to `68px`):**
  - DOIT AI geometric brand mark + Practice/Live mode pill
  - Primary routes: `Home (/)`, `Today (/today)`, `Study Room (/study/[id])`, `Courses & Plan (/plan)`, `Roadmap (/roadmap)`, `Materials (/library)`, `AI Tutor (/tutor)`, `Calendar (/calendar)`, `Challenges (/challenges)`, `Study Rooms (/rooms)`, `Analytics (/progress)`, `Rewards (/rewards)`, `Settings (/settings)`
  - Bottom compact user/guest status card (Level, XP bar, Reset/Profile trigger)
- **Top Context Bar (`56px` height):**
  - Current date & learner timezone
  - Quick Command Palette trigger (`Cmd/Ctrl + K`)
  - Live indicators: Streak flame (`#FBBF24`), Total XP (`#B4A1FF`), Study Coins (`#FBBF24`), Notifications popover, Profile / Guest badge
- **Main Content Canvas:** Max width `1240px` centered inside remaining viewport with generous `24px` gutters.

### Mobile Shell (`< 768px`, tuned for `390×844`)
- Single-column layout with sticky compact top bar (`48px`: brand mark, XP/Streak chip, search icon).
- Fixed bottom navigation bar (`64px + safe-area-inset-bottom`) with 5 core tabs (`Today`, `Study`, `Roadmap`, `Library`, `More` drawer) and `>= 44px` touch targets.
- Inside **Study Room**, bottom bar stays docked above mobile keyboard/safe-area so Timer + Pause remain reachable at all times.

### Fullscreen Study Mode (`/study/[id]`)
- Automatically hides left sidebar and top marketing/nav chrome when entering Study Room.
- Three-zone immersive layout:
  1. **Top HUD Bar:** Task title, Course/Chapter breadcrumb, Tabular Focus Timer (`Space Grotesk`), Next Checkpoint indicator, Mode badge (`Practice Demo` / `Live Sarvam`), Camera / Mic / Online verbal status pills.
  2. **Center Workspace:** Split or tabbed stage showing the Study Environment backdrop + Zoomable Source/PDF Viewer / Digital Notes / Interactive Excalidraw-inspired AI Whiteboard.
  3. **Draggable MIKO Anchor & Bottom Dock:** Floating 3D MIKO (or SVG fallback) pinned to a draggable corner with a `Reset Position` button; centered bottom control bar with `Pause/Resume`, `Take Break`, `Ask MIKO`, `Finish Topic`, and `Exit`.

---

## 2. Route & Screen Consolidation Map (All 50 Required Experiences)

Per Phase 8 ("Related screens may share routes, tabs, dialogs and reusable components. Do not create 50 unnecessary independent pages"), all 50 experiences map cleanly onto focused Next.js App Router routes:

| Route | Covered Required Screens & Experiences |
| :--- | :--- |
| `/` | 01 Landing / Interactive Welcome, 02 Login & Guest Register Modal, 03 Guest Demonstration (`Try Chemistry`), 07/08 Quick MIKO & Language preview |
| `/onboarding` | 04 Interactive Onboarding, 05 Examination Selection, 06 Professional Skill Selection (`Python functions`), 07 AI Companion Customization, 08 Language & Voice Selection, 09 Camera & Mic Calibration |
| `/today` | 10 Main Dashboard, 11 Today's Study Plan, 44 Backlog Recovery Banner, 45 Emergency Exam Prep Mode |
| `/plan` & `/plan/[id]` | 12 AI Timetable Generator, 15 Subject Overview, 16 Chapter Roadmap (tab), 17 Topic Selection, Hierarchy Editor (`Course -> Chapter -> Question Group -> Task`) |
| `/roadmap` | 16 Interactive Duolingo-style Chapter Roadmap, 29 Chapter Boss Battle Launcher |
| `/library` | 13 Syllabus Upload (PDF/JPEG/PNG/Paste), 14 Study Material Library, 22 Digital Textbook Viewer (drawer/split) |
| `/tutor` | 24 AI Doubt-Solving Interface (Perplexity-cited + Claude readable explanations), 25 Interactive Teaching Whiteboard |
| `/calendar` | 12 AI Timetable Generator (Time-blocking calendar view + Recurring revision schedule) |
| `/study/[id]` | 18 Immersive Study Room, 19 Fullscreen Focus Mode, 20 Pomodoro / Stopwatch / Custom Timer, 21 Physical Book Study Mode, 22 Digital Textbook Viewer, 23 Digital Notebook, 25 Interactive Whiteboard (in-room tab), 33 Break Environment, 41 Environment Selection (in-room switcher) |
| `/recall/[id]` | 26 AI Oral Examination (Saaras v4 + Transcript Editor), 27 Written Examination + Answer Photo Crop, 28 Flashcard Revision, 29 Chapter Boss Battle |
| `/results/[id]` | 30 Examination Results, 31 Knowledge Verification Feedback (with source quotes & retry), 32 Adaptive Revision Schedule, 49 Daily Study Report, 50 Daily Goal Completion Celebration |
| `/progress` | 42 Study Analytics (Stripe-grade charts), 43 Study Activity Heatmap (GitHub-style), 49 Daily Study Report |
| `/challenges` | Daily Challenges, 28 Flashcard Revision sets, 29 Chapter Boss Battles |
| `/rewards` | 37 Player Profile, 38 Achievements, 39 Reward Inventory, 40 Character Customization Shop (MIKO visors/colors/props), 41 Environment Selection |
| `/rooms` & `/rooms/[id]` | 34 Multiplayer Study Lobby, 35 Private Study Room (Synced timer, Ready status, Safe alias leaderboard), 36 Friend Leaderboard |
| `/settings` | 46 Settings (Coaching tone, MIKO rename, low-power mode, demo thresholds), 47 Privacy & Permission Controls, 09 Camera/Mic Calibration re-run, 48 Offline Recovery & JSON Data Export / Delete |

---

## 3. State & Data Boundaries

1. **Session Reducer (`src/features/session/machine.ts`)**: Single pure reducer managing `idle | ready | focusing | checking | paused | break | recall | feedback | ended`, monotonic elapsed segments, cross-tab `BroadcastChannel`/localStorage lock, and 15-minute active checkpoints.
2. **Local Persistence (`src/lib/local/db.ts`)**: Dexie IndexedDB database holding `profile`, `courses`, `materials`, `chunks`, `topics`, `tasks`, `sessions`, `events`, `attempts`, `reviews`, `rewardLedger`, `inventory`, and `outbox`. Works 100% offline with zero network calls.
3. **Server Adapter (`src/lib/server/sarvam.ts`)**: Strictly server-only (`import 'server-only'`) wrapper around Sarvam AI REST APIs with Zod input/output validation, ₹0 credit budget reservations, and automatic deterministic fallback disclosure when `AI_ENABLED !== 'true'` or `SARVAM_API_KEY` is absent.
4. **Local Computer Vision (`src/features/vision/`)**: Runs entirely in-browser via `@mediapipe/tasks-vision` (FaceLandmarker + EfficientDet-Lite0 ObjectDetector) in a throttled worker/canvas loop (`640×480`, ~5 face fps, ~1 object fps), never uploading frames.
