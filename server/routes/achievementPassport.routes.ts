import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';
import { rateLimiter } from '../security.js';
import type { AuthenticatedRequest } from '../auth.js';
import {
  createPassportToken,
  hashPassportToken,
  isValidPassportToken,
  isValidPassportTokenHash,
} from '../achievementPassportToken.js';
import {
  buildPublicPassportProjection,
  validateVisibilityOptions,
  type PassportSourceInput,
} from '../../src/features/achievement-passport/publicProjection.ts';
import type {
  AchievementPassportSnapshot,
  PassportVisibility,
} from '../../src/features/achievement-passport/types.ts';

const PUBLIC_COLLECTION = 'publicAchievementPassports';

export interface PassportFirestoreLike {
  collection: Firestore['collection'];
  runTransaction: Firestore['runTransaction'];
}

export interface AchievementPassportRouterDeps {
  getFirestore: () => PassportFirestoreLike;
  isStorageAvailable?: () => boolean;
  buildOwnerSnapshot: (
    uid: string,
    visibility: PassportVisibility,
    rawSource: PassportSourceInput | undefined,
    fallbackDisplayName?: string
  ) => Promise<AchievementPassportSnapshot>;
  ownerAuthMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  publicRateLimitMiddleware: (req: Request, res: Response, next: NextFunction) => void;
}

function getAuthenticatedNonGuestOwner(req: Request, res: Response): {
  uid: string;
  displayName?: string;
} | null {
  const auth = (req as AuthenticatedRequest).auth;
  if (
    !auth ||
    !auth.userId ||
    auth.isGuest ||
    auth.userId.startsWith('usr_guest') ||
    auth.userId.startsWith('gst_')
  ) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  return { uid: auth.userId, displayName: auth.name };
}

function defaultOwnerAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  const owner = getAuthenticatedNonGuestOwner(req, res);
  if (!owner) return;
  next();
}

async function defaultBuildOwnerSnapshot(
  _uid: string,
  visibility: PassportVisibility,
  rawSource: PassportSourceInput | undefined,
  fallbackDisplayName?: string
): Promise<AchievementPassportSnapshot> {
  const safeInput: PassportSourceInput =
    rawSource && typeof rawSource === 'object' && !Array.isArray(rawSource)
      ? {
          ...rawSource,
          displayName: rawSource.displayName ?? fallbackDisplayName,
        }
      : { displayName: fallbackDisplayName };

  // Strict allowlist projection; forcedTrust = 'owner-published' because Hunter state is local-first.
  return buildPublicPassportProjection(safeInput, visibility, new Date().toISOString(), 'owner-published');
}

function resolvePublicOrigin(req: Request): string {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string' && forwardedProto.trim()
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'https';
  const host = req.get('host') || 'localhost';
  return `${proto}://${host}`;
}

/**
 * Factory for Achievement Passport routers.
 * Mount `publicRouter` BEFORE `requireUserContext` and `ownerRouter` AFTER `requireUserContext`.
 */
