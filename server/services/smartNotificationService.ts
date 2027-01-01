import crypto from 'crypto';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';
import { pushNotificationService } from '../integrations/pushNotificationService.js';
import {
  buildNotificationDeepLink,
  evaluateNotificationDelivery,
  normalizeSmartNotificationPreferences,
} from '../../src/lib/notificationPreferences.js';
import {
  applyNotificationPrivacyPreview,
  computeSnoozeUntilIso,
  generateDigestSummary,
  getAndroidChannelId,
  isNotificationExpired,
  resolveNotificationPriority,
} from '../../src/lib/notificationIntelligence.js';
import { formatDateInTimezone } from '../dateTime.js';
import type {
  NotificationAnalyticsSummary,
  NotificationClaimRecord,
  NotificationClaimState,
  NotificationDeliveryStatus,
  NotificationLifecycleState,
  SmartNotificationCategory,
  SmartNotificationDispatchInput,
  SmartNotificationPreferences,
  SmartNotificationRecord,
} from '../../src/types/notifications.js';

const memoryPreferences = new Map<string, SmartNotificationPreferences>();
const memoryNotifications = new Map<string, Map<string, SmartNotificationRecord>>();
const memoryDuplicatesPrevented = new Map<string, number>();
const memoryHourlyPushBuckets = new Map<string, number>();
const memoryNotificationClaims = new Map<string, NotificationClaimRecord>();
const CLAIM_LEASE_MS = 60_000;

export class SmartNotificationService {
  private customFirestore: any = null;
  private customPushSender: ((userId: string, payload: {
    title: string;
    body: string;
    targetTab: string;
    tag?: string;
    data?: Record<string, string>;
    bypassPreferences?: boolean;
  }) => Promise<{ delivered: number; failed: number; skipped?: boolean }>) | null = null;

  public setFirestoreForTesting(db: any): void {
    this.customFirestore = db;
  }

  public setPushSenderForTesting(
    sender: ((userId: string, payload: any) => Promise<{ delivered: number; failed: number; skipped?: boolean }>) | null
  ): void {
    this.customPushSender = sender;
  }

  private get useFirestore(): boolean {
    return Boolean(this.customFirestore || hasServiceAccountCredentials());
  }

  private get firestore() {
    return this.customFirestore || getAdminFirestore();
  }

  private getMemoryUserMap(ownerUid: string): Map<string, SmartNotificationRecord> {
    let userMap = memoryNotifications.get(ownerUid);
    if (!userMap) {
      userMap = new Map<string, SmartNotificationRecord>();
      memoryNotifications.set(ownerUid, userMap);
    }
    return userMap;
  }

  public async getPreferences(ownerUid: string): Promise<SmartNotificationPreferences> {
    if (!ownerUid || ownerUid.startsWith('gst_')) {
      return normalizeSmartNotificationPreferences(null);
    }
    if (this.useFirestore) {
      try {
        const doc = await this.firestore
          .collection('users')
          .doc(ownerUid)
          .collection('notificationPreferences')
          .doc('default')
          .get();
        if (doc.exists) {
          return normalizeSmartNotificationPreferences(doc.data());
        }
      } catch {
        // Fall through to memory/default
      }
    }
    return memoryPreferences.get(ownerUid) ?? normalizeSmartNotificationPreferences(null);
  }

  public async updatePreferences(
    ownerUid: string,
    patch: Partial<SmartNotificationPreferences> | Record<string, unknown>
  ): Promise<SmartNotificationPreferences> {
    if (!ownerUid || ownerUid.startsWith('gst_')) {
      throw new Error('Authenticated user required to update notification preferences');
    }
    const existing = await this.getPreferences(ownerUid);
    const mergedRaw = {
      ...existing,
      ...(patch as Record<string, unknown>),
      quietHours: {
        ...existing.quietHours,
        ...((patch as Partial<SmartNotificationPreferences>)?.quietHours || {}),
      },
      categories: {
        ...existing.categories,
        ...((patch as Partial<SmartNotificationPreferences>)?.categories || {}),
      },
      updatedAt: new Date().toISOString(),
    };
    const next = normalizeSmartNotificationPreferences(mergedRaw, existing.quietHours.timezone);
    memoryPreferences.set(ownerUid, next);

    if (this.useFirestore) {
      await this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notificationPreferences')
        .doc('default')
        .set(next, { merge: true });
    }
    return next;
  }

