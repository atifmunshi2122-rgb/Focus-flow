/**
 * FocusFlow — Event-Driven Mission Recalculation & Queue Synchronization
 *
 * Selective queue invalidation, idempotent & revision-ordered event handling,
 * bulk update coalescing, bounded retry / dead-letter recovery, and idempotent
 * periodic reconciliation built on top of the existing Sequential Rotation Engine.
 */

import {
  ROTATION_OS_ORDER,
  type RotationOsId,
  type RotationQueueSnapshot,
  type RotationSourceDataset,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  buildAllRotationQueues,
  buildMissionRewardIdempotencyKey,
  buildOrderedHabitQueue,
  buildOrderedHealthQueue,
  buildOrderedStudyQueue,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  resolveSequentialRotation,
  verifyRotationPointerInSources,
} from './sequentialRotation.ts';
import { invalidateMissionBoardCache } from '../services/missionCache.ts';

export type SourceOsEventType =
  | 'task_created'
  | 'task_completed'
  | 'task_reopened'
  | 'task_reordered'
  | 'schedule_modified'
  | 'task_paused'
  | 'task_resumed'
  | 'task_archived'
  | 'task_deleted'
  | 'os_toggled'
  | 'goal_or_prereq_changed';

export interface SourceOsChangeEvent {
  eventId: string;
  eventType: SourceOsEventType;
  sourceOs: RotationOsId;
  sourceRecordId: string;
  occurrenceKey?: string;
  canonicalKey?: string;
  /** Monotonic revision number or epoch ms for out-of-order protection. */
  sourceRevision: number;
  emittedAtIso: string;
}

export interface EventProcessingOutcome {
  eventId: string;
  status:
    | 'processed'
    | 'duplicate_ignored'
    | 'stale_out_of_order'
    | 'failed_scheduled_retry'
    | 'dead_lettered';
  rebuiltOsQueues: RotationOsId[];
  globalRotationRevalidated: boolean;
  rewardIdempotencyKeys: string[];
  error?: string;
}

export interface FailedEventRetryEntry {
  event: SourceOsChangeEvent;
  attempts: number;
  nextRetryAtMs: number;
  lastError: string;
}

export interface PeriodicReconciliationReport {
  checkedAtIso: string;
  missingSourceEventsDetected: number;
  completionMismatches: string[];
  staleActiveAssignment: boolean;
  cursorInconsistencyFixed: boolean;
  duplicateKeysDetected: number;
  actionsTaken: string[];
}

