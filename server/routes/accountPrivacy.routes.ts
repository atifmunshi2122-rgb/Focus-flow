import { Router, type Request, type Response } from 'express';
import { asyncHandler, requireAuthUser } from './shared.js';
import { rateLimiter, resolveClientIp } from '../security.js';
import { permanentlyDeleteAccount } from '../services/accountDeletionService.js';
import { securityPrivacyService } from '../services/securityPrivacyService.js';
import { emailNotificationService, getEmailProviderConfig } from '../services/emailNotificationService.js';
import { buildHealthPayload, buildReadinessPayload, getCanonicalAppVersion, getDeploymentSha } from '../version.js';

export const accountPrivacyRouter = Router();

/**
 * Decision 1 — Complete Permanent Account Deletion (NO 30-day recovery / NO grace period).
 * Requires explicit confirmationPhrase === "DELETE PERMANENTLY" and authenticated non-guest session.
 * Shared records (Couple Vaults, Study Squads, Study DMs) are preserved with "Deleted User" anonymization.
 */
accountPrivacyRouter.post(
  '/account/delete-permanently',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 5, keyPrefix: 'acct_del', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = requireAuthUser(req, res);
    if (!auth) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const confirmationPhrase = typeof body.confirmationPhrase === 'string' ? body.confirmationPhrase : '';

    if (confirmationPhrase !== 'DELETE PERMANENTLY') {
      res.status(400).json({ error: 'Please type "DELETE PERMANENTLY" to confirm permanent account deletion.' });
      return;
    }

    // Critical A fix: strictly verify cryptographic Firebase ID token auth_time claim (never trust client body timestamp!)
    const MAX_REAUTH_AGE_SEC = 5 * 60;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof auth.authTime !== 'number' ||
      !Number.isFinite(auth.authTime) ||
      auth.authTime <= 0 ||
      nowSec - auth.authTime > MAX_REAUTH_AGE_SEC
    ) {
      res.status(401).json({
        error: 'Recent server-verified reauthentication is required. Please sign in again and retry within 5 minutes.',
        code: 'REAUTH_REQUIRED',
      });
      return;
    }

    const result = await permanentlyDeleteAccount(auth.userId, confirmationPhrase);
    res.status(result.deleted ? 200 : 207).json(result);
  })
);

/**
 * Decision 15 — Privacy Settings (Firestore-backed with server-side enforcement)
 */
accountPrivacyRouter.get(
  '/privacy-security/privacy',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json(await securityPrivacyService.getPrivacySettings(auth.userId));
  })
);

accountPrivacyRouter.put(
  '/privacy-security/privacy',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const updated = await securityPrivacyService.updatePrivacySettings(auth.userId, body);
    res.json(updated);
  })
);

/**
 * Decision 15 — Blocked Users (List, Block, Unblock)
 */
accountPrivacyRouter.get(
  '/privacy-security/blocked',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json({ blockedUsers: await securityPrivacyService.listBlockedUsers(auth.userId) });
  })
);

accountPrivacyRouter.post(
  '/privacy-security/blocked',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const targetUid = typeof body.targetUid === 'string' ? body.targetUid : '';
    const reason = typeof body.reason === 'string' ? body.reason : undefined;
    if (!targetUid.trim() || targetUid.trim() === auth.userId) {
      res.status(400).json({ error: 'Valid targetUid is required.' });
      return;
    }
    res.status(201).json(await securityPrivacyService.blockUser(auth.userId, targetUid, reason));
  })
);

accountPrivacyRouter.delete(
  '/privacy-security/blocked/:targetUid',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json(await securityPrivacyService.unblockUser(auth.userId, req.params.targetUid));
  })
);

/**
 * Decision 15 — Active Sessions, Devices, Sign Out All Devices
 */
accountPrivacyRouter.get(
  '/privacy-security/sessions',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json({ sessions: await securityPrivacyService.listSessions(auth.userId) });
  })
);

accountPrivacyRouter.post(
  '/privacy-security/sessions/heartbeat',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const session = await securityPrivacyService.registerOrTouchSession({
      userId: auth.userId,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
      deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
      platform: typeof body.platform === 'string' ? body.platform : undefined,
      authMethod:
        body.authMethod === 'google' || body.authMethod === 'focusflow_id' || body.authMethod === 'email'
          ? body.authMethod
          : 'unknown',
      ip: resolveClientIp(req),
      userAgent: req.headers['user-agent'],
    });
    res.json({ session });
  })
);

