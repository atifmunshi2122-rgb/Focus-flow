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

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  message?: string;
  keyPrefix?: string;
  store?: RateLimitStore;
}

export interface RateLimitResult {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  increment(key: string, windowMs: number): Promise<RateLimitResult>;
}

/**
 * Shared Redis REST rate-limit store (Upstash-compatible, zero extra npm deps).
 * Enabled automatically when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set.
 */
function createUpstashRedisStore(restUrl: string, restToken: string): RateLimitStore {
  const baseUrl = restUrl.replace(/\/+$/, '');
  return {
    async increment(key: string, windowMs: number): Promise<RateLimitResult> {
      const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);
      try {
        // Atomic INCR + EXPIRE (NX on first hit) via Upstash REST pipeline
        const resp = await fetch(`${baseUrl}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${restToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['INCR', key],
            ['PTTL', key],
          ]),
          signal: controller.signal,
        });
        if (!resp.ok) {
          throw new Error(`Redis REST status ${resp.status}`);
        }
        const data = (await resp.json()) as Array<{ result?: number }>;
        const count = Number(data?.[0]?.result ?? 1);
        let pttl = Number(data?.[1]?.result ?? -1);

        if (count === 1 || pttl < 0) {
          await fetch(`${baseUrl}/expire/${encodeURIComponent(key)}/${windowSec}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${restToken}` },
            signal: controller.signal,
          }).catch(() => undefined);
          pttl = windowMs;
        }
        return { count, resetAt: Date.now() + Math.max(1000, pttl) };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

let cachedSharedStore: RateLimitStore | null | undefined;
let warnedMissingSharedStore = false;

function getSharedRateLimitStore(): RateLimitStore | null {
  if (cachedSharedStore !== undefined) return cachedSharedStore;
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token) {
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
      '[Security] Shared rate-limit store (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) is not configured. Using per-instance in-memory Map fallback.'
    );
  }
  return null;
}

export function _resetRateLimitStoreForTests(): void {
  cachedSharedStore = undefined;
  warnedMissingSharedStore = false;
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
    message: 'Too many authentication attempts. Please wait a minute and try again.',
  },
  aiChat: {
    keyPrefix: 'rl:ai',
    windowMs: 60_000,
    maxRequests: 20,
    message: 'AI chat rate limit exceeded. Please wait a moment before sending another message.',
  },
  publicCallback: {
    keyPrefix: 'rl:callback',
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Too many callback requests. Please wait a minute and try again.',
  },
  inviteAccept: {
    keyPrefix: 'rl:invite',
    windowMs: 60_000,
    maxRequests: 10,
    message: 'Too many invitation acceptance attempts. Please wait a minute and try again.',
  },
} as const satisfies Record<string, RateLimitOptions>;

/**
 * Sliding-window rate limiting middleware for Express.
 * Uses a shared Redis REST store (Upstash-compatible) when configured via
 * UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN, or an explicit `options.store`.
 * Falls back safely to an in-process Map for single-instance/local environments.
 */
export function rateLimiter(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs || 60_000; // 1 minute window
  const maxRequests = options.maxRequests || 300;
  const message = options.message || 'Too many requests. Please slow down and try again.';
  const keyPrefix = options.keyPrefix || 'rl:global';

  return (req: Request, res: Response, next: NextFunction): void => {
    const authUser = (req as unknown as { auth?: { userId?: string } }).auth?.userId;
    const clientIp = resolveClientIp(req);
    const key = authUser
      ? `${keyPrefix}:usr:${authUser}:${req.method}`
      : `${keyPrefix}:ip:${clientIp}:${req.method}`;

    const applyResult = (record: RateLimitResult) => {
      const remaining = Math.max(0, maxRequests - record.count);
      const resetSeconds = Math.max(1, Math.ceil((record.resetAt - Date.now()) / 1000));

      res.setHeader('X-RateLimit-Limit', maxRequests);
      res.setHeader('X-RateLimit-Remaining', remaining);
      res.setHeader('X-RateLimit-Reset', resetSeconds);

      if (record.count > maxRequests) {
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
      applyResult(incrementInMemory(key, windowMs));
      return;
    }

    store
      .increment(key, windowMs)
      .then((result) => applyResult(result))
      .catch((err) => {
        console.warn(
          '[Security] Shared rate-limit store failed, falling back to in-memory limiter:',
          err instanceof Error ? err.message : String(err)
        );
        applyResult(incrementInMemory(key, windowMs));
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
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://docs.google.com; frame-ancestors 'self';"
    );
  } else {
    res.setHeader('Content-Security-Policy', "base-uri 'self'; object-src 'none';");
  }

  // XSS protection for legacy browsers
  res.setHeader('X-XSS-Protection', '1; mode=block');

  // Privacy-friendly referrer policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Restrict sensitive browser APIs
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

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
    lower.includes('cardnumber')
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
    } else if (list.includes('*')) {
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
  } else if (process.env.NODE_ENV !== 'production') {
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
  const sanitized = sanitizeLogData(
    err instanceof Error ? { message: err.message, stack: err.stack } : { error: err }
  );
  console.error('[API Error]', JSON.stringify(sanitized));

  if (res.headersSent) return;

  const isProd = process.env.NODE_ENV === 'production';
  const errorMessage = err instanceof Error ? err.message : 'Internal Server Error';

  res.status(500).json({
    error: isProd ? 'Internal Server Error' : errorMessage,
    timestamp: new Date().toISOString(),
  });
}
