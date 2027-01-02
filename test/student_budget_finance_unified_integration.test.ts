import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedFinanceLedger,
  computeAllTimeLiquidBalancePaise,
  computeUnifiedFinanceSummary,
  type StudentBudgetReportSlice,
} from '../src/lib/unifiedFinanceLedger.ts';
import { computeSpendingInsights } from '../src/lib/financeIntelligence.ts';
import { computeCashflowRunway, computeNoSpendSummary } from '../src/lib/noSpendAndRunwayEngine.ts';
import type { ExpenseCategory, ExpenseTransaction, IncomeTransaction } from '../src/types/index.ts';
import type {
  FundingReceipt,
  RecurringExpenseRule,
  StudentExpense,
  StudentFixedCommitment,
} from '../src/types/studentBudget.ts';

const CATEGORIES: ExpenseCategory[] = [
  { id: 'cat_food', userId: 'u1', name: 'Food', color: '#10b981', icon: 'utensils', type: 'variable' },
  { id: 'cat_tuition', userId: 'u1', name: 'Tuition', color: '#3b82f6', icon: 'book', type: 'fixed' },
];

function makeStudentSlice(overrides?: Partial<StudentBudgetReportSlice>): StudentBudgetReportSlice {
  return {
    student: {
      id: 'stu_1',
      ownerUid: 'u1',
      displayName: 'Aarav',
      currencyCode: 'INR',
      status: 'active',
    },
    receipts: [],
    expenses: [],
    commitments: [],
    recurringRules: [],
    savingsMovements: [],
    ...overrides,
  };
}

function makeStudentExpense(overrides?: Partial<StudentExpense>): StudentExpense {
  return {
    id: 'se_1',
    studentId: 'stu_1',
    ownerUid: 'u1',
    periodId: '2027-01',
    date: '2027-01-10',
    amountMinorUnits: 50000, // ₹500
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Campus Cafeteria',
    paymentMethod: 'upi_bank',
    expenseKind: 'variable',
    sourceModule: 'student_budget',
    idempotencyKey: 'idem_se_1',
    createdAt: '2027-01-10T10:00:00.000Z',
    updatedAt: '2027-01-10T10:00:00.000Z',
    reversedAt: null,
    reversalReason: null,
    ...overrides,
  };
}

test('Scenario 1 & 2: Student Budget ₹500 expense projects to Finance OS once and deduplicates Monthly Allowance sync', () => {
  const maOriginal: ExpenseTransaction = {
    id: 'ma_1',
    userId: 'u1',
    billId: null,
    type: 'variable',
    transactionKind: 'expense',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 30000,
    date: '2027-01-09',
    description: 'Synced Coffee',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-01-09T08:00:00.000Z',
  };

  const maSyncedCopy = makeStudentExpense({
    id: 'se_ma_copy',
    date: '2027-01-09',
    amountMinorUnits: 30000,
    description: 'Synced Coffee',
    sourceModule: 'monthly_allowance',
    externalSourceId: 'ma_exp:ma_1',
  });

  const sbExpense = makeStudentExpense({ id: 'se_sb_500', amountMinorUnits: 50000 });

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [maOriginal],
    financeIncomes: [],
    studentReports: [makeStudentSlice({ expenses: [maSyncedCopy, sbExpense] })],
    targetCurrency: 'INR',
  });

  assert.equal(ledger.expenses.length, 2);
  assert.equal(ledger.integrationMeta.deduplicatedMaCount, 1);
  assert.equal(ledger.integrationMeta.studentBudgetExpensesIncluded, 1);

  const summary = computeUnifiedFinanceSummary({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    bills: ledger.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-01-01',
    customEnd: '2027-01-31',
  });

  assert.equal(summary.ordinarySpendingPaise, 80000); // ₹300 + ₹500 (not ₹1,100)
  assert.equal(summary.categoryBreakdown[0]?.amountPaise, 80000);

  const noSpend = computeNoSpendSummary(ledger.expenses, '2027-01-10');
  const todayNoSpend = noSpend.days.find((d) => d.date === '2027-01-10');
  assert.equal(todayNoSpend?.variableSpendPaise, 50000);

  const insights = computeSpendingInsights({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    settings: null,
    todayStr: '2027-01-10',
  });
  assert.equal(insights.thisMonthExpensesPaise, 80000);
});

