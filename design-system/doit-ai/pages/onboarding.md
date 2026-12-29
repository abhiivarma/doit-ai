# DOIT AI — Onboarding & Landing Setup Overrides

> **PROJECT:** DOIT AI · **Routes:** `/` (Hero + Embedded Wizard) and `/onboarding`
> **Overrides:** Extends `design-system/doit-ai/MASTER.md` with focused step-flow rules.

---

## Page-Specific Rules

### Layout & Progression
- **Guided 5-Step Flow:** `1. Class` -> `2. Camera & Mic` -> `3. Syllabus` -> `4. Chapters` -> `5. Exam Date`
- **Unskippable Tour Avoided:** Always expose a non-blocking **Skip to Today →** / **Try Chemistry** / **Load Sample** escape hatch so learners are never trapped before entering Focus Hub.
- **Step Pills:** Interactive step pills expose `aria-current="step"`, keyboard focus rings, and click-back navigation cleanly.

### AI & Hardware Transparency
- Clearly badge AI-assisted capabilities (`Sarvam Document Reader`, `Auto-Sorted in Book Order`, `Sorted 1 → N`).
- Camera & Mic permissions stay optional and strictly local (`Zero frames recorded or sent`).
- Keep `CTA` hierarchy crisp: primary mint action for advancing steps and finishing Day 1 setup; subtle ghost/secondary controls for Back, Skip, and Sample loaders.
