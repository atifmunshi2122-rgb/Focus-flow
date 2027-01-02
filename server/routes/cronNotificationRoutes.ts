import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { pushNotificationService } from '../integrations/pushNotificationService.js';
import { emailNotificationService, getEmailProviderConfig } from '../services/emailNotificationService.js';
import { runEmailDigestSweep, type DigestReportType } from '../services/emailDigestService.js';
import { hasServiceAccountCredentials, lookupFirebaseUserWithServiceAccount } from '../firebaseAdmin.js';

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
  const emailCfg = getEmailProviderConfig();
  if (!emailCfg.configured) {
    res.status(503).json({
      success: false,
      error: 'Email provider is not configured (set RESEND_API_KEY and EMAIL_FROM, or EMAIL_WEBHOOK_URL).',
      missingEnv: emailCfg.missingEnv,
    });
    return;
  }
  if (!hasServiceAccountCredentials()) {
    res.status(503).json({ success: false, error: 'Firestore service-account credentials are not configured.' });
    return;
  }
  const result = await emailNotificationService.retryDueEmailsPaginated({
    pageSize: 50,
    maxUsers: 1000,
    verifyActive: async (uid) => {
      const authUser = await lookupFirebaseUserWithServiceAccount(uid).catch(() => null);
      return Boolean(authUser && !authUser.disabled && authUser.email && authUser.emailVerified);
    },
  });
  res.json({ success: true, timestamp: new Date().toISOString(), ...result });
};

const makeEmailDigestHandler = (reportType: DigestReportType) => async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;
  const emailCfg = getEmailProviderConfig();
  if (!emailCfg.configured) {
    res.status(503).json({
      success: false,
      reportType,
      error: 'Email provider is not configured (set RESEND_API_KEY and EMAIL_FROM, or EMAIL_WEBHOOK_URL).',
      missingEnv: emailCfg.missingEnv,
    });
    return;
  }
  if (!hasServiceAccountCredentials()) {
    res.status(503).json({ success: false, reportType, error: 'Firestore service-account credentials are not configured.' });
    return;
  }
  try {
    const startAfterUid = typeof req.query.cursor === 'string' && req.query.cursor.trim() ? req.query.cursor.trim() : undefined;
    const result = await runEmailDigestSweep({
      reportType,
      pageSize: 50,
      maxUsers: 500,
      startAfterUid,
    });
    const hasErrors = result.failed > 0 || result.skippedUnconfigured > 0;
    res.status(hasErrors ? 207 : 200).json({
      success: !hasErrors,
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : `${reportType} email digest failed`;
    res.status(500).json({ error: msg });
  }
};

const handleAllDueEmailDigests = async (req: Request, res: Response) => {
  if (!verifyCronSecret(req, res)) return;
  const emailCfg = getEmailProviderConfig();
  if (!emailCfg.configured) {
    res.status(503).json({
      success: false,
      error: 'Email provider is not configured (set RESEND_API_KEY and EMAIL_FROM, or EMAIL_WEBHOOK_URL).',
      missingEnv: emailCfg.missingEnv,
    });
    return;
  }
  if (!hasServiceAccountCredentials()) {
    res.status(503).json({ success: false, error: 'Firestore service-account credentials are not configured.' });
    return;
  }
  const now = new Date();
  const dow = now.getUTCDay();
  const dom = now.getUTCDate();
  const isWeeklyWindowUtc = dow === 1 || dow === 2; // Mon & Tue UTC covers all IANA timezones (UTC+14 to UTC-12)
  const isMonthlyWindowUtc = dom === 1 || dom === 2; // 1st & 2nd UTC covers all IANA timezones
  const forceAll = req.query.force === 'true';

  const types: DigestReportType[] = ['daily'];
  if (forceAll || isWeeklyWindowUtc) types.push('weekly');
  if (forceAll || isMonthlyWindowUtc) types.push('monthly');

  const results: Record<string, unknown> = {};
  let anyFailed = false;
  for (const t of types) {
    const r = await runEmailDigestSweep({ reportType: t, pageSize: 50, maxUsers: 500, deps: { now } });
    results[t] = r;
    if (r.failed > 0 || r.skippedUnconfigured > 0) anyFailed = true;
  }
  res.status(anyFailed ? 207 : 200).json({
    success: !anyFailed,
    timestamp: now.toISOString(),
    executedTypes: types,
    results,
  });
};

cronNotificationRouter.get('/cron/notifications', handleCron);
cronNotificationRouter.post('/cron/notifications', handleCron);
cronNotificationRouter.get('/cron/notifications/snooze', handleSnoozeCron);
cronNotificationRouter.post('/cron/notifications/snooze', handleSnoozeCron);
cronNotificationRouter.get('/cron/notifications/email-retry', handleEmailRetryCron);
cronNotificationRouter.post('/cron/notifications/email-retry', handleEmailRetryCron);
cronNotificationRouter.get('/cron/notifications/email-digest', handleAllDueEmailDigests);
cronNotificationRouter.post('/cron/notifications/email-digest', handleAllDueEmailDigests);
cronNotificationRouter.get('/cron/notifications/email-digest/daily', makeEmailDigestHandler('daily'));
cronNotificationRouter.post('/cron/notifications/email-digest/daily', makeEmailDigestHandler('daily'));
cronNotificationRouter.get('/cron/notifications/email-digest/weekly', makeEmailDigestHandler('weekly'));
cronNotificationRouter.post('/cron/notifications/email-digest/weekly', makeEmailDigestHandler('weekly'));
cronNotificationRouter.get('/cron/notifications/email-digest/monthly', makeEmailDigestHandler('monthly'));
cronNotificationRouter.post('/cron/notifications/email-digest/monthly', makeEmailDigestHandler('monthly'));

