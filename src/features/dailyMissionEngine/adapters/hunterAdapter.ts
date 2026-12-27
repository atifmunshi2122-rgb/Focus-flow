import type { SystemQuest } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { DailyMission } from '../types/mission.types.ts';

/**
 * Adapts existing Hunter System / SystemPopupStore quests & optional Boss objective
 * without creating duplicate quests or fabricating XP/Coin rewards.
 */
export function adaptHunterToMissions(params: {
  userId: string;
  todayStr: string;
  quests: readonly SystemQuest[];
  bossObjective?: {
    id: string;
    title: string;
    currentHp: number;
    maxHp: number;
    rewardNote?: string;
  } | null;
  gameModeEnabled?: boolean;
}): DailyMission[] {
  const { userId, todayStr, quests, bossObjective, gameModeEnabled = true } = params;
  const out: DailyMission[] = [];
  const targetTab = gameModeEnabled ? 'hunter_system' : 'gamification';

  for (const q of Array.isArray(quests) ? quests : []) {
    if (!q || q.status === 'expired') continue;
    // Only include daily quests for today (or undated) and active/available weekly quests
    if (q.cadence === 'daily' && q.periodKey && q.periodKey !== todayStr) continue;

    const firstObj = q.objectives?.[0];
    const target = Math.max(1, Number(firstObj?.target) || 1);
    const current = Math.max(0, Number(firstObj?.current) || 0);
    const isCompleted = q.status === 'completed' || current >= target;
    const isDaily = q.cadence === 'daily';
    const isAvailable = q.status === 'available';

    out.push({
      missionId: `hunter_quest:${q.id}`,
      sourceType: 'hunter_quest',
      sourceId: q.id,
      sourceSubId: q.periodKey || null,
      userId,
      title: q.title,
      description: firstObj?.label || q.description || `${q.cadence} quest`,
      category: 'hunter',
      priority: isDaily ? 'P1' : 'P5',
      priorityRank: isDaily ? 1 : 5,
      importanceScore: isDaily ? 16 : 8,
      status: isCompleted ? 'completed' : q.status === 'active' ? 'in_progress' : 'pending',
      scheduledDate: isDaily ? todayStr : q.periodKey || null,
      dueDate: isDaily ? todayStr : null,
      isOverdue: false,
      isDueToday: isDaily && !isCompleted,
      isImportant: isDaily,
      estimatedMinutes: null,
      progress: {
        current: Math.min(current, target),
        target,
        percent: isCompleted ? 100 : Math.min(100, Math.round((current / target) * 100)),
      },
      completionAction: {
        kind: isAvailable ? 'accept_hunter_quest' : 'open_source',
        sourceId: q.id,
        canQuickComplete: isAvailable && !isCompleted,
        label: isCompleted ? 'Completed' : isAvailable ? 'Accept Quest' : 'Track in Hunter',
      },
      navigationTarget: {
        tab: targetTab,
        questId: q.id,
      },
      rewardReference:
        q.rewardXP > 0
          ? {
              xp: q.rewardXP,
              label: `+${q.rewardXP} XP`,
              verifiedByServer: true,
            }
          : null,
      completedAt: isCompleted ? q.completedAt || q.createdAt || null : null,
      createdAt: q.createdAt,
      updatedAt: q.completedAt || q.acceptedAt || q.createdAt,
      tags: ['hunter', q.cadence, isAvailable ? 'available' : q.status],
    });
  }

  if (bossObjective && bossObjective.maxHp > 0 && bossObjective.currentHp > 0) {
    const dealt = Math.max(0, bossObjective.maxHp - bossObjective.currentHp);
    out.push({
      missionId: `hunter_quest:boss:${bossObjective.id}`,
      sourceType: 'hunter_quest',
      sourceId: bossObjective.id,
      sourceSubId: 'boss',
      userId,
      title: `Boss Directive: ${bossObjective.title}`,
      description: `${bossObjective.currentHp} / ${bossObjective.maxHp} HP remaining${bossObjective.rewardNote ? ` · ${bossObjective.rewardNote}` : ''}`,
      category: 'hunter',
      priority: 'P5',
      priorityRank: 5,
      importanceScore: 14,
      status: 'in_progress',
      scheduledDate: todayStr,
      dueDate: null,
      isOverdue: false,
      isDueToday: false,
      isImportant: false,
      estimatedMinutes: 25,
      progress: {
        current: dealt,
        target: bossObjective.maxHp,
        percent: Math.round((dealt / bossObjective.maxHp) * 100),
        unit: 'DMG',
      },
      completionAction: {
        kind: 'open_source',
        sourceId: bossObjective.id,
        sourceSubId: 'boss',
        canQuickComplete: false,
        label: 'View Boss',
      },
      navigationTarget: {
        tab: targetTab,
        subTab: 'boss',
      },
      rewardReference: null,
      completedAt: null,
      createdAt: `${todayStr}T00:00:00.000Z`,
      updatedAt: `${todayStr}T00:00:00.000Z`,
      tags: ['hunter', 'boss'],
    });
  }

  return out;
}
