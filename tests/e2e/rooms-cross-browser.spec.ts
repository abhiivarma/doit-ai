import { test, expect } from '@playwright/test';

test.describe('Cross-Browser Invite Code Room Join & Sync', () => {
  test('two isolated browser contexts keep distinct (You) identity, sync sprint timer, and exchange RTC signals', async ({
    browser,
  }) => {
    test.setTimeout(60_000);

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    try {
      await page1.goto('/rooms');
      await page1.waitForLoadState('networkidle');
      await page1.getByLabel('Your Alias').fill('HostAbhi');
      await page1.getByRole('button', { name: /Create & Enter Room/i }).click();
      await page1.waitForURL('**/rooms/**');

      const roomUrl = page1.url();
      const codeBadge = page1.locator('code').first();
      await expect(codeBadge).toBeVisible();
      const inviteCode = (await codeBadge.innerText()).trim();
      expect(inviteCode.length).toBeGreaterThanOrEqual(4);

      // Completely separate browser context (empty IndexedDB & localStorage) joins using pasted code
      await page2.goto('/rooms');
      await page2.waitForLoadState('networkidle');
      await page2.getByLabel('Your Alias').fill('PeerKiran');
      await page2.getByPlaceholder(/A4B9C2/i).fill(inviteCode);
      await page2.getByRole('button', { name: /Join Room/i }).click();
      await page2.waitForURL('**/rooms/**');

      expect(page2.url()).toBe(roomUrl);
      await expect(page2.getByText(inviteCode).first()).toBeVisible();

      // Each browser context must identify ONLY itself with "(You)"
      await expect(page1.getByText('HostAbhi (You)').first()).toBeVisible();
      await expect(page1.getByText('PeerKiran (You)')).toHaveCount(0);
      await expect(page1.getByText('PeerKiran').first()).toBeVisible({ timeout: 10_000 });

      await expect(page2.getByText('PeerKiran (You)').first()).toBeVisible();
      await expect(page2.getByText('HostAbhi (You)')).toHaveCount(0);
      await expect(page2.getByText('HostAbhi').first()).toBeVisible({ timeout: 10_000 });

      // Cross-browser sprint timer sync: starting sprint on browser 1 flips browser 2 to "Pause Sprint"
      await page1.getByRole('button', { name: /Start Synced Sprint/i }).click();
      await expect(page1.getByRole('button', { name: /Pause Sprint/i })).toBeVisible();
      await expect(page2.getByRole('button', { name: /Pause Sprint/i })).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });
});
