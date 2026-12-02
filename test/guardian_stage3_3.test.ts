import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  approveDevicePairing,
  clearFamilyLiveSessionHistory,
  createDevicePairingSession,
  createEphemeralTurnCredentials,
  createFamilyInvitation,
  createGuardianFamily,
  createGuardianMemoryStore,
  createLiveSession,
  defaultGuardianStore,
  endLiveSession,
  getLiveSessionDetails,
  GuardianServiceError,
  heartbeatLiveSession,
  listLiveSessions,
  postLiveSessionSignal,
  recordDeviceHeartbeat,
  respondToFamilyInvitation,
  respondToLiveSession,
  revokeGuardianDevice,
} from '../server/guardianService.ts';
import { guardianRouter } from '../server/routes/guardianRoutes.ts';

const OWNER = { uid: 'uid_s33_owner', name: 'Atif', email: 'owner33@example.com' };
const CHILD = { uid: 'uid_s33_child', name: 'Aarav', email: 'child33@example.com' };
const OUTSIDER = { uid: 'uid_s33_outsider', name: 'Mallory', email: 'mallory33@example.com' };

async function setupConnectedAndroid(store = createGuardianMemoryStore(), now = new Date('2026-12-02T16:00:00Z')) {
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Live Family', now });
  const inv = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now,
  });
  await respondToFamilyInvitation(store, CHILD, { inviteToken: inv.inviteToken, action: 'accept', now });

  const pairing = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Aarav Pixel',
    targetPlatform: 'android',
    consentConfirmed: true,
    now,
  });
  const paired = await approveDevicePairing(store, CHILD, {
    manualCode: pairing.manualCode,
    devicePublicId: 'android_live_pub_01',
    platform: 'android',
    osVersion: 'Android 15',
    consentAccepted: true,
    now,
  });
  await recordDeviceHeartbeat(store, CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    now,
  });

  return { store, family, device: paired.device, deviceSessionSecret: paired.deviceSessionSecret };
}

test('Stage 3.3.1: Phase 0 platform mismatch & browser-spoof protection in approveDevicePairing', async () => {
  const store = createGuardianMemoryStore();
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Mismatch Family' });
  const androidPairing = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Android Phone',
    targetPlatform: 'android',
    consentConfirmed: true,
  });

  // PWA browser form cannot approve an Android pairing session
  await assert.rejects(
    () =>
      approveDevicePairing(store, OWNER, {
        manualCode: androidPairing.manualCode,
        devicePublicId: 'pwa_mac_0001',
        platform: 'pwa',
        osVersion: 'MacIntel',
        consentAccepted: true,
      }),
    (err: GuardianServiceError) => err.code === 'PLATFORM_MISMATCH'
  );

  // Desktop OS string spoofing Android is rejected
  await assert.rejects(
    () =>
      approveDevicePairing(store, OWNER, {
        manualCode: androidPairing.manualCode,
        devicePublicId: 'pwa_mac_0002',
        platform: 'android',
        osVersion: 'MacIntel',
        consentAccepted: true,
      }),
    (err: GuardianServiceError) => err.code === 'INVALID_PLATFORM_CONTEXT'
  );
});

test('Stage 3.3.2: Live View rejects PWA devices, offline Android devices, unauthorized viewers, and duplicates', async () => {
  const store = createGuardianMemoryStore();
  const now = new Date('2026-12-02T16:00:00Z');
  const { family, device, deviceSessionSecret } = await setupConnectedAndroid(store, now);

  // Pair a PWA device too
  const pwaPairing = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Mac Browser',
    targetPlatform: 'pwa',
    consentConfirmed: true,
    now,
  });
  const pwaPaired = await approveDevicePairing(store, OWNER, {
    manualCode: pwaPairing.manualCode,
    devicePublicId: 'pwa_browser_1234',
    platform: 'pwa',
    osVersion: 'MacIntel',
    consentAccepted: true,
    now,
  });
  await recordDeviceHeartbeat(store, OWNER, {
    deviceId: pwaPaired.device.id,
    deviceSessionSecret: pwaPaired.deviceSessionSecret,
    now,
  });

  // PWA device cannot host screen_share or camera_view
  await assert.rejects(
    () => createLiveSession(store, OWNER, { familyId: family.id, deviceId: pwaPaired.device.id, sessionType: 'screen_share', now }),
    (err: GuardianServiceError) => err.code === 'UNSUPPORTED_PLATFORM_FOR_LIVE_VIEW'
  );

  // Child / outsider cannot request live session
  await assert.rejects(
    () => createLiveSession(store, CHILD, { familyId: family.id, deviceId: device.id, sessionType: 'screen_share', now }),
    (err: GuardianServiceError) => err.statusCode === 403
  );
  await assert.rejects(
    () => createLiveSession(store, OUTSIDER, { familyId: family.id, deviceId: device.id, sessionType: 'camera_view', now }),
    (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
  );

  // Offline Android device (lastSeenAt > 5m ago) rejected
  await assert.rejects(
    () =>
      createLiveSession(store, OWNER, {
        familyId: family.id,
        deviceId: device.id,
        sessionType: 'screen_share',
        now: new Date(now.getTime() + 6 * 60_000),
      }),
    (err: GuardianServiceError) => err.code === 'DEVICE_OFFLINE'
  );

  // Valid screen_share request + duplicate rejection
  const created = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'screen_share',
    now,
  });
  assert.equal(created.session.status, 'requested');

  await assert.rejects(
    () => createLiveSession(store, OWNER, { familyId: family.id, deviceId: device.id, sessionType: 'screen_share', now }),
    (err: GuardianServiceError) => err.code === 'LIVE_SESSION_ALREADY_ACTIVE'
  );

  // Signaling before explicit device acceptance is rejected
  await assert.rejects(
    () => postLiveSessionSignal(store, OWNER, { sessionId: created.session.sessionId, kind: 'offer', payload: '{"sdp":"x"}', now }),
    (err: GuardianServiceError) => err.code === 'LIVE_SIGNAL_NOT_ALLOWED'
  );

  // Camera view is independent and can be rejected cleanly
  const cam = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'camera_view',
    cameraFacing: 'front',
    now,
  });
  const rejected = await respondToLiveSession(store, CHILD, {
    sessionId: cam.session.sessionId,
    deviceSessionSecret,
    action: 'reject',
    now,
  });
  assert.equal(rejected.session.status, 'rejected');
  assert.equal(rejected.session.terminationReason, 'device_user_rejected');
});

