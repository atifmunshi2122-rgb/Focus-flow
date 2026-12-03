import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  createFirestoreGuardianRepository,
  createMemoryScreenshotObjectStore,
  type ScreenshotObjectStore,
  type ScreenshotTaskScheduler,
} from '../server/guardianFirestoreRepo.ts';
import { GuardianServiceError } from '../server/guardianService.ts';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skipReason = EMULATOR_HOST ? false : 'FIRESTORE_EMULATOR_HOST not set (run via npm run test:all-rules)';

const OWNER = { uid: 'uid_emu_owner', name: 'Atif', email: 'emu_owner@example.com' };
const CHILD = { uid: 'uid_emu_child', name: 'Aarav', email: 'emu_child@example.com' };
const TENANT_B = { uid: 'uid_emu_other', name: 'Other', email: 'emu_other@example.com' };

function getEmulatorFirestore(): Firestore {
  const name = 'guardian_emu_test_app';
  const existing = getApps().find((a) => a.name === name);
  const app = existing || initializeApp({ projectId: 'focus-flow-by-atif' }, name);
  const db = getFirestore(app);
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Already configured
  }
  return db;
}

test('Emulator 1: Two independent FirestoreGuardianRepository instances share authoritative Firestore state', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const objectStore = createMemoryScreenshotObjectStore();
  const repoA = createFirestoreGuardianRepository(db, objectStore);
  const repoB = createFirestoreGuardianRepository(db, objectStore);
  const t0 = new Date('2026-12-02T20:00:00Z');

  const { family } = await repoA.createFamily(OWNER, { name: 'Multi-Instance Family', now: t0 });

  // Instance B (separate cold instance) immediately sees the family
  const workspaceB = await repoB.getWorkspaceSnapshot(OWNER, t0);
  assert.ok(workspaceB.families.some((f) => f.family.id === family.id));

  // Instance A invites child; Instance B accepts
  const inv = await repoA.createInvitation(OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now: t0,
  });
  const acc = await repoB.respondToInvitation(CHILD, {
    inviteToken: inv.inviteToken,
    action: 'accept',
    now: t0,
  });
  assert.equal(acc.status, 'accepted');

  // Instance A creates pairing; Instance B approves Android device
  const pairing = await repoA.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Real Pixel 9',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repoB.approvePairing(CHILD, {
    manualCode: pairing.manualCode,
    devicePublicId: 'android_emu_pixel9_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });

  // Concurrent heartbeats from both instances succeed cleanly
  await Promise.all([
    repoA.recordHeartbeat(CHILD, {
      deviceId: paired.device.id,
      deviceSessionSecret: paired.deviceSessionSecret,
      usageAccessStatus: 'granted',
      now: t0,
    }),
    repoB.recordHeartbeat(CHILD, {
      deviceId: paired.device.id,
      deviceSessionSecret: paired.deviceSessionSecret,
      osVersion: 'Android 15 QPR1',
      now: new Date(t0.getTime() + 500),
    }),
  ]);

  const wsA = await repoA.getWorkspaceSnapshot(OWNER, new Date(t0.getTime() + 1000));
  const famA = wsA.families.find((f) => f.family.id === family.id)!;
  assert.equal(famA.devices[0].status, 'connected');
  assert.equal(famA.devices[0].usageAccessStatus, 'granted');
});

