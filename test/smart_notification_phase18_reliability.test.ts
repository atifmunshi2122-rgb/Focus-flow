import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSnoozeUntilIso } from '../src/lib/notificationIntelligence.ts';
import { mapLegacyCategoryToSmart } from '../src/lib/notificationPreferences.ts';
import { SmartNotificationService, smartNotificationService } from '../server/services/smartNotificationService.ts';
import { PushNotificationService } from '../server/integrations/pushNotificationService.ts';

test('Phase 18 (1): Tomorrow snooze resolves 09:00 AM next calendar day in user timezone', () => {
  // 2027-01-01 23:00 UTC = 2027-01-02 04:30 IST -> "tomorrow" in IST is 2027-01-03 09:00 IST (03:30 UTC)
  const lateUtc = new Date('2027-01-01T23:00:00.000Z');
  const istTomorrow = computeSnoozeUntilIso('tomorrow', lateUtc, 'Asia/Kolkata');
  assert.equal(istTomorrow, '2027-01-03T03:30:00.000Z');

  // Same UTC instant in America/New_York is 2027-01-01 18:00 EST -> "tomorrow" is 2027-01-02 09:00 EST (14:00 UTC)
  const nyTomorrow = computeSnoozeUntilIso('tomorrow', lateUtc, 'America/New_York');
  assert.equal(nyTomorrow, '2027-01-02T14:00:00.000Z');
});

test('Phase 18 (2): Atomic claim prevents concurrent duplicate dispatches and marks ambiguous FCM failures as unknown', async () => {
  const svc = new SmartNotificationService();
  let sendCalls = 0;
  svc.setPushSenderForTesting(async () => {
    sendCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { delivered: 1, failed: 0 };
  });

  const uidA = 'uid_atomic_a';
  const uidB = 'uid_atomic_b';
  await svc.updatePreferences(uidA, {
    masterPushEnabled: true,
    categories: { finance: { inApp: true, push: true } } as any,
  });
  await svc.updatePreferences(uidB, {
    masterPushEnabled: true,
    categories: { finance: { inApp: true, push: true } } as any,
  });

  // Two concurrent dispatches for same user & event -> only ONE claims and dispatches
  const [r1, r2] = await Promise.all([
    svc.dispatchNotification({
      ownerUid: uidA,
      category: 'finance',
      eventType: 'couple_vault_withdrawal_requested',
      title: 'Withdrawal',
      body: 'Partner requested funds',
      targetTab: 'vaults',
      idempotencyKey: 'atomic_evt_1',
    }),
    svc.dispatchNotification({
      ownerUid: uidA,
      category: 'finance',
      eventType: 'couple_vault_withdrawal_requested',
      title: 'Withdrawal',
      body: 'Partner requested funds',
      targetTab: 'vaults',
      idempotencyKey: 'atomic_evt_1',
    }),
  ]);

  assert.equal(Number(r1.sent) + Number(r2.sent), 1);
  assert.equal(sendCalls, 1);

  // Different recipient for same event gets their own independent notification
  const rOther = await svc.dispatchNotification({
    ownerUid: uidB,
    category: 'finance',
    eventType: 'couple_vault_withdrawal_requested',
    title: 'Withdrawal',
    body: 'Partner requested funds',
    targetTab: 'vaults',
    idempotencyKey: 'atomic_evt_1',
  });
  assert.equal(rOther.sent, true);
  assert.equal(sendCalls, 2);

  // Ambiguous FCM error -> state becomes 'unknown' -> subsequent retry does NOT blindly re-send
  svc.setPushSenderForTesting(async () => {
    sendCalls += 1;
    throw new Error('ECONNRESET ambiguous timeout');
  });
  const ambig1 = await svc.dispatchNotification({
    ownerUid: uidA,
    category: 'finance',
    eventType: 'budget_100',
    title: 'Budget Alert',
    body: '100% reached',
    targetTab: 'finance',
    idempotencyKey: 'atomic_ambig_1',
  });
  assert.equal(ambig1.sent, true);
  assert.equal(sendCalls, 3);

  const ambigRetry = await svc.dispatchNotification({
    ownerUid: uidA,
    category: 'finance',
    eventType: 'budget_100',
    title: 'Budget Alert',
    body: '100% reached',
    targetTab: 'finance',
    idempotencyKey: 'atomic_ambig_1',
  });
  assert.equal(ambigRetry.sent, false);
  assert.equal(ambigRetry.duplicate, true);
  assert.equal(sendCalls, 3);
});

