import { Router, type Request, type Response } from 'express';
import {
  asyncHandler,
  requireAuthUser,
} from './shared.js';
import {
  getSharedRateLimitStore,
  resolveClientIp,
  sanitizeLogData,
  type RateLimitResult,
  type RateLimitStore,
} from '../security.js';
import {
  exchangeFocusFlowIdForCustomToken,
  FocusFlowIdServiceError,
  getFocusFlowIdForUid,
  hashFocusFlowIdForKey,
  normalizeFocusFlowId,
  provisionFocusFlowIdForUid,
  revokeFocusFlowIdForUid,
  rotateFocusFlowIdForUid,
  type FocusFlowIdServiceDeps,
} from '../services/focusFlowIdService.js';
import {
  createMemoryLockoutStore,
  defaultFocusFlowIdLockoutService,
  FocusFlowIdLockoutService,
  type LockoutStoreAdapter,
} from '../services/focusFlowIdLockoutService.js';
import { securityPrivacyService } from '../services/securityPrivacyService.js';

export const PUBLIC_INVALID_ID_ERROR = 'Invalid FocusFlow ID';
export const PUBLIC_RATE_LIMIT_ERROR = 'Too many attempts. Please try again later.';
export const PUBLIC_UNAVAILABLE_ERROR = 'Unable to sign in. Please try again later.';

export interface FocusFlowIdRateLimitConfig {
  ipWindowMs?: number;
  ipMaxRequests?: number;
  idHashWindowMs?: number;
  idHashMaxRequests?: number;
  cooldownDurationsMs?: number[];
  cooldownResetWindowMs?: number;
}

export interface CreateFocusFlowIdRoutersOptions {
  serviceDeps?: FocusFlowIdServiceDeps;
  rateLimitStore?: RateLimitStore | null;
  lockoutStore?: LockoutStoreAdapter | null;
  rateLimitConfig?: FocusFlowIdRateLimitConfig;
  now?: () => number;
  logger?: (message: string, payload?: string) => void;
}

interface LocalWindowRecord {
  count: number;
  resetAt: number;
}

interface CooldownRecord {
  failures: number;
  cooldownUntil: number;
  lastFailureAt: number;
}

const DEFAULT_COOLDOWN_DURATIONS_MS = [
  0,        // 1st failure: no cooldown
  0,        // 2nd failure: no cooldown
  5_000,    // 3rd failure: 5s
  15_000,   // 4th failure: 15s
  60_000,   // 5th failure: 60s
  300_000,  // 6th+ failure: 5m
];

