import { expect, test } from '@playwright/test';

test.describe('Monthly Allowance — Permission-Based Vault Withdrawal', () => {
  test('enforces YES/NO confirmation dialog, cancel safety, and persistence across reload', async ({ page }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      if (!err.message.includes('WebSocket closed without opened')) {
        pageErrors.push(err.message);
      }
    });

    await page.goto('/#allowance');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: /Smart Daily Allowance/i })).toBeVisible({ timeout: 15_000 });

    // 1. Add ₹1,000 Monthly Allowance
    await page.getByRole('button', { name: 'Add Allowance' }).click();
    await page.locator('input[type="number"]').first().fill('1000');
    await page.getByRole('button', { name: 'Record Allowance' }).click();
    await expect(page.getByText(/₹1,000\.00/).first()).toBeVisible({ timeout: 10_000 });

    // 2. Deposit ₹500 into Auto Savings Vault
    await page.getByRole('button', { name: '+ Deposit', exact: true }).click();
    await page.locator('form input[type="number"]').first().fill('500');
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByText(/₹500\.00/).first()).toBeVisible({ timeout: 10_000 });

    // 3. Initiate Withdraw ₹100 -> Cancel confirmation dialog -> balances unchanged
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.locator('form input[type="number"]').first().fill('100');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Withdrawal Confirmation' })).toBeVisible();
    await page.getByRole('button', { name: 'Close withdrawal confirmation' }).click();
    await expect(page.getByRole('heading', { name: 'Withdrawal Confirmation' })).toHaveCount(0);

    // 4. Withdraw ₹100 -> Choose NO ("No, Withdraw Without Adding") -> Vault ₹400, Allowance stays ₹1,000
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.locator('form input[type="number"]').first().fill('100');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'No, Withdraw Without Adding' }).click();
    await expect(page.getByText(/not added to Monthly Allowance/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/₹400\.00/).first()).toBeVisible();

    // 5. Withdraw ₹100 -> Choose YES ("Yes, Add to Monthly Allowance") -> Vault ₹300, Allowance ₹1,100
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.locator('form input[type="number"]').first().fill('100');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, Add to Monthly Allowance' }).click();
    await expect(page.getByText(/and added to Monthly Allowance/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/₹300\.00/).first()).toBeVisible();
    await expect(page.getByText(/₹1,100\.00/).first()).toBeVisible();

    // 6. Reload and verify persisted balances
    await page.reload();
    await expect(page.getByText(/₹300\.00/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/₹1,100\.00/).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
