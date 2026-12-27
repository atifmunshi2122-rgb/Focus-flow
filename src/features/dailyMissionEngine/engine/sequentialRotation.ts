/**
 * FocusFlow Life OS — Deterministic Sequential Cross-OS Task Selection Engine
 *
 * Pure, isomorphic orchestration engine (shared between browser client & Node server):
 * - Builds ordered pending-task queues for Study OS, Habit OS, and Health OS.
 * - Strictly honors original ordering fields (`orderIndex`, `position`, `sequence`,
 *   `order`, `rowIndex`) and deterministic tie-breakers — ZERO randomness.
 * - Rotates fairly in round-robin order: Study OS -> Habit OS -> Health OS.
 * - Tracks stable occurrence identity: `${sourceModule}:${sourceRecordId}:${occurrenceKey}`.
 * - Verifies live status against each source OS before retaining or selecting.
 * - Retains incomplete active missions across refreshes and repeated runs.
 * - Monotonically merges offline/out-of-order states so completed occurrences cannot resurrect.
 */

import type { Habit } from '../../../types/index.ts';
import type {
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../../../types/study.ts';
import { getZonedDateParts } from '../../../lib/dateTime.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type {
  StudyTopicStage,
  UserConfiguredObjective,
} from '../types/missionSource.types.ts';
import {
  ROTATION_OS_ORDER,
  type ActiveRotationPointer,
  type ExcludedCandidateAudit,
  type RotationCandidate,
  type RotationFairnessAnalytics,
  type RotationOccurrenceIdentity,
  type RotationOsId,
  type RotationQueueSnapshot,
  type RotationResolutionReason,
  type RotationResolutionResult,
  type RotationSelectionAuditEntry,
  type RotationSourceDataset,
  type RotationSourceKind,
  type RotationStarvationWarning,
  type RotationUserOverrides,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';

export const MAX_ASSIGNED_OCCURRENCE_KEYS = 250;
export const MAX_COMPLETED_OCCURRENCES = 500;
export const MAX_PROCESSED_REQUEST_IDS = 120;
export const MAX_SELECTION_AUDIT_ENTRIES = 100;
export const MAX_EXCLUDED_CANDIDATES_PER_AUDIT = 12;
export const DEFAULT_ROTATION_SLOT_ID = 'primary';

const STAGE_ORDER: readonly StudyTopicStage[] = ['theory', 'practice', 'pyq'];

/* ─── Identity & Date Helpers ───────────────────────────────────────────────── */

export function buildRotationOccurrenceKey(
  sourceModule: RotationOsId,
  sourceRecordId: string,
  occurrenceKey: string
): string {
  const mod = sourceModule.trim();
  const id = String(sourceRecordId || '').trim();
  const occ = String(occurrenceKey || 'original').trim() || 'original';
  return `${mod}:${id}:${occ}`;
}

export function getRotationOsIndex(os: RotationOsId): number {
  const idx = ROTATION_OS_ORDER.indexOf(os);
  return idx >= 0 ? idx : 0;
}

export function getNextRotationOsIndex(os: RotationOsId): number {
  return (getRotationOsIndex(os) + 1) % ROTATION_OS_ORDER.length;
}

function toLocalDateKey(raw: string | null | undefined, timezone: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return getDateKeyInTimezone(trimmed, timezone);
  return null;
}

function getDayOfWeekForDateKey(dateStr: string, timezone: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return getZonedDateParts(new Date(), timezone).dayOfWeek;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function getWeekDatesUpToToday(todayStr: string): string[] {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return [todayStr];
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = dt.getUTCDay();
  const mondayOffset = dow === 0 ? 6 : dow - 1;
  const dates: string[] = [];
  for (let i = 0; i <= mondayOffset; i++) {
    const cur = new Date(Date.UTC(y, m - 1, d - mondayOffset + i, 12, 0, 0));
    dates.push(cur.toISOString().slice(0, 10));
  }
  return dates;
}

function extractExplicitOrder(record: unknown): number | null {
  if (!record || typeof record !== 'object') return null;
  const r = record as Record<string, unknown>;
  for (const field of ['orderIndex', 'position', 'sequence', 'order', 'rowIndex'] as const) {
    const raw = r[field];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw;
    }
  }
  return null;
}

function compareOptionalOrder(a: unknown, b: unknown): number {
  const oa = extractExplicitOrder(a);
  const ob = extractExplicitOrder(b);
  if (oa !== null && ob !== null && oa !== ob) return oa - ob;
  if (oa !== null && ob === null) return -1;
  if (oa === null && ob !== null) return 1;
  return 0;
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function compareStringAsc(a: string | null | undefined, b: string | null | undefined): number {
  return String(a ?? '').localeCompare(String(b ?? ''));
}

/* ─── State Initialization, Sanitization & Bounding ─────────────────────────── */

export function createEmptyUserOverrides(): RotationUserOverrides {
  return {
    manualOrderBySource: {},
    manualPriorityBySource: {},
    skippedOccurrences: {},
    cancelledOccurrences: {},
    rescheduledOccurrences: {},
  };
}

export function createEmptyFairnessAnalytics(): RotationFairnessAnalytics {
  return {
    assignedCounts: { study: 0, habit: 0, health: 0 },
    pendingCounts: { study: 0, habit: 0, health: 0 },
    lastSelectedAt: { study: null, habit: null, health: null },
    consecutiveSelections: { os: null, count: 0 },
    skippedCount: 0,
    blockedCount: 0,
    starvationWarnings: [],
  };
}

export function computeSourceContentFingerprint(mission: DailyMission): string {
  const payload = [
    mission.title || '',
    mission.description || '',
    mission.priority || '',
    String(mission.estimatedMinutes ?? ''),
    mission.scheduledDate ?? '',
  ].join('|');
  // Deterministic FNV-1a 32-bit digest (zero sensitive text stored in pointer/audit)
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildStableSourceKey(sourceModule: RotationOsId, sourceRecordId: string): string {
  return `${sourceModule}:${String(sourceRecordId || '').trim()}`;
}

export function createInitialRotationState(
  userId: string,
  dateStr: string,
  nowIso: string = new Date().toISOString(),
  slotId: string = DEFAULT_ROTATION_SLOT_ID
): SequentialRotationState {
  return {
    schemaVersion: 1,
    userId: (userId || '').trim(),
    slotId,
    nextOsIndex: 0,
    lastSelectedOs: null,
    lastCompletedOs: null,
    activePointer: null,
    dateStr,
    assignedOccurrenceKeys: [],
    completedOccurrences: {},
    previousDayIncompleteKeys: [],
    userOverrides: createEmptyUserOverrides(),
    fairness: createEmptyFairnessAnalytics(),
    selectionAuditLog: [],
    processedRequestIds: [],
    version: 0,
    updatedAt: nowIso,
  };
}

function boundStringList(items: readonly string[], maxLen: number): string[] {
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    deduped.push(clean);
  }
  if (deduped.length <= maxLen) return deduped;
  return deduped.slice(deduped.length - maxLen);
}

function boundCompletedOccurrences(
  map: Record<string, string>,
  keepKey?: string | null,
  maxLen: number = MAX_COMPLETED_OCCURRENCES
): Record<string, string> {
  const entries = Object.entries(map).filter(
    ([k, v]) => typeof k === 'string' && k.trim().length > 0 && typeof v === 'string' && v.trim().length > 0
  );
  if (entries.length <= maxLen) {
    return Object.fromEntries(entries);
  }

  // Prefer keeping non-date-scoped Study keys and newest timestamps.
  entries.sort((a, b) => {
    const aKeep = keepKey && a[0] === keepKey ? 1 : 0;
    const bKeep = keepKey && b[0] === keepKey ? 1 : 0;
    if (aKeep !== bKeep) return bKeep - aKeep;

    const aDate = /\d{4}-\d{2}-\d{2}$/.test(a[0]) ? 1 : 0;
    const bDate = /\d{4}-\d{2}-\d{2}$/.test(b[0]) ? 1 : 0;
    // Retain non-recurring Study keys longer than old dated habit/health keys
    if (aDate !== bDate) return aDate - bDate;

    return parseIsoMs(b[1]) - parseIsoMs(a[1]);
  });
  return Object.fromEntries(entries.slice(0, maxLen));
}

function sanitizePointer(raw: unknown): ActiveRotationPointer | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<ActiveRotationPointer>;
  if (
    (p.sourceModule !== 'study' && p.sourceModule !== 'habit' && p.sourceModule !== 'health') ||
    typeof p.sourceRecordId !== 'string' ||
    !p.sourceRecordId.trim() ||
    typeof p.occurrenceKey !== 'string' ||
    !p.occurrenceKey.trim() ||
    typeof p.missionId !== 'string' ||
    !p.missionId.trim()
  ) {
    return null;
  }
  const sourceKind: RotationSourceKind =
    p.sourceKind === 'study_topic' ||
    p.sourceKind === 'study_plan_task' ||
    p.sourceKind === 'study_revision' ||
    p.sourceKind === 'habit' ||
    p.sourceKind === 'health_objective'
      ? p.sourceKind
      : p.sourceModule === 'habit'
        ? 'habit'
        : p.sourceModule === 'health'
          ? 'health_objective'
          : 'study_topic';
  const stage: StudyTopicStage | undefined =
    p.stage === 'theory' || p.stage === 'practice' || p.stage === 'pyq' ? p.stage : undefined;
  const canonicalKey = buildRotationOccurrenceKey(
    p.sourceModule,
    p.sourceRecordId,
    p.occurrenceKey
  );
  const osIndex =
    typeof p.osIndex === 'number' && Number.isInteger(p.osIndex) && p.osIndex >= 0 && p.osIndex < 3
      ? p.osIndex
      : getRotationOsIndex(p.sourceModule);

  return {
    sourceModule: p.sourceModule,
    sourceKind,
    sourceRecordId: p.sourceRecordId.trim(),
    occurrenceKey: p.occurrenceKey.trim(),
    canonicalKey,
    missionId: p.missionId.trim(),
    ...(stage ? { stage } : {}),
    scheduledDate: typeof p.scheduledDate === 'string' && p.scheduledDate ? p.scheduledDate : null,
    osIndex,
    slotId: typeof p.slotId === 'string' && p.slotId.trim() ? p.slotId.trim() : DEFAULT_ROTATION_SLOT_ID,
    assignedDateStr: typeof p.assignedDateStr === 'string' ? p.assignedDateStr : '',
    assignedAt: typeof p.assignedAt === 'string' ? p.assignedAt : '',
    assignedVersion:
      typeof p.assignedVersion === 'number' && Number.isFinite(p.assignedVersion)
        ? Math.max(0, Math.floor(p.assignedVersion))
        : 0,
    sessionStatus: p.sessionStatus === 'abandoned' ? 'abandoned' : 'active',
    abandonedAt: typeof p.abandonedAt === 'string' && p.abandonedAt ? p.abandonedAt : null,
    abandonmentCount:
      typeof p.abandonmentCount === 'number' && Number.isFinite(p.abandonmentCount) && p.abandonmentCount >= 0
        ? Math.floor(p.abandonmentCount)
        : 0,
    isManualOverride: Boolean(p.isManualOverride),
    resumeOsIndex:
      typeof p.resumeOsIndex === 'number' &&
      Number.isInteger(p.resumeOsIndex) &&
      p.resumeOsIndex >= 0 &&
      p.resumeOsIndex < ROTATION_OS_ORDER.length
        ? p.resumeOsIndex
        : null,
    sourceContentFingerprint:
      typeof p.sourceContentFingerprint === 'string' ? p.sourceContentFingerprint : undefined,
    assignedByDeviceId:
      typeof p.assignedByDeviceId === 'string' && p.assignedByDeviceId ? p.assignedByDeviceId : null,
    carriedOverFromDateStr:
      typeof p.carriedOverFromDateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.carriedOverFromDateStr)
        ? p.carriedOverFromDateStr
        : null,
  };
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && k.trim() && typeof v === 'string' && v.trim()) {
      out[k.trim()] = v.trim();
    }
  }
  return out;
}

