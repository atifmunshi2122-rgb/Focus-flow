import { useMemo } from 'react';
import type { DailyMissionBoardSnapshot, MissionCategoryId } from '../types/mission.types.ts';
import { MISSION_CATEGORY_ORDER } from '../types/mission.types.ts';

/**
 * Lightweight derived progress selector preventing full-board recalculation across components.
 */
export function useMissionProgress(board: DailyMissionBoardSnapshot | null) {
  return useMemo(() => {
    if (!board) {
      return {
        totalEligible: 0,
        completed: 0,
        remaining: 0,
        overdue: 0,
        completionRate: 0,
        estimatedWorkloadMinutes: 0,
        remainingWorkloadMinutes: 0,
        categories: [] as Array<{
          category: MissionCategoryId;
          label: string;
          total: number;
          completed: number;
          pending: number;
          overdue: number;
          percent: number;
          estimatedMinutesRemaining: number;
        }>,
      };
    }

    const p = board.progress;
    return {
      totalEligible: p.totalEligible,
      completed: p.completed,
      remaining: p.remaining,
      overdue: p.overdue,
      completionRate: p.completionRate,
      estimatedWorkloadMinutes: p.estimatedWorkloadMinutes,
      remainingWorkloadMinutes: p.remainingWorkloadMinutes,
      categories: MISSION_CATEGORY_ORDER.map((cat) => p.byCategory[cat]),
    };
  }, [board]);
}
