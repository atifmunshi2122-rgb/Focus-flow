/**
 * FocusFlow Life OS — College Free Period & Campus Micro-Mission Engine
 *
 * Extends CollegeScheduleEngine & DailyMissionEngine for short campus free periods:
 * - Full Campus Mode (default): treats entire campus attendance window + gaps as busy.
 * - Class-Only Mode: blocks classes & commutes while allowing explicitly permitted
 *   free periods, lunch breaks, or personal breaks.
 * - Class Transition Protection: enforces walking + prep buffers and minimum
 *   time before next class; never starts a mission that cannot safely fit.
 * - Queue Integrity: never advances the global OS rotation cursor during free-period
 *   micro-missions, never marks tasks complete when a free period expires, and
 *   resumes normal sequential rotation cleanly after college ends.
 */

import type { Habit } from '../../../types/index.ts';
import type { StudyRevision, StudyTopic } from '../../../types/study.ts';
import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import type {
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  evaluateCollegeAvailability,
  formatMinuteToTime,
  type CampusMode,
  type CollegeAvailabilityStatus,
  type CollegeScheduleConfig,
  type ResolvedCollegeBlock,
} from './collegeScheduleEngine.ts';
import { resolveSequentialRotation } from './sequentialRotation.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type MicroMissionTaskKind =
  | 'study_revision'
  | 'study_notes_review'
  | 'habit_micro'
  | 'health_micro';

export interface CampusMicroMissionCandidate {
  sourceModule: 'study' | 'habit' | 'health';
  sourceId: string;
  title: string;
  kind: MicroMissionTaskKind;
  estimatedMinutes: number;
  partialProgressPct?: number;
}

export interface CampusFreePeriodStatus {
  campusMode: CampusMode;
  inPermittedFreePeriod: boolean;
  freePeriodBlock: ResolvedCollegeBlock | null;
  microMissionsPermitted: boolean;
  rawMinutesRemaining: number;
  safeAvailableMinutes: number;
  minutesUntilNextClass: number | null;
  nextClassTitle: string | null;
  nextClassStartLabel: string | null;
  blockedReason: string | null;
}

export interface CampusMicroMissionSelectionResult {
  status:
    | 'micro_mission_selected'
    | 'blocked_full_campus'
    | 'blocked_college_active'
    | 'micro_missions_disabled'
    | 'class_approaching'
    | 'no_suitable_micro_task';
  availability: CollegeAvailabilityStatus;
  freePeriod: CampusFreePeriodStatus;
  selectedMicroMission: CampusMicroMissionCandidate | null;
  cursorPreserved: true;
  normalRotationUntouched: true;
  createsDuplicateTask: false;
  marksTaskCompleteOnExpiry: false;
  preservesUnfinishedProgress: true;
  reason: string;
}

export interface MicroTaskInputItem {
  sourceModule: 'study' | 'habit' | 'health';
  sourceId: string;
  title: string;
  kind: MicroMissionTaskKind;
  estimatedMinutes: number;
  completed?: boolean;
  partialProgressPct?: number;
  rowIndex?: number;
}

/* ─── Free Period Evaluation ───────────────────────────────────────────────── */

