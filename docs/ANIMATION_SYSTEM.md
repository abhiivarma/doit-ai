# DOIT AI — Animation & Motion System

## 1. Timing & Easing Principles

Animations serve **focus, feedback, and emotional presence**—never flashy distraction while reading. All transitions honor `@media (prefers-reduced-motion: reduce)` and the user's `Low-Power Mode` / `.reduced-motion` toggles (`src/app/globals.css`).

| Category | Duration | Easing | Usage |
| :--- | :--- | :--- | :--- |
| Button Feedback | `120–150ms` | `ease-out` | Active press scale (`0.985`), `#5E6AD2` focus ring transition |
| Hover Interactions | `150–200ms` | `ease-out` | Surface ladder lift (`#141516` -> `#18191A`), nav rail highlight |
| Panel / Drawer Transitions | `220–280ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | Collapsible drawers, Dialog modals, Command Palette (`Ctrl+K`) |
| Scroll Reveal & Parallax | `460–520ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Landing `ScrollReveal` cards & Lenis micro-choreography |
| Reward Celebrations | `600–1400ms` | spring / `ease-out` | XP bar fill, level-up celebration, Boss victory glow |
| MIKO Idle Floating | Continuous (`3.4s` cycle) | sine wave + spring damping | Gentle `±0.08` Y-axis bob, subtle tilt |

---

## 2. MIKO Real-Time 20-State Animation Machine

Every MIKO animation state works identically across the **Three.js 3D Mesh (`Robot.tsx` / `Face.tsx` / `Hands.tsx` / `Props.tsx`)** and the **SVG Fallback (`StaticMiko.tsx`)** via the unified `MikoAnimationState` enum (`src/features/miko/animationState.ts`):

1. `idle`: Gentle floating bob, calm luminous eyes, occasional blink every `2.8–5.5s`.
2. `floating`: Enhanced upward drift during transitions or dragging.
3. `blinking`: Smooth procedural double-eyelid scale (`120ms` close/open).
4. `greeting`: Right mitten hand lifts and waves in a sine arc (`1.2s`), warm crescent eyes.
5. `smiling`: Happy upward arc eye shape, slight upward head tilt.
6. `thinking`: Left-to-right eye scan pulse + rotating orbit dot in visor, hand near chin.
7. `listening`: Forward attentive lean (`+6°` pitch), rhythmic head nod, glowing waveform bar beneath visor.
8. `speaking`: Subtle bounce synced to audio playback amplitude/cadence, glowing mouth/visor pulse.
9. `reading`: Downward head tilt (`-14°`), miniature book prop open between floating hands.
10. `writing`: Slight head lean, right hand oscillating miniature pencil prop across notebook surface.
11. `looking_left`: Clamped `-18°` yaw + eye pupil shift left (mirrors learner movement cleanly).
12. `looking_right`: Clamped `+18°` yaw + eye pupil shift right.
13. `looking_down`: Clamped `-15°` pitch + eye pupil shift down (reading desk posture).
14. `curious`: `+12°` Z-axis head tilt, one eye slightly wider (e.g., phone detected).
15. `concerned`: Soft amber-tinted eye glow (`#F0B45C` / `#D29922`), gentle concerned pose when learner steps away.
16. `encouraging`: Supportive double nod + warm indigo-green halo pulse.
17. `celebrating`: Joyful `360°` gentle spin + upward hop + floating star/XP particles.
18. `sleeping`: Dimmed calm eyelids, slow breathing scale (`4.5s` cycle), subtle floating `Zzz` glyph.
19. `taking_a_break`: Curled relaxed hover over miniature pillow prop, warm ambient glow.
20. `victory_dance`: Multi-beat rhythmic bounce + alternating hand celebration for Boss Battle & Daily Goal completion.

---

## 3. Audio & Voice State Visualizations

- **Voice Orb / Waveform:** Reactive CSS/Canvas `AnalyserNode` visualizer representing `idle`, `listening` (`#27A644` active bars), `processing` (`#5E6AD2` pulse), `speaking` (smooth harmonic), `interrupted`, `disabled` (`#8A8F98`), and `unavailable` (`#D29922`).
- **Reduced Motion & Low-Power Mode:** `.reduced-motion` and `@media (prefers-reduced-motion: reduce)` disable ambient bobbing, rain streaks, and continuous R3F rendering (`frameloop` demand/static SVG fallback via `StaticMiko`), forcing `transition-duration: 0.01ms !important` and `scroll-behavior: auto !important`.