export class EventDrivenQueueSynchronizer {
  private readonly processedEventIds = new Set<string>();
  private readonly lastRevisionBySourceKey = new Map<string, number>();
  private readonly grantedRewardKeys = new Set<string>();
  private readonly pendingBatch: SourceOsChangeEvent[] = [];
  private readonly retryQueue = new Map<string, FailedEventRetryEntry>();
  private readonly deadLetterQueue: FailedEventRetryEntry[] = [];
  private cachedQueues: RotationQueueSnapshot | null = null;
  private cacheInvalidated = false;
  private rebuildCounts: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };

  constructor(
    private readonly opts: {
      maxRetries?: number;
      baseBackoffMs?: number;
    } = {}
  ) {}

  getRebuildCounts(): Record<RotationOsId, number> {
    return { ...this.rebuildCounts };
  }

  isCacheInvalidated(): boolean {
    return this.cacheInvalidated;
  }

  getCachedQueues(): RotationQueueSnapshot | null {
    return this.cachedQueues;
  }

  getRetryQueue(): FailedEventRetryEntry[] {
    return Array.from(this.retryQueue.values());
  }

  getDeadLetterQueue(): FailedEventRetryEntry[] {
    return [...this.deadLetterQueue];
  }

  getGrantedRewardKeys(): string[] {
    return Array.from(this.grantedRewardKeys);
  }

  /**
   * Rebuilds ONLY the affected OS queue(s), leaving unaffected OS queues untouched.
   */
  private rebuildAffectedQueues(
    affectedOs: ReadonlySet<RotationOsId>,
    sources: RotationSourceDataset,
    completedOccurrences: Readonly<Record<string, string>>
  ): RotationOsId[] {
    if (!this.cachedQueues) {
      this.cachedQueues = buildAllRotationQueues(sources, completedOccurrences);
      this.rebuildCounts.study += 1;
      this.rebuildCounts.habit += 1;
      this.rebuildCounts.health += 1;
      this.cacheInvalidated = false;
      return [...ROTATION_OS_ORDER];
    }

    const rebuilt: RotationOsId[] = [];
    const next: RotationQueueSnapshot = { ...this.cachedQueues, counts: { ...this.cachedQueues.counts } };

    if (affectedOs.has('study')) {
      next.study = buildOrderedStudyQueue({
        userId: sources.userId,
        todayStr: sources.todayStr,
        timezone: sources.timezone,
        subjects: sources.studySubjects,
        topics: sources.studyTopics,
        planTasks: sources.studyPlanTasks,
        revisions: sources.studyRevisions,
        completedOccurrences,
      });
      next.counts.study = next.study.length;
      this.rebuildCounts.study += 1;
      rebuilt.push('study');
    }
    if (affectedOs.has('habit')) {
      next.habit = buildOrderedHabitQueue({
        userId: sources.userId,
        todayStr: sources.todayStr,
        timezone: sources.timezone,
        habits: sources.habits,
        completedOccurrences,
      });
      next.counts.habit = next.habit.length;
      this.rebuildCounts.habit += 1;
      rebuilt.push('habit');
    }
    if (affectedOs.has('health')) {
      next.health = buildOrderedHealthQueue({
        userId: sources.userId,
        todayStr: sources.todayStr,
        objectives: sources.healthObjectives,
        completedOccurrences,
      });
      next.counts.health = next.health.length;
      this.rebuildCounts.health += 1;
      rebuilt.push('health');
    }

    this.cachedQueues = next;
    this.cacheInvalidated = false;
    return rebuilt;
  }

  /**
   * Processes a single source event with idempotency, monotonic revision ordering,
   * selective queue invalidation, and reward-replay protection.
   */
  processEvent(params: {
    event: SourceOsChangeEvent;
    currentState: SequentialRotationState | null | undefined;
    sources: RotationSourceDataset;
    simulateProcessorError?: boolean;
    nowMs?: number;
  }): {
    outcome: EventProcessingOutcome;
    state: SequentialRotationState;
    activeMissionId: string | null;
  } {
    const { event, sources } = params;
    const nowMs = params.nowMs ?? Date.now();
    const baseState = params.currentState
      ? params.currentState
      : createInitialRotationState(sources.userId, sources.todayStr, sources.nowIso);

    if (this.processedEventIds.has(event.eventId)) {
      return {
        outcome: {
          eventId: event.eventId,
          status: 'duplicate_ignored',
          rebuiltOsQueues: [],
          globalRotationRevalidated: false,
          rewardIdempotencyKeys: [],
        },
        state: baseState,
        activeMissionId: baseState.activePointer?.missionId ?? null,
      };
    }

    const revKey = `${event.sourceOs}:${event.sourceRecordId}`;
    const prevRev = this.lastRevisionBySourceKey.get(revKey);
    if (typeof prevRev === 'number' && event.sourceRevision <= prevRev) {
      return {
        outcome: {
          eventId: event.eventId,
          status: 'stale_out_of_order',
          rebuiltOsQueues: [],
          globalRotationRevalidated: false,
          rewardIdempotencyKeys: [],
        },
        state: baseState,
        activeMissionId: baseState.activePointer?.missionId ?? null,
      };
    }

    try {
      if (params.simulateProcessorError) {
        throw new Error('Simulated transient queue sync failure');
      }

      this.cacheInvalidated = true;
      invalidateMissionBoardCache(sources.userId);

      const affectedOs = new Set<RotationOsId>([event.sourceOs]);
      const rebuiltOsQueues = this.rebuildAffectedQueues(
        affectedOs,
        sources,
        baseState.completedOccurrences
      );

      let nextState = baseState;
      let globalRevalidated = false;
      const rewardKeys: string[] = [];

      const activeMatchesRecord =
        nextState.activePointer?.sourceModule === event.sourceOs &&
        nextState.activePointer?.sourceRecordId === event.sourceRecordId;

      if (event.eventType === 'task_completed') {
        const ck =
          event.canonicalKey ||
          (activeMatchesRecord ? nextState.activePointer!.canonicalKey : null);
        if (ck) {
          const completedRes = completeRotationOccurrenceAndAdvance({
            currentState: nextState,
            canonicalKey: ck,
            sources,
            requestId: event.eventId,
            sourceConfirmedCompleted: true,
          });
          nextState = completedRes.state;
          globalRevalidated = true;

          // Record XP & Coin reward idempotency keys once per canonical completion
          const xpKey = buildMissionRewardIdempotencyKey(ck, 'xp');
          const coinKey = buildMissionRewardIdempotencyKey(ck, 'coins');
          if (!this.grantedRewardKeys.has(xpKey)) {
            this.grantedRewardKeys.add(xpKey);
            rewardKeys.push(xpKey);
          }
          if (!this.grantedRewardKeys.has(coinKey)) {
            this.grantedRewardKeys.add(coinKey);
            rewardKeys.push(coinKey);
          }
        }
      } else if (
        !nextState.activePointer ||
        activeMatchesRecord ||
        event.eventType === 'os_toggled' ||
        event.eventType === 'goal_or_prereq_changed'
      ) {
        const resolved = resolveSequentialRotation({
          currentState: nextState,
          sources,
          requestId: event.eventId,
        });
        nextState = resolved.state;
        globalRevalidated = true;
      }

      this.processedEventIds.add(event.eventId);
      this.lastRevisionBySourceKey.set(revKey, event.sourceRevision);
      this.retryQueue.delete(event.eventId);

      return {
        outcome: {
          eventId: event.eventId,
          status: 'processed',
          rebuiltOsQueues,
          globalRotationRevalidated: globalRevalidated,
          rewardIdempotencyKeys: rewardKeys,
        },
        state: nextState,
        activeMissionId: nextState.activePointer?.missionId ?? null,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const maxRetries = this.opts.maxRetries ?? 3;
      const baseBackoff = this.opts.baseBackoffMs ?? 100;
      const existing = this.retryQueue.get(event.eventId);
      const attempts = (existing?.attempts ?? 0) + 1;
      const entry: FailedEventRetryEntry = {
        event,
        attempts,
        nextRetryAtMs: nowMs + baseBackoff * Math.pow(2, attempts - 1),
        lastError: errMsg,
      };
      if (attempts >= maxRetries) {
        this.retryQueue.delete(event.eventId);
        this.deadLetterQueue.push(entry);
        return {
          outcome: {
            eventId: event.eventId,
            status: 'dead_lettered',
            rebuiltOsQueues: [],
            globalRotationRevalidated: false,
            rewardIdempotencyKeys: [],
            error: errMsg,
          },
          state: baseState,
          activeMissionId: baseState.activePointer?.missionId ?? null,
        };
      }
      this.retryQueue.set(event.eventId, entry);
      return {
        outcome: {
          eventId: event.eventId,
          status: 'failed_scheduled_retry',
          rebuiltOsQueues: [],
          globalRotationRevalidated: false,
          rewardIdempotencyKeys: [],
          error: errMsg,
        },
        state: baseState,
        activeMissionId: baseState.activePointer?.missionId ?? null,
      };
    }
  }

  /**
   * Coalesces rapid bulk updates while flushing urgent completions immediately.
   */
  enqueueOrFlushBatch(params: {
    events: readonly SourceOsChangeEvent[];
    currentState: SequentialRotationState | null | undefined;
    sources: RotationSourceDataset;
    flushNow?: boolean;
  }): {
    flushed: boolean;
    rebuiltOsQueues: RotationOsId[];
    state: SequentialRotationState;
    outcomes: EventProcessingOutcome[];
  } {
    const baseState = params.currentState
      ? params.currentState
      : createInitialRotationState(
          params.sources.userId,
          params.sources.todayStr,
          params.sources.nowIso
        );
    for (const ev of params.events) {
      this.pendingBatch.push(ev);
    }
    const hasUrgentCompletion = this.pendingBatch.some(
      (e) => e.eventType === 'task_completed'
    );
    if (!params.flushNow && !hasUrgentCompletion) {
      return {
        flushed: false,
        rebuiltOsQueues: [],
        state: baseState,
        outcomes: [],
      };
    }

    const batch = this.pendingBatch.splice(0, this.pendingBatch.length);
    const affectedOs = new Set<RotationOsId>();
    const outcomes: EventProcessingOutcome[] = [];
    let state = baseState;

    // Sort by sourceRevision ascending so newer events always win cleanly
    const ordered = [...batch].sort((a, b) => a.sourceRevision - b.sourceRevision);
    for (const ev of ordered) {
      if (this.processedEventIds.has(ev.eventId)) {
        outcomes.push({
          eventId: ev.eventId,
          status: 'duplicate_ignored',
          rebuiltOsQueues: [],
          globalRotationRevalidated: false,
          rewardIdempotencyKeys: [],
        });
        continue;
      }
      const revKey = `${ev.sourceOs}:${ev.sourceRecordId}`;
      const prevRev = this.lastRevisionBySourceKey.get(revKey);
      if (typeof prevRev === 'number' && ev.sourceRevision <= prevRev) {
        outcomes.push({
          eventId: ev.eventId,
          status: 'stale_out_of_order',
          rebuiltOsQueues: [],
          globalRotationRevalidated: false,
          rewardIdempotencyKeys: [],
        });
        continue;
      }
      affectedOs.add(ev.sourceOs);
      this.processedEventIds.add(ev.eventId);
      this.lastRevisionBySourceKey.set(revKey, ev.sourceRevision);
      outcomes.push({
        eventId: ev.eventId,
        status: 'processed',
        rebuiltOsQueues: [],
        globalRotationRevalidated: false,
        rewardIdempotencyKeys: [],
      });
    }

    this.cacheInvalidated = true;
    invalidateMissionBoardCache(params.sources.userId);
    const rebuiltOsQueues = this.rebuildAffectedQueues(
      affectedOs,
      params.sources,
      state.completedOccurrences
    );
    for (const o of outcomes) {
      if (o.status === 'processed') {
        o.rebuiltOsQueues = rebuiltOsQueues;
      }
    }

    const resolved = resolveSequentialRotation({
      currentState: state,
      sources: params.sources,
    });
    state = resolved.state;

    return {
      flushed: true,
      rebuiltOsQueues,
      state,
      outcomes,
    };
  }
}

