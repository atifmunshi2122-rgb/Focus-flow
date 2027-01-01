import {
  Router,
  asyncHandler,
  getAuth,
  dbService,
  awardAuthoritativeXP,
  getGamificationSnapshot,
  getPaginatedGamificationLeaderboard,
} from './shared.js';
import {
  GamificationPersistenceError,
  buildSanitizedSyncDiagnostic,
  hydrateGamificationSourceFromFirestore,
  hydrateUserGamificationFromFirestore,
  persistUserGamificationToFirestore,
  readAndHydrateGamificationStateDoc,
} from '../gamificationFirestoreStore.js';
import {
  getServerBaselinePreview,
  reconcileServerUnifiedXpWithBaseline,
  seedBaselineGamificationStateOnce,
} from '../gamificationBaselineService.js';
import {
  CANONICAL_CATALOG_VERSION,
  CANONICAL_ITEM_CATALOG,
  COSMETIC_SHOP_CATALOG,
  CORE_SKILL_TREE,
  CORE_UNIFIED_QUESTS,
  RELIC_EXCHANGE_CATALOG,
  acquireGlobalActiveSessionLock,
  activateServerDoubleXpBoost,
  buildUnifiedProfileResponse,
  getServerProgressionEpoch,
  isStaleProgressionEpoch,
  claimServerDungeonRun,
  claimServerUnifiedQuest,
  completeServerPromotionTrial,
  computeVerifiedLegacyCoinCap,
  createServerDungeonRun,
  equipServerCosmeticItem,
  getGlobalActiveSessionLock,
  getServerXpLedgerHistory,
  getUserTimezone,
  loadUnifiedServerState,
  migrateServerLegacyHunterCoins,
  purchaseServerCosmeticItem,
  purchaseServerRelicItem,
  recordServerDailyHealthQuestXp,
  recordServerDynamicHabitDailyPool,
  recordServerPomodoroDailyBonus,
  recordServerUnifiedEvent,
  recordServerWeeklyDungeonXp,
  recordServerWorkoutXp,
  summonServerLegionAlly,
  transitionGlobalActiveSessionLock,
  useServerUnifiedRelic,
  spawnNextServerBoss,
  syncLegacyAwardIntoUnifiedState,
  unlockServerSkillNode,
} from '../unifiedRpgServerService.js';
import type {
  GlobalSessionActivityType,
  GlobalSessionLockAction,
  UnifiedActivityType,
} from '../../src/features/gamification/unified/unifiedRpgTypes.js';
import type { EquipmentSlot } from '../../src/features/gamification/unified/unifiedSystemsEngine.js';
import type {
  Request,
  Response,
  GamificationLeaderboardCategory,
  XPSource,
} from './shared.js';

export const gamificationRouter = Router();

const ALLOWED_UNIFIED_ACTIVITY_TYPES: readonly UnifiedActivityType[] = [
  'STUDY_TOPIC_MASTERED',
  'STUDY_TOPIC_REOPENED',
  'STUDY_REVISION_COMPLETED',
  'STUDY_GOAL_COMPLETED',
  'VERIFIED_STUDY_SESSION_COMPLETED',
  'VERIFIED_FOCUS_SESSION_COMPLETED',
  'TASK_COMPLETED',
  'HABIT_COMPLETED',
  'STREAK_MILESTONE_REACHED',
  'ACHIEVEMENT_UNLOCKED',
];

