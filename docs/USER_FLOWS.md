# DOIT AI — Core User Flows

## Flow 1: First Minute -> Guest Study Session (<= 3 Actions)
1. User lands on `/` (Interactive Welcome Screen). Zero login wall, zero automatic camera/mic permission prompts.
2. MIKO floats beside *"What will you finish today?"* with **Try Chemistry** (Mint primary CTA), **Create my plan**, and **Resume** (shown if local Dexie session exists).
3. **Action 1:** Click **Try Chemistry**. App seeds `AP Intermediate Chemistry practice` into local Dexie IndexedDB (if not present) and opens `/today` (or optionally jumps straight to Next Task).
4. **Action 2:** On `/today`, the dominant Next Task card (`Chemical Kinetics • first-order derivation • 8-mark practice` or selectable `half-life`) displays estimated minutes, completion evidence, and **Start Studying**.
5. **Action 3:** Click **Start Studying** -> enters `/study/[id]` fullscreen-ready Study Room with active monotonic timer, MIKO opening her tiny book, and source passage `CK-01 p.1` ready.

## Flow 2: Focus Supervision, Presence & Distraction Recovery
1. Student optionally enables local webcam inside Study Room (with clear explanation: *"On-device only. Frames never leave your laptop."*).
2. Optional 4-step calibration (`Face Forward`, `Look at Book`, `Write Line`, `Desk Framing Check`).
3. Looking down to read or shifting laterally keeps `focusing` active and mirrors subtle pose onto MIKO (`reading` / `looking_down`).
4. **Phone suspected:** Detector sees `cell phone` -> shows gentle non-punitive banner *"Using that for the lesson?"* with `Using for study` (whitelists for current task) or `Put away & focus`.
5. **Absence > 5s / 15s / 30s (configurable, with Demo Accelerated preset 2s/5s/8s):**
   - Visual cue (`checking`, timer still running during grace) -> Friendly MIKO voice/text prompt (*"Abhi, ekkadiki vellav? Come on, let's finish this!"*) -> `paused` at threshold, freezing elapsed time.
   - When student returns: 3-second cancelable auto-resume countdown (or explicit Resume if manual/strict exit).

## Flow 3: Finish Topic -> Recall Verification -> Evidence Feedback -> Next Task
1. Student clicks **Finish Topic**. Session reducer stops focus timer immediately, releases unnecessary camera tracks, transitions to `recall` (`/recall/[id]`).
2. MIKO moves to center. Student picks **Voice Answer** (`Saaras v4` or browser mic / typed), **Written Answer**, or **Upload Answer Photo** (with crop/confirm).
3. Question is shown without revealing the answer. (Optional *"Learn instead"* records an assisted attempt separately.)
4. Student submits answer. In **Live Sarvam** mode, server grades criterion-by-criterion against source chunks with validated citations. In **Practice Demo** mode, deterministic rubric checks run locally with clear labeling.
5. **Partial/Follow-up Loop (e.g., Half-life Viva):**
   - Input: *"It stays the same"* -> Score `1/2` (`effect` earned, `reason` missing) -> MIKO asks targeted follow-up: *"Which equation explains that?"*
   - Student adds *"t½ = ln(2)/k, independent of [A]₀"* -> Score updates to `2/2`, citing `[CK-01 p.1]`.
6. Student clicks **Continue** -> atomic completion persists once (idempotent reward key prevents duplicate XP on retry/reload), awards Focus XP (`+10`) + Mastery XP (`+20`), schedules spaced reviews (`+1d`, `+3d`, `+7d`), and advances automatically to the next task!

## Flow 4: Custom Plan, Material Ingestion & AI Tutoring
1. From `/onboarding` or `/plan`, student selects Goal / Exam / Professional Skill (`Python functions`), exam date, weekday minutes, timezone, language (`English`, `Telugu`, `Mixed Telugu-English`), and pastes notes or uploads PDF/JPEG/PNG.
2. PDF.js extracts text locally on-device first (`0` cloud cost). Cloud OCR (`Sarvam Document AI`) requires explicit confirmation when a scan is unreadable.
3. Capacity pack algorithm allocates tasks into daily availability, splits oversized tasks at question boundaries, and displays an honest capacity warning if overflow occurs (`"30 minutes do not fit today"`).
4. In `/tutor`, student asks questions grounded strictly in uploaded/seeded passages, gets Perplexity-style clickable source citations (`[CK-01 p.1]`) and step-by-step validated Excalidraw-style whiteboard operations + KaTeX math.

## Flow 5: Offline & Poor Connectivity Recovery
1. If Wi-Fi drops mid-session, timer keeps running strictly via monotonic timestamps saved in IndexedDB.
2. Submitting a recall attempt offline saves a local draft and queues sync in Dexie `outbox` with an `OfflineBanner`—never erasing answers or losing elapsed time.
3. Reconnecting allows one-click retry/reconciliation without duplicating XP or completions.
