import type { RawVisionFrameSignal } from './classifier';

// Verified Google MediaPipe public model paths (Apache-2.0) used only when user opts into local camera
export const MEDIAPIPE_WASM_LOCAL_PATH = '/wasm';
export const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const OBJECT_DETECTOR_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

export interface VisionRuntimeHandles {
  detectFrame: (video: HTMLVideoElement, timestampMs: number, runObjectCheck: boolean) => RawVisionFrameSignal;
  dispose: () => void;
  modelReady: boolean;
  objectDetectorReady: boolean;
  errorReason: string | null;
}

export function estimatePoseFromLandmarks(
  landmarks: Array<{ x: number; y: number; z?: number }>
): { pitchDeg: number; yawDeg: number } {
  if (landmarks.length < 264) {
    return { pitchDeg: 0, yawDeg: 0 };
  }

  const nose = landmarks[1];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const forehead = landmarks[10];
  const chin = landmarks[152];

  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeSpan = Math.max(0.05, Math.abs(rightEye.x - leftEye.x));
  const yawNormalized = (nose.x - eyeMidX) / eyeSpan;
  const yawDeg = Math.max(-45, Math.min(45, yawNormalized * 65));

  const faceHeight = Math.max(0.05, Math.abs(chin.y - forehead.y));
  const faceMidY = (forehead.y + chin.y) / 2;
  const pitchNormalized = (nose.y - faceMidY) / faceHeight;
  const pitchDeg = Math.max(-35, Math.min(45, (pitchNormalized - 0.04) * 110));

  return { pitchDeg, yawDeg };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      }
    );
  });
}

/**
 * Lazily initializes MediaPipe FaceLandmarker + EfficientDet-Lite0 ObjectDetector in the browser.
 * Tries GPU delegate first and gracefully falls back to CPU so Windows laptops never fail to start.
 */
export async function createLocalVisionRuntime(): Promise<VisionRuntimeHandles> {
  try {
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await withTimeout(
      vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_LOCAL_PATH),
      8000,
      'WASM loader'
    );

    const createFace = async (delegate: 'GPU' | 'CPU') =>
      withTimeout(
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.62,
          minFacePresenceConfidence: 0.62,
          minTrackingConfidence: 0.58,
        }),
        9000,
        `FaceLandmarker(${delegate})`
      );

    let faceLandmarker: Awaited<ReturnType<typeof vision.FaceLandmarker.createFromOptions>>;
    try {
      faceLandmarker = await createFace('GPU');
    } catch {
      faceLandmarker = await createFace('CPU');
    }

    let objectDetector: Awaited<ReturnType<typeof vision.ObjectDetector.createFromOptions>> | null = null;
    try {
      objectDetector = await withTimeout(
        vision.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: OBJECT_DETECTOR_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          scoreThreshold: 0.4,
          maxResults: 5,
          categoryAllowlist: ['book', 'cell phone', 'laptop'],
        }),
        9000,
        'ObjectDetector'
      );
    } catch {
      objectDetector = null;
    }

    let lastObjects: Array<{ label: string; score: number }> = [];

    return {
      modelReady: true,
      objectDetectorReady: Boolean(objectDetector),
      errorReason: objectDetector ? null : 'Face tracking active (object model unavailable offline).',
      detectFrame: (video, timestampMs, runObjectCheck) => {
        try {
          const faceRes = faceLandmarker.detectForVideo(video, timestampMs);
          const firstFace = faceRes.faceLandmarks?.[0];
          // Reject tiny spurious wall-pattern false positives (<8.5% frame span)
          let faceDetected = Boolean(firstFace && firstFace.length > 10);
          if (faceDetected && firstFace) {
            const xs = firstFace.map((p) => p.x);
            const ys = firstFace.map((p) => p.y);
            const spanX = Math.max(...xs) - Math.min(...xs);
            const spanY = Math.max(...ys) - Math.min(...ys);
            if (spanX < 0.085 || spanY < 0.085) {
              faceDetected = false;
            }
          }
          const pose = faceDetected && firstFace ? estimatePoseFromLandmarks(firstFace) : { pitchDeg: 0, yawDeg: 0 };

          if (runObjectCheck && objectDetector) {
            const objRes = objectDetector.detectForVideo(video, timestampMs);
            lastObjects = (objRes.detections ?? []).flatMap((det) =>
              det.categories
                .filter((c) => c.categoryName)
                .map((c) => ({
                  label: c.categoryName.toLowerCase(),
                  score: c.score ?? 0,
                }))
            );
          }

          return {
            timestampMs,
            faceDetected,
            headPitchDeg: pose.pitchDeg,
            headYawDeg: pose.yawDeg,
            detectedObjects: lastObjects,
            detectorHealthy: true,
          };
        } catch {
          return {
            timestampMs,
            faceDetected: true,
            headPitchDeg: 0,
            headYawDeg: 0,
            detectedObjects: [],
            detectorHealthy: false,
          };
        }
      },
      dispose: () => {
        try {
          faceLandmarker.close();
        } catch {
          // ignore
        }
        try {
          objectDetector?.close();
        } catch {
          // ignore
        }
      },
    };
  } catch (err) {
    return {
      modelReady: false,
      objectDetectorReady: false,
      errorReason:
        err instanceof Error
          ? `Camera active without AI vision (${err.message}).`
          : 'Camera preview active; MediaPipe offline.',
      detectFrame: (_video, timestampMs) => ({
        timestampMs,
        faceDetected: true,
        headPitchDeg: 0,
        headYawDeg: 0,
        detectedObjects: [],
        detectorHealthy: false,
      }),
      dispose: () => undefined,
    };
  }
}
