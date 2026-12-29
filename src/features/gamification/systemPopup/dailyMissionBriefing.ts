/**
 * FocusFlow — Daily Mission Briefing Engine (Pure Logic & Launch Coordinator)
 *
 * Integrity & Spark Rules:
 * - Zero new Firestore collections, zero new listeners, zero paid APIs, zero AI calls.
 * - Launch coordinator is module-scoped (in-memory per JS document boot), so:
 *   * Every fresh app/tab/PWA launch shows the briefing once per resolved UID.
 *   * Tab switches, React StrictMode double-effects, rerenders, and lazy remounts
 *     do NOT duplicate the briefing.
 *   * Dismissing the previous launch's briefing never suppresses the next launch.
 * - Strictly excludes completed, deleted, and cross-UID tasks.
 * - Never invents deadlines, tasks, rewards, XP, or habit progress.
 */

import type { Task } from '../../../types/index.ts';
import {
  acceptQuest,
  DEFAULT_QUEST_TIMEZONE,
  getDateKeyInTimezone,
  loadSystemPopupState,
  type SystemPopupState,
  type SystemQuest,
} from './systemPopupStore.ts';
import { isGuestOrEmptyUid } from './popupEligibility.ts';

// ── Document-boot Launch Coordinator ─────────────────────────────────────────
// Lives purely in memory for the current document boot (never persisted in localStorage).
const launchedBriefingUids = new Set<string>();

export function normalizeBriefingUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

/**
 * Atomically claims the single launch-briefing slot for `uid` in this document boot.
 * Returns `true` on the first genuine launch for that UID, `false` on rerenders,
 * StrictMode double-invocations, tab switches, or lazy remounts.
 */
export function tryAcquireLaunchBriefingSlot(uid: string | null | undefined): boolean {
  if (isGuestOrEmptyUid(uid)) {
    return false;
  }
  const safeUid = normalizeBriefingUid(uid);
  if (launchedBriefingUids.has(safeUid)) {
    return false;
  }
  launchedBriefingUids.add(safeUid);
  return true;
}

export function hasLaunchBriefingRun(uid: string | null | undefined): boolean {
  return launchedBriefingUids.has(normalizeBriefingUid(uid));
}

export function resetLaunchBriefingCoordinatorForTests(): void {
  launchedBriefingUids.clear();
}

// ── Real Task Classification & Timezone-Aware Sorting ────────────────────────

export interface ClassifiedBriefingTask {
  task: Task;
  bucket: 'overdue' | 'due_today' | 'high_priority' | 'important' | 'other' | 'upcoming';
  isOverdue: boolean;
  isDueToday: boolean;
  isImportant: boolean;
  isUpcoming: boolean;
  subtaskDone: number;
  subtaskTotal: number;
}

export interface BriefingTasksSummary {
  priorityTasks: ClassifiedBriefingTask[]; // Top 5 priority unfinished tasks
  remainingTasks: ClassifiedBriefingTask[]; // Additional active unfinished tasks
  upcomingTasks: ClassifiedBriefingTask[]; // Future-dated unfinished tasks
  totalUnfinished: number;
  overdueCount: number;
  dueTodayCount: number;
  highPriorityCount: number;
  completedTodayCount: number | null; // null if no reliable completion timestamps exist
}

function priorityWeight(priority: Task['priority']): number {
  if (priority === 'high') return 3;
  if (priority === 'medium') return 2;
  return 1;
}