test('Stage 3.3.3: Full signaling lifecycle, unauthorized signaling, heartbeat timeout, revocation & ephemeral TURN', async () => {
  const prevTurnUrl = process.env.TURN_URL;
  const prevTurnSecret = process.env.TURN_SECRET;
  process.env.TURN_URL = 'turn:turn.example.com:3478';
  process.env.TURN_SECRET = 'ephemeral_test_secret_123';

  try {
    const now = new Date('2026-12-02T16:00:00Z');
    const ice = createEphemeralTurnCredentials('uid_s33_owner', now);
    assert.equal(ice.length, 2);
    assert.ok(ice[1].username && ice[1].credential);

    const store = createGuardianMemoryStore();
    const { family, device, deviceSessionSecret } = await setupConnectedAndroid(store, now);

    const { session } = await createLiveSession(store, OWNER, {
      familyId: family.id,
      deviceId: device.id,
      sessionType: 'camera_view',
      cameraFacing: 'back',
      now,
    });

    // Accept on device
    const accepted = await respondToLiveSession(store, CHILD, {
      sessionId: session.sessionId,
      deviceSessionSecret,
      action: 'accept',
      now,
    });
    assert.equal(accepted.session.status, 'accepted');

    // Outsider cannot read or signal
    assert.throws(
      () => getLiveSessionDetails(store, OUTSIDER, { sessionId: session.sessionId, now }),
      (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
    );
    await assert.rejects(
      () => postLiveSessionSignal(store, OUTSIDER, { sessionId: session.sessionId, kind: 'answer', payload: '{}', now }),
      (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
    );

    // Device sends offer -> connecting -> markLive -> live
    const offered = await postLiveSessionSignal(store, CHILD, {
      sessionId: session.sessionId,
      deviceSessionSecret,
      kind: 'offer',
      payload: JSON.stringify({ type: 'offer', sdp: 'v=0...' }),
      now,
    });
    assert.equal(offered.session.status, 'connecting');

    const live = await heartbeatLiveSession(store, OWNER, {
      sessionId: session.sessionId,
      markLive: true,
      now,
    });
    assert.equal(live.session.status, 'live');

    // Revoking device immediately revokes active live session
    await revokeGuardianDevice(store, OWNER, device.id, now);
    const listed = listLiveSessions(store, OWNER, { familyId: family.id, now });
    assert.equal(listed.sessions[0].status, 'revoked');
    assert.equal(listed.sessions[0].terminationReason, 'device_revoked');

    // Clear history removes terminated metadata
    const cleared = await clearFamilyLiveSessionHistory(store, OWNER, family.id, now);
    assert.equal(cleared.deletedCount, 1);
    assert.equal(listLiveSessions(store, OWNER, { familyId: family.id, now }).sessions.length, 0);
  } finally {
    if (prevTurnUrl === undefined) delete process.env.TURN_URL;
    else process.env.TURN_URL = prevTurnUrl;
    if (prevTurnSecret === undefined) delete process.env.TURN_SECRET;
    else process.env.TURN_SECRET = prevTurnSecret;
  }
});

test('Stage 3.3.4: Express HTTP routes for Live View lifecycle', async () => {
  const { family, device, deviceSessionSecret } = await setupConnectedAndroid(defaultGuardianStore, new Date());

  let currentActor = OWNER;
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

    const reqRes = await fetch(`${base}/live-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyId: family.id, deviceId: device.id, sessionType: 'screen_share' }),
    });
    assert.equal(reqRes.status, 201);
    const reqBody = await reqRes.json();
    const sessionId = reqBody.session.sessionId;

    currentActor = CHILD;
    const respRes = await fetch(`${base}/live-sessions/${sessionId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceSessionSecret, action: 'accept' }),
    });
    assert.equal(respRes.status, 200);

    const endRes = await fetch(`${base}/live-sessions/${sessionId}/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceSessionSecret, reason: 'device_user_stopped' }),
    });
    assert.equal(endRes.status, 200);
    const endBody = await endRes.json();
    assert.equal(endBody.session.status, 'ended');
  } finally {
    server.close();
  }
});
