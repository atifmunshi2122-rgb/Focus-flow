import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNotificationPrivacyPreview,
  computeSnoozeUntilIso,
  generateDigestSummary,
  isNotificationExpired,
  resolveNotificationPriority,
} from '../src/lib/notificationIntelligence.ts';
import { normalizeSmartNotificationPreferences } from '../src/lib/notificationPreferences.ts';
import { SmartNotificationService } from '../server/services/smartNotificationService.ts';

test('Priority resolution assigns critical/high/normal/low without elevating ordinary reminders', () => {
  assert.equal(resolveNotificationPriority('finance', 'security_login_alert'), 'critical');
  assert.equal(resolveNotificationPriority('finance', 'couple_vault_withdrawal_requested'), 'high');
  assert.equal(resolveNotificationPriority('study', 'revision_reminder'), 'normal');
  assert.equal(resolveNotificationPriority('rpg', 'achievement_unlocked'), 'low');
});

test('Privacy mode hides financial amounts and social message details in push previews', () => {
  const generic = applyNotificationPrivacyPreview({
    category: 'finance',
    title: 'Budget Exceeded: ₹12,500 spent',
    body: 'You exceeded your Food budget by ₹2,500',
    privacyMode: 'generic',
  });
  assert.equal(generic.title, 'FocusFlow');
  assert.ok(!generic.body.includes('12,500'));
  assert.ok(!generic.body.includes('2,500'));

  const full = applyNotificationPrivacyPreview({
    category: 'finance',
    title: 'Budget Exceeded',
    body: 'Details here',
    privacyMode: 'full',
  });
  assert.equal(full.title, 'Budget Exceeded');
});

test('Notification Digest respects explicit opt-in and category preferences', () => {
  const now = new Date('2027-01-01T12:00:00.000Z');
  const prefs = normalizeSmartNotificationPreferences({
    digest: { dailySummary: false, weeklySummary: true },
    categories: { study: { inApp: true, push: false }, finance: { inApp: false, push: false } } as any,
  });

  const sample = [
    {
      id: 'n1',
      ownerUid: 'u1',
      category: 'study' as const,
      eventType: 'revision_due',
      priority: 'normal' as const,
      lifecycleState: 'sent_to_fcm' as const,
      title: 'Study',
      body: 'Study',
      severity: 'info' as const,
      read: false,
      targetTab: 'study',
      idempotencyKey: 'k1',
      deliveryStatus: 'push_sent' as const,
      createdAt: '2027-01-01T10:00:00.000Z',
    },
    {
      id: 'n2',
      ownerUid: 'u1',
      category: 'finance' as const,
      eventType: 'budget',
      priority: 'high' as const,
      lifecycleState: 'sent_to_fcm' as const,
      title: 'Finance',
      body: 'Finance',
      severity: 'warning' as const,
      read: false,
      targetTab: 'finance',
      idempotencyKey: 'k2',
      deliveryStatus: 'push_sent' as const,
      createdAt: '2027-01-01T10:00:00.000Z',
    },
  ];

  // Daily digest disabled -> not eligible
  assert.equal(generateDigestSummary({ kind: 'daily', notifications: sample, prefs, now }).eligible, false);

  // Weekly digest enabled -> includes study (inApp=true) and excludes finance (inApp=false)
  const weekly = generateDigestSummary({ kind: 'weekly', notifications: sample, prefs, now });
  assert.equal(weekly.eligible, true);
  assert.equal(weekly.countsByCategory.study, 1);
  assert.equal(weekly.countsByCategory.finance, 0);
});

test('Anti-spam rate limit, active-feature suppression, critical bypass, stale-target check, snooze, expiry, and analytics', async () => {
  const svc = new SmartNotificationService();
  let pushCount = 0;
  svc.setPushSenderForTesting(async () => {
    pushCount += 1;
    return { delivered: 1, failed: 0 };
  });

  const uid = 'uid_intel_1';
  await svc.updatePreferences(uid, {
    masterPushEnabled: true,
    privacyMode: 'generic',
    antiSpam: { maxPerHour: 1, groupLowPriority: true },
    categories: {
      study: { inApp: true, push: true },
      finance: { inApp: true, push: true },
    } as any,
  });

  // Stale target validation prevents sending reminder for completed/deleted task
  const staleRes = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'task_deadline',
    title: 'Task Due',
    body: 'Complete homework',
    targetTab: 'tasks',
    idempotencyKey: 'stale_1',
    validateTarget: () => false,
  });
  assert.equal(staleRes.sent, false);
  assert.equal(staleRes.skippedReason, 'target_no_longer_valid');

  // Active feature tab suppresses redundant push
  const activeTabRes = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Revise',
    body: 'Revise',
    targetTab: 'study',
    activeFeatureTab: 'study',
    idempotencyKey: 'active_tab_1',
  });
  assert.equal(activeTabRes.sent, true);
  assert.equal(pushCount, 0);

  // First normal push succeeds (hits maxPerHour=1)
  const normal1 = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'study',
    eventType: 'revision_due',
    title: 'Revise 1',
    body: 'Revise 1',
    targetTab: 'study',
    idempotencyKey: 'norm_1',
    ttlSeconds: 60,
  });
  assert.equal(normal1.sent, true);
  assert.equal(pushCount, 1);
  assert.equal(normal1.record?.lifecycleState, 'sent_to_fcm');

  // Critical security alert bypasses maxPerHour=1 rate limit
  const critical1 = await svc.dispatchNotification({
    ownerUid: uid,
    category: 'finance',
    eventType: 'security_alert',
    priority: 'critical',
    title: 'Security Alert',
    body: 'New login detected',
    targetTab: 'settings',
    idempotencyKey: 'crit_1',
  });
  assert.equal(critical1.sent, true);
  assert.equal(pushCount, 2);

  // Snooze & Open tracking
  const snoozed = await svc.snoozeNotification(uid, normal1.record!.id, '30m', new Date('2027-01-01T10:00:00.000Z'));
  assert.equal(snoozed?.snoozedUntil, computeSnoozeUntilIso('30m', new Date('2027-01-01T10:00:00.000Z')));

  assert.equal(await svc.markAsOpened(uid, normal1.record!.id), true);
  assert.equal(isNotificationExpired(normal1.record!, new Date(Date.now() + 120_000)), true);

  // Analytics distinguishes fcmAccepted vs opened
  const analytics = await svc.getAnalytics(uid);
  assert.equal(analytics.fcmAccepted, 2);
  assert.equal(analytics.opened, 1);
  assert.equal(analytics.byCategory.study.opened, 1);
});
