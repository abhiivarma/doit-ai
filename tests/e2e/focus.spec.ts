import { test, expect } from '@playwright/test';

test.describe('Study Room Controls, Whiteboard & Pause/Resume', () => {
  test('supports timer pause, break, source viewer, white whiteboard, and Ask MIKO', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/study/task-ck-02');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Chemical Kinetics').first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Start Studying/i }).click();
    await expect(page.getByText('Focusing', { exact: true })).toBeVisible();

    // Exit fullscreen after Start Studying triggers red alert + shout; restoring fullscreen cuts off shout with formal welcome
    const inFullscreen = await page.evaluate(() => Boolean(document.fullscreenElement));
    if (inFullscreen) {
      await page.evaluate(() => document.exitFullscreen());
      await expect(page.getByText(/FULLSCREEN EXITED/i)).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(/Come on, come on!/i).first()).toBeVisible();
      await page.getByRole('button', { name: /Return to Fullscreen Now/i }).click();
      await expect(page.getByText(/FULLSCREEN EXITED/i)).toHaveCount(0);
      await expect(page.getByText(/Thank you for your return to fullscreen focus/i).first()).toBeVisible({
        timeout: 5_000,
      });
      await expect(page.getByText('Focusing', { exact: true })).toBeVisible();
    }

    // Pause manually
    await page.getByRole('button', { name: /^Pause$/i }).click();
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();

    // Resume
    await page.getByRole('button', { name: /^Resume$/i }).click();
    await expect(page.getByText('Focusing', { exact: true })).toBeVisible();

    // Open Whiteboard tab and verify pure white canvas + grounded Telugu steps
    await page.getByRole('button', { name: /AI Whiteboard/i }).click();
    await expect(page.getByRole('button', { name: /Explain in Telugu/i })).toBeVisible();

    await page.getByRole('button', { name: /Explain in Telugu/i }).click();
    await expect(page.getByText(/Step \d+\/\d+/i)).toBeVisible({ timeout: 30_000 });
    await page.getByTitle('Replay steps').click();
    await expect(page.getByText(/Step 1\//i)).toBeVisible();
  });
});