test('Scenario 2b: Deleted Monthly Allowance expense is never resurrected from stale Student Budget sync copy', () => {
  const maDeleted: ExpenseTransaction = {
    id: 'ma_del',
    userId: 'u1',
    billId: null,
    type: 'variable',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 40000,
    date: '2027-01-10',
    description: 'Deleted in MA',
    paymentMethod: 'upi_bank',
    notes: '',
    deletedAt: '2027-01-10T12:00:00.000Z',
    createdAt: '2027-01-10T08:00:00.000Z',
  };

  const staleCopy = makeStudentExpense({
    id: 'se_stale',
    sourceModule: 'monthly_allowance',
    externalSourceId: 'ma_exp:ma_del',
    amountMinorUnits: 40000,
  });

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [maDeleted],
    financeIncomes: [],
    studentReports: [makeStudentSlice({ expenses: [staleCopy] })],
  });

  assert.equal(ledger.expenses.length, 0);
  assert.equal(ledger.integrationMeta.deduplicatedMaCount, 1);
});

test('Scenario 3 & 4: Editing ₹500 -> ₹700 updates totals once; reversing removes financial impact', () => {
  const edited = makeStudentExpense({ id: 'se_1', amountMinorUnits: 70000, syncRevision: 2 });
  const ledgerEdited = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [],
    studentReports: [makeStudentSlice({ expenses: [edited] })],
  });
  assert.equal(ledgerEdited.expenses.length, 1);
  assert.equal(ledgerEdited.expenses[0].amountPaise, 70000);
  assert.equal(ledgerEdited.expenses[0].sourceRevision, 2);

  const reversed = makeStudentExpense({
    id: 'se_1',
    amountMinorUnits: 70000,
    reversedAt: '2027-01-10T15:00:00.000Z',
    reversalReason: 'User reversed',
  });
  const ledgerReversed = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [],
    studentReports: [makeStudentSlice({ expenses: [reversed] })],
  });
  assert.equal(ledgerReversed.expenses.length, 0);
});

test('Scenario 5, 6, 7 & 10: Funding receipt + one-time fee + loan classification preserve exact accounting', () => {
  const receipt: FundingReceipt = {
    id: 'rcpt_1',
    studentId: 'stu_1',
    ownerUid: 'u1',
    receivedAmountMinor: 10000000, // ₹1,00,000
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Parents',
    oneTimeExpensesMinor: 3000000, // ₹30,000 college fee
    oneTimeItems: [
      { categoryName: 'Tuition', amountMinor: 3000000, description: 'Semester fee' },
    ],
    availableBudgetMinor: 7000000,
    unallocatedAmountMinor: 0,
    allocations: [],
    idempotencyKey: 'idem_rcpt_1',
    createdAt: '2027-01-01T00:00:00.000Z',
    reversedAt: null,
  };

  const borrowed: ExpenseTransaction = {
    id: 'loan_b1',
    userId: 'u1',
    billId: null,
    type: 'variable',
    transactionKind: 'money_borrowed',
    categoryId: 'loan',
    categoryName: 'Loan',
    amountPaise: 100000, // ₹1,000 borrowed
    date: '2027-01-05',
    description: 'Borrow Money',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-01-05T00:00:00.000Z',
  };

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [borrowed],
    financeIncomes: [],
    studentReports: [makeStudentSlice({ receipts: [receipt] })],
  });

  const summary = computeUnifiedFinanceSummary({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    bills: ledger.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-01-01',
    customEnd: '2027-01-31',
  });

  assert.equal(summary.totalIncomePaise, 10000000);
  assert.equal(summary.ordinarySpendingPaise, 3000000); // ₹30,000 fee only; ₹1,000 borrow excluded
  assert.equal(summary.loanSummary?.totalBorrowedPrincipalPaise, 100000);
  assert.equal(summary.remainingBalancePaise, 7100000); // ₹1,00,000 + ₹1,000 - ₹30,000
});

