import assert from 'node:assert/strict';
import test from 'node:test';
import { smartNotificationService } from '../server/services/smartNotificationService.ts';
import { createDefaultSmartNotificationPreferences } from '../src/lib/notificationPreferences.ts';

test('Unified Notification Reliability: push-disabled user still receives durable in-app Level Up & Rank Up notifications', async () => {
  const uidA = `u_notif_rel_a_${Date.now()}`;
  const uidB = `u_notif_rel_b_${Date.now()}`;
  const origPush = smartNotificationService.setPushSenderForTesting.bind(smartNotificationService);
  let pushCalls = 0;

  origPush(async () => {
    pushCalls++;
    return { delivered: 1, failed: 0 };
  });

  try {
    // Master push OFF, in-app ON (default)
    await smartNotificationService.updatePreferences(uidA, {
      ...createDefaultSmartNotificationPreferences(),
      masterPushEnabled: false,
      inAppEnabled: true,
    });

    const lvlRes = await smartNotificationService.dispatchNotification({
      ownerUid: uidA,
      category: 'rpg',
      eventType: 'rpg_level_up',
      priority: 'normal',
      title: 'Level Up! Level 5',
      body: 'You reached Level 5 in FocusFlow RPG.',
      severity: 'success',
      targetTab: 'rpg',
      idempotencyKey: `rpg_lvl:${uidA}:5`,
      bypassSelfGuard: true,
    });
    assert.equal(lvlRes.sent, true);
    assert.equal(lvlRes.record?.eventType, 'rpg_level_up');
    assert.equal(pushCalls, 0); // push must NOT fire when disabled

    // Duplicate Level Up MUST be suppressed
    const dupLvl = await smartNotificationService.dispatchNotification({
      ownerUid: uidA,
      category: 'rpg',
      eventType: 'rpg_level_up',
      priority: 'normal',
      title: 'Level Up! Level 5',
      body: 'You reached Level 5 in FocusFlow RPG.',
      severity: 'success',
      targetTab: 'rpg',
      idempotencyKey: `rpg_lvl:${uidA}:5`,
      bypassSelfGuard: true,
    });
    assert.equal(dupLvl.sent, false);
    assert.equal(dupLvl.duplicate, true);

    // Independent Rank Up notification
    const rankRes = await smartNotificationService.dispatchNotification({
      ownerUid: uidA,
      category: 'rpg',
      eventType: 'rpg_rank_up',
      priority: 'normal',
      title: 'Rank Up! E PLUS',
      body: 'Your Hunter Rank evolved from E MINUS to E PLUS.',
      severity: 'success',
      targetTab: 'rpg',
      highlightValue: 'E PLUS',
      idempotencyKey: `rpg_rank:${uidA}:E_PLUS`,
      bypassSelfGuard: true,
    });
    assert.equal(rankRes.sent, true);
    assert.equal(rankRes.record?.eventType, 'rpg_rank_up');

    // Cross-user isolation: User B must see ZERO of User A's notifications
    const listA = await smartNotificationService.listNotifications(uidA, { limit: 20 });
    const listB = await smartNotificationService.listNotifications(uidB, { limit: 20 });
    assert.equal(listA.items.length, 2);
    assert.equal(listB.items.length, 0);
  } finally {
    origPush(null);
  }
});

test('Unified Notification Reliability: explicit in-app disabled suppresses in-app persistence', async () => {
  const uid = `u_notif_off_${Date.now()}`;
  await smartNotificationService.updatePreferences(uid, {
    ...createDefaultSmartNotificationPreferences(),
    masterPushEnabled: false,
    inAppEnabled: false,
  });

  const res = await smartNotificationService.dispatchNotification({
    ownerUid: uid,
    category: 'rpg',
    eventType: 'rpg_level_up',
    priority: 'normal',
    title: 'Level Up! Level 2',
    body: 'Reached Level 2',
    severity: 'success',
    targetTab: 'rpg',
    idempotencyKey: `rpg_lvl:${uid}:2`,
    bypassSelfGuard: true,
  });
  assert.equal(res.sent, false);
  const list = await smartNotificationService.listNotifications(uid, { limit: 10 });
  assert.equal(list.items.length, 0);
});

test('Unified Notification Reliability: FCM failure after persistence keeps in-app notification intact', async () => {
  const uid = `u_notif_fcm_fail_${Date.now()}`;
  smartNotificationService.setPushSenderForTesting(async () => {
    throw new Error('FCM 503 outage');
  });

  try {
    await smartNotificationService.updatePreferences(uid, {
      ...createDefaultSmartNotificationPreferences(),
      masterPushEnabled: true,
      inAppEnabled: true,
      categories: {
        ...createDefaultSmartNotificationPreferences().categories,
        rpg: { inApp: true, push: true, email: true },
      },
    });

    const res = await smartNotificationService.dispatchNotification({
      ownerUid: uid,
      category: 'rpg',
      eventType: 'rpg_rank_up',
      priority: 'normal',
      title: 'Rank Up! D',
      body: 'Promoted to D rank.',
      severity: 'success',
      targetTab: 'rpg',
      idempotencyKey: `rpg_rank:${uid}:D`,
      bypassSelfGuard: true,
    });
    assert.equal(res.sent, true);
    const list = await smartNotificationService.listNotifications(uid, { limit: 10 });
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].title, 'Rank Up! D');
  } finally {
    smartNotificationService.setPushSenderForTesting(null);
  }
});

test('Unified Notification Reliability: concurrent duplicate Level Up dispatches create only ONE record', async () => {
  const uid = `u_notif_conc_${Date.now()}`;
  const results = await Promise.all([
    smartNotificationService.dispatchNotification({
      ownerUid: uid,
      category: 'rpg',
      eventType: 'rpg_level_up',
      priority: 'normal',
      title: 'Level Up! Level 10',
      body: 'Reached Level 10',
      severity: 'success',
      targetTab: 'rpg',
      idempotencyKey: `rpg_lvl:${uid}:10`,
      bypassSelfGuard: true,
    }),
    smartNotificationService.dispatchNotification({
      ownerUid: uid,
      category: 'rpg',
      eventType: 'rpg_level_up',
      priority: 'normal',
      title: 'Level Up! Level 10',
      body: 'Reached Level 10',
      severity: 'success',
      targetTab: 'rpg',
      idempotencyKey: `rpg_lvl:${uid}:10`,
      bypassSelfGuard: true,
    }),
  ]);
  assert.equal(results.filter((r) => r.sent).length, 1);
  assert.equal(results.filter((r) => r.duplicate).length, 1);
  const list = await smartNotificationService.listNotifications(uid, { limit: 10 });
  assert.equal(list.items.length, 1);
});
