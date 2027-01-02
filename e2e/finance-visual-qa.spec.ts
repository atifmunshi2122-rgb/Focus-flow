import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import { StudentBudgetApiError } from '../server/validators/studentBudgetValidators.ts';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'qa-reports/finance-visual-qa');

test.describe('Phase 2 Finance Visual QA (1440x900, 1280x800, 390x844)', () => {
  test('captures Finance Overview, Student Budget Manager, Fixed Commitments, Transaction History, Monthly Allowance & Expense Tracker across viewports', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    clearMemoryStudentBudgetStore();
    const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
    const ownerUid = 'qa_visual_owner';

    // Seed isolated QA profile with ₹99,200 funding, ₹75,200 college fee, ₹2,750 rent + ₹500 electricity
    const { result: profile } = await svc.createProfile(ownerUid, 'qa_seed_prof', {
      displayName: 'QA Visual Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    });
    const currentMonth = new Date().toISOString().slice(0, 7);
    const today = new Date().toISOString().slice(0, 10);
    await svc.recordReceipt(ownerUid, profile.id, 'qa_seed_rcpt', {
      receivedAmountMinor: 9_920_000,
      currencyCode: 'INR',
      receivedDate: today,
      coverageStartMonth: currentMonth,
      coverageMonths: 3,
      allocationMode: 'equal',
      sourceLabel: 'Family',
      oneTimeItems: [{ categoryName: 'College Fee', description: 'Tuition', amountMinor: 7_520_000 }],
    });
    await svc.createFixedCommitment(ownerUid, profile.id, 'qa_seed_rent', {
      title: 'Room Rent',
      categoryName: 'Housing',
      amountMinor: 275_000,
      currencyCode: 'INR',
      kind: 'recurring',
      dueDate: today,
    });
    await svc.createFixedCommitment(ownerUid, profile.id, 'qa_seed_elec', {
      title: 'Electricity',
      categoryName: 'Utilities',
      amountMinor: 50_000,
      currencyCode: 'INR',
      kind: 'recurring',
      dueDate: today,
    });
    await svc.recordExpense(ownerUid, profile.id, currentMonth, 'qa_seed_exp', {
      date: today,
      amountMinorUnits: 100_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Campus Lunch',
    });
    await svc.connectAllowanceLink(ownerUid, profile.id);

    // Route Student Budget API to isolated in-memory StudentBudgetService
    await page.route('**/api/finance/student-budgets/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname.replace(/^\/api\/finance\/student-budgets/, '');
      const method = req.method();
      const idemp = req.headers()['idempotency-key'] || `qa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const body = req.postData() ? (JSON.parse(req.postData()!) as Record<string, any>) : {};
      const respond = (status: number, data: unknown) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });

      try {
        if (method === 'GET' && p === '/profiles') {
          return respond(200, { profiles: await svc.listProfilesWithSummaries(ownerUid) });
        }
        if (method === 'GET' && p === '/allowance-link') {
          return respond(200, { link: await svc.getAllowanceLink(ownerUid) });
        }
        if (method === 'POST' && p === '/allowance-link/connect') {
          return respond(200, { link: await svc.connectAllowanceLink(ownerUid, body.studentId) });
        }
        if (method === 'POST' && p === '/allowance-link/disconnect') {
          return respond(200, { link: await svc.disconnectAllowanceLink(ownerUid) });
        }
        const reportMatch = p.match(/^\/profiles\/([^/]+)\/report$/);
        if (method === 'GET' && reportMatch) {
          return respond(200, await svc.getStudentReport(ownerUid, decodeURIComponent(reportMatch[1])));
        }
        const expMatch = p.match(/^\/profiles\/([^/]+)\/periods\/([^/]+)\/expenses$/);
        if (method === 'POST' && expMatch) {
          const r = await svc.recordExpense(ownerUid, decodeURIComponent(expMatch[1]), decodeURIComponent(expMatch[2]), idemp, body as any);
          return respond(r.statusCode, r.result);
        }
        return respond(200, { ok: true });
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

    const viewports = [
      { name: '1440x900', width: 1440, height: 900 },
      { name: '1280x800', width: 1280, height: 800 },
      { name: '390x844', width: 390, height: 844 },
    ];

    const overflowIssues: string[] = [];

    const checkOverflow = async (label: string, vpName: string) => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (overflow.scrollWidth > overflow.innerWidth + 2) {
        overflowIssues.push(`${vpName} ${label}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`);
      }
    };

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#finance');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible({ timeout: 15_000 });

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 1. Finance Overview
      await page.goto('/#finance');
      await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(400);
      await checkOverflow('finance_overview', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_finance_overview.png`), fullPage: false });

      // 2. Expense Tracker
      await page.getByRole('button', { name: 'Expenses', exact: true }).click();
      await page.waitForTimeout(400);
      await checkOverflow('expense_tracker', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_expense_tracker.png`), fullPage: false });

      // 3. Student Budget Manager -> Overview
      const moreBtn = page.getByRole('button', { name: 'More', exact: true });
      await moreBtn.scrollIntoViewIfNeeded();
      await moreBtn.click();
      await page.getByRole('button', { name: 'Student Budget Manager' }).click();
      await expect(page.getByRole('heading', { name: 'Student Budget Manager' })).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText('QA Visual Student').first()).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(400);
      await checkOverflow('student_budget_overview', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_student_budget_overview.png`), fullPage: false });

      // 4. Student Budget -> Funding & Fixed Commitments
      await page.getByRole('button', { name: 'Funding & Receipts' }).click();
      await page.waitForTimeout(300);
      await checkOverflow('fixed_commitments', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_fixed_commitments.png`), fullPage: false });

      // 5. Student Budget -> Monthly Plan & Expenses
      await page.getByRole('button', { name: 'Monthly Plan & Expenses' }).click();
      await page.waitForTimeout(300);
      await checkOverflow('periods_and_expenses', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_periods_and_expenses.png`), fullPage: false });

      // 6. Student Budget -> Savings & History
      await page.getByRole('button', { name: 'Savings & History' }).click();
      await page.waitForTimeout(300);
      await checkOverflow('transaction_history', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_transaction_history.png`), fullPage: false });

      // 7. Monthly Allowance
      await page.goto('/#allowance');
      await page.waitForTimeout(500);
      await checkOverflow('monthly_allowance', vp.name);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}_monthly_allowance.png`), fullPage: false });
    }

    fs.writeFileSync(
      path.join(SCREENSHOT_DIR, 'qa_metrics.json'),
      JSON.stringify({ pageErrors, overflowIssues }, null, 2)
    );
    expect(pageErrors).toEqual([]);
  });

  test('real browser Expense CRUD (Add ₹1,000 -> Edit ₹1,500 -> Delete) updates Expense Tracker, Finance Overview, and Monthly Allowance', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      if (!err.message.includes('WebSocket closed without opened')) {
        pageErrors.push(err.message);
      }
    });

    const expensesStore: any[] = [];
    const respond = (route: any, status: number, data: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });

    await page.route('**/api/finance/expenses**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();
      const p = url.pathname;
      const body = req.postData() ? (JSON.parse(req.postData()!) as Record<string, any>) : {};

      if (method === 'GET' && p === '/api/finance/expenses') {
        return respond(route, 200, expensesStore.filter((e) => !e.deletedAt));
      }
      if (method === 'POST' && p === '/api/finance/expenses') {
        const created = {
          id: body.id || `exp_${Date.now()}`,
          description: body.description || 'Expense',
          amountPaise: Number(body.amountPaise || 0),
          type: body.type || 'variable',
          currency: body.currency || 'INR',
          date: body.date || new Date().toISOString().slice(0, 10),
          categoryId: body.categoryId || 'cat_food',
          paymentMethod: body.paymentMethod || 'upi',
          transactionKind: body.transactionKind || 'actual_expense',
          notes: body.notes || '',
          createdAt: new Date().toISOString(),
        };
        expensesStore.push(created);
        return respond(route, 201, created);
      }
      const idMatch = p.match(/^\/api\/finance\/expenses\/([^/]+)$/);
      if (idMatch) {
        const id = decodeURIComponent(idMatch[1]);
        const idx = expensesStore.findIndex((e) => e.id === id);
        if (method === 'PUT' && idx >= 0) {
          expensesStore[idx] = { ...expensesStore[idx], ...body };
          return respond(route, 200, expensesStore[idx]);
        }
        if (method === 'DELETE' && idx >= 0) {
          expensesStore.splice(idx, 1);
          return respond(route, 200, { success: true });
        }
      }
      return respond(route, 200, { ok: true });
    });

    await page.route('**/api/finance/recurring**', async (route) => respond(route, 200, []));
    await page.route('**/api/finance/categories**', async (route) =>
      respond(route, 200, [{ id: 'cat_food', name: 'Food', color: '#10b981' }])
    );

    await page.route('**/api/finance/summary**', async (route) => {
      const active = expensesStore.filter((e) => !e.deletedAt);
      const totalExpensePaise = active.reduce((s, e) => s + Number(e.amountPaise || 0), 0);
      return respond(route, 200, {
        filter: 'this_month',
        startDate: `${new Date().toISOString().slice(0, 7)}-01`,
        endDate: new Date().toISOString().slice(0, 10),
        totalIncomePaise: 0,
        totalExpensePaise,
        fixedExpensesPaise: 0,
        variableExpensesPaise: totalExpensePaise,
        remainingBalancePaise: -totalExpensePaise,
        categoryBreakdown: [],
        monthlyTrend: [],
        recentTransactions: active,
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/#finance');
    await page.getByRole('button', { name: /Explore (Guest Mode|local preview)/i }).click({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible({ timeout: 15_000 });

    // 1. Add ₹1,000 variable expense in Expense Tracker UI
    await page.getByRole('button', { name: 'Expenses', exact: true }).click();
    await page.getByRole('button', { name: /Add Variable Expense/i }).first().click();
    await page.locator('#var-exp-desc').fill('QA Browser Expense');
    await page.locator('#var-exp-amount').fill('1000');
    await page.getByRole('button', { name: 'Save Expense' }).click();

    await expect(page.getByText('QA Browser Expense').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/1,000\.00/).first()).toBeVisible({ timeout: 10_000 });

    // Verify Finance Overview reflects ₹1,000.00
    await page.getByRole('button', { name: 'Overview & Budgets', exact: true }).click();
    await expect(page.getByText(/1,000\.00/).first()).toBeVisible({ timeout: 10_000 });

    // Verify Monthly Allowance reflects ₹1,000.00
    await page.goto('/#allowance');
    await expect(page.getByText('QA Browser Expense').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/1,000\.00/).first()).toBeVisible({ timeout: 10_000 });

    // 2. Edit expense to ₹1,500 in Expense Tracker UI
    await page.goto('/#finance');
    await page.getByRole('button', { name: 'Expenses', exact: true }).click();
    await page.getByRole('button', { name: 'Edit QA Browser Expense' }).click();
    await page.locator('#var-exp-amount').fill('1500');
    await page.getByRole('button', { name: 'Save Expense' }).click();
    await expect(page.getByText(/1,500\.00/).first()).toBeVisible({ timeout: 10_000 });

    // Verify Monthly Allowance updated to ₹1,500.00 (no duplicate)
    await page.goto('/#allowance');
    await expect(page.getByText('QA Browser Expense')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByText(/1,500\.00/).first()).toBeVisible({ timeout: 10_000 });

    // 3. Delete expense in Expense Tracker UI
    await page.goto('/#finance');
    await page.getByRole('button', { name: 'Expenses', exact: true }).click();
    await page.getByRole('button', { name: 'Delete QA Browser Expense' }).click();
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(page.getByText('QA Browser Expense')).toHaveCount(0, { timeout: 10_000 });

    // Verify Monthly Allowance also removed it
    await page.goto('/#allowance');
    await expect(page.getByText('QA Browser Expense')).toHaveCount(0, { timeout: 10_000 });
    expect(pageErrors).toEqual([]);
  });
});
