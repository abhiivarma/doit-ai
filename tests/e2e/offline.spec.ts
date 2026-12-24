import { test, expect } from '@playwright/test';

test.describe('Offline Recovery & Responsive Pages', () => {
  test('recovers local workspace offline without erasing session state', async ({ page, context }, testInfo) => {
    // Visit /progress once cleanly while online so client bundle & IndexedDB initialize
    await page.goto('/progress');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Study Consistency Heatmap (12 Weeks)')).toBeVisible();

    await page.goto('/today');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('AP Intermediate Chemistry practice')).toBeVisible({ timeout: 10_000 });

    // Toggle offline mode
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByText(/Offline mode active/i)).toBeVisible();

    // Navigate client-side to Progress while offline cleanly using IndexedDB
    await page.locator('a[href="/progress"]:visible').first().click();
    await expect(page.getByText('Study Consistency Heatmap (12 Weeks)')).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: `test-results/${testInfo.project.name}-progress.png`, fullPage: true });

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
  });
});
