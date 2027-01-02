import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import {
  createCustomTokenWithServiceAccount,
  getAdminAuth,
  getAdminFirestore,
  lookupFirebaseUserWithServiceAccount,
} from '../firebaseAdmin.js';

/**
 * Unambiguous 32-character uppercase alphanumeric alphabet.
 * Excludes visually confusable characters: 0, O, 1, I.
 * Length 32 (2^5) enables unbiased random byte mapping via (byte & 31).
 */
export const FOCUSFLOW_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FOCUSFLOW_ID_LENGTH = 6;
export const MAX_GENERATION_ATTEMPTS = 12;

export const FOCUSFLOW_ID_INDEX_COLLECTION = 'focusFlowIdIndex';
export const USERS_COLLECTION = 'users';

export type FocusFlowIdStatus = 'active' | 'revoked';

export interface FocusFlowIdIndexDoc {
  uid: string;
  status: FocusFlowIdStatus;
  createdAt: string;
  revokedAt?: string;
}

export interface UserFocusFlowDoc {
  id?: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  createdAt?: string;
  focusFlowId?: string;
  focusFlowIdStatus?: FocusFlowIdStatus;
  focusFlowIdCreatedAt?: string;
  [key: string]: unknown;
}

export interface ProvisionFocusFlowIdProfile {
  email?: string;
  name?: string;
  avatarUrl?: string;
}

export interface ProvisionFocusFlowIdResult {
  focusFlowId: string;
  status: FocusFlowIdStatus;
  created: boolean;
}

export interface ExchangeFocusFlowIdResult {
  customToken: string;
  uid: string;
}

export type FocusFlowIdErrorCode =
  | 'INVALID_UID'
  | 'INVALID_ID'
  | 'INDEX_CONFLICT'
  | 'GENERATION_EXHAUSTED'
  | 'BACKEND_UNAVAILABLE';

export class FocusFlowIdServiceError extends Error {
  readonly code: FocusFlowIdErrorCode;
  readonly httpStatus: number;

  constructor(code: FocusFlowIdErrorCode, message: string, httpStatus = 400) {
    super(message);
    this.name = 'FocusFlowIdServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface FocusFlowIdTransaction {
  getUserDoc(uid: string): Promise<UserFocusFlowDoc | null>;
  getIndexDoc(focusFlowId: string): Promise<FocusFlowIdIndexDoc | null>;
  createIndexDoc(focusFlowId: string, data: FocusFlowIdIndexDoc): void;
  mergeUserDoc(uid: string, data: Partial<UserFocusFlowDoc>): void;
}

export interface FocusFlowIdStoreAdapter {
  runTransaction<T>(fn: (tx: FocusFlowIdTransaction) => Promise<T>): Promise<T>;
  getUserDoc(uid: string): Promise<UserFocusFlowDoc | null>;
  getIndexDoc(focusFlowId: string): Promise<FocusFlowIdIndexDoc | null>;
}

export interface FocusFlowIdAuthUserRecord {
  uid: string;
  disabled?: boolean;
  email?: string;
  displayName?: string;
  photoURL?: string;
  providerData?: Array<{ providerId?: string }>;
}

export interface FocusFlowIdAuthAdapter {
  getUser(uid: string): Promise<FocusFlowIdAuthUserRecord | null>;
  createCustomToken(uid: string): Promise<string>;
}

export interface FocusFlowIdServiceDeps {
  store?: FocusFlowIdStoreAdapter;
  auth?: FocusFlowIdAuthAdapter;
  generateCandidate?: () => string;
  maxAttempts?: number;
  now?: () => Date;
}

export function normalizeFocusFlowId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase();
}

/**
 * Validates user-submitted FocusFlow ID format (6 uppercase alphanumeric chars).
 */
export function isValidFocusFlowIdFormat(raw: unknown): boolean {
  const normalized = normalizeFocusFlowId(raw);
  return /^[A-Z0-9]{6}$/.test(normalized);
}

/**
 * Validates that a generated ID strictly uses the unambiguous 32-char alphabet.
 */
export function isValidGeneratedFocusFlowId(raw: unknown): boolean {
  const normalized = normalizeFocusFlowId(raw);
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(normalized);
}

/**
 * Returns a non-reversible SHA-256 prefix for rate-limit keys and sanitized audit logs.
 * Never log or expose raw FocusFlow IDs in server logs.
 */
export function hashFocusFlowIdForKey(raw: string): string {
  const normalized = normalizeFocusFlowId(raw);
  return crypto
    .createHash('sha256')
    .update(`focusflow-id-v1:${normalized}`)
    .digest('hex')
    .slice(0, 20);
}

/**
 * Cryptographically secure, unbiased 6-character FocusFlow ID generator.
 * Uses crypto.randomBytes(6) mapped over the 32-character alphabet (byte & 31).
 */
