/**
 * FocusFlow — Compact Hunter System Daily Briefing Model (Pure Logic)
 *
 * Strictly derives the calm, single-purpose Daily Briefing hierarchy from
 * real application state (live Tasks, Daily Quests, and verified profile stats).
 *
 * Zero-fabrication guarantee:
 * - Never invents Level, XP, Streak, mission titles, progress ratios, or rewards.
 * - Returns `null` when a numeric stat or daily progress denominator is unavailable
 *   so the UI can display an honest `—` placeholder instead of mockup data.
 * - Capped strictly at 3 priority mission rows with an exact `remainingCount`.
 */

import type { BriefingQuestSummary, BriefingTasksSummary } from './dailyMissionBriefing.ts';

export interface CompactDailyObjective {
  eyebrow: string;
  title: string;
  description: string;
  isActive: boolean;
  sourceKind: 'task' | 'quest' | 'upcoming' | 'empty';
  sourceId: string | null;
}

export interface CompactDailyProgress {
  completed: number;
  total: number | null;
  percent: number;
  label: string;
}

export interface CompactPriorityMissionItem {
  id: string;
  sourceKind: 'task' | 'quest';
  title: string;
  typeLabel: string;
  categoryLabel?: string;
  sourceModuleLabel?: string;
  priorityLabel?: string;
  dueLabel?: string;
  subtaskProgressLabel?: string;
  completed: boolean;
  status: 'active' | 'available' | 'completed';
  xpReward?: number;
  isOverdue?: boolean;
  isDueToday?: boolean;
  isTomorrow?: boolean;
  isHighPriority?: boolean;
  progress: number;
  target: number;
  deadlineAt?: string;
}

export interface CompactBriefingStats {
  level: number | null;
  totalXP: number | null;
  streakDays: number | null;
}

export interface CompactBriefingViewModel {
  objective: CompactDailyObjective;
  progress: CompactDailyProgress;
  missions: CompactPriorityMissionItem[];
  totalEligibleMissions: number;
  remainingMissionCount: number;
  stats: CompactBriefingStats;
}

export const MAX_COMPACT_PRIORITY_MISSIONS = 3;

