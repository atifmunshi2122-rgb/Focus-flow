import type {
  Bill,
  CurrencyCode,
  ExpenseCategory,
  ExpenseTransaction,
  FinanceSummaryData,
  IncomeTransaction,
  SavingsGoal,
  SubscriptionPlan,
} from '../types/index.ts';
import type {
  FundingReceipt,
  RecurringExpenseRule,
  SavingsMovement,
  StudentExpense,
  StudentFixedCommitment,
  StudentProfile,
} from '../types/studentBudget.ts';
import {
  DEFAULT_TIMEZONE,
  getEndOfWeek,
  getStartOfWeek,
  getTodayDateString,
} from './dateTime.ts';
import {
  computePeriodFinancialBreakdown,
  getOrdinarySpendingPaise,
} from './loanClassificationEngine.ts';

export interface StudentBudgetReportSlice {
  student: Pick<StudentProfile, 'id' | 'ownerUid' | 'displayName' | 'currencyCode' | 'status'>;
  receipts: readonly FundingReceipt[];
  expenses: readonly StudentExpense[];
  commitments?: readonly StudentFixedCommitment[];
  recurringRules?: readonly RecurringExpenseRule[];
  savingsMovements?: readonly SavingsMovement[];
}

export interface UnifiedFinanceLedgerInput {
  financeExpenses: readonly ExpenseTransaction[];
  financeIncomes: readonly IncomeTransaction[];
  financeBills?: readonly Bill[];
  studentReports: readonly StudentBudgetReportSlice[];
  targetCurrency?: CurrencyCode;
}

export interface UnifiedFinanceLedgerResult {
  expenses: ExpenseTransaction[];
  incomes: IncomeTransaction[];
  bills: Bill[];
  integrationMeta: {
    sourceHealth: 'complete' | 'partial' | 'stale' | 'failed';
    financeExpensesHealth?: 'live' | 'stale' | 'failed';
    financeIncomesHealth?: 'live' | 'stale' | 'failed';
    financeBillsHealth?: 'live' | 'stale' | 'failed';
    studentBudgetHealth?: 'complete' | 'partial' | 'failed';
    failedStudentProfiles: string[];
    studentBudgetLoadError?: string;
    studentBudgetExpensesIncluded: number;
    studentBudgetReceiptsIncluded: number;
    deduplicatedMaCount: number;
    deduplicatedReceiptCount: number;
    potentialDuplicateReceiptsCount: number;
    excludedMultiCurrencyProfiles: string[];
  };
}

export function computeAllTimeLiquidBalancePaise(
  expenses: readonly ExpenseTransaction[],
  incomes: readonly IncomeTransaction[]
): number {
  const activeExpenses = expenses.filter((e) => !e.deletedAt);
  const activeIncomes = incomes.filter((i) => !i.deletedAt);
  return computePeriodFinancialBreakdown(activeExpenses, activeIncomes).netCashBalancePaise;
}

/**
 * Pure read-model builder that combines Finance OS records and Student Budget
 * records into a single deduplicated, integer-minor-unit ledger without mutating
 * or duplicating persisted records.
 */
