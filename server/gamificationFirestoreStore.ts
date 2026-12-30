/**
 * Atomic Durable Firestore Persistence Adapter for Authoritative Gamification State.
 *
 * Security & Integrity Invariants:
 * - Uses Firestore transactions (runTransaction) to prevent concurrent XP overwrites
 *   and duplicate reward minting on retries.
 * - Uses deterministic event document IDs scoped strictly under users/{uid}/gamificationEvents/{tx.id}.
 * - Enforces uniqueness for both event IDs and (source, sourceId) pairs via sourceKey markers.
 * - For authenticated production users on Vercel, throws explicit persistence errors
 *   instead of silently falling back to ephemeral /tmp JSON.
 * - Spark-friendly: 1 doc read to hydrate user state, 1 atomic transaction on verified award.
 */

import type { DatabaseSchema, FocusSession, StudyTopic, Task } from './db.js';
import type { UserGamificationProfile, XPSource, XPTransaction } from '../src/features/gamification/types.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';

export function isDurableFirebaseUserId(userId: string): boolean {
  if (!userId || typeof userId !== 'string') return false;
  const trimmed = userId.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('guest_') ||
    trimmed.startsWith('gst_') ||
    trimmed === 'usr_guest' ||
    trimmed === 'default_user' ||
    trimmed === 'usr_atif_default'
  ) {
    return false;
  }
  return true;
}

function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    Boolean(process.env.VERCEL_ENV) ||
    process.env.NODE_ENV === 'production'
  );
}

function hasDurableFirestoreAccess(): boolean {
  return hasServiceAccountCredentials() || Boolean(process.env.FIRESTORE_EMULATOR_HOST);
}

export class GamificationPersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GamificationPersistenceError';
  }
}

export async function readAndHydrateGamificationStateDoc(
  db: DatabaseSchema,
  userId: string
): Promise<{ hydrated: boolean; rawDoc: Record<string, unknown> | null }> {
  if (!isDurableFirebaseUserId(userId)) return { hydrated: false, rawDoc: null };

  if (!hasDurableFirestoreAccess()) {
    if (isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral JSON storage for authenticated XP.'
      );
    }
    return { hydrated: false, rawDoc: null };
  }

  try {
    const adminDb = getAdminFirestore();
    const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) return { hydrated: true, rawDoc: null };

    const data = stateSnap.data() as
      | {
          profile?: UserGamificationProfile;
          recentEventIds?: string[];
          [key: string]: unknown;
        }
      | undefined;

    if (data?.profile && data.profile.userId === userId) {
      db.gamificationProfiles = db.gamificationProfiles || [];
      const idx = db.gamificationProfiles.findIndex((p) => p.userId === userId);
      if (idx >= 0) {
        const existing = db.gamificationProfiles[idx];
        if ((data.profile.totalXP || 0) >= (existing.totalXP || 0)) {
          db.gamificationProfiles[idx] = data.profile;
        }
      } else {
        db.gamificationProfiles.push(data.profile);
      }
    }

    if (Array.isArray(data?.recentEventIds) && data.recentEventIds.length > 0) {
      db.xpTransactions = db.xpTransactions || [];
      const existingIds = new Set(db.xpTransactions.map((t) => t.id));
      for (const txId of data.recentEventIds) {
        if (typeof txId === 'string' && txId && !existingIds.has(txId)) {
          db.xpTransactions.push({
            id: txId,
            userId,
            source: 'task_completion',
            sourceId: txId,
            amount: 0,
            description: 'Hydrated idempotency marker',
            createdAt: Date.now(),
          });
          existingIds.add(txId);
        }
      }
    }

    return { hydrated: true, rawDoc: data ?? null };
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Failed to read authoritative XP state from Firestore: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

export async function hydrateUserGamificationFromFirestore(
  db: DatabaseSchema,
  userId: string
): Promise<boolean> {
  const res = await readAndHydrateGamificationStateDoc(db, userId);
  return res.hydrated;
}

