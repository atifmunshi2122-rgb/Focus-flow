import type {
  SmartNotificationCategory,
  SmartNotificationPreferences,
} from '../types/notifications.ts';

export const SMART_NOTIFICATION_CATEGORIES: readonly SmartNotificationCategory[] = [
  'study',
  'focus',
  'rpg',
  'fitness',
  'finance',
  'social',
];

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
    antiSpam: {
      maxPerHour: 12,
      groupLowPriority: true,
    },
    categories: {
      study: { inApp: true, push: false },
      focus: { inApp: true, push: false },
      rpg: { inApp: true, push: false },
      fitness: { inApp: true, push: false },
      finance: { inApp: true, push: false },
      social: { inApp: true, push: false },
    },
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
        };
      }
    }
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
  now: Date = new Date()
): { allowInApp: boolean; allowPush: boolean; reason?: string } {
  const catPref = prefs.categories[category] ?? { inApp: true, push: false };
  const allowInApp = prefs.inAppEnabled && catPref.inApp;

  if (!prefs.masterPushEnabled) {
    return { allowInApp, allowPush: false, reason: 'master_push_disabled' };
  }
  if (!catPref.push) {
    return { allowInApp, allowPush: false, reason: 'category_push_disabled' };
  }
  if (isWithinQuietHours(prefs, now)) {
    return { allowInApp, allowPush: false, reason: 'quiet_hours' };
  }
  return { allowInApp, allowPush: true };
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
