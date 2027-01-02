import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { pushNotificationService } from '../integrations/pushNotificationService.js';
import { emailNotificationService } from '../services/emailNotificationService.js';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';

export const cronNotificationRouter = Router();

function safeSecretEqual(candidate: string, expected: string): boolean {
  if (!candidate || !expected) return false;
  // Hash both values with SHA-256 to normalize length before timingSafeEqual
  const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

/**
 * Validates CRON_SECRET authorization header in constant time.
 */
function verifyCronSecret(req: Request, res: Response): boolean {
  const expectedSecret = process.env.CRON_SECRET?.trim();

  // If in local test environment without CRON_SECRET configured, allow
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

const handleCron = async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;

  try {
    const result = await pushNotificationService.processScheduledNotifications();
    res.status(200).json({
      success: true,
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cron notification dispatch failed';
    console.error('[CronNotification] Execution failed:', err);
    res.status(500).json({ error: msg });
  }
};

const handleSnoozeCron = async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;

  try {
    const result = await pushNotificationService.processDueSnoozedSweep();
    const hasFailures = result.errorsCount > 0 || result.failedCount > 0;
    if (hasFailures) {
      console.warn('[CronSnooze] Partial sweep failure:', {
        processedUsers: result.processedUsers,
        dispatchedCount: result.dispatchedCount,
        failedCount: result.failedCount,
        errorsCount: result.errorsCount,
        remainingCount: result.remainingCount,
      });
    }
    res.status(hasFailures ? 500 : 200).json({
      success: !hasFailures,
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Snooze cron dispatch failed';
    console.error('[CronSnooze] Execution failed:', msg);
    res.status(500).json({ error: msg });
  }
};

const handleEmailRetryCron = async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;
  if (!hasServiceAccountCredentials()) {
    res.json({ success: true, retried: 0, sent: 0, failed: 0, skipped: 'firestore_unconfigured' });
    return;
  }
  const db = getAdminFirestore();
  const usersSnap = await db.collection('users').limit(200).get();
  let retried = 0;
  let sent = 0;
  let failed = 0;
  for (const doc of usersSnap.docs) {
    const r = await emailNotificationService.retryDueEmailsForUser(doc.id).catch(() => ({
      retried: 0,
      sent: 0,
      failed: 0,
    }));
    retried += r.retried;
    sent += r.sent;
    failed += r.failed;
  }
  res.json({ success: true, timestamp: new Date().toISOString(), retried, sent, failed });
};

cronNotificationRouter.get('/cron/notifications', handleCron);
cronNotificationRouter.post('/cron/notifications', handleCron);
cronNotificationRouter.get('/cron/notifications/snooze', handleSnoozeCron);
cronNotificationRouter.post('/cron/notifications/snooze', handleSnoozeCron);
cronNotificationRouter.get('/cron/notifications/email-retry', handleEmailRetryCron);
cronNotificationRouter.post('/cron/notifications/email-retry', handleEmailRetryCron);

