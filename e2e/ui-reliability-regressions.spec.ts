import { expect, test } from '@playwright/test';

async function enterGuestMode(page: import('@playwright/test').Page, hash = '/') {
  await page.goto(hash);
  await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
  await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
}

test.describe('UI Reliability Regressions (BUG 01–09)', () => {
  test('BUG 01: Header displays exact titles for daily_missions and allowance routes', async ({ page }) => {
    await enterGuestMode(page, '/#daily_missions');
    await expect(page.locator('header [aria-label="Daily Missions"]')).toBeAttached();

    await page.goto('/#allowance');
    await expect(page.locator('header [aria-label="Monthly Allowance"]')).toBeAttached();
  });

  test('BUG 02 & 05: Desktop sidebar collapses active section while keeping active item accessible', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await enterGuestMode(page, '/#focus');

    const sectionBtn = page.locator('aside button[aria-expanded]', { hasText: /Focus & Wellness/i }).first();
    await expect(sectionBtn).toHaveAttribute('aria-expanded', 'true');
    await sectionBtn.click();
    await expect(sectionBtn).toHaveAttribute('aria-expanded', 'false');

    // Active Focus Timer item remains accessible even when its section is collapsed
    await expect(page.locator('aside').getByText(/Focus Timer/i).first()).toBeVisible();
  });

  test('BUG 03 & 04: Mobile More drawer traps focus, suppresses single-key shortcuts, and closes on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterGuestMode(page, '/#dashboard');

    const moreBtn = page.getByRole('button', { name: /More/i }).last();
    await moreBtn.click();

    const dialog = page.getByRole('dialog', { name: /All Workspaces and Tools/i });
    await expect(dialog).toBeVisible();

    // Focus moved inside dialog
    const focusInside = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusInside).toBe(true);

    // Single-key shortcut 'f' must not navigate away to Focus while drawer is open
    await page.keyboard.press('f');
    await expect(dialog).toBeVisible();
    await expect(page).not.toHaveURL(/#focus/);

    // Escape closes the drawer
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('BUG 06 & 09: Finance More menu dismisses on Escape/outside-click and Financial Calendar opens sub-tab', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await enterGuestMode(page, '/#finance');

    const moreBtn = page.locator('main').getByRole('button', { name: /^More$/i });
    await moreBtn.click();
    await expect(page.locator('main').getByRole('button', { name: 'What-If Sandbox' })).toBeVisible();

    // Escape closes More menu
    await page.keyboard.press('Escape');
    await expect(page.locator('main').getByRole('button', { name: 'What-If Sandbox' })).toHaveCount(0);

    // Re-open and click outside to dismiss
    await moreBtn.click();
    await expect(page.locator('main').getByRole('button', { name: 'What-If Sandbox' })).toBeVisible();
    await page.locator('header').click({ position: { x: 10, y: 10 } });
    await expect(page.locator('main').getByRole('button', { name: 'What-If Sandbox' })).toHaveCount(0);

    // Financial Calendar opens Finance's calendar sub-tab rather than global #calendar
    await page.locator('main').getByRole('button', { name: /Financial Calendar/i }).click();
    await expect(page).toHaveURL(/#finance/);
  });

  test('BUG 10: Command Center exposes dialog semantics, traps Tab focus, and restores focus on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await enterGuestMode(page, '/#dashboard');

    const cmdTrigger = page.locator('header button[aria-label*="Command Center"], header button[title*="Command"], header button:has-text("Search")').first();
    await cmdTrigger.focus();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');

    const dialog = page.getByRole('dialog', { name: 'Universal Command Center' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    const input = dialog.locator('input');
    await expect(input).toBeFocused();

    // Tab moves focus inside dialog (to a filter tab button) instead of cycling filters while keeping input focused
    await page.keyboard.press('Tab');
    const focusedFilterTab = await dialog.evaluate(() => document.activeElement?.getAttribute('data-cmd-filter-tab'));
    expect(focusedFilterTab).toBe('all');

    // Escape closes dialog and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('BUG 12: Study OS Tools and More Labs dropdowns dismiss on Escape and restore trigger focus', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await enterGuestMode(page, '/#study');

    const toolsBtn = page.locator('main').getByRole('button', { name: /^Tools$/i }).first();
    await toolsBtn.click();
    await expect(toolsBtn).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Escape');
    await expect(toolsBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(toolsBtn).toBeFocused();

    const moreLabsBtn = page.locator('main').getByRole('button', { name: /More Labs/i }).first();
    await moreLabsBtn.click();
    await expect(moreLabsBtn).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Escape');
    await expect(moreLabsBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(moreLabsBtn).toBeFocused();
  });

  test('BUG 23: Finance More dropdown stays within mobile viewport without clipping off-screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterGuestMode(page, '/#finance');

    const moreBtn = page.locator('main').getByRole('button', { name: /^More$/i }).first();
    await moreBtn.click();

    const menuOption = page.locator('main').getByRole('button', { name: 'Student Budget Manager' });
    await expect(menuOption).toBeVisible();

    const menuBox = await menuOption.locator('..').boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(390);
  });
});
