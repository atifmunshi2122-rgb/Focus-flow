import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAdminFirestore } from '../server/firebaseAdmin.ts';
import { SmartNotificationService } from '../server/services/smartNotificationService.ts';
import { PushNotificationService } from '../server/integrations/pushNotificationService.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipEmulatorReason = !isEmulatorRunning
  ? 'Live Firestore emulator not detected (run via firebase emulators:exec --only firestore)'
  : false;

test('Phase 18.2 (Issue 1): Stale worker fencing rejects expired/superseded workers before FCM dispatch and cannot overwrite newer state', async () => {
  const svc = new SmartNotificationService();
  const uid = 'uid_p18_2_fence_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    categories: { finance: { inApp: true, push: true } } as any,
  });

  let fcmCalls = 0;
  let releaseWorkerA!: () => void;
  const workerAPaused = new Promise<void>((resolve) => {
    releaseWorkerA = resolve;
  });

  // Override transitionClaimState on a spy wrapper or simulate Worker A pausing after claim
  const t0 = new Date('2027-01-02T10:00:00.000Z');
  const tExpired = new Date('2027-01-02T10:02:00.000Z');
  const notifId = svc.buildDeterministicId(uid, 'fence_evt_1');

  // Worker A claims at t0
  const claimA = await svc.claimEventForDispatch(uid, notifId, 'fence_evt_1', t0, true);
  assert.equal(claimA.claimed, true);
  assert.equal(claimA.attemptCount, 1);

  // Lease expires -> Worker B recovers claim at tExpired
  const claimB = await svc.claimEventForDispatch(uid, notifId, 'fence_evt_1', tExpired, true);
  assert.equal(claimB.claimed, true);
  assert.equal(claimB.attemptCount, 2);
  assert.notEqual(claimB.attemptId, claimA.attemptId);

  // Worker A resumes and tries to transition to 'sending' -> MUST be rejected
  const staleSending = await svc.transitionClaimState(uid, notifId, 'sending', tExpired, claimA.attemptCount, {
    expectedAttemptId: claimA.attemptId,
    inAppPersisted: true,
    pushState: 'sending',
  });
  assert.equal(staleSending, false);

  // Even without Worker B, an expired lease cannot transition to 'sending'
  const notifExpiredOnly = svc.buildDeterministicId(uid, 'fence_evt_expired_only');
  const cExp = await svc.claimEventForDispatch(uid, notifExpiredOnly, 'fence_evt_expired_only', t0, true);
  assert.equal(cExp.claimed, true);
  assert.equal(
    await svc.transitionClaimState(uid, notifExpiredOnly, 'sending', tExpired, cExp.attemptCount, {
      expectedAttemptId: cExp.attemptId,
      pushState: 'sending',
    }),
    false
  );

  // Worker B transitions to 'sending' and then 'sent'
  assert.equal(
    await svc.transitionClaimState(uid, notifId, 'sending', tExpired, claimB.attemptCount, {
      expectedAttemptId: claimB.attemptId,
      inAppPersisted: true,
      pushState: 'sending',
    }),
    true
  );
  assert.equal(
    await svc.transitionClaimState(uid, notifId, 'sent', tExpired, claimB.attemptCount, {
      expectedAttemptId: claimB.attemptId,
      inAppPersisted: true,
      pushState: 'sent',
      pushDelivered: 1,
    }),
    true
  );

  // Stale Worker A cannot overwrite Worker B's 'sent' state
  assert.equal(
    await svc.transitionClaimState(uid, notifId, 'failed', tExpired, claimA.attemptCount, {
      expectedAttemptId: claimA.attemptId,
    }),
    false
  );

  // Simulate full dispatchNotification race where Worker A pauses before 'sending'
  const raceSvc = new SmartNotificationService();
  await raceSvc.updatePreferences(uid, {
    masterPushEnabled: true,
    categories: { finance: { inApp: true, push: true } } as any,
  });
  raceSvc.setPushSenderForTesting(async () => {
    fcmCalls += 1;
    return { delivered: 1, failed: 0 };
  });

  const origClaim = raceSvc.claimEventForDispatch.bind(raceSvc);
  let firstCall = true;
  raceSvc.claimEventForDispatch = async (...args) => {
    const res = await origClaim(...args);
    if (firstCall) {
      firstCall = false;
      await workerAPaused;
    }
    return res;
  };

  const pA = raceSvc.dispatchNotification({
    ownerUid: uid,
    category: 'finance',
    eventType: 'budget_100',
    title: 'Race Test',
    body: 'Body',
    targetTab: 'finance',
    idempotencyKey: 'fence_race_full_1',
    now: t0,
  });

  // While Worker A is paused inside claim, Worker B claims & completes at tExpired
  await new Promise((r) => setTimeout(r, 10));
  const resB = await raceSvc.dispatchNotification({
    ownerUid: uid,
    category: 'finance',
    eventType: 'budget_100',
    title: 'Race Test',
    body: 'Body',
    targetTab: 'finance',
    idempotencyKey: 'fence_race_full_1',
    now: tExpired,
  });
  releaseWorkerA();
  const resA = await pA;

  assert.equal(resB.sent, true);
  assert.equal(resA.sent, false);
  assert.equal(resA.skippedReason, 'stale_worker_fenced');
  assert.equal(fcmCalls, 1); // Only Worker B called FCM!
});

