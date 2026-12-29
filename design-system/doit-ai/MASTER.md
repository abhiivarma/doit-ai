# DOIT AI — Design System Master File (`ui-ux-pro-max` + Linear Dark Precision)

> **LOGIC:** When building or reviewing a specific page, check `design-system/doit-ai/pages/[page-name].md` first.
> If a page override exists, its layout/component rules apply on top of this Master file.
> Canonical functional tokens are defined in `src/app/globals.css` and `docs/DESIGN_SYSTEM.md`.

---

**Project:** DOIT AI · **Companion:** MIKO · **Tagline:** Stop planning. Start doing.
**Generated & Reconciled:** 2026-12-25 via `ui-ux-pro-max` (`--design-system`, `dark-mode-oled`, `ux`, `react` / `nextjs`)
**Design Dials:** Variance 5/10 (Balanced / Precision) · Motion 5/10 (Standard + `prefers-reduced-motion`) · Density 5/10 (Standard 4px/8px grid)

---

## Global Rules & Verified Tokens

### Obsidian Dark Surface Ladder & Semantic Accents (WCAG AA >= 4.5:1)

| Role | Hex | CSS Variable | Contrast & Usage |
| :--- | :--- | :--- | :--- |
| Primary Canvas | `#08090A` | `--bg-canvas` | App obsidian floor |
| Deep Floor | `#05070C` / `#010102` | `--bg-deep` | Immersive Study Room & hero backdrop |
| Glass Card Surface | `rgba(16, 18, 24, 0.65)` | — | Frosted container (`backdrop-blur-2xl border-white/[0.12]`) |
| Secondary Surface | `#0F1011` | `--bg-secondary` | Sidebar rails, inputs, cards |
| Elevated Surface | `#141516` | `--bg-elevated` | Interactive cards, pills, command palette |
| Brand / AI Accent | `#5E6AD2` (`#828FFF` hover) | `--accent-primary` | Active focus rings, AI tutor & step indicators |
| Focus Active (Mint) | `#27A644` (`#3FB950` soft) | `--focus-active` | Primary Focus / Start CTA (`#08090A` or high-contrast ink) |
| XP / Coins Gold | `#E3B341` | `--xp-gold` | Rewards, streaks, mastery milestones |
| Warning | `#D29922` (`#F0B45C` text) | `--warning` | Exam/capacity warnings & recoverable alerts |
| Distraction / Error | `#F85149` | `--distraction` | Strict fullscreen exit alerts & destructive errors |
| Primary Text | `#F7F8F8` | `--text-primary` | **18.2:1** on `#08090A` |
| Muted Readable Text | `#D0D6E0` / `#94A3B8` | `--text-muted` / `--text-secondary` | **>= 6.2:1** body & subtext contrast |
| Readable Placeholder | `#8594AA` | `--placeholder-readable` | **>= 4.6:1** minimum placeholder legibility |
| Subtle Hairline | `#23252A` / `white/12` | `--border-subtle` | 1px surface boundaries over drop shadows |

### Typography

- **Headings:** `Sora` (`--font-sora`) with `.text-balance` (`text-wrap: balance`) and tight `-0.025em` tracking
- **Interface & Body:** `Inter` (`--font-inter`) with `leading-relaxed` (`1.625`) and `font-feature-settings: "calt", "kern", "liga", "ss03"`
- **Timers & Metrics:** `Space Grotesk` (`--font-space-grotesk`) with `tabular-nums` so live clocks never shift width
- **Telugu Script:** `Noto Sans Telugu` (`--font-noto-telugu`) paired with Romanized captions
- **Code & Shortcuts:** `JetBrains Mono` (`--font-jetbrains-mono`)

---

## Pre-Delivery UI/UX & Accessibility Checklist (`ui-ux-pro-max` Audited)

- [x] **No structural emojis as icons** — use Lucide React SVG icons (`aria-hidden="true"` when paired with visible label text)
- [x] **Visible keyboard focus rings on all inputs, selects, textareas, and buttons** — never use bare `focus:outline-none` without `focus-visible:ring-2 focus-visible:ring-[#5E6AD2]`
- [x] **Skip-to-main-content link** (`#main-content`) at the top of landing `/` and workspace shell
- [x] **WCAG >= 4.5:1 dark-mode readability** — all inputs/placeholders (`#8594AA+`) and sub-labels (`#94A3B8+`) readable over obsidian & frosted glass
- [x] **Reduced-motion respect** — honor `@media (prefers-reduced-motion: reduce)` and user `.reduced-motion` toggle (`src/app/globals.css`)
- [x] **React 19 Compiler safe** — no manual memoization hacks breaking compiler rules; clean hooks & responsive layouts (`375px` mobile through `1440px+` desktop)
