import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppProvider } from '../src/context/AppContext.tsx';
import { JointVaultsView } from '../src/components/finance/JointVaultsView.tsx';
import type { VaultActivity, VaultSummary } from '../src/types/vault.ts';

function makeBaseSummary(overrides: Partial<VaultSummary> = {}): VaultSummary {
  const nowIso = '2026-12-30T10:00:00.000Z';
  return {
    vault: {
      id: 'v_ui_1',
      name: 'UI Test Vault',
      description: 'Test',
      currency: 'INR',
      targetPaise: 100_000,
      monthlyTargetPaise: 10_000,
      createdBy: 'u_a',
      memberUids: ['u_a', 'u_b'],
      targetRatio: { u_a: 50, u_b: 50 },
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    members: [
      { uid: 'u_a', email: 'a@example.com', name: 'Alice', role: 'creator', status: 'active', joinedAt: nowIso },
      { uid: 'u_b', email: 'b@example.com', name: 'Bob', role: 'partner', status: 'active', joinedAt: nowIso },
    ],
    totalContributedPaise: 10_000,
    remainingTargetPaise: 90_000,
    progressPercentage: 10,
    memberStats: {
      u_a: { uid: 'u_a', name: 'Alice', totalPaise: 10_000, count: 1, targetRatioPercent: 50, targetSharePaise: 50_000, progressPercent: 20 },
      u_b: { uid: 'u_b', name: 'Bob', totalPaise: 0, count: 0, targetRatioPercent: 50, targetSharePaise: 50_000, progressPercent: 0 },
    },
    settlement: {
      memberA: { uid: 'u_a', name: 'Alice' },
      memberB: { uid: 'u_b', name: 'Bob' },
      totalExpensesPaise: 10_000,
      paidByA: 10_000,
      paidByB: 0,
      shareOfA: 5_000,
      shareOfB: 5_000,
      settledByAtoB: 0,
      settledByBtoA: 0,
      netBalancePaise: 5_000,
      debtorUid: 'u_b',
      debtorName: 'Bob',
      creditorUid: 'u_a',
      creditorName: 'Alice',
      settled: false,
      unresolvedExpenseCount: 0,
      unresolvedExpenseIds: [],
    },
    milestones: [],
    recentActivity: [],
    reversedContributionIds: [],
    reversedExpenseIds: [],
    ...overrides,
  };
}

function renderVaultView(
  summary: VaultSummary,
  tab: 'overview' | 'contributions' | 'expenses' | 'activity',
  extraActivity: VaultActivity[] = []
): string {
  return renderToStaticMarkup(
    React.createElement(
      AppProvider,
      null,
      React.createElement(JointVaultsView, {
        initialVaults: [summary],
        initialTab: tab,
        initialExtraActivity: extraActivity,
        userOverride: { id: 'u_b', name: 'Bob' },
      })
    )
  );
}

test('JointVaultsView UI: Contributions tab renders Reversed badge, line-through, active rows, and historical reversals without activity metadata', () => {
  const summary = makeBaseSummary({
    reversedContributionIds: ['c_hist_rev'],
    recentActivity: [
      {
        id: 'act_c_active',
        vaultId: 'v_ui_1',
        actorUid: 'u_a',
        actorName: 'Alice',
        type: 'contribution_added',
        title: 'Contribution Added',
        description: 'Active Savings Deposit',
        amountPaise: 10_000,
        timestamp: '2026-12-30T11:00:00.000Z',
        metadata: { contributionId: 'c_active_1' },
      },
      {
        id: 'act_c_hist_added',
        vaultId: 'v_ui_1',
        actorUid: 'u_a',
        actorName: 'Alice',
        type: 'contribution_added',
        title: 'Contribution Added',
        description: 'Historical Reversed Deposit',
        amountPaise: 5_000,
        timestamp: '2026-12-30T10:00:00.000Z',
        metadata: { contributionId: 'c_hist_rev' },
      },
      {
        // Legacy reversal event WITHOUT metadata.contributionId
        id: 'act_c_hist_rev_nometa',
        vaultId: 'v_ui_1',
        actorUid: 'u_a',
        actorName: 'Alice',
        type: 'contribution_reversed',
        title: 'Contribution Reversed',
        description: 'Legacy reversal without metadata',
        amountPaise: 5_000,
        timestamp: '2026-12-30T10:05:00.000Z',
      },
    ],
  });

  const html = renderVaultView(summary, 'contributions');
  assert.equal(html.includes('Active Savings Deposit'), true);
  assert.equal(html.includes('Historical Reversed Deposit'), true);
  assert.equal(html.includes('Reversed'), true);
  assert.equal(html.includes('line-through'), true);
  // Active row still has +₹100.00 (not stripped/reversed)
  assert.equal(html.includes('+₹100'), true);
  // Reversed row amount is rendered without + prefix
  assert.equal(html.includes('+₹50'), false);
});

test('JointVaultsView UI: Expenses tab renders Reversed badge, line-through, active rows, pagination deduplication, and equal-timestamp isolation', () => {
  const sameTs = '2026-12-30T10:00:00.000Z';
  const summary = makeBaseSummary({
    reversedExpenseIds: ['e_hist_rev'],
    recentActivity: [
      {
        id: 'act_e_active',
        vaultId: 'v_ui_1',
        actorUid: 'u_a',
        actorName: 'Alice',
        type: 'expense_added',
        title: 'Joint Expense Recorded',
        description: 'Active Grocery Run',
        amountPaise: 12_000,
        timestamp: sameTs,
        metadata: { expenseId: 'e_active_1' },
      },
      {
        id: 'act_e_dup',
        vaultId: 'v_ui_1',
        actorUid: 'u_a',
        actorName: 'Alice',
        type: 'expense_added',
        title: 'Joint Expense Recorded',
        description: 'Older Paginated Expense',
        amountPaise: 7_500,
        timestamp: sameTs,
        metadata: { expenseId: 'e_hist_rev' },
      },
    ],
  });

  // Simulate older page containing duplicate act_e_dup + legacy reversal without metadata
  const extraPage: VaultActivity[] = [
    {
      id: 'act_e_dup',
      vaultId: 'v_ui_1',
      actorUid: 'u_a',
      actorName: 'Alice',
      type: 'expense_added',
      title: 'Joint Expense Recorded',
      description: 'Older Paginated Expense',
      amountPaise: 7_500,
      timestamp: sameTs,
      metadata: { expenseId: 'e_hist_rev' },
    },
    {
      id: 'act_e_rev_old',
      vaultId: 'v_ui_1',
      actorUid: 'u_a',
      actorName: 'Alice',
      type: 'expense_reversed',
      title: 'Expense Reversed',
      description: 'Old Expense Reversal Event',
      amountPaise: 7_500,
      timestamp: '2026-12-30T09:55:00.000Z',
    },
  ];

  const html = renderVaultView(summary, 'expenses', extraPage);
  // Deduplicated: 'Older Paginated Expense' appears exactly once
  const matches = html.match(/Older Paginated Expense/g) || [];
  assert.equal(matches.length, 1);
  // Active row keeps '-' prefix and is not reversed; reversed row has Reversed badge + line-through
  assert.equal(html.includes('-₹120'), true);
  assert.equal(html.includes('-₹75'), false);
  assert.equal(html.includes('Reversed'), true);
  assert.equal(html.includes('line-through'), true);
});

test('JointVaultsView UI: Settlement protection blocks settlement when unresolvedExpenseCount > 0 and restores when 0', () => {
  const blockedSummary = makeBaseSummary({
    settlement: {
      ...makeBaseSummary().settlement!,
      unresolvedExpenseCount: 2,
      unresolvedExpenseIds: ['e_u1', 'e_u2'],
    },
  });

  const blockedHtml = renderVaultView(blockedSummary, 'overview');
  assert.equal(blockedHtml.includes('2 legacy expense(s) require share review (needs_review)'), true);
  assert.equal(blockedHtml.includes('Settlement blocked until share review is resolved'), true);
  assert.equal(blockedHtml.includes('Record Settlement'), false);

  const unblockedSummary = makeBaseSummary();
  const unblockedHtml = renderVaultView(unblockedSummary, 'overview');
  assert.equal(unblockedHtml.includes('Record Settlement'), true);
  assert.equal(unblockedHtml.includes('Settlement blocked until share review is resolved'), false);
});

test('JointVaultsView UI: Departed member is excluded from active breakdown cards (shows 100% target + Invite Partner + Vault Members 1/2) while preserved as LEFT in Members list', () => {
  const nowIso = '2026-12-30T10:00:00.000Z';
  const departedSummary = makeBaseSummary({
    vault: {
      ...makeBaseSummary().vault,
      memberUids: ['u_b'],
      targetRatio: { u_b: 100 },
    },
    members: [
      { uid: 'u_a', email: 'a@example.com', name: 'Alice', role: 'creator', status: 'left', joinedAt: nowIso },
      { uid: 'u_b', email: 'b@example.com', name: 'Bob', role: 'partner', status: 'active', joinedAt: nowIso },
    ],
    memberStats: {
      u_a: { uid: 'u_a', name: 'Alice', totalPaise: 0, count: 0, targetRatioPercent: 0, targetSharePaise: 0, progressPercent: 0 },
      u_b: { uid: 'u_b', name: 'Bob', totalPaise: 0, count: 0, targetRatioPercent: 100, targetSharePaise: 100_000, progressPercent: 0 },
    },
  });

  const html = renderVaultView(departedSummary, 'overview');
  assert.equal(html.includes('100% Target'), true);
  assert.equal(html.includes('50% Target'), false);
  assert.equal(html.includes('Partner Not Joined'), true);
  assert.equal(html.includes('Invite Partner'), true);
  assert.equal(html.includes('Vault Members (1/2)'), true);
  // Historical departed member remains visible in Members list with left status
  assert.equal(html.includes('Alice'), true);
  assert.equal(html.includes('(creator)'), true);
  assert.equal(html.includes('>left<'), true);

  // Two-active-member vault keeps 2/2 and both active breakdown cards without Invite Partner
  const twoActiveHtml = renderVaultView(makeBaseSummary(), 'overview');
  assert.equal(twoActiveHtml.includes('Vault Members (2/2)'), true);
  assert.equal(twoActiveHtml.includes('50% Target'), true);
  assert.equal(twoActiveHtml.includes('Partner Not Joined'), false);
});
