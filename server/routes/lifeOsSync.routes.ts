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
      const bundle = await getLifeOsSyncBundle(authUser.userId);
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
      const items = Array.isArray(req.body?.objectives) ? req.body.objectives : [];
      const result = await saveLifeOsObjectivesCloud(authUser.userId, items);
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
      const items = Array.isArray(req.body?.templates) ? req.body.templates : [];
      const result = await saveLifeOsTemplatesCloud(authUser.userId, items);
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
      const items = Array.isArray(req.body?.overrides) ? req.body.overrides : [];
      const result = await saveLifeOsOverridesCloud(authUser.userId, items);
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
