import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getAdminFirestore } from '../server/firebaseAdmin.ts';
import { SmartNotificationService } from '../server/services/smartNotificationService.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator not detected (run via firebase emulators:exec --only firestore)'
  : false;

test(
  'Firestore Emulator: Phase 18.1 real transaction claims, outbox recovery, cursor pagination (>220 docs), and concurrent snooze sweeps',
  { skip: skipReason },
  async () => {
    const db = getAdminFirestore();
    const svc = new SmartNotificationService();
    svc.setFirestoreForTesting(db);

    const uid = `emu_p18_1_${Date.now()}`;
    await svc.updatePreferences(uid, {
      masterPushEnabled: true,
      antiSpam: { maxPerHour: 60, groupLowPriority: true },
      categories: {
        study: { inApp: true, push: true },
        finance: { inApp: true, push: true },
      } as any,
      quietHours: { enabled: false, startHour: 22, endHour: 7, timezone: 'Asia/Kolkata' },
    });

    let fcmCount = 0;
    let failPush = false;
    svc.setPushSenderForTesting(async () => {
      if (failPush) return { delivered: 0, failed: 1 };
      fcmCount += 1;
      return { delivered: 1, failed: 0 };
    });

    // 1. Real Firestore transaction concurrency: 10 parallel dispatches -> exactly 1 wins
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        svc.dispatchNotification({
          ownerUid: uid,
          category: 'finance',
          eventType: 'couple_vault_withdrawal_requested',
          title: 'Concurrent Claim',
          body: 'Only one should win',
          targetTab: 'vaults',
          idempotencyKey: 'emu_concurrent_claim_1',
        })
      )
    );
    assert.equal(concurrentResults.filter((r) => r.sent).length, 1);
    assert.equal(fcmCount, 1);

    // 2. Real Firestore definite push failure -> retry succeeds without duplicate in-app doc
    failPush = true;
    const defFail = await svc.dispatchNotification({
      ownerUid: uid,
      category: 'study',
      eventType: 'revision_due',
      title: 'Definite Failure',
      body: 'Retry test',
      targetTab: 'study',
      idempotencyKey: 'emu_def_fail_1',
    });
    assert.equal(defFail.sent, true);
    assert.equal(defFail.skippedReason, 'push_failed');
    assert.equal(fcmCount, 1);

    failPush = false;
    const defRetry = await svc.dispatchNotification({
      ownerUid: uid,
      category: 'study',
      eventType: 'revision_due',
      title: 'Definite Failure',
      body: 'Retry test',
      targetTab: 'study',
      idempotencyKey: 'emu_def_fail_1',
    });
    assert.equal(defRetry.sent, true);
    assert.equal(defRetry.pushDelivered, 1);
    assert.equal(fcmCount, 2);

    // 3. Seed >220 notifications + 55 older due snoozes directly via batch to test real Firestore cursor pagination
    const tBase = new Date('2027-01-02T08:00:00.000Z');
    const dueIso = '2027-01-02T07:50:00.000Z';
    const colRef = db.collection('users').doc(uid).collection('notifications');

    let batch = db.batch();
    let ops = 0;
    for (let i = 0; i < 220; i++) {
      const id = `emu_recent_${i}`;
      batch.set(colRef.doc(id), {
        id,
        ownerUid: uid,
        category: 'study',
        eventType: 'revision_due',
        priority: 'normal',
        lifecycleState: 'queued',
        title: `Recent ${i}`,
        body: 'Recent',
        severity: 'info',
        read: false,
        snoozedUntil: null,
        targetTab: 'study',
        idempotencyKey: id,
        deliveryStatus: 'in_app_only',
        createdAt: new Date(tBase.getTime() + i * 1000).toISOString(),
      });
      ops += 1;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
    for (let j = 0; j < 55; j++) {
      const id = `emu_old_snooze_${j}`;
      batch.set(colRef.doc(id), {
        id,
        ownerUid: uid,
        category: 'study',
        eventType: 'revision_due',
        priority: 'normal',
        lifecycleState: 'queued',
        title: `Old Snooze ${j}`,
        body: 'Due snooze',
        severity: 'info',
        read: false,
        snoozedUntil: dueIso,
        expiresAt: '2027-01-10T00:00:00.000Z',
        targetTab: 'study',
        idempotencyKey: id,
        deliveryStatus: 'in_app_only',
        createdAt: new Date(tBase.getTime() - (1000 - j) * 60_000).toISOString(),
      });
      ops += 1;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
    if (ops > 0) await batch.commit();

    const fcmBefore = fcmCount;
    // Concurrent sweeps with pageSize=20 across 55 due snoozes -> total dispatched === 55
    const [s1, s2] = await Promise.all([
      svc.dispatchDueSnoozedNotificationsDetailed(uid, tBase, { pageSize: 20 }),
      svc.dispatchDueSnoozedNotificationsDetailed(uid, tBase, { pageSize: 20 }),
    ]);

    assert.equal(s1.dispatched + s2.dispatched, 55);
    assert.equal(fcmCount - fcmBefore, 55);

    // Verify all 55 snoozedUntil values were cleared after firing
    const stillDueSnap = await colRef
      .where('read', '==', false)
      .where('snoozedUntil', '<=', tBase.toISOString())
      .get();
    assert.equal(stillDueSnap.size, 0);
  }
);
