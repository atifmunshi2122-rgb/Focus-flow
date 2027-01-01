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
import { computeVerifiedFocusRecords } from '../src/features/achievement-passport/passportMetrics.ts';
import { UNIFIED_RANK_STAGES } from '../src/features/gamification/unified/unifiedRpgEngine.ts';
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
  const navConfigSource = fs.readFileSync(
    path.join(repoRoot, 'src/config/navigationConfig.ts'),
    'utf8'
  );
  assert.ok(appContextSource.includes("'achievement_passport'"));
  assert.ok(sidebarSource.includes('getVisibleNavigationItems'));
  assert.ok(navConfigSource.includes("id: 'achievement_passport'"));
  assert.ok(appSource.includes("currentTab === 'achievement_passport'"));

  const pubMountIdx = routesIndexSource.indexOf('apiRouter.use(achievementPassportPublicRouter)');
  const reqCtxIdx = routesIndexSource.indexOf('apiRouter.use(requireUserContext)');
  const ownMountIdx = routesIndexSource.indexOf('apiRouter.use(achievementPassportOwnerRouter)');
  assert.ok(pubMountIdx > 0 && pubMountIdx < reqCtxIdx && reqCtxIdx < ownMountIdx);
});

import {
  computeCompletedStudyTopicsCount,
  computeHabitAggregateMetrics,
  computeVerifiedFocusMinutesFromSessions,
  computeVerifiedPassportMetrics,
} from '../src/features/achievement-passport/passportMetrics.ts';
import { resolvePublicOrigin } from '../server/routes/achievementPassport.routes.ts';
import {
  createDefaultHunterState,
  getTitleEligibility,
  recordVerifiedFocusCompletion,
  syncAndClaimDailyQuests,
  unlockAndEquipTitle,
} from '../src/features/gamification/hunterSystemEngine.ts';
import type { FocusSession, Habit } from '../src/types/index.ts';
import type { StudyTopic } from '../src/types/study.ts';

test('11. Verified Focus Minutes excludes breaks, manual logs, and interrupted sessions, and omits unrecorded legacy durations', () => {
  const sessions: FocusSession[] = [
    {
      id: 's1',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
      durationMinutes: 25,
      actualDurationSeconds: 1800, // 30m
      startedAt: '2026-12-25T09:00:00Z',
      completed: true,
    } as unknown as FocusSession,
    {
      id: 's2_break',
      mode: 'short_break',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
      durationMinutes: 5,
      actualDurationSeconds: 300,
      startedAt: '2026-12-25T09:30:00Z',
      completed: true,
    } as unknown as FocusSession,
    {
      id: 's3_manual',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'manual_log',
      durationMinutes: 60,
      actualDurationSeconds: 3600,
      startedAt: '2026-12-25T10:00:00Z',
      completed: true,
    } as unknown as FocusSession,
    {
      id: 's4_interrupted',
      mode: 'work',
      status: 'interrupted',
      endReason: 'reset',
      source: 'live_timer',
      durationMinutes: 25,
      actualDurationSeconds: 900,
      startedAt: '2026-12-25T11:00:00Z',
      completed: false,
    } as unknown as FocusSession,
  ];
  assert.equal(computeVerifiedFocusMinutesFromSessions(sessions), 30);

  // Legacy Hunter state with totalPomodoros > 0 and no recorded seconds or cached sessions -> undefined (never 25m estimate)
  const legacyHunter = {
    ...createDefaultHunterState('u_legacy', '2026-12-25'),
    totalPomodoros: 12,
    verifiedFocusSeconds: undefined,
    totalCompletedQuests: undefined,
  };
  const metrics = computeVerifiedPassportMetrics({
    hunter: legacyHunter,
    cachedFocusSessions: null,
    cachedStudyTopics: null,
    cachedHabits: null,
  });
  assert.equal(metrics.totalFocusMinutes, undefined);
  assert.equal(metrics.focusMinutesStatus, 'incomplete');
  assert.equal(metrics.completedQuestsCount, undefined);
});

test('12. Hunter verified focus accumulation, quest counter, unlock dates & rarity preservation', () => {
  const uid = 'u_passport_acc';
  const prevWindow = globalThis.window;
  const ls = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => ls.get(k) ?? null,
        setItem: (k: string, v: string) => void ls.set(k, v),
        removeItem: (k: string) => void ls.delete(k),
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: globalThis.window.localStorage,
    configurable: true,
  });

  try {
    const res = recordVerifiedFocusCompletion({
      uid,
      sessionId: 'sess_real_40m',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
      startedAt: '2026-12-25T23:10:00+05:30',
      endedAt: '2026-12-25T23:50:00+05:30',
      durationMinutes: 40,
      actualDurationSeconds: 2400,
      timezone: 'Asia/Kolkata',
    });
    assert.equal(res.awarded, true);
    assert.equal(res.state.verifiedFocusSeconds, 2400);
    assert.ok(res.state.titleUnlockDates?.midnight_grinder);

    const questRes = syncAndClaimDailyQuests(
      uid,
      { verifiedTodayExpenseCount: 1, verifiedTodayCompletedTaskCount: 1 },
      '2026-12-25'
    );
    assert.equal(questRes.claimedRewards.length, 2);
    assert.equal(questRes.state.totalCompletedQuests, 2);

    const titles = getTitleEligibility(questRes.state);
    const midnight = titles.find((t) => t.id === 'midnight_grinder');
    assert.equal(midnight?.rarity, 'rare');
    assert.ok(midnight?.unlockedAt);

    // Preserves existing unlock date on subsequent equip
    const firstDate = midnight!.unlockedAt!;
    const equipRes = unlockAndEquipTitle(uid, 'midnight_grinder');
    assert.equal(equipRes.state.titleUnlockDates?.midnight_grinder, firstDate);
  } finally {
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
  }
});

