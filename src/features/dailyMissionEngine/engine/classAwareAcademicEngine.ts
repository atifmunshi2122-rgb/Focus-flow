/**
 * FocusFlow Life OS — Class-Aware Academic Scheduling & Study Preparation Engine
 *
 * Extends CollegeScheduleEngine with subject-aware planning:
 * - Before-class preparation suggestions linked to existing Study OS topics
 *   (respects strict Study OS ordering, available free windows, zero duplicates).
 * - After-class optional revision suggestions ONLY for explicitly attended
 *   class sessions (never assumes attendance just because time passed).
 * - Subject-wise schedule aggregation.
 * - 6-step Daily Mission Integration pipeline that delegates task selection
 *   to SequentialRotation without bypassing mandatory Study sequence rules.
 */

import type { StudyRevision, StudyTopic } from '../../../types/study.ts';
import type {
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import type { FreeTimeWindow } from './calendarMissionAllocator.ts';
import {
  evaluateCollegeAvailability,
  formatMinuteToTime,
  resolveCollegeDaySchedule,
  type ClassType,
  type CollegeAvailabilityStatus,
  type CollegeScheduleConfig,
  type ResolvedCollegeBlock,
  type WeekdayIndex,
} from './collegeScheduleEngine.ts';
import { resolveSequentialRotation } from './sequentialRotation.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export interface ClassPreparationSuggestion {
  id: string;
  mode: 'before_class_prep';
  classBlock: ResolvedCollegeBlock;
  subjectCode: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  estimatedMinutes: number;
  suggestedWindow: FreeTimeWindow | null;
  createsDuplicateTask: false;
  preservesStudySequence: true;
  reason: string;
}

export interface PostClassRevisionSuggestion {
  id: string;
  mode: 'after_class_revision';
  classBlock: ResolvedCollegeBlock;
  subjectCode: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  revisionCount: number;
  estimatedMinutes: number;
  suggestedWindow: FreeTimeWindow | null;
  optional: true;
  requiresExplicitAttendance: true;
  createsDuplicateTask: false;
  reason: string;
}

export interface SubjectScheduleSummary {
  subjectKey: string;
  subjectName: string;
  linkedSubjectCode?: string;
  teacherName?: string;
  room?: string;
  sessions: Array<{
    weekday: WeekdayIndex;
    blockId: string;
    startTime: string;
    endTime: string;
    classType: ClassType;
    weekParity: 'all' | 'week_a' | 'week_b';
    room?: string;
    teacherName?: string;
  }>;
}

export interface ClassAwareDailySelectionResult {
  status:
    | 'selected'
    | 'blocked_college_active'
    | 'workload_limit_reached'
    | 'no_eligible_tasks';
  availability: CollegeAvailabilityStatus;
  beforeClassPrep: ClassPreparationSuggestion | null;
  afterClassRevisions: PostClassRevisionSuggestion[];
  rotationResult: RotationResolutionResult | null;
  cursorPreserved: boolean;
  studySequenceRespected: true;
  attendanceCountedAsMission: false;
  reason: string;
}

/* ─── Helpers ──────────────────────────────────────────────────────────────── */

function orderStudyTopicsDeterministically(
  topics: readonly StudyTopic[]
): StudyTopic[] {
  return [...topics]
    .filter((t) => !t.deletedAt)
    .sort((a, b) => {
      const idxA = a.rowIndex ?? Number.MAX_SAFE_INTEGER;
      const idxB = b.rowIndex ?? Number.MAX_SAFE_INTEGER;
      if (idxA !== idxB) return idxA - idxB;
      return a.id.localeCompare(b.id);
    });
}

function findMatchingTopicsForClass(
  cls: ResolvedCollegeBlock,
  studyTopics: readonly StudyTopic[]
): StudyTopic[] {
  const ordered = orderStudyTopicsDeterministically(studyTopics);
  const linkedIds = new Set(cls.linkedTopicIds ?? []);
  const subjectCode = cls.linkedSubjectCode || cls.subjectCode;

  if (linkedIds.size > 0) {
    const byId = ordered.filter((t) => linkedIds.has(t.id));
    if (byId.length > 0) return byId;
  }
  if (subjectCode) {
    return ordered.filter((t) => t.subjectCode === subjectCode);
  }
  return [];
}

function isTopicEligibleForPrep(topic: StudyTopic): boolean {
  return !topic.deletedAt && (!topic.theory || !topic.practice || !topic.pyq);
}

/* ─── Before-Class Preparation ─────────────────────────────────────────────── */