export function generateFocusFlowIdCandidate(
  randomBytesFn: (size: number) => Buffer = crypto.randomBytes
): string {
  const bytes = randomBytesFn(FOCUSFLOW_ID_LENGTH);
  let out = '';
  for (let i = 0; i < FOCUSFLOW_ID_LENGTH; i++) {
    out += FOCUSFLOW_ID_ALPHABET[bytes[i]! & 31];
  }
  return out;
}

export function isSyntheticOrGuestUid(uid: string): boolean {
  const trimmed = uid.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.startsWith('guest_') ||
    lower.startsWith('gst_') ||
    lower.startsWith('demo_') ||
    lower.startsWith('anon_') ||
    lower.startsWith('anonymous_') ||
    lower === 'guest' ||
    lower === 'demo'
  );
}

export function createFirestoreFocusFlowIdStore(
  db: Firestore = getAdminFirestore()
): FocusFlowIdStoreAdapter {
  return {
    async runTransaction<T>(fn: (tx: FocusFlowIdTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (fsTx) => {
        const txAdapter: FocusFlowIdTransaction = {
          async getUserDoc(uid: string) {
            const snap = await fsTx.get(db.collection(USERS_COLLECTION).doc(uid));
            return snap.exists ? ((snap.data() as UserFocusFlowDoc) ?? null) : null;
          },
          async getIndexDoc(focusFlowId: string) {
            const snap = await fsTx.get(
              db.collection(FOCUSFLOW_ID_INDEX_COLLECTION).doc(focusFlowId)
            );
            return snap.exists ? ((snap.data() as FocusFlowIdIndexDoc) ?? null) : null;
          },
          createIndexDoc(focusFlowId: string, data: FocusFlowIdIndexDoc) {
            const ref = db.collection(FOCUSFLOW_ID_INDEX_COLLECTION).doc(focusFlowId);
            fsTx.create(ref, data);
          },
          mergeUserDoc(uid: string, data: Partial<UserFocusFlowDoc>) {
            const ref = db.collection(USERS_COLLECTION).doc(uid);
            fsTx.set(ref, data, { merge: true });
          },
        };
        return fn(txAdapter);
      });
    },
    async getUserDoc(uid: string) {
      const snap = await db.collection(USERS_COLLECTION).doc(uid).get();
      return snap.exists ? ((snap.data() as UserFocusFlowDoc) ?? null) : null;
    },
    async getIndexDoc(focusFlowId: string) {
      const snap = await db
        .collection(FOCUSFLOW_ID_INDEX_COLLECTION)
        .doc(focusFlowId)
        .get();
      return snap.exists ? ((snap.data() as FocusFlowIdIndexDoc) ?? null) : null;
    },
  };
}

function isEsmRequireError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code === 'ERR_REQUIRE_ESM' || msg.includes('require() of ES Module');
}

export function createFirebaseAdminAuthAdapter(
  auth?: Auth
): FocusFlowIdAuthAdapter {
  let cachedAuth: Auth | null = auth ?? null;
  let useServiceAccountFallback = false;

  const resolveAuth = (): Auth | null => {
    if (useServiceAccountFallback) return null;
    if (cachedAuth) return cachedAuth;
    try {
      cachedAuth = getAdminAuth();
      return cachedAuth;
    } catch (err) {
      if (isEsmRequireError(err)) {
        useServiceAccountFallback = true;
        return null;
      }
      throw err;
    }
  };

  return {
    async getUser(uid: string) {
      const resolvedAuth = resolveAuth();
      if (!resolvedAuth) {
        return lookupFirebaseUserWithServiceAccount(uid);
      }
      try {
        const record = await resolvedAuth.getUser(uid);
        return {
          uid: record.uid,
          disabled: record.disabled,
          email: record.email,
          displayName: record.displayName,
          photoURL: record.photoURL,
          providerData: record.providerData,
        };
      } catch (err: unknown) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-not-found') {
          return null;
        }
        throw err;
      }
    },
    async createCustomToken(uid: string) {
      const resolvedAuth = resolveAuth();
      if (!resolvedAuth) {
        return createCustomTokenWithServiceAccount(uid);
      }
      return resolvedAuth.createCustomToken(uid);
    },
  };
}

/**
 * Idempotently provisions a permanent, immutable 6-character FocusFlow ID
 * for an authenticated Firebase UID inside a Firestore transaction.
 */