const ALLOWED_EQUIPMENT_SLOTS: readonly EquipmentSlot[] = [
  'skin',
  'frame',
  'nameplate',
  'aura',
  'decoration',
  'relic',
];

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
  const { eventId, source, sourceId, progressionEpoch } = req.body || {};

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
    const unifiedState = await loadUnifiedServerState(db, userId);
    const serverEpoch = getServerProgressionEpoch(unifiedState);
    if (isStaleProgressionEpoch(serverEpoch, progressionEpoch)) {
      const timezone = getUserTimezone(db, userId);
      const maxAllowedLegacyCoins = computeVerifiedLegacyCoinCap(db, userId, unifiedState);
      res.setHeader('Cache-Control', 'no-store');
      res.status(409).json({
        awarded: false,
        status: 'stale_epoch',
        reason: 'stale_or_missing_progression_epoch',
        xpAdded: 0,
        progressionEpoch: serverEpoch,
        profile: buildUnifiedProfileResponse(unifiedState, new Date().toISOString(), timezone, maxAllowedLegacyCoins),
      });
      return;
    }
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
        // Idempotent recovery: ensure Unified mirror is reconciled even if an earlier
        // request committed legacy XP and failed before syncLegacyAwardIntoUnifiedState.
        await syncLegacyAwardIntoUnifiedState(db, userId, {
          eventId: eventId.trim(),
          source: source as XPSource,
          sourceId: sourceId.trim(),
          authoritativeTotalXp: result.profile.totalXP,
        });
        await dbService.save();
        res.json({ ...result, awarded: false, alreadyAwarded: true, xpAdded: 0 });
        return;
      }
      // Atomically mirror verified award into authoritative Unified RPG profile, branch stats, wallet & quests
      // (zero-XP mirror so overallXp is never double-minted).
      await syncLegacyAwardIntoUnifiedState(db, userId, {
        eventId: eventId.trim(),
        source: source as XPSource,
        sourceId: sourceId.trim(),
        authoritativeTotalXp: result.profile.totalXP,
      });
      await dbService.save();
    } else if (result.alreadyAwarded) {
      // Idempotent recovery: if legacy XP was already awarded on a prior attempt whose
      // Unified mirror failed, reconcile Unified C2 state without double-minting XP/coins.
      await syncLegacyAwardIntoUnifiedState(db, userId, {
        eventId: eventId.trim(),
        source: source as XPSource,
        sourceId: sourceId.trim(),
        authoritativeTotalXp: result.profile.totalXP,
      });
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

// ----------------------------------------------------
// Authoritative Unified RPG Profile, Event, Wallet, Trial & Quest Endpoints
// ----------------------------------------------------
gamificationRouter.get('/gamification/unified-profile', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    const state = await loadUnifiedServerState(db, userId);
    const timezone = getUserTimezone(db, userId);
    const maxAllowedLegacyCoins = computeVerifiedLegacyCoinCap(db, userId, state);
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildUnifiedProfileResponse(state, new Date().toISOString(), timezone, maxAllowedLegacyCoins));
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load unified RPG profile' });
  }
}));

gamificationRouter.get('/gamification/sync-diagnostic', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    const { rawDoc } = await readAndHydrateGamificationStateDoc(db, userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildSanitizedSyncDiagnostic(userId, rawDoc));
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to inspect persisted gamification state' });
  }
}));

gamificationRouter.get('/gamification/baseline-preview', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const preview = await getServerBaselinePreview(userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json(preview);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to compute server baseline preview' });
  }
}));

gamificationRouter.post('/gamification/seed-baseline', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // Strictly ignore any client-submitted XP, level, rank, or profile fields.
  const confirmed = req.body?.confirm === true;
  if (!confirmed) {
    res.status(400).json({ error: 'Explicit confirmation ({ confirm: true }) is required.' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    const result = await seedBaselineGamificationStateOnce(db, userId, true);
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'already_seeded') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'no_verified_activity') {
      res.status(400).json(result);
      return;
    }
    const timezone = getUserTimezone(db, userId);
    const maxAllowedLegacyCoins = computeVerifiedLegacyCoinCap(db, userId, result.unifiedState);
    res.json({
      status: result.status,
      seeded: true,
      preview: result.preview,
      profile: buildUnifiedProfileResponse(
        result.unifiedState,
        result.unifiedState.updatedAt,
        timezone,
        maxAllowedLegacyCoins
      ),
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to seed server gamification baseline' });
  }
}));