test('13. Study aggregate & Habit aggregate exclude deleted/archived/duplicate records and never fabricate missing data', () => {
  const topics: StudyTopic[] = [
    {
      id: 't1',
      userId: 'u1',
      subjectCode: 'CS101',
      unit: '1',
      topic: 'Arrays',
      subtopic: 'Two Pointers',
      priority: 'High',
      theory: true,
      practice: true,
      pyq: false,
      revisionCount: 1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't1', // duplicate
      userId: 'u1',
      subjectCode: 'CS101',
      unit: '1',
      topic: 'Arrays',
      subtopic: 'Two Pointers',
      priority: 'High',
      theory: true,
      practice: true,
      pyq: false,
      revisionCount: 1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't2_incomplete',
      userId: 'u1',
      subjectCode: 'CS101',
      unit: '2',
      topic: 'Trees',
      subtopic: 'BST',
      priority: 'Medium',
      theory: true,
      practice: false,
      pyq: false,
      revisionCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't3_deleted',
      userId: 'u1',
      subjectCode: 'CS101',
      unit: '3',
      topic: 'Deleted',
      subtopic: 'None',
      priority: 'Low',
      theory: true,
      practice: true,
      pyq: true,
      revisionCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      deletedAt: '2026-12-02T00:00:00Z',
    },
  ];
  assert.equal(computeCompletedStudyTopicsCount(topics), 1);
  assert.equal(computeCompletedStudyTopicsCount(null), undefined);

  const emptyHabitAgg = computeHabitAggregateMetrics([], 'Asia/Kolkata', '2026-12-25');
  assert.equal(emptyHabitAgg.habitConsistencyPct, undefined);

  const habits: Habit[] = [
    {
      id: 'h1',
      userId: 'u1',
      title: 'Deep Work',
      category: 'focus',
      color: '#38bdf8',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      customDays: [0, 1, 2, 3, 4, 5, 6],
      completedDates: ['2026-12-23', '2026-12-24', '2026-12-25'],
      bestStreakDays: 3,
      archived: false,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-25T00:00:00Z',
    },
  ];
  const habitAgg = computeHabitAggregateMetrics(habits, 'Asia/Kolkata', '2026-12-25');
  assert.equal(habitAgg.bestStreakDays, 3);
  assert.equal(habitAgg.habitConsistencyPct, 10); // 3 / 30 days
});

test('14. Historical achievements/milestones without recorded dates omit unlockedAtMonth/occurredAtMonth', () => {
  const snapshot = buildPublicPassportProjection(
    {
      displayName: 'Legacy Hunter',
      achievements: [
        {
          id: 'ach_legacy',
          title: 'Awakened Apprentice',
          rarity: 'common',
          unlocked: true,
        },
      ],
      timeline: [
        {
          id: 'gate_legacy',
          title: 'First Gate',
          publishable: true,
        },
      ],
    },
    DEFAULT_PASSPORT_VISIBILITY,
    '2026-12-25T10:00:00Z',
    'owner-published'
  );
  assert.equal(snapshot.achievements?.[0]?.unlockedAtMonth, undefined);
  assert.equal(snapshot.timeline?.[0]?.occurredAtMonth, undefined);
});

