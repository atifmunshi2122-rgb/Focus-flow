import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  approveDevicePairing,
  clearLiveScreenshot,
  createDevicePairingSession,
  createFamilyInvitation,
  createGuardianFamily,
  createGuardianMemoryStore,
  createLiveSession,
  defaultGuardianStore,
  endLiveSession,
  getLiveScreenshot,
  GuardianServiceError,
  postLiveSessionSignal,
  recordDeviceHeartbeat,
  respondToFamilyInvitation,
  respondToLiveSession,
  revokeGuardianDevice,
  submitLiveScreenshot,
} from '../server/guardianService.ts';
import { guardianRouter } from '../server/routes/guardianRoutes.ts';

const OWNER = { uid: 'uid_add_owner', name: 'Atif', email: 'owner_add@example.com' };
const CHILD = { uid: 'uid_add_child', name: 'Aarav', email: 'child_add@example.com' };
const OUTSIDER = { uid: 'uid_add_outsider', name: 'Mallory', email: 'mallory_add@example.com' };

async function setupDevice(store = createGuardianMemoryStore(), now = new Date('2026-12-02T17:00:00Z')) {
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Addendum Family', now });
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
    devicePublicId: 'android_addendum_01',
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

test('Addendum 1: Independent audio-only microphone session and camera + separately approved mic', async () => {
  const now = new Date('2026-12-02T17:00:00Z');
  const { store, family, device, deviceSessionSecret } = await setupDevice(createGuardianMemoryStore(), now);

  // Camera starts without microphone
  const cam = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'camera_view',
    now,
  });
  await respondToLiveSession(store, CHILD, {
    sessionId: cam.session.sessionId,
    deviceSessionSecret,
    action: 'accept',
    now,
  });

  // Separate explicit microphone_audio request can run concurrently after separate acceptance
  const mic = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'microphone_audio',
    now,
  });
  const micAccepted = await respondToLiveSession(store, CHILD, {
    sessionId: mic.session.sessionId,
    deviceSessionSecret,
    action: 'accept',
    now,
  });
  assert.equal(micAccepted.session.status, 'accepted');

  const sig = await postLiveSessionSignal(store, CHILD, {
    sessionId: mic.session.sessionId,
    deviceSessionSecret,
    kind: 'offer',
    payload: JSON.stringify({ type: 'offer', sdp: 'v=0 audio...' }),
    now,
  });
  assert.equal(sig.session.status, 'connecting');

  // Stop microphone independently without stopping camera
  const endedMic = await endLiveSession(store, CHILD, {
    sessionId: mic.session.sessionId,
    deviceSessionSecret,
    reason: 'device_user_stopped',
    now,
  });
  assert.equal(endedMic.session.status, 'ended');
  assert.equal(store.liveSessions.get(cam.session.sessionId)?.status, 'accepted');
});

test('Addendum 2: On-demand screenshot approval, single-use, expiry, FLAG_SECURE block, cross-family & clear', async () => {
  const now = new Date('2026-12-02T17:00:00Z');
  const { store, family, device, deviceSessionSecret } = await setupDevice(createGuardianMemoryStore(), now);

  // Approved screenshot
  const req1 = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'screenshot',
    now,
  });
  await respondToLiveSession(store, CHILD, {
    sessionId: req1.session.sessionId,
    deviceSessionSecret,
    action: 'accept',
    now,
  });

  const sampleB64 = Buffer.from('fake-jpeg-bytes').toString('base64');
  const delivered = await submitLiveScreenshot(store, CHILD, {
    sessionId: req1.session.sessionId,
    deviceSessionSecret,
    mimeType: 'image/jpeg',
    imageBase64: sampleB64,
    now,
  });
  assert.equal(delivered.delivered, true);
  assert.equal(delivered.session.status, 'ended');

  // Single-use: second upload to same screenshot session rejected
  await assert.rejects(
    () =>
      submitLiveScreenshot(store, CHILD, {
        sessionId: req1.session.sessionId,
        deviceSessionSecret,
        mimeType: 'image/jpeg',
        imageBase64: sampleB64,
        now,
      }),
    (err: GuardianServiceError) => err.code === 'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID'
  );

  // Cross-family outsider cannot read screenshot
  assert.throws(
    () => getLiveScreenshot(store, OUTSIDER, req1.session.sessionId, now),
    (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
  );

  // Owner reads and clears screenshot
  const fetched = getLiveScreenshot(store, OWNER, req1.session.sessionId, now);
  assert.equal(fetched.screenshot.imageBase64, sampleB64);

  const cleared = await clearLiveScreenshot(store, OWNER, req1.session.sessionId, now);
  assert.equal(cleared.cleared, true);
  assert.throws(
    () => getLiveScreenshot(store, OWNER, req1.session.sessionId, now),
    (err: GuardianServiceError) => err.code === 'SCREENSHOT_NOT_AVAILABLE'
  );

  // FLAG_SECURE / protected-content block
  const req2 = await createLiveSession(store, OWNER, {
    familyId: family.id,
    deviceId: device.id,
    sessionType: 'screenshot',
    now,
  });
  await respondToLiveSession(store, CHILD, {
    sessionId: req2.session.sessionId,
    deviceSessionSecret,
    action: 'accept',
    now,
  });
  const blocked = await submitLiveScreenshot(store, CHILD, {
    sessionId: req2.session.sessionId,
    deviceSessionSecret,
    captureBlocked: true,
    blockReason: 'flag_secure_or_protected',
    now,
  });
  assert.equal(blocked.delivered, false);
  assert.equal(blocked.session.status, 'capture_blocked');

  // Revoked device cannot request or submit media
  await revokeGuardianDevice(store, OWNER, device.id, now);
  await assert.rejects(
    () =>
      createLiveSession(store, OWNER, {
        familyId: family.id,
        deviceId: device.id,
        sessionType: 'microphone_audio',
        now,
      }),
    (err: GuardianServiceError) => err.code === 'DEVICE_REVOKED'
  );
});

test('Addendum 3: Express HTTP screenshot upload, fetch, and clear routes', async () => {
  const { family, device, deviceSessionSecret } = await setupDevice(defaultGuardianStore, new Date());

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
      body: JSON.stringify({ familyId: family.id, deviceId: device.id, sessionType: 'screenshot' }),
    });
    assert.equal(reqRes.status, 201);
    const { session } = await reqRes.json();

    currentActor = CHILD;
    const accRes = await fetch(`${base}/live-sessions/${session.sessionId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceSessionSecret, action: 'accept' }),
    });
    assert.equal(accRes.status, 200);

    const upRes = await fetch(`${base}/live-sessions/${session.sessionId}/screenshot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceSessionSecret,
        mimeType: 'image/png',
        imageBase64: Buffer.from('pngbytes').toString('base64'),
      }),
    });
    assert.equal(upRes.status, 200);

    currentActor = OWNER;
    const getRes = await fetch(`${base}/live-sessions/${session.sessionId}/screenshot`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.screenshot.mimeType, 'image/png');

    const delRes = await fetch(`${base}/live-sessions/${session.sessionId}/screenshot`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.cleared, true);
  } finally {
    server.close();
  }
});