gamificationRouter.post('/gamification/reconcile-baseline', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    const rec = await reconcileServerUnifiedXpWithBaseline(db, userId);
    const state = rec.nextUnifiedState ?? (await loadUnifiedServerState(db, userId));
    if (state.ownerUid && state.ownerUid !== userId) {
      res.status(403).json({ error: 'Account ownership mismatch', code: 'OWNERSHIP_MISMATCH' });
      return;
    }
    const timezone = getUserTimezone(db, userId);
    const maxAllowedLegacyCoins = computeVerifiedLegacyCoinCap(db, userId, state);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      reconciled: rec.reconciled,
      xpDelta: rec.xpDelta,
      previousOverallXp: rec.previousOverallXp,
      currentOverallXp: rec.currentOverallXp,
      authoritativeBaselineXp: rec.authoritativeBaselineXp,
      profile: buildUnifiedProfileResponse(state, new Date().toISOString(), timezone, maxAllowedLegacyCoins),
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      const lower = err.message.toLowerCase();
      if (lower.includes('ownership mismatch')) {
        res.status(403).json({ error: err.message, code: 'OWNERSHIP_MISMATCH' });
        return;
      }
      if (lower.includes('aborted') || lower.includes('conflict') || lower.includes('contention')) {
        res.status(409).json({ error: err.message, code: 'RECONCILIATION_CONFLICT' });
        return;
      }
      res.status(503).json({ error: err.message, code: 'SERVER_STATE_UNAVAILABLE' });
      return;
    }
    const safeMsg = err instanceof Error ? err.message : 'Failed to reconcile gamification baseline';
    console.error('[gamification/reconcile-baseline] unexpected error:', safeMsg);
    res.status(500).json({ error: safeMsg, code: 'RECONCILIATION_FAILED' });
  }
}));

gamificationRouter.post('/gamification/unified-event', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const { eventId, sourceKey, type, sourceRecordId, metadata, progressionEpoch } = req.body || {};
  if (
    typeof eventId !== 'string' ||
    !eventId.trim() ||
    typeof sourceKey !== 'string' ||
    !sourceKey.trim() ||
    typeof sourceRecordId !== 'string' ||
    !sourceRecordId.trim() ||
    typeof type !== 'string' ||
    !(ALLOWED_UNIFIED_ACTIVITY_TYPES as readonly string[]).includes(type)
  ) {
    res.status(400).json({
      error: 'Invalid unified activity event: eventId, sourceKey, type, and sourceRecordId are required.',
    });
    return;
  }

  try {
    const db = dbService.getRawDatabase();
    // Never trust client `verified`, `occurredAt`, or `metadata.durationMinutes` — server derives all from DB.
    const habitDate =
      type === 'HABIT_COMPLETED' && typeof metadata?.habitDate === 'string'
        ? metadata.habitDate.trim()
        : undefined;
    if (type === 'HABIT_COMPLETED' && (!habitDate || !/^\d{4}-\d{2}-\d{2}$/.test(habitDate))) {
      res.status(400).json({
        status: 'ineligible',
        reason: 'invalid_or_missing_habit_date',
        error: 'HABIT_COMPLETED requires metadata.habitDate in YYYY-MM-DD format.',
      });
      return;
    }
    const result = await recordServerUnifiedEvent(db, userId, {
      eventId: eventId.trim(),
      sourceKey: sourceKey.trim(),
      ownerUid: userId,
      type: type as UnifiedActivityType,
      sourceRecordId: sourceRecordId.trim(),
      occurredAt: new Date().toISOString(),
      verified: false,
      ...(progressionEpoch !== undefined ? { progressionEpoch } : {}),
      ...(habitDate ? { metadata: { habitDate } } : {}),
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'ineligible') {
      res.status(403).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record unified RPG event' });
  }
}));

gamificationRouter.get('/gamification/unified-wallet', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const state = await loadUnifiedServerState(db, userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      wallet: state.wallet,
      inventory: state.inventory,
      catalog: COSMETIC_SHOP_CATALOG,
      relicCatalog: RELIC_EXCHANGE_CATALOG,
      canonicalCatalog: CANONICAL_ITEM_CATALOG,
      catalogVersion: CANONICAL_CATALOG_VERSION,
      maxAllowedLegacyCoins: computeVerifiedLegacyCoinCap(db, userId, state),
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load universal coin wallet' });
  }
}));

gamificationRouter.post('/gamification/unified-wallet/migrate-legacy', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.body?.reviewedImport !== true) {
    res.status(400).json({ error: 'Explicit reviewedImport confirmation is required for legacy coin import.' });
    return;
  }
  const legacyCoins = Number(req.body?.legacyCoins ?? 0);
  if (!Number.isFinite(legacyCoins) || legacyCoins <= 0 || legacyCoins > 2500) {
    res.status(400).json({ error: 'Invalid legacyCoins value' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await migrateServerLegacyHunterCoins(db, userId, Math.floor(legacyCoins));
    res.setHeader('Cache-Control', 'no-store');
    if (!result.applied && result.reason === 'unverified_legacy_coin_claim') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to migrate legacy hunter coins' });
  }
}));