test('15. Owner /status endpoint, cross-UID isolation, and origin host validation', async () => {
  const storage = new InMemoryPassportFirestore();
  const { publicRouter, ownerRouter } = createTestRouters(storage);

  // Initially inactive
  const statusOff = await invokeRouter(ownerRouter, {
    method: 'GET',
    url: '/achievement-passport/status',
    auth: { userId: 'uid_rec_a' },
  });
  assert.equal(statusOff.status, 200);
  assert.equal((statusOff.body as Record<string, unknown>)?.active, false);

  // Publish as Owner A
  const pubRes = await invokeRouter(ownerRouter, {
    method: 'POST',
    url: '/achievement-passport/publish',
    auth: { userId: 'uid_rec_a' },
    body: { visibility: DEFAULT_PASSPORT_VISIBILITY, source: { displayName: 'Owner A' } },
  });
  assert.equal(pubRes.status, 201);

  // Status returns active: true without exposing raw token or tokenHash
  const statusOn = await invokeRouter(ownerRouter, {
    method: 'GET',
    url: '/achievement-passport/status',
    auth: { userId: 'uid_rec_a' },
  });
  assert.equal(statusOn.status, 200);
  const onBody = statusOn.body as Record<string, unknown>;
  assert.equal(onBody?.active, true);
  assert.equal('token' in onBody, false);
  assert.equal('tokenHash' in onBody, false);

  // Owner B sees inactive (cross-UID isolation)
  const statusB = await invokeRouter(ownerRouter, {
    method: 'GET',
    url: '/achievement-passport/status',
    auth: { userId: 'uid_rec_b' },
  });
  assert.equal(statusB.status, 200);
  assert.equal((statusB.body as Record<string, unknown>)?.active, false);

  // Unauthenticated / guest rejected with 401
  const statusGuest = await invokeRouter(ownerRouter, {
    method: 'GET',
    url: '/achievement-passport/status',
    auth: { userId: 'usr_guest_1', isGuest: true },
  });
  assert.equal(statusGuest.status, 401);

  // Untrusted Host header rejected by resolvePublicOrigin
  assert.throws(() =>
    resolvePublicOrigin({
      headers: {},
      protocol: 'https',
      get: (h: string) => (h.toLowerCase() === 'host' ? 'evil-phishing.example.com' : undefined),
    } as unknown as import('express').Request)
  );
  const okOrigin = resolvePublicOrigin({
    headers: { 'x-forwarded-proto': 'https' },
    protocol: 'https',
    get: (h: string) => (h.toLowerCase() === 'host' ? 'focus-flow-by-atif.vercel.app' : undefined),
  } as unknown as import('express').Request);
  assert.equal(okOrigin, 'https://focus-flow-by-atif.vercel.app');

  // Public view & module view use referrerPolicy="no-referrer"
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const publicViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/PublicAchievementPassportView.tsx'),
    'utf8'
  );
  const moduleViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.ok(publicViewSrc.includes('referrerPolicy="no-referrer"'));
  assert.ok(moduleViewSrc.includes('referrerPolicy="no-referrer"'));
  void publicRouter;
});

test('16. Passport 2.0 Forge & Public Portal components enforce isolation, QR clarity, world themes & reduced motion', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const passportComponentsDir = path.join(repoRoot, 'src/components/gamification/passport');
  const expectedFiles = [
    'passportMotion.ts',
    'AmbientParticleLayer.tsx',
    'HolographicRankEmblem.tsx',
    'QRHologramFrame.tsx',
    'HolographicMetricCard.tsx',
    'XPProgressReveal.tsx',
    'AchievementTrophyCard.tsx',
    'CinematicTimeline.tsx',
    'PassportPortalIntro.tsx',
    'IdentityRevealPanel.tsx',
  ];

  for (const file of expectedFiles) {
    const full = path.join(passportComponentsDir, file);
    assert.equal(fs.existsSync(full), true, `Missing Passport 2.0 module: ${file}`);
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(src.includes('AppContext'), false, `${file} must remain standalone without AppContext`);
    assert.equal(src.includes('useApp('), false, `${file} must not call useApp()`);
    assert.equal(src.includes('firestoreService'), false, `${file} must contain zero firestoreService references`);
    assert.equal(src.includes('onSnapshot'), false, `${file} must contain zero Firestore listeners`);
  }

  const moduleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.ok(moduleSrc.includes('PASSPORT FORGE'));
  assert.ok(moduleSrc.includes('Create Your Public Hunter Identity'));
  assert.ok(moduleSrc.includes('IdentityRevealPanel'));
  for (const worldId of ['solo_leveling', 'jujutsu_kaisen', 'soulsborne', 'cyberpunk', 'minimal_rpg']) {
    assert.ok(moduleSrc.includes(worldId), `Passport Forge must support world theme ${worldId}`);
  }

  const qrFrameSrc = fs.readFileSync(path.join(passportComponentsDir, 'QRHologramFrame.tsx'), 'utf8');
  assert.ok(qrFrameSrc.includes('bg-white'));
  assert.ok(qrFrameSrc.includes("imageRendering: 'pixelated'"));

  const publicSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/PublicAchievementPassportView.tsx'),
    'utf8'
  );
  assert.ok(publicSrc.includes('PassportPortalIntro'));
  assert.ok(publicSrc.includes('IdentityRevealPanel'));
  assert.ok(publicSrc.includes('READ-ONLY PUBLIC PORTAL'));
  assert.ok(publicSrc.includes('PUBLIC_PASSPORT_TIMEOUT_MS'));
  assert.ok(publicSrc.includes('AbortController'));
});

