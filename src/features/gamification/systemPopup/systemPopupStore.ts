/**
 * FocusFlow — RPG System Quest & Notification Queue Engine (Zero AI, Spark-Safe)
 *
 * - Original futuristic RPG System architecture (no copyrighted third-party assets).
 * - Uses verified XP math from ../xp-calculator.ts (never fabricates fake XP).
 * - Local-first IndexedDB persistence with localStorage fallback (zero Firestore reads/writes).
 * - FIFO notification queue with deduplication and typing-safe deferment.
 */

import { calculateLevel, calculateXPProgress } from '../xp-calculator.ts';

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

export type QuestStatus = 'available' | 'active' | 'completed';

export interface QuestObjective {
  id: string;
  label: string;
  current: number;
  target: number;
}

export interface SystemQuest {
  id: string;
  cadence: QuestCadence;
  title: string;
  description: string;
  objectives: QuestObjective[];
  rewardXP: number;
  status: QuestStatus;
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
  quests: SystemQuest[];
  queue: SystemPopupNotification[];
  history: SystemPopupNotification[];
  seenDedupeKeys: string[];
  processedSourceKeys?: string[];
  prefs: SystemPopupPrefs;
  updatedAt: string;
}

export const SYSTEM_POPUP_EVENT = 'ff-system-popup-change';
const STORAGE_PREFIX = 'ff_system_popup_v1_';
const IDB_NAME = 'focusflow_system_popup_v1';
const IDB_STORE = 'state';

export function buildDefaultQuests(nowIso = new Date().toISOString()): SystemQuest[] {
  return [
    {
      id: 'q_daily_tasks_3',
      cadence: 'daily',
      title: 'Daily Execution Sprint',
      description: 'Complete 3 prioritized tasks today to maintain momentum.',
      objectives: [{ id: 'obj_tasks_3', label: 'Complete 3 tasks', current: 0, target: 3 }],
      rewardXP: 120,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_daily_study_1',
      cadence: 'daily',
      title: 'Knowledge Assimilation',
      description: 'Complete one study topic in Study OS.',
      objectives: [{ id: 'obj_study_1', label: 'Complete 1 study topic', current: 0, target: 1 }],
      rewardXP: 100,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_daily_focus_1',
      cadence: 'daily',
      title: 'Deep Focus Calibration',
      description: 'Finish one genuine focus session without early cancellation.',
      objectives: [{ id: 'obj_focus_1', label: 'Finish 1 focus session', current: 0, target: 1 }],
      rewardXP: 110,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_daily_habits_1',
      cadence: 'daily',
      title: 'Habit Protocol Check',
      description: "Review today's habits in Habits & Streaks.",
      objectives: [{ id: 'obj_habits_1', label: "Review today's habits", current: 0, target: 1 }],
      rewardXP: 80,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_weekly_tasks_10',
      cadence: 'weekly',
      title: 'Weekly Task Mastery',
      description: 'Complete 10 tasks across this week.',
      objectives: [{ id: 'obj_w_tasks_10', label: 'Complete 10 tasks', current: 0, target: 10 }],
      rewardXP: 350,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_weekly_study_5',
      cadence: 'weekly',
      title: 'Curriculum Surge',
      description: 'Finish 5 study topics this week.',
      objectives: [{ id: 'obj_w_study_5', label: 'Finish 5 study topics', current: 0, target: 5 }],
      rewardXP: 320,
      status: 'available',
      createdAt: nowIso,
    },
    {
      id: 'q_weekly_finance_1',
      cadence: 'weekly',
      title: 'Ledger Integrity Audit',
      description: 'Complete a weekly finance review.',
      objectives: [{ id: 'obj_w_fin_1', label: 'Complete weekly finance review', current: 0, target: 1 }],
      rewardXP: 250,
      status: 'available',
      createdAt: nowIso,
    },
  ];
}

export function createDefaultSystemPopupState(uid: string): SystemPopupState {
  const safeUid = uid.trim() || 'usr_guest';
  return {
    uid: safeUid,
    totalXP: 0,
    level: calculateLevel(0),
    quests: buildDefaultQuests(),
    queue: [],
    history: [],
    seenDedupeKeys: [],
    prefs: { soundMuted: false, animationsDisabled: false },
    updatedAt: new Date().toISOString(),
  };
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
          const tx = req.result.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(state, uid);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  } catch {
    // Fallback is already saved in localStorage
  }
}

