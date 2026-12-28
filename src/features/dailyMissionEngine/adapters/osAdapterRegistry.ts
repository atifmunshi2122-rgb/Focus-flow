/**
 * FocusFlow — Extensible Multi-OS Mission Adapter Contract & Registry
 *
 * Allows existing and future OS modules (Study, Habit, Health, Maintenance,
 * Finance, etc.) to integrate via a versioned capability contract without
 * rewriting the central scheduler or duplicating task databases.
 */

import type { DailyMission } from '../types/mission.types.ts';
import type {
  RotationCandidate,
  RotationOsId,
  RotationSourceDataset,
} from '../types/sequentialRotation.types.ts';
import {
  buildOrderedHabitQueue,
  buildOrderedHealthQueue,
  buildOrderedStudyQueue,
} from '../engine/sequentialRotation.ts';
import { adaptMaintenanceObjectivesToMissions } from './maintenanceAdapter.ts';

export const MISSION_ADAPTER_CONTRACT_VERSION = 1;

export type OsSelectionPolicy =
  | 'ordered_learning_sequence'
  | 'recurring_scheduled'
  | 'source_scheduled_activity'
  | 'future_scheduled_maintenance'
  | 'explicit_configured_only'
  | 'custom';

export type OsAdapterLifecycleState =
  | 'registered'
  | 'enabled'
  | 'disabled'
  | 'temporarily_unavailable'
  | 'deprecated'
  | 'removed';

export type MissionTaskAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'complete'
  | 'skip'
  | 'snooze'
  | 'reschedule'
  | 'cancel';

export interface OsAdapterCapabilities {
  fetchEligible: boolean;
  resolveTaskIdentity: boolean;
  resolveOccurrenceIdentity: boolean;
  reportCompletion: boolean;
  reportScheduleRecurrence: boolean;
  reportPrerequisitesAndOrdering: boolean;
  supportedActions: readonly MissionTaskAction[];
  reportSourceVersion: boolean;
}

export interface AdapterContext {
  userId: string;
  todayStr: string;
  timezone: string;
  nowIso: string;
  sources: RotationSourceDataset;
  completedOccurrences: Readonly<Record<string, string>>;
  /** Optional explicit financial tasks (for Finance OS, only explicitly configured items). */
  explicitFinanceMissions?: readonly DailyMission[];
}

export interface AdapterFetchResult {
  ok: boolean;
  candidates: RotationCandidate[];
  sourceVersion: string;
  error?: string;
}

export interface AdapterScheduleInfo {
  isRecurring: boolean;
  scheduledDate: string | null;
  dueDate: string | null;
  timezone: string;
}

export interface AdapterOrderingInfo {
  sortOrder: number;
  prerequisiteKeys: readonly string[];
  strictSequence: boolean;
}

export interface MissionOsAdapter {
  adapterId: string;
  displayName: string;
  contractVersion: number;
  supportedSchemaVersions: readonly number[];
  selectionPolicy: OsSelectionPolicy;
  capabilities: OsAdapterCapabilities;
  fetchEligibleCandidates: (ctx: AdapterContext) => AdapterFetchResult;
  resolveSourceTaskId: (candidate: RotationCandidate) => string;
  resolveOccurrenceId: (candidate: RotationCandidate, ctx: AdapterContext) => string;
  isAuthoritativelyCompleted?: (candidate: RotationCandidate, ctx: AdapterContext) => boolean;
  getScheduleAndRecurrence?: (
    candidate: RotationCandidate,
    ctx: AdapterContext
  ) => AdapterScheduleInfo;
  getPrerequisitesAndOrder?: (
    candidate: RotationCandidate,
    ctx: AdapterContext
  ) => AdapterOrderingInfo;
  getSupportedActions?: (candidate: RotationCandidate) => readonly MissionTaskAction[];
  getSourceVersion?: (ctx: AdapterContext) => string;
  /** Preserves completed task identity across schema upgrades without recreating tasks. */
  migrateCanonicalKey?: (oldKey: string, fromSchemaVersion: number) => string;
}