  public buildDeterministicId(ownerUid: string, idempotencyKey: string): string {
    return `ntf_${crypto.createHash('sha256').update(`${ownerUid}:${idempotencyKey}`).digest('hex').slice(0, 28)}`;
  }

  public async dispatchNotification(
    input: SmartNotificationDispatchInput
  ): Promise<{
    sent: boolean;
    duplicate?: boolean;
    skippedReason?: string;
    record?: SmartNotificationRecord;
    pushDelivered?: number;
  }> {
    const { ownerUid, category, eventType, title, body, targetTab, targetSubId, idempotencyKey } = input;
    if (!ownerUid || ownerUid.startsWith('gst_')) {
      return { sent: false, skippedReason: 'guest_user' };
    }
    if (!idempotencyKey || !idempotencyKey.trim()) {
      return { sent: false, skippedReason: 'missing_idempotency_key' };
    }
    if (input.actorUid && input.actorUid === ownerUid && !input.bypassSelfGuard) {
      return { sent: false, skippedReason: 'self_action_suppressed' };
    }

    const notifId = this.buildDeterministicId(ownerUid, idempotencyKey.trim());
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const priority = resolveNotificationPriority(category, eventType, input.priority);

    // Verify underlying target entity is still valid before sending (prevents stale reminders)
    if (input.validateTarget) {
      const stillValid = await Promise.resolve(input.validateTarget()).catch(() => false);
      if (!stillValid) {
        return { sent: false, skippedReason: 'target_no_longer_valid' };
      }
    }

    // Atomic claim before any push/persistence (prevents concurrent duplicate dispatch)
    const claimRes = await this.claimEventForDispatch(ownerUid, notifId, idempotencyKey.trim(), now);
    if (!claimRes.claimed) {
      memoryDuplicatesPrevented.set(ownerUid, (memoryDuplicatesPrevented.get(ownerUid) || 0) + 1);
      const existingRecord = this.useFirestore
        ? ((await this.firestore.collection('users').doc(ownerUid).collection('notifications').doc(notifId).get()).data() as SmartNotificationRecord | undefined)
        : this.getMemoryUserMap(ownerUid).get(notifId);
      return { sent: false, duplicate: true, skippedReason: claimRes.reason, record: existingRecord };
    }

    const claimAttempt = claimRes.attemptCount ?? 1;
    const prefs = await this.getPreferences(ownerUid);
    const decision = evaluateNotificationDelivery(prefs, category, now);

    if (!decision.allowInApp && !decision.allowPush) {
      await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt);
      return { sent: false, skippedReason: decision.reason || 'disabled_by_preferences' };
    }

