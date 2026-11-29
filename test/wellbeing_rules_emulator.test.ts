import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPairingChallenge,
  listPairedDevices,
  quarantineForeignOrUnownedEvents,
  unlinkPairedDevice,
  verifyCloudUploadOwnership,
  verifyPairingChallenge,
} from '../src/lib/wellbeing/devicePairing.ts';
import {
  bumpDeletionGeneration,
  enqueueSyncItem,
  loadUserSyncQueue,
  processUserSyncQueue,
  type StorageLike,
} from '../src/lib/wellbeing/offlineSyncQueue.ts';

const PROJECT_ID = 'test-wellbeing-rules-project';
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const BASE_URL = `http://${HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function getAuthToken(uid: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: uid,
      user_id: uid,
      aud: PROJECT_ID,
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      email: `${uid}@focusflow.test`,
      email_verified: true,
    })
  ).toString('base64url');
  return `${header}.${payload}.`;
}

function toFsValue(v: any): any {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

async function fsWrite(docPath: string, data: Record<string, any>, uid?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = `Bearer ${getAuthToken(uid)}`;
  return fetch(`${BASE_URL}/${docPath}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fields: toFsValue(data).mapValue.fields }),
  });
}

async function fsRead(docPath: string, uid?: string) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ${getAuthToken(uid)}`;
  return fetch(`${BASE_URL}/${docPath}`, { method: 'GET', headers });
}

async function fsDelete(docPath: string, uid?: string) {
  const headers: Record<string, string> = {};
  if (uid) headers.Authorization = `Bearer ${getAuthToken(uid)}`;
  return fetch(`${BASE_URL}/${docPath}`, { method: 'DELETE', headers });
}

const EMULATOR_RUNNING = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

before(async () => {
  if (!EMULATOR_RUNNING) return;
  const prodRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const proposalRules = fs.readFileSync(
    path.resolve('docs/DIGITAL_WELLBEING_FIRESTORE_RULES_PROPOSAL.rules'),
    'utf8'
  );
  const anchor = 'match /users/{userId} {';
  assert.ok(prodRules.includes(anchor), 'Expected match /users/{userId} in firestore.rules');
  const combinedRules = prodRules.replace(anchor, `${anchor}\n${proposalRules}`);

  const res = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT_ID}:securityRules`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rules: {
        files: [{ name: 'firestore.rules', content: combinedRules }],
      },
    }),
  });
  assert.equal(res.status, 200, `Failed to load isolated wellbeing rules into emulator: ${await res.text()}`);
});

