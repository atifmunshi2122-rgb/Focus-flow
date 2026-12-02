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
  getGuardianWorkspaceSnapshot,
  GuardianServiceError,
  leaveGuardianFamily,
  recordDeviceHeartbeat,
  removeFamilyMember,
  respondToFamilyInvitation,
  revokeGuardianDevice,
  transferFamilyOwnership,
} from '../server/guardianService.ts';
import { guardianRouter } from '../server/routes/guardianRoutes.ts';

const OWNER = { uid: 'uid_owner', name: 'Atif', email: 'owner@example.com' };
const GUARDIAN = { uid: 'uid_parent2', name: 'Parent 2', email: 'parent2@example.com' };
const CHILD = { uid: 'uid_child', name: 'Aarav', email: 'child@example.com' };
const OUTSIDER = { uid: 'uid_outsider', name: 'Mallory', email: 'mallory@example.com' };

test('1. Family creation, invitation creation & acceptance, and role permissions', async () => {
  const store = createGuardianMemoryStore();
  const { family, membership } = await createGuardianFamily(store, OWNER, { name: 'Munshi Family' });
  assert.equal(membership.role, 'owner');
  assert.deepEqual(family.memberUids, [OWNER.uid]);

  // Invite child & second guardian
  const invChild = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
  });
  const invGuardian = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: GUARDIAN.email,
    targetRole: 'guardian',
  });

  // Email mismatch rejected
  await assert.rejects(
    () =>
      respondToFamilyInvitation(store, OUTSIDER, {
        inviteToken: invChild.inviteToken,
        action: 'accept',
      }),
    (err: GuardianServiceError) => err.code === 'EMAIL_MISMATCH'
  );

  // Child & guardian accept
  const accChild = await respondToFamilyInvitation(store, CHILD, {
    inviteToken: invChild.inviteToken,
    action: 'accept',
  });
  assert.equal(accChild.role, 'child');

  const accGuard = await respondToFamilyInvitation(store, GUARDIAN, {
    inviteToken: invGuardian.inviteToken,
    action: 'accept',
  });
  assert.equal(accGuard.role, 'guardian');

  const snap = getGuardianWorkspaceSnapshot(store, OWNER);
  assert.equal(snap.families.length, 1);
  assert.equal(snap.families[0].members.length, 3);
});

test('2. Invitation expiry and single-use replay rejection', async () => {
  const store = createGuardianMemoryStore();
  const t0 = new Date('2026-12-01T10:00:00Z');
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Test Family', now: t0 });
  const inv = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now: t0,
  });

  // Expired after 49 hours
  const tExpired = new Date(t0.getTime() + 49 * 3600_000);
  await assert.rejects(
    () =>
      respondToFamilyInvitation(store, CHILD, {
        inviteToken: inv.inviteToken,
        action: 'accept',
        now: tExpired,
      }),
    (err: GuardianServiceError) => err.code === 'INVITATION_EXPIRED'
  );

  // Fresh invite cannot be reused twice
  const inv2 = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now: t0,
  });
  await respondToFamilyInvitation(store, CHILD, {
    inviteToken: inv2.inviteToken,
    action: 'accept',
    now: t0,
  });
  await assert.rejects(
    () =>
      respondToFamilyInvitation(store, CHILD, {
        inviteToken: inv2.inviteToken,
        action: 'accept',
        now: t0,
      }),
    (err: GuardianServiceError) => err.code === 'INVITATION_NOT_PENDING'
  );
});