export function evaluateCampusFreePeriodWindow(
  config: CollegeScheduleConfig,
  now: Date = new Date(),
  uid = 'guest'
): {
  availability: CollegeAvailabilityStatus;
  freePeriod: CampusFreePeriodStatus;
} {
  const availability = evaluateCollegeAvailability(config, now, uid);
  const campusMode: CampusMode = config.campusMode ?? 'full_campus';
  const microCfg = config.campusMicroMissionConfig ?? {
    enabled: false,
    maxDurationMinutes: 15,
    minTimeBeforeNextClassMinutes: 10,
    walkingBufferMinutes: 5,
    prepBufferMinutes: 5,
  };

  const active = availability.activeBlock;
  const inPermittedFreePeriod =
    campusMode === 'class_only' &&
    Boolean(
      active &&
        active.allowMissions &&
        (active.kind === 'free_period' ||
          active.kind === 'lunch_break' ||
          active.kind === 'personal_time')
    );

  const rawMinutesRemaining =
    inPermittedFreePeriod && active
      ? Math.max(0, active.endMinute - availability.minuteOfDay)
      : 0;

  const totalBuffer =
    Math.max(0, microCfg.walkingBufferMinutes) +
    Math.max(0, microCfg.prepBufferMinutes);

  const minutesUntilNextClass = availability.minutesUntilNextClass;
  const effectiveCeiling =
    minutesUntilNextClass !== null
      ? Math.min(rawMinutesRemaining, minutesUntilNextClass)
      : rawMinutesRemaining;
  const safeAvailableMinutes = Math.max(0, effectiveCeiling - totalBuffer);

  let blockedReason: string | null = null;
  if (campusMode === 'full_campus' && availability.isCollegeModeActive) {
    blockedReason = 'Full Campus Mode treats the entire campus attendance window as unavailable.';
  } else if (!availability.canAssignNewMission) {
    blockedReason = availability.reason;
  } else if (!inPermittedFreePeriod) {
    blockedReason = 'Not inside an explicitly permitted free period or break.';
  } else if (!microCfg.enabled) {
    blockedReason = 'Campus micro-missions are disabled.';
  } else if (
    minutesUntilNextClass !== null &&
    minutesUntilNextClass < microCfg.minTimeBeforeNextClassMinutes
  ) {
    blockedReason = `Next class (${availability.nextClassBlock?.title ?? 'Class'}) starts in ${minutesUntilNextClass}m (below ${microCfg.minTimeBeforeNextClassMinutes}m minimum).`;
  } else if (safeAvailableMinutes < 5) {
    blockedReason = `Only ${safeAvailableMinutes}m safe time left after ${totalBuffer}m transition buffers.`;
  }

  return {
    availability,
    freePeriod: {
      campusMode,
      inPermittedFreePeriod,
      freePeriodBlock: inPermittedFreePeriod ? active : null,
      microMissionsPermitted: Boolean(
        inPermittedFreePeriod && microCfg.enabled && !blockedReason
      ),
      rawMinutesRemaining,
      safeAvailableMinutes,
      minutesUntilNextClass,
      nextClassTitle: availability.nextClassBlock?.title ?? null,
      nextClassStartLabel: availability.nextClassBlock
        ? formatMinuteToTime(availability.nextClassBlock.startMinute)
        : null,
      blockedReason,
    },
  };
}

/* ─── Micro-Mission Selection (Queue-Safe, Zero Duplicates) ────────────────── */

