# DOIT AI — 90-Second Judge Demonstration Guide

## Demo Preparation
1. Start the local server (`npm run dev` or `npm run start -- -p 3000` on `http://localhost:3000`).
2. For accelerated presence testing during a 90-second live demo, open `/settings` and toggle **Accelerated Presence Demo Setting** (`Demo Presence Thresholds`: changes absence thresholds from standard `3s cue & voice / 30s pause` to `2s cue & voice / 8s pause` without ever altering elapsed focus seconds or XP).
3. From `/` click **Try Chemistry** -> on `/today`, pick **Chemical Kinetics • half-life • short answer** (`task-ck-02` of the seeded `AP Intermediate Chemistry practice` course) so the live half-life viva aligns with the 90-second script.

## Scripted Walkthrough (0–90s)
- **0–10 s:** Welcome screen (`/`) -> click **Try Chemistry** -> view Today's capacity-packed plan on `/today`.
- **10–25 s:** Click **Start Studying** on Half-life -> enable optional local camera -> look down at a physical notebook. MIKO shifts to `reading` with her miniature book while the monotonic focus timer continues smoothly.
- **25–40 s:** Step out of camera frame -> at `2s` (demo preset) visual cue (`checking`) & polite localized voice prompt (*"Come on, come on! It appears you have stepped away from your workstation. Kindly return to your desk immediately."*), repeating every `8s` if still absent, and at `8s` timer freezes cleanly (`paused`). Step back in -> welcome-back greeting + 3s cancelable resume countdown!
- **40–55 s:** Click **Finish Topic** -> MIKO routes to `/recall/[id]` -> answer aloud (`saaras:v4` STT / browser mic) or type: *"It stays the same."* -> transcript editor displays input -> submit -> MIKO awards `1/2` and asks *"Which equation explains that?"*.
- **55–70 s:** Answer follow-up: *"Because t½ = ln(2)/k, which has no [A]₀ term."* -> graded `2/2` with citation `[CK-01 p.1]` and `+30 XP` (`+10 focus` + `+20 mastery`).
- **70–85 s:** Click **Continue** -> next task (`units and definitions`) queues automatically, and `half-life` schedules its initial `+1d` spaced review.
- **85–90 s:** Dashboard (`/today`) and Analytics (`/progress`) confirm completed task, updated streak/XP, and immediate next action.

## Bonus Live Highlights (Optional)
- **10-Language & Live Voice Call Showcase (`/tutor`, `/settings`):** Switch across Hindi, Telugu, Tamil, Kannada, Malayalam, Bengali, Gujarati, Marathi, Punjabi, and Odia (`mayura:v1` + `bulbul:v3` + `/transliterate` + `/text-lid`) or start a 1-on-1 Live Voice Call.
- **Discord Study Room (`/rooms`):** Open a second browser/incognito window, join via the 6-char invite code, toggle synced sprint timer, or share `#syllabus-timetable` chapters.

*Reset **Accelerated Presence Demo Setting** back off in `/settings` after the demonstration.*