export interface SanitizedGamificationSyncDiagnostic {
  hasPersistedStateDoc: boolean;
  hasPersistedProfile: boolean;
  profileTotalXP: number | null;
  profileLevel: number | null;
  profileUserIdMatchesAuth: boolean | null;
  hasPersistedUnifiedState: boolean;
  unifiedOverallXp: number | null;
  unifiedOverallLevel: number | null;
  unifiedUpdatedAt: string | null;
  unifiedOwnerUidMatchesAuth: boolean | null;
  recentEventIdsCount: number;
  unifiedLifetimeUniqueSourceKeysCount: number | null;
  unifiedWalletBalance: number | null;
  unifiedLegacyCoinsMigrated: boolean | null;
  readOnly: true;
  checkedAt: string;
}

export function buildSanitizedSyncDiagnostic(
  userId: string,
  rawDoc: Record<string, unknown> | null,
  checkedAt = new Date().toISOString()
): SanitizedGamificationSyncDiagnostic {
  const profile =
    rawDoc?.profile && typeof rawDoc.profile === 'object'
      ? (rawDoc.profile as Record<string, unknown>)
      : null;
  const unifiedState =
    rawDoc?.unifiedState && typeof rawDoc.unifiedState === 'object'
      ? (rawDoc.unifiedState as Record<string, unknown>)
      : null;
  const unifiedChar =
    unifiedState?.character && typeof unifiedState.character === 'object'
      ? (unifiedState.character as Record<string, unknown>)
      : null;
  const unifiedWallet =
    unifiedState?.wallet && typeof unifiedState.wallet === 'object'
      ? (unifiedState.wallet as Record<string, unknown>)
      : null;

  const toFiniteNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  return {
    hasPersistedStateDoc: rawDoc !== null,
    hasPersistedProfile: profile !== null,
    profileTotalXP: profile ? toFiniteNum(profile.totalXP) : null,
    profileLevel: profile ? toFiniteNum(profile.level) : null,
    profileUserIdMatchesAuth:
      profile && typeof profile.userId === 'string' ? profile.userId === userId : null,
    hasPersistedUnifiedState: unifiedState !== null,
    unifiedOverallXp: unifiedChar ? toFiniteNum(unifiedChar.overallXp) : null,
    unifiedOverallLevel: unifiedChar ? toFiniteNum(unifiedChar.overallLevel) : null,
    unifiedUpdatedAt:
      unifiedState && typeof unifiedState.updatedAt === 'string' ? unifiedState.updatedAt : null,
    unifiedOwnerUidMatchesAuth:
      unifiedState && typeof unifiedState.ownerUid === 'string'
        ? unifiedState.ownerUid === userId
        : null,
    recentEventIdsCount: Array.isArray(rawDoc?.recentEventIds) ? rawDoc.recentEventIds.length : 0,
    unifiedLifetimeUniqueSourceKeysCount:
      unifiedChar && Array.isArray(unifiedChar.lifetimeUniqueSourceKeys)
        ? unifiedChar.lifetimeUniqueSourceKeys.length
        : null,
    unifiedWalletBalance: unifiedWallet ? toFiniteNum(unifiedWallet.balance) : null,
    unifiedLegacyCoinsMigrated:
      unifiedWallet && typeof unifiedWallet.legacyCoinsMigrated === 'boolean'
        ? unifiedWallet.legacyCoinsMigrated
        : null,
    readOnly: true,
    checkedAt,
  };
}

