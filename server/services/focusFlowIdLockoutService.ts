import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';

/**
 * Approved Decision 2 — Progressive FocusFlow ID Login Lockout Schedule:
 * - Initial stage: 4 incorrect attempts -> 2 minute lock (120_000 ms)
 * - After 1st lockout expires: 1 incorrect attempt -> 5 minute lock (300_000 ms)
 * - After 2nd lockout expires: 1 incorrect attempt -> 15 minute lock (900_000 ms)
 * - After 3rd lockout expires: 1 incorrect attempt -> 30 minute lock (1_800_000 ms)
 * - After 4th+ lockout expires: 1 incorrect attempt -> 1 hour lock (3_600_000 ms, cap)
 * - Successful login resets failure counter, escalation stage, and lockout timer.
 */
export const INITIAL_ALLOWED_ATTEMPTS = 4;

export const LOCKOUT_LADDER_MS = [
  2 * 60_000,   // Stage 1: 2 minutes (after 4th failed attempt)
  5 * 60_000,   // Stage 2: 5 minutes (1 attempt after 1st lock expires)
  15 * 60_000,  // Stage 3: 15 minutes (1 attempt after 2nd lock expires)
  30 * 60_000,  // Stage 4: 30 minutes (1 attempt after 3rd lock expires)
  60 * 60_000,  // Stage 5+: 1 hour cap (1 attempt after each subsequent lock)
] as const;

export const LOCKOUT_COLLECTION = 'focusFlowIdLockouts';

export interface LockoutStateRecord {
  keyHash: string;
  failedAttempts: number;
  escalationStage: number; // 0 = initial (4 attempts allowed); >= 1 = 1 attempt allowed after unlock
  lockedUntilMs: number;
  lastFailureAtMs: number;
  updatedAt: string;
}

export interface LockoutCheckResult {
  locked: boolean;
  retryAfterSeconds: number;
  lockedUntilMs: number;
  escalationStage: number;
  failedAttempts: number;
}

export interface LockoutFailureResult {
  locked: boolean;
  retryAfterSeconds: number;
  lockedUntilMs: number;
  escalationStage: number;
  failedAttempts: number;
  remainingAttemptsBeforeLock: number;
  justLocked: boolean;
}

export interface LockoutStoreAdapter {
  runAtomic<T>(
    keyHash: string,
    fn: (current: LockoutStateRecord | null) => { next: LockoutStateRecord | null; result: T }
  ): Promise<T>;
  get(keyHash: string): Promise<LockoutStateRecord | null>;
}

export function hashLockoutKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
}

/**
 * Pure state machine implementing Decision 2's exact progressive lockout rules.
 */
export function evaluateLockoutStatus(
  record: LockoutStateRecord | null,
  nowMs: number
): LockoutCheckResult {
  if (!record) {
    return {
      locked: false,
      retryAfterSeconds: 0,
      lockedUntilMs: 0,
      escalationStage: 0,
      failedAttempts: 0,
    };
  }
  if (record.lockedUntilMs > nowMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((record.lockedUntilMs - nowMs) / 1000)),
      lockedUntilMs: record.lockedUntilMs,
      escalationStage: record.escalationStage,
      failedAttempts: record.failedAttempts,
    };
  }
  return {
    locked: false,
    retryAfterSeconds: 0,
    lockedUntilMs: 0,
    escalationStage: record.escalationStage,
    failedAttempts: record.failedAttempts,
  };
}

/**
 * Computes next persisted state after an incorrect attempt.
 * Handles concurrent/locked requests safely without resetting active lock timers.
 */