test('Emulator 2: Concurrent WebRTC signaling writes never overwrite each other & usage sync is idempotent', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const objectStore = createMemoryScreenshotObjectStore();
  const repoA = createFirestoreGuardianRepository(db, objectStore);
  const repoB = createFirestoreGuardianRepository(db, objectStore);
  const t0 = new Date('2026-12-02T20:05:00Z');

  const { family } = await repoA.createFamily(OWNER, { name: 'Concurrency Family', now: t0 });
  const inv = await repoA.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repoB.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repoA.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Concurrent Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repoB.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_conc_01',
    platform: 'android',
    osVersion: 'Android 14',
    consentAccepted: true,
    now: t0,
  });
  await repoA.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  // Concurrent usage sync with identical idempotencyKey
  const usagePayload = {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted' as const,
    summaries: [
      {
        dateStr: '2026-12-02',
        timezone: 'Asia/Kolkata',
        totalForegroundMs: 1_800_000,
        idempotencyKey: 'idem_conc_2026_12_02',
        apps: [{ packageName: 'org.wikipedia', appName: 'Wikipedia', foregroundMs: 1_800_000, category: 'education' as const }],
      },
    ],
    now: t0,
  };
  const [sync1, sync2] = await Promise.all([
    repoA.syncUsageSummaries(CHILD, usagePayload),
    repoB.syncUsageSummaries(CHILD, usagePayload),
  ]);
  assert.equal(sync1.syncedCount + sync2.syncedCount, 1);
  assert.equal(sync1.deduplicatedCount + sync2.deduplicatedCount, 1);

  // Live session + concurrent signaling (offer + answer + 3 ICE candidates across two instances)
  const { session } = await repoA.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screen_share',
    now: t0,
  });
  await repoB.respondToLiveSession(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });

  await Promise.all([
    repoA.postLiveSessionSignal(OWNER, { sessionId: session.sessionId, kind: 'offer', payload: 'sdp-offer', now: t0 }),
    repoB.postLiveSessionSignal(CHILD, { sessionId: session.sessionId, deviceSessionSecret: paired.deviceSessionSecret, kind: 'answer', payload: 'sdp-answer', now: new Date(t0.getTime() + 10) }),
    repoA.postLiveSessionSignal(OWNER, { sessionId: session.sessionId, kind: 'ice_candidate', payload: 'ice-1', now: new Date(t0.getTime() + 20) }),
    repoB.postLiveSessionSignal(CHILD, { sessionId: session.sessionId, deviceSessionSecret: paired.deviceSessionSecret, kind: 'ice_candidate', payload: 'ice-2', now: new Date(t0.getTime() + 30) }),
    repoA.postLiveSessionSignal(OWNER, { sessionId: session.sessionId, kind: 'ice_candidate', payload: 'ice-3', now: new Date(t0.getTime() + 40) }),
  ]);

  const details = await repoB.getLiveSessionDetails(OWNER, { sessionId: session.sessionId, now: t0 });
  assert.equal(details.session.signals.length, 5);
  const payloads = details.session.signals.map((s) => s.payload).sort();
  assert.deepEqual(payloads, ['ice-1', 'ice-2', 'ice-3', 'sdp-answer', 'sdp-offer']);
});

