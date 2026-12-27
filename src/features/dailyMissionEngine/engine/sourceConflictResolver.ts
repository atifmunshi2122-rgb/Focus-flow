/**
 * FocusFlow Life OS — Authoritative Source Conflict Resolution
 *
 * Whenever a derived mission diverges from its source module (e.g., completed on another
 * device, deleted after generation, rescheduled outside the board, or quest finished in
 * Hunter System), the ORIGINAL MODULE ALWAYS WINS. Derived cache is updated/invalidated
 * without ever silently mutating the source record.
 */

import type { Habit, Task } from '../../../types/index.ts';
import type {
  StudyGoal,
  StudyPlanTask,
  StudyRevision,
  StudyTopic,
} from '../../../types/study.ts';
import type { SystemQuest } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { MissionLifecycleState } from './missionStateMachine.ts';

export type ConflictResolutionOutcome =
  | 'in_sync'
  | 'resolved_to_completed'
  | 'removed_deleted_source'
  | 'rescheduled_from_source'
  | 'progress_updated_from_source'
  | 'reverted_from_source';

export interface SourceConflictResolution {
  missionId: string;
  sourceType: DailyMission['sourceType'];
  sourceId: string;
  outcome: ConflictResolutionOutcome;
  nextLifecycleState: MissionLifecycleState | null; // null when source was deleted/archived
  updatedDueDate: string | null;
  invalidateCache: boolean;
  sourceMutated: false;
  resolutionNote: string;
}

export type AuthoritativeSourceRecord =
  | { kind: 'task'; record: Task | null | undefined }
  | { kind: 'habit'; record: Habit | null | undefined; dateStr: string }
  | { kind: 'study_topic'; record: StudyTopic | null | undefined; stage?: 'theory' | 'practice' | 'pyq' }
  | { kind: 'study_revision'; record: StudyRevision | null | undefined; todayStr: string }
  | { kind: 'study_plan_task'; record: StudyPlanTask | null | undefined }
  | { kind: 'study_goal'; record: StudyGoal | null | undefined }
  | { kind: 'hunter_quest'; record: SystemQuest | null | undefined }
  | { kind: 'none'; record: null | undefined };