export function suggestBeforeClassPreparation(input: {
  config: CollegeScheduleConfig;
  studyTopics: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  now?: Date;
  uid?: string;
}): ClassPreparationSuggestion | null {
  if (!input.config.beforeClassPrepEnabled) return null;

  const now = input.now ?? new Date();
  const uid = input.uid ?? 'guest';
  const availability = evaluateCollegeAvailability(input.config, now, uid);

  // Never schedule or suggest execution during active college/commute blocks
  if (!availability.canAssignNewMission) return null;

  const day = resolveCollegeDaySchedule(input.config, now, uid);
  const nextClass =
    day.allBlocks.find(
      (b) =>
        b.kind === 'college_class' &&
        !b.sourceBlockId.startsWith('campus_gap_') &&
        b.startMinute > availability.minuteOfDay &&
        Boolean(b.linkedSubjectCode || b.subjectCode || (b.linkedTopicIds?.length ?? 0) > 0)
    ) ?? null;

  if (!nextClass) return null;

  const candidates = findMatchingTopicsForClass(nextClass, input.studyTopics);
  if (candidates.length === 0) return null;

  // Preserve strict Study OS ordering: pick the earliest incomplete topic in sequence
  const targetTopic =
    candidates.find(isTopicEligibleForPrep) ?? candidates[0] ?? null;
  if (!targetTopic) return null;

  const prepMinutes = Math.max(5, input.config.beforeClassPrepMinutes ?? 20);
  const availableBeforeBusy = availability.minutesUntilNextBusyBlock;
  if (availableBeforeBusy !== null && availableBeforeBusy < prepMinutes) {
    return null;
  }

  const matchingWindow =
    availability.freeWindowsToday.find(
      (w) =>
        w.endMinute <= nextClass.startMinute &&
        w.durationMinutes >= prepMinutes
    ) ??
    availability.freeWindowsToday.find((w) => w.durationMinutes >= prepMinutes) ??
    null;

  if (!matchingWindow) return null;

  const subjectName = nextClass.subjectName || nextClass.title;
  const subjectCode =
    nextClass.linkedSubjectCode || nextClass.subjectCode || targetTopic.subjectCode;

  return {
    id: `prep:${nextClass.deterministicId}:${targetTopic.id}`,
    mode: 'before_class_prep',
    classBlock: nextClass,
    subjectCode,
    subjectName,
    topicId: targetTopic.id,
    topicTitle: `${targetTopic.topic}${targetTopic.subtopic ? ` — ${targetTopic.subtopic}` : ''}`,
    estimatedMinutes: prepMinutes,
    suggestedWindow: matchingWindow,
    createsDuplicateTask: false,
    preservesStudySequence: true,
    reason: `Prepare ${prepMinutes}m for ${subjectName} (${formatMinuteToTime(nextClass.startMinute)}) using existing Study OS topic "${targetTopic.topic}".`,
  };
}

/* ─── After-Class Revision ─────────────────────────────────────────────────── */

export function suggestAfterClassRevision(input: {
  config: CollegeScheduleConfig;
  studyTopics: readonly StudyTopic[];
  attendedBlockIds?: readonly string[];
  now?: Date;
  uid?: string;
}): PostClassRevisionSuggestion[] {
  if (!input.config.afterClassRevisionEnabled) return [];

  const now = input.now ?? new Date();
  const uid = input.uid ?? 'guest';
  const availability = evaluateCollegeAvailability(input.config, now, uid);

  // Must remain outside configured busy periods
  if (!availability.canAssignNewMission) return [];

  const day = resolveCollegeDaySchedule(input.config, now, uid);
  const explicitAttended = new Set<string>([
    ...(input.attendedBlockIds ?? []),
    ...(input.config.completedClassAttendedIds?.[day.dateStr] ?? []),
  ]);

  // Never assume a class was attended simply because its scheduled time passed
  if (explicitAttended.size === 0) return [];

  const revMinutes = Math.max(5, input.config.afterClassRevisionMinutes ?? 20);
  const validWindow =
    availability.freeWindowsToday.find((w) => w.durationMinutes >= revMinutes) ??
    null;
  if (!validWindow) return [];

  const completedAttendedClasses = day.allBlocks.filter(
    (b) =>
      b.kind === 'college_class' &&
      b.endMinute <= availability.minuteOfDay &&
      (explicitAttended.has(b.deterministicId) || explicitAttended.has(b.sourceBlockId))
  );

  const suggestions: PostClassRevisionSuggestion[] = [];
  for (const cls of completedAttendedClasses) {
    const matchingTopics = findMatchingTopicsForClass(cls, input.studyTopics);
    if (matchingTopics.length === 0) continue;

    // Respect Study OS order; pick earliest topic needing revision or completion
    const topic =
      matchingTopics.find((t) => !t.deletedAt && t.revisionCount < 3) ??
      matchingTopics[0];
    if (!topic) continue;

    const subjectName = cls.subjectName || cls.title;
    const subjectCode =
      cls.linkedSubjectCode || cls.subjectCode || topic.subjectCode;

    suggestions.push({
      id: `postrev:${cls.deterministicId}:${topic.id}`,
      mode: 'after_class_revision',
      classBlock: cls,
      subjectCode,
      subjectName,
      topicId: topic.id,
      topicTitle: `${topic.topic}${topic.subtopic ? ` — ${topic.subtopic}` : ''}`,
      revisionCount: topic.revisionCount,
      estimatedMinutes: revMinutes,
      suggestedWindow: validWindow,
      optional: true,
      requiresExplicitAttendance: true,
      createsDuplicateTask: false,
      reason: `Optional post-class revision (${revMinutes}m) for attended ${subjectName}: "${topic.topic}" (tracked in Study OS).`,
    });
  }

  return suggestions;
}

