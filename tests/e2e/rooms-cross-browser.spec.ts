import { test, expect } from '@playwright/test';

test.describe('Cross-Browser Invite Code Room Join & Sync', () => {
  test('second isolated browser context joins room using 6-character code cleanly', async ({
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

      // Completely separate browser context (empty IndexedDB) joins using pasted code
      await page2.goto('/rooms');
      await page2.waitForLoadState('networkidle');
      await page2.getByLabel('Your Alias').fill('PeerKiran');
      await page2.getByPlaceholder(/A4B9C2/i).fill(inviteCode);
      await page2.getByRole('button', { name: /Join Room/i }).click();
      await page2.waitForURL('**/rooms/**');

      expect(page2.url()).toBe(roomUrl);
      await expect(page2.getByText(inviteCode).first()).toBeVisible();
      await expect(page2.getByText('HostAbhi').first()).toBeVisible();
      await expect(page2.getByText('PeerKiran').first()).toBeVisible();
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });
});