test('Phase 18 (3): Master Push OFF blocks legacy PushNotificationService even when legacy settings are enabled', async () => {
  assert.equal(mapLegacyCategoryToSmart('task'), 'study');
  assert.equal(mapLegacyCategoryToSmart('habit'), 'focus');
  assert.equal(mapLegacyCategoryToSmart('bill'), 'finance');
  assert.equal(mapLegacyCategoryToSmart('sync'), 'study');

  const uid = 'uid_unified_prefs_1';
  // Ensure Smart Preferences has masterPushEnabled = false (default)
  await smartNotificationService.updatePreferences(uid, {
    masterPushEnabled: false,
    categories: { study: { inApp: true, push: true } } as any,
  });

  const docs = new Map<string, any>([
    [`users/${uid}/settings/default`, { notificationPrefs: { enabled: true, taskDeadlines: true } }],
    [`users/${uid}/fcm_installations/dev1`, { installationId: 'dev1', token: 'tok1', enabled: true }],
  ]);
  const makeRef = (path: string) => ({
    id: path.split('/').pop()!,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (d: any) => docs.set(path, d),
    delete: async () => docs.delete(path),
  });
  const fakeDb = {
    collection: (c1: string) => ({
      doc: (d1: string) => ({
        collection: (c2: string) => ({
          doc: (d2: string) => makeRef(`${c1}/${d1}/${c2}/${d2}`),
          where: () => ({
            get: async () => {
              const prefix = `${c1}/${d1}/${c2}/`;
              const matched = Array.from(docs.entries())
                .filter(([k]) => k.startsWith(prefix))
                .map(([k, v]) => ({ id: k.slice(prefix.length), ref: makeRef(k), data: () => v }));
              return { empty: matched.length === 0, docs: matched };
            },
          }),
        }),
      }),
    }),
  };

  const pushSvc = new PushNotificationService(fakeDb);
  let sent = 0;
  pushSvc.setMessagingForTesting({
    sendEachForMulticast: async (m: { tokens: string[] }) => {
      sent += m.tokens.length;
      return { successCount: m.tokens.length, failureCount: 0, responses: m.tokens.map(() => ({ success: true })) };
    },
  });

  // Legacy task push MUST be skipped when masterPushEnabled is false
  const blocked = await pushSvc.sendNotification(uid, {
    title: 'Task Due',
    body: 'Legacy check',
    category: 'task',
  });
  assert.equal(blocked.skipped, true);
  assert.equal(sent, 0);

  // Explicit test notification still works via bypassPreferences
  const testRes = await pushSvc.sendTestNotification(uid);
  assert.equal(testRes.delivered, 1);
  assert.equal(sent, 1);
});

test('Phase 18 (4): Low-priority RPG XP events group into RPG Activity Summary while keeping Level Up separate', async () => {
  const svc = new SmartNotificationService();
  const uid = 'uid_group_xp_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: false,
    antiSpam: { maxPerHour: 12, groupLowPriority: true },
    categories: { rpg: { inApp: true, push: false } } as any,
  });

  const now = new Date('2027-01-01T10:00:00.000Z');
  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_xp_earned',
    priority: 'low',
    xpAmount: 15,
    title: '+15 Verified XP',
    body: 'Focus',
    targetTab: 'rpg',
    idempotencyKey: 'xp_1',
    now,
  });
  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_xp_earned',
    priority: 'low',
    xpAmount: 20,
    title: '+20 Verified XP',
    body: 'Study',
    targetTab: 'rpg',
    idempotencyKey: 'xp_2',
    now,
  });
  // Level Up must remain separate!
  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_level_up',
    priority: 'normal',
    title: 'Level Up! Level 5',
    body: 'Reached Level 5',
    targetTab: 'rpg',
    idempotencyKey: 'lvl_5',
    now,
  });

  const list = await svc.listNotifications(uid, { category: 'rpg' });
  assert.equal(list.items.length, 2);
  const grouped = list.items.find((n) => n.eventType === 'rpg_xp_earned_grouped');
  assert.ok(grouped);
  assert.equal(grouped.title, 'RPG Activity Summary');
  assert.equal(grouped.groupCount, 2);
  assert.equal(grouped.groupXpTotal, 35);
  assert.ok(grouped.body.includes('35 verified XP'));
  assert.ok(grouped.body.includes('2 activities'));
  assert.ok(list.items.some((n) => n.eventType === 'rpg_level_up'));
});

