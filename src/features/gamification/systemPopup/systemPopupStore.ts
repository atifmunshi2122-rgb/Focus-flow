/**
 * FocusFlow — RPG System Quest & Notification Queue Engine (Zero AI, Spark-Safe)
 *
 * Integrity Rules:
 * - For authenticated users, the server Gamification API is the SINGLE source of truth
 *   for awarded XP and level. This store is a local-first UI/queue/quest-tracking layer.
 * - System quests advance ONLY from verified completion events (never manual claims).
 * - Personal quests clearly mark user-entered progress as SELF-REPORTED and never mint
 *   cloud-verified XP for authenticated users.
 * - Daily/Weekly quests are period-scoped in Asia/Kolkata by default, preserving history
 *   and personal quests across rollovers.
 * - Local-first IndexedDB storage with timestamp-checked localStorage migration/fallback.
 */

import { calculateLevel } from '../xp-calculator.ts';
import { isGuestOrEmptyUid } from './popupEligibility.ts';

export const DEFAULT_QUEST_TIMEZONE = 'Asia/Kolkata';

export type SystemNotificationKind =
  | 'NEW_QUEST_AVAILABLE'
  | 'QUEST_ACCEPTED'
  | 'QUEST_IN_PROGRESS'
  | 'QUEST_COMPLETED'
  | 'REWARD_UNLOCKED'
  | 'ACHIEVEMENT_UNLOCKED'
  | 'LEVEL_UP'
  | 'RANK_EVOLUTION'
  | 'SYSTEM_ROLLOVER'
  | 'DAILY_MISSION_UPDATED'
  | 'WEEKLY_MISSION_AVAILABLE'
  | 'NEW_TASK_ARRIVED';

export type QuestCadence = 'daily' | 'weekly' | 'personal';

export type QuestStatus = 'available' | 'active' | 'completed' | 'expired';

export interface QuestObjective {
  id: string;
  label: string;
  current: number;
  target: number;
}

export interface SystemQuest {
  id: string;
  cadence: QuestCadence;
  periodKey?: string;
  title: string;
  description: string;
  objectives: QuestObjective[];
  rewardXP: number;
  status: QuestStatus;
  selfReported?: boolean;
  createdAt: string;
  acceptedAt?: string;
  completedAt?: string;
}

export interface SystemPopupNotification {
  id: string;
  dedupeKey: string;
  kind: SystemNotificationKind;
  header: string;
  title: string;
  description: string;
  questId?: string;
  objectives?: QuestObjective[];
  rewardXP?: number;
  earnedXP?: number;
  coinsAwarded?: number;
  previousLevel?: number;
  newLevel?: number;
  previousRankStageId?: string;
  newRankStageId?: string;
  newRankLabel?: string;
  sourceKey?: string;
  important?: boolean;
  createdAt: string;
  displayedAt?: string;
  dismissedAt?: string;
}

export interface SystemPopupPrefs {
  soundMuted: boolean;
  animationsDisabled: boolean;
}

export interface SystemPopupState {
  uid: string;
  totalXP: number;
  level: number;
  isAuthoritativeXP?: boolean;
  quests: SystemQuest[];
  queue: SystemPopupNotification[];
  history: SystemPopupNotification[];
  seenDedupeKeys: string[];
  processedSourceKeys?: string[];
  pendingOfflineSources?: string[];
  pendingOfflineSourceEpochs?: Record<string, number>;
  lastDailyKey?: string;
  lastWeeklyKey?: string;
  lastKnownRankStageId?: string;
  lastKnownRankStageOrder?: number;
  prefs: SystemPopupPrefs;
  updatedAt: string;
}

export const SYSTEM_POPUP_EVENT = 'ff-system-popup-update';
const STORAGE_PREFIX = 'ff_system_popup_v1_';
const IDB_NAME = 'focusflow_system_popup_db';
const IDB_STORE = 'state';

