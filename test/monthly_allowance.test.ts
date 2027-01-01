import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateDailyBudgetExplicitly,
  appendDepositToLedger,
  buildAllowanceDashboardView,
  buildSmartAllowanceDashboard,
  createEmptyLedger,
  formatINRPaise,
  getKolkataDateString,
  getKolkataMonthKey,
  getPreviousMonthKey,
  reconcileMonthlyRenewal,
  recordSavingsVaultTransaction,
  updateBudgetConfigInLedger,
} from '../src/lib/monthlyAllowanceEngine.ts';
import type { ExpenseTransaction } from '../src/types/index.ts';

function makeExpense(overrides: Partial<ExpenseTransaction>): ExpenseTransaction {
  return {
    id: `exp_${Math.random().toString(36).slice(2, 7)}`,
    userId: 'usr_1',
    billId: null,
    type: 'variable',
    categoryId: 'cat_food',
    amountPaise: 50000,
    date: '2026-11-15',
    description: 'Lunch',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2026-11-15T10:00:00.000Z',
    ...overrides,
  };
}

test('Asia/Kolkata timezone boundary — 2026-11-30T19:00:00Z is already 2026-12-01 IST', () => {
  const utcEvening = new Date('2026-11-30T19:00:00.000Z'); // 00:30 AM IST on Dec 1
  assert.equal(getKolkataDateString(utcEvening), '2026-12-01');
  assert.equal(getKolkataMonthKey(utcEvening), '2026-12');
  assert.equal(getPreviousMonthKey('2026-01'), '2025-12');
});

test('New month starts at ₹0.00 with zero rollover and preserves previous month unused money', () => {
  const novDate = new Date('2026-11-10T10:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', novDate);

  // User adds ₹11,000 in November
  const dep = appendDepositToLedger(ledger, {
    amountPaise: 1100000,
    date: '2026-11-02',
    note: 'November allowance',
    idempotencyKey: 'nov_dep_1',
    now: novDate,
  });
  assert.equal(dep.ok, true);
  ledger = dep.ledger;

  const expenses: ExpenseTransaction[] = [
    makeExpense({ id: 'e1', date: '2026-11-05', amountPaise: 300000, description: 'Mess' }),
    makeExpense({ id: 'e2', date: '2026-11-20', amountPaise: 150000, description: 'Books' }),
    makeExpense({ id: 'e_del', date: '2026-11-21', amountPaise: 999900, deletedAt: '2026-11-22T00:00:00Z' }),
  ];

  // December 1st arrives in IST
  const dec1 = new Date('2026-12-01T06:00:00.000Z');
  const firstRun = reconcileMonthlyRenewal({ ledger, expenses, now: dec1 });
  assert.equal(firstRun.mutated, true);
  assert.deepEqual(firstRun.newlyClosedMonths, ['2026-11']);

  // Second run on same day is idempotent (no duplicate closure)
  const secondRun = reconcileMonthlyRenewal({ ledger: firstRun.ledger, expenses, now: dec1 });
  assert.equal(secondRun.mutated, false);
  assert.deepEqual(secondRun.newlyClosedMonths, []);

  const view = buildAllowanceDashboardView({ ledger: firstRun.ledger, expenses, now: dec1 });
  // Previous month (Nov): 11,000 - 4,500 = 6,500 unused
  assert.equal(view.previousMonth.monthKey, '2026-11');
  assert.equal(view.previousMonth.totalReceivedPaise, 1100000);
  assert.equal(view.previousMonth.totalSpentPaise, 450000);
  assert.equal(view.previousMonth.unusedPaise, 650000);
  assert.equal(formatINRPaise(view.previousMonth.unusedPaise), '₹6,500.00');

  // Current month (Dec): MUST start at ₹0.00 (no rollover!)
  assert.equal(view.currentMonth.monthKey, '2026-12');
  assert.equal(view.currentMonth.totalReceivedPaise, 0);
  assert.equal(view.currentMonth.unusedPaise, 0);
  assert.equal(formatINRPaise(view.currentMonth.unusedPaise), '₹0.00');
});

