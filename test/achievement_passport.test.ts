import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Router, Request, Response } from 'express';
import {
  createPassportToken,
  hashPassportToken,
  isValidPassportToken,
  isValidPassportTokenHash,
} from '../server/achievementPassportToken.ts';
import {
  buildPublicPassportProjection,
  safePassportAvatarUrl,
  safePassportMonth,
  validateVisibilityOptions,
} from '../src/features/achievement-passport/publicProjection.ts';
import { DEFAULT_PASSPORT_VISIBILITY } from '../src/features/achievement-passport/types.ts';
import {
  createAchievementPassportRouters,
  type PassportFirestoreLike,
} from '../server/routes/achievementPassport.routes.ts';

interface MockDoc {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}

class InMemoryPassportFirestore {
  readonly store = new Map<string, Record<string, unknown>>();
  reads = 0;
  writes = 0;
  deletes = 0;

  resetCounters() {
    this.reads = 0;
    this.writes = 0;
    this.deletes = 0;
  }

  private makeDocRef(docPath: string) {
    const self = this;
    return {
      path: docPath,
      async get(): Promise<MockDoc> {
        self.reads += 1;
        const val = self.store.get(docPath);
        return {
          exists: val !== undefined,
          data: () => (val ? structuredClone(val) : undefined),
        };
      },
      collection(subName: string) {
        return self.makeCollectionRef(`${docPath}/${subName}`);
      },
    };
  }

  private makeCollectionRef(colPath: string) {
    const self = this;
    return {
      doc(id: string) {
        return self.makeDocRef(`${colPath}/${id}`);
      },
    };
  }

  asFirestoreLike(): PassportFirestoreLike {
    const self = this;
    return {
      collection(name: string) {
        return self.makeCollectionRef(name) as unknown as ReturnType<PassportFirestoreLike['collection']>;
      },
      async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        const tx = {
          async get(ref: { path: string }): Promise<MockDoc> {
            self.reads += 1;
            const val = self.store.get(ref.path);
            return {
              exists: val !== undefined,
              data: () => (val ? structuredClone(val) : undefined),
            };
          },
          set(
            ref: { path: string },
            data: Record<string, unknown>,
            opts?: { merge?: boolean }
          ) {
            self.writes += 1;
            if (opts?.merge && self.store.has(ref.path)) {
              self.store.set(ref.path, {
                ...(self.store.get(ref.path) || {}),
                ...structuredClone(data),
              });
            } else {
              self.store.set(ref.path, structuredClone(data));
            }
          },
          delete(ref: { path: string }) {
            self.deletes += 1;
            self.store.delete(ref.path);
          },
        };
        return await fn(tx);
      },
    } as PassportFirestoreLike;
  }
}

interface MockResponseResult {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

async function invokeRouter(
  router: Router,
  options: {
    method: string;
    url: string;
    body?: Record<string, unknown>;
    auth?: { userId: string; name?: string; isGuest?: boolean };
    headers?: Record<string, string>;
  }
): Promise<MockResponseResult> {
  return await new Promise<MockResponseResult>((resolve, reject) => {
    const headers: Record<string, string> = {};
    let statusCode = 200;
    let settled = false;

    const reqHeaders: Record<string, string> = {
      host: 'localhost',
      ...(options.headers || {}),
    };

    const req = {
      method: options.method.toUpperCase(),
      url: options.url,
      originalUrl: options.url,
      body: options.body ?? {},
      headers: reqHeaders,
      protocol: 'https',
      auth: options.auth,
      get(name: string) {
        return reqHeaders[name.toLowerCase()];
      },
    } as unknown as Request;

    const res = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      setHeader(name: string, value: string | string[]) {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      },
      getHeader(name: string) {
        return headers[name.toLowerCase()];
      },
      json(payload: Record<string, unknown>) {
        if (!settled) {
          settled = true;
          resolve({ status: statusCode, headers, body: payload });
        }
        return res;
      },
      end() {
        if (!settled) {
          settled = true;
          resolve({ status: statusCode, headers, body: null });
        }
        return res;
      },
    } as unknown as Response;

    const callableRouter = router as unknown as {
      handle: (r: Request, s: Response, next: (err?: unknown) => void) => void;
    };
    callableRouter.handle(req, res, (err?: unknown) => {
      if (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
        return;
      }
      if (!settled) {
        settled = true;
        resolve({ status: 404, headers, body: { error: 'Not matched' } });
      }
    });
  });
}

