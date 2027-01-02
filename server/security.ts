import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const rateLimitMap = new Map<string, RateLimitRecord>();

// Cleanup stale entries every 5 minutes to avoid memory leaks
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetAt) {
      rateLimitMap.delete(key);
    }
  }
}, 300_000);
if (cleanupTimer.unref) {
  cleanupTimer.unref();
}

export type RateLimitFailurePolicy = 'local_fallback' | 'strict_local_fallback' | 'fail_closed';
export type RateLimitRouteClass = 'general' | 'sensitive' | 'public_callback';
export type RateLimitStoreHealth = 'shared' | 'not_configured' | 'degraded' | 'unavailable';

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  message?: string;
  keyPrefix?: string;
  store?: RateLimitStore;
  failurePolicy?: RateLimitFailurePolicy;
  routeClass?: RateLimitRouteClass;
}

export interface RateLimitResult {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  increment(key: string, windowMs: number): Promise<RateLimitResult>;
}

export interface RateLimitStoreStatus {
  status: RateLimitStoreHealth;
  configured: boolean;
  fallbackCount: number;
  lastErrorAt: string | null;
}

const ATOMIC_INCR_PEXPIRE_LUA =
  'local c = redis.call("INCR", KEYS[1]); local t = redis.call("PTTL", KEYS[1]); if c == 1 or t < 0 then redis.call("PEXPIRE", KEYS[1], ARGV[1]); t = tonumber(ARGV[1]); end; return {c, t}';

function isValidUpstashUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Shared Redis REST rate-limit store (Upstash-compatible, zero extra npm deps).
 * Uses a single atomic Lua EVAL via Upstash REST pipeline so concurrent first hits
 * always set PEXPIRE atomically and never leave a key without TTL.
 */