    // Low-priority grouping for repetitive RPG XP awards when enabled
    if (
      prefs.antiSpam.groupLowPriority &&
      priority === 'low' &&
      eventType === 'rpg_xp_earned' &&
      decision.allowInApp
    ) {
      const grouped = await this.upsertLowPriorityGroupRecord({
        ownerUid,
        category,
        eventType,
        idempotencyKey: idempotencyKey.trim(),
        xpAmount: Math.max(0, Math.round(input.xpAmount ?? 0)),
        targetTab,
        prefs,
        now,
      });
      await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt);
      return { sent: true, record: grouped, pushDelivered: 0 };
    }

    // Atomic hourly push rate limit (critical security alerts bypass general rate limits)
    let suppressPushForSpam = false;
    if (priority !== 'critical' && decision.allowPush) {
      if (input.activeFeatureTab && input.activeFeatureTab === targetTab) {
        suppressPushForSpam = true;
      } else {
        const claimed = await this.claimHourlyPushSlot(ownerUid, prefs.antiSpam.maxPerHour, now);
        if (!claimed) {
          suppressPushForSpam = true;
        }
      }
    }

    let deliveryStatus: NotificationDeliveryStatus = 'in_app_only';
    let lifecycleState: NotificationLifecycleState = 'queued';
    let pushDelivered = 0;

    if (decision.allowPush && !suppressPushForSpam) {
      await this.transitionClaimState(ownerUid, notifId, 'sending', now, claimAttempt);
      const pushPreview = applyNotificationPrivacyPreview({
        category,
        title,
        body,
        privacyMode: prefs.privacyMode,
      });
      try {
        const sender =
          this.customPushSender ??
          ((uid, payload) => pushNotificationService.sendNotification(uid, payload));
        const pushRes = await sender(ownerUid, {
          title: pushPreview.title,
          body: pushPreview.body,
          targetTab,
          tag: `${category}:${eventType}`,
          bypassPreferences: true,
          data: {
            notificationId: notifId,
            category,
            eventType,
            priority,
            androidChannelId: getAndroidChannelId(category, priority),
            targetTab,
            ...(targetSubId ? { targetSubId } : {}),
            url: buildNotificationDeepLink(targetTab, targetSubId),
          },
        });
        pushDelivered = pushRes.delivered || 0;
        if (pushRes.delivered > 0) {
          deliveryStatus = 'push_sent';
          lifecycleState = 'sent_to_fcm';
          await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt);
        } else if (pushRes.failed > 0) {
          deliveryStatus = 'push_failed';
          lifecycleState = 'failed';
          await this.transitionClaimState(ownerUid, notifId, 'failed', now, claimAttempt);
        } else {
          deliveryStatus = 'push_skipped';
          lifecycleState = 'queued';
          await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt);
        }
      } catch {
        // Ambiguous external FCM failure/timeout: mark unknown to prevent blind duplicate retries
        deliveryStatus = 'push_failed';
        lifecycleState = 'failed';
        await this.transitionClaimState(ownerUid, notifId, 'unknown', now, claimAttempt);
      }
    } else {
      deliveryStatus = decision.reason || suppressPushForSpam ? 'push_skipped' : 'in_app_only';
      await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt);
    }

    if (!decision.allowInApp) {
      return { sent: pushDelivered > 0, pushDelivered };
    }

    const ttlSeconds = typeof input.ttlSeconds === 'number' && input.ttlSeconds > 0 ? input.ttlSeconds : 7 * 86_400;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

    const record: SmartNotificationRecord = {
      id: notifId,
      ownerUid,
      category,
      eventType,
      priority,
      lifecycleState,
      title: title.slice(0, 140),
      body: body.slice(0, 360),
      severity: input.severity ?? 'info',
      read: false,
      readAt: null,
      openedAt: null,
      expiresAt,
      snoozedUntil: null,
      targetTab,
      ...(targetSubId ? { targetSubId } : {}),
      deepLinkUrl: buildNotificationDeepLink(targetTab, targetSubId),
      idempotencyKey: idempotencyKey.trim(),
      deliveryStatus,
      createdAt: nowIso,
    };

    if (this.useFirestore) {
      await this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notifId)
        .set(record, { merge: false });
    } else {
      this.getMemoryUserMap(ownerUid).set(notifId, record);
    }

    return { sent: true, record, pushDelivered };
  }

  public async listNotifications(
    ownerUid: string,
    opts?: {
      limit?: number;
      category?: SmartNotificationCategory | 'all' | 'unread';
      unreadOnly?: boolean;
      beforeCreatedAt?: string;
    }
  ): Promise<{ items: SmartNotificationRecord[]; unreadCount: number; hasMore: boolean }> {
    if (!ownerUid || ownerUid.startsWith('gst_')) {
      return { items: [], unreadCount: 0, hasMore: false };
    }

    const limit = Math.max(1, Math.min(100, opts?.limit ?? 25));
    let all: SmartNotificationRecord[] = [];

    if (this.useFirestore) {
      const snap = await this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .orderBy('createdAt', 'desc')
        .limit(200)
        .get();
      all = snap.docs.map((d: any) => d.data() as SmartNotificationRecord);
    } else {
      all = Array.from(this.getMemoryUserMap(ownerUid).values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
    }

    const unreadCount = all.filter((n) => !n.read).length;

    const filtered = all.filter((n) => {
      if (opts?.unreadOnly && n.read) return false;
      if (opts?.category === 'unread' && n.read) return false;
      if (
        opts?.category &&
        opts.category !== 'all' &&
        opts.category !== 'unread' &&
        n.category !== opts.category
      ) {
        return false;
      }
      if (opts?.beforeCreatedAt && n.createdAt >= opts.beforeCreatedAt) return false;
      return true;
    });

    const items = filtered.slice(0, limit);
    return {
      items,
      unreadCount,
      hasMore: filtered.length > limit,
    };
  }

  public async markAsRead(ownerUid: string, notificationId: string): Promise<boolean> {
    if (!ownerUid || ownerUid.startsWith('gst_') || !notificationId) return false;
    const nowIso = new Date().toISOString();

    if (this.useFirestore) {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.update({ read: true, readAt: nowIso });
      return true;
    }

    const mem = this.getMemoryUserMap(ownerUid).get(notificationId);
    if (!mem) return false;
    this.getMemoryUserMap(ownerUid).set(notificationId, { ...mem, read: true, readAt: nowIso });
    return true;
  }

  public async markAllAsRead(ownerUid: string): Promise<number> {
    if (!ownerUid || ownerUid.startsWith('gst_')) return 0;
    const nowIso = new Date().toISOString();

    if (this.useFirestore) {
      const snap = await this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .where('read', '==', false)
        .limit(200)
        .get();
      if (snap.empty) return 0;
      const batch = this.firestore.batch();
      for (const doc of snap.docs) {
        batch.update(doc.ref, { read: true, readAt: nowIso });
      }
      await batch.commit();
      return snap.size;
    }

    const map = this.getMemoryUserMap(ownerUid);
    let count = 0;
    for (const [id, rec] of map.entries()) {
      if (!rec.read) {
        map.set(id, { ...rec, read: true, readAt: nowIso });
        count += 1;
      }
    }
    return count;
  }

  public async deleteNotification(ownerUid: string, notificationId: string): Promise<boolean> {
    if (!ownerUid || ownerUid.startsWith('gst_') || !notificationId) return false;

    if (this.useFirestore) {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    }

    return this.getMemoryUserMap(ownerUid).delete(notificationId);
  }

  public async clearAllNotifications(ownerUid: string): Promise<number> {
    if (!ownerUid || ownerUid.startsWith('gst_')) return 0;

    if (this.useFirestore) {
      const snap = await this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .limit(200)
        .get();
      if (snap.empty) return 0;
      const batch = this.firestore.batch();
      for (const doc of snap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
      return snap.size;
    }

    const map = this.getMemoryUserMap(ownerUid);
    const count = map.size;
    map.clear();
    return count;
  }

  public async markAsOpened(ownerUid: string, notificationId: string): Promise<boolean> {
    if (!ownerUid || ownerUid.startsWith('gst_') || !notificationId) return false;
    const nowIso = new Date().toISOString();

    if (this.useFirestore) {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.update({
        read: true,
        readAt: snap.data()?.readAt || nowIso,
        openedAt: snap.data()?.openedAt || nowIso,
        lifecycleState: 'opened',
      });
      return true;
    }

    const mem = this.getMemoryUserMap(ownerUid).get(notificationId);
    if (!mem) return false;
    this.getMemoryUserMap(ownerUid).set(notificationId, {
      ...mem,
      read: true,
      readAt: mem.readAt || nowIso,
      openedAt: mem.openedAt || nowIso,
      lifecycleState: 'opened',
    });
    return true;
  }

  public async snoozeNotification(
    ownerUid: string,
    notificationId: string,
    option: '10m' | '30m' | 'tomorrow',
    now: Date = new Date()
  ): Promise<SmartNotificationRecord | null> {
    if (!ownerUid || ownerUid.startsWith('gst_') || !notificationId) return null;
    const prefs = await this.getPreferences(ownerUid);
    const snoozedUntil = computeSnoozeUntilIso(option, now, prefs.quietHours.timezone);

    if (this.useFirestore) {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      await ref.update({ snoozedUntil });
      return { ...(snap.data() as SmartNotificationRecord), snoozedUntil };
    }

    const mem = this.getMemoryUserMap(ownerUid).get(notificationId);
    if (!mem) return null;
    const updated = { ...mem, snoozedUntil };
    this.getMemoryUserMap(ownerUid).set(notificationId, updated);
    return updated;
  }

  public async getAnalytics(
    ownerUid: string,
    now: Date = new Date()
  ): Promise<NotificationAnalyticsSummary> {
    const byCategory: NotificationAnalyticsSummary['byCategory'] = {
      study: { attempted: 0, opened: 0 },
      focus: { attempted: 0, opened: 0 },
      rpg: { attempted: 0, opened: 0 },
      fitness: { attempted: 0, opened: 0 },
      finance: { attempted: 0, opened: 0 },
      social: { attempted: 0, opened: 0 },
    };

    const { items } = await this.listNotifications(ownerUid, { limit: 100 });
    let fcmAccepted = 0;
    let failed = 0;
    let opened = 0;
    let expired = 0;

    for (const item of items) {
      byCategory[item.category].attempted += 1;
      if (item.deliveryStatus === 'push_sent') fcmAccepted += 1;
      if (item.deliveryStatus === 'push_failed' || item.lifecycleState === 'failed') failed += 1;
      if (item.lifecycleState === 'opened' || item.openedAt) {
        opened += 1;
        byCategory[item.category].opened += 1;
      }
      if (isNotificationExpired(item, now)) expired += 1;
    }

    return {
      attempted: items.length,
      fcmAccepted,
      failed,
      opened,
      expired,
      duplicatesPrevented: memoryDuplicatesPrevented.get(ownerUid) || 0,
      byCategory,
    };
  }

  /**
   * Race-safe hourly push slot claimer:
   * - In Firestore mode: uses runTransaction on notification_rate_limits/{hourBucket}.
   * - In memory mode: performs synchronous check-and-increment before any await.
   */
  public async claimHourlyPushSlot(
    ownerUid: string,
    maxPerHour: number,
    now: Date = new Date()
  ): Promise<boolean> {
    const hourBucket = now.toISOString().slice(0, 13); // YYYY-MM-DDTHH UTC
    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notification_rate_limits')
        .doc(hourBucket);
      return await this.firestore.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const current = snap.exists ? Number(snap.data()?.count || 0) : 0;
        if (current >= maxPerHour) {
          return false;
        }
        tx.set(ref, { hourBucket, count: current + 1, updatedAt: now.toISOString() }, { merge: true });
        return true;
      });
    }

    const memKey = `${ownerUid}:${hourBucket}`;
    const current = memoryHourlyPushBuckets.get(memKey) || 0;
    if (current >= maxPerHour) {
      return false;
    }
    memoryHourlyPushBuckets.set(memKey, current + 1);
    return true;
  }

  public async dispatchDueSnoozedNotifications(
    ownerUid: string,
    now: Date = new Date()
  ): Promise<number> {
    const { items } = await this.listNotifications(ownerUid, { limit: 100 });
    let dispatched = 0;

    for (const item of items) {
      if (!item.snoozedUntil || item.read || isNotificationExpired(item, now)) continue;
      const snoozeMs = Date.parse(item.snoozedUntil);
      if (!Number.isFinite(snoozeMs) || snoozeMs > now.getTime()) continue;

      const snoozeStamp = item.snoozedUntil;
      // Clear snoozedUntil first so concurrent sweeps do not re-fire
      if (this.useFirestore) {
        await this.firestore
          .collection('users')
          .doc(ownerUid)
          .collection('notifications')
          .doc(item.id)
          .update({ snoozedUntil: null })
          .catch(() => {});
      } else {
        const mem = this.getMemoryUserMap(ownerUid).get(item.id);
        if (mem) {
          this.getMemoryUserMap(ownerUid).set(item.id, { ...mem, snoozedUntil: null });
        }
      }

      const res = await this.dispatchNotification({
        ownerUid,
        category: item.category,
        eventType: `${item.eventType}_snoozed`,
        priority: item.priority,
        title: `Reminder: ${item.title}`,
        body: item.body,
        severity: item.severity,
        targetTab: item.targetTab,
        targetSubId: item.targetSubId,
        idempotencyKey: `snooze_fire:${item.id}:${snoozeStamp}`,
        bypassSelfGuard: true,
        now,
      });
      if (res.sent) dispatched += 1;
    }
    return dispatched;
  }

  public async dispatchDueDigests(
    ownerUid: string,
    now: Date = new Date()
  ): Promise<{ dailySent: boolean; weeklySent: boolean }> {
    const prefs = await this.getPreferences(ownerUid);
    if (!prefs.digest.dailySummary && !prefs.digest.weeklySummary) {
      return { dailySent: false, weeklySent: false };
    }

    const { items } = await this.listNotifications(ownerUid, { limit: 100 });
    const tz = prefs.quietHours.timezone || 'Asia/Kolkata';
    const localDateKey = formatDateInTimezone(now, tz);
    let dailySent = false;
    let weeklySent = false;

    if (prefs.digest.dailySummary) {
      const digest = generateDigestSummary({ kind: 'daily', notifications: items, prefs, now });
      if (digest.eligible) {
        const res = await this.dispatchNotification({
          ownerUid,
          category: 'study',
          eventType: 'daily_digest',
          priority: 'low',
          title: digest.title,
          body: digest.body,
          targetTab: 'dashboard',
          idempotencyKey: `digest:daily:${localDateKey}`,
          bypassSelfGuard: true,
          now,
        });
        dailySent = Boolean(res.sent);
      }
    }

    if (prefs.digest.weeklySummary) {
      const digest = generateDigestSummary({ kind: 'weekly', notifications: items, prefs, now });
      if (digest.eligible) {
        // Key by ISO year-month-week bucket (day / 7) in user's timezone
        const dayNum = Number(localDateKey.slice(8, 10)) || 1;
        const weekBucket = `${localDateKey.slice(0, 7)}-W${Math.ceil(dayNum / 7)}`;
        const res = await this.dispatchNotification({
          ownerUid,
          category: 'study',
          eventType: 'weekly_digest',
          priority: 'low',
          title: digest.title,
          body: digest.body,
          targetTab: 'dashboard',
          idempotencyKey: `digest:weekly:${weekBucket}`,
          bypassSelfGuard: true,
          now,
        });
        weeklySent = Boolean(res.sent);
      }
    }

    return { dailySent, weeklySent };
  }

  public async claimEventForDispatch(
    ownerUid: string,
    notifId: string,
    idempotencyKey: string,
    now: Date = new Date()
  ): Promise<{ claimed: boolean; reason?: string; attemptCount?: number }> {
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + CLAIM_LEASE_MS).toISOString();

    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const claimRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notification_claims')
        .doc(notifId);
      return await this.firestore.runTransaction(async (tx: any) => {
        const snap = await tx.get(claimRef);
        if (snap.exists) {
          const existing = snap.data() as NotificationClaimRecord;
          if (existing.state === 'sent' || existing.state === 'unknown') {
            return { claimed: false, reason: `already_${existing.state}` };
          }
          if (
            (existing.state === 'claimed' || existing.state === 'sending') &&
            existing.leaseExpiresAt > nowIso
          ) {
            return { claimed: false, reason: 'active_lease_held' };
          }
          const nextAttempt = (existing.attemptCount || 1) + 1;
          tx.set(
            claimRef,
            {
              ...existing,
              state: 'claimed',
              leaseExpiresAt,
              attemptCount: nextAttempt,
              updatedAt: nowIso,
            },
            { merge: true }
          );
          return { claimed: true, attemptCount: nextAttempt };
        }
        tx.set(claimRef, {
          id: notifId,
          ownerUid,
          idempotencyKey,
          state: 'claimed',
          leaseExpiresAt,
          attemptCount: 1,
          updatedAt: nowIso,
        });
        return { claimed: true, attemptCount: 1 };
      });
    }

    const memKey = `${ownerUid}:${notifId}`;
    const existing = memoryNotificationClaims.get(memKey);
    if (existing) {
      if (existing.state === 'sent' || existing.state === 'unknown') {
        return { claimed: false, reason: `already_${existing.state}` };
      }
      if (
        (existing.state === 'claimed' || existing.state === 'sending') &&
        existing.leaseExpiresAt > nowIso
      ) {
        return { claimed: false, reason: 'active_lease_held' };
      }
      const nextAttempt = existing.attemptCount + 1;
      memoryNotificationClaims.set(memKey, {
        ...existing,
        state: 'claimed',
        leaseExpiresAt,
        attemptCount: nextAttempt,
        updatedAt: nowIso,
      });
      return { claimed: true, attemptCount: nextAttempt };
    }

    memoryNotificationClaims.set(memKey, {
      id: notifId,
      ownerUid,
      idempotencyKey,
      state: 'claimed',
      leaseExpiresAt,
      attemptCount: 1,
      updatedAt: nowIso,
    });
    return { claimed: true, attemptCount: 1 };
  }

  public async transitionClaimState(
    ownerUid: string,
    notifId: string,
    state: NotificationClaimState,
    now: Date = new Date(),
    expectedAttemptCount?: number
  ): Promise<boolean> {
    const nowIso = now.toISOString();
    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const claimRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notification_claims')
        .doc(notifId);
      return await this.firestore
        .runTransaction(async (tx: any) => {
          const snap = await tx.get(claimRef);
          if (!snap.exists) return false;
          const existing = snap.data() as NotificationClaimRecord;
          if (
            typeof expectedAttemptCount === 'number' &&
            existing.attemptCount !== expectedAttemptCount
          ) {
            return false;
          }
          if (existing.state === 'sent' && state !== 'sent') {
            return false;
          }
          tx.set(claimRef, { state, updatedAt: nowIso }, { merge: true });
          return true;
        })
        .catch(() => false);
    }
    const memKey = `${ownerUid}:${notifId}`;
    const existing = memoryNotificationClaims.get(memKey);
    if (!existing) return false;
    if (typeof expectedAttemptCount === 'number' && existing.attemptCount !== expectedAttemptCount) {
      return false;
    }
    if (existing.state === 'sent' && state !== 'sent') {
      return false;
    }
    memoryNotificationClaims.set(memKey, { ...existing, state, updatedAt: nowIso });
    return true;
  }

  private async upsertLowPriorityGroupRecord(params: {
    ownerUid: string;
    category: SmartNotificationCategory;
    eventType: string;
    idempotencyKey: string;
    xpAmount: number;
    targetTab: string;
    prefs: SmartNotificationPreferences;
    now: Date;
  }): Promise<SmartNotificationRecord> {
    const { ownerUid, category, eventType, idempotencyKey, xpAmount, targetTab, prefs, now } = params;
    const localDateKey = formatDateInTimezone(now, prefs.quietHours.timezone || 'Asia/Kolkata');
    const groupId = `ntf_grp_${category}_${localDateKey}`;
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + 7 * 86_400 * 1000).toISOString();

    const mergeRecord = (existing: SmartNotificationRecord | undefined): SmartNotificationRecord => {
      const prevIds = existing?.groupedEventIds ?? [];
      if (prevIds.includes(idempotencyKey)) {
        return existing!;
      }
      const nextCount = (existing?.groupCount ?? 0) + 1;
      const nextXp = (existing?.groupXpTotal ?? 0) + xpAmount;
      const nextIds = [...prevIds.slice(-99), idempotencyKey];
      return {
        id: groupId,
        ownerUid,
        category,
        eventType: `${eventType}_grouped`,
        priority: 'low',
        lifecycleState: 'queued',
        title: 'RPG Activity Summary',
        body:
          nextXp > 0
            ? `You earned ${nextXp} verified XP from ${nextCount} ${nextCount === 1 ? 'activity' : 'activities'}.`
            : `${nextCount} low-priority ${category} updates today.`,
        severity: 'info',
        read: false,
        readAt: null,
        openedAt: null,
        expiresAt,
        snoozedUntil: null,
        targetTab,
        deepLinkUrl: buildNotificationDeepLink(targetTab),
        idempotencyKey: groupId,
        deliveryStatus: 'in_app_only',
        groupCount: nextCount,
        groupXpTotal: nextXp,
        groupedEventIds: nextIds,
        createdAt: existing?.createdAt || nowIso,
      };
    };

    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const ref = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(groupId);
      return await this.firestore.runTransaction(async (tx: any) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? (snap.data() as SmartNotificationRecord) : undefined;
        const next = mergeRecord(existing);
        tx.set(ref, next, { merge: true });
        return next;
      });
    }

    const userMap = this.getMemoryUserMap(ownerUid);
    const next = mergeRecord(userMap.get(groupId));
    userMap.set(groupId, next);
    return next;
  }
}

export const smartNotificationService = new SmartNotificationService();
