import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVaultSummary,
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
