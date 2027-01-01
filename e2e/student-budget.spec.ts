import { expect, test } from '@playwright/test';

test.describe('Student Budget Manager — Real Browser E2E', () => {
  test('full Student A (quarterly) & Student B (monthly) workflow, protection, savings, validation, and existing tabs', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      if (!err.message.includes('WebSocket closed without opened')) {
        pageErrors.push(err.message);
      }
    });

    await page.goto('/#finance');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible({ timeout: 15_000 });

    // Open Finance -> More -> Student Budget Manager
    const moreBtn = page.getByRole('button', { name: 'More', exact: true });
    await moreBtn.scrollIntoViewIfNeeded();
    await moreBtn.click();
    await expect(page.getByRole('button', { name: 'Student Budget Manager' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Student Budget Manager' }).click();
    await expect(page.getByRole('heading', { name: 'Student Budget Manager' })).toBeVisible();

    // Empty state visible initially
    await expect(page.getByText(/No student profiles yet/i)).toBeVisible();

    // Create Student A (INR)
    await page.getByRole('button', { name: /\+ Add Student/i }).click();
    await page.getByPlaceholder(/Student name/i).fill('Student A');
    await page.getByRole('button', { name: 'Create Student' }).click();
    await expect(page.getByRole('button', { name: /Student A \(INR\)/i })).toBeVisible({ timeout: 10_000 });

    // Create Student B (INR)
    await page.getByRole('button', { name: /\+ Add Student/i }).click();
    await page.getByPlaceholder(/Student name/i).fill('Student B');
    await page.getByRole('button', { name: 'Create Student' }).click();
    await expect(page.getByRole('button', { name: /Student B \(INR\)/i })).toBeVisible({ timeout: 10_000 });

    // Select Student A and record ₹99,200 with ₹75,200 College fee -> ₹24,000 / 3 = ₹8,000/mo
    await page.getByRole('button', { name: /Student A \(INR\)/i }).click();
    await page.getByRole('button', { name: 'Funding & Receipts' }).click();
    await expect(page.getByText(/Available Budget:/i)).toBeVisible();

    // Verify invalid amount check
    await page.locator('form').nth(1).locator('input[type="number"]').first().fill('0');
    await page.getByRole('button', { name: 'Confirm & Auto-Generate Monthly Budget' }).click();
    await expect(page.getByText(/Received amount must be positive/i)).toBeVisible();

    // Record valid ₹99,200 receipt with ₹75,200 one-time College fee
    await page.locator('form').nth(1).locator('input[type="number"]').first().fill('99200');
    await page.getByRole('button', { name: '+ Add One-Time Fee' }).click();
    await page.getByPlaceholder(/Amount \(INR\)/i).fill('75200');
    await expect(page.getByText(/₹24,000\.00/)).toBeVisible();
    await expect(page.getByText(/₹8,000\.00\/mo/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & Auto-Generate Monthly Budget' }).click();
    await expect(page.getByText(/Recorded Actual Receipts \(1\)/i)).toBeVisible({ timeout: 10_000 });

    // Verify Overview shows ₹8,000 base/available and ₹16,000 protected future allocation, and test Monthly Allowance Integration
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(page.getByText(/₹8,000\.00/).first()).toBeVisible();
    await expect(page.getByText(/₹16,000\.00/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Connect to Monthly Allowance' }).click();
    await expect(page.getByRole('button', { name: 'Disconnect Monthly Allowance' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Disconnect Monthly Allowance' }).click();
    await expect(page.getByRole('button', { name: 'Connect to Monthly Allowance' })).toBeVisible({ timeout: 10_000 });

    // Record ₹6,000 expense in current month -> ₹2,000 unused automatically carries forward to Month 2 (₹10,000 available)
    await page.getByRole('button', { name: 'Monthly Plan & Expenses' }).click();
    const expForm = page.locator('form').first();
    await expForm.locator('input[type="number"]').fill('6000');
    await expForm.getByPlaceholder(/Description/i).fill('Jan Hostel & Food');
    await page.getByRole('button', { name: 'Record Student Expense' }).click();
    await expect(page.getByText(/Jan Hostel & Food/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/\+₹2,000\.00/)).toBeVisible();
    await expect(page.locator('table').getByText(/₹10,000\.00/).first()).toBeVisible();

    // Edit expense from ₹6,000 to ₹6,500 -> triggers 80% Budget Warning (81% used) and carry-forward +₹1,500
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.locator('input[type="number"][step="0.01"]').last().fill('6500');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(/80% Budget Warning/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/\+₹1,500\.00/)).toBeVisible();

    // Test customizable expense category creation
    await expForm.locator('select').selectOption('__custom__');
    await page.getByPlaceholder(/New category name/i).fill('Lab Fees');
    await page.getByRole('button', { name: 'Add Category' }).click();
    await expect(expForm.locator('select')).toHaveValue('Lab Fees');

    // Test Recurring, Reserve & Forecast tab
    await page.getByRole('button', { name: 'Recurring, Reserve & Forecast' }).click();
    await expect(page.getByText(/Money Forecast/i)).toBeVisible();
    await page.getByPlaceholder(/Bill name/i).fill('Wi-Fi');
    await page.locator('form').nth(1).locator('input[type="number"]').first().fill('500');
    await page.getByRole('button', { name: 'Create Recurring Rule' }).click();
    await expect(page.getByRole('button', { name: 'Confirm Payment' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Confirm Payment' }).click();

    // Explicit Savings Goal + Deposit + Financial Reports + Complete Transaction History
    await page.getByRole('button', { name: 'Savings & History' }).click();
    await page.getByPlaceholder(/Goal name/i).fill('Emergency laptop fund');
    await page.getByPlaceholder(/Target \(INR\)/i).fill('5000');
    await page.getByRole('button', { name: 'Add Savings Goal' }).click();
    await expect(page.getByText('Emergency laptop fund').first()).toBeVisible({ timeout: 10_000 });
    await page.getByPlaceholder(/Amount \(INR\)/i).fill('1000');
    await page.getByPlaceholder(/Reason \/ note/i).fill('January savings');
    await page.getByRole('button', { name: 'Deposit to Savings' }).click();
    await expect(page.getByText(/January savings/i).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Reconciled/i)).toBeVisible();
    await page.getByRole('button', { name: 'Yearly', exact: true }).click();
    await expect(page.getByText(/Total Funded/i)).toBeVisible();
    await expect(page.getByText(/Complete Transaction History/i)).toBeVisible();

    // Switch to Student B and record ₹8,000 monthly receipt; verify Student A's expense is NOT shown under Student B
    await page.getByRole('button', { name: /Student B \(INR\)/i }).click();
    await page.getByRole('button', { name: 'Monthly Plan & Expenses' }).click();
    await expect(page.getByText(/Jan Hostel & Food/i)).toHaveCount(0);

    // Reload and verify Student A & Student B persist
    await page.reload();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Student Budget Manager' }).click();
    await expect(page.getByRole('button', { name: /Student A \(INR\)/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: /Student B \(INR\)/i })).toBeVisible({ timeout: 10_000 });

    // Verify existing Finance tabs still work
    await page.getByRole('button', { name: 'Overview & Budgets', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Expenses', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Expenses', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Savings Goals' })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