test('Wellbeing Rules 1-5: Owner read/write allowed; Cross-UID & Unauthenticated rejected', { skip: !EMULATOR_RUNNING }, async () => {
  const validDay = {
    userId: 'user_a',
    schemaVersion: 2,
    dateStr: '2026-11-29',
    events: [],
    extensionSnapshot: {
      dateStr: '2026-11-29',
      syncedAt: '2026-11-29T12:00:00.000Z',
      domains: [{ domain: 'github.com', seconds: 600, category: 'study', visits: 3 }],
      idleSeconds: 60,
      deviceId: 'dev_a1',
    },
    deviceId: 'dev_a1',
    updatedAt: '2026-11-29T12:00:00.000Z',
  };

  // 1-2. Authenticated owner write + read
  const wRes = await fsWrite('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', validDay, 'user_a');
  assert.equal(wRes.status, 200);
  const rRes = await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_a');
  assert.equal(rRes.status, 200);

  // 3-4. Different UID read & write rejected
  assert.equal((await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_b')).status, 403);
  assert.equal(
    (await fsWrite('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', validDay, 'user_b')).status,
    403
  );

  // 5. Unauthenticated access rejected
  assert.equal((await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29')).status, 403);
});

test('Wellbeing Rules 6-11: Rejects forbidden nested fields, oversized arrays, bad device ownership, bad date & unauthorized delete', { skip: !EMULATOR_RUNNING }, async () => {
  // 6-7. Forbidden nested field (`fullUrl`) in extensionSnapshot rejected
  const leakyDay = {
    userId: 'user_a',
    schemaVersion: 2,
    dateStr: '2026-11-29',
    events: [],
    extensionSnapshot: {
      dateStr: '2026-11-29',
      syncedAt: '2026-11-29T12:00:00.000Z',
      domains: [],
      fullUrl: 'https://secret.example/token=xyz',
    },
    deviceId: 'dev_a1',
    updatedAt: '2026-11-29T12:00:00.000Z',
  };
  assert.equal(
    (await fsWrite('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', leakyDay, 'user_a')).status,
    403
  );

  // 8. Oversized payload (>150 events) rejected
  const oversized = {
    userId: 'user_a',
    schemaVersion: 2,
    dateStr: '2026-11-29',
    events: Array.from({ length: 155 }, (_, i) => `ev_${i}`),
    extensionSnapshot: null,
    deviceId: 'dev_a1',
    updatedAt: '2026-11-29T12:00:00.000Z',
  };
  assert.equal(
    (await fsWrite('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', oversized, 'user_a')).status,
    403
  );

  // 9. Invalid device ownership (deviceId mismatch) rejected
  assert.equal(
    (
      await fsWrite(
        'users/user_a/digitalWellbeing/syncMetadata/devices/dev_a1',
        { userId: 'user_a', deviceId: 'dev_OTHER' },
        'user_a'
      )
    ).status,
    403
  );

  // 10. Invalid date/timestamp format rejected
  assert.equal(
    (
      await fsWrite(
        'users/user_a/digitalWellbeing/dailySummaries/days/not-a-date',
        {
          userId: 'user_a',
          schemaVersion: 2,
          dateStr: 'not-a-date',
          events: [],
          extensionSnapshot: null,
          deviceId: 'dev_a1',
          updatedAt: '2026-11-29T12:00:00.000Z',
        },
        'user_a'
      )
    ).status,
    403
  );

  // 11. Unauthorized delete rejected, owner delete allowed
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_b')).status, 403);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_a')).status, 200);
});

test('Wellbeing Rules 12-14: Existing Finance, SheetHub & Shared Vault rules remain intact', { skip: !EMULATOR_RUNNING }, async () => {
  // 12. Existing Finance owner write allowed, cross-UID denied
  const expPayload = {
    id: 'exp_1',
    userId: 'user_a',
    type: 'variable',
    categoryId: 'cat_food',
    amountPaise: 15000,
    date: '2026-11-29',
    description: 'Lunch',
    paymentMethod: 'upi_bank',
  };
  assert.equal((await fsWrite('users/user_a/expenses/exp_1', expPayload, 'user_a')).status, 200);
  assert.equal((await fsRead('users/user_a/expenses/exp_1', 'user_b')).status, 403);

  // 13. Existing SheetHub cross-UID denied
  assert.equal((await fsRead('users/user_a/sheet_connections/conn_1', 'user_b')).status, 403);

  // 14. Existing Shared Vault unauthenticated denied
  assert.equal((await fsRead('sharedVaults/vault_1')).status, 403);
});

test('Wellbeing Rules 15-17: Two-user isolation, unlink, and full Digital Wellbeing deletion preserve core FocusFlow data', { skip: !EMULATOR_RUNNING }, async () => {
  // Seed unrelated core FocusFlow data for user_a
  assert.equal((await fsWrite('users/user_a/expenses/exp_preserve', { id: 'exp_preserve', userId: 'user_a', type: 'variable', categoryId: 'cat_food', amountPaise: 5000, date: '2026-11-29', description: 'Coffee', paymentMethod: 'upi_bank' }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/tasks/t_preserve', { id: 't_preserve', userId: 'user_a', title: 'Revise COA', priority: 'high', status: 'todo', estimatedPomodoros: 2 }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/habits/h_preserve', { id: 'h_preserve', userId: 'user_a', title: 'Read 20m', frequency: 'daily', targetDaysPerWeek: 7 }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/study_subjects/sub_preserve', { id: 'sub_preserve', userId: 'user_a', code: 'COA101', name: 'Computer Architecture' }, 'user_a')).status, 200);

  // Seed Digital Wellbeing docs for user_a and user_b using exact schema paths
  assert.equal((await fsWrite('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a', { deviceId: 'dev_a', userId: 'user_a', platform: 'macos', revoked: false }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/digitalWellbeing/domainStats/domains/github_com', { userId: 'user_a', domain: 'github.com', seconds: 1200, visits: 4, category: 'study', updatedAt: '2026-11-29T12:00:00.000Z' }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', { userId: 'user_a', schemaVersion: 2, dateStr: '2026-11-29', events: [], extensionSnapshot: null, deviceId: 'dev_a', updatedAt: '2026-11-29T12:00:00.000Z' }, 'user_a')).status, 200);
  assert.equal((await fsWrite('users/user_a/digitalWellbeing/settings', { userId: 'user_a', schemaVersion: 2, trackingEnabled: true }, 'user_a')).status, 200);

  assert.equal((await fsWrite('users/user_b/digitalWellbeing/syncMetadata/devices/dev_b', { deviceId: 'dev_b', userId: 'user_b', platform: 'windows', revoked: false }, 'user_b')).status, 200);

  // Cross-UID isolation check
  assert.equal((await fsRead('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a', 'user_b')).status, 403);
  assert.equal((await fsRead('users/user_b/digitalWellbeing/syncMetadata/devices/dev_b', 'user_a')).status, 403);

  // Device unlink (delete) by owner allowed, cross-UID denied
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a', 'user_b')).status, 403);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a', 'user_a')).status, 200);

  // Full Digital Wellbeing deletion for user_a
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/domainStats/domains/github_com', 'user_a')).status, 200);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_a')).status, 200);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/settings', 'user_a')).status, 200);

  // Repeated deletion is idempotent and User A cannot delete User B's data
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/settings', 'user_a')).status, 200);
  assert.equal((await fsDelete('users/user_b/digitalWellbeing/syncMetadata/devices/dev_b', 'user_a')).status, 403);

  // Read back Emulator state to confirm deleted Digital Wellbeing docs are actually gone (404)
  assert.equal((await fsRead('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a', 'user_a')).status, 404);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/domainStats/domains/github_com', 'user_a')).status, 404);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-29', 'user_a')).status, 404);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/settings', 'user_a')).status, 404);

  // Verify user_b data and all unrelated user_a collections remain intact
  assert.equal((await fsRead('users/user_b/digitalWellbeing/syncMetadata/devices/dev_b', 'user_b')).status, 200);
  assert.equal((await fsRead('users/user_a/expenses/exp_preserve', 'user_a')).status, 200);
  assert.equal((await fsRead('users/user_a/tasks/t_preserve', 'user_a')).status, 200);
  assert.equal((await fsRead('users/user_a/habits/h_preserve', 'user_a')).status, 200);
  assert.equal((await fsRead('users/user_a/study_subjects/sub_preserve', 'user_a')).status, 200);
});

