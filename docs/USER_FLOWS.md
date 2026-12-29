# DOIT AI — Core User Flows

## Flow 1: First Minute -> Guest Study Session (<= 3 Actions)
1. User lands on `/` (Interactive Welcome Screen, Day 1 `SprintDock`, and 5-step `GlassSetupWizard`). Zero login wall, zero automatic camera/mic permission prompts.
2. **Action 1:** Click **Try Chemistry** (or **Try Python**). App seeds the sample course into local Dexie IndexedDB, activates its course ID, and opens `/today`.
3. **Action 2:** On `/today`, the active-course Next Task card displays estimated minutes, completion evidence, and **Start Studying**.
4. **Action 3:** Click **Start Studying** -> enters `/study/[id]` fullscreen-ready Study Room with active monotonic timer, MIKO companion, and grounded source passage ready.

## Flow 2: Focus Supervision, Presence & Strict Fullscreen Recovery
1. Student optionally enables local webcam inside `/study/[id]` (*"Zero video recorded or sent — local MediaPipe face + book detection"*).
2. Optional 4-step calibration (`Face Forward`, `Look at Book`, `Write Line`, `Desk Framing Check`).
3. Looking down to read or write keeps `focusing` active (`book_likely` / `possible_writing`) and mirrors subtle gaze/posture onto MIKO (`reading` / `looking_down`).
4. **Phone suspected:** Detector sees `cell phone` across checked frames -> shows calm banner *"Phone visible — using it for study?"* with **Using for study** (whitelists for current task) or **Dismiss**.
5. **Absence Thresholds (`3s cue & voice / 30s pause` standard; `2s / 2s / 8s` in Demo Preset):**
   - At `3s` away (`2s` demo), MIKO shifts to `checking` and speaks a localized reminder (repeating every `8s` while absent from camera view); at `30s` (`8s` demo), the session pauses cleanly (`paused`), freezing elapsed time.
   - When the student returns, MIKO greets them and starts a 3-second cancelable auto-resume countdown (or restores immediately upon re-entering fullscreen after a strict-focus interruption).

## Flow 3: Finish Topic -> Recall Verification -> Evidence Feedback -> Next Task
1. Student clicks **Finish Topic** -> stops focus timer immediately, cleans up camera tracks, and routes to `/recall/[id]`.
2. Student chooses verification format (**Oral**, **Written**, **MCQ**, or **Code Predict**) and submits typed answers, Sarvam `saaras:v4` voice STT recordings, or cropped handwritten answer photos (`AnswerPhotoCrop`, with optional explicit **Extract Text (Cloud OCR)**).
3. Server seals custom/fixture rubrics via AES-256-GCM (`POST /api/quiz`) and evaluates submissions (`POST /api/grade`) criterion-by-criterion against source passages.
4. **Partial/Follow-up Loop (e.g., Half-life Viva):**
   - Input: *"It stays the same"* -> Score `1/2` (`effect` earned, `reason` missing) -> MIKO asks targeted follow-up: *"Which equation explains that?"*
   - Student adds *"t½ = ln(2)/k, independent of [A]₀"* -> Score updates to `2/2`, citing `[CK-01 p.1]`.
5. Student clicks **Continue** -> `completeStudyTaskAtomically` runs once in Dexie (idempotent reward key prevents duplicate XP on double-clicks/retries), awards Focus XP (`+10`) + Mastery XP (`+20`), schedules spaced reviews (`+1d` -> `+3d` -> `+7d`), and advances cleanly to the next task.

## Flow 4: Custom Plan, Material Ingestion, AI Tutor & Live Voice Call
1. From `/` (`GlassSetupWizard`), `/onboarding`, `/plan`, or `/library`, student picks any of **12 study languages** (`en-IN`, `hi-IN`, `te-IN`, `ta-IN`, `kn-IN`, `ml-IN`, `bn-IN`, `gu-IN`, `mr-IN`, `pa-IN`, `od-IN`, `mixed-te-en`), sets an Exam Date & Time + `Mon–Sun` study availability, and pastes notes or uploads PDF/PNG/JPEG/WEBP/TIFF/DOCX/ZIP or video/audio files.
2. Digital PDFs extract locally via PDF.js (`0` cloud cost); scanned PDFs/images/DOCX/ZIP use Sarvam Document AI (`/api/materials/extract`) when `ENABLE_CLOUD_OCR=true` (with explicit Cloud OCR confirmation prompt on failed local PDF extraction in `/library`), and video/audio extracts `28s` WAV for `saaras:v4` STT (`/api/speech/stt`) + `/api/materials/analyze` ordered Q1–QN extraction.
3. In `/tutor`, students can ask questions grounded in uploaded passages, trigger **Live Voice Call** (`MikoVoiceCallPanel`, conversational multi-turn `/api/teach` with `callMode: true` + `bulbul:v3` audio), translate explanations across all **10 Indian regional languages** (`POST /api/translate` via `mayura:v1`), and replay KaTeX steps on the pure `#FFFFFF` Whiteboard.

## Flow 5: Multiplayer Discord-Style Study Rooms & Offline Recovery
1. In `/rooms` and `/rooms/[id]`, hosts create a room with a 6-char invite code (synced across Guest/Incognito browsers via `/api/rooms/shared` and signed-in Supabase accounts via `/api/rooms` + `/api/rooms/join`).
2. Peers join with distinct `(You)` identity, optional live All-Cams WebRTC audio/video (`/api/rooms/rtc`), MIKO AI Co-Host (`AI Listen & Discuss` + room-isolated `Quiz Us`), wall-clock synced focus timer, and shared `#syllabus-timetable` / `#exam-schedule` task hydration.
3. If Wi-Fi drops mid-session, the monotonic timer and Dexie IndexedDB writes continue uninterrupted; offline completions queue into `db.outbox` and reconcile to `/api/sessions/complete` automatically or via `OfflineBanner` when connectivity returns.
