import type {
  EmailCategoryKey,
  EmailCategoryPreferences,
  SmartNotificationCategory,
  SmartNotificationPreferences,
  SmartNotificationPriority,
} from '../types/notifications.ts';

export const SMART_NOTIFICATION_CATEGORIES: readonly SmartNotificationCategory[] = [
  'study',
  'focus',
  'rpg',
  'fitness',
  'finance',
  'social',
];

export const DEFAULT_EMAIL_CATEGORIES: EmailCategoryPreferences = {
  messages: true,
  coupleVault: true,
  studySquad: true,
  xpMilestones: true,
  missions: true,
  syllabus: true,
  achievements: true,
  streaks: true,
  bossDungeon: true,
  fitnessPassport: true,
  security: true,
};

/**
 * Explicit central Event-to-Channel Policy (Decisions 3–5).
 * Ensures Email, FCM Push, and In-App behave consistently across the entire platform.
 * - Mandatory security & account deletion events cannot be disabled.
 * - Ordinary XP gains and mission reward claims NEVER send email.
 */
export interface EventChannelRule {
  category: SmartNotificationCategory;
  emailCategory?: EmailCategoryKey;
  inApp: boolean;
  push: boolean;
  email: boolean;
  mandatory?: boolean;
  priority: SmartNotificationPriority;
  emailTemplateKey?: string;
}

export const EVENT_CHANNEL_POLICY: Record<string, EventChannelRule> = {
  // Messages
  personal_message: { category: 'social', emailCategory: 'messages', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'personal_message' },
  social_chat_message: { category: 'social', emailCategory: 'studySquad', inApp: true, push: true, email: false, priority: 'normal' },
  // Couple Vault
  couple_vault_deposit: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_expense: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_settlement: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_withdrawal_requested: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_withdrawal_approved: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_withdrawal_rejected: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  couple_vault_withdrawal_cancelled: { category: 'finance', emailCategory: 'coupleVault', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'couple_vault_event' },
  // Study Squad
  squad_invite: { category: 'social', emailCategory: 'studySquad', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'study_squad_event' },
  squad_member_update: { category: 'social', emailCategory: 'studySquad', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'study_squad_event' },
  squad_activity_important: { category: 'social', emailCategory: 'studySquad', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'study_squad_event' },
  // XP (ordinary gain = no email & grouped low priority; milestones/level up = email)
  rpg_xp_earned: { category: 'rpg', inApp: true, push: false, email: false, priority: 'low' },
  rpg_xp_milestone: { category: 'rpg', emailCategory: 'xpMilestones', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'xp_milestone' },
  rpg_level_up: { category: 'rpg', emailCategory: 'achievements', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'level_up' },
  rpg_rank_up: { category: 'rpg', emailCategory: 'achievements', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'rank_up' },
  // Missions
  mission_special_new: { category: 'rpg', emailCategory: 'missions', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'mission_special_new' },
  mission_limited_new: { category: 'rpg', emailCategory: 'missions', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'mission_special_new' },
  mission_daily_available: { category: 'rpg', inApp: true, push: false, email: false, priority: 'low' },
  mission_completed: { category: 'rpg', emailCategory: 'missions', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'mission_completed' },
  mission_reward_claimed: { category: 'rpg', inApp: true, push: true, email: false, priority: 'low' },
  mission_deadline_24h: { category: 'rpg', emailCategory: 'missions', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'mission_deadline_24h' },
  // Syllabus & Study Progress
  study_chapter_completed: { category: 'study', inApp: true, push: true, email: false, priority: 'normal' },
  study_syllabus_25: { category: 'study', emailCategory: 'syllabus', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'syllabus_milestone' },
  study_syllabus_50: { category: 'study', emailCategory: 'syllabus', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'syllabus_milestone' },
  study_syllabus_75: { category: 'study', emailCategory: 'syllabus', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'syllabus_milestone' },
  study_syllabus_100: { category: 'study', emailCategory: 'syllabus', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'syllabus_milestone' },
  study_goal_completed: { category: 'study', emailCategory: 'syllabus', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'study_goal_completed' },
  // Achievements & Badges
  rpg_badge_unlocked: { category: 'rpg', emailCategory: 'achievements', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'achievement_badge' },
  // Streaks (7, 30, 100 days)
  streak_milestone_7: { category: 'focus', emailCategory: 'streaks', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'streak_milestone' },
  streak_milestone_30: { category: 'focus', emailCategory: 'streaks', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'streak_milestone' },
  streak_milestone_100: { category: 'focus', emailCategory: 'streaks', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'streak_milestone' },
  // Boss & Dungeon
  rpg_boss_defeated: { category: 'rpg', emailCategory: 'bossDungeon', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'boss_defeated' },
  rpg_dungeon_completed: { category: 'rpg', emailCategory: 'bossDungeon', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'dungeon_completed' },
  // Fitness Passport
  fitness_passport_rare: { category: 'fitness', emailCategory: 'fitnessPassport', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'fitness_passport_stamp' },
  fitness_passport_epic: { category: 'fitness', emailCategory: 'fitnessPassport', inApp: true, push: true, email: true, priority: 'normal', emailTemplateKey: 'fitness_passport_stamp' },
  fitness_passport_legendary: { category: 'fitness', emailCategory: 'fitnessPassport', inApp: true, push: true, email: true, priority: 'high', emailTemplateKey: 'fitness_passport_stamp' },
  // Mandatory Security & Account Deletion (CANNOT be disabled)
  security_alert: { category: 'social', emailCategory: 'security', inApp: true, push: true, email: true, mandatory: true, priority: 'critical', emailTemplateKey: 'security_alert' },
  account_deletion_confirmation: { category: 'social', emailCategory: 'security', inApp: true, push: false, email: true, mandatory: true, priority: 'critical', emailTemplateKey: 'account_deletion_confirmation' },
};