export function buildUnifiedFinanceLedger(
  input: UnifiedFinanceLedgerInput
): UnifiedFinanceLedgerResult {
  const targetCurrency: CurrencyCode = input.targetCurrency || 'INR';

  const financeExpensesById = new Map<string, ExpenseTransaction>();
  const deletedFinanceExpenseIds = new Set<string>();
  const unifiedExpenses: ExpenseTransaction[] = [];

  for (const exp of input.financeExpenses) {
    if (exp.deletedAt) {
      deletedFinanceExpenseIds.add(exp.id);
      continue;
    }
    financeExpensesById.set(exp.id, exp);
    unifiedExpenses.push({
      ...exp,
      sourceModule: exp.sourceModule || 'finance_os',
      sourceRecordId: exp.sourceRecordId || exp.id,
    });
  }

  const financeIncomeById = new Map<string, IncomeTransaction>();
  const financeIncomeSourceIds = new Set<string>();
  const deletedFinanceIncomeIds = new Set<string>();
  const unifiedIncomes: IncomeTransaction[] = [];
  for (const inc of input.financeIncomes) {
    if (inc.deletedAt) {
      deletedFinanceIncomeIds.add(inc.id);
      continue;
    }
    financeIncomeById.set(inc.id, inc);
    if (inc.sourceModule === 'student_budget' && inc.sourceRecordId) {
      financeIncomeSourceIds.add(inc.sourceRecordId);
    }
    unifiedIncomes.push({
      ...inc,
      sourceModule: inc.sourceModule || 'finance_os',
      sourceRecordId: inc.sourceRecordId || inc.id,
    });
  }

  const unifiedBills: Bill[] = (input.financeBills || []).filter((b) => !b.deletedAt);

  let studentBudgetExpensesIncluded = 0;
  let studentBudgetReceiptsIncluded = 0;
  let deduplicatedMaCount = 0;
  let deduplicatedReceiptCount = 0;
  let potentialDuplicateReceiptsCount = 0;
  const excludedMultiCurrencyProfiles: string[] = [];

  const seenStudentExpenseIds = new Set<string>();
  const seenStudentReceiptIds = new Set<string>();

  for (const slice of input.studentReports) {
    if (slice.student.currencyCode !== targetCurrency) {
      excludedMultiCurrencyProfiles.push(
        `${slice.student.displayName} (${slice.student.currencyCode})`
      );
      continue;
    }

    // 1. Student Budget Expenses (variable, recurring-confirmed, fixed-commitment-paid)
    for (const se of slice.expenses) {
      if (se.reversedAt) continue;
      if (seenStudentExpenseIds.has(se.id)) continue;

      if (se.sourceModule === 'monthly_allowance' && se.externalSourceId?.startsWith('ma_exp:')) {
        const origId = se.externalSourceId.slice('ma_exp:'.length);
        if (financeExpensesById.has(origId) || deletedFinanceExpenseIds.has(origId)) {
          deduplicatedMaCount += 1;
          continue;
        }
      }

      seenStudentExpenseIds.add(se.id);
      studentBudgetExpensesIncluded += 1;
      unifiedExpenses.push({
        id: `sb_exp_${se.id}`,
        userId: se.ownerUid,
        billId: null,
        type:
          se.expenseKind === 'fixed_commitment' || se.expenseKind === 'recurring'
            ? 'fixed'
            : 'variable',
        transactionKind: 'expense',
        categoryId: se.categoryId || se.categoryName || 'cat_other',
        categoryName: se.categoryName || 'General',
        amountPaise: se.amountMinorUnits,
        date: se.date,
        description: se.description,
        paymentMethod: se.paymentMethod || 'upi_bank',
        notes: se.notes || `Student Budget (${slice.student.displayName})`,
        createdAt: se.createdAt,
        sourceModule: 'student_budget',
        sourceRecordId: se.id,
        sourceStudentId: se.studentId,
        sourceRevision: se.syncRevision ?? 1,
      });
    }

    // 2. Funding Receipts -> Cash inflows (IncomeTransaction) + One-Time Expenses (e.g. college fees)
    for (const rcpt of slice.receipts) {
      if (rcpt.reversedAt) continue;
      if (seenStudentReceiptIds.has(rcpt.id)) continue;

      const extIncId = (rcpt as { externalSourceId?: string }).externalSourceId?.startsWith('fo_inc:')
        ? (rcpt as { externalSourceId?: string }).externalSourceId!.slice('fo_inc:'.length)
        : null;
      const isDuplicateReceiptIncome =
        financeIncomeById.has(`sb_rcpt_${rcpt.id}`) ||
        financeIncomeSourceIds.has(rcpt.id) ||
        Boolean(extIncId && (financeIncomeById.has(extIncId) || deletedFinanceIncomeIds.has(extIncId)));

      if (isDuplicateReceiptIncome) {
        deduplicatedReceiptCount += 1;
      } else {
        // Informational check: flag if a manual Finance OS income matches exact date + amount + source label
        const rcptLabel = (rcpt.sourceLabel || '').trim().toLowerCase();
        if (
          rcptLabel &&
          unifiedIncomes.some(
            (inc) =>
              inc.sourceModule === 'finance_os' &&
              inc.date === rcpt.receivedDate &&
              inc.amountPaise === rcpt.receivedAmountMinor &&
              inc.source.trim().toLowerCase() === rcptLabel
          )
        ) {
          potentialDuplicateReceiptsCount += 1;
        }

        studentBudgetReceiptsIncluded += 1;
        unifiedIncomes.push({
          id: `sb_rcpt_${rcpt.id}`,
          userId: rcpt.ownerUid,
          source: `${rcpt.sourceLabel} (${slice.student.displayName})`,
          amountPaise: rcpt.receivedAmountMinor,
          date: rcpt.receivedDate,
          category: 'Student Funding',
          notes: rcpt.note || `Student Budget receipt (${rcpt.coverageMonths}m)`,
          createdAt: rcpt.createdAt,
          sourceModule: 'student_budget',
          sourceRecordId: rcpt.id,
          sourceStudentId: rcpt.studentId,
        });
      }

      seenStudentReceiptIds.add(rcpt.id);

      const items: Array<{ key: string; categoryName: string; amountMinor: number; notes?: string }> =
        rcpt.oneTimeItems && rcpt.oneTimeItems.length > 0
          ? rcpt.oneTimeItems.map((it, idx) => ({
              key: String(idx),
              categoryName: it.categoryName,
              amountMinor: it.amountMinor,
              notes: it.description,
            }))
          : (rcpt.oneTimeExpensesMinor ?? 0) > 0
            ? [
                {
                  key: 'summary',
                  categoryName: 'One-Time Fee',
                  amountMinor: rcpt.oneTimeExpensesMinor ?? 0,
                  notes: 'One-time fee deducted from funding receipt',
                },
              ]
            : [];

      for (const item of items) {
        if (item.amountMinor <= 0) continue;
        const oneTimeId = `sb_onetime_${rcpt.id}_${item.key}`;
        if (financeExpensesById.has(oneTimeId) || deletedFinanceExpenseIds.has(oneTimeId)) {
          continue;
        }
        studentBudgetExpensesIncluded += 1;
        unifiedExpenses.push({
          id: oneTimeId,
          userId: rcpt.ownerUid,
          billId: null,
          type: 'fixed',
          transactionKind: 'expense',
          categoryId: item.categoryName || 'One-Time Fee',
          categoryName: item.categoryName || 'One-Time Fee',
          amountPaise: item.amountMinor,
          date: rcpt.receivedDate,
          description: item.notes || item.categoryName || 'One-Time Student Fee',
          paymentMethod: 'upi_bank',
          notes: `One-time deduction from ${rcpt.sourceLabel} (${slice.student.displayName})`,
          createdAt: rcpt.createdAt,
          sourceModule: 'student_budget',
          sourceRecordId: rcpt.id,
          sourceStudentId: rcpt.studentId,
        });
      }
    }

    // 3. Unpaid Fixed Commitments & Active Recurring Rules -> Upcoming Bills for Forecast/Runway
    for (const cmt of slice.commitments || []) {
      if (cmt.status !== 'unpaid' || cmt.paidExpenseId) continue;
      unifiedBills.push({
        id: `sb_cmt_${cmt.id}`,
        userId: cmt.ownerUid,
        recurringExpenseId: null,
        name: `${cmt.title} (${slice.student.displayName})`,
        categoryId: cmt.categoryName || 'Fixed Commitment',
        categoryName: cmt.categoryName || 'Fixed Commitment',
        amountPaise: cmt.amountMinor,
        dueDate: cmt.dueDate,
        status: 'UNPAID',
        paymentDate: null,
        notes: '',
        periodKey: cmt.dueDate.slice(0, 7),
        createdAt: cmt.createdAt,
        updatedAt: cmt.updatedAt,
      });
    }

    for (const rule of slice.recurringRules || []) {
      if (rule.status !== 'active') continue;
      unifiedBills.push({
        id: `sb_rec_${rule.id}`,
        userId: rule.ownerUid,
        recurringExpenseId: rule.id,
        name: `${rule.title} (${slice.student.displayName})`,
        categoryId: rule.categoryName || 'Recurring',
        categoryName: rule.categoryName || 'Recurring',
        amountPaise: rule.amountMinor,
        dueDate: rule.nextDueDate,
        status: 'UNPAID',
        paymentDate: null,
        notes: '',
        periodKey: rule.nextDueDate.slice(0, 7),
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      });
    }
  }

  return {
    expenses: unifiedExpenses,
    incomes: unifiedIncomes,
    bills: unifiedBills,
    integrationMeta: {
      sourceHealth: 'complete',
      failedStudentProfiles: [],
      studentBudgetExpensesIncluded,
      studentBudgetReceiptsIncluded,
      deduplicatedMaCount,
      deduplicatedReceiptCount,
      potentialDuplicateReceiptsCount,
      excludedMultiCurrencyProfiles,
    },
  };
}