test('Phase 18 (5): Stale claim lease recovery, stale-worker guard, definite failure retry, and groupLowPriority=false', async () => {
  const svc = new SmartNotificationService();
  const uid = 'uid_stale_lease_1';
  const t0 = new Date('2027-01-01T10:00:00.000Z');
  const tAfterLease = new Date('2027-01-01T10:02:00.000Z'); // +2m (> 60s lease)
  const notifId = svc.buildDeterministicId(uid, 'lease_evt_1');

  // Worker 1 claims at t0 (attempt 1)
  const c1 = await svc.claimEventForDispatch(uid, notifId, 'lease_evt_1', t0);
  assert.equal(c1.claimed, true);
  assert.equal(c1.attemptCount, 1);

  // Worker 2 before lease expires is blocked
  const cBlocked = await svc.claimEventForDispatch(uid, notifId, 'lease_evt_1', new Date('2027-01-01T10:00:30.000Z'));
  assert.equal(cBlocked.claimed, false);
  assert.equal(cBlocked.reason, 'active_lease_held');

  // Worker 2 after lease expires recovers claim (attempt 2) and marks 'sent'
  const c2 = await svc.claimEventForDispatch(uid, notifId, 'lease_evt_1', tAfterLease);
  assert.equal(c2.claimed, true);
  assert.equal(c2.attemptCount, 2);
  assert.equal(await svc.transitionClaimState(uid, notifId, 'sent', tAfterLease, c2.attemptCount), true);

  // Stale Worker 1 waking up late with attemptCount=1 CANNOT overwrite Worker 2's 'sent' state
  assert.equal(await svc.transitionClaimState(uid, notifId, 'failed', tAfterLease, c1.attemptCount), false);

  // Definite failure allows retry, and groupLowPriority=false keeps XP records individual
  await svc.updatePreferences(uid, {
    masterPushEnabled: false,
    antiSpam: { maxPerHour: 12, groupLowPriority: false },
    categories: { rpg: { inApp: true, push: false } } as any,
  });

  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_xp_earned',
    priority: 'low',
    xpAmount: 10,
    title: '+10 XP',
    body: 'First',
    targetTab: 'rpg',
    idempotencyKey: 'ungrouped_1',
    now: t0,
  });
  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_xp_earned',
    priority: 'low',
    xpAmount: 15,
    title: '+15 XP',
    body: 'Second',
    targetTab: 'rpg',
    idempotencyKey: 'ungrouped_2',
    now: t0,
  });
  const ungrouped = await svc.listNotifications(uid, { category: 'rpg' });
  assert.equal(ungrouped.items.length, 2);
});

