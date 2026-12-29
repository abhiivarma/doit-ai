'use client';

import { useEffect, useState } from 'react';

export interface MediaPermissionSnapshot {
  camera: string;
  microphone: string;
  secureContext: boolean;
  origin: string;
  hasMediaDevices: boolean;
  hasGetDisplayMedia: boolean;
}

export function formatMediaError(err: unknown, context: 'cam' | 'mic' | 'both' | 'screen'): string {
  const name = err instanceof Error ? err.name : '';
  const target =
    context === 'screen'
      ? 'screen sharing'
      : context === 'cam'
        ? 'camera'
        : context === 'mic'
          ? 'microphone'
          : 'camera or microphone';

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return `Blocked: ${target} requires HTTPS or localhost (${window.location.origin} is insecure).`;
  }

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return context === 'screen'
        ? 'Screen sharing was cancelled or blocked. Click "Share Screen" to try again.'
        : `Permission denied for ${target}. Click the lock/site-settings icon in your browser address bar to allow access, then retry.`;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return `No ${target} device found. Check that your webcam/mic is plugged in and enabled in Windows/macOS settings.`;
    case 'NotReadableError':
    case 'TrackStartError':
      return `Your ${target} is currently locked by another app or tab (e.g., Zoom, Meet, Teams, or another browser tab). Close it and try again.`;
    case 'OverconstrainedError':
      return `Requested ${target} settings are not supported by your device. Try switching devices or restarting your browser.`;
    case 'AbortError':
      return `${target[0].toUpperCase()}${target.slice(1)} request was interrupted. Please click the button again.`;
    default:
      return context === 'screen'
        ? 'Could not start screen sharing. Check browser support and permissions.'
        : `Could not access ${target}. Check permissions and device availability — AI chat and timer remain live.`;
  }
}

export async function queryMediaPermissions(): Promise<MediaPermissionSnapshot> {
  const secureContext = typeof window !== 'undefined' ? window.isSecureContext : true;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const hasMediaDevices = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const hasGetDisplayMedia =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

  let camera = 'unknown';
  let microphone = 'unknown';

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const camRes = await navigator.permissions.query({ name: 'camera' as PermissionName });
      camera = camRes.state;
    } catch {
      camera = 'unsupported';
    }
    try {
      const micRes = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      microphone = micRes.state;
    } catch {
      microphone = 'unsupported';
    }
  }

  return {
    camera,
    microphone,
    secureContext,
    origin,
    hasMediaDevices,
    hasGetDisplayMedia,
  };
}

/**
 * Lightweight Web Audio RMS speaking detector.
 * Cleans up its AudioContext and interval strictly on unmount or stream change.
 */
export function useSpeakingDetector(stream: MediaStream | null, enabled: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!enabled || !stream) {
      queueMicrotask(() => setSpeaking(false));
      return;
    }
    const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length === 0) {
      queueMicrotask(() => setSpeaking(false));
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    try {
      ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      timer = setInterval(() => {
        if (!analyser) return;
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i += 1) {
          const centered = (data[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / data.length);
        setSpeaking(rms > 0.045);
      }, 140);
    } catch {
      // Ignore autoplay/AudioContext restrictions gracefully
    }

    return () => {
      if (timer) clearInterval(timer);
      try {
        source?.disconnect();
      } catch {
        // ignore
      }
      if (ctx) {
        void ctx.close().catch(() => undefined);
      }
    };
  }, [stream, enabled]);

  return speaking;
}