export function resolveFinanceFilterDateRange(
  filter: string,
  timezone: string = DEFAULT_TIMEZONE,
  customStart?: string,
  customEnd?: string
): { startDateStr: string; endDateStr: string; todayStr: string } {
  const todayStr = getTodayDateString(timezone);
  const [currentY, currentM] = todayStr.split('-').map(Number);

  if (filter === 'today') {
    return { startDateStr: todayStr, endDateStr: todayStr, todayStr };
  }
  if (filter === 'this_week') {
    return {
      startDateStr: getStartOfWeek(todayStr, timezone),
      endDateStr: getEndOfWeek(todayStr, timezone),
      todayStr,
    };
  }
  if (filter === 'last_month') {
    let lmYear = currentY;
    let lmMonth = currentM - 1;
    if (lmMonth === 0) {
      lmMonth = 12;
      lmYear -= 1;
    }
    const lastDay = new Date(lmYear, lmMonth, 0).getDate();
    return {
      startDateStr: `${lmYear}-${String(lmMonth).padStart(2, '0')}-01`,
      endDateStr: `${lmYear}-${String(lmMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      todayStr,
    };
  }
  if (filter === 'custom' && customStart && customEnd) {
    return { startDateStr: customStart, endDateStr: customEnd, todayStr };
  }
  const lastDay = new Date(currentY, currentM, 0).getDate();
  return {
    startDateStr: `${currentY}-${String(currentM).padStart(2, '0')}-01`,
    endDateStr: `${currentY}-${String(currentM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    todayStr,
  };
}

export function computeUnifiedFinanceSummary(params: {
  expenses: readonly ExpenseTransaction[];
  incomes: readonly IncomeTransaction[];
  bills: readonly Bill[];
  categories: readonly ExpenseCategory[];
  filter?: string;
  customStart?: string;
  customEnd?: string;
  timezone?: string;
  integrationMeta?: UnifiedFinanceLedgerResult['integrationMeta'];
}): FinanceSummaryData {
  const filter = params.filter || 'this_month';
  const tz = params.timezone || DEFAULT_TIMEZONE;
  const { startDateStr, endDateStr, todayStr } = resolveFinanceFilterDateRange(
    filter,
    tz,
    params.customStart,
    params.customEnd
  );
  const [currentY, currentM] = todayStr.split('-').map(Number);

  const periodIncomes = params.incomes.filter(
    (i) => !i.deletedAt && i.date >= startDateStr && i.date <= endDateStr
  );
  const periodExpenses = params.expenses.filter(
    (e) => !e.deletedAt && e.date >= startDateStr && e.date <= endDateStr
  );

  const breakdown = computePeriodFinancialBreakdown(periodExpenses, periodIncomes);
  const periodBills = params.bills.filter(
    (b) => !b.deletedAt && b.dueDate >= startDateStr && b.dueDate <= endDateStr
  );
  const paidBills = periodBills.filter((b) => b.status === 'PAID');
  const unpaidBills = periodBills.filter((b) => b.status === 'UNPAID' || b.status === 'OVERDUE');

  const categoryMap: Record<
    string,
    { categoryId: string; name: string; color: string; amountPaise: number }
  > = {};
  for (const exp of periodExpenses) {
    const ordinaryPaise = getOrdinarySpendingPaise(exp);
    if (ordinaryPaise <= 0) continue;
    const cat = params.categories.find(
      (c) => c.id === exp.categoryId || c.name === exp.categoryName
    );
    const key = cat?.id || exp.categoryId || exp.categoryName || 'other';
    if (!categoryMap[key]) {
      categoryMap[key] = {
        categoryId: key,
        name:
          cat?.name ||
          exp.categoryName ||
          (exp.type === 'fixed' ? 'Fixed Expense' : 'Variable Expense'),
        color: cat?.color || '#94a3b8',
        amountPaise: 0,
      };
    }
    categoryMap[key].amountPaise += ordinaryPaise;
  }

  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const monthlyTrend: FinanceSummaryData['monthlyTrend'] = [];
  for (let m = 5; m >= 0; m--) {
    let y = currentY;
    let mo = currentM - m;
    while (mo <= 0) {
      mo += 12;
      y -= 1;
    }
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    const label = `${monthNames[mo - 1]} ${String(y).slice(-2)}`;
    monthlyTrend.push({
      month: label,
      incomePaise: params.incomes
        .filter((i) => !i.deletedAt && i.date.startsWith(key))
        .reduce((acc, i) => acc + i.amountPaise, 0),
      expensePaise: params.expenses
        .filter((e) => !e.deletedAt && e.date.startsWith(key))
        .reduce((acc, e) => acc + getOrdinarySpendingPaise(e), 0),
    });
  }

  return {
    filter,
    startDate: startDateStr,
    endDate: endDateStr,
    totalIncomePaise: breakdown.earnedIncomePaise,
    totalExpensePaise: breakdown.ordinarySpendingPaise,
    fixedExpensesPaise: breakdown.fixedOrdinarySpendingPaise,
    variableExpensesPaise: breakdown.variableOrdinarySpendingPaise,
    remainingBalancePaise: breakdown.netCashBalancePaise,
    cashInPaise: breakdown.totalCashInPaise,
    cashOutPaise: breakdown.totalCashOutPaise,
    ordinarySpendingPaise: breakdown.ordinarySpendingPaise,
    loanSummary: breakdown.loanSummary,
    totalPaidAmountPaise: paidBills.reduce((acc, b) => acc + b.amountPaise, 0),
    totalUnpaidAmountPaise: unpaidBills.reduce((acc, b) => acc + b.amountPaise, 0),
    paidBillsCount: paidBills.length,
    unpaidBillsCount: unpaidBills.length,
    categoryBreakdown: Object.values(categoryMap).sort((a, b) => b.amountPaise - a.amountPaise),
    monthlyTrend,
    ...(params.integrationMeta ? { integrationMeta: params.integrationMeta } : {}),
  };
}

export interface UnifiedFinanceSnapshot {
  ledger: UnifiedFinanceLedgerResult;
  summary: FinanceSummaryData;
  subscriptions: SubscriptionPlan[];
  categories: ExpenseCategory[];
  savingsGoals: SavingsGoal[];
}

export async function loadUnifiedFinanceSnapshot(params: {
  filter?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  currency?: CurrencyCode;
}): Promise<UnifiedFinanceSnapshot> {
  const [{ api }, { studentBudgetApi }, { clientDataCache }] = await Promise.all([
    import('./api.ts'),
    import('./studentBudgetApi.ts'),
    import('./dataCache.ts'),
  ]);

  const [expsOutcome, incsOutcome, billsOutcome, subsRes, catsRes, goalsRes, profilesOutcome] =
    await Promise.all([
      api
        .getExpenses()
        .then((data) => ({ data, health: 'live' as const }))
        .catch(() => {
          const cached = clientDataCache.getExpenses();
          return {
            data: cached || [],
            health: cached ? ('stale' as const) : ('failed' as const),
          };
        }),
      api
        .getIncomes()
        .then((data) => ({ data, health: 'live' as const }))
        .catch(() => {
          const cached = clientDataCache.getIncomes();
          return {
            data: cached || [],
            health: cached ? ('stale' as const) : ('failed' as const),
          };
        }),
      api
        .getBills('ALL')
        .then((data) => ({ data, health: 'live' as const }))
        .catch(() => {
          const cached = clientDataCache.getBills();
          return {
            data: cached || [],
            health: cached ? ('stale' as const) : ('failed' as const),
          };
        }),
      api.getSubscriptions().catch(() => clientDataCache.getSubscriptions() || []),
      api.getCategories().catch(() => clientDataCache.getCategories() || []),
      api.getSavingsGoals().catch(() => [] as SavingsGoal[]),
      studentBudgetApi
        .listProfiles()
        .then((res) => ({ ok: true as const, profiles: res.profiles || [] }))
        .catch((err) => ({
          ok: false as const,
          profiles: [],
          error: err instanceof Error ? err.message : 'Failed to load Student Budget profiles',
        })),
    ]);

  const failedStudentProfiles: string[] = [];
  let studentBudgetHealth: 'complete' | 'partial' | 'failed' = profilesOutcome.ok ? 'complete' : 'failed';
  const studentBudgetLoadError = !profilesOutcome.ok ? profilesOutcome.error : undefined;

  const profileList = Array.isArray(profilesOutcome.profiles) ? profilesOutcome.profiles : [];
  const reportsRaw =
    profileList.length > 0
      ? await Promise.all(
          profileList.map((p) =>
            studentBudgetApi
              .getReport(p.student.id)
              .then((rep) => ({ ok: true as const, rep }))
              .catch(() => ({ ok: false as const, name: p.student.displayName }))
          )
        )
      : [];

  const studentReports: StudentBudgetReportSlice[] = [];
  for (const entry of reportsRaw) {
    if (!entry.ok) {
      failedStudentProfiles.push(entry.name);
      if (studentBudgetHealth === 'complete') studentBudgetHealth = 'partial';
      continue;
    }
    studentReports.push({
      student: entry.rep.summary.student,
      receipts: entry.rep.receipts,
      expenses: entry.rep.expenses,
      commitments: entry.rep.commitments,
      recurringRules: entry.rep.recurringRules,
      savingsMovements: entry.rep.savingsMovements,
    });
  }

  let sourceHealth: 'complete' | 'partial' | 'stale' | 'failed' = 'complete';
  if (
    expsOutcome.health === 'failed' ||
    incsOutcome.health === 'failed' ||
    billsOutcome.health === 'failed' ||
    studentBudgetHealth === 'failed'
  ) {
    sourceHealth = 'failed';
  } else if (studentBudgetHealth === 'partial') {
    sourceHealth = 'partial';
  } else if (
    expsOutcome.health === 'stale' ||
    incsOutcome.health === 'stale' ||
    billsOutcome.health === 'stale'
  ) {
    sourceHealth = 'stale';
  }

  const ledger = buildUnifiedFinanceLedger({
    financeExpenses: Array.isArray(expsOutcome.data) ? expsOutcome.data : [],
    financeIncomes: Array.isArray(incsOutcome.data) ? incsOutcome.data : [],
    financeBills: Array.isArray(billsOutcome.data) ? billsOutcome.data : [],
    studentReports,
    targetCurrency: params.currency || 'INR',
  });
  ledger.integrationMeta.sourceHealth = sourceHealth;
  ledger.integrationMeta.financeExpensesHealth = expsOutcome.health;
  ledger.integrationMeta.financeIncomesHealth = incsOutcome.health;
  ledger.integrationMeta.financeBillsHealth = billsOutcome.health;
  ledger.integrationMeta.studentBudgetHealth = studentBudgetHealth;
  ledger.integrationMeta.failedStudentProfiles = failedStudentProfiles;
  if (studentBudgetLoadError) {
    ledger.integrationMeta.studentBudgetLoadError = studentBudgetLoadError;
  }

  const categories = Array.isArray(catsRes) ? catsRes : [];
  const summary = computeUnifiedFinanceSummary({
    expenses: ledger.expenses,
    incomes: ledger.incomes,
    bills: ledger.bills,
    categories,
    filter: params.filter || 'this_month',
    customStart: params.startDate,
    customEnd: params.endDate,
    timezone: params.timezone || DEFAULT_TIMEZONE,
    integrationMeta: ledger.integrationMeta,
  });

  return {
    ledger,
    summary,
    subscriptions: Array.isArray(subsRes) ? subsRes : [],
    categories,
    savingsGoals: Array.isArray(goalsRes) ? goalsRes : [],
  };
}
