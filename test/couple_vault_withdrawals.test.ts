import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dbService } from '../server/db.ts';
import { buildVaultSummary } from '../src/lib/vaultIntelligence.ts';
import { vaultRouter } from '../server/routes/vault.routes.ts';
import { AppProvider } from '../src/context/AppContext.tsx';
import { JointVaultsView } from '../src/components/finance/JointVaultsView.tsx';
import type { JointVault, VaultMember, VaultContribution, VaultWithdrawalRequest } from '../src/types/vault.ts';

function setupDualMemberVault(suffix: string, initialContribPaise = 100_000) {
  const uidA = `u_wdr_a_${suffix}`;
  const uidB = `u_wdr_b_${suffix}`;
  const uidOutsider = `u_wdr_out_${suffix}`;

  const vault = dbService.createJointVault(
    {
      name: `Couple Goal ${suffix}`,
      targetPaise: 500_000,
      monthlyTargetPaise: 50_000,
      currency: 'INR',
    },
    { id: uidA, name: 'Partner A' }
  );

  const invite = dbService.createVaultInvitation(vault.id, { id: uidA, name: 'Partner A' });
  dbService.acceptVaultInvitation(invite.inviteCode, { id: uidB, name: 'Partner B' });

  if (initialContribPaise > 0) {
    dbService.addVaultContribution(vault.id, { id: uidA, name: 'Partner A' }, {
      amountPaise: initialContribPaise,
      description: 'Initial deposit',
    });
  }

  return { vaultId: vault.id, uidA, uidB, uidOutsider };
}