function sanitizeUserOverrides(raw: unknown): RotationUserOverrides {
  const base = createEmptyUserOverrides();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;

  if (obj.manualOrderBySource && typeof obj.manualOrderBySource === 'object') {
    for (const [k, v] of Object.entries(obj.manualOrderBySource as Record<string, unknown>)) {
      if (typeof k === 'string' && k.trim() && typeof v === 'number' && Number.isFinite(v)) {
        base.manualOrderBySource[k.trim()] = v;
      }
    }
  }
  if (obj.manualPriorityBySource && typeof obj.manualPriorityBySource === 'object') {
    for (const [k, v] of Object.entries(obj.manualPriorityBySource as Record<string, unknown>)) {
      if (typeof k === 'string' && k.trim() && (v === 'high' || v === 'normal' || v === 'low')) {
        base.manualPriorityBySource[k.trim()] = v;
      }
    }
  }
  base.skippedOccurrences = sanitizeStringRecord(obj.skippedOccurrences);
  base.cancelledOccurrences = sanitizeStringRecord(obj.cancelledOccurrences);
  base.rescheduledOccurrences = sanitizeStringRecord(obj.rescheduledOccurrences);
  return base;
}

function sanitizeFairness(raw: unknown): RotationFairnessAnalytics {
  const base = createEmptyFairnessAnalytics();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const osNum = (rec: unknown, os: RotationOsId): number => {
    if (!rec || typeof rec !== 'object') return 0;
    const val = Number((rec as Record<string, unknown>)[os]);
    return Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  };
  const osStrOrNull = (rec: unknown, os: RotationOsId): string | null => {
    if (!rec || typeof rec !== 'object') return null;
    const val = (rec as Record<string, unknown>)[os];
    return typeof val === 'string' && val ? val : null;
  };
  base.assignedCounts = {
    study: osNum(obj.assignedCounts, 'study'),
    habit: osNum(obj.assignedCounts, 'habit'),
    health: osNum(obj.assignedCounts, 'health'),
  };
  base.pendingCounts = {
    study: osNum(obj.pendingCounts, 'study'),
    habit: osNum(obj.pendingCounts, 'habit'),
    health: osNum(obj.pendingCounts, 'health'),
  };
  base.lastSelectedAt = {
    study: osStrOrNull(obj.lastSelectedAt, 'study'),
    habit: osStrOrNull(obj.lastSelectedAt, 'habit'),
    health: osStrOrNull(obj.lastSelectedAt, 'health'),
  };
  if (obj.consecutiveSelections && typeof obj.consecutiveSelections === 'object') {
    const cs = obj.consecutiveSelections as Record<string, unknown>;
    const os = cs.os === 'study' || cs.os === 'habit' || cs.os === 'health' ? cs.os : null;
    const cnt = Number(cs.count);
    base.consecutiveSelections = {
      os,
      count: Number.isFinite(cnt) && cnt >= 0 ? Math.floor(cnt) : 0,
    };
  }
  base.skippedCount =
    typeof obj.skippedCount === 'number' && Number.isFinite(obj.skippedCount) && obj.skippedCount >= 0
      ? Math.floor(obj.skippedCount)
      : 0;
  base.blockedCount =
    typeof obj.blockedCount === 'number' && Number.isFinite(obj.blockedCount) && obj.blockedCount >= 0
      ? Math.floor(obj.blockedCount)
      : 0;
  base.starvationWarnings = Array.isArray(obj.starvationWarnings)
    ? (obj.starvationWarnings as RotationStarvationWarning[]).filter(
        (w) =>
          w &&
          (w.os === 'study' || w.os === 'habit' || w.os === 'health') &&
          typeof w.message === 'string'
      )
    : [];
  return base;
}

function sanitizeAuditLog(raw: unknown): RotationSelectionAuditEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e): e is RotationSelectionAuditEntry =>
        Boolean(
          e &&
            typeof e === 'object' &&
            (e.sourceOs === 'study' || e.sourceOs === 'habit' || e.sourceOs === 'health') &&
            typeof e.sourceTaskId === 'string' &&
            typeof e.occurrenceKey === 'string' &&
            typeof e.selectedAt === 'string'
        )
    )
    .slice(-MAX_SELECTION_AUDIT_ENTRIES);
}

export function sanitizeRotationState(
  raw: unknown,
  expectedUserId: string,
  fallbackDateStr: string,
  nowIso: string = new Date().toISOString()
): SequentialRotationState {
  const uid = (expectedUserId || '').trim();
  const base = createInitialRotationState(uid, fallbackDateStr, nowIso);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  // Strictly enforce UID isolation — never reuse another user's rotation cursor or tombstones
  if (typeof obj.userId === 'string' && obj.userId.trim() && obj.userId.trim() !== uid) {
    return base;
  }

  const nextOsIndexRaw = Number(obj.nextOsIndex);
  const nextOsIndex =
    Number.isInteger(nextOsIndexRaw) && nextOsIndexRaw >= 0 && nextOsIndexRaw < ROTATION_OS_ORDER.length
      ? nextOsIndexRaw
      : 0;

  const isOs = (v: unknown): v is RotationOsId =>
    v === 'study' || v === 'habit' || v === 'health';

  const completedMap = sanitizeStringRecord(obj.completedOccurrences);
  const activePointer = sanitizePointer(obj.activePointer);
  const versionRaw = Number(obj.version);
  const version = Number.isFinite(versionRaw) && versionRaw >= 0 ? Math.floor(versionRaw) : 0;

  return {
    schemaVersion: 1,
    userId: uid,
    slotId:
      typeof obj.slotId === 'string' && obj.slotId.trim()
        ? obj.slotId.trim()
        : DEFAULT_ROTATION_SLOT_ID,
    nextOsIndex,
    lastSelectedOs: isOs(obj.lastSelectedOs) ? obj.lastSelectedOs : null,
    lastCompletedOs: isOs(obj.lastCompletedOs) ? obj.lastCompletedOs : null,
    activePointer,
    dateStr:
      typeof obj.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dateStr)
        ? obj.dateStr
        : fallbackDateStr,
    assignedOccurrenceKeys: boundStringList(
      Array.isArray(obj.assignedOccurrenceKeys) ? (obj.assignedOccurrenceKeys as string[]) : [],
      MAX_ASSIGNED_OCCURRENCE_KEYS
    ),
    completedOccurrences: boundCompletedOccurrences(completedMap, activePointer?.canonicalKey),
    previousDayIncompleteKeys: boundStringList(
      Array.isArray(obj.previousDayIncompleteKeys)
        ? (obj.previousDayIncompleteKeys as string[])
        : [],
      MAX_ASSIGNED_OCCURRENCE_KEYS
    ),
    userOverrides: sanitizeUserOverrides(obj.userOverrides),
    fairness: sanitizeFairness(obj.fairness),
    selectionAuditLog: sanitizeAuditLog(obj.selectionAuditLog),
    processedRequestIds: boundStringList(
      Array.isArray(obj.processedRequestIds) ? (obj.processedRequestIds as string[]) : [],
      MAX_PROCESSED_REQUEST_IDS
    ),
    version,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
  };
}

/* ─── Monotonic Offline / Multi-Tab / Out-of-Order Merge ────────────────────── */

/**
 * Safely merges two rotation states (e.g., local offline state vs server response,
 * or two browser tabs).
 *
 * Guarantees:
 * - `completedOccurrences` is a monotonic union — stale snapshots NEVER resurrect completed tasks.
 * - `assignedOccurrenceKeys` and `processedRequestIds` form bounded unions.
 * - Higher `version` (or newer `updatedAt` when versions tie) governs cursor & active pointer.
 * - If the winning active pointer is present in the merged `completedOccurrences` union,
 *   the active pointer is cleared and `nextOsIndex` advances cleanly past that OS.
 */
export function mergeRotationStatesMonotonic(
  current: SequentialRotationState,
  incoming: SequentialRotationState
): SequentialRotationState {
  if (current.userId !== incoming.userId) {
    return current;
  }

  // Merge monotonic completed tombstones (preserve newest confirmed completion timestamp)
  const mergedCompleted: Record<string, string> = { ...current.completedOccurrences };
  for (const [key, ts] of Object.entries(incoming.completedOccurrences)) {
    const existingTs = mergedCompleted[key];
    if (!existingTs || parseIsoMs(ts) > parseIsoMs(existingTs)) {
      mergedCompleted[key] = ts;
    }
  }

  const mergedAssigned = boundStringList(
    [...current.assignedOccurrenceKeys, ...incoming.assignedOccurrenceKeys],
    MAX_ASSIGNED_OCCURRENCE_KEYS
  );
  const mergedRequestIds = boundStringList(
    [...current.processedRequestIds, ...incoming.processedRequestIds],
    MAX_PROCESSED_REQUEST_IDS
  );

  const incomingWins =
    incoming.version > current.version ||
    (incoming.version === current.version &&
      parseIsoMs(incoming.updatedAt) > parseIsoMs(current.updatedAt));

  const winner = incomingWins ? incoming : current;
  const loser = incomingWins ? current : incoming;

  let activePointer = winner.activePointer;
  // Multi-device lock arbitration: if winner has no activePointer at the exact same version
  // and loser already acquired a lock at that version, retain current's lock only when versions tie
  if (!activePointer && loser.activePointer && incoming.version === current.version) {
    activePointer = loser.activePointer;
  }

  let nextOsIndex = winner.nextOsIndex;
  let lastCompletedOs = winner.lastCompletedOs ?? loser.lastCompletedOs;

  // Merge userOverrides monotonically (keeps skips/cancels/reschedules + newest manual order)
  const curOv = current.userOverrides ?? createEmptyUserOverrides();
  const incOv = incoming.userOverrides ?? createEmptyUserOverrides();
  const winOv = winner.userOverrides ?? createEmptyUserOverrides();
  const loseOv = loser.userOverrides ?? createEmptyUserOverrides();
  const mergedOverrides: RotationUserOverrides = {
    manualOrderBySource: { ...loseOv.manualOrderBySource, ...winOv.manualOrderBySource },
    manualPriorityBySource: { ...loseOv.manualPriorityBySource, ...winOv.manualPriorityBySource },
    skippedOccurrences: { ...curOv.skippedOccurrences, ...incOv.skippedOccurrences },
    cancelledOccurrences: { ...curOv.cancelledOccurrences, ...incOv.cancelledOccurrences },
    rescheduledOccurrences: { ...loseOv.rescheduledOccurrences, ...winOv.rescheduledOccurrences },
  };

  // Never allow a merged completed/skipped/cancelled tombstone to keep an occurrence active
  if (
    activePointer &&
    (mergedCompleted[activePointer.canonicalKey] ||
      mergedOverrides.skippedOccurrences[activePointer.canonicalKey] ||
      mergedOverrides.cancelledOccurrences[activePointer.canonicalKey])
  ) {
    if (mergedCompleted[activePointer.canonicalKey]) {
      lastCompletedOs = activePointer.sourceModule;
    }
    nextOsIndex =
      activePointer.isManualOverride &&
      typeof activePointer.resumeOsIndex === 'number' &&
      activePointer.resumeOsIndex >= 0
        ? activePointer.resumeOsIndex
        : getNextRotationOsIndex(activePointer.sourceModule);
    activePointer = null;
  }

  // Merge audit log monotonically deduplicated by requestId + selectedAt + occurrenceKey
  const auditSeen = new Set<string>();
  const mergedAudit: RotationSelectionAuditEntry[] = [];
  for (const entry of [
    ...(current.selectionAuditLog ?? []),
    ...(incoming.selectionAuditLog ?? []),
  ]) {
    const k = `${entry.requestId}|${entry.selectedAt}|${entry.sourceTaskId}|${entry.occurrenceKey}`;
    if (!auditSeen.has(k)) {
      auditSeen.add(k);
      mergedAudit.push(entry);
    }
  }
  mergedAudit.sort((a, b) => parseIsoMs(a.selectedAt) - parseIsoMs(b.selectedAt));

  const mergedPrevIncomplete = boundStringList(
    [
      ...(current.previousDayIncompleteKeys ?? []),
      ...(incoming.previousDayIncompleteKeys ?? []),
    ].filter((k) => !mergedCompleted[k]),
    MAX_ASSIGNED_OCCURRENCE_KEYS
  );

  return {
    schemaVersion: 1,
    userId: current.userId,
    slotId: winner.slotId ?? loser.slotId ?? DEFAULT_ROTATION_SLOT_ID,
    nextOsIndex,
    lastSelectedOs: winner.lastSelectedOs ?? loser.lastSelectedOs,
    lastCompletedOs,
    activePointer,
    dateStr: winner.dateStr >= loser.dateStr ? winner.dateStr : loser.dateStr,
    assignedOccurrenceKeys: mergedAssigned,
    completedOccurrences: boundCompletedOccurrences(mergedCompleted, activePointer?.canonicalKey),
    previousDayIncompleteKeys: mergedPrevIncomplete,
    userOverrides: mergedOverrides,
    fairness: winner.fairness ?? loser.fairness ?? createEmptyFairnessAnalytics(),
    selectionAuditLog: mergedAudit.slice(-MAX_SELECTION_AUDIT_ENTRIES),
    processedRequestIds: mergedRequestIds,
    version: Math.max(current.version, incoming.version),
    updatedAt:
      parseIsoMs(incoming.updatedAt) >= parseIsoMs(current.updatedAt)
        ? incoming.updatedAt
        : current.updatedAt,
  };
}

