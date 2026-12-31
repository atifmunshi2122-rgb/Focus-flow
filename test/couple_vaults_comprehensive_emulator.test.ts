import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  documentId,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  terminate,
  updateDoc,
} from 'firebase/firestore';
import { getAdminFirestore, getServiceAccountInfo } from '../server/firebaseAdmin.ts';
import { vaultBackendService } from '../server/vaultBackendService.ts';
import { buildVaultSummary } from '../src/lib/vaultIntelligence.ts';
import type {
  JointVault,
  VaultActivity,
  VaultContribution,
  VaultExpense,
  VaultMember,
  VaultSettlement,
  VaultSummary,
} from '../src/types/vault.ts';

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

test('Couple Vaults Adversarial Audit: 8000+8000 vs 10000 race, 2-client realtime sync, reversals, and 35-item pagination', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const ts = Date.now();
  const uidA = `cv_adv_a_${ts}`;
  const uidB = `cv_adv_b_${ts}`;
  const uidC = `cv_adv_c_${ts}`;
  const vaultId = `cv_adv_v_${ts}`;
  const nowIso = new Date().toISOString();

  // Seed vault with 10,000 paise debt (A paid 20,000 split 50/50 -> B owes A 10,000)
  const vRef = adminDb.collection('sharedVaults').doc(vaultId);
  await vRef.set({
    id: vaultId,
    name: 'Adversarial Vault',
    description: 'Audit',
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
    uid: uidA, email: 'a@test.com', name: 'Partner A', role: 'creator', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('members').doc(uidB).set({
    uid: uidB, email: 'b@test.com', name: 'Partner B', role: 'partner', status: 'active', joinedAt: nowIso,
  });
  await vRef.collection('contributions').doc('contrib_a1').set({
    id: 'contrib_a1', vaultId, contributedByUid: uidA, contributorName: 'Partner A',
    amountPaise: 20_000, description: 'Init', date: '2026-12-30', createdAt: nowIso, status: 'active',
  });
  await vRef.collection('expenses').doc('exp_a1').set({
    id: 'exp_a1', vaultId, paidByUid: uidA, payerName: 'Partner A',
    amountPaise: 20_000, description: 'Groceries', date: '2026-12-30',
    splitMode: 'equal', memberShares: { [uidA]: 10_000, [uidB]: 10_000 },
    createdAt: nowIso, status: 'active',
  });

  // 1. CRITICAL: Concurrent 8000 + 8000 against 10000 debt -> at most 1 succeeds, persisted sum <= 10000
  const [raceA, raceB] = await Promise.allSettled([
    vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 8_000, requestId: 'r_a' }),
    vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 8_000, requestId: 'r_b' }),
  ]);
  const raceFulfilled = [raceA, raceB].filter((r) => r.status === 'fulfilled');
  const raceRejected = [raceA, raceB].filter((r) => r.status === 'rejected');
  assert.equal(raceFulfilled.length, 1, 'Exactly one 8000 settlement must succeed against 10000 debt');
  assert.equal(raceRejected.length, 1, 'Second concurrent 8000 settlement must fail');

  const settleSnap = await vRef.collection('settlements').get();
  const totalSettled = settleSnap.docs.reduce((sum, d) => sum + Number(d.data().amountPaise || 0), 0);
  assert.equal(totalSettled, 8_000, 'Persisted settlements must never exceed 10000');

  // Settle remaining 2,000 + verify idempotency
  const rem = await vaultBackendService.recordVaultSettlement(
    vaultId,
    { id: uidB, name: 'Partner B' },
    { toUid: uidA, amountPaise: 2_000, requestId: 'r_rem' }
  );
  assert.equal(rem.idempotent, false);
  const remDup = await vaultBackendService.recordVaultSettlement(
    vaultId,
    { id: uidB, name: 'Partner B' },
    { toUid: uidA, amountPaise: 2_000, requestId: 'r_rem' }
  );
  assert.equal(remDup.idempotent, true);

  // 2. Direct client forged settlement denied + outsider read denied + reversal ownership
  const forgedRes = await clientFsReq(`sharedVaults/${vaultId}/settlements/forged_1`, 'PATCH', uidB, {
    id: { stringValue: 'forged_1' }, vaultId: { stringValue: vaultId },
    fromUid: { stringValue: uidB }, toUid: { stringValue: uidA },
    amountPaise: { integerValue: '100' }, date: { stringValue: '2026-12-30' }, createdAt: { stringValue: nowIso },
  });
  assert.equal(forgedRes.status, 403);
  assert.equal((await clientFsReq(`sharedVaults/${vaultId}/expenses/exp_a1`, 'GET', uidC)).status, 403);
  assert.equal((await clientFsReq(`sharedVaults/${vaultId}/contributions/contrib_a1`, 'PATCH', uidB, {
    status: { stringValue: 'reversed' }, reversedByUid: { stringValue: uidB },
  })).status, 403);

  // 3. Two independent authenticated Firestore clients realtime sync
  const [host, portStr] = HOST.split(':');
  const adminProjectId = getServiceAccountInfo().projectId || 'focus-flow-by-atif';
  const realUidA = `cv_rt_a_${ts}`;
  const realUidB = `cv_rt_b_${ts}`;
  const appA = initializeApp({ projectId: adminProjectId }, `client_a_${ts}`);
  const appB = initializeApp({ projectId: adminProjectId }, `client_b_${ts}`);
  const dbA = getFirestore(appA);
  const dbB = getFirestore(appB);
  connectFirestoreEmulator(dbA, host, Number(portStr), { mockUserToken: { user_id: realUidA, sub: realUidA } });
  connectFirestoreEmulator(dbB, host, Number(portStr), { mockUserToken: { user_id: realUidB, sub: realUidB } });

  try {
    const rtVaultId = `cv_rt_${ts}`;
    const rtRef = adminDb.collection('sharedVaults').doc(rtVaultId);
    await rtRef.set({
      id: rtVaultId, name: 'Realtime Vault', description: 'RT', targetPaise: 500_000, monthlyTargetPaise: 50_000,
      currency: 'INR', createdBy: realUidA, memberUids: [realUidA, realUidB],
      targetRatio: { [realUidA]: 50, [realUidB]: 50 }, status: 'active', createdAt: nowIso, updatedAt: nowIso,
    });
    await rtRef.collection('members').doc(realUidA).set({ uid: realUidA, email: 'a@rt.test', name: 'A', role: 'creator', status: 'active', joinedAt: nowIso });
    await rtRef.collection('members').doc(realUidB).set({ uid: realUidB, email: 'b@rt.test', name: 'B', role: 'partner', status: 'active', joinedAt: nowIso });
    await rtRef.collection('contributions').doc('rt_c1').set({
      id: 'rt_c1', vaultId: rtVaultId, contributedByUid: realUidA, contributorName: 'A',
      amountPaise: 20_000, description: 'Init', date: '2026-12-30', createdAt: nowIso, status: 'active',
    });

    const subscribeClient = (clientDb: ReturnType<typeof getFirestore>, targetVaultId: string, onSummary: (s: VaultSummary) => void) => {
      let v: JointVault | null = null;
      let m: VaultMember[] = [];
      let c: VaultContribution[] = [];
      let e: VaultExpense[] = [];
      let s: VaultSettlement[] = [];
      let a: VaultActivity[] = [];
      const loaded = { v: false, m: false, c: false, e: false, s: false, a: false };
      const emit = () => {
        if (loaded.v && loaded.m && loaded.c && loaded.e && loaded.s && loaded.a && v) {
          onSummary(buildVaultSummary(v, m, c, e, s, a));
        }
      };
      const unsubs = [
        onSnapshot(doc(clientDb, 'sharedVaults', targetVaultId), (snap) => { loaded.v = true; v = snap.exists() ? (snap.data() as JointVault) : null; emit(); }),
        onSnapshot(collection(clientDb, `sharedVaults/${targetVaultId}/members`), (snap) => { loaded.m = true; m = snap.docs.map((d) => d.data() as VaultMember); emit(); }),
        onSnapshot(collection(clientDb, `sharedVaults/${targetVaultId}/contributions`), (snap) => { loaded.c = true; c = snap.docs.map((d) => d.data() as VaultContribution); emit(); }),
        onSnapshot(collection(clientDb, `sharedVaults/${targetVaultId}/expenses`), (snap) => { loaded.e = true; e = snap.docs.map((d) => d.data() as VaultExpense); emit(); }),
        onSnapshot(collection(clientDb, `sharedVaults/${targetVaultId}/settlements`), (snap) => { loaded.s = true; s = snap.docs.map((d) => d.data() as VaultSettlement); emit(); }),
        onSnapshot(query(collection(clientDb, `sharedVaults/${targetVaultId}/activity`), orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'), limit(30)), (snap) => { loaded.a = true; a = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as VaultActivity); emit(); }),
      ];
      return () => unsubs.forEach((u) => u());
    };

    let latestA: VaultSummary | null = null;
    let latestB: VaultSummary | null = null;
    const unsubA = subscribeClient(dbA, rtVaultId, (sum) => { latestA = sum; });
    const unsubB = subscribeClient(dbB, rtVaultId, (sum) => { latestB = sum; });

    await new Promise((r) => setTimeout(r, 900));
    const snapB1 = latestB as VaultSummary | null;
    assert.ok(latestA && snapB1, 'Both authenticated clients received initial gated summary');
    assert.equal(snapB1.totalContributedPaise, 20_000);

    // Add a contribution to child subcollection ONLY (without touching parent vault doc) -> Client B updates!
    await rtRef.collection('contributions').doc('rt_c2').set({
      id: 'rt_c2', vaultId: rtVaultId, contributedByUid: realUidA, contributorName: 'A',
      amountPaise: 15_000, description: 'Live sync', date: '2026-12-30', createdAt: nowIso, status: 'active',
    });
    await new Promise((r) => setTimeout(r, 600));
    const snapB2 = latestB as VaultSummary | null;
    assert.equal(snapB2!.totalContributedPaise, 35_000, 'Partner B received child contribution update without parent doc write');

    // Unsubscribe cleanly (no further updates after cleanup)
    unsubA();
    unsubB();
    const prevTotal = snapB2!.totalContributedPaise;
    await rtRef.collection('contributions').doc('rt_c3').set({
      id: 'rt_c3', vaultId: rtVaultId, contributedByUid: realUidA, contributorName: 'A',
      amountPaise: 5_000, description: 'Post unsub', date: '2026-12-30', createdAt: nowIso, status: 'active',
    });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((latestB as VaultSummary | null)!.totalContributedPaise, prevTotal, 'Unsubscribed client must not receive updates');

    // 4. Activity ordering & pagination (>30 records + identical timestamps + legacy doc WITHOUT id field)
    const batch = adminDb.batch();
    batch.set(rtRef.collection('activity').doc('act_legacy_no_id'), {
      // Intentionally omits `id` field to test legacy doc compatibility
      vaultId: rtVaultId, actorUid: realUidA, actorName: 'A', type: 'contribution_added',
      title: 'Legacy No-ID', description: 'Legacy activity without id field', amountPaise: 100, timestamp: '2026-12-30T12:00:00.000Z',
    });
    for (let i = 0; i < 35; i++) {
      const identicalTs = i >= 8 && i <= 12 ? '2026-12-30T12:00:00.000Z' : `2026-12-30T11:${String(i).padStart(2, '0')}:00.000Z`;
      const actId = `act_page_${String(i).padStart(2, '0')}`;
      batch.set(rtRef.collection('activity').doc(actId), {
        id: actId, vaultId: rtVaultId, actorUid: realUidA, actorName: 'A', type: 'contribution_added',
        title: `Act ${i}`, description: `Item ${i}`, amountPaise: 100, timestamp: identicalTs,
      });
    }
    await batch.commit();

    const seenIds = new Set<string>();
    let cursor: { timestamp: string; id: string } | null = null;
    for (let p = 0; p < 4; p++) {
      const actCol = collection(dbA, `sharedVaults/${rtVaultId}/activity`);
      const snap: import('firebase/firestore').QuerySnapshot = await getDocs(
        cursor
          ? query(actCol, orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'), startAfter(cursor.timestamp, cursor.id), limit(10))
          : query(actCol, orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'), limit(10))
      );
      for (const d of snap.docs) {
        assert.equal(seenIds.has(d.id), false, `Duplicate activity ID ${d.id} across pages`);
        seenIds.add(d.id);
      }
      const lastDoc = snap.docs[snap.docs.length - 1];
      const last = lastDoc?.data() as VaultActivity | undefined;
      cursor = lastDoc && last ? { timestamp: last.timestamp, id: lastDoc.id } : null;
    }
    assert.equal(seenIds.size, 36, 'All 36 activity items (including legacy no-id doc) paginated with zero duplicates/skips');
    assert.equal(seenIds.has('act_legacy_no_id'), true, 'Legacy doc without id field must not be excluded');

    // 4b. Direct Firestore Client SDK setDoc (create) & updateDoc (update) on settlements MUST be denied
    await rtRef.collection('settlements').doc('existing_stl_1').set({
      id: 'existing_stl_1', vaultId: rtVaultId, fromUid: realUidB, fromName: 'B',
      toUid: realUidA, toName: 'A', amountPaise: 1000, date: '2026-12-30', notes: 'Admin seeded', createdAt: nowIso,
    });
    await assert.rejects(
      () =>
        setDoc(doc(dbB, 'sharedVaults', rtVaultId, 'settlements', 'forged_sdk_create'), {
          id: 'forged_sdk_create', vaultId: rtVaultId, fromUid: realUidB, fromName: 'B',
          toUid: realUidA, toName: 'A', amountPaise: 500, date: '2026-12-30', notes: 'Forged', createdAt: nowIso,
        }),
      (err: any) => err?.code === 'permission-denied'
    );
    await assert.rejects(
      () => updateDoc(doc(dbB, 'sharedVaults', rtVaultId, 'settlements', 'existing_stl_1'), { amountPaise: 99999 }),
      (err: any) => err?.code === 'permission-denied'
    );

    // 4c. Expense creation WITHOUT memberShares, with partial single-member share, or mismatched sum MUST be denied
    await assert.rejects(
      () =>
        setDoc(doc(dbA, 'sharedVaults', rtVaultId, 'expenses', 'exp_missing_shares'), {
          id: 'exp_missing_shares',
          vaultId: rtVaultId,
          paidByUid: realUidA,
          payerName: 'A',
          amountPaise: 10_000,
          description: 'No shares',
          date: '2026-12-30',
          splitMode: 'equal',
          createdAt: nowIso,
          status: 'active',
        }),
      (err: any) => err?.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        setDoc(doc(dbA, 'sharedVaults', rtVaultId, 'expenses', 'exp_single_share'), {
          id: 'exp_single_share',
          vaultId: rtVaultId,
          paidByUid: realUidA,
          payerName: 'A',
          amountPaise: 10_000,
          description: 'Single share in 2-member vault',
          date: '2026-12-30',
          splitMode: 'equal',
          memberShares: { [realUidA]: 5_000 },
          createdAt: nowIso,
          status: 'active',
        }),
      (err: any) => err?.code === 'permission-denied'
    );
    await assert.rejects(
      () =>
        setDoc(doc(dbA, 'sharedVaults', rtVaultId, 'expenses', 'exp_bad_sum'), {
          id: 'exp_bad_sum',
          vaultId: rtVaultId,
          paidByUid: realUidA,
          payerName: 'A',
          amountPaise: 10_000,
          description: 'Bad sum',
          date: '2026-12-30',
          splitMode: 'custom',
          memberShares: { [realUidA]: 2_000, [realUidB]: 3_000 },
          createdAt: nowIso,
          status: 'active',
        }),
      (err: any) => err?.code === 'permission-denied'
    );

    // 4d. Authenticated outsider HTTP POST /api/joint-vaults/:vaultId/settlements returns exact 403
    const app = (await import('../server/serverless.ts')).default;
    const outsiderToken = (() => {
      const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const now = Math.floor(Date.now() / 1000);
      const p = Buffer.from(
        JSON.stringify({
          sub: 'u_real_outsider_http',
          user_id: 'u_real_outsider_http',
          email: 'outsider@example.com',
          aud: 'test-rules-project',
          iss: 'https://securetoken.google.com/test-rules-project',
          iat: now,
          exp: now + 3600,
        })
      ).toString('base64url');
      return `${h}.${p}.`;
    })();
    const httpServer = app.listen(0);
    const httpPort = (httpServer.address() as any).port;
    try {
      const outRes = await fetch(`http://127.0.0.1:${httpPort}/api/joint-vaults/${vaultId}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outsiderToken}` },
        body: JSON.stringify({ toUid: uidA, amountPaise: 100 }),
      });
      assert.equal(outRes.status, 403, `Expected exact 403 for outsider settlement, got ${outRes.status}`);
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }

    // 4e. Exercise actual firestoreService.subscribeToVault() & getVaultActivityPage() against emulator
    const { getApps, initializeApp: initDefaultApp } = await import('firebase/app');
    const defaultApp = getApps().find((a) => a.name === '[DEFAULT]')
      || initDefaultApp({ apiKey: 'demo-emulator-key', projectId: 'test-rules-project' });
    const { db: svcDb } = await import('../src/lib/firebase.ts');
    if (svcDb) {
      connectFirestoreEmulator(svcDb, host, Number(portStr), { mockUserToken: { user_id: realUidA, sub: realUidA } });
      const { firestoreService } = await import('../src/lib/firestoreService.ts');
      const svcPage = await firestoreService.getVaultActivityPage(rtVaultId, 10);
      assert.equal(svcPage.items.length, 10);
      assert.ok(svcPage.nextCursor);

      let svcSummary: VaultSummary | null = null;
      const unsubSvc = firestoreService.subscribeToVault(rtVaultId, (s) => {
        svcSummary = s;
      });
      for (let i = 0; i < 40 && !(svcSummary && (svcSummary as VaultSummary).vault.id === rtVaultId); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal((svcSummary as VaultSummary | null)!.vault.id, rtVaultId);
      unsubSvc();

      // Atomic createJointVault (vault + creator member + vault_created activity in one batch)
      const createdVault = await firestoreService.createJointVault(
        { uid: realUidA, email: 'a@example.com', displayName: 'Partner A' } as any,
        { name: 'Atomic Batch Vault', targetPaise: 50_000, currency: 'INR' }
      );
      const createdSnap = await adminDb.collection('sharedVaults').doc(createdVault.id).get();
      const createdMemberSnap = await adminDb.collection('sharedVaults').doc(createdVault.id).collection('members').doc(realUidA).get();
      const createdActsSnap = await adminDb.collection('sharedVaults').doc(createdVault.id).collection('activity').get();
      assert.equal(createdSnap.exists, true);
      assert.equal(createdMemberSnap.exists, true);
      assert.equal(createdActsSnap.docs.some((d) => d.data().type === 'vault_created'), true);

      // Atomic updateVaultRatio (updates targetRatio + logs ratio_updated activity)
      await firestoreService.updateVaultRatio(
        { uid: realUidA, displayName: 'Partner A' } as any,
        rtVaultId,
        { [realUidA]: 60, [realUidB]: 40 }
      );
      const ratioActsSnap = await rtRef.collection('activity').where('type', '==', 'ratio_updated').get();
      assert.equal(ratioActsSnap.empty, false, 'updateVaultRatio must log ratio_updated activity');

      // Realtime vault switch: subscribe to createdVault.id after unsubscribing rtVaultId
      let switchedSummary: VaultSummary | null = null;
      const unsubSwitch = firestoreService.subscribeToVault(createdVault.id, (s) => {
        switchedSummary = s;
      });
      for (let i = 0; i < 40 && !(switchedSummary && (switchedSummary as VaultSummary).vault.id === createdVault.id); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal((switchedSummary as VaultSummary | null)!.vault.id, createdVault.id);
      unsubSwitch();

      // Realtime onError callback: unauthorized non-member vault triggers permission-denied error callback
      await adminDb.collection('sharedVaults').doc('non_member_denied_vault').set({
        id: 'non_member_denied_vault',
        name: 'Denied',
        status: 'active',
        memberUids: ['someone_else_uid'],
        createdBy: 'someone_else_uid',
        targetPaise: 1000,
      });
      let receivedSubErr: unknown = null;
      const unsubErr = firestoreService.subscribeToVault(
        'non_member_denied_vault',
        () => {},
        (err) => {
          receivedSubErr = err;
        }
      );
      for (let i = 0; i < 40 && !receivedSubErr; i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.ok(receivedSubErr, 'onError callback must fire on unauthorized vault subscription');
      unsubErr();

      await terminate(svcDb);
    }
    await deleteApp(defaultApp).catch(() => {});

    // 4f. Unresolved needs_review legacy custom expense blocks HTTP settlement with 409 NEEDS_REVIEW_EXPENSES until resolved
    const nrVaultId = `v_needs_review_${Date.now()}`;
    const nrRef = adminDb.collection('sharedVaults').doc(nrVaultId);
    await nrRef.set({
      id: nrVaultId, name: 'Needs Review Vault', currency: 'INR', targetPaise: 50_000,
      createdBy: uidA, memberUids: [uidA, uidB], targetRatio: { [uidA]: 50, [uidB]: 50 },
      status: 'active', createdAt: nowIso, updatedAt: nowIso,
    });
    await nrRef.collection('members').doc(uidA).set({ uid: uidA, name: 'Partner A', role: 'creator', status: 'active', joinedAt: nowIso });
    await nrRef.collection('members').doc(uidB).set({ uid: uidB, name: 'Partner B', role: 'partner', status: 'active', joinedAt: nowIso });
    await nrRef.collection('expenses').doc('nr_exp_valid').set({
      id: 'nr_exp_valid', vaultId: nrVaultId, paidByUid: uidA, payerName: 'Partner A',
      amountPaise: 10_000, description: 'Valid', date: '2026-12-30',
      splitMode: 'equal', memberShares: { [uidA]: 5_000, [uidB]: 5_000 }, createdAt: nowIso, status: 'active',
    });
    await nrRef.collection('expenses').doc('nr_exp_legacy_custom').set({
      id: 'nr_exp_legacy_custom', vaultId: nrVaultId, paidByUid: uidA, payerName: 'Partner A',
      amountPaise: 4_000, description: 'Legacy custom missing shares', date: '2026-12-30',
      splitMode: 'custom', createdAt: nowIso, status: 'active',
    });

    const debtorTok = (() => {
      const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const now = Math.floor(Date.now() / 1000);
      const p = Buffer.from(
        JSON.stringify({
          sub: uidB, user_id: uidB, email: 'b@example.com',
          aud: 'test-rules-project', iss: 'https://securetoken.google.com/test-rules-project',
          iat: now, exp: now + 3600,
        })
      ).toString('base64url');
      return `${h}.${p}.`;
    })();
    const nrServer = app.listen(0);
    const nrPort = (nrServer.address() as any).port;
    try {
      const blockedRes = await fetch(`http://127.0.0.1:${nrPort}/api/joint-vaults/${nrVaultId}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${debtorTok}` },
        body: JSON.stringify({ toUid: uidA, amountPaise: 5_000, requestId: 'nr_req_1' }),
      });
      const blockedBody = await blockedRes.json() as any;
      assert.equal(blockedRes.status, 409, `Expected 409 NEEDS_REVIEW_EXPENSES, got ${blockedRes.status}`);
      assert.equal(blockedBody.code, 'NEEDS_REVIEW_EXPENSES');

      // Resolve legacy expense shares -> settlement succeeds (201)
      await nrRef.collection('expenses').doc('nr_exp_legacy_custom').update({
        memberShares: { [uidA]: 1_000, [uidB]: 3_000 },
      });
      const resolvedRes = await fetch(`http://127.0.0.1:${nrPort}/api/joint-vaults/${nrVaultId}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${debtorTok}` },
        body: JSON.stringify({ toUid: uidA, amountPaise: 5_000, requestId: 'nr_req_2' }),
      });
      assert.equal(resolvedRes.status, 201, `Expected 201 after resolving legacy shares, got ${resolvedRes.status}`);
    } finally {
      await new Promise<void>((resolve) => nrServer.close(() => resolve()));
    }

    // 4g. Emulator reversal activity parity: reverseVaultExpense() updates expense & atomically creates 1 expense_reversed activity with metadata.expenseId; retry fails & creates 0 duplicates
    await nrRef.collection('expenses').doc('nr_exp_to_reverse').set({
      id: 'nr_exp_to_reverse', vaultId: nrVaultId, paidByUid: uidA, payerName: 'Partner A',
      amountPaise: 3_000, description: 'Parity reversal test', date: '2026-12-30',
      splitMode: 'equal', memberShares: { [uidA]: 1_500, [uidB]: 1_500 }, createdAt: nowIso, status: 'active',
    });
    await vaultBackendService.reverseVaultExpense(nrVaultId, 'nr_exp_to_reverse', { id: uidA }, 'Duplicate charge');
    const revExpSnap = await nrRef.collection('expenses').doc('nr_exp_to_reverse').get();
    assert.equal(revExpSnap.data()?.status, 'reversed');
    const revActSnap1 = await nrRef.collection('activity').where('type', '==', 'expense_reversed').get();
    assert.equal(revActSnap1.size, 1);
    assert.equal(revActSnap1.docs[0].data()?.metadata?.expenseId, 'nr_exp_to_reverse');

    await assert.rejects(
      () => vaultBackendService.reverseVaultExpense(nrVaultId, 'nr_exp_to_reverse', { id: uidA }, 'Retry'),
      (err: any) => err?.code === 'ALREADY_REVERSED'
    );
    const revActSnap2 = await nrRef.collection('activity').where('type', '==', 'expense_reversed').get();
    assert.equal(revActSnap2.size, 1, 'Retry must not create duplicate expense_reversed activity');

    // 5. Archived vault rejects settlements, expense reversals, AND client activity writes
    await vRef.collection('expenses').doc('exp_to_archive').set({
      id: 'exp_to_archive', vaultId, paidByUid: uidA, payerName: 'Partner A',
      amountPaise: 2_000, description: 'Archived test', date: '2026-12-30',
      splitMode: 'equal', memberShares: { [uidA]: 1_000, [uidB]: 1_000 }, createdAt: nowIso, status: 'active',
    });
    await vRef.update({ status: 'archived' });
    await assert.rejects(
      () => vaultBackendService.recordVaultSettlement(vaultId, { id: uidB, name: 'Partner B' }, { toUid: uidA, amountPaise: 100 }),
      (err: any) => err.code === 'VAULT_ARCHIVED'
    );
    await assert.rejects(
      () => vaultBackendService.reverseVaultExpense(vaultId, 'exp_to_archive', { id: uidA }),
      (err: any) => err.code === 'VAULT_NOT_ACTIVE'
    );

    await rtRef.update({ status: 'archived' });
    await assert.rejects(
      () =>
        setDoc(doc(dbB, 'sharedVaults', rtVaultId, 'activity', 'act_forged_archived'), {
          id: 'act_forged_archived',
          vaultId: rtVaultId,
          actorUid: realUidB,
          actorName: 'B',
          type: 'contribution_added',
          title: 'Fake Archived Activity',
          description: 'Should be denied',
          amountPaise: 100,
          timestamp: nowIso,
        }),
      (err: any) => err?.code === 'permission-denied'
    );
  } finally {
    await terminate(dbA);
    await terminate(dbB);
    await deleteApp(appA);
    await deleteApp(appB);
  }
});
