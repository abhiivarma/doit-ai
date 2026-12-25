import { test, expect } from '@playwright/test';

test.describe('Guest Welcome to Study Room in <= 3 Actions', () => {
  test('starts Chemistry sample without login wall, keys, or console errors', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: 'What will you finish today?' })).toBeVisible();
    await expect(page.getByTestId('try-chemistry-btn')).toBeVisible();

    await page.screenshot({ path: `test-results/${testInfo.project.name}-welcome.png`, fullPage: true, animations: 'disabled' });

    // Action 1: Try Chemistry -> Today
    await page.getByTestId('try-chemistry-btn').click();
    await page.waitForURL('**/today');
    await expect(page.getByText('AP Intermediate Chemistry practice')).toBeVisible();
    await page.screenshot({ path: `test-results/${testInfo.project.name}-today.png`, fullPage: true, animations: 'disabled' });

    // Action 2: Start Studying -> Study Room
    await page.getByTestId('start-studying-btn').click();
    await page.waitForURL('**/study/**');
    await expect(page.getByRole('button', { name: /Start Studying/i })).toBeVisible({ timeout: 10_000 });

    // Action 3: Start timer
    await page.getByRole('button', { name: /Start Studying/i }).click();
    await expect(page.getByText('Focusing', { exact: true })).toBeVisible();
    await page.screenshot({ path: `test-results/${testInfo.project.name}-study-room.png`, fullPage: true, animations: 'disabled' });

    expect(errors).toEqual([]);
  });
});
