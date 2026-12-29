# DOIT AI — Component Inventory

Every component below maps directly to the Linear Obsidian + Frosted Glass design tokens in `src/app/globals.css` and is implemented under `src/components/`.

## 1. Core UI Primitives (`src/components/ui/`)
- **`Button`**: Defaults to `type="button"` with variants `mint` (Linear inverse `#F7F8F8` fill, `#08090A` ink), `violet` (`#4F5BC0` resting / `#5E6AD2` hover, `#FFFFFF` text for WCAG AA), `secondary` (`#141516` fill, `#23252A` hairline border), `ghost`, `danger` (`#F85149/10` tint, `#FF7B72` ink), and `gold` (`#E3B341`).
- **`AppShell`**: Responsive dual-mode shell (`236px` sticky left rail with `12` navigation routes + level progress card on desktop; `48px`–`56px` sticky top bar with `min-w-0` responsive pills and slide-out accessible drawer + 5-tab fixed bottom bar on mobile; `fullscreen` wrapper for `/study/[id]`). Includes `#main-content` skip link and `Live Sarvam` / `Practice Demo` badge.
- **`CommandPalette` (`Ctrl+K` / `Cmd+K`)**: Raycast-style modal launcher (`#0F1011` surface, `#23252A` border, `data-lenis-prevent`) with `role="combobox"` / `role="listbox"` / `aria-activedescendant`, focus trap & restoration, `scrollIntoView`, and `20` quick actions covering all `12` app sections plus all `8` study environments.
- **`Dialog` & `Toast`**: Focus-trapped modal with `useId()` ARIA labeling, `Escape`/backdrop close, and focus restoration (`Dialog.tsx`); `aria-live="polite"` responsive toast stack (`inset-x-4 md:right-6`, `Toast.tsx`).
- **`OfflineBanner`**: Non-blocking status strip displaying offline readiness and queued outbox count with one-click `Reconcile now` syncing via `/api/sessions/complete`.
- **`ProgressRing`**: Accessible SVG radial progress indicator (`role="progressbar"`, `aria-valuenow`/`min`/`max`, `#27A644` fill on `#23252A` track) with `Number.isFinite` clamping.
- **`ScrollProgressBar` & `ScrollReveal`**: Smooth scroll progress indicator and `prefers-reduced-motion`-safe section reveal animations.

## 2. Setup & Onboarding (`src/components/setup/`)
- **`GlassSetupWizard`**: 5-step frosted glass wizard (`bg-[#101218]/65 backdrop-blur-2xl`) embedded on `/` and `/onboarding` for goal/class selection, syllabus image/PDF/DOCX/ZIP/video/paste upload (via `docReader.ts` & `/api/materials/extract`), Sarvam AI / local chapter parsing & checkboxing, Exam Date & Time + daily capacity settings, and 12-language voice selection.

## 3. MIKO 3D Companion (`src/components/miko/`)
- **`MikoCanvas`**: Lazy-loaded React Three Fiber `<Canvas gl={{ alpha: true }}>` with WebGL context probing/cleanup (`loseContext()`), `webglcontextlost` recovery, `frameloop` low-power/reduced-motion control, and automatic fallback to `StaticMiko`.
- **`Robot` / `Face` / `Hands` / `Props`**: Original procedural Three.js geometry (pearl shell, dark glass visor, smoothed gaze-tracking LED eyes, floating hands, and `visible`-toggled miniature props for reading, writing, breaks, and mastery).
- **`StaticMiko`**: Accessible SVG robot (`useId()`-scoped gradients) mirroring all 20 `MikoAnimationState` expressions for low-power devices, headless environments, or `/rewards` & `/rooms`.
- **`InteractiveMiko`**: Landing hero 3D/SVG showcase reacting to hover/pointer/clicks and mode tabs.
- **`MikoDock` & `Caption`**: Draggable corner dock with `touch-none`, pointer capture, viewport resize re-clamping, `Reset Position`, `Ask MIKO`, and bilingual speech caption bar.