test('App-Level Integration 18-20: Real Pairing, Offline Queue Recovery, Account Switch & Deletion Orchestration against Firestore Emulator', { skip: !EMULATOR_RUNNING }, async () => {
  const backing = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => (backing.has(k) ? backing.get(k)! : null),
    setItem: (k, v) => { backing.set(k, v); },
    removeItem: (k) => { backing.delete(k); },
  };

  // 18. Pairing & Ownership (User A / Device A vs User B / Device B)
  const challenge = createPairingChallenge('user_a', 1000, storage);
  // Rate limiting after repeated invalid attempts
  for (let i = 0; i < 5; i++) {
    const failRes = verifyPairingChallenge({
      ownerUid: 'user_a',
      code: 'BADCODE',
      deviceId: 'dev_a_app',
      browserProfileId: 'prof_a',
      platform: 'chrome',
      nowMs: 1100 + i,
      storage,
    });
    assert.equal(failRes.ok, false);
  }
  const rateLimited = verifyPairingChallenge({
    ownerUid: 'user_a',
    code: challenge.code,
    deviceId: 'dev_a_app',
    browserProfileId: 'prof_a',
    platform: 'chrome',
    nowMs: 1200,
    storage,
  });
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.error, 'PAIRING_RATE_LIMITED');

  // Fresh challenge after rate-limit window expires
  const fresh = createPairingChallenge('user_a', 100_000, storage);
  const pairedA = verifyPairingChallenge({
    ownerUid: 'user_a',
    code: fresh.code,
    deviceId: 'dev_a_app',
    browserProfileId: 'prof_a',
    platform: 'chrome',
    nowMs: 100_500,
    storage,
  });
  assert.equal(pairedA.ok, true);

  // User A upload authorized and persisted to Emulator; User B upload of Device A rejected
  const ownOk = verifyCloudUploadOwnership({
    authUid: 'user_a',
    pairedOwnerUid: 'user_a',
    itemOwnerUid: 'user_a',
    deviceId: 'dev_a_app',
    pairedDevices: listPairedDevices('user_a', storage),
  });
  assert.equal(ownOk.ok, true);
  assert.equal((await fsWrite('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a_app', { deviceId: 'dev_a_app', userId: 'user_a', platform: 'macos', revoked: false }, 'user_a')).status, 200);

  const crossOwn = verifyCloudUploadOwnership({
    authUid: 'user_b',
    pairedOwnerUid: 'user_a',
    itemOwnerUid: 'user_a',
    deviceId: 'dev_a_app',
    pairedDevices: listPairedDevices('user_a', storage),
  });
  assert.equal(crossOwn.ok, false);

  // 19. Offline Queue -> Interrupted Upload -> Restart -> Network Restore -> Account Switch
  const enq = enqueueSyncItem({ uid: 'user_a', kind: 'daily_summary', dateStr: '2026-11-30', storage });
  assert.equal(enq.accepted, true);
  assert.equal(loadUserSyncQueue('user_a', storage).length, 1);

  // Simulated interrupted upload (executor returns false -> item stays queued)
  const interrupted = await processUserSyncQueue({
    activeUid: 'user_a',
    executor: async () => false,
    storage,
  });
  assert.equal(interrupted.remaining, 1);

  // Account switch to user_b does NOT drain or upload user_a's queue,
  // and unassigned local events (ownerUid: undefined/null) are quarantined (never attached to user_b)
  const qSwitch = quarantineForeignOrUnownedEvents({
    activeUid: 'user_b',
    events: [
      { id: 'ev_a1', ownerUid: 'user_a' },
      { id: 'ev_unassigned', ownerUid: undefined },
    ],
    storage,
  });
  assert.equal(qSwitch.owned.length, 0);
  assert.equal(qSwitch.quarantinedCount, 2);
  assert.equal(loadUserSyncQueue('user_a', storage).length, 1);

  // Network restored for user_a (after backoff window) -> writes to Firestore Emulator
  const restored = await processUserSyncQueue({
    activeUid: 'user_a',
    nowMs: Date.now() + 60_000,
    executor: async (item) => {
      const res = await fsWrite(
        `users/user_a/digitalWellbeing/dailySummaries/days/${item.dateStr}`,
        { userId: 'user_a', schemaVersion: 2, dateStr: item.dateStr, events: [], extensionSnapshot: null, deviceId: 'dev_a_app', updatedAt: '2026-11-30T00:00:00.000Z' },
        'user_a'
      );
      return res.status === 200;
    },
    storage,
  });
  assert.equal(restored.remaining, 0);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-30', 'user_a')).status, 200);

  // 20. Deletion Orchestration & Non-Resurrection
  enqueueSyncItem({ uid: 'user_a', kind: 'daily_summary', dateStr: '2026-11-30', storage });
  bumpDeletionGeneration('user_a', storage);
  const purged = await processUserSyncQueue({
    activeUid: 'user_a',
    executor: async () => true,
    storage,
  });
  assert.equal(purged.remaining, 0);

  assert.equal(unlinkPairedDevice('user_a', 'dev_a_app', storage), true);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a_app', 'user_a')).status, 200);
  assert.equal((await fsDelete('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-30', 'user_a')).status, 200);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/syncMetadata/devices/dev_a_app', 'user_a')).status, 404);
  assert.equal((await fsRead('users/user_a/digitalWellbeing/dailySummaries/days/2026-11-30', 'user_a')).status, 404);
});

