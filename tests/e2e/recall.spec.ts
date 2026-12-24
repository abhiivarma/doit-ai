import { test, expect } from '@playwright/test';

test.describe('Recall Verification, Follow-Up, Idempotent XP & Next Task', () => {
  test('evaluates partial -> follow-up -> mastery -> XP without duplicating on repeat', async ({
    page,
  }, testInfo) => {
    await page.goto('/recall/task-ck-02');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/double the initial concentration/i)).toBeVisible({ timeout: 10_000 });

    // Partial answer -> 1/2 + follow-up
    await page.getByTestId('recall-answer-input').fill('It stays the same');
    await page.getByTestId('submit-recall-btn').click();
    await page.waitForURL('**/results/**');

    await expect(page.getByText(/Recall Score: 1\/2/i)).toBeVisible();
    await expect(page.getByText('Which equation explains that?')).toBeVisible();

    // Follow-up -> 2/2 (100%)
    await page.getByTestId('followup-input').fill('Because t½ = ln(2)/k, independent of [A]₀');
    await page.getByTestId('followup-submit-btn').click();
    await expect(page.getByText(/Recall Score: 2\/2 \(100%\)/i)).toBeVisible();
    await expect(page.getByText(/CK-01 p\.1/i).first()).toBeVisible();

    await page.screenshot({ path: `test-results/${testInfo.project.name}-results.png`, fullPage: true });

    // Continue -> Awards +30 XP once & shows next automatic task
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await expect(page.getByText(/Awarded \+30 XP/i)).toBeVisible();
    await expect(page.getByTestId('next-task-btn')).toBeVisible();

    // Trigger Continue a second time on same completion -> 0 duplicate XP
    await page.getByRole('button', { name: /^Continue$/i }).click();
    await expect(page.getByText(/Awarded \+0 XP/i)).toBeVisible();
  });
});