/* ─── Subject-Wise Schedule Builder ────────────────────────────────────────── */

export function buildSubjectWiseSchedule(
  config: CollegeScheduleConfig
): SubjectScheduleSummary[] {
  const map = new Map<string, SubjectScheduleSummary>();
  const weekdays: WeekdayIndex[] = [1, 2, 3, 4, 5, 6, 0];

  for (const day of weekdays) {
    const sched = config.weekdaySchedules[day];
    if (!sched?.enabled || !config.activeWeekdays.includes(day)) continue;

    for (const blk of sched.blocks) {
      if (blk.kind !== 'college_class') continue;
      const subjectName = (blk.subjectName || blk.title).trim();
      const key = (blk.linkedSubjectCode || blk.subjectCode || subjectName).toLowerCase();

      const existing = map.get(key) ?? {
        subjectKey: key,
        subjectName,
        linkedSubjectCode: blk.linkedSubjectCode || blk.subjectCode,
        teacherName: blk.teacherName,
        room: blk.room || blk.location,
        sessions: [],
      };

      existing.sessions.push({
        weekday: day,
        blockId: blk.id,
        startTime: blk.startTime,
        endTime: blk.endTime,
        classType: blk.classType ?? 'lecture',
        weekParity: blk.weekParity ?? 'all',
        room: blk.room || blk.location,
        teacherName: blk.teacherName,
      });

      map.set(key, existing);
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.subjectName.localeCompare(b.subjectName)
  );
}

/* ─── 6-Step Daily Mission Integration ─────────────────────────────────────── */

export function selectClassAwareDailyMission(input: {
  uid: string;
  collegeConfig: CollegeScheduleConfig;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  attendedBlockIds?: readonly string[];
  dailyWorkloadLimit?: number;
  completedTodayCount?: number;
  now?: Date;
}): ClassAwareDailySelectionResult {
  const now = input.now ?? new Date();

  // Step 1: Check hard college and commute blocks
  const availability = evaluateCollegeAvailability(
    input.collegeConfig,
    now,
    input.uid
  );

  if (!availability.canAssignNewMission) {
    return {
      status: 'blocked_college_active',
      availability,
      beforeClassPrep: null,
      afterClassRevisions: [],
      rotationResult: null,
      cursorPreserved: true,
      studySequenceRespected: true,
      attendanceCountedAsMission: false,
      reason: availability.reason,
    };
  }

  // Step 5 (pre-check): Apply workload limits without advancing cursor
  const limit = input.dailyWorkloadLimit ?? 0;
  const completedToday = input.completedTodayCount ?? 0;
  if (limit > 0 && completedToday >= limit) {
    return {
      status: 'workload_limit_reached',
      availability,
      beforeClassPrep: null,
      afterClassRevisions: [],
      rotationResult: null,
      cursorPreserved: true,
      studySequenceRespected: true,
      attendanceCountedAsMission: false,
      reason: `Daily workload limit reached (${completedToday}/${limit}). Cursor preserved.`,
    };
  }

  // Step 4: Consider optional class preparation or post-class revision (non-intrusive)
  const studyTopics = input.dataset.studyTopics ?? [];
  const beforeClassPrep = suggestBeforeClassPreparation({
    config: input.collegeConfig,
    studyTopics,
    studyRevisions: input.dataset.studyRevisions,
    now,
    uid: input.uid,
  });

  const afterClassRevisions = suggestAfterClassRevision({
    config: input.collegeConfig,
    studyTopics,
    attendedBlockIds: input.attendedBlockIds,
    now,
    uid: input.uid,
  });

  // Steps 2, 3, 6: Source OS eligibility, Study OS ordering/prerequisites, and deterministic rotation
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

  if (!rotationResult.activeMission) {
    return {
      status: 'no_eligible_tasks',
      availability,
      beforeClassPrep,
      afterClassRevisions,
      rotationResult,
      cursorPreserved: true,
      studySequenceRespected: true,
      attendanceCountedAsMission: false,
      reason: 'No eligible tasks available across Study, Habit, or Health queues.',
    };
  }

  return {
    status: 'selected',
    availability,
    beforeClassPrep,
    afterClassRevisions,
    rotationResult,
    cursorPreserved: true,
    studySequenceRespected: true,
    attendanceCountedAsMission: false,
    reason: `Selected ${rotationResult.activeMission.title} (${rotationResult.activeMission.category}) outside college blocks.`,
  };
}
