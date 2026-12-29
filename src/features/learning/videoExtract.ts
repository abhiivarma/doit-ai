'use client';

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

const MAX_MEDIA_AUDIO_DECODE_BYTES = 40 * 1024 * 1024;

/** Encodes a mono AudioBuffer downsampled to 16 kHz 16-bit PCM WAV (capped <= 28s for Sarvam STT REST). */
export function encodeAudioBufferToWav16k(buffer: AudioBuffer, maxSeconds = 28): Blob {
  const targetRate = 16_000;
  const durationSec = Math.min(buffer.duration, maxSeconds);
  const targetSamples = Math.max(1, Math.floor(durationSec * targetRate));
  const channels = buffer.numberOfChannels;
  const srcRate = buffer.sampleRate;
  const ratio = srcRate / targetRate;

  const pcm = new Int16Array(targetSamples);
  for (let i = 0; i < targetSamples; i += 1) {
    const srcIdx = Math.min(buffer.length - 1, Math.floor(i * ratio));
    let mixed = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      mixed += buffer.getChannelData(ch)[srcIdx] ?? 0;
    }
    mixed /= Math.max(1, channels);
    const clamped = Math.max(-1, Math.min(1, mixed));
    pcm[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }

  const dataByteLen = pcm.length * 2;
  const wav = new ArrayBuffer(44 + dataByteLen);
  const view = new DataView(wav);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLen, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLen, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(offset, pcm[i], true);
    offset += 2;
  }

  return new Blob([wav], { type: 'audio/wav' });
}

async function captureVideoFramePng(file: File): Promise<Blob | null> {
  if (!file.type.startsWith('video/') || typeof document === 'undefined') return null;
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      const id = setTimeout(() => reject(new Error('video timeout')), 6000);
      video.onloadeddata = () => {
        clearTimeout(id);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(id);
        reject(new Error('video load failed'));
      };
    });

    if (Number.isFinite(video.duration) && video.duration > 1) {
      video.currentTime = Math.min(2, video.duration * 0.25);
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        setTimeout(resolve, 1200);
      });
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1280, Math.max(320, video.videoWidth || 640));
    canvas.height = Math.min(720, Math.max(240, video.videoHeight || 360));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractTranscriptFromMediaFile(
  file: File,
  opts: {
    language: string;
    cloudOcrEnabled: boolean;
    liveSarvamReady: boolean;
    confirmCloudOcr?: boolean;
  }
): Promise<{
  ok: boolean;
  text: string;
  sourceKind: 'video_stt' | 'video_frame_ocr' | 'fallback';
  note: string;
}> {
  if (opts.liveSarvamReady) {
    // 1. Try extracting audio track locally into a compact 16kHz WAV -> Sarvam saaras:v4 STT
    if (file.size <= MAX_MEDIA_AUDIO_DECODE_BYTES) {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const audioCtx = new Ctx();
          try {
            const decoded = await audioCtx.decodeAudioData(await file.arrayBuffer());
            const wavBlob = encodeAudioBufferToWav16k(decoded, 28);
            const fd = new FormData();
            fd.append('file', wavBlob, 'uploaded_media_audio.wav');
            fd.append('language', opts.language || 'en-IN');

            const sttRes = await fetch('/api/speech/stt', { method: 'POST', body: fd });
            const sttType = sttRes.headers.get('content-type') || '';
            if (sttRes.ok && sttType.includes('application/json')) {
              const sttJson = (await sttRes.json()) as {
                ok: boolean;
                data?: { transcript: string; romanizedTranscript?: string };
              };
              if (sttJson.ok && sttJson.data?.transcript?.trim()) {
                return {
                  ok: true,
                  text: sttJson.data.transcript.trim(),
                  sourceKind: 'video_stt',
                  note: 'Video audio extracted and transcribed automatically via Sarvam AI (saaras:v4).',
                };
              }
            }
          } finally {
            audioCtx.close().catch(() => undefined);
          }
        }
      } catch {
        // Fall through cleanly to visual slide frame OCR
      }
    }

    // 2. If video has no spoken audio or codec cannot decode audio, capture a slide frame -> Sarvam Document AI
    if (opts.cloudOcrEnabled && opts.confirmCloudOcr !== false && file.type.startsWith('video/')) {
      try {
        const pngBlob = await captureVideoFramePng(file);
        if (pngBlob) {
          const fd = new FormData();
          fd.append('file', pngBlob, 'video_slide_frame.png');
          fd.append('confirmCloudOcr', 'true');
          const ocrRes = await fetch('/api/materials/extract', { method: 'POST', body: fd });
          const ocrType = ocrRes.headers.get('content-type') || '';
          if (ocrRes.ok && ocrType.includes('application/json')) {
            const ocrJson = (await ocrRes.json()) as {
              ok: boolean;
              data?: { pages: Array<{ page: number; text: string }> };
            };
            if (ocrJson.ok && ocrJson.data?.pages?.length) {
              return {
                ok: true,
                text: ocrJson.data.pages.map((p) => p.text).join('\n\n'),
                sourceKind: 'video_frame_ocr',
                note: 'Video frame captured and scanned automatically via Sarvam Document AI.',
              };
            }
          }
        }
      } catch {
        // Fall through cleanly to manual fallback note
      }
    }
  }

  return {
    ok: false,
    text: '',
    sourceKind: 'fallback',
    note: `${file.type.startsWith('audio/') ? 'Audio' : 'Video'} uploaded! Automated cloud transcription requires Live Sarvam mode or clear spoken/visible text.`,
  };
}