export interface AdapterValidationResult {
  valid: boolean;
  errors: string[];
}

export interface RegisteredAdapterEntry {
  adapter: MissionOsAdapter;
  lifecycleState: OsAdapterLifecycleState;
  perModuleCursor: number;
  lastError: string | null;
  lastSourceVersion: string | null;
  deprecationNotice: string | null;
  /** History and reward references remain intact even if disabled/removed. */
  historyPreserved: true;
}

export interface IsolatedCollectionReport {
  byAdapter: Record<
    string,
    {
      lifecycleState: OsAdapterLifecycleState;
      status: 'ok' | 'empty' | 'skipped_lifecycle' | 'fetch_failed';
      candidates: RotationCandidate[];
      sourceVersion: string | null;
      error: string | null;
    }
  >;
  healthyAdapterIds: string[];
  failedAdapterIds: string[];
  duplicateKeysFiltered: number;
}

/**
 * Capability & contract validation before any adapter can be registered or invoked.
 * Never invents missing source fields.
 */
export function validateOsAdapterContract(adapter: MissionOsAdapter): AdapterValidationResult {
  const errors: string[] = [];
  if (!adapter || typeof adapter !== 'object') {
    return { valid: false, errors: ['Adapter definition must be an object.'] };
  }
  if (!adapter.adapterId || !/^[a-z][a-z0-9_]{1,31}$/.test(adapter.adapterId)) {
    errors.push('Invalid adapterId (expected lowercase alphanumeric/underscore, 2-32 chars).');
  }
  if (
    typeof adapter.contractVersion !== 'number' ||
    adapter.contractVersion < 1 ||
    adapter.contractVersion > MISSION_ADAPTER_CONTRACT_VERSION
  ) {
    errors.push(
      `Unsupported contractVersion ${String(adapter.contractVersion)} (max supported ${MISSION_ADAPTER_CONTRACT_VERSION}).`
    );
  }
  if (!Array.isArray(adapter.supportedSchemaVersions) || adapter.supportedSchemaVersions.length === 0) {
    errors.push('Adapter must declare at least one supportedSchemaVersions entry.');
  }
  const caps = adapter.capabilities;
  if (!caps) {
    errors.push('Adapter capabilities object is required.');
  } else {
    if (!caps.fetchEligible || typeof adapter.fetchEligibleCandidates !== 'function') {
      errors.push('Adapter must support fetchEligible capability and provide fetchEligibleCandidates().');
    }
    if (!caps.resolveTaskIdentity || typeof adapter.resolveSourceTaskId !== 'function') {
      errors.push('Adapter must support resolveTaskIdentity and provide resolveSourceTaskId().');
    }
    if (!caps.resolveOccurrenceIdentity || typeof adapter.resolveOccurrenceId !== 'function') {
      errors.push('Adapter must support resolveOccurrenceIdentity and provide resolveOccurrenceId().');
    }
    if (caps.reportCompletion && typeof adapter.isAuthoritativelyCompleted !== 'function') {
      errors.push('Declared reportCompletion capability without isAuthoritativelyCompleted().');
    }
    if (caps.reportScheduleRecurrence && typeof adapter.getScheduleAndRecurrence !== 'function') {
      errors.push('Declared reportScheduleRecurrence capability without getScheduleAndRecurrence().');
    }
    if (caps.reportPrerequisitesAndOrdering && typeof adapter.getPrerequisitesAndOrder !== 'function') {
      errors.push('Declared reportPrerequisitesAndOrdering capability without getPrerequisitesAndOrder().');
    }
    if (caps.reportSourceVersion && typeof adapter.getSourceVersion !== 'function') {
      errors.push('Declared reportSourceVersion capability without getSourceVersion().');
    }
  }
  return { valid: errors.length === 0, errors };
}

export class OsAdapterRegistry {
  private readonly entries = new Map<string, RegisteredAdapterEntry>();