test('Emulator 3: Screenshots store metadata-only in Firestore, support >1MiB payloads, handle upload failure, expiry, revocation & tenant isolation', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const objectStore = createMemoryScreenshotObjectStore();
  const repo = createFirestoreGuardianRepository(db, objectStore);
  const t0 = new Date('2026-12-02T20:10:00Z');

  const { family } = await repo.createFamily(OWNER, { name: 'Screenshot Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Shot Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_shot_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  // 1. Screenshot larger than Firestore's 1 MiB document limit (~1.2 MB binary = 1.6M base64 chars)
  const largeBuffer = Buffer.alloc(1_200_000, 0xab);
  const largeB64 = largeBuffer.toString('base64');
  const { session: largeShotSession } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: largeShotSession.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  const delivered = await repo.submitScreenshot(CHILD, {
    sessionId: largeShotSession.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/jpeg',
    imageBase64: largeB64,
    now: t0,
  });
  assert.equal(delivered.delivered, true);

  // Verify Firestore doc has metadata ONLY and zero imageBase64
  const rawShotDoc = await db.collection('guardianLiveScreenshots').doc(largeShotSession.sessionId).get();
  assert.equal(rawShotDoc.exists, true);
  const rawData = rawShotDoc.data()!;
  assert.equal(rawData.imageBase64, undefined);
  assert.ok(typeof rawData.objectPath === 'string' && rawData.objectPath.includes(largeShotSession.sessionId));
  assert.equal(rawData.byteLength, 1_200_000);

  // Tenant isolation & child-role rejection on screenshot read
  await assert.rejects(
    () => repo.getScreenshot(TENANT_B, largeShotSession.sessionId, t0),
    (err: unknown) => err instanceof GuardianServiceError && err.statusCode === 403
  );
  await assert.rejects(
    () => repo.getScreenshot(CHILD, largeShotSession.sessionId, t0),
    (err: unknown) => err instanceof GuardianServiceError && err.statusCode === 403
  );

  // Owner can read the >1MiB screenshot from private object store
  const fetched = await repo.getScreenshot(OWNER, largeShotSession.sessionId, t0);
  assert.equal(fetched.screenshot.imageBase64.length, largeB64.length);

  // 2. Expiry deletes both object storage binary and Firestore metadata
  const afterExpiry = new Date(t0.getTime() + 6 * 60_000);
  await assert.rejects(
    () => repo.getScreenshot(OWNER, largeShotSession.sessionId, afterExpiry),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'SCREENSHOT_NOT_AVAILABLE'
  );
  const postExpiryDoc = await db.collection('guardianLiveScreenshots').doc(largeShotSession.sessionId).get();
  assert.equal(postExpiryDoc.exists, false);
  assert.equal(await objectStore.getObject(String(rawData.objectPath)), null);

  // 3. Upload failure never marks session delivered or writes metadata
  const failingStore: ScreenshotObjectStore = {
    putObject: async () => {
      throw new GuardianServiceError('Simulated storage outage', 503, 'GUARDIAN_STORAGE_ERROR');
    },
    getObject: async () => null,
    deleteObject: async () => {},
  };
  const failingRepo = createFirestoreGuardianRepository(db, failingStore);
  const { session: failShot } = await failingRepo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await failingRepo.respondToLiveSession(CHILD, {
    sessionId: failShot.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await assert.rejects(
    () =>
      failingRepo.submitScreenshot(CHILD, {
        sessionId: failShot.sessionId,
        deviceSessionSecret: paired.deviceSessionSecret,
        mimeType: 'image/png',
        imageBase64: 'iVBORw0KGgo=',
        now: t0,
      }),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'GUARDIAN_STORAGE_ERROR'
  );
  const failedSessDoc = await db.collection('guardianLiveSessions').doc(failShot.sessionId).get();
  assert.equal(failedSessDoc.data()!.status, 'accepted');
  const failedShotDoc = await db.collection('guardianLiveScreenshots').doc(failShot.sessionId).get();
  assert.equal(failedShotDoc.exists, false);

  // 4. Revoked device deletes active screenshot object & metadata and rejects access
  const { session: revShot } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: revShot.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await repo.submitScreenshot(CHILD, {
    sessionId: revShot.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });
  await repo.revokeDevice(OWNER, paired.device.id, t0);
  await assert.rejects(
    () => repo.getScreenshot(OWNER, revShot.sessionId, t0),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'SCREENSHOT_NOT_AVAILABLE'
  );
});

test('Emulator 4: Concurrent screenshot uploads race safely — exactly one succeeds and winning image stays retrievable', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const objectStore = createMemoryScreenshotObjectStore();
  const repoA = createFirestoreGuardianRepository(db, objectStore);
  const repoB = createFirestoreGuardianRepository(db, objectStore);
  const t0 = new Date('2026-12-02T21:00:00Z');

  const { family } = await repoA.createFamily(OWNER, { name: 'Race Family', now: t0 });
  const inv = await repoA.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repoB.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repoA.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Race Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repoB.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_race_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repoA.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  const { session } = await repoA.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repoB.respondToLiveSession(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });

  const imgA = Buffer.from('winner-A-image-bytes').toString('base64');
  const imgB = Buffer.from('winner-B-image-bytes').toString('base64');

  const results = await Promise.allSettled([
    repoA.submitScreenshot(CHILD, {
      sessionId: session.sessionId,
      deviceSessionSecret: paired.deviceSessionSecret,
      mimeType: 'image/png',
      imageBase64: imgA,
      now: t0,
    }),
    repoB.submitScreenshot(CHILD, {
      sessionId: session.sessionId,
      deviceSessionSecret: paired.deviceSessionSecret,
      mimeType: 'image/png',
      imageBase64: imgB,
      now: t0,
    }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  // Winning image must still exist and be retrievable (losing attempt did NOT delete it)
  const retrieved = await repoA.getScreenshot(OWNER, session.sessionId, t0);
  assert.ok(retrieved.screenshot.imageBase64 === imgA || retrieved.screenshot.imageBase64 === imgB);
});

test('Emulator 5: Storage deletion failure preserves metadata for safe retry & succeeds on recovery / 404', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const backingStore = createMemoryScreenshotObjectStore();
  let failDeleteMode: 'none' | 'permission_denied' | 'network' = 'none';

  const flakyStore: ScreenshotObjectStore = {
    putObject: (p, b, c) => backingStore.putObject(p, b, c),
    getObject: (p) => backingStore.getObject(p),
    deleteObject: async (p) => {
      if (failDeleteMode === 'permission_denied') {
        throw new GuardianServiceError('Permission denied deleting object', 503, 'GUARDIAN_STORAGE_DELETE_ERROR');
      }
      if (failDeleteMode === 'network') {
        throw new GuardianServiceError('Network failure deleting object', 503, 'GUARDIAN_STORAGE_DELETE_ERROR');
      }
      return backingStore.deleteObject(p);
    },
  };

  const repo = createFirestoreGuardianRepository(db, flakyStore);
  const t0 = new Date('2026-12-02T21:10:00Z');
  const { family } = await repo.createFamily(OWNER, { name: 'Cleanup Retry Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Cleanup Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_clean_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  const { session } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await repo.submitScreenshot(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });

  // 1. Permission denied on manual clear propagates error and preserves metadata
  failDeleteMode = 'permission_denied';
  await assert.rejects(
    () => repo.clearScreenshot(OWNER, session.sessionId, t0),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'GUARDIAN_STORAGE_DELETE_ERROR'
  );
  assert.equal((await db.collection('guardianLiveScreenshots').doc(session.sessionId).get()).exists, true);

  // 2. Network failure during scheduled cleanup preserves metadata & increments cleanupAttempts
  failDeleteMode = 'network';
  const afterExpiry = new Date(t0.getTime() + 6 * 60_000);
  const failedSweep = await repo.cleanupExpiredScreenshots!({ now: afterExpiry });
  assert.ok(failedSweep.failedCount >= 1);
  const retryDoc = await db.collection('guardianLiveScreenshots').doc(session.sessionId).get();
  assert.equal(retryDoc.exists, true);
  assert.equal(retryDoc.data()!.cleanupAttempts, 1);

  // 3. Recovery retry deletes object & metadata cleanly (and is idempotent on repeat)
  failDeleteMode = 'none';
  const okSweep = await repo.cleanupExpiredScreenshots!({ now: afterExpiry });
  assert.ok(okSweep.deletedMetadata >= 1);
  assert.equal((await db.collection('guardianLiveScreenshots').doc(session.sessionId).get()).exists, false);

  const idempotentSweep = await repo.cleanupExpiredScreenshots!({ now: afterExpiry });
  assert.equal(idempotentSweep.failedCount, 0);
});

test('Emulator 6: Timezone-aware screen time aggregation handles Asia/Kolkata, UTC, and America/New_York around midnight', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const repo = createFirestoreGuardianRepository(db, createMemoryScreenshotObjectStore());
  const tSync = new Date('2026-12-02T20:00:00Z'); // IST: 2026-12-03, UTC: 2026-12-02, NY: 2026-12-02

  const { family } = await repo.createFamily(OWNER, { name: 'Timezone Family', now: tSync });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: tSync });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: tSync });

  // Pair device in Asia/Kolkata
  const pIst = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'IST Phone',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: tSync,
  });
  const dIst = await repo.approvePairing(CHILD, {
    pairingToken: pIst.pairingToken,
    devicePublicId: 'android_tz_ist',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: tSync,
  });
  await repo.syncUsageSummaries(CHILD, {
    deviceId: dIst.device.id,
    deviceSessionSecret: dIst.deviceSessionSecret,
    usageAccessStatus: 'granted',
    summaries: [
      { dateStr: '2026-12-02', timezone: 'Asia/Kolkata', totalForegroundMs: 1_000_000 },
      { dateStr: '2026-12-03', timezone: 'Asia/Kolkata', totalForegroundMs: 500_000 },
    ],
    now: tSync,
  });

  // At 2026-12-02T20:00:00Z, IST local date is 2026-12-03 (500_000) and yesterday is 2026-12-02 (1_000_000)
  const insightsIst = await repo.getUsageInsights(OWNER, { familyId: family.id, deviceId: dIst.device.id, now: tSync });
  assert.equal(insightsIst.todayDateStr, '2026-12-03');
  assert.equal(insightsIst.todayTotalMs, 500_000);
  assert.equal(insightsIst.previousDayTotalMs, 1_000_000);

  // Pair device in America/New_York (-05:00)
  const pNy = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'NY Phone',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: tSync,
  });
  const dNy = await repo.approvePairing(CHILD, {
    pairingToken: pNy.pairingToken,
    devicePublicId: 'android_tz_ny',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: tSync,
  });
  await repo.syncUsageSummaries(CHILD, {
    deviceId: dNy.device.id,
    deviceSessionSecret: dNy.deviceSessionSecret,
    usageAccessStatus: 'granted',
    summaries: [
      { dateStr: '2026-12-01', timezone: 'America/New_York', totalForegroundMs: 2_000_000 },
      { dateStr: '2026-12-02', timezone: 'America/New_York', totalForegroundMs: 750_000 },
    ],
    now: tSync,
  });

  // At 2026-12-03T03:00:00Z, UTC is 2026-12-03, but NY is still 2026-12-02 (22:00)
  const tNyLate = new Date('2026-12-03T03:00:00Z');
  const insightsNy = await repo.getUsageInsights(OWNER, { familyId: family.id, deviceId: dNy.device.id, now: tNyLate });
  assert.equal(insightsNy.todayDateStr, '2026-12-02');
  assert.equal(insightsNy.todayTotalMs, 750_000);
  assert.equal(insightsNy.previousDayTotalMs, 2_000_000);
});