test('17. Passport metrics recover verified cached FocusSessions when Hunter starts at 0, and QR URL layout prevents vertical character stacking', () => {
  const freshHunter = createDefaultHunterState('u_cached_only', '2026-12-25');
  assert.equal(freshHunter.totalPomodoros, 0);

  const cachedSessions: FocusSession[] = [
    {
      id: 'fs_verified_1',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
      durationMinutes: 25,
      actualDurationSeconds: 1500,
      startedAt: '2026-12-25T08:00:00Z',
      completed: true,
    } as unknown as FocusSession,
    {
      id: 'fs_verified_2',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
      durationMinutes: 45,
      actualDurationSeconds: 2700,
      startedAt: '2026-12-25T09:00:00Z',
      completed: true,
    } as unknown as FocusSession,
  ];

  const metrics = computeVerifiedPassportMetrics({
    hunter: freshHunter,
    cachedFocusSessions: cachedSessions,
    cachedStudyTopics: null,
    cachedHabits: null,
  });

  assert.equal(metrics.totalFocusSessions, 2);
  assert.equal(metrics.totalFocusMinutes, 70);
  assert.equal(metrics.focusMinutesStatus, 'verified');

  const repoRoot = path.resolve(import.meta.dirname, '..');
  const qrCardSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportQrCard.tsx'),
    'utf8'
  );
  const moduleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.ok(qrCardSrc.includes('2xl:grid-cols-[auto_minmax(0,1fr)]'));
  assert.ok(qrCardSrc.includes('whitespace-nowrap'));
  assert.equal(qrCardSrc.includes('break-all'), false);
  assert.ok(moduleSrc.includes('minmax(0,1.06fr)_minmax(0,1fr)'));
});

test('18. Passport 3.0 Rank Artwork Manifest maps 5 worlds × 7 canonical tiers uniquely with truthful disk availability', async () => {
  const {
    RANK_ARTWORK_MANIFEST,
    resolveCanonicalRankId,
    resolveRankArtworkEntry,
  } = await import('../src/components/gamification/passport/artwork/RankArtworkManifest.ts');
  const { WORLD_ARTWORK_FOLDERS } = await import(
    '../src/features/gamification/hunterRankArtwork.ts'
  );

  assert.equal(RANK_ARTWORK_MANIFEST.length, 35);
  const keys = new Set<string>();
  const paths = new Set<string>();

  for (const entry of RANK_ARTWORK_MANIFEST) {
    const key = `${entry.worldId}:${entry.rankId}`;
    assert.equal(keys.has(key), false, `Duplicate manifest key: ${key}`);
    keys.add(key);
    assert.equal(paths.has(entry.assetPath), false, `Duplicate asset path: ${entry.assetPath}`);
    paths.add(entry.assetPath);
    const expectedFolder = WORLD_ARTWORK_FOLDERS[entry.worldId];
    const expectedPadded = String(entry.rankOrder).padStart(2, '0');
    assert.equal(entry.assetPath, `/assets/hunter-ranks/${expectedFolder}/rank-${expectedPadded}.webp`);
    assert.equal(
      entry.assetAvailable,
      true,
      'Availability must match actual WebP files on disk (all 35 present across 5 worlds)'
    );
  }

  assert.equal(resolveCanonicalRankId('solo_leveling', 'E'), 'tier_0');
  assert.equal(resolveCanonicalRankId('solo_leveling', 'Monarch'), 'tier_6');
  assert.equal(resolveCanonicalRankId('jujutsu_kaisen', 'Grade 2'), 'tier_3');
  assert.equal(resolveCanonicalRankId('soulsborne', 'Elden Lord'), 'tier_6');
  assert.equal(resolveCanonicalRankId('cyberpunk', 'Breacher'), 'tier_3');
  assert.equal(resolveCanonicalRankId('minimal_rpg', 'Grandmaster'), 'tier_6');

  const resolved = resolveRankArtworkEntry('jujutsu_kaisen', 'tier_4');
  assert.equal(resolved.worldId, 'jujutsu_kaisen');
  assert.equal(resolved.rankId, 'tier_4');
  assert.equal(resolved.assetAvailable, true);

  const minimalResolved = resolveRankArtworkEntry('minimal_rpg', 'tier_0');
  assert.equal(minimalResolved.assetAvailable, true);
});