function getTaskDueDateKey(task: Task): string | null {
  const raw = typeof task.dueDate === 'string' ? task.dueDate.trim() : '';
  if (!raw || !/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  return raw.slice(0, 10);
}

function getSubtaskCounts(task: Task): { done: number; total: number } {
  const list = Array.isArray(task.subtasks) ? task.subtasks : [];
  if (list.length === 0) return { done: 0, total: 0 };
  const done = list.filter((s) => Boolean(s && s.done)).length;
  return { done, total: list.length };
}

export function classifyBriefingTasks(params: {
  tasks: Task[];
  ownerUid: string;
  todayStr: string;
  timezone?: string;
  importantMap?: Record<string, boolean>;
}): BriefingTasksSummary {
  const {
    tasks,
    ownerUid,
    todayStr,
    timezone = DEFAULT_QUEST_TIMEZONE,
    importantMap = {},
  } = params;
  const safeUid = normalizeBriefingUid(ownerUid);

  const activeItems: ClassifiedBriefingTask[] = [];
  const upcomingItems: ClassifiedBriefingTask[] = [];
  let completedTodayCount = 0;
  let sawAnyCompletionTimestamp = false;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let highPriorityCount = 0;

  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deletedAt) continue;
    // Strict owner isolation when task carries userId
    if (task.userId && task.userId !== safeUid) continue;

    if (task.status === 'completed') {
      const completedAt = typeof task.completedAt === 'string' ? task.completedAt : '';
      if (completedAt) {
        sawAnyCompletionTimestamp = true;
        if (getDateKeyInTimezone(completedAt, timezone) === todayStr) {
          completedTodayCount += 1;
        }
      }
      continue;
    }

    const dueKey = getTaskDueDateKey(task);
    const isOverdue = Boolean(dueKey && dueKey < todayStr);
    const isDueToday = Boolean(dueKey && dueKey === todayStr);
    const isUpcoming = Boolean(dueKey && dueKey > todayStr);
    const isImportant = Boolean(task.important || importantMap[task.id]);
    const isHigh = task.priority === 'high';

    if (isOverdue) overdueCount += 1;
    if (isDueToday) dueTodayCount += 1;
    if (isHigh) highPriorityCount += 1;

    const { done, total } = getSubtaskCounts(task);

    let bucket: ClassifiedBriefingTask['bucket'];
    if (isOverdue) bucket = 'overdue';
    else if (isDueToday) bucket = 'due_today';
    else if (isHigh) bucket = 'high_priority';
    else if (isImportant) bucket = 'important';
    else if (isUpcoming) bucket = 'upcoming';
    else bucket = 'other';

    const classified: ClassifiedBriefingTask = {
      task,
      bucket,
      isOverdue,
      isDueToday,
      isImportant,
      isUpcoming,
      subtaskDone: done,
      subtaskTotal: total,
    };

    if (bucket === 'upcoming') {
      upcomingItems.push(classified);
    } else {
      activeItems.push(classified);
    }
  }

  const bucketRank: Record<ClassifiedBriefingTask['bucket'], number> = {
    overdue: 6,
    due_today: 5,
    high_priority: 4,
    important: 3,
    other: 2,
    upcoming: 1,
  };

  const sortFn = (a: ClassifiedBriefingTask, b: ClassifiedBriefingTask): number => {
    const bDiff = bucketRank[b.bucket] - bucketRank[a.bucket];
    if (bDiff !== 0) return bDiff;
    const impDiff = Number(b.isImportant) - Number(a.isImportant);
    if (impDiff !== 0) return impDiff;
    const pDiff = priorityWeight(b.task.priority) - priorityWeight(a.task.priority);
    if (pDiff !== 0) return pDiff;
    const da = getTaskDueDateKey(a.task) || '9999-99-99';
    const db = getTaskDueDateKey(b.task) || '9999-99-99';
    if (da !== db) return da.localeCompare(db);
    return (a.task.title || '').localeCompare(b.task.title || '');
  };

  activeItems.sort(sortFn);
  upcomingItems.sort(sortFn);

  return {
    priorityTasks: activeItems.slice(0, 5),
    remainingTasks: activeItems.slice(5),
    upcomingTasks: upcomingItems,
    totalUnfinished: activeItems.length + upcomingItems.length,
    overdueCount,
    dueTodayCount,
    highPriorityCount,
    completedTodayCount: sawAnyCompletionTimestamp ? completedTodayCount : null,
  };
}

// ── Quest Helpers (Reusing Existing SystemPopupStore) ────────────────────────

export interface BriefingQuestSummary {
  activeDaily: SystemQuest[];
  availableDaily: SystemQuest[];
  completedDaily: SystemQuest[];
  weeklyQuests: SystemQuest[];
}

export function partitionBriefingQuests(
  quests: SystemQuest[],
  todayStr: string
): BriefingQuestSummary {
  const safe = Array.isArray(quests) ? quests : [];
  const daily = safe.filter(
    (q) => q.cadence === 'daily' && (!q.periodKey || q.periodKey === todayStr) && q.status !== 'expired'
  );
  const weekly = safe.filter((q) => q.cadence === 'weekly' && q.status !== 'expired');
  return {
    activeDaily: daily.filter((q) => q.status === 'active'),
    availableDaily: daily.filter((q) => q.status === 'available'),
    completedDaily: daily.filter((q) => q.status === 'completed'),
    weeklyQuests: weekly,
  };
}

/**
 * Safely activates all eligible `available` daily quests using existing `acceptQuest()`.
 * NEVER awards XP, coins, or marks any quest complete.
 */
