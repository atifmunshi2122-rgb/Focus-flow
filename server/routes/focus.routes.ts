import {
  Router,
  asyncHandler,
  getAuth,
  canAccess,
  requireAuthUser,
  dbService,
} from './shared.js';
import { smartNotificationService } from '../services/smartNotificationService.js';
import {
  acquireGlobalActiveSessionLock,
  transitionGlobalActiveSessionLock,
} from '../unifiedRpgServerService.js';
import {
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

export const focusRouter = Router();

// ----------------------------------------------------
// Focus & Pomodoro
// ----------------------------------------------------
focusRouter.get('/focus/sessions', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const sessions = db.focusSessions
    .filter((s) => s.userId === userId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  res.json(sessions);
});

focusRouter.post('/focus/sessions', asyncHandler(async (req: Request, res: Response, _next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const {
    id,
    taskId,
    subjectCode,
    subjectId,
    topicId,
    activityType,
    mode,
    source,
    presetId,
    durationMinutes,
    durationSeconds,
    actualDurationSeconds,
    completed,
    status,
    interrupted,
    pauseCount,
    totalPauseSeconds,
    interruptionReason,
    startedAt,
    endedAt,
    endReason,
  } = body;

  const parsedMode = mode === undefined ? 'work' : parseEnum(mode, ALLOWED_FOCUS_MODES);
  if (!parsedMode) {
    res.status(400).json({ error: 'Invalid focus session mode' });
    return;
  }

  const parsedMinutes =
    durationMinutes === undefined ? 25 : parsePositiveInt(durationMinutes, 1, 1440);
  if (parsedMinutes === null) {
    res.status(400).json({ error: 'durationMinutes must be a positive integer between 1 and 1440' });
    return;
  }

  const parsedSeconds =
    durationSeconds === undefined
      ? parsedMinutes * 60
      : parsePositiveInt(durationSeconds, 1, 86400);
  if (parsedSeconds === null) {
    res.status(400).json({ error: 'durationSeconds must be a positive integer between 1 and 86400' });
    return;
  }

  if (completed !== undefined && typeof completed !== 'boolean') {
    res.status(400).json({ error: 'completed must be a boolean' });
    return;
  }

  if (taskId !== undefined && taskId !== null && typeof taskId !== 'string') {
    res.status(400).json({ error: 'Invalid taskId' });
    return;
  }

  const parsedStatus =
    status === undefined
      ? undefined
      : parseEnum(status, ['in_progress', 'completed', 'interrupted'] as const);
  if (status !== undefined && !parsedStatus) {
    res.status(400).json({ error: 'Invalid session status' });
    return;
  }

  const parsedEndReason =
    endReason === undefined || endReason === null
      ? null
      : parseEnum(endReason, ['completed', 'reset', 'skipped', 'abandoned'] as const);
  if (endReason !== undefined && endReason !== null && !parsedEndReason) {
    res.status(400).json({ error: 'Invalid endReason' });
    return;
  }

  const isCompleted =
    completed !== undefined
      ? completed
      : parsedStatus !== undefined
        ? parsedStatus === 'completed'
        : true;
  const resolvedStatus: 'in_progress' | 'completed' | 'interrupted' =
    parsedStatus || (isCompleted ? 'completed' : 'in_progress');

  const parsedActualDurationSeconds =
    actualDurationSeconds === undefined
      ? isCompleted
        ? parsedSeconds
        : 0
      : parseNonNegativeInt(actualDurationSeconds, 86400);
  if (parsedActualDurationSeconds === null) {
    res.status(400).json({ error: 'actualDurationSeconds must be a non-negative integer between 0 and 86400' });
    return;
  }

  const parsedPauseCount =
    pauseCount === undefined ? 0 : parseNonNegativeInt(pauseCount, 1000);
  if (parsedPauseCount === null) {
    res.status(400).json({ error: 'pauseCount must be a non-negative integer' });
    return;
  }

  const parsedTotalPauseSeconds =
    totalPauseSeconds === undefined ? 0 : parseNonNegativeInt(totalPauseSeconds, 86400);
  if (parsedTotalPauseSeconds === null) {
    res.status(400).json({ error: 'totalPauseSeconds must be a non-negative integer' });
    return;
  }

  const startIso =
    typeof startedAt === 'string' && !Number.isNaN(Date.parse(startedAt))
      ? startedAt
      : new Date().toISOString();
  const endIso: string | null =
    endedAt === null
      ? null
      : typeof endedAt === 'string' && !Number.isNaN(Date.parse(endedAt))
        ? endedAt
        : isCompleted
          ? new Date().toISOString()
          : null;

  const clientProvidedId =
    typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128 ? id.trim() : null;
  const resolvedSessionId =
    clientProvidedId || `foc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  const existing = clientProvidedId
    ? db.focusSessions.find((s) => s.id === resolvedSessionId && s.userId === userId)
    : undefined;
  const wasCompleted = Boolean(existing?.completed);
  if (existing && mode !== undefined && parsedMode !== existing.mode) {
    res.status(409).json({ error: 'Cannot change mode of an existing focus session.' });
    return;
  }
  const effectiveMode = existing ? existing.mode : parsedMode;

  if (!existing && !isCompleted) {
    const activeInDb = db.focusSessions.find(
      (s) =>
        s.userId === userId &&
        s.status === 'in_progress' &&
        !s.completed &&
        !(s as FocusSession & { deletedAt?: unknown }).deletedAt
    );
    if (activeInDb) {
      const activeStartMs = Date.parse(activeInDb.serverStartedAt || activeInDb.startedAt);
      const maxLifetimeMs = ((activeInDb.durationSeconds || 1500) + 3600) * 1000;
      if (Number.isFinite(activeStartMs) && Date.now() - activeStartMs <= maxLifetimeMs) {
        res.status(409).json({
          error: 'Another focus session is already in progress.',
          code: 'ACTIVE_SESSION_EXISTS',
          activeSessionId: activeInDb.id,
        });
        return;
      }
      activeInDb.status = 'interrupted';
      activeInDb.completed = false;
      activeInDb.endReason = 'abandoned';
      activeInDb.serverVerified = false;
    }
    const lockRes = await acquireGlobalActiveSessionLock(db, userId, {
      sessionId: resolvedSessionId,
      activityType: 'pomodoro',
    });
    if (lockRes.status === 'conflict') {
      res.status(409).json({
        error: 'Another focus session is already in progress.',
        code: 'ACTIVE_SESSION_EXISTS',
        activeSessionId: lockRes.lock?.sessionId,
      });
      return;
    }
  }

  let taskTitle: string | null | undefined = existing?.taskTitle;
  const resolvedTaskId = typeof taskId === 'string' && taskId.trim() ? taskId.trim() : null;
  const taskRecord = resolvedTaskId
    ? db.tasks.find((t) => t.id === resolvedTaskId && t.userId === userId && !t.deletedAt)
    : undefined;
  if (taskRecord) {
    taskTitle = taskRecord.title;
  }

  const resolvedSubjectCode = typeof subjectCode === 'string' && subjectCode.trim() ? subjectCode.trim() : null;
  const resolvedSubjectId = typeof subjectId === 'string' && subjectId.trim() ? subjectId.trim() : null;
  const resolvedTopicId = typeof topicId === 'string' && topicId.trim() ? topicId.trim() : null;
  const resolvedPresetId = typeof presetId === 'string' && presetId.trim() ? presetId.trim() : null;
  const resolvedActivityType =
    typeof activityType === 'string' && ['study', 'practice', 'theory', 'revision'].includes(activityType)
      ? (activityType as 'study' | 'practice' | 'theory' | 'revision')
      : null;
  const nowServerIso = new Date().toISOString();
  const serverStartedAt = existing?.serverStartedAt || nowServerIso;
  const clientSource = typeof source === 'string' ? source : undefined;

  let resolvedSource: string;
  let serverVerified = Boolean(existing?.serverVerified);
  let resolvedActualSeconds = parsedActualDurationSeconds;

  if (!existing) {
    if (isCompleted) {
      // Direct completed POST without prior in_progress server start cannot prove elapsed timer duration.
      resolvedSource =
        clientSource === 'manual_log' || clientSource === 'import'
          ? clientSource
          : 'unverified_direct';
      serverVerified = false;
    } else {
      resolvedSource = clientSource === 'stopwatch' ? 'stopwatch' : 'live_timer';
      serverVerified = false;
    }
  } else {
    resolvedSource = existing.source || 'unverified_direct';
    if (!wasCompleted && isCompleted) {
      const startMs = Date.parse(serverStartedAt);
      const elapsedSeconds = Number.isFinite(startMs)
        ? Math.max(0, Math.floor((Date.now() - startMs) / 1000))
        : 0;
      resolvedActualSeconds = Math.min(parsedActualDurationSeconds, elapsedSeconds + 15);
      const requiredSeconds = Math.max(300, Math.floor(Math.max(300, resolvedActualSeconds) * 0.8) - 15);
      serverVerified =
        effectiveMode === 'work' &&
        Boolean(existing.serverStartedAt) &&
        resolvedSource !== 'manual_log' &&
        resolvedSource !== 'import' &&
        resolvedSource !== 'unverified_direct' &&
        elapsedSeconds >= requiredSeconds;
    }
  }

  let pomodoroCounted = Boolean(existing?.pomodoroCounted);
  if (serverVerified && effectiveMode === 'work' && !pomodoroCounted && taskRecord) {
    taskRecord.completedPomodoros = (taskRecord.completedPomodoros || 0) + 1;
    taskRecord.updatedAt = new Date().toISOString();
    pomodoroCounted = true;
  }

  if (existing && (isCompleted || resolvedStatus === 'interrupted')) {
    await transitionGlobalActiveSessionLock(db, userId, {
      sessionId: resolvedSessionId,
      action: isCompleted ? 'complete' : 'abandon',
    }).catch(() => undefined);
  }

  const sessionPayload: FocusSession = {
    id: resolvedSessionId,
    userId,
    taskId: resolvedTaskId,
    taskTitle: taskTitle ?? null,
    subjectCode: resolvedSubjectCode,
    subjectId: resolvedSubjectId,
    topicId: resolvedTopicId,
    activityType: resolvedActivityType,
    mode: effectiveMode,
    presetId: resolvedPresetId,
    source: resolvedSource,
    serverStartedAt,
    serverVerified,
    pomodoroCounted,
    durationMinutes: parsedMinutes,
    durationSeconds: parsedSeconds,
    actualDurationSeconds: resolvedActualSeconds,
    completed: isCompleted,
    status: resolvedStatus,
    interrupted: typeof interrupted === 'boolean' ? interrupted : resolvedStatus === 'interrupted',
    pauseCount: parsedPauseCount,
    totalPauseSeconds: parsedTotalPauseSeconds,
    interruptionReason: typeof interruptionReason === 'string' ? interruptionReason.trim() : undefined,
    startedAt: existing?.startedAt || startIso,
    endedAt: endIso,
    endReason: parsedEndReason ?? (isCompleted ? 'completed' : null),
  };

  if (existing) {
    Object.assign(existing, sessionPayload);
  } else {
    db.focusSessions.push(sessionPayload);
  }

  try {
    await dbService.save();
    if (serverVerified && effectiveMode === 'work' && isCompleted && !existing?.completed) {
      void smartNotificationService
        .dispatchNotification({
          ownerUid: userId,
          category: 'focus',
          eventType: 'focus_session_completed',
          title: 'Focus Session Completed',
          body: `Completed ${parsedMinutes} min verified focus session${taskTitle ? ` on "${taskTitle}"` : ''}.`,
          severity: 'success',
          targetTab: 'focus',
          targetSubId: resolvedSessionId,
          idempotencyKey: `focus_done:${resolvedSessionId}`,
          bypassSelfGuard: true,
        })
        .catch(() => {});
    }
    res.status(existing ? 200 : 201).json(existing || sessionPayload);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.patch('/focus/sessions/:id', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { id } = req.params;
  const db = dbService.getRaw();
  const session = db.focusSessions.find((s) => s.id === id && s.userId === userId);
  if (!session) {
    res.status(404).json({ error: 'Focus session not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const wasCompleted = Boolean(session.completed);
  if (body.mode !== undefined && body.mode !== session.mode) {
    res.status(409).json({ error: 'Cannot change mode of an existing focus session.' });
    return;
  }

  if (body.status !== undefined) {
    const parsedStatus = parseEnum(body.status, ['in_progress', 'completed', 'interrupted'] as const);
    if (!parsedStatus) {
      res.status(400).json({ error: 'Invalid session status' });
      return;
    }
    session.status = parsedStatus;
    if (body.completed === undefined) {
      session.completed = parsedStatus === 'completed';
    }
  }

  if (body.completed !== undefined) {
    if (typeof body.completed !== 'boolean') {
      res.status(400).json({ error: 'completed must be a boolean' });
      return;
    }
    session.completed = body.completed;
    if (body.status === undefined) {
      session.status = body.completed ? 'completed' : 'interrupted';
    }
  }

  if (body.actualDurationSeconds !== undefined) {
    const parsedActual = parseNonNegativeInt(body.actualDurationSeconds, 86400);
    if (parsedActual === null) {
      res.status(400).json({ error: 'actualDurationSeconds must be a non-negative integer between 0 and 86400' });
      return;
    }
    session.actualDurationSeconds = parsedActual;
  }

  if (body.endedAt !== undefined) {
    if (body.endedAt === null) {
      session.endedAt = null;
    } else if (typeof body.endedAt === 'string' && !Number.isNaN(Date.parse(body.endedAt))) {
      session.endedAt = body.endedAt;
    } else {
      res.status(400).json({ error: 'Invalid endedAt timestamp' });
      return;
    }
  }

  if (body.endReason !== undefined) {
    if (body.endReason === null) {
      session.endReason = null;
    } else {
      const parsedEndReason = parseEnum(body.endReason, ['completed', 'reset', 'skipped', 'abandoned'] as const);
      if (!parsedEndReason) {
        res.status(400).json({ error: 'Invalid endReason' });
        return;
      }
      session.endReason = parsedEndReason;
    }
  }

  if (body.interrupted !== undefined) {
    session.interrupted = Boolean(body.interrupted);
  }

  if (body.pauseCount !== undefined) {
    const parsedPauseCount = parseNonNegativeInt(body.pauseCount, 1000);
    if (parsedPauseCount === null) {
      res.status(400).json({ error: 'pauseCount must be a non-negative integer' });
      return;
    }
    session.pauseCount = parsedPauseCount;
  }

  if (body.totalPauseSeconds !== undefined) {
    const parsedTotalPause = parseNonNegativeInt(body.totalPauseSeconds, 86400);
    if (parsedTotalPause === null) {
      res.status(400).json({ error: 'totalPauseSeconds must be a non-negative integer' });
      return;
    }
    session.totalPauseSeconds = parsedTotalPause;
  }

  if (typeof body.interruptionReason === 'string') {
    session.interruptionReason = body.interruptionReason.trim();
  }

  if (!wasCompleted && session.completed) {
    const startMs = session.serverStartedAt ? Date.parse(session.serverStartedAt) : NaN;
    const elapsedSeconds = Number.isFinite(startMs)
      ? Math.max(0, Math.floor((Date.now() - startMs) / 1000))
      : 0;
    const requestedActual =
      typeof session.actualDurationSeconds === 'number'
        ? session.actualDurationSeconds
        : session.durationSeconds;
    if (session.serverStartedAt) {
      session.actualDurationSeconds = Math.min(requestedActual, elapsedSeconds + 15);
    }
    const effectiveActual = session.actualDurationSeconds ?? session.durationSeconds ?? 0;
    const requiredSeconds = Math.max(300, Math.floor(Math.max(300, effectiveActual) * 0.8) - 15);
    session.serverVerified =
      session.mode === 'work' &&
      Boolean(session.serverStartedAt) &&
      session.source !== 'manual_log' &&
      session.source !== 'import' &&
      session.source !== 'unverified_direct' &&
      elapsedSeconds >= requiredSeconds;
  }

  if (session.serverVerified === true && session.mode === 'work' && !session.pomodoroCounted && session.taskId) {
    const task = db.tasks.find((t) => t.id === session.taskId && t.userId === userId && !t.deletedAt);
    if (task) {
      task.completedPomodoros = (task.completedPomodoros || 0) + 1;
      task.updatedAt = new Date().toISOString();
      session.pomodoroCounted = true;
    }
  }
  if (session.completed || session.status === 'interrupted') {
    await transitionGlobalActiveSessionLock(db, userId, {
      sessionId: session.id,
      action: session.completed ? 'complete' : 'abandon',
    }).catch(() => undefined);
  }

  try {
    await dbService.save();
    res.json(session);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.get('/focus/stats', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const userSettings = db.userSettings.find((s) => s.userId === userId);
  const tz = userSettings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const workSessions = db.focusSessions.filter(
    (s) => s.userId === userId && s.completed && s.mode === 'work'
  );
  const getSessionDurationSecs = (s: FocusSession) =>
    typeof s.actualDurationSeconds === 'number' ? s.actualDurationSeconds : s.durationSeconds;

  const last7Days: { date: string; dayName: string; minutes: number; sessionsCount: number }[] = [];
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(`${todayStr}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    const dateStr = d.toISOString().split('T')[0];
    const dayName = dayNames[d.getUTCDay()];

    const daysSessions = workSessions.filter((s) => formatDateInTimezone(s.startedAt, tz) === dateStr);
    const totalSecs = daysSessions.reduce((acc, s) => acc + getSessionDurationSecs(s), 0);

    last7Days.push({
      date: dateStr,
      dayName,
      minutes: Math.round(totalSecs / 60),
      sessionsCount: daysSessions.length,
    });
  }

  // 84-day calendar heatmap (12 weeks)
  const dailyHeatmap: { date: string; minutes: number; sessionsCount: number }[] = [];
  for (let i = 83; i >= 0; i--) {
    const d = new Date(`${todayStr}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    const dateStr = d.toISOString().split('T')[0];
    const daySessions = workSessions.filter((s) => formatDateInTimezone(s.startedAt, tz) === dateStr);
    const totalSecs = daySessions.reduce((acc, s) => acc + getSessionDurationSecs(s), 0);
    dailyHeatmap.push({
      date: dateStr,
      minutes: Math.round(totalSecs / 60),
      sessionsCount: daySessions.length,
    });
  }

  const weeklyMinutes = last7Days.reduce((acc, d) => acc + d.minutes, 0);

  const currentMonthKey = todayStr.substring(0, 7);
  const monthSessions = workSessions.filter((s) =>
    formatDateInTimezone(s.startedAt, tz).startsWith(currentMonthKey)
  );
  const monthMinutes = Math.round(
    monthSessions.reduce((acc, s) => acc + getSessionDurationSecs(s), 0) / 60
  );

  const totalMinutes = Math.round(
    workSessions.reduce((acc, s) => acc + getSessionDurationSecs(s), 0) / 60
  );
  const totalCompletedSessions = workSessions.length;

  res.json({
    last7Days,
    dailyHeatmap,
    weeklyMinutes,
    monthMinutes,
    monthSessionsCount: monthSessions.length,
    totalMinutes,
    totalCompletedSessions,
  });
});

// ----------------------------------------------------
// Tasks
// ----------------------------------------------------
focusRouter.get('/tasks', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const tasks = db.tasks
    .filter((t) => t.userId === userId && !t.deletedAt)
    .sort((a, b) => {
      if (typeof a.order === 'number' && typeof b.order === 'number' && a.order !== b.order) {
        return a.order - b.order;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  res.json(tasks);
});

focusRouter.post('/tasks', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const {
    title,
    description,
    priority,
    status,
    estimatedPomodoros,
    dueDate,
    category,
    subtasks,
    recurrence,
    order,
    subjectId,
    subjectCode,
    topicId,
    unit,
    subtopicTitle,
  } = body;

  const parsedTitle = parseNonEmptyString(title, 200);
  if (!parsedTitle) {
    res.status(400).json({ error: 'Title is required and must be a non-empty string' });
    return;
  }

  const parsedDesc = parseOptionalString(description, 2000);
  if (parsedDesc === null) {
    res.status(400).json({ error: 'Description must be a string' });
    return;
  }

  const parsedPriority =
    priority === undefined ? 'medium' : parseEnum(priority, ALLOWED_TASK_PRIORITIES);
  if (!parsedPriority) {
    res.status(400).json({ error: 'Invalid task priority' });
    return;
  }

  const parsedStatus =
    status === undefined ? 'todo' : parseEnum(status, ALLOWED_TASK_STATUSES);
  if (!parsedStatus) {
    res.status(400).json({ error: 'Invalid task status' });
    return;
  }

  const parsedRecurrence =
    recurrence === undefined ? 'none' : parseEnum(recurrence, ALLOWED_TASK_RECURRENCES);
  if (!parsedRecurrence) {
    res.status(400).json({ error: 'Invalid task recurrence' });
    return;
  }

  const parsedEst =
    estimatedPomodoros === undefined ? 1 : parsePositiveInt(estimatedPomodoros, 1, 100);
  if (parsedEst === null) {
    res.status(400).json({ error: 'estimatedPomodoros must be a positive integer between 1 and 100' });
    return;
  }

  let parsedDueDate: string | null = null;
  if (dueDate !== undefined && dueDate !== null && dueDate !== '') {
    parsedDueDate = parseIsoDate(dueDate);
    if (!parsedDueDate) {
      res.status(400).json({ error: 'dueDate must be a valid YYYY-MM-DD date' });
      return;
    }
  }

  const parsedCategory =
    category === undefined || category === '' ? 'General' : parseNonEmptyString(category, 60);
  if (!parsedCategory) {
    res.status(400).json({ error: 'Invalid category' });
    return;
  }

  const parsedSubtasks = subtasks === undefined ? [] : parseSubtasks(subtasks);
  if (parsedSubtasks === null) {
    res.status(400).json({ error: 'Invalid subtasks array' });
    return;
  }

  const parsedOrder =
    order === undefined ? 0 : parseNonNegativeInt(order, 100_000);
  if (parsedOrder === null) {
    res.status(400).json({ error: 'Invalid task order index' });
    return;
  }

  const parsedSubjectId = parseOptionalString(subjectId, 128);
  const parsedSubjectCode = parseOptionalString(subjectCode, 128);
  const parsedTopicId = parseOptionalString(topicId, 128);
  const parsedUnit = parseOptionalString(unit, 128);
  const parsedSubtopicTitle = parseOptionalString(subtopicTitle, 200);

  const nowIso = new Date().toISOString();
  const newTask: Task = {
    id: `tsk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId,
    title: parsedTitle,
    description: parsedDesc,
    priority: parsedPriority,
    status: parsedStatus,
    category: parsedCategory,
    subtasks: parsedSubtasks,
    recurrence: parsedRecurrence,
    order: parsedOrder,
    estimatedPomodoros: parsedEst,
    completedPomodoros: 0,
    dueDate: parsedDueDate,
    completedAt: parsedStatus === 'completed' ? nowIso : null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    subjectId: parsedSubjectId || null,
    subjectCode: parsedSubjectCode || null,
    topicId: parsedTopicId || null,
    unit: parsedUnit || null,
    subtopicTitle: parsedSubtopicTitle || null,
  };

  db.tasks.unshift(newTask);
  try {
    await dbService.save();
    res.status(201).json(newTask);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.put('/tasks/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const task = db.tasks.find((t) => t.id === req.params.id && t.userId === userId && !t.deletedAt);

  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const {
    title,
    description,
    priority,
    status,
    category,
    subtasks,
    recurrence,
    order,
    estimatedPomodoros,
    completedPomodoros,
    dueDate,
    subjectId,
    subjectCode,
    topicId,
    unit,
    subtopicTitle,
  } = body;

  const previousStatus = task.status;

  if (title !== undefined) {
    const parsedTitle = parseNonEmptyString(title, 200);
    if (!parsedTitle) {
      res.status(400).json({ error: 'Title must be a non-empty string' });
      return;
    }
    task.title = parsedTitle;
  }

  if (description !== undefined) {
    const parsedDesc = parseOptionalString(description, 2000);
    if (parsedDesc === null) {
      res.status(400).json({ error: 'Description must be a string' });
      return;
    }
    task.description = parsedDesc;
  }

  if (priority !== undefined) {
    const parsedPriority = parseEnum(priority, ALLOWED_TASK_PRIORITIES);
    if (!parsedPriority) {
      res.status(400).json({ error: 'Invalid task priority' });
      return;
    }
    task.priority = parsedPriority;
  }

  if (status !== undefined) {
    const parsedStatus = parseEnum(status, ALLOWED_TASK_STATUSES);
    if (!parsedStatus) {
      res.status(400).json({ error: 'Invalid task status' });
      return;
    }
    task.status = parsedStatus;
    task.completedAt = parsedStatus === 'completed' ? new Date().toISOString() : null;
  }

  if (category !== undefined) {
    const parsedCategory = parseNonEmptyString(category, 60);
    if (!parsedCategory) {
      res.status(400).json({ error: 'category must be a non-empty string' });
      return;
    }
    task.category = parsedCategory;
  }

  if (subtasks !== undefined) {
    const parsedSubtasks = parseSubtasks(subtasks);
    if (parsedSubtasks === null) {
      res.status(400).json({ error: 'Invalid subtasks array' });
      return;
    }
    task.subtasks = parsedSubtasks;
  }

  if (recurrence !== undefined) {
    const parsedRecurrence = parseEnum(recurrence, ALLOWED_TASK_RECURRENCES);
    if (!parsedRecurrence) {
      res.status(400).json({ error: 'Invalid recurrence value' });
      return;
    }
    task.recurrence = parsedRecurrence;
  }

  if (order !== undefined) {
    const parsedOrder = parseNonNegativeInt(order, 100_000);
    if (parsedOrder === null) {
      res.status(400).json({ error: 'Invalid order index' });
      return;
    }
    task.order = parsedOrder;
  }

  if (estimatedPomodoros !== undefined) {
    const parsedEst = parsePositiveInt(estimatedPomodoros, 1, 100);
    if (parsedEst === null) {
      res.status(400).json({ error: 'estimatedPomodoros must be an integer between 1 and 100' });
      return;
    }
    task.estimatedPomodoros = parsedEst;
  }

  if (completedPomodoros !== undefined) {
    const parsedCompleted = parseNonNegativeInt(completedPomodoros, 100);
    if (parsedCompleted === null) {
      res.status(400).json({ error: 'completedPomodoros must be a non-negative integer' });
      return;
    }
    task.completedPomodoros = parsedCompleted;
  }

  if (dueDate !== undefined) {
    if (dueDate === null || dueDate === '') {
      task.dueDate = null;
    } else {
      const parsedDue = parseIsoDate(dueDate);
      if (!parsedDue) {
        res.status(400).json({ error: 'dueDate must be null or YYYY-MM-DD' });
        return;
      }
      task.dueDate = parsedDue;
    }
  }

  if (subjectId !== undefined) {
    task.subjectId = parseOptionalString(subjectId, 128) || null;
  }
  if (subjectCode !== undefined) {
    task.subjectCode = parseOptionalString(subjectCode, 128) || null;
  }
  if (topicId !== undefined) {
    task.topicId = parseOptionalString(topicId, 128) || null;
  }
  if (unit !== undefined) {
    task.unit = parseOptionalString(unit, 128) || null;
  }
  if (subtopicTitle !== undefined) {
    task.subtopicTitle = parseOptionalString(subtopicTitle, 200) || null;
  }

  const nowIso = new Date().toISOString();
  task.updatedAt = nowIso;

  // Auto-spawn next occurrence when a recurring task transitions to completed
  if (
    previousStatus !== 'completed' &&
    task.status === 'completed' &&
    task.recurrence &&
    task.recurrence !== 'none'
  ) {
    const nextDue = computeNextRecurrenceDueDate(task.dueDate, task.recurrence);
    const nextTask: Task = {
      id: `tsk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId,
      title: task.title,
      description: task.description,
      priority: task.priority,
      status: 'todo',
      category: task.category || 'General',
      subtasks: (task.subtasks || []).map((s) => ({ ...s, done: false })),
      recurrence: task.recurrence,
      order: task.order ?? 0,
      estimatedPomodoros: task.estimatedPomodoros,
      completedPomodoros: 0,
      dueDate: nextDue,
      completedAt: null,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.tasks.unshift(nextTask);
  }

  try {
    await dbService.save();
    res.json(task);
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.delete('/tasks/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const db = dbService.getRaw();
  const task = db.tasks.find(
    (t) => t.id === req.params.id && canAccess(t.userId, userId) && !t.deletedAt
  );

  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }

  task.deletedAt = new Date().toISOString();
  task.updatedAt = task.deletedAt;
  try {
    await dbService.save();
    res.json({ success: true, message: 'Task moved to trash' });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// ----------------------------------------------------
// TIME BLOCKS
// ----------------------------------------------------
focusRouter.get('/time-blocks', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const date = typeof req.query.date === 'string' ? req.query.date : undefined;
  const blocks = dbService.getTimeBlocks(userId, date);
  res.json(blocks);
});

focusRouter.post('/time-blocks', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const body = req.body || {};
    const title = parseNonEmptyString(body.title, 200);
    if (!title) {
      res.status(400).json({ error: 'Valid time block title is required' });
      return;
    }
    if (body.date !== undefined && (typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date))) {
      res.status(400).json({ error: 'Invalid date (expected YYYY-MM-DD)' });
      return;
    }
    if (body.startMinute !== undefined || body.endMinute !== undefined) {
      const startMinute = Number(body.startMinute);
      const endMinute = Number(body.endMinute);
      if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute) || startMinute < 0 || endMinute <= startMinute || endMinute > 1440) {
        res.status(400).json({ error: 'startMinute and endMinute must satisfy 0 <= startMinute < endMinute <= 1440' });
        return;
      }
    }
    const block = dbService.saveTimeBlock(userId, { ...body, title });
    await dbService.flush();
    res.status(201).json(block);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.put('/time-blocks/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const { id } = req.params;
    const body = req.body || {};
    if (body.title !== undefined && !parseNonEmptyString(body.title, 200)) {
      res.status(400).json({ error: 'Invalid time block title' });
      return;
    }
    if (body.date !== undefined && (typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date))) {
      res.status(400).json({ error: 'Invalid date (expected YYYY-MM-DD)' });
      return;
    }
    const block = dbService.saveTimeBlock(userId, { ...body, id });
    await dbService.flush();
    res.json(block);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.delete('/time-blocks/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const { id } = req.params;
    const ok = dbService.deleteTimeBlock(userId, id);
    if (!ok) {
      res.status(404).json({ error: 'Time block not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Time block moved to trash' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// -------------------------------------------------------------
// 5. Doomscroll Self-Tax Jar
// -------------------------------------------------------------
focusRouter.get('/doomscroll-tax', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const logs = await v18StorageService.getDoomscrollLogs(auth.userId);
    res.json(logs);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve doomscroll logs' });
  }
}));

focusRouter.get('/doomscroll-tax/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const log = await v18StorageService.getDoomscrollLog(auth.userId, req.params.id);
    if (!log) {
      res.status(404).json({ error: 'Doomscroll log not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(log);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve doomscroll log' });
  }
}));

focusRouter.post('/doomscroll-tax', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const minutes = typeof body.minutes === 'number' && body.minutes > 0 ? Math.floor(body.minutes) : 0;
  if (minutes <= 0) {
    res.status(400).json({ error: 'minutes is required and must be a positive number' });
    return;
  }

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `tax_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const log: DoomscrollTaxEntry = {
    id: recordId,
    userId: auth.userId,
    minutes,
    durationMinutes: minutes,
    distractionApp: typeof body.distractionApp === 'string' ? body.distractionApp.slice(0, 64) : 'Social Media',
    platform: typeof body.platform === 'string' ? body.platform.slice(0, 64) : undefined,
    ratePerHour: typeof body.ratePerHour === 'number' && body.ratePerHour >= 0 ? body.ratePerHour : 0,
    amountTaxed: typeof body.amountTaxed === 'number' && body.amountTaxed >= 0 ? body.amountTaxed : 0,
    taxAmountPaise: typeof body.taxAmountPaise === 'number' && body.taxAmountPaise >= 0 ? body.taxAmountPaise : undefined,
    currency: typeof body.currency === 'string' ? body.currency.slice(0, 8) : '₹',
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : undefined,
    reason: typeof body.reason === 'string' ? body.reason.slice(0, 500) : undefined,
    linkedSavingsGoalId: typeof body.linkedSavingsGoalId === 'string' ? body.linkedSavingsGoalId.slice(0, 128) : undefined,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
  };

  try {
    const saved = await v18StorageService.saveDoomscrollLog(auth.userId, log);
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

focusRouter.put('/doomscroll-tax/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateDoomscrollLog(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update doomscroll log' });
  }
}));

focusRouter.delete('/doomscroll-tax/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteDoomscrollLog(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Doomscroll log not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

focusRouter.delete('/doomscroll-tax', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.clearDoomscrollLogs(auth.userId);
    await dbService.flush();
    res.json({ success });
  } catch {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// ----------------------------------------------------
// Habits API (supports local dev & guest fallback)
// ----------------------------------------------------
focusRouter.get('/habits', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRawDatabase() as any;
  const list = Array.isArray(db.habits) ? db.habits : [];
  res.json(list.filter((h: any) => h.userId === userId && !h.deletedAt));
});

focusRouter.post('/habits', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const db = dbService.getRawDatabase() as any;
    if (!Array.isArray(db.habits)) db.habits = [];

    const rawId = req.body?.id;
    const safeId =
      typeof rawId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(rawId.trim())
        ? rawId.trim()
        : `hab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const targetPerWeek =
      req.body?.targetPerWeek !== undefined ? parsePositiveInt(req.body.targetPerWeek, 1, 7) : 7;
    if (targetPerWeek === null) {
      res.status(400).json({ error: 'targetPerWeek must be an integer between 1 and 7' });
      return;
    }

    const bestStreakDays =
      req.body?.bestStreakDays !== undefined ? parseNonNegativeInt(req.body.bestStreakDays, 10000) : 0;
    if (bestStreakDays === null) {
      res.status(400).json({ error: 'bestStreakDays must be a non-negative integer' });
      return;
    }

    let completedDates: string[] = [];
    if (req.body?.completedDates !== undefined) {
      if (!Array.isArray(req.body.completedDates)) {
        res.status(400).json({ error: 'completedDates must be an array of YYYY-MM-DD strings' });
        return;
      }
      for (const d of req.body.completedDates) {
        const parsed = parseIsoDate(d);
        if (!parsed) {
          res.status(400).json({ error: 'completedDates entries must be valid YYYY-MM-DD dates' });
          return;
        }
        completedDates.push(parsed);
      }
      completedDates = Array.from(new Set(completedDates)).sort();
    }

    const nowIso = new Date().toISOString();
    const created = {
      id: safeId,
      userId,
      title: String(req.body?.title || 'Daily Habit').trim().slice(0, 128) || 'Daily Habit',
      category: typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim().slice(0, 64) : 'Study',
      targetPerWeek,
      completedDates,
      bestStreakDays,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    };
    db.habits.unshift(created);
    await dbService.save();
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create habit' });
  }
}));

function validateAndApplyHabitUpdate(
  habit: Record<string, any>,
  rawBody: unknown
): { ok: true } | { ok: false; error: string } {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;

  if (body.title !== undefined) {
    const title = parseNonEmptyString(body.title, 128);
    if (!title) return { ok: false, error: 'title must be a non-empty string up to 128 characters' };
    habit.title = title;
  }

  if (body.category !== undefined) {
    const category = parseNonEmptyString(body.category, 64);
    if (!category) return { ok: false, error: 'category must be a non-empty string up to 64 characters' };
    habit.category = category;
  }

  if (body.frequency !== undefined) {
    const freq = parseEnum(body.frequency, ALLOWED_HABIT_FREQUENCIES);
    if (!freq) return { ok: false, error: 'frequency must be daily, weekly, or custom' };
    habit.frequency = freq;
  }

  if (body.targetPerWeek !== undefined) {
    const target = parsePositiveInt(body.targetPerWeek, 1, 7);
    if (target === null) return { ok: false, error: 'targetPerWeek must be an integer between 1 and 7' };
    habit.targetPerWeek = target;
  }

  if (body.scheduledDays !== undefined) {
    if (!Array.isArray(body.scheduledDays)) {
      return { ok: false, error: 'scheduledDays must be an array of integers (0-6)' };
    }
    const normalizedDays = Array.from(
      new Set(
        body.scheduledDays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      )
    ).sort((a, b) => a - b);
    if (normalizedDays.length !== body.scheduledDays.length) {
      return { ok: false, error: 'scheduledDays may only contain unique integers between 0 and 6' };
    }
    habit.scheduledDays = normalizedDays;
  }

  if (body.completedDates !== undefined) {
    if (!Array.isArray(body.completedDates)) {
      return { ok: false, error: 'completedDates must be an array of YYYY-MM-DD strings' };
    }
    const validDates: string[] = [];
    for (const d of body.completedDates) {
      const parsed = parseIsoDate(d);
      if (!parsed) return { ok: false, error: 'completedDates entries must be valid YYYY-MM-DD dates' };
      validDates.push(parsed);
    }
    habit.completedDates = Array.from(new Set(validDates)).sort();
  }

  if (body.bestStreakDays !== undefined) {
    const streak = parseNonNegativeInt(body.bestStreakDays, 10000);
    if (streak === null) return { ok: false, error: 'bestStreakDays must be a non-negative integer' };
    habit.bestStreakDays = streak;
  }

  if (body.archived !== undefined) {
    if (typeof body.archived !== 'boolean') return { ok: false, error: 'archived must be a boolean' };
    habit.archived = body.archived;
  }

  for (const field of ['sourceSpreadsheetId', 'sourceSheetId', 'sourceRowId', 'sourceMappingKey', 'sourceLayout'] as const) {
    if (body[field] !== undefined) {
      if (body[field] === null) {
        delete habit[field];
      } else if (typeof body[field] === 'string' && body[field].length <= 256) {
        habit[field] = body[field].trim();
      } else {
        return { ok: false, error: `${field} must be a string up to 256 characters` };
      }
    }
  }

  habit.updatedAt = new Date().toISOString();
  return { ok: true };
}

focusRouter.post('/habits/:id/toggle', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const db = dbService.getRawDatabase() as any;
    const list = Array.isArray(db.habits) ? db.habits : [];
    const habit = list.find((h: any) => h.id === req.params.id && h.userId === userId && !h.deletedAt);
    if (!habit) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }
    const userSettings = Array.isArray(db.userSettings)
      ? db.userSettings.find((s: any) => s.userId === userId)
      : undefined;
    const tz = userSettings?.timezone || DEFAULT_TIMEZONE;
    const rawDate = req.body?.dateStr ?? req.body?.date;
    let dateStr: string;
    if (rawDate !== undefined && rawDate !== null && rawDate !== '') {
      const parsedDate = parseIsoDate(rawDate);
      if (!parsedDate) {
        res.status(400).json({ error: 'dateStr must be a valid YYYY-MM-DD date' });
        return;
      }
      dateStr = parsedDate;
    } else {
      dateStr = getTodayDateString(tz);
    }
    const set = new Set<string>(Array.isArray(habit.completedDates) ? habit.completedDates : []);
    if (set.has(dateStr)) set.delete(dateStr);
    else set.add(dateStr);
    habit.completedDates = Array.from(set).sort();
    habit.updatedAt = new Date().toISOString();
    await dbService.save();
    res.json(habit);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to toggle habit' });
  }
}));

const handleUpdateHabit = async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const db = dbService.getRawDatabase() as any;
    const list = Array.isArray(db.habits) ? db.habits : [];
    const habit = list.find((h: any) => h.id === req.params.id && h.userId === userId && !h.deletedAt);
    if (!habit) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }
    const applied = validateAndApplyHabitUpdate(habit, req.body);
    if (!applied.ok) {
      res.status(400).json({ error: applied.error });
      return;
    }
    await dbService.save();
    res.json(habit);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update habit' });
  }
};

focusRouter.put('/habits/:id', handleUpdateHabit);
focusRouter.patch('/habits/:id', handleUpdateHabit);

focusRouter.delete('/habits/:id', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const db = dbService.getRawDatabase() as any;
    const list = Array.isArray(db.habits) ? db.habits : [];
    const habit = list.find((h: any) => h.id === req.params.id && h.userId === userId);
    if (habit) {
      habit.deletedAt = new Date().toISOString();
      habit.updatedAt = new Date().toISOString();
      await dbService.save();
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to delete habit' });
  }
}));


