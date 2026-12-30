import { expect, test } from '@playwright/test';

test.describe('FocusFlow Health System — E2E Verification', () => {
  test('verifies all 8 Health System tabs, gap shift preview, local-only sync badge, and scoped theme picker', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#fitness');
    await expect(page.getByText(/Fitness & Health Hub/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'THE SYSTEM' }).click();

    // Complete onboarding
    await page.getByPlaceholder(/Shadow Vanguard/i).fill('SystemTester');
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Complete Setup/i }).click();
    await page.getByRole('button', { name: /Enter THE SYSTEM Dashboard/i }).click();
    await expect(page.getByText(/SystemTester/i)).toBeVisible();

    const main = page.getByRole('main');

    // Verify 2-step Insert Gap preview flow on Dashboard
    await main.getByRole('button', { name: /\+ Insert Gap/i }).click();
    await main.getByRole('button', { name: /Preview Shift/i }).click();
    await expect(main.getByText(/Busy Slot:/i)).toBeVisible();
    await expect(main.getByRole('button', { name: /Confirm & Apply Gap/i })).toBeVisible();

    // Navigate through all remaining Health System tabs inside <main>
    for (const tabLabel of ['Training', 'Boss Arena', 'Store', 'Focus', 'Social', 'Analytics']) {
      await main.getByRole('button', { name: tabLabel, exact: true }).click();
    }

    // Profile tab: verify truthful Local Only sync badge & custom HEX accent persistence
    await main.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(main.getByText(/Local Only · No Cloud Upload/i)).toBeVisible();
    await expect(main.getByText(/Health System Appearance/i)).toBeVisible();

    const hexInput = main.getByPlaceholder('#6988f2');
    await hexInput.fill('#10b981');
    await main.getByRole('button', { name: /Apply Accent/i }).click();
    await expect(main.getByText(/Custom \(#10b981\)/i)).toBeVisible();

    // Reload and confirm custom accent persists, then reset to System Blue
    await page.reload();
    await main.getByRole('button', { name: 'THE SYSTEM' }).click();
    await main.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(main.getByText(/Custom \(#10b981\)/i)).toBeVisible();

    await main.getByRole('button', { name: 'System Blue (Default)', exact: true }).click();
    await expect(main.getByText('System Blue', { exact: true })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