/**
 * Default notification preferences:
 * - Master push and optional push categories default to FALSE (explicit user opt-in required).
 * - In-app notifications default to TRUE so users still see updates inside Notification Center.
 */
export function createDefaultSmartNotificationPreferences(
  timezone = 'Asia/Kolkata'
): SmartNotificationPreferences {
  return {
    schemaVersion: 1,
    masterPushEnabled: false,
    masterEmailEnabled: true,
    inAppEnabled: true,
    soundEnabled: true,
    reminderLeadMinutes: 30,
    quietHours: {
      enabled: false,
      startHour: 22,
      endHour: 7,
      timezone,
    },
    privacyMode: 'full',
    digest: {
      dailySummary: false,
      weeklySummary: false,
      missedReminders: false,
      studyRevisionSummary: false,
      rpgAchievementsSummary: false,
    },
    emailDigest: {
      dailyReport: true,
      weeklyReport: true,
      monthlyReport: true,
    },
    antiSpam: {
      maxPerHour: 12,
      groupLowPriority: true,
    },
    categories: {
      study: { inApp: true, push: false, email: true },
      focus: { inApp: true, push: false, email: true },
      rpg: { inApp: true, push: false, email: true },
      fitness: { inApp: true, push: false, email: true },
      finance: { inApp: true, push: false, email: true },
      social: { inApp: true, push: false, email: true },
    },
    emailCategories: { ...DEFAULT_EMAIL_CATEGORIES },
    updatedAt: new Date(0).toISOString(),
  };
}