test('Multi-month gap closes all skipped months accurately and supports multiple deposits per month', () => {
  const augDate = new Date('2026-08-05T10:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', augDate);

  // Two deposits in August
  const d1 = appendDepositToLedger(ledger, {
    amountPaise: 500000,
    date: '2026-08-01',
    note: 'First installment',
    idempotencyKey: 'aug_1',
    now: new Date('2026-08-01T10:00:00.000Z'),
  });
  const d2 = appendDepositToLedger(d1.ledger, {
    amountPaise: 600000,
    date: '2026-08-15',
    note: 'Second installment',
    idempotencyKey: 'aug_2',
    now: new Date('2026-08-15T10:00:00.000Z'),
  });
  // Duplicate idempotency key is rejected
  const dup = appendDepositToLedger(d2.ledger, {
    amountPaise: 600000,
    date: '2026-08-15',
    note: 'Second installment',
    idempotencyKey: 'aug_2',
    now: new Date('2026-08-15T10:05:00.000Z'),
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);
  ledger = d2.ledger;

  // User doesn't open app until December 2026
  const dec5 = new Date('2026-12-05T10:00:00.000Z');
  const rec = reconcileMonthlyRenewal({ ledger, expenses: [], now: dec5 });
  assert.equal(rec.ledger.activeMonthKey, '2026-12');
  assert.deepEqual(rec.newlyClosedMonths, ['2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(rec.ledger.closedMonths['2026-08'].totalReceivedPaise, 1100000);
  assert.equal(rec.ledger.closedMonths['2026-08'].unusedPaise, 1100000);
  assert.equal(rec.ledger.closedMonths['2026-09'].unusedPaise, 0);
});


test('TEST 1–4: ₹6,000 deposit, ₹200/day budget, 30-day coverage, Day 1 (₹130 -> ₹70 saved) & Day 2 (₹180 -> ₹20 saved = ₹90 total)', () => {
  const day1 = new Date('2026-12-01T06:00:00.000Z'); // 11:30 IST Dec 1
  let ledger = createEmptyLedger('usr_1', day1);

  const dep = appendDepositToLedger(ledger, {
    amountPaise: 600000, // ₹6,000
    date: '2026-12-01',
    idempotencyKey: 'dec_dep_6000',
    now: day1,
  });
  assert.equal(dep.ok, true);
  ledger = dep.ledger;

  const cfgRes = updateBudgetConfigInLedger(
    ledger,
    { mode: 'fixed', fixedDailyBudgetPaise: 20000 }, // ₹200/day
    [],
    day1
  );
  assert.equal(cfgRes.ok, true);
  ledger = cfgRes.ledger;

  // TEST 1: Verify 30 days of budget coverage
  const dash1 = buildSmartAllowanceDashboard({ ledger, expenses: [], now: day1 });
  assert.equal(dash1.budgetCoverageDays, 30);
  assert.equal(dash1.todayAllocatedPaise, 20000);
  assert.equal(dash1.reconciliationDiffPaise, 0);

  // TEST 2: Spend ₹130 on Day 1, cross into Day 2 -> ₹70 moves into Savings Vault
  const expensesDay1: ExpenseTransaction[] = [
    makeExpense({ id: 'd1_exp', date: '2026-12-01', amountPaise: 13000 }),
  ];
  const day2 = new Date('2026-12-02T06:00:00.000Z');
  const recDay2 = reconcileMonthlyRenewal({ ledger, expenses: expensesDay1, now: day2 });
  ledger = recDay2.ledger;
  assert.equal(ledger.savingsVault?.balancePaise, 7000); // ₹70

  // TEST 3 & 4: Spend ₹180 on Day 2, cross into Day 3 -> ₹20 moves into Savings Vault -> Total = ₹90
  const expensesDay2: ExpenseTransaction[] = [
    ...expensesDay1,
    makeExpense({ id: 'd2_exp', date: '2026-12-02', amountPaise: 18000 }),
  ];
  const day3 = new Date('2026-12-03T06:00:00.000Z');
  const recDay3 = reconcileMonthlyRenewal({ ledger, expenses: expensesDay2, now: day3 });
  ledger = recDay3.ledger;
  assert.equal(ledger.savingsVault?.balancePaise, 9000); // ₹90

  const dash3 = buildSmartAllowanceDashboard({ ledger, expenses: expensesDay2, now: day3 });
  assert.equal(dash3.savingsVaultBalancePaise, 9000);
  assert.equal(dash3.reconciliationDiffPaise, 0);
});

test('TEST 5 & 6: Overspending ₹250 on ₹200 budget draws ₹50 from unallocated; insufficient balance blocks invalid allocation', () => {
  const day1 = new Date('2026-12-01T06:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', day1);
  ledger = appendDepositToLedger(ledger, {
    amountPaise: 600000,
    date: '2026-12-01',
    idempotencyKey: 'd_6000',
    now: day1,
  }).ledger;
  ledger = updateBudgetConfigInLedger(ledger, { fixedDailyBudgetPaise: 20000 }, [], day1).ledger;

  // TEST 5: Spend ₹250 on Day 1
  const expOverspend = [makeExpense({ id: 'over_1', date: '2026-12-01', amountPaise: 25000 })];
  const dash = buildSmartAllowanceDashboard({ ledger, expenses: expOverspend, now: day1 });
  assert.equal(dash.todayOverspendPaise, 5000); // ₹50 overspend
  assert.equal(dash.todayRemainingPaise, 0);
  assert.equal(dash.todayProjectedSavingsPaise, 0); // never negative savings
  assert.equal(dash.unallocatedMonthlyPaise, 575000); // 6000 - 250 = 5750
  assert.equal(dash.reconciliationDiffPaise, 0);

  // TEST 6: Attempt to allocate ₹7,000 when spendable balance is ₹5,750
  const invalidAlloc = allocateDailyBudgetExplicitly({
    ledger,
    amountPaise: 700000,
    expenses: expOverspend,
    now: day1,
  });
  assert.equal(invalidAlloc.ok, false);
});

test('TEST 7–10: Single daily allocation, month rollover preserves Savings Vault & starts ₹0, idempotent daily processing, and vault withdrawal', () => {
  const dec31 = new Date('2026-12-31T06:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', dec31);
  ledger = appendDepositToLedger(ledger, {
    amountPaise: 100000,
    date: '2026-12-31',
    idempotencyKey: 'dec31_1000',
    now: dec31,
  }).ledger;
  ledger = updateBudgetConfigInLedger(ledger, { fixedDailyBudgetPaise: 20000 }, [], dec31).ledger;

  // TEST 7 & 9: Initial reconcile closes prior month; duplicate daily processing creates allocation once and is idempotent
  const initialRec = reconcileMonthlyRenewal({ ledger, expenses: [], now: dec31 });
  ledger = initialRec.ledger;
  const recSameDay = reconcileMonthlyRenewal({ ledger, expenses: [], now: dec31 });
  assert.equal(recSameDay.mutated, false);
  assert.equal(Object.keys(recSameDay.ledger.dailyAllocations || {}).length, 1);

  // TEST 8: Cross into Jan 1, 2027 (no spending on Dec 31 -> ₹200 sweeps to Savings Vault; Jan starts at ₹0)
  const jan1 = new Date('2027-01-01T06:00:00.000Z');
  const recJan1 = reconcileMonthlyRenewal({ ledger, expenses: [], now: jan1 });
  ledger = recJan1.ledger;
  assert.equal(ledger.savingsVault?.balancePaise, 20000); // ₹200 preserved!
  assert.deepEqual(recJan1.newlyClosedMonths, ['2026-12']);

  // Running again on Jan 1 is idempotent (no duplicate savings sweep)
  const recJan1Again = reconcileMonthlyRenewal({ ledger, expenses: [], now: jan1 });
  assert.equal(recJan1Again.mutated, false);
  assert.equal(recJan1Again.ledger.savingsVault?.balancePaise, 20000);

  const janDash = buildSmartAllowanceDashboard({ ledger, expenses: [], now: jan1 });
  assert.equal(janDash.totalReceivedPaise, 0);
  assert.equal(janDash.spendableMonthlyPaise, 0);
  assert.equal(janDash.savingsVaultBalancePaise, 20000);

  // TEST 10: Withdraw ₹100 from Savings Vault with explicit YES -> Savings = ₹100, Jan spendable = ₹100, equation reconciles
  const wd = recordSavingsVaultTransaction(ledger, {
    type: 'withdrawal',
    amountPaise: 10000,
    date: '2027-01-01',
    creditToMonthlyAllowance: true,
    idempotencyKey: 'wd_1',
    now: jan1,
  });
  assert.equal(wd.ok, true);
  ledger = wd.ledger;

  const janDashAfterWd = buildSmartAllowanceDashboard({ ledger, expenses: [], now: jan1 });
  assert.equal(janDashAfterWd.savingsVaultBalancePaise, 10000);
  assert.equal(janDashAfterWd.spendableMonthlyPaise, 10000);
  assert.equal(janDashAfterWd.reconciliationDiffPaise, 0);

  // Idempotent retry on the same withdrawal -> rejected as duplicate, Monthly Allowance credited only once
  const wdDup = recordSavingsVaultTransaction(ledger, {
    type: 'withdrawal',
    amountPaise: 10000,
    date: '2027-01-01',
    creditToMonthlyAllowance: true,
    idempotencyKey: 'wd_1',
    now: jan1,
  });
  assert.equal(wdDup.ok, false);
  assert.equal(wdDup.duplicate, true);
});

test('Permission-Based Vault Withdrawal: NO (and default omitted) deducts Vault without crediting Monthly Allowance; insufficient balance rejected', () => {
  const jan1 = new Date('2027-01-01T06:00:00.000Z');
  let ledger = createEmptyLedger('usr_perm', jan1);

  // Deposit ₹1,000 to Monthly Allowance and ₹500 to Savings Vault
  const depMa = appendDepositToLedger(ledger, { amountPaise: 100_000, date: '2027-01-01', idempotencyKey: 'dep_ma', now: jan1 });
  assert.equal(depMa.ok, true);
  ledger = depMa.ledger;

  const depVault = recordSavingsVaultTransaction(ledger, {
    type: 'manual_deposit',
    amountPaise: 50_000,
    date: '2027-01-01',
    idempotencyKey: 'dep_v',
    now: jan1,
  });
  assert.equal(depVault.ok, true);
  ledger = depVault.ledger;

  // Withdraw ₹100 choosing NO (creditToMonthlyAllowance: false) -> Vault ₹400, Monthly Allowance stays ₹1,000
  const wdNo = recordSavingsVaultTransaction(ledger, {
    type: 'withdrawal',
    amountPaise: 10_000,
    date: '2027-01-01',
    creditToMonthlyAllowance: false,
    idempotencyKey: 'wd_no_1',
    now: jan1,
  });
  assert.equal(wdNo.ok, true);
  assert.equal(wdNo.transaction?.creditToMonthlyAllowance, false);
  ledger = wdNo.ledger;

  const dashAfterNo = buildSmartAllowanceDashboard({ ledger, expenses: [], now: jan1 });
  assert.equal(dashAfterNo.savingsVaultBalancePaise, 40_000);
  assert.equal(dashAfterNo.spendableMonthlyPaise, 100_000);
  assert.equal(dashAfterNo.reconciliationDiffPaise, 0);

  // Omitting creditToMonthlyAllowance MUST also default to false (never auto-credit)
  const wdDefault = recordSavingsVaultTransaction(ledger, {
    type: 'withdrawal',
    amountPaise: 10_000,
    date: '2027-01-01',
    idempotencyKey: 'wd_def_1',
    now: jan1,
  });
  assert.equal(wdDefault.ok, true);
  assert.equal(wdDefault.transaction?.creditToMonthlyAllowance, false);
  ledger = wdDefault.ledger;

  const dashAfterDef = buildSmartAllowanceDashboard({ ledger, expenses: [], now: jan1 });
  assert.equal(dashAfterDef.savingsVaultBalancePaise, 30_000);
  assert.equal(dashAfterDef.spendableMonthlyPaise, 100_000);
  assert.equal(dashAfterDef.reconciliationDiffPaise, 0);

  // Insufficient Vault balance (₹500 > ₹300) -> rejected safely
  const wdOver = recordSavingsVaultTransaction(ledger, {
    type: 'withdrawal',
    amountPaise: 50_000,
    date: '2027-01-01',
    creditToMonthlyAllowance: true,
    idempotencyKey: 'wd_over',
    now: jan1,
  });
  assert.equal(wdOver.ok, false);
  assert.equal(wdOver.ledger.savingsVault?.balancePaise, 30_000);
});

test('Audit regressions: rejects invalid calendar date 2026-02-31 and blocks empty-note 15s duplicate deposit', () => {
  const now = new Date('2026-02-10T10:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', now);

  const badDate = appendDepositToLedger(ledger, {
    amountPaise: 50000,
    date: '2026-02-31',
    now,
  });
  assert.equal(badDate.ok, false);

  const firstEmptyNote = appendDepositToLedger(ledger, {
    amountPaise: 50000,
    date: '2026-02-10',
    note: '',
    now,
  });
  assert.equal(firstEmptyNote.ok, true);
  ledger = firstEmptyNote.ledger;

  const secondEmptyNote = appendDepositToLedger(ledger, {
    amountPaise: 50000,
    date: '2026-02-10',
    note: '',
    now: new Date(now.getTime() + 5000),
  });
  assert.equal(secondEmptyNote.ok, false);
  assert.equal(secondEmptyNote.duplicate, true);
});

test('Fixed/Subscription Room Rent ₹2,500 deducts from monthly pool without exceeding ₹200 daily limit', () => {
  const day1 = new Date('2026-12-01T06:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', day1);
  ledger = appendDepositToLedger(ledger, {
    amountPaise: 600000, // ₹6,000
    date: '2026-12-01',
    idempotencyKey: 'dec_rent_6000',
    now: day1,
  }).ledger;
  ledger = updateBudgetConfigInLedger(ledger, { fixedDailyBudgetPaise: 20000 }, [], day1).ledger;

  // User pays Room Rent ₹2,500 (fixed/subscription) + ₹130 lunch (variable)
  const expenses: ExpenseTransaction[] = [
    makeExpense({
      id: 'rent_1',
      type: 'fixed',
      billId: 'bill_rent',
      date: '2026-12-01',
      amountPaise: 250000,
      description: 'Room Rent',
    }),
    makeExpense({
      id: 'lunch_1',
      type: 'variable',
      billId: null,
      date: '2026-12-01',
      amountPaise: 13000,
      description: 'Lunch',
    }),
  ];

  const dash = buildSmartAllowanceDashboard({ ledger, expenses, now: day1 });
  assert.equal(dash.todayFixedSpentPaise, 250000);
  assert.equal(dash.todaySpentPaise, 13000); // Daily limit only counts ₹130 variable spend!
  assert.equal(dash.todayOverspendPaise, 0);
  assert.equal(dash.todayRemainingPaise, 7000); // ₹70 left for today
  assert.equal(dash.totalSpentPaise, 263000); // Monthly total still counts full ₹2,630
  assert.equal(dash.spendableMonthlyPaise, 337000); // ₹6,000 - ₹2,630 = ₹3,370 left
  assert.equal(dash.reconciliationDiffPaise, 0);
});

test('Overspending Edge Cases 1–10: Smart Auto Adjust (₹198.28), Next Day multi-day carryover (₹500 on ₹200), Fixed mode, insufficient funds, last day, mode switch, mid-month deposit, late edit/delete, and idempotent day transition', () => {
  // Edge Case 1 & 3: Spend ₹250 with ₹200 daily budget in Smart Auto Adjust (default) on 30-day Nov
  const nov1 = new Date('2026-11-01T06:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', nov1);
  ledger = appendDepositToLedger(ledger, {
    amountPaise: 600000, // ₹6,000
    date: '2026-11-01',
    idempotencyKey: 'nov_6000',
    now: nov1,
  }).ledger;
  ledger = updateBudgetConfigInLedger(ledger, { fixedDailyBudgetPaise: 20000 }, [], nov1).ledger;

  const exp250 = [makeExpense({ id: 'ov_250', date: '2026-11-01', amountPaise: 25000 })];
  const dashSmart = buildSmartAllowanceDashboard({ ledger, expenses: exp250, now: nov1 });
  assert.equal(dashSmart.overspendingMode, 'smart_auto_adjust');
  assert.equal(dashSmart.todayOverspendPaise, 5000);
  assert.equal(dashSmart.unallocatedMonthlyPaise, 575000);
  assert.equal(dashSmart.daysRemainingAfterToday, 29);
  assert.equal(dashSmart.adjustedDailyRecommendationPaise, 19828); // ₹5,750 / 29 = ₹198.28
  assert.equal(dashSmart.reconciliationDiffPaise, 0);

  // Edge Case 2: Spend ₹500 with ₹200 daily budget in Next Day Adjustment -> multi-day carryover (Day 2 = ₹0, Day 3 = ₹100)
  let ledgerB = createEmptyLedger('usr_2', nov1);
  ledgerB = appendDepositToLedger(ledgerB, {
    amountPaise: 600000,
    date: '2026-11-01',
    idempotencyKey: 'nov_b_6000',
    now: nov1,
  }).ledger;
  ledgerB = updateBudgetConfigInLedger(
    ledgerB,
    { fixedDailyBudgetPaise: 20000, overspendingMode: 'next_day_adjustment' },
    [],
    nov1
  ).ledger;

  const exp500 = [makeExpense({ id: 'ov_500', date: '2026-11-01', amountPaise: 50000 })];
  const nov2 = new Date('2026-11-02T06:00:00.000Z');
  ledgerB = reconcileMonthlyRenewal({ ledger: ledgerB, expenses: exp500, now: nov2 }).ledger;
  // Day 1 overspend = ₹300. Day 2 deducts ₹200 -> allocated ₹0, remaining carryover = ₹100
  assert.equal(ledgerB.dailyAllocations?.['2026-11-02']?.allocatedPaise, 0);
  assert.equal(ledgerB.dailyAllocations?.['2026-11-02']?.overspendCarryoverDeductedPaise, 20000);

  // Edge Case 10: Re-running Day 2 reconciliation is idempotent (no double deduction)
  const nov2Again = reconcileMonthlyRenewal({ ledger: ledgerB, expenses: exp500, now: nov2 });
  assert.equal(nov2Again.mutated, false);

  const nov3 = new Date('2026-11-03T06:00:00.000Z');
  ledgerB = reconcileMonthlyRenewal({ ledger: ledgerB, expenses: exp500, now: nov3 }).ledger;
  // Day 3 deducts remaining ₹100 -> allocated ₹100!
  assert.equal(ledgerB.dailyAllocations?.['2026-11-03']?.allocatedPaise, 10000);
  assert.equal(ledgerB.dailyAllocations?.['2026-11-03']?.overspendCarryoverDeductedPaise, 10000);

  // Edge Case 4: Overspend when monthly money is insufficient -> negative unallocated warning, savings untouched
  const expHuge = [makeExpense({ id: 'ov_huge', date: '2026-11-01', amountPaise: 700000 })];
  const dashInsuff = buildSmartAllowanceDashboard({ ledger, expenses: expHuge, now: nov1 });
  assert.equal(dashInsuff.unallocatedMonthlyPaise, -100000);
  assert.equal(dashInsuff.savingsVaultBalancePaise, 0);
  assert.equal(dashInsuff.warnings.some((w) => w.id === 'insufficient_unallocated'), true);

  // Edge Case 5: Overspend on last day of month -> daysRemainingAfterToday === 0, no division by zero
  const nov30 = new Date('2026-11-30T06:00:00.000Z');
  const dashLastDay = buildSmartAllowanceDashboard({ ledger, expenses: exp250, now: nov30 });
  assert.equal(dashLastDay.daysRemainingAfterToday, 0);
  assert.equal(dashLastDay.adjustedDailyRecommendationPaise, 0);

  // Edge Case 6 & 7: Switch to Fixed mode mid-month & add more allowance after overspending
  ledger = updateBudgetConfigInLedger(
    ledger,
    { overspendingMode: 'fixed_daily_budget' },
    exp250,
    nov1
  ).ledger;
  ledger = appendDepositToLedger(ledger, {
    amountPaise: 100000, // +₹1,000
    date: '2026-11-01',
    idempotencyKey: 'nov_topup',
    now: nov1,
  }).ledger;
  const dashTopup = buildSmartAllowanceDashboard({ ledger, expenses: exp250, now: nov1 });
  assert.equal(dashTopup.overspendingMode, 'fixed_daily_budget');
  assert.equal(dashTopup.adjustedDailyRecommendationPaise, 20000); // remains fixed ₹200
  assert.equal(dashTopup.unallocatedMonthlyPaise, 675000); // 5750 + 1000
  assert.equal(dashTopup.reconciliationDiffPaise, 0);

  // Edge Case 8 & 9: Late expense entry / edit / deletion on closed Day 1 adjusts Savings Vault cleanly
  let ledgerLate = createEmptyLedger('usr_3', nov1);
  ledgerLate = appendDepositToLedger(ledgerLate, {
    amountPaise: 600000,
    date: '2026-11-01',
    idempotencyKey: 'nov_late',
    now: nov1,
  }).ledger;
  ledgerLate = updateBudgetConfigInLedger(ledgerLate, { fixedDailyBudgetPaise: 20000 }, [], nov1).ledger;
  // Day 1 spent ₹100 -> Day 2 sweeps ₹100 to Savings Vault
  const day1Exp = [makeExpense({ id: 'e_d1', date: '2026-11-01', amountPaise: 10000 })];
  ledgerLate = reconcileMonthlyRenewal({ ledger: ledgerLate, expenses: day1Exp, now: nov2 }).ledger;
  assert.equal(ledgerLate.savingsVault?.balancePaise, 10000);

  // User later adds a ₹50 expense dated Nov 1 -> Day 1 savings adjusts from ₹100 to ₹50
  const day1ExpEdited = [
    ...day1Exp,
    makeExpense({ id: 'e_d1_late', date: '2026-11-01', amountPaise: 5000 }),
  ];
  ledgerLate = reconcileMonthlyRenewal({ ledger: ledgerLate, expenses: day1ExpEdited, now: nov2 }).ledger;
  assert.equal(ledgerLate.savingsVault?.balancePaise, 5000);
  const dashLate = buildSmartAllowanceDashboard({ ledger: ledgerLate, expenses: day1ExpEdited, now: nov2 });
  assert.equal(dashLate.reconciliationDiffPaise, 0);
});