test('buildVaultSummary accurately tracks currentBalancePaise, totalWithdrawnPaise, pendingWithdrawalPaise, and availableForWithdrawalPaise', () => {
  const vault: JointVault = {
    id: 'v_sum_1',
    name: 'Summary Test',
    description: 'Test vault',
    currency: 'INR',
    targetPaise: 200_000,
    monthlyTargetPaise: 20_000,
    createdBy: 'u1',
    memberUids: ['u1', 'u2'],
    targetRatio: { u1: 50, u2: 50 },
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const members: VaultMember[] = [
    { uid: 'u1', vaultId: 'v_sum_1', name: 'A', email: 'a@example.com', role: 'creator', status: 'active', joinedAt: '2026-01-01T00:00:00.000Z' },
    { uid: 'u2', vaultId: 'v_sum_1', name: 'B', email: 'b@example.com', role: 'partner', status: 'active', joinedAt: '2026-01-01T00:00:00.000Z' },
  ];
  const contributions: VaultContribution[] = [
    {
      id: 'c1',
      vaultId: 'v_sum_1',
      contributedByUid: 'u1',
      contributorName: 'A',
      amountPaise: 100_000,
      date: '2026-01-02',
      description: 'Deposit',
      createdAt: '2026-01-02T00:00:00.000Z',
      status: 'active',
    },
  ];
  const withdrawals: VaultWithdrawalRequest[] = [
    {
      id: 'w1',
      vaultId: 'v_sum_1',
      amountPaise: 30_000,
      currency: 'INR',
      requestedByUid: 'u1',
      requestedByName: 'A',
      status: 'approved',
      createdAt: '2026-01-03T00:00:00.000Z',
      updatedAt: '2026-01-03T01:00:00.000Z',
      approvedByUid: 'u2',
      approvedByName: 'B',
      approvedAt: '2026-01-03T01:00:00.000Z',
    },
    {
      id: 'w2',
      vaultId: 'v_sum_1',
      amountPaise: 20_000,
      currency: 'INR',
      requestedByUid: 'u2',
      requestedByName: 'B',
      status: 'pending',
      createdAt: '2026-01-04T00:00:00.000Z',
      updatedAt: '2026-01-04T00:00:00.000Z',
    },
    {
      id: 'w3',
      vaultId: 'v_sum_1',
      amountPaise: 15_000,
      currency: 'INR',
      requestedByUid: 'u1',
      requestedByName: 'A',
      status: 'rejected',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T01:00:00.000Z',
    },
  ];

  const summary = buildVaultSummary(vault, members, contributions, [], [], [], withdrawals);
  assert.equal(summary.totalContributedPaise, 100_000);
  assert.equal(summary.totalWithdrawnPaise, 30_000);
  assert.equal(summary.currentBalancePaise, 70_000);
  assert.equal(summary.pendingWithdrawalPaise, 20_000);
  assert.equal(summary.availableForWithdrawalPaise, 50_000);
  assert.equal(summary.remainingTargetPaise, 130_000);
  assert.equal(summary.progressPercentage, 35);
});

test('Dual-partner withdrawal approval flow: pending does not deduct, self-approval blocked, partner approval deducts once, idempotency preserved', () => {
  const { vaultId, uidA, uidB, uidOutsider } = setupDualMemberVault(`flow_${Date.now()}`, 100_000);

  // 1. Partner A requests 40,000 paise
  const { request: w1, idempotent: idempCreate1 } = dbService.createVaultWithdrawalRequest(
    vaultId,
    { id: uidA, name: 'Partner A' },
    { amountPaise: 40_000, reason: 'Flight booking', requestId: 'req_create_1' }
  );
  assert.equal(idempCreate1, false);
  assert.equal(w1.status, 'pending');
  assert.equal(w1.currency, 'INR');

  // Balance must NOT be deducted while pending
  let summary = dbService.getVaultSummary(vaultId, uidA)!;
  assert.equal(summary.currentBalancePaise, 100_000);
  assert.equal(summary.pendingWithdrawalPaise, 40_000);
  assert.equal(summary.availableForWithdrawalPaise, 60_000);

  // Idempotent retry on creation returns same request
  const { request: w1Retry, idempotent: idempCreate2 } = dbService.createVaultWithdrawalRequest(
    vaultId,
    { id: uidA, name: 'Partner A' },
    { amountPaise: 40_000, reason: 'Flight booking', requestId: 'req_create_1' }
  );
  assert.equal(idempCreate2, true);
  assert.equal(w1Retry.id, w1.id);

  // 2. Partner A CANNOT approve their own withdrawal
  assert.throws(
    () => dbService.approveVaultWithdrawalRequest(vaultId, w1.id, { id: uidA, name: 'Partner A' }),
    /cannot approve your own withdrawal/i
  );

  // 3. Outsider CANNOT approve
  assert.throws(
    () => dbService.approveVaultWithdrawalRequest(vaultId, w1.id, { id: uidOutsider, name: 'Outsider' }),
    /Unauthorized/i
  );

  // 4. Partner B approves withdrawal
  const { request: approved, idempotent: idempApp1 } = dbService.approveVaultWithdrawalRequest(
    vaultId,
    w1.id,
    { id: uidB, name: 'Partner B' },
    { requestId: 'app_1' }
  );
  assert.equal(idempApp1, false);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedByUid, uidB);

  // Balance deducted once
  summary = dbService.getVaultSummary(vaultId, uidB)!;
  assert.equal(summary.currentBalancePaise, 60_000);
  assert.equal(summary.totalWithdrawnPaise, 40_000);
  assert.equal(summary.pendingWithdrawalPaise, 0);
  assert.equal(summary.availableForWithdrawalPaise, 60_000);

  // Idempotent approval retry returns idempotent: true without double-deducting
  const { idempotent: idempApp2 } = dbService.approveVaultWithdrawalRequest(
    vaultId,
    w1.id,
    { id: uidB, name: 'Partner B' },
    { requestId: 'app_1' }
  );
  assert.equal(idempApp2, true);
  assert.equal(dbService.getVaultSummary(vaultId, uidB)!.currentBalancePaise, 60_000);

  // Different approval request on already-approved withdrawal fails
  assert.throws(
    () => dbService.approveVaultWithdrawalRequest(vaultId, w1.id, { id: uidB, name: 'Partner B' }, { requestId: 'app_2' }),
    /already approved/i
  );
});

