# DOIT AI — Privacy, Permissions & Cost Guardrails

1. **Zero Automatic Surveillance:** Welcome page never triggers camera or microphone prompts. Webcam and microphone permissions are separate, explicit, opt-in actions inside Calibration or Study/Recall rooms.
2. **100% On-Device Vision:** MediaPipe `FaceLandmarker` and `ObjectDetector` run strictly inside the browser. No webcam frames, face templates, biometrics, or continuous video are ever stored, logged, or sent to Sarvam AI or Supabase.
3. **Deliberate Answer Photo Upload:** Written-answer photo inspection is an explicit manual action with local preview, crop rectangle, and user confirmation before optional extraction.
4. **No Cross-User Leakage in Study Rooms:** Multiplayer rooms share only pseudonyms, ready state, synchronized countdown, and verified room XP. Camera, mic audio, raw quiz answers, and uploaded textbooks are never shared.
5. **₹0 Cost Guarantee:**
   - `AI_ENABLED=false` and `AI_FREE_CREDIT_LIMIT_INR=0` by default.
   - Server reserves worst-case INR cost before calling Sarvam (`sarvam-105b`, `saaras:v4`, `bulbul:v4-flash`, `doc-ai`) and reconciles actual tokens/characters/seconds against the atomic budget tracker.
   - If quota is `0` or exhausted, routes return `NO_CREDITS` cleanly and the UI gracefully offers **Practice Demo** mode.
6. **Guest Control & Account Deletion:** Guests can reset all local IndexedDB records in one click from Settings. Authenticated users can export JSON and permanently delete records.