/* ─── Deterministic Source OS Queue Builders ────────────────────────────────── */

function isStudyTopicCompleted(topic: StudyTopic): boolean {
  return Boolean(topic.theory && topic.practice && topic.pyq);
}

function getNextPendingStudyStage(topic: StudyTopic): StudyTopicStage | null {
  for (const stage of STAGE_ORDER) {
    if (!topic[stage]) return stage;
  }
  return null;
}

function buildSubjectOrderMap(subjects: readonly StudySubject[]): Map<string, { order: number; code: string }> {
  const active = (Array.isArray(subjects) ? subjects : []).filter((s) => s && !s.deletedAt);
  const sorted = [...active].sort((a, b) => {
    const explicit = compareOptionalOrder(a, b);
    if (explicit !== 0) return explicit;
    const codeCmp = compareStringAsc(a.code, b.code);
    if (codeCmp !== 0) return codeCmp;
    const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
    if (createdCmp !== 0) return createdCmp;
    return compareStringAsc(a.id, b.id);
  });
  const map = new Map<string, { order: number; code: string }>();
  sorted.forEach((s, idx) => {
    map.set(s.code, { order: idx, code: s.code });
  });
  return map;
}

function compareStudyTopicsDeterministically(
  a: StudyTopic,
  b: StudyTopic,
  subjectOrder: Map<string, { order: number; code: string }>
): number {
  const sa = subjectOrder.get(a.subjectCode);
  const sb = subjectOrder.get(b.subjectCode);
  if (sa && sb && sa.order !== sb.order) return sa.order - sb.order;
  if (sa && !sb) return -1;
  if (!sa && sb) return 1;
  const subCodeCmp = compareStringAsc(a.subjectCode, b.subjectCode);
  if (subCodeCmp !== 0) return subCodeCmp;

  const explicit = compareOptionalOrder(a, b);
  if (explicit !== 0) return explicit;

  const unitCmp = compareStringAsc(a.unit, b.unit);
  if (unitCmp !== 0) return unitCmp;

  const topicCmp = compareStringAsc(a.topic, b.topic);
  if (topicCmp !== 0) return topicCmp;

  const subtopicCmp = compareStringAsc(a.subtopic, b.subtopic);
  if (subtopicCmp !== 0) return subtopicCmp;

  const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
  if (createdCmp !== 0) return createdCmp;

  return compareStringAsc(a.id, b.id);
}

/**
 * Builds the deterministic Study OS pending-task queue:
 * 1. Due/overdue Study Plan Tasks in explicit order / scheduledDate / startTime / createdAt / id.
 * 2. Due/overdue Study Revisions in scheduled date / explicit order / repetition / createdAt / id.
 * 3. Incomplete Study Topics in strict subject -> orderIndex/position/sequence/rowIndex ->
 *    unit/chapter -> topic -> subtopic -> createdAt -> id order (next pending stage only).
 *    Topics already completed (`theory && practice && pyq`) or deleted are strictly skipped.
 *    Also avoids duplicating a topic already represented by an active Study Plan Task.
 */
export function buildOrderedStudyQueue(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  subjects?: readonly StudySubject[];
  topics?: readonly StudyTopic[];
  planTasks?: readonly StudyPlanTask[];
  revisions?: readonly StudyRevision[];
  completedOccurrences?: Readonly<Record<string, string>>;
}): RotationCandidate[] {
  const {
    userId,
    todayStr,
    timezone,
    subjects = [],
    topics = [],
    planTasks = [],
    revisions = [],
    completedOccurrences = {},
  } = params;

  const out: RotationCandidate[] = [];
  const planTaskOwnedTopicIds = new Set<string>();
  const seenKeys = new Set<string>();
  let orderCounter = 0;

  // 1. Active due/overdue Study Plan Tasks
  const eligiblePlanTasks = (Array.isArray(planTasks) ? planTasks : [])
    .filter((pt) => {
      if (!pt || pt.deletedAt || pt.status === 'skipped' || pt.status === 'completed') return false;
      if (pt.userId && pt.userId !== userId) return false;
      const schedKey = toLocalDateKey(pt.scheduledDate, timezone);
      if (schedKey && schedKey > todayStr && pt.status !== 'in_progress') return false;
      const occKey = `plan_task:${schedKey || 'original'}`;
      const canonical = buildRotationOccurrenceKey('study', pt.id, occKey);
      if (completedOccurrences[canonical]) return false;
      return true;
    })
    .sort((a, b) => {
      const explicit = compareOptionalOrder(a, b);
      if (explicit !== 0) return explicit;
      const dateCmp = compareStringAsc(
        toLocalDateKey(a.scheduledDate, timezone) || '9999-99-99',
        toLocalDateKey(b.scheduledDate, timezone) || '9999-99-99'
      );
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = compareStringAsc(a.startTime || '99:99', b.startTime || '99:99');
      if (timeCmp !== 0) return timeCmp;
      const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return compareStringAsc(a.id, b.id);
    });

  for (const pt of eligiblePlanTasks) {
    const schedKey = toLocalDateKey(pt.scheduledDate, timezone);
    const occKey = `plan_task:${schedKey || 'original'}`;
    const canonical = buildRotationOccurrenceKey('study', pt.id, occKey);
    if (seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);
    if (pt.topicId) planTaskOwnedTopicIds.add(pt.topicId);

    const isOverdue = Boolean(schedKey && schedKey < todayStr);
    const identity: RotationOccurrenceIdentity = {
      sourceModule: 'study',
      sourceKind: 'study_plan_task',
      sourceRecordId: pt.id,
      occurrenceKey: occKey,
      canonicalKey: canonical,
      missionId: `study_plan_task:${pt.id}`,
      scheduledDate: schedKey,
    };
    const mission: DailyMission = {
      missionId: identity.missionId,
      sourceType: 'study_plan_task',
      sourceId: pt.id,
      sourceSubId: pt.planId || null,
      userId,
      title: pt.title,
      description: pt.description?.trim() || 'Scheduled Study Plan task',
      category: 'study',
      sector: 'study',
      priority: isOverdue ? 'P0' : 'P2',
      priorityRank: isOverdue ? 0 : 2,
      importanceScore: pt.priority === 'high' ? 22 : pt.priority === 'medium' ? 12 : 6,
      status: isOverdue ? 'overdue' : pt.status === 'in_progress' ? 'in_progress' : 'pending',
      isRecurring: false,
      scheduledDate: schedKey,
      dueDate: schedKey,
      isOverdue,
      isDueToday: schedKey === todayStr,
      isImportant: pt.priority === 'high',
      estimatedMinutes: pt.estimatedMinutes > 0 ? Math.min(480, Math.round(pt.estimatedMinutes)) : null,
      progress: { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'complete_study_plan_task',
        sourceId: pt.id,
        sourceSubId: pt.planId || null,
        canQuickComplete: true,
        label: 'Complete Plan Task',
      },
      navigationTarget: { tab: 'study', topicId: pt.topicId || null, subTab: 'plans' },
      rewardReference: null,
      completedAt: null,
      createdAt: pt.createdAt,
      updatedAt: pt.updatedAt,
      tags: ['study_plan_task', 'rotation'],
    };
    out.push({ identity, sortOrder: orderCounter++, mission, sourceUpdatedAt: pt.updatedAt });
  }

  // 2. Due/overdue Study Revisions (recurring spaced-repetition occurrences)
  const eligibleRevisions = (Array.isArray(revisions) ? revisions : [])
    .filter((rev) => {
      if (!rev || rev.deletedAt || rev.status === 'mastered') return false;
      if (rev.userId && rev.userId !== userId) return false;
      const nextKey = toLocalDateKey(rev.nextRevisionAt, timezone);
      const lastStudiedKey = toLocalDateKey(rev.lastStudiedAt, timezone);
      if (lastStudiedKey === todayStr && nextKey && nextKey > todayStr) return false;
      if (nextKey && nextKey > todayStr) return false;
      const rep = Math.max(1, Number(rev.repetition) || 1);
      const occKey = `revision:rep${rep}:${nextKey || todayStr}`;
      const canonical = buildRotationOccurrenceKey('study', rev.id, occKey);
      if (completedOccurrences[canonical]) return false;
      return true;
    })
    .sort((a, b) => {
      const explicit = compareOptionalOrder(a, b);
      if (explicit !== 0) return explicit;
      const nextCmp = compareStringAsc(
        toLocalDateKey(a.nextRevisionAt, timezone) || '9999-99-99',
        toLocalDateKey(b.nextRevisionAt, timezone) || '9999-99-99'
      );
      if (nextCmp !== 0) return nextCmp;
      const repCmp = (Number(a.repetition) || 0) - (Number(b.repetition) || 0);
      if (repCmp !== 0) return repCmp;
      const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return compareStringAsc(a.id, b.id);
    });

  for (const rev of eligibleRevisions) {
    const nextKey = toLocalDateKey(rev.nextRevisionAt, timezone);
    const rep = Math.max(1, Number(rev.repetition) || 1);
    const occKey = `revision:rep${rep}:${nextKey || todayStr}`;
    const canonical = buildRotationOccurrenceKey('study', rev.id, occKey);
    if (seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);

    const isOverdue = Boolean(nextKey && nextKey < todayStr);
    const identity: RotationOccurrenceIdentity = {
      sourceModule: 'study',
      sourceKind: 'study_revision',
      sourceRecordId: rev.id,
      occurrenceKey: occKey,
      canonicalKey: canonical,
      missionId: `study_revision:${rev.id}`,
      scheduledDate: nextKey,
    };
    const mission: DailyMission = {
      missionId: identity.missionId,
      sourceType: 'study_revision',
      sourceId: rev.id,
      sourceSubId: rev.topicId || null,
      userId,
      title: `Revise: ${rev.topicTitle}`,
      description: `${rev.subjectCode} · Rep ${rep} · Interval ${rev.intervalDays}d (${rev.difficulty})`,
      category: 'study',
      sector: 'study',
      priority: isOverdue ? 'P0' : 'P3',
      priorityRank: isOverdue ? 0 : 3,
      importanceScore: isOverdue ? 26 : 16,
      status: isOverdue ? 'overdue' : 'pending',
      isRecurring: true,
      scheduledDate: nextKey,
      dueDate: nextKey,
      isOverdue,
      isDueToday: nextKey === todayStr,
      isImportant: isOverdue,
      estimatedMinutes: 20,
      progress: { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'record_study_recall',
        sourceId: rev.id,
        sourceSubId: rev.topicId || null,
        canQuickComplete: true,
        label: 'Log Recall',
      },
      navigationTarget: {
        tab: 'study',
        subjectCode: rev.subjectCode,
        topicId: rev.topicId || null,
        subTab: 'revisions',
      },
      rewardReference: null,
      completedAt: null,
      createdAt: rev.createdAt,
      updatedAt: rev.updatedAt,
      tags: ['revision', rev.subjectCode, 'rotation'],
    };
    out.push({ identity, sortOrder: orderCounter++, mission, sourceUpdatedAt: rev.updatedAt });
  }

  // 3. Ordered pending Study Topics (respects subject -> explicit order/rowIndex -> unit -> topic -> subtopic)
  const subjectOrder = buildSubjectOrderMap(subjects);
  const eligibleTopics = (Array.isArray(topics) ? topics : [])
    .filter((t) => {
      if (!t || t.deletedAt) return false;
      if (t.userId && t.userId !== userId) return false;
      if (isStudyTopicCompleted(t)) return false;
      if (planTaskOwnedTopicIds.has(t.id)) return false;
      return true;
    })
    .sort((a, b) => compareStudyTopicsDeterministically(a, b, subjectOrder));

  for (const topic of eligibleTopics) {
    // Select next pending stage that is NOT already recorded complete in completedOccurrences
    const nextStage = STAGE_ORDER.find((st) => {
      if (topic[st]) return false;
      const key = buildRotationOccurrenceKey('study', topic.id, `topic_stage:${st}`);
      return !completedOccurrences[key];
    });
    if (!nextStage) continue;

    const occKey = `topic_stage:${nextStage}`;
    const canonical = buildRotationOccurrenceKey('study', topic.id, occKey);
    if (seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);

    const stagesDone =
      Number(Boolean(topic.theory)) + Number(Boolean(topic.practice)) + Number(Boolean(topic.pyq));
    const stageLabel = nextStage === 'pyq' ? 'PYQ' : nextStage[0].toUpperCase() + nextStage.slice(1);
    const topicLabel = topic.subtopic?.trim() ? `${topic.topic} — ${topic.subtopic}` : topic.topic;

    const identity: RotationOccurrenceIdentity = {
      sourceModule: 'study',
      sourceKind: 'study_topic',
      sourceRecordId: topic.id,
      occurrenceKey: occKey,
      canonicalKey: canonical,
      missionId: `study_topic:${topic.id}:${nextStage}`,
      stage: nextStage,
      scheduledDate: todayStr,
    };

    const mission: DailyMission = {
      missionId: identity.missionId,
      sourceType: 'study_topic',
      sourceId: topic.id,
      sourceSubId: nextStage,
      userId,
      title: `${topicLabel} (${stageLabel})`,
      description: `${topic.subjectCode} · ${topic.unit} · Stage ${stagesDone}/3`,
      category: 'study',
      sector: 'study',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: topic.priority === 'High' ? 20 : topic.priority === 'Medium' ? 12 : 6,
      status: stagesDone > 0 ? 'in_progress' : 'pending',
      isRecurring: false,
      scheduledDate: null,
      dueDate: null,
      isOverdue: false,
      isDueToday: false,
      isImportant: topic.priority === 'High',
      estimatedMinutes: nextStage === 'pyq' ? 35 : 30,
      progress: {
        current: stagesDone,
        target: 3,
        percent: Math.round((stagesDone / 3) * 100),
        unit: 'stages',
      },
      completionAction: {
        kind: 'complete_study_topic_stage',
        sourceId: topic.id,
        sourceSubId: nextStage,
        stage: nextStage,
        canQuickComplete: true,
        label: `Complete ${stageLabel}`,
      },
      navigationTarget: {
        tab: 'study',
        subjectCode: topic.subjectCode,
        topicId: topic.id,
        subTab: 'syllabus',
      },
      rewardReference: null,
      completedAt: null,
      createdAt: topic.createdAt,
      updatedAt: topic.updatedAt,
      tags: ['syllabus', topic.subjectCode, nextStage, 'rotation'],
    };

    out.push({ identity, sortOrder: orderCounter++, mission, sourceUpdatedAt: topic.updatedAt });
  }

  return out;
}