test('Withdrawal rejection, cancellation, over-balance protection, and validation', () => {
  const { vaultId, uidA, uidB } = setupDualMemberVault(`rej_${Date.now()}`, 50_000);

  // Invalid amounts rejected
  assert.throws(
    () => dbService.createVaultWithdrawalRequest(vaultId, { id: uidA, name: 'Partner A' }, { amountPaise: 0 }),
    /positive safe integer/i
  );
  assert.throws(
    () => dbService.createVaultWithdrawalRequest(vaultId, { id: uidA, name: 'Partner A' }, { amountPaise: -100 }),
    /positive safe integer/i
  );
  assert.throws(
    () => dbService.createVaultWithdrawalRequest(vaultId, { id: uidA, name: 'Partner A' }, { amountPaise: 60_000 }),
    /Insufficient available vault balance/i
  );

  // Partner A creates 30,000 pending request
  const { request: req1 } = dbService.createVaultWithdrawalRequest(
    vaultId,
    { id: uidA, name: 'Partner A' },
    { amountPaise: 30_000, reason: 'Hotel' }
  );

  // Second pending request of 25,000 exceeds available 20,000 (50,000 - 30,000)
  assert.throws(
    () => dbService.createVaultWithdrawalRequest(vaultId, { id: uidB, name: 'Partner B' }, { amountPaise: 25_000 }),
    /Insufficient available vault balance/i
  );

  // Partner B rejects req1
  const rejected = dbService.rejectVaultWithdrawalRequest(vaultId, req1.id, { id: uidB, name: 'Partner B' }, {
    reason: 'Wait until next month',
  });
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectionReason, 'Wait until next month');

  // Cannot approve rejected request
  assert.throws(
    () => dbService.approveVaultWithdrawalRequest(vaultId, req1.id, { id: uidB, name: 'Partner B' }),
    /already rejected/i
  );

  // Balance unchanged & available restored to 50,000
  const summaryAfterReject = dbService.getVaultSummary(vaultId, uidA)!;
  assert.equal(summaryAfterReject.currentBalancePaise, 50_000);
  assert.equal(summaryAfterReject.availableForWithdrawalPaise, 50_000);

  // Partner A creates and cancels own request
  const { request: req2 } = dbService.createVaultWithdrawalRequest(
    vaultId,
    { id: uidA, name: 'Partner A' },
    { amountPaise: 25_000 }
  );
  // Partner B cannot cancel Partner A's request
  assert.throws(
    () => dbService.cancelVaultWithdrawalRequest(vaultId, req2.id, { id: uidB, name: 'Partner B' }),
    /Only the requesting partner/i
  );
  const cancelled = dbService.cancelVaultWithdrawalRequest(vaultId, req2.id, { id: uidA, name: 'Partner A' });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(dbService.getVaultSummary(vaultId, uidA)!.currentBalancePaise, 50_000);
});

