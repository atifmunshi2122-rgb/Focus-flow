import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRateLimitStoreStatus } from './security.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedPackageVersion: string | null = null;

function readPackageJsonVersion(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(__dirname, '..', 'package.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { version?: unknown };
      if (typeof parsed.version === 'string' && parsed.version.trim().length > 0) {
        return parsed.version.trim();
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Single canonical app version resolved from package.json (or build/npm env fallback).
 */
export function getCanonicalAppVersion(): string {
  if (cachedPackageVersion) return cachedPackageVersion;
  cachedPackageVersion =
    readPackageJsonVersion() ||
    process.env.APP_VERSION?.trim() ||
    process.env.npm_package_version?.trim() ||
    '2.1.0';
  return cachedPackageVersion;
}

export function _resetCanonicalVersionForTests(): void {
  cachedPackageVersion = null;
}

/**
 * Optional short deployment SHA from CI/Vercel metadata (never exposes secrets).
 */
export function getDeploymentSha(): string | null {
  const raw =
    process.env.VERCEL_GIT_COMMIT_SHA?.trim() ||
    process.env.GIT_COMMIT_SHA?.trim() ||
    process.env.GITHUB_SHA?.trim() ||
    '';
  if (!raw || !/^[a-fA-F0-9]{7,40}$/.test(raw)) {
    return null;
  }
  return raw.slice(0, 7).toLowerCase();
}

export interface HealthPayloadOptions {
  platform?: 'local' | 'vercel-serverless';
  includeEnvironment?: boolean;
}

/**
 * Cheap, side-effect-free liveness payload shared by server.ts and server/serverless.ts.
 * Performs zero database writes and zero external API calls.
 */
export function buildHealthPayload(options: HealthPayloadOptions = {}): Record<string, unknown> {
  const rlStatus = getRateLimitStoreStatus();
  const sha = getDeploymentSha();
  const payload: Record<string, unknown> = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    version: getCanonicalAppVersion(),
    rateLimitStore: rlStatus.status,
  };

  if (options.platform) {
    payload.platform = options.platform;
  }
  if (options.includeEnvironment) {
    payload.environment = process.env.NODE_ENV || 'development';
  }
  if (sha) {
    payload.deploymentSha = sha;
  }

  return payload;
}

/**
 * Safe readiness payload exposing only non-sensitive configuration flags.
 * Never reveals secrets, tokens, URLs, service accounts, or user records.
 */
export function buildReadinessPayload(options: { platform?: 'local' | 'vercel-serverless' } = {}): Record<string, unknown> {
  const rlStatus = getRateLimitStoreStatus();
  const sha = getDeploymentSha();
  const firebaseProjectConfigured = Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      process.env.GCLOUD_PROJECT?.trim()
  );
  const firebaseAdminConfigured = hasServiceAccountCredentials();

  return {
    status: rlStatus.status === 'unavailable' ? 'degraded' : 'ready',
    timestamp: new Date().toISOString(),
    version: getCanonicalAppVersion(),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(sha ? { deploymentSha: sha } : {}),
    checks: {
      firebaseProjectConfigured,
      firebaseAdminConfigured,
      rateLimitStore: rlStatus.status,
      sharedRateLimitConfigured: rlStatus.configured,
    },
  };
}

export interface ReadinessEvaluationOptions {
  platform?: 'local' | 'vercel-serverless';
  timeoutMs?: number;
  probeFirestore?: () => Promise<void>;
}

export interface ReadinessEvaluationResult {
  httpStatus: 200 | 503;
  payload: Record<string, unknown>;
}

function isProductionDeployment(): boolean {
  return (
    process.env.VERCEL_ENV === 'production' ||
    (process.env.VERCEL === '1' && process.env.NODE_ENV === 'production') ||
    process.env.NODE_ENV === 'production'
  );
}

/**
 * Secret-safe readiness check that verifies Firebase project config, Admin credentials,
 * and Firestore connectivity with a bounded timeout. Returns HTTP 503 when a required
 * production dependency is unavailable.
 */
export async function evaluateReadiness(
  options: ReadinessEvaluationOptions = {}
): Promise<ReadinessEvaluationResult> {
  const rlStatus = getRateLimitStoreStatus();
  const sha = getDeploymentSha();
  const firebaseProjectConfigured = Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() ||
      process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
      process.env.GCLOUD_PROJECT?.trim()
  );
  const firebaseAdminConfigured = hasServiceAccountCredentials();
  const timeoutMs = Math.max(200, Math.min(options.timeoutMs ?? 2500, 10_000));

  let firestoreReachable: boolean | null = null;
  if (options.probeFirestore || firebaseAdminConfigured) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const probe = options.probeFirestore
        ? options.probeFirestore()
        : getAdminFirestore().doc('_health/readiness').get().then(() => undefined);
      await Promise.race([
        probe,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('readiness_timeout')), timeoutMs);
        }),
      ]);
      firestoreReachable = true;
    } catch {
      firestoreReachable = false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const isProd = isProductionDeployment();
  const firebaseMissingOrUnreachable =
    !firebaseProjectConfigured || !firebaseAdminConfigured || firestoreReachable === false;
  const requireSharedRateLimit = process.env.REQUIRE_SHARED_RATE_LIMIT === 'true';
  const rateLimitUnavailable =
    rlStatus.status === 'unavailable' ||
    (isProd && requireSharedRateLimit && !rlStatus.configured);

  const failingRequiredProd = isProd && (firebaseMissingOrUnreachable || rateLimitUnavailable);
  const httpStatus: 200 | 503 = failingRequiredProd || rateLimitUnavailable ? 503 : 200;
  const status = failingRequiredProd
    ? 'not_ready'
    : rateLimitUnavailable
      ? 'degraded'
      : 'ready';

  return {
    httpStatus,
    payload: {
      status,
      timestamp: new Date().toISOString(),
      version: getCanonicalAppVersion(),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(sha ? { deploymentSha: sha } : {}),
      checks: {
        firebaseProjectConfigured,
        firebaseAdminConfigured,
        firestoreReachable,
        rateLimitStore: rlStatus.status,
        sharedRateLimitConfigured: rlStatus.configured,
      },
    },
  };
}
