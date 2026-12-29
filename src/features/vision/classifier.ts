import type { VisionObservationState } from '@/lib/contracts/entities';

export interface RawVisionFrameSignal {
  timestampMs: number;
  faceDetected: boolean;
  headPitchDeg: number; // positive = looking down toward desk/book
  headYawDeg: number; // negative = left, positive = right
  detectedObjects: Array<{ label: string; score: number }>;
  detectorHealthy: boolean;
  objectCheckRan?: boolean;
}

export interface SmoothedVisionDecision {
  observation: VisionObservationState;
  absenceDurationSec: number;
  clampedGazeX: number; // [-1, 1] for MIKO eye follow
  clampedGazeY: number; // [-1, 1]
  confidenceLabel: 'confident' | 'uncertain';
}

export class TemporalVisionClassifier {
  private window: RawVisionFrameSignal[] = [];
  private lastPresentAtMs: number | null = null;
  private readonly maxWindowMs = 4500;

  public reset(nowMs: number = Date.now()): void {
    this.window = [];
    this.lastPresentAtMs = nowMs;
  }

  public push(signal: RawVisionFrameSignal): SmoothedVisionDecision {
    this.window.push(signal);
    const cutoff = signal.timestampMs - this.maxWindowMs;
    this.window = this.window.filter((s) => s.timestampMs >= cutoff);

    if (this.lastPresentAtMs === null || this.lastPresentAtMs > signal.timestampMs + 5000) {
      // Self-heal clock origin mismatch (e.g. if reset used Epoch ms while frames use performance.now)
      this.lastPresentAtMs = signal.timestampMs;
    }

    if (!signal.detectorHealthy) {
      return {
        observation: 'uncertain',
        absenceDurationSec: 0,
        clampedGazeX: 0,
        clampedGazeY: 0,
        confidenceLabel: 'uncertain',
      };
    }

    const recent = this.window;
    const faceHits = recent.filter((s) => s.faceDetected);
    // Count trailing consecutive misses so walking away switches to 'away' in ~0.9s instead of waiting 4.5s
    let trailingMissing = 0;
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      if (!recent[i].faceDetected) trailingMissing += 1;
      else break;
    }
    const anyFaceRecently = faceHits.length > 0 && trailingMissing < 4;

    if (signal.faceDetected) {
      this.lastPresentAtMs = signal.timestampMs;
    } else if (anyFaceRecently && faceHits.length > 0) {
      this.lastPresentAtMs = Math.max(
        this.lastPresentAtMs,
        faceHits[faceHits.length - 1].timestampMs
      );
    }

    const absenceDurationSec = anyFaceRecently
      ? 0
      : Math.max(0, Math.floor((signal.timestampMs - this.lastPresentAtMs) / 1000));

    // Average head pose smoothly across visible face frames
    const avgYaw =
      faceHits.length > 0
        ? faceHits.reduce((sum, f) => sum + f.headYawDeg, 0) / faceHits.length
        : 0;
    const avgPitch =
      faceHits.length > 0
        ? faceHits.reduce((sum, f) => sum + f.headPitchDeg, 0) / faceHits.length
        : 0;

    // Clamp MIKO eye movement smoothly in [-1, 1] (mirrored once for natural webcam feel)
    const clampedGazeX = Math.max(-1, Math.min(1, -avgYaw / 25));
    const clampedGazeY = Math.max(-1, Math.min(1, -avgPitch / 25));

    // Evaluate object detections ONLY on frames where the object detector actually ran
    const objectCheckedFrames = recent.filter((s) => s.objectCheckRan !== false);
    const phoneHits = objectCheckedFrames.filter((s) =>
      s.detectedObjects.some((o) => o.label === 'cell phone' && o.score >= 0.45)
    );
    const strongPhone =
      signal.objectCheckRan !== false &&
      signal.detectedObjects.some((o) => o.label === 'cell phone' && o.score >= 0.62);

    const bookHits = objectCheckedFrames.filter((s) =>
      s.detectedObjects.some((o) => o.label === 'book' && o.score >= 0.4)
    );

    if (!anyFaceRecently) {
      return {
        observation: 'away',
        absenceDurationSec,
        clampedGazeX: 0,
        clampedGazeY: 0,
        confidenceLabel: recent.length >= 3 ? 'confident' : 'uncertain',
      };
    }

    if (phoneHits.length >= 2 || strongPhone) {
      return {
        observation: 'phone_visible',
        absenceDurationSec: 0,
        clampedGazeX,
        clampedGazeY,
        confidenceLabel: phoneHits.length >= 2 ? 'confident' : 'uncertain',
      };
    }

    // Book + downward pose strongly indicates book/notebook study
    if (bookHits.length >= 1 && avgPitch >= 8) {
      return {
        observation: avgPitch >= 15 ? 'possible_writing' : 'book_likely',
        absenceDurationSec: 0,
        clampedGazeX,
        clampedGazeY,
        confidenceLabel: 'confident',
      };
    }

    if (bookHits.length >= 1) {
      return {
        observation: 'book_likely',
        absenceDurationSec: 0,
        clampedGazeX,
        clampedGazeY,
        confidenceLabel: 'confident',
      };
    }

    // Looking down without phone detected is valid notebook/paper study, never away!
    if (avgPitch >= 12) {
      return {
        observation: 'possible_writing',
        absenceDurationSec: 0,
        clampedGazeX,
        clampedGazeY,
        confidenceLabel: 'uncertain',
      };
    }

    return {
      observation: 'screen_likely',
      absenceDurationSec: 0,
      clampedGazeX,
      clampedGazeY,
      confidenceLabel: 'confident',
    };
  }
}