export function getDateKeyInTimezone(
  nowIsoOrDate: string | Date = new Date(),
  timezone: string = DEFAULT_QUEST_TIMEZONE
): string {
  try {
    const dt = typeof nowIsoOrDate === 'string' ? new Date(nowIsoOrDate) : nowIsoOrDate;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function buildDefaultQuests(
  nowIso = new Date().toISOString(),
  timezone: string = DEFAULT_QUEST_TIMEZONE
): SystemQuest[] {
  const dailyKey = getDateKeyInTimezone(nowIso, timezone);
  const weeklyKey = getIsoWeekKey(dailyKey);
  return [
    {
      id: `q_daily_${dailyKey}_tasks_3`,
      cadence: 'daily',
      periodKey: dailyKey,
      title: 'Daily Execution Sprint',
      description: 'Complete 3 prioritized tasks today to maintain momentum.',
      objectives: [{ id: `obj_${dailyKey}_tasks_3`, label: 'Complete 3 tasks', current: 0, target: 3 }],
      rewardXP: 120,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_daily_${dailyKey}_study_1`,
      cadence: 'daily',
      periodKey: dailyKey,
      title: 'Knowledge Assimilation',
      description: 'Complete one study topic in Study OS.',
      objectives: [{ id: `obj_${dailyKey}_study_1`, label: 'Complete 1 study topic', current: 0, target: 1 }],
      rewardXP: 100,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_daily_${dailyKey}_focus_1`,
      cadence: 'daily',
      periodKey: dailyKey,
      title: 'Deep Focus Calibration',
      description: 'Finish one genuine work focus session without early cancellation.',
      objectives: [{ id: `obj_${dailyKey}_focus_1`, label: 'Finish 1 focus session', current: 0, target: 1 }],
      rewardXP: 110,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_daily_${dailyKey}_habits_1`,
      cadence: 'daily',
      periodKey: dailyKey,
      title: 'Habit Protocol Check',
      description: "Review today's habits in Habits & Streaks.",
      objectives: [{ id: `obj_${dailyKey}_habits_1`, label: "Review today's habits", current: 0, target: 1 }],
      rewardXP: 80,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_weekly_${weeklyKey}_tasks_10`,
      cadence: 'weekly',
      periodKey: weeklyKey,
      title: 'Weekly Task Mastery',
      description: 'Complete 10 tasks across this week.',
      objectives: [{ id: `obj_${weeklyKey}_tasks_10`, label: 'Complete 10 tasks', current: 0, target: 10 }],
      rewardXP: 350,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_weekly_${weeklyKey}_study_5`,
      cadence: 'weekly',
      periodKey: weeklyKey,
      title: 'Curriculum Surge',
      description: 'Finish 5 study topics this week.',
      objectives: [{ id: `obj_${weeklyKey}_study_5`, label: 'Finish 5 study topics', current: 0, target: 5 }],
      rewardXP: 320,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: `q_weekly_${weeklyKey}_finance_1`,
      cadence: 'weekly',
      periodKey: weeklyKey,
      title: 'Ledger Integrity Audit',
      description: 'Complete a verified weekly finance review.',
      objectives: [{ id: `obj_${weeklyKey}_finance_1`, label: 'Complete weekly finance review', current: 0, target: 1 }],
      rewardXP: 250,
      status: 'available',
      createdAt: nowIso,
    },
  ];
}

export function createDefaultSystemPopupState(
  uid: string,
  nowIso = new Date().toISOString(),
  timezone: string = DEFAULT_QUEST_TIMEZONE
): SystemPopupState {
  const safeUid = uid.trim() || 'usr_guest';
  const dailyKey = getDateKeyInTimezone(nowIso, timezone);
  const weeklyKey = getIsoWeekKey(dailyKey);
  return {
    uid: safeUid,
    totalXP: 0,
    level: calculateLevel(0),
    isAuthoritativeXP: false,
    quests: buildDefaultQuests(nowIso, timezone),
    queue: [],
    history: [],
    seenDedupeKeys: [],
    processedSourceKeys: [],
    pendingOfflineSources: [],
    lastDailyKey: dailyKey,
    lastWeeklyKey: weeklyKey,
    prefs: { soundMuted: false, animationsDisabled: false },
    updatedAt: nowIso,
  };
}

/**
 * Safely rolls over expired daily/weekly quests without deleting history or personal quests.
 * Automatically queues deduplicated availability notices for newly added period quests.
 */
export function ensureCurrentPeriodQuests(
  state: SystemPopupState,
  nowIso = new Date().toISOString(),
  timezone: string = DEFAULT_QUEST_TIMEZONE
): { state: SystemPopupState; rolledOver: boolean } {
  const dailyKey = getDateKeyInTimezone(nowIso, timezone);
  const weeklyKey = getIsoWeekKey(dailyKey);

  const needsDaily = state.lastDailyKey !== dailyKey;
  const needsWeekly = state.lastWeeklyKey !== weeklyKey;
  if (!needsDaily && !needsWeekly) {
    return { state, rolledOver: false };
  }

  const updatedExisting = state.quests.map((q) => {
    if (q.cadence === 'personal' || q.status === 'completed' || q.status === 'expired') {
      return q;
    }
    const qPeriod = q.periodKey || '';
    if (q.cadence === 'daily' && qPeriod !== dailyKey) {
      return { ...q, status: 'expired' as QuestStatus };
    }
    if (q.cadence === 'weekly' && qPeriod !== weeklyKey) {
      return { ...q, status: 'expired' as QuestStatus };
    }
    return q;
  });

  const existingIds = new Set(updatedExisting.map((q) => q.id));
  const freshDefaults = buildDefaultQuests(nowIso, timezone).filter(
    (q) => !existingIds.has(q.id)
  );

  const newQueue = [...state.queue];
  const newHistory = [...state.history];
  const seen = new Set(state.seenDedupeKeys);

  // Emit one predictable daily rollover summary notice before individual period quests
  if (needsDaily && freshDefaults.some((q) => q.cadence === 'daily')) {
    const rolloverKey = `daily_rollover_${dailyKey}`;
    if (!seen.has(rolloverKey)) {
      const rolloverNotice: SystemPopupNotification = {
        id: `syspop_roll_${dailyKey}`,
        dedupeKey: rolloverKey,
        kind: 'SYSTEM_ROLLOVER',
        header: 'SYSTEM NOTIFICATION',
        title: 'Daily Cycle Refreshed',
        description: `New daily objectives are available for ${dailyKey} (${timezone}).`,
        important: true,
        createdAt: nowIso,
      };
      newQueue.push(rolloverNotice);
      newHistory.unshift(rolloverNotice);
      seen.add(rolloverKey);
    }
  }

  for (const q of freshDefaults) {
    const dedupeKey = `rollover_${q.id}`;
    if (!seen.has(dedupeKey)) {
      const notice: SystemPopupNotification = {
        id: `syspop_${q.id}`,
        dedupeKey,
        kind: q.cadence === 'weekly' ? 'WEEKLY_MISSION_AVAILABLE' : 'NEW_QUEST_AVAILABLE',
        header: 'SYSTEM NOTIFICATION',
        title: q.title,
        description: q.description,
        questId: q.id,
        objectives: q.objectives,
        rewardXP: q.rewardXP,
        important: true,
        createdAt: nowIso,
      };
      newQueue.push(notice);
      newHistory.unshift(notice);
      seen.add(dedupeKey);
    }
  }

  const MAX_EXPIRED_QUESTS_RETENTION = 20;
  const activeOrCompleted = updatedExisting.filter((q) => q.status !== 'expired');
  const retainedExpired = updatedExisting
    .filter((q) => q.status === 'expired')
    .slice(0, MAX_EXPIRED_QUESTS_RETENTION);

  return {
    rolledOver: true,
    state: {
      ...state,
      quests: [...freshDefaults, ...activeOrCompleted, ...retainedExpired],
      queue: boundPopupQueue(newQueue),
      history: newHistory.slice(0, 100),
      seenDedupeKeys: Array.from(seen).slice(-250),
      lastDailyKey: dailyKey,
      lastWeeklyKey: weeklyKey,
      updatedAt: nowIso,
    },
  };
}

function normalizeParsedState(safeUid: string, raw: unknown): SystemPopupState {
  const base = createDefaultSystemPopupState(safeUid);
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<SystemPopupState>;
  if (parsed.uid !== safeUid) return base;
  const totalXP =
    typeof parsed.totalXP === 'number' && Number.isFinite(parsed.totalXP) && parsed.totalXP >= 0
      ? Math.floor(parsed.totalXP)
      : 0;
  return {
    ...base,
    ...parsed,
    uid: safeUid,
    totalXP,
    level: calculateLevel(totalXP),
    isAuthoritativeXP: parsed.isAuthoritativeXP === true,
    quests:
      Array.isArray(parsed.quests) && parsed.quests.length > 0 ? parsed.quests : base.quests,
    queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    history: Array.isArray(parsed.history) ? parsed.history : [],
    seenDedupeKeys: Array.isArray(parsed.seenDedupeKeys) ? parsed.seenDedupeKeys : [],
    processedSourceKeys: Array.isArray(parsed.processedSourceKeys)
      ? parsed.processedSourceKeys
      : [],
    pendingOfflineSources: Array.isArray(parsed.pendingOfflineSources)
      ? parsed.pendingOfflineSources
      : [],
    prefs: {
      soundMuted: parsed.prefs?.soundMuted === true,
      animationsDisabled: parsed.prefs?.animationsDisabled === true,
    },
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt,
  };
}

async function readFromIndexedDb(uid: string): Promise<SystemPopupState | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    return await new Promise<SystemPopupState | null>((resolve) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_STORE).get(uid);
          getReq.onsuccess = () => {
            db.close();
            resolve(getReq.result ? normalizeParsedState(uid, getReq.result) : null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
          tx.onabort = () => {
            db.close();
            resolve(null);
          };
        } catch {
          try { db.close(); } catch { /* ignore */ }
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeToIndexedDb(uid: string, state: SystemPopupState): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await new Promise<void>((resolve) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          const store = tx.objectStore(IDB_STORE);
          const getReq = store.get(uid);
          getReq.onsuccess = () => {
            const existing = getReq.result as Partial<SystemPopupState> | undefined;
            const existingTs = existing?.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
            const incomingTs = state.updatedAt ? Date.parse(state.updatedAt) || 0 : 0;
            if (existing && incomingTs > 0 && existingTs > incomingTs) {
              try { tx.abort(); } catch { /* ignore */ }
              return;
            }
            store.put(state, uid);
          };
          getReq.onerror = () => {
            store.put(state, uid);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            resolve();
          };
        } catch {
          try { db.close(); } catch { /* ignore */ }
          resolve();
        }
      };
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch {
    // Fallback is already saved in localStorage
  }
}

/**
 * Synchronous load (used for initial render and sync mutations).
 * Prefer hydrateSystemPopupFromIndexedDb() on mount so IndexedDB is authoritative locally.
 */
export function loadSystemPopupState(
  uid: string | null | undefined,
  options?: { nowIso?: string; timezone?: string }
): SystemPopupState {
  const safeUid = uid?.trim() || 'usr_guest';
  let state: SystemPopupState;
  try {
    if (typeof localStorage === 'undefined') {
      state = createDefaultSystemPopupState(safeUid, options?.nowIso, options?.timezone);
    } else {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${safeUid}`);
      state = raw
        ? normalizeParsedState(safeUid, JSON.parse(raw))
        : createDefaultSystemPopupState(safeUid, options?.nowIso, options?.timezone);
    }
  } catch {
    state = createDefaultSystemPopupState(safeUid, options?.nowIso, options?.timezone);
  }
  const rolled = ensureCurrentPeriodQuests(state, options?.nowIso, options?.timezone);
  if (rolled.rolledOver) {
    saveSystemPopupState(rolled.state);
  }
  return rolled.state;
}

/**
 * IndexedDB-first hydration: compares timestamps against localStorage so stale
 * IndexedDB records never overwrite newer localStorage state, and migrates
 * localStorage -> IndexedDB safely when IDB is empty.
 */
export async function hydrateSystemPopupFromIndexedDb(
  uid: string | null | undefined,
  options?: { nowIso?: string; timezone?: string }
): Promise<SystemPopupState> {
  const safeUid = uid?.trim() || 'usr_guest';
  const localState = loadSystemPopupState(safeUid, options);
  const idbState = await readFromIndexedDb(safeUid);

  if (!idbState) {
    await writeToIndexedDb(safeUid, localState);
    return localState;
  }

  const localTs = Date.parse(localState.updatedAt || '') || 0;
  const idbTs = Date.parse(idbState.updatedAt || '') || 0;
  const winner = idbTs > localTs ? idbState : localState;
  const rolled = ensureCurrentPeriodQuests(winner, options?.nowIso, options?.timezone);

  if (idbTs > localTs || rolled.rolledOver) {
    saveSystemPopupState(rolled.state);
  }
  return rolled.state;
}

export function saveSystemPopupState(state: SystemPopupState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${STORAGE_PREFIX}${state.uid}`, JSON.stringify(state));
    }
    void writeToIndexedDb(state.uid, state);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SYSTEM_POPUP_EVENT, { detail: state }));
    }
  } catch {
    // Ignore quota issues
  }
}

/**
 * Reconciles the System Popup XP/Level display with the server-authoritative profile.
 * Never overwrites a higher valid authoritative XP total with stale client state.
 */
export function reconcileAuthoritativeXP(
  uid: string | null | undefined,
  serverTotalXP: number,
  serverLevel?: number
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  if (!Number.isFinite(serverTotalXP) || serverTotalXP < 0) return state;
  const cleanXP = Math.floor(serverTotalXP);
  const prevXP = state.isAuthoritativeXP ? state.totalXP : 0;
  const nextXP = Math.max(prevXP, cleanXP);
  const nextLevel =
    typeof serverLevel === 'number' && Number.isFinite(serverLevel) && serverLevel >= 1
      ? Math.floor(serverLevel)
      : calculateLevel(nextXP);
  const prevLevel = state.isAuthoritativeXP ? state.level : nextLevel;

  const next: SystemPopupState = {
    ...state,
    totalXP: nextXP,
    level: nextLevel,
    isAuthoritativeXP: true,
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);

  if (state.isAuthoritativeXP && nextLevel > prevLevel) {
    return enqueueSystemNotification(uid, {
      dedupeKey: `server_lvl_up_${nextLevel}`,
      kind: 'LEVEL_UP',
      title: `Level ${nextLevel} Reached!`,
      description: `Server-verified progression: Lv.${prevLevel} → Lv.${nextLevel}`,
      previousLevel: prevLevel,
      newLevel: nextLevel,
      important: true,
    }).state;
  }

  return next;
}

export function queuePendingOfflineActivity(
  uid: string | null | undefined,
  source: string,
  sourceId: string,
  progressionEpoch?: number
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  if (!source || !sourceId) return state;
  const key = `${source}:${sourceId}`;
  const existing = state.pendingOfflineSources ?? [];
  if (existing.includes(key) || (state.processedSourceKeys ?? []).includes(key)) {
    return state;
  }
  const nextEpochs = { ...(state.pendingOfflineSourceEpochs ?? {}) };
  if (typeof progressionEpoch === 'number' && Number.isInteger(progressionEpoch) && progressionEpoch >= 1) {
    nextEpochs[key] = progressionEpoch;
  }
  const next: SystemPopupState = {
    ...state,
    pendingOfflineSources: [...existing, key].slice(-200),
    pendingOfflineSourceEpochs: nextEpochs,
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return next;
}

const MAX_POPUP_QUEUE = 25;
const MAX_SEEN_DEDUPE_KEYS = 500; // Local UI dedupe window; server-side idempotency remains authoritative.

function boundPopupQueue(queue: SystemPopupNotification[]): SystemPopupNotification[] {
  if (queue.length <= MAX_POPUP_QUEUE) return queue;
  const trimmed = [...queue];
  // Drop oldest non-important items first so Level Up / Rank Evolution / Rollover stay preserved
  while (trimmed.length > MAX_POPUP_QUEUE) {
    const dropIdx = trimmed.findIndex((n) => !n.important);
    if (dropIdx >= 0) trimmed.splice(dropIdx, 1);
    else trimmed.shift();
  }
  return trimmed;
}

export function enqueueSystemNotification(
  uid: string | null | undefined,
  input: Omit<SystemPopupNotification, 'id' | 'createdAt' | 'header'> & { header?: string }
): { enqueued: boolean; state: SystemPopupState } {
  if (isGuestOrEmptyUid(uid)) {
    return { enqueued: false, state: loadSystemPopupState('usr_guest') };
  }
  const state = loadSystemPopupState(uid);
  if (state.seenDedupeKeys.includes(input.dedupeKey)) {
    return { enqueued: false, state };
  }
  const entry: SystemPopupNotification = {
    ...input,
    id: `syspop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    header: input.header || 'SYSTEM NOTIFICATION',
    createdAt: new Date().toISOString(),
  };
  const next: SystemPopupState = {
    ...state,
    queue: boundPopupQueue([...state.queue, entry]),
    history: [entry, ...state.history].slice(0, 100),
    seenDedupeKeys: [...state.seenDedupeKeys.slice(-(MAX_SEEN_DEDUPE_KEYS - 1)), input.dedupeKey],
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return { enqueued: true, state: next };
}

export function markNotificationDisplayed(
  uid: string | null | undefined,
  notificationId: string
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  const idx = state.queue.findIndex((n) => n.id === notificationId);
  if (idx === -1 || state.queue[idx].displayedAt) return state;
  const displayedAt = new Date().toISOString();
  const nextQueue = state.queue.map((n) => (n.id === notificationId ? { ...n, displayedAt } : n));
  const nextHistory = state.history.map((h) =>
    h.id === notificationId ? { ...h, displayedAt } : h
  );
  const next: SystemPopupState = {
    ...state,
    queue: nextQueue,
    history: nextHistory,
    updatedAt: displayedAt,
  };
  saveSystemPopupState(next);
  return next;
}

export function dismissNotificationById(
  uid: string | null | undefined,
  notificationId: string
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  const target = state.queue.find((n) => n.id === notificationId);
  if (!target) return state;
  const dismissedAt = new Date().toISOString();
  const seen = state.seenDedupeKeys.includes(target.dedupeKey)
    ? state.seenDedupeKeys
    : [...state.seenDedupeKeys.slice(-(MAX_SEEN_DEDUPE_KEYS - 1)), target.dedupeKey];
  const next: SystemPopupState = {
    ...state,
    queue: state.queue.filter((n) => n.id !== notificationId),
    history: state.history.map((h) => (h.id === notificationId ? { ...h, dismissedAt } : h)),
    seenDedupeKeys: seen,
    updatedAt: dismissedAt,
  };
  saveSystemPopupState(next);
  return next;
}

export function dismissTopNotification(uid: string | null | undefined): SystemPopupState {
  const state = loadSystemPopupState(uid);
  if (state.queue.length === 0) return state;
  return dismissNotificationById(uid, state.queue[0].id);
}

export function acceptQuest(
  uid: string | null | undefined,
  questId: string
): { accepted: boolean; state: SystemPopupState; reason?: string } {
  let state = loadSystemPopupState(uid);
  const target = state.quests.find((q) => q.id === questId);
  if (!target) {
    return { accepted: false, state, reason: 'Quest not found.' };
  }
  if (target.status !== 'available') {
    return { accepted: false, state, reason: 'Quest is already active or completed.' };
  }
  const now = new Date().toISOString();
  state = {
    ...state,
    quests: state.quests.map((q) =>
      q.id === questId ? { ...q, status: 'active', acceptedAt: now } : q
    ),
    queue: state.queue.filter((n) => !(n.kind === 'NEW_QUEST_AVAILABLE' && n.questId === questId)),
    updatedAt: now,
  };
  saveSystemPopupState(state);
  const res = enqueueSystemNotification(uid, {
    dedupeKey: `quest_accepted_${questId}`,
    kind: 'QUEST_ACCEPTED',
    title: target.title,
    description: 'Quest added to your active quest list.',
    questId,
    objectives: target.objectives,
    rewardXP: target.rewardXP,
  });
  return { accepted: true, state: res.state };
}

export function createPersonalQuest(
  uid: string | null | undefined,
  params: { title: string; description: string; objectiveLabel: string; target: number; rewardXP: number }
): { created: boolean; state: SystemPopupState; quest?: SystemQuest } {
  const state = loadSystemPopupState(uid);
  const cleanTitle = params.title.trim();
  if (!cleanTitle) return { created: false, state };

  const duplicate = state.quests.some(
    (q) =>
      q.title.toLowerCase() === cleanTitle.toLowerCase() &&
      q.status !== 'completed' &&
      q.status !== 'expired'
  );
  if (duplicate) return { created: false, state };

  const now = new Date().toISOString();
  const safeTarget = Math.max(1, Math.min(100, Math.round(params.target || 1)));
  const safeReward = Math.max(25, Math.min(500, Math.round(params.rewardXP || 100)));
  const quest: SystemQuest = {
    id: `q_personal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    cadence: 'personal',
    title: cleanTitle,
    description: params.description.trim() || 'Personal self-reported objective quest.',
    objectives: [
      {
        id: `obj_${Date.now()}`,
        label: params.objectiveLabel.trim() || cleanTitle,
        current: 0,
        target: safeTarget,
      },
    ],
    rewardXP: safeReward,
    status: 'available',
    selfReported: true,
    createdAt: now,
  };

  const next: SystemPopupState = {
    ...state,
    quests: [quest, ...state.quests],
    updatedAt: now,
  };
  saveSystemPopupState(next);

  const queued = enqueueSystemNotification(uid, {
    dedupeKey: `new_quest_${quest.id}`,
    kind: 'NEW_QUEST_AVAILABLE',
    title: quest.title,
    description: quest.description,
    questId: quest.id,
    objectives: quest.objectives,
    rewardXP: quest.rewardXP,
    important: true,
  });

  return { created: true, state: queued.state, quest };
}

/**
 * Advances an active quest's objective.
 * - System quests (daily/weekly) REQUIRE verified === true (caller must verify source event).
 * - Personal quests are explicitly SELF-REPORTED and never mint authoritative cloud XP.
 */
export function recordQuestProgress(
  uid: string | null | undefined,
  questId: string,
  delta = 1,
  options?: { verified?: boolean; selfReported?: boolean }
): SystemPopupState {
  let state = loadSystemPopupState(uid);
  const quest = state.quests.find((q) => q.id === questId);
  if (!quest || quest.status !== 'active') return state;

  const isPersonal = quest.cadence === 'personal';
  if (!isPersonal && options?.verified !== true) {
    // Reject unverified manual progress claims for system quests
    return state;
  }

  const updatedObjectives = quest.objectives.map((obj) => ({
    ...obj,
    current: Math.min(obj.target, obj.current + Math.max(0, delta)),
  }));
  const allDone = updatedObjectives.every((o) => o.current >= o.target);
  const now = new Date().toISOString();

  if (!allDone) {
    state = {
      ...state,
      quests: state.quests.map((q) =>
        q.id === questId ? { ...q, objectives: updatedObjectives } : q
      ),
      updatedAt: now,
    };
    saveSystemPopupState(state);
    return enqueueSystemNotification(uid, {
      dedupeKey: `quest_prog_${questId}_${updatedObjectives.map((o) => o.current).join('_')}`,
      kind: 'QUEST_IN_PROGRESS',
      title: quest.title,
      description: isPersonal
        ? 'Self-reported objective progress updated.'
        : 'Verified objective progress updated.',
      questId,
      objectives: updatedObjectives,
      rewardXP: quest.rewardXP,
    }).state;
  }

  // Only award local guest XP when NOT backed by server-authoritative XP and NOT self-reported personal quest
  const awardLocalGuestXP = !state.isAuthoritativeXP && !isPersonal;
  const nextTotalXP = awardLocalGuestXP ? state.totalXP + quest.rewardXP : state.totalXP;
  const prevLevel = state.level;
  const nextLevel = calculateLevel(nextTotalXP);

  state = {
    ...state,
    totalXP: nextTotalXP,
    level: nextLevel,
    quests: state.quests.map((q) =>
      q.id === questId
        ? { ...q, objectives: updatedObjectives, status: 'completed', completedAt: now }
        : q
    ),
    updatedAt: now,
  };
  saveSystemPopupState(state);

  const completedNotice = enqueueSystemNotification(uid, {
    dedupeKey: `quest_done_${questId}`,
    kind: 'QUEST_COMPLETED',
    title: quest.title,
    description: isPersonal
      ? 'Personal quest completed (self-reported — no cloud XP minted).'
      : state.isAuthoritativeXP
      ? 'Quest objectives completed! XP synced with your authoritative server profile.'
      : 'All quest objectives verified and completed!',
    questId,
    objectives: updatedObjectives,
    earnedXP: awardLocalGuestXP ? quest.rewardXP : 0,
    important: true,
  });
  state = completedNotice.state;

  if (awardLocalGuestXP && nextLevel > prevLevel) {
    state = enqueueSystemNotification(uid, {
      dedupeKey: `lvl_up_${nextLevel}`,
      kind: 'LEVEL_UP',
      title: `Level ${nextLevel} Reached!`,
      description: `Local guest progression: Lv.${prevLevel} → Lv.${nextLevel}`,
      previousLevel: prevLevel,
      newLevel: nextLevel,
      earnedXP: quest.rewardXP,
      important: true,
    }).state;
  }

  return state;
}

const SOURCE_TO_SUFFIXES: Record<string, string[]> = {
  task_completion: ['_tasks_3', '_tasks_10'],
  topic_completion: ['_study_1', '_study_5'],
  focus_session: ['_focus_1'],
  habit_completion: ['_habits_1'],
  habit: ['_habits_1'],
  finance_review: ['_finance_1'],
};

/**
 * Normalizes legacy `/gamification/award` sources and Unified event `sourceKey` values
 * into one canonical deduplication key so both paths never produce duplicate popups
 * for the same underlying user activity.
 */
export function normalizeCanonicalPopupSourceKey(sourceOrKey: string, sourceId?: string): string {
  const raw = sourceId ? `${sourceOrKey}:${sourceId}` : sourceOrKey;
  const sepIdx = raw.indexOf(':');
  if (sepIdx === -1) return raw.trim();
  const prefix = raw.slice(0, sepIdx).trim();
  const id = raw.slice(sepIdx + 1).trim();
  if (!id) return raw.trim();
  switch (prefix) {
    case 'task_completion':
      return `task:${id}`;
    case 'focus_session':
      return `focus:${id}`;
    case 'topic_completion':
      return `topic:${id}`;
    case 'habit_completion':
      return `habit:${id}`;
    case 'daily_goal':
      return `goal:${id}`;
    case 'streak':
      return `streak:${id}`;
    default:
      return `${prefix}:${id}`;
  }
}

/**
 * Emits a deduplicated NEW_TASK_ARRIVED notification strictly after a Task has
 * been successfully persisted. Never fires on failed saves, updates, or reloads.
 */
export function announceNewTaskArrived(
  uid: string | null | undefined,
  taskId: string,
  taskTitle: string
): { enqueued: boolean; state: SystemPopupState } {
  const cleanId = (taskId || '').trim();
  const cleanTitle = (taskTitle || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  if (!cleanId || !cleanTitle) {
    return { enqueued: false, state: loadSystemPopupState(uid) };
  }
  return enqueueSystemNotification(uid, {
    dedupeKey: `new_task_arrived_${cleanId}`,
    kind: 'NEW_TASK_ARRIVED',
    header: 'SYSTEM NOTIFICATION',
    title: cleanTitle,
    description: `New task arrived: ${cleanTitle}`,
    important: false,
  });
}

export interface UnifiedNotificationProfileSnapshot {
  ownerUid: string;
  overallXp: number;
  overallLevel: number;
  rankStageId: string;
  rankStageOrder: number;
  quests?: Record<string, { status: string; progress?: number; periodKey?: string }>;
}

const UNIFIED_ACTIVITY_LABELS: Record<string, { title: string; description: string }> = {
  TASK_COMPLETED: {
    title: 'Task Completed',
    description: 'Verified task completion recorded on your Unified RPG profile.',
  },
  VERIFIED_FOCUS_SESSION_COMPLETED: {
    title: 'Focus Session Verified',
    description: 'Completed focus session synced to your Unified RPG profile.',
  },
  VERIFIED_STUDY_SESSION_COMPLETED: {
    title: 'Study Session Verified',
    description: 'Completed study session synced to your Unified RPG profile.',
  },
  STUDY_TOPIC_MASTERED: {
    title: 'Study Topic Mastered',
    description: 'Syllabus topic mastery verified on your Unified RPG profile.',
  },
  STUDY_GOAL_COMPLETED: {
    title: 'Study Goal Completed',
    description: 'Study goal verified and synced to your Unified RPG profile.',
  },
  STUDY_REVISION_COMPLETED: {
    title: 'Study Revision Verified',
    description: 'Revision cycle recorded on your Unified RPG profile.',
  },
  HABIT_COMPLETED: {
    title: 'Habit Check-In Verified',
    description: 'Habit completion confirmed on your Unified RPG profile.',
  },
  STREAK_MILESTONE_REACHED: {
    title: 'Streak Milestone Reached',
    description: 'Verified study streak milestone unlocked.',
  },
  ACHIEVEMENT_UNLOCKED: {
    title: 'Achievement Unlocked',
    description: 'A verified milestone achievement has been recorded.',
  },
};

function formatRankStageLabel(stageId: string): string {
  return stageId
    .replace(/_MINUS/g, ' (−)')
    .replace(/_PLUS/g, ' (+)')
    .replace(/_/g, ' ');
}

/**
 * Central, strictly server-confirmed Unified RPG -> System Popup bridge.
 *
 * Rules:
 * - Only processes `result.status === 'applied'` (never duplicates, ineligible, or failed calls).
 * - Requires non-empty matching `ownerUid` between expected caller and returned server profile.
 * - Uses ONLY actual returned server values (never invents XP/Coins/Levels/Ranks).
 * - Deduplicates across legacy `/gamification/award` and Unified `/gamification/unified-event`.
 * - Level Up triggers ONLY on a verified before/after level increase.
 * - Rank Evolution triggers ONLY on a verified before/after rank stage order increase.
 */
export function handleVerifiedUnifiedEventNotification(params: {
  expectedOwnerUid: string | null | undefined;
  event: {
    eventId: string;
    sourceKey: string;
    type: string;
    sourceRecordId: string;
  };
  result: {
    status: 'applied' | 'duplicate' | 'ineligible';
    xpAwarded: number;
    coinsAwarded: number;
    profile: UnifiedNotificationProfileSnapshot | null;
  };
  previousProfile?: UnifiedNotificationProfileSnapshot | null;
}): { enqueuedCount: number; state: SystemPopupState } {
  const uid = params.expectedOwnerUid?.trim() || '';
  const state = loadSystemPopupState(uid || 'usr_guest');
  if (!uid || uid === 'usr_guest' || uid.startsWith('gst_')) {
    return { enqueuedCount: 0, state };
  }
  if (params.result.status !== 'applied') {
    return { enqueuedCount: 0, state };
  }
  const nextProfile = params.result.profile;
  if (!nextProfile || nextProfile.ownerUid !== uid) {
    return { enqueuedCount: 0, state };
  }
  if (
    typeof nextProfile.overallXp !== 'number' ||
    !Number.isFinite(nextProfile.overallXp) ||
    typeof nextProfile.overallLevel !== 'number' ||
    !Number.isFinite(nextProfile.overallLevel)
  ) {
    return { enqueuedCount: 0, state };
  }

  let enqueuedCount = 0;
  const canonicalKey = normalizeCanonicalPopupSourceKey(params.event.sourceKey);
  const xpEarned = Math.max(0, Math.floor(Number(params.result.xpAwarded) || 0));
  const coinsEarned = Math.max(0, Math.floor(Number(params.result.coinsAwarded) || 0));

  // 1. Primary verified activity notification (deduped across legacy & Unified paths)
  const label = UNIFIED_ACTIVITY_LABELS[params.event.type];
  if (label && (xpEarned > 0 || coinsEarned > 0 || params.event.type === 'ACHIEVEMENT_UNLOCKED')) {
    const primaryDedupeKey = `verified_activity_${canonicalKey}`;
    const kind: SystemNotificationKind =
      params.event.type === 'ACHIEVEMENT_UNLOCKED'
        ? 'ACHIEVEMENT_UNLOCKED'
        : 'REWARD_UNLOCKED';
    const res = enqueueSystemNotification(uid, {
      dedupeKey: primaryDedupeKey,
      kind,
      header: 'SYSTEM NOTIFICATION',
      title: label.title,
      description: label.description,
      earnedXP: xpEarned > 0 ? xpEarned : undefined,
      coinsAwarded: coinsEarned > 0 ? coinsEarned : undefined,
      sourceKey: canonicalKey,
      important: params.event.type === 'ACHIEVEMENT_UNLOCKED',
    });
    if (res.enqueued) enqueuedCount += 1;
  }

  // 2. Newly completed Unified Daily/Weekly Quests (verified before/after comparison)
  const prevQuests = params.previousProfile?.quests;
  const nextQuests = nextProfile.quests;
  if (prevQuests && nextQuests) {
    for (const [questId, qEntry] of Object.entries(nextQuests)) {
      if (!qEntry || qEntry.status !== 'completed') continue;
      const prevStatus = prevQuests[questId]?.status;
      if (prevStatus === 'completed' || prevStatus === 'claimed') continue;
      const periodKey = qEntry.periodKey || 'current';
      const qRes = enqueueSystemNotification(uid, {
        dedupeKey: `unified_quest_done_${questId}_${periodKey}`,
        kind: 'QUEST_COMPLETED',
        header: 'SYSTEM NOTIFICATION',
        title: `Quest Completed`,
        description: 'Open Unified Quest Center to claim your verified Coin reward.',
        questId,
        important: true,
      });
      if (qRes.enqueued) enqueuedCount += 1;
    }
  }

  // 3. Verified Level Up (STRICT before/after server profile comparison only)
  const prevProfile = params.previousProfile;
  const hasTrustedPrevProfile = Boolean(prevProfile && prevProfile.ownerUid === uid);
  if (
    hasTrustedPrevProfile &&
    typeof prevProfile!.overallLevel === 'number' &&
    nextProfile.overallLevel > prevProfile!.overallLevel
  ) {
    const lvlRes = enqueueSystemNotification(uid, {
      dedupeKey: `server_lvl_up_${nextProfile.overallLevel}`,
      kind: 'LEVEL_UP',
      header: 'SYSTEM NOTIFICATION',
      title: `Level ${nextProfile.overallLevel} Reached!`,
      description: `Server-verified progression: Lv.${prevProfile!.overallLevel} → Lv.${nextProfile.overallLevel}`,
      previousLevel: prevProfile!.overallLevel,
      newLevel: nextProfile.overallLevel,
      earnedXP: xpEarned > 0 ? xpEarned : undefined,
      important: true,
    });
    if (lvlRes.enqueued) enqueuedCount += 1;
  }

  // 4. Verified Rank Evolution (STRICT before/after server stageOrder comparison only)
  if (
    hasTrustedPrevProfile &&
    typeof prevProfile!.rankStageOrder === 'number' &&
    typeof nextProfile.rankStageOrder === 'number' &&
    nextProfile.rankStageOrder > prevProfile!.rankStageOrder
  ) {
    const nextLabel = formatRankStageLabel(nextProfile.rankStageId);
    const prevLabel = formatRankStageLabel(prevProfile!.rankStageId);
    const rankRes = enqueueSystemNotification(uid, {
      dedupeKey: `server_rank_up_${nextProfile.rankStageId}`,
      kind: 'RANK_EVOLUTION',
      header: 'SYSTEM ALERT',
      title: `Rank Evolved: ${nextLabel}`,
      description: `Verified 21-stage evolution: ${prevLabel} → ${nextLabel}`,
      previousRankStageId: prevProfile!.rankStageId,
      newRankStageId: nextProfile.rankStageId,
      newRankLabel: nextLabel,
      important: true,
    });
    if (rankRes.enqueued) enqueuedCount += 1;
  }

  // Persist latest verified baseline snapshots for future safe comparison
  const latest = loadSystemPopupState(uid);
  const updatedState: SystemPopupState = {
    ...latest,
    totalXP: Math.max(latest.isAuthoritativeXP ? latest.totalXP : 0, Math.floor(nextProfile.overallXp)),
    level: Math.max(latest.isAuthoritativeXP ? latest.level : 1, Math.floor(nextProfile.overallLevel)),
    isAuthoritativeXP: true,
    lastKnownRankStageId: nextProfile.rankStageId,
    lastKnownRankStageOrder: nextProfile.rankStageOrder,
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(updatedState);

  return { enqueuedCount, state: updatedState };
}

/**
 * Advances any active System Quests matching a server-verified completion source
 * (task_completion, focus_session, topic_completion, finance_review),
 * deduplicating strictly by canonical (source, sourceId).
 */
export function recordVerifiedActivityForQuests(
  uid: string | null | undefined,
  source: string,
  sourceId: string
): SystemPopupState {
  let state = loadSystemPopupState(uid);
  const suffixes = SOURCE_TO_SUFFIXES[source];
  if (!suffixes || suffixes.length === 0 || !sourceId) return state;

  const sourceKey = `${source}:${sourceId}`;
  const canonicalKey = normalizeCanonicalPopupSourceKey(source, sourceId);
  const processed = state.processedSourceKeys ?? [];
  if (processed.includes(sourceKey) || processed.includes(canonicalKey)) {
    return state;
  }

  const activeMatching = state.quests.filter(
    (q) =>
      q.status === 'active' &&
      q.cadence !== 'personal' &&
      suffixes.some((sfx) => q.id.endsWith(sfx))
  );
  if (activeMatching.length === 0) return state;

  state = {
    ...state,
    processedSourceKeys: Array.from(new Set([...processed, sourceKey, canonicalKey])).slice(-200),
    pendingOfflineSources: (state.pendingOfflineSources ?? []).filter(
      (k) => k !== sourceKey && k !== canonicalKey
    ),
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(state);

  for (const quest of activeMatching) {
    state = recordQuestProgress(uid, quest.id, 1, { verified: true });
  }
  return state;
}

export function removePendingOfflineActivity(
  uid: string | null | undefined,
  source: string,
  sourceId: string
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  const sourceKey = `${source}:${sourceId}`;
  const canonicalKey = normalizeCanonicalPopupSourceKey(source, sourceId);
  const prev = state.pendingOfflineSources ?? [];
  const filtered = prev.filter((k) => k !== sourceKey && k !== canonicalKey);
  const prevEpochs = state.pendingOfflineSourceEpochs ?? {};
  const hasEpochToClean = sourceKey in prevEpochs || canonicalKey in prevEpochs;
  if (filtered.length === prev.length && !hasEpochToClean) return state;
  const nextEpochs = { ...prevEpochs };
  delete nextEpochs[sourceKey];
  delete nextEpochs[canonicalKey];
  const next: SystemPopupState = {
    ...state,
    pendingOfflineSources: filtered,
    pendingOfflineSourceEpochs: nextEpochs,
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return next;
}

export function updateSystemPopupPrefs(
  uid: string | null | undefined,
  patch: Partial<SystemPopupPrefs>
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  const next: SystemPopupState = {
    ...state,
    prefs: { ...state.prefs, ...patch },
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return next;
}

/** Never interrupt active typing inside inputs, textareas, selects, or contentEditable. */
export function isUserCurrentlyTyping(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}
