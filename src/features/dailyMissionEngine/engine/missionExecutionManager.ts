/**
 * FocusFlow — Mission Execution, Focus Protection & Interruption Management
 *
 * Pure, deterministic execution-management layer that sits alongside the
 * Sequential Cross-OS Mission Engine without modifying source OS completion rules
 * or creating a second focus-session / progress database.
 */

import type { TimerStoreSnapshot } from '../../../context/timerStore.ts';
import { timerStore } from '../../../context/timerStore.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { RotationOsId } from '../types/sequentialRotation.types.ts';

export type MissionExecutionState =
  | 'selected'
  | 'assigned'
  | 'accepted'
  | 'active'
  | 'paused'
  | 'resumed'
  | 'completed'
  | 'cancelled';

export type InterruptionCause =
  | 'browser_refresh'
  | 'app_crash'
  | 'network_interruption'
  | 'device_switch'
  | 'os_interrupt';

export interface MissionExecutionRecord {
  executionId: string;
  userId: string;
  canonicalKey: string;
  missionId: string;
  sourceOs: RotationOsId;
  sourceRecordId: string;
  subjectCode: string | null;
  state: MissionExecutionState;
  assignedAt: string;
  acceptedAt: string | null;
  startedAt: string | null;
  lastActiveAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  pauseTimestamps: string[];
  resumeTimestamps: string[];
  pauseCount: number;
  resumeCount: number;
  accumulatedActiveMs: number;
  estimatedMinutes: number | null;
  sourceProgressCurrent: number;
  sourceProgressTarget: number;
  lastDeviceId: string | null;
  interruptionLog: Array<{
    cause: InterruptionCause;
    at: string;
    previousState: MissionExecutionState;
    deviceId: string | null;
  }>;
  skipReason: string | null;
  snoozedUntilIso: string | null;
  rescheduledToDate: string | null;
  version: number;
  updatedAt: string;
}

export interface ExecutionDurationAnalytics {
  canonicalKey: string;
  estimatedMinutes: number | null;
  actualActiveMs: number;
  actualActiveMinutes: number;
  pauseCount: number;
  resumeCount: number;
  outcome: 'completed' | 'cancelled' | 'in_progress' | 'interrupted';
  estimateDeltaMinutes: number | null;
  /** Optional suggestion; never applied automatically to source records. */
  suggestedEstimateMinutes: number | null;
  requiresUserApproval: true;
}

export interface FocusProtectionCheckResult {
  protected: boolean;
  reason: string | null;
  activeCanonicalKey: string | null;
  queuedNextCanonicalKey: string | null;
  focusSessionRunning: boolean;
}

export interface ContextSwitchAnalysis {
  recentSwitchCount: number;
  rapidSwitchingDetected: boolean;
  preferContinueActive: boolean;
  reason: string;
}

export interface NoPunishmentEvaluation {
  xpPenalty: 0;
  coinPenalty: 0;
  rankPenalty: 0;
  preservedMissedKeys: string[];
  offlineProtected: boolean;
  policyNote: string;
}

const EXECUTION_STORAGE_PREFIX = 'ff_mission_exec_v1_';

function safeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

function parseMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Rule 1: Assignment != Execution.
 * Creating an execution record from an assigned mission starts in `'assigned'`
 * (`startedAt: null`) so assigning never auto-starts execution.
 */
export function createAssignedExecutionRecord(params: {
  userId: string;
  mission: DailyMission;
  canonicalKey: string;
  sourceOs: RotationOsId;
  subjectCode?: string | null;
  deviceId?: string | null;
  nowIso?: string;
}): MissionExecutionRecord {
  const nowIso = params.nowIso || new Date().toISOString();
  return {
    executionId: `exec:${params.canonicalKey}:${nowIso}`,
    userId: safeUid(params.userId),
    canonicalKey: params.canonicalKey,
    missionId: params.mission.missionId,
    sourceOs: params.sourceOs,
    sourceRecordId: params.mission.sourceId,
    subjectCode: params.subjectCode ?? null,
    state: 'assigned',
    assignedAt: nowIso,
    acceptedAt: null,
    startedAt: null,
    lastActiveAt: null,
    completedAt: null,
    cancelledAt: null,
    pauseTimestamps: [],
    resumeTimestamps: [],
    pauseCount: 0,
    resumeCount: 0,
    accumulatedActiveMs: 0,
    estimatedMinutes: params.mission.estimatedMinutes ?? null,
    sourceProgressCurrent: params.mission.progress.current,
    sourceProgressTarget: params.mission.progress.target,
    lastDeviceId: params.deviceId ?? null,
    interruptionLog: [],
    skipReason: null,
    snoozedUntilIso: null,
    rescheduledToDate: null,
    version: 1,
    updatedAt: nowIso,
  };
}