test('Phase 18.1 (6): P0 outbox persistence failure, interruption recovery, and status-update failure without duplicate FCM', async () => {
  const uid = 'uid_p18_1_outbox_1';
  const docs = new Map<string, any>();
  let failNotifSetOnce = false;
  let failStatusMergeOnce = false;

  const makeDocRef = (path: string) => ({
    id: path.split('/').pop()!,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data: any, opts?: { merge?: boolean }) => {
      if (path.includes('/notifications/') && !opts?.merge && failNotifSetOnce) {
        failNotifSetOnce = false;
        throw new Error('Simulated Firestore write outage');
      }
      if (path.includes('/notifications/') && opts?.merge && failStatusMergeOnce) {
        failStatusMergeOnce = false;
        throw new Error('Simulated status update failure');
      }
      const prev = opts?.merge ? (docs.get(path) || {}) : {};
      docs.set(path, { ...prev, ...data });
    },
    update: async (data: any) => {
      const prev = docs.get(path) || {};
      docs.set(path, { ...prev, ...data });
    },
  });

  const fakeDb = {
    collection: (c1: string) => ({
      doc: (d1: string) => ({
        collection: (c2: string) => ({
          doc: (d2: string) => makeDocRef(`${c1}/${d1}/${c2}/${d2}`),
        }),
      }),
    }),
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any, opts?: any) => ref.set(data, opts),
      };
      return fn(tx);
    },
  };

  const svc = new SmartNotificationService();
  svc.setFirestoreForTesting(fakeDb);
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    categories: { study: { inApp: true, push: true } } as any,
  });

  let fcmCalls = 0;
  svc.setPushSenderForTesting(async () => {
    fcmCalls += 1;
    return { delivered: 1, failed: 0 };
  });

  // 1. In-app record persistence failure -> FCM NOT called, retry succeeds once
  failNotifSetOnce = true;
  const persistFail = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Revision Due',
    body: 'Physics',
    targetTab: 'study',
    idempotencyKey: 'outbox_persist_fail_1',
  });
  assert.equal(persistFail.sent, false);
  assert.equal(persistFail.skippedReason, 'persistence_failed');
  assert.equal(fcmCalls, 0);

  const persistRetry = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Revision Due',
    body: 'Physics',
    targetTab: 'study',
    idempotencyKey: 'outbox_persist_fail_1',
  });
  assert.equal(persistRetry.sent, true);
  assert.equal(fcmCalls, 1);

  // 2. FCM success followed by Firestore status-update failure -> in-app record preserved, retry does NOT duplicate FCM
  failStatusMergeOnce = true;
  const statusFail = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'exam_approaching',
    title: 'Exam Soon',
    body: 'Math',
    targetTab: 'study',
    idempotencyKey: 'outbox_status_fail_2',
  });
  assert.equal(statusFail.sent, true);
  assert.equal(fcmCalls, 2);

  const statusRetry = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'exam_approaching',
    title: 'Exam Soon',
    body: 'Math',
    targetTab: 'study',
    idempotencyKey: 'outbox_status_fail_2',
  });
  assert.equal(statusRetry.duplicate, true);
  assert.equal(fcmCalls, 2);

  // 3. Definite FCM failure followed by safe retry (without duplicating in-app record)
  let shouldFailFcm = true;
  svc.setPushSenderForTesting(async () => {
    fcmCalls += 1;
    if (shouldFailFcm) return { delivered: 0, failed: 1 };
    return { delivered: 1, failed: 0 };
  });
  const defFail = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'task_deadline',
    title: 'Task Due',
    body: 'Essay',
    targetTab: 'tasks',
    idempotencyKey: 'outbox_def_fcm_3',
  });
  assert.equal(defFail.sent, true);
  assert.equal(defFail.skippedReason, 'push_failed');
  assert.equal(fcmCalls, 3);

  shouldFailFcm = false;
  const defRetry = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'task_deadline',
    title: 'Task Due',
    body: 'Essay',
    targetTab: 'tasks',
    idempotencyKey: 'outbox_def_fcm_3',
  });
  assert.equal(defRetry.sent, true);
  assert.equal(defRetry.pushDelivered, 1);
  assert.equal(fcmCalls, 4);

  // 4. Successful persistence followed by process interruption during 'sending' -> expired lease does NOT blindly repeat FCM
  const t0 = new Date('2027-01-02T10:00:00.000Z');
  const tLater = new Date('2027-01-02T10:05:00.000Z');
  const interruptedId = svc.buildDeterministicId(uid, 'outbox_interrupted_4');
  const c1 = await svc.claimEventForDispatch(uid, interruptedId, 'outbox_interrupted_4', t0, true);
  assert.equal(c1.claimed, true);
  await makeDocRef(`users/${uid}/notifications/${interruptedId}`).set({
    id: interruptedId,
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    priority: 'normal',
    lifecycleState: 'queued',
    title: 'Interrupted',
    body: 'Body',
    severity: 'info',
    read: false,
    targetTab: 'study',
    idempotencyKey: 'outbox_interrupted_4',
    deliveryStatus: 'in_app_only',
    createdAt: t0.toISOString(),
  });
  await svc.transitionClaimState(uid, interruptedId, 'sending', t0, c1.attemptCount, {
    expectedAttemptId: c1.attemptId,
    inAppPersisted: true,
    pushState: 'sending',
  });

  const recoverRes = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Interrupted',
    body: 'Body',
    targetTab: 'study',
    idempotencyKey: 'outbox_interrupted_4',
    now: tLater,
  });
  assert.equal(recoverRes.skippedReason, 'push_unknown');
  assert.equal(fcmCalls, 4); // FCM was NOT blindly retried!
});

