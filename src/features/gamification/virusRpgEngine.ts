/**
 * Virus Study RPG — Deterministic Engines for:
 * 1. Daily Missions (real-data progress + strict once-per-day claim idempotency)
 * 2. Smart Notification Center (read/unread, clear-all, per-user isolated)
 * 3. Rank Evolution Ladder (derived from LEVEL_MILESTONES)
 * 4. Personalization Preferences (accent, unlocked title, favourites, highlights, alerts)
 * 5. Trophy Room Discovery (curated hidden milestones + rarity showcase)
 *
 * Strictly per-user isolated via userId-scoped storage keys. Zero dummy data.
 */

import type { FocusSession, Task } from '../../types/index.ts';
import type { StudyRevision, StudyTopic } from '../../types/study.ts';
import type { Achievement, XPTransaction } from './types.ts';
import { LEVEL_MILESTONES } from './reward-config.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from '../../lib/dateTime.ts';
import type { VirusAccentId } from '../../components/gamification/virusTheme.ts';

// ── 1. PERSONALIZATION PREFERENCES ──────────────────────────────────────────

export interface VirusDashboardHighlights {
  showDailyMissions: boolean;
  showWeeklyChart: boolean;
  showPersonalRecords: boolean;
  showRecentActivities: boolean;
}

export interface VirusNotificationPrefs {
  achievements: boolean;
  levelUps: boolean;
  missions: boolean;
  streakWarnings: boolean;
  weeklyReports: boolean;
}

export interface VirusPersonalizationPrefs {
  accentId: VirusAccentId;
  customTitle: string | null;
  favoriteAchievementIds: string[];
  dashboardHighlights: VirusDashboardHighlights;
  notificationPrefs: VirusNotificationPrefs;
}

export const DEFAULT_VIRUS_PREFS: VirusPersonalizationPrefs = {
  accentId: 'electric_violet',
  customTitle: null,
  favoriteAchievementIds: [],
  dashboardHighlights: {
    showDailyMissions: true,
    showWeeklyChart: true,
    showPersonalRecords: true,
    showRecentActivities: true,
  },
  notificationPrefs: {
    achievements: true,
    levelUps: true,
    missions: true,
    streakWarnings: true,
    weeklyReports: true,
  },
};

function prefsKey(userId: string): string {
  return `focusflow_virus_prefs_v1_${userId}`;
}

export function loadVirusPrefs(userId: string): VirusPersonalizationPrefs {
  try {
    const raw = localStorage.getItem(prefsKey(userId));
    if (!raw) return { ...DEFAULT_VIRUS_PREFS };
    const parsed = JSON.parse(raw) as Partial<VirusPersonalizationPrefs>;
    return {
      accentId: parsed.accentId || DEFAULT_VIRUS_PREFS.accentId,
      customTitle: typeof parsed.customTitle === 'string' ? parsed.customTitle : null,
      favoriteAchievementIds: Array.isArray(parsed.favoriteAchievementIds)
        ? parsed.favoriteAchievementIds.slice(0, 4)
        : [],
      dashboardHighlights: {
        ...DEFAULT_VIRUS_PREFS.dashboardHighlights,
        ...(parsed.dashboardHighlights || {}),
      },
      notificationPrefs: {
        ...DEFAULT_VIRUS_PREFS.notificationPrefs,
        ...(parsed.notificationPrefs || {}),
      },
    };
  } catch {
    return { ...DEFAULT_VIRUS_PREFS };
  }
}