/**
 * Builds the deterministic Habit OS pending-task queue for `todayStr`:
 * - Honors optional `orderIndex`/`position`/`sequence`/`order`, then `reminderTime`, `createdAt`, `id`.
 * - Enforces `archived`/`deletedAt`, `customDays`, and weekly `targetDaysPerWeek`.
 * - Excludes habits already completed on `todayStr` (either in `habit.completedDates`
 *   OR in monotonic `completedOccurrences`).
 * - Recurring habits remain eligible automatically on future scheduled days.
 */
export function buildOrderedHabitQueue(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  habits?: readonly Habit[];
  completedOccurrences?: Readonly<Record<string, string>>;
}): RotationCandidate[] {
  const { userId, todayStr, timezone, habits = [], completedOccurrences = {} } = params;
  const todayDow = getDayOfWeekForDateKey(todayStr, timezone);
  const weekKeys = new Set(getWeekDatesUpToToday(todayStr));
  const seenKeys = new Set<string>();

  const sortedHabits = (Array.isArray(habits) ? habits : [])
    .filter((h) => {
      if (!h || h.archived || h.deletedAt) return false;
      if (h.userId && h.userId !== userId) return false;
      return true;
    })
    .sort((a, b) => {
      const explicit = compareOptionalOrder(a, b);
      if (explicit !== 0) return explicit;
      const reminderCmp = compareStringAsc(a.reminderTime || '99:99', b.reminderTime || '99:99');
      if (reminderCmp !== 0) return reminderCmp;
      const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return compareStringAsc(a.id, b.id);
    });

  const out: RotationCandidate[] = [];
  let orderCounter = 0;

  for (const habit of sortedHabits) {
    const completedDates = Array.isArray(habit.completedDates) ? habit.completedDates : [];
    if (completedDates.includes(todayStr)) continue;

    if (habit.frequency === 'custom') {
      const days = Array.isArray(habit.customDays) ? habit.customDays : [];
      if (!days.includes(todayDow)) continue;
    }

    const doneThisWeek = completedDates.filter((d: string) => weekKeys.has(d)).length;
    const weeklyTarget = Math.max(1, Math.min(7, Number(habit.targetDaysPerWeek) || 7));
    if (habit.frequency === 'weekly' && doneThisWeek >= weeklyTarget) {
      continue;
    }

    const occKey = todayStr;
    const canonical = buildRotationOccurrenceKey('habit', habit.id, occKey);
    if (completedOccurrences[canonical] || seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);

    const identity: RotationOccurrenceIdentity = {
      sourceModule: 'habit',
      sourceKind: 'habit',
      sourceRecordId: habit.id,
      occurrenceKey: occKey,
      canonicalKey: canonical,
      missionId: `habit:${habit.id}:${todayStr}`,
      scheduledDate: todayStr,
    };

    const mission: DailyMission = {
      missionId: identity.missionId,
      sourceType: 'habit',
      sourceId: habit.id,
      sourceSubId: todayStr,
      userId,
      title: habit.title,
      description:
        habit.frequency === 'weekly'
          ? `Weekly target ${doneThisWeek}/${weeklyTarget} · ${habit.category || 'Habit'}`
          : `${habit.category || 'Daily habit'}${habit.reminderTime ? ` · ${habit.reminderTime}` : ''}`,
      category: 'habits',
      sector: 'life_os',
      priority: 'P4',
      priorityRank: 4,
      importanceScore: 10,
      status: 'pending',
      isRecurring: true,
      scheduledDate: todayStr,
      dueDate: todayStr,
      isOverdue: false,
      isDueToday: true,
      isImportant: false,
      estimatedMinutes: 10,
      progress:
        habit.frequency === 'weekly'
          ? {
              current: Math.min(doneThisWeek, weeklyTarget),
              target: weeklyTarget,
              percent: Math.min(100, Math.round((doneThisWeek / weeklyTarget) * 100)),
              unit: 'days/wk',
            }
          : { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'toggle_habit',
        sourceId: habit.id,
        sourceSubId: todayStr,
        dateStr: todayStr,
        canQuickComplete: true,
        label: 'Check In',
      },
      navigationTarget: { tab: 'habits' },
      rewardReference: null,
      completedAt: null,
      createdAt: habit.createdAt,
      updatedAt: habit.updatedAt,
      tags: ['habit', habit.frequency, 'rotation'],
    };

    out.push({ identity, sortOrder: orderCounter++, mission, sourceUpdatedAt: habit.updatedAt });
  }

  return out;
}

function isHealthObjectiveScheduledForDate(obj: UserConfiguredObjective, todayStr: string): boolean {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return true;
  const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();

  switch (obj.schedule) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekends':
      return dow === 0 || dow === 6;
    case 'weekly':
      return Array.isArray(obj.daysOfWeek) ? obj.daysOfWeek.includes(dow) : dow === 1;
    case 'once':
      return Boolean(obj.scheduledDate && obj.scheduledDate <= todayStr);
    default:
      return true;
  }
}

/**
 * Builds the deterministic Health OS pending-task queue for `todayStr`:
 * - Honors optional `orderIndex`/`position`/`sequence`/`order`, then `scheduledDate`, `createdAt`, `id`.
 * - Enforces `kind === 'health'`, `archived`, `deletedAt`, and recurrence rules.
 * - Excludes occurrences already completed for `todayStr` (or `obj.scheduledDate` for `once`).
 * - Recurring Health routines automatically become eligible again on their next scheduled date.
 */