export function reconcileMissionWithAuthoritativeSource(
  derivedMission: DailyMission,
  source: AuthoritativeSourceRecord
): SourceConflictResolution {
  const base = {
    missionId: derivedMission.missionId,
    sourceType: derivedMission.sourceType,
    sourceId: derivedMission.sourceId,
    sourceMutated: false as const,
  };

  if (source.kind === 'none' || !source.record) {
    return {
      ...base,
      outcome: 'removed_deleted_source',
      nextLifecycleState: null,
      updatedDueDate: derivedMission.dueDate,
      invalidateCache: true,
      resolutionNote: 'Source record no longer exists; derived mission removed without writing source.',
    };
  }

  switch (source.kind) {
    case 'task': {
      const t = source.record;
      if (t.deletedAt) {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: t.dueDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Task was deleted in Task OS; removed from mission board.',
        };
      }
      if (t.status === 'completed' && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: t.dueDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Task already completed in Task OS (or another device); synced mission to completed.',
        };
      }
      if (t.status !== 'completed' && derivedMission.status === 'completed') {
        return {
          ...base,
          outcome: 'reverted_from_source',
          nextLifecycleState: t.status === 'in_progress' ? 'in_progress' : 'available',
          updatedDueDate: t.dueDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Task was reopened in Task OS; reverted derived mission.',
        };
      }
      if ((t.dueDate ?? null) !== derivedMission.dueDate) {
        return {
          ...base,
          outcome: 'rescheduled_from_source',
          nextLifecycleState: t.status === 'completed' ? 'completed' : 'available',
          updatedDueDate: t.dueDate ?? null,
          invalidateCache: true,
          resolutionNote: `Task due date updated outside Mission Board (${derivedMission.dueDate || 'none'} -> ${t.dueDate || 'none'}).`,
        };
      }
      break;
    }

    case 'habit': {
      const h = source.record;
      if (h.deletedAt || h.archived) {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Habit was archived or deleted; removed from mission board.',
        };
      }
      const checkedIn = Array.isArray(h.completedDates) && h.completedDates.includes(source.dateStr);
      if (checkedIn && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Habit already checked in on another device; synced to completed.',
        };
      }
      if (!checkedIn && derivedMission.status === 'completed') {
        return {
          ...base,
          outcome: 'reverted_from_source',
          nextLifecycleState: 'available',
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Habit check-in removed in Habit OS; reverted derived mission.',
        };
      }
      break;
    }

    case 'study_topic': {
      const topic = source.record;
      if (topic.deletedAt) {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Study topic deleted in Study OS; removed from mission board.',
        };
      }
      const stageDone = source.stage
        ? Boolean(topic[source.stage])
        : Boolean(topic.theory && topic.practice && topic.pyq);
      if (stageDone && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Study topic stage completed in Study OS; synced to completed.',
        };
      }
      break;
    }

    case 'study_revision': {
      const rev = source.record;
      if (rev.deletedAt) {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Revision deleted in Study OS; removed from mission board.',
        };
      }
      const revDate = rev.nextRevisionAt ? rev.nextRevisionAt.slice(0, 10) : null;
      if (rev.status === 'mastered' && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: revDate,
          invalidateCache: true,
          resolutionNote: 'Revision mastered in Study OS; synced to completed.',
        };
      }
      if (revDate && revDate !== derivedMission.dueDate) {
        return {
          ...base,
          outcome: 'rescheduled_from_source',
          nextLifecycleState: revDate > source.todayStr ? 'deferred' : 'available',
          updatedDueDate: revDate,
          invalidateCache: true,
          resolutionNote: `Revision rescheduled outside Mission Board (${derivedMission.dueDate || 'none'} -> ${revDate}).`,
        };
      }
      break;
    }

    case 'study_plan_task': {
      const pt = source.record;
      if (pt.deletedAt) {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Study plan task deleted; removed from mission board.',
        };
      }
      if (pt.status === 'completed' && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: pt.scheduledDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Study plan task completed in Study OS; synced to completed.',
        };
      }
      if ((pt.scheduledDate ?? null) !== derivedMission.dueDate) {
        return {
          ...base,
          outcome: 'rescheduled_from_source',
          nextLifecycleState: pt.status === 'completed' ? 'completed' : 'available',
          updatedDueDate: pt.scheduledDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Study plan task rescheduled outside Mission Board.',
        };
      }
      break;
    }

    case 'study_goal': {
      const g = source.record;
      if (g.deletedAt || g.status === 'cancelled') {
        return {
          ...base,
          outcome: 'removed_deleted_source',
          nextLifecycleState: null,
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Study goal deleted or cancelled; removed from mission board.',
        };
      }
      if (g.status === 'completed' && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: g.endDate ?? null,
          invalidateCache: true,
          resolutionNote: 'Study goal completed in Study OS; synced to completed.',
        };
      }
      if (g.currentValue !== derivedMission.progress.current) {
        return {
          ...base,
          outcome: 'progress_updated_from_source',
          nextLifecycleState: g.currentValue > 0 ? 'partially_completed' : 'available',
          updatedDueDate: g.endDate ?? null,
          invalidateCache: true,
          resolutionNote: `Study goal progress updated in Study OS (${derivedMission.progress.current} -> ${g.currentValue}).`,
        };
      }
      break;
    }

    case 'hunter_quest': {
      const q = source.record;
      if (q.status === 'completed' && derivedMission.status !== 'completed') {
        return {
          ...base,
          outcome: 'resolved_to_completed',
          nextLifecycleState: 'completed',
          updatedDueDate: derivedMission.dueDate,
          invalidateCache: true,
          resolutionNote: 'Quest already completed in Hunter System; synced to completed.',
        };
      }
      break;
    }
  }

  return {
    ...base,
    outcome: 'in_sync',
    nextLifecycleState: derivedMission.status === 'completed' ? 'completed' : 'available',
    updatedDueDate: derivedMission.dueDate,
    invalidateCache: false,
    resolutionNote: 'Derived mission matches authoritative source state.',
  };
}
