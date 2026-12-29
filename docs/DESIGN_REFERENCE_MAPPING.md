# DOIT AI — Design Reference Mapping

This document records how the available `DESIGN.md` specifications and external visual benchmarks were distilled into DOIT AI's single cohesive design language—taking the strongest structural principle from each without creating a patchwork UI.

| Source System | File Read / Benchmark | What DOIT AI Adopted | What DOIT AI Deliberately Excluded |
| :--- | :--- | :--- | :--- |
| **Linear** | `linear.design (1).md` | Obsidian surface ladder (`#08090A` -> `#191A1B`), 1px hairline borders (`#23252A`), left navigation rail, restrained typography hierarchy, zero card bloat | Ultra-flat black (`#010102`) void across reading cards |
| **Raycast** | `raycast.design.md` | `Cmd/Ctrl + K` command palette, `kbd` shortcut chips (`4px` radius), `Inter` with `calt, kern, liga, ss03` alternates, crisp search-first workflows | Pure monochrome white CTAs and red diagonal stripe hero |
| **Stripe** | `stripe.design.md` | `tabular-nums` (`tnum`) for all timers/XP/analytics, disciplined financial-grade metric tables and charts | Light-canvas gradient mesh blobs across page headers |
| **GitHub** | `github.design.md` | Contribution-style study activity heatmap separating focus minutes, verified recall, and completed tasks; clear diff/evidence highlighting | GitHub's low-contrast variable-weight thin display headings |
| **Notion** | `notion.design (3).md` | Clean block-based study material library, collapsible chapter sections, structured hierarchy editor, calm note-taking | Light-only pastel sticky-note marketing cards |
| **Duolingo** | `duolingo.design.md` | Visual chapter roadmap nodes, XP & streak reward loops, Boss Battles, tactile bottom-lip button affordance for key gamified actions | Cartoon 2D owl aesthetics, loud all-caps marketing typography |
| **Coursera** | `coursera.design.md` | Strict learning hierarchy (`Goal -> Course -> Subject -> Chapter -> Topic -> Question Group -> Session -> Verification -> Revision`), progress % indicators | Corporate catalog tile density and rectangular light-blue theme |
| **Todoist** | `todoist.design.md` | Instant "what's next" clarity, quick-add task input, priority badges, overdue/backlog recovery flags without guilt | Notebook-paper white canvas and doodle margins |
| **TickTick** | `ticktick.design.md` | Clear Pomodoro/Stopwatch/Custom timer modes, big legible countdown digits, integrated daily planner/time-blocks | 30px oversized tablet-style cards and system-ui font lock |
| **Excalidraw** | `excalidraw.design.md` | Minimal floating whiteboard toolbar, pen/highlighter/eraser/color swatches, pure `#FFFFFF` paper canvas inside `Whiteboard.tsx` | Sketchy hand-drawn chrome outside the whiteboard surface |
| **Claude** | `claude.design.md` | Long-form readable AI tutor layout, clean typography width (`max-w-prose`), clear contextual follow-ups without chat-bubble noise | Warm cream `#faf9f5` editorial paper and serif display headlines |
| **Perplexity** | `perplexity.design.md` | Grounded inline source citations (`[CK-01 p.1]`), click-to-open exact source drawer, suggested follow-up pills | Light cream search-first canvas |
| **ElevenLabs** | `elevenlabs.design.md` | Voice persona preview controls, clean waveform & 7-state speaking/listening indicators | Light editorial print magazine styling and paid ElevenLabs APIs |
| **Headspace** | `headspace.design.md` | Supportive zero-shame copy, gentle empty states, friendly character warmth on quiz misses and break screens | Warm off-white `#f9f4f2` floor and 2D mascot orbs |
| **Calm** | `calm.design.md` | Atmospheric break environments, non-distracting background depth, readable overlay scrims | Light print-quarterly palette |
| **Discord** | `discord.design.md` | Private invite-code rooms, participant online/ready indicators, synchronized study timers without webcam/answer leaks | Rainbow candy feature cards and loud uppercase display |
| **Steam** | `steam.design.md` | Game-inspired player profile, achievement showcase grid, coin-based accessory/environment inventory | Sharp 2px 2003 forum chrome and lime/cyan dual-store gradients |
| **Spirit City / Focus Friend / Finch / LifeAt / Forest / Brilliant / Quizlet** | Phase 4 web benchmarks | Cozy animated study desk backdrop, MIKO reading/writing beside timer, companion naming/friendship level, collapsible workspace panels, interactive step checks, oral/written/flashcard verification | Proprietary characters, locked paywalls, heavy 3D room meshes that hurt 8GB RAM laptops |
