# DOIT AI — Component Inventory

Every component below maps directly to the unified DOIT AI design tokens and is implemented in `src/components/`.

## 1. Core UI Primitives (`src/components/ui/`)
- **`Button`**: Variants `mint` (Primary focus/start CTA, `#4ADEB0` fill, `#090D18` text, `12px` radius, `>=44px` height), `violet` (`#6D28D9` fill, `#F8FAFC` text), `secondary` (`#1B2336` fill, `1px solid #293248`), `ghost`, `danger` (`#FB7185` tint). Micro-press scale `0.98`.
- **`Panel` / `Card`**: Elevated dark surfaces (`#111827`, `#1B2336`), `16px` or `20px` radius, `1px solid #293248` hairline border, zero heavy glow.
- **`Badge`**: Semantic status pills (`Mint`, `Violet`, `Gold`, `Alert`, `Self-Reported`, `Demo`, `Live Sarvam`) with explicit icon + word labels.
- **`CommandPalette` (`Cmd+K`)**: Raycast-style modal search launcher (`#111827` surface, `20px` radius, keyboard arrow navigation, `kbd` chips) linking directly to Start Study, Upload Material, Ask MIKO, Open Timetable, Revision, Create Room, Progress, and Environment switcher.
- **`Dialog` & `Toast`**: Accessible focus-trapped modals and subtle bottom-right status toasts (XP awarded, checkpoint alert, offline queued).
- **`OfflineBanner`**: Persistent non-blocking banner showing offline status, queued sync count, and safe local retry controls.
- **`ProgressRing`**: Smooth SVG radial ring used on timers, chapter mastery, and daily goal targets.

## 2. MIKO 3D Companion (`src/components/miko/`)
- **`MikoCanvas`**: Lazy-loaded React Three Fiber `<Canvas>` with `frameloop="always"` (or reduced-FPS/demand in low-power mode), WebGL error boundary, and automatic fallback to `StaticMiko`.
- **`Robot` / `Face` / `Hands` / `Props`**: Original procedural Three.js geometry:
  - Rounded pearl shell (`#F8FAFC` / customizable accent visor trim)
  - Glossy dark glass visor (`#0B1020`) with curved specular sheen
  - Luminous mint/customizable glowing LED eyes with independent eyelid blinking & gaze clamping
  - Two detached floating mitten hands
  - Miniature animated props: tiny open book (Reading), tiny pencil (Writing), pillow (Break/Sleeping), graduation/victory sparkles (Mastered)
- **`StaticMiko`**: Lightweight accessible SVG robot mirroring all 20 animation states for low-power devices, headless environments, or WebGL unavailability.
- **`MikoDock`**: Draggable corner container with pointer/keyboard drag, bounds clamping, `Reset Position` action, and speech caption bar (`Caption`).

## 3. Study Room & Immersive Tools (`src/components/study/`)
- **`EnvironmentCanvas`**: Lightweight, original GPU-safe animated backdrops (`Cozy Midnight Bedroom`, `Rainy Evening Study Desk`, `Japanese Study Room`, `Modern Library`, `Mountain Cabin`, `Futuristic Lab`, `Space Station`, `Minimal Dark`) using CSS/SVG atmospheric lighting and subtle toggleable rain/dust particles.
- **`Timer`**: Large `Space Grotesk` `tabular-nums` display supporting Countdown, Stopwatch, Pomodoro (25/5, 50/10, custom), and Planned Session modes, driven by monotonic elapsed segments.
- **`FocusStatus`**: Honest plain-text indicator strip showing `Camera` (Off / Calibrating / Screen / Book / Writing / Phone Suspected / Away), `Mic` (Off / Ready / Listening), `Mode` (`Practice Demo` / `Live Sarvam`), and `Network` (`Online` / `Offline`).
- **`PresenceCameraPanel`**: Opt-in local webcam preview (hideable without stopping checks), calibration overlay, "Still studying" / "Using phone for study" / "Recalibrate" quick actions, and live detection labels with confidence flags.
- **`SourceViewer`**: Zoomable digital textbook / PDF.js page renderer and seeded text passage viewer with page citation anchor highlights (`CK-01 p.1`).
- **`Whiteboard`**: Interactive Excalidraw-inspired teaching canvas supporting freehand pen, eraser, pan/zoom, KaTeX math steps, and validated JSON AI-whiteboard playback (`step`, `highlight`, `formula`, `shape`, `pause`, `replay`, `Explain in Telugu`).
- **`DigitalNotebook`**: Split-pane markdown & math quick-notes editor persisted to Dexie IndexedDB per topic.

## 4. Recall, Teaching & Evaluation (`src/components/recall/`)
- **`Recorder` & `VoiceWaveform`**: ElevenLabs-inspired live audio level bar & state indicator (`Idle`, `Listening`, `Processing`, `Speaking`, `Interrupted`, `Mic Disabled`, `Offline`) capturing WebM/WAV audio via MediaRecorder (push-to-talk + barge-in support).
- **`TranscriptEditor`**: Editable transcript box showing native script + optional Romanized Telugu (`teLatin`) captions before submitting to grading.
- **`AnswerPhotoCrop`**: Separate opt-in upload/capture preview with crop confirmation for handwritten answers (never uses continuous webcam stream).
- **`FeedbackPanel`**: Evidence-backed result display showing criterion fractions (`1/2`), what was right, one missing idea, quoted source excerpt, "Retry missed point", "Review source", "Continue", and explicit "Self-reported" badge if overridden.

## 5. Gamification, Analytics & Multiplayer (`src/components/game/`)
- **`ChapterRoadmap`**: Duolingo-inspired winding node progression path (`Course -> Chapter -> Topic -> Boss Battle`) with mastery rings, locked/unlocked states, and one-click Launch.
- **`XPBar` & `RewardToast`**: Level progress (`100 XP / level`), daily streak counter, coins balance, and celebration burst animation.
- **`StudyHeatmap`**: GitHub-style 12-week / 52-week SVG contribution calendar separating verified learning, completed tasks, and focus minutes.
- **`AnalyticsCharts`**: Recharts dark-themed Stripe-inspired area/bar visualizations (focus hours, recall accuracy by topic, interruptions, syllabus completion forecast).
- **`InventoryShop`**: Unlockable MIKO visors, shell themes, floating props, and study environments purchasable strictly with earned in-app coins (₹0 real money).
- **`RoomBoard`**: Discord-inspired private room participant list showing alias, ready indicator, synchronized focus countdown, and verified room XP—strictly excluding camera/voice/answers.
