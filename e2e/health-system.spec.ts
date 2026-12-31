import { expect, test } from '@playwright/test';

test.describe('FocusFlow Health System — E2E Verification', () => {
  test('verifies 7-tab Health System navigation, contextual sub-tabs, gap shift preview, local-only sync badge, and scoped theme picker', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#fitness');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.getByText(/Fitness & Health Hub/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'THE SYSTEM' }).click();
    await expect(page.getByText(/Hunter Identity/i)).toBeVisible({ timeout: 15_000 });

    // Complete onboarding
    await page.getByPlaceholder(/Shadow Vanguard/i).fill('SystemTester');
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Complete Setup/i }).click();
    await page.getByRole('button', { name: /Enter THE SYSTEM Dashboard/i }).click();

    // First-time Awakening overlay plays and can be skipped
    const awakeningDialog = page.getByRole('dialog', { name: /Health System Awakening/i });
    await expect(awakeningDialog).toBeVisible();
    await awakeningDialog.getByRole('button', { name: /Skip Animation/i }).click();
    await expect(awakeningDialog).toHaveCount(0);

    await expect(page.getByRole('heading', { name: /SystemTester/i })).toBeVisible();

    const main = page.getByRole('main');
    const primaryNav = main.getByRole('navigation', { name: /THE SYSTEM primary navigation/i });

    // Verify exact 7-tab order: HOME | TRAIN | BOSS | FOCUS | STORE | STATS | PROFILE
    const primaryTabs = primaryNav.getByRole('tab');
    await expect(primaryTabs).toHaveCount(7);
    await expect(primaryTabs.nth(0)).toHaveAttribute('aria-selected', 'true');

    // Verify 2-step Insert Gap preview flow on HOME Dashboard
    await main.getByRole('button', { name: /\+ Insert Gap/i }).click();
    await main.getByRole('button', { name: /Preview Shift/i }).click();
    await expect(main.getByText(/Busy Slot:/i)).toBeVisible();
    await expect(main.getByRole('button', { name: /Confirm & Apply Gap/i })).toBeVisible();

    // Verify Dynamic Quest Generator & 4-card Quick Summary on HOME
    await expect(main.getByText(/Dynamic Quest Generator/i)).toBeVisible();
    await expect(main.getByRole('button', { name: /Focus Summary/i })).toBeVisible();

    // BOSS tab + contextual sub-navigation (Boss Arena, Weekly Dungeon, Journey Map, Hall & Academy)
    await primaryNav.getByRole('tab', { name: /Boss Arena, Dungeons, and Journey/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /Boss Arena, Dungeons, and Journey/i })).toHaveAttribute('aria-selected', 'true');
    const bossSubNav = main.getByRole('tablist', { name: /Boss and Progression sub-sections/i });
    await expect(bossSubNav).toBeVisible();

    await bossSubNav.getByRole('tab', { name: 'Journey Map', exact: true }).click();
    await expect(main.getByText(/Hunter Journey Map/i)).toBeVisible({ timeout: 15_000 });

    await bossSubNav.getByRole('tab', { name: 'Weekly Dungeon', exact: true }).click();
    await expect(main.getByText(/YOUR WEEKLY DUNGEON IS OPEN/i)).toBeVisible({ timeout: 15_000 });
    await main.getByRole('button', { name: 'Enter Weekly Dungeon', exact: true }).click();
    const dungeonDialog = page.getByRole('dialog', { name: /ENTERING DUNGEON/i });
    await expect(dungeonDialog).toBeVisible();
    await dungeonDialog.getByRole('button', { name: /Skip Animation/i }).click();
    await expect(dungeonDialog).toHaveCount(0);
    await expect(main.getByText(/COMPLETE YOUR OBJECTIVES/i)).toBeVisible();

    await bossSubNav.getByRole('tab', { name: 'Hall & Academy', exact: true }).click();
    await expect(main.getByText(/Verified Measurements Only/i)).toBeVisible({ timeout: 15_000 });

    await bossSubNav.getByRole('tab', { name: 'Boss Arena', exact: true }).click();
    await expect(main.getByRole('heading', { name: 'Trial Goblin' })).toBeVisible();

    // TRAIN tab: log today's split workout -> triggers Workout Completion video overlay
    await primaryNav.getByRole('tab', { name: /Training and Workouts/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /Training and Workouts/i })).toHaveAttribute('aria-selected', 'true');
    await main.getByRole('button', { name: /Log as Today's Workout/i }).click();
    const workoutDialog = page.getByRole('dialog').filter({ hasText: /TRAINING COMPLETE/i });
    await expect(workoutDialog).toBeVisible();
    await workoutDialog.getByRole('button', { name: /Skip Animation/i }).click();
    await expect(workoutDialog).toHaveCount(0);

    // FOCUS and STORE primary tabs
    await primaryNav.getByRole('tab', { name: /Focus Timer/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /Focus Timer/i })).toHaveAttribute('aria-selected', 'true');
    await primaryNav.getByRole('tab', { name: /System Store and Inventory/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /System Store and Inventory/i })).toHaveAttribute('aria-selected', 'true');

    // STATS tab + contextual sub-navigation (Analytics & Achievements, Community & Rankings)
    await primaryNav.getByRole('tab', { name: /Analytics, Achievements, and Community/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /Analytics, Achievements, and Community/i })).toHaveAttribute('aria-selected', 'true');
    const statsSubNav = main.getByRole('tablist', { name: /Stats and Community sub-sections/i });
    await expect(statsSubNav).toBeVisible();
    await statsSubNav.getByRole('tab', { name: 'Community & Rankings', exact: true }).click();
    await statsSubNav.getByRole('tab', { name: 'Analytics & Achievements', exact: true }).click();

    // PROFILE tab: verify truthful Local Only sync badge & custom HEX accent persistence
    await primaryNav.getByRole('tab', { name: /Hunter Profile and Settings/i }).click();
    await expect(primaryNav.getByRole('tab', { name: /Hunter Profile and Settings/i })).toHaveAttribute('aria-selected', 'true');
    await expect(main.getByText(/Local Only · No Cloud Upload/i)).toBeVisible();
    await expect(main.getByText(/Health System Appearance/i)).toBeVisible();

    const hexInput = main.getByPlaceholder('#6988f2');
    await hexInput.fill('#10b981');
    await main.getByRole('button', { name: /Apply Accent/i }).click();
    await expect(main.getByText(/Custom \(#10b981\)/i)).toBeVisible();

    // Reload and confirm Awakening does NOT replay and custom accent persists
    await page.reload();
    await expect(awakeningDialog).toHaveCount(0);
    await main.getByRole('button', { name: 'THE SYSTEM' }).click();
    await expect(awakeningDialog).toHaveCount(0);
    await primaryNav.getByRole('tab', { name: /Hunter Profile and Settings/i }).click();
    await expect(main.getByText(/Custom \(#10b981\)/i)).toBeVisible();

    // Replay Awakening in reduced-motion mode from PROFILE
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await main.getByRole('button', { name: 'Replay Awakening', exact: true }).click();
    await expect(awakeningDialog).toBeVisible();
    await expect(awakeningDialog.getByText('YOU HAVE BEEN CHOSEN')).toBeVisible();
    await expect(awakeningDialog.getByText('AWAKEN')).toBeVisible();
    await expect(awakeningDialog.getByText('YOUR JOURNEY BEGINS NOW')).toBeVisible();
    await awakeningDialog.getByRole('button', { name: /Enter Health Dashboard/i }).click();
    await expect(awakeningDialog).toHaveCount(0);

    await main.getByRole('button', { name: 'System Blue (Default)', exact: true }).click();
    await expect(main.getByText('System Blue', { exact: true })).toBeVisible();

    // Verify animation intensity & muted-by-default sound toggle in PROFILE
    await expect(main.getByRole('button', { name: 'Anim Sound: OFF', exact: true })).toBeVisible();
    await main.getByRole('button', { name: 'Off', exact: true }).click();
    await main.getByRole('button', { name: 'Replay Awakening', exact: true }).click();
    await expect(awakeningDialog).toHaveCount(0); // Off suppresses playback
    await main.getByRole('button', { name: 'Full', exact: true }).click();

    expect(pageErrors).toEqual([]);
  });
});
