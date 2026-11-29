/**
 * Centralized, exact first-party origin registry for FocusFlow Digital Wellbeing.
 * Never authorizes wildcard hosting-provider suffixes (*.vercel.app, *.web.app, *.firebaseapp.com).
 */

export type OriginEnvironment = 'production' | 'staging' | 'development';

export interface ApprovedOriginEntry {
  origin: string;
  environment: OriginEnvironment;
}

export const PRODUCTION_FOCUSFLOW_ORIGINS: readonly string[] = [
  'https://focus-flow-by-atif.vercel.app',
  'https://focus-flow-by-atif.web.app',
  'https://focus-flow-by-atif.firebaseapp.com',
] as const;

export const STAGING_FOCUSFLOW_ORIGINS: readonly string[] = [] as const;

export const DEVELOPMENT_FOCUSFLOW_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:4173',
] as const;

const PROD_SET = new Set(PRODUCTION_FOCUSFLOW_ORIGINS);
const STAGING_SET = new Set(STAGING_FOCUSFLOW_ORIGINS);
const DEV_SET = new Set(DEVELOPMENT_FOCUSFLOW_ORIGINS);

export function classifyWellbeingOrigin(
  rawOrigin: string,
  env: OriginEnvironment = resolveDefaultOriginEnvironment()
): { valid: boolean; origin: string | null; environment: OriginEnvironment | null; reason?: string } {
  if (!rawOrigin || typeof rawOrigin !== 'string') {
    return { valid: false, origin: null, environment: null, reason: 'missing_origin' };
  }
  const trimmed = rawOrigin.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, origin: null, environment: null, reason: 'malformed_url' };
  }

  // Reject origins with paths, query strings, fragments, or non-canonical trailing slashes
  if (parsed.origin !== trimmed) {
    return { valid: false, origin: null, environment: null, reason: 'non_canonical_origin' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, origin: null, environment: null, reason: 'invalid_protocol' };
  }

  if (PROD_SET.has(parsed.origin)) {
    return { valid: true, origin: parsed.origin, environment: 'production' };
  }

  if (env === 'staging' && STAGING_SET.has(parsed.origin)) {
    return { valid: true, origin: parsed.origin, environment: 'staging' };
  }

  if (env === 'development' && DEV_SET.has(parsed.origin)) {
    return { valid: true, origin: parsed.origin, environment: 'development' };
  }

  return { valid: false, origin: null, environment: null, reason: 'unapproved_origin' };
}

export function resolveDefaultOriginEnvironment(): OriginEnvironment {
  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
    return 'production';
  }
  if (typeof window !== 'undefined' && window.location) {
    const h = window.location.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1') return 'development';
    if (STAGING_SET.has(window.location.origin)) return 'staging';
    return 'production';
  }
  return 'development';
}

