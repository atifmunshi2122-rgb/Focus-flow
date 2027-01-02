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

export const authRouter = Router();

// ----------------------------------------------------
// User & Settings
// ----------------------------------------------------
authRouter.get('/auth/me', (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { user, settings } = dbService.ensureUserWorkspace(auth.userId, auth);
  res.json({ user, settings });
});

authRouter.put('/settings', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const auth = getAuth(req);
  const { settings } = dbService.ensureUserWorkspace(auth.userId, auth);

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const {
    currency,
    pomodoroWorkDuration,
    shortBreakDuration,
    longBreakDuration,
    autoSwitchSessions,
    soundEnabled,
    theme,
    themeConfig,
    savedThemes,
    activeSavedThemeId,
    googleSpreadsheetId,
    lastSyncedAt,
    dailyFocusGoalMinutes,
    weeklyFocusGoalMinutes,
    monthlyBudgetPaise,
    dailySpendingLimitPaise,
    dailyLimitRolloverEnabled,
    dailyLimitOverspendMode,
    categoryBudgets,
    dashboardLayout,
    notificationPrefs,
    favoriteStyleIds,
    favoriteThemeIds,
    keyboardShortcutsEnabled,
    studyRoomCustomization,
    studyPlannerSettings,
    avatarConfig,
  } = body;

  if (currency !== undefined) {
    const parsedCurrency = parseEnum(currency, ALLOWED_CURRENCIES);
    if (!parsedCurrency) {
      res.status(400).json({ error: 'Invalid currency code' });
      return;
    }
    settings.currency = parsedCurrency;
  }

  if (pomodoroWorkDuration !== undefined) {
    const parsedWork = parsePositiveInt(pomodoroWorkDuration, 1, 180);
    if (parsedWork === null) {
      res.status(400).json({ error: 'pomodoroWorkDuration must be a whole number between 1 and 180' });
      return;
    }
    settings.pomodoroWorkDuration = parsedWork;
  }

  if (shortBreakDuration !== undefined) {
    const parsedShort = parsePositiveInt(shortBreakDuration, 1, 60);
    if (parsedShort === null) {
      res.status(400).json({ error: 'shortBreakDuration must be a whole number between 1 and 60' });
      return;
    }
    settings.shortBreakDuration = parsedShort;
  }

  if (longBreakDuration !== undefined) {
    const parsedLong = parsePositiveInt(longBreakDuration, 1, 120);
    if (parsedLong === null) {
      res.status(400).json({ error: 'longBreakDuration must be a whole number between 1 and 120' });
      return;
    }
    settings.longBreakDuration = parsedLong;
  }

  if (autoSwitchSessions !== undefined) {
    if (typeof autoSwitchSessions !== 'boolean') {
      res.status(400).json({ error: 'autoSwitchSessions must be a boolean' });
      return;
    }
    settings.autoSwitchSessions = autoSwitchSessions;
  }

  if (soundEnabled !== undefined) {
    if (typeof soundEnabled !== 'boolean') {
      res.status(400).json({ error: 'soundEnabled must be a boolean' });
      return;
    }
    settings.soundEnabled = soundEnabled;
  }

  if (theme !== undefined) {
    const parsedTheme = parseEnum(theme, ALLOWED_THEMES);
    if (!parsedTheme) {
      res.status(400).json({ error: 'Invalid theme mode' });
      return;
    }
    settings.theme = parsedTheme;
  }

  if (themeConfig !== undefined) {
    if (typeof themeConfig !== 'object' || themeConfig === null || Array.isArray(themeConfig)) {
      res.status(400).json({ error: 'Invalid themeConfig object' });
      return;
    }
    settings.themeConfig = themeConfig as Record<string, unknown>;
  }

  if (savedThemes !== undefined) {
    if (!Array.isArray(savedThemes)) {
      res.status(400).json({ error: 'savedThemes must be an array' });
      return;
    }
    settings.savedThemes = savedThemes as Array<Record<string, unknown>>;
  }

  if (activeSavedThemeId !== undefined) {
    if (activeSavedThemeId !== null && typeof activeSavedThemeId !== 'string') {
      res.status(400).json({ error: 'Invalid activeSavedThemeId' });
      return;
    }
    settings.activeSavedThemeId = activeSavedThemeId;
  }

  if (googleSpreadsheetId !== undefined) {
    if (googleSpreadsheetId !== null && typeof googleSpreadsheetId !== 'string') {
      res.status(400).json({ error: 'Invalid googleSpreadsheetId' });
      return;
    }
    settings.googleSpreadsheetId = googleSpreadsheetId ?? undefined;
  }

  if (lastSyncedAt !== undefined) {
    if (lastSyncedAt !== null && typeof lastSyncedAt !== 'string') {
      res.status(400).json({ error: 'Invalid lastSyncedAt' });
      return;
    }
    settings.lastSyncedAt = lastSyncedAt ?? undefined;
  }

  if (dailyFocusGoalMinutes !== undefined) {
    const parsedGoal = parsePositiveInt(dailyFocusGoalMinutes, 5, 720);
    if (parsedGoal === null) {
      res.status(400).json({ error: 'dailyFocusGoalMinutes must be between 5 and 720' });
      return;
    }
    settings.dailyFocusGoalMinutes = parsedGoal;
  }

  if (weeklyFocusGoalMinutes !== undefined) {
    const parsedWeekly = parsePositiveInt(weeklyFocusGoalMinutes, 30, 5040);
    if (parsedWeekly === null) {
      res.status(400).json({ error: 'weeklyFocusGoalMinutes must be between 30 and 5040' });
      return;
    }
    settings.weeklyFocusGoalMinutes = parsedWeekly;
  }

  if (monthlyBudgetPaise !== undefined) {
    const parsedBudget = parseNonNegativeInt(monthlyBudgetPaise, 1_000_000_000);
    if (parsedBudget === null) {
      res.status(400).json({ error: 'monthlyBudgetPaise must be a non-negative integer' });
      return;
    }
    settings.monthlyBudgetPaise = parsedBudget;
  }

  if (dailySpendingLimitPaise !== undefined) {
    const parsedDailyLimit = parseNonNegativeInt(dailySpendingLimitPaise, 1_000_000_000);
    if (parsedDailyLimit === null) {
      res.status(400).json({ error: 'dailySpendingLimitPaise must be a non-negative integer' });
      return;
    }
    (settings as unknown as Record<string, unknown>).dailySpendingLimitPaise = parsedDailyLimit;
  }

  if (dailyLimitRolloverEnabled !== undefined) {
    if (typeof dailyLimitRolloverEnabled !== 'boolean') {
      res.status(400).json({ error: 'dailyLimitRolloverEnabled must be a boolean' });
      return;
    }
    (settings as unknown as Record<string, unknown>).dailyLimitRolloverEnabled = dailyLimitRolloverEnabled;
  }

  if (dailyLimitOverspendMode !== undefined) {
    if (
      dailyLimitOverspendMode !== 'next_day' &&
      dailyLimitOverspendMode !== 'monthly_pool' &&
      dailyLimitOverspendMode !== 'none'
    ) {
      res.status(400).json({ error: 'dailyLimitOverspendMode must be next_day, monthly_pool, or none' });
      return;
    }
    (settings as unknown as Record<string, unknown>).dailyLimitOverspendMode = dailyLimitOverspendMode;
  }

  if (categoryBudgets !== undefined) {
    if (typeof categoryBudgets !== 'object' || categoryBudgets === null || Array.isArray(categoryBudgets)) {
      res.status(400).json({ error: 'categoryBudgets must be a key-value map' });
      return;
    }
    const cleanMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(categoryBudgets as Record<string, unknown>)) {
      const parsedVal = parseNonNegativeInt(v, 1_000_000_000);
      if (parsedVal === null) {
        res.status(400).json({ error: `Invalid budget value for category ${k}` });
        return;
      }
      cleanMap[k] = parsedVal;
    }
    settings.categoryBudgets = cleanMap;
  }

  if (dashboardLayout !== undefined) {
    if (typeof dashboardLayout !== 'object' || dashboardLayout === null || Array.isArray(dashboardLayout)) {
      res.status(400).json({ error: 'Invalid dashboardLayout object' });
      return;
    }
    settings.dashboardLayout = dashboardLayout as Record<string, unknown>;
  }

  for (const extraKey of [
    'dashboardLayoutsByViewport',
    'navigationPrefs',
    'visualEffectsPrefs',
    'accessibilityPrefs',
    'moduleSyncSettings',
  ] as const) {
    const val = (req.body as Record<string, unknown>)[extraKey];
    if (val !== undefined) {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        res.status(400).json({ error: `Invalid ${extraKey} object` });
        return;
      }
      (settings as unknown as Record<string, unknown>)[extraKey] = val as Record<string, unknown>;
    }
  }

  if (notificationPrefs !== undefined) {
    if (typeof notificationPrefs !== 'object' || notificationPrefs === null || Array.isArray(notificationPrefs)) {
      res.status(400).json({ error: 'Invalid notificationPrefs object' });
      return;
    }
    settings.notificationPrefs = notificationPrefs as Record<string, unknown>;
  }

  if (favoriteStyleIds !== undefined) {
    if (!Array.isArray(favoriteStyleIds) || !favoriteStyleIds.every((x) => typeof x === 'string')) {
      res.status(400).json({ error: 'favoriteStyleIds must be an array of strings' });
      return;
    }
    settings.favoriteStyleIds = favoriteStyleIds;
  }

  if (favoriteThemeIds !== undefined) {
    if (!Array.isArray(favoriteThemeIds) || !favoriteThemeIds.every((x) => typeof x === 'string')) {
      res.status(400).json({ error: 'favoriteThemeIds must be an array of strings' });
      return;
    }
    settings.favoriteThemeIds = favoriteThemeIds;
  }

  if (keyboardShortcutsEnabled !== undefined) {
    if (typeof keyboardShortcutsEnabled !== 'boolean') {
      res.status(400).json({ error: 'keyboardShortcutsEnabled must be a boolean' });
      return;
    }
    settings.keyboardShortcutsEnabled = keyboardShortcutsEnabled;
  }

  if (studyRoomCustomization !== undefined) {
    if (typeof studyRoomCustomization !== 'object' || studyRoomCustomization === null || Array.isArray(studyRoomCustomization)) {
      res.status(400).json({ error: 'studyRoomCustomization must be an object' });
      return;
    }
    settings.studyRoomCustomization = studyRoomCustomization as Record<string, unknown>;
  }

  if (studyPlannerSettings !== undefined) {
    if (typeof studyPlannerSettings !== 'object' || studyPlannerSettings === null || Array.isArray(studyPlannerSettings)) {
      res.status(400).json({ error: 'studyPlannerSettings must be an object' });
      return;
    }
    settings.studyPlannerSettings = studyPlannerSettings as Record<string, unknown>;
  }

  if (avatarConfig !== undefined) {
    // Strictly validate against approved catalog & never trust client-supplied modelUrl
    settings.avatarConfig = validateAndSanitizeAvatarConfig(avatarConfig) as unknown as Record<string, unknown>;
  }

  try {
    await dbService.save();
    res.json({ success: true, settings });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

authRouter.post('/reseed', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  try {
    dbService.reseed(userId);
    await dbService.flush();
    res.json({ success: true, message: 'Workspace reset to starter seed data' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// Unified Dashboard
// ----------------------------------------------------
authRouter.get('/dashboard', (req: Request, res: Response) => {
  const auth = getAuth(req);
  const userId = auth.userId;
  dbService.ensureUserWorkspace(userId, auth);
  dbService.checkRecurringBills(userId);
  const db = dbService.getRaw();

  const userSettings = db.userSettings.find((s) => s.userId === userId);
  const tz = userSettings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const currentMonthKey = todayStr.substring(0, 7);
  const weekStartStr = getStartOfWeek(todayStr);

  // 1. Focus metrics
  const userSessions = db.focusSessions.filter((s) => s.userId === userId);
  const todaySessions = userSessions.filter((s) => formatDateInTimezone(s.startedAt, tz) === todayStr && s.completed);
  const weekSessions = userSessions.filter(
    (s) => s.completed && s.mode === 'work' && formatDateInTimezone(s.startedAt, tz) >= weekStartStr
  );

  const getSessionDurationSecs = (s: FocusSession) =>
    typeof s.actualDurationSeconds === 'number' && !Number.isNaN(s.actualDurationSeconds)
      ? s.actualDurationSeconds
      : typeof s.durationSeconds === 'number' && !Number.isNaN(s.durationSeconds)
        ? s.durationSeconds
        : (s.durationMinutes || 0) * 60;
  const todayFocusSeconds = todaySessions
    .filter((s) => s.mode === 'work')
    .reduce((acc, s) => acc + getSessionDurationSecs(s), 0);
  const weeklyFocusMinutes = Math.round(
    weekSessions.reduce((acc, s) => acc + getSessionDurationSecs(s), 0) / 60
  );
  const completedPomodoroSessions = todaySessions.filter((s) => s.mode === 'work').length;
  const streak = calculateBoundedStreakDays(userSessions, tz);
  const bestStreakDays = computeBestStreakDays(userSessions, tz);

  // Tasks summary (exclude trashed)
  const activeTasks = db.tasks.filter((t) => t.userId === userId && !t.deletedAt);
  const completedTasksCount = activeTasks.filter((t) => t.status === 'completed').length;
  const pendingTasksCount = activeTasks.filter((t) => t.status !== 'completed').length;

  // 2. Financial Metrics for current month & today (exclude trashed)
  const activeIncomes = db.incomeTransactions.filter(
    (inc) => inc.userId === userId && !inc.deletedAt
  );
  const currentIncomes = activeIncomes.filter((inc) => inc.date.startsWith(currentMonthKey));
  const monthlyIncomePaise = currentIncomes.reduce((acc, inc) => acc + inc.amountPaise, 0);
  const todayIncomePaise = activeIncomes
    .filter((inc) => inc.date === todayStr)
    .reduce((acc, inc) => acc + inc.amountPaise, 0);

  const activeExpenses = db.expenseTransactions.filter(
    (exp) => exp.userId === userId && !exp.deletedAt
  );
  const currentExpenses = activeExpenses.filter((exp) => exp.date.startsWith(currentMonthKey));
  const monthlyExpensesPaise = currentExpenses.reduce((acc, exp) => acc + exp.amountPaise, 0);
  const todayExpensesPaise = activeExpenses
    .filter((exp) => exp.date === todayStr)
    .reduce((acc, exp) => acc + exp.amountPaise, 0);
  const todayVariableExpensesPaise = activeExpenses
    .filter((exp) => exp.date === todayStr && exp.type !== 'fixed' && !exp.billId)
    .reduce((acc, exp) => acc + exp.amountPaise, 0);

  const fixedExpensesPaise = currentExpenses
    .filter((e) => e.type === 'fixed')
    .reduce((acc, e) => acc + e.amountPaise, 0);

  const variableExpensesPaise = currentExpenses
    .filter((e) => e.type === 'variable')
    .reduce((acc, e) => acc + e.amountPaise, 0);

  const remainingBalancePaise = monthlyIncomePaise - monthlyExpensesPaise;

  // 3. Bills metrics (exclude trashed)
  const activeBills = db.bills.filter((b) => b.userId === userId && !b.deletedAt);
  const currentBills = activeBills.filter(
    (b) => b.periodKey === currentMonthKey || b.status === 'OVERDUE'
  );

  const paidBillsCount = currentBills.filter((b) => b.status === 'PAID').length;
  const unpaidBillsCount = currentBills.filter(
    (b) => b.status === 'UNPAID' || b.status === 'OVERDUE'
  ).length;

  const totalPaidAmountPaise = currentBills
    .filter((b) => b.status === 'PAID')
    .reduce((acc, b) => acc + b.amountPaise, 0);

  const totalUnpaidAmountPaise = currentBills
    .filter((b) => b.status === 'UNPAID' || b.status === 'OVERDUE')
    .reduce((acc, b) => acc + b.amountPaise, 0);

  const upcomingPayments = activeBills
    .filter((b) => b.status === 'UNPAID' || b.status === 'OVERDUE')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 5);

  const recentIncome = currentIncomes.map((inc) => ({
    id: inc.id,
    type: 'income' as const,
    name: inc.source,
    category: inc.category,
    amountPaise: inc.amountPaise,
    date: inc.date,
    notes: inc.notes,
  }));

  const recentExpense = currentExpenses.map((exp) => ({
    id: exp.id,
    type: exp.type as 'fixed' | 'variable',
    name: exp.description,
    category:
      db.categories.find(
        (c) => c.id === exp.categoryId && (c.userId === userId || c.userId === 'usr_atif_default')
      )?.name ||
      (exp.type === 'fixed' ? 'Fixed Expense' : 'Uncategorized'),
    amountPaise: exp.amountPaise,
    date: exp.date,
    notes: exp.notes,
    paymentMethod: exp.paymentMethod,
  }));

  const recentTransactions = [...recentIncome, ...recentExpense]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  res.json({
    todayFocusMinutes: Math.round(todayFocusSeconds / 60),
    weeklyFocusMinutes,
    completedPomodoroSessions,
    focusStreakDays: streak,
    bestStreakDays,
    completedTasksCount,
    pendingTasksCount,
    todayIncomePaise,
    todayExpensesPaise,
    todayVariableExpensesPaise,
    monthlyIncomePaise,
    monthlyExpensesPaise,
    fixedExpensesPaise,
    variableExpensesPaise,
    remainingBalancePaise,
    paidBillsCount,
    unpaidBillsCount,
    totalPaidAmountPaise,
    totalUnpaidAmountPaise,
    upcomingPayments,
    recentTransactions,
  });
});


// ----------------------------------------------------
// Trash & Restore
// ----------------------------------------------------
authRouter.get('/trash', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();

  const items = [
    ...db.tasks
      .filter((t) => t.userId === userId && t.deletedAt)
      .map((t) => ({
        id: t.id,
        entityType: 'task' as const,
        title: t.title,
        subtitle: `Task · ${t.priority} priority`,
        deletedAt: t.deletedAt!,
      })),
    ...db.incomeTransactions
      .filter((i) => i.userId === userId && i.deletedAt)
      .map((i) => ({
        id: i.id,
        entityType: 'income' as const,
        title: i.source,
        subtitle: `Income · ${i.date}`,
        amountPaise: i.amountPaise,
        deletedAt: i.deletedAt!,
      })),
    ...db.expenseTransactions
      .filter((e) => e.userId === userId && e.deletedAt)
      .map((e) => ({
        id: e.id,
        entityType: 'expense' as const,
        title: e.description,
        subtitle: `Expense · ${e.date}`,
        amountPaise: e.amountPaise,
        deletedAt: e.deletedAt!,
      })),
    ...db.bills
      .filter((b) => b.userId === userId && b.deletedAt)
      .map((b) => ({
        id: b.id,
        entityType: 'bill' as const,
        title: b.name,
        subtitle: `Bill · Due ${b.dueDate}`,
        amountPaise: b.amountPaise,
        deletedAt: b.deletedAt!,
      })),
    ...(db.timeBlocks || [])
      .filter((tb) => tb.userId === userId && tb.deletedAt)
      .map((tb) => ({
        id: tb.id,
        entityType: 'time_block' as const,
        title: tb.title,
        subtitle: `Time Block · ${tb.date}`,
        deletedAt: tb.deletedAt!,
      })),
    ...(db.envelopes || [])
      .filter((env) => env.userId === userId && env.deletedAt)
      .map((env) => ({
        id: env.id,
        entityType: 'envelope' as const,
        title: env.name,
        subtitle: `Envelope · ${env.monthKey}`,
        amountPaise: env.allocatedPaise,
        deletedAt: env.deletedAt!,
      })),
    ...(db.subscriptions || [])
      .filter((s) => s.userId === userId && s.deletedAt)
      .map((s) => ({
        id: s.id,
        entityType: 'subscription' as const,
        title: s.name,
        subtitle: `Subscription · ${s.billingCycle}`,
        amountPaise: s.amountPaise,
        deletedAt: s.deletedAt!,
      })),
  ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

  res.json(items);
});

authRouter.post('/trash/:entityType/:id/restore', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const { entityType, id } = req.params;
  const db = dbService.getRaw();

  if (entityType === 'task') {
    const item = db.tasks.find((t) => t.id === id && t.userId === userId && t.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed task not found' });
      return;
    }
    item.deletedAt = null;
    item.updatedAt = new Date().toISOString();
  } else if (entityType === 'income') {
    const item = db.incomeTransactions.find((i) => i.id === id && i.userId === userId && i.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed income not found' });
      return;
    }
    item.deletedAt = null;
  } else if (entityType === 'expense') {
    const item = db.expenseTransactions.find((e) => e.id === id && e.userId === userId && e.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed expense not found' });
      return;
    }
    item.deletedAt = null;
  } else if (entityType === 'bill') {
    const item = db.bills.find((b) => b.id === id && b.userId === userId && b.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed bill not found' });
      return;
    }
    item.deletedAt = null;
    for (const exp of db.expenseTransactions) {
      if (exp.userId === userId && exp.billId === item.id && exp.deletedAt) {
        exp.deletedAt = null;
      }
    }
  } else if (entityType === 'time_block') {
    const item = (db.timeBlocks || []).find((tb) => tb.id === id && tb.userId === userId && tb.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed time block not found' });
      return;
    }
    item.deletedAt = null;
    item.updatedAt = new Date().toISOString();
  } else if (entityType === 'envelope') {
    const item = (db.envelopes || []).find((env) => env.id === id && env.userId === userId && env.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed envelope not found' });
      return;
    }
    item.deletedAt = null;
    item.updatedAt = new Date().toISOString();
  } else if (entityType === 'subscription') {
    const item = (db.subscriptions || []).find((sub) => sub.id === id && sub.userId === userId && sub.deletedAt);
    if (!item) {
      res.status(404).json({ error: 'Trashed subscription not found' });
      return;
    }
    item.deletedAt = null;
    item.updatedAt = new Date().toISOString();
  } else {
    res.status(400).json({ error: 'Invalid entity type' });
    return;
  }

  try {
    await dbService.save();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

authRouter.delete('/trash/:entityType/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const { entityType, id } = req.params;
  const db = dbService.getRaw();

  if (entityType === 'task') {
    const idx = db.tasks.findIndex((t) => t.id === id && t.userId === userId && t.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed task not found' });
      return;
    }
    db.tasks.splice(idx, 1);
  } else if (entityType === 'income') {
    const idx = db.incomeTransactions.findIndex((i) => i.id === id && i.userId === userId && i.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed income not found' });
      return;
    }
    db.incomeTransactions.splice(idx, 1);
  } else if (entityType === 'expense') {
    const idx = db.expenseTransactions.findIndex((e) => e.id === id && e.userId === userId && e.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed expense not found' });
      return;
    }
    db.expenseTransactions.splice(idx, 1);
  } else if (entityType === 'bill') {
    const idx = db.bills.findIndex((b) => b.id === id && b.userId === userId && b.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed bill not found' });
      return;
    }
    const bill = db.bills[idx];
    db.expenseTransactions = db.expenseTransactions.filter(
      (e) => !(e.userId === userId && e.billId === bill.id)
    );
    db.paymentHistory = db.paymentHistory.filter(
      (p) => !(p.userId === userId && p.billId === bill.id)
    );
    db.bills.splice(idx, 1);
  } else if (entityType === 'time_block') {
    const idx = (db.timeBlocks || []).findIndex((tb) => tb.id === id && tb.userId === userId && tb.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed time block not found' });
      return;
    }
    db.timeBlocks.splice(idx, 1);
  } else if (entityType === 'envelope') {
    const idx = (db.envelopes || []).findIndex((env) => env.id === id && env.userId === userId && env.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed envelope not found' });
      return;
    }
    db.envelopes.splice(idx, 1);
  } else if (entityType === 'subscription') {
    const idx = (db.subscriptions || []).findIndex((sub) => sub.id === id && sub.userId === userId && sub.deletedAt);
    if (idx === -1) {
      res.status(404).json({ error: 'Trashed subscription not found' });
      return;
    }
    db.subscriptions.splice(idx, 1);
  } else {
    res.status(400).json({ error: 'Invalid entity type' });
    return;
  }

  try {
    await dbService.save();
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// ----------------------------------------------------
// WORKSPACE MANAGEMENT (CLEAN DATA)
// ----------------------------------------------------
authRouter.post('/workspace/clear', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    dbService.clearWorkspace(userId);
    await dbService.flush();
    res.json({ success: true, message: 'All transactions, tasks, bills, and demo data cleared successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// ----------------------------------------------------
// AUDIT LOGS
// ----------------------------------------------------
authRouter.get('/audit-logs', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const rawLimit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : 100;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, rawLimit)) : 100;
  const logs = dbService.getAuditLogs(userId, limit);
  res.json(logs);
});


// ----------------------------------------------------
// DATA RECOVERY & BACKUPS
// ----------------------------------------------------
authRouter.get('/backup/export', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const backup = dbService.exportUserData(userId);
  res.json(backup);
});

authRouter.post('/backup/restore', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = req.body;
  const result = dbService.restoreUserData(userId, body);
  if (!result.success) {
    res.status(400).json(result);
    return;
  }
  try {
    await dbService.flush();
    res.json(result);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// -------------------------------------------------------------
// 8. Emergency Profile & Asset Summary
// -------------------------------------------------------------
function sanitizeMaskedAccount(raw: any, index: number): MaskedAccountRecord {
  const institution = typeof raw?.institution === 'string' ? raw.institution.trim().slice(0, 128) : 'Financial Institution';
  const nickname = typeof raw?.nickname === 'string' ? raw.nickname.trim().slice(0, 128) : 'Account';
  const rawNum = typeof raw?.maskedNumber === 'string' ? raw.maskedNumber.trim() : (typeof raw?.accountNumber === 'string' ? raw.accountNumber.trim() : '');
  const digits = rawNum.replace(/\s+/g, '');
  const last4 = digits.length > 4 ? digits.slice(-4) : (digits || '••••');
  const maskedNumber = last4.startsWith('••••') ? last4 : `•••• ${last4}`;

  const validTypes = ['Savings', 'Checking', 'Fixed Deposit', 'Demat/Brokerage', 'Credit Card'];
  const accountType = validTypes.includes(raw?.accountType) ? raw.accountType : 'Savings';
  const nomineeName = typeof raw?.nomineeName === 'string' && raw.nomineeName.trim() ? raw.nomineeName.trim().slice(0, 128) : undefined;
  const notes = typeof raw?.notes === 'string' && raw.notes.trim() ? raw.notes.trim().slice(0, 500) : undefined;

  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id.slice(0, 64) : `acc_${Date.now()}_${index}`,
    institution,
    nickname,
    maskedNumber,
    accountType,
    nomineeName,
    notes,
  };
}

function sanitizeInsurancePolicy(raw: any, index: number): InsurancePolicyRecord {
  const provider = typeof raw?.provider === 'string' ? raw.provider.trim().slice(0, 128) : 'Insurance Provider';
  const rawNum = typeof raw?.policyNumber === 'string' ? raw.policyNumber.trim() : (typeof raw?.policyRef === 'string' ? raw.policyRef.trim() : '');
  const digits = rawNum.replace(/\s+/g, '');
  const last4 = digits.length > 4 ? digits.slice(-4) : (digits || '••••');
  const policyNumber = last4.startsWith('••••') ? last4 : `•••• ${last4}`;

  const policyType = typeof raw?.policyType === 'string' && raw.policyType.trim() ? raw.policyType.trim().slice(0, 64) : 'Health Insurance';
  const coverageAmountPaise = typeof raw?.coverageAmountPaise === 'number' && Number.isFinite(raw.coverageAmountPaise) && raw.coverageAmountPaise >= 0
    ? Math.min(raw.coverageAmountPaise, 100000000000)
    : 0;
  const emergencyHelpline = typeof raw?.emergencyHelpline === 'string' ? raw.emergencyHelpline.trim().slice(0, 64) : '';
  const nomineeName = typeof raw?.nomineeName === 'string' ? raw.nomineeName.trim().slice(0, 128) : '';

  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id.slice(0, 64) : `pol_${Date.now()}_${index}`,
    provider,
    policyNumber,
    policyType,
    coverageAmountPaise,
    emergencyHelpline,
    nomineeName,
  };
}

function sanitizeEmergencyContact(raw: any, index: number): NomineeContactRecord {
  return {
    id: typeof raw?.id === 'string' && raw.id ? raw.id.slice(0, 64) : `c_${Date.now()}_${index}`,
    name: typeof raw?.name === 'string' ? raw.name.trim().slice(0, 128) : 'Contact',
    relationship: typeof raw?.relationship === 'string' ? raw.relationship.trim().slice(0, 64) : 'Next-of-Kin',
    phone: typeof raw?.phone === 'string' ? raw.phone.trim().slice(0, 32) : '',
    email: typeof raw?.email === 'string' && raw.email.trim() ? raw.email.trim().slice(0, 128) : undefined,
    isPrimary: Boolean(raw?.isPrimary),
  };
}

authRouter.get('/emergency-profile', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const profile = await v18StorageService.getEmergencyProfile(auth.userId);
    res.json(
      profile || {
        id: `ep_${auth.userId}`,
        userId: auth.userId,
        accounts: [],
        policies: [],
        emergencyContacts: [],
        updatedAt: new Date().toISOString(),
      }
    );
  } catch {
    res.status(500).json({ error: 'Failed to retrieve emergency profile' });
  }
}));

authRouter.post('/emergency-profile', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};

  const rawAccounts = Array.isArray(body.accounts) ? body.accounts.slice(0, 50) : [];
  const rawPolicies = Array.isArray(body.policies) ? body.policies.slice(0, 50) : [];
  const rawContacts = Array.isArray(body.emergencyContacts)
    ? body.emergencyContacts.slice(0, 20)
    : Array.isArray(body.contacts)
      ? body.contacts.slice(0, 20)
      : [];

  const sanitizedAccounts = rawAccounts.map(sanitizeMaskedAccount);
  const sanitizedPolicies = rawPolicies.map(sanitizeInsurancePolicy);
  const sanitizedContacts = rawContacts.map(sanitizeEmergencyContact);

  const profile: EmergencyAssetProfile = {
    id: `ep_${auth.userId}`,
    userId: auth.userId,
    fullName: typeof body.fullName === 'string' && body.fullName.trim() ? body.fullName.trim().slice(0, 128) : undefined,
    bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim().slice(0, 16) : undefined,
    primaryHospital: typeof body.primaryHospital === 'string' && body.primaryHospital.trim() ? body.primaryHospital.trim().slice(0, 256) : undefined,
    accounts: sanitizedAccounts,
    policies: sanitizedPolicies,
    emergencyContacts: sanitizedContacts,
    contacts: sanitizedContacts,
    importantDocumentLocations: typeof body.importantDocumentLocations === 'string' && body.importantDocumentLocations.trim() ? body.importantDocumentLocations.trim().slice(0, 2000) : undefined,
    instructionsNote: typeof body.instructionsNote === 'string' && body.instructionsNote.trim() ? body.instructionsNote.trim().slice(0, 2000) : undefined,
    notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 2000) : undefined,
    updatedAt: new Date().toISOString(),
  };

  try {
    const saved = await v18StorageService.saveEmergencyProfile(auth.userId, profile);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

authRouter.put('/emergency-profile', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};

  const rawAccounts = Array.isArray(body.accounts) ? body.accounts.slice(0, 50) : [];
  const rawPolicies = Array.isArray(body.policies) ? body.policies.slice(0, 50) : [];
  const rawContacts = Array.isArray(body.emergencyContacts)
    ? body.emergencyContacts.slice(0, 20)
    : Array.isArray(body.contacts)
      ? body.contacts.slice(0, 20)
      : [];

  const sanitizedAccounts = rawAccounts.map(sanitizeMaskedAccount);
  const sanitizedPolicies = rawPolicies.map(sanitizeInsurancePolicy);
  const sanitizedContacts = rawContacts.map(sanitizeEmergencyContact);

  const profile: EmergencyAssetProfile = {
    id: `ep_${auth.userId}`,
    userId: auth.userId,
    fullName: typeof body.fullName === 'string' && body.fullName.trim() ? body.fullName.trim().slice(0, 128) : undefined,
    bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim().slice(0, 16) : undefined,
    primaryHospital: typeof body.primaryHospital === 'string' && body.primaryHospital.trim() ? body.primaryHospital.trim().slice(0, 256) : undefined,
    accounts: sanitizedAccounts,
    policies: sanitizedPolicies,
    emergencyContacts: sanitizedContacts,
    contacts: sanitizedContacts,
    importantDocumentLocations: typeof body.importantDocumentLocations === 'string' && body.importantDocumentLocations.trim() ? body.importantDocumentLocations.trim().slice(0, 2000) : undefined,
    instructionsNote: typeof body.instructionsNote === 'string' && body.instructionsNote.trim() ? body.instructionsNote.trim().slice(0, 2000) : undefined,
    notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 2000) : undefined,
    updatedAt: new Date().toISOString(),
  };

  try {
    const saved = await v18StorageService.saveEmergencyProfile(auth.userId, profile);
    await dbService.flush();
    res.json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

authRouter.delete('/emergency-profile', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteEmergencyProfile(auth.userId);
    await dbService.flush();
    res.json({ success });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

