# DOIT AI — Unified Design System Specification

> **Product:** DOIT AI · **AI Companion:** MIKO · **Tagline:** Stop planning. Start doing.
> **Design Philosophy:** Linear Obsidian dark architectural precision (`src/app/globals.css`, `design-system/doit-ai/MASTER.md`) + frosted glass setup cards + GitHub Dark study progression + Spirit City / LifeAt atmospheric immersion + Stripe's tabular clarity.

---

## 1. Visual Identity & Core Principles

DOIT AI is built as a **calm, high-contrast study operating system** where one primary action dominates every viewport, surface elevation comes from a disciplined near-black obsidian ladder rather than heavy shadows, and MIKO floats as a soft tactile 3D presence that never interrupts reading.

### Five Non-Negotiable Rules
1. **Surface-step over shadow-drop:** Hierarchy comes from moving up the Linear Obsidian surface ladder (`#08090A` -> `#0F1011` -> `#141516` -> `#18191A` -> `#191A1B`) with crisp 1px hairlines (`#23252A` / `#34343A`), reserving frosted glass (`rgba(16, 18, 24, 0.65)`, `backdrop-blur-2xl`, `border-white/[0.12]`) and diffuse shadows for landing setup cards, floating command palettes, draggable MIKO docks, and modal overlays.
2. **High-contrast action hierarchy:** Primary focus/start buttons (`variant="mint"`) use crisp Linear inverse white (`#F7F8F8` fill, `#08090A` ink), active focus states and completion badges use emerald green (`#27A644` / `#3FB950`), and AI/brand actions (`variant="violet"`) use accessible indigo (`#4F5BC0` resting / `#5E6AD2` hover with `#FFFFFF` text for `>= 4.70:1` WCAG AA contrast).
3. **Tabular stability for time & metrics:** All countdowns, active elapsed timers, XP totals, and accuracy fractions use `tabular-nums` (`tnum`) in `Space Grotesk` so digits never jitter horizontally while counting every second.
4. **Pure-white study whiteboard:** While the surrounding app stays low-glare obsidian, `Whiteboard.tsx` provides a high-contrast `#FFFFFF` dot-grid paper surface for ink sketching and KaTeX formula steps.
5. **Supportive, zero-shame feedback:** Distraction prompts, missed targets, and partial quiz scores adopt calm, dignified academic coaching rather than harsh punitive UX.

---

## 2. Color System & WCAG AA Contrast Verification

All active tokens live in `src/app/globals.css` and `design-system/doit-ai/MASTER.md`.

| Token | Hex | Role | Contrast & Usage Rule |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#08090A` | Main app floor | Primary Linear obsidian canvas |
| `--bg-deep` | `#010102` | Deep backdrop | Hero / fullscreen study room floor |
| `--bg-secondary` | `#0F1011` | Navigation rail & secondary panels | Subtle lift from canvas; framed by `--border-subtle` |
| `--bg-elevated` | `#141516` | Interactive cards, inputs, secondary buttons | Standard elevated surface |
| `--bg-elevated-hover` | `#18191A` | Hovered rows & active nav items | Pointer hover step |
| `--bg-surface-4` | `#191A1B` | Topmost modal inner controls | Dialog close buttons & popovers |
| `--accent-primary` | `#5E6AD2` (`#828FFF` hover) | Brand, focus rings & AI chrome | Keyboard `:focus-visible` outline (`2px`), AI badges, progress bars |
| `Button violet` | `#4F5BC0` (`#5E6AD2` hover) | Solid AI/brand CTA fill | **5.85:1** resting / **4.70:1** hover with `#FFFFFF` text (WCAG AA) |
| `Button mint` | `#F7F8F8` (`#FFFFFF` hover) | Primary Start / Focus CTA fill | **18.7:1** with `#08090A` dark ink text |
| `--focus-active` / `--success` | `#27A644` (`#3FB950` soft) | Active focus indicator & verified mastery | Active status dots, completed ticks, progress rings |
| `--xp-gold` | `#E3B341` | XP, Coins, Streak flames | Streak counters, rewards & coin badges |
| `--warning` | `#D29922` (`#F0B45C` soft) | Capacity & review alerts | Offline banner, exam capacity notices, phone check |
| `--distraction` | `#F85149` (`#FF7B72` soft) | Strict exit alert & destructive actions | Red fullscreen-exit banner, danger controls |
| `--text-primary` | `#F7F8F8` | Primary headings & readable copy | **18.2:1+** on `#08090A` |
| `--text-muted` | `#D0D6E0` | Supporting body & metric text | High-legibility secondary prose |
| `--text-secondary` | `#8A8F98` | Metadata, subtitles, rail labels | **5.86:1** on `#0F1011` |
| `--placeholder-readable` / `--text-tertiary` | `#8594AA` | Input placeholders & tertiary hints | **>= 4.6:1** AA readability across dark inputs (replaces legacy `#62666D`) |
| `--border-subtle` / `--border-strong` | `#23252A` / `#34343A` | 1px panel hairlines | Crisp structural framing without heavy shadow clutter |

---

## 3. Typography Scale

Loaded cleanly via `next/font/google` (`display: 'swap'`) in `src/app/layout.tsx`:

| Token | Font Family | Usage |
| :--- | :--- | :--- |
| `font-heading` | Sora (`500`, `600`, `700`) | Hero & page headings (`-0.025em` tracking, `.text-balance`) |
| `font-sans` | Inter (`400`, `500`, `600`, `700`) | Interface controls, body copy (`calt, kern, liga, ss03`) |
| `font-timer` | Space Grotesk (`500`, `600`, `700`) | Clocks, timers, XP & streak KPIs (`tabular-nums`) |
| `font-game` | Oxanium (`600`, `700`) | Level badges & Boss Battle headers |
| `font-telugu` | Noto Sans Telugu (`400`–`700`) | Native Telugu script & Indic fallback rendering |
| `font-mono` | JetBrains Mono (`400`, `500`) | Code examples, `kbd` shortcut chips, math hints |

---

## 4. Layout, Responsive Overflow Safety & Accessibility

- **Overflow Safety (`src/app/globals.css`):** `html, body` use `overflow-x: clip` (preserving `position: sticky` rails/headers while preventing clipped scrollbars across `390×844` mobile viewports).
- **Touch Targets & Focus Navigation:** Interactive controls maintain accessible hit areas (`>= 44px` on primary CTAs and mobile bottom bar), `#main-content` skip links use high-contrast `#4F5BC0`/`#FFFFFF` (`5.85:1`) focus styles, `Dialog` and `CommandPalette` trap/restore focus and pass `data-lenis-prevent`, and `*:focus-visible` renders a `2px solid #5E6AD2` outline.
- **Reduced Motion:** Both `@media (prefers-reduced-motion: reduce)` and the user `.reduced-motion` toggle (`AppProvider`) neutralize floating/rain/pulse animations and set `transition-duration: 0.01ms !important` and `scroll-behavior: auto !important`.
