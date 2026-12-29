import { test, expect } from '@playwright/test';

test.describe('Extended Quality Gates & Responsive Layout Checks', () => {
  test('all 14 routes render cleanly with zero console errors or horizontal overflow', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error(${page.url()}): ${msg.text()}`);
      }
    });

    const routes = [
      '/',
      '/onboarding',
      '/today',
      '/plan',
      '/plan/course-ap-chem-demo',
      '/roadmap',
      '/library',
      '/tutor',
      '/calendar',
      '/challenges',
      '/rooms',
      '/progress',
      '/rewards',
      '/settings',
    ];

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'load', timeout: 30_000 });
      await expect(page.locator('main').first()).toBeVisible({ timeout: 15_000 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow, `Horizontal overflow detected on ${route}`).toBe(false);
    }

    await page.goto('/roadmap', { waitUntil: 'load', timeout: 30_000 });
    await expect(page.locator('main').first()).toBeVisible();
    await page.screenshot({
      path: `test-results/${testInfo.project.name}-roadmap.png`,
      fullPage: true,
      animations: 'disabled',
      timeout: 30_000,
    });

    await page.goto('/tutor', { waitUntil: 'load', timeout: 30_000 });
    await expect(page.locator('main').first()).toBeVisible();
    await page.screenshot({
      path: `test-results/${testInfo.project.name}-tutor.png`,
      fullPage: true,
      animations: 'disabled',
      timeout: 30_000,
    });

    // /rewards hosts the live Three.js MIKO canvas; allow animations so SwiftShader ReadPixels does not stall screenshot stability
    await page.goto('/rewards', { waitUntil: 'load', timeout: 30_000 });
    await expect(page.getByRole('heading', { name: /Armory/i })).toBeVisible({ timeout: 15_000 });
    await page.screenshot({
      path: `test-results/${testInfo.project.name}-rewards.png`,
      fullPage: true,
      animations: 'allow',
      timeout: 30_000,
    });

    expect(errors).toEqual([]);
  });

  test('Command Palette Cmd/Ctrl+K, Courses Builder, Multi-Tab Rooms, Material Library & Settings Reset work end-to-end', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error(${page.url()}): ${msg.text()}`);
      }
    });

    // 1. Command palette Ctrl+K
    await page.goto('/today', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('AP Intermediate Chemistry practice')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: /Quick command palette/i })).toBeVisible();
    await page.getByPlaceholder(/Jump to study session/i).fill('Rainy');
    await page.getByText(/Switch Study Environment: Rainy Evening Desk/i).click();

    // 2. Direct Course Creation from /plan (Courses)
    await page.goto('/plan', { waitUntil: 'domcontentloaded' });
    await expect(page.getByPlaceholder(/Physics Optics/i)).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder(/Physics Optics/i).fill('Optics Quick Sprint');
    await page.getByPlaceholder(/Extracted image text/i).fill('Snell law refraction, critical angle, and lens formula.');
    await page.getByRole('button', { name: /Create Course Plan/i }).click();
    await page.waitForURL('**/plan/**');
    await expect(page.getByRole('heading', { name: 'Optics Quick Sprint' })).toBeVisible({ timeout: 15_000 });

    // 3. Synchronized Discord-style Study Rooms + Syllabus Timetable work end-to-end
    await page.goto('/rooms', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /Create & Enter Room/i })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Create & Enter Room/i }).click();
    await page.waitForURL('**/rooms/**');
    await expect(page.getByText(/Live Synchronized Sprint/i)).toBeVisible();
    await expect(page.getByText(/Live Study Room Cams/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Turn Live Cam On/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Turn Live Audio On/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /AI Listen & Discuss/i })).toBeVisible();
    await expect(page.getByText(/MIKO AI Co-Host/i)).toBeVisible();
    await page.getByRole('button', { name: /Start Synced Sprint/i }).click();
    await expect(page.getByRole('button', { name: /Pause Sprint/i })).toBeVisible();
    await page.getByPlaceholder(/Message #study-lounge/i).fill('Ready to finish Optics today!');
    await page.getByRole('button', { name: /^Send$/i }).click();
    await expect(page.getByText('Ready to finish Optics today!')).toBeVisible();
    await page.getByPlaceholder(/Message #study-lounge/i).fill('can you hear me');
    await page.getByRole('button', { name: /^Send$/i }).click();
    await expect(page.getByText(/hearing you loud and clear/i).first()).toBeVisible();
    await page.getByPlaceholder(/Message #study-lounge/i).fill('Why is first-order half-life independent of [A]0?');
    await page.getByRole('button', { name: /^Send$/i }).click();
    await expect(page.getByText(/MIKO Check:/i).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'syllabus-timetable', exact: true }).click();
    await page.getByPlaceholder(/Organic Chemistry End-Sem Exam/i).fill('Discord Room Physics Test');
    await page.getByPlaceholder(/Paste syllabus chapters\/topics/i).fill('(i) What is Snell law of refraction? (ii) Explain total internal reflection and critical angle.');
    await page.getByRole('button', { name: /Generate & Share Exam Timetable/i }).click();
    await expect(page.getByText(/AI-Generated Ordered Questions/i)).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(/Revision & Backlog Reserve/i).first()).toBeVisible({ timeout: 15_000 });
    const roomOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(roomOverflow, 'Horizontal overflow detected on Discord /rooms/[id]').toBe(false);

    // 4. Material library manual paste & search
    await page.goto('/library', { waitUntil: 'domcontentloaded' });
    await expect(page.getByPlaceholder('Note title (optional)')).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder('Note title (optional)').fill('Electrochemistry Quick Note');
    await page
      .getByPlaceholder(/Paste textbook paragraphs/i)
      .fill('Nernst equation relates cell potential to reaction quotient Q.');
    await page.getByRole('button', { name: /Save Passage to Library/i }).click();
    await expect(page.getByText(/Electrochemistry Quick Note/i).first()).toBeVisible();

    // 5. Settings: Accelerated presence checks toggle & Reset Local Guest Data
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    const presenceToggle = page.getByLabel('Enable accelerated presence checks');
    await expect(presenceToggle).toBeVisible({ timeout: 10_000 });
    await presenceToggle.check();
    await expect(presenceToggle).toBeChecked();
    await page.getByRole('button', { name: /Reset Local Guest Data/i }).click();
    await page.getByRole('button', { name: /Confirm Reset Workspace/i }).click();
    await expect(page.getByText(/Local guest workspace reset/i)).toBeVisible();

    expect(errors).toEqual([]);
  });
});
