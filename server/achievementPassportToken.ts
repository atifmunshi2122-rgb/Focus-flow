import { createHash, randomBytes } from 'node:crypto';

const TOKEN_PREFIX = 'ffp_';
const TOKEN_PATTERN = /^ffp_[A-Za-z0-9_-]{40,64}$/;
const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Generates a 32-byte (256-bit) cryptographically random bearer token
 * prefixed with `ffp_` for unambiguous format validation.
 */
export function createPassportToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function isValidPassportToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

export function isValidPassportTokenHash(hash: unknown): hash is string {
  return typeof hash === 'string' && TOKEN_HASH_PATTERN.test(hash);
}

/**
 * Computes SHA-256 hex digest of a validated passport token.
 * Raw tokens are NEVER stored in Firestore or logged.
 */
export function hashPassportToken(token: string): string {
  if (!isValidPassportToken(token)) {
    throw new Error('Invalid passport token format.');
  }
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