test('Emulator 7: Signaling bounds, committed expiry transitions, and terminal session signal cleanup', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const repo = createFirestoreGuardianRepository(db, createMemoryScreenshotObjectStore());
  const t0 = new Date('2026-12-02T22:00:00Z');

  const { family } = await repo.createFamily(OWNER, { name: 'Signal Bounds Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Sig Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_sig_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  // 1. Expired session transaction commits 'expired' BEFORE throwing
  const { session: expSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screen_share',
    now: t0,
  });
  const afterReqExpiry = new Date(t0.getTime() + 3 * 60_000);
  await assert.rejects(
    () =>
      repo.respondToLiveSession(CHILD, {
        sessionId: expSess.sessionId,
        deviceSessionSecret: paired.deviceSessionSecret,
        action: 'accept',
        now: afterReqExpiry,
      }),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'LIVE_SESSION_EXPIRED'
  );
  const persistedExp = await db.collection('guardianLiveSessions').doc(expSess.sessionId).get();
  assert.equal(persistedExp.data()!.status, 'expired');

  // 2. Signal flooding is capped at 64 messages & terminal end cleans up signal docs
  const { session: floodSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'camera_view',
    now: afterReqExpiry,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: floodSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: afterReqExpiry,
  });
  for (let i = 0; i < 64; i++) {
    await repo.postLiveSessionSignal(OWNER, {
      sessionId: floodSess.sessionId,
      kind: 'ice_candidate',
      payload: `ice-${i}`,
      now: new Date(afterReqExpiry.getTime() + i * 10),
    });
  }
  await assert.rejects(
    () =>
      repo.postLiveSessionSignal(OWNER, {
        sessionId: floodSess.sessionId,
        kind: 'ice_candidate',
        payload: 'ice-overflow',
        now: new Date(afterReqExpiry.getTime() + 700),
      }),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'SIGNAL_LIMIT_EXCEEDED'
  );

  await repo.endLiveSession(OWNER, { sessionId: floodSess.sessionId, now: new Date(afterReqExpiry.getTime() + 1000) });
  const leftoverSignals = await db.collection('guardianLiveSessions').doc(floodSess.sessionId).collection('signals').get();
  assert.equal(leftoverSignals.size, 0);
});

