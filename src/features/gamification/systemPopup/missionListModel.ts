/**
 * FocusFlow — System Command Center Mission List Model
 *
 * Pure projection layer shaping existing SystemQuest records into scannable
 * List View rows. Never mutates source arrays, never invents rewards or deadlines,
 * and never performs Firestore reads/writes.
 */

import type { SystemQuest } from './systemPopupStore.ts';

export type MissionFilter = 'all' | 'active' | 'new' | 'completed';

export type MissionCategory =
  | 'tasks'
  | 'study'
  | 'focus'
  | 'habits'
  | 'finance'
  | 'health'
  | 'general';

export interface MissionRow {
  id: string;
  title: string;
  description: string;
  cadence: SystemQuest['cadence'];
  category: MissionCategory;
  status: 'new' | 'active' | 'completed' | 'claimed' | 'expired' | 'dismissed';
  progress: number;
  target: number;
  objectiveLabel: string;
  xpReward?: number;
  coinReward?: number;
  priorityOrder: number;
  deadlineAt?: string;
  selfReported?: boolean;
}

export function inferMissionCategory(quest: Pick<SystemQuest, 'id' | 'title' | 'description'>): MissionCategory {
  const hay = `${quest.id} ${quest.title} ${quest.description}`.toLowerCase();
  if (hay.includes('focus') || hay.includes('pomodoro') || hay.includes('calibration')) return 'focus';
  if (hay.includes('study') || hay.includes('topic') || hay.includes('curriculum') || hay.includes('knowledge')) return 'study';
  if (hay.includes('habit') || hay.includes('streak')) return 'habits';
  if (hay.includes('finance') || hay.includes('ledger') || hay.includes('budget')) return 'finance';
  if (hay.includes('health') || hay.includes('workout') || hay.includes('sleep')) return 'health';
  if (hay.includes('task') || hay.includes('execution') || hay.includes('sprint')) return 'tasks';
  return 'general';
}

export function getMissionProgressPercent(
  mission: Pick<MissionRow, 'progress' | 'target'>
): number {
  if (!Number.isFinite(mission.target) || mission.target <= 0) return 0;
  const progress = Number.isFinite(mission.progress) ? mission.progress : 0;
  return Math.max(0, Math.min(100, Math.round((progress / mission.target) * 100)));
}

export function mapSystemQuestToMissionRow(quest: SystemQuest): MissionRow {
  const obj = quest.objectives?.[0];
  const progress = obj?.current ?? 0;
  const target = Math.max(1, obj?.target ?? 1);
  const status: MissionRow['status'] =
    quest.status === 'available'
      ? 'new'
      : quest.status === 'active'
        ? 'active'
        : quest.status === 'completed'
          ? 'completed'
          : 'expired';

  const priorityOrder =
    quest.cadence === 'daily'
      ? status === 'active'
        ? 10
        : status === 'new'
          ? 20
          : 50
      : quest.cadence === 'weekly'
        ? status === 'active'
          ? 30
          : 40
        : 35;

  return {
    id: quest.id,
    title: quest.title,
    description: quest.description,
    cadence: quest.cadence,
    category: inferMissionCategory(quest),
    status,
    progress,
    target,
    objectiveLabel: obj?.label || 'Objective',
    xpReward: quest.rewardXP > 0 ? quest.rewardXP : undefined,
    // Intentionally leave coinReward undefined for local SystemQuest rows:
    // Universal Coins are granted strictly by authoritative server events
    // (server/unifiedRpgServerService.ts) and never fabricated client-side.
    priorityOrder,
    deadlineAt: quest.periodKey || undefined,
    selfReported: quest.selfReported,
  };
}

/**
 * Immutably filters and stably sorts MissionRow items for the List View.
 */
export function filterAndSortMissions(
  missions: readonly MissionRow[],
  filter: MissionFilter,
  category?: string
): MissionRow[] {
  const safeCat = (category || 'all').toLowerCase();
  return [...missions]
    .filter((mission) => {
      const statusMatches =
        filter === 'all' ||
        (filter === 'active' && mission.status === 'active') ||
        (filter === 'new' && mission.status === 'new') ||
        (filter === 'completed' && (mission.status === 'completed' || mission.status === 'claimed'));
      const categoryMatches = safeCat === 'all' || mission.category === safeCat;
      return statusMatches && categoryMatches;
    })
    .sort((a, b) => {
      if (a.priorityOrder !== b.priorityOrder) return a.priorityOrder - b.priorityOrder;
      return a.title.localeCompare(b.title);
    });
}
