import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { resolveGuardianRepository } from '../guardianRuntime.js';
import { GuardianServiceError } from '../guardianService.js';

export const cronGuardianCleanupRouter = Router();

function safeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

function verifyCronSecret(req: Request, res: Response): boolean {
  const expectedSecret = process.env.CRON_SECRET?.trim();

  if (!expectedSecret && process.env.NODE_ENV === 'test') {
    return true;
  }

  if (!expectedSecret) {
    res.status(500).json({ error: 'CRON_SECRET is not configured on the server' });
    return false;
  }

  const authHeader = req.headers.authorization;
  const cronHeader = req.headers['x-cron-secret'];

  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const bearerMatch = bearerToken ? safeSecretEqual(bearerToken, expectedSecret) : false;

  const headerSecret = typeof cronHeader === 'string' ? cronHeader.trim() : '';
  const headerMatch = headerSecret ? safeSecretEqual(headerSecret, expectedSecret) : false;

  if (!bearerMatch && !headerMatch) {
    res.status(401).json({ error: 'Unauthorized: Invalid or missing CRON_SECRET' });
    return false;
  }

  return true;
}

const handleCleanupCron = async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;

  try {
    const repo = resolveGuardianRepository();
    if (!repo.cleanupExpiredScreenshots) {
      res.status(200).json({
        success: true,
        timestamp: new Date().toISOString(),
        scanned: 0,
        deletedObjects: 0,
        deletedMetadata: 0,
        failedCount: 0,
        hasMore: false,
      });
      return;
    }
    const sessionId =
      typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
        ? req.query.sessionId.trim()
        : req.body && typeof req.body === 'object' && typeof req.body.sessionId === 'string' && req.body.sessionId.trim()
          ? req.body.sessionId.trim()
          : undefined;
    const result = await repo.cleanupExpiredScreenshots({ sessionId });
    const schedulingOutbox =
      !sessionId && repo.processPendingTaskSchedules
        ? await repo.processPendingTaskSchedules().catch((err) => {
            console.warn('[GuardianCleanupCron] Scheduling outbox sweep failed:', err instanceof Error ? err.message : 'UNKNOWN');
            return null;
          })
        : null;
    res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result,
      ...(schedulingOutbox ? { schedulingOutbox } : {}),
    });
  } catch (err) {
    if (err instanceof GuardianServiceError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    console.error('[GuardianCleanupCron] Execution failed');
    res.status(500).json({ error: 'Guardian screenshot cleanup failed' });
  }
};

cronGuardianCleanupRouter.get('/cron/guardian-cleanup', handleCleanupCron);
cronGuardianCleanupRouter.post('/cron/guardian-cleanup', handleCleanupCron);
