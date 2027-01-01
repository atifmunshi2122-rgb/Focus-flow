import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import { StudentBudgetApiError } from '../server/validators/studentBudgetValidators.ts';

test('Student Budget Service: quarterly Student A, monthly Student B, idempotency, transfers, savings & UID isolation', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const ownerA = 'owner_uid_1';
  const ownerB = 'owner_uid_2';

  // 1. Create Student A (quarterly ₹10,000/mo) and Student B (monthly ₹8,000/mo)
  const stuA = (
    await svc.createProfile(ownerA, 'k_stu_a', {
      displayName: 'Student A',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;
  const stuB = (
    await svc.createProfile(ownerA, 'k_stu_b', {
      displayName: 'Student B',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  await svc.createPlan(ownerA, stuA.id, 'k_pln_a', {
    cadence: 'quarterly',
    coverageMonths: 3,
    plannedMonthlyAmountMinor: 1_000_000,
    currencyCode: 'INR',
    effectiveFromMonth: '2027-01',
    expectedNextReceiptDate: '2027-04-01',
    allocationMode: 'equal',
  });
  await svc.createPlan(ownerA, stuB.id, 'k_pln_b', {
    cadence: 'monthly',
    coverageMonths: 1,
    plannedMonthlyAmountMinor: 800_000,
    currencyCode: 'INR',
    effectiveFromMonth: '2027-01',
    expectedNextReceiptDate: '2027-02-01',
    allocationMode: 'equal',
  });

  // 2. Student A receives ₹30,000 covering Jan-Mar; duplicate retry returns same receipt without double-crediting
  const rcpt1 = await svc.recordReceipt(ownerA, stuA.id, 'k_rcpt_a1', {
    receivedAmountMinor: 3_000_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  const rcptReplay = await svc.recordReceipt(ownerA, stuA.id, 'k_rcpt_a1', {
    receivedAmountMinor: 3_000_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(rcptReplay.replayed, true);
  assert.equal(rcptReplay.result.id, rcpt1.result.id);

  // Same idempotency key with different payload -> 409 IDEMPOTENCY_CONFLICT
  await assert.rejects(
    () =>
      svc.recordReceipt(ownerA, stuA.id, 'k_rcpt_a1', {
        receivedAmountMinor: 2_500_000,
        currencyCode: 'INR',
        receivedDate: '2027-01-01',
        coverageStartMonth: '2027-01',
        coverageMonths: 3,
        allocationMode: 'equal',
      }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'IDEMPOTENCY_CONFLICT'
  );

  // 3. Student A spends ₹7,000 in Jan -> ₹3,000 unspent, ₹20,000 protected in Feb+Mar
  await svc.recordExpense(ownerA, stuA.id, '2027-01', 'k_exp_a1', {
    date: '2027-01-12',
    amountMinorUnits: 700_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'January groceries',
  });

  const repA = await svc.getStudentReport(ownerA, stuA.id);
  const janA = repA.periods.find((p) => p.monthKey === '2027-01')!;
  const febA = repA.periods.find((p) => p.monthKey === '2027-02')!;
  assert.equal(janA.fundedAllocationMinor, 1_000_000);
  assert.equal(janA.expensesTotalMinor, 700_000);
  assert.equal(janA.endingUnspentMinor, 300_000);
  assert.equal(febA.fundedAllocationMinor, 1_000_000);
  assert.equal(repA.summary.savingsBalanceMinor, 0); // Unspent is NOT automatic savings

  // 4. Explicit savings deposit of ₹2,000 from Jan + withdrawal guard
  const savRes = await svc.recordSavingsMovement(ownerA, stuA.id, 'k_sav_1', {
    periodId: '2027-01',
    type: 'deposit',
    amountMinorUnits: 200_000,
    date: '2027-01-30',
    note: 'Save part of Jan unspent',
  });
  assert.equal(savRes.result.savingsBalanceMinor, 200_000);
  await assert.rejects(
    () =>
      svc.recordSavingsMovement(ownerA, stuA.id, 'k_sav_overdraw', {
        type: 'withdrawal',
        amountMinorUnits: 500_000,
        date: '2027-01-31',
        note: 'Too much',
      }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'INSUFFICIENT_SAVINGS_BALANCE'
  );

  // 5. Explicit cross-period transfer from Feb -> Jan (₹1,500) debits Feb and credits Jan atomically;
  // Jan's unspent (₹2,500) also auto-carries forward to Feb => Feb unspent = ₹8,500 + ₹2,500 = ₹11,000
  const trfRes = await svc.approveTransfer(ownerA, stuA.id, 'k_trf_1', {
    fromMonthKey: '2027-02',
    toMonthKey: '2027-01',
    amountMinorUnits: 150_000,
    reason: 'Cover extra books',
  });
  assert.equal(trfRes.result.fromPeriod.beginningCarryForwardMinor, 250_000);
  assert.equal(trfRes.result.fromPeriod.endingUnspentMinor, 1_100_000);
  assert.equal(trfRes.result.toPeriod.approvedTransfersInMinor, 150_000);

  // 6. Student B remains completely isolated (0 received until actual receipt)
  const repB = await svc.getStudentReport(ownerA, stuB.id);
  assert.equal(repB.summary.totalReceivedMinor, 0);
  assert.equal(repB.expenses.length, 0);

  // 7. Cross-owner access returns 404
  await assert.rejects(
    () => svc.getProfileSummary(ownerB, stuA.id),
    (err: unknown) => err instanceof StudentBudgetApiError && err.status === 404
  );
});

test('Student Budget Service: one-time fee deduction, auto carry-forward, expense edit/reversal recalculation & additional receipt', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_auto_cf';

  const stu = (
    await svc.createProfile(owner, 'k_cf_stu', {
      displayName: 'Auto CF Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  // Receive ₹99,200 with College fee ₹75,200 across 3 months -> ₹8,000/mo
  const rcpt = (
    await svc.recordReceipt(owner, stu.id, 'k_cf_rcpt1', {
      receivedAmountMinor: 9_920_000,
      oneTimeExpensesMinor: 7_520_000,
      oneTimeItems: [{ categoryName: 'College fee', description: 'College fee', amountMinor: 7_520_000 }],
      currencyCode: 'INR',
      receivedDate: '2027-01-01',
      coverageStartMonth: '2027-01',
      coverageMonths: 3,
      allocationMode: 'equal',
      sourceLabel: 'Family',
    })
  ).result;
  assert.equal(rcpt.oneTimeExpensesMinor, 7_520_000);
  assert.equal(rcpt.availableBudgetMinor, 2_400_000);

  // Month 1 spend ₹6,000 -> Month 2 carry-forward ₹2,000 (available ₹10,000)
  const exp1 = (
    await svc.recordExpense(owner, stu.id, '2027-01', 'k_cf_exp1', {
      date: '2027-01-10',
      amountMinorUnits: 600_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Month 1 food',
    })
  ).result.expense;

  // Month 2 spend ₹7,000 -> Month 3 carry-forward ₹3,000 (available ₹11,000)
  const exp2 = (
    await svc.recordExpense(owner, stu.id, '2027-02', 'k_cf_exp2', {
      date: '2027-02-10',
      amountMinorUnits: 700_000,
      currencyCode: 'INR',
      categoryName: 'Books',
      description: 'Month 2 books',
    })
  ).result.expense;

  let rep = await svc.getStudentReport(owner, stu.id);
  const m1 = rep.periods.find((p) => p.monthKey === '2027-01')!;
  const m2 = rep.periods.find((p) => p.monthKey === '2027-02')!;
  const m3 = rep.periods.find((p) => p.monthKey === '2027-03')!;
  assert.equal(m1.endingUnspentMinor, 200_000);
  assert.equal(m2.beginningCarryForwardMinor, 200_000);
  assert.equal(m2.endingUnspentMinor, 300_000);
  assert.equal(m3.beginningCarryForwardMinor, 300_000);
  assert.equal(m3.endingUnspentMinor, 1_100_000);
  assert.equal(rep.summary.reconciliationDiffMinor, 0);

  // Edit Month 1 expense from ₹6,000 -> ₹5,000 => M1 +₹1,000, M2 carry ₹3,000 / unspent ₹4,000, M3 carry ₹4,000
  await svc.updateExpense(owner, stu.id, exp1.id, { amountMinorUnits: 500_000 });
  rep = await svc.getStudentReport(owner, stu.id);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-01')!.endingUnspentMinor, 300_000);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-02')!.beginningCarryForwardMinor, 300_000);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-02')!.endingUnspentMinor, 400_000);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-03')!.beginningCarryForwardMinor, 400_000);
  assert.equal(rep.summary.reconciliationDiffMinor, 0);

  // Reverse Month 2 expense => M2 unspent ₹11,000, M3 carry ₹11,000
  await svc.reverseExpense(owner, stu.id, exp2.id, 'Refunded');
  rep = await svc.getStudentReport(owner, stu.id);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-02')!.endingUnspentMinor, 1_100_000);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-03')!.beginningCarryForwardMinor, 1_100_000);

  // Additional receipt ₹10,000 across Mar + Apr preserves historical expenses & adds ₹5,000 each
  await svc.recordReceipt(owner, stu.id, 'k_cf_rcpt2', {
    receivedAmountMinor: 1_000_000,
    currencyCode: 'INR',
    receivedDate: '2027-03-01',
    coverageStartMonth: '2027-03',
    coverageMonths: 2,
    allocationMode: 'equal',
    sourceLabel: 'Scholarship',
  });
  rep = await svc.getStudentReport(owner, stu.id);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-03')!.fundedAllocationMinor, 1_300_000);
  assert.equal(rep.periods.find((p) => p.monthKey === '2027-04')!.fundedAllocationMinor, 500_000);
  assert.equal(rep.summary.reconciliationDiffMinor, 0);
});

test('Student Budget Service: recurring idempotency, savings goals, and emergency reserve guard', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_adv';

  const stu = (
    await svc.createProfile(owner, 'k_adv_stu', {
      displayName: 'Advanced Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  await svc.recordReceipt(owner, stu.id, 'k_adv_rcpt', {
    receivedAmountMinor: 2_400_000, // ₹24,000
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });

  // Set Emergency Reserve = ₹20,000 (so spendable before reserve confirmation = ₹4,000)
  await svc.setEmergencyReserve(owner, stu.id, 2_000_000);

  // Recurring Wi-Fi ₹1,000/mo
  const rec = (
    await svc.createRecurringRule(owner, stu.id, 'k_adv_rec', {
      title: 'Wi-Fi',
      categoryName: 'Utilities',
      amountMinor: 100_000,
      currencyCode: 'INR',
      frequency: 'monthly',
      startDate: '2027-01-05',
    })
  ).result;

  // Confirm once -> advances nextDueDate to 2027-02-05
  const conf1 = (await svc.confirmRecurringExpense(owner, stu.id, rec.id, 'k_conf_1', { dueDate: '2027-01-05' })).result;
  assert.equal(conf1.rule.nextDueDate, '2027-02-05');

  // Replay with same key -> idempotent
  const confReplay = await svc.confirmRecurringExpense(owner, stu.id, rec.id, 'k_conf_1', { dueDate: '2027-01-05' });
  assert.equal(confReplay.replayed, true);

  // Attempting to confirm stale 2027-01-05 again with new key -> rejected
  await assert.rejects(
    () => svc.confirmRecurringExpense(owner, stu.id, rec.id, 'k_conf_dup', { dueDate: '2027-01-05' }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'STALE_RECURRING_DUE_DATE'
  );

  // Emergency reserve guard blocks ₹5,000 expense without explicit confirmation
  await assert.rejects(
    () =>
      svc.recordExpense(owner, stu.id, '2027-01', 'k_exp_res_block', {
        date: '2027-01-10',
        amountMinorUnits: 500_000,
        currencyCode: 'INR',
        categoryName: 'Medical',
        description: 'Clinic',
      }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED'
  );

  // Confirming with useEmergencyReserve=true succeeds and marks expense
  const emExp = (
    await svc.recordExpense(owner, stu.id, '2027-01', 'k_exp_res_ok', {
      date: '2027-01-10',
      amountMinorUnits: 500_000,
      currencyCode: 'INR',
      categoryName: 'Medical',
      description: 'Clinic',
      useEmergencyReserve: true,
    })
  ).result.expense;
  assert.equal(emExp.isEmergencyUse, true);

  // Savings Goal: Emergency laptop fund (₹5,000) + ₹2,000 contribution
  const goal = (
    await svc.createSavingsGoal(owner, stu.id, 'k_gol_1', {
      name: 'Emergency laptop fund',
      targetAmountMinor: 500_000,
      currencyCode: 'INR',
    })
  ).result;
  await svc.recordSavingsMovement(owner, stu.id, 'k_sav_gol_1', {
    periodId: '2027-01',
    goalId: goal.id,
    type: 'deposit',
    amountMinorUnits: 200_000,
    date: '2027-01-15',
    note: 'Laptop fund deposit',
  });

  const rep = await svc.getStudentReport(owner, stu.id);
  const updatedGoal = rep.savingsGoals.find((g) => g.id === goal.id)!;
  assert.equal(updatedGoal.currentSavedMinor, 200_000);
  assert.equal(rep.summary.savingsBalanceMinor, 200_000);
  assert.equal(rep.summary.reconciliationDiffMinor, 0);
});

test('Phase 1 — closePeriod carry-forward does not lose or double-count carry-forward and keeps reconciliation at 0', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_close_cf';

  const stu = (
    await svc.createProfile(owner, 'k_close_stu', {
      displayName: 'Close Period Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  // Receive ₹24,000 for 3 months -> ₹8,000/month
  await svc.recordReceipt(owner, stu.id, 'k_close_rcpt', {
    receivedAmountMinor: 2_400_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });

  // Month 1 spends ₹6,000 -> ₹2,000 unspent
  await svc.recordExpense(owner, stu.id, '2027-01', 'k_close_exp1', {
    date: '2027-01-12',
    amountMinorUnits: 600_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'January meals',
  });

  // Close Month 1 with carryForwardUnspent = true
  const closed = await svc.closePeriod(owner, stu.id, '2027-01', true);
  assert.equal(closed.reconciliationDiffMinor, 0);
  assert.equal(closed.closedPeriod.endingUnspentMinor, 200_000);
  assert.equal(closed.nextMonthPeriod?.beginningCarryForwardMinor, 200_000);

  // Repeated close on already-closed period is rejected
  await assert.rejects(
    () => svc.closePeriod(owner, stu.id, '2027-01', true),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'PERIOD_CLOSED'
  );

  // Reload periods & report repeatedly -> Month 2 keeps ₹2,000 carry-forward (₹10,000 total) and diff = 0
  for (let i = 0; i < 2; i++) {
    const periods = await svc.listPeriods(owner, stu.id);
    const m1 = periods.find((p) => p.monthKey === '2027-01')!;
    const m2 = periods.find((p) => p.monthKey === '2027-02')!;
    assert.equal(m1.endingUnspentMinor, 200_000);
    assert.equal(m2.beginningCarryForwardMinor, 200_000);
    assert.equal(m2.endingUnspentMinor, 1_000_000);

    const rep = await svc.getStudentReport(owner, stu.id);
    assert.equal(rep.summary.reconciliationDiffMinor, 0);
  }

  // Closing Month 2 with carryForwardUnspent = false locks Month 2 and sets Month 3 carry-forward to 0
  await svc.closePeriod(owner, stu.id, '2027-02', false);
  const periodsAfterNoCf = await svc.listPeriods(owner, stu.id);
  assert.equal(periodsAfterNoCf.find((p) => p.monthKey === '2027-03')!.beginningCarryForwardMinor, 0);
});

test('Phase 2–3 — Fixed commitments (unpaid -> paid once), Mode A/B switching, and safe duration reallocation', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_plan_full';

  const stu = (
    await svc.createProfile(owner, 'k_p_stu', {
      displayName: 'My Plan',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      budgetMode: 'full_balance',
      planningDurationMonths: 3,
      planningStartMonth: '2027-01',
    })
  ).result;

  await svc.recordReceipt(owner, stu.id, 'k_p_rcpt', {
    receivedAmountMinor: 10_000_000, // ₹1,00,000
    oneTimeExpensesMinor: 3_000_000, // ₹30,000 college fee
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });

  // Add unpaid Hostel commitment ₹10,000
  const cmt = (
    await svc.createFixedCommitment(owner, stu.id, 'k_p_cmt', {
      title: 'Hostel Fee',
      categoryName: 'Hostel & Rent',
      amountMinor: 1_000_000,
      currencyCode: 'INR',
      kind: 'one_time',
      dueDate: '2027-01-15',
    })
  ).result;

  let rep = await svc.getStudentReport(owner, stu.id);
  assert.equal(rep.planningMetrics.unpaidCommitmentsMinor, 1_000_000);
  assert.equal(rep.planningMetrics.availableDiscretionaryMinor, 6_000_000);
  assert.equal(rep.summary.totalRegularExpensesMinor, 0);

  // Pay commitment once -> moves from unpaidCommitments to paid expense; cannot be paid twice
  await svc.payFixedCommitment(owner, stu.id, cmt.id, 'k_p_pay', { paidDate: '2027-01-15' });
  await assert.rejects(
    () => svc.payFixedCommitment(owner, stu.id, cmt.id, 'k_p_pay_dup', { paidDate: '2027-01-15' }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'COMMITMENT_ALREADY_PAID'
  );

  // Deleting a paid commitment is blocked
  await assert.rejects(
    () => svc.deleteFixedCommitment(owner, stu.id, cmt.id),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'COMMITMENT_ALREADY_PAID'
  );

  // Switch Mode A -> Mode B and reallocate across 4 months from 2027-01 without losing/duplicating ₹70,000 funded
  await svc.setBudgetMode(owner, stu.id, { budgetMode: 'monthly_allocation', planningDurationMonths: 4 });
  const reallocated = await svc.reallocatePlanDuration(owner, stu.id, {
    coverageMonths: 4,
    startMonth: '2027-01',
  });
  assert.equal(
    reallocated.reduce((s, p) => s + p.fundedAllocationMinor, 0),
    7_000_000
  );

  rep = await svc.getStudentReport(owner, stu.id);
  assert.equal(rep.planningMetrics.budgetMode, 'monthly_allocation');
  assert.equal(rep.planningMetrics.unpaidCommitmentsMinor, 0);
  assert.equal(rep.summary.totalRegularExpensesMinor, 1_000_000);
  assert.equal(rep.summary.reconciliationDiffMinor, 0);
});