export async function provisionFocusFlowIdForUid(
  uid: string,
  profile: ProvisionFocusFlowIdProfile = {},
  deps: FocusFlowIdServiceDeps = {}
): Promise<ProvisionFocusFlowIdResult> {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid || cleanUid.length > 128 || isSyntheticOrGuestUid(cleanUid)) {
    throw new FocusFlowIdServiceError(
      'INVALID_UID',
      'A valid permanent Firebase user ID is required.',
      400
    );
  }

  const store = deps.store ?? createFirestoreFocusFlowIdStore();
  const generateCandidate = deps.generateCandidate ?? generateFocusFlowIdCandidate;
  const maxAttempts = Math.max(1, deps.maxAttempts ?? MAX_GENERATION_ATTEMPTS);
  const nowIso = (deps.now ? deps.now() : new Date()).toISOString();

  return store.runTransaction(async (tx) => {
    const existingUser = await tx.getUserDoc(cleanUid);
    const existingId = normalizeFocusFlowId(existingUser?.focusFlowId);

    // Idempotent & immutable: if user already has a valid FocusFlow ID, never regenerate it.
    if (existingId && isValidFocusFlowIdFormat(existingId)) {
      const existingIndex = await tx.getIndexDoc(existingId);
      if (!existingIndex) {
        // Heal missing index entry while preserving the existing ID and UID
        tx.createIndexDoc(existingId, {
          uid: cleanUid,
          status: existingUser?.focusFlowIdStatus === 'revoked' ? 'revoked' : 'active',
          createdAt: existingUser?.focusFlowIdCreatedAt || existingUser?.createdAt || nowIso,
        });
      } else if (existingIndex.uid !== cleanUid) {
        throw new FocusFlowIdServiceError(
          'INDEX_CONFLICT',
          'FocusFlow ID index ownership mismatch detected.',
          409
        );
      }

      return {
        focusFlowId: existingId,
        status: existingUser?.focusFlowIdStatus === 'revoked' ? 'revoked' : 'active',
        created: false,
      };
    }

    // Generate a collision-free candidate inside the transaction
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidate = normalizeFocusFlowId(generateCandidate());
      if (!isValidGeneratedFocusFlowId(candidate)) {
        continue;
      }

      const indexDoc = await tx.getIndexDoc(candidate);
      if (indexDoc) {
        continue;
      }

      tx.createIndexDoc(candidate, {
        uid: cleanUid,
        status: 'active',
        createdAt: nowIso,
      });

      const userUpdate: Partial<UserFocusFlowDoc> = {
        id: cleanUid,
        focusFlowId: candidate,
        focusFlowIdStatus: 'active',
        focusFlowIdCreatedAt: nowIso,
      };

      // Only populate baseline profile fields if the user doc does not already have them
      if (!existingUser?.email && profile.email) {
        userUpdate.email = profile.email;
      }
      if (!existingUser?.name && profile.name) {
        userUpdate.name = profile.name;
      }
      if (!existingUser?.avatarUrl && profile.avatarUrl) {
        userUpdate.avatarUrl = profile.avatarUrl;
      }
      if (!existingUser?.createdAt) {
        userUpdate.createdAt = nowIso;
      }

      tx.mergeUserDoc(cleanUid, userUpdate);

      return {
        focusFlowId: candidate,
        status: 'active',
        created: true,
      };
    }

    throw new FocusFlowIdServiceError(
      'GENERATION_EXHAUSTED',
      'Unable to allocate a unique FocusFlow ID after bounded retries.',
      503
    );
  });
}

/**
 * Retrieves the current FocusFlow ID status for a signed-in user without creating one.
 */
export async function getFocusFlowIdForUid(
  uid: string,
  deps: Pick<FocusFlowIdServiceDeps, 'store'> = {}
): Promise<{ focusFlowId: string; status: FocusFlowIdStatus } | null> {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid || isSyntheticOrGuestUid(cleanUid)) return null;

  const store = deps.store ?? createFirestoreFocusFlowIdStore();
  const userDoc = await store.getUserDoc(cleanUid);
  const existingId = normalizeFocusFlowId(userDoc?.focusFlowId);
  if (!existingId || !isValidFocusFlowIdFormat(existingId)) {
    return null;
  }

  return {
    focusFlowId: existingId,
    status: userDoc?.focusFlowIdStatus === 'revoked' ? 'revoked' : 'active',
  };
}

/**
 * Exchanges a valid, active 6-character FocusFlow ID for a Firebase Custom Token
 * bound to the exact canonical Firebase UID.
 */