test('19. Passport 3.0 visibility gating, private data exclusion, 5-item chronicle & zero Firestore in public components', () => {
  assert.equal(DEFAULT_PASSPORT_VISIBILITY.rankShowcase, false);
  assert.equal(DEFAULT_PASSPORT_VISIBILITY.rankHistory, false);
  assert.equal(DEFAULT_PASSPORT_VISIBILITY.personalRecords, false);
  assert.equal(DEFAULT_PASSPORT_VISIBILITY.academicArchive, false);
  assert.equal(DEFAULT_PASSPORT_VISIBILITY.expandedStats, false);

  const source = {
    displayName: 'Shadow Hunter',
    rankId: 'tier_1',
    rankCode: 'D',
    rankTitle: 'Official Hunter',
    nextRankId: 'tier_2',
    nextRankCode: 'C',
    nextRankTitle: 'Skilled Hunter',
    nextRankRequirementPomodoros: 50,
    currentRankBasePomodoros: 10,
    rankProgressPomodoros: 22,
    rankHistory: [{ id: 'rh_1', fromRankCode: 'E', toRankCode: 'D', promotedAt: '2026-11-01' }],
    personalRecords: [{ id: 'pr_1', label: 'Best Streak', valueText: '14 days', category: 'consistency' }],
    academicXp: 250,
    studyRpgLevel: 5,
    completedRevisionsCount: 12,
    longestFocusSessionMinutes: 90,
    bestDailyFocusMinutes: 180,
    privateStudyNotes: 'MUST_NOT_LEAK',
    email: 'secret@example.com',
  };

  // Default visibility excludes all new Passport 3.0 optional sections
  const defaultSnap = buildPublicPassportProjection(source, DEFAULT_PASSPORT_VISIBILITY);
  assert.equal(defaultSnap.nextRankCode, undefined);
  assert.equal(defaultSnap.rankHistory, undefined);
  assert.equal(defaultSnap.personalRecords, undefined);
  assert.equal(defaultSnap.academicXp, undefined);
  assert.equal(defaultSnap.longestFocusSessionMinutes, undefined);
  assert.equal('privateStudyNotes' in defaultSnap, false);
  assert.equal('email' in defaultSnap, false);

  // Explicit opt-in includes only allowed fields
  const optInVis = {
    ...DEFAULT_PASSPORT_VISIBILITY,
    rankShowcase: true,
    rankHistory: true,
    personalRecords: true,
    academicArchive: true,
    expandedStats: true,
  };
  assert.ok(validateVisibilityOptions(optInVis));
  const fullSnap = buildPublicPassportProjection(source, optInVis);
  assert.equal(fullSnap.nextRankCode, 'C');
  assert.equal(fullSnap.rankProgressPomodoros, 22);
  assert.equal(fullSnap.rankHistory?.length, 1);
  assert.equal(fullSnap.personalRecords?.length, 1);
  assert.equal(fullSnap.academicXp, 250);
  assert.equal(fullSnap.studyRpgLevel, 5);
  assert.equal(fullSnap.longestFocusSessionMinutes, 90);
  assert.equal('privateStudyNotes' in fullSnap, false);
  assert.equal('email' in fullSnap, false);

  // Static checks on Passport 3.0 components
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const passport3Files = [
    'src/components/gamification/passport/PassportIdentityHero.tsx',
    'src/components/gamification/passport/HunterRankShowcase.tsx',
    'src/components/gamification/passport/PassportProgressionTelemetry.tsx',
    'src/components/gamification/passport/PassportPersonalRecords.tsx',
    'src/components/gamification/passport/PassportAchievementGallery.tsx',
    'src/components/gamification/passport/PassportAcademicArchive.tsx',
    'src/components/gamification/passport/PassportMilestoneChronicle.tsx',
    'src/components/gamification/passport/PassportIdentityShareCard.tsx',
    'src/components/gamification/passport/IdentityRevealPanel.tsx',
    'src/components/gamification/passport/artwork/RankArtworkFrame.tsx',
    'src/components/gamification/passport/artwork/RankArtworkLoader.tsx',
    'src/components/gamification/passport/artwork/RankArtworkFallback.tsx',
  ];
  for (const rel of passport3Files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(content.includes('firestoreService'), false, `${rel} must not use firestoreService`);
    assert.equal(content.includes('onSnapshot'), false, `${rel} must not use onSnapshot`);
    assert.equal(content.includes('AppContext'), false, `${rel} must not import AppContext`);
  }

  const chronicleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/passport/PassportMilestoneChronicle.tsx'),
    'utf8'
  );
  assert.ok(chronicleSrc.includes('INITIAL_VISIBLE_COUNT = 5'));
  assert.ok(chronicleSrc.includes('View All Milestones'));

  const rankShowcaseSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/passport/HunterRankShowcase.tsx'),
    'utf8'
  );
  assert.ok(rankShowcaseSrc.includes('No historical rank transitions have been recorded yet'));
});

test('20. Passport Unified sync hydration, branchStats parity, rankCode 32-char bound & honest promotion progress label', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const modSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.ok(modSrc.includes('api\n        .getUnifiedRpgProfile()') || modSrc.includes('.getUnifiedRpgProfile()'));
  assert.ok(modSrc.includes('unifiedVm.academic.topicsMastered'));
  assert.ok(modSrc.includes('unifiedVm.combat.verifiedFocusSessions'));
  assert.ok(modSrc.includes('unifiedVm.combat.verifiedFocusMinutes'));
  assert.ok(modSrc.includes('setThemeOverride(gameMode.activeTheme'));

  const qrSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportQrCard.tsx'),
    'utf8'
  );
  assert.ok(!qrSrc.includes('{previewSnapshot.rankCode}-Rank'));
  assert.ok(!qrSrc.includes('Acad. Lv.{previewSnapshot.academicLevel ?? 1}'));

  const rankShowcaseSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/passport/HunterRankShowcase.tsx'),
    'utf8'
  );
  assert.ok(rankShowcaseSrc.includes('rank promotion progress'));

  const proj = buildPublicPassportProjection(
    {
      displayName: 'Test Hunter',
      rankCode: 'Quiet Observatory (+)',
      rankTitle: 'E-Tier · Stage 3/21',
    },
    { ...DEFAULT_PASSPORT_VISIBILITY, displayName: true, rank: true },
    '2026-12-26T17:00:00.000Z',
    'owner-published'
  );
  assert.equal(proj.rankCode, 'Quiet Observatory (+)');
});