export async function persistUserGamificationToFirestore(
  userId: string,
  profile: UserGamificationProfile,
  newTransactions: XPTransaction[]
): Promise<{ persisted: boolean; duplicateSkipped: boolean }> {
  if (!isDurableFirebaseUserId(userId)) {
    return { persisted: false, duplicateSkipped: false };
  }

  if (!hasDurableFirestoreAccess()) {
    if (isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral JSON write for authenticated XP.'
      );
    }
    return { persisted: false, duplicateSkipped: false };
  }

  if (profile.userId !== userId) {
    throw new GamificationPersistenceError('Cross-user XP profile write rejected.');
  }

  const adminDb = getAdminFirestore();
  const userRef = adminDb.collection('users').doc(userId);
  const stateRef = userRef.collection('gamification').doc('state');

  try {
    return await adminDb.runTransaction(async (tx) => {
      const stateSnap = await tx.get(stateRef);
      const prevData = stateSnap.exists
        ? (stateSnap.data() as {
            profile?: UserGamificationProfile;
            recentEventIds?: string[];
            recentSourceKeys?: string[];
          })
        : undefined;

      const prevRecentIds = Array.isArray(prevData?.recentEventIds) ? prevData!.recentEventIds : [];
      const prevSourceKeys = Array.isArray(prevData?.recentSourceKeys)
        ? prevData!.recentSourceKeys
        : [];
      const prevIdSet = new Set(prevRecentIds);
      const prevSourceSet = new Set(prevSourceKeys);

      // Filter strictly to transactions that have not already been committed by event ID or (source, sourceId)
      const freshTransactions: XPTransaction[] = [];
      for (const item of newTransactions) {
        if (item.userId !== userId) {
          throw new GamificationPersistenceError('Cross-user XP event rejected.');
        }
        const sourceKey = `${item.source}:${item.sourceId}`;
        if (prevIdSet.has(item.id) || prevSourceSet.has(sourceKey)) {
          continue;
        }
        const evRef = userRef.collection('gamificationEvents').doc(item.id);
        const evSnap = await tx.get(evRef);
        if (evSnap.exists) {
          prevIdSet.add(item.id);
          continue;
        }
        freshTransactions.push(item);
        prevIdSet.add(item.id);
        prevSourceSet.add(sourceKey);
      }

      if (freshTransactions.length === 0) {
        return { persisted: true, duplicateSkipped: true };
      }

      // Never overwrite a higher valid authoritative XP total with a stale snapshot
      const existingXP = prevData?.profile?.totalXP || 0;
      const mergedProfile: UserGamificationProfile =
        (profile.totalXP || 0) >= existingXP ? profile : (prevData!.profile as UserGamificationProfile);

      const mergedRecentIds = Array.from(prevIdSet).slice(-250);
      const mergedSourceKeys = Array.from(prevSourceSet).slice(-250);

      tx.set(
        stateRef,
        {
          profile: mergedProfile,
          recentEventIds: mergedRecentIds,
          recentSourceKeys: mergedSourceKeys,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      for (const item of freshTransactions) {
        const evRef = userRef.collection('gamificationEvents').doc(item.id);
        tx.set(evRef, item);
      }

      return { persisted: true, duplicateSkipped: false };
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Atomic Firestore XP transaction failed: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

/**
 * Single-document point lookup for verified Firestore-backed Study Topics, Tasks, or
 * Focus Sessions when `/gamification/award` runs on serverless without local JSON state.
 * Performs at most 1 Firestore doc read only on explicit completion RPC when absent locally.
 */
export async function hydrateGamificationSourceFromFirestore(
  db: DatabaseSchema,
  userId: string,
  source: XPSource,
  sourceId: string
): Promise<boolean> {
  if (!sourceId || !isDurableFirebaseUserId(userId) || !hasDurableFirestoreAccess()) {
    return false;
  }

  try {
    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);

    if (source === 'topic_completion') {
      db.studyTopics = db.studyTopics || [];
      const existingIdx = db.studyTopics.findIndex((t) => t.id === sourceId && t.userId === userId);
      const existing = existingIdx >= 0 ? db.studyTopics[existingIdx] : null;
      if (existing && Boolean(existing.theory && existing.practice)) {
        return true;
      }
      const snap = await userRef.collection('study_topics').doc(sourceId).get();
      if (!snap.exists) return Boolean(existing);
      const raw = snap.data() as Partial<StudyTopic> | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = { ...(raw as StudyTopic), id: sourceId, userId };
      if (existingIdx >= 0) {
        db.studyTopics[existingIdx] = hydrated;
      } else {
        db.studyTopics.push(hydrated);
      }
      return true;
    }

    if (source === 'task_completion') {
      db.tasks = db.tasks || [];
      const existingIdx = db.tasks.findIndex((t) => t.id === sourceId && t.userId === userId);
      const existing = existingIdx >= 0 ? db.tasks[existingIdx] : null;
      const existingCompleted = Boolean(
        existing &&
          (existing.status === 'completed' ||
            (existing as unknown as { completed?: boolean }).completed === true)
      );
      if (existingCompleted) {
        return true;
      }
      const snap = await userRef.collection('tasks').doc(sourceId).get();
      if (!snap.exists) return Boolean(existing);
      const raw = snap.data() as Partial<Task> | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = { ...(raw as Task), id: sourceId, userId };
      if (existingIdx >= 0) {
        db.tasks[existingIdx] = hydrated;
      } else {
        db.tasks.push(hydrated);
      }
      return true;
    }

    if (source === 'focus_session') {
      db.focusSessions = db.focusSessions || [];
      const existingIdx = db.focusSessions.findIndex((s) => s.id === sourceId && s.userId === userId);
      const existing = existingIdx >= 0 ? db.focusSessions[existingIdx] : null;
      const existingCompleted = Boolean(
        existing &&
          (existing.status === 'completed' ||
            (existing as unknown as { completed?: boolean }).completed === true)
      );
      if (existingCompleted) {
        return true;
      }
      const snap = await userRef.collection('focus_sessions').doc(sourceId).get();
      if (!snap.exists) return Boolean(existing);
      const raw = snap.data() as (Partial<FocusSession> & { deletedAt?: unknown }) | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = { ...(raw as FocusSession), id: sourceId, userId };
      if (existingIdx >= 0) {
        db.focusSessions[existingIdx] = hydrated;
      } else {
        db.focusSessions.push(hydrated);
      }
      return true;
    }
  } catch {
    // Non-fatal fallback; authoritative verifier decides based on hydrated db state.
  }

  return false;
}

export type UnifiedHydratableSource = 'habit' | 'study_revision' | 'study_goal';

/**
 * Cold-start point-document hydration for Unified RPG verification sources not covered
 * by legacy `hydrateGamificationSourceFromFirestore`. Reads at most 1 existing user
 * subcollection doc (`habits`, `study_revisions`, or `study_goals`); zero new collections
 * and zero listeners (Firebase Spark compliant).
 */
export async function hydrateUnifiedSourceFromFirestore(
  db: DatabaseSchema,
  userId: string,
  source: UnifiedHydratableSource,
  sourceId: string
): Promise<boolean> {
  if (!sourceId || !isDurableFirebaseUserId(userId) || !hasDurableFirestoreAccess()) {
    return false;
  }

  try {
    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);

    if (source === 'habit') {
      const target = db as unknown as { habits?: Array<Record<string, unknown>> };
      target.habits = target.habits || [];
      const snap = await userRef.collection('habits').doc(sourceId).get();
      if (!snap.exists) return false;
      const raw = snap.data() as Record<string, unknown> | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = { ...raw, id: sourceId, userId };
      const idx = target.habits.findIndex((h) => h.id === sourceId && h.userId === userId);
      if (idx >= 0) target.habits[idx] = hydrated;
      else target.habits.push(hydrated);
      return true;
    }

    if (source === 'study_revision') {
      db.studyRevisions = db.studyRevisions || [];
      const snap = await userRef.collection('study_revisions').doc(sourceId).get();
      if (!snap.exists) return false;
      const raw = snap.data() as Record<string, unknown> | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = {
        ...raw,
        id: sourceId,
        userId,
      } as unknown as NonNullable<DatabaseSchema['studyRevisions']>[number];
      const idx = db.studyRevisions.findIndex((r) => r.id === sourceId && r.userId === userId);
      if (idx >= 0) db.studyRevisions[idx] = hydrated;
      else db.studyRevisions.push(hydrated);
      return true;
    }

    if (source === 'study_goal') {
      const target = db as unknown as { studyGoals?: Array<Record<string, unknown>> };
      target.studyGoals = target.studyGoals || [];
      const snap = await userRef.collection('study_goals').doc(sourceId).get();
      if (!snap.exists) return false;
      const raw = snap.data() as Record<string, unknown> | undefined;
      if (!raw || raw.deletedAt) return false;
      const hydrated = { ...raw, id: sourceId, userId };
      const idx = target.studyGoals.findIndex((g) => g.id === sourceId && g.userId === userId);
      if (idx >= 0) target.studyGoals[idx] = hydrated;
      else target.studyGoals.push(hydrated);
      return true;
    }
  } catch {
    // Non-fatal fallback; authoritative verifier decides strictly from hydrated db state.
  }

  return false;
}