export async function exchangeFocusFlowIdForCustomToken(
  rawFocusFlowId: unknown,
  deps: Pick<FocusFlowIdServiceDeps, 'store' | 'auth'> = {}
): Promise<ExchangeFocusFlowIdResult> {
  const normalized = normalizeFocusFlowId(rawFocusFlowId);
  if (!isValidFocusFlowIdFormat(normalized)) {
    throw new FocusFlowIdServiceError('INVALID_ID', 'Invalid FocusFlow ID', 401);
  }

  const store = deps.store ?? createFirestoreFocusFlowIdStore();
  const auth = deps.auth ?? createFirebaseAdminAuthAdapter();

  let indexDoc: FocusFlowIdIndexDoc | null;
  try {
    indexDoc = await store.getIndexDoc(normalized);
  } catch {
    throw new FocusFlowIdServiceError(
      'BACKEND_UNAVAILABLE',
      'Unable to sign in. Please try again later.',
      503
    );
  }

  if (
    !indexDoc ||
    indexDoc.status !== 'active' ||
    typeof indexDoc.uid !== 'string' ||
    !indexDoc.uid.trim() ||
    isSyntheticOrGuestUid(indexDoc.uid)
  ) {
    throw new FocusFlowIdServiceError('INVALID_ID', 'Invalid FocusFlow ID', 401);
  }

  let userRecord: FocusFlowIdAuthUserRecord | null;
  try {
    userRecord = await auth.getUser(indexDoc.uid);
  } catch {
    throw new FocusFlowIdServiceError(
      'BACKEND_UNAVAILABLE',
      'Unable to sign in. Please try again later.',
      503
    );
  }

  // Generic error: never leak whether an ID mapped to a deleted or disabled account
  if (!userRecord || userRecord.disabled) {
    throw new FocusFlowIdServiceError('INVALID_ID', 'Invalid FocusFlow ID', 401);
  }

  try {
    const customToken = await auth.createCustomToken(userRecord.uid);
    return {
      customToken,
      uid: userRecord.uid,
    };
  } catch {
    throw new FocusFlowIdServiceError(
      'BACKEND_UNAVAILABLE',
      'Unable to sign in. Please try again later.',
      503
    );
  }
}

/**
 * Revokes the caller's existing FocusFlow ID immediately so it can no longer sign in.
 * Does NOT affect Google Login.
 */
export async function revokeFocusFlowIdForUid(
  uid: string,
  db: Firestore = getAdminFirestore()
): Promise<{ revoked: boolean; previousFocusFlowId: string | null }> {
  if (!uid || isSyntheticOrGuestUid(uid)) {
    throw new FocusFlowIdServiceError('INVALID_UID', 'Authentication required.', 401);
  }
  const nowIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const userRef = db.collection(USERS_COLLECTION).doc(uid);
    const userSnap = await tx.get(userRef);
    const userData = userSnap.exists ? (userSnap.data() as UserFocusFlowDoc) : null;
    const prevId = userData?.focusFlowId ?? null;
    if (prevId) {
      tx.set(
        db.collection(FOCUSFLOW_ID_INDEX_COLLECTION).doc(prevId),
        { status: 'revoked', revokedAt: nowIso },
        { merge: true }
      );
    }
    tx.set(userRef, { focusFlowIdStatus: 'revoked', updatedAt: nowIso }, { merge: true });
    return { revoked: true, previousFocusFlowId: prevId };
  });
}

/**
 * Rotates the caller's FocusFlow ID to a brand-new unique 6-character ID,
 * revoking the previous ID in the same Firestore transaction.
 */
export async function rotateFocusFlowIdForUid(
  uid: string,
  db: Firestore = getAdminFirestore()
): Promise<{ focusFlowId: string; previousFocusFlowId: string | null; status: 'active' }> {
  if (!uid || isSyntheticOrGuestUid(uid)) {
    throw new FocusFlowIdServiceError('INVALID_UID', 'Authentication required.', 401);
  }
  const nowIso = new Date().toISOString();
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = generateFocusFlowIdCandidate();
    try {
      const result = await db.runTransaction(async (tx) => {
        const userRef = db.collection(USERS_COLLECTION).doc(uid);
        const idxRef = db.collection(FOCUSFLOW_ID_INDEX_COLLECTION).doc(candidate);
        const [userSnap, idxSnap] = await Promise.all([tx.get(userRef), tx.get(idxRef)]);
        if (idxSnap.exists) {
          throw new Error('COLLISION');
        }
        const userData = userSnap.exists ? (userSnap.data() as UserFocusFlowDoc) : null;
        const prevId = userData?.focusFlowId ?? null;
        if (prevId) {
          tx.set(
            db.collection(FOCUSFLOW_ID_INDEX_COLLECTION).doc(prevId),
            { status: 'revoked', revokedAt: nowIso },
            { merge: true }
          );
        }
        tx.create(idxRef, {
          uid,
          status: 'active',
          createdAt: nowIso,
        });
        tx.set(
          userRef,
          {
            focusFlowId: candidate,
            focusFlowIdStatus: 'active',
            focusFlowIdCreatedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        return { focusFlowId: candidate, previousFocusFlowId: prevId, status: 'active' as const };
      });
      return result;
    } catch (err) {
      if (err instanceof Error && err.message === 'COLLISION') continue;
      throw err;
    }
  }
  throw new FocusFlowIdServiceError('GENERATION_EXHAUSTED', 'Unable to rotate FocusFlow ID. Please retry.', 503);
}