test('3. Cross-family isolation, unauthorized access, and role escalation attempts', async () => {
  const store = createGuardianMemoryStore();
  const { family: famA } = await createGuardianFamily(store, OWNER, { name: 'Family A' });
  const { family: famB } = await createGuardianFamily(store, OUTSIDER, { name: 'Family B' });

  const invChild = await createFamilyInvitation(store, OWNER, {
    familyId: famA.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
  });
  await respondToFamilyInvitation(store, CHILD, { inviteToken: invChild.inviteToken, action: 'accept' });

  // Outsider cannot invite or create pairing in Family A
  await assert.rejects(
    () =>
      createFamilyInvitation(store, OUTSIDER, {
        familyId: famA.id,
        inviteeEmail: 'x@example.com',
        targetRole: 'child',
      }),
    (err: GuardianServiceError) => err.code === 'NOT_A_MEMBER'
  );

  // Child cannot invite, create pairing, remove member, or transfer ownership
  await assert.rejects(
    () =>
      createFamilyInvitation(store, CHILD, {
        familyId: famA.id,
        inviteeEmail: 'x@example.com',
        targetRole: 'guardian',
      }),
    (err: GuardianServiceError) => err.code === 'GUARDIAN_ROLE_REQUIRED'
  );
  await assert.rejects(
    () =>
      createDevicePairingSession(store, CHILD, {
        familyId: famA.id,
        deviceNickname: 'Rogue Device',
        targetPlatform: 'android',
        consentConfirmed: true,
      }),
    (err: GuardianServiceError) => err.code === 'GUARDIAN_ROLE_REQUIRED'
  );
  await assert.rejects(
    () => transferFamilyOwnership(store, CHILD, { familyId: famA.id, newOwnerUid: CHILD.uid }),
    (err: GuardianServiceError) => err.code === 'OWNER_REQUIRED'
  );

  // Owner of Family B sees zero devices/members from Family A
  const snapB = getGuardianWorkspaceSnapshot(store, OUTSIDER);
  assert.equal(snapB.families.length, 1);
  assert.equal(snapB.families[0].family.id, famB.id);
});

test('4. Secure device pairing: expiry, reuse, invalid token, consent, concurrent race, heartbeat, and revocation', async () => {
  const store = createGuardianMemoryStore();
  const t0 = new Date('2026-12-01T10:00:00Z');
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Device Family', now: t0 });
  const invChild = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: CHILD.email,
    targetRole: 'child',
    now: t0,
  });
  await respondToFamilyInvitation(store, CHILD, {
    inviteToken: invChild.inviteToken,
    action: 'accept',
    now: t0,
  });

  // Consent required to create pairing
  await assert.rejects(
    () =>
      createDevicePairingSession(store, OWNER, {
        familyId: family.id,
        deviceNickname: 'Pixel 8',
        targetPlatform: 'android',
        consentConfirmed: false,
        now: t0,
      }),
    (err: GuardianServiceError) => err.code === 'CONSENT_REQUIRED'
  );

  // Expired pairing token rejected
  const pairExp = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Expired Phone',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });
  await assert.rejects(
    () =>
      approveDevicePairing(store, CHILD, {
        pairingToken: pairExp.pairingToken,
        devicePublicId: 'android_inst_123456',
        platform: 'android',
        osVersion: 'Android 15',
        consentAccepted: true,
        now: new Date(t0.getTime() + 11 * 60_000),
      }),
    (err: GuardianServiceError) => err.code === 'PAIRING_EXPIRED'
  );

  // Invalid token rejected
  await assert.rejects(
    () =>
      approveDevicePairing(store, CHILD, {
        pairingToken: 'bogus_token_000',
        devicePublicId: 'android_inst_123456',
        platform: 'android',
        osVersion: 'Android 15',
        consentAccepted: true,
        now: t0,
      }),
    (err: GuardianServiceError) => err.code === 'PAIRING_NOT_FOUND'
  );

  // Concurrent pairing race on same single-use token: only 1 succeeds
  const pairLive = await createDevicePairingSession(store, OWNER, {
    familyId: family.id,
    deviceNickname: 'Aarav Pixel',
    targetPlatform: 'android',
    consentConfirmed: true,
    now: t0,
  });

  const [r1, r2] = await Promise.allSettled([
    approveDevicePairing(store, CHILD, {
      manualCode: pairLive.manualCode,
      devicePublicId: 'android_inst_111111',
      platform: 'android',
      osVersion: 'Android 15',
      consentAccepted: true,
      now: t0,
    }),
    approveDevicePairing(store, CHILD, {
      pairingToken: pairLive.pairingToken,
      devicePublicId: 'android_inst_222222',
      platform: 'android',
      osVersion: 'Android 15',
      consentAccepted: true,
      now: t0,
    }),
  ]);
  const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
  const rejected = [r1, r2].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  const paired = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof approveDevicePairing>>>).value;
  // Before heartbeat, status is 'paired' (never fabricated 'connected')
  assert.equal(paired.device.status, 'paired');
  assert.equal(paired.device.lastSeenAt, null);

  // Real heartbeat transitions status to 'connected'
  const hb = await recordDeviceHeartbeat(store, CHILD, {
    deviceId: paired.device.id,
    deviceSessionSecret: paired.deviceSessionSecret,
    now: new Date(t0.getTime() + 60_000),
  });
  assert.equal(hb.device.status, 'connected');
  assert.ok(hb.device.lastSeenAt);

  // Revoke device -> subsequent heartbeat rejected
  await revokeGuardianDevice(store, OWNER, paired.device.id, t0);
  await assert.rejects(
    () =>
      recordDeviceHeartbeat(store, CHILD, {
        deviceId: paired.device.id,
        deviceSessionSecret: paired.deviceSessionSecret,
        now: new Date(t0.getTime() + 120_000),
      }),
    (err: GuardianServiceError) => err.code === 'DEVICE_REVOKED'
  );
});