  register(
    adapter: MissionOsAdapter,
    opts?: {
      initialState?: OsAdapterLifecycleState;
      initialCursor?: number;
      deprecationNotice?: string | null;
    }
  ): AdapterValidationResult {
    const validation = validateOsAdapterContract(adapter);
    if (!validation.valid) return validation;

    const existing = this.entries.get(adapter.adapterId);
    // Preserve existing module cursor when re-registering/upgrading; never reset other queues.
    const preservedCursor = existing?.perModuleCursor ?? opts?.initialCursor ?? 0;

    this.entries.set(adapter.adapterId, {
      adapter,
      lifecycleState: opts?.initialState ?? 'enabled',
      perModuleCursor: preservedCursor,
      lastError: null,
      lastSourceVersion: existing?.lastSourceVersion ?? null,
      deprecationNotice: opts?.deprecationNotice ?? null,
      historyPreserved: true,
    });
    return { valid: true, errors: [] };
  }

  getEntry(adapterId: string): RegisteredAdapterEntry | null {
    return this.entries.get(adapterId) ?? null;
  }

  listAdapterIds(): string[] {
    return Array.from(this.entries.keys());
  }

  setLifecycleState(
    adapterId: string,
    lifecycleState: OsAdapterLifecycleState,
    opts?: { error?: string | null; deprecationNotice?: string | null }
  ): boolean {
    const entry = this.entries.get(adapterId);
    if (!entry) return false;
    // Preserves perModuleCursor, tasks, completion history, and rewards across disable/remove.
    this.entries.set(adapterId, {
      ...entry,
      lifecycleState,
      lastError: opts?.error !== undefined ? opts.error : entry.lastError,
      deprecationNotice:
        opts?.deprecationNotice !== undefined ? opts.deprecationNotice : entry.deprecationNotice,
    });
    return true;
  }

  advanceCursor(adapterId: string): number {
    const entry = this.entries.get(adapterId);
    if (!entry) return 0;
    const next = entry.perModuleCursor + 1;
    this.entries.set(adapterId, { ...entry, perModuleCursor: next });
    return next;
  }

  /**
   * Executes every registered adapter in isolation:
   * - Disabled, removed, or temporarily_unavailable adapters are skipped without deleting history.
   * - Thrown errors or `{ ok: false }` mark only that module `fetch_failed` and never
   *   masquerade as an empty queue or completed task.
   * - Duplicate `(adapterId, sourceTaskId, occurrenceId)` entries are rejected.
   */
  collectCandidatesIsolated(ctx: AdapterContext): IsolatedCollectionReport {
    const byAdapter: IsolatedCollectionReport['byAdapter'] = {};
    const healthyAdapterIds: string[] = [];
    const failedAdapterIds: string[] = [];
    const seenIds = new Set<string>();
    let duplicateKeysFiltered = 0;

    for (const [adapterId, entry] of this.entries.entries()) {
      const { lifecycleState, adapter } = entry;
      if (
        lifecycleState === 'disabled' ||
        lifecycleState === 'removed' ||
        lifecycleState === 'temporarily_unavailable' ||
        lifecycleState === 'registered'
      ) {
        byAdapter[adapterId] = {
          lifecycleState,
          status: 'skipped_lifecycle',
          candidates: [],
          sourceVersion: entry.lastSourceVersion,
          error: entry.lastError,
        };
        continue;
      }

      try {
        const res = adapter.fetchEligibleCandidates(ctx);
        if (!res || !res.ok) {
          const errMsg = res?.error || `Adapter '${adapterId}' reported fetch failure.`;
          this.entries.set(adapterId, { ...entry, lastError: errMsg });
          failedAdapterIds.push(adapterId);
          byAdapter[adapterId] = {
            lifecycleState,
            status: 'fetch_failed',
            candidates: [],
            sourceVersion: entry.lastSourceVersion,
            error: errMsg,
          };
          continue;
        }

        const deduped: RotationCandidate[] = [];
        for (const cand of res.candidates) {
          const taskId = adapter.resolveSourceTaskId(cand);
          const occId = adapter.resolveOccurrenceId(cand, ctx);
          if (!taskId || !occId) continue;
          const identityKey = `${adapterId}|${taskId}|${occId}`;
          if (seenIds.has(identityKey)) {
            duplicateKeysFiltered += 1;
            continue;
          }
          seenIds.add(identityKey);
          deduped.push(cand);
        }

        this.entries.set(adapterId, {
          ...entry,
          lastError: null,
          lastSourceVersion: res.sourceVersion,
        });
        healthyAdapterIds.push(adapterId);
        byAdapter[adapterId] = {
          lifecycleState,
          status: deduped.length > 0 ? 'ok' : 'empty',
          candidates: deduped,
          sourceVersion: res.sourceVersion,
          error: null,
        };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.entries.set(adapterId, { ...entry, lastError: errMsg });
        failedAdapterIds.push(adapterId);
        byAdapter[adapterId] = {
          lifecycleState,
          status: 'fetch_failed',
          candidates: [],
          sourceVersion: entry.lastSourceVersion,
          error: errMsg,
        };
      }
    }

    return {
      byAdapter,
      healthyAdapterIds,
      failedAdapterIds,
      duplicateKeysFiltered,
    };
  }
}

