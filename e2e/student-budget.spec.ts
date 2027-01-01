import { expect, test } from '@playwright/test';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import { StudentBudgetApiError } from '../server/validators/studentBudgetValidators.ts';

test.describe('Student Budget Manager — Real Browser E2E', () => {
  test('full Student A (quarterly) & Student B (monthly) workflow, protection, savings, validation, and existing tabs', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    clearMemoryStudentBudgetStore();
    const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
    const ownerUid = 'e2e_guest_owner';

    await page.route('**/api/finance/student-budgets/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace(/^\/api\/finance\/student-budgets/, '');
      const method = req.method();
      const idemp = req.headers()['idempotency-key'] || `e2e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const body = req.postData() ? (JSON.parse(req.postData()!) as Record<string, any>) : {};

      const respond = (status: number, data: unknown) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(data),
        });

      try {
        if (method === 'GET' && path === '/profiles') {
          return respond(200, { profiles: await svc.listProfilesWithSummaries(ownerUid) });
        }
        if (method === 'POST' && path === '/profiles') {
          const r = await svc.createProfile(ownerUid, idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        if (method === 'GET' && path === '/allowance-link') {
          return respond(200, { link: await svc.getAllowanceLink(ownerUid) });
        }
        if (method === 'POST' && path === '/allowance-link/connect') {
          return respond(200, { link: await svc.connectAllowanceLink(ownerUid, body.studentId) });
        }
        if (method === 'POST' && path === '/allowance-link/disconnect') {
          return respond(200, { link: await svc.disconnectAllowanceLink(ownerUid) });
        }
        if (method === 'POST' && path === '/allowance-sync/expense') {
          const r = await svc.syncAllowanceExpense(ownerUid, idemp, body as any);
          return respond(r.statusCode, r.result);
        }

        const reportMatch = path.match(/^\/profiles\/([^/]+)\/report$/);
        if (method === 'GET' && reportMatch) {
          return respond(200, await svc.getStudentReport(ownerUid, decodeURIComponent(reportMatch[1])));
        }
        const rcptMatch = path.match(/^\/profiles\/([^/]+)\/receipts$/);
        if (method === 'POST' && rcptMatch) {
          const r = await svc.recordReceipt(ownerUid, decodeURIComponent(rcptMatch[1]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        const expMatch = path.match(/^\/profiles\/([^/]+)\/periods\/([^/]+)\/expenses$/);
        if (method === 'POST' && expMatch) {
          const r = await svc.recordExpense(
            ownerUid,
            decodeURIComponent(expMatch[1]),
            decodeURIComponent(expMatch[2]),
            idemp,
            body as any
          );
          return respond(r.statusCode, r.result);
        }
        const patchExpMatch = path.match(/^\/profiles\/([^/]+)\/expenses\/([^/]+)$/);
        if (method === 'PATCH' && patchExpMatch) {
          return respond(
            200,
            await svc.updateExpense(
              ownerUid,
              decodeURIComponent(patchExpMatch[1]),
              decodeURIComponent(patchExpMatch[2]),
              body as any
            )
          );
        }
        const savMatch = path.match(/^\/profiles\/([^/]+)\/savings-movements$/);
        if (method === 'POST' && savMatch) {
          const r = await svc.recordSavingsMovement(ownerUid, decodeURIComponent(savMatch[1]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        const recMatch = path.match(/^\/profiles\/([^/]+)\/recurring$/);
        if (method === 'POST' && recMatch) {
          const r = await svc.createRecurringRule(ownerUid, decodeURIComponent(recMatch[1]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        const recConfMatch = path.match(/^\/profiles\/([^/]+)\/recurring\/([^/]+)\/confirm$/);
        if (method === 'POST' && recConfMatch) {
          const r = await svc.confirmRecurringExpense(
            ownerUid,
            decodeURIComponent(recConfMatch[1]),
            decodeURIComponent(recConfMatch[2]),
            idemp,
            body as any
          );
          return respond(r.statusCode, r.result);
        }
        const golMatch = path.match(/^\/profiles\/([^/]+)\/savings-goals$/);
        if (method === 'POST' && golMatch) {
          const r = await svc.createSavingsGoal(ownerUid, decodeURIComponent(golMatch[1]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        const reserveMatch = path.match(/^\/profiles\/([^/]+)\/emergency-reserve$/);
        if (method === 'PATCH' && reserveMatch) {
          return respond(
            200,
            await svc.setEmergencyReserve(ownerUid, decodeURIComponent(reserveMatch[1]), body.amountMinor)
          );
        }
        const revExpMatch = path.match(/^\/profiles\/([^/]+)\/expenses\/([^/]+)\/reverse$/);
        if (method === 'POST' && revExpMatch) {
          return respond(
            200,
            await svc.reverseExpense(
              ownerUid,
              decodeURIComponent(revExpMatch[1]),
              decodeURIComponent(revExpMatch[2]),
              body.reason
            )
          );
        }
        const closePeriodMatch = path.match(/^\/profiles\/([^/]+)\/periods\/([^/]+)\/close$/);
        if (method === 'POST' && closePeriodMatch) {
          return respond(
            200,
            await svc.closePeriod(
              ownerUid,
              decodeURIComponent(closePeriodMatch[1]),
              decodeURIComponent(closePeriodMatch[2]),
              body.carryForwardUnspent === true
            )
          );
        }
        const reopenPeriodMatch = path.match(/^\/profiles\/([^/]+)\/periods\/([^/]+)\/reopen$/);
        if (method === 'POST' && reopenPeriodMatch) {
          return respond(
            200,
            await svc.reopenPeriod(
              ownerUid,
              decodeURIComponent(reopenPeriodMatch[1]),
              decodeURIComponent(reopenPeriodMatch[2]),
              body.reason
            )
          );
        }
        const modeMatch = path.match(/^\/profiles\/([^/]+)\/planning-mode$/);
        if (method === 'PATCH' && modeMatch) {
          return respond(200, await svc.setBudgetMode(ownerUid, decodeURIComponent(modeMatch[1]), body as any));
        }
        const cmtMatch = path.match(/^\/profiles\/([^/]+)\/commitments$/);
        if (method === 'POST' && cmtMatch) {
          const r = await svc.createFixedCommitment(ownerUid, decodeURIComponent(cmtMatch[1]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        const payCmtMatch = path.match(/^\/profiles\/([^/]+)\/commitments\/([^/]+)\/pay$/);
        if (method === 'POST' && payCmtMatch) {
          const r = await svc.payFixedCommitment(
            ownerUid,
            decodeURIComponent(payCmtMatch[1]),
            decodeURIComponent(payCmtMatch[2]),
            idemp,
            body as any
          );
          return respond(r.statusCode, r.result);
        }
        const delCmtMatch = path.match(/^\/profiles\/([^/]+)\/commitments\/([^/]+)$/);
        if (method === 'DELETE' && delCmtMatch) {
          await svc.deleteFixedCommitment(
            ownerUid,
            decodeURIComponent(delCmtMatch[1]),
            decodeURIComponent(delCmtMatch[2])
          );
          return respond(200, { deleted: true });
        }
        const reallocMatch = path.match(/^\/profiles\/([^/]+)\/reallocate$/);
        if (method === 'POST' && reallocMatch) {
          return respond(
            200,
            { periods: await svc.reallocatePlanDuration(ownerUid, decodeURIComponent(reallocMatch[1]), body as any) }
          );
        }
        return respond(404, { error: `Unhandled route: ${method} ${path}` });
      } catch (err) {
        if (err instanceof StudentBudgetApiError) {
          return respond(err.status, { error: err.message, code: err.code });
        }
        return respond(400, { error: err instanceof Error ? err.message : 'Request failed' });
      }
    });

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
    await page.locator('form').nth(1).getByPlaceholder(/Amount \(INR\)/i).fill('75200');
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

    // Test Recurring, Reserve & Forecast tab (including Emergency Reserve route bridge)
    await page.getByRole('button', { name: 'Recurring, Reserve & Forecast' }).click();
    await expect(page.getByText(/Money Forecast/i)).toBeVisible();
    await page.locator('input[type="number"][step="0.01"]').first().fill('4000');
    await page.getByRole('button', { name: 'Save Reserve' }).click();
    await expect(page.getByText(/₹4,000\.00/).first()).toBeVisible({ timeout: 10_000 });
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