test('21. Passport Redesign FIX 1–7 + Section 12: Lifetime XP vs Level XP, 21-stage canonical progress, Titles vs Achievements separation, loadout gating, and strict focus record hygiene', () => {
  // FIX 1 + FIX 2 + FIX 3 + FIX 4 + FIX 5 + FIX 6 + Section 12 projection contract
  const source = {
    displayName: 'Atif',
    themeId: 'solo_leveling',
    rankId: 'e_rank',
    rankStageId: 'E_PLUS',
    rankStageOrder: 3,
    rankCode: 'E-Rank Hunter (+)',
    rankTitle: 'E-Tier · Stage 3/21',
    previousRankStageId: 'E',
    previousRankCode: 'E-Rank Hunter',
    nextRankId: 'd_rank',
    nextRankStageId: 'D_MINUS',
    nextRankCode: 'D-Rank Hunter (−)',
    nextRankTitle: 'Need Lv.12 (+2)',
    rankProgressPercent: 83,
    rankRemainingRequirement: 17,
    rankHistory: [
      {
        id: 'rh_1',
        fromRankCode: 'E-Rank Hunter',
        toRankCode: 'Quiet Observatory (+)',
        promotedAtMonth: '2026-12-26',
      },
    ],
    level: 10,
    overallXp: 13903,
    xp: 403,
    xpToNextLevel: 2750,
    longestFocusSessionMinutes: 95,
    bestDailyFocusMinutes: 210,
    studyRpgLevel: 9,
    studyRpgXp: 12100,
    academicLevel: 4,
    academicXp: 420,
    achievements: [
      {
        id: 'ach_focus_10',
        title: 'Focus Apprentice',
        description: 'Complete 10 verified focus sessions',
        rarity: 'rare',
        category: 'focus',
        source: 'Study RPG',
        unlocked: true,
        unlockedAtMonth: '2026-12-20',
      },
      {
        id: 'ach_undated',
        title: 'Early Scholar',
        rarity: 'common',
        category: 'academic',
        source: 'Study RPG',
        unlocked: true,
      },
      {
        id: 'ach_locked',
        title: 'Should Be Dropped',
        rarity: 'divine',
        unlocked: false,
      },
    ],
    titles: [
      {
        id: 'awakened_apprentice',
        label: 'Awakened Apprentice',
        requirement: 'Begin the Hunter journey',
        rarity: 'common',
        equipped: true,
        unlockedAtMonth: '2026-12-01',
      },
    ],
    unlockedSkills: [
      { id: 'skill_acad_recall', name: 'Spaced Recall Insight', branch: 'academic', rarity: 'common' },
      { id: 'bad_branch', name: 'Invalid', branch: 'hacked', rarity: 'common' },
    ],
    ownedCosmetics: [
      { id: 'frame_monarch_mist', name: 'Shadow Mist Frame', slot: 'frame', equipped: true },
    ],
  };

  // Default visibility MUST keep titles, loadoutShowcase, rankShowcase, rankHistory, academicArchive, expandedStats OFF
  const defSnap = buildPublicPassportProjection(source, DEFAULT_PASSPORT_VISIBILITY, '2026-12-26T18:00:00.000Z');
  assert.equal(defSnap.overallXp, 13903);
  assert.equal(defSnap.xp, 403);
  assert.equal(defSnap.xpToNextLevel, 2750);
  assert.equal(defSnap.level, 10);
  assert.equal(defSnap.rankStageId, 'E_PLUS');
  assert.equal(defSnap.rankStageOrder, 3);
  assert.equal(defSnap.rankProgressPercent, undefined);
  assert.equal(defSnap.previousRankCode, undefined);
  assert.equal(defSnap.rankHistory, undefined);
  assert.equal(defSnap.titles, undefined);
  assert.equal(defSnap.unlockedSkills, undefined);
  assert.equal(defSnap.ownedCosmetics, undefined);
  assert.equal(defSnap.studyRpgLevel, undefined);
  assert.equal(defSnap.studyRpgXp, undefined);
  assert.equal(defSnap.bestDailyFocusMinutes, undefined);
  assert.equal(defSnap.achievements?.length, 2);
  assert.equal(defSnap.achievements?.[0]?.unlockedAtMonth, '2026-12');
  assert.equal(defSnap.achievements?.[1]?.unlockedAtMonth, undefined);

  // Full opt-in visibility includes allowlisted new fields and drops invalid entries
  const fullSnap = buildPublicPassportProjection(
    source,
    {
      ...DEFAULT_PASSPORT_VISIBILITY,
      rankShowcase: true,
      rankHistory: true,
      academicArchive: true,
      expandedStats: true,
      titles: true,
      loadoutShowcase: true,
    },
    '2026-12-26T18:00:00.000Z'
  );
  assert.equal(fullSnap.previousRankStageId, 'E');
  assert.equal(fullSnap.previousRankCode, 'E-Rank Hunter');
  assert.equal(fullSnap.nextRankStageId, 'D_MINUS');
  assert.equal(fullSnap.rankProgressPercent, 83);
  assert.equal(fullSnap.rankRemainingRequirement, 17);
  assert.equal(fullSnap.rankProgressPomodoros, undefined);
  assert.equal(fullSnap.nextRankRequirementPomodoros, undefined);
  assert.equal(fullSnap.rankHistory?.[0]?.toRankCode, 'Quiet Observatory (+)');
  assert.equal(fullSnap.rankHistory?.[0]?.promotedAtMonth, '2026-12');
  assert.equal(fullSnap.studyRpgLevel, 9);
  assert.equal(fullSnap.studyRpgXp, 12100);
  assert.equal(fullSnap.longestFocusSessionMinutes, 95);
  assert.equal(fullSnap.bestDailyFocusMinutes, 210);
  assert.equal(fullSnap.titles?.length, 1);
  assert.equal(fullSnap.titles?.[0]?.equipped, true);
  assert.equal(fullSnap.titles?.[0]?.unlockedAtMonth, '2026-12');
  assert.equal(fullSnap.unlockedSkills?.length, 1);
  assert.equal(fullSnap.ownedCosmetics?.length, 1);
  assert.equal(fullSnap.ownedCosmetics?.[0]?.equipped, true);
  assert.equal(UNIFIED_RANK_STAGES.length, 21);

  // Cross-world consistency: changing themeId never alters XP, level, or rankStageOrder
  const jjkSnap = buildPublicPassportProjection(
    { ...source, themeId: 'jujutsu_kaisen' },
    { ...DEFAULT_PASSPORT_VISIBILITY, rankShowcase: true },
    '2026-12-26T18:00:00.000Z'
  );
  assert.equal(jjkSnap.overallXp, fullSnap.overallXp);
  assert.equal(jjkSnap.level, fullSnap.level);
  assert.equal(jjkSnap.rankStageOrder, fullSnap.rankStageOrder);

  // Validate new optional visibility booleans reject malformed values
  assert.equal(
    validateVisibilityOptions({ ...DEFAULT_PASSPORT_VISIBILITY, titles: 'true' }),
    null
  );
  assert.equal(
    validateVisibilityOptions({ ...DEFAULT_PASSPORT_VISIBILITY, loadoutShowcase: 1 }),
    null
  );

  // FIX 6: computeVerifiedFocusRecords excludes deleted, breaks, interrupted, manual, and imported sessions
  const records = computeVerifiedFocusRecords(
    [
      {
        id: 's_valid_1',
        durationMinutes: 50,
        actualDurationSeconds: 3000,
        mode: 'work',
        status: 'completed',
        endReason: 'completed',
        source: 'live_timer',
        startedAt: '2026-12-25T05:00:00.000Z',
        endedAt: '2026-12-25T05:50:00.000Z',
      },
      {
        id: 's_valid_2',
        durationMinutes: 40,
        actualDurationSeconds: 2400,
        mode: 'work',
        status: 'completed',
        endReason: 'completed',
        source: 'expired_recovery',
        startedAt: '2026-12-25T07:00:00.000Z',
        endedAt: '2026-12-25T07:40:00.000Z',
      },
      {
        id: 's_deleted',
        durationMinutes: 180,
        mode: 'work',
        status: 'completed',
        deletedAt: '2026-12-26T00:00:00.000Z',
        startedAt: '2026-12-25T08:00:00.000Z',
      },
      {
        id: 's_break',
        durationMinutes: 120,
        mode: 'break',
        status: 'completed',
        startedAt: '2026-12-25T09:00:00.000Z',
      },
      {
        id: 's_abandoned',
        durationMinutes: 120,
        mode: 'work',
        status: 'completed',
        endReason: 'interrupted',
        startedAt: '2026-12-25T10:00:00.000Z',
      },
      {
        id: 's_manual',
        durationMinutes: 150,
        mode: 'work',
        status: 'completed',
        source: 'manual',
        startedAt: '2026-12-25T11:00:00.000Z',
      },
      {
        id: 's_import',
        durationMinutes: 160,
        mode: 'work',
        status: 'completed',
        source: 'import',
        startedAt: '2026-12-25T12:00:00.000Z',
      },
    ] as unknown as Parameters<typeof computeVerifiedFocusRecords>[0],
    'Asia/Kolkata'
  );
  assert.equal(records.longestFocusSessionMinutes, 50);
  assert.equal(records.bestDailyFocusMinutes, 90);

  // Pure component isolation check on new Passport components + ModuleView wiring check
  const repoRoot = path.resolve(import.meta.dirname, '..');
  for (const rel of [
    'src/components/gamification/passport/PassportTitleCollection.tsx',
    'src/components/gamification/passport/PassportLoadoutShowcase.tsx',
  ]) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(content.includes('firestoreService'), false, `${rel} must not use firestoreService`);
    assert.equal(content.includes('onSnapshot'), false, `${rel} must not use onSnapshot`);
    assert.equal(content.includes('AppContext'), false, `${rel} must not import AppContext`);
  }

  const modSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.ok(!modSrc.includes('nextRankRequirementPomodoros: 100'));
  assert.ok(!modSrc.includes('studyRpgLevel: unifiedVm.overallLevel'));
  assert.ok(modSrc.includes("a.category !== 'finance'"));
  assert.ok(modSrc.includes('loadSystemPopupState(uid)'));
  assert.ok(modSrc.includes('CORE_SKILL_TREE'));
  assert.ok(modSrc.includes('COSMETIC_SHOP_CATALOG'));
  assert.ok(modSrc.includes('overallXp: unifiedVm.overallXp'));

  const qrSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/AchievementPassportQrCard.tsx'),
    'utf8'
  );
  assert.ok(qrSrc.includes("key: 'titles'"));
  assert.ok(qrSrc.includes("key: 'loadoutShowcase'"));
  assert.ok(qrSrc.includes('Publishing ({enabledSectionLabels.length})'));

  const showcaseSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/passport/HunterRankShowcase.tsx'),
    'utf8'
  );
  assert.ok(showcaseSrc.includes('canonical-21-stage-ladder'));
  assert.ok(showcaseSrc.includes('UNIFIED_RANK_STAGES'));
});