export function applyFailedAttempt(
  keyHash: string,
  current: LockoutStateRecord | null,
  nowMs: number
): { next: LockoutStateRecord; result: LockoutFailureResult } {
  const prev = current ?? {
    keyHash,
    failedAttempts: 0,
    escalationStage: 0,
    lockedUntilMs: 0,
    lastFailureAtMs: 0,
    updatedAt: new Date(nowMs).toISOString(),
  };

  // Already locked -> keep active lock untouched (prevent timer shortening or premature escalation)
  if (prev.lockedUntilMs > nowMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((prev.lockedUntilMs - nowMs) / 1000));
    return {
      next: prev,
      result: {
        locked: true,
        retryAfterSeconds,
        lockedUntilMs: prev.lockedUntilMs,
        escalationStage: prev.escalationStage,
        failedAttempts: prev.failedAttempts,
        remainingAttemptsBeforeLock: 0,
        justLocked: false,
      },
    };
  }

  const nextFailedAttempts = prev.failedAttempts + 1;

  // Initial stage (before first lockout has ever occurred)
  if (prev.escalationStage === 0) {
    if (nextFailedAttempts < INITIAL_ALLOWED_ATTEMPTS) {
      const next: LockoutStateRecord = {
        keyHash,
        failedAttempts: nextFailedAttempts,
        escalationStage: 0,
        lockedUntilMs: 0,
        lastFailureAtMs: nowMs,
        updatedAt: new Date(nowMs).toISOString(),
      };
      return {
        next,
        result: {
          locked: false,
          retryAfterSeconds: 0,
          lockedUntilMs: 0,
          escalationStage: 0,
          failedAttempts: nextFailedAttempts,
          remainingAttemptsBeforeLock: INITIAL_ALLOWED_ATTEMPTS - nextFailedAttempts,
          justLocked: false,
        },
      };
    }

    // 4th incorrect attempt -> lock for 2 minutes (stage 1)
    const durationMs = LOCKOUT_LADDER_MS[0];
    const lockedUntilMs = nowMs + durationMs;
    const next: LockoutStateRecord = {
      keyHash,
      failedAttempts: nextFailedAttempts,
      escalationStage: 1,
      lockedUntilMs,
      lastFailureAtMs: nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    return {
      next,
      result: {
        locked: true,
        retryAfterSeconds: Math.ceil(durationMs / 1000),
        lockedUntilMs,
        escalationStage: 1,
        failedAttempts: nextFailedAttempts,
        remainingAttemptsBeforeLock: 0,
        justLocked: true,
      },
    };
  }

  // Post-lockout stage (escalationStage >= 1):
  // Exactly ONE failed attempt triggers the next escalation duration immediately!
  const nextStage = Math.min(prev.escalationStage + 1, LOCKOUT_LADDER_MS.length);
  const ladderIndex = Math.min(prev.escalationStage, LOCKOUT_LADDER_MS.length - 1);
  const durationMs = LOCKOUT_LADDER_MS[ladderIndex];
  const lockedUntilMs = nowMs + durationMs;

  const next: LockoutStateRecord = {
    keyHash,
    failedAttempts: nextFailedAttempts,
    escalationStage: nextStage,
    lockedUntilMs,
    lastFailureAtMs: nowMs,
    updatedAt: new Date(nowMs).toISOString(),
  };

  return {
    next,
    result: {
      locked: true,
      retryAfterSeconds: Math.ceil(durationMs / 1000),
      lockedUntilMs,
      escalationStage: nextStage,
      failedAttempts: nextFailedAttempts,
      remainingAttemptsBeforeLock: 0,
      justLocked: true,
    },
  };
}

/**
 * In-memory atomic store with per-key promise chaining (used in unit tests and local dev without Firestore).
 */
export function createMemoryLockoutStore(): LockoutStoreAdapter & { clear: () => void } {
  const data = new Map<string, LockoutStateRecord>();
  const chains = new Map<string, Promise<unknown>>();

  return {
    clear() {
      data.clear();
      chains.clear();
    },
    async get(keyHash) {
      const rec = data.get(keyHash);
      return rec ? { ...rec } : null;
    },
    async runAtomic<T>(
      keyHash: string,
      fn: (current: LockoutStateRecord | null) => { next: LockoutStateRecord | null; result: T }
    ): Promise<T> {
      const prevChain = chains.get(keyHash) ?? Promise.resolve();
      let resolveOut!: (val: T) => void;
      let rejectOut!: (err: unknown) => void;
      const out = new Promise<T>((res, rej) => {
        resolveOut = res;
        rejectOut = rej;
      });
      const nextChain = prevChain
        .catch(() => {})
        .then(() => {
          const current = data.get(keyHash) ?? null;
          const { next, result } = fn(current ? { ...current } : null);
          if (next === null) {
            data.delete(keyHash);
          } else {
            data.set(keyHash, { ...next });
          }
          resolveOut(result);
        })
        .catch((err) => {
          rejectOut(err);
        });
      chains.set(keyHash, nextChain);
      return out;
    },
  };
}