test('Scenario 8: Unpaid fixed commitments & active recurring rules appear in forecast bills; paid commitments are not double-counted', () => {
  const unpaidCommitment: StudentFixedCommitment = {
    id: 'cmt_unpaid',
    studentId: 'stu_1',
    ownerUid: 'u1',
    title: 'Hostel Rent',
    categoryName: 'Housing',
    amountMinor: 800000,
    currencyCode: 'INR',
    kind: 'one_time',
    dueDate: '2027-01-20',
    status: 'unpaid',
    paidExpenseId: null,
    paidDate: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
  const paidCommitment: StudentFixedCommitment = {
    ...unpaidCommitment,
    id: 'cmt_paid',
    title: 'Library Fee',
    amountMinor: 100000,
    status: 'paid',
    paidExpenseId: 'se_paid_1',
    paidDate: '2027-01-05',
  };
  const paidExpense = makeStudentExpense({
    id: 'se_paid_1',
    amountMinorUnits: 100000,
    expenseKind: 'fixed_commitment',
    description: 'Library Fee',
  });
  const activeRule: RecurringExpenseRule = {
    id: 'rec_1',
    studentId: 'stu_1',
    ownerUid: 'u1',
    title: 'Wi-Fi',
    categoryName: 'Utilities',
    amountMinor: 50000,
    currencyCode: 'INR',
    frequency: 'monthly',
    startDate: '2027-01-01',
    nextDueDate: '2027-02-01',
    status: 'active',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [],
    studentReports: [
      makeStudentSlice({
        expenses: [paidExpense],
        commitments: [unpaidCommitment, paidCommitment],
        recurringRules: [activeRule],
      }),
    ],
  });

  assert.equal(ledger.expenses.length, 1);
  assert.equal(ledger.bills.length, 2); // only unpaid commitment + active recurring rule
  const runway = computeCashflowRunway({
    availableBalancePaise: 2000000,
    expenses: ledger.expenses,
    bills: ledger.bills,
    subscriptions: [],
    todayStr: '2027-01-10',
  });
  assert.equal(runway.upcomingBillsPaise, 850000);
});

test('Scenario 9 & 12: Multi-currency profile isolation and custom reporting-window transitions', () => {
  const usdSlice = makeStudentSlice({
    student: {
      id: 'stu_usd',
      ownerUid: 'u1',
      displayName: 'US Semester',
      currencyCode: 'USD',
      status: 'active',
    },
    expenses: [makeStudentExpense({ id: 'se_usd', studentId: 'stu_usd', currencyCode: 'USD', amountMinorUnits: 5000 })],
  });
  const jan31Expense = makeStudentExpense({ id: 'se_jan31', date: '2027-01-31', amountMinorUnits: 25000 });
  const feb01Expense = makeStudentExpense({ id: 'se_feb01', date: '2027-02-01', amountMinorUnits: 35000 });

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [],
    studentReports: [usdSlice, makeStudentSlice({ expenses: [jan31Expense, feb01Expense] })],
    targetCurrency: 'INR',
  });

  assert.deepEqual(ledger.integrationMeta.excludedMultiCurrencyProfiles, ['US Semester (USD)']);
  assert.equal(ledger.expenses.length, 2);

  const janSummary = computeUnifiedFinanceSummary({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    bills: ledger.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-01-01',
    customEnd: '2027-01-31',
  });
  const febSummary = computeUnifiedFinanceSummary({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    bills: ledger.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-02-01',
    customEnd: '2027-02-28',
  });

  assert.equal(janSummary.ordinarySpendingPaise, 25000);
  assert.equal(febSummary.ordinarySpendingPaise, 35000);
});

test('Scenario 13: Funding receipt canonical deduplication and potential duplicate inflow detection', () => {
  const linkedIncome: IncomeTransaction = {
    id: 'inc_parent_1',
    userId: 'u1',
    source: 'Parents',
    amountPaise: 5000000,
    date: '2027-01-01',
    category: 'Student Funding',
    notes: '',
    createdAt: '2027-01-01T00:00:00.000Z',
    sourceModule: 'student_budget',
    sourceRecordId: 'rcpt_linked',
  };

  const linkedReceipt: FundingReceipt = {
    id: 'rcpt_linked',
    studentId: 'stu_1',
    ownerUid: 'u1',
    receivedAmountMinor: 5000000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Parents',
    oneTimeExpensesMinor: 0,
    oneTimeItems: [],
    availableBudgetMinor: 5000000,
    unallocatedAmountMinor: 0,
    allocations: [],
    idempotencyKey: 'idem_linked',
    createdAt: '2027-01-01T00:00:00.000Z',
    reversedAt: null,
  };

  const manualMatchingIncome: IncomeTransaction = {
    id: 'inc_manual_1',
    userId: 'u1',
    source: 'Scholarship',
    amountPaise: 2000000,
    date: '2027-01-02',
    category: 'Scholarship',
    notes: '',
    createdAt: '2027-01-02T00:00:00.000Z',
  };

  const separateReceipt: FundingReceipt = {
    ...linkedReceipt,
    id: 'rcpt_separate',
    receivedAmountMinor: 2000000,
    receivedDate: '2027-01-02',
    sourceLabel: 'Scholarship',
    idempotencyKey: 'idem_sep',
  };

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [linkedIncome, manualMatchingIncome],
    studentReports: [makeStudentSlice({ receipts: [linkedReceipt, separateReceipt] })],
  });

  assert.equal(ledger.integrationMeta.deduplicatedReceiptCount, 1);
  assert.equal(ledger.integrationMeta.potentialDuplicateReceiptsCount, 1);
  assert.equal(ledger.incomes.length, 3); // linkedIncome + manualMatchingIncome + separateReceipt (not 4)
});