export function buildOrderedHealthQueue(params: {
  userId: string;
  todayStr: string;
  objectives?: readonly UserConfiguredObjective[];
  completedOccurrences?: Readonly<Record<string, string>>;
}): RotationCandidate[] {
  const { userId, todayStr, objectives = [], completedOccurrences = {} } = params;
  const seenKeys = new Set<string>();

  const sortedObjs = (Array.isArray(objectives) ? objectives : [])
    .filter((o) => {
      if (!o || o.kind !== 'health' || o.archived || o.deletedAt) return false;
      if (o.userId && o.userId !== userId) return false;
      return true;
    })
    .sort((a, b) => {
      const explicit = compareOptionalOrder(a, b);
      if (explicit !== 0) return explicit;
      const schedCmp = compareStringAsc(a.scheduledDate || '9999-99-99', b.scheduledDate || '9999-99-99');
      if (schedCmp !== 0) return schedCmp;
      const createdCmp = compareStringAsc(a.createdAt, b.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return compareStringAsc(a.id, b.id);
    });

  const out: RotationCandidate[] = [];
  let orderCounter = 0;

  for (const obj of sortedObjs) {
    if (!isHealthObjectiveScheduledForDate(obj, todayStr)) continue;
    const completedDates = Array.isArray(obj.completedDates) ? obj.completedDates : [];

    // For `once`, the occurrence identity is anchored to its original scheduledDate
    // so completing it once excludes it permanently (never re-appears tomorrow).
    const occKey = obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr;
    if (obj.schedule === 'once') {
      if (completedDates.includes(occKey) || completedDates.includes(todayStr)) continue;
    } else if (completedDates.includes(todayStr)) {
      continue;
    }

    const canonical = buildRotationOccurrenceKey('health', obj.id, occKey);
    if (completedOccurrences[canonical] || seenKeys.has(canonical)) continue;
    seenKeys.add(canonical);

    const isOnceOverdue =
      obj.schedule === 'once' && Boolean(obj.scheduledDate && obj.scheduledDate < todayStr);
    const targetProgress =
      typeof obj.targetProgress === 'number' && Number.isFinite(obj.targetProgress) && obj.targetProgress > 1
        ? Math.round(obj.targetProgress)
        : 1;
    const rawProgress = obj.progressByDate?.[todayStr] ?? 0;
    const clampedProgress = Math.max(0, Math.min(targetProgress, Number.isFinite(rawProgress) ? rawProgress : 0));
    const isPartial = targetProgress > 1 && clampedProgress > 0 && clampedProgress < targetProgress;

    const identity: RotationOccurrenceIdentity = {
      sourceModule: 'health',
      sourceKind: 'health_objective',
      sourceRecordId: obj.id,
      occurrenceKey: occKey,
      canonicalKey: canonical,
      missionId: `health_objective:${obj.id}:${todayStr}`,
      scheduledDate: obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr,
    };

    const mission: DailyMission = {
      missionId: identity.missionId,
      sourceType: 'health_objective',
      sourceId: obj.id,
      sourceSubId: todayStr,
      userId,
      title: obj.title,
      description: obj.description?.trim() || 'Personal wellness goal (user-configured)',
      category: 'health',
      sector: 'life_os',
      priority: isOnceOverdue ? 'P1' : 'P4',
      priorityRank: isOnceOverdue ? 1 : 4,
      importanceScore: obj.importance === 'high' ? 14 : obj.importance === 'medium' ? 8 : 4,
      status: isOnceOverdue ? 'overdue' : isPartial ? 'in_progress' : 'pending',
      isPartiallyCompleted: isPartial,
      isRecurring: obj.schedule !== 'once',
      scheduledDate: identity.scheduledDate,
      dueDate: identity.scheduledDate,
      isOverdue: isOnceOverdue,
      isDueToday: !isOnceOverdue,
      isImportant: obj.importance === 'high',
      estimatedMinutes:
        obj.estimatedMinutes && obj.estimatedMinutes > 0 ? Math.round(obj.estimatedMinutes) : 15,
      progress: {
        current: clampedProgress,
        target: targetProgress,
        percent: Math.round((clampedProgress / targetProgress) * 100),
        unit: targetProgress > 1 ? obj.progressUnit || 'units' : undefined,
      },
      completionAction: {
        kind: 'complete_user_objective',
        sourceId: obj.id,
        sourceSubId: todayStr,
        dateStr: todayStr,
        canQuickComplete: true,
        label: 'Mark Done',
      },
      navigationTarget: { tab: 'daily_missions', subTab: 'health' },
      rewardReference: null,
      completedAt: null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
      tags: ['health', 'user_configured', obj.schedule, 'rotation'],
    };

    out.push({ identity, sortOrder: orderCounter++, mission, sourceUpdatedAt: obj.updatedAt });
  }

  return out;
}

export function buildAllRotationQueues(
  sources: RotationSourceDataset,
  completedOccurrences: Readonly<Record<string, string>> = {}
): RotationQueueSnapshot {
  const study = buildOrderedStudyQueue({
    userId: sources.userId,
    todayStr: sources.todayStr,
    timezone: sources.timezone,
    subjects: sources.studySubjects,
    topics: sources.studyTopics,
    planTasks: sources.studyPlanTasks,
    revisions: sources.studyRevisions,
    completedOccurrences,
  });
  const habit = buildOrderedHabitQueue({
    userId: sources.userId,
    todayStr: sources.todayStr,
    timezone: sources.timezone,
    habits: sources.habits,
    completedOccurrences,
  });
  const health = buildOrderedHealthQueue({
    userId: sources.userId,
    todayStr: sources.todayStr,
    objectives: sources.healthObjectives,
    completedOccurrences,
  });

  return {
    study,
    habit,
    health,
    counts: {
      study: study.length,
      habit: habit.length,
      health: health.length,
    },
    totalEligible: study.length + habit.length + health.length,
  };
}

/* ─── Authoritative Source Status Check ─────────────────────────────────────── */

export type SourceOccurrenceVerification =
  | 'pending'
  | 'completed'
  | 'removed'
  | 'not_scheduled_today';

export function verifyRotationPointerInSources(
  pointer: ActiveRotationPointer,
  sources: RotationSourceDataset
): SourceOccurrenceVerification {
  const { userId, todayStr, timezone } = sources;

  switch (pointer.sourceKind) {
    case 'study_topic': {
      const topic = (sources.studyTopics ?? []).find(
        (t) => t && t.id === pointer.sourceRecordId && (!t.userId || t.userId === userId)
      );
      if (!topic || topic.deletedAt) return 'removed';
      if (isStudyTopicCompleted(topic)) return 'completed';
      if (pointer.stage && topic[pointer.stage]) return 'completed';
      return 'pending';
    }
    case 'study_plan_task': {
      const pt = (sources.studyPlanTasks ?? []).find(
        (t) => t && t.id === pointer.sourceRecordId && (!t.userId || t.userId === userId)
      );
      if (!pt || pt.deletedAt || pt.status === 'skipped') return 'removed';
      if (pt.status === 'completed') return 'completed';
      const schedKey = toLocalDateKey(pt.scheduledDate, timezone);
      if (schedKey && schedKey > todayStr && pt.status !== 'in_progress') {
        return 'not_scheduled_today';
      }
      return 'pending';
    }
    case 'study_revision': {
      const rev = (sources.studyRevisions ?? []).find(
        (r) => r && r.id === pointer.sourceRecordId && (!r.userId || r.userId === userId)
      );
      if (!rev || rev.deletedAt) return 'removed';
      if (rev.status === 'mastered') return 'completed';
      const nextKey = toLocalDateKey(rev.nextRevisionAt, timezone);
      const lastStudiedKey = toLocalDateKey(rev.lastStudiedAt, timezone);
      const repMatch = /^revision:rep(\d+):/.exec(pointer.occurrenceKey);
      const expectedRep = repMatch ? Number(repMatch[1]) : null;
      if (expectedRep !== null && (Number(rev.repetition) || 1) > expectedRep) {
        return 'completed';
      }
      if (lastStudiedKey === todayStr && nextKey && nextKey > todayStr) {
        return 'completed';
      }
      if (nextKey && nextKey > todayStr) {
        return 'not_scheduled_today';
      }
      return 'pending';
    }
    case 'habit': {
      const habit = (sources.habits ?? []).find(
        (h) => h && h.id === pointer.sourceRecordId && (!h.userId || h.userId === userId)
      );
      if (!habit || habit.archived || habit.deletedAt) return 'removed';
      const completedDates = Array.isArray(habit.completedDates) ? habit.completedDates : [];
      // If occurrence date itself is completed, mark complete
      if (completedDates.includes(pointer.occurrenceKey) || completedDates.includes(todayStr)) {
        return 'completed';
      }
      const todayDow = getDayOfWeekForDateKey(todayStr, timezone);
      if (habit.frequency === 'custom') {
        const days = Array.isArray(habit.customDays) ? habit.customDays : [];
        if (!days.includes(todayDow)) return 'not_scheduled_today';
      }
      if (habit.frequency === 'weekly') {
        const weekKeys = new Set(getWeekDatesUpToToday(todayStr));
        const doneThisWeek = completedDates.filter((d: string) => weekKeys.has(d)).length;
        const target = Math.max(1, Math.min(7, Number(habit.targetDaysPerWeek) || 7));
        if (doneThisWeek >= target) return 'completed';
      }
      return 'pending';
    }
    case 'health_objective': {
      const obj = (sources.healthObjectives ?? []).find(
        (o) =>
          o &&
          o.kind === 'health' &&
          o.id === pointer.sourceRecordId &&
          (!o.userId || o.userId === userId)
      );
      if (!obj || obj.archived || obj.deletedAt) return 'removed';
      const completedDates = Array.isArray(obj.completedDates) ? obj.completedDates : [];
      if (obj.schedule === 'once') {
        const occKey = obj.scheduledDate || pointer.occurrenceKey;
        if (completedDates.includes(occKey) || completedDates.includes(todayStr)) return 'completed';
        if (obj.scheduledDate && obj.scheduledDate > todayStr) return 'not_scheduled_today';
        return 'pending';
      }
      if (completedDates.includes(pointer.occurrenceKey) || completedDates.includes(todayStr)) {
        return 'completed';
      }
      if (!isHealthObjectiveScheduledForDate(obj, todayStr)) return 'not_scheduled_today';
      return 'pending';
    }
  }
}

function isSourceKeyCompletedInSources(
  sourceKey: string,
  sources: RotationSourceDataset,
  completedOccurrences: Readonly<Record<string, string>>
): boolean {
  // Check monotonic tombstones first (any completed occurrence for this sourceKey,
  // or for Study topics all 3 stages completed / specific stage)
  const prefix = `${sourceKey}:`;
  if (Object.keys(completedOccurrences).some((k) => k === sourceKey || k.startsWith(prefix))) {
    // For study topics with multiple stages, only count as fully completed if source confirms
    // OR if not a study_topic. We check live source below first.
    const [mod] = sourceKey.split(':');
    if (mod !== 'study') return true;
  }

  const [mod, id] = sourceKey.split(':');
  if (!mod || !id) return false;
  if (mod === 'study') {
    const topic = (sources.studyTopics ?? []).find((t) => t && t.id === id);
    if (topic) return isStudyTopicCompleted(topic);
    const pt = (sources.studyPlanTasks ?? []).find((t) => t && t.id === id);
    if (pt) return pt.status === 'completed';
    const rev = (sources.studyRevisions ?? []).find((r) => r && r.id === id);
    if (rev) return rev.status === 'mastered';
    return Object.keys(completedOccurrences).some((k) => k.startsWith(prefix));
  }
  if (mod === 'habit') {
    const h = (sources.habits ?? []).find((x) => x && x.id === id);
    if (h && Array.isArray(h.completedDates) && h.completedDates.includes(sources.todayStr)) {
      return true;
    }
    return Boolean(completedOccurrences[`habit:${id}:${sources.todayStr}`]);
  }
  if (mod === 'health') {
    const o = (sources.healthObjectives ?? []).find((x) => x && x.id === id);
    if (o && Array.isArray(o.completedDates)) {
      if (o.schedule === 'once' && o.scheduledDate && o.completedDates.includes(o.scheduledDate)) {
        return true;
      }
      if (o.completedDates.includes(sources.todayStr)) return true;
    }
    return Boolean(completedOccurrences[`health:${id}:${sources.todayStr}`]);
  }
  return false;
}

function applyManualOrderingAndPriority(
  candidates: readonly RotationCandidate[],
  overrides: RotationUserOverrides
): RotationCandidate[] {
  const priorityRank = (p: 'high' | 'normal' | 'low' | undefined): number =>
    p === 'high' ? 0 : p === 'low' ? 2 : 1;

  return [...candidates].sort((a, b) => {
    const keyA = buildStableSourceKey(a.identity.sourceModule, a.identity.sourceRecordId);
    const keyB = buildStableSourceKey(b.identity.sourceModule, b.identity.sourceRecordId);

    const prioA = priorityRank(overrides.manualPriorityBySource[keyA]);
    const prioB = priorityRank(overrides.manualPriorityBySource[keyB]);
    if (prioA !== prioB) return prioA - prioB;

    const ordA = overrides.manualOrderBySource[keyA];
    const ordB = overrides.manualOrderBySource[keyB];
    const hasA = typeof ordA === 'number' && Number.isFinite(ordA);
    const hasB = typeof ordB === 'number' && Number.isFinite(ordB);
    if (hasA && hasB && ordA !== ordB) return ordA - ordB;
    if (hasA && !hasB) return -1;
    if (!hasA && hasB) return 1;

    return a.sortOrder - b.sortOrder;
  });
}

function evaluateCandidateEligibility(
  candidate: RotationCandidate,
  state: SequentialRotationState,
  sources: RotationSourceDataset
): {
  eligible: boolean;
  exclusionReason?: ExcludedCandidateAudit['exclusionReason'];
} {
  const ck = candidate.identity.canonicalKey;
  const overrides = state.userOverrides ?? createEmptyUserOverrides();

  if (state.completedOccurrences[ck]) {
    return { eligible: false, exclusionReason: 'already_completed' };
  }
  if (overrides.skippedOccurrences[ck] || overrides.cancelledOccurrences[ck]) {
    return { eligible: false, exclusionReason: 'skipped_by_user' };
  }
  const rescheduledUntil = overrides.rescheduledOccurrences[ck];
  if (rescheduledUntil && rescheduledUntil > sources.todayStr) {
    return { eligible: false, exclusionReason: 'rescheduled_later' };
  }

  const sourceKey = buildStableSourceKey(
    candidate.identity.sourceModule,
    candidate.identity.sourceRecordId
  );
  const prereqs = sources.prerequisiteSourceKeys?.[sourceKey];
  if (Array.isArray(prereqs) && prereqs.length > 0) {
    for (const reqKey of prereqs) {
      if (!isSourceKeyCompletedInSources(reqKey, sources, state.completedOccurrences)) {
        return { eligible: false, exclusionReason: 'prerequisite_blocked' };
      }
    }
  }

  return { eligible: true };
}

function computeFairnessAnalytics(params: {
  prevFairness: RotationFairnessAnalytics | undefined;
  queues: RotationQueueSnapshot;
  eligibleCounts: Record<RotationOsId, number>;
  selectedOs: RotationOsId | null;
  selectedAt: string | null;
  skippedIncrement?: number;
  blockedIncrement?: number;
}): RotationFairnessAnalytics {
  const prev = params.prevFairness ?? createEmptyFairnessAnalytics();
  const assignedCounts: Record<RotationOsId, number> = { ...prev.assignedCounts };
  const lastSelectedAt: Record<RotationOsId, string | null> = { ...prev.lastSelectedAt };
  let consecutiveSelections = { ...prev.consecutiveSelections };

  if (params.selectedOs && params.selectedAt) {
    assignedCounts[params.selectedOs] = (assignedCounts[params.selectedOs] || 0) + 1;
    lastSelectedAt[params.selectedOs] = params.selectedAt;
    if (consecutiveSelections.os === params.selectedOs) {
      consecutiveSelections = {
        os: params.selectedOs,
        count: consecutiveSelections.count + 1,
      };
    } else {
      consecutiveSelections = { os: params.selectedOs, count: 1 };
    }
  }

  const pendingCounts: Record<RotationOsId, number> = {
    study: params.eligibleCounts.study ?? params.queues.counts.study,
    habit: params.eligibleCounts.habit ?? params.queues.counts.habit,
    health: params.eligibleCounts.health ?? params.queues.counts.health,
  };

  const starvationWarnings: RotationStarvationWarning[] = [];
  for (const os of ROTATION_OS_ORDER) {
    if (pendingCounts[os] <= 0) continue;
    const maxOtherAssigned = Math.max(
      ...ROTATION_OS_ORDER.filter((o) => o !== os).map((o) => assignedCounts[o] || 0)
    );
    const otherConsecutive =
      consecutiveSelections.os && consecutiveSelections.os !== os ? consecutiveSelections.count : 0;
    const gap = maxOtherAssigned - (assignedCounts[os] || 0);
    if (otherConsecutive >= 3 || gap >= 3) {
      starvationWarnings.push({
        os,
        pendingCount: pendingCounts[os],
        consecutiveOtherSelections: Math.max(otherConsecutive, gap),
        message: `${os.toUpperCase()} OS has ${pendingCounts[os]} pending task(s) while other OS queues ran ${Math.max(otherConsecutive, gap)} more times.`,
      });
    }
  }

  return {
    assignedCounts,
    pendingCounts,
    lastSelectedAt,
    consecutiveSelections,
    skippedCount: (prev.skippedCount || 0) + (params.skippedIncrement || 0),
    blockedCount: (prev.blockedCount || 0) + (params.blockedIncrement || 0),
    starvationWarnings,
  };
}

function hydrateCandidateForPointer(
  pointer: ActiveRotationPointer,
  queues: RotationQueueSnapshot
): RotationCandidate | null {
  const list = queues[pointer.sourceModule];
  return (
    list.find((c) => c.identity.canonicalKey === pointer.canonicalKey) ??
    list.find(
      (c) =>
        c.identity.sourceKind === pointer.sourceKind &&
        c.identity.sourceRecordId === pointer.sourceRecordId
    ) ??
    null
  );
}

/* ─── Round-Robin Selection & Progression ───────────────────────────────────── */

function selectNextCandidateRoundRobin(params: {
  startOsIndex: number;
  queues: RotationQueueSnapshot;
  state: SequentialRotationState;
  sources: RotationSourceDataset;
}): {
  candidate: RotationCandidate | null;
  selectedOsIndex: number | null;
  skippedOs: RotationOsId[];
  excludedCandidates: ExcludedCandidateAudit[];
  eligibleCounts: Record<RotationOsId, number>;
  blockedInPass: number;
} {
  const { startOsIndex, queues, state, sources } = params;
  const overrides = state.userOverrides ?? createEmptyUserOverrides();
  const skippedOs: RotationOsId[] = [];
  const excludedCandidates: ExcludedCandidateAudit[] = [];
  const eligibleCounts: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };
  let blockedInPass = 0;

  const orderedByOs: Record<RotationOsId, RotationCandidate[]> = {
    study: [],
    habit: [],
    health: [],
  };

  for (const os of ROTATION_OS_ORDER) {
    const sorted = applyManualOrderingAndPriority(queues[os], overrides);
    for (const c of sorted) {
      const check = evaluateCandidateEligibility(c, state, sources);
      if (check.eligible) {
        orderedByOs[os].push(c);
        eligibleCounts[os] += 1;
      } else if (check.exclusionReason) {
        if (check.exclusionReason === 'prerequisite_blocked') blockedInPass += 1;
        if (excludedCandidates.length < MAX_EXCLUDED_CANDIDATES_PER_AUDIT) {
          excludedCandidates.push({
            sourceOs: c.identity.sourceModule,
            sourceTaskId: c.identity.sourceRecordId,
            occurrenceKey: c.identity.occurrenceKey,
            exclusionReason: check.exclusionReason,
          });
        }
      }
    }
  }

  const safeStart =
    Number.isInteger(startOsIndex) && startOsIndex >= 0 && startOsIndex < ROTATION_OS_ORDER.length
      ? startOsIndex
      : 0;

  for (let offset = 0; offset < ROTATION_OS_ORDER.length; offset++) {
    const idx = (safeStart + offset) % ROTATION_OS_ORDER.length;
    const os = ROTATION_OS_ORDER[idx];
    const eligible = orderedByOs[os][0];
    if (eligible) {
      return {
        candidate: eligible,
        selectedOsIndex: idx,
        skippedOs,
        excludedCandidates,
        eligibleCounts,
        blockedInPass,
      };
    }
    skippedOs.push(os);
  }

  return {
    candidate: null,
    selectedOsIndex: null,
    skippedOs,
    excludedCandidates,
    eligibleCounts,
    blockedInPass,
  };
}