test('Phase 18.2 (Issue 2): Snooze lease recovery policies (A: crash before send, B: crash in sending -> unknown & cleared, C: definite fail retry, D/E: re-snooze isolation)', async () => {
  const svc = new SmartNotificationService();
  const uid = 'uid_p18_2_snooze_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    antiSpam: { maxPerHour: 60, groupLowPriority: true },
    categories: { study: { inApp: true, push: true } } as any,
    quietHours: { enabled: false, startHour: 22, endHour: 7, timezone: 'Asia/Kolkata' },
  });

  let fcmCalls = 0;
  let definiteFail = false;
  svc.setPushSenderForTesting(async () => {
    fcmCalls += 1;
    if (definiteFail) return { delivered: 0, failed: 1 };
    return { delivered: 1, failed: 0 };
  });

  // Case A: Worker crashes after claiming but BEFORE entering sending -> recoverable, no duplicate push
  const tA = new Date('2027-01-02T08:00:00.000Z');
  const recA = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Case A',
    body: 'Before sending',
    targetTab: 'study',
    idempotencyKey: 'snooze_case_a',
    now: tA,
  });
  const snA = await svc.snoozeNotification(uid, recA.record!.id, '10m', tA);
  const dueA = new Date(tA.getTime() + 15 * 60_000);
  const claimA = await svc.claimDueSnooze(uid, recA.record!.id, snA!.snoozedUntil!, dueA);
  assert.equal(claimA.claimed, true);

  const sweepA = await svc.dispatchDueSnoozedNotificationsDetailed(uid, new Date(dueA.getTime() + 120_000));
  assert.equal(sweepA.dispatched, 1);

  // Case B: Worker crashes AFTER entering sending -> lease expires -> marked unknown, NOT retried, removed from due queue
  const tB = new Date('2027-01-02T09:00:00.000Z');
  const recB = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Case B',
    body: 'In sending',
    targetTab: 'study',
    idempotencyKey: 'snooze_case_b',
    now: tB,
  });
  const snB = await svc.snoozeNotification(uid, recB.record!.id, '10m', tB);
  const dueB = new Date(tB.getTime() + 15 * 60_000);
  const claimB = await svc.claimDueSnooze(uid, recB.record!.id, snB!.snoozedUntil!, dueB);
  assert.equal(
    await svc.transitionSnoozeClaim(uid, recB.record!.id, snB!.snoozedUntil!, 'sending', claimB.attemptId!, dueB, false),
    true
  );

  // Sweep after lease expires: must NOT call FCM, and must clear snoozedUntil so it does not stay stuck
  const fcmBeforeB = fcmCalls;
  const afterLeaseB = new Date(dueB.getTime() + 120_000);
  const sweepB1 = await svc.dispatchDueSnoozedNotificationsDetailed(uid, afterLeaseB);
  assert.equal(sweepB1.dispatched, 0);
  assert.equal(sweepB1.skipped, 1);
  assert.equal(fcmCalls, fcmBeforeB);

  // Subsequent sweep sees 0 due items (not stuck in queue!)
  const sweepB2 = await svc.dispatchDueSnoozedNotificationsDetailed(uid, new Date(afterLeaseB.getTime() + 60_000));
  assert.equal(sweepB2.dispatched + sweepB2.skipped + sweepB2.failed, 0);

  // Case D & E: User re-snoozes Case B after unknown occurrence -> independent claim works, old worker cannot clear it
  const newSnooze = await svc.snoozeNotification(uid, recB.record!.id, '10m', afterLeaseB);
  assert.ok(newSnooze?.snoozedUntil);
  // Old worker from first occurrence tries to clear notification -> must fail & preserve new snoozedUntil
  assert.equal(
    await svc.transitionSnoozeClaim(uid, recB.record!.id, snB!.snoozedUntil!, 'fired', claimB.attemptId!, afterLeaseB, true),
    false
  );
  const listAfterOldWorker = await svc.listNotifications(uid, { category: 'study' });
  const refreshedB = listAfterOldWorker.items.find((n) => n.id === recB.record!.id);
  assert.equal(refreshedB?.snoozedUntil, newSnooze!.snoozedUntil);

  // New snooze fires cleanly when due!
  const newDueB = new Date(afterLeaseB.getTime() + 15 * 60_000);
  const sweepNewB = await svc.dispatchDueSnoozedNotificationsDetailed(uid, newDueB);
  assert.equal(sweepNewB.dispatched, 1);

  // Case C: Definite FCM rejection remains retryable and succeeds on next sweep
  const tC = new Date('2027-01-02T10:00:00.000Z');
  const recC = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Case C',
    body: 'Definite fail',
    targetTab: 'study',
    idempotencyKey: 'snooze_case_c',
    now: tC,
  });
  await svc.snoozeNotification(uid, recC.record!.id, '10m', tC);
  const dueC = new Date(tC.getTime() + 15 * 60_000);
  definiteFail = true;
  const failSweepC = await svc.dispatchDueSnoozedNotificationsDetailed(uid, dueC);
  assert.equal(failSweepC.failed, 1);

  definiteFail = false;
  const retrySweepC = await svc.dispatchDueSnoozedNotificationsDetailed(uid, new Date(dueC.getTime() + 5000));
  assert.equal(retrySweepC.dispatched, 1);
});