/**
 * 7. Idempotent Periodic Reconciliation:
 * Detects missed source events, completion mismatches, stale active pointers,
 * cursor drift, and duplicate candidate keys without auto-completing uncertain records.
 */
export function runBoundedPeriodicReconciliation(params: {
  currentState: SequentialRotationState;
  sources: RotationSourceDataset;
  maxInspectPerOs?: number;
}): {
  state: SequentialRotationState;
  report: PeriodicReconciliationReport;
} {
  const { currentState, sources } = params;
  const maxInspect = params.maxInspectPerOs ?? 200;
  const actionsTaken: string[] = [];
  const completionMismatches: string[] = [];
  let missingSourceEventsDetected = 0;
  let staleActiveAssignment = false;
  let cursorInconsistencyFixed = false;

  const queues = buildAllRotationQueues(sources, currentState.completedOccurrences);
  const seenKeys = new Set<string>();
  let duplicateKeysDetected = 0;

  for (const os of ROTATION_OS_ORDER) {
    for (const c of queues[os].slice(0, maxInspect)) {
      if (seenKeys.has(c.identity.canonicalKey)) {
        duplicateKeysDetected += 1;
      } else {
        seenKeys.add(c.identity.canonicalKey);
      }
    }
  }

  let nextState = currentState;
  if (
    !Number.isInteger(nextState.nextOsIndex) ||
    nextState.nextOsIndex < 0 ||
    nextState.nextOsIndex >= ROTATION_OS_ORDER.length
  ) {
    nextState = { ...nextState, nextOsIndex: 0 };
    cursorInconsistencyFixed = true;
    actionsTaken.push('Normalized out-of-range nextOsIndex cursor to 0.');
  }

  if (nextState.activePointer) {
    const ptr = nextState.activePointer;
    const verification = verifyRotationPointerInSources(ptr, sources);
    if (verification === 'completed') {
      missingSourceEventsDetected += 1;
      completionMismatches.push(ptr.canonicalKey);
      const resolved = resolveSequentialRotation({ currentState: nextState, sources });
      nextState = resolved.state;
      actionsTaken.push(`Reconciled missed source completion for ${ptr.canonicalKey}.`);
    } else if (verification === 'removed' || verification === 'not_scheduled_today') {
      staleActiveAssignment = true;
      const resolved = resolveSequentialRotation({ currentState: nextState, sources });
      nextState = resolved.state;
      actionsTaken.push(`Released stale active assignment (${verification}) for ${ptr.canonicalKey}.`);
    }
  }

  return {
    state: nextState,
    report: {
      checkedAtIso: sources.nowIso,
      missingSourceEventsDetected,
      completionMismatches,
      staleActiveAssignment,
      cursorInconsistencyFixed,
      duplicateKeysDetected,
      actionsTaken,
    },
  };
}
