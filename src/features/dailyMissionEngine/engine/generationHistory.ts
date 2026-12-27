/**
 * FocusFlow Life OS — Minimal Mission Generation History Diagnostics
 *
 * Stores strictly compact metadata (generation date, sourceRef, reason codes,
 * scheduling decision, deferred reason) with ZERO copies of personal content,
 * task titles, descriptions, or health notes.
 */

import type { DailyMission } from '../types/mission.types.ts';
import type { LifeOSMissionBoardSnapshot } from './missionGenerator.ts';

export type SchedulingDecisionCode =
  | 'placed_slot'
  | 'unscheduled_queue'
  | 'deferred'
  | 'skipped'
  | 'hidden'
  | 'completed'
  | 'blocked';

export interface MissionGenerationDiagnostic {
  generationDate: string; // YYYY-MM-DD
  sourceRef: string; // `${sourceType}:${sourceId}` (no personal text!)
  inclusionReason: string;
  priorityReason: string;
  exclusionReason: string | null;
  schedulingDecision: SchedulingDecisionCode;
  deferredReason: string | null;
}

export const MAX_GENERATION_DIAGNOSTICS = 300;

function decideSchedulingCode(mission: DailyMission, todayStr: string): SchedulingDecisionCode {
  if (mission.status === 'completed') return 'completed';
  if (mission.skippedForDate === todayStr) return 'skipped';
  if (mission.hiddenForDate === todayStr) return 'hidden';
  if (mission.dependencyStatus === 'locked') return 'blocked';
  if (mission.deferredReason || (mission.postponedUntilDate && mission.postponedUntilDate > todayStr)) {
    return 'deferred';
  }
  if (mission.scheduledStartMinute !== null && mission.scheduledStartMinute !== undefined) {
    return 'placed_slot';
  }
  return 'unscheduled_queue';
}

export function buildMissionGenerationDiagnostics(
  board: Pick<LifeOSMissionBoardSnapshot, 'dateStr' | 'missions' | 'suppressedMissions'>
): MissionGenerationDiagnostic[] {
  const out: MissionGenerationDiagnostic[] = [];

  for (const m of board.missions) {
    out.push({
      generationDate: board.dateStr,
      sourceRef: `${m.sourceType}:${m.sourceId}`,
      inclusionReason: m.explainability?.primaryReasonCode ?? 'eligible',
      priorityReason: `${m.priority}:rank_${m.priorityRank}${m.userPriorityOverride ? ':override' : ''}`,
      exclusionReason: m.isRestDayProtected ? 'rest_day_protected' : null,
      schedulingDecision: decideSchedulingCode(m, board.dateStr),
      deferredReason: m.deferredReason ?? null,
    });
  }

  for (const s of board.suppressedMissions) {
    out.push({
      generationDate: board.dateStr,
      sourceRef: `${s.sourceType}:${s.sourceId}`,
      inclusionReason: s.explainability?.primaryReasonCode ?? 'eligible',
      priorityReason: `${s.priority}:rank_${s.priorityRank}`,
      exclusionReason:
        s.skippedForDate === board.dateStr
          ? 'skipped_by_user'
          : s.hiddenForDate === board.dateStr
            ? 'hidden_by_user'
            : 'postponed_by_user',
      schedulingDecision: s.skippedForDate === board.dateStr ? 'skipped' : 'hidden',
      deferredReason: s.postponedUntilDate ?? null,
    });
  }

  return out.slice(0, MAX_GENERATION_DIAGNOSTICS);
}

export function appendGenerationDiagnosticsBounded(
  existing: readonly MissionGenerationDiagnostic[],
  incoming: readonly MissionGenerationDiagnostic[],
  maxEntries: number = MAX_GENERATION_DIAGNOSTICS
): MissionGenerationDiagnostic[] {
  const byKey = new Map<string, MissionGenerationDiagnostic>();
  for (const item of [...incoming, ...existing]) {
    const key = `${item.generationDate}|${item.sourceRef}`;
    if (!byKey.has(key)) byKey.set(key, item);
  }
  return Array.from(byKey.values()).slice(0, Math.max(10, maxEntries));
}