export function acceptAllEligibleDailyQuests(
  uid: string | null | undefined,
  todayStr: string
): { acceptedCount: number; state: SystemPopupState } {
  const safeUid = normalizeBriefingUid(uid);
  let state = loadSystemPopupState(safeUid);
  const eligible = state.quests.filter(
    (q) =>
      q.cadence === 'daily' &&
      q.status === 'available' &&
      (!q.periodKey || q.periodKey === todayStr)
  );
  let acceptedCount = 0;
  for (const q of eligible) {
    const res = acceptQuest(safeUid, q.id);
    if (res.accepted) {
      acceptedCount += 1;
      state = res.state;
    }
  }
  return { acceptedCount, state };
}

// ── Dynamic System Voice Narration Builder (Zero AI, Zero Placeholders) ──────

function sanitizeSpokenTitle(raw: string | undefined): string {
  if (!raw) return 'Untitled task';
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
}

function ordinals(index: number, lang: 'en' | 'hi' | 'bn' = 'en'): string {
  if (lang === 'hi') {
    return ['पहली', 'दूसरी', 'तीसरी', 'चौथी', 'पांचवीं'][index] ?? `नंबर ${index + 1}`;
  }
  if (lang === 'bn') {
    return ['প্রথম', 'দ্বিতীয়', 'তৃতীয়', 'চতুর্থ', 'পঞ্চম'][index] ?? `${index + 1} নম্বর`;
  }
  return ['first', 'second', 'third', 'fourth', 'fifth'][index] ?? `number ${index + 1}`;
}

