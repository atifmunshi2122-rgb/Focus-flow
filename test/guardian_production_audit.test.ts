import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { resetFirebaseAdminForTests } from '../server/firebaseAdmin.ts';
import {
  createFirestoreGuardianRepository,
  createMemoryScreenshotObjectStore,
  formatDateInTimezone,
} from '../server/guardianFirestoreRepo.ts';
import { cronGuardianCleanupRouter } from '../server/routes/cronGuardianCleanupRoutes.ts';
import { guardianRouter } from '../server/routes/guardianRoutes.ts';
import {
  approveDevicePairing,
  createDevicePairingSession,
  createFamilyInvitation,
  createGuardianFamily,
  createGuardianMemoryStore,
  createLiveSession,
  getFamilyUsageInsights,
  getGuardianWorkspaceSnapshot,
  getLiveScreenshot,
  getLiveSessionDetails,
  GuardianServiceError,
  hydrateGuardianStoreFromFirestore,
  postLiveSessionSignal,
  recordDeviceHeartbeat,
  respondToFamilyInvitation,
  respondToLiveSession,
  submitLiveScreenshot,
  syncDeviceUsageSummaries,
  type FirestoreLike,
  type GuardianMemoryStore,
} from '../server/guardianService.ts';
import serverlessApp from '../server/serverless.ts';

const OWNER = { uid: 'uid_audit_owner', name: 'Atif', email: 'owner_audit@example.com' };
const CHILD = { uid: 'uid_audit_child', name: 'Aarav', email: 'child_audit@example.com' };

function buildFirestoreSnapshotFromStore(store: GuardianMemoryStore): FirestoreLike {
  const toDocs = <T>(entries: Iterable<[string, T]>) =>
    Array.from(entries).map(([id, data]) => ({
      id,
      data: () => structuredClone(data) as unknown as Record<string, unknown>,
    }));

  const collections: Record<string, Array<{ id: string; data: () => Record<string, unknown> }>> = {
    guardianFamilies: toDocs(store.families.entries()),
    guardianMemberships: toDocs(store.memberships.entries()),
    guardianInvitations: toDocs(store.invitations.entries()),
    guardianPairingSessions: toDocs(store.pairingSessions.entries()),
    guardianDevices: toDocs(store.devices.entries()),
    guardianDeviceUsageDaily: toDocs(store.dailyUsage.entries()),
    guardianLiveSessions: toDocs(store.liveSessions.entries()),
    guardianLiveScreenshots: toDocs(store.screenshots.entries()),
    guardianAuditEvents: store.auditEvents.map((ev) => ({
      id: ev.id,
      data: () => structuredClone(ev) as unknown as Record<string, unknown>,
    })),
  };

  return {
    collection: (name: string) => {
      const docs = collections[name] || [];
      return {
        get: async () => ({ docs }),
        orderBy: (_field: string, dir?: 'asc' | 'desc') => ({
          limit: (n: number) => ({
            get: async () => {
              const sorted = [...docs].sort((a, b) => {
                const aTime = Date.parse(String(a.data().createdAt || ''));
                const bTime = Date.parse(String(b.data().createdAt || ''));
                return dir === 'desc' ? bTime - aTime : aTime - bTime;
              });
              return { docs: sorted.slice(0, n) };
            },
          }),
        }),
      };
    },
  };
}

