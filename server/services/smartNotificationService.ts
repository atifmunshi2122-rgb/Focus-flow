import crypto from 'crypto';
import { getAdminFirestore, hasServiceAccountCredentials, lookupFirebaseUserWithServiceAccount } from '../firebaseAdmin.js';
import { pushNotificationService } from '../integrations/pushNotificationService.js';
import { emailNotificationService, type EmailTemplateKey } from './emailNotificationService.js';
import {
  buildNotificationDeepLink,
  EVENT_CHANNEL_POLICY,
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
  OutboxPushState,
  SmartNotificationCategory,
  SmartNotificationDispatchInput,
  SmartNotificationPreferences,
  SmartNotificationRecord,
  SnoozeClaimRecord,
  SnoozeClaimState,
} from '../../src/types/notifications.js';

const memoryPreferences = new Map<string, SmartNotificationPreferences>();
const memoryNotifications = new Map<string, Map<string, SmartNotificationRecord>>();
const memoryDuplicatesPrevented = new Map<string, number>();
const memoryHourlyPushBuckets = new Map<string, number>();
const memoryNotificationClaims = new Map<string, NotificationClaimRecord>();
const memorySnoozeClaims = new Map<string, SnoozeClaimRecord>();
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
      emailDigest: {
        ...existing.emailDigest,
        ...((patch as Partial<SmartNotificationPreferences>)?.emailDigest || {}),
      },
      emailCategories: {
        ...existing.emailCategories,
        ...((patch as Partial<SmartNotificationPreferences>)?.emailCategories || {}),
        security: true,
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
    const policy = EVENT_CHANNEL_POLICY[eventType];
    const priority = resolveNotificationPriority(category, eventType, input.priority ?? policy?.priority);
    const isMandatory = Boolean(input.mandatory || policy?.mandatory || priority === 'critical');
    const resolvedEmailCategory = input.emailCategory ?? policy?.emailCategory;
    const resolvedEmailTemplate = (input.emailTemplateKey ?? policy?.emailTemplateKey) as EmailTemplateKey | undefined;
    const wantsEmail = Boolean(input.sendEmail ?? policy?.email ?? isMandatory) && Boolean(resolvedEmailTemplate);

    // Verify underlying target entity is still valid before sending (prevents stale reminders)
    if (input.validateTarget) {
      const stillValid = await Promise.resolve(input.validateTarget()).catch(() => false);
      if (!stillValid) {
        return { sent: false, skippedReason: 'target_no_longer_valid' };
      }
    }

    const prefs = await this.getPreferences(ownerUid);
    const decision = evaluateNotificationDelivery(prefs, category, now, {
      priority,
      mandatory: isMandatory,
      emailCategory: resolvedEmailCategory,
    });

    // Independent Email Delivery Channel (awaited safely so serverless runtimes do not drop it!)
    if (
      wantsEmail &&
      resolvedEmailTemplate &&
      (decision.allowEmail || isMandatory) &&
      (this.useFirestore || Boolean(input.recipientEmail))
    ) {
      try {
        let toEmail = input.recipientEmail ?? null;
        let emailVerified = Boolean(input.recipientEmailVerified);
        if (!toEmail && hasServiceAccountCredentials()) {
          const authUser = await lookupFirebaseUserWithServiceAccount(ownerUid).catch(() => null);
          toEmail = authUser?.email ?? null;
          emailVerified = Boolean(authUser?.emailVerified);
        }
        if (toEmail) {
          await emailNotificationService.sendEmail({
            ownerUid,
            toEmail,
            emailVerified,
            templateKey: resolvedEmailTemplate,
            context: {
              title,
              message: body,
              ...(input.actorName ? { actorName: input.actorName } : {}),
              ...(input.highlightValue ? { highlightValue: input.highlightValue } : {}),
              categoryLabel: category.toUpperCase(),
              deepLinkUrl: buildNotificationDeepLink(targetTab, targetSubId),
              occurredAt: nowIso,
            },
            idempotencyKey: `email:${idempotencyKey.trim()}`,
            mandatory: isMandatory,
            emailEnabled: prefs.masterEmailEnabled,
            categoryEmailEnabled: decision.allowEmail,
            now,
          });
        }
      } catch (err) {
        // Email channel failure must never break in-app or push channels
        console.warn('[SmartNotification] Email dispatch failed:', {
          uidSuffix: ownerUid.slice(-6),
          eventType,
          error: err instanceof Error ? err.message : 'email_dispatch_failed',
        });
      }
    }

    // Atomic claim before any persistence/push (prevents concurrent duplicate dispatch)
    const claimRes = await this.claimEventForDispatch(
      ownerUid,
      notifId,
      idempotencyKey.trim(),
      now,
      decision.allowInApp
    );
    if (!claimRes.claimed) {
      memoryDuplicatesPrevented.set(ownerUid, (memoryDuplicatesPrevented.get(ownerUid) || 0) + 1);
      const existingRecord = this.useFirestore
        ? ((await this.firestore.collection('users').doc(ownerUid).collection('notifications').doc(notifId).get()).data() as SmartNotificationRecord | undefined)
        : this.getMemoryUserMap(ownerUid).get(notifId);
      return { sent: false, duplicate: true, skippedReason: claimRes.reason, record: existingRecord };
    }

    const claimAttempt = claimRes.attemptCount ?? 1;
    const claimAttemptId = claimRes.attemptId;
    const priorClaim = claimRes.existingClaim;

    if (!decision.allowInApp && !decision.allowPush) {
      const fencedOut = !(await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt, {
        expectedAttemptId: claimAttemptId,
        pushState: 'not_applicable',
      }));
      if (fencedOut) {
        return { sent: false, duplicate: true, skippedReason: 'stale_worker_fenced' };
      }
      return { sent: false, skippedReason: decision.reason || 'disabled_by_preferences' };
    }

    // Low-priority grouping for repetitive RPG XP awards when enabled
    if (
      prefs.antiSpam.groupLowPriority &&
      priority === 'low' &&
      eventType === 'rpg_xp_earned' &&
      decision.allowInApp
    ) {
      try {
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
        const ok = await this.transitionClaimState(ownerUid, notifId, 'sent', now, claimAttempt, {
          expectedAttemptId: claimAttemptId,
          inAppPersisted: true,
          pushState: 'not_applicable',
        });
        if (!ok) {
          return { sent: false, duplicate: true, skippedReason: 'stale_worker_fenced' };
        }
        return { sent: true, record: grouped, pushDelivered: 0 };
      } catch {
        await this.transitionClaimState(ownerUid, notifId, 'failed', now, claimAttempt, {
          expectedAttemptId: claimAttemptId,
          inAppPersisted: false,
        });
        return { sent: false, skippedReason: 'persistence_failed' };
      }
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

    const priorPushState = priorClaim?.pushState;
    const canAttemptExternalPush =
      decision.allowPush &&
      !suppressPushForSpam &&
      priorPushState !== 'sent' &&
      priorPushState !== 'unknown';

    let deliveryStatus: NotificationDeliveryStatus =
      priorPushState === 'sent'
        ? 'push_sent'
        : priorPushState === 'unknown'
          ? 'push_failed'
          : decision.reason || suppressPushForSpam
            ? 'push_skipped'
            : 'in_app_only';
    let lifecycleState: NotificationLifecycleState =
      priorPushState === 'sent'
        ? 'sent_to_fcm'
        : priorPushState === 'unknown'
          ? 'failed'
          : 'queued';
    let pushDelivered = priorClaim?.pushDelivered || 0;

    const ttlSeconds = typeof input.ttlSeconds === 'number' && input.ttlSeconds > 0 ? input.ttlSeconds : 7 * 86_400;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

    let record: SmartNotificationRecord | undefined;

    // STAGE 1 (Durable Outbox / Notification-First): Persist in-app notification BEFORE external push
    if (decision.allowInApp) {
      if (priorClaim?.inAppPersisted) {
        record = this.useFirestore
          ? ((await this.firestore
              .collection('users')
              .doc(ownerUid)
              .collection('notifications')
              .doc(notifId)
              .get()
              .catch(() => null))?.data() as SmartNotificationRecord | undefined)
          : this.getMemoryUserMap(ownerUid).get(notifId);
      }

      if (!record) {
        record = {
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

        try {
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
        } catch {
          // Definite persistence failure: mark claim failed so retry can recover safely without skipping
          await this.transitionClaimState(ownerUid, notifId, 'failed', now, claimAttempt, {
            expectedAttemptId: claimAttemptId,
            inAppPersisted: false,
          });
          return { sent: false, skippedReason: 'persistence_failed' };
        }
      }

      const persistedClaimOk = await this.transitionClaimState(ownerUid, notifId, 'claimed', now, claimAttempt, {
        expectedAttemptId: claimAttemptId,
        inAppPersisted: true,
      });
      if (!persistedClaimOk) {
        return { sent: false, duplicate: true, skippedReason: 'stale_worker_fenced' };
      }
    }

    // STAGE 2: External FCM Delivery (only when push is enabled and not already sent/unknown)
    let nextClaimState: NotificationClaimState = 'sent';
    let nextPushState: OutboxPushState = priorPushState || (decision.allowPush ? 'skipped' : 'not_applicable');

    if (canAttemptExternalPush) {
      // Atomic conditional fence before external FCM call.
      // Note: A Firestore transaction cannot atomically fence an external HTTP request after commit,
      // so we validate attemptId, attemptCount, state==='claimed', and active lease right before sending.
      const sendingClaimOk = await this.transitionClaimState(ownerUid, notifId, 'sending', now, claimAttempt, {
        expectedAttemptId: claimAttemptId,
        inAppPersisted: decision.allowInApp,
        pushState: 'sending',
      });
      if (!sendingClaimOk) {
        return { sent: false, duplicate: true, skippedReason: 'stale_worker_fenced' };
      }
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
          nextClaimState = 'sent';
          nextPushState = 'sent';
        } else if (pushRes.failed > 0) {
          deliveryStatus = 'push_failed';
          lifecycleState = 'failed';
          nextClaimState = 'failed';
          nextPushState = 'failed';
        } else {
          deliveryStatus = 'push_skipped';
          lifecycleState = 'queued';
          nextClaimState = 'sent';
          nextPushState = 'skipped';
        }
      } catch {
        // Ambiguous external FCM failure/timeout: mark unknown to prevent blind duplicate retries
        deliveryStatus = 'push_failed';
        lifecycleState = 'failed';
        nextClaimState = 'unknown';
        nextPushState = 'unknown';
      }

      // Best-effort status update on the already-persisted in-app notification; failure must NOT
      // erase the in-app record or cause blind FCM re-dispatch.
      if (decision.allowInApp && record) {
        record = { ...record, deliveryStatus, lifecycleState };
        try {
          if (this.useFirestore) {
            await this.firestore
              .collection('users')
              .doc(ownerUid)
              .collection('notifications')
              .doc(notifId)
              .set({ deliveryStatus, lifecycleState }, { merge: true });
          } else {
            this.getMemoryUserMap(ownerUid).set(notifId, record);
          }
        } catch {
          // Status update failed; claim still transitions to nextPushState so FCM is never duplicated
        }
      }
    } else if (priorPushState === 'unknown') {
      nextClaimState = 'unknown';
    }

    await this.transitionClaimState(ownerUid, notifId, nextClaimState, now, claimAttempt, {
      expectedAttemptId: claimAttemptId,
      inAppPersisted: decision.allowInApp,
      pushState: nextPushState,
      pushDelivered,
    });

    if (!decision.allowInApp) {
      return {
        sent: pushDelivered > 0,
        ...(nextClaimState === 'failed' ? { skippedReason: 'push_failed' } : {}),
        ...(nextClaimState === 'unknown' ? { skippedReason: 'push_unknown' } : {}),
        pushDelivered,
      };
    }

    return {
      sent: true,
      record,
      pushDelivered,
      ...(nextClaimState === 'failed' ? { skippedReason: 'push_failed' } : {}),
      ...(nextClaimState === 'unknown' ? { skippedReason: 'push_unknown' } : {}),
    };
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

  public async claimDueSnooze(
    ownerUid: string,
    notificationId: string,
    snoozeStamp: string,
    now: Date = new Date()
  ): Promise<{ claimed: boolean; reason?: string; attemptId?: string; attemptCount?: number }> {
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + CLAIM_LEASE_MS).toISOString();
    const attemptId = crypto.randomUUID();
    const idempotencyKey = `snooze_fire:${notificationId}:${snoozeStamp}`;
    const claimId = this.buildDeterministicId(ownerUid, idempotencyKey);

    const evaluate = (
      notif: SmartNotificationRecord | undefined,
      existing: SnoozeClaimRecord | undefined
    ): {
      canClaim: boolean;
      reason?: string;
      nextRecord?: SnoozeClaimRecord;
      shouldClearMatchingSnooze?: boolean;
    } => {
      if (!notif) return { canClaim: false, reason: 'notification_missing' };
      if (notif.read || isNotificationExpired(notif, now)) {
        return { canClaim: false, reason: 'suppressed_read_or_expired' };
      }
      if (notif.snoozedUntil !== snoozeStamp) {
        return { canClaim: false, reason: 'snooze_stamp_changed' };
      }
      if (existing) {
        if (existing.state === 'fired' || existing.state === 'unknown') {
          // Ensure a terminally handled snooze occurrence never remains stuck in the due query
          return {
            canClaim: false,
            reason: `already_${existing.state}`,
            shouldClearMatchingSnooze: notif.snoozedUntil === snoozeStamp,
          };
        }
        if (
          (existing.state === 'claimed' || existing.state === 'sending') &&
          existing.leaseExpiresAt > nowIso
        ) {
          return { canClaim: false, reason: 'active_lease_held' };
        }
        if (existing.state === 'sending' && existing.leaseExpiresAt <= nowIso) {
          // Lease expired while sending: terminal unknown outcome + clear matching snoozedUntil
          // so the same ambiguous occurrence is never blindly retried or stuck forever.
          return {
            canClaim: false,
            reason: 'ambiguous_expired_sending',
            shouldClearMatchingSnooze: true,
            nextRecord: {
              ...existing,
              state: 'unknown',
              deliveryOutcome: 'unknown',
              failureReason: existing.failureReason || 'lease_expired_while_sending',
              terminalAt: nowIso,
              updatedAt: nowIso,
            },
          };
        }
        const nextAttempt = (existing.attemptCount || 1) + 1;
        return {
          canClaim: true,
          nextRecord: {
            ...existing,
            state: 'claimed',
            attemptId,
            leaseExpiresAt,
            attemptCount: nextAttempt,
            lastAttemptAt: nowIso,
            updatedAt: nowIso,
          },
        };
      }
      return {
        canClaim: true,
        nextRecord: {
          id: claimId,
          ownerUid,
          notificationId,
          snoozedUntil: snoozeStamp,
          state: 'claimed',
          attemptId,
          leaseExpiresAt,
          attemptCount: 1,
          lastAttemptAt: nowIso,
          terminalAt: null,
          failureReason: null,
          deliveryOutcome: null,
          updatedAt: nowIso,
        },
      };
    };

    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const notifRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);
      const claimRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('snooze_claims')
        .doc(claimId);

      return await this.firestore.runTransaction(async (tx: any) => {
        const [notifSnap, claimSnap] = await Promise.all([tx.get(notifRef), tx.get(claimRef)]);
        const notif = notifSnap.exists ? (notifSnap.data() as SmartNotificationRecord) : undefined;
        const existing = claimSnap.exists ? (claimSnap.data() as SnoozeClaimRecord) : undefined;
        const evaluated = evaluate(notif, existing);
        if (!evaluated.canClaim || !evaluated.nextRecord) {
          if (evaluated.nextRecord) {
            tx.set(claimRef, evaluated.nextRecord, { merge: true });
          }
          if (evaluated.shouldClearMatchingSnooze && notif && notif.snoozedUntil === snoozeStamp) {
            tx.set(notifRef, { snoozedUntil: null }, { merge: true });
          }
          return { claimed: false, reason: evaluated.reason };
        }
        tx.set(claimRef, evaluated.nextRecord, { merge: true });
        return {
          claimed: true,
          attemptId,
          attemptCount: evaluated.nextRecord.attemptCount,
        };
      });
    }

    const memKey = `${ownerUid}:${claimId}`;
    const notif = this.getMemoryUserMap(ownerUid).get(notificationId);
    const existing = memorySnoozeClaims.get(memKey);
    const evaluated = evaluate(notif, existing);
    if (!evaluated.canClaim || !evaluated.nextRecord) {
      if (evaluated.nextRecord) {
        memorySnoozeClaims.set(memKey, evaluated.nextRecord);
      }
      if (evaluated.shouldClearMatchingSnooze && notif && notif.snoozedUntil === snoozeStamp) {
        this.getMemoryUserMap(ownerUid).set(notificationId, { ...notif, snoozedUntil: null });
      }
      return { claimed: false, reason: evaluated.reason };
    }
    memorySnoozeClaims.set(memKey, evaluated.nextRecord);
    return {
      claimed: true,
      attemptId,
      attemptCount: evaluated.nextRecord.attemptCount,
    };
  }

  public async transitionSnoozeClaim(
    ownerUid: string,
    notificationId: string,
    snoozeStamp: string,
    state: SnoozeClaimState,
    expectedAttemptId: string,
    now: Date = new Date(),
    clearSnooze = false,
    failureReason?: string | null
  ): Promise<boolean> {
    const nowIso = now.toISOString();
    const idempotencyKey = `snooze_fire:${notificationId}:${snoozeStamp}`;
    const claimId = this.buildDeterministicId(ownerUid, idempotencyKey);

    const canMove = (existing: SnoozeClaimRecord | undefined): existing is SnoozeClaimRecord => {
      if (!existing || existing.attemptId !== expectedAttemptId) return false;
      if (existing.state === 'fired' && state !== 'fired') return false;
      if (existing.state === 'unknown' && state !== 'unknown') return false;
      if (state === 'sending') {
        if (existing.state !== 'claimed') return false;
        if (!existing.leaseExpiresAt || existing.leaseExpiresAt <= nowIso) return false;
      }
      return true;
    };

    const buildPatch = (existing: SnoozeClaimRecord): Partial<SnoozeClaimRecord> => ({
      state,
      updatedAt: nowIso,
      lastAttemptAt: nowIso,
      ...(state === 'fired' || state === 'unknown' ? { terminalAt: nowIso } : {}),
      ...(state === 'fired' || state === 'failed' || state === 'unknown'
        ? { deliveryOutcome: state }
        : {}),
      ...(typeof failureReason === 'string' ? { failureReason } : existing.failureReason ? {} : {}),
    });

    if (this.useFirestore && typeof this.firestore.runTransaction === 'function') {
      const claimRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('snooze_claims')
        .doc(claimId);
      const notifRef = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications')
        .doc(notificationId);

      return await this.firestore
        .runTransaction(async (tx: any) => {
          const [claimSnap, notifSnap] = await Promise.all([
            tx.get(claimRef),
            clearSnooze ? tx.get(notifRef) : Promise.resolve(null),
          ]);
          const existing = claimSnap.exists ? (claimSnap.data() as SnoozeClaimRecord) : undefined;
          if (!canMove(existing)) return false;
          tx.set(claimRef, buildPatch(existing), { merge: true });
          if (clearSnooze && notifSnap?.exists) {
            const notif = notifSnap.data() as SmartNotificationRecord;
            if (notif.snoozedUntil === snoozeStamp) {
              tx.set(notifRef, { snoozedUntil: null }, { merge: true });
            }
          }
          return true;
        })
        .catch(() => false);
    }

    const memKey = `${ownerUid}:${claimId}`;
    const existing = memorySnoozeClaims.get(memKey);
    if (!canMove(existing)) return false;
    memorySnoozeClaims.set(memKey, { ...existing, ...buildPatch(existing) });
    if (clearSnooze) {
      const memNotif = this.getMemoryUserMap(ownerUid).get(notificationId);
      if (memNotif && memNotif.snoozedUntil === snoozeStamp) {
        this.getMemoryUserMap(ownerUid).set(notificationId, { ...memNotif, snoozedUntil: null });
      }
    }
    return true;
  }

  public async dispatchDueSnoozedNotificationsDetailed(
    ownerUid: string,
    now: Date = new Date(),
    opts?: { pageSize?: number; maxPages?: number }
  ): Promise<{ dispatched: number; failed: number; skipped: number; remaining: number }> {
    if (!ownerUid || ownerUid.startsWith('gst_')) {
      return { dispatched: 0, failed: 0, skipped: 0, remaining: 0 };
    }

    const nowIso = now.toISOString();
    const pageSize = Math.max(1, Math.min(500, opts?.pageSize ?? 100));
    const maxPages = Math.max(1, Math.min(100, opts?.maxPages ?? 25));

    let dispatched = 0;
    let failed = 0;
    let skipped = 0;
    let remaining = 0;

    const processDueItem = async (item: SmartNotificationRecord) => {
      if (!item.snoozedUntil || item.read || isNotificationExpired(item, now)) {
        skipped += 1;
        return;
      }
      const snoozeMs = Date.parse(item.snoozedUntil);
      if (!Number.isFinite(snoozeMs) || snoozeMs > now.getTime()) {
        skipped += 1;
        return;
      }

      const snoozeStamp = item.snoozedUntil;
      const claim = await this.claimDueSnooze(ownerUid, item.id, snoozeStamp, now);
      if (!claim.claimed || !claim.attemptId) {
        skipped += 1;
        return;
      }

      const movedToSending = await this.transitionSnoozeClaim(
        ownerUid,
        item.id,
        snoozeStamp,
        'sending',
        claim.attemptId,
        now,
        false
      );
      if (!movedToSending) {
        skipped += 1;
        return;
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

      if (res.skippedReason === 'push_unknown' || res.skippedReason === 'already_unknown') {
        await this.transitionSnoozeClaim(
          ownerUid,
          item.id,
          snoozeStamp,
          'unknown',
          claim.attemptId,
          now,
          true
        );
        failed += 1;
        return;
      }

      if (res.sent && res.skippedReason !== 'push_failed') {
        await this.transitionSnoozeClaim(
          ownerUid,
          item.id,
          snoozeStamp,
          'fired',
          claim.attemptId,
          now,
          true
        );
        dispatched += 1;
        return;
      }

      if (res.duplicate && res.skippedReason === 'already_sent') {
        await this.transitionSnoozeClaim(
          ownerUid,
          item.id,
          snoozeStamp,
          'fired',
          claim.attemptId,
          now,
          true
        );
        skipped += 1;
        return;
      }

      // Definite failure (e.g. persistence_failed or push_failed): keep snoozedUntil intact for safe retry
      await this.transitionSnoozeClaim(
        ownerUid,
        item.id,
        snoozeStamp,
        'failed',
        claim.attemptId,
        now,
        false
      );
      failed += 1;
    };

    if (this.useFirestore) {
      let lastDoc: any = null;
      let pages = 0;
      const baseCol = this.firestore
        .collection('users')
        .doc(ownerUid)
        .collection('notifications');

      while (true) {
        pages += 1;
        let query = baseCol
          .where('read', '==', false)
          .where('snoozedUntil', '<=', nowIso)
          .orderBy('snoozedUntil', 'asc')
          .limit(pageSize);

        if (lastDoc && typeof query.startAfter === 'function') {
          query = query.startAfter(lastDoc);
        }

        const snap = await query.get();
        const docs = snap?.docs || [];
        if (docs.length === 0) break;

        for (const docSnap of docs) {
          const item = docSnap.data() as SmartNotificationRecord;
          await processDueItem(item);
        }

        if (docs.length < pageSize || typeof query.startAfter !== 'function') {
          break;
        }
        if (pages >= maxPages) {
          remaining += 1;
          break;
        }
        lastDoc = docs[docs.length - 1];
      }

      return { dispatched, failed, skipped, remaining };
    }

    // Memory mode cursor pagination sorted deterministically by (snoozedUntil ASC, id ASC)
    const allDue = Array.from(this.getMemoryUserMap(ownerUid).values())
      .filter(
        (item) =>
          typeof item.snoozedUntil === 'string' &&
          item.snoozedUntil <= nowIso &&
          !item.read &&
          !isNotificationExpired(item, now)
      )
      .sort((a, b) => {
        const sCmp = (a.snoozedUntil || '').localeCompare(b.snoozedUntil || '');
        return sCmp !== 0 ? sCmp : a.id.localeCompare(b.id);
      });

    let cursorIdx = 0;
    let pages = 0;
    while (cursorIdx < allDue.length) {
      pages += 1;
      const slice = allDue.slice(cursorIdx, cursorIdx + pageSize);
      for (const item of slice) {
        await processDueItem(item);
      }
      cursorIdx += slice.length;
      if (pages >= maxPages && cursorIdx < allDue.length) {
        remaining = allDue.length - cursorIdx;
        break;
      }
    }

    return { dispatched, failed, skipped, remaining };
  }

  public async dispatchDueSnoozedNotifications(
    ownerUid: string,
    now: Date = new Date()
  ): Promise<number> {
    const res = await this.dispatchDueSnoozedNotificationsDetailed(ownerUid, now);
    return res.dispatched;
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
    now: Date = new Date(),
    requiresInApp = true
  ): Promise<{
    claimed: boolean;
    reason?: string;
    attemptCount?: number;
    attemptId?: string;
    existingClaim?: NotificationClaimRecord;
  }> {
    const nowIso = now.toISOString();
    const leaseExpiresAt = new Date(now.getTime() + CLAIM_LEASE_MS).toISOString();
    const attemptId = crypto.randomUUID();

    const evaluateExisting = (existing: NotificationClaimRecord): {
      canClaim: boolean;
      reason?: string;
      nextRecord?: NotificationClaimRecord;
    } => {
      const inAppDone = !requiresInApp || existing.inAppPersisted === true;
      if (existing.state === 'sent' && inAppDone) {
        return { canClaim: false, reason: 'already_sent' };
      }
      if (existing.state === 'unknown' && inAppDone) {
        return { canClaim: false, reason: 'already_unknown' };
      }
      if (
        (existing.state === 'claimed' || existing.state === 'sending') &&
        existing.leaseExpiresAt > nowIso
      ) {
        return { canClaim: false, reason: 'active_lease_held' };
      }
      // Recoverable: failed, expired lease, or inAppPersisted === false.
      // If lease expired while state === 'sending', external push outcome is ambiguous -> mark pushState 'unknown'
      // so we can persist/finalize in-app without blindly retrying FCM.
      let nextPushState: OutboxPushState = existing.pushState || 'pending';
      if (existing.pushState === 'sent') {
        nextPushState = 'sent';
      } else if (
        existing.state === 'unknown' ||
        existing.pushState === 'unknown' ||
        existing.state === 'sending' ||
        existing.pushState === 'sending'
      ) {
        nextPushState = 'unknown';
      }

      const nextAttempt = (existing.attemptCount || 1) + 1;
      const nextRecord: NotificationClaimRecord = {
        ...existing,
        state: 'claimed',
        attemptId,
        inAppPersisted: Boolean(existing.inAppPersisted),
        pushState: nextPushState,
        leaseExpiresAt,
        attemptCount: nextAttempt,
        updatedAt: nowIso,
      };
      return { canClaim: true, nextRecord };
    };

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
          const evaluated = evaluateExisting(existing);
          if (!evaluated.canClaim || !evaluated.nextRecord) {
            return { claimed: false, reason: evaluated.reason };
          }
          tx.set(claimRef, evaluated.nextRecord, { merge: true });
          return {
            claimed: true,
            attemptCount: evaluated.nextRecord.attemptCount,
            attemptId,
            existingClaim: evaluated.nextRecord,
          };
        }
        const created: NotificationClaimRecord = {
          id: notifId,
          ownerUid,
          idempotencyKey,
          state: 'claimed',
          attemptId,
          inAppPersisted: false,
          pushState: 'pending',
          leaseExpiresAt,
          attemptCount: 1,
          updatedAt: nowIso,
        };
        tx.set(claimRef, created);
        return { claimed: true, attemptCount: 1, attemptId, existingClaim: created };
      });
    }

    const memKey = `${ownerUid}:${notifId}`;
    const existing = memoryNotificationClaims.get(memKey);
    if (existing) {
      const evaluated = evaluateExisting(existing);
      if (!evaluated.canClaim || !evaluated.nextRecord) {
        return { claimed: false, reason: evaluated.reason };
      }
      memoryNotificationClaims.set(memKey, evaluated.nextRecord);
      return {
        claimed: true,
        attemptCount: evaluated.nextRecord.attemptCount,
        attemptId,
        existingClaim: evaluated.nextRecord,
      };
    }

    const created: NotificationClaimRecord = {
      id: notifId,
      ownerUid,
      idempotencyKey,
      state: 'claimed',
      attemptId,
      inAppPersisted: false,
      pushState: 'pending',
      leaseExpiresAt,
      attemptCount: 1,
      updatedAt: nowIso,
    };
    memoryNotificationClaims.set(memKey, created);
    return { claimed: true, attemptCount: 1, attemptId, existingClaim: created };
  }

  public async transitionClaimState(
    ownerUid: string,
    notifId: string,
    state: NotificationClaimState,
    now: Date = new Date(),
    expectedAttemptCount?: number,
    extraPatch?: {
      expectedAttemptId?: string;
      inAppPersisted?: boolean;
      pushState?: OutboxPushState;
      pushDelivered?: number;
      requireActiveLease?: boolean;
    }
  ): Promise<boolean> {
    const nowIso = now.toISOString();
    const patch: Partial<NotificationClaimRecord> = {
      state,
      updatedAt: nowIso,
      ...(typeof extraPatch?.inAppPersisted === 'boolean' ? { inAppPersisted: extraPatch.inAppPersisted } : {}),
      ...(extraPatch?.pushState ? { pushState: extraPatch.pushState } : {}),
      ...(typeof extraPatch?.pushDelivered === 'number' ? { pushDelivered: extraPatch.pushDelivered } : {}),
    };

    const canTransition = (existing: NotificationClaimRecord): boolean => {
      if (
        typeof expectedAttemptCount === 'number' &&
        existing.attemptCount !== expectedAttemptCount
      ) {
        return false;
      }
      if (extraPatch?.expectedAttemptId && existing.attemptId !== extraPatch.expectedAttemptId) {
        return false;
      }
      if (existing.state === 'sent' && existing.inAppPersisted && state !== 'sent') {
        return false;
      }
      if (state === 'sending') {
        if (existing.state !== 'claimed') return false;
        if (!existing.leaseExpiresAt || existing.leaseExpiresAt <= nowIso) return false;
      } else if (extraPatch?.requireActiveLease) {
        if (!existing.leaseExpiresAt || existing.leaseExpiresAt <= nowIso) return false;
      }
      return true;
    };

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
          if (!canTransition(existing)) {
            return false;
          }
          tx.set(claimRef, patch, { merge: true });
          return true;
        })
        .catch(() => false);
    }
    const memKey = `${ownerUid}:${notifId}`;
    const existing = memoryNotificationClaims.get(memKey);
    if (!existing || !canTransition(existing)) return false;
    memoryNotificationClaims.set(memKey, { ...existing, ...patch });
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
