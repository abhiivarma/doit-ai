# Local Computer Vision Assets & License Notes

DOIT AI performs webcam presence, reading/writing posture, and physical book vs. mobile phone detection **100% locally on the learner's device** using `@mediapipe/tasks-vision` (Apache-2.0 License).

## Models Used (When Camera Supervision Is Enabled)
1. **MediaPipe Face Landmarker (`face_landmarker.task`)**:
   - License: Apache-2.0 (Google MediaPipe)
   - Purpose: Approximate face presence & head pitch/yaw pose clamping for MIKO eye tracking & reading detection. No facial recognition, embeddings, or biometric templates are stored.
2. **MediaPipe EfficientDet-Lite0 (`efficientdet_lite0.tflite`)**:
   - License: Apache-2.0 (COCO 80-class pre-trained detector)
   - Verified Labels: `book`, `cell phone`
   - Sampling budget on 8 GB Windows laptop: `640×480`, ~5 face samples/sec, ~1 object sample/sec.

## Local Asset Hosting
Run `npm run setup:vision` (or let the build/setup script copy `@mediapipe/tasks-vision/wasm` into `public/wasm/` and optionally download local `.task`/`.tflite` files into `public/models/` for offline inference, falling back safely to Google MediaPipe CDN only when opted in and online, or timer-only mode offline).
