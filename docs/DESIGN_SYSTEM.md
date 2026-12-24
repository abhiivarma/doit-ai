# DOIT AI — Unified Design System Specification

> **Product:** DOIT AI · **AI Companion:** MIKO · **Tagline:** Stop planning. Start doing.
> **Design Philosophy:** Linear's architectural dark precision + Spirit City / LifeAt atmospheric immersion + Duolingo's tactile progression + Stripe's tabular clarity + Headspace's supportive warmth.

---

## 1. Visual Identity & Core Principles

DOIT AI rejects generic purple-gradient SaaS templates and loud neon-gaming clutter. It is built as a **calm, high-contrast study operating system** where one primary action dominates every viewport, surface elevation comes from a disciplined dark navy ladder rather than heavy shadows, and MIKO floats as a soft tactile 3D presence that never interrupts reading.

### Five Non-Negotiable Rules
1. **Surface-step over shadow-drop:** Hierarchy comes from moving up a four-step deep navy ladder (`#090D18` -> `#111827` -> `#1B2336` -> `#242E46`) with crisp 1px hairlines (`#293248`), reserving diffuse drop shadows only for floating command palettes, draggable MIKO docks, and modal overlays.
2. **Dual-voltage clarity (Start vs. Brand):** Focus-commit actions ("Start Studying", "Resume", "Finish Topic") use luminous mint (`#4ADEB0` / `#72E6BB` with `#090D18` dark ink for 11.8:1 contrast), while AI/platform chrome uses electric violet (`#7C3AED` / `#8B5CF6`). Never mix the two voltages on the same action tier.
3. **Tabular stability for time & metrics:** All countdowns, active elapsed timers, XP totals, and accuracy fractions use `tabular-nums` (`tnum`) in `Space Grotesk` so digits never jitter horizontally while counting every second.
4. **Honest capability indicators:** Practice Demo mode and Live Sarvam mode are explicitly badged. Camera, microphone, and network states appear in plain words with icons—never simulated or hidden.
5. **Supportive, zero-shame feedback:** Distraction prompts, missed targets, and partial quiz scores adopt Headspace's calm tone ("One step is missing. Let's try it together."), never harsh flashing reds or punitive XP deductions.

---

## 2. Color System & WCAG Contrast Verification

Every foreground/background pair was verified for WCAG AA (>= 4.5:1 normal text, >= 3:1 large text/UI). Adjustments from raw reference hexes are documented below.

| Token | Hex | Role | Contrast Check & Usage Rule |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#090D18` | Main app floor | Primary canvas (reconciles `#090D18` & `#0B1020`). |
| `--bg-secondary` | `#111827` | Left navigation rail & sub-surfaces | 1.15:1 subtle lift from canvas; separated by `--border-subtle`. |
| `--bg-elevated` | `#1B2336` | Standard cards, inputs, panels | Reconciles `#1B2336` & `#161F34`. |
| `--bg-elevated-hover` | `#242E46` | Hovered rows, active tiles | Subtle 1-step surface lift on pointer hover. |
| `--accent-primary` | `#8B5CF6` | Brand & AI chrome accent | Used for borders, icons, progress rings, subtle fills (`rgba(139,92,246,0.14)`). |
| `--accent-primary-fill` | `#6D28D9` | Solid violet button fill | **Adjusted for AA contrast:** `#FFFFFF` on `#8B5CF6` is 4.2:1; `#FFFFFF` on `#6D28D9` is **6.8:1** (AAA-grade for buttons). |
| `--accent-secondary` | `#6366F1` | Secondary indigo accent | Used for subtle dual-stop data rings and chart series. |
| `--accent-violet-soft` | `#B4A1FF` | XP & Violet text on dark | **9.1:1** on `#090D18` and **7.3:1** on `#1B2336` (from `DOIT_AI_BUILD.md`). |
| `--focus-active` | `#4ADEB0` | Start Studying & active focus | **11.8:1** with `#090D18` ink text on filled mint CTA; **11.8:1** as foreground text on `#090D18`. |
| `--focus-mint-soft` | `#72E6BB` | Focus highlights & active timer ring | **12.5:1** with `#090D18` ink; subtle glow border (`rgba(74,222,176,0.3)`). |
| `--success` | `#22C55E` | Verified mastery & completion | **9.0:1** on `#090D18`; pill fills use `#090D18` text (**9.0:1**) or `rgba(34,197,94,0.14)` with `#4ADE80` text. |
| `--xp-gold` | `#FBBF24` | XP, Coins, Streak flames | **11.9:1** on `#090D18`; `#090D18` text on `#FBBF24` badge (**11.9:1**). |
| `--warning` | `#F59E0B` | Reminders, review due, capacity alert | Paired with `#FFD084` (**13.1:1** on `#090D18`) for calm body reminder text. |
| `--distraction` | `#FB7185` | Phone / absence check / overdue | **7.6:1** on `#090D18`; used calmly in tinted banners (`rgba(251,113,133,0.12)`). |
| `--text-primary` | `#F8FAFC` | Primary headings & readable copy | **18.5:1** on `#090D18`, **14.7:1** on `#1B2336`. |
| `--text-secondary` | `#94A3B8` | Metadata, subtitles, rail labels | **7.5:1** on `#090D18`, **5.9:1** on `#1B2336`. |
| `--text-muted` | `#64748B` | Disabled / placeholder / timestamps | Used only for non-critical metadata & borders; placeholder upgraded to `#7D8DA6` (**4.6:1** on `#1B2336`). |
| `--border-subtle` | `#293248` | Default 1px panel hairline | Crisp non-glaring border across all dark elevations. |
| `--border-focus` | `#4ADEB0` | Keyboard focus ring (`2px` offset) | High-visibility WCAG keyboard focus indicator. |