export function selectCampusMicroMission(input: {
  config: CollegeScheduleConfig;
  rotationState: SequentialRotationState;
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  habits?: readonly Habit[];
  healthObjectives?: readonly UserConfiguredObjective[];
  customMicroCandidates?: readonly MicroTaskInputItem[];
  now?: Date;
  uid?: string;
}): CampusMicroMissionSelectionResult {
  const now = input.now ?? new Date();
  const uid = input.uid ?? 'guest';
  const { availability, freePeriod } = evaluateCampusFreePeriodWindow(
    input.config,
    now,
    uid
  );
  const microCfg = input.config.campusMicroMissionConfig ?? {
    enabled: false,
    maxDurationMinutes: 15,
    minTimeBeforeNextClassMinutes: 10,
    walkingBufferMinutes: 5,
    prepBufferMinutes: 5,
  };

  const baseInvariantFlags = {
    cursorPreserved: true as const,
    normalRotationUntouched: true as const,
    createsDuplicateTask: false as const,
    marksTaskCompleteOnExpiry: false as const,
    preservesUnfinishedProgress: true as const,
  };

  if (freePeriod.campusMode === 'full_campus' && availability.isCollegeModeActive) {
    return {
      status: 'blocked_full_campus',
      availability,
      freePeriod,
      selectedMicroMission: null,
      ...baseInvariantFlags,
      reason: freePeriod.blockedReason ?? 'Blocked by Full Campus Mode.',
    };
  }

  if (!availability.canAssignNewMission) {
    return {
      status: 'blocked_college_active',
      availability,
      freePeriod,
      selectedMicroMission: null,
      ...baseInvariantFlags,
      reason: availability.reason,
    };
  }

  if (!microCfg.enabled || !freePeriod.inPermittedFreePeriod) {
    return {
      status: 'micro_missions_disabled',
      availability,
      freePeriod,
      selectedMicroMission: null,
      ...baseInvariantFlags,
      reason:
        freePeriod.blockedReason ??
        'Free-period micro-missions are not enabled for this period.',
    };
  }

  if (
    (freePeriod.minutesUntilNextClass !== null &&
      freePeriod.minutesUntilNextClass < microCfg.minTimeBeforeNextClassMinutes) ||
    freePeriod.safeAvailableMinutes < 5
  ) {
    return {
      status: 'class_approaching',
      availability,
      freePeriod,
      selectedMicroMission: null,
      ...baseInvariantFlags,
      reason:
        freePeriod.blockedReason ??
        'Next class is approaching; stopping micro-mission suggestions.',
    };
  }

  const maxAllowedDuration = Math.min(
    Math.max(5, microCfg.maxDurationMinutes),
    freePeriod.safeAvailableMinutes
  );

  // Build ordered pool of short existing tasks without mutating rotationState or creating tasks
  const pool: CampusMicroMissionCandidate[] = [];

  // 1. Prefer existing Study OS revisions (flashcard / revision / notes review)
  for (const rev of input.studyRevisions ?? []) {
    if (rev.deletedAt || rev.status === 'mastered') continue;
    const mins = 10;
    if (mins <= maxAllowedDuration) {
      pool.push({
        sourceModule: 'study',
        sourceId: rev.id,
        title: `${rev.topicTitle} (${rev.subjectCode} Revision)`,
        kind: 'study_revision',
        estimatedMinutes: mins,
      });
    }
  }

  // 2. Existing Study OS topics in strict rowIndex order (respecting Study OS sequence)
  const orderedTopics = [...(input.studyTopics ?? [])]
    .filter((t) => !t.deletedAt && (!t.theory || !t.practice || !t.pyq))
    .sort(
      (a, b) =>
        (a.rowIndex ?? Number.MAX_SAFE_INTEGER) -
          (b.rowIndex ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id)
    );
  const firstEligibleTopic = orderedTopics[0];
  if (firstEligibleTopic) {
    const mins = 10;
    if (mins <= maxAllowedDuration) {
      pool.push({
        sourceModule: 'study',
        sourceId: firstEligibleTopic.id,
        title: `Quick Review: ${firstEligibleTopic.topic}`,
        kind: 'study_notes_review',
        estimatedMinutes: mins,
      });
    }
  }

  // 3. Optional caller-supplied micro-candidates (e.g., short notes review / unfinished micro-task)
  for (const item of input.customMicroCandidates ?? []) {
    if (item.completed) continue;
    if (item.estimatedMinutes <= maxAllowedDuration) {
      pool.push({
        sourceModule: item.sourceModule,
        sourceId: item.sourceId,
        title: item.title,
        kind: item.kind,
        estimatedMinutes: item.estimatedMinutes,
        partialProgressPct: item.partialProgressPct,
      });
    }
  }

  // 4. Short existing Habits / Health objectives (never forced if duration exceeds limit)
  for (const h of input.habits ?? []) {
    const mins = 5;
    if (mins <= maxAllowedDuration) {
      pool.push({
        sourceModule: 'habit',
        sourceId: h.id,
        title: h.title,
        kind: 'habit_micro',
        estimatedMinutes: mins,
      });
    }
  }

  for (const obj of input.healthObjectives ?? []) {
    if (obj.deletedAt || obj.archived) continue;
    const mins = obj.estimatedMinutes ?? 10;
    if (mins <= maxAllowedDuration) {
      pool.push({
        sourceModule: 'health',
        sourceId: obj.id,
        title: obj.title,
        kind: 'health_micro',
        estimatedMinutes: mins,
      });
    }
  }

  const chosen = pool[0] ?? null;
  if (!chosen) {
    return {
      status: 'no_suitable_micro_task',
      availability,
      freePeriod,
      selectedMicroMission: null,
      ...baseInvariantFlags,
      reason: `No eligible micro-task fits within ${maxAllowedDuration}m (preserving free period).`,
    };
  }

  return {
    status: 'micro_mission_selected',
    availability,
    freePeriod,
    selectedMicroMission: chosen,
    ...baseInvariantFlags,
    reason: `Selected ${chosen.estimatedMinutes}m micro-mission "${chosen.title}" (${freePeriod.safeAvailableMinutes}m safe window before next class).`,
  };
}

/* ─── Automatic Return to Normal Scheduling ────────────────────────────────── */

export function resumeNormalSchedulingAfterCollege(input: {
  uid: string;
  config: CollegeScheduleConfig;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  now?: Date;
}): {
  resumed: boolean;
  availability: CollegeAvailabilityStatus;
  rotationResult: RotationResolutionResult | null;
  cursorPreserved: true;
} {
  const now = input.now ?? new Date();
  const availability = evaluateCollegeAvailability(
    input.config,
    now,
    input.uid
  );
  if (!availability.canAssignNewMission || availability.activeBlock !== null) {
    return {
      resumed: false,
      availability,
      rotationResult: null,
      cursorPreserved: true,
    };
  }

  const rotationResult = resolveSequentialRotation({
    currentState: input.rotationState,
    sources: {
      ...input.dataset,
      userId: input.dataset.userId || input.uid,
      todayStr: input.dataset.todayStr || availability.dateStr,
      timezone: input.dataset.timezone || availability.timezone,
      nowIso: input.dataset.nowIso || now.toISOString(),
    },
  });

  return {
    resumed: true,
    availability,
    rotationResult,
    cursorPreserved: true,
  };
}
