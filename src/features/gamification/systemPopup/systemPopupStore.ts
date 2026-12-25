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

export const DEFAULT_QUEST_TIMEZONE = 'Asia/Kolkata';

export type SystemNotificationKind =
  | 'NEW_QUEST_AVAILABLE'
  | 'QUEST_ACCEPTED'
  | 'QUEST_IN_PROGRESS'
  | 'QUEST_COMPLETED'
  | 'REWARD_UNLOCKED'
  | 'ACHIEVEMENT_UNLOCKED'
  | 'LEVEL_UP'
  | 'DAILY_MISSION_UPDATED'
  | 'WEEKLY_MISSION_AVAILABLE';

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
  previousLevel?: number;
  newLevel?: number;
  important?: boolean;
  createdAt: string;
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
  lastDailyKey?: string;
  lastWeeklyKey?: string;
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

  for (const q of freshDefaults) {
    const dedupeKey = `rollover_${q.id}`;
    if (!seen.has(dedupeKey)) {
      const notice: SystemPopupNotification = {
        id: `syspop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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

  return {
    rolledOver: true,
    state: {
      ...state,
      quests: [...freshDefaults, ...updatedExisting],
      queue: newQueue,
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
        try {
          const db = req.result;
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
        } catch {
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
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(state, uid);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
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
  sourceId: string
): SystemPopupState {
  const state = loadSystemPopupState(uid);
  if (!source || !sourceId) return state;
  const key = `${source}:${sourceId}`;
  const existing = state.pendingOfflineSources ?? [];
  if (existing.includes(key) || (state.processedSourceKeys ?? []).includes(key)) {
    return state;
  }
  const next: SystemPopupState = {
    ...state,
    pendingOfflineSources: [...existing, key].slice(-200),
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return next;
}

export function enqueueSystemNotification(
  uid: string | null | undefined,
  input: Omit<SystemPopupNotification, 'id' | 'createdAt' | 'header'> & { header?: string }
): { enqueued: boolean; state: SystemPopupState } {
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
    queue: [...state.queue, entry],
    history: [entry, ...state.history].slice(0, 100),
    seenDedupeKeys: [...state.seenDedupeKeys.slice(-250), input.dedupeKey],
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(next);
  return { enqueued: true, state: next };
}

export function dismissTopNotification(uid: string | null | undefined): SystemPopupState {
  const state = loadSystemPopupState(uid);
  if (state.queue.length === 0) return state;
  const [head, ...rest] = state.queue;
  const dismissedAt = new Date().toISOString();
  const next: SystemPopupState = {
    ...state,
    queue: rest,
    history: state.history.map((h) => (h.id === head.id ? { ...h, dismissedAt } : h)),
    updatedAt: dismissedAt,
  };
  saveSystemPopupState(next);
  return next;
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
    earnedXP: isPersonal ? 0 : quest.rewardXP,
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
  finance_review: ['_finance_1'],
};

/**
 * Advances any active System Quests matching a server-verified completion source
 * (task_completion, focus_session, topic_completion, finance_review),
 * deduplicating strictly by (source, sourceId).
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
  const processed = state.processedSourceKeys ?? [];
  if (processed.includes(sourceKey)) {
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
    processedSourceKeys: [...processed, sourceKey].slice(-200),
    pendingOfflineSources: (state.pendingOfflineSources ?? []).filter((k) => k !== sourceKey),
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(state);

  for (const quest of activeMatching) {
    state = recordQuestProgress(uid, quest.id, 1, { verified: true });
  }
  return state;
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