---

## 3. Typography Scale

Loaded cleanly via `next/font/google` (with `display: 'swap'` and system Indic fallbacks) so all weights work offline after first load.

| Token | Font Family | Size / Line Height | Weight | Tracking | Features | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `display-hero` | Sora | `48px` / `1.08` (mobile `34px`) | `700` | `-0.03em` | — | Welcome & Study Room opener |
| `display-lg` | Sora | `32px` / `1.15` | `600` | `-0.025em` | — | Page titles ("Today's Plan", "Results") |
| `heading-md` | Sora | `22px` / `1.25` | `600` | `-0.02em` | — | Section & Next Task card titles |
| `heading-sm` | Sora | `16px` / `1.35` | `600` | `-0.01em` | — | Card headers, modal titles |
| `timer-hero` | Space Grotesk | `64px` / `1.0` (mobile `48px`) | `700` | `-0.03em` | `tnum` | Study Room main countdown/elapsed |
| `timer-compact` | Space Grotesk | `28px` / `1.1` | `600` | `-0.02em` | `tnum` | Floating mini-timer & stat KPIs |
| `game-badge` | Oxanium | `12px` / `1.2` | `700` | `+0.08em` | uppercase | Level tags, Boss Battle, Streak tier (used sparingly) |
| `body-lg` | Inter | `16px` / `1.55` | `400` | `0` | `calt, kern, ss03` | Primary reading, AI tutor answers |
| `body-md` | Inter | `14px` / `1.5` | `400` / `500` | `0` | `calt, kern, ss03` | UI controls, task lists, notes |
| `caption` | Inter | `12px` / `1.4` | `500` | `+0.01em` | `calt, kern` | Citations, shortcut hints, status chips |
| `telugu-body` | Noto Sans Telugu | `15px–18px` / `1.65` | `400` / `500` | `0` | — | Native Telugu explanations & captions |
| `mono-code` | JetBrains Mono | `13px` / `1.55` | `400` | `0` | — | Python templates, kbd hints, formulas |

---

## 4. Spacing, Layout & Border Radius

### 4px Spacing Rhythm
- `4px` (`space-1`): icon-to-label tight gaps, inline badge padding
- `8px` (`space-2`): chip spacing, compact form gaps
- `12px` (`space-3`): card row spacing, sidebar item gaps
- `16px` (`space-4`): standard panel padding on mobile, compact card padding
- `20px` (`space-5`): button horizontal padding (`10px 20px`), desktop card padding
- `24px` (`space-6`): standard desktop panel padding (`p-6`), grid gap
- `32px` (`space-8`): major section gaps
- `48px` (`space-12`): page vertical rhythm

### Border Radius Scale
- `8px` (`--radius-sm`): small controls, inputs, `kbd` shortcut pills, list items
- `12px` (`--radius-md`): primary/secondary buttons, sidebar items, dropdown menus
- `16px` (`--radius-lg`): standard cards (Today tasks, analytics, materials, roadmap nodes)
- `20px` (`--radius-xl`): large feature panels (Next-task hero card, AI tutor response frame, modal dialogs)
- `24px` (`--radius-game`): interactive game elements (Boss Battle arena, reward chests, MIKO customization stage)
- `9999px` (`--radius-full`): status dots, XP pills, voice orb, timer play/pause FAB

### Touch Targets & Accessibility
- All interactive buttons and mobile bottom bar controls maintain **>= 44px** hit height (`min-h-[44px]`).
- Full keyboard navigation: `Cmd/Ctrl + K` command palette, `Space` timer pause/resume in study room (when not typing), `Escape` dialog dismissal, visible `2px solid #4ADEB0` `:focus-visible` outline.
- `prefers-reduced-motion` disables ambient floating, starfield drift, particle bursts, and transitions smoothly to instant state updates.