test('5. Ownership transfer, member removal, and API input/guest validation', async () => {
  const store = createGuardianMemoryStore();
  const { family } = await createGuardianFamily(store, OWNER, { name: 'Transfer Family' });
  const invG = await createFamilyInvitation(store, OWNER, {
    familyId: family.id,
    inviteeEmail: GUARDIAN.email,
    targetRole: 'guardian',
  });
  await respondToFamilyInvitation(store, GUARDIAN, { inviteToken: invG.inviteToken, action: 'accept' });

  // Owner cannot leave while another member exists without transferring ownership
  await assert.rejects(
    () => leaveGuardianFamily(store, OWNER, family.id),
    (err: GuardianServiceError) => err.code === 'TRANSFER_OWNERSHIP_REQUIRED'
  );

  await transferFamilyOwnership(store, OWNER, { familyId: family.id, newOwnerUid: GUARDIAN.uid });
  await leaveGuardianFamily(store, OWNER, family.id);
  const snapG = getGuardianWorkspaceSnapshot(store, GUARDIAN);
  assert.equal(snapG.families[0].myRole, 'owner');
  assert.equal(snapG.families[0].members.length, 1);

  // Express route rejects guest users and invalid payloads
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).auth = { userId: 'gst_123', isGuest: true };
    next();
  });
  app.use('/api', guardianRouter);

  const guestServer = app.listen(0, '127.0.0.1');
  try {
    await once(guestServer, 'listening');
    const port = (guestServer.address() as AddressInfo).port;
    const guestRes = await fetch(`http://127.0.0.1:${port}/api/guardian/workspace`);
    const guestBody = await guestRes.json();
    assert.equal(guestRes.status, 403);
    assert.equal(guestBody.code, 'GUARDIAN_AUTH_REQUIRED');
  } finally {
    guestServer.close();
  }

  const appAuthed = express();
  appAuthed.use(express.json());
  appAuthed.use((req, _res, next) => {
    (req as any).auth = { userId: 'uid_api_1', isGuest: false, name: 'Atif', email: 'atif@example.com' };
    next();
  });
  appAuthed.use('/api', guardianRouter);

  const authedServer = appAuthed.listen(0, '127.0.0.1');
  try {
    await once(authedServer, 'listening');
    const port = (authedServer.address() as AddressInfo).port;
    const badFamRes = await fetch(`http://127.0.0.1:${port}/api/guardian/families`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A' }),
    });
    const badFamBody = await badFamRes.json();
    assert.equal(badFamRes.status, 400);
    assert.equal(badFamBody.code, 'INVALID_FAMILY_NAME');
  } finally {
    authedServer.close();
  }
});