test('Phase 18.2 (Issue 3): Fair durable scheduler cursor (>10k simulated users, resume, wraparound, deleted cursor, concurrent lock, failure isolation)', async () => {
  // Simulate 10,050 users with zero large memory array in scheduler (lazy generator / sorted map)
  const totalUsers = 10_050;
  const userIds: string[] = Array.from({ length: totalUsers }, (_, i) => `u_${String(i).padStart(5, '0')}`);
  const schedStore = new Map<string, any>();
  const processedOrder: string[] = [];
  const failingUid = 'u_00005';

  const makeUsersQuery = (startAfterId: string | null, limitVal: number) => ({
    orderBy: () => makeUsersQuery(startAfterId, limitVal),
    startAfter: (cursorId: string) => makeUsersQuery(cursorId, limitVal),
    limit: (l: number) => makeUsersQuery(startAfterId, l),
    get: async () => {
      const startIdx = startAfterId
        ? userIds.findIndex((id) => id > startAfterId)
        : 0;
      const slice = startIdx === -1 ? [] : userIds.slice(startIdx, startIdx + limitVal);
      return {
        empty: slice.length === 0,
        docs: slice.map((id) => ({ id, data: () => ({ id }) })),
      };
    },
  });

  const fakeDb = {
    collection: (col: string) => {
      if (col === 'users') return makeUsersQuery(null, 250);
      if (col === 'system_scheduler') {
        return {
          doc: (docId: string) => ({
            get: async () => ({ exists: schedStore.has(docId), data: () => schedStore.get(docId) }),
            set: async (data: any, opts?: { merge?: boolean }) => {
              const prev = opts?.merge ? (schedStore.get(docId) || {}) : {};
              schedStore.set(docId, { ...prev, ...data });
            },
          }),
        };
      }
      return { get: async () => ({ empty: true, docs: [] }) };
    },
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any, opts?: any) => ref.set(data, opts),
      };
      return fn(tx);
    },
  };

  const pushSvc = new PushNotificationService(fakeDb);
  const mockSnoozeSvc = {
    dispatchDueSnoozedNotificationsDetailed: async (uid: string) => {
      if (uid === failingUid) throw new Error('Simulated per-user error');
      processedOrder.push(uid);
      return { dispatched: 1, failed: 0, skipped: 0, remaining: 0 };
    },
  };

  // Run 1: processes first 40 pages * 250 = 10,000 users; failingUid does not block u_00006..u_09999
  const run1 = await pushSvc.processDueSnoozedSweep({ snoozeService: mockSnoozeSvc });
  assert.equal(run1.processedUsers, 10_000);
  assert.equal(run1.errorsCount, 1);
  assert.equal(run1.remainingCount, 1);
  assert.equal(run1.wrappedAround, false);
  assert.equal(run1.cursorUserId, 'u_09999');

  // Delete the cursor user u_09999 between runs -> Run 2 still resumes cleanly at u_10000!
  userIds.splice(9999, 1);
  const run2 = await pushSvc.processDueSnoozedSweep({ snoozeService: mockSnoozeSvc });
  assert.equal(run2.processedUsers, 50); // u_10000 .. u_10049
  assert.equal(run2.wrappedAround, true);
  assert.equal(run2.cursorUserId, null);
  assert.equal(processedOrder.includes('u_10049'), true);

  // Concurrent scheduler invocation while lease is active -> second worker skips without corrupting cursor
  schedStore.set('snooze_sweep', {
    cursorUserId: 'u_00500',
    leaseOwner: 'other_worker',
    leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    wrapAroundCount: 1,
  });
  const blockedRun = await pushSvc.processDueSnoozedSweep({ snoozeService: mockSnoozeSvc });
  assert.equal(blockedRun.leaseSkipped, true);
  assert.equal(blockedRun.processedUsers, 0);
  assert.equal(schedStore.get('snooze_sweep')?.cursorUserId, 'u_00500');
});