function createTestRouters(db: InMemoryPassportFirestore, storageAvailable = true) {
  return createAchievementPassportRouters({
    getFirestore: () => db.asFirestoreLike(),
    isStorageAvailable: () => storageAvailable,
    buildOwnerSnapshot: async (_uid, visibility, rawSource, fallbackName) =>
      buildPublicPassportProjection(
        {
          ...(rawSource || {}),
          displayName: rawSource?.displayName ?? fallbackName ?? 'Test Hunter',
        },
        visibility,
        '2026-12-25T10:00:00.000Z',
        'owner-published'
      ),
    ownerAuthMiddleware: (req, res, next) => {
      const auth = (req as Request & { auth?: { userId?: string; isGuest?: boolean } }).auth;
      if (
        !auth?.userId ||
        auth.isGuest ||
        auth.userId.startsWith('usr_guest') ||
        auth.userId.startsWith('gst_')
      ) {
        res.status(401).json({ error: 'Signed-in FocusFlow authentication is required.' });
        return;
      }
      next();
    },
    publicRateLimitMiddleware: (_req, _res, next) => next(),
  });
}

test('1. Token generation uses ffp_ prefix, high entropy, and deterministic SHA-256 hash', () => {
  const t1 = createPassportToken();
  const t2 = createPassportToken();
  assert.notEqual(t1, t2);
  assert.equal(isValidPassportToken(t1), true);
  assert.equal(t1.startsWith('ffp_'), true);
  assert.equal(isValidPassportToken('short'), false);
  assert.equal(isValidPassportToken('bad_prefix_' + 'a'.repeat(45)), false);

  const h1 = hashPassportToken(t1);
  assert.equal(isValidPassportTokenHash(h1), true);
  assert.equal(h1, hashPassportToken(t1));
  assert.notEqual(h1, t1);
  assert.equal(isValidPassportTokenHash(t1), false);
});

test('2. Strict allowlist projection strips private data, sanitizes URLs/dates, and enforces caps', () => {
  const rawWithPrivateLeaks = {
    displayName: 'Atif Shadow',
    avatarUrl: 'javascript:alert(1)',
    themeId: 'cyberpunk',
    rankCode: 'A',
    rankTitle: 'Shadow Commander',
    level: 27,
    xp: 4200,
    xpToNextLevel: 5000,
    totalFocusSessions: 120,
    totalFocusMinutes: 3000,
    clearedDungeonsCount: 14,
    completedQuestsCount: 4,
    completedStudyTopicsCount: 38,
    habitConsistencyPct: 86,
    bestStreakDays: 21,
    achievements: Array.from({ length: 55 }, (_, i) => ({
      id: `ach_${i}`,
      title: `Badge ${i}`,
      rarity: 'epic',
      unlocked: true,
      unlockedAtMonth: '2026-12-25',
    })),
    timeline: Array.from({ length: 30 }, (_, i) => ({
      id: `ms_${i}`,
      title: `Gate ${i}`,
      occurredAtMonth: '2026-11-18',
      publishable: true,
    })),
    email: 'private-user@local.invalid',
    uid: 'secret-uid-123',
    finance: { balance: 999999 },
    tasks: [{ title: 'Private therapy appointment' }],
    mistakes: [{ trap: 'Secret mistake' }],
    diary: 'Private journal',
    personalMemory: ['Secret note'],
  } as unknown as Parameters<typeof buildPublicPassportProjection>[0];

  const snapshot = buildPublicPassportProjection(
    rawWithPrivateLeaks,
    DEFAULT_PASSPORT_VISIBILITY,
    '2026-12-25T10:00:00.000Z',
    'owner-published'
  );

  const serialized = JSON.stringify(snapshot);
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.metricTrust, 'owner-published');
  assert.equal(snapshot.avatarUrl, undefined);
  assert.equal(snapshot.themeId, 'cyberpunk');
  assert.equal(snapshot.achievements?.length, 40);
  assert.equal(snapshot.timeline?.length, 20);
  assert.equal(snapshot.achievements?.[0]?.unlockedAtMonth, '2026-12');
  assert.equal(snapshot.timeline?.[0]?.occurredAtMonth, '2026-11');
  assert.equal(serialized.includes('private-user@local.invalid'), false);
  assert.equal(serialized.includes('secret-uid-123'), false);
  assert.equal(serialized.includes('999999'), false);
  assert.equal(serialized.includes('therapy'), false);
  assert.equal(serialized.includes('Private journal'), false);

  const safeHttps = ['https:', '//', 'localhost', '/avatar.png'].join('');
  const unsafeHttp = ['http:', '//', 'localhost', '/avatar.png'].join('');
  assert.equal(safePassportAvatarUrl(safeHttps), safeHttps);
  assert.equal(safePassportAvatarUrl('/assets/avatar.png'), '/assets/avatar.png');
  assert.equal(safePassportAvatarUrl(unsafeHttp), undefined);
  assert.equal(safePassportAvatarUrl('data:image/svg+xml;base64,abc'), undefined);
  assert.equal(safePassportMonth('2026-09-14T12:00:00Z'), '2026-09');
  assert.equal(safePassportMonth('not-a-date'), undefined);
});

