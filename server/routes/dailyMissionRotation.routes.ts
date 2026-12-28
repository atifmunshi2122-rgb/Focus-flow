import {
  Router,
  asyncHandler,
  requireAuthUser,
  DEFAULT_TIMEZONE,
  getTodayDateString,
  parseIsoDate,
  parseOptionalString,
  rateLimiter,
} from './shared.js';
import type { Request, Response } from './shared.js';
import type {
  MinimalHealthScheduleInput,
  RotationOsId,
} from '../../src/features/dailyMissionEngine/types/sequentialRotation.types.js';
import {
  completeServerSequentialRotationOccurrence,
  getMissionRotationTelemetrySnapshot,
  getServerRotationState,
  overrideServerRotationMission,
  releaseServerRotationLock,
  reopenServerRotationOccurrence,
  syncServerSequentialRotation,
} from '../dailyMissionRotationService.js';

export const dailyMissionRotationRouter = Router();

const rotationReadLimiter = rateLimiter({
  keyPrefix: 'mission_rotation_read',
  windowMs: 60_000,
  maxRequests: 120,
});

const rotationMutateLimiter = rateLimiter({
  keyPrefix: 'mission_rotation_mutate',
  windowMs: 60_000,
  maxRequests: 60,
});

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

function parseValidatedRequestId(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  const s = parseOptionalString(raw, 128);
  if (!s || !/^[A-Za-z0-9_.:-]{4,128}$/.test(s)) return { ok: false };
  return { ok: true, value: s };
}

function isPlainObjectOrUndefined(raw: unknown): boolean {
  return raw === undefined || raw === null || (typeof raw === 'object' && !Array.isArray(raw));
}

dailyMissionRotationRouter.get(
  '/daily-missions/rotation',
  rotationReadLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    const timezone = safeTimezone(req.query.timezone);
    const todayStr = safeDateKey(req.query.todayStr, timezone);
    const { state, verificationSource } = await getServerRotationState(authUser.userId, todayStr);
    res.json({ state, verificationSource });
  })
);

dailyMissionRotationRouter.get(
  '/daily-missions/rotation/telemetry',
  rotationReadLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    res.json({ telemetry: getMissionRotationTelemetrySnapshot() });
  })
);

dailyMissionRotationRouter.post(
  '/daily-missions/rotation/sync',
  rotationMutateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    if (!isPlainObjectOrUndefined(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!isPlainObjectOrUndefined(body.clientState)) {
      res.status(400).json({ error: 'Invalid clientState payload.' });
      return;
    }
    const reqIdCheck = parseValidatedRequestId(body.requestId);
    if (!reqIdCheck.ok) {
      res.status(400).json({ error: 'Invalid requestId format.' });
      return;
    }
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await syncServerSequentialRotation({
      userId: authUser.userId,
      todayStr,
      timezone,
      requestId: reqIdCheck.value,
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
  rotationMutateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    if (!isPlainObjectOrUndefined(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = body.action;
    if (action !== 'skip' && action !== 'cancel' && action !== 'reschedule') {
      res.status(400).json({ error: 'Invalid release action (expected skip, cancel, or reschedule).' });
      return;
    }
    const reqIdCheck = parseValidatedRequestId(body.requestId);
    if (!reqIdCheck.ok) {
      res.status(400).json({ error: 'Invalid requestId format.' });
      return;
    }
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const targetDate =
      typeof body.targetDate === 'string' ? parseIsoDate(body.targetDate) ?? undefined : undefined;
    if (action === 'reschedule' && body.targetDate !== undefined && !targetDate) {
      res.status(400).json({ error: 'Invalid targetDate for reschedule.' });
      return;
    }
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await releaseServerRotationLock({
      userId: authUser.userId,
      todayStr,
      timezone,
      action,
      targetDate,
      requestId: reqIdCheck.value,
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
  '/daily-missions/rotation/reopen',
  rotationMutateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    if (!isPlainObjectOrUndefined(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const canonicalKey = parseOptionalString(body.canonicalKey, 256);
    if (!canonicalKey || !/^(study|habit|health):[^:]+:.+$/.test(canonicalKey)) {
      res.status(400).json({ error: 'Invalid or missing canonicalKey.' });
      return;
    }
    const reqIdCheck = parseValidatedRequestId(body.requestId);
    if (!reqIdCheck.ok) {
      res.status(400).json({ error: 'Invalid requestId format.' });
      return;
    }
    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await reopenServerRotationOccurrence({
      userId: authUser.userId,
      canonicalKey,
      todayStr,
      timezone,
      requestId: reqIdCheck.value,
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
  rotationMutateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    if (!isPlainObjectOrUndefined(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sourceModule = body.sourceModule as RotationOsId;
    const sourceRecordId = parseOptionalString(body.sourceRecordId, 128);
    if (
      (sourceModule !== 'study' && sourceModule !== 'habit' && sourceModule !== 'health') ||
      !sourceRecordId
    ) {
      res.status(400).json({ error: 'Invalid sourceModule or sourceRecordId.' });
      return;
    }
    const reqIdCheck = parseValidatedRequestId(body.requestId);
    if (!reqIdCheck.ok) {
      res.status(400).json({ error: 'Invalid requestId format.' });
      return;
    }

    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const occurrenceKey = parseOptionalString(body.occurrenceKey, 128) || undefined;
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
      requestId: reqIdCheck.value,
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
  rotationMutateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    if (!isPlainObjectOrUndefined(req.body)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const canonicalKey = parseOptionalString(body.canonicalKey, 256);
    if (!canonicalKey || !/^(study|habit|health):[^:]+:.+$/.test(canonicalKey)) {
      res.status(400).json({ error: 'Invalid or missing canonicalKey.' });
      return;
    }
    if (!isPlainObjectOrUndefined(body.clientState)) {
      res.status(400).json({ error: 'Invalid clientState payload.' });
      return;
    }
    const reqIdCheck = parseValidatedRequestId(body.requestId);
    if (!reqIdCheck.ok) {
      res.status(400).json({ error: 'Invalid requestId format.' });
      return;
    }

    const timezone = safeTimezone(body.timezone);
    const todayStr = safeDateKey(body.todayStr, timezone);
    const healthObjectives = Array.isArray(body.healthObjectives)
      ? (body.healthObjectives as MinimalHealthScheduleInput[])
      : undefined;

    const { result, verificationSource, syncedAt } = await completeServerSequentialRotationOccurrence({
      userId: authUser.userId,
      canonicalKey,
      todayStr,
      timezone,
      requestId: reqIdCheck.value,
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
