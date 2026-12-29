import type { RawVisionFrameSignal } from './classifier';

// Local asset paths first (offline-ready via setup:vision), falling back to Google MediaPipe CDN only when online
export const MEDIAPIPE_WASM_LOCAL_PATH = '/wasm';
export const FACE_LANDMARKER_LOCAL_PATH = '/models/face_landmarker.task';
export const OBJECT_DETECTOR_LOCAL_PATH = '/models/efficientdet_lite0.tflite';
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

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  options?: { signal?: AbortSignal; onLateResolve?: (value: T) => void }
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new Error(`${label} aborted`));
      return;
    }
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(id);
      reject(new Error(`${label} aborted`));
    };
    const id = setTimeout(() => {
      if (settled) return;
      settled = true;
      options?.signal?.removeEventListener('abort', onAbort);
      reject(new Error(`${label} timed out`));
    }, ms);

    options?.signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (v) => {
        if (settled) {
          options?.onLateResolve?.(v);
          return;
        }
        settled = true;
        clearTimeout(id);
        options?.signal?.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(id);
        options?.signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function resolveModelAssetPath(
  localPath: string,
  remoteUrl: string,
  signal?: AbortSignal
): Promise<string> {
  if (typeof fetch !== 'undefined') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(localPath, { method: 'HEAD', signal: ctrl.signal });
      if (res.ok) {
        return localPath;
      }
    } catch {
      // Local model absent, check online fallback below
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Model unavailable offline');
  }
  return remoteUrl;
}

/**
 * Lazily initializes MediaPipe FaceLandmarker + EfficientDet-Lite0 ObjectDetector in the browser.
 * Probes local /models/* assets first and tries GPU -> CPU fallback cleanly without leaking timed-out instances.
 */
export async function createLocalVisionRuntime(options?: {
  lowPowerMode?: boolean;
  signal?: AbortSignal;
}): Promise<VisionRuntimeHandles> {
  const signal = options?.signal;
  try {
    const vision = await import('@mediapipe/tasks-vision');
    if (signal?.aborted) throw new Error('Vision startup aborted');

    const fileset = await withTimeout(
      vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_LOCAL_PATH),
      8000,
      'WASM loader',
      { signal }
    );

    const faceModelPath = await resolveModelAssetPath(
      FACE_LANDMARKER_LOCAL_PATH,
      FACE_LANDMARKER_MODEL_URL,
      signal
    );

    const createFace = async (delegate: 'GPU' | 'CPU') =>
      withTimeout(
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: faceModelPath, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }),
        9000,
        `FaceLandmarker(${delegate})`,
        {
          signal,
          onLateResolve: (inst) => {
            try {
              inst.close();
            } catch {
              // ignore
            }
          },
        }
      );

    let faceLandmarker: Awaited<ReturnType<typeof vision.FaceLandmarker.createFromOptions>>;
    if (options?.lowPowerMode) {
      faceLandmarker = await createFace('CPU');
    } else {
      try {
        faceLandmarker = await createFace('GPU');
      } catch {
        if (signal?.aborted) throw new Error('Vision startup aborted');
        faceLandmarker = await createFace('CPU');
      }
    }

    let objectDetector: Awaited<ReturnType<typeof vision.ObjectDetector.createFromOptions>> | null = null;
    try {
      const objModelPath = await resolveModelAssetPath(
        OBJECT_DETECTOR_LOCAL_PATH,
        OBJECT_DETECTOR_MODEL_URL,
        signal
      );
      objectDetector = await withTimeout(
        vision.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: objModelPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          scoreThreshold: 0.4,
          maxResults: 5,
          categoryAllowlist: ['book', 'cell phone', 'laptop'],
        }),
        9000,
        'ObjectDetector',
        {
          signal,
          onLateResolve: (inst) => {
            try {
              inst.close();
            } catch {
              // ignore
            }
          },
        }
      );
    } catch {
      objectDetector = null;
    }

    let lastTimestamp = 0;

    return {
      modelReady: true,
      objectDetectorReady: Boolean(objectDetector),
      errorReason: objectDetector ? null : 'Face tracking active (object model unavailable offline).',
      detectFrame: (video, timestampMs, runObjectCheck) => {
        const safeTs = Math.max(lastTimestamp + 1, Math.floor(timestampMs));
        lastTimestamp = safeTs;

        try {
          const faceRes = faceLandmarker.detectForVideo(video, safeTs);
          const firstFace = faceRes.faceLandmarks?.[0];
          // Reject tiny spurious wall-pattern false positives while allowing steep downward writing poses
          let faceDetected = Boolean(firstFace && firstFace.length > 10);
          if (faceDetected && firstFace) {
            const xs = firstFace.map((p) => p.x);
            const ys = firstFace.map((p) => p.y);
            const spanX = Math.max(...xs) - Math.min(...xs);
            const spanY = Math.max(...ys) - Math.min(...ys);
            if (spanX < 0.075 || spanY < 0.065) {
              faceDetected = false;
            }
          }
          const pose = faceDetected && firstFace ? estimatePoseFromLandmarks(firstFace) : { pitchDeg: 0, yawDeg: 0 };

          let freshObjects: Array<{ label: string; score: number }> = [];
          if (runObjectCheck && objectDetector) {
            try {
              const objRes = objectDetector.detectForVideo(video, safeTs);
              freshObjects = (objRes.detections ?? []).flatMap((det) =>
                det.categories
                  .filter((c) => c.categoryName)
                  .map((c) => ({
                    label: c.categoryName.toLowerCase(),
                    score: c.score ?? 0,
                  }))
              );
            } catch {
              freshObjects = [];
            }
          }

          return {
            timestampMs: safeTs,
            faceDetected,
            headPitchDeg: pose.pitchDeg,
            headYawDeg: pose.yawDeg,
            detectedObjects: freshObjects,
            detectorHealthy: true,
            objectCheckRan: runObjectCheck && Boolean(objectDetector),
          };
        } catch {
          return {
            timestampMs: safeTs,
            faceDetected: true,
            headPitchDeg: 0,
            headYawDeg: 0,
            detectedObjects: [],
            detectorHealthy: false,
            objectCheckRan: false,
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
        objectCheckRan: false,
      }),
      dispose: () => undefined,
    };
  }
}