gamificationRouter.post('/gamification/unified-wallet/purchase', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { itemId, purchaseRequestId } = req.body || {};
  if (
    typeof itemId !== 'string' ||
    !itemId.trim() ||
    typeof purchaseRequestId !== 'string' ||
    !purchaseRequestId.trim()
  ) {
    res.status(400).json({ error: 'itemId and purchaseRequestId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await purchaseServerCosmeticItem(
      db,
      userId,
      itemId.trim(),
      purchaseRequestId.trim()
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    if (result.status === 'insufficient_funds' || result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to purchase cosmetic item' });
  }
}));

gamificationRouter.post('/gamification/unified-wallet/equip', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { slot, itemId } = req.body || {};
  if (
    typeof slot !== 'string' ||
    !(ALLOWED_EQUIPMENT_SLOTS as readonly string[]).includes(slot) ||
    typeof itemId !== 'string' ||
    !itemId.trim()
  ) {
    res.status(400).json({ error: 'Valid slot and itemId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await equipServerCosmeticItem(db, userId, slot as EquipmentSlot, itemId.trim());
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_owned') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to equip cosmetic item' });
  }
}));

gamificationRouter.post('/gamification/unified-wallet/purchase-relic', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { relicId, purchaseRequestId } = req.body || {};
  if (
    typeof relicId !== 'string' ||
    !relicId.trim() ||
    typeof purchaseRequestId !== 'string' ||
    !purchaseRequestId.trim()
  ) {
    res.status(400).json({ error: 'relicId and purchaseRequestId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await purchaseServerRelicItem(db, userId, relicId.trim(), purchaseRequestId.trim());
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    if (result.status === 'unavailable') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'insufficient_funds' || result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to purchase relic item' });
  }
}));

gamificationRouter.post('/gamification/unified-skills/unlock', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { skillId } = req.body || {};
  if (typeof skillId !== 'string' || !skillId.trim()) {
    res.status(400).json({ error: 'skillId is required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await unlockServerSkillNode(db, userId, skillId.trim());
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    if (result.status === 'insufficient_points' || result.status === 'missing_dependency') {
      res.status(400).json(result);
      return;
    }
    res.json({ ...result, skillTree: CORE_SKILL_TREE });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to unlock unified skill node' });
  }
}));

gamificationRouter.post('/gamification/unified-rpg/summon-ally', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { name, origin, bonusStat, requestId } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || typeof requestId !== 'string' || !requestId.trim()) {
    res.status(400).json({ error: 'Ally name and a stable requestId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await summonServerLegionAlly(db, userId, {
      name: name.trim(),
      origin: typeof origin === 'string' ? origin : 'Verified Milestone',
      bonusStat: typeof bonusStat === 'string' ? bonusStat : 'STR',
      requestId: typeof requestId === 'string' ? requestId : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'insufficient_stones' || result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to summon legion ally' });
  }
}));

gamificationRouter.post('/gamification/unified-wallet/use-relic', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { relicId, requestId } = req.body || {};
  if (typeof relicId !== 'string' || !relicId.trim() || typeof requestId !== 'string' || !requestId.trim()) {
    res.status(400).json({ error: 'relicId and a stable requestId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await useServerUnifiedRelic(db, userId, {
      relicId: relicId.trim(),
      requestId: typeof requestId === 'string' ? requestId : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'invalid' || result.status === 'insufficient_quantity') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to use relic' });
  }
}));

gamificationRouter.post('/gamification/unified-dungeons', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { title, grade, requestId } = req.body || {};
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    (grade !== 'normal' && grade !== 'hard' && grade !== 's_rank') ||
    typeof requestId !== 'string' ||
    !requestId.trim()
  ) {
    res.status(400).json({ error: 'Valid Gate title, grade (normal|hard|s_rank), and stable requestId are required.' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await createServerDungeonRun(db, userId, {
      title: title.trim(),
      grade,
      requestId: typeof requestId === 'string' ? requestId : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_eligible') {
      res.status(403).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to create server dungeon gate' });
  }
}));

gamificationRouter.post('/gamification/unified-dungeons/:runId/claim', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const runId = typeof req.params.runId === 'string' ? req.params.runId.trim() : '';
  if (!runId) {
    res.status(400).json({ error: 'runId is required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await claimServerDungeonRun(db, userId, runId);
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    if (result.status === 'not_ready') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to claim dungeon gate' });
  }
}));

gamificationRouter.post('/gamification/unified-rpg/spawn-next-boss', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const previousBossId =
    typeof req.body?.previousBossId === 'string' && req.body.previousBossId.trim()
      ? req.body.previousBossId.trim()
      : undefined;
  try {
    const db = dbService.getRawDatabase();
    const result = await spawnNextServerBoss(db, userId, previousBossId);
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'boss_still_active') {
      res.status(409).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to spawn next boss' });
  }
}));