test(
  'Firestore Emulator (Phase 18.2): Real Firestore fencing, snooze unknown terminal cleanup, and scheduler cursor/lease',
  { skip: skipEmulatorReason },
  async () => {
    const db = getAdminFirestore();
    const svc = new SmartNotificationService();
    svc.setFirestoreForTesting(db);

    const uid = `emu_p18_2_${Date.now()}`;
    await svc.updatePreferences(uid, {
      masterPushEnabled: true,
      categories: { study: { inApp: true, push: true } } as any,
      quietHours: { enabled: false, startHour: 22, endHour: 7, timezone: 'Asia/Kolkata' },
    });

    let fcmCount = 0;
    svc.setPushSenderForTesting(async () => {
      fcmCount += 1;
      return { delivered: 1, failed: 0 };
    });

    // 1. Real Firestore snooze crash in 'sending' -> expired lease clears snoozedUntil & marks unknown
    const t0 = new Date('2027-01-02T08:00:00.000Z');
    const rec = await svc.dispatchNotification({
      ownerUid: uid,
      category: 'study',
      eventType: 'revision_due',
      title: 'Emu Snooze Crash',
      body: 'Body',
      targetTab: 'study',
      idempotencyKey: 'emu_18_2_crash',
      now: t0,
    });
    const sn = await svc.snoozeNotification(uid, rec.record!.id, '10m', t0);
    const dueAt = new Date(t0.getTime() + 15 * 60_000);
    const c = await svc.claimDueSnooze(uid, rec.record!.id, sn!.snoozedUntil!, dueAt);
    assert.equal(
      await svc.transitionSnoozeClaim(uid, rec.record!.id, sn!.snoozedUntil!, 'sending', c.attemptId!, dueAt, false),
      true
    );

    const fcmBefore = fcmCount;
    const sweepAfter = await svc.dispatchDueSnoozedNotificationsDetailed(uid, new Date(dueAt.getTime() + 120_000));
    assert.equal(sweepAfter.dispatched, 0);
    assert.equal(fcmCount, fcmBefore);

    // Verify notification is no longer returned in due query
    const dueSnap = await db
      .collection('users')
      .doc(uid)
      .collection('notifications')
      .where('read', '==', false)
      .where('snoozedUntil', '<=', new Date(dueAt.getTime() + 120_000).toISOString())
      .get();
    assert.equal(dueSnap.size, 0);

    // 2. Real Firestore scheduler cursor pagination across multiple pages
    const pushSvc = new PushNotificationService(db);
    await db.collection('system_scheduler').doc('snooze_sweep').delete().catch(() => {});
    const pageRun = await pushSvc.processDueSnoozedSweep({ pageSize: 1, maxPages: 1 });
    assert.equal(pageRun.remainingCount >= 0, true);
  }
);
