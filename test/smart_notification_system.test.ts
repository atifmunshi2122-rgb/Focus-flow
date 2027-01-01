import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNotificationDeepLink,
  createDefaultSmartNotificationPreferences,
  evaluateNotificationDelivery,
  isWithinQuietHours,
  normalizeSmartNotificationPreferences,
} from '../src/lib/notificationPreferences.ts';
import { SmartNotificationService } from '../server/services/smartNotificationService.ts';

test('SmartNotificationPreferences: optional push categories default to disabled until explicitly enabled', () => {
  const defaults = createDefaultSmartNotificationPreferences('Asia/Kolkata');
  assert.equal(defaults.masterPushEnabled, false);
  assert.equal(defaults.inAppEnabled, true);
  for (const cat of ['study', 'focus', 'rpg', 'fitness', 'finance', 'social'] as const) {
    assert.equal(defaults.categories[cat].push, false);
    assert.equal(defaults.categories[cat].inApp, true);
  }

  const evalDefault = evaluateNotificationDelivery(defaults, 'finance');
  assert.equal(evalDefault.allowInApp, true);
  assert.equal(evalDefault.allowPush, false);
  assert.equal(evalDefault.reason, 'master_push_disabled');
});

test('Quiet Hours and timezone evaluation handles overnight wrap accurately', () => {
  const prefs = normalizeSmartNotificationPreferences({
    masterPushEnabled: true,
    quietHours: {
      enabled: true,
      startHour: 22,
      endHour: 7,
      timezone: 'Asia/Kolkata',
    },
    categories: {
      study: { inApp: true, push: true },
    },
  });

  // 18:00 UTC = 23:30 IST -> inside Quiet Hours (22:00-07:00 IST)
  const istNight = new Date('2027-01-01T18:00:00.000Z');
  assert.equal(isWithinQuietHours(prefs, istNight), true);
  const nightDecision = evaluateNotificationDelivery(prefs, 'study', istNight);
  assert.equal(nightDecision.allowInApp, true);
  assert.equal(nightDecision.allowPush, false);
  assert.equal(nightDecision.reason, 'quiet_hours');

  // 06:00 UTC = 11:30 IST -> outside Quiet Hours
  const istDay = new Date('2027-01-01T06:00:00.000Z');
  assert.equal(isWithinQuietHours(prefs, istDay), false);
  const dayDecision = evaluateNotificationDelivery(prefs, 'study', istDay);
  assert.equal(dayDecision.allowInApp, true);
  assert.equal(dayDecision.allowPush, true);
});

test('SmartNotificationService: idempotency, self-action guard, user isolation, pagination, and push dispatch', async () => {
  const svc = new SmartNotificationService();
  const pushCalls: Array<{ uid: string; title: string; targetTab: string }> = [];
  svc.setPushSenderForTesting(async (uid, payload) => {
    pushCalls.push({ uid, title: payload.title, targetTab: payload.targetTab });
    return { delivered: 1, failed: 0 };
  });

  const userA = 'uid_notif_a';
  const userB = 'uid_notif_b';

  // Enable master push + finance push for userA
  await svc.updatePreferences(userA, {
    masterPushEnabled: true,
    categories: {
      finance: { inApp: true, push: true },
      study: { inApp: true, push: false },
    } as any,
  });

  // Persists across reads
  const loadedPrefs = await svc.getPreferences(userA);
  assert.equal(loadedPrefs.masterPushEnabled, true);
  assert.equal(loadedPrefs.categories.finance.push, true);
  assert.equal(loadedPrefs.categories.study.push, false);

  // Self-action suppressed unless bypassSelfGuard is true
  const selfRes = await svc.dispatchNotification({
    ownerUid: userA,
    actorUid: userA,
    category: 'finance',
    eventType: 'couple_vault_withdrawal_requested',
    title: 'Self',
    body: 'Self',
    targetTab: 'vaults',
    idempotencyKey: 'self_1',
  });
  assert.equal(selfRes.sent, false);
  assert.equal(selfRes.skippedReason, 'self_action_suppressed');

  // Guest user blocked
  const guestRes = await svc.dispatchNotification({
    ownerUid: 'gst_123',
    category: 'study',
    eventType: 'revision_due',
    title: 'Guest',
    body: 'Guest',
    targetTab: 'study',
    idempotencyKey: 'guest_1',
  });
  assert.equal(guestRes.sent, false);

  // Valid finance event dispatches once and triggers push
  const sent1 = await svc.dispatchNotification({
    ownerUid: userA,
    actorUid: userB,
    category: 'finance',
    eventType: 'couple_vault_withdrawal_requested',
    title: 'Withdrawal Request',
    body: 'Partner requested a withdrawal.',
    targetTab: 'vaults',
    targetSubId: 'vault_1',
    idempotencyKey: 'wdr_req_1',
    now: new Date('2027-01-01T10:00:00.000Z'),
  });
  assert.equal(sent1.sent, true);
  assert.equal(sent1.pushDelivered, 1);
  assert.equal(pushCalls.length, 1);
  assert.equal(sent1.record?.deepLinkUrl, buildNotificationDeepLink('vaults', 'vault_1'));

  // Duplicate idempotencyKey sends NO duplicate
  const dup = await svc.dispatchNotification({
    ownerUid: userA,
    actorUid: userB,
    category: 'finance',
    eventType: 'couple_vault_withdrawal_requested',
    title: 'Withdrawal Request',
    body: 'Partner requested a withdrawal.',
    targetTab: 'vaults',
    idempotencyKey: 'wdr_req_1',
  });
  assert.equal(dup.sent, false);
  assert.equal(dup.duplicate, true);
  assert.equal(pushCalls.length, 1);

  // Study event with push=false delivers in-app only
  const studySent = await svc.dispatchNotification({
    ownerUid: userA,
    category: 'study',
    eventType: 'revision_due',
    title: 'Revision Due',
    body: 'Kinematics revision is due today.',
    targetTab: 'study',
    idempotencyKey: 'rev_due_1',
    now: new Date('2027-01-01T11:00:00.000Z'),
  });
  assert.equal(studySent.sent, true);
  assert.equal(studySent.record?.deliveryStatus, 'push_skipped');
  assert.equal(pushCalls.length, 1);

  // User isolation: userB cannot see or mark/delete userA's notifications
  const listB = await svc.listNotifications(userB);
  assert.equal(listB.items.length, 0);
  assert.equal(await svc.markAsRead(userB, sent1.record!.id), false);
  assert.equal(await svc.deleteNotification(userB, sent1.record!.id), false);

  // Pagination & read/delete lifecycle for userA
  const page1 = await svc.listNotifications(userA, { limit: 1 });
  assert.equal(page1.items.length, 1);
  assert.equal(page1.unreadCount, 2);
  assert.equal(page1.hasMore, true);

  const page2 = await svc.listNotifications(userA, {
    limit: 1,
    beforeCreatedAt: page1.items[0].createdAt,
  });
  assert.equal(page2.items.length, 1);
  assert.equal(page2.hasMore, false);

  assert.equal(await svc.markAsRead(userA, sent1.record!.id), true);
  const afterRead = await svc.listNotifications(userA);
  assert.equal(afterRead.unreadCount, 1);

  assert.equal(await svc.markAllAsRead(userA), 1);
  assert.equal((await svc.listNotifications(userA)).unreadCount, 0);

  assert.equal(await svc.deleteNotification(userA, sent1.record!.id), true);
  assert.equal((await svc.listNotifications(userA)).items.length, 1);

  assert.equal(await svc.clearAllNotifications(userA), 1);
  assert.equal((await svc.listNotifications(userA)).items.length, 0);
});