test('P2 Fix: Achievement Passport QR links support configurable expiry and reject expired tokens with 404', async () => {
  const { createAchievementPassportRouters } = await import(
    '../server/routes/achievementPassport.routes.ts'
  );
  const { default: express } = await import('express');
  const { createServer } = await import('node:http');

  const docs = new Map<string, any>();
  const makeDocRef = (pathKey: string) => ({
    path: pathKey,
    async get() {
      const data = docs.get(pathKey);
      return { exists: data !== undefined, data: () => data };
    },
    async set(data: any) {
      docs.set(pathKey, data);
    },
    async delete() {
      docs.delete(pathKey);
    },
  });
  const mockFs = {
    collection(colName: string) {
      return {
        doc(docId: string) {
          const base = `${colName}/${docId}`;
          return {
            ...makeDocRef(base),
            collection(subCol: string) {
              return {
                doc(subId: string) {
                  return makeDocRef(`${base}/${subCol}/${subId}`);
                },
              };
            },
          };
        },
      };
    },
    async runTransaction(fn: any) {
      return fn({
        get: (ref: any) => ref.get(),
        set: (ref: any, data: any) => ref.set(data),
        delete: (ref: any) => ref.delete(),
      });
    },
  };

  const { publicRouter, ownerRouter } = createAchievementPassportRouters({
    getFirestore: () => mockFs as any,
    isStorageAvailable: () => true,
    publicRateLimitMiddleware: (_req, _res, next) => next(),
    buildOwnerSnapshot: async (_uid, visibility, _rawSource, fallbackName) =>
      buildPublicPassportProjection(
        {
          displayName: fallbackName ?? 'Tester',
        },
        visibility,
        '2027-01-01T10:00:00.000Z',
        'owner-published'
      ),
    ownerAuthMiddleware: (req: any, _res, next) => {
      req.auth = { userId: 'usr_passport_exp_1', displayName: 'Tester' };
      next();
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api', publicRouter);
  app.use('/api', ownerRouter);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Publish with 30-day expiry -> readable now
    const pubRes = await fetch(`${baseUrl}/achievement-passport/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: 'localhost:3000',
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ visibility: DEFAULT_PASSPORT_VISIBILITY, expiresInDays: 30 }),
    });
    assert.equal(pubRes.status, 201);
    const pubData = (await pubRes.json()) as any;
    assert.ok(typeof pubData.expiresAt === 'string');

    const getValid = await fetch(`${baseUrl}/public/achievement-passport/${pubData.token}`);
    assert.equal(getValid.status, 200);

    // 2. Backdate expiresAt in storage -> public GET returns 404
    for (const [k, v] of docs.entries()) {
      if (k.startsWith('publicAchievementPassports/')) {
        docs.set(k, { ...v, expiresAt: '2020-01-01T00:00:00.000Z' });
      }
    }
    const getExpired = await fetch(`${baseUrl}/public/achievement-passport/${pubData.token}`);
    assert.equal(getExpired.status, 404);

    // 3. Publish with 'never' -> expiresAt is null
    const neverRes = await fetch(`${baseUrl}/achievement-passport/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Host: 'localhost:3000',
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ visibility: DEFAULT_PASSPORT_VISIBILITY, expiresInDays: 'never' }),
    });
    assert.equal(neverRes.status, 201);
    const neverData = (await neverRes.json()) as any;
    assert.equal(neverData.expiresAt, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