## 4. Study Room & Immersive Tools (`src/components/study/`)
- **`SprintDock`**: Day 1 landing quick-focus dock with topic presets, custom duration presets, automatic break pairing, and wall-clock drift-free countdown.
- **`EnvironmentCanvas`**: 8 GPU-safe atmospheric backdrops (`Cozy Midnight Bedroom`, `Rainy Evening Desk`, `Japanese Study Room`, `Modern Library Hall`, `Mountain Cabin`, `Linear Studio Lab`, `Orbital Study Pod`, `Minimal Obsidian (Linear)`).
- **`Timer` & `Controls`**: `Space Grotesk` `tabular-nums` timer supporting Planned, Pomodoro, Stopwatch, and Custom blocks, paired with `Pause/Resume`, `Take Break`, `Ask MIKO`, and `Finish Topic` controls.
- **`FocusStatus`**: Plain-text status strip (`Camera`, `Mic`, `Mode`, `Network`, `Strict Focus`).
- **`PresenceCameraPanel`**: Opt-in local webcam preview (`640×480`), chained `setTimeout` MediaPipe detection loop, compact phone-visible banner (`Using for study` / `Dismiss`), and 4-step desk calibration.
- **`WakeWordListener` & `MikoVoiceCallPanel`**: Hands-free wake-word listener (`wakeWord.ts`) with Indic phonetic support + dedicated 1-on-1 live voice call UI (`AnalyserNode` live bars, `[callActive]` AEC-safe audio meter, `Mute Mic`, `Interrupt`, `End Call`, Sarvam voice picker).
- **`SourceViewer`**: Grounded textbook / PDF.js passage viewer supporting multi-page citation jumps (`activePage` + `activeSelectionKey`).
- **`Whiteboard`**: Pure `#FFFFFF` dot-grid interactive canvas with Pen, Highlighter, Eraser, 5 ink swatches, stroke width picker, Undo stack, Clear, PNG Export, step-by-step AI replay (`Step 1/N`), hardened `SafeKatex` (`trust: false`, `maxSize: 500`, `maxExpand: 100`), and `Explain in Telugu`.
- **`DigitalNotebook`**: Task-scoped markdown notebook persisted locally in Dexie IndexedDB.

## 5. Recall, Teaching & Evaluation (`src/components/recall/`)
- **`Recorder`**: Live microphone capture (`MediaRecorder`) with WebAudio `AnalyserNode` waveform, optional silence auto-send (`ctx.resume()` guarded), MIME-matched upload to `/api/speech/stt` (`saaras:v4`), and editable transcript box across all 12 study languages.
- **`AnswerPhotoCrop`**: Opt-in handwritten answer photo preview (`JPEG`/`PNG`/`WEBP` <= 12 MB) with canvas zoom cropping (`renderCroppedBlob`), optional explicit **Extract Text (Cloud OCR)** button (`POST /api/materials/extract`), and confirmation before attaching to the recall submission.
- **`Feedback`**: Criterion-by-criterion evaluation panel (`1/2`, `2/2`) displaying quoted student evidence, source citations, missing concept hints, follow-up submission loop, and explicit `Self-reported` vs verified mode badges.

## 6. Gamification, Analytics & Multiplayer (`src/components/game/`)
- **`ChapterRoadmap`**: Sequential node progression path (`Course -> Chapter -> Topic -> Boss Battle`) enforcing prior-task completion gates before Boss Recall unlocks.
- **`StudyHeatmap` & `AnalyticsCharts`**: GitHub-style activity heatmap and Recharts `3.11.3` dark visualizations (`initialDimension` + mounted guard to prevent `width(-1)` SSR warnings, responsive `min-w-0` containers, and empty-state detection).
- **`InventoryShop`**: Coin-based MIKO visors, shells, accessories, and environments (`SHOP_CATALOG`) with transactional Dexie unlocks (`db.transaction('rw', ...)` + `unlockingKey` double-click guard).
- **`RoomVideoStage` & `RoomBoard`**: Discord-style `/rooms/[id]` All-Cams WebRTC video/audio stage (`/api/rooms/rtc` + `BroadcastChannel` with polite-peer glare rollback & ICE recovery), MIKO AI Co-Host (`AI Listen & Discuss` + `Quiz Us` + Sarvam `bulbul:v3` voice selector), synced focus sprint timer, `#study-lounge` / `#syllabus-timetable` / `#exam-schedule` channels, and member presence sidebar.
