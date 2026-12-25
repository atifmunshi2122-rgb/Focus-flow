/**
 * Durable Firestore persistence adapter for Authoritative Gamification State.
 *
 * - Used by server/routes/gamification.routes.ts when Firebase Admin credentials
 *   are configured (production / Vercel), eliminating reliance on ephemeral /tmp JSON.
 * - Falls back cleanly when running locally without service-account credentials or
 *   for guest users (guest_*, default_user).
 * - Spark-friendly: 1 doc read to hydrate user state (users/{uid}/gamification/state),
 *   1 batched write on verified XP award (state doc + newly minted event docs).
 */

import type { DatabaseSchema } from './db.js';
import type { UserGamificationProfile, XPTransaction } from '../src/features/gamification/types.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';

function isDurableFirebaseUser(userId: string): boolean {
  return Boolean(
    userId &&
      !userId.startsWith('guest_') &&
      userId !== 'default_user' &&
      hasServiceAccountCredentials()
  );
}

export async function hydrateUserGamificationFromFirestore(
  db: DatabaseSchema,
  userId: string
): Promise<boolean> {
  if (!isDurableFirebaseUser(userId)) return false;

  try {
    const adminDb = getAdminFirestore();
    const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) return true;

    const data = stateSnap.data() as {
      profile?: UserGamificationProfile;
      recentEventIds?: string[];
    } | undefined;

    if (data?.profile && data.profile.userId === userId) {
      db.gamificationProfiles = db.gamificationProfiles || [];
      const idx = db.gamificationProfiles.findIndex((p) => p.userId === userId);
      if (idx >= 0) {
        // Keep whichever snapshot has higher totalXP or newer updatedAt
        const existing = db.gamificationProfiles[idx];
        if ((data.profile.totalXP || 0) >= (existing.totalXP || 0)) {
          db.gamificationProfiles[idx] = data.profile;
        }
      } else {
        db.gamificationProfiles.push(data.profile);
      }
    }

    // Hydrate recent event IDs into xpTransactions for idempotency checks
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

    return true;
  } catch (err) {
    console.warn('[GamificationFirestore] Failed to hydrate user state:', err);
    return false;
  }
}

export async function persistUserGamificationToFirestore(
  userId: string,
  profile: UserGamificationProfile,
  newTransactions: XPTransaction[]
): Promise<boolean> {
  if (!isDurableFirebaseUser(userId)) return false;

  try {
    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);
    const stateRef = userRef.collection('gamification').doc('state');
    const stateSnap = await stateRef.get();
    const prevRecent = Array.isArray(stateSnap.data()?.recentEventIds)
      ? (stateSnap.data()!.recentEventIds as string[])
      : [];

    const mergedRecentIds = Array.from(
      new Set([...prevRecent, ...newTransactions.map((t) => t.id)])
    ).slice(-250);

    const batch = adminDb.batch();
    batch.set(
      stateRef,
      {
        profile,
        recentEventIds: mergedRecentIds,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    for (const tx of newTransactions) {
      const evRef = userRef.collection('gamificationEvents').doc(tx.id);
      batch.set(evRef, tx, { merge: true });
    }

    await batch.commit();
    return true;
  } catch (err) {
    console.warn('[GamificationFirestore] Failed to persist user XP state:', err);
    return false;
  }
}
