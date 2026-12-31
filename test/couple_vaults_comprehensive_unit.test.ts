import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVaultSummary,
  computeMemberContributionStats,
  computeVaultSettlement,
  splitExpense,
} from '../src/lib/vaultIntelligence.ts';
import { dbService } from '../server/db.ts';
import type {
  JointVault,
  VaultContribution,
  VaultExpense,
  VaultMember,
  VaultSettlement,
} from '../src/types/vault.ts';

const members: VaultMember[] = [
  { uid: 'u_a', name: 'Alice', email: 'a@example.com', role: 'creator', status: 'active', joinedAt: '2026-12-01T00:00:00.000Z' },
  { uid: 'u_b', name: 'Bob', email: 'b@example.com', role: 'partner', status: 'active', joinedAt: '2026-12-01T00:00:00.000Z' },
];

test('VaultIntelligence: odd paise, 60/40, 70/30, custom, partial/full/bidirectional settlements, and reversed exclusion', () => {
  // 1. Odd paise equal split: 101 paise -> 50 / 51
  assert.deepEqual(splitExpense(101, 'equal', 'u_a', 'u_b'), { u_a: 50, u_b: 51 });
  // 2. 60/40 & 70/30 ratio splits
  assert.deepEqual(splitExpense(1000, 'ratio', 'u_a', 'u_b', 60), { u_a: 600, u_b: 400 });
  assert.deepEqual(splitExpense(1001, 'ratio', 'u_a', 'u_b', 70), { u_a: 700, u_b: 301 });
  // 3. Custom split
  assert.deepEqual(
    splitExpense(1000, 'custom', 'u_a', 'u_b', 50, { u_a: 250, u_b: 750 }),
    { u_a: 250, u_b: 750 }
  );

  // 4. A pays ₹1000 (500/500), B pays ₹200 (100/100), plus 1 reversed expense (ignored)
  const expenses: VaultExpense[] = [
    {
      id: 'e1', vaultId: 'v1', paidByUid: 'u_a', payerName: 'Alice', amountPaise: 100_000,
      description: 'Rent', date: '2026-12-01', splitMode: 'equal',
      memberShares: { u_a: 50_000, u_b: 50_000 }, createdAt: '2026-12-01T00:00:00.000Z', status: 'active',
    },
    {
      id: 'e2', vaultId: 'v1', paidByUid: 'u_b', payerName: 'Bob', amountPaise: 20_000,
      description: 'Groceries', date: '2026-12-02', splitMode: 'equal',
      memberShares: { u_a: 10_000, u_b: 10_000 }, createdAt: '2026-12-02T00:00:00.000Z', status: 'active',
    },
    {
      id: 'e_rev', vaultId: 'v1', paidByUid: 'u_a', payerName: 'Alice', amountPaise: 999_999,
      description: 'Reversed', date: '2026-12-02', splitMode: 'equal',
      memberShares: { u_a: 500_000, u_b: 499_999 }, createdAt: '2026-12-02T00:00:00.000Z', status: 'reversed',
    },
  ];

  // Net: B owes A 40,000 paise (₹400)
  const c1 = computeVaultSettlement(members, expenses, []);
  assert.ok(c1);
  assert.equal(c1.debtorUid, 'u_b');
  assert.equal(c1.creditorUid, 'u_a');
  assert.equal(c1.netBalancePaise, 40_000);

  // Legacy expense missing memberShares must fall back to 50/50 split (₹100 paid by A -> B owes ₹50, NOT ₹100)
  const legacyNoShares = [
    {
      id: 'e_legacy', vaultId: 'v1', paidByUid: 'u_a', payerName: 'Alice', amountPaise: 10_000,
      description: 'Legacy', date: '2026-12-01', splitMode: 'equal',
      createdAt: '2026-12-01T00:00:00.000Z', status: 'active',
    } as unknown as VaultExpense,
  ];
  const cLegacy = computeVaultSettlement(members, legacyNoShares, []);
  assert.ok(cLegacy);
  assert.equal(cLegacy.debtorUid, 'u_b');
  assert.equal(cLegacy.netBalancePaise, 5_000);

  // Partial/forged single-key memberShares must NOT zero out the missing partner's share
  const partialShares = [
    {
      id: 'e_partial', vaultId: 'v1', paidByUid: 'u_a', payerName: 'Alice', amountPaise: 100_000,
      description: 'Partial', date: '2026-12-01', splitMode: 'equal',
      memberShares: { u_a: 10_000 }, createdAt: '2026-12-01T00:00:00.000Z', status: 'active',
    } as unknown as VaultExpense,
  ];
  const cPartial = computeVaultSettlement(members, partialShares, []);
  assert.ok(cPartial);
  assert.equal(cPartial.debtorUid, 'u_b');
  assert.equal(cPartial.netBalancePaise, 50_000);

  // Legacy custom/ratio expense without valid memberShares MUST be marked needs_review & excluded (NOT guessed 50/50)
  const legacyCustom = [
    {
      id: 'e_legacy_custom', vaultId: 'v1', paidByUid: 'u_a', payerName: 'Alice', amountPaise: 100_000,
      description: 'Legacy Custom', date: '2026-12-01', splitMode: 'custom',
      createdAt: '2026-12-01T00:00:00.000Z', status: 'active',
    } as unknown as VaultExpense,
  ];
  const cUnresolved = computeVaultSettlement(members, legacyCustom, []);
  assert.ok(cUnresolved);
  assert.equal(cUnresolved.netBalancePaise, 0);
  assert.equal(cUnresolved.unresolvedExpenseCount, 1);
  assert.deepEqual(cUnresolved.unresolvedExpenseIds, ['e_legacy_custom']);

  // Partial settlement ₹150 + second ₹250 -> settled
  const settles: VaultSettlement[] = [
    { id: 's1', vaultId: 'v1', fromUid: 'u_b', fromName: 'Bob', toUid: 'u_a', toName: 'Alice', amountPaise: 15_000, date: '2026-12-03', notes: 'Part 1', createdAt: '2026-12-03T00:00:00.000Z' },
    { id: 's2', vaultId: 'v1', fromUid: 'u_b', fromName: 'Bob', toUid: 'u_a', toName: 'Alice', amountPaise: 25_000, date: '2026-12-04', notes: 'Part 2', createdAt: '2026-12-04T00:00:00.000Z' },
  ];
  const c2 = computeVaultSettlement(members, expenses, settles);
  assert.ok(c2);
  assert.equal(c2.settled, true);
  assert.equal(c2.netBalancePaise, 0);

  // Reversed contributions excluded from savings total
  const vault: JointVault = {
    id: 'v1', name: 'Trip', description: 'Trip savings', targetPaise: 100_000, monthlyTargetPaise: 10_000, currency: 'INR',
    createdBy: 'u_a', memberUids: ['u_a', 'u_b'], targetRatio: { u_a: 50, u_b: 50 },
    status: 'active', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const contribs: VaultContribution[] = [
    { id: 'c1', vaultId: 'v1', contributedByUid: 'u_a', contributorName: 'Alice', amountPaise: 30_000, description: 'Deposit', date: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', status: 'active' },
    { id: 'c2', vaultId: 'v1', contributedByUid: 'u_b', contributorName: 'Bob', amountPaise: 50_000, description: 'Reversed', date: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', status: 'reversed' },
  ];
  const summary = buildVaultSummary(vault, members, contribs, expenses, settles, []);
  assert.equal(summary.totalContributedPaise, 30_000);

  // Member leaves vault -> settlement returns null (only 1 active member)
  const oneLeft = [members[0], { ...members[1], status: 'left' as const }];
  assert.equal(computeVaultSettlement(oneLeft, expenses, settles), null);
});

test('Guest/Local dbService enforces reversal ownership, settlement debtor/cap, idempotency, and archived vault lock', () => {
  const created = dbService.createJointVault(
    { name: 'Local Vault', targetPaise: 100_000, currency: 'INR' },
    { id: 'guest_a', name: 'Alice', email: 'a@local' }
  );
  const invite = dbService.createVaultInvitation(created.id, { id: 'guest_a', name: 'Alice' }, 'b@local');
  dbService.acceptVaultInvitation(invite.inviteCode, { id: 'guest_b', name: 'Bob', email: 'b@local' });

  const cA = dbService.addVaultContribution(created.id, { id: 'guest_a', name: 'Alice' }, { amountPaise: 10_000 });
  // Bob cannot reverse Alice's contribution
  assert.throws(
    () => dbService.reverseVaultContribution(created.id, cA.id, 'guest_b', 'Steal'),
    /Only the original contributor/
  );
  // Alice reverses her own contribution
  const revC = dbService.reverseVaultContribution(created.id, cA.id, 'guest_a', 'Mistake');
  assert.equal(revC.status, 'reversed');
  assert.equal(revC.amountPaise, 10_000);

  // Alice pays ₹500 expense (split 250/250 -> Bob owes Alice ₹250 = 25000 paise)
  const eA = dbService.addVaultExpense(
    created.id,
    { id: 'guest_a', name: 'Alice' },
    { amountPaise: 50_000, description: 'Dinner', splitMode: 'equal' }
  );
  assert.throws(() => dbService.reverseVaultExpense(created.id, eA.id, 'guest_b'), /Only the original payer/);

  // Alice (creditor) cannot settle
  assert.throws(
    () => dbService.recordVaultSettlement(created.id, { id: 'guest_a', name: 'Alice' }, { toUid: 'guest_b', amountPaise: 10_000 }),
    /Only the current debtor/
  );

  // Legacy unresolved custom expense blocks dbService settlement with NEEDS_REVIEW_EXPENSES until resolved
  (dbService as any).db.vaultExpenses.push({
    id: 'e_local_needs_review',
    vaultId: created.id,
    paidByUid: 'guest_a',
    payerName: 'Alice',
    amountPaise: 4_000,
    description: 'Legacy custom',
    date: '2026-12-30',
    splitMode: 'custom',
    createdAt: new Date().toISOString(),
    status: 'active',
  });
  assert.throws(
    () => dbService.recordVaultSettlement(created.id, { id: 'guest_b', name: 'Bob' }, { toUid: 'guest_a', amountPaise: 5_000 }),
    (err: any) => err?.code === 'NEEDS_REVIEW_EXPENSES'
  );
  // Resolve by reversing the legacy expense -> settlement allowed again
  dbService.reverseVaultExpense(created.id, 'e_local_needs_review', 'guest_a');

  // Authoritative reversedContributionIds & reversedExpenseIds populated in summary even without reversal activity metadata
  const summary = dbService.getVaultSummary(created.id, 'guest_a');
  assert.ok(summary);
  assert.equal((summary.reversedContributionIds || []).includes(cA.id), true);
  assert.equal((summary.reversedExpenseIds || []).includes('e_local_needs_review'), true);
  assert.equal((summary.reversedExpenseIds || []).includes(eA.id), false);

  // Departed member contribution stats: 0% target, 0 share, preserved history, active sole member gets 100%, no NaN/Infinity, legacy missing status backward-compatible
  const baseVault = {
    id: 'v_stats_1',
    name: 'Stats Vault',
    description: '',
    currency: 'INR' as const,
    targetPaise: 100_000,
    monthlyTargetPaise: 10_000,
    createdBy: 'u_a',
    memberUids: ['u_a', 'u_b'],
    targetRatio: { u_a: 50, u_b: 50 },
    status: 'active' as const,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const twoActiveStats = computeMemberContributionStats(
    baseVault,
    [
      { uid: 'u_a', email: 'a@test', name: 'Alice', role: 'creator', status: 'active', joinedAt: '2026-12-01T00:00:00.000Z' },
      { uid: 'u_b', email: 'b@test', name: 'Bob', role: 'partner', status: 'active', joinedAt: '2026-12-01T00:00:00.000Z' },
    ],
    []
  );
  assert.equal(twoActiveStats.u_a.targetRatioPercent, 50);
  assert.equal(twoActiveStats.u_b.targetRatioPercent, 50);
  assert.equal(twoActiveStats.u_a.targetSharePaise, 50_000);
  assert.equal(twoActiveStats.u_b.targetSharePaise, 50_000);

  const oneLeftVault = { ...baseVault, memberUids: ['u_b'], targetRatio: { u_b: 100 } };
  const oneLeftStats = computeMemberContributionStats(
    oneLeftVault,
    [
      { uid: 'u_a', email: 'a@test', name: 'Alice', role: 'creator', status: 'left', joinedAt: '2026-12-01T00:00:00.000Z' },
      { uid: 'u_b', email: 'b@test', name: 'Bob', role: 'partner', status: 'active', joinedAt: '2026-12-01T00:00:00.000Z' },
    ],
    [
      { id: 'c_hist_left', vaultId: 'v_stats_1', contributedByUid: 'u_a', contributorName: 'Alice', amountPaise: 25_000, description: 'Historical', date: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', status: 'active' },
    ]
  );
  assert.equal(oneLeftStats.u_a.targetRatioPercent, 0);
  assert.equal(oneLeftStats.u_a.targetSharePaise, 0);
  assert.equal(oneLeftStats.u_a.totalPaise, 25_000);
  assert.equal(Number.isFinite(oneLeftStats.u_a.progressPercent), true);
  assert.equal(oneLeftStats.u_a.progressPercent, 0);
  assert.equal(oneLeftStats.u_b.targetRatioPercent, 100);
  assert.equal(oneLeftStats.u_b.targetSharePaise, 100_000);

  // Legacy member documents without explicit status field remain active if in vault.memberUids
  const legacyNoStatusStats = computeMemberContributionStats(
    baseVault,
    [
      { uid: 'u_a', email: 'a@test', name: 'Alice', role: 'creator', joinedAt: '2026-12-01T00:00:00.000Z' } as any,
      { uid: 'u_b', email: 'b@test', name: 'Bob', role: 'partner', joinedAt: '2026-12-01T00:00:00.000Z' } as any,
    ],
    []
  );
  assert.equal(legacyNoStatusStats.u_a.targetRatioPercent, 50);
  assert.equal(legacyNoStatusStats.u_b.targetRatioPercent, 50);
  // Overpayment rejected
  assert.throws(
    () => dbService.recordVaultSettlement(created.id, { id: 'guest_b', name: 'Bob' }, { toUid: 'guest_a', amountPaise: 30_000 }),
    /exceeds outstanding debt/
  );
  // Idempotent partial settlement
  const s1 = dbService.recordVaultSettlement(created.id, { id: 'guest_b', name: 'Bob' }, { toUid: 'guest_a', amountPaise: 10_000, requestId: 'req_1' });
  const s1Dup = dbService.recordVaultSettlement(created.id, { id: 'guest_b', name: 'Bob' }, { toUid: 'guest_a', amountPaise: 10_000, requestId: 'req_1' });
  assert.equal(s1.id, s1Dup.id);

  // Archive locks mutations
  dbService.archiveVault(created.id, 'guest_a');
  assert.throws(
    () => dbService.recordVaultSettlement(created.id, { id: 'guest_b', name: 'Bob' }, { toUid: 'guest_a', amountPaise: 15_000 }),
    /archived vault/
  );
});

test('Settlement HTTP route enforces verified auth, ignores forged body.fromUid, and rejects outsiders', async () => {
  const app = (await import('../server/serverless.ts')).default;
  const createValidToken = (uid: string) => {
    const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const p = Buffer.from(
      JSON.stringify({
        sub: uid,
        user_id: uid,
        email: `${uid}@example.com`,
        aud: 'test-rules-project',
        iss: 'https://securetoken.google.com/test-rules-project',
        iat: now,
        exp: now + 3600,
      })
    ).toString('base64url');
    return `${h}.${p}.`;
  };
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Invalid bearer token -> 401; unauthenticated non-prod guest fallback -> cannot touch cloud vaults (400 Vault not found in local dbService)
    const badAuth = await fetch(`${baseUrl}/api/joint-vaults/v_fake/settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid.jwt.token' },
      body: JSON.stringify({ toUid: 'u_a', amountPaise: 100 }),
    });
    assert.equal(badAuth.status, 401);

    const noAuth = await fetch(`${baseUrl}/api/joint-vaults/v_fake/settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toUid: 'u_a', amountPaise: 100 }),
    });
    assert.equal(noAuth.status === 401 || noAuth.status === 400, true);

    // 2. Spoofed fromUid in body while authenticated as u_creditor -> forged fromUid ignored
    const tokCred = createValidToken('u_creditor');
    const spoofRes = await fetch(`${baseUrl}/api/joint-vaults/v_fake/settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokCred}` },
      body: JSON.stringify({ fromUid: 'u_debtor', toUid: 'u_creditor', amountPaise: 100 }),
    });
    assert.equal(spoofRes.status, 400); // Self-recipient against auth.userId ('u_creditor')

    // 3. Authenticated outsider -> fails closed (503 when Admin creds absent locally, 403 in Firestore)
    const tokOut = createValidToken('u_outsider');
    const outRes = await fetch(`${baseUrl}/api/joint-vaults/v_fake/settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokOut}` },
      body: JSON.stringify({ toUid: 'u_creditor', amountPaise: 100 }),
    });
    assert.equal(outRes.status >= 400, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Production REST reverseVaultExpense rejects archived vaults & getVaultSummary fails fast on >1000 pages (PAGINATION_TRUNCATED)', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const savedSa = process.env.FIREBASE_SERVICE_ACCOUNT;
  const savedEmu = process.env.FIRESTORE_EMULATOR_HOST;
  const savedFetch = globalThis.fetch;

  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: 'mock-prod-proj',
    client_email: 'mock-sa@mock-prod-proj.iam.gserviceaccount.com',
    private_key: pem,
  });
  delete process.env.FIRESTORE_EMULATOR_HOST;

  const { vaultBackendService } = await import('../server/vaultBackendService.ts');
  let rolledBack = false;
  let memberPagesFetched = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), { status: 200 });
    }
    if (url.includes(':beginTransaction')) {
      return new Response(JSON.stringify({ transaction: 'mock-tx-1' }), { status: 200 });
    }
    if (url.includes(':rollback')) {
      rolledBack = true;
      return new Response(JSON.stringify({}), { status: 200 });
    }
    if (url.includes('/sharedVaults/v_arch_rest?transaction=')) {
      return new Response(
        JSON.stringify({
          name: 'projects/mock-prod-proj/databases/(default)/documents/sharedVaults/v_arch_rest',
          fields: {
            id: { stringValue: 'v_arch_rest' },
            status: { stringValue: 'archived' },
            memberUids: { arrayValue: { values: [{ stringValue: 'u_a' }, { stringValue: 'u_b' }] } },
          },
        }),
        { status: 200 }
      );
    }
    if (url.includes('/sharedVaults/v_huge_rest?')) {
      // Wait: getVaultSummary fetches /sharedVaults/v_huge_rest without query string
    }
    if (url.endsWith('/sharedVaults/v_huge_rest')) {
      return new Response(
        JSON.stringify({
          name: 'projects/mock-prod-proj/databases/(default)/documents/sharedVaults/v_huge_rest',
          fields: {
            id: { stringValue: 'v_huge_rest' },
            status: { stringValue: 'active' },
            memberUids: { arrayValue: { values: [{ stringValue: 'u_a' }] } },
            targetPaise: { integerValue: '10000' },
          },
        }),
        { status: 200 }
      );
    }
    if (url.includes('/sharedVaults/v_huge_rest/members')) {
      memberPagesFetched += 1;
      return new Response(
        JSON.stringify({
          documents: [],
          nextPageToken: `page_${memberPagesFetched + 1}`,
        }),
        { status: 200 }
      );
    }
    if (url.includes('/sharedVaults/v_huge_rest/')) {
      return new Response(JSON.stringify({ documents: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: `Unexpected URL: ${url}` }), { status: 404 });
  }) as typeof fetch;

  try {
    // 1. Production REST reverseVaultExpense must reject archived vault inside transaction & rollback
    await assert.rejects(
      () => vaultBackendService.reverseVaultExpense('v_arch_rest', 'exp_1', { id: 'u_a' }),
      (err: any) => err?.code === 'VAULT_NOT_ACTIVE' && err?.status === 400
    );
    assert.equal(rolledBack, true, 'Transaction must be rolled back on archived vault rejection');

    // 2. getVaultSummary must fail fast with PAGINATION_TRUNCATED at 1,000-page ceiling
    await assert.rejects(
      () => vaultBackendService.getVaultSummary('v_huge_rest', 'u_a'),
      (err: any) => err?.code === 'PAGINATION_TRUNCATED' && err?.status === 500
    );
    assert.equal(memberPagesFetched, 1000);
  } finally {
    globalThis.fetch = savedFetch;
    if (savedSa === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT;
    else process.env.FIREBASE_SERVICE_ACCOUNT = savedSa;
    if (savedEmu !== undefined) process.env.FIRESTORE_EMULATOR_HOST = savedEmu;
  }
});