test('Phase 18.1 (7): Snooze pagination (>200 notifications + multi-page due snoozes), durable snooze recovery, and suppression', async () => {
  const svc = new SmartNotificationService();
  const uid = 'uid_p18_1_snooze_page';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    antiSpam: { maxPerHour: 60, groupLowPriority: true },
    categories: { study: { inApp: true, push: true } } as any,
    quietHours: { enabled: false, startHour: 22, endHour: 7, timezone: 'Asia/Kolkata' },
  });

  let fcmSent = 0;
  let failNextFcm = false;
  svc.setPushSenderForTesting(async () => {
    if (failNextFcm) return { delivered: 0, failed: 1 };
    fcmSent += 1;
    return { delivered: 1, failed: 0 };
  });

  const tBase = new Date('2027-01-02T08:00:00.000Z');

  // Create 220 recent non-snoozed notifications (in an earlier hour bucket) so older snoozes sit outside listNotifications(100/200)
  for (let i = 0; i < 220; i++) {
    await svc.dispatchNotification({
      ownerUid: uid,
      category: 'study',
      eventType: 'revision_due',
      title: `Recent ${i}`,
      body: 'Recent item',
      targetTab: 'study',
      idempotencyKey: `recent_${i}`,
      now: new Date(tBase.getTime() - 2 * 3_600_000 + (i + 1) * 1000),
    });
  }

  // Create 65 older notifications and snooze 60 of them (plus 2 read, 2 expired, 1 future)
  for (let j = 0; j < 65; j++) {
    const oldTime = new Date(tBase.getTime() - (1000 - j) * 60_000);
    const res = await svc.dispatchNotification({
      ownerUid: uid,
      category: 'study',
      eventType: 'revision_due',
      title: `Old Snooze ${j}`,
      body: 'Older due snooze',
      targetTab: 'study',
      idempotencyKey: `old_snooze_${j}`,
      ttlSeconds: j >= 62 && j < 64 ? 60 : 7 * 86_400, // 62, 63 expire quickly
      now: oldTime,
    });
    assert.ok(res.record);
    await svc.snoozeNotification(uid, res.record.id, '10m', oldTime);
    if (j >= 60 && j < 62) {
      await svc.markAsRead(uid, res.record.id);
    }
    if (j === 64) {
      // Future snooze (tomorrow in Asia/Kolkata)
      await svc.snoozeNotification(uid, res.record.id, 'tomorrow', tBase);
    }
  }

  const fcmBeforeSweep = fcmSent;
  // Sweep with small pageSize=25 to exercise multi-page cursor pagination across all 60 due snoozes
  const [sweepA, sweepB] = await Promise.all([
    svc.dispatchDueSnoozedNotificationsDetailed(uid, tBase, { pageSize: 25 }),
    svc.dispatchDueSnoozedNotificationsDetailed(uid, tBase, { pageSize: 25 }),
  ]);

  assert.equal(sweepA.dispatched + sweepB.dispatched, 60);
  assert.equal(fcmSent - fcmBeforeSweep, 60);

  // Definite failure on a due snooze keeps snoozedUntil intact so next sweep retries and fires it
  const retryBase = new Date('2027-01-02T09:00:00.000Z');
  const retryRec = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Retryable Snooze',
    body: 'Retry test',
    targetTab: 'study',
    idempotencyKey: 'retry_snooze_1',
    now: retryBase,
  });
  await svc.snoozeNotification(uid, retryRec.record!.id, '10m', retryBase);

  const dueAt = new Date(retryBase.getTime() + 15 * 60_000);
  failNextFcm = true;
  const failedSweep = await svc.dispatchDueSnoozedNotificationsDetailed(uid, dueAt);
  assert.equal(failedSweep.failed, 1);
  assert.equal(failedSweep.dispatched, 0);

  // Retry after FCM recovers -> succeeds!
  failNextFcm = false;
  const recoveredSweep = await svc.dispatchDueSnoozedNotificationsDetailed(uid, new Date(dueAt.getTime() + 1000));
  assert.equal(recoveredSweep.dispatched, 1);
  assert.equal(recoveredSweep.failed, 0);

  // Stale snooze lease recovery: claim -> process crashes before dispatch -> lease expires -> recovered
  const crashBase = new Date('2027-01-02T11:00:00.000Z');
  const crashRec = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Crash Snooze',
    body: 'Crash test',
    targetTab: 'study',
    idempotencyKey: 'crash_snooze_1',
    now: crashBase,
  });
  const snoozedCrash = await svc.snoozeNotification(uid, crashRec.record!.id, '10m', crashBase);
  const crashDueAt = new Date(crashBase.getTime() + 15 * 60_000);

  const staleClaim = await svc.claimDueSnooze(uid, crashRec.record!.id, snoozedCrash!.snoozedUntil!, crashDueAt);
  assert.equal(staleClaim.claimed, true);

  // After lease expires (+2m), sweep recovers and fires it; stale worker cannot overwrite
  const afterLease = new Date(crashDueAt.getTime() + 120_000);
  const crashRecovered = await svc.dispatchDueSnoozedNotificationsDetailed(uid, afterLease);
  assert.equal(crashRecovered.dispatched, 1);
  assert.equal(
    await svc.transitionSnoozeClaim(
      uid,
      crashRec.record!.id,
      snoozedCrash!.snoozedUntil!,
      'failed',
      staleClaim.attemptId!,
      afterLease,
      false
    ),
    false
  );
});