test('Emulator 8: Cleanup intent outbox prevents orphaned objects on transaction + delete failure and recovers on retry', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const backingStore = createMemoryScreenshotObjectStore();
  let failDelete = false;
  const uploadedPaths: string[] = [];

  const trackedStore: ScreenshotObjectStore = {
    putObject: async (p, b, c) => {
      uploadedPaths.push(p);
      return backingStore.putObject(p, b, c);
    },
    getObject: (p) => backingStore.getObject(p),
    deleteObject: async (p) => {
      if (failDelete) {
        throw new GuardianServiceError('Simulated delete outage', 503, 'GUARDIAN_STORAGE_DELETE_ERROR');
      }
      return backingStore.deleteObject(p);
    },
  };

  const repo = createFirestoreGuardianRepository(db, trackedStore);
  const t0 = new Date('2026-12-02T22:30:00Z');
  const { family } = await repo.createFamily(OWNER, { name: 'Orphan Intent Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Orphan Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_orphan_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  // 1. Successful upload removes cleanup intent atomically
  const { session: okSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: okSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await repo.submitScreenshot(CHILD, {
    sessionId: okSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });
  const okIntents = await db.collection('guardianScreenshotCleanupIntents').where('sessionId', '==', okSess.sessionId).get();
  assert.equal(okIntents.size, 0);

  // 2. Simulate losing race where session is consumed between pre-check & transaction AND immediate deleteObject fails
  const { session: raceSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: raceSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  // First mark screenshot metadata doc as already present inside Firestore so the next submit fails in transaction
  await db.collection('guardianLiveScreenshots').doc(raceSess.sessionId).set({
    sessionId: raceSess.sessionId,
    familyId: family.id,
    deviceId: paired.device.id,
    deviceNickname: 'Orphan Android',
    objectPath: 'guardian-ephemeral-screenshots/existing-winner.png',
    mimeType: 'image/png',
    byteLength: 8,
    capturedAt: t0.toISOString(),
    expiresAt: new Date(t0.getTime() + 5 * 60_000).toISOString(),
  });

  failDelete = true;
  const beforeLen = uploadedPaths.length;
  await assert.rejects(
    () =>
      repo.submitScreenshot(CHILD, {
        sessionId: raceSess.sessionId,
        deviceSessionSecret: paired.deviceSessionSecret,
        mimeType: 'image/png',
        imageBase64: Buffer.from('orphaned-bytes').toString('base64'),
        now: t0,
      }),
    (err: unknown) => err instanceof GuardianServiceError && err.code === 'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID'
  );
  const orphanPath = uploadedPaths[beforeLen];
  assert.ok(orphanPath);
  // Orphan object still exists in storage, and cleanup intent is retained for retry
  assert.ok(await backingStore.getObject(orphanPath));
  const retainedIntents = await db.collection('guardianScreenshotCleanupIntents').where('sessionId', '==', raceSess.sessionId).get();
  assert.equal(retainedIntents.size, 1);
  assert.equal(retainedIntents.docs[0].data().status, 'cleanup_pending');

  // 3. Recovery sweep deletes the orphaned object AND removes the cleanup intent
  failDelete = false;
  const sweep = await repo.cleanupExpiredScreenshots!({ now: new Date(t0.getTime() + 1000) });
  assert.ok(sweep.deletedObjects >= 1);
  assert.equal(await backingStore.getObject(orphanPath), null);
  const afterIntents = await db.collection('guardianScreenshotCleanupIntents').where('sessionId', '==', raceSess.sessionId).get();
  assert.equal(afterIntents.size, 0);
});

test('Emulator 9: Signed URL expiry never exceeds screenshot TTL and rejects at/after expiry, revoked device, and unauthorized member', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const backingStore = createMemoryScreenshotObjectStore();
  let lastRequestedTtlMs: number | null = null;
  let signedUrlCalls = 0;

  const signedStore: ScreenshotObjectStore = {
    putObject: (p, b, c) => backingStore.putObject(p, b, c),
    getObject: (p) => backingStore.getObject(p),
    deleteObject: (p) => backingStore.deleteObject(p),
    getSignedDownloadUrl: async (objectPath, expiresMs) => {
      signedUrlCalls++;
      lastRequestedTtlMs = expiresMs;
      if (expiresMs <= 0) return null;
      return `https://signed.example/${encodeURIComponent(objectPath)}?ttl=${expiresMs}`;
    },
  };

  const repo = createFirestoreGuardianRepository(db, signedStore);
  const t0 = new Date('2026-12-02T23:00:00Z');
  const { family } = await repo.createFamily(OWNER, { name: 'Signed URL Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Signed Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_signed_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  const { session } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await repo.submitScreenshot(CHILD, {
    sessionId: session.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });

  const expiresAtMs = t0.getTime() + 5 * 60_000;

  // 1. One second before expiry: signed URL TTL must be <= 1000ms (NEVER clamped up to 5000ms!)
  const oneSecBefore = new Date(expiresAtMs - 1000);
  const resBefore = await repo.getScreenshot(OWNER, session.sessionId, oneSecBefore);
  assert.equal(lastRequestedTtlMs, 1000);
  assert.ok(resBefore.signedUrl?.includes('ttl=1000'));

  // 2. Unauthorized family member (child) and outsider (TENANT_B) never trigger signed URL generation
  const callsBeforeUnauth = signedUrlCalls;
  await assert.rejects(() => repo.getScreenshot(CHILD, session.sessionId, oneSecBefore), (e: any) => e.statusCode === 403);
  await assert.rejects(() => repo.getScreenshot(TENANT_B, session.sessionId, oneSecBefore), (e: any) => e.statusCode === 403);
  assert.equal(signedUrlCalls, callsBeforeUnauth);

  // 3. Exactly at expiry: rejected without generating signed URL
  const exactExpiry = new Date(expiresAtMs);
  await assert.rejects(
    () => repo.getScreenshot(OWNER, session.sessionId, exactExpiry),
    (e: unknown) => e instanceof GuardianServiceError && e.code === 'SCREENSHOT_NOT_AVAILABLE'
  );
  assert.equal(signedUrlCalls, callsBeforeUnauth);

  // 4. One second after expiry: rejected
  const oneSecAfter = new Date(expiresAtMs + 1000);
  await assert.rejects(
    () => repo.getScreenshot(OWNER, session.sessionId, oneSecAfter),
    (e: unknown) => e instanceof GuardianServiceError && e.code === 'SCREENSHOT_NOT_AVAILABLE'
  );

  // 5. Targeted cleanup by sessionId (Cloud Tasks path) & duplicate invocation idempotency
  const { session: targetedSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: targetedSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  await repo.submitScreenshot(CHILD, {
    sessionId: targetedSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });
  const targetedRes = await repo.cleanupExpiredScreenshots!({ sessionId: targetedSess.sessionId, now: exactExpiry });
  assert.equal(targetedRes.deletedMetadata, 1);
  const dupRes = await repo.cleanupExpiredScreenshots!({ sessionId: targetedSess.sessionId, now: exactExpiry });
  assert.equal(dupRes.deletedMetadata, 0);
});

test('Emulator 10: Durable Cloud Tasks scheduling outbox commits atomically, retries with backoff, and deduplicates safely', { skip: skipReason }, async () => {
  const db = getEmulatorFirestore();
  const backingStore = createMemoryScreenshotObjectStore();
  let mode: 'ok' | 'fail' | 'already_exists' = 'ok';
  const calls: Array<{ sessionId: string; expiresAt: string }> = [];

  const mockScheduler: ScreenshotTaskScheduler = {
    isConfigured: () => true,
    scheduleCleanupTask: async (input) => {
      calls.push(input);
      if (mode === 'fail') {
        return { scheduled: false, errorCode: 'CLOUD_TASKS_HTTP_503', errorMessage: 'Service unavailable' };
      }
      if (mode === 'already_exists') {
        return { scheduled: true, alreadyExists: true, taskName: `projects/p/locations/l/queues/q/tasks/gclean_${input.sessionId}` };
      }
      return { scheduled: true, taskName: `projects/p/locations/l/queues/q/tasks/gclean_${input.sessionId}` };
    },
  };

  const repo = createFirestoreGuardianRepository(db, backingStore, mockScheduler);
  const t0 = new Date('2026-12-02T23:30:00Z');
  const { family } = await repo.createFamily(OWNER, { name: 'Outbox Family', now: t0 });
  const inv = await repo.createInvitation(OWNER, { familyId: family.id, inviteeEmail: CHILD.email, targetRole: 'child', now: t0 });
  await repo.respondToInvitation(CHILD, { inviteToken: inv.inviteToken, action: 'accept', now: t0 });
  const pairing = await repo.createPairingSession(OWNER, {
    familyId: family.id,
    deviceNickname: 'Outbox Android',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  const paired = await repo.approvePairing(CHILD, {
    pairingToken: pairing.pairingToken,
    devicePublicId: 'android_emu_outbox_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now: t0,
  });
  await repo.recordHeartbeat(CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    usageAccessStatus: 'granted',
    now: t0,
  });

  // 1. Successful enqueue marks outbox item 'scheduled' without storing secrets
  mode = 'ok';
  const { session: okSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: okSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  const okDelivered = await repo.submitScreenshot(CHILD, {
    sessionId: okSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });
  assert.equal(okDelivered.delivered, true);

  const okScheduleDoc = await db.collection('guardianScreenshotTaskSchedules').doc(okSess.sessionId).get();
  assert.equal(okScheduleDoc.exists, true);
  assert.equal(okScheduleDoc.data()!.status, 'scheduled');
  assert.equal(okScheduleDoc.data()!.attempts, 1);
  assert.equal(okScheduleDoc.data()!.cronSecret, undefined);

  // Duplicate sweep skips already-scheduled items
  const callsBeforeDup = calls.length;
  const dupSweep = await repo.processPendingTaskSchedules!({ now: new Date(t0.getTime() + 10_000) });
  assert.equal(dupSweep.scheduled, 0);
  assert.equal(calls.length, callsBeforeDup);

  // 2. Failed enqueue retains 'pending' intent with backoff while screenshot delivery still succeeds
  mode = 'fail';
  const { session: failSess } = await repo.createLiveSession(OWNER, {
    familyId: family.id,
    deviceId: paired.device.id,
    sessionType: 'screenshot',
    now: t0,
  });
  await repo.respondToLiveSession(CHILD, {
    sessionId: failSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    action: 'accept',
    now: t0,
  });
  const failDelivered = await repo.submitScreenshot(CHILD, {
    sessionId: failSess.sessionId,
    deviceSessionSecret: paired.deviceSessionSecret,
    mimeType: 'image/png',
    imageBase64: 'iVBORw0KGgo=',
    now: t0,
  });
  assert.equal(failDelivered.delivered, true);

  const pendingDoc = await db.collection('guardianScreenshotTaskSchedules').doc(failSess.sessionId).get();
  assert.equal(pendingDoc.exists, true);
  assert.equal(pendingDoc.data()!.status, 'pending');
  assert.equal(pendingDoc.data()!.attempts, 1);
  assert.equal(pendingDoc.data()!.lastErrorCode, 'CLOUD_TASKS_HTTP_503');
  assert.ok(Date.parse(pendingDoc.data()!.nextRetryAt) > t0.getTime());

  // Calling retry before backoff window skips it safely
  const earlyRetry = await repo.processPendingTaskSchedules!({ now: new Date(t0.getTime() + 1_000) });
  assert.equal(earlyRetry.scheduled, 0);

  // 3. Retry after backoff succeeds (including idempotent 409 alreadyExists)
  mode = 'already_exists';
  const retryResult = await repo.processPendingTaskSchedules!({ now: new Date(t0.getTime() + 10_000) });
  assert.equal(retryResult.scheduled, 1);
  assert.equal(retryResult.alreadyExists, 1);
  const recoveredDoc = await db.collection('guardianScreenshotTaskSchedules').doc(failSess.sessionId).get();
  assert.equal(recoveredDoc.data()!.status, 'scheduled');
  assert.equal(recoveredDoc.data()!.attempts, 2);
});

test.after(async () => {
  const app = getApps().find((a) => a.name === 'guardian_emu_test_app');
  if (app) await deleteApp(app).catch(() => {});
});
