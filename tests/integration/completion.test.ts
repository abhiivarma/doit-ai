import { describe, it, expect } from 'vitest';
import { POST as postComplete } from '@/app/api/sessions/complete/route';

describe('Session Completion Server Verification', () => {
  it('computes verified XP safely from verification status rather than trusting client claims', async () => {
    const res = await postComplete(
      new Request('http://localhost:3000/api/sessions/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess-1',
          taskId: 'task-ck-02',
          attemptIds: ['att-1'],
          idempotencyKey: 'guest:task-ck-02:complete',
          activeSeconds: 900,
          verification: 'practice_demo',
          accuracyPercent: 100,
        }),
      })
    );
    const json = (await res.json()) as { ok: boolean; data: { verifiedXp: number } };
    expect(json.ok).toBe(true);
    expect(json.data.verifiedXp).toBe(30);

    // Self-reported only awards 10 focus XP even if accuracy claims 100
    const selfRes = await postComplete(
      new Request('http://localhost:3000/api/sessions/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess-2',
          taskId: 'task-ck-03',
          attemptIds: ['att-2'],
          idempotencyKey: 'guest:task-ck-03:complete',
          activeSeconds: 600,
          verification: 'self_reported',
          accuracyPercent: 100,
        }),
      })
    );
    const selfJson = (await selfRes.json()) as { ok: boolean; data: { verifiedXp: number } };
    expect(selfJson.data.verifiedXp).toBe(10);
  });
});