export function createUpstashRedisStore(
  restUrl: string,
  restToken: string,
  timeoutMs = 1500
): RateLimitStore {
  const baseUrl = restUrl.replace(/\/+$/, '');
  return {
    async increment(key: string, windowMs: number): Promise<RateLimitResult> {
      const safeWindowMs = Math.max(1000, Math.round(windowMs));
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await fetch(`${baseUrl}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${restToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['EVAL', ATOMIC_INCR_PEXPIRE_LUA, '1', key, String(safeWindowMs)],
          ]),
          signal: controller.signal,
        });
        if (!resp.ok) {
          throw new Error(`Redis REST status ${resp.status}`);
        }
        const data = (await resp.json()) as Array<{ result?: unknown; error?: string }>;
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error('Redis REST malformed pipeline response');
        }
        const first = data[0];
        if (first?.error) {
          throw new Error('Redis REST command error');
        }
        if (!Array.isArray(first?.result) || first.result.length < 2) {
          throw new Error('Redis REST malformed EVAL tuple');
        }
        const count = Number(first.result[0]);
        const pttl = Number(first.result[1]);
        if (!Number.isFinite(count) || count < 1 || !Number.isFinite(pttl)) {
          throw new Error('Redis REST non-numeric counter/ttl');
        }
        const effectiveTtlMs = pttl > 0 ? pttl : safeWindowMs;
        return { count, resetAt: Date.now() + Math.max(1000, effectiveTtlMs) };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

let cachedSharedStore: RateLimitStore | null | undefined;
let warnedMissingSharedStore = false;
let sharedStoreDegraded = false;
let sharedStoreConsecutiveFailures = 0;
let sharedStoreFallbackCount = 0;
let sharedStoreLastErrorAt: string | null = null;

export function getSharedRateLimitStore(): RateLimitStore | null {
  if (cachedSharedStore !== undefined) return cachedSharedStore;
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token && isValidUpstashUrl(url)) {
    cachedSharedStore = createUpstashRedisStore(url, token);
    return cachedSharedStore;
  }
  cachedSharedStore = null;
  if (
    !warnedMissingSharedStore &&
    (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')
  ) {
    warnedMissingSharedStore = true;
    console.warn(
      '[Security] Shared rate-limit store (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) is not configured or invalid. Using per-instance in-memory Map fallback.'
    );
  }
  return null;
}

/**
 * Returns truthful, secret-safe rate-limit store status for health/readiness telemetry.
 */
export function getRateLimitStoreStatus(): RateLimitStoreStatus {
  const store = getSharedRateLimitStore();
  if (!store) {
    return {
      status: 'not_configured',
      configured: false,
      fallbackCount: sharedStoreFallbackCount,
      lastErrorAt: sharedStoreLastErrorAt,
    };
  }
  let status: RateLimitStoreHealth = 'shared';
  if (sharedStoreConsecutiveFailures >= 3) {
    status = 'unavailable';
  } else if (sharedStoreDegraded) {
    status = 'degraded';
  }
  return {
    status,
    configured: true,
    fallbackCount: sharedStoreFallbackCount,
    lastErrorAt: sharedStoreLastErrorAt,
  };
}

export function _resetRateLimitStoreForTests(): void {
  cachedSharedStore = undefined;
  warnedMissingSharedStore = false;
  sharedStoreDegraded = false;
  sharedStoreConsecutiveFailures = 0;
  sharedStoreFallbackCount = 0;
  sharedStoreLastErrorAt = null;
}

function incrementInMemory(key: string, windowMs: number): RateLimitResult {
  const now = Date.now();
  let record = rateLimitMap.get(key);
  if (!record || now > record.resetAt) {
    if (rateLimitMap.size >= 10_000) {
      for (const [k, v] of rateLimitMap.entries()) {
        if (now > v.resetAt) rateLimitMap.delete(k);
      }
      if (rateLimitMap.size >= 10_000) {
        const oldestKey = rateLimitMap.keys().next().value;
        if (oldestKey) rateLimitMap.delete(oldestKey);
      }
    }
    record = {
      count: 1,
      resetAt: now + windowMs,
    };
    rateLimitMap.set(key, record);
  } else {
    record.count += 1;
  }
  return { count: record.count, resetAt: record.resetAt };
}

/**
 * Safely configures proxy trust on an Express application based on TRUST_PROXY environment configuration.
 *
 * Supported values:
 * - undefined / "" / "false" / "0" -> false (direct connection, default)
 * - "true" -> true (trust all upstream proxies)
 * - Positive integer (e.g. "1", "2") -> number of trusted hops
 * - Subnets / IP ranges / predefined names (e.g. "loopback", "linklocal", "uniquelocal", or comma-separated IPs)
 *
 * Missing, invalid, or unsupported configurations fail safely to false (no proxy trusted).
 */
export function configureTrustProxy(
  app: { set: (setting: string, val: unknown) => unknown },
  trustProxyEnv?: string
): boolean | number | string {
  if (!trustProxyEnv || trustProxyEnv.trim() === '' || trustProxyEnv === 'false' || trustProxyEnv === '0') {
    app.set('trust proxy', false);
    return false;
  }

  const trimmed = trustProxyEnv.trim();

  // Boolean true
  if (trimmed.toLowerCase() === 'true') {
    app.set('trust proxy', true);
    return true;
  }

  // Integer hop count (must be positive)
  if (/^[+-]?\d+$/.test(trimmed)) {
    const hops = parseInt(trimmed, 10);
    if (!isNaN(hops) && hops > 0) {
      app.set('trust proxy', hops);
      return hops;
    }
    app.set('trust proxy', false);
    return false;
  }

  // Subnets, CIDR, or predefined ranges (e.g. loopback, linklocal)
  try {
    app.set('trust proxy', trimmed);
    return trimmed;
  } catch (err) {
    console.warn(
      `[Security] Warning: Invalid TRUST_PROXY configuration "${trimmed}" (${err instanceof Error ? err.message : String(err)}). Failing safely to trust proxy = false.`
    );
    app.set('trust proxy', false);
    return false;
  }
}

/**
 * Resolves the client IP address safely according to the configured proxy trust policy.
 * - If proxy trust is explicitly configured on the Express app (`app.get('trust proxy')` is truthy),
 *   uses Express's validated `req.ip`.
 * - Otherwise (for direct connections, or missing/falsy proxy trust), strictly uses the
 *   underlying socket peer address (`req.socket.remoteAddress`).
 * - Raw `X-Forwarded-For` headers are NEVER trusted directly.
 */
export function resolveClientIp(req: Request): string {
  const trustProxySetting = req.app?.get ? req.app.get('trust proxy') : false;
  const isProxyTrusted = Boolean(trustProxySetting);

  let rawIp: string | undefined;

  if (isProxyTrusted && req.ip) {
    rawIp = req.ip;
  } else {
    rawIp = req.socket?.remoteAddress;
  }

  if (!rawIp) {
    rawIp = req.ip || 'unknown_client';
  }

  // Normalize IPv4-mapped IPv6 address (::ffff:x.x.x.x -> x.x.x.x)
  if (rawIp.startsWith('::ffff:')) {
    rawIp = rawIp.slice(7);
  }

  return rawIp;
}

/**
 * Reset in-memory rate limit table (useful for isolated tests).
 */
export function _resetRateLimitMap(): void {
  rateLimitMap.clear();
}

/**
 * Stricter per-endpoint rate limit presets for sensitive actions.
 * Use distinct keyPrefix values so they do not share quota with the global limiter.
 */
export const rateLimitPresets = {
  auth: {
    keyPrefix: 'rl:auth',
    windowMs: 60_000,
    maxRequests: 20,
    routeClass: 'sensitive',
    failurePolicy: 'strict_local_fallback',
    message: 'Too many authentication attempts. Please wait a minute and try again.',
  },
  aiChat: {
    keyPrefix: 'rl:ai',
    windowMs: 60_000,
    maxRequests: 20,
    routeClass: 'sensitive',
    failurePolicy: 'strict_local_fallback',
    message: 'AI chat rate limit exceeded. Please wait a moment before sending another message.',
  },
  publicCallback: {
    keyPrefix: 'rl:callback',
    windowMs: 60_000,
    maxRequests: 30,
    routeClass: 'public_callback',
    failurePolicy: 'strict_local_fallback',
    message: 'Too many callback requests. Please wait a minute and try again.',
  },
  inviteAccept: {
    keyPrefix: 'rl:invite',
    windowMs: 60_000,
    maxRequests: 10,
    routeClass: 'sensitive',
    failurePolicy: 'strict_local_fallback',
    message: 'Too many invitation acceptance attempts. Please wait a minute and try again.',
  },
} as const satisfies Record<string, RateLimitOptions>;

/**
 * Sliding-window rate limiting middleware for Express.
 * Uses a shared Redis REST store (Upstash-compatible) when configured via
 * UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN, or an explicit `options.store`.
 * Applies explicit route-class failure policies and reports truthful X-RateLimit-Store headers.
 */
export function rateLimiter(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs || 60_000; // 1 minute window
  const maxRequests = options.maxRequests || 300;
  const message = options.message || 'Too many requests. Please slow down and try again.';
  const keyPrefix = options.keyPrefix || 'rl:global';
  const failurePolicy: RateLimitFailurePolicy = options.failurePolicy || 'local_fallback';

  return (req: Request, res: Response, next: NextFunction): void => {
    const authUser = (req as unknown as { auth?: { userId?: string } }).auth?.userId;
    const clientIp = resolveClientIp(req);
    const key = authUser
      ? `${keyPrefix}:usr:${authUser}:${req.method}`
      : `${keyPrefix}:ip:${clientIp}:${req.method}`;

    const applyResult = (
      record: RateLimitResult,
      effectiveLimit: number,
      storeMode: 'shared' | 'local_fallback' | 'local_fallback_strict'
    ) => {
      const remaining = Math.max(0, effectiveLimit - record.count);
      const resetSeconds = Math.max(1, Math.ceil((record.resetAt - Date.now()) / 1000));

      res.setHeader('X-RateLimit-Limit', effectiveLimit);
      res.setHeader('X-RateLimit-Remaining', remaining);
      res.setHeader('X-RateLimit-Reset', resetSeconds);
      res.setHeader('X-RateLimit-Store', storeMode);

      if (record.count > effectiveLimit) {
        res.status(429).json({
          error: message,
          retryAfterSeconds: resetSeconds,
        });
        return;
      }
      next();
    };

    const store = options.store ?? getSharedRateLimitStore();
    if (!store) {
      if (failurePolicy === 'fail_closed') {
        res.setHeader('X-RateLimit-Store', 'unavailable');
        res.status(503).json({
          error: 'Rate limit service temporarily unavailable. Please retry shortly.',
          code: 'RATE_LIMIT_STORE_UNAVAILABLE',
        });
        return;
      }

      if (failurePolicy === 'strict_local_fallback') {
        const strictLimit = Math.max(1, Math.floor(maxRequests / 2));
        applyResult(incrementInMemory(key, windowMs), strictLimit, 'local_fallback_strict');
        return;
      }

      applyResult(incrementInMemory(key, windowMs), maxRequests, 'local_fallback');
      return;
    }

    store
      .increment(key, windowMs)
      .then((result) => {
        sharedStoreDegraded = false;
        sharedStoreConsecutiveFailures = 0;
        applyResult(result, maxRequests, 'shared');
      })
      .catch((err) => {
        sharedStoreDegraded = true;
        sharedStoreConsecutiveFailures += 1;
        sharedStoreFallbackCount += 1;
        sharedStoreLastErrorAt = new Date().toISOString();

        console.warn(
          '[Security] Shared rate-limit store failed:',
          JSON.stringify(
            sanitizeLogData({
              routeClass: options.routeClass || 'general',
              failurePolicy,
              error: err instanceof Error ? err.message : String(err),
            })
          )
        );

        if (failurePolicy === 'fail_closed') {
          res.setHeader('X-RateLimit-Store', 'unavailable');
          res.status(503).json({
            error: 'Rate limit service temporarily unavailable. Please retry shortly.',
            code: 'RATE_LIMIT_STORE_UNAVAILABLE',
          });
          return;
        }

        if (failurePolicy === 'strict_local_fallback') {
          const strictLimit = Math.max(1, Math.floor(maxRequests / 2));
          applyResult(incrementInMemory(key, windowMs), strictLimit, 'local_fallback_strict');
          return;
        }

        applyResult(incrementInMemory(key, windowMs), maxRequests, 'local_fallback');
      });
  };
}

/**
 * Defensive HTTP security headers middleware.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  // Prevent MIME-sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Allow Firebase/Google Sign-In popups to communicate back to opener across origins
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  // Prevent clickjacking in production (aligned with vercel.json; allow AI Studio / Cloud Run preview frames)
  const host = String(req.headers.host || '');
  const isProdNonPreview = process.env.NODE_ENV === 'production' && !/\.run\.app(?::\d+)?$/i.test(host);
  if (isProdNonPreview) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com https://www.googletagmanager.com https://www.youtube.com https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; worker-src 'self' blob:; connect-src 'self' blob: https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://accounts.google.com https://apis.google.com https://www.google-analytics.com https://www.youtube.com https://www.youtube-nocookie.com; frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://docs.google.com https://www.youtube.com https://www.youtube-nocookie.com; frame-ancestors 'self'; base-uri 'self'; object-src 'none';"
    );
  } else {
    res.setHeader('Content-Security-Policy', "base-uri 'self'; object-src 'none';");
  }

  // XSS protection for legacy browsers
  res.setHeader('X-XSS-Protection', '1; mode=block');

  // Privacy-friendly referrer policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Restrict sensitive browser APIs
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');

  // HSTS in production environments
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

const SENSITIVE_KEY_EXACT = new Set([
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'password',
  'passwd',
  'secret',
  'clientsecret',
  'authorization',
  'cookie',
  'set-cookie',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
  'creditcard',
  'cardnumber',
  'cvv',
  'cvc',
  'credential',
  'credentials',
  'focusflowid',
  'focus_flow_id',
  'customtoken',
  'custom_token',
]);

function isSensitiveLogKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_KEY_EXACT.has(lower)) return true;
  if (
    lower === 'auth' ||
    lower.startsWith('auth_') ||
    lower.endsWith('_auth') ||
    lower.includes('password') ||
    lower.includes('secret') ||
    lower.includes('token') ||
    lower.includes('authorization') ||
    lower.includes('credential') ||
    lower.includes('apikey') ||
    lower.includes('api_key') ||
    lower.includes('privatekey') ||
    lower.includes('private_key') ||
    lower.includes('creditcard') ||
    lower.includes('cardnumber') ||
    lower.includes('focusflowid') ||
    lower.includes('focus_flow_id') ||
    lower.includes('customtoken') ||
    lower.includes('custom_token')
  ) {
    return true;
  }
  return false;
}

/**
 * Sanitize and redact sensitive data from log objects (circular-safe).
 */
export function sanitizeLogData(data: unknown, seen = new WeakSet<object>()): unknown {
  if (!data || typeof data !== 'object') return data;
  if (seen.has(data as object)) return '[CIRCULAR_REF]';
  seen.add(data as object);

  if (Array.isArray(data)) return data.map((item) => sanitizeLogData(item, seen));

  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (isSensitiveLogKey(key)) {
      clean[key] = '[REDACTED_SECRET]';
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = sanitizeLogData(value, seen);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export const sanitizeForLogging = sanitizeLogData;

/**
 * Pure in-memory sliding-window rate limiter helper for testing & direct invocations.
 */
export function slidingWindowRateLimiter(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs || 60_000;
  const maxRequests = options.maxRequests || 300;
  const map = new Map<string, RateLimitRecord>();

  return {
    check(ip: string): { allowed: boolean; remaining: number } {
      const now = Date.now();
      let record = map.get(ip);
      if (!record || now > record.resetAt) {
        record = { count: 1, resetAt: now + windowMs };
        map.set(ip, record);
        return { allowed: true, remaining: maxRequests - 1 };
      }
      record.count += 1;
      const allowed = record.count <= maxRequests;
      return { allowed, remaining: Math.max(0, maxRequests - record.count) };
    },
  };
}

/**
 * CORS handling middleware for production and local environments.
 */
export function corsHandler(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;
  const appUrl = process.env.APP_URL;

  const requestHost = req.headers.host;
  let sameHostOrigin = false;
  if (origin && requestHost) {
    try {
      const parsedOrigin = new URL(origin);
      const trustProxySetting = req.app?.get ? req.app.get('trust proxy') : false;
      const isProxyTrusted = Boolean(trustProxySetting);
      const forwardedProtoRaw =
        typeof req.headers['x-forwarded-proto'] === 'string'
          ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
          : undefined;

      let expectedScheme: string | undefined;
      if (typeof req.protocol === 'string' && req.protocol) {
        expectedScheme = req.protocol.toLowerCase();
      } else if (isProxyTrusted && (forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https')) {
        expectedScheme = forwardedProtoRaw;
      } else if (req.socket && typeof (req.socket as { encrypted?: boolean }).encrypted === 'boolean') {
        expectedScheme = (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http';
      } else if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestHost)) {
        // Synthetic test/edge requests without socket or req.protocol require HTTPS for non-localhost hosts
        expectedScheme = 'https';
      }

      const protocolMatches = expectedScheme
        ? parsedOrigin.protocol === `${expectedScheme}:`
        : parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:';

      sameHostOrigin = parsedOrigin.host === requestHost && protocolMatches;
    } catch {
      sameHostOrigin = false;
    }
  }

  const isExtensionConnectPath =
    typeof req.path === 'string' &&
    (req.path.startsWith('/wellbeing/connect/') || req.path.startsWith('/api/wellbeing/connect/'));

  let isAllowed = false;
  let isWildcardCors = false;
  let omitCredentials = false;
  if (!origin || sameHostOrigin) {
    isAllowed = true;
  } else if (isExtensionConnectPath && origin.startsWith('chrome-extension://')) {
    // Allow Chrome Extension Companion to call token-scoped /wellbeing/connect/* endpoints
    // without credentialed cookies (extension authenticates via X-Wellbeing-Device-Token)
    isAllowed = true;
    omitCredentials = true;
  } else if (allowedOriginsEnv && allowedOriginsEnv.trim() !== '') {
    const list = allowedOriginsEnv.split(',').map((o) => o.trim()).filter(Boolean);
    if (list.includes(origin)) {
      isAllowed = true;
    } else if (list.includes('*') && process.env.NODE_ENV !== 'production') {
      isAllowed = true;
      isWildcardCors = true;
    }
  } else if (appUrl && appUrl.trim() !== '') {
    try {
      const trimmedAppUrl = appUrl.trim();
      const normalizedAppUrl =
        trimmedAppUrl.startsWith('http://') || trimmedAppUrl.startsWith('https://')
          ? trimmedAppUrl
          : `https://${trimmedAppUrl}`;
      const appOrigin = new URL(normalizedAppUrl).origin;
      isAllowed = origin === trimmedAppUrl || origin === appOrigin;
    } catch {
      isAllowed = false;
    }
  } else if (process.env.NODE_ENV === 'production') {
    const prodOrigins = new Set([
      'https://focus-flow-by-atif.vercel.app',
      'https://focus-flow-by-atif.web.app',
      'https://focus-flow-by-atif.firebaseapp.com',
    ]);
    isAllowed = prodOrigins.has(origin);
  } else {
    isAllowed = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  }

  if (origin && isAllowed) {
    if (isWildcardCors) {
      // Security: never combine wildcard (*) with Access-Control-Allow-Credentials: true
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else {
      res.setHeader('Access-Control-Allow-Origin', origin);
      if (!omitCredentials) {
        res.setHeader('Access-Control-Allow-Credentials', 'true');
      }
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-demo-session, x-user-id, x-google-access-token, x-request-id, X-Wellbeing-Device-Token, X-CSRF-Token, X-Requested-With, Accept, Accept-Version'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

/**
 * Centralized production error handling middleware.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const reqCtx = (req as unknown as Record<symbol, { requestId?: string } | undefined>)[
    Symbol.for('focusflow.requestContext')
  ];
  const requestId = reqCtx?.requestId;

  const sanitized = sanitizeLogData(
    err instanceof Error
      ? { ...(requestId ? { requestId } : {}), message: err.message, stack: err.stack }
      : { ...(requestId ? { requestId } : {}), error: err }
  );
  console.error('[API Error]', JSON.stringify(sanitized));

  if (res.headersSent) return;

  const isProd = process.env.NODE_ENV === 'production';
  const errorMessage = err instanceof Error ? err.message : 'Internal Server Error';

  res.status(500).json({
    error: isProd ? 'Internal Server Error' : errorMessage,
    ...(requestId ? { requestId } : {}),
    timestamp: new Date().toISOString(),
  });
}

/**
 * Forces HTTPS in production when behind a trusted proxy forwarding plain HTTP.
 * Skips localhost/loopback and health probes.
 */
export function enforceHttps(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV !== 'production') {
    next();
    return;
  }
  const host = String(req.headers.host || '').toLowerCase();
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || req.path === '/health' || req.path === '/api/health') {
    next();
    return;
  }
  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : '';
  if (forwardedProto === 'http') {
    res.redirect(308, `https://${host}${req.originalUrl}`);
    return;
  }
  next();
}

/**
 * Verifies an HMAC-SHA256 webhook signature in constant time with optional timestamp replay guard.
 */
export function verifyHmacWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureHeader: string | undefined;
  secret: string | undefined;
  timestampHeader?: string;
  maxAgeSeconds?: number;
}): { valid: boolean; reason?: string } {
  const { rawBody, signatureHeader, secret, timestampHeader, maxAgeSeconds = 300 } = params;
  if (!secret || !secret.trim()) {
    return { valid: false, reason: 'webhook_secret_unconfigured' };
  }
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: 'missing_signature' };
  }
  if (timestampHeader) {
    const ts = Number(timestampHeader);
    if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > maxAgeSeconds) {
      return { valid: false, reason: 'timestamp_expired' };
    }
  }
  const payload = timestampHeader ? `${timestampHeader}.${rawBody.toString('utf8')}` : rawBody;
  const expected = crypto.createHmac('sha256', secret.trim()).update(payload).digest('hex');
  const provided = signatureHeader.trim().replace(/^sha256=/i, '');
  if (expected.length !== provided.length) {
    return { valid: false, reason: 'signature_mismatch' };
  }
  const ok = crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
  return ok ? { valid: true } : { valid: false, reason: 'signature_mismatch' };
}