/**
 * Firestore-backed transactional store (durable across Vercel cold starts and concurrent instances).
 */
export function createFirestoreLockoutStore(
  db: Firestore = getAdminFirestore()
): LockoutStoreAdapter {
  const col = db.collection(LOCKOUT_COLLECTION);
  return {
    async get(keyHash) {
      const snap = await col.doc(keyHash).get();
      return snap.exists ? (snap.data() as LockoutStateRecord) : null;
    },
    async runAtomic<T>(
      keyHash: string,
      fn: (current: LockoutStateRecord | null) => { next: LockoutStateRecord | null; result: T }
    ): Promise<T> {
      const ref = col.doc(keyHash);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists ? (snap.data() as LockoutStateRecord) : null;
        const { next, result } = fn(current);
        if (next === null) {
          if (snap.exists) tx.delete(ref);
        } else {
          tx.set(ref, next);
        }
        return result;
      });
    },
  };
}

/**
 * Uses Firestore transactional lockout store when Firebase Admin service-account credentials
 * are configured; falls back to atomic in-memory lockout in unit tests and local dev without creds.
 */
let defaultLockoutStore: LockoutStoreAdapter | null = null;
const memoryFallback = createMemoryLockoutStore();

export function getDefaultLockoutStore(): LockoutStoreAdapter {
  if (!hasServiceAccountCredentials()) {
    return memoryFallback;
  }
  if (defaultLockoutStore) return defaultLockoutStore;
  try {
    defaultLockoutStore = createFirestoreLockoutStore();
    return defaultLockoutStore;
  } catch {
    return memoryFallback;
  }
}

export class FocusFlowIdLockoutService {
  constructor(
    private readonly store: LockoutStoreAdapter = getDefaultLockoutStore(),
    private readonly now: () => number = () => Date.now()
  ) {}

  async checkKeys(rawKeys: string[]): Promise<LockoutCheckResult> {
    const nowMs = this.now();
    let worst: LockoutCheckResult = {
      locked: false,
      retryAfterSeconds: 0,
      lockedUntilMs: 0,
      escalationStage: 0,
      failedAttempts: 0,
    };
    for (const rawKey of rawKeys) {
      const rec = await this.store.get(hashLockoutKey(rawKey));
      const status = evaluateLockoutStatus(rec, nowMs);
      if (status.locked && status.retryAfterSeconds > worst.retryAfterSeconds) {
        worst = status;
      } else if (!worst.locked && status.escalationStage > worst.escalationStage) {
        worst = status;
      }
    }
    return worst;
  }

  async recordFailure(rawKeys: string[]): Promise<LockoutFailureResult> {
    const nowMs = this.now();
    let worst: LockoutFailureResult = {
      locked: false,
      retryAfterSeconds: 0,
      lockedUntilMs: 0,
      escalationStage: 0,
      failedAttempts: 0,
      remainingAttemptsBeforeLock: INITIAL_ALLOWED_ATTEMPTS,
      justLocked: false,
    };

    for (const rawKey of rawKeys) {
      const keyHash = hashLockoutKey(rawKey);
      const outcome = await this.store.runAtomic(keyHash, (current) =>
        applyFailedAttempt(keyHash, current, nowMs)
      );
      if (outcome.locked && outcome.retryAfterSeconds >= worst.retryAfterSeconds) {
        worst = outcome;
      } else if (!worst.locked && outcome.failedAttempts >= worst.failedAttempts) {
        worst = outcome;
      }
    }
    return worst;
  }

  async resetOnSuccess(rawKeys: string[]): Promise<void> {
    for (const rawKey of rawKeys) {
      const keyHash = hashLockoutKey(rawKey);
      await this.store.runAtomic(keyHash, () => ({ next: null, result: undefined }));
    }
  }
}

export const defaultFocusFlowIdLockoutService = new FocusFlowIdLockoutService();
