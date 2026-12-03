import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  approveDevicePairing,
  createDevicePairingSession,
  createFamilyInvitation,
  createGuardianFamily,
  createGuardianMemoryStore,
  defaultGuardianStore,
  deleteDeviceUsageHistory,
  getFamilyUsageInsights,
  GuardianServiceError,
  registerDeviceCapabilities,
  respondToFamilyInvitation,
  revokeGuardianDevice,
  syncDeviceUsageSummaries,
} from '../server/guardianService.ts';
import { guardianRouter } from '../server/routes/guardianRoutes.ts';

const OWNER = { uid: 'uid_s3_owner', name: 'Atif', email: 'owner3@example.com' };
const CHILD = { uid: 'uid_s3_child', name: 'Aarav', email: 'child3@example.com' };
const OUTSIDER = { uid: 'uid_s3_outsider', name: 'Mallory', email: 'mallory3@example.com' };

async function setupPairedAndroidDevice(store = createGuardianMemoryStore()) {
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Android Family' });
  const inv = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
  });
  await respondToFamilyInvitation(store, CHILD, { inviteToken: inv.inviteToken, action: 'accept' });

  const pairing = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Aarav Pixel 9',
    targetPlatform: 'android',
    consentConfirmed: true,
  });
  const paired = await approveDevicePairing(store, CHILD, {
    manualCode: pairing.manualCode,
    devicePublicId: 'android_pub_xyz123',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
  });
  return { store, family, device: paired.device, deviceSessionSecret: paired.deviceSessionSecret };
}

test('Stage 3.1: registerDeviceCapabilities tracks Usage Access status and blocks usage sync when denied', async () => {
  const { store, device, deviceSessionSecret } = await setupPairedAndroidDevice();

  const cap = await registerDeviceCapabilities(store, CHILD, {
    deviceId: device.id,
    deviceSessionSecret,
    usageAccessStatus: 'denied',
    capabilities: ['usage_stats', 'workmanager_sync', 'keystore_storage'],
    osVersion: 'Android 15',
    appVersion: '1.0.0',
    sdkInt: 35,
  });
  assert.equal(cap.device.usageAccessStatus, 'denied');
  assert.deepEqual(cap.device.capabilities, ['usage_stats', 'workmanager_sync', 'keystore_storage']);

  await assert.rejects(
    () =>
      syncDeviceUsageSummaries(store, CHILD, {
        deviceId: device.id,
        deviceSessionSecret,
        usageAccessStatus: 'denied',
        summaries: [
          {
            dateStr: '2026-12-02',
            totalForegroundMs: 120_000,
            apps: [{ packageName: 'com.example.app', appName: 'Example', foregroundMs: 120_000 }],
          },
        ],
      }),
    (err: GuardianServiceError) => err.code === 'USAGE_PERMISSION_REQUIRED'
  );
});

test('Stage 3.2: idempotent usage sync, daily series, top apps, and category breakdown', async () => {
  const { store, family, device, deviceSessionSecret } = await setupPairedAndroidDevice();
  const now = new Date('2026-12-02T12:00:00Z');

  const firstSync = await syncDeviceUsageSummaries(store, CHILD, {
    deviceId: device.id,
    deviceSessionSecret,
    usageAccessStatus: 'granted',
    now,
    summaries: [
      {
        dateStr: '2026-12-01',
        timezone: 'Asia/Kolkata',
        totalForegroundMs: 1_800_000,
        apps: [
          { packageName: 'com.google.android.youtube', appName: 'YouTube', foregroundMs: 1_200_000, category: 'video' },
          { packageName: 'com.notion.id', appName: 'Notion', foregroundMs: 600_000, category: 'productivity' },
        ],
        idempotencyKey: 'k_dec1_v1',
      },
      {
        dateStr: '2026-12-02',
        timezone: 'Asia/Kolkata',
        totalForegroundMs: 2_400_000,
        apps: [
          { packageName: 'com.notion.id', appName: 'Notion', foregroundMs: 1_800_000, category: 'productivity' },
          { packageName: 'com.google.android.youtube', appName: 'YouTube', foregroundMs: 600_000, category: 'video' },
        ],
        idempotencyKey: 'k_dec2_v1',
      },
    ],
  });
  assert.equal(firstSync.syncedCount, 2);
  assert.equal(firstSync.deduplicatedCount, 0);

  // Replaying identical idempotencyKey deduplicates without duplicating records
  const replay = await syncDeviceUsageSummaries(store, CHILD, {
    deviceId: device.id,
    deviceSessionSecret,
    usageAccessStatus: 'granted',
    now,
    summaries: [
      {
        dateStr: '2026-12-02',
        timezone: 'Asia/Kolkata',
        totalForegroundMs: 2_400_000,
        apps: [{ packageName: 'com.notion.id', appName: 'Notion', foregroundMs: 1_800_000, category: 'productivity' }],
        idempotencyKey: 'k_dec2_v1',
      },
    ],
  });
  assert.equal(replay.syncedCount, 0);
  assert.equal(replay.deduplicatedCount, 1);

  const insights = getFamilyUsageInsights(store, OWNER, { familyId: family.id, days: 7, now });
  assert.equal(insights.todayDateStr, '2026-12-02');
  assert.equal(insights.todayTotalMs, 2_400_000);
  assert.equal(insights.previousDayTotalMs, 1_800_000);
  assert.equal(insights.trendDeltaMs, 600_000);
  assert.equal(insights.dailySeries.length, 2);
  assert.equal(insights.topApps[0].packageName, 'com.notion.id');
  assert.equal(insights.topApps[0].foregroundMs, 2_400_000);
});