export function buildBriefingNarrationScript(params: {
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
  mode?: 'priority' | 'all';
  skipIntro?: boolean;
  language?: 'en' | 'hi' | 'bn';
}): string {
  const { quests, tasksSummary, mode = 'priority', skipIntro = false, language = 'en' } = params;
  const lines: string[] = [];

  const dailyCount = quests.activeDaily.length + quests.availableDaily.length;
  const totalUnfinished = tasksSummary.totalUnfinished;

  if (!skipIntro) {
    if (language === 'hi') {
      lines.push('सिस्टम ऑनलाइन है। स्वागत है। आपकी दैनिक मिशन ब्रीफिंग तैयार है।');
      if (dailyCount > 0 && totalUnfinished > 0) {
        lines.push(`आपके पास ${dailyCount} दैनिक क्वेस्ट और ${totalUnfinished} अधूरे टास्क हैं।`);
      } else if (dailyCount > 0) {
        lines.push(`आपके पास ${dailyCount} दैनिक क्वेस्ट हैं और कोई अधूरा टास्क नहीं है।`);
      } else if (totalUnfinished > 0) {
        lines.push(`आपके पास ${totalUnfinished} अधूरे टास्क तैयार हैं।`);
      } else {
        lines.push('सब पूरा हो चुका है। कोई अधूरा टास्क बाकी नहीं है।');
      }
    } else if (language === 'bn') {
      lines.push('সিস্টেম অনলাইন। স্বাগতম। আপনার দৈনিক মিশন ব্রিফিং প্রস্তুত।');
      if (dailyCount > 0 && totalUnfinished > 0) {
        lines.push(`আপনার ${dailyCount}টি দৈনিক কোয়েস্ট এবং ${totalUnfinished}টি অসমাপ্ত টাস্ক রয়েছে।`);
      } else if (dailyCount > 0) {
        lines.push(`আপনার ${dailyCount}টি দৈনিক কোয়েস্ট রয়েছে এবং কোনো অসমাপ্ত টাস্ক নেই।`);
      } else if (totalUnfinished > 0) {
        lines.push(`আপনার ${totalUnfinished}টি অসমাপ্ত টাস্ক প্রস্তুত রয়েছে।`);
      } else {
        lines.push('সব কাজ শেষ। কোনো অসমাপ্ত টাস্ক বাকি নেই।');
      }
    } else {
      lines.push('System online. Welcome back. Your daily mission briefing is ready.');
      if (dailyCount > 0 && totalUnfinished > 0) {
        lines.push(
          `You have ${dailyCount} daily ${dailyCount === 1 ? 'quest' : 'quests'} and ${totalUnfinished} unfinished ${totalUnfinished === 1 ? 'task' : 'tasks'}.`
        );
      } else if (dailyCount > 0) {
        lines.push(
          `You have ${dailyCount} daily ${dailyCount === 1 ? 'quest' : 'quests'} and no unfinished tasks waiting.`
        );
      } else if (totalUnfinished > 0) {
        lines.push(
          `You have ${totalUnfinished} unfinished ${totalUnfinished === 1 ? 'task' : 'tasks'} ready.`
        );
      } else {
        lines.push('All caught up. Zero unfinished tasks are pending.');
      }
    }
  }

  const listToRead =
    mode === 'all'
      ? [
          ...tasksSummary.priorityTasks,
          ...tasksSummary.remainingTasks,
          ...tasksSummary.upcomingTasks,
        ]
      : tasksSummary.priorityTasks;

  if (listToRead.length > 0) {
    if (mode === 'all' && skipIntro) {
      if (language === 'hi') {
        lines.push(`सभी ${listToRead.length} अधूरे टास्क पढ़े जा रहे हैं।`);
      } else if (language === 'bn') {
        lines.push(`সব ${listToRead.length}টি অসমাপ্ত টাস্ক পড়া হচ্ছে।`);
      } else {
        lines.push(`Reading all ${listToRead.length} unfinished tasks.`);
      }
    }
    listToRead.forEach((item, idx) => {
      const title = sanitizeSpokenTitle(item.task.title);
      const qualifiers: string[] = [];
      if (language === 'hi') {
        if (item.isOverdue) qualifiers.push('ओवरड्यू');
        else if (item.isDueToday) qualifiers.push('आज की समय-सीमा');
        if (item.task.priority === 'high') qualifiers.push('उच्च प्राथमिकता');
        else if (item.isImportant) qualifiers.push('महत्वपूर्ण');
        const suffix = qualifiers.length > 0 ? `। यह टास्क ${qualifiers.join(' और ')} है।` : '।';
        if (mode === 'priority' && idx < 5) {
          lines.push(`आपकी ${ordinals(idx, 'hi')} प्राथमिकता ${title}${suffix}`);
        } else {
          lines.push(`${title}${suffix}`);
        }
      } else if (language === 'bn') {
        if (item.isOverdue) qualifiers.push('সময় পার হয়েছে');
        else if (item.isDueToday) qualifiers.push('আজ শেষ তারিখ');
        if (item.task.priority === 'high') qualifiers.push('উচ্চ অগ্রাধিকার');
        else if (item.isImportant) qualifiers.push('গুরুত্বপূর্ণ');
        const suffix = qualifiers.length > 0 ? `। এই টাস্কটি ${qualifiers.join(' এবং ')}।` : '।';
        if (mode === 'priority' && idx < 5) {
          lines.push(`আপনার ${ordinals(idx, 'bn')} অগ্রাধিকার হলো ${title}${suffix}`);
        } else {
          lines.push(`${title}${suffix}`);
        }
      } else {
        if (item.isOverdue) qualifiers.push('overdue');
        else if (item.isDueToday) qualifiers.push('due today');
        if (item.task.priority === 'high') qualifiers.push('marked high priority');
        else if (item.isImportant) qualifiers.push('marked important');

        const suffix = qualifiers.length > 0 ? `. This task is ${qualifiers.join(' and ')}.` : '.';
        if (mode === 'priority' && idx < 5) {
          lines.push(`Your ${ordinals(idx, 'en')} priority is ${title}${suffix}`);
        } else {
          lines.push(`${title}${suffix}`);
        }
      }
    });
  }

  const hasStudyQuest = [...quests.activeDaily, ...quests.availableDaily].some((q) =>
    q.title.toLowerCase().includes('knowledge') || q.description.toLowerCase().includes('study')
  );
  if (hasStudyQuest && mode === 'priority') {
    if (language === 'hi') {
      lines.push('आपके पास एक स्टडी ओएस लक्ष्य भी प्रतीक्षा में है।');
    } else if (language === 'bn') {
      lines.push('আপনার একটি স্টাডি ওএস লক্ষ্যও অপেক্ষায় রয়েছে।');
    } else {
      lines.push('You also have a Study OS objective waiting.');
    }
  }

  if (mode === 'priority') {
    if (language === 'hi') {
      lines.push('आपकी मिशन ब्रीफिंग पूरी हुई। अपना पहला टास्क चुनें और शुरू करें।');
    } else if (language === 'bn') {
      lines.push('আপনার মিশন ব্রিফিং সম্পন্ন হয়েছে। প্রথম টাস্ক বেছে নিয়ে শুরু করুন।');
    } else {
      lines.push('Your mission briefing is complete. Choose your first task and begin.');
    }
  } else {
    if (language === 'hi') {
      lines.push('टास्क सूची समाप्त।');
    } else if (language === 'bn') {
      lines.push('টাস্ক তালিকা শেষ।');
    } else {
      lines.push('End of task list.');
    }
  }

  return lines.join(' ');
}