test('Withdrawal HTTP routes enforce auth, dual-partner approval, and return updated summary', async () => {
  const { vaultId, uidA, uidB } = setupDualMemberVault(`http_${Date.now()}`, 80_000);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.header('x-test-uid');
    if (uid) {
      (req as any).auth = { userId: uid, name: uid === uidA ? 'Partner A' : 'Partner B', isGuest: true };
    }
    next();
  });
  app.use('/api', vaultRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Partner A creates withdrawal request
    const createRes = await fetch(`${baseUrl}/joint-vaults/${vaultId}/withdrawals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': uidA },
      body: JSON.stringify({ amountPaise: 25_000, reason: 'Emergency', requestId: 'http_req_1' }),
    });
    assert.equal(createRes.status, 201);
    const createJson = (await createRes.json()) as any;
    assert.equal(createJson.withdrawalRequest.status, 'pending');
    assert.equal(createJson.summary.currentBalancePaise, 80_000);
    assert.equal(createJson.summary.availableForWithdrawalPaise, 55_000);

    // 2. Partner A self-approval rejected with 403
    const selfAppRes = await fetch(
      `${baseUrl}/joint-vaults/${vaultId}/withdrawals/${createJson.withdrawalRequest.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': uidA },
        body: JSON.stringify({}),
      }
    );
    assert.equal(selfAppRes.status, 403);

    // 3. Partner B approves -> 200 and balance deducted
    const appRes = await fetch(
      `${baseUrl}/joint-vaults/${vaultId}/withdrawals/${createJson.withdrawalRequest.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': uidB },
        body: JSON.stringify({ requestId: 'http_app_1' }),
      }
    );
    assert.equal(appRes.status, 200);
    const appJson = (await appRes.json()) as any;
    assert.equal(appJson.withdrawalRequest.status, 'approved');
    assert.equal(appJson.summary.currentBalancePaise, 55_000);
    assert.equal(appJson.summary.totalWithdrawnPaise, 25_000);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('JointVaultsView UI renders pending approval controls only for non-requester partner and cancel control for requester', () => {
  const vault: JointVault = {
    id: 'v_ui_wdr',
    name: 'UI Withdrawal Vault',
    description: 'UI test vault',
    currency: 'INR',
    targetPaise: 100_000,
    monthlyTargetPaise: 10_000,
    createdBy: 'u_a',
    memberUids: ['u_a', 'u_b'],
    targetRatio: { u_a: 50, u_b: 50 },
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const members: VaultMember[] = [
    { uid: 'u_a', vaultId: 'v_ui_wdr', name: 'Alice', email: 'alice@example.com', role: 'creator', status: 'active', joinedAt: '2026-01-01T00:00:00.000Z' },
    { uid: 'u_b', vaultId: 'v_ui_wdr', name: 'Bob', email: 'bob@example.com', role: 'partner', status: 'active', joinedAt: '2026-01-01T00:00:00.000Z' },
  ];
  const contributions: VaultContribution[] = [
    {
      id: 'c1',
      vaultId: 'v_ui_wdr',
      contributedByUid: 'u_a',
      contributorName: 'Alice',
      amountPaise: 50_000,
      date: '2026-01-02',
      description: 'Deposit',
      createdAt: '2026-01-02T00:00:00.000Z',
      status: 'active',
    },
  ];
  const pendingReq: VaultWithdrawalRequest = {
    id: 'w_pending',
    vaultId: 'v_ui_wdr',
    amountPaise: 10_000,
    currency: 'INR',
    reason: 'Travel tickets',
    requestedByUid: 'u_a',
    requestedByName: 'Alice',
    status: 'pending',
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-01-03T00:00:00.000Z',
  };
  const summary = buildVaultSummary(vault, members, contributions, [], [], [], [pendingReq]);

  // Partner B (Bob) sees Approve Withdrawal and Reject Withdrawal
  const htmlBob = renderToStaticMarkup(
    React.createElement(
      AppProvider,
      null,
      React.createElement(JointVaultsView, {
        initialVaults: [summary],
        initialTab: 'withdrawals',
        userOverride: { id: 'u_b', name: 'Bob' },
      })
    )
  );
  assert.match(htmlBob, /Approve Withdrawal/);
  assert.match(htmlBob, /Reject Withdrawal/);
  assert.match(htmlBob, /Withdraw/);
  assert.doesNotMatch(htmlBob, /Cancel Request/);

  // Partner A (Alice) sees Cancel Request and awaiting approval, NOT Approve Withdrawal
  const htmlAlice = renderToStaticMarkup(
    React.createElement(
      AppProvider,
      null,
      React.createElement(JointVaultsView, {
        initialVaults: [summary],
        initialTab: 'withdrawals',
        userOverride: { id: 'u_a', name: 'Alice' },
      })
    )
  );
  assert.match(htmlAlice, /Cancel Request/);
  assert.match(htmlAlice, /Awaiting your partner/);
  assert.doesNotMatch(htmlAlice, /Approve Withdrawal/);
});