/**
 * Strictly READ-ONLY Just-In-Time preview of the current active mission or next
 * eligible candidates without mutating cursor, version, or audit state.
 */
export function previewSequentialRotation(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
}): {
  activeMission: DailyMission | null;
  nextCandidate: RotationCandidate | null;
  queues: RotationQueueSnapshot;
  eligibleCounts: Record<RotationOsId, number>;
  excludedCandidates: ExcludedCandidateAudit[];
  fairness: RotationFairnessAnalytics;
} {
  const uid = (params.sources.userId || '').trim();
  const state = params.currentState
    ? sanitizeRotationState(params.currentState, uid, params.sources.todayStr, params.sources.nowIso)
    : createInitialRotationState(uid, params.sources.todayStr, params.sources.nowIso);
  const queues = buildAllRotationQueues(params.sources, state.completedOccurrences);

  let activeMission: DailyMission | null = null;
  if (state.activePointer) {
    const ver = verifyRotationPointerInSources(state.activePointer, params.sources);
    if (ver === 'pending') {
      activeMission = hydrateCandidateForPointer(state.activePointer, queues)?.mission ?? null;
    }
  }

  const pick = selectNextCandidateRoundRobin({
    startOsIndex: state.activePointer
      ? getNextRotationOsIndex(state.activePointer.sourceModule)
      : state.nextOsIndex,
    queues,
    state,
    sources: params.sources,
  });

  const fairness = computeFairnessAnalytics({
    prevFairness: state.fairness,
    queues,
    eligibleCounts: pick.eligibleCounts,
    selectedOs: null,
    selectedAt: null,
    blockedIncrement: 0,
  });

  return {
    activeMission,
    nextCandidate: pick.candidate,
    queues,
    eligibleCounts: pick.eligibleCounts,
    excludedCandidates: pick.excludedCandidates,
    fairness,
  };
}

/**
 * Marks the currently locked active mission's session as abandoned without
 * releasing the lock or advancing the cursor, allowing safe resume after restart.
 */
export function markRotationSessionAbandoned(params: {
  currentState: SequentialRotationState;
  nowIso?: string;
}): SequentialRotationState {
  const nowIso = params.nowIso || new Date().toISOString();
  const ptr = params.currentState.activePointer;
  if (!ptr) return params.currentState;
  return {
    ...params.currentState,
    activePointer: {
      ...ptr,
      sessionStatus: 'abandoned',
      abandonedAt: nowIso,
      abandonmentCount: (ptr.abandonmentCount || 0) + 1,
    },
    version: params.currentState.version + 1,
    updatedAt: nowIso,
  };
}

/**
 * Updates manual ordering / priority overrides by stable source ID without
 * mutating the underlying Study, Habit, or Health source record.
 */
export function updateRotationManualOrdering(params: {
  currentState: SequentialRotationState | null | undefined;
  userId: string;
  todayStr: string;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  order?: number | null;
  priority?: 'high' | 'normal' | 'low' | null;
  nowIso?: string;
}): SequentialRotationState {
  const nowIso = params.nowIso || new Date().toISOString();
  const base = params.currentState
    ? sanitizeRotationState(params.currentState, params.userId, params.todayStr, nowIso)
    : createInitialRotationState(params.userId, params.todayStr, nowIso);
  const overrides = base.userOverrides ?? createEmptyUserOverrides();
  const key = buildStableSourceKey(params.sourceModule, params.sourceRecordId);

  const nextOrder = { ...overrides.manualOrderBySource };
  if (params.order === null) delete nextOrder[key];
  else if (typeof params.order === 'number' && Number.isFinite(params.order)) {
    nextOrder[key] = params.order;
  }

  const nextPrio = { ...overrides.manualPriorityBySource };
  if (params.priority === null) delete nextPrio[key];
  else if (params.priority === 'high' || params.priority === 'normal' || params.priority === 'low') {
    nextPrio[key] = params.priority;
  }

  return {
    ...base,
    userOverrides: {
      ...overrides,
      manualOrderBySource: nextOrder,
      manualPriorityBySource: nextPrio,
    },
    version: base.version + 1,
    updatedAt: nowIso,
  };
}

/**
 * Resolves the current Sequential Cross-OS active mission deterministically:
 * 1. Re-verifies the existing `activePointer` against live source OS records.
 * 2. If still incomplete and eligible (even across refreshes, edits, or repeated runs), RETAINS it!
 * 3. If completed in its source OS (or recorded in `completedOccurrences`), records the
 *    tombstone, advances `nextOsIndex = (completedOsIdx + 1) % 3`, and selects the next eligible task.
 * 4. If deleted/archived or no longer scheduled today, drops the pointer and selects the next
 *    eligible task starting from `(oldOsIdx + 1) % 3`.
 * 5. If an OS queue is empty, skips it cleanly without blocking other queues.
 */
