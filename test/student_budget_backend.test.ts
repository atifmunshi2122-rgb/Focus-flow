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

  // 5. Explicit cross-period transfer from Feb -> Jan (₹1,500) debits Feb and credits Jan atomically
  const trfRes = await svc.approveTransfer(ownerA, stuA.id, 'k_trf_1', {
    fromMonthKey: '2027-02',
    toMonthKey: '2027-01',
    amountMinorUnits: 150_000,
    reason: 'Cover extra books',
  });
  assert.equal(trfRes.result.fromPeriod.endingUnspentMinor, 850_000);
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