gamificationRouter.post('/gamification/unified-trial/complete', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await completeServerPromotionTrial(db, userId);
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_eligible') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to complete promotion trial' });
  }
}));

gamificationRouter.get('/gamification/unified-quests', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const state = await loadUnifiedServerState(db, userId);
    const timezone = getUserTimezone(db, userId);
    const maxAllowedLegacyCoins = computeVerifiedLegacyCoinCap(db, userId, state);
    const profile = buildUnifiedProfileResponse(state, new Date().toISOString(), timezone, maxAllowedLegacyCoins);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      definitions: CORE_UNIFIED_QUESTS,
      progress: profile.quests,
      walletBalance: state.wallet.balance,
      timezone,
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load unified quests' });
  }
}));

gamificationRouter.post('/gamification/unified-quests/claim', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { questId, claimEventId } = req.body || {};
  if (
    typeof questId !== 'string' ||
    !questId.trim() ||
    typeof claimEventId !== 'string' ||
    !claimEventId.trim()
  ) {
    res.status(400).json({ error: 'questId and claimEventId are required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const result = await claimServerUnifiedQuest(db, userId, questId.trim(), claimEventId.trim());
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'not_found') {
      res.status(404).json(result);
      return;
    }
    if (result.status === 'not_ready') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to claim unified quest reward' });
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

// ----------------------------------------------------
// Stage A: Authoritative XP Ledger & Global Session Lock Endpoints
// ----------------------------------------------------
gamificationRouter.get('/gamification/xp-ledger', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const limit = Number(req.query.limit || 50);
  try {
    const db = dbService.getRawDatabase();
    const data = await getServerXpLedgerHistory(db, userId, Number.isFinite(limit) ? limit : 50);
    res.setHeader('Cache-Control', 'no-store');
    res.json(data);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to load XP ledger history' });
  }
}));

gamificationRouter.get('/gamification/session-lock', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const lock = await getGlobalActiveSessionLock(db, userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ activeSession: lock });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to inspect global session lock' });
  }
}));

gamificationRouter.post('/gamification/session-lock/acquire', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { sessionId, activityType, deviceId } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const result = await acquireGlobalActiveSessionLock(db, userId, {
      sessionId: typeof sessionId === 'string' ? sessionId : '',
      activityType: activityType as GlobalSessionActivityType,
      deviceId: typeof deviceId === 'string' ? deviceId : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'invalid') {
      res.status(400).json({ error: 'Valid sessionId and eligible activityType are required.' });
      return;
    }
    if (result.status === 'conflict') {
      res.status(409).json({
        error: 'ACTIVE_SESSION_CONFLICT',
        message: 'Another eligible activity session is currently active or interrupted.',
        activeSession: result.lock,
      });
      return;
    }
    res.json({ status: result.status, activeSession: result.lock });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to acquire global session lock' });
  }
}));

gamificationRouter.post('/gamification/session-lock/transition', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { sessionId, action } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const result = await transitionGlobalActiveSessionLock(db, userId, {
      sessionId: typeof sessionId === 'string' ? sessionId : '',
      action: action as GlobalSessionLockAction,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'invalid') {
      res.status(400).json({ error: 'Valid sessionId and action are required.' });
      return;
    }
    if (result.status === 'not_found' || result.status === 'mismatch' || result.status === 'invalid_transition') {
      res.status(409).json({
        error: result.status === 'invalid_transition' ? 'INVALID_SESSION_TRANSITION' : 'SESSION_LOCK_MISMATCH',
        activeSession: result.lock,
      });
      return;
    }
    res.json({ status: result.status, activeSession: result.lock });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to transition global session lock' });
  }
}));

