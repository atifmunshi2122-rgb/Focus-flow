import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import { StudentBudgetRepository } from '../server/repositories/studentBudgetRepository.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator not detected (run via firebase emulators:exec --only firestore)'
  : false;

test(
  'Firestore Emulator Concurrency (1): ₹5,000 balance / ₹3,000 reserve with concurrent ₹1,500 & ₹1,000 expenses allows exactly one and leaves no partial writes',
  { skip: skipReason },
  async () => {
    const svc = new StudentBudgetService(new StudentBudgetRepository());
    const uid = `sb_conc_1_${Date.now()}`;
    const stu = (
      await svc.createProfile(uid, 'conc_p1', {
        displayName: 'Concurrency Student 1',
        currencyCode: 'INR',
        timezone: 'Asia/Kolkata',
      })
    ).result;

    await svc.recordReceipt(uid, stu.id, 'conc_rcpt_1', {
      receivedAmountMinor: 500_000, // ₹5,000
      currencyCode: 'INR',
      receivedDate: '2027-01-01',
      coverageStartMonth: '2027-01',
      coverageMonths: 1,
      allocationMode: 'equal',
    });
    await svc.setEmergencyReserve(uid, stu.id, 300_000); // ₹3,000 reserve

    // Launch two concurrent spending requests: ₹1,500 and ₹1,000
    const [resA, resB] = await Promise.allSettled([
      svc.recordExpense(uid, stu.id, '2027-01', 'conc_exp_a', {
        amountMinorUnits: 150_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Concurrent A',
        date: '2027-01-05',
      }),
      svc.recordExpense(uid, stu.id, '2027-01', 'conc_exp_b', {
        amountMinorUnits: 100_000,
        currencyCode: 'INR',
        categoryName: 'Books',
        description: 'Concurrent B',
        date: '2027-01-05',
      }),
    ]);

    const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
    const rejected = [resA, resB].filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal((rejected[0].reason as any)?.code, 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED');

    const report = await svc.getStudentReport(uid, stu.id);
    const activeExpenses = report.expenses.filter((e) => !e.reversedAt);
    assert.equal(activeExpenses.length, 1);
    assert.ok(
      report.summary.totalRemainingMoneyMinor === 350_000 ||
        report.summary.totalRemainingMoneyMinor === 400_000
    );
    assert.ok(report.summary.totalRemainingMoneyMinor >= 300_000);
    const jan = report.periods.find((p) => p.monthKey === '2027-01')!;
    assert.equal(jan.expensesTotalMinor, activeExpenses[0].amountMinorUnits);
  }
);

test(
  'Firestore Emulator Concurrency (2): Identical idempotencyKey concurrent requests, cross-user isolation, and mixed create+update/commitment/recurring reserve races',
  { skip: skipReason },
  async () => {
    const svc = new StudentBudgetService(new StudentBudgetRepository());
    const ts = Date.now();
    const uid1 = `sb_conc_u1_${ts}`;
    const uid2 = `sb_conc_u2_${ts}`;

    const [stu1, stu2] = await Promise.all([
      svc.createProfile(uid1, 'c_u1', { displayName: 'User 1', currencyCode: 'INR', timezone: 'Asia/Kolkata' }).then((r) => r.result),
      svc.createProfile(uid2, 'c_u2', { displayName: 'User 2', currencyCode: 'INR', timezone: 'Asia/Kolkata' }).then((r) => r.result),
    ]);

    await Promise.all([
      svc.recordReceipt(uid1, stu1.id, 'rcpt_u1', {
        receivedAmountMinor: 500_000,
        currencyCode: 'INR',
        receivedDate: '2027-01-01',
        coverageStartMonth: '2027-01',
        coverageMonths: 1,
        allocationMode: 'equal',
      }),
      svc.recordReceipt(uid2, stu2.id, 'rcpt_u2', {
        receivedAmountMinor: 500_000,
        currencyCode: 'INR',
        receivedDate: '2027-01-01',
        coverageStartMonth: '2027-01',
        coverageMonths: 1,
        allocationMode: 'equal',
      }),
    ]);

    await Promise.all([
      svc.setEmergencyReserve(uid1, stu1.id, 300_000),
      svc.setEmergencyReserve(uid2, stu2.id, 300_000),
    ]);

    // 1. Two identical concurrent expense requests with same idempotencyKey + simultaneous different user
    const [dup1, dup2, otherUserRes] = await Promise.all([
      svc.recordExpense(uid1, stu1.id, '2027-01', 'same_key_1', {
        amountMinorUnits: 50_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Idempotent Lunch',
        date: '2027-01-02',
      }),
      svc.recordExpense(uid1, stu1.id, '2027-01', 'same_key_1', {
        amountMinorUnits: 50_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Idempotent Lunch',
        date: '2027-01-02',
      }),
      svc.recordExpense(uid2, stu2.id, '2027-01', 'other_u_key_1', {
        amountMinorUnits: 150_000,
        currencyCode: 'INR',
        categoryName: 'Books',
        description: 'User 2 Books',
        date: '2027-01-02',
      }),
    ]);
    assert.equal(dup1.result.expense.id, dup2.result.expense.id);
    assert.equal(otherUserRes.result.expense.amountMinorUnits, 150_000);

    // uid1 now has ₹4,500 remaining (₹3,000 reserve -> ₹1,500 headroom).
    // 2. Concurrent create (₹1,000) and update increase (₹500 -> ₹1,500, delta ₹1,000) -> only ONE can succeed!
    const [createRace, updateRace] = await Promise.allSettled([
      svc.recordExpense(uid1, stu1.id, '2027-01', 'race_create_1', {
        amountMinorUnits: 100_000,
        currencyCode: 'INR',
        categoryName: 'Travel',
        description: 'Bus',
        date: '2027-01-03',
      }),
      svc.updateExpense(uid1, stu1.id, dup1.result.expense.id, {
        amountMinorUnits: 150_000, // +₹1,000 delta
      }),
    ]);
    assert.equal([createRace, updateRace].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([createRace, updateRace].filter((r) => r.status === 'rejected').length, 1);

    const repAfterMix = await svc.getStudentReport(uid1, stu1.id);
    assert.equal(repAfterMix.summary.totalRemainingMoneyMinor, 350_000); // ₹3,500 remaining

    // 3. Concurrent fixed commitment (₹400) and recurring confirmation (₹400) -> ₹500 headroom -> only ONE succeeds, rejected one stays unpaid/unconfirmed!
    const [cmt, rule] = await Promise.all([
      svc.createFixedCommitment(uid1, stu1.id, 'cmt_race', {
        title: 'Lab Fee',
        categoryName: 'College',
        amountMinor: 40_000,
        currencyCode: 'INR',
        kind: 'one_time',
        dueDate: '2027-01-10',
      }).then((r) => r.result),
      svc.createRecurringRule(uid1, stu1.id, 'rule_race', {
        title: 'Wi-Fi',
        categoryName: 'Utilities',
        amountMinor: 40_000,
        currencyCode: 'INR',
        frequency: 'monthly',
        startDate: '2027-01-10',
      }).then((r) => r.result),
    ]);

    const [payCmtRes, confRecRes] = await Promise.allSettled([
      svc.payFixedCommitment(uid1, stu1.id, cmt.id, 'pay_cmt_race', { paidDate: '2027-01-10' }),
      svc.confirmRecurringExpense(uid1, stu1.id, rule.id, 'conf_rec_race', { dueDate: '2027-01-10' }),
    ]);
    assert.equal([payCmtRes, confRecRes].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([payCmtRes, confRecRes].filter((r) => r.status === 'rejected').length, 1);

    const repFinal = await svc.getStudentReport(uid1, stu1.id);
    assert.equal(repFinal.summary.totalRemainingMoneyMinor, 310_000); // ₹3,100 >= ₹3,000 reserve
    if (payCmtRes.status === 'rejected') {
      const unpaidCmt = repFinal.commitments.find((c) => c.id === cmt.id)!;
      assert.equal(unpaidCmt.status, 'unpaid');
      assert.equal(unpaidCmt.paidExpenseId ?? null, null);
    } else {
      const unconfRule = repFinal.recurringRules.find((r) => r.id === rule.id)!;
      assert.equal(unconfRule.lastConfirmedDueDate ?? null, null);
    }
  }
);

test(
  'Firestore Emulator Savings & Reserve (3): External withdrawal reduces spendable cash in reserve check, period transfers, and archived profile savings block',
  { skip: skipReason },
  async () => {
    const svc = new StudentBudgetService(new StudentBudgetRepository());
    const uid = `sb_sav_emu_${Date.now()}`;
    const stu = (
      await svc.createProfile(uid, 'sav_p1', {
        displayName: 'Savings Student',
        currencyCode: 'INR',
        timezone: 'Asia/Kolkata',
      })
    ).result;

    await svc.recordReceipt(uid, stu.id, 'sav_rcpt_1', {
      receivedAmountMinor: 500_000, // ₹5,000
      currencyCode: 'INR',
      receivedDate: '2027-01-01',
      coverageStartMonth: '2027-01',
      coverageMonths: 2,
      allocationMode: 'equal',
    });
    await svc.setEmergencyReserve(uid, stu.id, 300_000); // ₹3,000 reserve

    // Deposit ₹1,500 into savings goal from 2027-01
    const goal = (
      await svc.createSavingsGoal(uid, stu.id, 'sav_goal_1', {
        name: 'Emergency Laptop',
        targetAmountMinor: 300_000,
        currencyCode: 'INR',
      })
    ).result;

    await svc.recordSavingsMovement(uid, stu.id, 'sav_dep_1', {
      periodId: '2027-01',
      goalId: goal.id,
      type: 'deposit',
      amountMinorUnits: 150_000,
      date: '2027-01-02',
      note: 'Save',
    });

    // External withdrawal (not credited back to Monthly Allowance) of ₹1,500 -> cash left in budget is ₹3,500
    await svc.recordSavingsMovement(uid, stu.id, 'sav_wdr_ext', {
      goalId: goal.id,
      type: 'withdrawal',
      creditToMonthlyAllowance: false,
      amountMinorUnits: 150_000,
      date: '2027-01-03',
      note: 'External withdrawal',
    });

    // Attempting ₹1,000 expense now leaves ₹2,500 (< ₹3,000 reserve) -> MUST be blocked!
    await assert.rejects(
      () =>
        svc.recordExpense(uid, stu.id, '2027-01', 'exp_after_ext_wdr', {
          amountMinorUnits: 100_000,
          currencyCode: 'INR',
          categoryName: 'Food',
          description: 'Should block',
          date: '2027-01-04',
        }),
      (e: any) => e.code === 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED'
    );

    // Period transfer between 2027-01 and 2027-02 succeeds
    await svc.approveTransfer(uid, stu.id, 'xfer_1', {
      fromMonthKey: '2027-01',
      toMonthKey: '2027-02',
      amountMinorUnits: 50_000,
      reason: 'Rebalance',
    });

    // Archive profile -> savings movement blocked with PROFILE_ARCHIVED
    await svc.archiveProfile(uid, stu.id);
    await assert.rejects(
      () =>
        svc.recordSavingsMovement(uid, stu.id, 'sav_arch_blk', {
          periodId: '2027-01',
          type: 'deposit',
          amountMinorUnits: 10_000,
          date: '2027-01-05',
          note: 'Should fail',
        }),
      (e: any) => e.code === 'PROFILE_ARCHIVED'
    );
  }
);