export function saveVirusPrefs(userId: string, prefs: VirusPersonalizationPrefs): void {
  try {
    localStorage.setItem(prefsKey(userId), JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export function getUnlockedRankTitles(level: number): Array<{ level: number; title: string; reward: string }> {
  return LEVEL_MILESTONES.filter((m) => level >= m.level);
}

// ── 2. DAILY MISSIONS ENGINE ────────────────────────────────────────────────

export interface DailyMission {
  id: string;
  title: string;
  description: string;
  category: 'focus' | 'tasks' | 'academics' | 'streak';
  current: number;
  target: number;
  percent: number;
  completed: boolean;
  claimed: boolean;
  rewardXP: number;
  claimedAt?: number;
}

interface MissionClaimStore {
  claimedByDate: Record<string, Record<string, { rewardXP: number; claimedAt: number; title: string }>>;
}

function missionKey(userId: string): string {
  return `focusflow_virus_missions_v1_${userId}`;
}

function loadMissionStore(userId: string): MissionClaimStore {
  try {
    const raw = localStorage.getItem(missionKey(userId));
    if (!raw) return { claimedByDate: {} };
    const parsed = JSON.parse(raw) as Partial<MissionClaimStore>;
    return {
      claimedByDate: parsed.claimedByDate && typeof parsed.claimedByDate === 'object' ? parsed.claimedByDate : {},
    };
  } catch {
    return { claimedByDate: {} };
  }
}

function saveMissionStore(userId: string, store: MissionClaimStore): void {
  try {
    // Keep last 60 days of mission claims to prevent unbounded storage growth
    const dates = Object.keys(store.claimedByDate).sort().slice(-60);
    const trimmed: MissionClaimStore = { claimedByDate: {} };
    for (const d of dates) {
      trimmed.claimedByDate[d] = store.claimedByDate[d];
    }
    localStorage.setItem(missionKey(userId), JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export function getClaimedMissionTransactions(userId: string): XPTransaction[] {
  const store = loadMissionStore(userId);
  const txs: XPTransaction[] = [];
  for (const [dateStr, map] of Object.entries(store.claimedByDate)) {
    for (const [missionId, entry] of Object.entries(map || {})) {
      if (!entry || typeof entry.rewardXP !== 'number') continue;
      txs.push({
        id: `mission_${dateStr}_${missionId}`,
        userId,
        source: 'daily_goal',
        sourceId: `${dateStr}:${missionId}`,
        amount: entry.rewardXP,
        createdAt: entry.claimedAt || Date.parse(`${dateStr}T12:00:00Z`),
        description: `Daily Mission: ${entry.title}`,
      });
    }
  }
  return txs;
}

export function getTimeUntilDailyReset(timezone: string = DEFAULT_TIMEZONE): string {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hr = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const min = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const remainingMins = Math.max(1, 24 * 60 - (hr * 60 + min));
    const h = Math.floor(remainingMins / 60);
    const m = remainingMins % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  } catch {
    return 'Midnight';
  }
}

export function computeDailyMissions(params: {
  userId: string;
  tasks: Task[];
  focusSessions: FocusSession[];
  topics: StudyTopic[];
  revisions: StudyRevision[];
  timezone?: string;
}): { dateStr: string; resetIn: string; missions: DailyMission[]; claimedTodayXP: number } {
  const tz = params.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const store = loadMissionStore(params.userId);
  const todayClaims = store.claimedByDate[todayStr] || {};

  // 1. Focus sessions completed today
  const todaySessions = params.focusSessions.filter(
    (s) =>
      (s.mode === 'work' || !s.mode) &&
      (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true) &&
      formatDateInTimezone(s.endedAt || s.startedAt, tz) === todayStr
  );
  const todaySessionCount = todaySessions.length;
  const todayFocusMinutes = Math.round(
    todaySessions.reduce(
      (sum, s) =>
        sum +
        (typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
          ? s.actualDurationSeconds
          : s.durationSeconds || (s.durationMinutes || 0) * 60),
      0
    ) / 60
  );

  // 2. Tasks completed today
  const todayTasksCount = params.tasks.filter((t) => {
    if (t.deletedAt) return false;
    const isDone = t.status === 'completed' || (t as unknown as { completed?: boolean }).completed === true;
    if (!isDone) return false;
    const ref = t.completedAt || t.updatedAt || t.createdAt;
    return ref ? formatDateInTimezone(ref, tz) === todayStr : false;
  }).length;

  // 3. Revisions or syllabus topics completed today
  const todayRevisionsCount = params.revisions.filter((r) => {
    if (r.deletedAt) return false;
    const ref = r.lastStudiedAt || r.updatedAt;
    if (!ref) return false;
    return formatDateInTimezone(ref, tz) === todayStr && (r.repetition > 0 || r.status === 'mastered');
  }).length;
  const todayTopicsCount = params.topics.filter((t) => {
    if (t.deletedAt || !(t.theory && t.practice)) return false;
    const ref = t.updatedAt || t.createdAt;
    return ref ? formatDateInTimezone(ref, tz) === todayStr : false;
  }).length;
  const todayAcademicActions = todayRevisionsCount + todayTopicsCount;

  const defs: Array<{
    id: string;
    title: string;
    description: string;
    category: DailyMission['category'];
    current: number;
    target: number;
    rewardXP: number;
  }> = [
    {
      id: 'daily_focus_2',
      title: 'Deep Focus Pair',
      description: 'Complete 2 verified focus sessions today',
      category: 'focus',
      current: todaySessionCount,
      target: 2,
      rewardXP: 40,
    },
    {
      id: 'daily_tasks_3',
      title: 'Task Finisher',
      description: 'Mark 3 study or productivity tasks completed today',
      category: 'tasks',
      current: todayTasksCount,
      target: 3,
      rewardXP: 35,
    },
    {
      id: 'daily_recall_1',
      title: 'Active Recall Check',
      description: 'Complete 1 spaced revision or master a syllabus topic today',
      category: 'academics',
      current: todayAcademicActions,
      target: 1,
      rewardXP: 35,
    },
    {
      id: 'daily_streak_15m',
      title: 'Streak Guardian',
      description: 'Log at least 15 minutes of verified focus time today',
      category: 'streak',
      current: todayFocusMinutes,
      target: 15,
      rewardXP: 25,
    },
  ];

  const missions: DailyMission[] = defs.map((d) => {
    const claim = todayClaims[d.id];
    const completed = d.current >= d.target;
    const percent = completed ? 100 : Math.min(99, Math.round((d.current / Math.max(1, d.target)) * 100));
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      category: d.category,
      current: Math.min(d.current, d.target),
      target: d.target,
      percent,
      completed,
      claimed: Boolean(claim),
      rewardXP: d.rewardXP,
      claimedAt: claim?.claimedAt,
    };
  });

  const claimedTodayXP = missions
    .filter((m) => m.claimed)
    .reduce((sum, m) => sum + m.rewardXP, 0);

  return {
    dateStr: todayStr,
    resetIn: getTimeUntilDailyReset(tz),
    missions,
    claimedTodayXP,
  };
}

export function claimDailyMission(
  userId: string,
  dateStr: string,
  mission: DailyMission
): { ok: boolean; alreadyClaimed: boolean; rewardXP: number } {
  if (!mission.completed) {
    return { ok: false, alreadyClaimed: false, rewardXP: 0 };
  }
  const store = loadMissionStore(userId);
  if (!store.claimedByDate[dateStr]) {
    store.claimedByDate[dateStr] = {};
  }
  if (store.claimedByDate[dateStr][mission.id]) {
    return { ok: false, alreadyClaimed: true, rewardXP: 0 };
  }
  store.claimedByDate[dateStr][mission.id] = {
    rewardXP: mission.rewardXP,
    claimedAt: Date.now(),
    title: mission.title,
  };
  saveMissionStore(userId, store);
  return { ok: true, alreadyClaimed: false, rewardXP: mission.rewardXP };
}

// ── 3. SMART NOTIFICATION CENTER ────────────────────────────────────────────

export type VirusNotificationType =
  | 'achievement'
  | 'level_up'
  | 'mission'
  | 'streak_warning'
  | 'weekly_report'
  | 'reward';

export interface VirusNotification {
  id: string;
  type: VirusNotificationType;
  title: string;
  message: string;
  createdAt: number;
  read: boolean;
}

function notifKey(userId: string): string {
  return `focusflow_virus_notifs_v1_${userId}`;
}

export function loadVirusNotifications(userId: string): VirusNotification[] {
  try {
    const raw = localStorage.getItem(notifKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function saveVirusNotifications(userId: string, list: VirusNotification[]): void {
  try {
    localStorage.setItem(notifKey(userId), JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore quota errors
  }
}

export function pushVirusNotification(
  userId: string,
  notif: Omit<VirusNotification, 'read'>
): VirusNotification[] {
  const existing = loadVirusNotifications(userId);
  if (existing.some((n) => n.id === notif.id)) {
    return existing;
  }
  const next: VirusNotification[] = [{ ...notif, read: false }, ...existing].slice(0, 40);
  saveVirusNotifications(userId, next);
  return next;
}

export function syncSmartNotifications(params: {
  userId: string;
  prefs: VirusNotificationPrefs;
  currentStreak: number;
  todayFocusMinutes: number;
  weeklyXP: number;
  todayStr: string;
  timezone?: string;
}): VirusNotification[] {
  let list = loadVirusNotifications(params.userId);
  const tz = params.timezone || DEFAULT_TIMEZONE;

  // Streak warning after 16:00 local time if active streak > 0 and 0 focus mins today
  if (params.prefs.streakWarnings && params.currentStreak > 0 && params.todayFocusMinutes === 0) {
    try {
      const hrStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: 'numeric',
        hour12: false,
      }).format(new Date());
      const hr = Number(hrStr) % 24;
      if (hr >= 16) {
        const warnId = `streak_warn_${params.todayStr}`;
        if (!list.some((n) => n.id === warnId)) {
          list = pushVirusNotification(params.userId, {
            id: warnId,
            type: 'streak_warning',
            title: `Protect your ${params.currentStreak}-day streak`,
            message: 'Log at least 5 minutes of verified focus before midnight to keep your streak alive.',
            createdAt: Date.now(),
          });
        }
      }
    } catch {
      // ignore timezone formatting fallback
    }
  }

  // Weekly performance report once per ISO week when user has XP activity
  if (params.prefs.weeklyReports && params.weeklyXP > 0) {
    const weekPrefix = params.todayStr.slice(0, 7);
    const weekBucket = Math.ceil(Number(params.todayStr.slice(8, 10) || 1) / 7);
    const reportId = `weekly_report_${weekPrefix}_w${weekBucket}`;
    if (!list.some((n) => n.id === reportId)) {
      list = pushVirusNotification(params.userId, {
        id: reportId,
        type: 'weekly_report',
        title: 'Weekly Performance Report',
        message: `You have earned ${params.weeklyXP.toLocaleString()} XP over the last 7 days. Keep your momentum steady.`,
        createdAt: Date.now(),
      });
    }
  }

  return list;
}

// ── 4. RANK EVOLUTION LADDER ────────────────────────────────────────────────

export interface RankEvolutionTier {
  level: number;
  title: string;
  reward: string;
  badgeLabel: string;
  status: 'unlocked' | 'current' | 'upcoming';
}

export function buildRankEvolutionLadder(currentLevel: number): RankEvolutionTier[] {
  let activeIdx = 0;
  LEVEL_MILESTONES.forEach((m, idx) => {
    if (currentLevel >= m.level) activeIdx = idx;
  });

  return LEVEL_MILESTONES.map((m, idx) => ({
    level: m.level,
    title: m.title,
    reward: m.reward,
    badgeLabel: `Tier ${idx + 1}`,
    status: idx < activeIdx ? 'unlocked' : idx === activeIdx ? 'current' : 'upcoming',
  }));
}

// ── 5. TROPHY ROOM HIDDEN DISCOVERY ─────────────────────────────────────────

const SECRET_TROPHY_IDS = new Set<string>([
  'night_owl_100',
  'early_bird_100',
  'streak_365',
  'mins_60000',
  'task_1000',
  'xp_50000',
]);

export function isHiddenSecretTrophy(achievement: Achievement): boolean {
  return SECRET_TROPHY_IDS.has(achievement.id) && !achievement.unlocked;
}