export function createAchievementPassportRouters(deps: AchievementPassportRouterDeps) {
  const publicRouter = Router();
  const ownerRouter = Router();

  const checkStorage = (res: Response): PassportFirestoreLike | null => {
    if (deps.isStorageAvailable && !deps.isStorageAvailable()) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ error: 'Achievement Passport storage is unavailable.' });
      return null;
    }
    try {
      return deps.getFirestore();
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).json({ error: 'Achievement Passport storage is unavailable.' });
      return null;
    }
  };

  // Public GET endpoint (read-only, unauthenticated, single-doc read, no-store)
  publicRouter.get(
    '/public/achievement-passport/:token',
    deps.publicRateLimitMiddleware,
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');

      const token = req.params.token;
      if (!isValidPassportToken(token)) {
        res.status(404).json({ error: 'Achievement Passport unavailable.' });
        return;
      }

      const db = checkStorage(res);
      if (!db) return;

      try {
        const tokenHash = hashPassportToken(token);
        const docSnap = await db.collection(PUBLIC_COLLECTION).doc(tokenHash).get();
        const data = docSnap.data() as
          | { active?: boolean; schemaVersion?: number; snapshot?: AchievementPassportSnapshot }
          | undefined;

        if (
          !docSnap.exists ||
          data?.active !== true ||
          !data.snapshot ||
          data.snapshot.schemaVersion !== 1
        ) {
          res.status(404).json({ error: 'Achievement Passport unavailable.' });
          return;
        }

        res.status(200).json({ snapshot: data.snapshot });
      } catch {
        res.status(503).json({ error: 'Achievement Passport temporarily unavailable.' });
      }
    }
  );

  // Explicitly reject non-GET verbs on the public endpoint
  publicRouter.all('/public/achievement-passport/:token', (_req: Request, res: Response) => {
    res.setHeader('Allow', 'GET');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).json({ error: 'Method not allowed.' });
  });

  // Shared publish/rotate handler (creates fresh token and atomically replaces previous public doc)
  const handlePublishOrRotate = async (req: Request, res: Response, isRotate: boolean) => {
    const owner = getAuthenticatedNonGuestOwner(req, res);
    if (!owner) return;

    const visibility = validateVisibilityOptions(req.body?.visibility);
    if (!visibility) {
      res.status(400).json({ error: 'Invalid visibility options.' });
      return;
    }

    const db = checkStorage(res);
    if (!db) return;

    let snapshot: AchievementPassportSnapshot;
    try {
      snapshot = await deps.buildOwnerSnapshot(
        owner.uid,
        visibility,
        req.body?.source as PassportSourceInput | undefined,
        owner.displayName
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid passport snapshot data.';
      res.status(400).json({ error: msg });
      return;
    }

    try {
      const token = createPassportToken();
      const tokenHash = hashPassportToken(token);
      const nowIso = new Date().toISOString();
      const ownerRef = db
        .collection('users')
        .doc(owner.uid)
        .collection('privateSettings')
        .doc('achievementPassport');
      const publicRef = db.collection(PUBLIC_COLLECTION).doc(tokenHash);

      await db.runTransaction(async (tx) => {
        const ownerSnap = await tx.get(ownerRef);
        const previousHash = ownerSnap.data()?.tokenHash;
        if (isValidPassportTokenHash(previousHash) && previousHash !== tokenHash) {
          tx.delete(db.collection(PUBLIC_COLLECTION).doc(previousHash));
        }
        tx.set(publicRef, {
          schemaVersion: 1,
          active: true,
          snapshot,
          publishedAt: snapshot.publishedAt,
          updatedAt: nowIso,
        });
        tx.set(ownerRef, {
          active: true,
          tokenHash,
          updatedAt: nowIso,
        });
      });

      const shareUrl = `${resolvePublicOrigin(req)}/passport/${token}`;
      res.status(201).json({
        token,
        shareUrl,
        snapshot,
        ...(isRotate ? { rotated: true } : {}),
      });
    } catch {
      res.status(503).json({ error: 'Could not publish Achievement Passport.' });
    }
  };

  ownerRouter.post(
    '/achievement-passport/publish',
    deps.ownerAuthMiddleware,
    (req: Request, res: Response) => void handlePublishOrRotate(req, res, false)
  );

  ownerRouter.post(
    '/achievement-passport/rotate',
    deps.ownerAuthMiddleware,
    (req: Request, res: Response) => void handlePublishOrRotate(req, res, true)
  );

  // Update existing active snapshot WITHOUT changing the token or QR URL
  ownerRouter.post(
    '/achievement-passport/update',
    deps.ownerAuthMiddleware,
    async (req: Request, res: Response) => {
      const owner = getAuthenticatedNonGuestOwner(req, res);
      if (!owner) return;

      const visibility = validateVisibilityOptions(req.body?.visibility);
      if (!visibility) {
        res.status(400).json({ error: 'Invalid visibility options.' });
        return;
      }

      const db = checkStorage(res);
      if (!db) return;

      let snapshot: AchievementPassportSnapshot;
      try {
        snapshot = await deps.buildOwnerSnapshot(
          owner.uid,
          visibility,
          req.body?.source as PassportSourceInput | undefined,
          owner.displayName
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid passport snapshot data.';
        res.status(400).json({ error: msg });
        return;
      }

      try {
        const nowIso = new Date().toISOString();
        const ownerRef = db
          .collection('users')
          .doc(owner.uid)
          .collection('privateSettings')
          .doc('achievementPassport');

        const updated = await db.runTransaction(async (tx) => {
          const ownerSnap = await tx.get(ownerRef);
          const ownerData = ownerSnap.data();
          const tokenHash = ownerData?.tokenHash;
          if (ownerData?.active !== true || !isValidPassportTokenHash(tokenHash)) {
            return false;
          }
          const publicRef = db.collection(PUBLIC_COLLECTION).doc(tokenHash);
          tx.set(publicRef, {
            schemaVersion: 1,
            active: true,
            snapshot,
            publishedAt: snapshot.publishedAt,
            updatedAt: nowIso,
          });
          tx.set(ownerRef, { updatedAt: nowIso }, { merge: true });
          return true;
        });

        if (!updated) {
          res.status(404).json({ error: 'No active Achievement Passport to update.' });
          return;
        }

        res.status(200).json({
          updated: true,
          publishedAt: snapshot.publishedAt,
          snapshot,
        });
      } catch {
        res.status(503).json({ error: 'Could not update Achievement Passport.' });
      }
    }
  );

  // Idempotent revoke: deletes public lookup doc and marks owner config inactive
  ownerRouter.post(
    '/achievement-passport/revoke',
    deps.ownerAuthMiddleware,
    async (req: Request, res: Response) => {
      const owner = getAuthenticatedNonGuestOwner(req, res);
      if (!owner) return;

      const db = checkStorage(res);
      if (!db) return;

      try {
        const nowIso = new Date().toISOString();
        const ownerRef = db
          .collection('users')
          .doc(owner.uid)
          .collection('privateSettings')
          .doc('achievementPassport');

        await db.runTransaction(async (tx) => {
          const ownerSnap = await tx.get(ownerRef);
          const tokenHash = ownerSnap.data()?.tokenHash;
          if (isValidPassportTokenHash(tokenHash)) {
            tx.delete(db.collection(PUBLIC_COLLECTION).doc(tokenHash));
          }
          tx.set(
            ownerRef,
            { active: false, tokenHash: null, updatedAt: nowIso },
            { merge: true }
          );
        });

        res.status(200).json({ revoked: true });
      } catch {
        res.status(503).json({ error: 'Could not revoke Achievement Passport.' });
      }
    }
  );

  return { publicRouter, ownerRouter };
}

const productionRouters = createAchievementPassportRouters({
  getFirestore: () => getAdminFirestore(),
  isStorageAvailable: () => hasServiceAccountCredentials(),
  buildOwnerSnapshot: defaultBuildOwnerSnapshot,
  ownerAuthMiddleware: defaultOwnerAuthMiddleware,
  publicRateLimitMiddleware: rateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Too many Achievement Passport requests. Please try again shortly.',
  }),
});

export const achievementPassportPublicRouter = productionRouters.publicRouter;
export const achievementPassportOwnerRouter = productionRouters.ownerRouter;
