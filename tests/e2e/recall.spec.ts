import { test, expect } from '@playwright/test';

test.describe('Recall Verification, Follow-Up, Idempotent XP & Next Task', () => {
  test('evaluates grounded answer -> optional follow-up -> mastery -> idempotent XP & next task', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.goto('/recall/task-ck-02');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('recall-answer-input')).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(/half[-\s]?life|first[-\s]?order|concentration|rate constant|ln\(?2\)?|decay/i).first()
    ).toBeVisible({ timeout: 15_000 });

    // Submit a complete grounded answer (live Sarvam AI or local rubric fallback)
    await page
      .getByTestId('recall-answer-input')
      .fill(
        'For first-order decay, -d[A]/dt = k[A], integrating gives ln([A]0/[A]t) = kt. At half the initial concentration [A]t = [A]0/2, t1/2 = ln(2)/k, which stays constant and is independent of initial concentration [A]0. The rate constant k has units of inverse time.'
      );
    await page.getByTestId('submit-recall-btn').click();
    await page.waitForURL('**/results/**', { timeout: 45_000 });

    await expect(page.getByRole('heading', { name: /Recall Score:/i })).toBeVisible({ timeout: 30_000 });

    // If the live AI or local grader requests a follow-up, answer it to boost to mastery
    const followUpInput = page.getByTestId('followup-input');
    if (await followUpInput.isVisible().catch(() => false)) {
      await followUpInput.fill(
        'Because t½ = ln(2)/k depends only on rate constant k and has no [A]₀ term.'
      );
      await page.getByTestId('followup-submit-btn').click();
      await expect(page.getByRole('heading', { name: /Recall Score:/i })).toBeVisible({ timeout: 30_000 });
    }

    await expect(page.getByText(/CK-01 p\.1/i).first()).toBeVisible({ timeout: 10_000 });

    await page.screenshot({ path: `test-results/${testInfo.project.name}-results.png`, fullPage: true });

    // Continue -> Awards XP once & shows next automatic task
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await expect(page.getByText(/Awarded \+(10|30) XP/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('next-task-btn')).toBeVisible();

    // Trigger Continue a second time on same completion -> 0 duplicate XP
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await expect(page.getByText(/Awarded \+0 XP/i)).toBeVisible({ timeout: 10_000 });
  });
});
