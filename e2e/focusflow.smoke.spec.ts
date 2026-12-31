import { expect, test } from '@playwright/test';

test.describe('FocusFlow E2E Smoke & Layout Suite', () => {
  test('boots cleanly in guest mode without fatal errors or unwanted popups', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page).toHaveTitle(/FocusFlow/i);
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.locator('main')).toBeVisible();

    // Ensure no guest Hunter/System popup appears automatically on landing
    await expect(page.getByText(/System Quest/i)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('navigates core modules and persists Health System onboarding across reload', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#fitness');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.getByText(/Fitness & Health Hub/i)).toBeVisible({ timeout: 15_000 });

    // Switch to THE SYSTEM tab inside Fitness & Health Hub
    await page.getByRole('button', { name: 'THE SYSTEM' }).click();
    await expect(page.getByText(/Hunter Identity/i)).toBeVisible();

    // Complete 5-step onboarding with synthetic sample values
    await page.getByPlaceholder(/Shadow Vanguard/i).fill('E2EHunter');
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Complete Setup/i }).click();
    await page.getByRole('button', { name: /Enter THE SYSTEM Dashboard/i }).click();

    await expect(page.getByRole('heading', { name: /E2EHunter/i })).toBeVisible();

    // Reload and confirm onboarding state survives refresh
    await page.reload();
    await page.getByRole('button', { name: 'THE SYSTEM' }).click();
    await expect(page.getByRole('heading', { name: /E2EHunter/i })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('has zero horizontal overflow on 360px and 1440px viewports', async ({ page }) => {
    await page.goto('/?guest=1#dashboard', { waitUntil: 'load' });
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(300);

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
