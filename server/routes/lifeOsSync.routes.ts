import {
  Router,
  asyncHandler,
  requireAuthUser,
  rateLimiter,
} from './shared.js';
import type { Request, Response } from './shared.js';
import {
  LifeOsPersistenceError,
  getLifeOsSyncBundle,
  runSafeLocalToCloudMigration,
  saveClassOutcomesCloud,
  saveCollegeScheduleCloud,
  saveDailyMissionConfigCloud,
  saveLifeOsObjectivesCloud,
  saveLifeOsOverridesCloud,
  saveLifeOsPreferencesCloud,
  saveLifeOsTemplatesCloud,
  savePersonalRoutineCloud,
} from '../lifeOsSyncService.js';

export const lifeOsSyncRouter = Router();

const syncReadLimiter = rateLimiter({
  keyPrefix: 'life_os_sync_read',
  windowMs: 60_000,
  maxRequests: 60,
});

const syncWriteLimiter = rateLimiter({
  keyPrefix: 'life_os_sync_write',
  windowMs: 60_000,
  maxRequests: 60,
});

lifeOsSyncRouter.get(
  '/life-os/sync/bundle',
  syncReadLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const rawCats = typeof req.query.categories === 'string' ? req.query.categories : '';
      const includeCategories = rawCats
        ? (rawCats
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean) as import('../lifeOsSyncService.js').LifeOsBundleCategory[])
        : undefined;
      const rawPageSize = typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined;
      const pageSize =
        typeof rawPageSize === 'number' && Number.isFinite(rawPageSize) && rawPageSize > 0
          ? rawPageSize
          : undefined;
      let cursors: Partial<Record<import('../lifeOsSyncService.js').LifeOsBundleCategory, string | null>> | undefined;
      if (typeof req.query.cursors === 'string' && req.query.cursors.trim()) {
        try {
          const parsed = JSON.parse(req.query.cursors);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            cursors = parsed;
          }
        } catch {
          res.status(400).json({ error: 'Invalid cursors query parameter' });
          return;
        }
      }
      const bundle = await getLifeOsSyncBundle(authUser.userId, {
        includeCategories,
        pageSize,
        cursors,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(bundle);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Life OS bundle' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/college-schedule',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await saveCollegeScheduleCloud(authUser.userId, req.body);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/personal-routine',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await savePersonalRoutineCloud(authUser.userId, req.body);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/class-outcomes',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await saveClassOutcomesCloud(authUser.userId, req.body);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/preferences',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await saveLifeOsPreferencesCloud(authUser.userId, req.body);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/daily-mission-config',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await saveDailyMissionConfigCloud(authUser.userId, req.body);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/objectives',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      if (!Array.isArray(req.body?.objectives)) {
        res.status(400).json({ error: 'objectives must be an array' });
        return;
      }
      if (req.body.objectives.length > 500) {
        res.status(400).json({ error: 'Maximum 500 objectives per sync request' });
        return;
      }
      const result = await saveLifeOsObjectivesCloud(authUser.userId, req.body.objectives);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/templates',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      if (!Array.isArray(req.body?.templates)) {
        res.status(400).json({ error: 'templates must be an array' });
        return;
      }
      if (req.body.templates.length > 500) {
        res.status(400).json({ error: 'Maximum 500 templates per sync request' });
        return;
      }
      const result = await saveLifeOsTemplatesCloud(authUser.userId, req.body.templates);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.put(
  '/life-os/sync/overrides',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      if (!Array.isArray(req.body?.overrides)) {
        res.status(400).json({ error: 'overrides must be an array' });
        return;
      }
      if (req.body.overrides.length > 500) {
        res.status(400).json({ error: 'Maximum 500 overrides per sync request' });
        return;
      }
      const result = await saveLifeOsOverridesCloud(authUser.userId, req.body.overrides);
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid payload' });
    }
  })
);

lifeOsSyncRouter.post(
  '/life-os/sync/migrate',
  syncWriteLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const authUser = requireAuthUser(req, res);
    if (!authUser) return;
    try {
      const result = await runSafeLocalToCloudMigration(authUser.userId, req.body || {});
      res.json(result);
    } catch (err) {
      if (err instanceof LifeOsPersistenceError) {
        res.status(503).json({ error: err.message, code: 'PERSISTENCE_UNAVAILABLE' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Migration failed' });
    }
  })
);
