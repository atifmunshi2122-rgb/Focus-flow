import type {
  NotificationPrivacyMode,
  SmartNotificationCategory,
  SmartNotificationPreferences,
  SmartNotificationPriority,
  SmartNotificationRecord,
} from '../types/notifications.ts';

export function resolveNotificationPriority(
  category: SmartNotificationCategory,
  eventType: string,
  explicitPriority?: SmartNotificationPriority
): SmartNotificationPriority {
  if (explicitPriority) return explicitPriority;
  if (eventType.includes('security') || eventType.includes('account_alert')) {
    return 'critical';
  }
  if (
    category === 'finance' &&
    (eventType.includes('withdrawal') ||
      eventType.includes('budget_100') ||
      eventType.includes('overspent') ||
      eventType.includes('deadline'))
  ) {
    return 'high';
  }
  if (
    eventType.includes('milestone') ||
    eventType.includes('achievement') ||
    eventType.includes('badge') ||
    eventType.includes('digest')
  ) {
    return 'low';
  }
  return 'normal';
}

export function getAndroidChannelId(
  category: SmartNotificationCategory,
  priority: SmartNotificationPriority
): string {
  if (priority === 'critical') return 'ff_security_critical';
  return `ff_${category}`;
}

export function applyNotificationPrivacyPreview(params: {
  category: SmartNotificationCategory;
  title: string;
  body: string;
  privacyMode: NotificationPrivacyMode;
}): { title: string; body: string } {
  if (params.privacyMode !== 'generic') {
    return { title: params.title, body: params.body };
  }
  const labels: Record<SmartNotificationCategory, string> = {
    study: 'Study update',
    focus: 'Focus update',
    rpg: 'RPG progress update',
    fitness: 'Fitness update',
    finance: 'Finance activity update',
    social: 'Social message or invite',
  };
  return {
    title: 'FocusFlow',
    body: `New ${labels[params.category]}. Open FocusFlow to view details.`,
  };
}

export function isNotificationExpired(
  record: Pick<SmartNotificationRecord, 'expiresAt' | 'lifecycleState'>,
  now: Date = new Date()
): boolean {
  if (record.lifecycleState === 'expired') return true;
  if (!record.expiresAt) return false;
  const expMs = Date.parse(record.expiresAt);
  return Number.isFinite(expMs) && expMs <= now.getTime();
}

function formatYmdInTimezone(date: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timezone || 'UTC',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC
  }
  return date.toISOString().slice(0, 10);
}

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  try {
    const utcStr = date.toLocaleString('en-US', { timeZone: 'UTC' });
    const tzStr = date.toLocaleString('en-US', { timeZone: timezone || 'UTC' });
    return Date.parse(tzStr) - Date.parse(utcStr);
  } catch {
    return 0;
  }
}

export function computeSnoozeUntilIso(
  option: '10m' | '30m' | 'tomorrow',
  now: Date = new Date(),
  timezone = 'Asia/Kolkata'
): string {
  if (option === '10m') {
    return new Date(now.getTime() + 10 * 60_000).toISOString();
  }
  if (option === '30m') {
    return new Date(now.getTime() + 30 * 60_000).toISOString();
  }
  // Tomorrow at 09:00 AM in user's configured timezone
  const todayLocal = formatYmdInTimezone(now, timezone);
  const [y, m, d] = todayLocal.split('-').map(Number);
  if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
    const nextDayUtc = new Date(Date.UTC(y, m - 1, d + 1, 9, 0, 0));
    const offsetMs = getTimezoneOffsetMs(nextDayUtc, timezone);
    return new Date(nextDayUtc.getTime() - offsetMs).toISOString();
  }
  return new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
}

export function generateDigestSummary(params: {
  kind: 'daily' | 'weekly';
  notifications: readonly SmartNotificationRecord[];
  prefs: SmartNotificationPreferences;
  now?: Date;
}): {
  eligible: boolean;
  reason?: string;
  title: string;
  body: string;
  countsByCategory: Record<SmartNotificationCategory, number>;
} {
  const { kind, notifications, prefs } = params;
  const now = params.now ?? new Date();
  const countsByCategory: Record<SmartNotificationCategory, number> = {
    study: 0,
    focus: 0,
    rpg: 0,
    fitness: 0,
    finance: 0,
    social: 0,
  };

  if (kind === 'daily' && !prefs.digest.dailySummary) {
    return { eligible: false, reason: 'daily_digest_disabled', title: '', body: '', countsByCategory };
  }
  if (kind === 'weekly' && !prefs.digest.weeklySummary) {
    return { eligible: false, reason: 'weekly_digest_disabled', title: '', body: '', countsByCategory };
  }

  const lookbackMs = (kind === 'daily' ? 24 : 7 * 24) * 60 * 60_000;
  const cutoff = now.getTime() - lookbackMs;

  let total = 0;
  let missedCount = 0;
  let studyRevisionCount = 0;
  let rpgAchievementCount = 0;

  for (const n of notifications) {
    if (!n || isNotificationExpired(n, now)) continue;
    if (!prefs.categories[n.category]?.inApp) continue;
    const createdMs = Date.parse(n.createdAt);
    if (Number.isFinite(createdMs) && createdMs < cutoff) continue;
    countsByCategory[n.category] += 1;
    total += 1;
    if (!n.read && (n.eventType.includes('deadline') || n.eventType.includes('reminder') || n.eventType.includes('overdue'))) {
      missedCount += 1;
    }
    if (n.category === 'study' && (n.eventType.includes('revision') || n.eventType.includes('syllabus'))) {
      studyRevisionCount += 1;
    }
    if (n.category === 'rpg' && (n.eventType.includes('achievement') || n.eventType.includes('badge') || n.eventType.includes('level') || n.eventType.includes('rank'))) {
      rpgAchievementCount += 1;
    }
  }

  if (total === 0) {
    return { eligible: false, reason: 'no_items_in_window', title: '', body: '', countsByCategory };
  }

  const summaryParts = (Object.entries(countsByCategory) as Array<[SmartNotificationCategory, number]>)
    .filter(([, count]) => count > 0)
    .map(([cat, count]) => `${cat}: ${count}`);

  const extras: string[] = [];
  if (prefs.digest.missedReminders && missedCount > 0) extras.push(`${missedCount} missed reminders`);
  if (prefs.digest.studyRevisionSummary && studyRevisionCount > 0) extras.push(`${studyRevisionCount} study/revision updates`);
  if (prefs.digest.rpgAchievementsSummary && rpgAchievementCount > 0) extras.push(`${rpgAchievementCount} RPG milestones`);

  return {
    eligible: true,
    title: kind === 'daily' ? 'Daily FocusFlow Digest' : 'Weekly Productivity Digest',
    body: `${total} update${total === 1 ? '' : 's'} (${summaryParts.join(', ')})${extras.length ? ` · ${extras.join(' · ')}` : ''}.`,
    countsByCategory,
  };
}