accountPrivacyRouter.delete(
  '/privacy-security/sessions/:sessionId',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json(await securityPrivacyService.revokeSession(auth.userId, req.params.sessionId));
  })
);

accountPrivacyRouter.post(
  '/privacy-security/sessions/revoke-all',
  rateLimiter({ windowMs: 15 * 60_000, maxRequests: 10, keyPrefix: 'sess_revoke', routeClass: 'sensitive' }),
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    res.json(await securityPrivacyService.revokeAllSessions(auth.userId));
  })
);

/**
 * Decision 15 — Immutable Security Activity Log & Password Change Event Audit
 */
accountPrivacyRouter.get(
  '/privacy-security/events',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    res.json({ events: await securityPrivacyService.listSecurityEvents(auth.userId, limit) });
  })
);

accountPrivacyRouter.post(
  '/privacy-security/events/password-activity',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = body.action === 'password_reset_requested' ? 'password_reset_requested' : 'password_changed';
    const event = await securityPrivacyService.recordSecurityEvent({
      userId: auth.userId,
      eventType: action,
      summary:
        action === 'password_changed'
          ? 'Account password was changed.'
          : 'Password reset email was requested.',
      severity: 'critical',
      notifyEmail: true,
    });
    res.status(201).json({ event });
  })
);

/**
 * Decision 6 — Email Notification Outbox Status (owner-only, non-secret)
 */
accountPrivacyRouter.get(
  '/notifications/email/status',
  asyncHandler(async (req: Request, res: Response) => {
    const auth = requireAuthUser(req, res);
    if (!auth) return;
    const cfg = getEmailProviderConfig();
    const recent = await emailNotificationService.listOutbox(auth.userId, 25);
    res.json({
      provider: cfg.provider,
      configured: cfg.configured,
      missingEnv: cfg.missingEnv,
      recent: recent.map((r) => ({
        id: r.id,
        templateKey: r.templateKey,
        subject: r.subject,
        status: r.status,
        mandatory: r.mandatory,
        attemptCount: r.attemptCount,
        sentAt: r.sentAt ?? null,
        lastError: r.lastError ?? null,
        createdAt: r.createdAt,
      })),
    });
  })
);

/**
 * Decision 13 — Real Non-Secret System & Architecture Connectivity Info
 */
accountPrivacyRouter.get(
  '/system/info',
  asyncHandler(async (_req: Request, res: Response) => {
    const health = buildHealthPayload();
    const readiness = buildReadinessPayload();
    const emailCfg = getEmailProviderConfig();
    const hasRedis = Boolean(
      process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
    );
    const hasGoogleCalendarOAuth = Boolean(
      process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
    );

    const checks = (readiness.checks && typeof readiness.checks === 'object'
      ? readiness.checks
      : {}) as Record<string, unknown>;
    const firebaseAdminOk = checks.firebaseAdminConfigured === true;
    const rateLimitStoreStatus = typeof checks.rateLimitStore === 'string' ? checks.rateLimitStore : 'unknown';

    res.json({
      appName: 'FocusFlow & Finance',
      version: getCanonicalAppVersion(),
      deploymentSha: getDeploymentSha(),
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      runtime: `Node ${process.version}`,
      timestamp: new Date().toISOString(),
      healthStatus: health.status,
      readinessStatus: readiness.status,
      integrations: {
        firestoreAdmin: {
          connected: firebaseAdminOk,
          detail: firebaseAdminOk ? 'Firebase Admin configured' : 'Firebase Admin credentials missing',
        },
        fcmPush: {
          connected: firebaseAdminOk,
          detail: firebaseAdminOk ? 'Firebase Admin initialized' : 'Requires Firebase Admin credentials',
        },
        emailDelivery: {
          connected: emailCfg.configured,
          provider: emailCfg.provider,
          detail: emailCfg.configured
            ? `Provider configured (${emailCfg.provider})`
            : 'Not configured (missing RESEND_API_KEY / EMAIL_FROM or EMAIL_WEBHOOK_URL)',
        },
        sharedRateLimit: {
          connected: hasRedis,
          detail: hasRedis ? `Upstash Redis REST active (${rateLimitStoreStatus})` : `Firestore / local fallback active (${rateLimitStoreStatus})`,
        },
        googleCalendarOAuth: {
          connected: hasGoogleCalendarOAuth,
          detail: hasGoogleCalendarOAuth ? 'Server OAuth configured' : 'Requires GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET',
        },
        googleSheetsTwoWay: {
          connected: true,
          detail: 'Client OAuth + conflict-aware 3-way merge active',
        },
      },
    });
  })
);
