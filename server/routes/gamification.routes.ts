import {
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
  resolveUnifiedRankStage,
} from '../../src/features/gamification/unified/unifiedRpgEngine.js';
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
import {
  GamificationPersistenceError,
  hydrateGamificationSourceFromFirestore,
  hydrateUserGamificationFromFirestore,
  persistUserGamificationToFirestore,
} from '../gamificationFirestoreStore.js';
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

export const gamificationRouter = Router();

// ----------------------------------------------------
// Phase 5 — Authoritative Gamification & XP Endpoints
// ----------------------------------------------------
gamificationRouter.get('/gamification/profile', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const db = dbService.getRawDatabase();
    await hydrateUserGamificationFromFirestore(db, userId);
    const snapshot = getGamificationSnapshot(db, userId);
    res.json(snapshot);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load gamification profile' });
  }
}));

gamificationRouter.post('/gamification/award', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { eventId, source, sourceId } = req.body || {};

  const allowedSources: readonly XPSource[] = [
    'task_completion',
    'focus_session',
    'topic_completion',
    'daily_goal',
    'streak',
  ];
  if (
    typeof eventId !== 'string' ||
    !eventId.trim() ||
    typeof sourceId !== 'string' ||
    !sourceId.trim() ||
    typeof source !== 'string' ||
    !(allowedSources as readonly string[]).includes(source)
  ) {
    res.status(400).json({ error: 'Invalid XP award request: eventId, source, and sourceId are required.' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    await hydrateUserGamificationFromFirestore(db, userId);
    await hydrateGamificationSourceFromFirestore(db, userId, source as XPSource, sourceId.trim());
    const result = awardAuthoritativeXP(db, userId, {
      eventId: eventId.trim(),
      source: source as XPSource,
      sourceId: sourceId.trim(),
    });
    if (result.awarded) {
      const persisted = await persistUserGamificationToFirestore(
        userId,
        result.profile,
        result.transactions
      );
      if (persisted.duplicateSkipped) {
        res.json({ ...result, awarded: false, alreadyAwarded: true, xpAdded: 0 });
        return;
      }
      await dbService.save();
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to award XP' });
  }
}));

gamificationRouter.get('/gamification/unified-profile', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    await hydrateUserGamificationFromFirestore(db, userId);
    const snapshot = getGamificationSnapshot(db, userId);
    const overallXp = Math.max(0, Math.floor(Number(snapshot?.profile?.totalXP ?? 0)));
    const levelInfo = calculateUnifiedLevelProgress(overallXp);
    const draft = {
      ...createDefaultUnifiedCharacterProgress(userId),
      overallXp,
      overallLevel: levelInfo.overallLevel,
      skillPointsTotal: computeRetroactiveSkillPoints(levelInfo.overallLevel),
    };
    const rankRes = resolveUnifiedRankStage(draft);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ownerUid: userId,
      schemaVersion: 1,
      migrationStatus: 'preview_only',
      sourceAuthority: 'server_study_rpg_baseline',
      overallXp,
      overallLevel: levelInfo.overallLevel,
      currentLevelXp: levelInfo.currentLevelXp,
      levelXpRequired: levelInfo.levelXpRequired,
      progressPercent: levelInfo.progressPercent,
      rankStageId: rankRes.stage.id,
      rankTierId: rankRes.stage.tierId,
      rankStageOrder: rankRes.stage.stageOrder,
      skillPointsTotal: draft.skillPointsTotal,
      eligibleForNextTrial: rankRes.eligibleForNextTrial,
      isMaxRankStage: rankRes.isMaxRankStage,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load unified RPG profile' });
  }
}));

gamificationRouter.get('/gamification/leaderboard', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const category = (typeof req.query.category === 'string'
    ? req.query.category
    : 'all_time') as GamificationLeaderboardCategory;
  const page = Number(req.query.page || 1);
  const limit = Number(req.query.limit || 10);

  try {
    const db = dbService.getRawDatabase();
    await hydrateUserGamificationFromFirestore(db, userId);
    const data = getPaginatedGamificationLeaderboard(db, userId, {
      category,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 10,
    });
    res.json(data);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load gamification leaderboard' });
  }
}));


