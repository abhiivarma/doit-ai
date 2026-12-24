export interface CameraStreamResult {
  ok: boolean;
  stream: MediaStream | null;
  errorMessage: string | null;
}

export async function requestLocalWebcamStream(): Promise<CameraStreamResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      stream: null,
      errorMessage: 'Camera API requires HTTPS or localhost in a modern browser.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 15, max: 24 },
        facingMode: 'user',
      },
      audio: false,
    });
    return { ok: true, stream, errorMessage: null };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        ok: false,
        stream: null,
        errorMessage: 'Camera permission declined. Timer, typed recall, and XP remain 100% usable.',
      };
    }
    return {
      ok: false,
      stream: null,
      errorMessage: 'No webcam detected or camera is busy. Timer continues normally.',
    };
  }
}

export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}