/**
 * Logs privileged administrative actions with actor, action, target, and timestamp (secret-redacted).
 */
export function logAdminAction(params: {
  actorUid: string;
  action: string;
  target?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}): void {
  const entry = sanitizeLogData({
    type: 'ADMIN_ACTION',
    actorUid: params.actorUid,
    action: params.action,
    ...(params.target ? { target: params.target } : {}),
    ...(params.ip ? { ip: params.ip } : {}),
    ...(params.metadata ? { metadata: params.metadata } : {}),
    timestamp: new Date().toISOString(),
  });
  console.info('[AdminAudit]', JSON.stringify(entry));
}

/**
 * Server-side admin authorization middleware.
 * Never trusts client-provided role fields — checks verified server auth UID against
 * server-configured ADMIN_UIDS allowlist (comma-separated) or verified custom claim.
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const reqAny = req as unknown as {
    auth?: { userId?: string; isGuest?: boolean; claims?: Record<string, unknown> };
  };
  const uid = reqAny.auth?.userId;
  if (!uid || reqAny.auth?.isGuest) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const allowlist = (process.env.ADMIN_UIDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const hasAdminClaim = reqAny.auth?.claims?.admin === true || reqAny.auth?.claims?.role === 'admin';
  if (!hasAdminClaim && !allowlist.includes(uid)) {
    logAdminAction({ actorUid: uid, action: 'ADMIN_ACCESS_DENIED', target: req.path, ip: resolveClientIp(req) });
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  logAdminAction({ actorUid: uid, action: 'ADMIN_ACCESS_GRANTED', target: `${req.method} ${req.path}`, ip: resolveClientIp(req) });
  next();
}