function resolveServerLocalDateAndWeekStart(timezone: string): {
  localDate: string;
  weekStart: string;
} {
  const now = new Date();
  let localDate: string;
  try {
    localDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    localDate = now.toISOString().slice(0, 10);
  }
  const [y, m, d] = localDate.split('-').map(Number);
  const utcMid = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayOfWeek = utcMid.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  utcMid.setUTCDate(utcMid.getUTCDate() + diffToMonday);
  const weekStart = utcMid.toISOString().slice(0, 10);
  return { localDate, weekStart };
}

gamificationRouter.post('/gamification/double-xp/activate', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { chargeId } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const result = await activateServerDoubleXpBoost(
      db,
      userId,
      typeof chargeId === 'string' ? chargeId : ''
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to activate Double XP boost' });
  }
}));

gamificationRouter.post('/gamification/health/workout', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const {
    workoutId,
    mode,
    presetCategory,
    allRequiredExercisesCompleted,
    customUnits,
    eligibleActiveMinutes,
    progressionEpoch,
  } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const { localDate } = resolveServerLocalDateAndWeekStart(getUserTimezone(db, userId));
    const result = await recordServerWorkoutXp(db, userId, {
      workoutId: typeof workoutId === 'string' ? workoutId : '',
      localDate,
      mode: mode === 'custom' ? 'custom' : 'preset',
      presetCategory,
      allRequiredExercisesCompleted: Boolean(allRequiredExercisesCompleted),
      customUnits: Array.isArray(customUnits) ? customUnits : undefined,
      eligibleActiveMinutes:
        typeof eligibleActiveMinutes === 'number' ? eligibleActiveMinutes : undefined,
      progressionEpoch: typeof progressionEpoch === 'number' ? progressionEpoch : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record workout XP' });
  }
}));

gamificationRouter.post('/gamification/health/quest', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { questKey, progressionEpoch } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const { localDate } = resolveServerLocalDateAndWeekStart(getUserTimezone(db, userId));
    const result = await recordServerDailyHealthQuestXp(
      db,
      userId,
      localDate,
      questKey,
      typeof progressionEpoch === 'number' ? progressionEpoch : undefined
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record daily health quest XP' });
  }
}));

gamificationRouter.post('/gamification/habits/daily-pool', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { completedHabitCount, progressionEpoch } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const { localDate } = resolveServerLocalDateAndWeekStart(getUserTimezone(db, userId));
    const result = await recordServerDynamicHabitDailyPool(
      db,
      userId,
      localDate,
      Number(completedHabitCount ?? 0),
      typeof progressionEpoch === 'number' ? progressionEpoch : undefined
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record dynamic habit daily pool XP' });
  }
}));

gamificationRouter.post('/gamification/pomodoro/daily-bonus', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { qualifyingSessionsCount, progressionEpoch } = req.body || {};
  try {
    const db = dbService.getRawDatabase();
    const { localDate } = resolveServerLocalDateAndWeekStart(getUserTimezone(db, userId));
    const result = await recordServerPomodoroDailyBonus(
      db,
      userId,
      localDate,
      Number(qualifyingSessionsCount ?? 0),
      typeof progressionEpoch === 'number' ? progressionEpoch : undefined
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record Pomodoro daily bonus XP' });
  }
}));

gamificationRouter.post('/gamification/weekly-dungeon', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { difficulty, progressionEpoch } = req.body || {};
  const validDiff = difficulty === 'NORMAL' || difficulty === 'HARD' || difficulty === 'ELITE' ? difficulty : null;
  if (!validDiff) {
    res.status(400).json({ error: 'Valid difficulty (NORMAL, HARD, ELITE) is required.' });
    return;
  }
  try {
    const db = dbService.getRawDatabase();
    const { weekStart } = resolveServerLocalDateAndWeekStart(getUserTimezone(db, userId));
    const result = await recordServerWeeklyDungeonXp(
      db,
      userId,
      weekStart,
      validDiff,
      typeof progressionEpoch === 'number' ? progressionEpoch : undefined
    );
    res.setHeader('Cache-Control', 'no-store');
    if (result.status === 'stale_epoch') {
      res.status(409).json(result);
      return;
    }
    if (result.status === 'invalid') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    if (err instanceof GamificationPersistenceError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to record weekly dungeon XP' });
  }
}));
