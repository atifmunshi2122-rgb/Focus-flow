import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAdminFirestore } from '../server/firebaseAdmin.ts';
import { vaultBackendService } from '../server/vaultBackendService.ts';

const PROJECT_ID = 'test-rules-project';
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  'ai-studio-focusflowfinance-34a065b9-d0d0-4728-b07d-d2b9028624a8';
const BASE_URL = `http://${HOST}/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator host not detected (run via firebase emulators:exec --only firestore)'
  : false;

function makeJwt(uid: string): string {
  const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const p = {
    sub: uid, user_id: uid, aud: PROJECT_ID, iss: `https://securetoken.google.com/${PROJECT_ID}`,
    iat: now, exp: now + 3600, auth_time: now, email: `${uid}@example.com`, email_verified: true,
  };
  return `${h}.${Buffer.from(JSON.stringify(p)).toString('base64url')}.`;
}

async function clientFsReq(docPath: string, method: 'GET' | 'PATCH', uid: string | null, fields?: Record<string, unknown>) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = `Bearer ${makeJwt(uid)}`;
  return fetch(`${BASE_URL}/${docPath}`, {
    method,
    headers,
    body: fields ? JSON.stringify({ fields }) : undefined,
  });
}

test('Couple Vaults Emulator: backend settlement authority, concurrency, idempotency, rules denial, and reversal ownership', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const ts = Date.now();
  const uidA = `cv_partner_a_${ts}`;
  const uidB = `cv_partner_b_${ts}`;
  const uidC = `cv_outsider_c_${ts}`;
  const vaultId = `cv_vault_${ts}`;
  const nowIso = new Date().toISOString();

  // Seed vault, 2 active members, 1 contribution, 1 expense (A paid 100_000 -> B owes A 50_000)
  const vRef = adminDb.collection('sharedVaults').doc(vaultId);
  await vRef.set({
    id: vaultId,
    name: 'Couple Savings',
    targetPaise: 500_000,
    monthlyTargetPaise: 50_000,
    currency: 'INR',
    createdBy: uidA,
    memberUids: [uidA, uidB],
    targetRatio: { [uidA]: 50, [uidB]: 50 },
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await vRef.collection('members').doc(uidA).set({
    uid: uidA, name: 'Partner A', role: 'creator', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('members').doc(uidB).set({
    uid: uidB, name: 'Partner B', role: 'partner', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('contributions').doc('contrib_a1').set({
    id: 'contrib_a1', vaultId, contributedByUid: uidA, contributorName: 'Partner A',
    amountPaise: 20_000, date: '2026-12-30', createdAt: nowIso, status: 'active',
  });
  await vRef.collection('expenses').doc('exp_a1').set({
    id: 'exp_a1', vaultId, paidByUid: uidA, payerName: 'Partner A',
    amountPaise: 100_000, description: 'Rent', date: '2026-12-30',
    splitMode: 'equal', memberShares: { [uidA]: 50_000, [uidB]: 50_000 },
    createdAt: nowIso, status: 'active',
  });

  // 1. Direct client-side forged settlement creation is DENIED by Firestore rules
  const forgedRes = await clientFsReq(`sharedVaults/${vaultId}/settlements/forged_1`, 'PATCH', uidB, {
    id: { stringValue: 'forged_1' },
    vaultId: { stringValue: vaultId },
    fromUid: { stringValue: uidB },
    toUid: { stringValue: uidA },
    amountPaise: { integerValue: '10000' },
    date: { stringValue: '2026-12-30' },
    createdAt: { stringValue: nowIso },
  });
  assert.equal(forgedRes.status, 403, 'Direct client settlement write must be denied by firestore.rules');

  // 2. Non-member cannot read vault financial data
  const outsiderRead = await clientFsReq(`sharedVaults/${vaultId}/expenses/exp_a1`, 'GET', uidC);
  assert.equal(outsiderRead.status, 403);

  // 3. Creditor (A) cannot settle, outsider (C) cannot settle, overpayment rejected
  await assert.rejects(
    () => vaultBackendService.recordVaultSettlement(vaultId, { id: uidA, name: 'Partner A' }, { toUid: uidB, amountPaise: 10_000 }),
    (err: any) => err.code === 'NOT_DEBTOR'
  );
  await assert.rejects(
    () => vaultBackendService.recordVaultSettlement(vaultId, { id: uidC, name: 'Outsider' }, { toUid: uidA, amountPaise: 10_000 }),
    (err: any) => err.code === 'NOT_A_MEMBER'
  );
  await assert.rejects(
    () => vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 60_000 }),
    (err: any) => err.code === 'EXCEEDS_OUTSTANDING_DEBT'
  );

  // 4. Duplicate requestId is idempotent
  const p1 = await vaultBackendService.recordVaultSettlement(
    vaultId,
    { id: uidB, name: 'Partner B' },
    { toUid: uidA, amountPaise: 20_000, requestId: 'idem_req_1' }
  );
  assert.equal(p1.idempotent, false);
  const p1Dup = await vaultBackendService.recordVaultSettlement(
    vaultId,
    { id: uidB, name: 'Partner B' },
    { toUid: uidA, amountPaise: 20_000, requestId: 'idem_req_1' }
  );
  assert.equal(p1Dup.idempotent, true);
  assert.equal(p1Dup.settlement.id, p1.settlement.id);

  // 5. Concurrent settlement attempts for remaining 30_000 -> at most 1 succeeds, 1 fails with ALREADY_SETTLED
  const [c1, c2] = await Promise.allSettled([
    vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 30_000, requestId: 'race_1' }),
    vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 30_000, requestId: 'race_2' }),
  ]);
  const fulfilled = [c1, c2].filter((r) => r.status === 'fulfilled');
  const rejected = [c1, c2].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  // 6. Reversal ownership in Firestore rules: Partner B cannot reverse Partner A's contribution
  const badRev = await clientFsReq(`sharedVaults/${vaultId}/contributions/contrib_a1`, 'PATCH', uidB, {
    status: { stringValue: 'reversed' },
    reversedByUid: { stringValue: uidB },
  });
  assert.equal(badRev.status, 403);
});