export function createBuiltInStudyAdapter(): MissionOsAdapter {
  return {
    adapterId: 'study',
    displayName: 'Study OS',
    contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
    supportedSchemaVersions: [1, 2],
    selectionPolicy: 'ordered_learning_sequence',
    capabilities: {
      fetchEligible: true,
      resolveTaskIdentity: true,
      resolveOccurrenceIdentity: true,
      reportCompletion: true,
      reportScheduleRecurrence: true,
      reportPrerequisitesAndOrdering: true,
      supportedActions: ['start', 'pause', 'resume', 'complete', 'skip', 'snooze', 'reschedule'],
      reportSourceVersion: true,
    },
    fetchEligibleCandidates: (ctx) => {
      const candidates = buildOrderedStudyQueue({
        userId: ctx.userId,
        todayStr: ctx.todayStr,
        timezone: ctx.timezone,
        subjects: ctx.sources.studySubjects,
        topics: ctx.sources.studyTopics,
        planTasks: ctx.sources.studyPlanTasks,
        revisions: ctx.sources.studyRevisions,
        completedOccurrences: ctx.completedOccurrences,
      });
      return {
        ok: true,
        candidates,
        sourceVersion: `study:${ctx.sources.studyTopics?.length ?? 0}:${ctx.sources.studyPlanTasks?.length ?? 0}`,
      };
    },
    resolveSourceTaskId: (c) => c.identity.sourceRecordId,
    resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    isAuthoritativelyCompleted: (c, ctx) => Boolean(ctx.completedOccurrences[c.identity.canonicalKey]),
    getScheduleAndRecurrence: (c, ctx) => ({
      isRecurring: Boolean(c.mission.isRecurring),
      scheduledDate: c.mission.scheduledDate,
      dueDate: c.mission.dueDate,
      timezone: ctx.timezone,
    }),
    getPrerequisitesAndOrder: (c, ctx) => ({
      sortOrder: c.sortOrder,
      prerequisiteKeys:
        ctx.sources.prerequisiteSourceKeys?.[`study:${c.identity.sourceRecordId}`] ?? [],
      strictSequence: ctx.sources.strictSequenceEnforcement ?? true,
    }),
    getSupportedActions: () => ['start', 'pause', 'resume', 'complete', 'skip', 'snooze', 'reschedule'],
    getSourceVersion: (ctx) => `study:${ctx.sources.studyTopics?.length ?? 0}`,
    migrateCanonicalKey: (oldKey) => oldKey,
  };
}

