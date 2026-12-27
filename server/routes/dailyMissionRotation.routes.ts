import {
  Router,
  asyncHandler,
  requireAuthUser,
  DEFAULT_TIMEZONE,
  getTodayDateString,
  parseIsoDate,
  parseOptionalString,
} from './shared.js';
import type { Request, Response } from './shared.js';
import type {
  MinimalHealthScheduleInput,
  RotationOsId,
} from '../../src/features/dailyMissionEngine/types/sequentialRotation.types.js';
import {
  completeServerSequentialRotationOccurrence,
  getServerRotationState,
  overrideServerRotationMission,
  releaseServerRotationLock,
  syncServerSequentialRotation,
} from '../dailyMissionRotationService.js';

export const dailyMissionRotationRouter = Router();

function safeDateKey(raw: unknown, timezone: string): string {
  const parsed = parseIsoDate(raw);
  if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed)) return parsed;
  return getTodayDateString(timezone);
}

function safeTimezone(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 64) return DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: s }).format(new Date());
    return s;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

dailyMissionRotationRouter.get(
  '/daily-missions/rotation',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const timezone = safeTimezone(req.query.timezone);
    const todayStr = safeDateKey(req.query.todayStr, timezone);
    const { state, verificationSource } = await getServerRotationState(authUser.userId, todayStr);
    res.json({ state, verificationSource });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/sync',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await syncServerSequentialRotation({
      userId: authUser.userId,
      todayStr,
      timezone,
      requestId,
      clientState: body.clientState,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/release',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = body.action;
    if (action !== 'skip' && action !== 'cancel' && action !== 'reschedule') {
      res.status(400).json({ error: 'Invalid release action (expected skip, cancel, or reschedule).' });
      return;
    }
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const targetDate = typeof body.targetDate === 'string' ? parseIsoDate(body.targetDate) ?? undefined : undefined;
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await releaseServerRotationLock({
      userId: authUser.userId,
      todayStr,
      timezone,
      action,
      targetDate,
      requestId,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/override',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const sourceModule = body.sourceModule as RotationOsId;
    const sourceRecordId = parseOptionalString(body.sourceRecordId, 128);
    if (
      (sourceModule !== 'study' && sourceModule !== 'habit' && sourceModule !== 'health') ||
      !sourceRecordId
    ) {
      res.status(400).json({ error: 'Invalid sourceModule or sourceRecordId.' });
      return;
    }

    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const occurrenceKey = parseOptionalString(body.occurrenceKey, 128) || undefined;
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const allowReplaceActiveLock = Boolean(body.allowReplaceActiveLock);
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await overrideServerRotationMission({
      userId: authUser.userId,
      todayStr,
      timezone,
      sourceModule,
      sourceRecordId,
      occurrenceKey,
      allowReplaceActiveLock,
      requestId,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/complete',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const canonicalKey = parseOptionalString(body.canonicalKey, 256);
    if (!canonicalKey || !/^(study|habit|health):[^:]+:.+$/.test(canonicalKey)) {
      res.status(400).json({ error: 'Invalid or missing canonicalKey.' });
      return;
    }

    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await completeServerSequentialRotationOccurrence({
      userId: authUser.userId,
      canonicalKey,
      todayStr,
      timezone,
      requestId,
      clientState: body.clientState,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/release',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = body.action;
    if (action !== 'skip' && action !== 'cancel' && action !== 'reschedule') {
      res.status(400).json({ error: 'Invalid release action (expected skip, cancel, or reschedule).' });
      return;
    }
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const targetDate = typeof body.targetDate === 'string' ? parseIsoDate(body.targetDate) ?? undefined : undefined;
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await releaseServerRotationLock({
      userId: authUser.userId,
      todayStr,
      timezone,
      action,
      targetDate,
      requestId,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/override',
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const sourceModule = body.sourceModule as RotationOsId;
    const sourceRecordId = parseOptionalString(body.sourceRecordId, 128);
    if (
      (sourceModule !== 'study' && sourceModule !== 'habit' && sourceModule !== 'health') ||
      !sourceRecordId
    ) {
      res.status(400).json({ error: 'Invalid sourceModule or sourceRecordId.' });
      return;
    }

    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const occurrenceKey = parseOptionalString(body.occurrenceKey, 128) || undefined;
    const requestId = parseOptionalString(body.requestId, 128) || null;
    const allowReplaceActiveLock = Boolean(body.allowReplaceActiveLock);
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await overrideServerRotationMission({
      userId: authUser.userId,
      todayStr,
      timezone,
      sourceModule,
      sourceRecordId,
      occurrenceKey,
      allowReplaceActiveLock,
      requestId,
      healthObjectives,
    });

    res.json({
      state: result.state,
      counts: result.queues.counts,
      skippedOs: result.skippedOs,
      changed: result.changed,
      reason: result.reason,
      note: result.note,
      verificationSource,
      syncedAt,
    });
  })
);