export function createFocusFlowIdRouters(options: CreateFocusFlowIdRoutersOptions = {}) {
  const ipWindowMs = options.rateLimitConfig?.ipWindowMs ?? 5 * 60_000;
  const ipMaxRequests = options.rateLimitConfig?.ipMaxRequests ?? 10;
  const idHashWindowMs = options.rateLimitConfig?.idHashWindowMs ?? 10 * 60_000;
  const idHashMaxRequests = options.rateLimitConfig?.idHashMaxRequests ?? 6;
  const cooldownDurationsMs =
    options.rateLimitConfig?.cooldownDurationsMs ?? DEFAULT_COOLDOWN_DURATIONS_MS;
  const cooldownResetWindowMs =
    options.rateLimitConfig?.cooldownResetWindowMs ?? 15 * 60_000;

  const nowFn = options.now ?? (() => Date.now());
  const logWarn = options.logger ?? ((msg: string, payload?: string) => {
    if (payload) {
      console.warn(msg, payload);
    } else {
      console.warn(msg);
    }
  });

  const localWindowMap = new Map<string, LocalWindowRecord>();
  const cooldownMap = new Map<string, CooldownRecord>();
  const testMemoryLockoutStore =
    options.lockoutStore === undefined
      ? options.serviceDeps || options.now || options.rateLimitStore !== undefined
        ? createMemoryLockoutStore()
        : null
      : options.lockoutStore ?? createMemoryLockoutStore();
  const lockoutService = testMemoryLockoutStore
    ? new FocusFlowIdLockoutService(testMemoryLockoutStore, nowFn)
    : defaultFocusFlowIdLockoutService;

  function incrementLocalWindow(key: string, windowMs: number): RateLimitResult {
    const now = nowFn();
    let rec = localWindowMap.get(key);
    if (!rec || now >= rec.resetAt) {
      if (localWindowMap.size >= 10_000) {
        for (const [k, v] of localWindowMap.entries()) {
          if (now >= v.resetAt) localWindowMap.delete(k);
        }
        if (localWindowMap.size >= 10_000) {
          const oldest = localWindowMap.keys().next().value;
          if (oldest) localWindowMap.delete(oldest);
        }
      }
      rec = { count: 1, resetAt: now + windowMs };
      localWindowMap.set(key, rec);
    } else {
      rec.count += 1;
    }
    return { count: rec.count, resetAt: rec.resetAt };
  }

  async function checkWindowLimit(
    key: string,
    windowMs: number,
    maxRequests: number
  ): Promise<{
    allowed: boolean;
    unavailable?: boolean;
    remaining: number;
    retryAfterSeconds: number;
    limit: number;
    storeMode: 'shared' | 'local_fallback_strict' | 'unavailable';
  }> {
    const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
    const store =
      options.rateLimitStore !== undefined
        ? options.rateLimitStore
        : getSharedRateLimitStore();

    if (store) {
      try {
        const result = await store.increment(key, windowMs);
        const remaining = Math.max(0, maxRequests - result.count);
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((result.resetAt - nowFn()) / 1000)
        );
        return {
          allowed: result.count <= maxRequests,
          remaining,
          retryAfterSeconds,
          limit: maxRequests,
          storeMode: 'shared',
        };
      } catch {
        if (isProd) {
          return {
            allowed: false,
            unavailable: true,
            remaining: 0,
            retryAfterSeconds: 60,
            limit: maxRequests,
            storeMode: 'unavailable',
          };
        }
        // In non-production, fall through to strict local fallback when shared store fails
      }
    }

    if (isProd) {
      return {
        allowed: false,
        unavailable: true,
        remaining: 0,
        retryAfterSeconds: 60,
        limit: maxRequests,
        storeMode: 'unavailable',
      };
    }

    // Strict local fallback (non-production only): halve configured threshold when distributed store is unavailable
    // (unless caller explicitly provided custom rateLimitConfig for deterministic tests)
    const strictLimit =
      options.rateLimitConfig !== undefined
        ? maxRequests
        : Math.max(1, Math.floor(maxRequests / 2));
    const result = incrementLocalWindow(key, windowMs);
    const remaining = Math.max(0, strictLimit - result.count);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((result.resetAt - nowFn()) / 1000)
    );
    return {
      allowed: result.count <= strictLimit,
      remaining,
      retryAfterSeconds,
      limit: strictLimit,
      storeMode: 'local_fallback_strict',
    };
  }

  function getActiveCooldownSeconds(key: string): number {
    const now = nowFn();
    const rec = cooldownMap.get(key);
    if (!rec) return 0;
    if (now - rec.lastFailureAt > cooldownResetWindowMs && now >= rec.cooldownUntil) {
      cooldownMap.delete(key);
      return 0;
    }
    if (now < rec.cooldownUntil) {
      return Math.max(1, Math.ceil((rec.cooldownUntil - now) / 1000));
    }
    return 0;
  }

  function recordFailure(key: string): { failures: number; cooldownSeconds: number } {
    const now = nowFn();
    const prev = cooldownMap.get(key);
    const failures =
      prev && now - prev.lastFailureAt <= cooldownResetWindowMs
        ? prev.failures + 1
        : 1;
    const idx = Math.min(failures - 1, cooldownDurationsMs.length - 1);
    const durationMs = cooldownDurationsMs[idx] ?? 0;
    const cooldownUntil = durationMs > 0 ? now + durationMs : 0;

    if (cooldownMap.size >= 10_000 && !prev) {
      const oldest = cooldownMap.keys().next().value;
      if (oldest) cooldownMap.delete(oldest);
    }

    cooldownMap.set(key, {
      failures,
      cooldownUntil,
      lastFailureAt: now,
    });

    return {
      failures,
      cooldownSeconds: durationMs > 0 ? Math.ceil(durationMs / 1000) : 0,
    };
  }

  function clearFailures(key: string): void {
    cooldownMap.delete(key);
  }

  function logAbuseEvent(
    event: string,
    details: Record<string, unknown>
  ): void {
    logWarn(
      `[FocusFlowID Auth] ${event}`,
      JSON.stringify(sanitizeLogData(details))
    );
  }

  const publicRouter = Router();
  const ownerRouter = Router();

  /**
   * Public endpoint: exchange a 6-character FocusFlow ID for a Firebase Custom Token.
   * Mounted BEFORE requireUserContext in server/routes/index.ts.
   */
  publicRouter.post(
    '/auth/focusflow-id/login',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const clientIp = resolveClientIp(req);
      const rawInput =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>).focusFlowId
          : undefined;
      const normalized = normalizeFocusFlowId(rawInput);
      const idHash = hashFocusFlowIdForKey(normalized || 'invalid_empty');

      const ipCooldownKey = `ffid:cd:ip:${clientIp}`;
      const pairCooldownKey = `ffid:cd:pair:${clientIp}:${idHash}`;
      const lockoutKeys = [
        `ffid:lock:ip:${clientIp}`,
        `ffid:lock:id:${idHash}`,
        `ffid:lock:pair:${clientIp}:${idHash}`,
      ];

      // 1. Persistent progressive lockout check (Decision 2: 4 fails -> 2m, then 1 fail -> 5m -> 15m -> 30m -> 1h)
      let lockStatus = {
        locked: false,
        retryAfterSeconds: 0,
        lockedUntilMs: 0,
        escalationStage: 0,
        failedAttempts: 0,
      };
      try {
        lockStatus = await lockoutService.checkKeys(lockoutKeys);
      } catch (err) {
        logAbuseEvent('lockout_store_unavailable', {
          ip: clientIp,
          idHash,
          error: err instanceof Error ? err.message : 'unknown_error',
        });
        res.status(503).json({ error: PUBLIC_UNAVAILABLE_ERROR });
        return;
      }
      const activeCooldownSec = Math.max(
        lockStatus.retryAfterSeconds,
        getActiveCooldownSeconds(ipCooldownKey),
        getActiveCooldownSeconds(pairCooldownKey)
      );
      if (lockStatus.locked || activeCooldownSec > 0) {
        const retrySec = Math.max(1, activeCooldownSec);
        const lockedUntilIso =
          lockStatus.lockedUntilMs > 0
            ? new Date(lockStatus.lockedUntilMs).toISOString()
            : new Date(nowFn() + retrySec * 1000).toISOString();
        res.setHeader('Retry-After', String(retrySec));
        logAbuseEvent('cooldown_blocked', {
          ip: clientIp,
          idHash,
          retryAfterSeconds: retrySec,
          escalationStage: lockStatus.escalationStage,
        });
        res.status(429).json({
          error: PUBLIC_RATE_LIMIT_ERROR,
          retryAfterSeconds: retrySec,
          lockedUntil: lockedUntilIso,
          escalationStage: lockStatus.escalationStage,
        });
        return;
      }

      // 2. Per-IP and per-ID-hash rate limits
      const ipLimit = await checkWindowLimit(
        `rl:ffid:ip:${clientIp}`,
        ipWindowMs,
        ipMaxRequests
      );
      if (ipLimit.unavailable) {
        res.setHeader('X-RateLimit-Store', ipLimit.storeMode);
        logAbuseEvent('rate_limit_store_unavailable', { ip: clientIp, idHash });
        res.status(503).json({ error: PUBLIC_UNAVAILABLE_ERROR });
        return;
      }
      res.setHeader('X-RateLimit-Limit', String(ipLimit.limit));
      res.setHeader('X-RateLimit-Remaining', String(ipLimit.remaining));
      res.setHeader('X-RateLimit-Reset', String(ipLimit.retryAfterSeconds));
      res.setHeader('X-RateLimit-Store', ipLimit.storeMode);

      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
        logAbuseEvent('rate_limit_ip_exceeded', {
          ip: clientIp,
          idHash,
          retryAfterSeconds: ipLimit.retryAfterSeconds,
          storeMode: ipLimit.storeMode,
        });
        res.status(429).json({
          error: PUBLIC_RATE_LIMIT_ERROR,
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        });
        return;
      }

      const idLimit = await checkWindowLimit(
        `rl:ffid:id:${idHash}`,
        idHashWindowMs,
        idHashMaxRequests
      );
      if (idLimit.unavailable) {
        res.setHeader('X-RateLimit-Store', idLimit.storeMode);
        logAbuseEvent('rate_limit_store_unavailable', { ip: clientIp, idHash });
        res.status(503).json({ error: PUBLIC_UNAVAILABLE_ERROR });
        return;
      }
      if (!idLimit.allowed) {
        res.setHeader('Retry-After', String(idLimit.retryAfterSeconds));
        logAbuseEvent('rate_limit_id_exceeded', {
          ip: clientIp,
          idHash,
          retryAfterSeconds: idLimit.retryAfterSeconds,
          storeMode: idLimit.storeMode,
        });
        res.status(429).json({
          error: PUBLIC_RATE_LIMIT_ERROR,
          retryAfterSeconds: idLimit.retryAfterSeconds,
        });
        return;
      }

      // 3. Exchange FocusFlow ID for a Firebase Custom Token bound to canonical UID
      try {
        const result = await exchangeFocusFlowIdForCustomToken(
          normalized,
          options.serviceDeps
        );

        clearFailures(ipCooldownKey);
        clearFailures(pairCooldownKey);
        await lockoutService.resetOnSuccess(lockoutKeys);

        res.status(200).json({
          customToken: result.customToken,
        });
      } catch (err) {
        if (err instanceof FocusFlowIdServiceError) {
          if (err.code === 'BACKEND_UNAVAILABLE') {
            logAbuseEvent('backend_unavailable', {
              ip: clientIp,
              idHash,
              code: err.code,
            });
            res.status(503).json({ error: PUBLIC_UNAVAILABLE_ERROR });
            return;
          }

          // Invalid / unknown / revoked / disabled ID -> record persistent failure & return generic error
          const lockFail = await lockoutService.recordFailure(lockoutKeys);
          const ipFail = recordFailure(ipCooldownKey);
          const pairFail = recordFailure(pairCooldownKey);
          logAbuseEvent('login_failed', {
            ip: clientIp,
            idHash,
            failures: Math.max(lockFail.failedAttempts, ipFail.failures, pairFail.failures),
            cooldownSeconds: Math.max(
              lockFail.retryAfterSeconds,
              ipFail.cooldownSeconds,
              pairFail.cooldownSeconds
            ),
            escalationStage: lockFail.escalationStage,
          });
          if (lockFail.locked) {
            res.setHeader('Retry-After', String(lockFail.retryAfterSeconds));
            res.status(429).json({
              error: PUBLIC_RATE_LIMIT_ERROR,
              retryAfterSeconds: lockFail.retryAfterSeconds,
              lockedUntil: new Date(lockFail.lockedUntilMs).toISOString(),
              escalationStage: lockFail.escalationStage,
            });
            return;
          }
          res.status(401).json({
            error: PUBLIC_INVALID_ID_ERROR,
            remainingAttemptsBeforeLock: lockFail.remainingAttemptsBeforeLock,
          });
          return;
        }

        logAbuseEvent('unexpected_error', {
          ip: clientIp,
          idHash,
          error: err instanceof Error ? err.message : 'unknown_error',
        });
        res.status(503).json({ error: PUBLIC_UNAVAILABLE_ERROR });
      }
    })
  );

  /**
   * Authenticated endpoint: idempotently provision or fetch the caller's permanent FocusFlow ID.
   * UID is strictly derived from verified req.auth.userId; client-supplied UIDs are ignored.
   */
  ownerRouter.post(
    '/auth/focusflow-id/provision',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const auth = requireAuthUser(req, res);
      if (!auth) return;

      try {
        const result = await provisionFocusFlowIdForUid(
          auth.userId,
          {
            email: auth.email,
            name: auth.name,
          },
          options.serviceDeps
        );

        res.status(200).json({
          focusFlowId: result.focusFlowId,
          status: result.status,
          created: result.created,
        });
      } catch (err) {
        if (err instanceof FocusFlowIdServiceError) {
          res.status(err.httpStatus).json({
            error: err.message,
            code: err.code,
          });
          return;
        }
        res.status(503).json({
          error: 'Unable to provision FocusFlow ID right now. Please try again later.',
          code: 'PROVISION_UNAVAILABLE',
        });
      }
    })
  );

  /**
   * Authenticated endpoint: read the caller's FocusFlow ID status without mutating.
   */
  ownerRouter.get(
    '/auth/focusflow-id/me',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const auth = requireAuthUser(req, res);
      if (!auth) return;

      const current = await getFocusFlowIdForUid(auth.userId, options.serviceDeps);
      res.status(200).json({
        focusFlowId: current?.focusFlowId ?? null,
        status: current?.status ?? null,
      });
    })
  );

  /**
   * Authenticated endpoint: rotate the caller's FocusFlow ID (revokes old ID immediately).
   */
  ownerRouter.post(
    '/auth/focusflow-id/rotate',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const auth = requireAuthUser(req, res);
      if (!auth) return;

      const rotated = await rotateFocusFlowIdForUid(auth.userId);
      await securityPrivacyService.recordSecurityEvent({
        userId: auth.userId,
        eventType: 'focusflow_id_rotated',
        summary: 'Rotated FocusFlow ID and revoked the previous ID.',
        severity: 'warning',
        notifyEmail: true,
      });
      res.status(200).json(rotated);
    })
  );

  /**
   * Authenticated endpoint: revoke the caller's FocusFlow ID (Google Login remains unaffected).
   */
  ownerRouter.post(
    '/auth/focusflow-id/revoke',
    asyncHandler(async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const auth = requireAuthUser(req, res);
      if (!auth) return;

      const revoked = await revokeFocusFlowIdForUid(auth.userId);
      await securityPrivacyService.recordSecurityEvent({
        userId: auth.userId,
        eventType: 'focusflow_id_revoked',
        summary: 'Revoked FocusFlow ID login. Google Login remains active.',
        severity: 'warning',
        notifyEmail: true,
      });
      res.status(200).json(revoked);
    })
  );

  return {
    publicRouter,
    ownerRouter,
    resetRateLimitsForTests() {
      localWindowMap.clear();
      cooldownMap.clear();
      if (testMemoryLockoutStore && 'clear' in testMemoryLockoutStore) {
        (testMemoryLockoutStore as { clear: () => void }).clear();
      }
    },
  };
}

const defaultRouters = createFocusFlowIdRouters();
export const focusFlowIdPublicRouter = defaultRouters.publicRouter;
export const focusFlowIdOwnerRouter = defaultRouters.ownerRouter;