export function loadSystemPopupState(uid: string | null | undefined): SystemPopupState {
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    if (typeof localStorage === 'undefined') return createDefaultSystemPopupState(safeUid);
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${safeUid}`);
    if (!raw) return createDefaultSystemPopupState(safeUid);
    const parsed = JSON.parse(raw) as Partial<SystemPopupState>;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== safeUid) {
      return createDefaultSystemPopupState(safeUid);
    }
    const base = createDefaultSystemPopupState(safeUid);
    const totalXP = typeof parsed.totalXP === 'number' && parsed.totalXP >= 0 ? parsed.totalXP : 0;
    return {
      ...base,
      ...parsed,
      uid: safeUid,
      totalXP,
      level: calculateLevel(totalXP),
      quests: Array.isArray(parsed.quests) && parsed.quests.length > 0 ? parsed.quests : base.quests,
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      seenDedupeKeys: Array.isArray(parsed.seenDedupeKeys) ? parsed.seenDedupeKeys : [],
      prefs: {
        soundMuted: parsed.prefs?.soundMuted === true,
        animationsDisabled: parsed.prefs?.animationsDisabled === true,
      },
    };
  } catch {
    return createDefaultSystemPopupState(safeUid);
  }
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

  // Prevent duplicate active/available personal quest with identical title
  const duplicate = state.quests.some(
    (q) => q.title.toLowerCase() === cleanTitle.toLowerCase() && q.status !== 'completed'
  );
  if (duplicate) return { created: false, state };

  const now = new Date().toISOString();
  const safeTarget = Math.max(1, Math.min(100, Math.round(params.target || 1)));
  const safeReward = Math.max(25, Math.min(500, Math.round(params.rewardXP || 100)));
  const quest: SystemQuest = {
    id: `q_personal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    cadence: 'personal',
    title: cleanTitle,
    description: params.description.trim() || 'Personal objective quest.',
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
 * Advances an active quest's objective based on a real verified user action.
 * When all objectives reach their target, awards verified XP using xp-calculator.ts
 * and queues QUEST_COMPLETED (+ LEVEL_UP if level increased).
 */
export function recordQuestProgress(
  uid: string | null | undefined,
  questId: string,
  delta = 1
): SystemPopupState {
  let state = loadSystemPopupState(uid);
  const quest = state.quests.find((q) => q.id === questId);
  if (!quest || quest.status !== 'active') return state;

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
      description: 'Objective progress updated.',
      questId,
      objectives: updatedObjectives,
      rewardXP: quest.rewardXP,
    }).state;
  }

  // Completed! Calculate verified level progression via xp-calculator.ts
  const prevProgress = calculateXPProgress(state.totalXP);
  const nextTotalXP = state.totalXP + quest.rewardXP;
  const nextProgress = calculateXPProgress(nextTotalXP);

  state = {
    ...state,
    totalXP: nextTotalXP,
    level: nextProgress.level,
    quests: state.quests.map((q) =>
      q.id === questId
        ? { ...q, objectives: updatedObjectives, status: 'completed', completedAt: now }
        : q
    ),
    updatedAt: now,
  };
  saveSystemPopupState(state);

  state = enqueueSystemNotification(uid, {
    dedupeKey: `quest_done_${questId}`,
    kind: 'QUEST_COMPLETED',
    title: quest.title,
    description: 'All quest objectives verified complete.',
    questId,
    objectives: updatedObjectives,
    earnedXP: quest.rewardXP,
    important: true,
  }).state;

  if (nextProgress.level > prevProgress.level) {
    state = enqueueSystemNotification(uid, {
      dedupeKey: `level_up_${nextProgress.level}`,
      kind: 'LEVEL_UP',
      title: `Level ${nextProgress.level} Reached`,
      description: `Verified progression: Lv.${prevProgress.level} → Lv.${nextProgress.level}`,
      previousLevel: prevProgress.level,
      newLevel: nextProgress.level,
      earnedXP: quest.rewardXP,
      important: true,
    }).state;
  }

  return state;
}

const SOURCE_TO_QUEST_IDS: Record<string, string[]> = {
  task_completion: ['q_daily_tasks_3', 'q_weekly_tasks_10'],
  topic_completion: ['q_daily_study_1', 'q_weekly_study_5'],
  focus_session: ['q_daily_focus_1'],
};

/**
 * Advances any active System Quests matching a verified completion source
 * (task_completion, focus_session, topic_completion), deduplicating by sourceId.
 */
export function recordVerifiedActivityForQuests(
  uid: string | null | undefined,
  source: string,
  sourceId: string
): SystemPopupState {
  let state = loadSystemPopupState(uid);
  const targetIds = SOURCE_TO_QUEST_IDS[source];
  if (!targetIds || targetIds.length === 0 || !sourceId) return state;

  const sourceKey = `${source}:${sourceId}`;
  const processed = state.processedSourceKeys ?? [];
  if (processed.includes(sourceKey)) {
    return state;
  }

  const activeMatching = state.quests.filter(
    (q) => q.status === 'active' && targetIds.includes(q.id)
  );
  if (activeMatching.length === 0) return state;

  state = {
    ...state,
    processedSourceKeys: [...processed, sourceKey].slice(-200),
    updatedAt: new Date().toISOString(),
  };
  saveSystemPopupState(state);

  for (const quest of activeMatching) {
    state = recordQuestProgress(uid, quest.id, 1);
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
