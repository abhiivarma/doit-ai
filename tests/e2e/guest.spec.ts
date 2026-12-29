import { test, expect } from '@playwright/test';

test.describe('Guest Welcome to Study Room in <= 3 Actions', () => {
  test('starts Chemistry course without login wall, keys, demo labels, or console errors', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: /Stop planning\.\s*Start doing\./i })).toBeVisible();
    await expect(page.getByTestId('try-chemistry-btn')).toBeVisible();
    await expect(page.getByTestId('try-chemistry-btn')).toContainText(/Start Chemistry/i);
    await expect(page.getByText(/Try Chemistry Demo|Practice Demo|Python Demo/i)).toHaveCount(0);

    await page.screenshot({ path: `test-results/${testInfo.project.name}-welcome.png`, fullPage: true, animations: 'disabled' });

    // Action 1: Start Chemistry -> launches directly into Study Room
    await page.getByTestId('try-chemistry-btn').click();
    await page.waitForURL('**/study/**');
    await expect(page.getByRole('button', { name: /Start Studying/i })).toBeVisible({ timeout: 10_000 });

    // Action 2: Start timer
    await page.getByRole('button', { name: /Start Studying/i }).click();
    await expect(page.getByText('Focusing', { exact: true })).toBeVisible();
    await page.screenshot({ path: `test-results/${testInfo.project.name}-study-room.png`, fullPage: true, animations: 'disabled' });

    expect(errors).toEqual([]);
  });
});