export function createBuiltInHabitAdapter(): MissionOsAdapter {
  return {
    adapterId: 'habit',
    displayName: 'Habit OS',
    contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
    supportedSchemaVersions: [1, 2],
    selectionPolicy: 'recurring_scheduled',
    capabilities: {
      fetchEligible: true,
      resolveTaskIdentity: true,
      resolveOccurrenceIdentity: true,
      reportCompletion: true,
      reportScheduleRecurrence: true,
      reportPrerequisitesAndOrdering: false,
      supportedActions: ['start', 'complete', 'skip', 'snooze'],
      reportSourceVersion: true,
    },
    fetchEligibleCandidates: (ctx) => {
      const candidates = buildOrderedHabitQueue({
        userId: ctx.userId,
        todayStr: ctx.todayStr,
        timezone: ctx.timezone,
        habits: ctx.sources.habits,
        completedOccurrences: ctx.completedOccurrences,
      });
      return {
        ok: true,
        candidates,
        sourceVersion: `habit:${ctx.sources.habits?.length ?? 0}`,
      };
    },
    resolveSourceTaskId: (c) => c.identity.sourceRecordId,
    resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    isAuthoritativelyCompleted: (c, ctx) => Boolean(ctx.completedOccurrences[c.identity.canonicalKey]),
    getScheduleAndRecurrence: (c, ctx) => ({
      isRecurring: true,
      scheduledDate: c.mission.scheduledDate,
      dueDate: c.mission.dueDate,
      timezone: ctx.timezone,
    }),
    getSupportedActions: () => ['start', 'complete', 'skip', 'snooze'],
    getSourceVersion: (ctx) => `habit:${ctx.sources.habits?.length ?? 0}`,
    migrateCanonicalKey: (oldKey) => oldKey,
  };
}

export function createBuiltInHealthAdapter(): MissionOsAdapter {
  return {
    adapterId: 'health',
    displayName: 'Health OS',
    contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
    supportedSchemaVersions: [1, 2],
    selectionPolicy: 'source_scheduled_activity',
    capabilities: {
      fetchEligible: true,
      resolveTaskIdentity: true,
      resolveOccurrenceIdentity: true,
      reportCompletion: true,
      reportScheduleRecurrence: true,
      reportPrerequisitesAndOrdering: false,
      supportedActions: ['start', 'complete', 'skip', 'snooze', 'reschedule'],
      reportSourceVersion: true,
    },
    fetchEligibleCandidates: (ctx) => {
      const candidates = buildOrderedHealthQueue({
        userId: ctx.userId,
        todayStr: ctx.todayStr,
        objectives: ctx.sources.healthObjectives,
        completedOccurrences: ctx.completedOccurrences,
      });
      return {
        ok: true,
        candidates,
        sourceVersion: `health:${ctx.sources.healthObjectives?.length ?? 0}`,
      };
    },
    resolveSourceTaskId: (c) => c.identity.sourceRecordId,
    resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    isAuthoritativelyCompleted: (c, ctx) => Boolean(ctx.completedOccurrences[c.identity.canonicalKey]),
    getScheduleAndRecurrence: (c, ctx) => ({
      isRecurring: Boolean(c.mission.isRecurring),
      scheduledDate: c.mission.scheduledDate,
      dueDate: c.mission.dueDate,
      timezone: ctx.timezone,
    }),
    getSupportedActions: () => ['start', 'complete', 'skip', 'snooze', 'reschedule'],
    getSourceVersion: (ctx) => `health:${ctx.sources.healthObjectives?.length ?? 0}`,
    migrateCanonicalKey: (oldKey) => oldKey,
  };
}

