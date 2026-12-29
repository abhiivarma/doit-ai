import { test, expect } from '@playwright/test';

test.describe('Glassmorphic 5-Step Setup Wizard & Chapter Selector', () => {
  test('walks Class -> Camera & Mic -> Sorted Syllabus Tick Boxes -> Exam Date Plan -> Today', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Expand collapsible Setup Wizard on /
    await page.getByTestId('toggle-wizard-btn').click();

    // Step 1: Which class are you studying?
    await expect(page.getByRole('heading', { name: /Which class are you studying\?/i })).toBeVisible();
    await page.getByRole('button', { name: 'Class 10 Board' }).click();
    await page.getByTestId('setup-step1-next').click();

    // Step 2: Allow your camera and mic
    await expect(page.getByRole('heading', { name: /Allow your camera and mic/i })).toBeVisible();
    await page.getByTestId('setup-step2-next').click();

    // Step 3: Upload your syllabus or explain your syllabus
    await expect(page.getByRole('heading', { name: /Upload your syllabus or explain your syllabus/i })).toBeVisible();
    await page.locator('#wizard-syllabus-textarea').fill(
      [
        'Chapter 3: Metals and Non-Metals — reactivity series',
        'Chapter 1: Chemical Reactions — balancing equations',
        'Chapter 2: Acids and Bases — pH scale',
      ].join('\n')
    );
    await page.getByTestId('setup-step3-next').click();

    // Step 4: Sorted chapter checkboxes (1 -> 2 -> 3) with tick/untick state
    await expect(page.getByRole('heading', { name: /Tick the chapters you want to study/i })).toBeVisible();
    const box1 = page.getByTestId('chapter-box-1');
    const box2 = page.getByTestId('chapter-box-2');
    const box3 = page.getByTestId('chapter-box-3');
    await expect(box1).toHaveAttribute('aria-checked', 'true');
    await expect(box2).toHaveAttribute('aria-checked', 'true');
    await expect(box3).toHaveAttribute('aria-checked', 'true');

    // Untick Chapter 2 box -> only Chapter 1 & Chapter 3 selected
    await box2.click();
    await expect(box2).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText(/Selected:\s*2 of 3 lessons/i)).toBeVisible();
    await page.getByTestId('setup-step4-next').click();

    // Step 5: When is your exam? + dynamic timing plan
    await expect(page.getByRole('heading', { name: /When is your exam\?/i })).toBeVisible();
    await page.getByRole('button', { name: 'In 10d' }).click();
    await expect(page.getByText(/10 Days to Exam/i)).toBeVisible();
    await expect(page.getByText(/Revision Buffer/i).first()).toBeVisible();

    await page.getByTestId('setup-finish-btn').click();
    await page.waitForURL('**/today');
    await expect(page.getByText(/Chemical Reactions/i).first()).toBeVisible({ timeout: 10_000 });

    expect(errors).toEqual([]);
  });

  test('uploads a real syllabus PNG image and schedules THAT image syllabus without falling back to Chemistry', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // Render a crisp PNG syllabus image of Computer Networks (completely unrelated to Chemistry)
    const imgPage = await browser.newPage({ viewport: { width: 820, height: 520 } });
    await imgPage.setContent(
      '<body style="background:#ffffff;color:#111111;font-family:Arial,sans-serif;padding:36px;font-size:22px;line-height:1.5">' +
        '<h2>Computer Networks Syllabus</h2>' +
        '<p>Chapter 1: OSI Model and Physical Layer - framing and cables</p>' +
        '<p>Chapter 2: Network Layer Routing - IPv4 subnetting and Dijkstra</p>' +
        '<p>Chapter 3: Transport Layer Protocols - TCP handshake and UDP</p>' +
        '</body>'
    );
    const pngBuffer = await imgPage.screenshot();
    await imgPage.close();

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Expand collapsible Setup Wizard on /
    await page.getByTestId('toggle-wizard-btn').click();

    // Step 1 -> Step 2 -> Step 3
    await page.getByRole('button', { name: 'B.Tech / Undergraduate' }).click();
    await page.getByTestId('setup-step1-next').click();
    await page.getByTestId('setup-step2-next').click();

    // Upload the generated PNG image into Step 3
    await page.locator('input[type="file"]').setInputFiles({
      name: 'computer-networks-syllabus.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    // Wait for extracted image text to appear cleanly inside the syllabus box
    const textarea = page.locator('#wizard-syllabus-textarea');
    await expect(textarea).toHaveValue(/OSI Model|Network Layer|Transport Layer/i, { timeout: 55_000 });
    await page.getByTestId('setup-step3-next').click();

    // Step 4: Verify extracted image chapters are sorted 1..3 and NEVER Chemistry defaults
    await expect(page.getByTestId('chapter-box-1')).toContainText(/OSI Model/i);
    await expect(page.getByTestId('chapter-box-2')).toContainText(/Network Layer|Routing/i);
    await expect(page.getByTestId('chapter-box-3')).toContainText(/Transport Layer/i);
    await expect(page.getByText(/Solutions|Chemical Kinetics|Coordination Compounds/i)).toHaveCount(0);

    await page.getByTestId('setup-step4-next').click();
    await page.getByTestId('setup-finish-btn').click();
    await page.waitForURL('**/today');
    await expect(page.getByText(/OSI Model/i).first()).toBeVisible({ timeout: 10_000 });

    // Verify no "Welcome" sidebar link, Dashboard links to /today, and user displayName is NOT poisoned with class string
    await expect(page.getByRole('link', { name: /^Welcome$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Dashboard/i }).first()).toBeVisible();
    await expect(page.getByText(/B\.Tech \/ Undergraduate\s*•\s*MIKO/i)).toHaveCount(0);

    // Navigate to Challenges and confirm flashcards/boss belong to Computer Networks — zero Chemistry fallback
    await page.goto('/challenges');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/Computer Networks/i).first()).toBeVisible();
    await expect(page.getByText(/Coordination Compounds|CK-01|differential rate law/i)).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
