import { afterEach, describe, expect, it, vi } from 'vitest';
import { speechQueue } from '@/features/miko/speechQueue';

describe('MikoSpeechCoordinator Single-Voice & Abort Safety', () => {
  afterEach(() => {
    speechQueue.stopAll();
    vi.restoreAllMocks();
  });

  it('aborts an in-flight TTS request when a newer speech item starts so two voices never overlap', async () => {
    const signals: AbortSignal[] = [];
    let callIdx = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        callIdx += 1;
        const idx = callIdx;
        if (init?.signal) signals.push(init.signal);
        if (idx === 1) {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }
        return Promise.resolve({
          ok: false,
          headers: new Headers(),
          arrayBuffer: async () => new ArrayBuffer(0),
        } as unknown as Response);
      })
    );

    speechQueue.configure({ muted: false, volume: 0.8, textOnly: false });

    const first = speechQueue.speak({
      id: 'first-utterance',
      priority: 2,
      text: 'First uploaded explanation.',
      language: 'en-IN',
    });
    const second = speechQueue.speak({
      id: 'second-utterance',
      priority: 2,
      text: 'Second newer explanation.',
      language: 'en-IN',
    });

    await expect(Promise.all([first, second])).resolves.toBeDefined();
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });
});
