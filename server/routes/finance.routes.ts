import {
  Router,
  asyncHandler,
  getAuth,
  canAccess,
  requireAuthUser,
  dbService,
  vaultBackendService,
  awardAuthoritativeXP,
  getGamificationSnapshot,
  getPaginatedGamificationLeaderboard,
  socialService,
  validateAndSanitizeAvatarConfig,
  buildDefaultStudyWorkspace,
  sanitizeForLogging,
  DEFAULT_TIMEZONE,
  getTodayDateString,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfMonth,
  getEndOfMonth,
  formatDateInTimezone,
  ALLOWED_CATEGORY_TYPES,
  ALLOWED_CURRENCIES,
  ALLOWED_FOCUS_MODES,
  ALLOWED_PAYMENT_METHODS,
  ALLOWED_RECURRENCES,
  ALLOWED_TASK_PRIORITIES,
  ALLOWED_TASK_RECURRENCES,
  ALLOWED_TASK_STATUSES,
  ALLOWED_THEMES,
  ALLOWED_STUDY_PRIORITIES,
  ALLOWED_REVISION_DIFFICULTIES,
  ALLOWED_REVISION_STATUSES,
  ALLOWED_MISTAKE_SEVERITIES,
  ALLOWED_HABIT_FREQUENCIES,
  calculateBoundedStreakDays,
  computeBestStreakDays,
  computeNextRecurrenceDueDate,
  parseEnum,
  parseIsoDate,
  parseNonEmptyString,
  parseNonNegativeInt,
  parseOptionalString,
  parsePositiveInt,
  parseSubtasks,
  verifySpreadsheet,
  createMasterWorkbook,
  applyWorkbookFormatting,
  syncAllData,
  historicalResync,
  flushQueueOperations,
  inspectSpreadsheet,
  inspectPublicSpreadsheet,
  pullSpreadsheetTabs,
  pullPublicSpreadsheetTabs,
  SheetHubWorkerError,
  isValidGoogleSpreadsheetId,
  crypto,
  v18StorageService,
  StorageOwnershipError,
  StorageNotFoundError,
  pushSheetHubCellUpdates,
  duplicateGoogleDriveFile,
  defaultIdempotencyLedger,
  isSpreadsheetAllowlisted,
  dispatchAppsScriptWriteback,
  AppsScriptBridgeError,
  getAdminFirestore,
  hasServiceAccountCredentials,
} from './shared.js';
import type {
  Request,
  Response,
  NextFunction,
  Task,
  FocusSession,
  IncomeTransaction,
  ExpenseTransaction,
  RecurringExpense,
  Bill,
  SavingsGoal,
  GamificationLeaderboardCategory,
  XPSource,
  SkillNode,
  WhiteboardDrawing,
  ExamSimulationState,
  DecisionEntry,
  DoomscrollTaxEntry,
  LifeMilestone,
  TimeCapsuleLetter,
  EmergencyAssetProfile,
  MaskedAccountRecord,
  InsurancePolicyRecord,
  NomineeContactRecord,
  SheetsSnapshotPayload,
} from './shared.js';
import {
  computePeriodFinancialBreakdown,
  getOrdinarySpendingPaise,
} from '../../src/lib/loanClassificationEngine.js';

import { studentBudgetService } from '../services/studentBudgetService.js';
import {
  StudentBudgetApiError,
  assertPlainObject,
  extractIdempotencyKey,
  optionalPaymentMethod,
  optionalStr,
  parseCustomAllocations,
  parseOneTimeItems,
  rejectUnknownFields,
  requireAllocationMode,
  requireBudgetMode,
  requireCadence,
  requireCalendarDate,
  requireCoverageMonths,
  requireCurrency,
  requireIntervalDays,
  requireMonthKey,
  requireNonEmptyStr,
  requireNonNegativeMinor,
  requirePositiveMinor,
  requireRecurringFrequency,
} from '../validators/studentBudgetValidators.js';

export const financeRouter = Router();

// ----------------------------------------------------
// Categories
// ----------------------------------------------------
financeRouter.get('/finance/categories', (req: Request, res: Response) => {
  const auth = getAuth(req);
  dbService.ensureUserWorkspace(auth.userId, auth);
  const db = dbService.getRaw();
  const categories = db.categories.filter((c) => c.userId === auth.userId || c.userId === 'system');
  res.json(categories);
});

