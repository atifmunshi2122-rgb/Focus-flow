export type SmartNotificationCategory =
  | 'study'
  | 'focus'
  | 'rpg'
  | 'fitness'
  | 'finance'
  | 'social';

export type SmartNotificationSeverity = 'info' | 'success' | 'warning' | 'danger';

export type SmartNotificationPriority = 'critical' | 'high' | 'normal' | 'low';

export type NotificationLifecycleState =
  | 'queued'
  | 'sent_to_fcm'
  | 'failed'
  | 'opened'
  | 'expired';

export type NotificationClaimState =
  | 'queued'
  | 'claimed'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'unknown';

export type OutboxPushState =
  | 'not_applicable'
  | 'pending'
  | 'sending'
  | 'sent'
  | 'skipped'
  | 'failed'
  | 'unknown';

export interface NotificationClaimRecord {
  id: string;
  ownerUid: string;
  idempotencyKey: string;
  state: NotificationClaimState;
  attemptId?: string;
  inAppPersisted?: boolean;
  pushState?: OutboxPushState;
  pushDelivered?: number;
  leaseExpiresAt: string;
  attemptCount: number;
  updatedAt: string;
}

export type SnoozeClaimState =
  | 'pending'
  | 'claimed'
  | 'sending'
  | 'fired'
  | 'failed'
  | 'unknown';

export interface SnoozeClaimRecord {
  id: string;
  ownerUid: string;
  notificationId: string;
  snoozedUntil: string;
  state: SnoozeClaimState;
  attemptId: string;
  leaseExpiresAt: string;
  attemptCount: number;
  lastAttemptAt?: string | null;
  terminalAt?: string | null;
  failureReason?: string | null;
  deliveryOutcome?: 'fired' | 'failed' | 'unknown' | null;
  updatedAt: string;
}

export interface SnoozeSchedulerState {
  cursorUserId: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  lastRunStartedAt: string | null;
  lastRunCompletedAt: string | null;
  wrapAroundCount: number;
  updatedAt: string;
}

export type NotificationPrivacyMode = 'full' | 'generic';

export interface DigestPreferences {
  dailySummary: boolean;
  weeklySummary: boolean;
  missedReminders: boolean;
  studyRevisionSummary: boolean;
  rpgAchievementsSummary: boolean;
}

/**
 * Independent automated Email Digest Report preferences (enabled by default for new eligible users).
 * Completely independent of FCM push notification preferences and in-app digest summaries.
 */
export interface EmailDigestPreferences {
  dailyReport: boolean;
  weeklyReport: boolean;
  monthlyReport: boolean;
}

export interface AntiSpamPreferences {
  maxPerHour: number;
  groupLowPriority: boolean;
}

export type NotificationDeliveryStatus =
  | 'in_app_only'
  | 'push_sent'
  | 'push_skipped'
  | 'push_failed';

export type EmailCategoryKey =
  | 'messages'
  | 'coupleVault'
  | 'studySquad'
  | 'xpMilestones'
  | 'missions'
  | 'syllabus'
  | 'achievements'
  | 'streaks'
  | 'bossDungeon'
  | 'fitnessPassport'
  | 'security';

export interface CategoryChannelPreference {
  inApp: boolean;
  push: boolean;
  email?: boolean;
}

export interface EmailCategoryPreferences {
  messages: boolean;
  coupleVault: boolean;
  studySquad: boolean;
  xpMilestones: boolean;
  missions: boolean;
  syllabus: boolean;
  achievements: boolean;
  streaks: boolean;
  bossDungeon: boolean;
  fitnessPassport: boolean;
  /** Mandatory security & account-deletion emails are always locked ON. */
  security: true;
}

export interface QuietHoursConfig {
  enabled: boolean;
  startHour: number; // 0-23
  endHour: number;   // 0-23
  timezone: string;
}

export interface SmartNotificationPreferences {
  schemaVersion: 1;
  masterPushEnabled: boolean;
  masterEmailEnabled: boolean;
  inAppEnabled: boolean;
  soundEnabled: boolean;
  reminderLeadMinutes: number;
  quietHours: QuietHoursConfig;
  privacyMode: NotificationPrivacyMode;
  digest: DigestPreferences;
  emailDigest: EmailDigestPreferences;
  antiSpam: AntiSpamPreferences;
  categories: Record<SmartNotificationCategory, CategoryChannelPreference>;
  emailCategories: EmailCategoryPreferences;
  updatedAt: string;
}

export interface SmartNotificationRecord {
  id: string;
  ownerUid: string;
  category: SmartNotificationCategory;
  eventType: string;
  priority: SmartNotificationPriority;
  lifecycleState: NotificationLifecycleState;
  title: string;
  body: string;
  severity: SmartNotificationSeverity;
  read: boolean;
  readAt?: string | null;
  openedAt?: string | null;
  expiresAt?: string | null;
  snoozedUntil?: string | null;
  targetTab: string;
  targetSubId?: string | null;
  deepLinkUrl?: string;
  idempotencyKey: string;
  deliveryStatus: NotificationDeliveryStatus;
  groupCount?: number;
  groupXpTotal?: number;
  groupedEventIds?: string[];
  createdAt: string;
}

export interface NotificationAnalyticsSummary {
  attempted: number;
  fcmAccepted: number;
  failed: number;
  opened: number;
  expired: number;
  duplicatesPrevented: number;
  byCategory: Record<SmartNotificationCategory, { attempted: number; opened: number }>;
}

export interface SmartNotificationDispatchInput {
  ownerUid: string;
  category: SmartNotificationCategory;
  eventType: string;
  priority?: SmartNotificationPriority;
  title: string;
  body: string;
  severity?: SmartNotificationSeverity;
  targetTab: string;
  targetSubId?: string | null;
  idempotencyKey: string;
  actorUid?: string | null;
  actorName?: string | null;
  highlightValue?: string | null;
  activeFeatureTab?: string | null;
  ttlSeconds?: number;
  xpAmount?: number;
  bypassSelfGuard?: boolean;
  emailCategory?: EmailCategoryKey;
  emailTemplateKey?: string;
  sendEmail?: boolean;
  mandatory?: boolean;
  recipientEmail?: string | null;
  recipientEmailVerified?: boolean;
  validateTarget?: () => Promise<boolean> | boolean;
  now?: Date;
}
