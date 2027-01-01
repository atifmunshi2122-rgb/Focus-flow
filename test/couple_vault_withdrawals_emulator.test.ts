import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDocs,
  getFirestore,
  onSnapshot,
  setDoc,
  terminate,
} from 'firebase/firestore';
import { getAdminFirestore, getServiceAccountInfo } from '../server/firebaseAdmin.ts';
import type { VaultSummary } from '../src/types/vault.ts';

const PROJECT_ID = 'test-rules-project';
const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  'ai-studio-focusflowfinance-34a065b9-d0d0-4728-b07d-d2b9028624a8';
const REST_BASE_URL = `http://${HOST}/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator host not detected (run via firebase emulators:exec --only firestore)'
  : false;

function makeJwt(uid: string): string {
  const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const p = {
    sub: uid,
    user_id: uid,
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    email: `${uid}@example.com`,
    email_verified: true,
  };
  return `${h}.${Buffer.from(JSON.stringify(p)).toString('base64url')}.`;
}

async function clientFsReq(docPath: string, method: 'GET' | 'PATCH', uid: string | null, fields?: Record<string, unknown>) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = `Bearer ${makeJwt(uid)}`;
  return fetch(`${REST_BASE_URL}/${docPath}`, {
    method,
    headers,
    body: fields ? JSON.stringify({ fields }) : undefined,
  });
}

test('Couple Vault Dual-Partner Withdrawal E2E QA Audit (Real HTTP Routes + Firestore Emulator + Rules + Concurrency + 2-Client Sync)', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const app = (await import('../server/serverless.ts')).default;
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const apiBase = `http://127.0.0.1:${port}/api`;

  const ts = Date.now();
  const uidA = `qa_wdr_a_${ts}`;
  const uidB = `qa_wdr_b_${ts}`;
  const uidOutsider = `qa_wdr_out_${ts}`;
  const vaultId = `qa_wdr_v_${ts}`;
  const nowIso = new Date().toISOString();

  const tokA = makeJwt(uidA);
  const tokB = makeJwt(uidB);
  const tokOut = makeJwt(uidOutsider);

  // Seed vault with 100,000 paise contribution
  const vRef = adminDb.collection('sharedVaults').doc(vaultId);
  await vRef.set({
    id: vaultId,
    name: 'QA Couple Vault',
    description: 'End-to-end withdrawal audit',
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
    uid: uidA, email: `${uidA}@example.com`, name: 'Partner A', role: 'creator', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('members').doc(uidB).set({
    uid: uidB, email: `${uidB}@example.com`, name: 'Partner B', role: 'partner', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('contributions').doc('c_init').set({
    id: 'c_init', vaultId, contributedByUid: uidA, contributorName: 'Partner A',
    amountPaise: 100_000, description: 'Initial savings', date: '2026-12-31', createdAt: nowIso, status: 'active',
  });

  // Set up real-time Firestore client listener for Partner B (simulating second device)
  const [host, portStr] = HOST.split(':');
  const adminProjectId = getServiceAccountInfo().projectId || PROJECT_ID;
  const clientAppB = initializeApp({ projectId: adminProjectId }, `qa-client-b-${ts}`);
  const fsB = getFirestore(clientAppB);
  connectFirestoreEmulator(fsB, host, Number(portStr), {
    mockUserToken: { user_id: uidB, sub: uidB },
  });

  let observedWithdrawalCountB = 0;
  const unsubB = onSnapshot(collection(fsB, `sharedVaults/${vaultId}/withdrawalRequests`), (snap) => {
    observedWithdrawalCountB = snap.size;
  });

  try {
    // 1. Partner A creates withdrawal request for 40,000 paise
    const createRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ amountPaise: 40_000, reason: 'Flight tickets', requestId: 'qa_idemp_1' }),
    });
    assert.equal(createRes.status, 201);
    const createData = (await createRes.json()) as { withdrawalRequest: any; summary: VaultSummary; idempotent: boolean };
    assert.equal(createData.withdrawalRequest.status, 'pending');
    assert.equal(createData.summary.currentBalancePaise, 100_000);
    assert.equal(createData.summary.pendingWithdrawalPaise, 40_000);
    assert.equal(createData.summary.availableForWithdrawalPaise, 60_000);

    const w1Id = createData.withdrawalRequest.id;

    // 9. Idempotency: repeated request with same idempotency key does NOT create duplicate
    const retryRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ amountPaise: 40_000, reason: 'Flight tickets', requestId: 'qa_idemp_1' }),
    });
    assert.equal(retryRes.status, 200);
    const retryData = (await retryRes.json()) as { withdrawalRequest: any; idempotent: boolean };
    assert.equal(retryData.idempotent, true);
    assert.equal(retryData.withdrawalRequest.id, w1Id);

    // 2. Partner A must NEVER be able to approve their own request via direct API
    const selfAppRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${w1Id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({}),
    });
    assert.equal(selfAppRes.status, 403);

    // 11. Unauthorized user / non-member cannot read via Firestore rules or mutate via API
    const outApiRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${w1Id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokOut}` },
      body: JSON.stringify({}),
    });
    assert.equal(outApiRes.status, 403);

    const outFsRead = await clientFsReq(`sharedVaults/${vaultId}/withdrawalRequests/${w1Id}`, 'GET', uidOutsider);
    assert.equal(outFsRead.status, 403);

    // Firestore rules: even a vault member cannot directly forge/write withdrawalRequests in Firestore
    const forgedClientWrite = await clientFsReq(
      `sharedVaults/${vaultId}/withdrawalRequests/forged_1`,
      'PATCH',
      uidA,
      { status: { stringValue: 'approved' } }
    );
    assert.equal(forgedClientWrite.status, 403);

    // 10. Two simultaneous withdrawal requests of 40,000 each against 60,000 available -> at most 1 succeeds!
    const [sim1, sim2] = await Promise.all([
      fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
        body: JSON.stringify({ amountPaise: 40_000, reason: 'Race 1', requestId: 'race_w1' }),
      }),
      fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB}` },
        body: JSON.stringify({ amountPaise: 40_000, reason: 'Race 2', requestId: 'race_w2' }),
      }),
    ]);
    const simStatuses = [sim1.status, sim2.status].sort();
    assert.deepEqual(simStatuses, [201, 409], 'Concurrent withdrawals exceeding available balance must serialize and reject one');

    // Find which race succeeded and cancel/reject it so we have clean state
    const sim1Json = (await sim1.json()) as any;
    const sim2Json = (await sim2.json()) as any;
    const raceWinner = sim1.status === 201 ? { id: sim1Json.withdrawalRequest.id, tok: tokA } : { id: sim2Json.withdrawalRequest.id, tok: tokB };

    // 4. Requester cancels race winner -> releases reserved amount
    const cancelRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${raceWinner.id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${raceWinner.tok}` },
    });
    assert.equal(cancelRes.status, 200);
    const cancelData = (await cancelRes.json()) as { withdrawalRequest: any; summary: VaultSummary };
    assert.equal(cancelData.withdrawalRequest.status, 'cancelled');
    assert.equal(cancelData.summary.currentBalancePaise, 100_000);
    assert.equal(cancelData.summary.availableForWithdrawalPaise, 60_000);

    // 3 & 7. Partner B approves w1Id -> current balance reduces by 40,000 once
    const [app1, app2] = await Promise.all([
      fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${w1Id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB}` },
        body: JSON.stringify({ requestId: 'app_once_1' }),
      }),
      fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${w1Id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB}` },
        body: JSON.stringify({ requestId: 'app_once_2' }),
      }),
    ]);
    const appStatuses = [app1.status, app2.status].sort();
    assert.deepEqual(appStatuses, [200, 409], 'Concurrent approvals on same request must approve exactly once');

    // 8. Re-fetch / refresh preserves exact state & balance for both partners
    const refreshedSnap = await vRef.collection('withdrawalRequests').get();
    const approvedDocs = refreshedSnap.docs.filter((d) => d.data().status === 'approved');
    assert.equal(approvedDocs.length, 1);

    const refreshResB = await fetch(`${apiBase}/joint-vaults/${vaultId}`, {
      headers: { Authorization: `Bearer ${tokB}` },
    });
    assert.equal(refreshResB.status, 200);
    const refreshJsonB = (await refreshResB.json()) as VaultSummary;
    assert.equal(refreshJsonB.currentBalancePaise, 60_000);
    assert.equal(refreshJsonB.totalWithdrawnPaise, 40_000);

    // Wait briefly for Partner B realtime listener
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(observedWithdrawalCountB >= 2, true, 'Partner B realtime listener should observe withdrawal requests');

    // 6. Partner A creates another request (20,000) and Partner B rejects it -> balance stays 60,000
    const req3Res = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokA}` },
      body: JSON.stringify({ amountPaise: 20_000, reason: 'Shopping', requestId: 'qa_req_3' }),
    });
    assert.equal(req3Res.status, 201);
    const req3Id = ((await req3Res.json()) as any).withdrawalRequest.id;

    const rejRes = await fetch(`${apiBase}/joint-vaults/${vaultId}/withdrawals/${req3Id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB}` },
      body: JSON.stringify({ reason: 'Not needed now' }),
    });
    assert.equal(rejRes.status, 200);
    const rejData = (await rejRes.json()) as { withdrawalRequest: any; summary: VaultSummary };
    assert.equal(rejData.withdrawalRequest.status, 'rejected');
    assert.equal(rejData.summary.currentBalancePaise, 60_000);
    assert.equal(rejData.summary.availableForWithdrawalPaise, 60_000);
    assert.equal(rejData.summary.totalContributedPaise, 100_000);
    assert.equal(rejData.summary.totalWithdrawnPaise, 40_000);

    // 12. Verify existing contributions & activities preserved
    const actSnap = await vRef.collection('activity').get();
    const actTypes = actSnap.docs.map((d) => d.data().type);
    assert.ok(actTypes.includes('withdrawal_requested'));
    assert.ok(actTypes.includes('withdrawal_approved'));
    assert.ok(actTypes.includes('withdrawal_rejected'));
    assert.ok(actTypes.includes('withdrawal_cancelled'));
  } finally {
    unsubB();
    await terminate(fsB).catch(() => {});
    await deleteApp(clientAppB).catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