test('Stage 3.3: device ownership, secret validation, revocation, and cross-family isolation', async () => {
  const { store, family, device, deviceSessionSecret } = await setupPairedAndroidDevice();

  // Wrong owner cannot upload to device
  await assert.rejects(
    () =>
      syncDeviceUsageSummaries(store, OWNER, {
        deviceId: device.id,
        deviceSessionSecret,
        usageAccessStatus: 'granted',
        summaries: [{ dateStr: '2026-12-02', totalForegroundMs: 60_000, apps: [] }],
      }),
    (err: GuardianServiceError) => err.code === 'DEVICE_OWNER_MISMATCH'
  );

  // Wrong secret rejected
  await assert.rejects(
    () =>
      syncDeviceUsageSummaries(store, CHILD, {
        deviceId: device.id,
        deviceSessionSecret: 'wrong_secret',
        usageAccessStatus: 'granted',
        summaries: [{ dateStr: '2026-12-02', totalForegroundMs: 60_000, apps: [] }],
      }),
    (err: GuardianServiceError) => err.code === 'INVALID_DEVICE_SECRET'
  );

  // Outsider cannot read family usage
  assert.throws(
    () => getFamilyUsageInsights(store, OUTSIDER, { familyId: family.id }),
    (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
  );

  // Revoked device cannot sync
  await revokeGuardianDevice(store, OWNER, device.id);
  await assert.rejects(
    () =>
      syncDeviceUsageSummaries(store, CHILD, {
        deviceId: device.id,
        deviceSessionSecret,
        usageAccessStatus: 'granted',
        summaries: [{ dateStr: '2026-12-02', totalForegroundMs: 60_000, apps: [] }],
      }),
    (err: GuardianServiceError) => err.code === 'DEVICE_REVOKED'
  );
});

test('Stage 3.4: deleteDeviceUsageHistory purges device records and resets lastUsageSyncAt', async () => {
  const { store, family, device, deviceSessionSecret } = await setupPairedAndroidDevice();
  await syncDeviceUsageSummaries(store, CHILD, {
    deviceId: device.id,
    deviceSessionSecret,
    usageAccessStatus: 'granted',
    summaries: [{ dateStr: '2026-12-02', totalForegroundMs: 300_000, apps: [] }],
  });

  await assert.rejects(
    () => deleteDeviceUsageHistory(store, OUTSIDER, device.id),
    (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
  );

  const del = await deleteDeviceUsageHistory(store, OWNER, device.id);
  assert.equal(del.deletedCount, 1);

  const insights = getFamilyUsageInsights(store, OWNER, { familyId: family.id });
  assert.equal(insights.dailySeries.length, 0);
  assert.equal(insights.devices[0].lastUsageSyncAt, null);
});

test('Stage 3.5: Express HTTP routes for capabilities, usage-sync, family usage, and delete usage', async () => {
  const { family, device, deviceSessionSecret } = await setupPairedAndroidDevice(defaultGuardianStore);

  let currentActor = CHILD;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).auth = {
      userId: currentActor.uid,
      isGuest: false,
      name: currentActor.name,
      email: currentActor.email,
    };
    next();
  });
  app.use('/api', guardianRouter);

  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}/api/guardian`;

    const capRes = await fetch(`${base}/devices/${device.id}/capabilities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceSessionSecret,
        usageAccessStatus: 'granted',
        capabilities: ['usage_stats', 'workmanager_sync'],
        sdkInt: 35,
      }),
    });
    assert.equal(capRes.status, 200);

    const syncRes = await fetch(`${base}/devices/${device.id}/usage-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceSessionSecret,
        usageAccessStatus: 'granted',
        summaries: [
          {
            dateStr: new Date().toISOString().slice(0, 10),
            totalForegroundMs: 900_000,
            apps: [{ packageName: 'com.focusflow.app', appName: 'FocusFlow', foregroundMs: 900_000, category: 'productivity' }],
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.syncedCount, 1);

    currentActor = OWNER;
    const getRes = await fetch(`${base}/families/${family.id}/usage?days=7`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.todayTotalMs, 900_000);
    assert.equal(getBody.topApps[0].appName, 'FocusFlow');

    const delRes = await fetch(`${base}/devices/${device.id}/usage`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.deletedCount, 1);
  } finally {
    server.close();
  }
});