financeRouter.post('/finance/categories', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { name, type, icon, color } = body;

  const parsedName = parseNonEmptyString(name, 80);
  if (!parsedName) {
    res.status(400).json({ error: 'Category name is required' });
    return;
  }

  const parsedType = type === undefined ? 'both' : parseEnum(type, ALLOWED_CATEGORY_TYPES);
  if (!parsedType) {
    res.status(400).json({ error: 'Invalid category type' });
    return;
  }

  const category = {
    id: `cat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    name: parsedName,
    type: parsedType,
    icon: typeof icon === 'string' && icon.trim() ? icon.trim() : 'Tag',
    color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : '#6366f1',
  };

  db.categories.push(category);
  try {
    await dbService.save();
    res.status(201).json(category);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Finance: Summary & Analytics with Filter
// ----------------------------------------------------
financeRouter.get('/finance/summary', (req: Request, res: Response) => {
  const auth = getAuth(req);
  const userId = auth.userId;
  dbService.ensureUserWorkspace(userId, auth);
  dbService.checkRecurringBills(userId);
  const db = dbService.getRaw();

  const filter = (req.query.filter as string) || 'this_month';
  const customStart = req.query.startDate as string;
  const customEnd = req.query.endDate as string;

  const userSettings = db.userSettings.find((s) => s.userId === userId);
  const tz = userSettings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  let startDateStr = '';
  let endDateStr = '';

  if (filter === 'today') {
    startDateStr = todayStr;
    endDateStr = todayStr;
  } else if (filter === 'this_week') {
    startDateStr = getStartOfWeek(todayStr);
    endDateStr = getEndOfWeek(todayStr);
  } else if (filter === 'this_month') {
    startDateStr = getStartOfMonth(todayStr);
    endDateStr = getEndOfMonth(todayStr);
  } else if (filter === 'last_month') {
    const [yStr, mStr] = todayStr.split('-');
    let y = parseInt(yStr, 10);
    let m = parseInt(mStr, 10) - 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    const lastMonthSample = `${y}-${String(m).padStart(2, '0')}-01`;
    startDateStr = getStartOfMonth(lastMonthSample);
    endDateStr = getEndOfMonth(lastMonthSample);
  } else if (filter === 'custom' && customStart && customEnd) {
    const validStart = parseIsoDate(customStart);
    const validEnd = parseIsoDate(customEnd);
    if (!validStart || !validEnd) {
      res.status(400).json({ error: 'Custom range requires valid YYYY-MM-DD startDate and endDate' });
      return;
    }
    startDateStr = validStart;
    endDateStr = validEnd;
  } else {
    startDateStr = getStartOfMonth(todayStr);
    endDateStr = getEndOfMonth(todayStr);
  }

  const incomes = db.incomeTransactions.filter(
    (inc) => inc.userId === userId && !inc.deletedAt && inc.date >= startDateStr && inc.date <= endDateStr
  );
  const totalIncomePaise = incomes.reduce((acc, inc) => acc + inc.amountPaise, 0);

  const expenses = db.expenseTransactions.filter(
    (exp) => exp.userId === userId && !exp.deletedAt && exp.date >= startDateStr && exp.date <= endDateStr
  );
  const breakdown = computePeriodFinancialBreakdown(expenses, incomes);
  const totalExpensePaise = breakdown.ordinarySpendingPaise;
  const fixedExpensesPaise = breakdown.fixedOrdinarySpendingPaise;
  const variableExpensesPaise = breakdown.variableOrdinarySpendingPaise;
  const remainingBalancePaise = breakdown.netCashBalancePaise;

  const bills = db.bills.filter(
    (b) => b.userId === userId && !b.deletedAt && b.dueDate >= startDateStr && b.dueDate <= endDateStr
  );
  const paidBills = bills.filter((b) => b.status === 'PAID');
  const unpaidBills = bills.filter((b) => b.status === 'UNPAID' || b.status === 'OVERDUE');

  const totalPaidAmountPaise = paidBills.reduce((acc, b) => acc + b.amountPaise, 0);
  const totalUnpaidAmountPaise = unpaidBills.reduce((acc, b) => acc + b.amountPaise, 0);

  const categoryMap: {
    [catId: string]: { categoryId: string; name: string; color: string; amountPaise: number };
  } = {};
  for (const exp of expenses) {
    const ordinaryPaise = getOrdinarySpendingPaise(exp);
    if (ordinaryPaise <= 0) continue;
    const cat = db.categories.find(
      (c) => c.id === exp.categoryId && (c.userId === userId || c.userId === 'usr_atif_default')
    );
    const catId = exp.categoryId || 'other';
    const catName = cat?.name || (exp.type === 'fixed' ? 'Fixed Expense' : 'Uncategorized');
    const catColor = cat?.color || '#94a3b8';

    if (!categoryMap[catId]) {
      categoryMap[catId] = { categoryId: catId, name: catName, color: catColor, amountPaise: 0 };
    }
    categoryMap[catId].amountPaise += ordinaryPaise;
  }
  const categoryBreakdown = Object.values(categoryMap).sort((a, b) => b.amountPaise - a.amountPaise);

  const monthlyTrend: { month: string; incomePaise: number; expensePaise: number }[] = [];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [currentY, currentM] = todayStr.split('-').map(Number);
  for (let m = 5; m >= 0; m--) {
    let y = currentY;
    let mo = currentM - m;
    while (mo <= 0) {
      mo += 12;
      y -= 1;
    }
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    const label = `${monthNames[mo - 1]} ${String(y).slice(-2)}`;

    const mInc = db.incomeTransactions
      .filter((inc) => inc.userId === userId && !inc.deletedAt && inc.date.startsWith(key))
      .reduce((acc, inc) => acc + inc.amountPaise, 0);

    const mExp = db.expenseTransactions
      .filter((exp) => exp.userId === userId && !exp.deletedAt && exp.date.startsWith(key))
      .reduce((acc, exp) => acc + getOrdinarySpendingPaise(exp), 0);

    monthlyTrend.push({
      month: label,
      incomePaise: mInc,
      expensePaise: mExp,
    });
  }

  res.json({
    filter,
    startDate: startDateStr,
    endDate: endDateStr,
    totalIncomePaise,
    totalExpensePaise,
    fixedExpensesPaise,
    variableExpensesPaise,
    remainingBalancePaise,
    cashInPaise: breakdown.totalCashInPaise,
    cashOutPaise: breakdown.totalCashOutPaise,
    ordinarySpendingPaise: breakdown.ordinarySpendingPaise,
    loanSummary: breakdown.loanSummary,
    totalPaidAmountPaise,
    totalUnpaidAmountPaise,
    paidBillsCount: paidBills.length,
    unpaidBillsCount: unpaidBills.length,
    categoryBreakdown,
    monthlyTrend,
  });
});

// ----------------------------------------------------
// Income Management
// ----------------------------------------------------
financeRouter.get('/finance/income', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const incomes = db.incomeTransactions
    .filter((inc) => inc.userId === userId && !inc.deletedAt)
    .sort((a, b) => b.date.localeCompare(a.date));
  res.json(incomes);
});

financeRouter.post('/finance/income', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { source, amountPaise, date, category, notes } = body;

  const parsedSource = parseNonEmptyString(source, 200);
  if (!parsedSource) {
    res.status(400).json({ error: 'Income source is required' });
    return;
  }

  const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Valid positive integer amountPaise is required' });
    return;
  }

  const parsedDate =
    date === undefined || date === ''
      ? getTodayDateString(DEFAULT_TIMEZONE)
      : parseIsoDate(date);
  if (!parsedDate) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    return;
  }

  const parsedCategory = category === undefined ? 'Salary' : parseNonEmptyString(category, 80);
  if (!parsedCategory) {
    res.status(400).json({ error: 'Invalid category' });
    return;
  }

  const parsedNotes = parseOptionalString(notes, 1000);
  if (parsedNotes === null) {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  const newIncome: IncomeTransaction = {
    id: `inc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    source: parsedSource,
    amountPaise: parsedAmount,
    date: parsedDate,
    category: parsedCategory,
    notes: parsedNotes,
    deletedAt: null,
    createdAt: new Date().toISOString(),
  };

  db.incomeTransactions.unshift(newIncome);
  try {
    await dbService.save();
    res.status(201).json(newIncome);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/finance/income/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const income = db.incomeTransactions.find(
    (inc) => inc.id === req.params.id && inc.userId === userId && !inc.deletedAt
  );

  if (!income) {
    res.status(404).json({ error: 'Income record not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { source, amountPaise, date, category, notes } = body;

  if (source !== undefined) {
    const parsedSource = parseNonEmptyString(source, 200);
    if (!parsedSource) {
      res.status(400).json({ error: 'source must be a non-empty string' });
      return;
    }
    income.source = parsedSource;
  }

  if (amountPaise !== undefined) {
    const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
    if (parsedAmount === null) {
      res.status(400).json({ error: 'amountPaise must be a positive integer' });
      return;
    }
    income.amountPaise = parsedAmount;
  }

  if (date !== undefined) {
    const parsedDate = parseIsoDate(date);
    if (!parsedDate) {
      res.status(400).json({ error: 'date must be YYYY-MM-DD' });
      return;
    }
    income.date = parsedDate;
  }

  if (category !== undefined) {
    const parsedCategory = parseNonEmptyString(category, 80);
    if (!parsedCategory) {
      res.status(400).json({ error: 'category must be a non-empty string' });
      return;
    }
    income.category = parsedCategory;
  }

  if (notes !== undefined) {
    const parsedNotes = parseOptionalString(notes, 1000);
    if (parsedNotes === null) {
      res.status(400).json({ error: 'notes must be a string' });
      return;
    }
    income.notes = parsedNotes;
  }

  try {
    await dbService.save();
    res.json(income);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/finance/income/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const income = db.incomeTransactions.find(
    (inc) => inc.id === req.params.id && canAccess(inc.userId, userId) && !inc.deletedAt
  );

  if (!income) {
    res.status(404).json({ error: 'Income record not found' });
    return;
  }

  income.deletedAt = new Date().toISOString();
  try {
    await dbService.save();
    res.json({ success: true, message: 'Income record moved to trash' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Expenses (Variable & All)
// ----------------------------------------------------
financeRouter.get('/finance/expenses', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const typeFilter = req.query.type as string;

  let expenses = db.expenseTransactions.filter((e) => e.userId === userId && !e.deletedAt);
  if (typeFilter === 'fixed' || typeFilter === 'variable') {
    expenses = expenses.filter((e) => e.type === typeFilter);
  }

  const mapped = expenses
    .map((e) => ({
      ...e,
      categoryName:
        db.categories.find(
          (c) => c.id === e.categoryId && (c.userId === userId || c.userId === 'usr_atif_default')
        )?.name || 'Uncategorized',
      categoryColor:
        db.categories.find(
          (c) => c.id === e.categoryId && (c.userId === userId || c.userId === 'usr_atif_default')
        )?.color || '#6366f1',
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  res.json(mapped);
});

financeRouter.post('/finance/expenses', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { categoryId, amountPaise, date, description, paymentMethod, notes, type } = body;

  const parsedDesc = parseNonEmptyString(description, 250);
  if (!parsedDesc) {
    res.status(400).json({ error: 'Description is required' });
    return;
  }

  const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Valid positive integer amountPaise is required' });
    return;
  }

  const parsedDate =
    date === undefined || date === ''
      ? getTodayDateString(DEFAULT_TIMEZONE)
      : parseIsoDate(date);
  if (!parsedDate) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    return;
  }

  const parsedMethod =
    paymentMethod === undefined ? 'upi_bank' : parseEnum(paymentMethod, ALLOWED_PAYMENT_METHODS);
  if (!parsedMethod) {
    res.status(400).json({ error: 'Invalid paymentMethod' });
    return;
  }

  if (type !== undefined && type !== 'fixed' && type !== 'variable') {
    res.status(400).json({ error: 'type must be fixed or variable' });
    return;
  }

  const parsedNotes = parseOptionalString(notes, 1000);
  if (parsedNotes === null) {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  const rawCatName = typeof body.categoryName === 'string' && body.categoryName.trim() ? body.categoryName.trim() : null;
  let resolvedCategoryId: string | null = null;

  if (typeof categoryId === 'string' && categoryId.trim()) {
    const directMatch = db.categories.find((c) => c.id === categoryId.trim() && (c.userId === userId || c.userId === 'usr_atif_default'));
    if (directMatch) {
      resolvedCategoryId = directMatch.id;
    } else {
      const nameMatch = db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          c.name.trim().toLowerCase() === categoryId.trim().toLowerCase()
      ) || db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          (c.name.toLowerCase().includes(categoryId.trim().toLowerCase()) || categoryId.trim().toLowerCase().includes(c.name.toLowerCase()))
      );
      if (nameMatch) {
        resolvedCategoryId = nameMatch.id;
      }
    }
  }

  if (!resolvedCategoryId && rawCatName) {
    const nameMatch = db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        c.name.trim().toLowerCase() === rawCatName.toLowerCase()
    ) || db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        (c.name.toLowerCase().includes(rawCatName.toLowerCase()) || rawCatName.toLowerCase().includes(c.name.toLowerCase()))
    );
    if (nameMatch) {
      resolvedCategoryId = nameMatch.id;
    }
  }

  if (!resolvedCategoryId) {
    resolvedCategoryId = dbService.getFallbackCategoryId(userId);
  }

  const newExpense: ExpenseTransaction = {
    id: `exp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    billId: null,
    type: type === 'fixed' ? 'fixed' : 'variable',
    categoryId: resolvedCategoryId,
    amountPaise: parsedAmount,
    date: parsedDate,
    description: parsedDesc,
    paymentMethod: parsedMethod,
    notes: parsedNotes,
    deletedAt: null,
    createdAt: new Date().toISOString(),
  };

  db.expenseTransactions.unshift(newExpense);
  try {
    await dbService.save();
    res.status(201).json({
      ...newExpense,
      categoryName: db.categories.find((c) => c.id === newExpense.categoryId)?.name || 'Expense',
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/finance/expenses/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const expense = db.expenseTransactions.find(
    (e) => e.id === req.params.id && e.userId === userId && !e.deletedAt
  );

  if (!expense) {
    res.status(404).json({ error: 'Expense record not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { categoryId, categoryName, amountPaise, date, description, paymentMethod, notes, type } = body;

  if (categoryId !== undefined) {
    if (typeof categoryId !== 'string' || !categoryId.trim()) {
      res.status(400).json({ error: 'Invalid categoryId', code: 'INVALID_CATEGORY' });
      return;
    }
    const trimmedCat = categoryId.trim();
    const catExists = db.categories.some(
      (c) => c.id === trimmedCat && (c.userId === userId || c.userId === 'usr_atif_default')
    );
    if (!catExists) {
      res.status(400).json({ error: 'Referenced category does not exist or belongs to another user', code: 'INVALID_CATEGORY' });
      return;
    }
    expense.categoryId = trimmedCat;
  } else if (typeof categoryName === 'string' && categoryName.trim()) {
    const trimmedName = categoryName.trim().toLowerCase();
    const nameMatch =
      db.categories.find(
        (c) =>
          (c.userId === userId || c.userId === 'usr_atif_default' || c.userId === 'system') &&
          c.name.trim().toLowerCase() === trimmedName
      ) ||
      db.categories.find(
        (c) =>
          (c.userId === userId || c.userId === 'usr_atif_default' || c.userId === 'system') &&
          (c.name.toLowerCase().includes(trimmedName) || trimmedName.includes(c.name.toLowerCase()))
      );
    if (nameMatch) {
      expense.categoryId = nameMatch.id;
    }
  }

  if (amountPaise !== undefined) {
    const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
    if (parsedAmount === null) {
      res.status(400).json({ error: 'amountPaise must be a positive integer' });
      return;
    }
    expense.amountPaise = parsedAmount;
  }

  if (date !== undefined) {
    const parsedDate = parseIsoDate(date);
    if (!parsedDate) {
      res.status(400).json({ error: 'date must be YYYY-MM-DD' });
      return;
    }
    expense.date = parsedDate;
  }

  if (description !== undefined) {
    const parsedDesc = parseNonEmptyString(description, 250);
    if (!parsedDesc) {
      res.status(400).json({ error: 'description must be a non-empty string' });
      return;
    }
    expense.description = parsedDesc;
  }

  if (paymentMethod !== undefined) {
    const parsedMethod = parseEnum(paymentMethod, ALLOWED_PAYMENT_METHODS);
    if (!parsedMethod) {
      res.status(400).json({ error: 'Invalid paymentMethod' });
      return;
    }
    expense.paymentMethod = parsedMethod;
  }

  if (notes !== undefined) {
    const parsedNotes = parseOptionalString(notes, 1000);
    if (parsedNotes === null) {
      res.status(400).json({ error: 'notes must be a string' });
      return;
    }
    expense.notes = parsedNotes;
  }

  if (type !== undefined) {
    if (type !== 'fixed' && type !== 'variable') {
      res.status(400).json({ error: 'type must be fixed or variable' });
      return;
    }
    expense.type = type;
  }

  try {
    await dbService.save();
    res.json({
      ...expense,
      categoryName: db.categories.find((c) => c.id === expense.categoryId)?.name || 'Expense',
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/finance/expenses/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const expense = db.expenseTransactions.find(
    (e) => e.id === req.params.id && canAccess(e.userId, userId) && !e.deletedAt
  );

  if (!expense) {
    res.status(404).json({ error: 'Expense record not found' });
    return;
  }

  expense.deletedAt = new Date().toISOString();
  try {
    await dbService.save();
    res.json({ success: true, message: 'Expense record moved to trash' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Recurring Expenses (Fixed Expenses)
// ----------------------------------------------------
financeRouter.get('/finance/recurring', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const recurring = db.recurringExpenses
    .filter((r) => r.userId === userId)
    .map((r) => ({
      ...r,
      categoryName: db.categories.find((c) => c.id === r.categoryId)?.name || 'Fixed Expense',
    }))
    .sort((a, b) => a.dueDay - b.dueDay);
  res.json(recurring);
});

financeRouter.post('/finance/recurring', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { name, amountPaise, categoryId, recurrence, dueDay, notes } = body;

  const parsedName = parseNonEmptyString(name, 200);
  if (!parsedName) {
    res.status(400).json({ error: 'Expense name is required' });
    return;
  }

  const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Valid positive integer amountPaise is required' });
    return;
  }

  const parsedRecurrence =
    recurrence === undefined ? 'monthly' : parseEnum(recurrence, ALLOWED_RECURRENCES);
  if (!parsedRecurrence) {
    res.status(400).json({ error: 'Invalid recurrence frequency' });
    return;
  }

  const parsedDueDay = dueDay === undefined ? 1 : parsePositiveInt(dueDay, 1, 31);
  if (parsedDueDay === null) {
    res.status(400).json({ error: 'dueDay must be an integer between 1 and 31' });
    return;
  }

  const parsedNotes = parseOptionalString(notes, 1000);
  if (parsedNotes === null) {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  const rawCatName = typeof body.categoryName === 'string' && body.categoryName.trim() ? body.categoryName.trim() : null;
  let resolvedCategoryId: string | null = null;

  if (typeof categoryId === 'string' && categoryId.trim()) {
    const directMatch = db.categories.find((c) => c.id === categoryId.trim() && (c.userId === userId || c.userId === 'usr_atif_default'));
    if (directMatch) {
      resolvedCategoryId = directMatch.id;
    } else {
      const nameMatch = db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          c.name.trim().toLowerCase() === categoryId.trim().toLowerCase()
      ) || db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          (c.name.toLowerCase().includes(categoryId.trim().toLowerCase()) || categoryId.trim().toLowerCase().includes(c.name.toLowerCase()))
      );
      if (nameMatch) {
        resolvedCategoryId = nameMatch.id;
      }
    }
  }

  if (!resolvedCategoryId && rawCatName) {
    const nameMatch = db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        c.name.trim().toLowerCase() === rawCatName.toLowerCase()
    ) || db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        (c.name.toLowerCase().includes(rawCatName.toLowerCase()) || rawCatName.toLowerCase().includes(c.name.toLowerCase()))
    );
    if (nameMatch) {
      resolvedCategoryId = nameMatch.id;
    }
  }

  if (!resolvedCategoryId) {
    resolvedCategoryId = dbService.getFallbackCategoryId(userId);
  }

  const newRec: RecurringExpense = {
    id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    name: parsedName,
    amountPaise: parsedAmount,
    categoryId: resolvedCategoryId,
    recurrence: parsedRecurrence,
    dueDay: parsedDueDay,
    isActive: true,
    notes: parsedNotes,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.recurringExpenses.push(newRec);
  try {
    await dbService.save();
    dbService.checkRecurringBills(userId);
    res.status(201).json({
      ...newRec,
      categoryName: db.categories.find((c) => c.id === newRec.categoryId)?.name || 'Fixed Expense',
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/finance/recurring/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const rec = db.recurringExpenses.find((r) => r.id === req.params.id && r.userId === userId);

  if (!rec) {
    res.status(404).json({ error: 'Recurring expense not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { name, amountPaise, categoryId, recurrence, dueDay, isActive, notes } = body;

  if (name !== undefined) {
    const parsedName = parseNonEmptyString(name, 200);
    if (!parsedName) {
      res.status(400).json({ error: 'name must be a non-empty string' });
      return;
    }
    rec.name = parsedName;
  }

  if (amountPaise !== undefined) {
    const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
    if (parsedAmount === null) {
      res.status(400).json({ error: 'amountPaise must be a positive integer' });
      return;
    }
    rec.amountPaise = parsedAmount;
  }

  if (categoryId !== undefined) {
    if (typeof categoryId !== 'string' || !categoryId.trim()) {
      res.status(400).json({ error: 'Invalid categoryId', code: 'INVALID_CATEGORY' });
      return;
    }
    const trimmedCat = categoryId.trim();
    const catExists = db.categories.some(
      (c) => c.id === trimmedCat && (c.userId === userId || c.userId === 'usr_atif_default')
    );
    if (!catExists) {
      res.status(400).json({ error: 'Referenced category does not exist or belongs to another user', code: 'INVALID_CATEGORY' });
      return;
    }
    rec.categoryId = trimmedCat;
  }

  if (recurrence !== undefined) {
    const parsedRecurrence = parseEnum(recurrence, ALLOWED_RECURRENCES);
    if (!parsedRecurrence) {
      res.status(400).json({ error: 'Invalid recurrence' });
      return;
    }
    rec.recurrence = parsedRecurrence;
  }

  if (dueDay !== undefined) {
    const parsedDueDay = parsePositiveInt(dueDay, 1, 31);
    if (parsedDueDay === null) {
      res.status(400).json({ error: 'dueDay must be an integer between 1 and 31' });
      return;
    }
    rec.dueDay = parsedDueDay;
  }

  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'isActive must be a boolean' });
      return;
    }
    rec.isActive = isActive;
  }

  if (notes !== undefined) {
    const parsedNotes = parseOptionalString(notes, 1000);
    if (parsedNotes === null) {
      res.status(400).json({ error: 'notes must be a string' });
      return;
    }
    rec.notes = parsedNotes;
  }

  rec.updatedAt = new Date().toISOString();
  try {
    await dbService.save();
    res.json({
      ...rec,
      categoryName: db.categories.find((c) => c.id === rec.categoryId)?.name || 'Fixed Expense',
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/finance/recurring/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const index = db.recurringExpenses.findIndex(
    (r) => r.id === req.params.id && canAccess(r.userId, userId)
  );

  if (index === -1) {
    res.status(404).json({ error: 'Recurring expense not found' });
    return;
  }

  db.recurringExpenses.splice(index, 1);
  try {
    await dbService.save();
    res.json({ success: true, message: 'Recurring expense removed' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Bills & Payment Tracker
// ----------------------------------------------------
financeRouter.get('/finance/bills', (req: Request, res: Response) => {
  const auth = getAuth(req);
  const userId = auth.userId;
  dbService.ensureUserWorkspace(userId, auth);
  dbService.checkRecurringBills(userId);
  const db = dbService.getRaw();

  const statusFilter = req.query.status as string;

  let bills = db.bills.filter((b) => b.userId === userId && !b.deletedAt);
  if (statusFilter && statusFilter !== 'ALL') {
    if (statusFilter === 'UNPAID') {
      bills = bills.filter((b) => b.status === 'UNPAID' || b.status === 'OVERDUE');
    } else {
      bills = bills.filter((b) => b.status === statusFilter);
    }
  }

  const mapped = bills
    .map((b) => ({
      ...b,
      categoryName: db.categories.find((c) => c.id === b.categoryId)?.name || 'Bill',
      categoryColor: db.categories.find((c) => c.id === b.categoryId)?.color || '#6366f1',
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  res.json(mapped);
});

financeRouter.post('/finance/bills', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { name, amountPaise, categoryId, dueDate, notes } = body;

  const parsedName = parseNonEmptyString(name, 200);
  if (!parsedName) {
    res.status(400).json({ error: 'Bill name is required' });
    return;
  }

  const parsedAmount = parsePositiveInt(amountPaise, 1, 1_000_000_000);
  if (parsedAmount === null) {
    res.status(400).json({ error: 'Valid positive integer amountPaise is required' });
    return;
  }

  const parsedDueDate = parseIsoDate(dueDate);
  if (!parsedDueDate) {
    res.status(400).json({ error: 'Valid dueDate (YYYY-MM-DD) is required' });
    return;
  }

  const parsedNotes = parseOptionalString(notes, 1000);
  if (parsedNotes === null) {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  const todayStr = getTodayDateString(DEFAULT_TIMEZONE);
  const isPastDue = parsedDueDate < todayStr;
  const periodKey = parsedDueDate.substring(0, 7);
  const rawCatName = typeof body.categoryName === 'string' && body.categoryName.trim() ? body.categoryName.trim() : null;
  let resolvedCategoryId: string | null = null;

  if (typeof categoryId === 'string' && categoryId.trim()) {
    const directMatch = db.categories.find((c) => c.id === categoryId.trim() && (c.userId === userId || c.userId === 'usr_atif_default'));
    if (directMatch) {
      resolvedCategoryId = directMatch.id;
    } else {
      const nameMatch = db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          c.name.trim().toLowerCase() === categoryId.trim().toLowerCase()
      ) || db.categories.find(
        (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
          (c.name.toLowerCase().includes(categoryId.trim().toLowerCase()) || categoryId.trim().toLowerCase().includes(c.name.toLowerCase()))
      );
      if (nameMatch) {
        resolvedCategoryId = nameMatch.id;
      }
    }
  }

  if (!resolvedCategoryId && rawCatName) {
    const nameMatch = db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        c.name.trim().toLowerCase() === rawCatName.toLowerCase()
    ) || db.categories.find(
      (c) => (c.userId === userId || c.userId === 'usr_atif_default') &&
        (c.name.toLowerCase().includes(rawCatName.toLowerCase()) || rawCatName.toLowerCase().includes(c.name.toLowerCase()))
    );
    if (nameMatch) {
      resolvedCategoryId = nameMatch.id;
    }
  }

  if (!resolvedCategoryId) {
    resolvedCategoryId = dbService.getFallbackCategoryId(userId);
  }

  const newBill: Bill = {
    id: `bill_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    recurringExpenseId: null,
    name: parsedName,
    amountPaise: parsedAmount,
    categoryId: resolvedCategoryId,
    dueDate: parsedDueDate,
    status: isPastDue ? 'OVERDUE' : 'UNPAID',
    paymentDate: null,
    notes: parsedNotes,
    periodKey,
    deletedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.bills.unshift(newBill);
  try {
    await dbService.save();
    res.status(201).json({
      ...newBill,
      categoryName: db.categories.find((c) => c.id === newBill.categoryId)?.name || 'Bill',
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.post('/finance/bills/:id/pay', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { paidDate, paymentMethod, notes, idempotencyKey } = body;

  let validPaidDate: string | undefined;
  if (paidDate !== undefined && paidDate !== '') {
    const parsed = parseIsoDate(paidDate);
    if (!parsed) {
      res.status(400).json({ error: 'paidDate must be YYYY-MM-DD' });
      return;
    }
    validPaidDate = parsed;
  }

  const parsedMethod =
    paymentMethod === undefined ? 'upi_bank' : parseEnum(paymentMethod, ALLOWED_PAYMENT_METHODS);
  if (!parsedMethod) {
    res.status(400).json({ error: 'Invalid paymentMethod' });
    return;
  }

  const parsedNotes = parseOptionalString(notes, 1000);
  if (parsedNotes === null) {
    res.status(400).json({ error: 'notes must be a string' });
    return;
  }

  const parsedIdemKey =
    typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim().slice(0, 128)
      : undefined;

  try {
    const result = dbService.markBillAsPaid(
      userId,
      req.params.id,
      validPaidDate,
      parsedMethod,
      parsedNotes,
      parsedIdemKey
    );
    if (!result.success) {
      res.status(400).json({ error: result.error });
      return;
    }
    await dbService.flush();

    const db = dbService.getRaw();
    const bill = result.bill!;
    res.json({
      success: true,
      bill: {
        ...bill,
        categoryName: db.categories.find((c) => c.id === bill.categoryId)?.name || 'Bill',
      },
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.post('/finance/bills/:id/undo', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  try {
    const result = dbService.undoBillPayment(userId, req.params.id);
    if (!result.success) {
      res.status(400).json({ error: result.error });
      return;
    }
    await dbService.flush();

    const db = dbService.getRaw();
    const bill = result.bill!;
    res.json({
      success: true,
      bill: {
        ...bill,
        categoryName: db.categories.find((c) => c.id === bill.categoryId)?.name || 'Bill',
      },
    });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/finance/bills/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const bill = db.bills.find(
    (b) => b.id === req.params.id && canAccess(b.userId, userId) && !b.deletedAt
  );

  if (!bill) {
    res.status(404).json({ error: 'Bill not found' });
    return;
  }

  const nowIso = new Date().toISOString();
  bill.deletedAt = nowIso;
  bill.updatedAt = nowIso;
  for (const exp of db.expenseTransactions) {
    if (canAccess(exp.userId, userId) && exp.billId === bill.id && !exp.deletedAt) {
      exp.deletedAt = nowIso;
    }
  }

  try {
    await dbService.save();
    res.json({ success: true, message: 'Bill moved to trash' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.get('/finance/payments-history', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const history = db.paymentHistory
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.paidDate.localeCompare(a.paidDate));
  res.json(history);
});

// ----------------------------------------------------
// Savings Goals
// ----------------------------------------------------
financeRouter.get('/finance/savings-goals', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const goals = db.savingsGoals
    .filter((g) => g.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(goals);
});

financeRouter.post('/finance/savings-goals', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { title, targetPaise, savedPaise, targetDate, color } = body;

  const parsedTitle = parseNonEmptyString(title, 150);
  if (!parsedTitle) {
    res.status(400).json({ error: 'Savings goal title is required' });
    return;
  }
  const parsedTarget = parsePositiveInt(targetPaise, 100, 1_000_000_000);
  if (parsedTarget === null) {
    res.status(400).json({ error: 'targetPaise must be a positive integer' });
    return;
  }
  const parsedSaved = savedPaise === undefined ? 0 : parseNonNegativeInt(savedPaise, 1_000_000_000);
  if (parsedSaved === null) {
    res.status(400).json({ error: 'savedPaise must be a non-negative integer' });
    return;
  }

  let parsedDate: string | null = null;
  if (targetDate !== undefined && targetDate !== null && targetDate !== '') {
    parsedDate = parseIsoDate(targetDate);
    if (!parsedDate) {
      res.status(400).json({ error: 'targetDate must be YYYY-MM-DD' });
      return;
    }
  }

  const nowIso = new Date().toISOString();
  const created: SavingsGoal = {
    id: `sav_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    title: parsedTitle,
    targetPaise: parsedTarget,
    savedPaise: parsedSaved,
    targetDate: parsedDate,
    color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : '#10b981',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.savingsGoals.unshift(created);
  try {
    await dbService.save();
    res.status(201).json(created);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/finance/savings-goals/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const goal = db.savingsGoals.find((g) => g.id === req.params.id && g.userId === userId);
  if (!goal) {
    res.status(404).json({ error: 'Savings goal not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const { title, targetPaise, savedPaise, targetDate, color } = body;

  if (title !== undefined) {
    const parsedTitle = parseNonEmptyString(title, 150);
    if (!parsedTitle) {
      res.status(400).json({ error: 'Invalid title' });
      return;
    }
    goal.title = parsedTitle;
  }
  if (targetPaise !== undefined) {
    const parsedTarget = parsePositiveInt(targetPaise, 100, 1_000_000_000);
    if (parsedTarget === null) {
      res.status(400).json({ error: 'Invalid targetPaise' });
      return;
    }
    goal.targetPaise = parsedTarget;
  }
  if (savedPaise !== undefined) {
    const parsedSaved = parseNonNegativeInt(savedPaise, 1_000_000_000);
    if (parsedSaved === null) {
      res.status(400).json({ error: 'Invalid savedPaise' });
      return;
    }
    goal.savedPaise = parsedSaved;
  }
  if (targetDate !== undefined) {
    if (targetDate === null || targetDate === '') {
      goal.targetDate = null;
    } else {
      const parsedDate = parseIsoDate(targetDate);
      if (!parsedDate) {
        res.status(400).json({ error: 'targetDate must be YYYY-MM-DD' });
        return;
      }
      goal.targetDate = parsedDate;
    }
  }
  if (color !== undefined && typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    goal.color = color.trim();
  }

  goal.updatedAt = new Date().toISOString();
  try {
    await dbService.save();
    res.json(goal);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.post('/finance/savings-goals/:id/contribute', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const goal = db.savingsGoals.find((g) => g.id === req.params.id && g.userId === userId);
  if (!goal) {
    res.status(404).json({ error: 'Savings goal not found' });
    return;
  }
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const delta = Number(body.deltaPaise);
  if (!Number.isFinite(delta) || !Number.isInteger(delta) || delta === 0) {
    res.status(400).json({ error: 'deltaPaise must be a non-zero integer' });
    return;
  }
  if (goal.savedPaise + delta < 0) {
    res.status(400).json({ error: 'Cannot withdraw more than current saved amount' });
    return;
  }
  goal.savedPaise = goal.savedPaise + delta;
  goal.updatedAt = new Date().toISOString();
  try {
    await dbService.save();
    res.json(goal);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/finance/savings-goals/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const idx = db.savingsGoals.findIndex(
    (g) => g.id === req.params.id && canAccess(g.userId, userId)
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Savings goal not found' });
    return;
  }
  db.savingsGoals.splice(idx, 1);
  try {
    await dbService.save();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// ENVELOPE BUDGETING
// ----------------------------------------------------
financeRouter.get('/envelopes', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const monthKey = typeof req.query.monthKey === 'string' ? req.query.monthKey : undefined;
  const envelopes = dbService.getEnvelopes(userId, monthKey);
  res.json(envelopes);
});

financeRouter.post('/envelopes', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }
    const allowedFields = new Set([
      'name',
      'categoryName',
      'categoryId',
      'allocatedPaise',
      'monthKey',
      'color',
      'notes',
    ]);
    const unknownFields = Object.keys(body).filter((k) => !allowedFields.has(k));
    if (unknownFields.length > 0) {
      res.status(400).json({ error: `Unknown field(s) in envelope create: ${unknownFields.join(', ')}` });
      return;
    }
    const name = parseNonEmptyString(body.name || body.categoryName, 120);
    if (!name) {
      res.status(400).json({ error: 'Valid envelope name is required' });
      return;
    }
    const allocatedPaise = body.allocatedPaise ?? 0;
    if (
      typeof allocatedPaise !== 'number' ||
      !Number.isSafeInteger(allocatedPaise) ||
      allocatedPaise < 0 ||
      allocatedPaise > 1_000_000_000_000
    ) {
      res.status(400).json({ error: 'allocatedPaise must be a non-negative safe integer within maximum bounds' });
      return;
    }
    if (body.monthKey !== undefined && (typeof body.monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(body.monthKey.trim()))) {
      res.status(400).json({ error: 'monthKey must use YYYY-MM format' });
      return;
    }
    if (body.categoryId !== undefined && body.categoryId !== null && !parseNonEmptyString(body.categoryId, 128)) {
      res.status(400).json({ error: 'Invalid categoryId' });
      return;
    }
    const env = dbService.saveEnvelope(userId, {
      name,
      categoryId: body.categoryId ?? null,
      allocatedPaise,
      monthKey: body.monthKey ? body.monthKey.trim() : undefined,
      color: typeof body.color === 'string' ? body.color.trim().slice(0, 32) : '#6366f1',
      notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '',
    });
    await dbService.flush();
    res.status(201).json(env);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/envelopes/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const id = parseNonEmptyString(req.params.id, 128);
    if (!id) {
      res.status(400).json({ error: 'Valid envelope id is required' });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }

    const allowedFields = new Set([
      'name',
      'categoryId',
      'allocatedPaise',
      'monthKey',
      'color',
      'notes',
      'deletedAt',
    ]);
    const unknownFields = Object.keys(body).filter((k) => !allowedFields.has(k));
    if (unknownFields.length > 0) {
      res.status(400).json({ error: `Unknown field(s) in envelope update: ${unknownFields.join(', ')}` });
      return;
    }

    const patch: Record<string, unknown> = { id };
    if (body.name !== undefined) {
      const name = parseNonEmptyString(body.name, 120);
      if (!name) {
        res.status(400).json({ error: 'Envelope name must be a non-empty string' });
        return;
      }
      patch.name = name;
    }
    if (body.categoryId !== undefined) {
      if (body.categoryId !== null && !parseNonEmptyString(body.categoryId, 128)) {
        res.status(400).json({ error: 'Invalid categoryId' });
        return;
      }
      patch.categoryId = body.categoryId;
    }
    if (body.allocatedPaise !== undefined) {
      if (
        typeof body.allocatedPaise !== 'number' ||
        !Number.isInteger(body.allocatedPaise) ||
        body.allocatedPaise < 0
      ) {
        res.status(400).json({ error: 'allocatedPaise must be a non-negative integer' });
        return;
      }
      patch.allocatedPaise = body.allocatedPaise;
    }
    if (body.monthKey !== undefined) {
      if (typeof body.monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(body.monthKey.trim())) {
        res.status(400).json({ error: 'monthKey must use YYYY-MM format' });
        return;
      }
      patch.monthKey = body.monthKey.trim();
    }
    if (body.color !== undefined) {
      const color = parseOptionalString(body.color, 32);
      if (color === null && body.color !== null) {
        res.status(400).json({ error: 'Invalid color' });
        return;
      }
      patch.color = color ?? '#6366f1';
    }
    if (body.notes !== undefined) {
      const notes = parseOptionalString(body.notes, 500);
      if (notes === null && body.notes !== null) {
        res.status(400).json({ error: 'Invalid notes' });
        return;
      }
      patch.notes = notes ?? '';
    }
    if (body.deletedAt !== undefined) {
      if (body.deletedAt !== null && !parseIsoDate(String(body.deletedAt).slice(0, 10))) {
        res.status(400).json({ error: 'Invalid deletedAt' });
        return;
      }
      patch.deletedAt = body.deletedAt;
    }

    const env = dbService.saveEnvelope(userId, patch);
    await dbService.flush();
    res.json(env);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/envelopes/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const { id } = req.params;
    const ok = dbService.deleteEnvelope(userId, id);
    if (!ok) {
      res.status(404).json({ error: 'Envelope not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Envelope moved to trash' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.post('/envelopes/transfer', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const { fromId, toId, amountPaise } = req.body || {};
  const parsedFromId = parseNonEmptyString(fromId, 128);
  const parsedToId = parseNonEmptyString(toId, 128);
  const parsedAmount = parsePositiveInt(amountPaise, 1, 1000000000000);
  if (!parsedFromId || !parsedToId || !parsedAmount) {
    res.status(400).json({ error: 'Valid fromId, toId, and positive integer amountPaise are required' });
    return;
  }
  if (parsedFromId === parsedToId) {
    res.status(400).json({ error: 'Cannot transfer funds to the same envelope' });
    return;
  }
  try {
    const result = dbService.transferEnvelopeFunds(userId, parsedFromId, parsedToId, parsedAmount);
    if (!result.success) {
      res.status(400).json({ error: result.error || 'Failed to transfer envelope funds' });
      return;
    }
    await dbService.flush();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// SUBSCRIPTIONS
// ----------------------------------------------------
financeRouter.get('/subscriptions', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const subs = dbService.getSubscriptions(userId);
  res.json(subs);
});

financeRouter.post('/subscriptions', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }
    const allowedFields = new Set([
      'name',
      'amountPaise',
      'categoryId',
      'billingCycle',
      'nextRenewalDate',
      'reminderDays',
      'autoRenew',
      'status',
      'websiteUrl',
      'notes',
    ]);
    const unknownFields = Object.keys(body).filter((k) => !allowedFields.has(k));
    if (unknownFields.length > 0) {
      res.status(400).json({ error: `Unknown field(s) in subscription create: ${unknownFields.join(', ')}` });
      return;
    }
    const name = parseNonEmptyString(body.name, 120);
    if (!name) {
      res.status(400).json({ error: 'Valid subscription name is required' });
      return;
    }
    const amountPaise = body.amountPaise ?? 0;
    if (
      typeof amountPaise !== 'number' ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise < 0 ||
      amountPaise > 1_000_000_000_000
    ) {
      res.status(400).json({ error: 'amountPaise must be a non-negative safe integer within maximum bounds' });
      return;
    }
    const billingCycle =
      body.billingCycle !== undefined
        ? parseEnum(body.billingCycle, ['monthly', 'quarterly', 'yearly'] as const)
        : 'monthly';
    if (!billingCycle) {
      res.status(400).json({ error: 'Invalid billingCycle' });
      return;
    }
    const nextRenewalDate =
      body.nextRenewalDate !== undefined ? parseIsoDate(body.nextRenewalDate) : undefined;
    if (body.nextRenewalDate !== undefined && !nextRenewalDate) {
      res.status(400).json({ error: 'nextRenewalDate must be a valid YYYY-MM-DD calendar date' });
      return;
    }
    const reminderDays = body.reminderDays !== undefined ? body.reminderDays : 3;
    if (
      typeof reminderDays !== 'number' ||
      !Number.isInteger(reminderDays) ||
      reminderDays < 0 ||
      reminderDays > 365
    ) {
      res.status(400).json({ error: 'reminderDays must be an integer between 0 and 365' });
      return;
    }
    if (body.autoRenew !== undefined && typeof body.autoRenew !== 'boolean') {
      res.status(400).json({ error: 'autoRenew must be a boolean' });
      return;
    }
    const status =
      body.status !== undefined
        ? parseEnum(body.status, ['active', 'paused', 'cancelled'] as const)
        : 'active';
    if (!status) {
      res.status(400).json({ error: 'Invalid subscription status' });
      return;
    }
    const categoryId =
      body.categoryId !== undefined ? parseNonEmptyString(body.categoryId, 128) : 'cat_subscriptions';
    if (!categoryId) {
      res.status(400).json({ error: 'Invalid categoryId' });
      return;
    }
    const websiteUrl =
      body.websiteUrl !== undefined ? parseOptionalString(body.websiteUrl, 500) : '';
    if (websiteUrl === null && body.websiteUrl !== null) {
      res.status(400).json({ error: 'Invalid websiteUrl' });
      return;
    }
    const notes = body.notes !== undefined ? parseOptionalString(body.notes, 500) : '';
    if (notes === null && body.notes !== null) {
      res.status(400).json({ error: 'Invalid notes' });
      return;
    }

    const sub = dbService.saveSubscription(userId, {
      name,
      amountPaise,
      categoryId,
      billingCycle,
      nextRenewalDate: nextRenewalDate ?? undefined,
      reminderDays,
      autoRenew: body.autoRenew !== false,
      status,
      websiteUrl: websiteUrl ?? '',
      notes: notes ?? '',
    });
    await dbService.flush();
    res.status(201).json(sub);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.put('/subscriptions/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const id = parseNonEmptyString(req.params.id, 128);
    if (!id) {
      res.status(400).json({ error: 'Valid subscription id is required' });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }

    const allowedFields = new Set([
      'name',
      'amountPaise',
      'categoryId',
      'billingCycle',
      'nextRenewalDate',
      'reminderDays',
      'autoRenew',
      'status',
      'websiteUrl',
      'notes',
      'deletedAt',
    ]);
    const unknownFields = Object.keys(body).filter((k) => !allowedFields.has(k));
    if (unknownFields.length > 0) {
      res.status(400).json({ error: `Unknown field(s) in subscription update: ${unknownFields.join(', ')}` });
      return;
    }

    const patch: Record<string, unknown> = { id };
    if (body.name !== undefined) {
      const name = parseNonEmptyString(body.name, 120);
      if (!name) {
        res.status(400).json({ error: 'Subscription name must be a non-empty string' });
        return;
      }
      patch.name = name;
    }
    if (body.amountPaise !== undefined) {
      if (
        typeof body.amountPaise !== 'number' ||
        !Number.isInteger(body.amountPaise) ||
        body.amountPaise < 0
      ) {
        res.status(400).json({ error: 'amountPaise must be a non-negative integer' });
        return;
      }
      patch.amountPaise = body.amountPaise;
    }
    if (body.categoryId !== undefined) {
      const categoryId = parseNonEmptyString(body.categoryId, 128);
      if (!categoryId) {
        res.status(400).json({ error: 'Invalid categoryId' });
        return;
      }
      patch.categoryId = categoryId;
    }
    if (body.billingCycle !== undefined) {
      const billingCycle = parseEnum(body.billingCycle, ['monthly', 'quarterly', 'yearly'] as const);
      if (!billingCycle) {
        res.status(400).json({ error: 'Invalid billingCycle' });
        return;
      }
      patch.billingCycle = billingCycle;
    }
    if (body.nextRenewalDate !== undefined) {
      const nextRenewalDate = parseIsoDate(body.nextRenewalDate);
      if (!nextRenewalDate) {
        res.status(400).json({ error: 'nextRenewalDate must be a valid YYYY-MM-DD calendar date' });
        return;
      }
      patch.nextRenewalDate = nextRenewalDate;
    }
    if (body.reminderDays !== undefined) {
      if (
        typeof body.reminderDays !== 'number' ||
        !Number.isInteger(body.reminderDays) ||
        body.reminderDays < 0 ||
        body.reminderDays > 365
      ) {
        res.status(400).json({ error: 'reminderDays must be an integer between 0 and 365' });
        return;
      }
      patch.reminderDays = body.reminderDays;
    }
    if (body.autoRenew !== undefined) {
      if (typeof body.autoRenew !== 'boolean') {
        res.status(400).json({ error: 'autoRenew must be a boolean' });
        return;
      }
      patch.autoRenew = body.autoRenew;
    }
    if (body.status !== undefined) {
      const status = parseEnum(body.status, ['active', 'paused', 'cancelled'] as const);
      if (!status) {
        res.status(400).json({ error: 'Invalid subscription status' });
        return;
      }
      patch.status = status;
    }
    if (body.websiteUrl !== undefined) {
      const websiteUrl = parseOptionalString(body.websiteUrl, 500);
      if (websiteUrl === null && body.websiteUrl !== null) {
        res.status(400).json({ error: 'Invalid websiteUrl' });
        return;
      }
      patch.websiteUrl = websiteUrl ?? '';
    }
    if (body.notes !== undefined) {
      const notes = parseOptionalString(body.notes, 500);
      if (notes === null && body.notes !== null) {
        res.status(400).json({ error: 'Invalid notes' });
        return;
      }
      patch.notes = notes ?? '';
    }
    if (body.deletedAt !== undefined) {
      if (body.deletedAt !== null && !parseIsoDate(String(body.deletedAt).slice(0, 10))) {
        res.status(400).json({ error: 'Invalid deletedAt' });
        return;
      }
      patch.deletedAt = body.deletedAt;
    }

    const sub = dbService.saveSubscription(userId, patch);
    await dbService.flush();
    res.json(sub);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

financeRouter.delete('/subscriptions/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const { id } = req.params;
    const ok = dbService.deleteSubscription(userId, id);
    if (!ok) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Subscription moved to trash' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Student Budget Manager (/api/finance/student-budgets)
// ----------------------------------------------------
const handleStudentBudgetError = (res: Response, err: unknown): void => {
  if (err instanceof StudentBudgetApiError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Student budget operation failed';
  res.status(400).json({ error: msg, code: 'VALIDATION_ERROR' });
};

financeRouter.get('/finance/student-budgets/profiles', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const summaries = await studentBudgetService.listProfilesWithSummaries(userId);
    res.json({ profiles: summaries });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['displayName', 'currencyCode', 'timezone', 'budgetMode', 'planningDurationMonths', 'planningStartMonth', 'notes', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.createProfile(userId, idemp, {
      displayName: requireNonEmptyStr(body.displayName, 'displayName', 120),
      currencyCode: requireCurrency(body.currencyCode),
      timezone: optionalStr(body.timezone, 'timezone', 64) || DEFAULT_TIMEZONE,
      ...(body.budgetMode !== undefined ? { budgetMode: requireBudgetMode(body.budgetMode) } : {}),
      ...(body.planningDurationMonths !== undefined ? { planningDurationMonths: requireCoverageMonths('custom', body.planningDurationMonths) } : {}),
      ...(body.planningStartMonth !== undefined ? { planningStartMonth: requireMonthKey(body.planningStartMonth, 'planningStartMonth') } : {}),
      notes: optionalStr(body.notes, 'notes', 500),
    });
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/profiles/:studentId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const summary = await studentBudgetService.getProfileSummary(userId, req.params.studentId);
    res.json(summary);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['displayName', 'timezone', 'notes']));
    const updated = await studentBudgetService.updateProfile(userId, req.params.studentId, {
      ...(body.displayName !== undefined ? { displayName: requireNonEmptyStr(body.displayName, 'displayName', 120) } : {}),
      ...(body.timezone !== undefined ? { timezone: requireNonEmptyStr(body.timezone, 'timezone', 64) } : {}),
      ...(body.notes !== undefined ? { notes: optionalStr(body.notes, 'notes', 500) } : {}),
    });
    res.json(updated);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/archive', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json(await studentBudgetService.archiveProfile(userId, req.params.studentId));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/restore', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json(await studentBudgetService.restoreProfile(userId, req.params.studentId));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/profiles/:studentId/plans', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json({ plans: await studentBudgetService.listPlans(userId, req.params.studentId) });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/plans', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(
      body,
      new Set([
        'cadence',
        'coverageMonths',
        'plannedMonthlyAmountMinor',
        'currencyCode',
        'effectiveFromMonth',
        'expectedNextReceiptDate',
        'allocationMode',
        'idempotencyKey',
      ])
    );
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const cadence = requireCadence(body.cadence);
    const { result, statusCode } = await studentBudgetService.createPlan(
      userId,
      req.params.studentId,
      idemp,
      {
        cadence,
        coverageMonths: requireCoverageMonths(cadence, body.coverageMonths),
        plannedMonthlyAmountMinor: requirePositiveMinor(body.plannedMonthlyAmountMinor, 'plannedMonthlyAmountMinor'),
        currencyCode: requireCurrency(body.currencyCode),
        effectiveFromMonth: requireMonthKey(body.effectiveFromMonth, 'effectiveFromMonth'),
        expectedNextReceiptDate:
          body.expectedNextReceiptDate !== undefined && body.expectedNextReceiptDate !== null
            ? requireCalendarDate(body.expectedNextReceiptDate, 'expectedNextReceiptDate')
            : null,
        allocationMode: requireAllocationMode(body.allocationMode ?? 'equal'),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/receipts', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(
      body,
      new Set([
        'planId',
        'receivedAmountMinor',
        'oneTimeExpensesMinor',
        'oneTimeItems',
        'currencyCode',
        'receivedDate',
        'coverageStartMonth',
        'coverageMonths',
        'allocationMode',
        'allocations',
        'sourceLabel',
        'note',
        'idempotencyKey',
      ])
    );
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const coverageMonths = body.coverageMonths;
    if (typeof coverageMonths !== 'number' || !Number.isSafeInteger(coverageMonths) || coverageMonths < 1 || coverageMonths > 24) {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'coverageMonths must be between 1 and 24.');
    }
    const { result, statusCode } = await studentBudgetService.recordReceipt(
      userId,
      req.params.studentId,
      idemp,
      {
        planId: optionalStr(body.planId, 'planId', 128) ?? null,
        receivedAmountMinor: requirePositiveMinor(body.receivedAmountMinor, 'receivedAmountMinor'),
        oneTimeExpensesMinor:
          body.oneTimeExpensesMinor !== undefined
            ? requireNonNegativeMinor(body.oneTimeExpensesMinor, 'oneTimeExpensesMinor')
            : 0,
        oneTimeItems: parseOneTimeItems(body.oneTimeItems),
        currencyCode: requireCurrency(body.currencyCode),
        receivedDate: requireCalendarDate(body.receivedDate, 'receivedDate'),
        coverageStartMonth: requireMonthKey(body.coverageStartMonth, 'coverageStartMonth'),
        coverageMonths,
        allocationMode: requireAllocationMode(body.allocationMode ?? 'equal'),
        customAllocations: parseCustomAllocations(body.allocations),
        sourceLabel: optionalStr(body.sourceLabel, 'sourceLabel', 120),
        note: optionalStr(body.note, 'note', 500),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/receipts/:receiptId/reverse', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const reason = optionalStr(body.reason, 'reason', 240) ?? 'Owner reversal';
    res.json(
      await studentBudgetService.reverseReceipt(userId, req.params.studentId, req.params.receiptId, reason)
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/profiles/:studentId/periods', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json({ periods: await studentBudgetService.listPeriods(userId, req.params.studentId) });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/profiles/:studentId/periods/:monthKey', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const monthKey = requireMonthKey(req.params.monthKey, 'monthKey');
    res.json(await studentBudgetService.getPeriodDetails(userId, req.params.studentId, monthKey));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/periods/:monthKey/expenses', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const monthKey = requireMonthKey(req.params.monthKey, 'monthKey');
    const body = assertPlainObject(req.body);
    rejectUnknownFields(
      body,
      new Set([
        'date',
        'amountMinorUnits',
        'currencyCode',
        'categoryId',
        'categoryName',
        'description',
        'paymentMethod',
        'useEmergencyReserve',
        'notes',
        'idempotencyKey',
      ])
    );
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.recordExpense(
      userId,
      req.params.studentId,
      monthKey,
      idemp,
      {
        date: requireCalendarDate(body.date, 'date'),
        amountMinorUnits: requirePositiveMinor(body.amountMinorUnits, 'amountMinorUnits'),
        currencyCode: requireCurrency(body.currencyCode),
        categoryId: optionalStr(body.categoryId, 'categoryId', 128) ?? null,
        categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80),
        description: requireNonEmptyStr(body.description, 'description', 200),
        paymentMethod: optionalPaymentMethod(body.paymentMethod),
        useEmergencyReserve: body.useEmergencyReserve === true,
        notes: optionalStr(body.notes, 'notes', 500),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId/expenses/:expenseId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['amountMinorUnits', 'categoryName', 'description', 'date', 'periodId', 'useEmergencyReserve', 'notes']));
    res.json(
      await studentBudgetService.updateExpense(userId, req.params.studentId, req.params.expenseId, {
        ...(body.amountMinorUnits !== undefined ? { amountMinorUnits: requirePositiveMinor(body.amountMinorUnits, 'amountMinorUnits') } : {}),
        ...(body.categoryName !== undefined ? { categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80) } : {}),
        ...(body.description !== undefined ? { description: requireNonEmptyStr(body.description, 'description', 200) } : {}),
        ...(body.date !== undefined ? { date: requireCalendarDate(body.date, 'date') } : {}),
        ...(body.periodId !== undefined ? { periodId: requireMonthKey(body.periodId, 'periodId') } : {}),
        ...(typeof body.useEmergencyReserve === 'boolean' ? { useEmergencyReserve: body.useEmergencyReserve } : {}),
        ...(body.notes !== undefined ? { notes: optionalStr(body.notes, 'notes', 500) } : {}),
      })
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/expenses/:expenseId/reverse', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['reason']));
    const reason = requireNonEmptyStr(body.reason, 'reason', 250);
    res.json(await studentBudgetService.reverseExpense(userId, req.params.studentId, req.params.expenseId, reason));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/transfers', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['fromMonthKey', 'toMonthKey', 'amountMinorUnits', 'reason', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.approveTransfer(
      userId,
      req.params.studentId,
      idemp,
      {
        fromMonthKey: requireMonthKey(body.fromMonthKey, 'fromMonthKey'),
        toMonthKey: requireMonthKey(body.toMonthKey, 'toMonthKey'),
        amountMinorUnits: requirePositiveMinor(body.amountMinorUnits, 'amountMinorUnits'),
        reason: requireNonEmptyStr(body.reason, 'reason', 250),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/savings-movements', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(
      body,
      new Set(['periodId', 'goalId', 'type', 'amountMinorUnits', 'date', 'note', 'idempotencyKey', 'creditToMonthlyAllowance', 'useEmergencyReserve'])
    );
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    if (body.type !== 'deposit' && body.type !== 'withdrawal') {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'type must be deposit or withdrawal.');
    }
    if (body.creditToMonthlyAllowance !== undefined && typeof body.creditToMonthlyAllowance !== 'boolean') {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'creditToMonthlyAllowance must be a boolean.');
    }
    const { result, statusCode } = await studentBudgetService.recordSavingsMovement(
      userId,
      req.params.studentId,
      idemp,
      {
        periodId: body.periodId ? requireMonthKey(body.periodId, 'periodId') : null,
        goalId: body.goalId ? requireNonEmptyStr(body.goalId, 'goalId', 128) : null,
        type: body.type,
        creditToMonthlyAllowance: Boolean(body.creditToMonthlyAllowance),
        amountMinorUnits: requirePositiveMinor(body.amountMinorUnits, 'amountMinorUnits'),
        date: requireCalendarDate(body.date, 'date'),
        note: requireNonEmptyStr(body.note, 'note', 250),
        ...(typeof body.useEmergencyReserve === 'boolean' ? { useEmergencyReserve: body.useEmergencyReserve } : {}),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/periods/:monthKey/close', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const monthKey = requireMonthKey(req.params.monthKey, 'monthKey');
    const body = assertPlainObject(req.body ?? {});
    rejectUnknownFields(body, new Set(['carryForwardUnspent']));
    const carryForwardUnspent = body.carryForwardUnspent === true;
    res.json(await studentBudgetService.closePeriod(userId, req.params.studentId, monthKey, carryForwardUnspent));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/periods/:monthKey/reopen', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const monthKey = requireMonthKey(req.params.monthKey, 'monthKey');
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['reason']));
    res.json(
      await studentBudgetService.reopenPeriod(
        userId,
        req.params.studentId,
        monthKey,
        requireNonEmptyStr(body.reason, 'reason', 250)
      )
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/profiles/:studentId/report', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json(await studentBudgetService.getStudentReport(userId, req.params.studentId));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/recurring', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['title', 'categoryName', 'amountMinor', 'currencyCode', 'frequency', 'intervalDays', 'startDate', 'endDate', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.createRecurringRule(userId, req.params.studentId, idemp, {
      title: requireNonEmptyStr(body.title, 'title', 120),
      categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80),
      amountMinor: requirePositiveMinor(body.amountMinor, 'amountMinor'),
      currencyCode: requireCurrency(body.currencyCode),
      frequency: requireRecurringFrequency(body.frequency),
      ...(body.intervalDays !== undefined ? { intervalDays: requireIntervalDays(body.intervalDays) } : {}),
      startDate: requireCalendarDate(body.startDate, 'startDate'),
      endDate: body.endDate ? requireCalendarDate(body.endDate, 'endDate') : null,
    });
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId/recurring/:ruleId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['title', 'categoryName', 'amountMinor', 'frequency', 'intervalDays', 'endDate', 'status']));
    if (body.status !== undefined && body.status !== 'active' && body.status !== 'paused') {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'status must be active or paused.');
    }
    res.json(
      await studentBudgetService.updateRecurringRule(userId, req.params.studentId, req.params.ruleId, {
        ...(body.title !== undefined ? { title: requireNonEmptyStr(body.title, 'title', 120) } : {}),
        ...(body.categoryName !== undefined ? { categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80) } : {}),
        ...(body.amountMinor !== undefined ? { amountMinor: requirePositiveMinor(body.amountMinor, 'amountMinor') } : {}),
        ...(body.frequency !== undefined ? { frequency: requireRecurringFrequency(body.frequency) } : {}),
        ...(body.intervalDays !== undefined ? { intervalDays: requireIntervalDays(body.intervalDays) } : {}),
        ...(body.endDate !== undefined ? { endDate: body.endDate ? requireCalendarDate(body.endDate, 'endDate') : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      })
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/recurring/:ruleId/confirm', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body ?? {});
    rejectUnknownFields(body, new Set(['dueDate', 'useEmergencyReserve', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.confirmRecurringExpense(
      userId,
      req.params.studentId,
      req.params.ruleId,
      idemp,
      {
        ...(body.dueDate !== undefined ? { dueDate: requireCalendarDate(body.dueDate, 'dueDate') } : {}),
        useEmergencyReserve: body.useEmergencyReserve === true,
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/savings-goals', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['name', 'targetAmountMinor', 'currencyCode', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.createSavingsGoal(userId, req.params.studentId, idemp, {
      name: requireNonEmptyStr(body.name, 'name', 120),
      targetAmountMinor: requirePositiveMinor(body.targetAmountMinor, 'targetAmountMinor'),
      currencyCode: requireCurrency(body.currencyCode),
    });
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId/savings-goals/:goalId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['name', 'targetAmountMinor']));
    res.json(
      await studentBudgetService.updateSavingsGoal(userId, req.params.studentId, req.params.goalId, {
        ...(body.name !== undefined ? { name: requireNonEmptyStr(body.name, 'name', 120) } : {}),
        ...(body.targetAmountMinor !== undefined ? { targetAmountMinor: requirePositiveMinor(body.targetAmountMinor, 'targetAmountMinor') } : {}),
      })
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/savings-goals/:goalId/archive', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json(await studentBudgetService.archiveSavingsGoal(userId, req.params.studentId, req.params.goalId));
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId/emergency-reserve', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['amountMinor']));
    res.json(
      await studentBudgetService.setEmergencyReserve(
        userId,
        req.params.studentId,
        requireNonNegativeMinor(body.amountMinor, 'amountMinor')
      )
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.patch('/finance/student-budgets/profiles/:studentId/planning-mode', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['budgetMode', 'planningDurationMonths', 'planningStartMonth']));
    res.json(
      await studentBudgetService.setBudgetMode(userId, req.params.studentId, {
        budgetMode: requireBudgetMode(body.budgetMode),
        ...(body.planningDurationMonths !== undefined
          ? { planningDurationMonths: requireCoverageMonths('custom', body.planningDurationMonths) }
          : {}),
        ...(body.planningStartMonth !== undefined
          ? { planningStartMonth: requireMonthKey(body.planningStartMonth, 'planningStartMonth') }
          : {}),
      })
    );
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/commitments', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['title', 'categoryName', 'amountMinor', 'currencyCode', 'kind', 'dueDate', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    if (body.kind !== 'one_time' && body.kind !== 'recurring') {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'kind must be one_time or recurring.');
    }
    const { result, statusCode } = await studentBudgetService.createFixedCommitment(userId, req.params.studentId, idemp, {
      title: requireNonEmptyStr(body.title, 'title', 120),
      categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80),
      amountMinor: requirePositiveMinor(body.amountMinor, 'amountMinor'),
      currencyCode: requireCurrency(body.currencyCode),
      kind: body.kind,
      dueDate: requireCalendarDate(body.dueDate, 'dueDate'),
    });
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/commitments/:commitmentId/pay', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body ?? {});
    rejectUnknownFields(body, new Set(['paidDate', 'useEmergencyReserve', 'idempotencyKey']));
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.payFixedCommitment(
      userId,
      req.params.studentId,
      req.params.commitmentId,
      idemp,
      {
        paidDate: requireCalendarDate(body.paidDate, 'paidDate'),
        ...(typeof body.useEmergencyReserve === 'boolean' ? { useEmergencyReserve: body.useEmergencyReserve } : {}),
      }
    );
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.delete('/finance/student-budgets/profiles/:studentId/commitments/:commitmentId', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    await studentBudgetService.deleteFixedCommitment(userId, req.params.studentId, req.params.commitmentId);
    res.json({ deleted: true });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/profiles/:studentId/reallocate', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['coverageMonths', 'startMonth']));
    res.json({
      periods: await studentBudgetService.reallocatePlanDuration(userId, req.params.studentId, {
        coverageMonths: requireCoverageMonths('custom', body.coverageMonths),
        ...(body.startMonth !== undefined ? { startMonth: requireMonthKey(body.startMonth, 'startMonth') } : {}),
      }),
    });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.get('/finance/student-budgets/allowance-link', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const link = await studentBudgetService.getAllowanceLink(userId);
    res.json({ link });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/allowance-link/connect', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(body, new Set(['studentId']));
    const studentId = requireNonEmptyStr(body.studentId, 'studentId', 128);
    res.json({ link: await studentBudgetService.connectAllowanceLink(userId, studentId) });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/allowance-link/disconnect', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    res.json({ link: await studentBudgetService.disconnectAllowanceLink(userId) });
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));

financeRouter.post('/finance/student-budgets/allowance-sync/expense', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const body = assertPlainObject(req.body);
    rejectUnknownFields(
      body,
      new Set(['externalExpenseId', 'action', 'expectedStudentId', 'revision', 'date', 'amountMinorUnits', 'currencyCode', 'categoryName', 'description', 'expectedUpdatedAt', 'notes', 'idempotencyKey'])
    );
    if (body.action !== 'upsert' && body.action !== 'delete') {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'action must be upsert or delete.');
    }
    if (body.revision !== undefined && (typeof body.revision !== 'number' || !Number.isSafeInteger(body.revision) || body.revision < 1)) {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'revision must be a positive integer.');
    }
    const idemp = extractIdempotencyKey(req.headers['idempotency-key'], body.idempotencyKey);
    const { result, statusCode } = await studentBudgetService.syncAllowanceExpense(userId, idemp, {
      externalExpenseId: requireNonEmptyStr(body.externalExpenseId, 'externalExpenseId', 128),
      action: body.action,
      ...(body.expectedStudentId !== undefined && body.expectedStudentId !== null
        ? { expectedStudentId: requireNonEmptyStr(body.expectedStudentId, 'expectedStudentId', 128) }
        : {}),
      ...(body.revision !== undefined ? { revision: body.revision } : {}),
      ...(body.date !== undefined && body.date !== null ? { date: requireCalendarDate(body.date, 'date') } : {}),
      ...(body.amountMinorUnits !== undefined && body.amountMinorUnits !== null
        ? {
            amountMinorUnits:
              body.action === 'delete'
                ? requireNonNegativeMinor(body.amountMinorUnits, 'amountMinorUnits')
                : requirePositiveMinor(body.amountMinorUnits, 'amountMinorUnits'),
          }
        : {}),
      currencyCode: requireCurrency(body.currencyCode),
      ...(body.categoryName !== undefined && body.categoryName !== null
        ? { categoryName: requireNonEmptyStr(body.categoryName, 'categoryName', 80) }
        : {}),
      ...(body.description !== undefined && body.description !== null
        ? { description: requireNonEmptyStr(body.description, 'description', 200) }
        : {}),
      ...(body.expectedUpdatedAt ? { expectedUpdatedAt: optionalStr(body.expectedUpdatedAt, 'expectedUpdatedAt', 64) ?? null } : {}),
      notes: optionalStr(body.notes, 'notes', 500),
    });
    res.status(statusCode).json(result);
  } catch (err) {
    handleStudentBudgetError(res, err);
  }
}));


