import { describe, expect, it } from 'vitest';
import {
  arrayBufferToBase64,
  base64ToInt16Pcm,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16PcmToFloat32,
} from '@/features/miko/geminiLiveUtils';

describe('geminiLiveUtils (16kHz/24kHz PCM helpers)', () => {
  it('downsamples 48kHz Float32 audio to 16kHz accurately', () => {
    const input = new Float32Array(480).fill(0.5);
    const out = downsampleFloat32(input, 48_000, 16_000);
    expect(out.length).toBe(160);
    expect(out[0]).toBeCloseTo(0.5, 4);
  });

  it('round-trips Float32 -> Int16 PCM -> Base64 -> Int16 -> Float32', () => {
    const samples = new Float32Array([-1, -0.5, 0, 0.5, 1]);
    const int16 = float32ToInt16Pcm(samples);
    const b64 = arrayBufferToBase64(int16.buffer);
    const decoded = base64ToInt16Pcm(b64);
    const restored = int16PcmToFloat32(decoded);

    expect(decoded.length).toBe(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      expect(restored[i]).toBeCloseTo(samples[i], 3);
    }
  });

  it('clamps out-of-range Float32 values cleanly', () => {
    const out = float32ToInt16Pcm(new Float32Array([-2.5, 2.5]));
    expect(out[0]).toBe(-32768);
    expect(out[1]).toBe(32767);
  });
});