test('3. Visibility validation rejects non-objects and malformed booleans', () => {
  assert.equal(validateVisibilityOptions(null), null);
  assert.equal(validateVisibilityOptions('yes'), null);
  assert.equal(validateVisibilityOptions({ ...DEFAULT_PASSPORT_VISIBILITY, displayName: 'yes' }), null);
  const valid = validateVisibilityOptions(DEFAULT_PASSPORT_VISIBILITY);
  assert.deepEqual(valid, DEFAULT_PASSPORT_VISIBILITY);
});

test('4. Public GET returns 200 with no-store/no-referrer headers and 1 Firestore read; non-GET returns 405', async () => {
  const db = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(db);

  const pubRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_a', name: 'Owner A' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Owner A', level: 12, themeId: 'solo_leveling' },
    },
  });
  assert.equal(pubRes.status, 201);
  const token = String(pubRes.body?.token);
  assert.equal(isValidPassportToken(token), true);

  const allStoredJson = JSON.stringify(Array.from(db.store.entries()));
  assert.equal(allStoredJson.includes(token), false);
  assert.equal(allStoredJson.includes(hashPassportToken(token)), true);

  db.resetCounters();
  const getRes = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token}`,
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers['cache-control'], 'no-store');
  assert.equal(getRes.headers['referrer-policy'], 'no-referrer');
  assert.equal(db.reads, 1);
  assert.equal(db.writes, 0);
  assert.equal((getRes.body?.snapshot as { displayName?: string })?.displayName, 'Owner A');

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const res = await invokeRouter(publicRouter, {
      method,
      url: `/public/achievement-passport/${token}`,
    });
    assert.equal(res.status, 405);
    assert.equal(res.headers['allow'], 'GET');
  }
});

test('5. Public GET returns generic 404 for invalid, unknown, and revoked tokens', async () => {
  const db = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(db);

  const malformed = await invokeRouter(publicRouter, {
    method: 'GET',
    url: '/public/achievement-passport/not_valid',
  });
  const unknown = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${createPassportToken()}`,
  });

  const pubRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_a' },
    body: { visibility: DEFAULT_PASSPORT_VISIBILITY, source: { displayName: 'Owner A' } },
  });
  const token = String(pubRes.body?.token);

  await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/revoke',
    auth: { userId: 'uid_owner_a' },
  });

  const revoked = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token}`,
  });

  assert.equal(malformed.status, 404);
  assert.equal(unknown.status, 404);
  assert.equal(revoked.status, 404);
  assert.deepEqual(malformed.body, unknown.body);
  assert.deepEqual(unknown.body, revoked.body);
});

test('6. Owner endpoints reject unauthenticated and guest users with 401', async () => {
  const db = new InMemoryPassportFirestore();
  const { ownerRouter } = createTestRouters(db);

  for (const endpoint of [
    '/achievement-passport/publish',
    '/achievement-passport/update',
    '/achievement-passport/rotate',
    '/achievement-passport/revoke',
  ]) {
    const unauth = await invokeRouter(ownerRouter, {
      method: 'POST',
      url: endpoint,
      body: { visibility: DEFAULT_PASSPORT_VISIBILITY },
    });
    assert.equal(unauth.status, 401);

    const guestFlag = await invokeRouter(ownerRouter, {
      method: 'POST',
      url: endpoint,
      auth: { userId: 'uid_guest_1', isGuest: true },
      body: { visibility: DEFAULT_PASSPORT_VISIBILITY },
    });
    assert.equal(guestFlag.status, 401);

    const guestPrefix = await invokeRouter(ownerRouter, {
      method: 'POST',
      url: endpoint,
      auth: { userId: 'usr_guest_abc' },
      body: { visibility: DEFAULT_PASSPORT_VISIBILITY },
    });
    assert.equal(guestPrefix.status, 401);
  }
});

test('7. Lifecycle: publish -> update (same QR) -> rotate (invalidates old QR) -> revoke (idempotent)', async () => {
  const db = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(db);

  const pubRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_a' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Atif v1', level: 5 },
    },
  });
  assert.equal(pubRes.status, 201);
  const token1 = String(pubRes.body?.token);

  const updRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/update',
    auth: { userId: 'uid_owner_a' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Atif v2', level: 9 },
    },
  });
  assert.equal(updRes.status, 200);
  const afterUpdate = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token1}`,
  });
  assert.equal(afterUpdate.status, 200);
  assert.equal((afterUpdate.body?.snapshot as { displayName?: string })?.displayName, 'Atif v2');
  assert.equal((afterUpdate.body?.snapshot as { level?: number })?.level, 9);

  const rotRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/rotate',
    auth: { userId: 'uid_owner_a' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Atif v3', level: 10 },
    },
  });
  assert.equal(rotRes.status, 201);
  const token2 = String(rotRes.body?.token);
  assert.notEqual(token1, token2);

  const oldTokenCheck = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token1}`,
  });
  assert.equal(oldTokenCheck.status, 404);

  const newTokenCheck = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token2}`,
  });
  assert.equal(newTokenCheck.status, 200);
  assert.equal((newTokenCheck.body?.snapshot as { displayName?: string })?.displayName, 'Atif v3');

  const rev1 = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/revoke',
    auth: { userId: 'uid_owner_a' },
  });
  const rev2 = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/revoke',
    auth: { userId: 'uid_owner_a' },
  });
  assert.equal(rev1.status, 200);
  assert.equal(rev2.status, 200);

  const afterRevoke = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${token2}`,
  });
  assert.equal(afterRevoke.status, 404);
});

test('8. Cross-owner isolation: Owner A cannot modify or revoke Owner B passport', async () => {
  const db = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(db);

  const pubB = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_b' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Owner B', level: 22 },
    },
  });
  assert.equal(pubB.status, 201);
  const tokenB = String(pubB.body?.token);

  await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_a' },
    body: {
      visibility: DEFAULT_PASSPORT_VISIBILITY,
      source: { displayName: 'Owner A', level: 3 },
    },
  });
  await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/revoke',
    auth: { userId: 'uid_owner_a' },
  });

  const checkB = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${tokenB}`,
  });
  assert.equal(checkB.status, 200);
  assert.equal((checkB.body?.snapshot as { displayName?: string })?.displayName, 'Owner B');
});