export function resolveSequentialRotation(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
  requestId?: string | null;
  deviceId?: string | null;
  slotId?: string;
}): RotationResolutionResult {
  const { sources, requestId, deviceId } = params;
  const uid = (sources.userId || '').trim();
  const baseState = params.currentState
    ? sanitizeRotationState(params.currentState, uid, sources.todayStr, sources.nowIso)
    : createInitialRotationState(uid, sources.todayStr, sources.nowIso, params.slotId);

  const queues = buildAllRotationQueues(sources, baseState.completedOccurrences);

  const cleanRequestId =
    typeof requestId === 'string' && requestId.trim()
      ? requestId.trim()
      : `jit_${sources.nowIso}`;
  const alreadyProcessedReq = Boolean(
    typeof requestId === 'string' &&
      requestId.trim() &&
      baseState.processedRequestIds.includes(requestId.trim())
  );

  let nextState: SequentialRotationState = { ...baseState };
  let startOsIndex = baseState.nextOsIndex;
  let completedCanonicalKey: string | null = null;
  let advancedReason: RotationResolutionReason | null = null;
  let advancedNote: string | null = null;

  if (baseState.activePointer) {
    const ptr = baseState.activePointer;
    const overrides = baseState.userOverrides ?? createEmptyUserOverrides();
    const alreadyTombstoned = Boolean(baseState.completedOccurrences[ptr.canonicalKey]);
    const verification = alreadyTombstoned
      ? 'completed'
      : verifyRotationPointerInSources(ptr, sources);

    const isRescheduledLater = Boolean(
      overrides.rescheduledOccurrences[ptr.canonicalKey] &&
        overrides.rescheduledOccurrences[ptr.canonicalKey] > sources.todayStr
    );
    const isSkippedOrCancelled = Boolean(
      overrides.skippedOccurrences[ptr.canonicalKey] ||
        overrides.cancelledOccurrences[ptr.canonicalKey]
    );

    if (verification === 'pending' && !isRescheduledLater && !isSkippedOrCancelled) {
      // Retain active mission across refreshes, edits (same stable ID!), day rollovers,
      // and repeated engine runs!
      const candidate = hydrateCandidateForPointer(ptr, queues);
      if (candidate) {
        const currentFingerprint = computeSourceContentFingerprint(candidate.mission);
        const dayRolled =
          ptr.assignedDateStr < sources.todayStr &&
          candidate.identity.canonicalKey !== ptr.canonicalKey &&
          (ptr.sourceModule === 'habit' || ptr.sourceModule === 'health');
        const dateBoundaryCrossed = Boolean(
          ptr.assignedDateStr && ptr.assignedDateStr < sources.todayStr
        );

        if (!dayRolled) {
          const prevIncomplete = dateBoundaryCrossed
            ? boundStringList(
                [...(nextState.previousDayIncompleteKeys ?? []), ptr.canonicalKey],
                MAX_ASSIGNED_OCCURRENCE_KEYS
              )
            : nextState.previousDayIncompleteKeys ?? [];
          const fingerprintChanged = Boolean(
            ptr.sourceContentFingerprint && ptr.sourceContentFingerprint !== currentFingerprint
          );
          const carriedChanged =
            dateBoundaryCrossed && ptr.carriedOverFromDateStr !== ptr.assignedDateStr;

          if (!fingerprintChanged && !carriedChanged && (!requestId || alreadyProcessedReq)) {
            return {
              state: nextState,
              activeMission: candidate.mission,
              queues,
              skippedOs: [],
              changed: false,
              reason:
                ptr.sessionStatus === 'abandoned'
                  ? 'retained_abandoned_session'
                  : 'retained_active',
              note: `Retained incomplete active mission from ${ptr.sourceModule.toUpperCase()} OS.`,
            };
          }

          nextState = {
            ...nextState,
            activePointer: {
              ...ptr,
              sourceContentFingerprint: currentFingerprint,
              carriedOverFromDateStr:
                ptr.carriedOverFromDateStr ??
                (dateBoundaryCrossed ? ptr.assignedDateStr : null),
            },
            previousDayIncompleteKeys: prevIncomplete,
            dateStr: sources.todayStr,
            processedRequestIds:
              requestId && !alreadyProcessedReq
                ? boundStringList(
                    [...nextState.processedRequestIds, cleanRequestId],
                    MAX_PROCESSED_REQUEST_IDS
                  )
                : nextState.processedRequestIds,
            version: fingerprintChanged || carriedChanged ? baseState.version + 1 : baseState.version,
            updatedAt:
              fingerprintChanged || carriedChanged ? sources.nowIso : baseState.updatedAt,
          };
          return {
            state: nextState,
            activeMission: candidate.mission,
            queues,
            skippedOs: [],
            changed: fingerprintChanged || carriedChanged,
            reason:
              ptr.sessionStatus === 'abandoned'
                ? 'retained_abandoned_session'
                : 'retained_active',
            note: fingerprintChanged
              ? `Preserved active ${ptr.sourceModule.toUpperCase()} mission identity across source edit.`
              : `Retained incomplete active mission from ${ptr.sourceModule.toUpperCase()} OS.`,
          };
        }

        // Same recurring task rolled onto the next scheduled day while still incomplete
        const updatedPtr: ActiveRotationPointer = {
          ...candidate.identity,
          osIndex: ptr.osIndex,
          slotId: ptr.slotId || DEFAULT_ROTATION_SLOT_ID,
          assignedDateStr: sources.todayStr,
          assignedAt: sources.nowIso,
          assignedVersion: baseState.version + 1,
          sessionStatus: ptr.sessionStatus ?? 'active',
          sourceContentFingerprint: currentFingerprint,
          carriedOverFromDateStr: ptr.assignedDateStr,
          assignedByDeviceId: deviceId ?? ptr.assignedByDeviceId ?? null,
        };
        nextState = {
          ...nextState,
          activePointer: updatedPtr,
          dateStr: sources.todayStr,
          previousDayIncompleteKeys: boundStringList(
            [...(nextState.previousDayIncompleteKeys ?? []), ptr.canonicalKey],
            MAX_ASSIGNED_OCCURRENCE_KEYS
          ),
          assignedOccurrenceKeys: boundStringList(
            [...nextState.assignedOccurrenceKeys, updatedPtr.canonicalKey],
            MAX_ASSIGNED_OCCURRENCE_KEYS
          ),
          processedRequestIds: requestId
            ? boundStringList(
                [...nextState.processedRequestIds, cleanRequestId],
                MAX_PROCESSED_REQUEST_IDS
              )
            : nextState.processedRequestIds,
          version: baseState.version + 1,
          updatedAt: sources.nowIso,
        };
        return {
          state: nextState,
          activeMission: candidate.mission,
          queues,
          skippedOs: [],
          changed: true,
          reason: 'retained_rolled_day',
          note: `Retained incomplete ${ptr.sourceModule.toUpperCase()} mission on new scheduled date ${sources.todayStr}.`,
        };
      }
    }

    if (verification === 'completed') {
      completedCanonicalKey = ptr.canonicalKey;
      const updatedCompleted = boundCompletedOccurrences(
        {
          ...nextState.completedOccurrences,
          [ptr.canonicalKey]:
            nextState.completedOccurrences[ptr.canonicalKey] || sources.nowIso,
        },
        null
      );
      startOsIndex =
        ptr.isManualOverride && typeof ptr.resumeOsIndex === 'number'
          ? ptr.resumeOsIndex
          : getNextRotationOsIndex(ptr.sourceModule);
      nextState = {
        ...nextState,
        activePointer: null,
        lastCompletedOs: ptr.sourceModule,
        nextOsIndex: startOsIndex,
        completedOccurrences: updatedCompleted,
        previousDayIncompleteKeys: (nextState.previousDayIncompleteKeys ?? []).filter(
          (k) => k !== ptr.canonicalKey
        ),
      };
      advancedReason = 'advanced_after_source_completion';
      advancedNote = `Verified completion in ${ptr.sourceModule.toUpperCase()} OS; rotating cursor to ${ROTATION_OS_ORDER[startOsIndex].toUpperCase()} OS.`;
    } else if (verification === 'removed') {
      startOsIndex =
        ptr.isManualOverride && typeof ptr.resumeOsIndex === 'number'
          ? ptr.resumeOsIndex
          : getNextRotationOsIndex(ptr.sourceModule);
      nextState = {
        ...nextState,
        activePointer: null,
        nextOsIndex: startOsIndex,
      };
      advancedReason = 'advanced_after_source_removed';
      advancedNote = `Active ${ptr.sourceModule.toUpperCase()} record was archived or deleted; moving to next eligible task.`;
    } else if (verification === 'not_scheduled_today' || isRescheduledLater || isSkippedOrCancelled) {
      startOsIndex =
        ptr.isManualOverride && typeof ptr.resumeOsIndex === 'number'
          ? ptr.resumeOsIndex
          : getNextRotationOsIndex(ptr.sourceModule);
      nextState = {
        ...nextState,
        activePointer: null,
        nextOsIndex: startOsIndex,
      };
      advancedReason = isSkippedOrCancelled
        ? 'lock_released_skipped'
        : 'advanced_after_source_unscheduled';
      advancedNote = `Previous ${ptr.sourceModule.toUpperCase()} task is not scheduled for ${sources.todayStr}; advancing rotation.`;
    }
  }

  // Re-filter queues using updated completedOccurrences (after any source completion detection)
  const freshQueues =
    completedCanonicalKey !== null
      ? buildAllRotationQueues(sources, nextState.completedOccurrences)
      : queues;

  const cursorBefore = startOsIndex;
  const {
    candidate,
    selectedOsIndex,
    skippedOs,
    excludedCandidates,
    eligibleCounts,
    blockedInPass,
  } = selectNextCandidateRoundRobin({
    startOsIndex,
    queues: freshQueues,
    state: nextState,
    sources,
  });

  if (!candidate || selectedOsIndex === null) {
    const didChange =
      Boolean(baseState.activePointer) ||
      baseState.nextOsIndex !== startOsIndex ||
      baseState.dateStr !== sources.todayStr ||
      completedCanonicalKey !== null;
    const fairness = computeFairnessAnalytics({
      prevFairness: nextState.fairness,
      queues: freshQueues,
      eligibleCounts,
      selectedOs: null,
      selectedAt: null,
      blockedIncrement: blockedInPass,
    });
    const finalState: SequentialRotationState = {
      ...nextState,
      activePointer: null,
      nextOsIndex: startOsIndex,
      dateStr: sources.todayStr,
      fairness,
      processedRequestIds: requestId
        ? boundStringList(
            [...nextState.processedRequestIds, cleanRequestId],
            MAX_PROCESSED_REQUEST_IDS
          )
        : nextState.processedRequestIds,
      version: didChange ? baseState.version + 1 : baseState.version,
      updatedAt: didChange ? sources.nowIso : baseState.updatedAt,
    };
    return {
      state: finalState,
      activeMission: null,
      queues: freshQueues,
      skippedOs,
      changed: didChange,
      reason: 'all_queues_empty',
      note: advancedNote || 'No eligible pending tasks across Study OS, Habit OS, or Health OS.',
      completedCanonicalKey,
    };
  }

  const nextVersion = baseState.version + 1;
  const newPointer: ActiveRotationPointer = {
    ...candidate.identity,
    osIndex: selectedOsIndex,
    slotId: baseState.slotId || DEFAULT_ROTATION_SLOT_ID,
    assignedDateStr: sources.todayStr,
    assignedAt: sources.nowIso,
    assignedVersion: nextVersion,
    sessionStatus: 'active',
    abandonmentCount: 0,
    isManualOverride: false,
    resumeOsIndex: null,
    sourceContentFingerprint: computeSourceContentFingerprint(candidate.mission),
    assignedByDeviceId: deviceId ?? null,
    carriedOverFromDateStr: null,
  };

  const reason: RotationResolutionReason =
    advancedReason ?? (skippedOs.length > 0 ? 'skipped_empty_os' : 'selected_next');
  const note =
    advancedNote ??
    (skippedOs.length > 0
      ? `Skipped empty queue(s) [${skippedOs.join(', ')}] and selected ${candidate.identity.sourceModule.toUpperCase()} OS.`
      : `Selected next task from ${candidate.identity.sourceModule.toUpperCase()} OS.`);

  const fairness = computeFairnessAnalytics({
    prevFairness: nextState.fairness,
    queues: freshQueues,
    eligibleCounts,
    selectedOs: candidate.identity.sourceModule,
    selectedAt: sources.nowIso,
    blockedIncrement: blockedInPass,
  });

  const auditEntry: RotationSelectionAuditEntry = {
    sourceOs: candidate.identity.sourceModule,
    sourceTaskId: candidate.identity.sourceRecordId,
    occurrenceKey: candidate.identity.occurrenceKey,
    cursorBefore,
    cursorAfter: selectedOsIndex,
    selectedAt: sources.nowIso,
    selectionReason: reason,
    excludedCandidates,
    requestId: cleanRequestId,
  };

  // While this mission is active and incomplete, keep `nextOsIndex` pointing at its OS slot
  // so refreshing/re-evaluating doesn't drift; advance to `(selectedOsIndex + 1) % 3` on completion.
  const finalState: SequentialRotationState = {
    ...nextState,
    activePointer: newPointer,
    nextOsIndex: selectedOsIndex,
    lastSelectedOs: candidate.identity.sourceModule,
    dateStr: sources.todayStr,
    fairness,
    selectionAuditLog: [
      ...(nextState.selectionAuditLog ?? []),
      auditEntry,
    ].slice(-MAX_SELECTION_AUDIT_ENTRIES),
    assignedOccurrenceKeys: boundStringList(
      [...nextState.assignedOccurrenceKeys, newPointer.canonicalKey],
      MAX_ASSIGNED_OCCURRENCE_KEYS
    ),
    processedRequestIds: requestId
      ? boundStringList(
          [...nextState.processedRequestIds, cleanRequestId],
          MAX_PROCESSED_REQUEST_IDS
        )
      : nextState.processedRequestIds,
    version: nextVersion,
    updatedAt: sources.nowIso,
  };

  return {
    state: finalState,
    activeMission: candidate.mission,
    queues: freshQueues,
    skippedOs,
    changed: true,
    reason,
    note,
    completedCanonicalKey,
  };
}

/**
 * Releases the active mission lock ONLY for explicit skip, cancel, or reschedule,
 * then advances JIT to the next eligible task.
 */
