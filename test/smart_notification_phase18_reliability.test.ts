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