export function normalizeSmartNotificationPreferences(
  raw: Partial<SmartNotificationPreferences> | Record<string, unknown> | null | undefined,
  timezone = 'Asia/Kolkata'
): SmartNotificationPreferences {
  const base = createDefaultSmartNotificationPreferences(timezone);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<SmartNotificationPreferences>;

  const categories = { ...base.categories };
  if (r.categories && typeof r.categories === 'object') {
    for (const cat of SMART_NOTIFICATION_CATEGORIES) {
      const entry = r.categories[cat];
      if (entry && typeof entry === 'object') {
        categories[cat] = {
          inApp: typeof entry.inApp === 'boolean' ? entry.inApp : base.categories[cat].inApp,
          push: typeof entry.push === 'boolean' ? entry.push : base.categories[cat].push,
          email: typeof entry.email === 'boolean' ? entry.email : base.categories[cat].email,
        };
      }
    }
  }

  const emailCategories: EmailCategoryPreferences = { ...DEFAULT_EMAIL_CATEGORIES };
  if (r.emailCategories && typeof r.emailCategories === 'object') {
    const ec = r.emailCategories as Partial<EmailCategoryPreferences>;
    (Object.keys(DEFAULT_EMAIL_CATEGORIES) as EmailCategoryKey[]).forEach((k) => {
      if (k === 'security') {
        emailCategories.security = true; // Mandatory security emails cannot be disabled
      } else if (typeof ec[k] === 'boolean') {
        emailCategories[k] = ec[k]!;
      }
    });
  }

  const qh = r.quietHours;
  const startHour =
    qh && typeof qh.startHour === 'number' && Number.isInteger(qh.startHour) && qh.startHour >= 0 && qh.startHour <= 23
      ? qh.startHour
      : base.quietHours.startHour;
  const endHour =
    qh && typeof qh.endHour === 'number' && Number.isInteger(qh.endHour) && qh.endHour >= 0 && qh.endHour <= 23
      ? qh.endHour
      : base.quietHours.endHour;

  return {
    schemaVersion: 1,
    masterPushEnabled: typeof r.masterPushEnabled === 'boolean' ? r.masterPushEnabled : base.masterPushEnabled,
    masterEmailEnabled: typeof r.masterEmailEnabled === 'boolean' ? r.masterEmailEnabled : base.masterEmailEnabled,
    inAppEnabled: typeof r.inAppEnabled === 'boolean' ? r.inAppEnabled : base.inAppEnabled,
    soundEnabled: typeof r.soundEnabled === 'boolean' ? r.soundEnabled : base.soundEnabled,
    reminderLeadMinutes:
      typeof r.reminderLeadMinutes === 'number' && r.reminderLeadMinutes >= 5 && r.reminderLeadMinutes <= 1440
        ? Math.round(r.reminderLeadMinutes)
        : base.reminderLeadMinutes,
    quietHours: {
      enabled: Boolean(qh?.enabled),
      startHour,
      endHour,
      timezone: typeof qh?.timezone === 'string' && qh.timezone.trim() ? qh.timezone.trim() : timezone,
    },
    privacyMode: r.privacyMode === 'generic' ? 'generic' : base.privacyMode,
    digest: {
      dailySummary: Boolean(r.digest?.dailySummary),
      weeklySummary: Boolean(r.digest?.weeklySummary),
      missedReminders: Boolean(r.digest?.missedReminders),
      studyRevisionSummary: Boolean(r.digest?.studyRevisionSummary),
      rpgAchievementsSummary: Boolean(r.digest?.rpgAchievementsSummary),
    },
    emailDigest: {
      dailyReport:
        typeof r.emailDigest?.dailyReport === 'boolean'
          ? r.emailDigest.dailyReport
          : base.emailDigest.dailyReport,
      weeklyReport:
        typeof r.emailDigest?.weeklyReport === 'boolean'
          ? r.emailDigest.weeklyReport
          : base.emailDigest.weeklyReport,
      monthlyReport:
        typeof r.emailDigest?.monthlyReport === 'boolean'
          ? r.emailDigest.monthlyReport
          : base.emailDigest.monthlyReport,
    },
    antiSpam: {
      maxPerHour:
        typeof r.antiSpam?.maxPerHour === 'number' && r.antiSpam.maxPerHour >= 1 && r.antiSpam.maxPerHour <= 100
          ? Math.round(r.antiSpam.maxPerHour)
          : base.antiSpam.maxPerHour,
      groupLowPriority:
        typeof r.antiSpam?.groupLowPriority === 'boolean'
          ? r.antiSpam.groupLowPriority
          : base.antiSpam.groupLowPriority,
    },
    categories,
    emailCategories,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
  };
}