export function releaseActiveRotationLock(params: {
  currentState: SequentialRotationState;
  sources: RotationSourceDataset;
  action: 'skip' | 'cancel' | 'reschedule';
  targetDate?: string;
  requestId?: string | null;
  deviceId?: string | null;
}): RotationResolutionResult {
  const { currentState, sources, action, targetDate, requestId, deviceId } = params;
  const uid = (sources.userId || '').trim();
  const base = sanitizeRotationState(currentState, uid, sources.todayStr, sources.nowIso);
  const ptr = base.activePointer;
  if (!ptr) {
    return resolveSequentialRotation({ currentState: base, sources, requestId, deviceId });
  }

  const overrides = base.userOverrides ?? createEmptyUserOverrides();
  const nextOverrides: RotationUserOverrides = {
    ...overrides,
    skippedOccurrences:
      action === 'skip'
        ? { ...overrides.skippedOccurrences, [ptr.canonicalKey]: sources.nowIso }
        : overrides.skippedOccurrences,
    cancelledOccurrences:
      action === 'cancel'
        ? { ...overrides.cancelledOccurrences, [ptr.canonicalKey]: sources.nowIso }
        : overrides.cancelledOccurrences,
    rescheduledOccurrences:
      action === 'reschedule' && targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ? { ...overrides.rescheduledOccurrences, [ptr.canonicalKey]: targetDate }
        : overrides.rescheduledOccurrences,
  };

  const nextOsIndex =
    ptr.isManualOverride && typeof ptr.resumeOsIndex === 'number'
      ? ptr.resumeOsIndex
      : getNextRotationOsIndex(ptr.sourceModule);

  const prevFairness = base.fairness ?? createEmptyFairnessAnalytics();
  const releasedState: SequentialRotationState = {
    ...base,
    activePointer: null,
    nextOsIndex,
    userOverrides: nextOverrides,
    fairness: {
      ...prevFairness,
      skippedCount: prevFairness.skippedCount + (action === 'skip' || action === 'cancel' ? 1 : 0),
    },
    version: base.version + 1,
    updatedAt: sources.nowIso,
  };

  const resolved = resolveSequentialRotation({
    currentState: releasedState,
    sources,
    requestId,
    deviceId,
  });

  const reason: RotationResolutionReason =
    action === 'skip'
      ? 'lock_released_skipped'
      : action === 'cancel'
        ? 'lock_released_cancelled'
        : 'lock_released_rescheduled';

  return {
    ...resolved,
    changed: true,
    reason,
    note: `Released lock (${action}) on ${ptr.sourceModule.toUpperCase()} mission and rotated to next eligible task.`,
  };
}

/**
 * Allows the user to manually choose an eligible task while:
 * - Respecting the active mission lock unless `allowReplaceActiveLock` is explicitly true.
 * - NEVER bypassing mandatory prerequisites, completion tombstones, or source eligibility.
 * - Preserving normal round-robin rotation (`resumeOsIndex`) after the override completes.
 */
export function selectManualRotationOverride(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  occurrenceKey?: string;
  allowReplaceActiveLock?: boolean;
  requestId?: string | null;
  deviceId?: string | null;
}): RotationResolutionResult {
  const {
    sources,
    sourceModule,
    sourceRecordId,
    occurrenceKey,
    allowReplaceActiveLock = false,
    requestId,
    deviceId,
  } = params;
  const uid = (sources.userId || '').trim();
  const base = params.currentState
    ? sanitizeRotationState(params.currentState, uid, sources.todayStr, sources.nowIso)
    : createInitialRotationState(uid, sources.todayStr, sources.nowIso);

  const queues = buildAllRotationQueues(sources, base.completedOccurrences);

  if (base.activePointer && !allowReplaceActiveLock) {
    const activeCandidate = hydrateCandidateForPointer(base.activePointer, queues);
    return {
      state: base,
      activeMission: activeCandidate?.mission ?? null,
      queues,
      skippedOs: [],
      changed: false,
      reason: 'blocked_by_active_lock',
      note: 'Active mission lock is held; complete, skip, cancel, or reschedule before switching.',
    };
  }

  const target = queues[sourceModule].find((c) =>
    occurrenceKey
      ? c.identity.sourceRecordId === sourceRecordId && c.identity.occurrenceKey === occurrenceKey
      : c.identity.sourceRecordId === sourceRecordId
  );

  if (!target) {
    const activeCandidate = base.activePointer
      ? hydrateCandidateForPointer(base.activePointer, queues)
      : null;
    return {
      state: base,
      activeMission: activeCandidate?.mission ?? null,
      queues,
      skippedOs: [],
      changed: false,
      reason: 'override_rejected_ineligible',
      note: 'Target task is not eligible (already completed, deleted, archived, or not scheduled today).',
    };
  }

  const eligibility = evaluateCandidateEligibility(target, base, sources);
  if (!eligibility.eligible) {
    const activeCandidate = base.activePointer
      ? hydrateCandidateForPointer(base.activePointer, queues)
      : null;
    return {
      state: base,
      activeMission: activeCandidate?.mission ?? null,
      queues,
      skippedOs: [],
      changed: false,
      reason: 'override_rejected_ineligible',
      note: `Manual override rejected: ${eligibility.exclusionReason}.`,
    };
  }

  const resumeOsIndex = base.activePointer
    ? base.activePointer.isManualOverride && typeof base.activePointer.resumeOsIndex === 'number'
      ? base.activePointer.resumeOsIndex
      : base.activePointer.osIndex
    : base.nextOsIndex;

  const cleanReq =
    typeof requestId === 'string' && requestId.trim()
      ? requestId.trim()
      : `ovr_${sources.nowIso}`;
  const nextVersion = base.version + 1;
  const newPointer: ActiveRotationPointer = {
    ...target.identity,
    osIndex: getRotationOsIndex(sourceModule),
    slotId: base.slotId || DEFAULT_ROTATION_SLOT_ID,
    assignedDateStr: sources.todayStr,
    assignedAt: sources.nowIso,
    assignedVersion: nextVersion,
    sessionStatus: 'active',
    abandonmentCount: 0,
    isManualOverride: true,
    resumeOsIndex,
    sourceContentFingerprint: computeSourceContentFingerprint(target.mission),
    assignedByDeviceId: deviceId ?? null,
    carriedOverFromDateStr: null,
  };

  const eligibleCounts: Record<RotationOsId, number> = {
    study: queues.counts.study,
    habit: queues.counts.habit,
    health: queues.counts.health,
  };

  const fairness = computeFairnessAnalytics({
    prevFairness: base.fairness,
    queues,
    eligibleCounts,
    selectedOs: sourceModule,
    selectedAt: sources.nowIso,
  });

  const auditEntry: RotationSelectionAuditEntry = {
    sourceOs: target.identity.sourceModule,
    sourceTaskId: target.identity.sourceRecordId,
    occurrenceKey: target.identity.occurrenceKey,
    cursorBefore: base.nextOsIndex,
    cursorAfter: base.nextOsIndex,
    selectedAt: sources.nowIso,
    selectionReason: 'manual_override_selected',
    excludedCandidates: [],
    requestId: cleanReq,
  };

  const nextState: SequentialRotationState = {
    ...base,
    activePointer: newPointer,
    lastSelectedOs: sourceModule,
    dateStr: sources.todayStr,
    fairness,
    selectionAuditLog: [...(base.selectionAuditLog ?? []), auditEntry].slice(
      -MAX_SELECTION_AUDIT_ENTRIES
    ),
    assignedOccurrenceKeys: boundStringList(
      [...base.assignedOccurrenceKeys, newPointer.canonicalKey],
      MAX_ASSIGNED_OCCURRENCE_KEYS
    ),
    processedRequestIds: boundStringList(
      [...base.processedRequestIds, cleanReq],
      MAX_PROCESSED_REQUEST_IDS
    ),
    version: nextVersion,
    updatedAt: sources.nowIso,
  };

  return {
    state: nextState,
    activeMission: target.mission,
    queues,
    skippedOs: [],
    changed: true,
    reason: 'manual_override_selected',
    note: `Manual override assigned ${sourceModule.toUpperCase()} OS task; normal rotation resumes at ${ROTATION_OS_ORDER[resumeOsIndex].toUpperCase()} OS after completion.`,
  };
}

/**
 * Verifies completion in the authoritative source OS, records the completed occurrence
 * tombstone, advances the cursor to `(completedOsIdx + 1) % 3` (or `resumeOsIndex` for
 * manual overrides), and selects the next eligible occurrence.
 *
 * Returns `changed: false` with `reason: 'already_completed_idempotent'` on duplicate retries.
 */
export function completeRotationOccurrenceAndAdvance(params: {
  currentState: SequentialRotationState | null | undefined;
  canonicalKey: string;
  sources: RotationSourceDataset;
  requestId?: string | null;
  deviceId?: string | null;
  /** Optional override ONLY when source module explicitly confirmed completion before local cache refreshed. */
  sourceConfirmedCompleted?: boolean;
}): RotationResolutionResult {
  const {
    canonicalKey,
    sources,
    requestId,
    deviceId,
    sourceConfirmedCompleted = false,
  } = params;
  const uid = (sources.userId || '').trim();
  const baseState = params.currentState
    ? sanitizeRotationState(params.currentState, uid, sources.todayStr, sources.nowIso)
    : createInitialRotationState(uid, sources.todayStr, sources.nowIso);

  const cleanReq = typeof requestId === 'string' && requestId.trim() ? requestId.trim() : null;
  const alreadyCompleted = Boolean(baseState.completedOccurrences[canonicalKey]);
  const duplicateReq = Boolean(cleanReq && baseState.processedRequestIds.includes(cleanReq));

  if (alreadyCompleted || duplicateReq) {
    const resolved = resolveSequentialRotation({
      currentState: baseState,
      sources,
      deviceId,
    });
    return {
      ...resolved,
      changed: false,
      reason: 'already_completed_idempotent',
      note: 'Occurrence completion was already recorded; cursor not advanced twice.',
      completedCanonicalKey: canonicalKey,
    };
  }

  // Verify completion against live source OS unless caller already confirmed source write
  const active = baseState.activePointer;
  if (active && active.canonicalKey === canonicalKey && !sourceConfirmedCompleted) {
    const check = verifyRotationPointerInSources(active, sources);
    if (check === 'pending') {
      // Source OS says NOT completed yet — refuse to fake-complete or advance!
      const resolved = resolveSequentialRotation({
        currentState: baseState,
        sources,
        deviceId,
      });
      return {
        ...resolved,
        changed: false,
        reason: 'retained_active',
        note: `Cannot advance: ${active.sourceModule.toUpperCase()} OS source record is still incomplete.`,
      };
    }
  }

  const parsedModule = (canonicalKey.split(':')[0] || '') as RotationOsId;
  const targetModule: RotationOsId =
    active && active.canonicalKey === canonicalKey
      ? active.sourceModule
      : parsedModule === 'study' || parsedModule === 'habit' || parsedModule === 'health'
        ? parsedModule
        : ROTATION_OS_ORDER[baseState.nextOsIndex];

  // If completing a manual override, resume normal round-robin from `resumeOsIndex`!
  const nextOsIndex =
    active &&
    active.canonicalKey === canonicalKey &&
    active.isManualOverride &&
    typeof active.resumeOsIndex === 'number'
      ? active.resumeOsIndex
      : getNextRotationOsIndex(targetModule);

  const preAdvancedState: SequentialRotationState = {
    ...baseState,
    activePointer: active && active.canonicalKey === canonicalKey ? null : baseState.activePointer,
    lastCompletedOs: targetModule,
    nextOsIndex,
    completedOccurrences: boundCompletedOccurrences(
      {
        ...baseState.completedOccurrences,
        [canonicalKey]: sources.nowIso,
      },
      null
    ),
    previousDayIncompleteKeys: (baseState.previousDayIncompleteKeys ?? []).filter(
      (k) => k !== canonicalKey
    ),
    processedRequestIds: cleanReq
      ? boundStringList([...baseState.processedRequestIds, cleanReq], MAX_PROCESSED_REQUEST_IDS)
      : baseState.processedRequestIds,
    version: baseState.version + 1,
    updatedAt: sources.nowIso,
  };

  const resolved = resolveSequentialRotation({
    currentState: preAdvancedState,
    sources,
    deviceId,
  });
  return {
    ...resolved,
    changed: true,
    reason: 'advanced_after_completion',
    note: `Completed ${targetModule.toUpperCase()} OS occurrence and rotated to ${resolved.state.activePointer ? resolved.state.activePointer.sourceModule.toUpperCase() : 'empty'} queue.`,
    completedCanonicalKey: canonicalKey,
  };
}
