import { expect, test, type Page } from '@playwright/test';
import { dbService } from '../server/db.ts';

const SCREENSHOT_DIR =
  '/Users/munshimdatif/.gemini/antigravity/brain/f16683cf-e87b-4101-b506-d6c3231e920d/scratch';

async function wirePartnerContext(
  page: Page,
  partner: { id: string; name: string; email: string }
) {
  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: partner.id,
          name: partner.name,
          email: partner.email,
          isGuest: true,
        },
        settings: {
          theme: 'dark',
          currency: 'INR',
          pomodoroWorkDuration: 25,
        },
      }),
    });
  });

  await page.route('**/api/joint-vaults**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = req.method();
    const body = req.postData() ? (JSON.parse(req.postData()!) as Record<string, any>) : {};

    const respond = (status: number, data: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });

    try {
      if (method === 'GET' && path === '/joint-vaults') {
        return respond(200, dbService.getJointVaultsForUser(partner.id));
      }

      const singleMatch = path.match(/^\/joint-vaults\/([^/]+)$/);
      if (method === 'GET' && singleMatch) {
        const summary = dbService.getVaultSummary(decodeURIComponent(singleMatch[1]), partner.id);
        return summary ? respond(200, summary) : respond(404, { error: 'Not found' });
      }

      const contribMatch = path.match(/^\/joint-vaults\/([^/]+)\/contributions$/);
      if (method === 'POST' && contribMatch) {
        const vaultId = decodeURIComponent(contribMatch[1]);
        const contribution = dbService.addVaultContribution(vaultId, partner, body as any);
        return respond(201, { contribution, summary: dbService.getVaultSummary(vaultId, partner.id) });
      }

      const wdrCreateMatch = path.match(/^\/joint-vaults\/([^/]+)\/withdrawals$/);
      if (method === 'POST' && wdrCreateMatch) {
        const vaultId = decodeURIComponent(wdrCreateMatch[1]);
        const { request, idempotent } = dbService.createVaultWithdrawalRequest(vaultId, partner, body as any);
        return respond(idempotent ? 200 : 201, {
          withdrawalRequest: request,
          summary: dbService.getVaultSummary(vaultId, partner.id),
          idempotent,
        });
      }

      const wdrApproveMatch = path.match(/^\/joint-vaults\/([^/]+)\/withdrawals\/([^/]+)\/approve$/);
      if (method === 'POST' && wdrApproveMatch) {
        const vaultId = decodeURIComponent(wdrApproveMatch[1]);
        const reqId = decodeURIComponent(wdrApproveMatch[2]);
        const { request, idempotent } = dbService.approveVaultWithdrawalRequest(vaultId, reqId, partner, body as any);
        return respond(200, {
          withdrawalRequest: request,
          summary: dbService.getVaultSummary(vaultId, partner.id),
          idempotent,
        });
      }

      const wdrRejectMatch = path.match(/^\/joint-vaults\/([^/]+)\/withdrawals\/([^/]+)\/reject$/);
      if (method === 'POST' && wdrRejectMatch) {
        const vaultId = decodeURIComponent(wdrRejectMatch[1]);
        const reqId = decodeURIComponent(wdrRejectMatch[2]);
        const request = dbService.rejectVaultWithdrawalRequest(vaultId, reqId, partner, body as any);
        return respond(200, {
          withdrawalRequest: request,
          summary: dbService.getVaultSummary(vaultId, partner.id),
        });
      }

      const wdrCancelMatch = path.match(/^\/joint-vaults\/([^/]+)\/withdrawals\/([^/]+)\/cancel$/);
      if (method === 'POST' && wdrCancelMatch) {
        const vaultId = decodeURIComponent(wdrCancelMatch[1]);
        const reqId = decodeURIComponent(wdrCancelMatch[2]);
        const request = dbService.cancelVaultWithdrawalRequest(vaultId, reqId, partner);
        return respond(200, {
          withdrawalRequest: request,
          summary: dbService.getVaultSummary(vaultId, partner.id),
        });
      }

      return respond(404, { error: `Unhandled route: ${method} ${path}` });
    } catch (err: any) {
      return respond(err?.status || 400, { error: err?.message || 'Error', code: err?.code || 'ERROR' });
    }
  });
}

