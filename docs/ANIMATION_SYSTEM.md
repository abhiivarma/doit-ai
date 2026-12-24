# DOIT AI — Animation & Motion System

## 1. Timing & Easing Principles

Animations serve **focus, feedback, and emotional presence**—never flashy distraction while reading. All transitions honor `prefers-reduced-motion: reduce` and the user's `Low-Power Mode` toggle.

| Category | Duration | Easing | Usage |
| :--- | :--- | :--- | :--- |
| Button Feedback | `120–160ms` | `cubic-bezier(0.2, 0, 0, 1)` | Active press scale (`0.98`), focus ring fade |
| Hover Interactions | `150–200ms` | `ease-out` | Card surface lift (`#1B2336` -> `#242E46`), nav pill highlight |
| Panel / Drawer Transitions | `220–280ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | Collapsible notes, PDF drawer, Command Palette (`Cmd+K`) |
| Page & Study Room Entry | `280–380ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | Dashboard -> Study Room focus transition |
| Reward Celebrations | `600–1400ms` | spring / `ease-out` | XP bar fill, level-up burst, Boss victory glow |
| MIKO Idle Floating | Continuous (`3.2s` cycle) | sine wave + spring damping | Gentle `±0.08` Y-axis bob, subtle tilt |

---

## 2. MIKO Real-Time 20-State Animation Machine

Every MIKO animation state works identically across the **Three.js 3D Mesh** and the **SVG Fallback (`StaticMiko`)** via a unified `MikoAnimationState` enum:

1. `idle`: Gentle floating bob, calm mint eyes, occasional blink every `2.8–5.5s`.
2. `floating`: Enhanced upward drift during transitions or dragging.
3. `blinking`: Smooth procedural double-eyelid scale (`120ms` close/open).
4. `greeting`: Right mitten hand lifts and waves in a sine arc (`1.2s`), warm crescent eyes.
5. `smiling`: Happy upward arc eye shape, slight upward head tilt.
6. `thinking`: Left-to-right eye scan pulse + rotating orbit dot in visor, hand near chin.
7. `listening`: Forward attentive lean (`+6°` pitch), rhythmic head nod, glowing waveform bar beneath visor.
8. `speaking`: Subtle bounce synced to audio playback amplitude/cadence, glowing mouth/visor pulse.
9. `reading`: Downward head tilt (`-14°`), miniature pearl-and-indigo book prop open between floating hands.
10. `writing`: Slight head lean, right hand oscillating miniature pencil prop across notebook surface.
11. `looking_left`: Clamped `-18°` yaw + eye pupil shift left (mirrors learner movement cleanly).
12. `looking_right`: Clamped `+18°` yaw + eye pupil shift right.
13. `looking_down`: Clamped `-15°` pitch + eye pupil shift down (reading desk posture).
14. `curious`: `+12°` Z-axis head tilt, one eye slightly wider (e.g., phone detected).
15. `concerned`: Soft amber-tinted eye glow (`#FFD084`), gentle drift toward center when learner is away > 15s (never blocking buttons).
16. `encouraging`: Supportive double nod + warm violet-mint halo pulse.
17. `celebrating`: Joyful `360°` gentle spin + upward hop + floating star/XP particles.
18. `sleeping`: Dimmed calm eyelids, slow breathing scale (`4.5s` cycle), subtle floating `Zzz` glyph.
19. `taking_a_break`: Curled relaxed hover over miniature pillow prop, warm ambient glow.
20. `victory_dance`: Multi-beat rhythmic bounce + alternating hand celebration for Boss Battle & Daily Goal completion.

---

## 3. Audio & Voice State Visualizations

- **Voice Orb / Waveform:** 7-bar reactive CSS/Canvas visualizer representing `idle` (flat calm pulse), `listening` (mint `#4ADEB0` reactive bars), `processing` (violet `#8B5CF6` wave sweep), `speaking` (indigo-mint smooth harmonic), `interrupted` (quick fade-out snap), `disabled` (muted slate `#64748B`), `unavailable` (amber dashed bar).
- **Reduced Motion:** Replaces continuous bobbing, rain streaks, and victory spins with gentle opacity cross-fades (`150ms`) and crisp static pose changes.