test('Scenario 14: Deduplicated funding receipt still projects non-zero one-time college fee', () => {
  const linkedIncome: IncomeTransaction = {
    id: 'inc_fee_parent',
    userId: 'u1',
    source: 'Parents',
    amountPaise: 5000000, // ₹50,000
    date: '2027-01-01',
    category: 'Student Funding',
    notes: '',
    createdAt: '2027-01-01T00:00:00.000Z',
    sourceModule: 'student_budget',
    sourceRecordId: 'rcpt_with_fee',
  };

  const receiptWithFee: FundingReceipt = {
    id: 'rcpt_with_fee',
    studentId: 'stu_1',
    ownerUid: 'u1',
    receivedAmountMinor: 5000000, // ₹50,000
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Parents',
    oneTimeExpensesMinor: 2000000, // ₹20,000 college fee
    oneTimeItems: [
      { categoryName: 'Tuition', amountMinor: 2000000, description: 'College Fee' },
    ],
    availableBudgetMinor: 3000000,
    unallocatedAmountMinor: 0,
    allocations: [],
    idempotencyKey: 'idem_rcpt_fee',
    createdAt: '2027-01-01T00:00:00.000Z',
    reversedAt: null,
  };

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [linkedIncome],
    studentReports: [makeStudentSlice({ receipts: [receiptWithFee] })],
  });

  assert.equal(ledger.integrationMeta.deduplicatedReceiptCount, 1);
  assert.equal(ledger.incomes.length, 1); // income not duplicated
  assert.equal(ledger.expenses.length, 1); // ₹20,000 college fee still projected!
  assert.equal(ledger.expenses[0].amountPaise, 2000000);
});

test('Scenario 15: All-time liquid balance is filter-independent and runway excludes bills >30 days out', () => {
  const janIncome: IncomeTransaction = {
    id: 'inc_jan',
    userId: 'u1',
    source: 'Allowance',
    amountPaise: 2000000, // ₹20,000
    date: '2027-01-01',
    category: 'Allowance',
    notes: '',
    createdAt: '2027-01-01T00:00:00.000Z',
  };
  const febIncome: IncomeTransaction = {
    id: 'inc_feb',
    userId: 'u1',
    source: 'Bonus',
    amountPaise: 200000, // ₹2,000
    date: '2027-02-10',
    category: 'Bonus',
    notes: '',
    createdAt: '2027-02-10T00:00:00.000Z',
  };
  const febExpense: ExpenseTransaction = {
    id: 'exp_feb',
    userId: 'u1',
    billId: null,
    type: 'variable',
    transactionKind: 'expense',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 100000, // ₹1,000
    date: '2027-02-10',
    description: 'Lunch',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-02-10T00:00:00.000Z',
  };

  const allTimeBalance = computeAllTimeLiquidBalancePaise([febExpense], [janIncome, febIncome]);
  assert.equal(allTimeBalance, 2100000); // ₹21,000 regardless of Today vs This Month filter

  const todaySummary = computeUnifiedFinanceSummary({
    expenses: [febExpense],
    incomes: [janIncome, febIncome],
    bills: [],
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-02-10',
    customEnd: '2027-02-10',
  });
  assert.equal(todaySummary.remainingBalancePaise, 100000); // period net is ₹1,000, not ₹21,000

  const nearBill = {
    id: 'b_near',
    userId: 'u1',
    recurringExpenseId: null,
    name: 'Feb Rent',
    amountPaise: 500000,
    categoryId: 'housing',
    dueDate: '2027-02-20',
    status: 'UNPAID' as const,
    paymentDate: null,
    notes: '',
    periodKey: '2027-02',
    createdAt: '2027-02-01T00:00:00.000Z',
    updatedAt: '2027-02-01T00:00:00.000Z',
  };
  const farBill = {
    ...nearBill,
    id: 'b_far',
    name: 'Aug Tuition',
    amountPaise: 1500000,
    dueDate: '2027-08-15',
    periodKey: '2027-08',
  };

  const runway = computeCashflowRunway({
    availableBalancePaise: allTimeBalance,
    expenses: [febExpense],
    bills: [nearBill, farBill],
    subscriptions: [],
    todayStr: '2027-02-10',
  });
  assert.equal(runway.upcomingBillsPaise, 500000); // only nearBill within 30 days
});