export function acceptMissionExecution(
  record: MissionExecutionRecord,
  params?: { deviceId?: string | null; nowIso?: string }
): MissionExecutionRecord {
  if (record.state === 'completed' || record.state === 'cancelled') return record;
  const nowIso = params?.nowIso || new Date().toISOString();
  return {
    ...record,
    state: 'accepted',
    acceptedAt: record.acceptedAt ?? nowIso,
    lastDeviceId: params?.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

export function startMissionExecution(
  record: MissionExecutionRecord,
  params?: { deviceId?: string | null; nowIso?: string }
): MissionExecutionRecord {
  if (record.state === 'completed' || record.state === 'cancelled') return record;
  const nowIso = params?.nowIso || new Date().toISOString();
  return {
    ...record,
    state: 'active',
    acceptedAt: record.acceptedAt ?? nowIso,
    startedAt: record.startedAt ?? nowIso,
    lastActiveAt: nowIso,
    lastDeviceId: params?.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

export function pauseMissionExecution(
  record: MissionExecutionRecord,
  params?: {
    sourceProgressCurrent?: number;
    deviceId?: string | null;
    nowIso?: string;
  }
): MissionExecutionRecord {
  if (record.state !== 'active' && record.state !== 'resumed') return record;
  const nowIso = params?.nowIso || new Date().toISOString();
  const deltaMs =
    record.lastActiveAt && parseMs(nowIso) > parseMs(record.lastActiveAt)
      ? parseMs(nowIso) - parseMs(record.lastActiveAt)
      : 0;
  return {
    ...record,
    state: 'paused',
    lastActiveAt: nowIso,
    pauseTimestamps: [...record.pauseTimestamps, nowIso],
    pauseCount: record.pauseCount + 1,
    accumulatedActiveMs: record.accumulatedActiveMs + deltaMs,
    sourceProgressCurrent:
      typeof params?.sourceProgressCurrent === 'number'
        ? Math.max(record.sourceProgressCurrent, params.sourceProgressCurrent)
        : record.sourceProgressCurrent,
    lastDeviceId: params?.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

export function resumeMissionExecution(
  record: MissionExecutionRecord,
  params?: {
    sourceProgressCurrent?: number;
    deviceId?: string | null;
    nowIso?: string;
  }
): MissionExecutionRecord {
  if (record.state !== 'paused') return record;
  const nowIso = params?.nowIso || new Date().toISOString();
  return {
    ...record,
    state: 'resumed',
    lastActiveAt: nowIso,
    resumeTimestamps: [...record.resumeTimestamps, nowIso],
    resumeCount: record.resumeCount + 1,
    sourceProgressCurrent:
      typeof params?.sourceProgressCurrent === 'number'
        ? Math.max(record.sourceProgressCurrent, params.sourceProgressCurrent)
        : record.sourceProgressCurrent,
    lastDeviceId: params?.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

/**
 * Only source-confirmed completions can transition execution to `'completed'`.
 */
export function completeMissionExecution(
  record: MissionExecutionRecord,
  params: {
    sourceConfirmed: boolean;
    deviceId?: string | null;
    nowIso?: string;
  }
): MissionExecutionRecord {
  if (!params.sourceConfirmed || record.state === 'cancelled') return record;
  const nowIso = params.nowIso || new Date().toISOString();
  const isRunning = record.state === 'active' || record.state === 'resumed';
  const deltaMs =
    isRunning && record.lastActiveAt && parseMs(nowIso) > parseMs(record.lastActiveAt)
      ? parseMs(nowIso) - parseMs(record.lastActiveAt)
      : 0;
  return {
    ...record,
    state: 'completed',
    completedAt: nowIso,
    lastActiveAt: nowIso,
    accumulatedActiveMs: record.accumulatedActiveMs + deltaMs,
    sourceProgressCurrent: record.sourceProgressTarget,
    lastDeviceId: params.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

export function cancelMissionExecution(
  record: MissionExecutionRecord,
  params?: { reason?: string; deviceId?: string | null; nowIso?: string }
): MissionExecutionRecord {
  if (record.state === 'completed') return record;
  const nowIso = params?.nowIso || new Date().toISOString();
  const isRunning = record.state === 'active' || record.state === 'resumed';
  const deltaMs =
    isRunning && record.lastActiveAt && parseMs(nowIso) > parseMs(record.lastActiveAt)
      ? parseMs(nowIso) - parseMs(record.lastActiveAt)
      : 0;
  return {
    ...record,
    state: 'cancelled',
    cancelledAt: nowIso,
    skipReason: params?.reason?.trim() || record.skipReason,
    accumulatedActiveMs: record.accumulatedActiveMs + deltaMs,
    lastDeviceId: params?.deviceId ?? record.lastDeviceId,
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

/**
 * Active Focus Protection:
 * Inspects the existing Focus OS (`timerStore`) and current execution record.
 * Never replaces the active focus mission or injects unrelated tasks while a
 * focus work session is running.
 */
export function evaluateFocusSessionProtection(params: {
  activeExecution: MissionExecutionRecord | null;
  incomingCandidateCanonicalKey: string | null;
  focusSnapshot?: TimerStoreSnapshot;
}): FocusProtectionCheckResult {
  const focus = params.focusSnapshot ?? timerStore.getSnapshot();
  const focusRunning = Boolean(focus.isRunning && focus.timerMode === 'work');
  const active = params.activeExecution;
  const executionActive =
    active !== null && (active.state === 'active' || active.state === 'resumed');

  if (!active || (!focusRunning && !executionActive)) {
    return {
      protected: false,
      reason: null,
      activeCanonicalKey: active?.canonicalKey ?? null,
      queuedNextCanonicalKey: null,
      focusSessionRunning: focusRunning,
    };
  }

  if (
    params.incomingCandidateCanonicalKey &&
    params.incomingCandidateCanonicalKey !== active.canonicalKey
  ) {
    return {
      protected: true,
      reason: focusRunning
        ? 'Active Focus OS work session is running; incoming mission queued until focus session completes or pauses.'
        : 'Mission execution is active; incoming mission queued until current execution finishes or pauses.',
      activeCanonicalKey: active.canonicalKey,
      queuedNextCanonicalKey: params.incomingCandidateCanonicalKey,
      focusSessionRunning: focusRunning,
    };
  }

  return {
    protected: true,
    reason: 'Active focus mission protected.',
    activeCanonicalKey: active.canonicalKey,
    queuedNextCanonicalKey: null,
    focusSessionRunning: focusRunning,
  };
}

/**
 * Interruption Recovery:
 * Restores the last valid execution state after browser refresh, crash,
 * network drop, device switch, or OS-level interruption.
 * Never marks an interrupted task as completed or failed.
 */
export function recoverInterruptedExecution(params: {
  record: MissionExecutionRecord | null;
  cause: InterruptionCause;
  deviceId?: string | null;
  nowIso?: string;
}): MissionExecutionRecord | null {
  const { record, cause } = params;
  if (!record) return null;
  if (record.state === 'completed' || record.state === 'cancelled') return record;

  const nowIso = params.nowIso || new Date().toISOString();
  const wasRunning = record.state === 'active' || record.state === 'resumed';
  const deltaMs =
    wasRunning && record.lastActiveAt && parseMs(nowIso) > parseMs(record.lastActiveAt)
      ? parseMs(nowIso) - parseMs(record.lastActiveAt)
      : 0;

  return {
    ...record,
    // Refresh/crash/network/OS interrupt pauses running execution safely without failing or completing it.
    state: wasRunning ? 'paused' : record.state,
    accumulatedActiveMs: record.accumulatedActiveMs + deltaMs,
    pauseTimestamps: wasRunning ? [...record.pauseTimestamps, nowIso] : record.pauseTimestamps,
    pauseCount: wasRunning ? record.pauseCount + 1 : record.pauseCount,
    lastActiveAt: nowIso,
    lastDeviceId: params.deviceId ?? record.lastDeviceId,
    interruptionLog: [
      ...record.interruptionLog,
      {
        cause,
        at: nowIso,
        previousState: record.state,
        deviceId: params.deviceId ?? null,
      },
    ].slice(-30),
    version: record.version + 1,
    updatedAt: nowIso,
  };
}

/**
 * Multi-device monotonic merge for execution state synchronization.
 */
export function mergeExecutionRecordsMonotonic(
  localRec: MissionExecutionRecord | null,
  remoteRec: MissionExecutionRecord | null
): MissionExecutionRecord | null {
  if (!localRec) return remoteRec;
  if (!remoteRec) return localRec;
  if (localRec.canonicalKey !== remoteRec.canonicalKey) {
    return remoteRec.version >= localRec.version ? remoteRec : localRec;
  }

  const primary =
    remoteRec.version > localRec.version ||
    (remoteRec.version === localRec.version &&
      parseMs(remoteRec.updatedAt) >= parseMs(localRec.updatedAt))
      ? remoteRec
      : localRec;
  const secondary = primary === remoteRec ? localRec : remoteRec;

  // Completed state from source confirmation wins monotonically over non-completed.
  const resolvedState: MissionExecutionState =
    primary.state === 'completed' || secondary.state === 'completed'
      ? 'completed'
      : primary.state;

  return {
    ...primary,
    state: resolvedState,
    accumulatedActiveMs: Math.max(primary.accumulatedActiveMs, secondary.accumulatedActiveMs),
    pauseCount: Math.max(primary.pauseCount, secondary.pauseCount),
    resumeCount: Math.max(primary.resumeCount, secondary.resumeCount),
    sourceProgressCurrent: Math.max(primary.sourceProgressCurrent, secondary.sourceProgressCurrent),
    version: Math.max(primary.version, secondary.version),
  };
}

/**
 * Context Switching Protection:
 * Detects frequent subject/OS switches and prefers continuing an active/paused task
 * without forcing unnecessary OS switches or breaking mandatory sequence.
 */
export function analyzeContextSwitching(params: {
  recentSelections: ReadonlyArray<{ sourceOs: RotationOsId; subjectCode?: string | null }>;
  activeExecution: MissionExecutionRecord | null;
  windowSize?: number;
}): ContextSwitchAnalysis {
  const window = params.recentSelections.slice(-(params.windowSize ?? 5));
  let switches = 0;
  for (let i = 1; i < window.length; i++) {
    const prev = window[i - 1];
    const curr = window[i];
    if (
      prev.sourceOs !== curr.sourceOs ||
      (prev.subjectCode && curr.subjectCode && prev.subjectCode !== curr.subjectCode)
    ) {
      switches += 1;
    }
  }
  const rapid = switches >= 3;
  const hasContinuableActive = Boolean(
    params.activeExecution &&
      (params.activeExecution.state === 'active' ||
        params.activeExecution.state === 'resumed' ||
        params.activeExecution.state === 'paused')
  );
  return {
    recentSwitchCount: switches,
    rapidSwitchingDetected: rapid,
    preferContinueActive: hasContinuableActive,
    reason: hasContinuableActive
      ? 'Prefer continuing the current active/paused mission to avoid context-switch overhead.'
      : rapid
        ? 'Frequent OS/subject switching detected; stabilize on current eligible sequence.'
        : 'Context switching within normal bounds.',
  };
}

/**
 * Actual Duration Analytics (never silently mutates source task estimates).
 */
export function buildExecutionDurationAnalytics(
  record: MissionExecutionRecord
): ExecutionDurationAnalytics {
  const actualActiveMinutes = Math.round((record.accumulatedActiveMs / 60_000) * 10) / 10;
  const est = record.estimatedMinutes;
  const delta =
    typeof est === 'number' && est > 0 ? Math.round((actualActiveMinutes - est) * 10) / 10 : null;
  const suggested =
    record.state === 'completed' &&
    typeof est === 'number' &&
    est > 0 &&
    Math.abs(actualActiveMinutes - est) >= 10
      ? Math.max(5, Math.round(actualActiveMinutes / 5) * 5)
      : null;

  const outcome: ExecutionDurationAnalytics['outcome'] =
    record.state === 'completed'
      ? 'completed'
      : record.state === 'cancelled'
        ? 'cancelled'
        : record.interruptionLog.length > 0 && record.state === 'paused'
          ? 'interrupted'
          : 'in_progress';

  return {
    canonicalKey: record.canonicalKey,
    estimatedMinutes: est,
    actualActiveMs: record.accumulatedActiveMs,
    actualActiveMinutes,
    pauseCount: record.pauseCount,
    resumeCount: record.resumeCount,
    outcome,
    estimateDeltaMinutes: delta,
    suggestedEstimateMinutes: suggested,
    requiresUserApproval: true,
  };
}

/**
 * No-Punishment Policy:
 * Missed deadlines and offline incomplete tasks never deduct XP, Coins, or rank.
 */
export function evaluateNoPunishmentPolicy(params: {
  missedCanonicalKeys: readonly string[];
  wasOffline: boolean;
}): NoPunishmentEvaluation {
  return {
    xpPenalty: 0,
    coinPenalty: 0,
    rankPenalty: 0,
    preservedMissedKeys: [...params.missedCanonicalKeys],
    offlineProtected: params.wasOffline,
    policyNote: params.wasOffline
      ? 'Offline incomplete tasks and missed deadlines incur zero XP, Coin, or rank penalties; history preserved.'
      : 'Missed deadlines incur zero automatic XP, Coin, or rank penalties; history preserved.',
  };
}

export function loadPersistedExecutionRecord(
  uid: string | null | undefined
): MissionExecutionRecord | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${EXECUTION_STORAGE_PREFIX}${safeUid(uid)}`);
    return raw ? (JSON.parse(raw) as MissionExecutionRecord) : null;
  } catch {
    return null;
  }
}

export function savePersistedExecutionRecord(
  uid: string | null | undefined,
  record: MissionExecutionRecord | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const key = `${EXECUTION_STORAGE_PREFIX}${safeUid(uid)}`;
    if (!record) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(record));
    }
  } catch {
    // ignore quota errors
  }
}