export function createBuiltInMaintenanceAdapter(): MissionOsAdapter {
  return {
    adapterId: 'maintenance',
    displayName: 'Maintenance OS',
    contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
    supportedSchemaVersions: [1],
    selectionPolicy: 'future_scheduled_maintenance',
    capabilities: {
      fetchEligible: true,
      resolveTaskIdentity: true,
      resolveOccurrenceIdentity: true,
      reportCompletion: true,
      reportScheduleRecurrence: true,
      reportPrerequisitesAndOrdering: false,
      supportedActions: ['start', 'complete', 'skip', 'reschedule'],
      reportSourceVersion: false,
    },
    fetchEligibleCandidates: (ctx) => {
      const missions = adaptMaintenanceObjectivesToMissions({
        objectives: ctx.sources.healthObjectives ?? [],
        userId: ctx.userId,
        todayStr: ctx.todayStr,
      });
      const candidates: RotationCandidate[] = missions.map((m, i) => ({
        identity: {
          sourceModule: 'health' as RotationOsId,
          sourceKind: 'health_objective',
          sourceRecordId: m.sourceId,
          occurrenceKey: ctx.todayStr,
          canonicalKey: `maintenance:${m.sourceId}:${ctx.todayStr}`,
          missionId: m.missionId,
          scheduledDate: m.scheduledDate,
        },
        mission: m,
        sortOrder: i,
        createdAtMs: Date.parse(m.createdAt) || 0,
        sourceUpdatedAt: m.updatedAt ?? null,
      }));
      return { ok: true, candidates, sourceVersion: `maintenance:${candidates.length}` };
    },
    resolveSourceTaskId: (c) => c.identity.sourceRecordId,
    resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    isAuthoritativelyCompleted: (c, ctx) => Boolean(ctx.completedOccurrences[c.identity.canonicalKey]),
    getScheduleAndRecurrence: (c, ctx) => ({
      isRecurring: Boolean(c.mission.isRecurring),
      scheduledDate: c.mission.scheduledDate,
      dueDate: c.mission.dueDate,
      timezone: ctx.timezone,
    }),
  };
}

export function createBuiltInFinanceAdapter(): MissionOsAdapter {
  return {
    adapterId: 'finance',
    displayName: 'Finance OS',
    contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
    supportedSchemaVersions: [1],
    selectionPolicy: 'explicit_configured_only',
    capabilities: {
      fetchEligible: true,
      resolveTaskIdentity: true,
      resolveOccurrenceIdentity: true,
      reportCompletion: true,
      reportScheduleRecurrence: false,
      reportPrerequisitesAndOrdering: false,
      supportedActions: ['start', 'complete', 'skip'],
      reportSourceVersion: false,
    },
    fetchEligibleCandidates: (ctx) => {
      // Only explicitly configured financial tasks; never invents tasks from transactions.
      const items = (ctx.explicitFinanceMissions ?? []).filter(
        (m) => m.status !== 'completed' && (!m.userId || m.userId === ctx.userId)
      );
      const candidates: RotationCandidate[] = items.map((m, i) => ({
        identity: {
          sourceModule: 'study' as RotationOsId,
          sourceKind: 'study_plan_task',
          sourceRecordId: m.sourceId,
          occurrenceKey: m.scheduledDate ?? 'once',
          canonicalKey: `finance:${m.sourceId}:${m.scheduledDate ?? 'once'}`,
          missionId: m.missionId,
          scheduledDate: m.scheduledDate,
        },
        mission: m,
        sortOrder: i,
        createdAtMs: Date.parse(m.createdAt) || 0,
        sourceUpdatedAt: m.updatedAt ?? null,
      }));
      return { ok: true, candidates, sourceVersion: `finance:${candidates.length}` };
    },
    resolveSourceTaskId: (c) => c.identity.sourceRecordId,
    resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    isAuthoritativelyCompleted: (c, ctx) => Boolean(ctx.completedOccurrences[c.identity.canonicalKey]),
  };
}

export function createDefaultOsAdapterRegistry(): OsAdapterRegistry {
  const reg = new OsAdapterRegistry();
  reg.register(createBuiltInStudyAdapter());
  reg.register(createBuiltInHabitAdapter());
  reg.register(createBuiltInHealthAdapter());
  return reg;
}