function getTomorrowDateKey(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function getQuestProgressCounts(quest: { objectives?: Array<{ current?: number; target?: number }> }): {
  progress: number;
  target: number;
} {
  const first = quest.objectives?.[0];
  const target = Math.max(1, Number.isFinite(Number(first?.target)) ? Number(first?.target) : 1);
  const progress = Math.max(0, Number.isFinite(Number(first?.current)) ? Number(first?.current) : 0);
  return { progress, target };
}

function sanitizeFiniteNonNegative(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export function buildCompactDailyObjective(params: {
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
  mode?: 'launch_briefing' | 'hourly_checkin';
}): CompactDailyObjective {
  const { quests, tasksSummary, mode = 'launch_briefing' } = params;
  const eyebrow = mode === 'hourly_checkin' ? 'CURRENT FOCUS CHECK' : "TODAY'S OBJECTIVE";

  const topTask = tasksSummary.priorityTasks[0];
  if (topTask) {
    const qualifiers: string[] = [];
    if (topTask.isOverdue) qualifiers.push('Overdue priority');
    else if (topTask.isDueToday) qualifiers.push('Due today');
    else if (topTask.task.priority === 'high') qualifiers.push('High priority');
    else if (topTask.isImportant) qualifiers.push('Important task');

    const category = (topTask.task.category || '').trim();
    const description =
      qualifiers.length > 0 && category
        ? `${category} · ${qualifiers[0]}`
        : qualifiers[0] || (category ? `${category} · Your main priority for today.` : 'Your main priority for today.');

    return {
      eyebrow,
      title: topTask.task.title,
      description,
      isActive: true,
      sourceKind: 'task',
      sourceId: topTask.task.id,
    };
  }

  const activeDaily = quests.activeDaily[0];
  if (activeDaily) {
    return {
      eyebrow,
      title: activeDaily.title,
      description: activeDaily.objectives?.[0]?.label || activeDaily.description || 'Active daily directive.',
      isActive: true,
      sourceKind: 'quest',
      sourceId: activeDaily.id,
    };
  }

  const availableDaily = quests.availableDaily[0];
  if (availableDaily) {
    return {
      eyebrow,
      title: availableDaily.title,
      description: availableDaily.objectives?.[0]?.label || availableDaily.description || 'Ready to activate.',
      isActive: false,
      sourceKind: 'quest',
      sourceId: availableDaily.id,
    };
  }

  const upcomingTask = tasksSummary.upcomingTasks[0];
  if (upcomingTask) {
    return {
      eyebrow,
      title: upcomingTask.task.title,
      description: upcomingTask.task.dueDate
        ? `Upcoming · ${upcomingTask.task.dueDate.slice(0, 10)}`
        : 'Upcoming mission queued for you.',
      isActive: false,
      sourceKind: 'upcoming',
      sourceId: upcomingTask.task.id,
    };
  }

  return {
    eyebrow,
    title: 'All Caught Up',
    description: 'No urgent missions waiting right now. Start a focus session whenever ready.',
    isActive: false,
    sourceKind: 'empty',
    sourceId: null,
  };
}

export function buildCompactDailyProgress(params: {
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
}): CompactDailyProgress {
  const { quests, tasksSummary } = params;
  const completedDaily = quests.completedDaily.length;
  const totalDaily =
    quests.activeDaily.length + quests.availableDaily.length + completedDaily;

  if (totalDaily > 0) {
    return {
      completed: completedDaily,
      total: totalDaily,
      percent: Math.max(0, Math.min(100, Math.round((completedDaily / totalDaily) * 100))),
      label: 'DAILY PROGRESS',
    };
  }

  if (tasksSummary.completedTodayCount !== null) {
    const denom = tasksSummary.completedTodayCount + tasksSummary.totalUnfinished;
    if (denom > 0) {
      return {
        completed: tasksSummary.completedTodayCount,
        total: denom,
        percent: Math.max(
          0,
          Math.min(100, Math.round((tasksSummary.completedTodayCount / denom) * 100))
        ),
        label: 'DAILY PROGRESS',
      };
    }
  }

  return {
    completed: 0,
    total: null,
    percent: 0,
    label: 'DAILY PROGRESS',
  };
}

function resolveTaskSourceModule(task: {
  category?: string;
  topicId?: string;
  subjectCode?: string;
}): string {
  const cat = (task.category || '').trim();
  const catLower = cat.toLowerCase();
  if (task.topicId || task.subjectCode || catLower === 'study' || catLower === 'learning') {
    return 'Study OS';
  }
  if (catLower === 'habit' || catLower === 'habits') {
    return 'Habit OS';
  }
  if (catLower === 'health' || catLower === 'fitness' || catLower === 'wellness') {
    return 'Health OS';
  }
  return cat || 'Task';
}

function resolveDistinctCategory(rawCategory: string | undefined, sourceModuleLabel: string): string | undefined {
  const trimmed = (rawCategory || '').trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const moduleLower = sourceModuleLabel.toLowerCase();
  if (
    lower === moduleLower ||
    (moduleLower === 'study os' && (lower === 'study' || lower === 'learning')) ||
    (moduleLower === 'habit os' && (lower === 'habit' || lower === 'habits')) ||
    (moduleLower === 'health os' && (lower === 'health' || lower === 'fitness' || lower === 'wellness'))
  ) {
    return undefined;
  }
  return trimmed;
}

export function buildCompactPriorityMissions(params: {
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
  todayStr: string;
  excludeObjective?: CompactDailyObjective;
  maxItems?: number;
}): {
  items: CompactPriorityMissionItem[];
  totalEligible: number;
  remainingCount: number;
} {
  const { quests, tasksSummary, todayStr, excludeObjective } = params;
  const maxItems = Math.max(1, Math.min(params.maxItems ?? MAX_COMPACT_PRIORITY_MISSIONS, 3));
  const tomorrowStr = getTomorrowDateKey(todayStr);

  const candidates: CompactPriorityMissionItem[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (candidate: CompactPriorityMissionItem) => {
    if (seenIds.has(candidate.id)) return;
    seenIds.add(candidate.id);
    candidates.push(candidate);
  };

  // 1. Live active/overdue/due-today/high-priority unfinished tasks (no fabricated XP!)
  const activeTaskList = [...tasksSummary.priorityTasks, ...tasksSummary.remainingTasks];
  for (const item of activeTaskList) {
    if (item.task.status === 'completed') continue;
    const dueKey = typeof item.task.dueDate === 'string' ? item.task.dueDate.slice(0, 10) : '';
    const isTomorrow = Boolean(item.isUpcoming && tomorrowStr && dueKey === tomorrowStr);
    const sourceModuleLabel = resolveTaskSourceModule(
      item.task as { category?: string; topicId?: string; subjectCode?: string }
    );
    const categoryLabel = resolveDistinctCategory(item.task.category, sourceModuleLabel);
    const dueLabel = item.isOverdue
      ? 'Overdue'
      : item.isDueToday
        ? 'Due Today'
        : isTomorrow
          ? 'Due Tomorrow'
          : dueKey || undefined;
    const priorityLabel = item.task.priority === 'high' ? 'High Priority' : undefined;
    const subtaskProgressLabel =
      item.subtaskTotal > 0 ? `${item.subtaskDone}/${item.subtaskTotal} subtasks` : undefined;

    const typeParts = [sourceModuleLabel];
    if (categoryLabel) typeParts.push(categoryLabel);
    if (dueLabel) typeParts.push(dueLabel);
    if (priorityLabel) typeParts.push(priorityLabel);
    if (subtaskProgressLabel) typeParts.push(subtaskProgressLabel);

    pushUnique({
      id: `task:${item.task.id}`,
      sourceKind: 'task',
      title: item.task.title,
      typeLabel: typeParts.join(' · '),
      categoryLabel,
      sourceModuleLabel,
      priorityLabel,
      dueLabel,
      subtaskProgressLabel,
      completed: false,
      status: 'active',
      isOverdue: item.isOverdue,
      isDueToday: item.isDueToday,
      isTomorrow,
      isHighPriority: item.task.priority === 'high',
      progress: item.subtaskTotal > 0 ? item.subtaskDone : 0,
      target: item.subtaskTotal > 0 ? item.subtaskTotal : 1,
      deadlineAt: dueKey || undefined,
    });
  }

  // 2. Live daily quests (carrying genuine quest rewardXP only when > 0)
  for (const quest of [...quests.activeDaily, ...quests.availableDaily]) {
    if (quest.status === 'completed') continue;
    const { progress, target } = getQuestProgressCounts(quest);
    pushUnique({
      id: `quest:${quest.id}`,
      sourceKind: 'quest',
      title: quest.title,
      typeLabel: quest.status === 'active' ? 'Quest Center · Active' : 'Quest Center · Daily',
      sourceModuleLabel: 'Quest Center',
      completed: false,
      status: quest.status === 'active' ? 'active' : 'available',
      xpReward: quest.rewardXP > 0 ? quest.rewardXP : undefined,
      progress,
      target,
      deadlineAt: quest.periodKey || undefined,
    });
  }

  // 3. Upcoming tasks only if still helpful after active tasks and daily quests
  for (const item of tasksSummary.upcomingTasks) {
    if (item.task.status === 'completed') continue;
    const dueKey = typeof item.task.dueDate === 'string' ? item.task.dueDate.slice(0, 10) : '';
    const isTomorrow = Boolean(tomorrowStr && dueKey === tomorrowStr);
    const sourceModuleLabel = resolveTaskSourceModule(
      item.task as { category?: string; topicId?: string; subjectCode?: string }
    );
    const categoryLabel = resolveDistinctCategory(item.task.category, sourceModuleLabel);
    const dueLabel = isTomorrow ? 'Due Tomorrow' : dueKey || 'Upcoming';
    const priorityLabel = item.task.priority === 'high' ? 'High Priority' : undefined;
    const subtaskProgressLabel =
      item.subtaskTotal > 0 ? `${item.subtaskDone}/${item.subtaskTotal} subtasks` : undefined;

    const typeParts = [sourceModuleLabel];
    if (categoryLabel) typeParts.push(categoryLabel);
    typeParts.push(dueLabel);
    if (priorityLabel) typeParts.push(priorityLabel);
    if (subtaskProgressLabel) typeParts.push(subtaskProgressLabel);

    pushUnique({
      id: `task:${item.task.id}`,
      sourceKind: 'task',
      title: item.task.title,
      typeLabel: typeParts.join(' · '),
      categoryLabel,
      sourceModuleLabel,
      priorityLabel,
      dueLabel,
      subtaskProgressLabel,
      completed: false,
      status: 'active',
      isTomorrow,
      isHighPriority: item.task.priority === 'high',
      progress: item.subtaskTotal > 0 ? item.subtaskDone : 0,
      target: item.subtaskTotal > 0 ? item.subtaskTotal : 1,
      deadlineAt: dueKey || undefined,
    });
  }

  // Avoid duplicating the exact item promoted to TODAY'S OBJECTIVE when other missions exist
  const excludedKey =
    excludeObjective?.sourceId &&
    (excludeObjective.sourceKind === 'task' || excludeObjective.sourceKind === 'upcoming'
      ? `task:${excludeObjective.sourceId}`
      : excludeObjective.sourceKind === 'quest'
        ? `quest:${excludeObjective.sourceId}`
        : null);

  const filtered =
    excludedKey && candidates.length > 1
      ? candidates.filter((c) => c.id !== excludedKey)
      : candidates;

  const items = filtered.slice(0, maxItems);
  const remainingCount = Math.max(0, filtered.length - items.length);

  return {
    items,
    totalEligible: filtered.length,
    remainingCount,
  };
}

export function buildCompactBriefingViewModel(params: {
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
  todayStr: string;
  mode?: 'launch_briefing' | 'hourly_checkin';
  stats: {
    level?: number | null;
    totalXP?: number | null;
    streakDays?: number | null;
  };
}): CompactBriefingViewModel {
  const objective = buildCompactDailyObjective({
    quests: params.quests,
    tasksSummary: params.tasksSummary,
    mode: params.mode,
  });
  const progress = buildCompactDailyProgress({
    quests: params.quests,
    tasksSummary: params.tasksSummary,
  });
  const missionBundle = buildCompactPriorityMissions({
    quests: params.quests,
    tasksSummary: params.tasksSummary,
    todayStr: params.todayStr,
    excludeObjective: objective,
    maxItems: MAX_COMPACT_PRIORITY_MISSIONS,
  });

  return {
    objective,
    progress,
    missions: missionBundle.items,
    totalEligibleMissions: missionBundle.totalEligible,
    remainingMissionCount: missionBundle.remainingCount,
    stats: {
      level: sanitizeFiniteNonNegative(params.stats.level),
      totalXP: sanitizeFiniteNonNegative(params.stats.totalXP),
      streakDays: sanitizeFiniteNonNegative(params.stats.streakDays),
    },
  };
}
