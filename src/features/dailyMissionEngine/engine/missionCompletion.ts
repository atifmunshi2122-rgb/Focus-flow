import type { DailyMission } from '../types/mission.types.ts';
import type { RevisionDifficulty } from '../../../types/study.ts';

export interface MissionCompletionResult {
  status: 'completed' | 'duplicate' | 'delegated' | 'failed';
  message: string;
  sourceType: DailyMission['sourceType'];
  sourceId: string;
  xpHint?: number;
  error?: string;
}

export interface MissionCompletionDeps {
  completeTask: (taskId: string, mission: DailyMission) => Promise<void>;
  completeStudyTopicStage: (
    topicId: string,
    stage: 'theory' | 'practice' | 'pyq',
    mission: DailyMission
  ) => Promise<void>;
  recordStudyRecall: (
    revisionId: string,
    difficulty: RevisionDifficulty,
    mission: DailyMission
  ) => Promise<void>;
  completeStudyPlanTask: (planTaskId: string, mission: DailyMission) => Promise<void>;
  advanceStudyGoal: (goalId: string, mission: DailyMission) => Promise<void>;
  acceptHunterQuest: (questId: string, mission: DailyMission) => Promise<void>;
  toggleHabitForDate: (habitId: string, dateStr: string, mission: DailyMission) => Promise<void>;
  completeUserObjective: (objectiveId: string, dateStr: string, mission: DailyMission) => Promise<void>;
}

/**
 * Tracks in-flight and already-succeeded mission completion keys to enforce strict
 * idempotency across rapid double-clicks and retries (never awards XP twice).
 */
export class MissionCompletionCoordinator {
  private readonly inFlight = new Set<string>();
  private readonly succeeded = new Set<string>();

  public buildIdempotencyKey(mission: DailyMission): string {
    const action = mission.completionAction;
    return `${mission.userId}|${mission.missionId}|${action.kind}|${action.dateStr ?? ''}|${action.stage ?? ''}`;
  }

  public isInFlight(mission: DailyMission): boolean {
    return this.inFlight.has(this.buildIdempotencyKey(mission));
  }

  public resetForTests(): void {
    this.inFlight.clear();
    this.succeeded.clear();
  }

  /**
   * Executes completion strictly through the authoritative source module callback.
   * - Never marks a mission complete purely in UI.
   * - Returns `duplicate` if an identical completion is already in flight or succeeded.
   * - Releases the in-flight lock on failure so safe retry always works.
   */
  public async execute(
    mission: DailyMission,
    deps: MissionCompletionDeps,
    options?: { difficulty?: RevisionDifficulty }
  ): Promise<MissionCompletionResult> {
    if (mission.status === 'completed') {
      return {
        status: 'duplicate',
        message: 'Mission is already completed.',
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
      };
    }

    const action = mission.completionAction;
    if (!action.canQuickComplete || action.kind === 'open_source') {
      return {
        status: 'delegated',
        message: 'Open source module to complete this objective.',
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
      };
    }

    const key = this.buildIdempotencyKey(mission);
    if (this.inFlight.has(key) || this.succeeded.has(key)) {
      return {
        status: 'duplicate',
        message: 'Completion already processed for this mission.',
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
      };
    }

    this.inFlight.add(key);
    try {
      switch (action.kind) {
        case 'complete_task':
          await deps.completeTask(action.sourceId, mission);
          break;
        case 'complete_study_topic_stage':
          if (!action.stage) {
            throw new Error('Missing study topic stage reference.');
          }
          await deps.completeStudyTopicStage(action.sourceId, action.stage, mission);
          break;
        case 'record_study_recall':
          await deps.recordStudyRecall(
            action.sourceId,
            options?.difficulty ?? 'medium',
            mission
          );
          break;
        case 'complete_study_plan_task':
          await deps.completeStudyPlanTask(action.sourceId, mission);
          break;
        case 'advance_study_goal':
          await deps.advanceStudyGoal(action.sourceId, mission);
          break;
        case 'accept_hunter_quest':
          await deps.acceptHunterQuest(action.sourceId, mission);
          break;
        case 'toggle_habit':
          if (!action.dateStr) {
            throw new Error('Missing habit date reference.');
          }
          await deps.toggleHabitForDate(action.sourceId, action.dateStr, mission);
          break;
        case 'complete_user_objective':
          if (!action.dateStr) {
            throw new Error('Missing objective date reference.');
          }
          await deps.completeUserObjective(action.sourceId, action.dateStr, mission);
          break;
        default:
          return {
            status: 'delegated',
            message: 'Open source module to complete this objective.',
            sourceType: mission.sourceType,
            sourceId: mission.sourceId,
          };
      }

      this.succeeded.add(key);
      return {
        status: 'completed',
        message: action.kind === 'accept_hunter_quest' ? 'Quest accepted.' : 'Mission updated.',
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
      };
    } catch (err) {
      return {
        status: 'failed',
        message: 'Could not save completion. Please retry.',
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      this.inFlight.delete(key);
    }
  }
}

export const missionCompletionCoordinator = new MissionCompletionCoordinator();
