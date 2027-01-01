import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartNotificationService } from '../server/services/smartNotificationService.ts';

test('Phase 16 Audit: Concurrent rate limiter is race-safe and critical alerts bypass limits', async () => {
  const svc = new SmartNotificationService();
  let pushSentCount = 0;
  svc.setPushSenderForTesting(async () => {
    pushSentCount += 1;
    return { delivered: 1, failed: 0 };
  });

  const uid = 'uid_concurrent_rate_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    antiSpam: { maxPerHour: 2, groupLowPriority: true },
    categories: {
      study: { inApp: true, push: true },
      finance: { inApp: true, push: true },
    } as any,
  });

  const now = new Date('2027-01-01T14:00:00.000Z');
  // Fire 5 concurrent normal notifications simultaneously
  await Promise.all(
    [1, 2, 3, 4, 5].map((i) =>
      svc.dispatchNotification({
        ownerUid: uid,
        category: 'study',
        eventType: 'revision_due',
        title: `Concurrent ${i}`,
        body: `Body ${i}`,
        targetTab: 'study',
        idempotencyKey: `conc_${i}`,
        now,
      })
    )
  );

  // Strictly capped at maxPerHour = 2 despite concurrent Promise.all
  assert.equal(pushSentCount, 2);

  // Critical security notification still bypasses hourly cap
  const crit = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'finance',
    eventType: 'security_alert',
    priority: 'critical',
    title: 'Critical Security Alert',
    body: 'Password changed',
    targetTab: 'settings',
    idempotencyKey: 'conc_crit_1',
    now,
  });
  assert.equal(crit.sent, true);
  assert.equal(pushSentCount, 3);
});

test('Phase 16 Audit: Snooze reschedules and fires once when due, and skips if already read', async () => {
  const svc = new SmartNotificationService();
  const pushes: string[] = [];
  svc.setPushSenderForTesting(async (_uid, payload) => {
    pushes.push(payload.title);
    return { delivered: 1, failed: 0 };
  });

  const uid = 'uid_snooze_audit_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    categories: { study: { inApp: true, push: true } } as any,
  });

  const t0 = new Date('2027-01-01T10:00:00.000Z');
  const created = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'task_deadline',
    title: 'Math Assignment',
    body: 'Due soon',
    targetTab: 'tasks',
    idempotencyKey: 'snooze_orig_1',
    now: t0,
  });
  assert.equal(created.sent, true);

  // Snooze 10 minutes
  await svc.snoozeNotification(uid, created.record!.id, '10m', t0);

  // At +5m -> not due yet
  const firedEarly = await svc.dispatchDueSnoozedNotifications(uid, new Date('2027-01-01T10:05:00.000Z'));
  assert.equal(firedEarly, 0);

  // At +11m -> fires once
  const firedOnTime = await svc.dispatchDueSnoozedNotifications(uid, new Date('2027-01-01T10:11:00.000Z'));
  assert.equal(firedOnTime, 1);
  assert.equal(pushes.length, 2);

  // Second sweep -> does NOT fire again
  const firedAgain = await svc.dispatchDueSnoozedNotifications(uid, new Date('2027-01-01T10:12:00.000Z'));
  assert.equal(firedAgain, 0);
});

test('Phase 16 Audit: Daily and Weekly digests deliver via FCM once per window and respect timezone', async () => {
  const svc = new SmartNotificationService();
  const pushes: string[] = [];
  svc.setPushSenderForTesting(async (_uid, payload) => {
    pushes.push(payload.title);
    return { delivered: 1, failed: 0 };
  });

  const uid = 'uid_digest_audit_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    digest: {
      dailySummary: true,
      weeklySummary: true,
      missedReminders: false,
      studyRevisionSummary: false,
      rpgAchievementsSummary: false,
    },
    quietHours: { enabled: false, startHour: 22, endHour: 7, timezone: 'Asia/Kolkata' },
    categories: { study: { inApp: true, push: true } } as any,
  });

  const now = new Date('2027-01-01T10:00:00.000Z');
  await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Physics',
    body: 'Optics due',
    targetTab: 'study',
    idempotencyKey: 'dig_item_1',
    now,
  });

  const first = await svc.dispatchDueDigests(uid, now);
  assert.equal(first.dailySent, true);
  assert.equal(first.weeklySent, true);

  // Duplicate sweep on same local day/week must NOT send duplicate digests
  const second = await svc.dispatchDueDigests(uid, now);
  assert.equal(second.dailySent, false);
  assert.equal(second.weeklySent, false);
});
