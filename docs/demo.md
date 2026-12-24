# DOIT AI — 90-Second Judge Demonstration Guide

This runbook maps directly to Section 12 of `DOIT_AI_BUILD.md`.

## Demo Preparation
1. Ensure local app is running (`npm run dev` on `http://localhost:3000`).
2. For accelerated presence testing during a 90-second live demo, open `/settings` (or the Study Room HUD drawer) and toggle **Demo Presence Thresholds (2s cue / 5s voice / 8s pause)**. Clearly labeled as a simulation threshold override—never falsifies focus elapsed time or XP.
3. Select the **Chemical Kinetics • half-life • short answer** task (Task 2 of the seeded `AP Intermediate Chemistry practice` course) so the live half-life viva aligns with the 90-second script.

## Scripted Walkthrough (0–90s)
- **0–10 s:** Welcome screen -> click **Try Chemistry** -> view Today's editable plan & capacity bar.
- **10–25 s:** Click **Start Studying** on Half-life -> enable optional local camera -> look down at a physical notebook. MIKO shifts to `Reading` with her miniature book while the focus timer continues smoothly.
- **25–40 s:** Step out of camera frame -> at 2s visual cue (`Checking`), at 5s MIKO asks *"Abhi, ekkadiki vellav? Come on, let's finish this!"*, at 8s timer freezes cleanly (`Paused`). Step back in -> friendly wave + 3s cancelable resume countdown!
- **40–55 s:** Click **Finish Topic** -> MIKO moves to center in Recall Room -> answer aloud (or type): *"It stays the same."* -> transcript editor displays input -> submit -> MIKO awards `1/2` and asks *"Which equation explains that?"*.
- **55–70 s:** Answer follow-up: *"Because t½ = ln(2)/k, which has no [A]₀ term."* -> graded `2/2` with citation `[CK-01 p.1]` and `+30 XP` (`+10 focus` + `+20 mastery`).
- **70–85 s:** Click **Continue** -> next task (`units and definitions`) queues automatically, and `half-life` shows its scheduled `+1d` spaced review date.
- **85–90 s:** Dashboard confirms completed task, updated streak/XP, and immediate next action.

*Reset Demo Presence Thresholds back to Standard (`5s / 15s / 30s`) after the demonstration.*