test('Cold-start / multi-instance hydration preserves families, devices, usage, WebRTC signaling, and valid screenshots', async () => {
  const instanceA = createGuardianMemoryStore();
  const t0 = new Date('2026-12-02T18:00:00Z');

  // 1. Instance A creates family, pairs Android device, syncs usage, creates Live View + Screenshot
  const { family } = await createGuardianFamily(instanceA, OWNER, { name: 'Audit Family', now: t0 });
  const inv = await createFamilyInvitation(instanceA, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now: t0,
  });
  await respondToFamilyInvitation(instanceA, CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });

  const pairing = await createDevicePairingSession(instanceA, OWNER, {
    familyId: family.id,
    deviceNickname: 'Pixel 9 Test',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const approved = await approveDevicePairing(instanceA, CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_audit_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });

  await recordDeviceHeartbeat(instanceA, CHILD, {
    deviceId: approved.device.id,
    deviceSessionSecret: approved.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  await syncDeviceUsageSummaries(instanceA, CHILD, {
    deviceId: approved.device.id,
    deviceSessionSecret: approved.deviceSessionSecret,
    usageAccessStatus: 'granted',
    summaries: [
      {
        dateStr: '2026-12-02',
        timezone: 'Asia/Kolkata',
        totalForegroundMs: 3_600_000,
        apps: [
          {
            packageName: 'com.google.android.youtube',
            appName: 'YouTube',
            category: 'video',
            foregroundMs: 2_400_000,
          },
        ],
      },
    ],
    now: t0,
  });

  const { session: screenSession } = await createLiveSession(instanceA, OWNER, {
    familyId: family.id,
    deviceId: approved.device.id,
    sessionType: 'screen_share',
    now: t0,
  });
  await respondToLiveSession(instanceA, CHILD, {
    sessionId: screenSession.sessionId,
    deviceSessionSecret: approved.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await postLiveSessionSignal(instanceA, OWNER, {
    sessionId: screenSession.sessionId,
    kind: 'offer',
    payload: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n',
    now: t0,
  });

  const { session: shotSession } = await createLiveSession(instanceA, OWNER, {
    familyId: family.id,
    deviceId: approved.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await respondToLiveSession(instanceA, CHILD, {
    sessionId: shotSession.sessionId,
    deviceSessionSecret: approved.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await submitLiveScreenshot(instanceA, CHILD, {
    sessionId: shotSession.sessionId,
    deviceSessionSecret: approved.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    now: t0,
  });

  // 2. Simulate cold-start Instance B hydrating from Firestore
  const instanceB = createGuardianMemoryStore();
  const fakeFirestore = buildFirestoreSnapshotFromStore(instanceA);
  await hydrateGuardianStoreFromFirestore(instanceB, fakeFirestore, t0);

  const workspaceB = getGuardianWorkspaceSnapshot(instanceB, OWNER, t0);
  assert.equal(workspaceB.families.length, 1);
  assert.equal(workspaceB.families[0].devices.length, 1);
  assert.equal(workspaceB.families[0].devices[0].platform, 'android');

  const insightsB = getFamilyUsageInsights(instanceB, OWNER, { familyId: family.id, now: t0 });
  assert.equal(insightsB.todayTotalMs, 3_600_000);
  assert.equal(insightsB.topApps[0].packageName, 'com.google.android.youtube');

  const detailsB = getLiveSessionDetails(instanceB, OWNER, { sessionId: screenSession.sessionId, now: t0 });
  assert.equal(detailsB.session.status, 'connecting');
  assert.ok(detailsB.session.signals.some((s) => s.kind === 'offer' && s.payload.includes('v=0')));

  const shotB = getLiveScreenshot(instanceB, OWNER, shotSession.sessionId, t0);
  assert.equal(shotB.screenshot.mimeType, 'image/png');

  // 3. Expired screenshots must not survive hydration
  const instanceC = createGuardianMemoryStore();
  const afterExpiry = new Date(t0.getTime() + 6 * 60_000);
  await hydrateGuardianStoreFromFirestore(instanceC, fakeFirestore, afterExpiry);
  assert.throws(
    () => getLiveScreenshot(instanceC, OWNER, shotSession.sessionId, afterExpiry),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'SCREENSHOT_NOT_AVAILABLE'
  );
});

test('Serverless Express app mounts all Guardian routes without returning API route not found', async () => {
  const server = serverlessApp.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const routesToCheck: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/guardian/workspace' },
      { method: 'GET', path: '/api/guardian/live-sessions?familyId=gfam_1' },
      { method: 'POST', path: '/api/guardian/live-sessions' },
      { method: 'GET', path: '/api/guardian/live-sessions/gliv_1/screenshot' },
      { method: 'POST', path: '/api/guardian/live-sessions/gliv_1/screenshot' },
      { method: 'GET', path: '/api/guardian/usage?familyId=gfam_1' },
    ];

    for (const route of routesToCheck) {
      const res = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: { 'Content-Type': 'application/json' },
        body: route.method === 'POST' ? JSON.stringify({}) : undefined,
      });
      const body = (await res.json()) as { error?: string; code?: string };
      assert.notEqual(
        body.error,
        'API route not found',
        `Expected ${route.method} ${route.path} to be mounted, got 404 API route not found`
      );
      assert.ok([401, 403].includes(res.status), `Expected 401/403 for unauthenticated ${route.path}, got ${res.status}`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('Live View rejects PWA/browser devices with PLATFORM_MISMATCH', async () => {
  const store = createGuardianMemoryStore();
  const now = new Date('2026-12-02T18:00:00Z');
  const { family } = await createGuardianFamily(store, OWNER, { name: 'PWA Rejection Family', now });
  const pairing = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'm14',
    targetPlatform: 'pwa',
    consentConfirmed: true,
    now,
  });
  const approved = await approveDevicePairing(store, OWNER, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'pwa_m14_01',
    platform: 'pwa',
    osVersion: 'MacIntel',
    consentAccepted: true,
    now,
  });

  await assert.rejects(
    () =>
      createLiveSession(store, OWNER, {
        familyId: family.id,
        deviceId: approved.device.id,
        sessionType: 'screen_share',
        now,
      }),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'UNSUPPORTED_PLATFORM_FOR_LIVE_VIEW'
  );
});

test('Production Firebase fail-closed: missing or invalid credentials return HTTP 503 GUARDIAN_FIREBASE_NOT_CONFIGURED', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSaJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const prevSaKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const prevGac = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const prevEmu = process.env.FIRESTORE_EMULATOR_HOST;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).auth = { userId: OWNER.uid, name: OWNER.name, email: OWNER.email, isGuest: false };
    next();
  });
  app.use('/api', guardianRouter);
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.FIRESTORE_EMULATOR_HOST;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    resetFirebaseAdminForTests();

    // 1. Missing credentials
    const missingRes = await fetch(`${baseUrl}/api/guardian/workspace`);
    const missingBody = (await missingRes.json()) as { code?: string };
    assert.equal(missingRes.status, 503);
    assert.equal(missingBody.code, 'GUARDIAN_FIREBASE_NOT_CONFIGURED');

    // 2. Invalid/malformed credentials
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{"invalid_json": true}';
    process.env.GOOGLE_APPLICATION_CREDENTIALS = '/nonexistent/path/to/creds.json';
    resetFirebaseAdminForTests();

    const invalidRes = await fetch(`${baseUrl}/api/guardian/families`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Should Fail Closed' }),
    });
    const invalidBody = (await invalidRes.json()) as { code?: string };
    assert.equal(invalidRes.status, 503);
    assert.equal(invalidBody.code, 'GUARDIAN_FIREBASE_NOT_CONFIGURED');
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSaJson !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSaJson;
    else delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (prevSaKey !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_KEY = prevSaKey;
    else delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (prevGac !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = prevGac;
    else delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (prevEmu !== undefined) process.env.FIRESTORE_EMULATOR_HOST = prevEmu;
    else delete process.env.FIRESTORE_EMULATOR_HOST;
    resetFirebaseAdminForTests();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('Firestore persistence failure maps to HTTP 503 GUARDIAN_PERSISTENCE_ERROR', async () => {
  const brokenQuery = {
    where: () => brokenQuery,
    get: async () => {
      throw new Error('Simulated Firestore connection timeout');
    },
  };
  const brokenDb = {
    collection: () => brokenQuery,
  } as any;
  const repo = createFirestoreGuardianRepository(brokenDb, createMemoryScreenshotObjectStore());
  await assert.rejects(
    () => repo.getWorkspaceSnapshot(OWNER),
    (err: unknown) =>
      err instanceof GuardianServiceError &&
      err.statusCode === 503 &&
      err.code === 'GUARDIAN_PERSISTENCE_ERROR'
  );
});

test('Route smoke tests: unknown route returns 404 API route not found & authenticated local dev route returns 200', async () => {
  const server = serverlessApp.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unknownRes = await fetch(`${baseUrl}/api/nonexistent-route`);
    const unknownBody = (await unknownRes.json()) as { error?: string };
    assert.equal(unknownRes.status, 404);
    assert.equal(unknownBody.error, 'API route not found');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }

  // Authenticated requests through guardianRouter + 404 catch-all
  const prevNodeEnv = process.env.NODE_ENV;
  const prevVercel = process.env.VERCEL;
  process.env.NODE_ENV = 'test';
  delete process.env.VERCEL;

  const authedApp = express();
  authedApp.use(express.json());
  authedApp.use((req, _res, next) => {
    (req as any).auth = { userId: OWNER.uid, name: OWNER.name, email: OWNER.email, isGuest: false };
    next();
  });
  authedApp.use('/api', guardianRouter);
  authedApp.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });
  const authedServer = authedApp.listen(0);
  await once(authedServer, 'listening');
  const authedPort = (authedServer.address() as AddressInfo).port;
  try {
    const res = await fetch(`http://127.0.0.1:${authedPort}/api/guardian/workspace`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { families: unknown[] };
    assert.ok(Array.isArray(data.families));

    const unknownGuardianRes = await fetch(`http://127.0.0.1:${authedPort}/api/guardian/nonexistent-route`);
    const unknownGuardianBody = (await unknownGuardianRes.json()) as { error?: string };
    assert.equal(unknownGuardianRes.status, 404);
    assert.equal(unknownGuardianBody.error, 'API route not found');
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevVercel !== undefined) process.env.VERCEL = prevVercel;
    await new Promise<void>((resolve, reject) => authedServer.close((err) => (err ? reject(err) : resolve())));
  }
});

test('Timezone date formatting handles Asia/Kolkata, UTC, America/New_York around midnight and invalid timezones', () => {
  // 2026-12-02T20:00:00Z:
  // - Asia/Kolkata (+05:30): 2026-12-03 01:30 -> 2026-12-03
  // - UTC: 2026-12-02 20:00 -> 2026-12-02
  // - America/New_York (-05:00): 2026-12-02 15:00 -> 2026-12-02
  const t1 = new Date('2026-12-02T20:00:00Z');
  assert.equal(formatDateInTimezone(t1, 'Asia/Kolkata'), '2026-12-03');
  assert.equal(formatDateInTimezone(t1, 'UTC'), '2026-12-02');
  assert.equal(formatDateInTimezone(t1, 'America/New_York'), '2026-12-02');

  // 2026-12-03T03:00:00Z:
  // - Asia/Kolkata (+05:30): 2026-12-03 08:30 -> 2026-12-03
  // - UTC: 2026-12-03 03:00 -> 2026-12-03
  // - America/New_York (-05:00): 2026-12-02 22:00 -> 2026-12-02
  const t2 = new Date('2026-12-03T03:00:00Z');
  assert.equal(formatDateInTimezone(t2, 'Asia/Kolkata'), '2026-12-03');
  assert.equal(formatDateInTimezone(t2, 'UTC'), '2026-12-03');
  assert.equal(formatDateInTimezone(t2, 'America/New_York'), '2026-12-02');

  // Invalid / missing timezone safely falls back to UTC
  assert.equal(formatDateInTimezone(t2, 'Invalid/Timezone_XYZ'), '2026-12-03');
  assert.equal(formatDateInTimezone(t2, undefined), '2026-12-03');
});

test('Guardian cleanup cron endpoint requires CRON_SECRET and rejects unauthorized callers', async () => {
  const prevCronSecret = process.env.CRON_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.CRON_SECRET = 'test_guardian_cron_secret_333';
  process.env.NODE_ENV = 'test';

  const app = express();
  app.use('/api', cronGuardianCleanupRouter);
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}/api/cron/guardian-cleanup`;

  try {
    const unauthRes = await fetch(url);
    assert.equal(unauthRes.status, 401);

    const wrongRes = await fetch(url, { headers: { Authorization: 'Bearer wrong_secret' } });
    assert.equal(wrongRes.status, 401);

    const unauthTargetedRes = await fetch(`${url}?sessionId=gliv_target_1`, { method: 'POST' });
    assert.equal(unauthTargetedRes.status, 401);

    const okRes = await fetch(url, { headers: { Authorization: 'Bearer test_guardian_cron_secret_333' } });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { success?: boolean };
    assert.equal(body.success, true);
  } finally {
    if (prevCronSecret !== undefined) process.env.CRON_SECRET = prevCronSecret;
    else delete process.env.CRON_SECRET;
    process.env.NODE_ENV = prevNodeEnv;
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
