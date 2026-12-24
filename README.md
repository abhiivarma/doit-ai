# DOIT AI — Stop planning. Start doing.

**Gamified AI Study Companion with MIKO & Sarvam AI**
Built for the **Sarvam AI Year-End Hackathon (Track: Stop Procrastinating · ₹0 Out-of-Pocket Budget)**.

DOIT AI turns an overwhelming syllabus (*"I still have Chemistry left"*) into one achievable study block, keeps the learner present at their desk with an original 3D floating robot companion (**MIKO**), and verifies real learning with evidence-backed oral/written recall before unlocking XP and scheduling spaced reviews.

---

## Key Highlights

- **Zero-Friction Guest Start (`<= 3` actions):** Open `/` directly with zero login wall and zero unsolicited camera/microphone prompts. Click **Try Chemistry** → **Start Studying**.
- **Original 3D Companion (MIKO) + SVG Fallback:** Built from scratch with procedural Three.js / React Three Fiber geometry (pearl shell, dark glossy visor, luminous eyes, floating mitten hands, book/pencil/pillow props) plus an automatic lightweight SVG fallback (`StaticMiko`) for low-power 8 GB laptops.
- **On-Device Computer Vision (100% Local):** Opt-in MediaPipe `FaceLandmarker` + COCO `ObjectDetector` (`book`, `cell phone`) runs locally in the browser at `640×480` (~5 face fps / 1 object fps). Zero webcam frames or face templates are ever stored or sent to any server.
- **Deterministic Session & Monotonic Clock:** Single `sessionReducer` calculating elapsed focus purely from closed/open segments, freezing across laptop sleep/clock gaps, deduplicating strict fullscreen/tab exits, announcing 15-minute active checkpoints cleanly, and preventing duplicate tabs via cross-tab lock.
- **Sarvam AI Integration & ₹0 Guardrails:** Server-only adapter for `sarvam-105b` (Plan, Teach, Quiz, Grade), `saaras:v4` (Telugu/English/codemix STT), `bulbul:v4-flash` (TTS), `/transliterate` (Romanized Telugu captions), and `/doc-ai/v1` (explicit-consent Cloud OCR fallback). Protected by an atomic ₹0 budget guard (`AI_ENABLED=false` & `AI_FREE_CREDIT_LIMIT_INR=0` by default) and explicit **Practice Demo** fallback.
- **Evidence-Backed Recall & Idempotent Game Loop:** Partial answers (`1/2`) trigger targeted follow-up questions; full mastery awards `+10` focus + `+20` mastery XP once via unique reward keys; spaced reviews schedule automatically at `+1d`, `+3d`, `+7d`; Level 3 unlocks **Modern Library Hall**.

---

## Local Setup

### Prerequisites
- **Node.js** LTS (`v22+` / verified on `v26.15.0`) and **npm** (`v10+` / verified on `v11.21.3`)
- Optional: Chromium browser for Playwright E2E tests (`npx playwright install chromium`)

### Install & Run

```bash
npm install
npm run setup:vision
npm run dev
```

Open `http://localhost:3000`.

### Scripts
- `npm run dev` — Run development server
- `npm run build` — Production build
- `npm run start` — Start production server
- `npm run lint` — ESLint check
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm run test` — Run Vitest unit & integration suite
- `npm run test:e2e` — Run Playwright browser E2E suite
- `npm run setup:vision` — Copy local PDF.js & MediaPipe WASM runtimes to `public/wasm/`

---

## Environment Configuration (Optional Live Integrations)

Copy `.env.example` to `.env.local` (never commit `.env.local` or secret keys):

```dotenv
SARVAM_API_KEY=
SARVAM_CHAT_MODEL=sarvam-105b
SARVAM_STT_MODEL=saaras:v4
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_VOICE_TE=ananya_te_customer
SARVAM_VOICE_EN=simran_en_customer
AI_ENABLED=false
AI_FREE_CREDIT_LIMIT_INR=0
ENABLE_CLOUD_OCR=false
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
ENABLE_ROOMS=false
```

- **Practice Demo Mode (Default):** Runs completely offline/locally with zero API keys using deterministic rubrics and authored `AP Intermediate Chemistry practice` & `Python Functions` templates.
- **Live Sarvam Mode:** Set `SARVAM_API_KEY`, `AI_ENABLED=true`, and a positive `AI_FREE_CREDIT_LIMIT_INR` matching your verified free balance.

---

## Privacy & Troubleshooting

- **Camera / Mic Declined:** Timer, typed recall, notes, whiteboard, and XP progression remain 100% usable.
- **Offline / Poor Wi-Fi:** IndexedDB (Dexie) preserves elapsed focus time, recall drafts, and queued completions; Service Worker caches only the public shell & static assets (never private data, API responses, or audio).
- **Reset Guest Workspace:** Visit `/settings` → **Reset Local Guest Data** or **Export My Records (JSON)**.