async function openJointVaults(page: Page) {
  await page.goto('/?guest=1#finance', { waitUntil: 'load' });
  await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Joint Vaults' }).click();
  await expect(page.getByRole('heading', { name: /E2E Couple Vault/i })).toBeVisible({ timeout: 15_000 });
}

test.describe('Couple Vault Dual-Partner Withdrawals — 2-Session Browser E2E', () => {
  test('two separate partner sessions: request, self-approval blocked, approve, reject, cancel, contribute & responsive layout', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const ts = Date.now();
    const partnerA = { id: `e2e_partner_a_${ts}`, name: 'Partner A', email: 'partnera@example.com' };
    const partnerB = { id: `e2e_partner_b_${ts}`, name: 'Partner B', email: 'partnerb@example.com' };

    // Seed shared Couple Vault with ₹1,000.00 (100,000 paise)
    const vault = dbService.createJointVault(
      {
        name: 'E2E Couple Vault',
        description: 'Dual-partner withdrawal browser verification',
        targetPaise: 500_000,
        monthlyTargetPaise: 50_000,
        currency: 'INR',
      },
      partnerA
    );
    const invite = dbService.createVaultInvitation(vault.id, partnerA);
    dbService.acceptVaultInvitation(invite.inviteCode, partnerB);
    dbService.addVaultContribution(vault.id, partnerA, {
      amountPaise: 100_000,
      description: 'Initial E2E deposit',
    });

    // Desktop context for Partner A, Mobile context (390x844) for Partner B
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    const errorsA: string[] = [];
    const errorsB: string[] = [];
    pageA.on('pageerror', (e) => errorsA.push(e.message));
    pageB.on('pageerror', (e) => errorsB.push(e.message));

    await wirePartnerContext(pageA, partnerA);
    await wirePartnerContext(pageB, partnerB);

    try {
      // 1. Both partners open the same Couple Vault
      await openJointVaults(pageA);
      await openJointVaults(pageB);

      // 2. Partner A creates withdrawal request for ₹400 ("Flight tickets")
      await pageA.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await expect(pageA.getByText(/Request Vault Withdrawal/i)).toBeVisible();
      await pageA.getByPlaceholder('e.g. 500').fill('400');
      await pageA.getByPlaceholder('e.g. Flight booking deposit').fill('Flight tickets');
      await expect(pageA.getByText(/Remaining available balance after approval/i)).toBeVisible();
      await pageA.getByRole('button', { name: 'Submit Withdrawal Request' }).click();

      // 3. Partner A sees pending request, cannot approve it, sees Cancel Request
      const bannerA = pageA.getByTestId('pending-withdrawals-banner');
      await expect(bannerA).toBeVisible({ timeout: 10_000 });
      await expect(bannerA.getByText(/Flight tickets/)).toBeVisible();
      await expect(bannerA.getByRole('button', { name: 'Cancel Request' })).toBeVisible();
      await expect(bannerA.getByRole('button', { name: 'Approve Withdrawal' })).toHaveCount(0);
      await pageA.screenshot({ path: `${SCREENSHOT_DIR}/couple_vault_partner_a_desktop_pending.png`, fullPage: false });

      // 4 & 5. Partner B reloads in mobile session, sees pending request, and approves it
      await pageB.reload({ waitUntil: 'load' });
      await pageB.getByRole('button', { name: 'More', exact: true }).click();
      await pageB.getByRole('button', { name: 'Joint Vaults' }).click();
      const bannerB = pageB.getByTestId('pending-withdrawals-banner');
      await expect(bannerB).toBeVisible({ timeout: 10_000 });
      await pageB.screenshot({ path: `${SCREENSHOT_DIR}/couple_vault_partner_b_mobile_pending.png`, fullPage: false });

      await bannerB.getByRole('button', { name: 'Approve Withdrawal' }).click();
      await expect(bannerB).toHaveCount(0, { timeout: 10_000 });

      // 6. Both partners see updated balance (₹600) and APPROVED in Withdrawals tab
      await pageB.getByRole('button', { name: /withdrawals/i }).click();
      await expect(pageB.getByText('APPROVED').first()).toBeVisible();

      await pageA.reload({ waitUntil: 'load' });
      await pageA.getByRole('button', { name: 'More', exact: true }).click();
      await pageA.getByRole('button', { name: 'Joint Vaults' }).click();
      await pageA.getByRole('button', { name: /withdrawals/i }).click();
      await expect(pageA.getByText('APPROVED').first()).toBeVisible();
      await pageA.screenshot({ path: `${SCREENSHOT_DIR}/couple_vault_partner_a_desktop_approved.png`, fullPage: false });

      // 7a. Rejection flow: Partner A requests ₹150, Partner B rejects with reason
      await pageA.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await pageA.getByPlaceholder('e.g. 500').fill('150');
      await pageA.getByPlaceholder('e.g. Flight booking deposit').fill('Dinner out');
      await pageA.getByRole('button', { name: 'Submit Withdrawal Request' }).click();
      await expect(pageA.getByTestId('pending-withdrawals-banner')).toBeVisible();

      await pageB.reload({ waitUntil: 'load' });
      await pageB.getByRole('button', { name: 'More', exact: true }).click();
      await pageB.getByRole('button', { name: 'Joint Vaults' }).click();
      await pageB.getByTestId('pending-withdrawals-banner').getByRole('button', { name: 'Reject Withdrawal' }).click();
      await pageB.getByPlaceholder(/wait until next month/i).fill('Save for trip instead');
      await pageB.getByRole('button', { name: 'Confirm Reject' }).click();
      await expect(pageB.getByTestId('pending-withdrawals-banner')).toHaveCount(0);
      await pageB.getByRole('button', { name: /withdrawals/i }).click();
      await expect(pageB.getByText('REJECTED').first()).toBeVisible();

      // 7b. Cancellation flow: Partner A requests ₹100 and cancels own request
      await pageA.reload({ waitUntil: 'load' });
      await pageA.getByRole('button', { name: 'More', exact: true }).click();
      await pageA.getByRole('button', { name: 'Joint Vaults' }).click();
      await pageA.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await pageA.getByPlaceholder('e.g. 500').fill('100');
      await pageA.getByPlaceholder('e.g. Flight booking deposit').fill('Cancel check');
      await pageA.getByRole('button', { name: 'Submit Withdrawal Request' }).click();
      await pageA.getByTestId('pending-withdrawals-banner').getByRole('button', { name: 'Cancel Request' }).click();
      await expect(pageA.getByTestId('pending-withdrawals-banner')).toHaveCount(0);
      await pageA.getByRole('button', { name: /withdrawals/i }).click();
      await expect(pageA.getByText('CANCELLED').first()).toBeVisible();

      // 8 & 10. Existing Contribute flow works + zero horizontal overflow on desktop & mobile
      await pageA.getByRole('button', { name: 'Contribute', exact: true }).click();
      await pageA.getByPlaceholder('e.g. 5000').fill('200');
      await pageA.getByRole('button', { name: 'Save Contribution' }).click();
      await expect(pageA.getByText(/₹800/)).toBeVisible({ timeout: 10_000 });

      const overflowA = await pageA.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const overflowB = await pageB.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflowA).toBeLessThanOrEqual(1);
      expect(overflowB).toBeLessThanOrEqual(1);

      expect(errorsA).toEqual([]);
      expect(errorsB).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