test('9. Fail-closed 503 when Admin Firestore storage is unavailable', async () => {
  const db = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(db, false);

  const pubRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_owner_a' },
    body: { visibility: DEFAULT_PASSPORT_VISIBILITY, source: { displayName: 'Owner A' } },
  });
  assert.equal(pubRes.status, 503);

  const getRes = await invokeRouter(publicRouter, {
    method: 'GET',
    url: `/public/achievement-passport/${createPassportToken()}`,
  });
  assert.equal(getRes.status, 503);
});

test('10. Static architecture checks: standalone public route, reduced motion, zero listeners, router mount order', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const appSource = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const publicViewSource = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/PublicAchievementPassportView.tsx'),
    'utf8'
  );
  const ownerCardSource = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportQrCard.tsx'),
    'utf8'
  );
  const routesIndexSource = fs.readFileSync(
    path.join(repoRoot, 'server/routes/index.ts'),
    'utf8'
  );

  const passportIdx = appSource.indexOf('publicPassportToken');
  const configErrIdx = appSource.indexOf('if (configurationError)');
  const appProviderIdx = appSource.indexOf('<AppProvider>');
  assert.ok(passportIdx > 0 && passportIdx < configErrIdx && configErrIdx < appProviderIdx);

  assert.ok(publicViewSource.includes('useReducedMotion'));
  assert.ok(publicViewSource.includes('Owner-published FocusFlow snapshot'));
  assert.equal(publicViewSource.includes('AppContext'), false);
  assert.equal(publicViewSource.includes('firestoreService'), false);

  assert.ok(ownerCardSource.includes("from 'qrcode'"));
  assert.ok(ownerCardSource.includes('Sharing Off'));
  assert.equal(ownerCardSource.includes('onSnapshot'), false);
  assert.equal(ownerCardSource.includes('firestoreService'), false);

  const moduleViewSource = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  const appContextSource = fs.readFileSync(
    path.join(repoRoot, 'src/context/AppContext.tsx'),
    'utf8'
  );
  const sidebarSource = fs.readFileSync(
    path.join(repoRoot, 'src/components/layout/Sidebar.tsx'),
    'utf8'
  );

  assert.ok(moduleViewSource.includes('useReducedMotion'));
  assert.ok(moduleViewSource.includes('Owner-published FocusFlow snapshot'));
  assert.equal(moduleViewSource.includes('onSnapshot'), false);
  assert.equal(moduleViewSource.includes('firestoreService'), false);
  assert.ok(appContextSource.includes("'achievement_passport'"));
  assert.ok(sidebarSource.includes("id: 'achievement_passport'"));
  assert.ok(appSource.includes("currentTab === 'achievement_passport'"));

  const pubMountIdx = routesIndexSource.indexOf('apiRouter.use(achievementPassportPublicRouter)');
  const reqCtxIdx = routesIndexSource.indexOf('apiRouter.use(requireUserContext)');
  const ownMountIdx = routesIndexSource.indexOf('apiRouter.use(achievementPassportOwnerRouter)');
  assert.ok(pubMountIdx > 0 && pubMountIdx < reqCtxIdx && reqCtxIdx < ownMountIdx);
});
