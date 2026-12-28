/**
 * FocusFlow — Mission Engine UX, Privacy, Localization, Portability & Account Deletion
 *
 * Pure, deterministic helpers that extend the existing Daily Mission Engine
 * without manufacturing filler tasks, mutating source records, or exposing PII.
 */

import type { DailyMission } from '../types/mission.types.ts';
import type {
  RotationOsId,
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import type { LifeOSNotificationCandidate } from '../types/scheduling.types.ts';
import { previewSequentialRotation } from './sequentialRotation.ts';
import { addDays, parseDateString } from '../../../lib/dateTime.ts';

export interface EmptyOrRestDayView {
  kind: 'rest_day' | 'all_complete' | 'source_unavailable';
  isSystemError: boolean;
  title: string;
  message: string;
  actionLabel: string;
}

export interface MissionPreviewItem {
  canonicalKey: string;
  missionId: string;
  sourceOs: RotationOsId;
  title: string;
  dueDate: string | null;
  estimatedMinutes: number | null;
  isCommitted: false;
  badgeLabel: 'Preview (Not Committed)';
}

export interface ScheduleTimeOverlapConflict {
  slotAId: string;
  slotBId: string;
  affectedOsModules: string[];
  overlapStartMin: number;
  overlapEndMin: number;
  overlapRangeLabel: string;
  suggestedAlternatives: Array<{ startTime: string; endTime: string }>;
}

export interface UserFacingMissionExplanation {
  missionId: string;
  owningOs: string;
  whySelected: string;
  dueDate: string | null;
  estimatedDurationLabel: string;
  statusLabel: string;
  nonSelectionReason: string | null;
  nextUserAction: string;
}

export interface MissionDataExportBundle {
  exportedAt: string;
  ownerUserId: string;
  schemaVersion: number;
  rotationCursor: number;
  completedOccurrences: Readonly<Record<string, string>>;
  historyCount: number;
  auditEntries: Array<{
    eventType: string;
    sourceOs?: RotationOsId;
    sourceTaskId?: string;
    occurrenceKey?: string;
    timestamp: string;
  }>;
}

export interface MissionAccountDeletionPlan {
  userId: string;
  firestoreDocPaths: string[];
  localStorageKeys: string[];
  preservesSharedRecords: true;
}

function parseHmToMinutes(hm: string | null | undefined): number | null {
  if (!hm || !/^\d{2}:\d{2}$/.test(hm)) return null;
  const [h, m] = hm.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function minutesToHm(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * 1. Empty Day & Rest States:
 * Never presents a system/data failure as a rest day; never invents filler tasks.
 */
export function resolveEmptyOrRestState(params: {
  resolution: RotationResolutionResult;
  isRestDay?: boolean;
  adapterFetchFailed?: boolean;
}): EmptyOrRestDayView | null {
  if (params.resolution.activeMission) return null;

  if (
    params.adapterFetchFailed ||
    params.resolution.reason === 'deferred_stale_source'
  ) {
    return {
      kind: 'source_unavailable',
      isSystemError: true,
      title: 'Source Data Unavailable',
      message:
        params.resolution.note ||
        'Could not verify source tasks. Your active progress is preserved; retry sync when ready.',
      actionLabel: 'Retry Sync',
    };
  }

  if (params.isRestDay) {
    return {
      kind: 'rest_day',
      isSystemError: false,
      title: 'Rest Day Active',
      message: 'Recovery mode is enabled today. No optional missions were manufactured.',
      actionLabel: 'Adjust Day Profile',
    };
  }

  return {
    kind: 'all_complete',
    isSystemError: false,
    title: 'All Caught Up',
    message:
      params.resolution.note ||
      'No pending eligible missions remain across Study OS, Habit OS, and Health OS.',
    actionLabel: 'Preview Upcoming',
  };
}

/**
 * 2. Read-Only Mission Preview:
 * Uses `previewSequentialRotation` so cursors, completion states, and rewards
 * are never mutated, and labels every item `isCommitted: false`.
 */
export function buildUpcomingMissionPreview(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
}): {
  previewItem: MissionPreviewItem | null;
  stateAfterPreviewUnchanged: boolean;
} {
  const preview = previewSequentialRotation({
    currentState: params.currentState,
    sources: params.sources,
  });
  if (!preview.nextCandidate) {
    return { previewItem: null, stateAfterPreviewUnchanged: true };
  }
  const c = preview.nextCandidate;
  return {
    previewItem: {
      canonicalKey: c.identity.canonicalKey,
      missionId: c.mission.missionId,
      sourceOs: c.identity.sourceModule,
      title: c.mission.title,
      dueDate: c.mission.dueDate,
      estimatedMinutes: c.mission.estimatedMinutes,
      isCommitted: false,
      badgeLabel: 'Preview (Not Committed)',
    },
    stateAfterPreviewUnchanged: true,
  };
}

/**
 * 3. Schedule Conflict Detection:
 * Detects overlapping time blocks/tasks without silently moving existing tasks.
 */
export function detectScheduledTimeConflicts(
  slots: ReadonlyArray<{
    id: string;
    sourceOs: string;
    startTime: string | null | undefined;
    endTime: string | null | undefined;
  }>
): ScheduleTimeOverlapConflict[] {
  const parsed = slots
    .map((s) => {
      const start = parseHmToMinutes(s.startTime);
      const end = parseHmToMinutes(s.endTime);
      if (start === null || end === null || end <= start) return null;
      return { ...s, start, end };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.start - b.start);

  const conflicts: ScheduleTimeOverlapConflict[] = [];
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const a = parsed[i];
      const b = parsed[j];
      if (b.start >= a.end) break;
      const overlapStart = Math.max(a.start, b.start);
      const overlapEnd = Math.min(a.end, b.end);
      const duration = b.end - b.start;
      const alt1Start = a.end;
      const alt2Start = Math.max(0, a.start - duration);
      const suggestedAlternatives: Array<{ startTime: string; endTime: string }> = [];
      if (alt1Start + duration <= 23 * 60 + 59) {
        suggestedAlternatives.push({
          startTime: minutesToHm(alt1Start),
          endTime: minutesToHm(alt1Start + duration),
        });
      }
      if (alt2Start + duration <= a.start) {
        suggestedAlternatives.push({
          startTime: minutesToHm(alt2Start),
          endTime: minutesToHm(alt2Start + duration),
        });
      }
      conflicts.push({
        slotAId: a.id,
        slotBId: b.id,
        affectedOsModules: Array.from(new Set([a.sourceOs, b.sourceOs])),
        overlapStartMin: overlapStart,
        overlapEndMin: overlapEnd,
        overlapRangeLabel: `${minutesToHm(overlapStart)}–${minutesToHm(overlapEnd)}`,
        suggestedAlternatives,
      });
    }
  }
  return conflicts;
}

/**
 * 4. Privacy-Aware Notification Masking:
 * Hides sensitive task descriptions and Health OS details from lock-screen alerts.
 */
export function maskSensitiveNotification(
  candidate: LifeOSNotificationCandidate,
  opts: {
    hideSensitiveDescriptions: boolean;
    maskHealthDetails: boolean;
    sourceCategory?: string;
  }
): LifeOSNotificationCandidate {
  const isHealth =
    opts.sourceCategory === 'health' || candidate.missionId.startsWith('health');
  if (isHealth && opts.maskHealthDetails) {
    return {
      ...candidate,
      title: 'Scheduled Wellness Check-In',
      description: 'Open FocusFlow to view your private objective.',
    };
  }
  if (opts.hideSensitiveDescriptions) {
    return {
      ...candidate,
      description: 'Details hidden for lock-screen privacy.',
    };
  }
  return candidate;
}

/**
 * 6. Localization, Week-Start & Timezone Shift Handling:
 */
export function formatMissionDateTime(params: {
  dateOrIso: string;
  locale: string;
  timezone: string;
}): string {
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(params.dateOrIso)
    ? new Date(`${params.dateOrIso}T12:00:00Z`)
    : new Date(params.dateOrIso);
  if (Number.isNaN(dt.getTime())) return params.dateOrIso;
  try {
    return new Intl.DateTimeFormat(params.locale || 'en-US', {
      timeZone: params.timezone || 'UTC',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(dt);
  } catch {
    return params.dateOrIso;
  }
}

export function resolveMissionWeekRange(params: {
  todayStr: string;
  weekStartDay: 0 | 1 | 6;
}): { start: string; end: string } {
  const parsed = parseDateString(params.todayStr);
  if (!parsed) return { start: params.todayStr, end: params.todayStr };
  const dow = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0)).getUTCDay();
  const offset = (dow - params.weekStartDay + 7) % 7;
  const start = addDays(params.todayStr, -offset);
  const end = addDays(start, 6);
  return { start, end };
}

/**
 * Prevents duplicate recurring occurrences when a user crosses timezones mid-day
 * by preserving whichever occurrence key is already tombstoned.
 */
export function dedupeRecurringAcrossTimezoneShift(params: {
  sourceOs: RotationOsId;
  sourceRecordId: string;
  previousDateStr: string;
  newDateStr: string;
  completedOccurrences: Readonly<Record<string, string>>;
}): { alreadyCompletedOnShift: boolean; matchedKey: string | null } {
  const prevKey = `${params.sourceOs}:${params.sourceRecordId}:${params.previousDateStr}`;
  const nextKey = `${params.sourceOs}:${params.sourceRecordId}:${params.newDateStr}`;
  if (params.completedOccurrences[prevKey]) {
    return { alreadyCompletedOnShift: true, matchedKey: prevKey };
  }
  if (params.completedOccurrences[nextKey]) {
    return { alreadyCompletedOnShift: true, matchedKey: nextKey };
  }
  return { alreadyCompletedOnShift: false, matchedKey: null };
}

/**
 * 7. Authorized User Data Portability:
 */
export function exportUserMissionData(params: {
  authenticatedUserId: string;
  requestedUserId: string;
  state: SequentialRotationState;
  nowIso?: string;
}):
  | { ok: true; bundle: MissionDataExportBundle }
  | { ok: false; error: string } {
  const authUid = params.authenticatedUserId.trim();
  const reqUid = params.requestedUserId.trim();
  if (!authUid || authUid !== reqUid || params.state.userId !== authUid) {
    return {
      ok: false,
      error: 'Unauthorized: cannot export another user’s mission data.',
    };
  }
  return {
    ok: true,
    bundle: {
      exportedAt: params.nowIso || new Date().toISOString(),
      ownerUserId: authUid,
      schemaVersion: params.state.schemaVersion ?? 1,
      rotationCursor: params.state.nextOsIndex,
      completedOccurrences: { ...params.state.completedOccurrences },
      historyCount: Object.keys(params.state.completedOccurrences).length,
      auditEntries: (params.state.lifecycleAuditLog ?? []).map((e) => ({
        eventType: e.eventType,
        sourceOs: e.sourceOs,
        sourceTaskId: e.sourceTaskId,
        occurrenceKey: e.occurrenceKey,
        timestamp: e.timestamp,
      })),
    },
  };
}

/**
 * 8. Account Deletion & Retention Plan:
 * Identifies only the authenticated user's personal mission records.
 */
export function planMissionAccountDeletion(userId: string): MissionAccountDeletionPlan {
  const cleanUid = userId.trim();
  return {
    userId: cleanUid,
    firestoreDocPaths: [`users/${cleanUid}/settings/daily_mission_rotation`],
    localStorageKeys: [
      `ff_seq_rot_v1_${cleanUid}`,
      `ff_mission_exec_v1_${cleanUid}`,
      `ff_life_os_prefs_v1_${cleanUid}`,
      `ff_health_objectives_v1_${cleanUid}`,
      `ff_maintenance_objectives_v1_${cleanUid}`,
      `ff_mission_config_v1_${cleanUid}`,
      `focusflow:college_schedule:${cleanUid}`,
      `focusflow:personal_routine:${cleanUid}`,
      `focusflow:class_outcomes:${cleanUid}`,
      `focusflow:unified_memory_intel:${cleanUid}`,
    ],
    preservesSharedRecords: true,
  };
}

/**
 * 9. User-Facing Transparent Explanation:
 */
export function buildUserFacingMissionExplanation(params: {
  mission: DailyMission;
  whySelected?: string | null;
  nonSelectionReason?: string | null;
}): UserFacingMissionExplanation {
  const { mission } = params;
  const mins = mission.estimatedMinutes;
  const estimatedDurationLabel =
    typeof mins === 'number' && mins > 0 ? `${mins} min` : 'Unestimated';
  const statusLabel =
    mission.status === 'completed'
      ? 'Completed'
      : mission.dependencyStatus === 'locked'
        ? 'Blocked by prerequisite'
        : mission.isOverdue
          ? 'Overdue'
          : mission.status === 'in_progress'
            ? 'In Progress'
            : 'Ready';

  const nextUserAction =
    mission.status === 'completed'
      ? 'No action needed'
      : mission.dependencyStatus === 'locked'
        ? 'Complete prerequisite task first'
        : 'Start Focus Session or mark complete in source OS';

  return {
    missionId: mission.missionId,
    owningOs: mission.sourceType,
    whySelected: params.whySelected || 'Next eligible task in round-robin order.',
    dueDate: mission.dueDate,
    estimatedDurationLabel,
    statusLabel,
    nonSelectionReason: params.nonSelectionReason ?? null,
    nextUserAction,
  };
}