export function getHourInTimezone(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: timezone || 'UTC',
    }).formatToParts(date);
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const parsed = Number(hourPart);
    if (Number.isFinite(parsed)) {
      return parsed === 24 ? 0 : parsed;
    }
  } catch {
    // Fallback to UTC hour if invalid timezone
  }
  return date.getUTCHours();
}

export function isWithinQuietHours(
  prefs: SmartNotificationPreferences,
  now: Date = new Date()
): boolean {
  if (!prefs.quietHours.enabled) return false;
  const { startHour, endHour, timezone } = prefs.quietHours;
  if (startHour === endHour) return false;
  const hour = getHourInTimezone(now, timezone);
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  // Overnight wrap, e.g. 22:00 -> 07:00
  return hour >= startHour || hour < endHour;
}

export function evaluateNotificationDelivery(
  prefs: SmartNotificationPreferences,
  category: SmartNotificationCategory,
  now: Date = new Date(),
  options?: { priority?: SmartNotificationPriority; mandatory?: boolean; emailCategory?: EmailCategoryKey }
): { allowInApp: boolean; allowPush: boolean; allowEmail: boolean; reason?: string } {
  const isCriticalMandatory =
    Boolean(options?.mandatory) || options?.priority === 'critical';
  if (isCriticalMandatory) {
    // Critical security / account-deletion alerts bypass quiet hours and opt-out toggles
    return { allowInApp: true, allowPush: true, allowEmail: true };
  }

  const catPref = prefs.categories[category] ?? { inApp: true, push: false, email: true };
  const allowInApp = prefs.inAppEnabled && catPref.inApp;
  const emailCatEnabled = options?.emailCategory
    ? prefs.emailCategories?.[options.emailCategory] !== false
    : true;
  const allowEmail = prefs.masterEmailEnabled && catPref.email !== false && emailCatEnabled;

  if (!prefs.masterPushEnabled) {
    return { allowInApp, allowPush: false, allowEmail, reason: 'master_push_disabled' };
  }
  if (!catPref.push) {
    return { allowInApp, allowPush: false, allowEmail, reason: 'category_push_disabled' };
  }
  if (isWithinQuietHours(prefs, now)) {
    return { allowInApp, allowPush: false, allowEmail, reason: 'quiet_hours' };
  }
  return { allowInApp, allowPush: true, allowEmail };
}

export function buildNotificationDeepLink(
  targetTab: string,
  targetSubId?: string | null
): string {
  const cleanTab = (targetTab || 'dashboard').replace(/[^a-zA-Z0-9_-]/g, '');
  if (targetSubId && targetSubId.trim()) {
    return `/?tab=${encodeURIComponent(cleanTab)}&ref=${encodeURIComponent(targetSubId.trim())}#${cleanTab}`;
  }
  return `/?tab=${encodeURIComponent(cleanTab)}#${cleanTab}`;
}

export function mapLegacyCategoryToSmart(
  legacyCategory: string | undefined
): SmartNotificationCategory {
  switch ((legacyCategory || '').toLowerCase()) {
    case 'task':
    case 'study':
    case 'opportunity':
    case 'sync':
      return 'study';
    case 'habit':
    case 'focus':
      return 'focus';
    case 'bill':
    case 'budget':
    case 'finance':
      return 'finance';
    case 'recovery':
    case 'fitness':
      return 'fitness';
    case 'rpg':
      return 'rpg';
    case 'social':
      return 'social';
    default:
      return 'study';
  }
}
